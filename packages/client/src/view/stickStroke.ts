/**
 * 球杆的**出杆动画**模型（原版 `$i` 类，`1.chunk.js` @123300 起，逐字移植）。
 *
 * ⚠️ 本文件**零渲染依赖**（不 import Babylon、不 import sim-core 的运行时），
 *    所以可以在 Node 里被单测完整覆盖（见 `test/stickStroke.test.ts`）。
 *    球杆网格的接线在 `view/stick.ts`。
 *
 * ## 三个阶段
 *
 * ```js
 * launch(t) {
 *   let e = t.getStickTouchSpd(),                     // 0.5 + 11 * power
 *       i = t.strokePower,
 *       s = t.getStickSlowDownDistance(this.maxPullbackLen);
 *   this._tipRadius = t.getTipRadius(), this._kissDir.copy(t.getKissDir()),
 *   this._kissPoint.copy(t.getKissPoint()), this.launchingController = t,
 *   this._distance_s1 = q.Power1.easeOut(i) * Qi,     // Qi = .25
 *   this._dura_s1 = .3 + .3 * q.Power1.easeOut(i);
 *   let n = this._distance_s1 - this._gap;            // this._gap = -.015
 *   this._dura_s2 = 2 * n / e, this._acc_s2 = e / this._dura_s2;
 *   let r = .92 * e, a = .5 * r * r / s;
 *   return this._dura_s3 = r / a, this._distance_s3 = s, this._tick = 0,
 *     this._duration = this._dura_s1 + this._dura_s2 + this._dura_s3,
 *     this._needsUpdate = !0, this._dura_s1 + this._dura_s2 }
 * ```
 *
 * | 阶段 | 时长 | 杆头的 `leadingSpace` |
 * |---|---|---|
 * | **S1 回拉** | `0.3 + 0.3·easeOut(power)` | `gap − Power3.easeInOut(p)·distance_s1`（越拉越负） |
 * | **S2 送杆** | `2·n / touchSpeed` | `gap − distance_s1 + ½·acc·e²`（匀加速，到 0 = 触球点） |
 * | **S3 随挥** | `distance_s3 / (0.46·touchSpeed)` | `Power2.easeOut(e/dura_s3)·distance_s3`，另有「不许穿过球」的上限 |
 *
 * `launch()` 返回的 `dura_s1 + dura_s2` 就是**物理出杆延迟**：
 * 原版拿它当 `_phxStrokeDelay`，接触那一刻才把冲量交给物理。
 */

/** 简单三维点 */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** 一次出杆动画的输入 */
export interface StrokeSpec {
  /** 力度 0..1 */
  readonly power: number;
  /** 杆头接触速度（原版 `getTouchSpdWithPower(power)` = `0.5 + 11 * power`） */
  readonly touchSpeed: number;
  /** 随挥减速距离（原版 `getStickSlowDownDistance(maxPullbackLen)`，米） */
  readonly slowDownDistance: number;
  /** 杆头半径（米） */
  readonly tipRadius: number;
  /** 球半径（米） */
  readonly ballRadius: number;
  /** 杆轴方向（单位向量，**指向球**） */
  readonly kissDir: Vec3Like;
}

/** `Power1.easeOut(t) = 2t − t²`（`1.chunk.js` @10416） */
export function power1EaseOut(t: number): number {
  return 2 * t - t * t;
}
/** `Power1.easeInOut(t) = t < .5 ? 2t² : 4t − 2t² − 1` */
export function power1EaseInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 4 * t - 2 * t * t - 1;
}
/** `Power2.easeOut(t) = 1 − (1 − t)³` */
export function power2EaseOut(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}
/** `Power3.easeInOut(t) = t < .5 ? 8t⁴ : 1 − 8(1−t)⁴` */
export function power3EaseInOut(t: number): number {
  if (t < 0.5) return 8 * t * t * t * t;
  const u = 1 - t;
  return 1 - 8 * u * u * u * u;
}

/**
 * 射线-球求交（原版 `Ji`，`1.chunk.js` @123366）：
 * 返回 `p + t·dir` 打到半径 `sqrt(radiusSq)` 的球的最近正根，打不到就返回 `MAX_VALUE`。
 */
export function raySphere(
  dir: Vec3Like,
  length: number,
  offset: Vec3Like,
  offsetSq: number,
  radiusSq: number,
): number {
  const r = offset.x * dir.x + offset.y * dir.y + offset.z * dir.z;
  const a = offsetSq - radiusSq;
  if (a > 0 && r > 0) return Number.MAX_VALUE;
  const o = length;
  const inside = r * r - o * a;
  if (inside <= 0) return Number.MAX_VALUE;
  const h = (-r - Math.sqrt(inside)) / o;
  return h < 1e-5 ? 0 : h;
}

