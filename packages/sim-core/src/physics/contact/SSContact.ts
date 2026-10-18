import type { BallBody } from '../body/BallBody.js';
import { Contact } from './Contact.js';

/**
 * 球-球接触（Sphere-Sphere）。
 *
 * 来源：docs/06 §4.3
 */
export class SSContact extends Contact {
  override isSS = true;

  /** 球-球接触的两侧都是球，因此收窄类型（基类里 bj 是通用 Body） */
  declare bj: BallBody;

  /**
   * 用两个球初始化法线、穿透深度与接触点。
   *
   * 原文对应 `resetWithBiBj(ball1, ball2)`：
   * ```js
   * this._normal.subVectors(ball1.position, ball2.position);
   * let d = this._normal.length();
   * this._penetration = (ball1.radius + ball2.radius) - d;
   * this.contactPoint.copy(ball1.position)
   *     .addScaled(this._normal, -ball1.radius / d * (ball1.radius + ball2.radius) / 2);
   * ```
   *
   * 注意 `_normal` 此时**尚未归一化**——接触点计算依赖它的原始长度 d。
   * 归一化必须在算完接触点之后。
   */
  resetWithBiBj(ball1: BallBody, ball2: BallBody): void {
    this.bi = ball1;
    this.bj = ball2;
    this.idi = ball1.uid;
    this.idj = ball2.uid;

    this._normal.subVectors(ball1.position, ball2.position);
    const d = this._normal.length();
    const rSum = ball1.radius + ball2.radius;
    this._penetration = rSum - d;

    this.contactPoint
      .copy(ball1.position)
      .addScaled(this._normal, (-ball1.radius / d) * (rSum / 2));

    if (d > 0) this._normal.scale(1 / d);

    /*
     * 弹性取 **min**、摩擦取 **max** —— 与原版 `Contact.startResting()`
     * （`1.pretty.js:6312`）一致。详见 `SPContact.ts` 里那段「差 3.87 倍」的说明。
     *
     * ⚠️ 球-球两侧都是 `frictionS = 0.01`，所以 `max` 与旧的 `sqrt` **今天数值相同**；
     *    但一旦两侧摩擦不同（调参面板可改 `frictionS`，或将来引入不同材质）就会分叉。
     */
    this.restitution = Math.min(ball1.restitution, ball2.restitution);
    this.friction = Math.max(ball1.friction, ball2.friction);

    this.updateForceArm();
  }

  override updateForceArm(): void {
    /*
     * 球-球：**两侧都有力臂**，所以两球都会获得旋转。
     *
     * ## 🔴 2026-11：两侧力臂必须**同向**（原版实测为证）
     *
     * `applyImpulse` 对 `bj` 乘 `sign = -1`，于是
     * `Δw_i = (armI × J)·invI`、`Δw_j = (armJ × J)·(−1)·invI`。
     *
     * 原来 `armJ` 与 `armI` **镜像**（`+Rn` vs `−Rn`）⇒ 两次负号抵消 ⇒ 两球拿到**同向**角冲量，
     * 违反角动量守恒。原版真靶（`_orig-phys-targets.md` §2，母球 `w.z = −8.787035` 正碰）：
     *
     * | | 母球 Δw | 目标球 Δw |
     * |---|---|---|
     * | 原版实测 | **−0.855261** | **+0.855261** |
     * | 我们（镜像力臂） | **+1.178840** ❌ | +0.855261 |
     *
     * ## 试过的两种改法都不行（记录，避免重复）
     *
     * | 改法 | 母球 Δw | 目标球 Δw |
     * |---|---|---|
     * | `armJ` 改同向 | −3.277 | **−0.810** ❌（原本 +0.855261 是**逐位正确**的） |
     * | `armI` 改同向 | −3.399 | **−0.932** ❌ |
     *
     * ⇒ **目标球那一侧本来就是对的，力臂方向不要动**。母球的偏差另有来源：
     * 去掉「球-布」接触后母球 Δw 变成 **+1.178840**（目标球仍是 0.855261）⇒
     * **球-布滑动摩擦在撞击那一步被算进去了**（每步约 −4.53 rad/s，见真靶文档 §1），
     * 而原版在撞击那一步母球已经离台（`v.y = +0.009`）⇒ 布面接触不再求解。
     * 下一步要用「逐接触的 Δw 记账」把这 1.38 倍的差额钉死，见 `docs/22` §8.5。
     */
    this._armLenI = this.bi.radius;
    this._armI.scaleVector(-this._armLenI, this._normal);
    this._armJ.scaleVector(this.bj.radius, this._normal);
  }

  /** 球-球的重叠量就是 `_penetration` 本身（重叠时为正） */
  override getOverlap(): number {
    return this._penetration;
  }
}
