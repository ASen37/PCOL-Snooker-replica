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