/**
 * 出杆动画的常量。
 *
 * | 项 | 出处 |
 * |---|---|
 * | `restLead = −0.015` | `new $i(-.015)`（`ts` 构造函数 @125600） |
 * | `maxPullbackLen = .25` | `Qi = .25`（@123538） |
 * | `standHeight = 1.86` | `hi._position = new Vector3(NaN, 1.86, NaN)`（@99200） |
 * | `standSideOffset = .2` | `hi._update()` 的 `-.2 * azimuth.side`（@99700） |
 * | `standRotZ = .5π` | `hi._rotation = new Vector3(0, 0, .5 * Math.PI)`（@99200） |
 */
export const STROKE_ANIM = {
  restLead: -0.015,
  maxPullbackLen: 0.25,
  standHeight: 1.86,
  standSideOffset: 0.2,
  standRotZ: 0.5 * Math.PI,
} as const;

/** 出杆动画状态机（原版 `$i`） */
export class TipMotion {
  /** `_gap = -.015`：杆头静止时相对触球点的位置（负 = 在球的这一侧之外） */
  private readonly gap: number = STROKE_ANIM.restLead;
  private len: number = STROKE_ANIM.restLead;
  private pullback = 0;
  private tickNow = 0;
  private durationS = 0;
  private active = false;
  private distanceS1 = 0;
  private duraS1 = 0;
  private duraS2 = 0;
  private accS2 = 0;
  private duraS3 = 0;
  private distanceS3 = 0;
  private tipRadius = 0;
  private readonly kissDir: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly kissPoint: Vec3Like = { x: 0, y: 0, z: 0 };

  get needsUpdate(): boolean {
    return this.active;
  }

  /** 当前 `leadingSpace`（喂给 `Ei.updateAnimation` 的 `position = kissPoint + kissDir·length`） */
  get length(): number {
    return this.len;
  }

  get pullbackProgress(): number {
    return this.pullback;
  }

  get duration(): number {
    return this.durationS;
  }

  /** 原版 `isReady()`：没在播、而且已经从回拉状态复位 */
  isReady(): boolean {
    return !this.active && this.pullback === 0;
  }

  reset(): void {
    this.active = false;
    this.len = this.gap;
    this.pullback = 0;
  }

  /**
   * 开始一次出杆。
   *
   * @param spec 力度 / 接触速度 / 减速距离 / 杆头半径 / 球半径 / 杆轴方向
   * @param cue  出杆瞬间的母球球心（用于算触球点）
   * @returns **物理出杆延迟**（秒）
   */
  launch(spec: StrokeSpec, cue: Vec3Like): number {
    this.tipRadius = spec.tipRadius;
    this.kissDir.x = spec.kissDir.x;
    this.kissDir.y = spec.kissDir.y;
    this.kissDir.z = spec.kissDir.z;
    // `kissPoint` = 球面沿杆轴方向最近的点（原版与半径 (R + tipR) 的球求交）
    const reach = spec.ballRadius + spec.tipRadius;
    this.kissPoint.x = cue.x - spec.kissDir.x * reach;
    this.kissPoint.y = cue.y - spec.kissDir.y * reach;
    this.kissPoint.z = cue.z - spec.kissDir.z * reach;

    const easeOutP = power1EaseOut(spec.power);
    this.distanceS1 = easeOutP * STROKE_ANIM.maxPullbackLen;
    this.duraS1 = 0.3 + 0.3 * easeOutP;

    const n = this.distanceS1 - this.gap;
    this.duraS2 = (2 * n) / spec.touchSpeed;
    this.accS2 = spec.touchSpeed / this.duraS2;
    const r = 0.92 * spec.touchSpeed;
    const a = (0.5 * r * r) / spec.slowDownDistance;
    this.duraS3 = r / a;
    this.distanceS3 = spec.slowDownDistance;
    this.tickNow = 0;
    this.durationS = this.duraS1 + this.duraS2 + this.duraS3;
    this.active = true;
    return this.duraS1 + this.duraS2;
  }

  /** 原版 `tick(t)`：单步最多推进 0.02 s，返回本步真正消耗的时间 */
  tick(dt: number): number {
    const prev = this.tickNow;
    let t = dt > 0.02 ? 0.02 : dt;
    this.tickNow += t;
    if (this.tickNow >= this.durationS) {
      this.tickNow = this.durationS;
      this.active = false;
      t = this.durationS - prev;
    }
    return t;
  }

