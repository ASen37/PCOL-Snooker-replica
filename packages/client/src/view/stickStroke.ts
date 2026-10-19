/**
 * 球杆的**出杆动画**模型（原版 `$i` 类，`1.chunk.js` @123300 起，逐字移植）。
 *
 * ⚠️ 本文件**零渲染依赖**（不 import Babylon）；受限几何求解跑的是
 *    `@pcol/sim-core` 的纯函数（`solveStickGeom`，该包同样零 DOM 依赖），
 *    所以仍可在 Node 里被单测完整覆盖（见 `test/stickStroke.test.ts`）。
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
import type { StickCushion } from '@pcol/sim-core';
import { solveStickGeom } from '@pcol/sim-core';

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
 * 「按下空格 → 杆头碰到球」的时间（秒）。**联机时它是两条时间线的对齐基准。**
 *
 * 逐字来自 `TipMotion.launch()` 的返回值（`dura_s1 + dura_s2`，见本文件顶部抄录的原版
 * `1.pretty.js` @125600 附近）：
 *
 * ```
 * e  = Power1.easeOut(power)
 * s1 = .3 + .3 * e                       // 回拉时长
 * d1 = e * maxPullbackLen                // 回拉距离
 * n  = d1 - gap                          // gap = restLead = -.015
 * s2 = 2n / touchSpeed                   // 前送到接触所需时长
 * 返回 s1 + s2
 * ```
 *
 * ## 为什么单拎出来
 *
 * 联机时**出杆方与对手都要用同一个延迟**（`docs/19` §10）：
 * - 出杆方：按下空格即发 `SHOT`，本地等到「接触」才起播关键帧；
 * - 对手：收到 `SHOT_RESULT` 后要**等同样长的时间**再起播，否则会比出杆方
 *   早 0.4–0.7 s 看到球动（2026-11 主人实测的「两端不同步」）。
 *
 * 这个量**只取决于 `power`**（`touchSpeed` 也是 `0.5 + 11*power` 的纯函数），
 * 与母球位置、杆轴方向无关 —— 所以双方各算一次就能得到同一个数，不需要额外传时间戳。
 *
 * ⚠️ 必须与 `TipMotion.launch()` 保持一致：`test/stickStroke.test.ts` 有一条
 *    「`strokeLeadInSeconds(p)` 与 `beginStroke()` 返回的延迟逐位相同」的护栏。
 */
export function strokeLeadInSeconds(power: number): number {
  const e = power1EaseOut(power);
  const duraS1 = 0.3 + 0.3 * e;
  const distanceS1 = e * STROKE_ANIM.maxPullbackLen;
  const touchSpeed = 0.5 + 11 * power;
  const duraS2 = (2 * (distanceS1 - STROKE_ANIM.restLead)) / touchSpeed;
  return duraS1 + duraS2;
}

/**
 * 受限俯仰的**单调 + 限速**过滤器（2026-11 主人报「贴库时拧仰角：视野跳变、还会反向」）。
 *
 * ## 为什么需要（实测数据）
 *
 * 贴库位形（母球 `(1.700319, 0.149738)`、`yaw 3.277665`）：
 *
 * | 输入 `elevation` | `solveStickGeom` 解出的 `poseElevation` |
 * | --- | --- |
 * | 0.5200 | 0.4566 |
 * | 0.5400 | 0.5750 |
 *
 * 输入只动 **0.02 rad（1.15°，一个滚轮刻度）**，受限俯仰却动了 **0.118 rad（6.8°）**，
 * 而且先低于输入、后高于输入 ⇒ `solveStickGeom` 在**分支 A→B 的切换点**处不连续、非单调。
 * 相机与球杆都吃这个值 ⇒ 观感是「一滚就跳一下」，滚反方向还会看到杆**往上翘**。
 *
 * ## 为什么不在求解器里修（试过，被测试否决）
 *
 * 分支 A（整体侧移）与分支 B（杆头侧移满格 + 抬杆尾）在切换点都**恰好相切**；
 * 两个相切位形之间的任何线性/角度插值路径都会**擦进球或库边** ——
 * 实测穿透 2.4~4.0 mm，`test/stickConstraint.test.ts` 的「真让位精确相切、空转不许穿」
 * 与扫描用例一次挂 12 条。所以**几何解保持精确**，只在**表现层**（杆的摆姿 + 相机俯仰）
 * 加单调/限速护栏。
 *
 * ## 三条规则
 *
 * 1. **单调**：玩家在加仰角时输出不许变小（减仰角时不许变大）⇒ 消掉「反向」；
 * 2. **限速**：每帧变化 ≤ `maxStep`（默认 0.045 rad ≈ 2.6°@60fps）⇒ 把 6.8° 的断崖摊到 3~4 帧；
 * 3. 输入不再变化时（`inputDir === 0`），输出按同一限速**慢慢回到真实解**，不会长期偏离。
 *
 * ⚠️ 只影响「杆的摆姿 + 相机俯仰」；`ShotParams.aimPitch` 仍是玩家原值，
 *    物理、命中、回放完全不受影响。
 */
