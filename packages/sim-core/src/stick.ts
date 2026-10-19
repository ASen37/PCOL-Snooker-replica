/**
 * 球杆的**受限几何**（原版 `Ci._updateKissProps` 的五段管线 + `_correctWorTipAndSupportWithDetection`）。
 *
 * ## 为什么这份代码住在 sim-core（而不是渲染层）
 *
 * 原版里，`strokeVars` 的 8 个元素**全部**来自这条管线算出的受限杆姿：
 *
 * ```js
 * // 1.chunk.js @3504-3514（逐字）
 * if (i & e.CORRECTION) {
 *   if (this._correctWorTipAndSupportWithDetection()) { …自适应平滑… }
 *   …
 *   r.subtractToRef(a, e), e.normalize();            // kissDir = normalize(tip − support)
 *   a.subtractToRef(s, t);                           // t = support − target（target = 母球球心）
 *   let i = di(e, 1, t, t.lengthSquared(), ballNTipRadiusSq);
 *   t.copyFromFloats(a.x + i*e.x, …);                // kissPoint = support + i·kissDir
 *   this.onKissPropsChanged(…)
 * }
 * // getStrokeVars() 只覆写 [6]（力度），[0..5] 就是上面这份 kissPoint/kissDir
 * ```
 *
 * 而**预测线与真实出杆吃的是同一份 strokeVars**（`predict(getStrokeVars(), 1.6)`
 * 与 `stroke(getStrokeVars())`）——这就是「预测轨迹 = 真实轨迹」的构造性保证。
 *
 * 因此本模块必须能被**两端**跑：
 * - 客户端：每帧渲染受限后的杆姿（`view/stickStroke.ts` 只是它的薄壳 + 摆姿角）；
 * - 服务端：由语义参数（`ShotParams`）+ 权威球位**重建**同一份几何
 *   （docs/10 §7.3 的反作弊要求）——本模块是纯函数，两端输入相同则输出逐位相同。
 *
 * ## 🔴 2026-10 逐字复刻（修复「球杆微抬」与「预测轨迹不一致」）
 *
 * 此前的实现把原版 Branch B 的
 * `l.vectorApplyQuaternion(_, h).scale(-locSupportPoint.x)` 误读成「旋转杆轴 l」，
 * 于是用候选角枚举 + 画面校验（`minimalClearRotation`/`rendersClear`）整套机器替代。
 * 核对 `1.pretty.js` @5831 后确认：`vectorApplyQuaternion(t, e)` 旋转的是**第二个参数**
 * （`h` = 单位 up），即原式是
 *
 * ```js
 * support = tip + 0.66 · rotate(up, quat(normal, −a))
 * ```
 *
 * ——一条**连续**的解析式（a 由接触圆的几何一次算出，3°~8° 的微倾），
 * 不需要任何枚举/校验。本文件按原版逐字重写整条管线。
 *
 * 各段与原版的对应（`1.pretty.js` 行号）：
 *
 * | 段 | 原版 | 本文件 |
 * |---|---|---|
 * | LOC_TIP（打点夹回圆内 + `_tipMaxEscape`） | @3498-3502 | `solveStickGeom` 开头 |
 * | WOR_PROJECTION（局部 → 世界） | @3490-3496, 3504 | 基 A/U/S + `xform`（等价构造，见下） |
 * | POTENTIAL_TOUCHES（候选球/库边预筛） | @3539-3548 | `_potentialTouches` |
 * | `_i`（杆身圆柱 vs 球的逃逸量） | @3352-3365 | `ballTouches` |
 * | `E.detect`（库边逃逸量） | @227-254 | `detectCushions` + `pointOnside` |
 * | CORRECTION 分支 A/B | @3550-3582 | `solveStickGeom` 尾段 |
 * | kissPoint/kissDir | @3510-3514 | `stickKiss`（含 `di` 射线球交） |
 */
import { STICK_SPECS } from './data/playArea.js';