  /**
   * 原版 `updateLength(ball)`：算出 `leadingSpace`。
   *
   * ⚠️ `cue` 传的是**当前**（活的）母球位置——原版就是这么传的
   *    （`s.updateLength(i.getBallAtIndex(0))`）。
   */
  updateLength(cue: Vec3Like, cueRadius: number): void {
    let e = this.tickNow;
    if (e <= this.duraS1) {
      this.pullback = this.duraS1 === 0 ? 1 : e / this.duraS1;
      this.len = this.gap - power3EaseInOut(this.pullback) * this.distanceS1;
      return;
    }
    this.pullback = 1;
    e -= this.duraS1;
    if (e < this.duraS2) {
      this.len = this.gap - this.distanceS1 + 0.5 * this.accS2 * e * e;
      return;
    }
    const follow = power2EaseOut((e - this.duraS2) / this.duraS3) * this.distanceS3;
    const nx = this.kissPoint.x - cue.x;
    const ny = this.kissPoint.y - cue.y;
    const nz = this.kissPoint.z - cue.z;
    const reach = cueRadius + this.tipRadius;
    const limit = raySphere(
      this.kissDir,
      1,
      { x: nx, y: ny, z: nz },
      nx * nx + ny * ny + nz * nz,
      reach * reach,
    );
    this.len = Math.min(follow, limit);
  }

  /**
   * 一次把一帧的 `dt` 消耗完。
   *
   * 原版是 `for (; s.needsUpdate;) { const t = s.tick(n); n -= t; … }`：
   * `tick` 单步最多 0.02 s，所以要循环。这里把单帧的推进量夹到 **0.25 s**
   * （与物理侧的防大跳上限一致）——切标签页回来时没必要让杆的动画也追一整个 10 s。
   */
  advance(dt: number, cue: Vec3Like, cueRadius: number): boolean {
    if (!this.active) return false;
    let left = Math.min(Math.max(dt, 0), 0.25);
    for (let i = 0; i < 32 && this.active; i++) {
      const used = this.tick(left);
      this.updateLength(cue, cueRadius);
      left -= used;
      if (used <= 0) break;
    }
    return this.active;
  }
}

/**
 * 随挥减速距离（原版 `Ei.getSlowDownDistance`，@111100）。
 *
 * ```js
 * getSlowDownDistance(t, e) { let i = .015 + t * e * .9, s = this._state1.kissToTable; return i > s ? s : i }
 * ```
 * `kissToTable`（`Ci.kissToTable`，@103100）是「杆头从触球点打到台呢为止还能走多远」；
 * 水平出杆时它是无穷大，所以只有抬杆时才会被它限住。
 *
 * @param power      力度 0..1
 * @param ballRadius 球半径
 * @param tipRadius  杆头半径
 * @param elevation  仰角（弧度，正 = 抬杆尾 ⇒ 杆头朝下）
 */
export function slowDownDistance(
  power: number,
  ballRadius: number,
  tipRadius: number,
  elevation: number,
): number {
  const wanted = 0.015 + power * STROKE_ANIM.maxPullbackLen * 0.9;
  // `kissDir.y = -sin(elevation)`：仰角为 0 时 dy = 0 ⇒ kissToTable 无限大
  const dy = -Math.sin(elevation);
  if (dy > -1e-5) return wanted;
  const toTable = (ballRadius - tipRadius) / -dy;
  return wanted > toTable ? toTable : wanted;
}

/** 杆头静止时到球心的距离（原版实测 0.04625 = R + tipR + 0.015） */
export function stickTipDistance(ballRadius: number, tipRadius: number): number {
  return ballRadius + tipRadius - STROKE_ANIM.restLead;
}

// ============================================================================
//  球杆打点限制（原版 `Ci._updateKissProps` + `_correctWorTipAndSupportWithDetection`）
// ============================================================================

/**
 * 一条库边（`.babylon` 库边轮廓的一段）在世界里的**竖直平面**。
 *
 * 原版是 `E.prototype.createCushionWithPts`（`1.chunk.js` @102330 附近）：
 * ```js
 * let o = new Vec3(i, 0, s), l = new Vec3(n, 0, r), h = new Vec3(0,0,0).subVectors(l, o),
 *     c = { plane: new Plane().setWithPointAnd2Dirs(o, h, up), a: o, b: l, ab: h, … }
 * ```
 * `setWithPointAnd2Dirs(p, d1, d2)` 取 `normal = normalize(cross(d1, d2))`、
 * `distance = -dot(normal, p)`；`signedDistance(x) = dot(normal, x) + distance`。
 */
export interface StickCushion {
  /** 线段起点（`a`） */
  readonly a: Vec3Like;
  /** 线段终点（`b`） */
  readonly b: Vec3Like;
  /** `b − a`（`ab`） */
  readonly ab: Vec3Like;
  /** 平面单位法线 */
  readonly normal: Vec3Like;
  /** 平面常数项 */
  readonly d: number;
  /** 该库边顶面高度（原版 `cushionBody.boundsY` = 0.92） */
  readonly topY: number;
}