export interface ConstrainedPitchFilter {
  /** 喂一帧（输入仰角 + 求解器给的受限于仰角），返回这一帧该用的俯仰 */
  push(inputElevation: number, solvedElevation: number): number;
}

/** @param maxStep 每帧最大变化量（rad）；默认 0.045 ≈ 2.6°@60fps */
export function createConstrainedPitchFilter(maxStep = 0.045): ConstrainedPitchFilter {
  let lastInput = Number.NaN;
  let lastOut = Number.NaN;
  const step = Math.max(1e-4, maxStep);
  return {
    push(inputElevation: number, solvedElevation: number): number {
      // 首帧 / 非有限值：直接接受（测试确定性、程序化复位）
      if (!Number.isFinite(lastOut) || !Number.isFinite(lastInput)) {
        lastInput = inputElevation;
        lastOut = solvedElevation;
        return solvedElevation;
      }
      const inputDir = Math.sign(inputElevation - lastInput);
      let out = solvedElevation;
      // 1) 单调护栏
      if (inputDir > 0 && out < lastOut) out = lastOut;
      if (inputDir < 0 && out > lastOut) out = lastOut;
      // 2) 限速
      const delta = out - lastOut;
      if (Math.abs(delta) > step) out = lastOut + Math.sign(delta) * step;
      lastInput = inputElevation;
      lastOut = out;
      return out;
    },
  };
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

/*
 * 🔴 几何求解本体已**逐字搬进 `@pcol/sim-core` 的 `src/stick.ts`**（`solveStickGeom`
 *    + `stickKiss` + `makeStickCushions`）。
 *
 * 为什么必须两端共用同一个纯函数：原版里 `strokeVars` 的 [0..5]
 * （kissPoint/kissDir）全部来自这条受限几何管线，而**预测线与真实出杆
 * 吃的是同一份 strokeVars**（`predict(getStrokeVars(), 1.6)` 与
 * `stroke(getStrokeVars())`）——这就是「预测轨迹 = 真实轨迹」的构造性保证。
 * 客户端渲染跑同一份 `solveStickGeom` ⇒ 「画面上的杆」与「物理收到的杆」逐位一致。
 *
 * 本文件只保留：出杆动画（TipMotion）、自适应平滑（PoseSmoother）、
 * 以及把 sim-core 的解包成本工程历史接口的一层薄壳（`solveStickConstraint`）。
 * 库边/打点上限等工具直接从 `@pcol/sim-core` 转出口，老调用点不用改。
 */

export type { StickCushion } from '@pcol/sim-core';
export {
  makeStickCushion as makeCushion,
  makeStickCushions as makeCushions,
  makeStickCushionsFromSegments as makeCushionsFromSegments,
  stickMaxTipOffset as maxTipOffset,
} from '@pcol/sim-core';

/** 限制求解的输入 */
export interface StickConstraintInput {
  /** 母球球心（原版 `_worTargetPoint`） */
  readonly cue: Vec3Like;
  /** 水平瞄准角（弧度，`0 = +X`，与 `StickPose.aimYaw` 同向） */
  readonly aimYaw: number;
  /** 仰角（弧度，正 = 抬杆尾；即原版 `_angleV`） */
  readonly elevation: number;
  /** 塞杆的**局部**偏移（`.z` 横向 / `.y` 纵向）；原版 `_locTipPoint` */
  readonly spin: { readonly z: number; readonly y: number };
  /** 球半径 */
  readonly ballRadius: number;
  /** 杆头半径 */
  readonly tipRadius: number;
  /** 杆尾半径 */
  readonly buttRadius: number;
  /** 库边（`makeCushions(CUSHION_BOUNDS, CUSHION_Y)` 建一次复用即可） */
  readonly cushions: readonly StickCushion[];
  /**
   * 除母球之外的球（原版 `_balls` 里 `active && number !== 0` 的那些）。
   *
   * 🔴 这是「球杆扫过挡在路上的其它球」那条限制的输入；漏传 ⇒
   *    杆身会从挡路的球中间穿过去（原版靠 `_updatePotentialTouches` 预筛 +
   *    `_i` 逐球求逃逸量来让位）。
   */
  readonly others?: readonly { readonly position: Vec3Like; readonly radius: number }[];
}

/** 限制求解的输出（= sim-core `StickGeom` + 本工程摆姿角的增量换算） */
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
  /**
   * **摆姿用的**水平角（受限后；`stick.ts` 的 `mesh.rotation.y = −poseYaw`）。
   *
   * 🔴 原版 `Ei.updateAnimation`（`1.pretty.js` @3527）是拿**受限后的** `kissDir`
   * 反解角度的：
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
  /**
   * 是否触发了校正分支。
   *
   * ⚠️ 与原版同义：原版 `_correctWorTipAndSupportWithDetection` 里
   * `maxEscape` 从 **0** 起取最大值 ⇒ 所有逃逸 ≤ 0 时走分支 A、位移为 0、
   * 返回 `true`（**"空转"**）——这是原版行为，不是「没校正」。
   */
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
 * 让位几何里有**几何开关**（球落到杆尖前方就跳过该球检测、杆身高过库边顶就
 * 跳过库边检测、杆轴近竖直时整段跳过），解在位形切换处是**分段**的；
 * 原版靠这层平滑把切换抹连续（求解器本体是连续解析式，见 `solveStickGeom`）。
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
     * 原版判据（`_correctWorTipAndSupportWithDetection` 末尾 @3506，逐字）：
     * 只看**支撑点 y 的帧间变化**、下限 0.5。此前的 dElev 联合判据 / 翻转帧阻尼 /
     * 0.2 下限，都是给「候选角枚举解」打的补丁 —— 求解器换回原版连续解析式后
     * 一并撤掉（补丁会把普通的让位过渡也拖慢半拍）。
     */
    if (corrected) {
      let t = 1 - Math.abs(supportY - this.lstSupportY) / 0.03;
      if (t < 0.5) t = 0.5;
      if (this.lerp > t) this.lerp *= t;
    }
    this.lstSupportY = supportY;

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

/**
 * 球杆打点限制 —— sim-core `solveStickGeom` 的**薄壳**（摆姿角反解在这里做）。
 *
 * ## 🔴 2026-10 修复史（「球杆微抬」）
 *
 * 此前的实现把原版分支 B 的
 * `l.vectorApplyQuaternion(_, h).scale(-_locSupportPoint.x)` 误读成「把**杆轴** l
 * 绕 normal 转 −a」，于是整套解法退化成：
 * 候选角枚举（4 个解析候选 + 1° 数值扫描 + 二分精化）+ 画面校验
 * （`minimalClearRotation` / `rendersClear` / `stickRig` / `cushionCrosses`）。
 *
 * 核对 `1.pretty.js` @5831 后确认 `vectorApplyQuaternion(q, v)` 旋转的是**第二个参数
 * v（= 单位 up）**，原式是
 *
 * ```js
 * support = tip + rotate(up, quat(normal, −a)) · 0.66
 * ```
 *
 * ——一条**连续**解析式（a 由接触圆几何一次算出，3°~8° 微倾），不需要任何枚举。
 * 旧实现的问题正是「微抬」的来源：
 * 1. **该平移时在旋转**——原版分支 A（maxEscape ≤ _tipMaxEscape）是杆头+支撑点
 *    一起沿 side 平移，旧实现常常转去分支 B，多抬 1.4°~1.9°；
 * 2. **候选角全被画面判据否决时返回 0**——等于「检测到了但不让位」，与原版
 *    「平移多少算多少」的语义不同；
 * 3. 位形微变时在相邻候选/扫描格点之间跳，配合旧平滑器的补偿参数（下限 0.2、
 *    dElev 判据）观感仍不对。
 *
 * 现在整条管线（LOC_TIP → WOR_PROJECTION → POTENTIAL_TOUCHES → CORRECTION 分支
 * A/B → kiss）逐字对齐原版，各段的逐行对照见 `@pcol/sim-core` 的 `src/stick.ts`
 * 文件头。平滑器（`PoseSmoother`）也回到原版判据（supportY 单判据、下限 0.5）。
 */
export function solveStickConstraint(input: StickConstraintInput): StickConstraintResult {
  const geom = solveStickGeom({
    cue: input.cue,
    aimYaw: input.aimYaw,
    elevation: input.elevation,
    spin: input.spin,
    ballRadius: input.ballRadius,
    tipRadius: input.tipRadius,
    buttRadius: input.buttRadius,
    cushions: input.cushions,
    others: input.others,
  });
  const { poseYaw, poseElevation } = poseAngles(geom.dir, input.aimYaw);
  return {
    tip: geom.tip,
    support: geom.support,
    dir: geom.dir,
    // 输入角原样回传：物理语义的仰角/方位角就是玩家输入（原版 `angleV`/`angleH`）；
    // 摆姿走 poseYaw/poseElevation（原版 Ei.updateAnimation 的直接反解）。
    elevation: input.elevation,
    aimYaw: input.aimYaw,
    poseYaw,
    poseElevation,
    corrected: geom.corrected,
    locTipY: geom.locTipY,
    locTipZ: geom.locTipZ,
    tipMaxEscape: geom.tipMaxEscape,
  };
}

/**
 * 受限杆轴 → **摆姿角**（原版 `Ei.updateAnimation`，`1.pretty.js` @3527，逐字）：
 * ```js
 * const t = this.getKissDir();          // t = kissDir = −dir（杆头指向）
 * n.y = Math.atan2(t.x, t.z) - .5*π;    // 水平角
 * n.z = Math.asin(t.y);                 // 俯仰角
 * ```
 * 本函数按本工程的符号约定（`stick.ts`：`mesh.rotation.y = −yaw`、
 * `mesh.rotation.z = −elevation`，`rigOf` 的 `f` = 网格局部 +X 的世界像）等价换算：
 *
 *   poseYaw = atan2(−dir.z, −dir.x)，poseElevation = asin(dir.y)
 *
 * 于是**网格轴 = 受限轴**（f = −dir 归一）。这有两个非装饰性的后果：
 * 1. **画面让位 = 约束让位**：分支 B 的支撑点绕开接触圆是按这条轴算的，
 *    网格跟着这条轴摆，杆身才会真的擦着障碍球/库边过去 —— 增量式会让网格轴
 *    与约束轴差出 2° 基线，深位形下杆身仍然插进障碍球（实测 −10 mm）。
 * 2. **常态自带 ≈2° 的「桥手高」仰角**：`support − tip` 自带抬升分量
 *    （平杆无加塞时 `dir.y = 0.035`），原版的杆本来就是尾端微翘的，
 *    出杆方向也因此真正沿 `−dir`（物理侧 `stickKiss` 一直是这么算的），
 *    预测线与画面杆从此共轴。
 *
 * 水平角不受俯仰污染：`atan2` 只吃水平分量，分支 B 绕 `normal`（水平轴）旋转
 * 又不改变水平方向 ⇒ `verify_fpc.py` 那条「网格 +X 与相机 forward 水平夹角
 * = 0.000°」在直接反解下依然成立（无加塞时 poseYaw 逐位等于 aimYaw）。
 * 杆接近竖直时水平角无定义（`atan2(0,0)`），保持输入角。
 */
function poseAngles(dir: Vec3Like, inputYaw: number): { poseYaw: number; poseElevation: number } {
  return {
    poseYaw: Math.hypot(dir.x, dir.z) > 1e-9 ? Math.atan2(-dir.z, -dir.x) : inputYaw,
    poseElevation: Math.asin(clampNum(dir.y, -1, 1)),
  };
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