/** 最简三维向量（结构类型：物理层的 `Vec3`、渲染层的对象都能直接传入） */
export interface StickVec3 {
  x: number;
  y: number;
  z: number;
}

/** 参与杆身检测的球（母球之外、在台面上的那些） */
export interface StickBall {
  readonly position: StickVec3;
  readonly radius: number;
}

/**
 * 一条库边（原版 `E.createCushionWithPts` 产出的段）。
 *
 * ⚠️ 法线方向是 `normalize(cross(ab, up))`——**必须**是这个顺序：
 * 沿 +X 的长库得到 `−Z`，指向台面内侧。`signedDistance` 的符号被
 * `detectCushions` 用来判断杆轴交点落在段的哪一侧。
 */
export interface StickCushion {
  readonly a: StickVec3;
  readonly b: StickVec3;
  /** b − a（y = 0） */
  readonly ab: StickVec3;
  /** normalize(cross(ab, up))，水平指向台面内侧 */
  readonly normal: StickVec3;
  /** 平面方程常数：`d = −(normal·a)`，`signedDistance(p) = normal·p + d` */
  readonly d: number;
  /** 库边顶面高度（原版 `E.boundsY`） */
  readonly topY: number;
}

/** 由两个端点（y = 0 平面上的 x/z）建一条库边（原版 `createCushionWithPts`） */
export function makeStickCushion(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  topY: number,
): StickCushion {
  const a = { x: ax, y: 0, z: az };
  const b = { x: bx, y: 0, z: bz };
  const ab = { x: b.x - a.x, y: 0, z: b.z - a.z };
  // 法线 = cross(ab, up)：顺序不能反（见类型注释；原版 `s.crossVectors(e, i)`）
  const nx = ab.y * 0 - ab.z * 1;
  const ny = ab.z * 0 - ab.x * 0;
  const nz = ab.x * 1 - ab.y * 0;
  const len = Math.hypot(nx, ny, nz) || 1;
  const normal = { x: nx / len, y: ny / len, z: nz / len };
  return { a, b, ab, normal, d: -(normal.x * a.x + normal.y * a.y + normal.z * a.z), topY };
}

/** 由扁平点表建出首尾相接的全部库边（原版 `E.createCushionData`） */
export function makeStickCushions(bounds: readonly number[], topY: number): StickCushion[] {
  const n = bounds.length / 2;
  const out: StickCushion[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push(
      makeStickCushion(bounds[2 * i], bounds[2 * i + 1], bounds[2 * j], bounds[2 * j + 1], topY),
    );
  }
  return out;
}

/**
 * 打点可偏离球心的最大距离（原版 `Ci.bind` @3443，逐字）：
 * ```js
 * n.maxTipOffset = Math.min(.6 * n.ballRadius, .99 * (n.ballRadius - n.midRadius))
 * ```
 */
/**
 * 由**鼻面线段表**建库边（方案 A：数据源 = 碰撞网格，而不是 `CUSHION_BOUNDS`）。
 *
 * 与 {@link makeStickCushions} 的唯一区别是输入形态：那个吃"闭合点环"，
 * 这个吃"独立线段表"（网格里的竖直面本来就是一段一段的，含袋口斜切面）。
 *
 * @param segments 每 4 个数一段 `[ax, az, bx, bz]`，段方向 a→b 的右侧朝台内
 * @param topY 库边顶面高度（`CUSHION_Y`）
 */
export function makeStickCushionsFromSegments(
  segments: readonly number[],
  topY: number,
): StickCushion[] {
  const out: StickCushion[] = [];
  for (let i = 0; i + 3 < segments.length; i += 4) {
    out.push(
      makeStickCushion(segments[i], segments[i + 1], segments[i + 2], segments[i + 3], topY),
    );
  }
  return out;
}