/** 由「竖直旋成面」的轮廓点对建一条库边（逐字对应 `createCushionWithPts`） */
export function makeCushion(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  topY: number,
): StickCushion {
  const a = { x: ax, y: 0, z: az };
  const b = { x: bx, y: 0, z: bz };
  const ab = { x: b.x - a.x, y: 0, z: b.z - a.z };
  /*
   * ⚠️ 叉乘顺序是 `cross(ab, up)` —— 逐字对应原版
   * `s.crossVectors(e, i)`（`e` = 边方向、`i` = `up`）。
   * 写成 `cross(up, ab)` 会让法线整体反向，而 `signedDistance` 的**符号**
   * 正是 `detect()` 判断「杆头在库边内侧/外侧」的依据 —— 反过来就完全不工作了。
   *
   * 实测（`cross((−2,0,0), (0,1,0)) = (0,0,−2)`）：沿 +X 长库的法线是 `−Z`，
   * 指向台面内侧（台面在 `z < 0.897`），与「台面在多边形内部」自洽。
   */
  const nx = ab.y * 0 - ab.z * 1;
  const ny = ab.z * 0 - ab.x * 0;
  const nz = ab.x * 1 - ab.y * 0;
  const len = Math.hypot(nx, ny, nz) || 1;
  const normal = { x: nx / len, y: ny / len, z: nz / len };
  return { a, b, ab, normal, d: -(normal.x * a.x + normal.y * a.y + normal.z * a.z), topY };
}

/**
 * 由 `CUSHION_BOUNDS` 的扁平点表建出全部库边。
 *
 * 原版 `createCushionData` 就是「点 i → 点 i+1」逐段建、并首尾相接。
 */
export function makeCushions(
  bounds: readonly number[],
  topY: number,
): StickCushion[] {
  const n = bounds.length / 2;
  const out: StickCushion[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push(makeCushion(bounds[2 * i], bounds[2 * i + 1], bounds[2 * j], bounds[2 * j + 1], topY));
  }
  return out;
}

/** 限制求解的输入 */
export interface StickConstraintInput {
  /** 母球球心（原版 `_worTargetPoint`） */
  readonly cue: Vec3Like;
  /** 水平瞄准角（弧度，`0 = +X`，与 `StickPose.aimYaw` 同向） */
  readonly aimYaw: number;
  /** 仰角（弧度，正 = 抬杆尾） */
  readonly elevation: number;
  /** 塞杆的**局部**偏移（`.z` 横向 / `.y` 纵向）；原版 `_locTipPoint` */
  readonly spin: { readonly z: number; readonly y: number };
  /** 球半径 */
  readonly ballRadius: number;
  /** 杆头半径 */
  readonly tipRadius: number;
  /** 杆尾半径 */
  readonly buttRadius: number;
  /** 库边 */
  readonly cushions: readonly StickCushion[];
  /**
   * 除母球之外的球（原版 `_balls` 里 `active && number !== 0` 的那些）。
   *
   * ⚠️ 本工程的 `StickPose` 目前**没有**这份数据（见 `stick.ts` 的说明），
   *    所以实际调用时通常传空数组 —— 也就是**只做了库边限制**。
   */
  readonly others?: readonly { readonly position: Vec3Like; readonly radius: number }[];
}

/** 限制求解的输出 */
export interface StickConstraintResult {
  /** 校正后的**杆头**世界位置（原版 `_worTipPoint`） */
  readonly tip: Vec3Like;
  /** 校正后的**支撑点**世界位置（原版 `_worSupportPoint`） */
  readonly support: Vec3Like;
  /** 杆轴方向（单位向量，由杆头指向支撑点 = 指向球的反方向） */
  readonly dir: Vec3Like;
  /** 校正后杆轴相对水平面的仰角（弧度，正 = 杆尾抬起） */
  readonly elevation: number;
  /** 校正后杆轴的水平方位角（弧度，`0 = +X`） */
  readonly aimYaw: number;
  /** 是否真的触发了校正 */
  readonly corrected: boolean;
  /** 纵向塞杆被夹到圆内之后的实际值 */
  readonly locTipY: number;
  /** 横向塞杆被夹到圆内之后的实际值 */
  readonly locTipZ: number;
  /** `_tipMaxEscape`：杆头还能沿侧向"逃"多远 */
  readonly tipMaxEscape: number;
}

/** 杆头可偏离球心的最大距离（原版 `maxTipOffset`，@103746） */
export function maxTipOffset(ballRadius: number, tipRadius: number, buttRadius: number): number {
  const midRadius = 0.5 * (tipRadius + buttRadius);
  return Math.min(0.6 * ballRadius, 0.99 * (ballRadius - midRadius));
}

