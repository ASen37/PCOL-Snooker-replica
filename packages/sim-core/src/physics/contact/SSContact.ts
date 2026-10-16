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
  override resetWithBiBj(ball1: BallBody, ball2: BallBody): void {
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
    // 球-球：**两侧都有力臂**，所以两球都会获得旋转
    this._armLenI = this.bi.radius;
    this._armI.scaleVector(-this._armLenI, this._normal);
    this._armJ.scaleVector(this.bj.radius, this._normal);
  }

  /** 球-球的重叠量就是 `_penetration` 本身（重叠时为正） */
  override getOverlap(): number {
    return this._penetration;
  }

  /**
   * 用**精确 TOI 时刻的位形**初始化一个待定球-球接触。
   *
   * 逐字对应原版 `SSContact.resetPendingWithToiPene`（`1.pretty.js:7541`）：
   * ```js
   * resetPendingWithToiPene(bi, bj, toi, pene) {
   *   this.resetWithBiBj(t, e), this.toi = i,
   *   this._penetration = s > -a ? 0 : s,
   *   this.cdRoundI = t.cdRound, this.cdRoundJ = e.cdRound,
   *   this.life = 0, this.markNormalDirty()
   * }
   * ```
   *
   * ⚠️ **零穿透**：TOI 处两球恰好相切，所以 `pene` 恒为 0——这正是
   *    「在零穿透处解算」这个目标的落地方式（法向也不会被穿透量转过去）。
   *
   * ⚠️ `cdRoundJ` 必须一起打：球-球的 `isOutdated()` **两侧都查**
   *    （`1.pretty.js:7529`），这是它与球-面接触的唯一差别。
   *
   * @param toi 撞击时刻（秒，相对本轮的起点）
   */
  resetPending(toi: number): void {
    this.toi = toi;
    this._penetration = 0;
    this.cdRoundI = this.bi.cdRound;
    this.cdRoundJ = this.bj.cdRound;
    this.life = 0;
    this.markedAsKilled = false;
    // 位形已经由 resetWithBiBj 按 TOI 时刻的球心算好了法线/接触点/力臂；
    // 这里只需要把重叠量钉成 0 并打上轮次戳（不能重算法线，见 freeze 的说明）。
    this.updateForceArm();
  }

  /**
   * `isOutdated` 必须**两侧**都查（原版 `SSContact.isOutdated`，`1.pretty.js:7529`）。
   *
   * 与 `SPContact` 的差别就在这里：球-面只有球一侧有 `cdRound`。
   */
  override isOutdated(): boolean {
    return (
      this.cdRoundI !== this.bi.cdRound ||
      this.cdRoundJ !== this.bj.cdRound ||
      this.markedAsKilled
    );
  }

  /** 球-球的 resting 校验要看**两颗**球动过没有 */
  override needsUpdateResting(): boolean {
    return (
      !this.restingCheckPosI.almostEquals(this.bi.position) ||
      !this.restingCheckPosJ.almostEquals(this.bj.position)
    );
  }

  override freeze(): void {
    super.freeze();
    this.restingCheckPosJ.copy(this.bj.position);
  }
}