export function stickMaxTipOffset(
  ballRadius: number,
  tipRadius: number,
  buttRadius: number,
): number {
  const midRadius = 0.5 * (tipRadius + buttRadius);
  return Math.min(0.6 * ballRadius, 0.99 * (ballRadius - midRadius));
}

/** 一次「杆身与球/库边的接触」记录（原版 `bi` 池的元素） */
export interface StickTouch {
  /** 让开它需要沿侧向移多少米 */
  escape: number;
  /** 接触截面的圆心（球心在杆轴竖直平面上的投影 / 库边交点抬高到顶面） */
  center: StickVec3;
  /** 截面圆半径（库边接触为 0） */
  radius: number;
}

/** 杆姿求解的输入 */
export interface StickGeomInput {
  /** 母球球心（原版 `_worTargetPoint`：`activate()` 传入 `getCueBallPosition()`） */
  readonly cue: StickVec3;
  /** 水平瞄准角（弧度，`0 = +X`，`π/2 = +Z`） */
  readonly aimYaw: number;
  /** 仰角（弧度，`0..0.25π`；正 = 杆尾抬起 = 击球方向向下，原版 `_angleV`） */
  readonly elevation: number;
  /** 塞杆的局部偏移（米）：`.z` 横向（+ = 杆头偏左）、`.y` 纵向（+ = 偏上 = 高杆） */
  readonly spin: { readonly z: number; readonly y: number };
  readonly ballRadius: number;
  readonly tipRadius: number;
  readonly buttRadius: number;
  /** 库边（通常 `makeStickCushions(CUSHION_BOUNDS, CUSHION_Y)` 建一次复用） */
  readonly cushions?: readonly StickCushion[] | null;
  /** 母球之外、在台面上的球（原版 `_balls` 过滤 `active && number !== 0` 后的那份） */
  readonly others?: readonly StickBall[] | null;
  /**
   * 候选球预筛半径用的杆长（原版 `specs.len`）。
   * 缺省取 `STICK_SPECS.stickAlpha.length`（1.45）。
   */
  readonly stickLen?: number;
}

/** 杆姿求解的输出 */
export interface StickGeom {
  /** 校正后的杆头世界位置（原版 `_worTipPoint`） */
  readonly tip: StickVec3;
  /** 校正后的支撑点世界位置（原版 `_worSupportPoint`） */
  readonly support: StickVec3;
  /** 杆轴单位向量：杆头 → 杆尾（= 击球方向的反向；原版 `kissDir` 取其负） */
  readonly dir: StickVec3;
  /** 校正**前**的杆轴（未侧移、未旋转；渲染层算「摆姿增量」用） */
  readonly baseAxis: StickVec3;
  /** 是否触发了校正（⚠️ 原版分支 A 允许 `escape ≤ 0` 时「空转」——仍是 true 但几何不变） */
  readonly corrected: boolean;
  /** 夹回圆内之后的纵向打点（米） */
  readonly locTipY: number;
  /** 夹回圆内之后的横向打点（米） */
  readonly locTipZ: number;
  /** `_tipMaxEscape = sqrt(maxTipOffsetSq − z²) − y`（原版 @3502） */
  readonly tipMaxEscape: number;
  /** 本帧检测到的接触（诊断用；校正已消化它们） */
  readonly touches: readonly StickTouch[];
}

/** 原版 `ci = Vec3.EPSILON`（1e-6） */
const EPSILON = 1e-6;

function cross(ax: number, ay: number, az: number, bx: number, by: number, bz: number): StickVec3 {
  return { x: ay * bz - az * by, y: az * bx - ax * bz, z: ax * by - ay * bx };
}

/**
 * 绕单位轴把向量转 `angle`。
 *
 * 等价于原版的 `new Quaternion().setFromAngleAxis(axis, angle)` 再
 * `vectorApplyQuaternion(q, v)`（四元数旋转向量的标准公式），@5831 已核对。
 */