/** 原版 `pointOnside(p, cushion)`：`−1` = 在线段起点之外、`1` = 终点之外、`0` = 落在段内 */
function pointOnside(p: Vec3Like, c: StickCushion): number {
  const ax = p.x - c.a.x;
  const az = p.z - c.a.z;
  if (ax * c.ab.x + az * c.ab.z < 0) return -1;
  const bx = p.x - c.b.x;
  const bz = p.z - c.b.z;
  if (bx * c.ab.x + bz * c.ab.z >= 0) return 1;
  return 0;
}

/**
 * 原版 `E.prototype.__detectCushion`：杆轴（从杆头沿 `dir` 射线）打到哪条库边。
 *
 * ```js
 * let r = s.signedDistance(t);
 * if (Math.abs(r) < 1e-5) return i.toi = 0, n.copyFrom(t), 0 === this.pointOnside(n, i);
 * let a = e.dot(s.normal);
 * return !(Math.abs(a) < 1e-5) && (i.toi = -r / a, !(i.toi < 0) &&
 *   (n.scaleVector(i.toi, e).add(t), 0 === this.pointOnside(n, i)))
 * ```
 */
function detectCushion(
  tip: Vec3Like,
  dir: Vec3Like,
  c: StickCushion,
): { toi: number; point: Vec3Like } | null {
  const sd = c.normal.x * tip.x + c.normal.y * tip.y + c.normal.z * tip.z + c.d;
  if (Math.abs(sd) < 1e-5) {
    return pointOnside(tip, c) === 0 ? { toi: 0, point: { x: tip.x, y: tip.y, z: tip.z } } : null;
  }
  const a = dir.x * c.normal.x + dir.y * c.normal.y + dir.z * c.normal.z;
  if (Math.abs(a) < 1e-5) return null;
  const toi = -sd / a;
  if (toi < 0) return null;
  const point = { x: tip.x + dir.x * toi, y: tip.y + dir.y * toi, z: tip.z + dir.z * toi };
  return pointOnside(point, c) === 0 ? { toi, point } : null;
}

/**
 * 原版 `E.prototype.detect`：把「杆轴打到的那条库边」变成一个**接触球**。
 *
 * ```js
 * detect(t, e, i, s) {  // t = 杆头, e = 杆轴方向, i = **杆身中段半径 midRadius**, s = 接触球池
 *   let n = …;                                    // 最近的库边
 *   let r = n.tp, a = this.boundsY + i;            // ← i 是 midRadius，不是球半径！
 *   if (r.y < a) { let t = s.next(); t.reset(r.x, a, r.z, 0); t.escape = a - r.y }
 * }
 * ```
 * 也就是：**杆轴上的那个点如果低于「库边顶面 + 杆身中段半径」，就生成一个
 * 「必须抬这么高」的逃逸量**。`escape` 就是需要抬升的高度；接触球半径是 0。
 * 线上实测：球半径 0.02625、midRadius 0.01 ⇒ 触发高度是 **0.93**（= 0.92 + 0.01）。
 */
function cushionTouch(
  tip: Vec3Like,
  dir: Vec3Like,
  cushions: readonly StickCushion[],
  midRadius: number,
): { escape: number; center: Vec3Like; radius: number } | null {
  let best: { toi: number; point: Vec3Like } | null = null;
  for (const c of cushions) {
    const r = detectCushion(tip, dir, c);
    if (r && (!best || r.toi < best.toi)) best = r;
  }
  if (!best) return null;
  // ⚠️ 原版 `a = this.boundsY + i`，`i` 是调用方传进来的 **midRadius**（不是球半径）
  const yFloor = (cushions[0]?.topY ?? 0.92) + midRadius;
  if (best.point.y >= yFloor) return null;
  return { escape: yFloor - best.point.y, center: { x: best.point.x, y: yFloor, z: best.point.z }, radius: 0 };
}

/**
 * 原版模块级 `_i`（@102020 附近）：**杆身圆柱 vs 一串球的逃逸量**。
 *
 * ```js
 * _i(t, e, i, s, n, r, a, o) {   // t=杆头, e=杆轴, i=接触球池自身, s=侧向单位向量,
 *                                // n=cylinderR, r=ballR, a=候选球, o=输出池
 *   for (…) { u = a[n].position;
 *     if (p.subVectors(t, u), p.dot(e) > 0) continue;      // 球在杆头的"前方" → 不管
 *     d = i.signedDistance(u);
 *     if (Math.abs(d) - (n + r) < -eps) {
 *       _.reset(u.x - normal.x * d, …, sqrt(c − d²));
 *       e2 = u − t; _.escape = _.radius + e2.dot(s);
 *     } }
 * }
 * ```
 * ⚠️ 这里的 `i.signedDistance` 用的是**杆轴那条线**所在的平面（法线 = `axis × up`）；
 *    `s` 是 `cross(normal, axis)` 归一化后的侧向。逐字保留。
 */
