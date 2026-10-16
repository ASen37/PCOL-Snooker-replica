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
  /**
   * **横向**让位量（世界向量，= `side · maxEscape` 或 `side · _tipMaxEscape`）。
   *
   * 🔴 为什么需要单独暴露它：`_worTipPoint` 的**纵向**分量（沿击球方向）不能动
   *    —— 球杆网格的局部 +X 必须与相机视线对齐（`tools/verify_fpc.py` 的 0.000°），
   *    所以 `stick.ts` 只能把**横向**那一份加到摆杆锚点上。
   *    若把 `tip` 的纵向分量也加进去，杆会顺着视线挪进母球里（实测 `tipToCue`
   *    会从 0.04625 掉到 0.01575）。
   */
  readonly shift: Vec3Like;
  /** 校正后的**支撑点**世界位置（原版 `_worSupportPoint`） */
  readonly support: Vec3Like;
  /** 杆轴方向（单位向量，由杆头指向支撑点 = 指向球的反方向） */
  readonly dir: Vec3Like;
  /** 校正后杆轴相对水平面的仰角（弧度，正 = 杆尾抬起） */
  readonly elevation: number;
  /** 校正后杆轴的水平方位角（弧度，`0 = +X`） */
  readonly aimYaw: number;
  /**
   * **摆姿用的**水平角（受限后；`stick.ts` 的 `mesh.rotation.y = −poseYaw`）。
   *
   * 🔴 2026-11 解冻项：原版 `Ei.updateAnimation`（`1.pretty.js` @3527）是拿
   * **受限后的** `kissDir` 反解角度的：
   * ```js
   * const t = this.getKissDir();          // ← 已被 _correctWorTipAndSupportWithDetection 改过
   * n.y = Math.atan2(t.x, t.z) - .5*π;    // 杆的水平角
   * n.z = Math.asin(t.y);                 // 杆的俯仰角
   * ```
   * 而 `Ei.update()` 又把 `rotationZ1 = animatedRotation.z` **灌给相机**
   * （@3976 `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`）
   * ⇒ 原版**允许杆轴在让位时偏离瞄准方向**，相机俯仰也跟着走。
   *
   * ## 为什么用「增量」而不是直接反解
   *
   * 直接反解 `asin(dir.y)` 会**改变未触发修正时的姿态**：`dir` 由
   * `support − tip` 构造，本身带 `0.5R + midRadius` 的抬升分量（实测无加塞、平杆时
   * `dir.y = 0.035` ⇒ 反解出 2.0°，而输入的 `elevation = 0`）。
   * 那个偏差是原版固有的，但本工程的历史护栏（`verify_fpc.py` 的 0.000°）
   * 已经钉在「未修正时 = 输入角」上。
   * ⇒ 这里取**相对增量**：`poseElevation = elevation + (受限仰角 − 基准仰角)`，
   * 于是「未触发修正 ⇒ 逐位等于输入角」，而修正量如实反映几何变化。
   */
  readonly poseYaw: number;
  /** **摆姿用的**仰角（受限后；未触发修正时逐位等于 `elevation`）。见 `poseYaw`。 */
  readonly poseElevation: number;
  /** 是否真的触发了校正 */
  readonly corrected: boolean;
  /** 纵向塞杆被夹到圆内之后的实际值 */
  readonly locTipY: number;
  /** 横向塞杆被夹到圆内之后的实际值 */
  readonly locTipZ: number;
  /** `_tipMaxEscape`：杆头还能沿侧向"逃"多远 */
  readonly tipMaxEscape: number;
}

/**
 * 球杆姿态的**自适应平滑**。
 *
 * 逐字对应原版两段代码：
 *
 * ```js
 * // Ci._correctWorTipAndSupportWithDetection 末尾（@3506）
 * if (this._correctWorTipAndSupportWithDetection()) {
 *   let t = 1 - Math.abs(a.y - this.lstWorSupportY) / .03;
 *   t < .5 && (t = .5), this._lerpFactor > t && (this._lerpFactor *= t)
 * }
 * this.lstWorSupportY = a.y
 * // Ci.updateAnimation（@3517）
 * if (1 !== this._lerpFactor) {
 *   if (!((this._lerpFactor += .05) > .99)) { 逐帧 lerp 到目标姿态 }
 *   this._lerpFactor = 1
 * }
 * ```
 *
 * 也就是「**变化越猛、插值越慢**」：支撑点每帧位移越大，`t` 越小（下限 `0.5`），
 * `_lerpFactor` 被乘小 ⇒ 下一帧只走一小步；随后每帧 `+0.05` 恢复，直到 1（无延迟）。
 *
 * ## 为什么必须有它
 *
 * 让位角是「取最小可行角」求出来的，而可行性判据里有**几何开关**
 * （球落到杆尖前方就跳过检测、杆身高过库边顶就跳过库边检测）
 * ⇒ 解在位形上不是连续的（实测最大相邻跳变 **2.95°**）。
 * 原版用连续解析式 + 这层平滑，所以观感是连续的。
 *
 * ## 它同时服务杆与相机
 *
 * 原版把平滑后的 `animatedRotation.z` 既用于渲染杆、又灌给相机头
 * （`Ei.update()` @3976）⇒ 两者永远是**同一个值**。本工程照此：
 * `stick.render()` 用 `yaw/elevation` 摆姿，`StickHandle.posePitch` 把 `elevation`
 * 交给 FPC。若只用原始解，会出现「杆滑过去了、视角还停在原地」的错位。
 */
export class PoseSmoother {
  /** 平滑后的水平角（弧度，`stick.ts` 的 `mesh.rotation.y = −yaw`） */
  yaw = 0;
  /** 平滑后的俯仰角（弧度，`mesh.rotation.z = −elevation`） */
  elevation = 0;
  /** 平滑后的**杆头世界位置**（`stick.ts` 的摆姿锚点） */
  tipX = 0;
  tipY = 0;
  tipZ = 0;
  /** 平滑后的**击球方向**（单位向量，= `−dir`，`dir` 是杆头 → 杆尾） */
  aimX = -1;
  aimY = 0;
  aimZ = 0;

  /** 原版 `_lerpFactor` */
  private lerp = 1;
  /** 原版 `lstWorSupportY` */
  private lstSupportY = 0;
  /** 上一帧**目标**俯仰（用来量目标的帧间变化，见 `update()` 的说明） */
  private lstPoseElevation = 0;
  /** 上一帧的 `corrected`（用来检测「修正 ↔ 未修正」的翻转帧） */
  private lstCorrected = false;
  /** 首次（或重新可见）时直接吸附，不从 0 淡入 */
  private inited = false;

  /** 复位：下次 `update()` 直接吸附到目标姿态 */
  reset(): void {
    this.inited = false;
    this.lerp = 1;
  }