export function rotateAroundAxis(v: StickVec3, axis: StickVec3, angle: number): StickVec3 {
  const half = angle / 2;
  const s = Math.sin(half);
  const qx = axis.x * s;
  const qy = axis.y * s;
  const qz = axis.z * s;
  const qw = Math.cos(half);
  // t = 2 * (q_vec × v)
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  // v' = v + qw * t + q_vec × t
  return {
    x: v.x + qw * tx + (qy * tz - qz * ty),
    y: v.y + qw * ty + (qz * tx - qx * tz),
    z: v.z + qw * tz + (qx * ty - qy * tx),
  };
}

/**
 * 原版模块级 `_i`（@3352-3365，逐字）：杆身圆柱 vs 一串球的逃逸量。
 *
 * ```js
 * _i(t, e, i, s, n, r, a, o) {   // t=杆头, e=杆轴(未归一), i=平面, s=侧向, n=midR, r=ballR, a=候选, o=池
 *   for (…) {
 *     u = a[n].position;
 *     if (p.subVectors(t, u), p.dot(e) > 0) continue;          // 球在杆头前方 → 不管
 *     d = i.signedDistance(u);
 *     if (Math.abs(d) - (n + r) < -EPS) {
 *       _.reset(u − normal·d, …, sqrt(c − d²));                // 截面圆
 *       e2 = _.center − t; _.escape = _.radius + e2.dot(s);    // 逃逸量投到侧向
 *     } }
 * }
 * ```
 *
 * ⚠️ **不做**杆长截断：原版靠 `POTENTIAL_TOUCHES` 段的「母球周围 1.55 m 球形预筛」
 * 排除杆尾之外的球（`stickLen + ballRadius + 0.1`），本函数照原样不设长度上限。
 */
function ballTouches(
  tip: StickVec3,
  axis: StickVec3,
  /** 过杆轴竖直平面的单位法向 `normalize(cross(axis, up))` */
  normal: StickVec3,
  /** 侧向单位向量 `normalize(cross(normal, axis))`（≈ up） */
  side: StickVec3,
  midRadius: number,
  ballRadius: number,
  others: readonly StickBall[],
  out: StickTouch[],
): void {
  const reach = midRadius + ballRadius;
  const reachSq = reach * reach;
  for (const b of others) {
    const px = tip.x - b.position.x;
    const py = tip.y - b.position.y;
    const pz = tip.z - b.position.z;
    if (px * axis.x + py * axis.y + pz * axis.z > 0) continue;
    const d =
      normal.x * (b.position.x - tip.x) +
      normal.y * (b.position.y - tip.y) +
      normal.z * (b.position.z - tip.z);
    if (Math.abs(d) - reach < -EPSILON) {
      const center = {
        x: b.position.x - d * normal.x,
        y: b.position.y - d * normal.y,
        z: b.position.z - d * normal.z,
      };
      const radius = Math.sqrt(Math.max(0, reachSq - d * d));
      out.push({
        escape:
          radius +
          (center.x - tip.x) * side.x +
          (center.y - tip.y) * side.y +
          (center.z - tip.z) * side.z,
        center,
        radius,
      });
    }
  }
}

/** 原版 `E.prototype.pointOnside`：−1 = 段起点之外、1 = 终点之外、0 = 落在段内 */
function pointOnside(px: number, pz: number, c: StickCushion): number {
  if ((px - c.a.x) * c.ab.x + (pz - c.a.z) * c.ab.z < 0) return -1;
  if ((px - c.b.x) * c.ab.x + (pz - c.b.z) * c.ab.z >= 0) return 1;
  return 0;
}

/**
 * 原版 `E.prototype.filter`（@204-220）：把「母球周围 reach 米内可能被打到的库边」筛出来。
 *
 * ⚠️ 这是原版的**杆长预筛**（球版的 `stickLen + ballRadius + 0.1` 同一个 reach）：
 * 杆尾之外的库边段根本不该参与检测。此前客户端实现少了这一层，
 * 只靠 `cushionTouch` 逐段求交——结果等价但没对齐原版的段级口径，这次一并对齐。
 */