function cylinderTouches(
  tip: Vec3Like,
  axis: Vec3Like,
  sideDir: Vec3Like,
  cylinderRadius: number,
  ballRadius: number,
  others: readonly { readonly position: Vec3Like; readonly radius: number }[],
  out: { escape: number; center: Vec3Like; radius: number }[],
): void {
  const reach = cylinderRadius + ballRadius;
  const reachSq = reach * reach;
  for (const b of others) {
    const px = tip.x - b.position.x;
    const py = tip.y - b.position.y;
    const pz = tip.z - b.position.z;
    // `p.dot(e) > 0` ⇒ 球在杆头前方，绕过它不需要抬杆
    if (px * axis.x + py * axis.y + pz * axis.z > 0) continue;
    // `d` = 球心到「杆轴所在竖直平面」的带符号距离
    const d = sideDir.x * b.position.x + sideDir.y * b.position.y + sideDir.z * b.position.z;
    const r = b.radius + cylinderRadius;
    if (Math.abs(d) - r < -1e-5) {
      const center = {
        x: b.position.x - d * sideDir.x,
        y: b.position.y - d * sideDir.y,
        z: b.position.z - d * sideDir.z,
      };
      const radius = Math.sqrt(Math.max(0, reachSq - d * d));
      const ex = b.position.x - tip.x;
      const ey = b.position.y - tip.y;
      const ez = b.position.z - tip.z;
      out.push({
        escape: radius + (ex * sideDir.x + ey * sideDir.y + ez * sideDir.z),
        center,
        radius,
      });
    }
  }
}