  /**
   * 每帧在解出受限几何之后调用一次。
   *
   * @param poseYaw       当帧解出来的摆姿水平角
   * @param poseElevation 当帧解出来的摆姿俯仰角
   * @param supportY      当帧解出来的支撑点世界 y（原版用它衡量「变化多猛」）
   * @param corrected     当帧是否真的触发了让位
   * @param tip           当帧解出来的**杆头世界位置**（`solveStickConstraint` 的 `tip`）
   * @param aimX/aimY/aimZ 当帧的**击球方向**（= `−dir`，`dir` 是杆头 → 杆尾）
   *
   * 🔴 **位置与方向也必须平滑**（2026-11 主人报「抬杆是瞬时的」）。
   *    原版 `Ci.updateAnimation`（@3517）里 `_lerpFactor` 是**同时**作用在
   *    `animatedPosition` 与 `animatedRotation` 上的：
   * ```js
   * i.x += (r.x - i.x) * this._lerpFactor;   // animatedPosition ← 目标位置
   * s.x += (n.x - s.x) * this._lerpFactor;   // animatedRotation ← 目标角度
   * ```
   *    只平滑角度是不够的：让位时 `solved.dir` 会突跳，而网格位置是由它算出来的
   *    ⇒ 朝向在慢慢转、**位置已经跳完了**，看上去就是「杆瞬间被抬起来」。
   */
  update(
    poseYaw: number,
    poseElevation: number,
    supportY: number,
    corrected: boolean,
    tip: Vec3Like,
    aimX: number,
    aimY: number,
    aimZ: number,
  ): void {
    /*
     * ⚠️ 阻尼在 **`corrected` 状态翻转**时也必须生效。
     *
     * 原版只在 `corrected === true` 那一支里降 `_lerpFactor`。我们的实测跳变却**正好发生在
     * 「修正 → 未修正」的切换帧**（贴库旋转序列 i=357→358：`poseElevation` 从 8.67° 掉到
     * 0.096°，而那一帧 `corrected` 已经变 false ⇒ 旧写法整段跳过阻尼 ⇒ 直接吸附 ⇒ 跳）。
     *
     * 只在「已修正」或「刚翻转」时阻尼 ⇒ 常态鼠标转动（`corrected` 恒 false、不翻转）
     * **完全不受影响**，跟手感与原版一致。
     */
    const flipped = corrected !== this.lstCorrected;
    this.lstCorrected = corrected;
    if (corrected || flipped) {
      /*
       * 🔴 判据是**目标自身的帧间变化**，不是「目标与当前平滑值之差」。
       *
       * 后者等价于一个低通滤波器 ⇒ 连**正常转动视角**也会被拖慢（跟手感没了）。
       * 原版用 `lstWorSupportY`（支撑点 y 的帧间变化）正是这个道理：只在目标**突变**时阻尼。
       *
       * 我们额外把 `poseElevation` 的变化也算进来（取两者中更保守的）：
       * 实测的跳变直接体现在**角度**上（贴库旋转 360 帧里逐帧最大 2.95°），
       * 而那一刻 `support.y` 未必同步跳 —— 只看 `supportY` 会漏掉（用 0.5 下限时实测仍有 1.11°/帧）。
       *
       * 阈值 `0.05 rad ≈ 2.9°`：正常鼠标转动（约 0.5°/帧）只会被轻微阻尼（`t ≈ 0.83`），
       * 而 2.95° 的突变会直接压到下限 `0.2`。
       */
      const dElev = Math.abs(poseElevation - this.lstPoseElevation);
      const dSupp = Math.abs(supportY - this.lstSupportY);
      let t = Math.min(1 - dElev / 0.05, 1 - dSupp / 0.03);
      /*
       * 下限取 **0.2**，不是原版的 `0.5`（**有意偏离**）。
       *
       * 原版 `0.5` 够用是因为它的让位角来自**连续解析式**、本来就不跳；
       * 我们的解是「取最小可行角」求出来的，而可行性判据里有几何开关
       * （球落到杆尖前方就跳过检测、杆身高过库边顶就跳过库边检测）。
       * 用 `0.5` 时首帧仍走掉一半（主人反馈「明显阶梯」）；`0.2` 后首帧只走 20%。
       * 随后按 `+0.05`/帧恢复 ⇒ 约 `0.55 s` 回到完全跟手（稳态 `lerp === 1`，零延迟）。
       */
      const floor = 0.2;
      if (t < floor) t = floor;
      if (this.lerp > t) this.lerp *= t;
    }
    this.lstSupportY = supportY;
    this.lstPoseElevation = poseElevation;

    if (!this.inited) {
      this.inited = true;
      this.lerp = 1;
      this.yaw = poseYaw;
      this.elevation = poseElevation;
      this.tipX = tip.x;
      this.tipY = tip.y;
      this.tipZ = tip.z;
      this.aimX = aimX;
      this.aimY = aimY;
      this.aimZ = aimZ;
    } else if (this.lerp < 1) {
      this.lerp = Math.min(1, this.lerp + 0.05);
      const k = this.lerp;
      this.yaw += (poseYaw - this.yaw) * k;
      this.elevation += (poseElevation - this.elevation) * k;
      this.tipX += (tip.x - this.tipX) * k;
      this.tipY += (tip.y - this.tipY) * k;
      this.tipZ += (tip.z - this.tipZ) * k;
      // 方向 lerp 后必须重新归一化（两个方向接近相反时中间会经过零向量）
      const nx = this.aimX + (aimX - this.aimX) * k;
      const ny = this.aimY + (aimY - this.aimY) * k;
      const nz = this.aimZ + (aimZ - this.aimZ) * k;
      const len = Math.hypot(nx, ny, nz) || 1;
      this.aimX = nx / len;
      this.aimY = ny / len;
      this.aimZ = nz / len;
    } else {
      this.yaw = poseYaw;
      this.elevation = poseElevation;
      this.tipX = tip.x;
      this.tipY = tip.y;
      this.tipZ = tip.z;
      this.aimX = aimX;
      this.aimY = aimY;
      this.aimZ = aimZ;
    }
  }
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
  /** **过杆轴的竖直平面法向** `normalize(cross(axis, up))` —— 用来算 `d` 与截面圆的圆心 */
  normal: Vec3Like,
  /** **侧向单位向量** `normalize(cross(normal, axis))` —— `escape` 必须投到**它**上面 */
  side: Vec3Like,
  cylinderRadius: number,
  ballRadius: number,
  others: readonly { readonly position: Vec3Like; readonly radius: number }[],
  out: { escape: number; center: Vec3Like; radius: number }[],
  /**
   * **杆身长度**（沿 `axis`，从杆头量到杆尾）。
   *
   * 🔴 2026-11 新增参数（主人报「**没有障碍球时杆也会抬起一下**」）。
   *
   * 原来这里只判「球在杆头**前方**就跳过」（原版 @3359 的 `p.dot(e) > 0`），
   * 剩下的球一律按**无限长直线**处理 —— 于是**杆尾之外**（母球**侧后方**）的球，
   * 只要离杆轴的**离面距离** `|d|` 小于半径和，就会被当成障碍、把杆抬起来。
   * 主人截图里的位形正是这样：黄球在左、棕球在右，两颗都在**母球侧后方**、
   * 根本不在杆身路上，杆却抬了一下。
   *
   * 杆身是**有限长**的（`rendersClear` 判「能不能过去」时用的就是有限线段），
   * 两个口径必须一致 ⇒ 这里补上「超出杆尾就跳过」。
   */
  axisLength: number,
): void {
  const reach = cylinderRadius + ballRadius;
  const reachSq = reach * reach;
  for (const b of others) {
    const px = tip.x - b.position.x;
    const py = tip.y - b.position.y;
    const pz = tip.z - b.position.z;
    /*
     * `p = tip − ballPos`；`p·axis` 是球沿「杆头 → 杆尾」方向的投影：
     *  - `> 0`   ⇒ 球在杆头**前方**（击球方向那一侧）⇒ 绕过它不需要抬杆（原版 `p.dot(e) > 0`）；
     *  - `< −L`  ⇒ 球在**杆尾之外**（母球侧后方）⇒ 杆身根本够不到它。
     *
     * 🔴 第二个条件是 2026-11 补的（主人报「**没有障碍球时杆也会抬起一下**」）：
     *    原来只有第一条，其余一律按**无限长直线**处理 ⇒ 侧后方的球只要离杆轴近
     *    就会被当成障碍。截图里的位形正是如此（黄球棕球都在母球侧后方，杆却抬了）。
     */
    const along = px * axis.x + py * axis.y + pz * axis.z;
    if (along > 0) continue;
    if (-along > axisLength) continue;
    // `d` = 球心到「过杆轴、法向为 `normal` 的竖直平面」的带符号距离。
    //
    // 🔴 2026-11 父代理修正：原来写的是 `sideDir·b.position`（**绝对坐标**点乘），
    //    那只在「杆头恰好在原点」时才等于距离；更糟的是当时传进来的还是
    //    `cross(normal, 杆轴)` —— 对水平杆轴而言它是**竖直的**（≈ ±up），
    //    于是 `d` 退化成「球心的 y 坐标」≈ 0.906，`|d| − r` 恒为正 ⇒
    //    **这条限制从来没有触发过**（主人实测「杆身路上有球还是穿模」正是这个）。
    //    正确做法：用**过杆轴竖直平面的法向**，并且距离要**相对杆头**。
    //
    // 🔴 2026-11 第二个修正（「球杆在球的右侧还是穿模」的根因）：**`escape` 的投影向量错了**。
    //    原版 `_i`（`1.pretty.js` @3359-3363）用**两个不同的向量**：
    // ```js
    // d = i.signedDistance(u)                      // 球心到平面的带符号距离（用 normal）
    // _.reset(u − N·d, sqrt(h² − d²))              // 截面圆：圆心 = 球心在平面上的投影
    // e2 = _.center − t;  _.escape = _.radius + e2.dot(s)   // ← 投到 s = cross(N, axis)
    // ```
    //    我们此前把 `escape` 投到了 `normal` 上。因为 `(ball − tip)·N ≡ d`，于是
    //    `escape_我们 = sqrt(h² − d²) + d = R + d`（**错**），而正确值是 `R + a2`
    //    （`a2 = (center − tip)·side`，≈ 竖直分量）。
    //
    //    这一个符号错误派生出两种失败，**都只发生在 `d < 0` 那一侧**：
    //    1. `d < 0` 时 `R + d` 偏小 ⇒ 本该公司旋转移开却走了平移分支，位移量不足；
    //    2. `d ≤ −R` 时 `escape ≤ 0` ⇒ `maxEscape` 保持 0 ⇒ **空转**
    //       （`corrected === true` 但几何逐位不变）—— 「检测说修了、画面照穿」。
    //
    //    实测（子代理网格 5 yaw × 61 x × 45 z、2519 个触发位形）：画面杆仍穿
    //    **692 / 2519 = 27.5%**，其中「平移」277 个（最坏 −13.00 mm）、
    //    「空转」415 个（最坏 −10.20 mm）；**真进了旋转分支的 1827 个一次都没穿**。
    //    `aim = +X` 时 `N = (0,0,−1)` ⇒ `d < 0 ⟺ ball.z > 0`，而 `+Z` 正是玩家
    //    面向 +X 时的**右手侧** ⇒ 与主人「球杆在球的**右侧**的时候还是会穿模」逐字吻合。
    const d =
      normal.x * (b.position.x - tip.x) +
      normal.y * (b.position.y - tip.y) +
      normal.z * (b.position.z - tip.z);
    const r = b.radius + cylinderRadius;
    if (Math.abs(d) - r < -1e-5) {
      const center = {
        x: b.position.x - d * normal.x,
        y: b.position.y - d * normal.y,
        z: b.position.z - d * normal.z,
      };
      const radius = Math.sqrt(Math.max(0, reachSq - d * d));
      /*
       * `escape` 投到 `side` 上。等价于 `(b.position − tip)·side`（因为 `side ⊥ normal`
       * 且 `center = b.position − d·normal`），但写成 `(center − tip)` 才是原版的字面式子。
       */
      const ex = center.x - tip.x;
      const ey = center.y - tip.y;
      const ez = center.z - tip.z;
      out.push({
        escape: radius + (ex * side.x + ey * side.y + ez * side.z),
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
  /** 横向让位量（见 `StickConstraintResult.shift`） */
  let shift: Vec3Like = { x: 0, y: 0, z: 0 };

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
    /*
     * `side` = **侧向单位向量** `normalize(cross(normal, 杆轴))`。
     *
     * ⚠️ 用**未修正、未侧移**的 `axis0` 算（原版 @3359 的 `d = crossVectors(c.normal, l)`，
     *    而那个 `l` 是函数开头就算好的、之后再没变过）。
     *
     * ⚠️ 它必须**同时**用于两处：`cylinderTouches` 里 `escape` 的投影、以及分支 A 的平移方向
     *    —— 原版就是同一个 `d`（@3363 投影 + @3563 `d.scale(e)`）。
     */
    const side = normalize(cross(normal, axis0));
    const touches: { escape: number; center: Vec3Like; radius: number }[] = [];
    const ct = cushionTouch(tip, axis0, cushions, midRadius);
    if (ct) touches.push(ct);
    if (input.others && input.others.length > 0) {
      /*
       * `axisLen` = **杆身全长**（杆头 → 杆尾），用来排除「杆尾之外的球」。
       *
       * ⚠️ 不能用 `|support − tip|`：`support` 是**支撑点/锚点**（≈ `STICK_ANCHOR_ARM = 0.66`），
       *    只是杆身的一小段，用它会把杆**后半段**的球漏检 ⇒ 实测网格扫描立刻复发穿模。
       *    再加一个球半径的余量（球心略超出杆尾时杆身仍可能碰到它）。
       */
      const axisLen = STICK_FULL_LEN + ballRadius;
      cylinderTouches(tip, axis0, normal, side, midRadius, ballRadius, input.others, touches, axisLen);
    }

    if (touches.length > 0) {
      corrected = true;
      let maxEscape = 0;
      for (const t of touches) if (t.escape > maxEscape) maxEscape = t.escape;
      /*
       * ---- Fix 2：分支 A（平移）也必须过「画面口径」的准入 ----
       *
       * 🔴 2026-11：子代理网格实测（5 yaw × 61 x × 45 z、2519 个触发位形）显示
       * **穿模 100% 落在两条不校验画面的路上**：
       * - 「平移」277 个（最坏 −13.00 mm）；
       * - 「空转」415 个（`maxEscape === 0`，几何逐位不变却报 `corrected === true`，最坏 −10.20 mm）；
       * - 而真进了旋转分支的 1827 个 —— **一次都没穿**。
       *
       * 根因是「内部杆轴」与「画面杆朝向」差 2.0067°（见 `docs/10` §30.9 与 §31）：
       * 内部算「刚好相切」时，画面上那根杆还差 51.32 mm 才让开。
       * 所以平移够不够**不能只看 `_tipMaxEscape`**，必须按画面几何实测一次；
       * 不够就升级到旋转分支（那里有 `rendersClear` 的完整校验）。
       *
       * `rendersClear(0, …)` 正好就是「分支 A 落地后的画面杆」判据 ——
       * 分支 A 不改 `dir`、也不改摆姿角，等价于转角 0。
       *
       * ⚠️ `maxEscape > 1e-5` 这一条专门挡「空转」：`escape ≤ 0` 时 `maxEscape` 保持 0，
       *    照旧逻辑会「平移 0 米」并宣告修好。现在它落到旋转分支去真正解决。
       *
       * ## 🔴 2026-11 第二轮：侧移量**不再是固定的 `_tipMaxEscape`** ——
       *    那正是「首次接触障碍时像瞬时位移」（主人实测）的根因。
       *
       * 位形：母球台心、障碍球在 −X 0.35 m、球心同高、每帧 0.2° 转过去。
       * 改动前实现（分支 A 用 `maxEscape`、分支 B 用**满格** `tipMaxEscape`）实测：
       *
       * | 帧 | `escape` | 走哪支 | 画面杆尖位移 |
       * |---|---|---|---|
       * | 6.0° | 未触发 | — | 0.144 mm |
       * | **5.8°（首次接触）** | 7.94 mm | **分支 B** | **15.751 mm** |
       * | 5.6° | 12.15 mm | 分支 B | … |
       * | 3.6° 之后 | ≥ `tipMaxEscape` | 分支 B | 0.14 mm |
       *
       * `PoseSmoother` 只能把它压到 52.5%（8.282 mm）⇒「一跳一格」仍然看得见。
       *
       * **为什么 5.8° 会落到分支 B**：`escape` = 7.94 mm **小于** `tipMaxEscape` = 15.75 mm
       * ⇒ 本该走分支 A（平移 `escape`，连续）；但分支 A 还额外要求
       * `rendersClear(0, …)` 通过（上一轮为防「平移不够」加的准入）⇒ 那一位形没过
       * ⇒ 落到分支 B，而分支 B 无条件侧移**满格** ⇒ 一帧跳 15.75 mm。
       *
       * **修法**：侧移量一律取 `min(max(escape, 0), tipMaxEscape)`
       * （原版 @3565 是 `(e = this._tipMaxEscape) > ε && (n.x += e*d.x, …)`）。
       * `escape` 本身是位形的**连续**函数，于是：
       * - `escape ≤ tipMaxEscape`（分支 A 区间）⇒ 平移量 = `escape`（与旧行为逐位相同）；
       * - `escape > tipMaxEscape`（分支 B 区间）⇒ 平移量 = `tipMaxEscape`（与旧行为相同）；
       * - **跨过阈值时两侧都是 `tipMaxEscape`** ⇒ 台阶消失，位移随位形**连续**长起来。
       *
       * `escape ≤ 0` 时 `max(escape, 0)` = 0 ⇒ 不反向让开，交给旋转分支
       * （与 `d.scale(0)` 的原版语义一致；原版那样是**空转**，本工程靠
       *  `rendersClear` 的旋转兜住，「不许空转」护栏仍然通过）。
       *
       * ## 🔴 还有最后一段台阶：`escape` 在检测边界上**不为 0**
       *
       * 上面那个 `step` 仍然是 `escape` 的函数，而实测 5.8°→5.4°：
       *
       * | 帧 | `escape` | `step` | 画面杆尖位移 |
       * |---|---|---|---|
       * | 5.8° | 0（未检出） | 0 | 0.762 mm |
       * | 5.6° | 0（未检出） | 0 | 0.519 mm |
       * | **5.4°** | **2.94 mm** | **2.94 mm** | **2.946 mm** ← 剩下这一段 |
       *
       * `escape` 是「球的**截面圆**与过杆轴平面相交」的判据（原版 @3360），
       * 它**在检测边界上并不为 0** —— 球从不同方向压进来时边界值可以从 `0.29h`
       * 一直到 `2h`（`h = ballRadius + midRadius`）。
       * 于是 `step` 在边界处从 0 直接起跳到几毫米。
       *
       * ## 唯一同时满足「连续」与「不许空转」的写法：二分出**最小可行系数**
       *
       * 取 `blend ∈ [0,1]`，同时缩放**侧移量与转角**：
       * ```
       * 侧移量 = blend · min(max(escape, 0), _tipMaxEscape)
       * 转角   = blend · minimalClearRotation(侧移后的杆头, …)
       * ```
       * - `blend = 0` ⇒ 画面**逐位退回未受限姿态**（刚接触、本来就不该动）；
       * - `blend = 1` ⇒ 与原版**逐位相同**（让开程度不退化）。
       *
       * `blend` 由**二分**求出：从 0 往上找 `[0,1]` 里**最小的、落地后真的让开**的系数，
       * 判据就是 `rendersClear`（与分支 A/B、与网格扫描**完全同一套画面几何**）。
       * 于是：
       * - 刚接触 ⇒ 只需极小系数就能让开 ⇒ 位移 ≈ 0（实测 5.8° 那一帧 **0.762 mm**，
       *   与未接触帧的 **0.144 mm** 同一量级；修复前是 **15.751 mm**）；
       * - 越压越深 ⇒ 需要的系数单调长起来 ⇒ 位移**连续**（实测最大逐帧 2.95 mm，
       *   而修复前是 **15.751 mm**）；
       * - 深位形 ⇒ `blend = 1` ⇒ **与原版逐位相同**，让开程度一点不少
       *   （0° 的 `|shift|` 仍是满格 `_tipMaxEscape`）。
       *
       * 「不许空转」仍然成立：真的碰到（`touches.length > 0`）而 `rendersClear(0)` 不过
       * ⇒ `blend > 0` ⇒ `shift` 与转角至少有一项变化。
       *
       * ⚠️ 这个二分是 20 次 `rendersClear`，而 `rendersClear` 内部还有
       *    `minimalClearRotation`（只在 `blend > 0` 时各算一次）。
       *    代价可以接受：只在**真的触发接触**时跑，实测单帧 < 10 ms。
       */
      /*
       * `cap` = 原版语义的让位量上界：`min(max(escape, 0), _tipMaxEscape)`。
       * - `escape ≤ tipMaxEscape` ⇒ `cap = escape`（原版分支 A 的平移量）；
       * - `escape > tipMaxEscape` ⇒ `cap = tipMaxEscape`（原版分支 B 的平移量）；
       * - `escape ≤ 0` ⇒ `cap = 0`（原版 `d.scale(0)`，不反向让开）。
       * `blend = 1` 时落地结果与原版**逐位相同**；`blend` 只是把它连续铺开。
       */
      const capStep = Math.min(Math.max(maxEscape, 0), tipMaxEscape);
      const tipAt = (f: number) => ({
        x: tip.x + side.x * capStep * f,
        y: tip.y + side.y * capStep * f,
        z: tip.z + side.z * capStep * f,
      });
      const clearsAt = (f: number): boolean => {
        const tp = tipAt(f);
        /*
         * `f = 0` 就是**未受限姿态**：此刻 `rendersClear(0)` 必然为假
         * （测试只有真的碰到才进这一支），所以「系数 0 能不能过」= 能不能靠**纯转角**让开。
         */
        if (f <= 1e-12) {
          const angOnly = minimalClearRotation(
            input,
            tip,
            tp,
            support,
            normal,
            axis0,
            input.aimYaw,
            elevation,
            touches,
          );
          return angOnly !== 0;
        }
        // 分支 A（纯平移、不转角）
        if (rendersClear(0, input, tip, tp, support, normal, axis0, input.aimYaw, elevation)) {
          return true;
        }
        // 分支 B（侧移 + 最小可行转角）
        const ang = minimalClearRotation(
          input,
          tip,
          tp,
          support,
          normal,
          axis0,
          input.aimYaw,
          elevation,
          touches,
        );
        return (
          ang !== 0 &&
          rendersClear(ang, input, tip, tp, support, normal, axis0, input.aimYaw, elevation)
        );
      };
      let blend = 1;
      if (!clearsAt(1)) {
        let lo = 0;
        let hi = 1;
        if (clearsAt(0)) {
          blend = 0;
        } else {
          for (let k = 0; k < 20; k += 1) {
            const mid = 0.5 * (lo + hi);
            if (clearsAt(mid)) hi = mid;
            else lo = mid;
          }
          blend = hi;
        }
      }
      const step = blend * capStep;
      const tipA = tipAt(blend);
      const translateEnough =
        step > 1e-9 &&
        rendersClear(0, input, tip, tipA, support, normal, axis0, input.aimYaw, elevation);
      /*
       * `blend` 同时供**转角**使用（分支 B 里 `a = blend * minimalClearRotation(…)`）：
       * 侧移与转角按同一个系数缩放 ⇒ 两者一起从 0 长起来，切换处没有台阶。
       * `blend = 1` 时 `a` 就是 `minimalClearRotation` 的原值（与原版逐位相同）。
       */
      if (translateEnough) {
        // 分支 A：整体侧移
        shift = { x: side.x * step, y: side.y * step, z: side.z * step };
        tip = tipA;
        support = {
          x: support.x + shift.x,
          y: support.y + shift.y,
          z: support.z + shift.z,
        };
      } else {
        /*
         * 分支 B：杆头侧移 `_tipMaxEscape`，再把整根杆**绕 `normal` 转开**。
         *
         * 🔴 2026-11 修：**旋转角与旋转方向都要重算**（主人实测「球杆整体向下扎进台面」）。
         *
         * 原版原文（`1.chunk.js` @108320 起，逐字）：
         * ```js
         * let a = .5 * Math.PI, o = l;                       // l = 支撑点 − 杆头
         * for (i = 0, s = u.length; i !== s; ++i) {
         *   let t = u.array[i];
         *   o.subVectors(t.center, n);                       // n = 杆头（已侧移）
         *   let e = o.length(),
         *       s = Math.acos(o.dot(h) / e) - Math.asin(t.radius / e);   // ← 角度
         *   s < a && (a = s)
         * }
         * let _ = vi.setFromAngleAxis(c.normal, -a),         // ← 四元数：**−a**
         *     p = l.vectorApplyQuaternion(_, h).scale(-this._locSupportPoint.x);
         * r.x = n.x + p.x, r.y = n.y + p.y, r.z = n.z + p.z;
         * ```
         *
         * ### 先把「正确角度」独立推一遍
         *
         * 记 `O` = 接触球心 − 杆头、`|O|` = ol、`r` = 接触球半径（球半径 + 杆身中段半径）、
         * `A` = 杆轴方向（杆头 → 杆尾）、`N` = 过杆轴的竖直平面法线、
         * `S` = `cross(N, A)`（`normal` 在垂直于 `A` 的那张水平面里的方向）。
         *
         * 1. 绕 `N` 把杆轴转 `θ` 后，球心到**杆轴所在直线**的垂直距离是
         *    ```
         *    k(θ) = |O| · |sin(θ − α)|,    α = atan2(O·S, O·up)
         *    ```
         *    （`O` 在垂直于 `N` 的那张平面里分解成 `O·S` 与 `O·up` 两个分量，旋转就是给相位加 `θ`）
         * 2. 让球刚好贴住杆身圆柱 ⇒ `k = r` ⇒ `sin(θ − α) = ±r/|O|`：
         *    ```
         *    θ = α ± asin(r/|O|)              （tip 往**球心那一侧**挪）
         *    θ = α ± asin(r/|O|) + π          （tip 往**球心反侧**挪；"从球上方绕过去"）
         *    ```
         *    而 `α` 的另一种写法正是原版的 `acos(O·up/|O|)`
         *    （两者在 `O·S < 0` 的那一侧同值，见 `minimalRotation` 的注释），
         *    所以原版那个
         *    `a = acos(o·h/e) − asin(t.radius/e)` **就是 `|α − asin(r/|O|)|` 这一族**。
         *
         * ### 现在错在哪（三处，逐条对照）
         *
         * | # | 原版 / 旧实现 | 事实 |
         * |---|---|---|
         * | 1 | `setFromAngleAxis(c.normal, **−a**)` | three.js 的 `setFromAngleAxis`（`0.chunk.js` @197655）是 `w=cos(θ/2), xyz=axis·sin(θ/2)`，`applyQuaternion` 也是标准右手；实测（`tools/_x_quat.mjs`）绕 `(0,0,−1)` 转 `+π/2` 把 `(1,0,0)` 送到 `(0,−1,0)`。⇒ `−a` 就是**右手绕 N 转 −a**，在本工程里等于**把杆尾压下去** |
         * | 2 | 只取 `min over touches`（最小角） | 那只是**一族**解。另一族 `θ+π` 才是「从球上方绕过去」；球正好在杆轴上时（`O·S = 0`，实测 `d = 0`）只有这一族能同时满足「杆尾抬起」——取最小角会得到「杆尾扎到台面下 0.2 m」 |
         * | 3 | 没有「不许低于台面」这个约束 | 原版没有这条；但主人的不变量有。所以要**校验**候选角，不能只信公式 |
         *
         * ### 本工程的做法
         *
         * 1. 角度**解析生成候选**（每个接触球两个候选：`±` 两族，共 4 个角度）；
         * 2. 每个候选都**实际校验**：
         *    - 杆身（杆头→杆尾线段）到**每个**接触球球心的距离 ≥ `球半径 + 杆身中段半径`；
         *    - 杆尾的轴高度 ≥ 台面（`TABLE_CLEAR_Y`）；
         * 3. 在通过校验的候选里取**转角最小**的那个（视觉上最贴近原瞄准姿态）。
         *
         * 实测（母球台心、1 号球正后方 0.35 m、平杆、`_tipMaxEscape = 0.01575`）：
         *
         * | 候选 | 转角 | 杆轴仰角 | 杆尾 y | 杆身↔球距离 − r | 校验 |
         * |---|---|---|---|---|---|
         * | `−a`（旧实现） | −171.8° | −86.4° | **−0.542** | +0.0033 | ✗ 台面下 |
         * | `+a`（旧实现） | +171.8° | −86.4° | **−0.542** | +0.0033 | ✗ 台面下 |
         * | 最小角那一族 | −4.3° | −4.3° | **−0.088** | +0.021 | ✗ 台面下 |
         * | **另一族（采用）** | **175.7°** | **+85.7°** | **+1.617** | +0.319 | ✔ |
         *
         * 也就是「**把杆尾抬到近乎竖直、从球上方绕过去**」——正是主人要的语义。
         */
        /*
         * 🔴 2026-11 第二轮：这里**不再**写死 `tipMaxEscape`，而是复用上面那个连续量
         * `step = min(max(escape, 0), tipMaxEscape)` —— 分支 A 与分支 B 用**同一个式子**，
         * 切换处就没有台阶（详见上面分支 A 的说明）。
         *
         * ⚠️ 这**不是**「把让位量改小」的调参：`escape ≥ tipMaxEscape` 时
         *    `step === tipMaxEscape`，与改动前**逐位相同**；只有 `escape < tipMaxEscape`
         *    那一小段（也就是「首次接触」附近）才不再被强行抬到满格。
         */
        const e = step;
        /*
         * ⚠️ 顺序很要紧：候选角必须用**侧移之前**的杆头算。
         *    `e` 只有 1.5 cm 量级，但它会沿 `side` 把相位 `α` 推开 `e/|O|` 弧度
         *    （`|O|` 小时放大得很厉害：实测 0.35 m 处一颗球，`α` 被推开 0.022 rad
         *     ⇒ 报出来的角偏了 0.022 rad）。所以这里先算角、再侧移。
         *
         * 🔴 2026-11 解冻项：候选角的**校验**（`rendersClear`）必须看到**侧移之后**的杆头
         *    —— 侧移与转角是两个独立自由度，摆出来的杆是「先侧移、再绕 `normal` 转」。
         *    所以先把侧移量算出来（先不改 `tip`），一起交给 `minimalClearRotation`。
         */
        const tipBeforeEscape = tip;
        const shiftVec = { x: side.x * e, y: side.y * e, z: side.z * e };
        const tipShifted =
          e > 1e-5
            ? { x: tip.x + shiftVec.x, y: tip.y + shiftVec.y, z: tip.z + shiftVec.z }
            : tip;
        const a = blend * minimalClearRotation(
          input,
          tipBeforeEscape,
          tipShifted,
          support,
          normal,
          axis0,
          input.aimYaw,
          elevation,
          touches,
        );
        shift = shiftVec;
        tip = tipShifted;
        /*
         * 🔴 旋转用的是**侧移之前**的 `l`（原版在函数开头 `mi.subVectors(r, n)` 算好：
         *    `p = l.vectorApplyQuaternion(_, h).scale(-.66)`，只把 `n` 换成侧移后的）。
         *
         * 用侧移后的 `support − tip` 是个真 bug：侧移只有 `_tipMaxEscape = 15.75 mm`
         * 且方向**垂直于杆轴**，于是 `l` 从 `0.66 m` 塌成 `7 mm` 且几乎竖直
         * ⇒ `normal = normalize(l × Y)` 整个歪掉 ⇒ 候选角落到 80° 那一族、
         * 杆尾被甩到 2.4 m。实测（`_tmpFreeze` 探针）踩到过。
         *
         * ## ⚠️ 三处**不照抄原版**的地方（原版那段是 bug 缠身的）
         *
         * 1. **`l` 必须先归一化**：原版直接拿 `l`（长度 0.66 m）去 `applyQuaternion`，
         *    再 `scale(-.66)` ⇒ `|p| = 0.66·|l| = 0.436 m`，支点臂长随几何漂移。
         * 2. **符号是 `+` 不是 `−`**：原版写 `scale(-this._locSupportPoint.x)`，而
         *    `_locSupportPoint.x = −0.66` ⇒ 实际是 `+0.66`。照抄成 `tip − ARM·rotated`
         *    会让 `dir = normalize(support − tip)` **反向 180°**（实测 `dYaw = 180.000°`、
         *    杆翻到母球前面去）。
         * 3. **复用变量**：原版 `let o = l` 是**引用**，紧接着 `o.subVectors(t.center, n)`
         *    就地把 `l` 改成了「最后一颗障碍球的向量」，随后的 `p = l.applyQuaternion(...)`
         *    用的是被污染的值 —— 障碍球多于一颗时结果取决于遍历顺序。
         *    这里用独立的 `lHat` / `rotated`，不复用。
         */
        const l = normalize(sub(support, tipBeforeEscape));
        const rotated = rotateAroundAxis(l, normal, a);
        support = {
          x: tip.x + STICK_ANCHOR_ARM * rotated.x,
          y: tip.y + STICK_ANCHOR_ARM * rotated.y,
          z: tip.z + STICK_ANCHOR_ARM * rotated.z,
        };
      }
    }
  }

  const dir = normalize(sub(support, tip));
  /*
   * ---- 摆姿角：受限杆轴相对**未修正基准**的增量 ----
   *
   * `axis0` 是本函数开头算的未修正杆轴（`normalize(support − tip)`，那时既没侧移也没旋转）
   * ⇒ 未触发修正时 `dir` 与 `axis0` 同向，增量恒为 0，
   * `poseYaw` / `poseElevation` **逐位等于输入角**。
   * 那正是 `tools/verify_fpc.py` 的「球杆 +X 与相机 forward 的水平夹角 = 0.000°」。
   *
   * 用增量而不是直接反解 `asin(dir.y)`：直接反解会把
   * 「`support − tip` 自带 `0.5R + midRadius` 抬升分量」这个原版固有偏差
   * （平杆无加塞时 `dir.y = 0.035` ⇒ 反解出 2.0°，而输入 `elevation = 0`）
   * 灌进未修正的常态姿态里，护栏会立刻变红。
   */
  const { poseYaw, poseElevation } = poseAngles(dir, axis0, input.aimYaw, elevation);
  return {
    tip,
    shift,
    support,
    dir,
    /*
     * ---- 两组角：`aimYaw/elevation` 是**输入**，`poseYaw/poseElevation` 是**摆姿** ----
     *
     * `elevation` / `aimYaw` 原样回传输入值（调用方要知道玩家瞄的是哪）；
     * **摆姿与相机用 `poseYaw` / `poseElevation`**。
     *
     * ## 🔴 2026-11 解冻项：为什么朝向不再锁死为「相机的输入角」
     *
     * 旧版把朝向右锁为输入角，理由是 `tools/verify_fpc.py` 要求
     * 「球杆局部 +X 与相机 forward 的水平夹角 = 0°」。那条**在未触发修正时仍然成立**
     * （增量式换算保证 `poseYaw === aimYaw`），但把它当成**任何位形**都要成立的硬约束时，
     * 分支 B（旋转让位）就失去了唯一的自由度 ⇒ 实测 98 个会撞的位形**修好 0 个**。
     *
     * 原版并不是这样。`Ei.updateAnimation`（`1.pretty.js` @3527）用
     * **受限后的** `kissDir` 反解杆的朝向，而 `Ei.update()`（@3976）又把
     * `rotationZ1 = animatedRotation.z` 灌给相机头
     * （`a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`）
     * ⇒ **原版允许杆在让位时偏离瞄准方向，并且相机俯仰跟着杆走**。
     *
     * 本工程照此实现（A 案）：
     * - **杆**：`mesh.rotation` 用 `poseYaw/poseElevation`（见 `stick.ts`）；
     * - **相机**：FPC 的仰角被 `poseElevation` 覆盖（见 `fpc.setConstrainedPitch`）；
     * - **水平角**：相机保持玩家的输入角（对应原版 `angleH1`），杆用受限角。
     *
     * ## 一处**有意保留的偏离**
     *
     * 原版的**物理**出杆方向也来自受限后的 `getKissDir()`（`getStrokeVars` 读它）。
     * 本工程仍用玩家的 `ShotParams`（`fpc.shotParams()`），因为改它会直接改击球结果
     * （方向、判罚、进球率），属于另一件事，留待单独验证。见 `docs/10` §30。
     */
    elevation,
    aimYaw: input.aimYaw,
    poseYaw,
    poseElevation,
    corrected,
    locTipY: locY,
    locTipZ: locZ,
    tipMaxEscape,
  };
}

/**
 * **杆轴不许低于台面**的判据（世界 y，米）。
 *
 * 台面高度 `0.88`（`sim-core` 的 `TABLE_Y`），杆身中段半径 0.01 ⇒ 严格判据是
 * `轴线 y ≥ 0.89`。这里取 `0.892`（多留 2 mm 余量）作为**分支 B 候选角的准入门槛**，
 * 保证解出来的杆不可能「扎进台呢」。
 *
 * ⚠️ 这是**本工程加的**约束，原版没有（原版只保证不穿库边与不穿球）。
 *    理由：主人给的硬不变量「球杆永远不许低于台面」。
 *    取的余量写进 `test/stickConstraint.test.ts` 的
 *    「球杆永不低于台面」用例（那边用 `0.88 + 中段半径` 作为下界）。
 */
const TABLE_CLEAR_Y = 0.892;

/**
 * 分支 B 要转多少角度（原版 `a` 的**修正版**）。
 *
 * ## 原版原文与它的三个问题
 *
 * ```js
 * let a = .5 * Math.PI;
 * for (…) { o.subVectors(t.center, n); let e = o.length(),
 *   s = Math.acos(o.dot(h) / e) - Math.asin(t.radius / e); s < a && (a = s) }
 * // 然后：setFromAngleAxis(c.normal, -a)
 * ```
 *
 * 1. **只生成了一族解**。几何上「杆轴绕过接触球」的角度区间有**两族**：
 *    球心在 tip 的**同侧**（`θ = α ± asin(r/|O|)`）与**反侧**（`θ = α ± asin(r/|O|) + π`）。
 *    原版 `min` 出来的 `a` 属于前者；球落在杆轴上时（`O·S = 0`，本工程实测 `d = 0`）
 *    前者解出来的杆尾会**扎到台面下**，只有后者（「从球上方绕过去」）可用。
 * 2. **没有台面约束**：原版不管杆会不会插进台呢。
 * 3. `Math.acos(oy/|O|)` 在 `oy/|O| → −1` 时数值不稳（浮点误差会冒出 `1+1e-16`
 *    ⇒ `acos` 返回 `NaN` ⇒ 整根杆坐标变 `NaN`，实测过）。
 *
 * ## 本实现：用**画面上那根杆**的几何来判
 *
 * 把手伸出去之前先想清楚「什么才算让开了」。这里判的**不是** `tip`/`support`
 * 那段内部几何，而是 `stick.ts` 真正摆出来的那根杆：
 *
 * ```js
 * // stick.ts：
 * lateral = shift − (shift·f)·f        // shift 只垂直于杆轴，这里再投影到 f 的法平面
 * 网格杆尖 = 球心 + lateral + f·R      // R = 0.02625 ⇒ |杆尖 − 球心| = |lateral|
 * 杆轴     = 网格杆尖 − f·1.4657
 * // solveStickConstraint：
 * shift    = side · _tipMaxEscape
 * ```
 * 而由 `|= 0.66·cross(N, A)| = 0.66`、`d = O·S` 可得
 * ```
 * shift·f = −0.66·d / 0.66 = −d = −(O·S)
 * lateral = shift + (O·S)·f
 * ```
 * 于是校验量是 `|cross(f, (球心 − 球心_母球) − R·f − lateral)|`：
 * 它是「画面上那根杆」到球心的垂直距离（球影落在杆身上就一直成立）。
 *
 * ⚠️ **为什么不能用 `tip`/`support` 判**：本工程把网格的朝向**死锁为相机视线**
 *    （`verify_fpc` 的 0.000° 硬约束），所以 `support` 代表的那根**转过去的杆**
 *    在画面上根本不存在；照它判会「测试全绿、画面照穿」。
 *    实测：`ball_behind` 位形下 `tip/support` 判出来的间隙是 **+0.315**（看着完美），
 *    而画面上那根杆离球心只有 **0.0015 m**（球半径 0.02625 ⇒ 真实穿模）。
 *
 * 4 个候选角（`α ± s + kπ`，`k = 0, 1`）逐个按上式校验，
 * 取**转角绝对值最小**的可行者；全不可行时返回 `0`（保持原瞄准姿态）。
 * 返回 0 的语义是「这个位形在『朝向锁死相机』的前提下无解」，不是「随便挑一个」。
 */
function minimalClearRotation(
  spec: Pick<StickConstraintInput, 'ballRadius' | 'tipRadius' | 'buttRadius' | 'cushions' | 'others'>,
  /** 侧移**之前**的杆头 —— 只用来算候选角（`e` 会把相位 `α` 推开，见 `solveStickConstraint` 注释） */
  tipForAngle: Vec3Like,
  /** 侧移**之后**的杆头 —— 用来复算画面上那根杆 */
  tip: Vec3Like,
  /** 侧移后的支撑点（尚未旋转） */
  support: Vec3Like,
  normal: Vec3Like,
  /** 未修正的基准杆轴（`solveStickConstraint` 的 `axis0`，用于增量式反解摆姿角） */
  baseAxis: Vec3Like,
  inputYaw: number,
  inputElevation: number,
  touches: readonly { escape: number; center: Vec3Like; radius: number }[],
): number {
  /*
   * ---- 「绕杆轴转多少度才擦着球」：在平面内用**绝对极角**算 ----
   *
   * 修正被限制在「过杆轴、法线为 `normal = normalize(l × Y)`」的那张平面里。
   * 只有在平面内取一组**固定**正交基，极角才有意义：
   * ```
   * e1 = normalize(normal × Y)     // normal ⊥ Y 恒成立（normal 就是 l × Y）
   * e2 = normal × e1               // 已是单位向量
   * ```
   * 障碍（球心在平面上的投影差 `O`）与杆轴 `l` 都在平面内，各自有极角 `αO` / `θ0`。
   * 「球心到杆轴直线的垂直距离」= `|O|·|sin(θ − αO)|`，令它 = `r` 得
   * `θ = αO ± asin(r/|O|) + kπ`。
   *
   * 🔴 **必须减去 `θ0`**：`rotateAroundAxis` 吃的是**相对**转角，而 `θ` 是绝对角。
   *    旧实现漏了这一步（照抄原版 `a = acos(O·Y/|O|) − asin(r/|O|)`，而那个式子
   *    本身也不含 `−θ0`，只在杆轴恰好水平时才近似成立）。
   *    后果实测：`yaw = 0`、球在正后方 0.35 m 的位形本该抬 **5.9°**，
   *    却解成 **81° + 180°**、杆尾甩到 2.4 m。
   */
  const worldUp = { x: 0, y: 1, z: 0 };
  const e1 = normalize(cross(normal, worldUp));
  const e2 = cross(normal, e1);
  const lBase = sub(support, tipForAngle);
  const theta0 = Math.atan2(
    lBase.x * e2.x + lBase.y * e2.y + lBase.z * e2.z,
    lBase.x * e1.x + lBase.y * e1.y + lBase.z * e1.z,
  );
  const midRadius = 0.5 * (spec.tipRadius + spec.buttRadius);
  const cands: number[] = [];
  for (const t of touches) {
    const ox = t.center.x - tipForAngle.x;
    const oy = t.center.y - tipForAngle.y;
    const oz = t.center.z - tipForAngle.z;
    const ol = Math.hypot(ox, oy, oz) || 1;
    /*
     * ⚠️ 库边接触的 `radius` 是 **0**（`cushionTouch` 照抄原版 `E.detect`：它的 `escape`
     *    只保证「杆头抬到库边顶之上」）。于是 `s = 0` ⇒ 每个接触件只生 2 个候选，
     *    而这两个候选恰好都差一点点（实测 15.1° 时杆身下缘仍低于库边顶 1.2 mm）⇒
     *    全被 `rendersClear` 否决 ⇒ 返回 0 ⇒ 杆身照样穿库。
     *    ⇒ 用**杆身中段半径**当角半径补出 `±s` 两个候选，几何含义就是「擦着库边顶过去」。
     *    球的 `radius` 是真实半径，`max` 不影响它。
     */
    const rEff = Math.max(t.radius, midRadius);
    const s = Math.asin(clampNum(rEff / ol, -1, 1));
    const alphaO = Math.atan2(
      ox * e2.x + oy * e2.y + oz * e2.z,
      ox * e1.x + oy * e1.y + oz * e1.z,
    );
    for (const k of [0, Math.PI]) {
      for (const sg of [1, -1]) {
        const c = normAngle(alphaO + sg * s + k - theta0);
        if (Number.isFinite(c)) cands.push(c);
      }
    }
  }
  /*
   * ---- 数值扫描兜底 ----
   *
   * 🔴 为什么需要：解析候选在某些位形会**全被否决**，于是返回 0、杆身照穿。
   *    实测（`_tmpFreeze` 探针，斜向拉满的加塞 `spin = 0.011136`）：
   * ```
   * [贴 +Z 长库/斜瞄-30 +加塞]  corr=true  dElev=-0.000°  cushionPen=0.74619
   * [贴 -Z 长库/朝+Z  +加塞]  corr=true  dElev=-0.000°  cushionPen=1.49069
   * [贴 -X 短库/朝+X  +加塞]  corr=true  dElev=-0.000°  cushionPen=1.49069
   * ```
   *    加塞把 `tipMaxEscape` 压成 0（`sqrt(m² − z²) − y`，斜向拉满时恰为 0），
   *    于是 `tip` 不侧移、`l`/`O` 的几何整体变了，解析式给的 4 个候选恰好都差一点点。
   *
   * 扫描本身不引入新的物理假设：候选角照样逐个交给 `rendersClear` 实际校验，
   * 仍然「取转角绝对值最小者」。1° 步长对布尔判据足够，代价也只有
   * `180 × (球数 + 64 采样)` 次浮点运算，且只在真的有接触件时才算。
   */
  for (let deg = 1; deg <= 90; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    cands.push(rad, -rad);
  }
  /*
   * 🔴 先看「不转就够」的情形：`rendersClear(0)` 通过就直接返回 0。
   * 分支 B 只处理「平移不够」的位形，所以通常不成立；但成立时提前退出既正确又省掉整轮扫描。
   */
  if (rendersClear(0, spec, tipForAngle, tip, support, normal, baseAxis, inputYaw, inputElevation)) {
    return 0;
  }
  let best: number | null = null;
  for (const c of cands) {
    if (!rendersClear(c, spec, tipForAngle, tip, support, normal, baseAxis, inputYaw, inputElevation))
      continue;
    if (best === null || Math.abs(c) < Math.abs(best) - 1e-9) best = c;
  }
  if (best === null) return 0;
  /*
   * ---- 临界精化：把「最小可行角」推到可行域边界 ----
   *
   * 🔴 2026-11（主人实测「球杆抬升时视角有**明显的阶梯变化**」）。
   *
   * 根因就是上面的候选网格：解析候选偶尔全被否决，兜底的数值扫描是 **1° 整数倍**，
   * 于是 `poseElevation` 只能取整数度 ⇒ 相机俯仰跟着一格一格跳；
   * 位形微变时还会在相邻格点之间来回切。`rendersClear` 是布尔判据、
   * 而「最小可行角」本身是位形的连续函数 ⇒ 只要把它求准，阶梯就没了。
   *
   * 做法：固定方向，在 `[0, |best|]` 上二分（26 次 ⇒ 精度 ~1.5e-8 rad，
   * 远小于任何可见量）。两端点都是已知量：`|best|` 可行、`0` 不可行。
   *
   * 单调性假设：同一方向上转角越大越容易让开（对单一障碍恒成立，多障碍取最严者亦成立）。
   * 即便不单调，二分也只会落在某个可行点上 —— 且必然 ≤ `|best|`。
   */
  const rotDir = best >= 0 ? 1 : -1;
  let lo = 0;
  let hi = Math.abs(best);
  for (let k = 0; k < 26; k += 1) {
    const mid = 0.5 * (lo + hi);
    if (
      rendersClear(
        rotDir * mid,
        spec,
        tipForAngle,
        tip,
        support,
        normal,
        baseAxis,
        inputYaw,
        inputElevation,
      )
    ) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  void rotDir;
  return rotDir * hi;
}

/**
 * 「按这个转角让位之后，**画面上那根杆**是否满足不变量」。
 *
 * ## 判的是「画面上真正摆出来的那根杆」
 *
 * 由 `solveStickConstraint` 的落地公式复算（`stickRig`）：
 * - **位置**：网格原点 = `tip + fPos·(leadingSpace − R − tipR)`，`fPos = −dir`
 *   —— `stick.ts` 一直这么算，已被 `_stickclip_probe.py` 实测钉住（`tipToCue = +0.015`）；
 * - **朝向**：`mesh.rotation = (0, −poseYaw, −poseElevation)`。解冻后它**跟随受限杆轴**，
 *   于是网格局部 +X 的世界像 `fRot = (cos·cos, −sin, sin·cos)` ≠ `fPos`。
 *
 * ⚠️ 这两个向量本来就不相等：`−dir` 由 `support − tip` 构造，自带
 * `0.5R + midRadius` 的抬升分量（平杆无加塞时 `dir.y = 0.035`），而 `fRot` 走的是
 * 「相对输入角的增量」反解。这不是本次改动引入的，而是本工程既有的 ≈3.1° 口径差
 * （`docs/10` §30 记为待办）。校验必须**如实**用这两个向量，
 * 否则又会回到「测试全绿、画面照穿」。
 *
 * 杆身 = 杆尖顶点 → 顶点 − `fRot·1.4657`（局部 +X 指击球方向，杆身向 −X 生长）。
 */
function rendersClear(
  angle: number,
  spec: Pick<StickConstraintInput, 'ballRadius' | 'tipRadius' | 'buttRadius' | 'cushions' | 'others'>,
  /** 侧移**之前**的杆头（用来还原 `l = support − tip`，与 `solveStickConstraint` 同口径） */
  tipPrev: Vec3Like,
  /** 侧移**之后**的杆头（画面杆的位置基准） */
  tip: Vec3Like,
  support: Vec3Like,
  normal: Vec3Like,
  baseAxis: Vec3Like,
  inputYaw: number,
  inputElevation: number,
): boolean {
  /*
   * ---- 候选角下的杆轴（与 `solveStickConstraint` 分支 B 的落地公式逐字一致）----
   *
   * 🔴 2026-11 解冻项：**这里必须用候选角**。
   *    旧实现把它标成 `void angle`（完全不用）—— 因为当时网格朝向被死锁为相机视线，
   *    「画面上那根杆」与候选转角无关（`|lateral| = |shift| = _tipMaxEscape`）。
   *    后果是 4 个候选角**要么全过、要么全不过**，实测全不过 ⇒ 返回 0 ⇒ 只剩侧移。
   *    现在朝向落地了，候选角真的会改变画面上的杆。
   */
  const rotated = rotateAroundAxis(normalize(sub(support, tipPrev)), normal, angle);
  const dir = rotated;
  const { vertex, butt, f } = stickRig(tip, dir, baseAxis, inputYaw, inputElevation, spec);
  const midRadius = 0.5 * (spec.tipRadius + spec.buttRadius);

  // 1. 杆轴两端都要在台面之上（再加杆身半径余量）
  if (Math.min(vertex.y, butt.y) < TABLE_CLEAR_Y) return false;
  // 2. 杆身圆柱 vs 每颗「够得着」的球
  for (const b of spec.others ?? []) {
    // 杆身从**杆尖顶点**沿 `−f` 长出去；球在杆尖**前方**就不在扫过的范围里
    // （原版 `_i` 的 `p.dot(e) > 0 → continue` 就是这个意思）。
    const ahead =
      (b.position.x - vertex.x) * f.x +
      (b.position.y - vertex.y) * f.y +
      (b.position.z - vertex.z) * f.z;
    if (ahead > 0) continue;
    const gap = segPointDistance(vertex, butt, b.position) - (b.radius + midRadius);
    if (gap < -1e-6) return false;
  }
  // 3. 杆身不横穿库边内沿
  if (cushionCrosses(vertex, butt, spec.cushions)) return false;
  return true;
}

/** 球杆网格杆尖顶点在局部 `+X` 上的位置（`x ≈ +0.005`，见 `stick.ts` 文件头） */
const STICK_TIP_LOCAL = 0.005;

/**
 * 受限杆轴 → **摆姿角**（相对输入角的增量；未触发修正时逐位返回输入角）。
 *
 * 原版 `Ei.updateAnimation`（`1.pretty.js` @3527）用的是**直接反解**：
 * ```js
 * const t = this.getKissDir();
 * n.y = Math.atan2(t.x, t.z) - .5*π;    // 水平角
 * n.z = Math.asin(t.y);                 // 俯仰角
 * ```
 * 本工程改用**增量**，理由见 `StickConstraintResult.poseYaw`：
 * 直接反解会把「`support − tip` 自带抬升分量」这个原版固有偏差
 * （平杆无加塞时 `dir.y = 0.035` ⇒ 反解出 2.0°，而输入 `elevation = 0`）
 * 灌进未修正的常态姿态，`verify_fpc.py` 的 0.000° 立刻变红。
 * 增量式下「未修正 ⇒ 逐位等于输入角」，同时如实反映修正量。
 */
function poseAngles(
  dir: Vec3Like,
  baseAxis: Vec3Like,
  inputYaw: number,
  inputElevation: number,
): { poseYaw: number; poseElevation: number } {
  const baseElev = Math.asin(clampNum(baseAxis.y, -1, 1));
  const nowElev = Math.asin(clampNum(dir.y, -1, 1));
  let dYaw = 0;
  // 杆接近竖直时水平角无定义（`atan2(0,0)`），此时不动水平角
  if (Math.hypot(dir.x, dir.z) > 1e-6 && Math.hypot(baseAxis.x, baseAxis.z) > 1e-6) {
    dYaw = normAngle(Math.atan2(-dir.z, -dir.x) - Math.atan2(-baseAxis.z, -baseAxis.x));
  }
  return { poseYaw: inputYaw + dYaw, poseElevation: inputElevation + (nowElev - baseElev) };
}

/**
 * **画面上那根杆**的几何（`stick.ts` 摆姿公式的单一实现，校验与渲染共用同一份口径）。
 *
 * ```js
 * fPos    = −dir                                    // stick.ts 的位置基准（既有，未改）
 * 原点     = tip + fPos·(leadingSpace − R − tipR)
 * fRot    = (cos(poseYaw)cos(poseElev), −sin(poseElev), sin(poseYaw)cos(poseElev))
 * 杆尖顶点 = 原点 + fRot·0.005                       // 网格局部 +X 端
 * 杆尾     = 顶点 − fRot·1.4657
 * ```
 *
 * ⚠️ `fPos`（位置）与 `fRot`（朝向）**不是同一个向量**（差约 3.1°，见 `rendersClear` 的说明）。
 * 未修正时 `poseYaw/poseElevation` 逐位等于输入角 ⇒ 与解冻前的画面**逐位相同**。
 */
function stickRig(
  tip: Vec3Like,
  dir: Vec3Like,
  baseAxis: Vec3Like,
  inputYaw: number,
  inputElevation: number,
  spec: Pick<StickConstraintInput, 'ballRadius' | 'tipRadius'>,
): { vertex: Vec3Like; butt: Vec3Like; f: Vec3Like; poseYaw: number; poseElevation: number } {
  const { poseYaw, poseElevation } = poseAngles(dir, baseAxis, inputYaw, inputElevation);
  const ce = Math.cos(poseElevation);
  const f = {
    x: Math.cos(poseYaw) * ce,
    y: -Math.sin(poseElevation),
    z: Math.sin(poseYaw) * ce,
  };
  const back = STROKE_ANIM.restLead - spec.ballRadius - spec.tipRadius;
  const origin = {
    x: tip.x - dir.x * back,
    y: tip.y - dir.y * back,
    z: tip.z - dir.z * back,
  };
  const vertex = {
    x: origin.x + f.x * STICK_TIP_LOCAL,
    y: origin.y + f.y * STICK_TIP_LOCAL,
    z: origin.z + f.z * STICK_TIP_LOCAL,
  };
  const butt = {
    x: vertex.x - f.x * STICK_FULL_LEN,
    y: vertex.y - f.y * STICK_FULL_LEN,
    z: vertex.z - f.z * STICK_FULL_LEN,
  };
  return { vertex, butt, f, poseYaw, poseElevation };
}

/** 球杆网格全长 `1.4607 + 0.005`（局部 `x ∈ [−1.4607, +0.005]`） */
const STICK_FULL_LEN = 1.4657;

/**
 * 杆身（杆头 → 杆尾）有没有**横穿库边内沿**（也就是插进库边实体）。
 *
 * 口径与 `test/stickConstraint.test.ts` 的 `cushionPenetration()` 完全一致：
 * 库边实体 = 台面矩形（`x ∈ [−1.713, 1.713]`、`z ∈ [−0.897, 0.897]`）**之外**的全部区域，
 * 沿杆轴采样，任一点的「向内距离」小于杆身中段半径就算穿。
 *
 * ⚠️ 为什么需要这条：分支 B 是**绕法线转**，转角可以很大（实测 175°），
 *    杆尾会甩出去。原版靠 `E.detect` 的库边逃逸量来管，但那只管**杆头那一个点**；
 *    本工程的位置约束要真正落到整根杆上。
 */
function cushionCrosses(
  tip: Vec3Like,
  support: Vec3Like,
  cushions: readonly StickCushion[],
): boolean {
  const xLim = CUSHION_LIMIT_X;
  const zLim = CUSHION_LIMIT_Z;
  const r = 0.01;
  /*
   * 🔴 2026-11 解冻项：**必须考虑高度**。
   *
   * 库边实体的高度只到 `topY`（0.92），所以**高悬在库边上方的杆尾是允许的** ——
   * 真实击球里贴库朝外打时杆就是架在库边上方伸出去的。
   *
   * 旧实现只看水平投影（「台面矩形之外即库边」、无限高），于是它要求整根杆的水平投影
   * 都落在台面内：贴 +X 短库朝 −X 时杆头距库沿只有 `1.713 − (1.713 − R) = 26 mm`，
   * 而杆长 1.4657 m ⇒ 需要仰角 ≥ `acos(0.026/1.4657) ≈ 89°` ——
   * 一个**几何死解**，于是 4 个候选角全被否决、`minimalClearRotation` 返回 0、
   * 杆身照样穿。旧测试看不见这一点，因为它的 `dir` 当时是错的（见
   * `solveStickConstraint` 里那段「三处不照抄原版」）。
   *
   * 换成高度感知之后：只有**低于 `topY`** 的那部分杆身才算与库边相交，
   * 贴库位形所需的抬杆角从 89° 降到十几度（实测 15°~37° 区间有解）。
   */
  const topY = cushions[0]?.topY ?? 0.92;
  for (let k = 0; k <= 64; k++) {
    const s = k / 64;
    const y = tip.y + (support.y - tip.y) * s;
    // 杆身（含半径）整段都在库边顶之上 ⇒ 谈不上与库边相交
    if (y - r >= topY) continue;
    const x = tip.x + (support.x - tip.x) * s;
    const z = tip.z + (support.z - tip.z) * s;
    if (r - Math.min(xLim - Math.abs(x), zLim - Math.abs(z)) > 1e-6) return true;
  }
  return false;
}

/** 库边内沿（`CUSHION_BOUNDS` 直库段）——与 `test` 的口径一致 */
const CUSHION_LIMIT_X = 1.713;
const CUSHION_LIMIT_Z = 0.897;


/** 点到线段的距离 */
function segPointDistance(a: Vec3Like, b: Vec3Like, p: Vec3Like): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const dd = abx * abx + aby * aby + abz * abz;
  const u = dd < 1e-18 ? 0 : clampNum((apx * abx + apy * aby + apz * abz) / dd, 0, 1);
  return Math.hypot(apx - u * abx, apy - u * aby, apz - u * abz);
}

/** 杆头 → 支撑点的臂长（原版 `_locSupportPoint.x = −0.66` 的绝对值） */
const STICK_ANCHOR_ARM = 0.66;

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 把角归一化到 `(−π, π]`（比较「转角绝对值最小」时必须先归一化） */
function normAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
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