function filterCushions(
  cue: StickVec3,
  reach: number,
  cushions: readonly StickCushion[],
): StickCushion[] {
  const actives: StickCushion[] = [];
  const reachSq = reach * reach;
  for (const c of cushions) {
    const sd = c.normal.x * cue.x + c.normal.y * cue.y + c.normal.z * cue.z + c.d;
    if (Math.abs(sd) >= reach) continue;
    const side = pointOnside(cue.x, cue.z, c);
    if (side === 0) {
      actives.push(c);
    } else {
      const ref = side < 0 ? c.a : c.b;
      const dx = cue.x - ref.x;
      const dz = cue.z - ref.z;
      if (dx * dx + dz * dz < reachSq) actives.push(c);
    }
  }
  return actives;
}

/**
 * 原版 `E.prototype.__detectCushion`（@247-254）：杆轴射线（从杆头沿 `axis` **向后**）
 * 与库边段所在平面求交；交点落段内才算命中。
 */
function detectCushion(
  tip: StickVec3,
  axis: StickVec3,
  c: StickCushion,
): { toi: number; x: number; y: number; z: number } | null {
  const sd = c.normal.x * tip.x + c.normal.y * tip.y + c.normal.z * tip.z + c.d;
  if (Math.abs(sd) < 1e-5) {
    return pointOnside(tip.x, tip.z, c) === 0 ? { toi: 0, x: tip.x, y: tip.y, z: tip.z } : null;
  }
  const a = axis.x * c.normal.x + axis.y * c.normal.y + axis.z * c.normal.z;
  if (Math.abs(a) < 1e-5) return null;
  const toi = -sd / a;
  if (toi < 0) return null;
  const x = tip.x + axis.x * toi;
  const y = tip.y + axis.y * toi;
  const z = tip.z + axis.z * toi;
  return pointOnside(x, z, c) === 0 ? { toi, x, y, z } : null;
}

/**
 * 原版 `E.prototype.detect`（@227-236）：把「杆轴打到的最近库边」变成一个接触记录。
 *
 * ```js
 * detect(t, e, i, s) {          // i = midRadius（不是球半径！）
 *   …取 toi 最小的活动库边…
 *   let r = n.tp, a = this.boundsY + i;
 *   if (r.y < a) { t = s.next(); t.reset(r.x, a, r.z, 0); t.escape = a - r.y }
 * }
 * ```
 * 交点高度低于「库边顶面 + 杆身中段半径」⇒ 需要抬 `escape` 那么高；截面圆半径 0。
 */
function cushionTouches(
  tip: StickVec3,
  axis: StickVec3,
  cue: StickVec3,
  reach: number,
  cushions: readonly StickCushion[],
  midRadius: number,
  out: StickTouch[],
): void {
  if (cushions.length === 0) return;
  const actives = filterCushions(cue, reach, cushions);
  let best: { toi: number; x: number; y: number; z: number } | null = null;
  for (const c of actives) {
    const r = detectCushion(tip, axis, c);
    if (r && (!best || r.toi < best.toi)) best = r;
  }
  if (!best) return;
  const topY = cushions[0].topY;
  const yFloor = topY + midRadius;
  if (best.y >= yFloor) return;
  out.push({ escape: yFloor - best.y, center: { x: best.x, y: yFloor, z: best.z }, radius: 0 });
}

