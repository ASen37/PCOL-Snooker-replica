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

    // 弹性取较小值（台面/库边的弹性低于球时由它主导）、摩擦取几何平均
    this.restitution = Math.min(ball.restitution, poly.restitution);
    this.friction = Math.sqrt(ball.friction * poly.friction);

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
}
