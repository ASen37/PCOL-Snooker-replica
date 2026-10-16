import { EPSILON } from '../../math/eps.js';
import { Vec3 } from '../../math/Vec3.js';
import type { BallBody } from '../body/BallBody.js';
import type { PolyBody } from '../body/PolyBody.js';
import { Contact } from './Contact.js';

/**
 * 球-面接触（Sphere-Poly）。
 *
 * 来源：docs/06 §4.4
 */
export class SPContact extends Contact {
  override isSS = false;

  /** 接触点相对面法线的缓存（避免每步重算） */
  readonly faceNormal = new Vec3();

  /**
   * 用穿透深度与接触点初始化。
   *
   * 原文对应 `resetRestingWithPeneCP(penetration, contactPoint)`：
   * ```js
   * this._penetration = penetration > -EPSILON ? 0 : penetration;
   * this.contactPoint.copy(contactPoint);
   * // 法线从接触点指向球心
   * this._normal.subVectors(this.bi.position, this.contactPoint);
   * let d = this._normal.length();
   * if (d < EPSILON) this._normal.copy(this.bj.normal);
   * else this._normal.scale(1 / d);
   * ```
   *
   * ⚠️ 注意：`_normal` 是「接触点 → 球心」，而 `bj.normal` 是「面的外法线」，
   * 两者方向**一致**（都背离台面指向球）。
   */
  resetRestingWithPeneCP(ball: BallBody, poly: PolyBody, penetration: number, contactPoint: Vec3): void {
    this.bi = ball;
    this.bj = poly;
    this.idi = ball.uid;
    this.idj = poly.uid;

    this._penetration = penetration > -EPSILON ? 0 : penetration;
    this.contactPoint.copy(contactPoint);

    this._normal.subVectors(ball.position, this.contactPoint);
    const d = this._normal.length();
    if (d < EPSILON) this._normal.copy(poly.normal);
    else this._normal.scale(1 / d);

    this.faceNormal.copy(poly.normal);

    /*
     * ---- 弹性取 **min**、摩擦取 **max**（两行别写成同一种合并方式）----
     *
     * 原版 `Contact.startResting()`（`1.pretty.js:6312`，全 bundle **唯一**的合成点）：
     * ```js
     * this.restitution = t.restitution > e.restitution ? e.restitution : t.restitution   // ← min
     * this.friction    = t.friction    > e.friction    ? t.friction    : e.friction       // ← max！
     * ```
     *
     * 🔴 2026-11 修：这里原来写的是 `Math.sqrt(ball.friction * poly.friction)`
     * ⇒ 球-台面 μ = `sqrt(0.01 × 0.15) = 0.03873`，而原版是 `max(0.01, 0.15) = 0.15`
     * —— **差 3.87 倍**（`frictionS = 0.01` 是球、`frictionP = 0.15` 是台面/库边）。
     *
     * 后果**不在碰撞帧**，而在**撞前的滑移期**：母球带侧旋滑行时台面摩擦决定自旋怎么被
     * 削减/换向。μ 小 3.87 倍 ⇒ 撞球那一刻侧旋已经差了几十 rad/s ⇒ 撞后轨迹整个不一样。
     * 与参考实现对拍（带侧塞直推，同一场景）：
     *
     * | step | 参考 `cue.w.z` | 我们（旧 μ） | 我们（μ = 0.15） |
     * |---|---|---|---|
     * | 30 | −76.60 | **−27.68** | **−74.92** |
     * | 50 | −57.18 | −35.94 | **−68.57** |
     *
     * 位置轨迹偏差：110 步后横向 **193.4 mm → 2.5 mm**（缩小 77 倍）。
     *
     * ⚠️ 「反直觉但正确」：原版对 `restitution` 取 min、对 `friction` 取 **max**，
     *    两行共用同一个 `>` 三元式（照抄的痕迹）。参考复刻 `Contact.ts` 也照抄了 max。
     */
    this.restitution = Math.min(ball.restitution, poly.restitution);
    this.friction = Math.max(ball.friction, poly.friction);

    this.updateForceArm();
  }

  override updateForceArm(): void {
    this._armLenI = this.bi.radius;
    this._armI.scaleVector(-this._armLenI, this._normal);
    // 球-面：多面体是**静态**的（invMass=0、invInertiaScalar=0），力臂恒为零向量。
    // 因此库边不会「被撞动」，球也不会因为撞库边而获得旋转以外的异常力矩。
    this._armJ.set(0, 0, 0);
  }

  /**
   * 球-面的 `_penetration = dist − radius`，**重叠时为负**，
   * 所以重叠深度要取反（与球-球相反，见 Contact.getOverlap 的说明）。
   */
  override getOverlap(): number {
    return -this._penetration;
  }

  /**
   * 用**精确 TOI 时刻的位形**初始化一个待定球-面接触。
   *
   * 逐字对应原版 `SpherePolyContact.resetPendingWithToiPeneCP / ...Normal`
   * （`1.pretty.js:9181` / `9184`）：
   * ```js
   * resetPendingWithToiPeneCP(bi, poly, toi, pene, closestPoint) {
   *   this.resetWithBiBj(t, e), this.toi = i,
   *   this._penetration = s > -r ? 0 : s, this.cdRoundI = t.cdRound,
   *   this.life = 0, this.contactPoint.copy(n),
   *   this.normalUpdateHandler = this.normalUpdateCP, this.markNormalDirty()
   * }
   * ```
   *
   * ⚠️ **零穿透**（`pene` 恒为 0）：TOI 处球心到平面/最近点的距离恰好等于半径。
   *
   * ⚠️ 球-面**只有球一侧**有 `cdRound`（原版 `SpherePolyContact` 不覆写
   *    `isOutdated`，用的是基类只查 `bi` 的那一版）——所以这里不碰 `cdRoundJ`。
   *
   * `customNormalHandler`（台布的「卷边」法线）在本工程尚未实现，因此
   * `hasCustomNormalHandler` 恒为假，走的是 `...Normal` 那一支。
   *
   * @param toi 撞击时刻（秒，相对本轮起点）
   * @param normal 撞击时刻的面法线（`resetPendingWithToiPeneNormal` 的口径）
   */
  resetPending(toi: number, normal: Readonly<Vec3>): void {
    this.toi = toi;
    this._penetration = 0;
    this.cdRoundI = this.bi.cdRound;
    this.life = 0;
    this.markedAsKilled = false;
    // 法线直接用撞击时刻的面法线（原版 resetPendingWithToiPeneNormal 的第 5 参）
    this._normal.copy(normal);
    this.faceNormal.copy(normal);
    this.contactPoint.copy(this.bi.position).addScaled(normal, -this.bi.radius);
    this.updateForceArm();
  }
}