/**
 * 求解受限杆姿（原版 `Ci._updateKissProps` 的 LOC_TIP → WOR_PROJECTION →
 * POTENTIAL_TOUCHES → CORRECTION，逐字）。
 *
 * ## 分支 A / 分支 B（`_correctWorTipAndSupportWithDetection` @3550-3582）
 *
 * ```js
 * // 所有接触里的最大逃逸量（⚠️ 初始值是 0，不是 −Inf——所以「全都没碰」时
 * // maxEscape = 0，照样进分支 A 平移 0 米：corrected = true 但几何不变（空转））
 * for (t = ci, e = 0, …) u.array[i].escape > e && (e = u.array[i].escape);
 * if (e - this._tipMaxEscape <= t) {          // 分支 A：整体侧移（连续，位移 = escape）
 *   d.scale(e); n += d·e; r += d·e;
 * } else {                                    // 分支 B：杆头侧移满格 + 抬杆尾
 *   (e = this._tipMaxEscape) > t && (n += e·d);
 *   let a = .5π;
 *   for (每个接触) { o = center − tip; e = |o|;
 *     s = acos((o·up)/e) − asin(radius/e); s < a && (a = s) }
 *   // 🔴 关键式（此前被误读为「旋转杆轴」，@5831 核对：旋转的是第二个参数 up）：
 *   support = tip + rotate(up, quat(normal, −a)) · 0.66
 * }
 * ```
 *
 * 分支 B 的几何含义：`a` 是杆轴相对**竖直方向**后仰的角度——
 * `a = π/2`（无约束）时杆水平；接触圆越大/越近，`a` 越小、杆尾抬得越高。
 * `a` 是位形的**连续**函数，所以原版不需要任何枚举与画面校验。
 */