/** 绕单位轴把向量转 `angle`（原版用 `Quaternion.setFromAngleAxis` 再 `vectorApplyQuaternion`） */
function rotateAroundAxis(v: Vec3Like, axis: Vec3Like, angle: number): Vec3Like {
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
 * 球杆打点限制（**本文件唯一对外的一步**）。
 *
 * 逐字移植原版 `Ci._updateKissProps` 的 `ANGLE_H → WOR_TRANSFORM → LOC_TIP →
 * WOR_PROJECTION → CORRECTION` 五段，以及 `_correctWorTipAndSupportWithDetection`。
 *
 * ## 原版到底做了什么限制（主人问的「根据真实情况自动调整」）
 *
 * 1. **打点被夹在「球面上的一个圆盘」内**（`LOC_TIP`）：
 *    `|locTip| > maxTipOffset` 时等比缩回半径 `maxTipOffset` 的圆上；
 *    于是「杆头最多只能偏到球面边缘」，塞再大也不会滑出球面。
 * 2. **杆身是一根锥形圆柱**，从杆头（半径 `tipRadius`）延伸到支撑点
 *    （局部 `x = −0.66`、半径 `midRadius = (tip+butt)/2`）。
 * 3. **真实几何检测**（`CORRECTION`）：
 *    - *库边*：把杆轴当成射线，与`CUSHION_BOUNDS` 那条竖直轮廓求交；交点的
 *      `y` 低于「库边顶面 + 杆身半径」时，产生一个「必须抬多少」的逃逸量；
 *    - *其他球*：杆身圆柱与每颗球求最近距离，产生逃逸量与接触球；
 *    - 若所有逃逸量都不超过 `_tipMaxEscape`（杆头还能沿侧向逃的距离），
 *      就**整体侧移**杆头与支撑点；否则**只把杆头侧移 `_tipMaxEscape`，
 *      再绕杆轴所在平面的法线把整根杆转一个角度**（= 抬杆尾/让开）。
 *
 * ⚠️ **逐字 vs 等价**：
 * - `maxTipOffset` / `LOC_TIP` / `detectCushion` / `cylinderTouches` /
 *   两个校正分支的**位置**计算 —— **逐字**；
 * - `WOR_TRANSFORM`（局部正交基）用「由瞄准方向 + 仰角直接构造」得到**同一组基**
 *   （见下），不是逐字抄那 16 个数 —— 理由是原版的 `angleH` 依赖「控制点方位角」，
 *   与本工程的 `aimYaw` 差 π、且 yaw 正负号约定相反，直接翻译极易整体差 90°/镜像；
 * - 旋转用的四元数换成了等价的 `rotateAroundAxis`（罗德里格斯公式）；
 * - 🔴 **朝向不回传**：`aimYaw` / `elevation` 原样返回输入值。
 *   原版把受限后的杆轴角度同时喂给相机（所以原版也是「杆与视线绑定」的），
 *   但本工程的相机会话由 FPC 独立持有；若把杆轴角度写进 `mesh.rotation`，
 *   `tools/verify_fpc.py` 的「球杆 +X 与相机 forward 水平夹角 = 0°」立刻失败
 *   （实测受限后杆轴会被抬到 1.29 rad ≈ 74°，夹角就变成几十度）。
 *   于是本文件只把限制用在**位置**上：杆头该抬就抬、该让就让，朝向仍跟随相机。
 */
export function solveStickConstraint(input: StickConstraintInput): StickConstraintResult {
  const { cue, elevation, ballRadius, tipRadius, buttRadius, cushions } = input;
  const midRadius = 0.5 * (tipRadius + buttRadius);
  const maxOffset = maxTipOffset(ballRadius, tipRadius, buttRadius);

  /*
   * ---- `WOR_TRANSFORM`：局部正交基（等价写法，理由见上）----
   *
   * 原版 `_worTransform` 的**三列**就是这组基（three.js 的 `Matrix4` 是列主序，
   * `pi()` 里 `e[0]/e[4]/e[8]` 恰是第 0 行，所以数组前三个数是第 0 **列**）：
   * ```
   * 列0 = 局部 +X 的世界像  列1 = 局部 +Y 的世界像  列2 = 局部 +Z 的世界像
   * ```
   * 实测（`tools/_stickverts.py` 读 533 个顶点的半径剖面）确定了网格的局部朝向：
   * - `x = −1.4241` 处顶点最大半径 **0.01502**（粗）⇒ 这一端是**杆尾**；
   * - `x = −0.0316` 处最大半径 **0.00520**（细）⇒ 这一端是**杆头**；
   * ⇒ **网格原点在杆尾附近**、局部 **+X 指向杆尾**。
   *
   * 而 `stick.ts` 里网格的 `rotation = (0, −yaw, −elev)`（局部 +X 的世界像 =
   * 相机视线 = **击球方向**）在实测里也对上了（`tools/_stickclip_probe.py` 读世界矩阵）：
   * aim = +X 时 `axis = (+1.0000, 0, 0)`。两条合起来 ⇒ 世界里的
   * 「杆头 → 杆尾」方向 = `+axis`，网格原点（杆尾）在杆头后面 1.46 m。
   *
   * 于是本文件里的 `A` 取**击球方向**（不是杆尾方向）：
   * ```
   * A = (cos(aimYaw)cos(elevation), −sin(elevation), sin(aimYaw)cos(elevation))
   * U = normalize(up − (up·A)A)      局部 +Y 的世界像
   * S = cross(A, U)                  局部 +Z 的世界像（`_locTipPoint` 的横向 +z）
   * tip      = cue + locY·U + locZ·S              局部 (0, locY, locZ)
   * support  = cue + (−0.66)·A + (0.5R + midRadius)·U
   * ```
   * 与原版的一致性已逐项验算：
   * `A.y = −sin(angleV)`、`U = (cosθ·sin(angleV), cos(angleV), −sinθ·sin(angleV))`
   * （`θ` = 控制点方位角 = `aimYaw + π`），而 `_locSupportPoint = (−0.66, bY, 0)`
   * 让支撑点落在 `kissDir` 正方向上 —— 这正是「杆尾在击球方向的反面」。
   */
  const ce = Math.cos(elevation);
  const se = Math.sin(elevation);
  const ax = Math.cos(input.aimYaw);
  const az = Math.sin(input.aimYaw);
  const A = { x: ax * ce, y: -se, z: az * ce };
  // `U`：把世界 up 相对 `A` 正交化 ⇒ 局部 +Y 的世界像
  const upRaw = { x: 0, y: 1, z: 0 };
  const upDotA = upRaw.x * A.x + upRaw.y * A.y + upRaw.z * A.z;
  const U = normalize({
    x: upRaw.x - upDotA * A.x,
    y: upRaw.y - upDotA * A.y,
    z: upRaw.z - upDotA * A.z,
  });
  // `S`：局部 +Z 的世界像（横向，`_locTipPoint.z` 的方向）
  const S = cross(A, U);
  const xform = (lx: number, ly: number, lz: number): Vec3Like => ({
    x: cue.x + lx * A.x + ly * U.x + lz * S.x,
    y: cue.y + lx * A.y + ly * U.y + lz * S.y,
    z: cue.z + lx * A.z + ly * U.z + lz * S.z,
  });

  // ---- `LOC_TIP`：把打点缩回半径 `maxTipOffset` 的圆内 ----
  let locZ = input.spin.z;
  let locY = input.spin.y;
  const maxSq = maxOffset * maxOffset;
  if (locZ * locZ + locY * locY > maxSq) {
    const a = Math.atan2(locY, locZ);
    locZ = maxOffset * Math.cos(a);
    locY = maxOffset * Math.sin(a);
  }
  // 原版同一段：`_tipMaxEscape = sqrt(maxTipOffsetSq − z²) − y`
  const tipMaxEscape = Math.sqrt(Math.max(0, maxSq - locZ * locZ)) - locY;

  // ---- `WOR_PROJECTION` ----
  let tip = xform(0, locY, locZ);
  // 支撑点在局部 −X 侧（原版 `_locSupportPoint.x = −0.66`）
  let support = xform(-0.66, 0.5 * ballRadius + midRadius, 0);

  // ---- `CORRECTION` ----
  const axis0 = normalize(sub(support, tip));
  const up = { x: 0, y: 1, z: 0 };
  const normalRaw = cross(axis0, up);
  const normalLen = length(normalRaw);
  let corrected = false;
  if (normalLen > 1e-5) {
    const normal = {
      x: normalRaw.x / normalLen,
      y: normalRaw.y / normalLen,
      z: normalRaw.z / normalLen,
    };
    const touches: { escape: number; center: Vec3Like; radius: number }[] = [];
    const ct = cushionTouch(tip, axis0, cushions, midRadius);
    if (ct) touches.push(ct);
    if (input.others && input.others.length > 0) {
      const side = normalize(cross(normal, sub(support, tip)));
      cylinderTouches(tip, axis0, side, midRadius, ballRadius, input.others, touches);
    }

    if (touches.length > 0) {
      corrected = true;
      let maxEscape = 0;
      for (const t of touches) if (t.escape > maxEscape) maxEscape = t.escape;
      const side = normalize(cross(normal, sub(support, tip)));
      if (maxEscape - tipMaxEscape <= 1e-5) {
        // 分支 A：整体侧移
        tip = { x: tip.x + side.x * maxEscape, y: tip.y + side.y * maxEscape, z: tip.z + side.z * maxEscape };
        support = {
          x: support.x + side.x * maxEscape,
          y: support.y + side.y * maxEscape,
          z: support.z + side.z * maxEscape,
        };
      } else {
        // 分支 B：杆头侧移 `_tipMaxEscape`，再把整根杆绕 `normal` 转开
        const e = tipMaxEscape;
        if (e > 1e-5) tip = { x: tip.x + side.x * e, y: tip.y + side.y * e, z: tip.z + side.z * e };
        let a = 0.5 * Math.PI;
        for (const t of touches) {
          const ox = t.center.x - tip.x;
          const oy = t.center.y - tip.y;
          const oz = t.center.z - tip.z;
          const ol = Math.hypot(ox, oy, oz) || 1;
          const sinPart = Math.asin(clampNum(t.radius / ol, -1, 1));
          const cosPart = Math.acos(clampNum(oy / ol, -1, 1));
          const s = sinPart - cosPart;
          if (s < a) a = s;
        }
        const l = sub(support, tip);
        const rotated = rotateAroundAxis(l, normal, -a);
        support = {
          x: tip.x - 0.66 * rotated.x,
          y: tip.y - 0.66 * rotated.y,
          z: tip.z - 0.66 * rotated.z,
        };
      }
    }
  }

  const dir = normalize(sub(support, tip));
  return {
    tip,
    support,
    dir,
    /*
     * ⚠️ 摆姿用的两个角**始终等于输入的瞄准角**（这里原样回传）。
     *
     * 理由（`tools/verify_fpc.py` 是这条的护栏）：
     * 「球杆局部 +X 与相机 forward 的水平夹角 = 0°」是本工程**故意保留**的
     * 一条硬约束（原版线上实测 0.000°，主人上一轮报过的
     * 「俯身瞄准时球杆没和视角绑定」修的就是它）。
     * 而受限之后的杆轴 `dir` 为了躲库边会被抬高几十度（实测 1.29 rad ≈ 74°），
     * 若把 `dir` 反解成角度写进 `mesh.rotation`，夹角立刻变成几十度 —— 那正是
     * 上一轮修好的 bug 被重新打开。
     *
     * ⇒ 分工：
     * - **位置**用受限几何（`tip` + `dir·leadingSpace`，见 `stick.ts`），
     *   杆头该抬就抬、该让就让；
     * - **朝向**仍然忠实跟随相机（`aimYaw` / `elevation` 原样返回）。
     *
     * 视觉上「杆看起来还指着球、但整体抬高让开库边」正是原版的观感；
     * 物理出杆方向由 `sim-core` 的 `buildStrokeVars` 从 `ShotParams` 得到，
     * 与本文件的角度无关（本文件只影响画面）。
     */
    elevation,
    aimYaw: input.aimYaw,
    corrected,
    locTipY: locY,
    locTipZ: locZ,
    tipMaxEscape,
  };
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sub(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3Like, b: Vec3Like): Vec3Like {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length(a: Vec3Like): number {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize(a: Vec3Like): Vec3Like {
  const l = length(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