export function solveStickGeom(input: StickGeomInput): StickGeom {
  const { cue, aimYaw, elevation, ballRadius, tipRadius, buttRadius } = input;
  const midRadius = 0.5 * (tipRadius + buttRadius);
  const maxOffset = stickMaxTipOffset(ballRadius, tipRadius, buttRadius);

  // ---- LOC_TIP：把打点缩回半径 maxTipOffset 的圆内（原版 @3498-3502 逐字）----
  let locZ = input.spin.z;
  let locY = input.spin.y;
  const maxSq = maxOffset * maxOffset;
  if (locZ * locZ + locY * locY > maxSq) {
    const a = Math.atan2(locY, locZ);
    locZ = maxOffset * Math.cos(a);
    locY = maxOffset * Math.sin(a);
  }
  const tipMaxEscape = Math.sqrt(Math.max(0, maxSq - locZ * locZ)) - locY;

  // ---- WOR_PROJECTION：局部正交基 ----
  // 与原版 `_worTransform` 的三列逐项相同（A = 列0、U = 列1、S = 列2；@3490-3496 已核验）：
  //   A = (cosYaw·cosV, −sinV, sinYaw·cosV)  击球方向（V = elevation，正 = 向下）
  //   U = up 相对 A 正交化                    局部 +Y
  //   S = cross(A, U)                        局部 +Z（`_locTipPoint.z` 的方向）
  const ce = Math.cos(elevation);
  const se = Math.sin(elevation);
  const ax = Math.cos(aimYaw);
  const az = Math.sin(aimYaw);
  const A = { x: ax * ce, y: -se, z: az * ce };
  const upDotA = A.y; // up = (0,1,0)，点积即 A.y
  let Ux = -upDotA * A.x;
  let Uy = 1 - upDotA * A.y;
  let Uz = -upDotA * A.z;
  const uLen = Math.hypot(Ux, Uy, Uz) || 1;
  Ux /= uLen;
  Uy /= uLen;
  Uz /= uLen;
  const S = cross(A.x, A.y, A.z, Ux, Uy, Uz);
  const xform = (lx: number, ly: number, lz: number): StickVec3 => ({
    x: cue.x + lx * A.x + ly * Ux + lz * S.x,
    y: cue.y + lx * A.y + ly * Uy + lz * S.y,
    z: cue.z + lx * A.z + ly * Uz + lz * S.z,
  });

  // 杆头在打点上；支撑点在局部 (−0.66, 0.5R+midR, 0)（原版 `_locSupportPoint`）
  let tip = xform(0, locY, locZ);
  let support = xform(-0.66, 0.5 * ballRadius + midRadius, 0);

  // ---- CORRECTION ----
  const baseAxis = normalizeSupport(support, tip);
  let corrected = false;
  let touches: StickTouch[] = [];
  const up: StickVec3 = { x: 0, y: 1, z: 0 };
  const normalRaw = cross(baseAxis.x, baseAxis.y, baseAxis.z, up.x, up.y, up.z);
  const normalLen = Math.hypot(normalRaw.x, normalRaw.y, normalRaw.z);
  // 原版 `c.isZeroNormal()`：杆轴接近竖直时平面退化，整段检测跳过
  if (normalLen > 1e-5) {
    const normal = {
      x: normalRaw.x / normalLen,
      y: normalRaw.y / normalLen,
      z: normalRaw.z / normalLen,
    };
    const sideRaw = cross(normal.x, normal.y, normal.z, baseAxis.x, baseAxis.y, baseAxis.z);
    const sideLen = Math.hypot(sideRaw.x, sideRaw.y, sideRaw.z) || 1;
    const side = { x: sideRaw.x / sideLen, y: sideRaw.y / sideLen, z: sideRaw.z / sideLen };

    // ---- POTENTIAL_TOUCHES：母球周围 reach 米的球形预筛（原版 @3539-3548 逐字）----
    const stickLen = input.stickLen ?? STICK_SPECS.stickAlpha.length;
    const reach = stickLen + ballRadius + 0.1;
    const reachSq = reach * reach;
    const candidates: StickBall[] = [];
    if (input.others) {
      for (const b of input.others) {
        const dx = cue.x - b.position.x;
        const dz = cue.z - b.position.z;
        const dy = cue.y - b.position.y;
        if (dx * dx + dy * dy + dz * dz < reachSq) candidates.push(b);
      }
    }

    touches = [];
    ballTouches(tip, baseAxis, normal, side, midRadius, ballRadius, candidates, touches);
    if (input.cushions && input.cushions.length > 0) {
      cushionTouches(tip, baseAxis, cue, reach, input.cushions, midRadius, touches);
    }

    if (touches.length > 0) {
      corrected = true;
      // ⚠️ 初始 0（不是 −Inf）：全负逃逸 ⇒ 平移 0（原版「空转」，corrected 仍为 true）
      let maxEscape = 0;
      for (const t of touches) if (t.escape > maxEscape) maxEscape = t.escape;

      if (maxEscape - tipMaxEscape <= EPSILON) {
        // ---- 分支 A：杆头与支撑点一起侧移 maxEscape·side（可含 y 分量）----
        tip = {
          x: tip.x + maxEscape * side.x,
          y: tip.y + maxEscape * side.y,
          z: tip.z + maxEscape * side.z,
        };
        support = {
          x: support.x + maxEscape * side.x,
          y: support.y + maxEscape * side.y,
          z: support.z + maxEscape * side.z,
        };
      } else {
        // ---- 分支 B：杆头先侧移满格 _tipMaxEscape，再把支撑点绕 normal 转开 ----
        if (tipMaxEscape > EPSILON) {
          tip = {
            x: tip.x + tipMaxEscape * side.x,
            y: tip.y + tipMaxEscape * side.y,
            z: tip.z + tipMaxEscape * side.z,
          };
        }
        // 后仰角 a：让杆轴恰好绕过最近的接触圆（原版 @3566-3574 逐字，入参 clamp 防浮点 NaN）
        let a = 0.5 * Math.PI;
        for (const t of touches) {
          const ox = t.center.x - tip.x;
          const oy = t.center.y - tip.y;
          const oz = t.center.z - tip.z;
          const e = Math.hypot(ox, oy, oz);
          if (e < 1e-9) continue;
          const s =
            Math.acos(Math.min(1, Math.max(-1, oy / e))) -
            Math.asin(Math.min(1, Math.max(-1, t.radius / e)));
          if (s < a) a = s;
        }
        // 🔴 原式：support = tip + rotate(up, quat(normal, −a)) · (−locSupportPoint.x)
        //    （locSupportPoint.x = −0.66 ⇒ 系数 +0.66；旋转的是 **up**，不是杆轴）
        const rotUp = rotateAroundAxis(up, normal, -a);
        support = {
          x: tip.x + 0.66 * rotUp.x,
          y: tip.y + 0.66 * rotUp.y,
          z: tip.z + 0.66 * rotUp.z,
        };
      }
    }
  }

  return {
    tip,
    support,
    dir: normalizeSupport(support, tip),
    baseAxis,
    corrected,
    locTipY: locY,
    locTipZ: locZ,
    tipMaxEscape,
    touches,
  };
}

function normalizeSupport(support: StickVec3, tip: StickVec3): StickVec3 {
  const x = support.x - tip.x;
  const y = support.y - tip.y;
  const z = support.z - tip.z;
  const len = Math.hypot(x, y, z);
  return len < 1e-9 ? { x: 0, y: 0, z: 0 } : { x: x / len, y: y / len, z: z / len };
}

/** `stickKiss` 的结果：击球接触点与杆头速度方向（都进 `strokeVars`） */
export interface StickKiss {
  /** kissPoint（原版 `_kissPoint`）——球面上被打的那个点（球心 − (R+tipR)·normal 处） */
  readonly point: StickVec3;
  /** kissDir（原版 `_kissDir`）——单位向量，从杆尾指向杆头（= 杆头速度方向） */
  readonly dir: StickVec3;
}

/**
 * 由受限杆姿算 `kissPoint` / `kissDir`（原版 @3510-3514 逐字）。
 *
 * ```js
 * e = normalize(tip − support);                       // kissDir
 * t = support − target;                               // ⚠️ 原版是 origin − center（符号进 di）
 * i = di(e, 1, t, |t|², (ballR + tipR)²);             // 射线球交的近交点参数
 * kissPoint = support + i·e;
 * ```
 *
 * `di`（@3341-3350，逐字）：
 * ```js
 * a = dot(i, t);  o = n − r;
 * if (o > 0 && a > 0) return MAX;          // 球在射线反侧
 * h = a² − o;  if (h <= 0) return MAX;     // 未命中
 * c = (−a − √h) / l;  c < EPS && (c = 0);
 * ```
 * 其中 `i` 传的是 `support − target`（origin − center），所以 `a` 的符号与
 * 「center − origin」约定相反；本实现保留原符号以保证 `c` 的取根逐位一致。
 */
export function stickKiss(
  cue: StickVec3,
  tip: StickVec3,
  support: StickVec3,
  ballRadius: number,
  tipRadius: number,
): StickKiss {
  const ex = tip.x - support.x;
  const ey = tip.y - support.y;
  const ez = tip.z - support.z;
  const eLen = Math.hypot(ex, ey, ez);
  if (eLen < 1e-9) {
    // 原版 `e.normalize()` 对零向量得 (0,0,0)，随后 di 必未命中 ⇒ kissPoint = support
    return { point: { x: support.x, y: support.y, z: support.z }, dir: { x: 0, y: 0, z: 0 } };
  }
  const dx = ex / eLen;
  const dy = ey / eLen;
  const dz = ez / eLen;

  const vx = support.x - cue.x;
  const vy = support.y - cue.y;
  const vz = support.z - cue.z;
  const a = vx * dx + vy * dy + vz * dz;
  const nSq = vx * vx + vy * vy + vz * vz;
  const rhoSq = (ballRadius + tipRadius) * (ballRadius + tipRadius);
  const o = nSq - rhoSq;

  let t = Number.MAX_VALUE;
  if (!(o > 0 && a > 0)) {
    const h = a * a - o;
    if (h > 0) {
      t = -a - Math.sqrt(h);
      if (t < EPSILON) t = 0;
    }
  }

  return {
    point: { x: support.x + t * dx, y: support.y + t * dy, z: support.z + t * dz },
    dir: { x: dx, y: dy, z: dz },
  };
}
