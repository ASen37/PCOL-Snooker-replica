import { EPSILON } from '../../math/eps.js';
import { Vec3 } from '../../math/Vec3.js';
import type { BallBody } from '../body/BallBody.js';
import type { Body } from '../body/Body.js';

/**
 * 接触对象（基类）。
 *
 * 来源：docs/06 §4.2
 *
 * 接触对象由 ContactPool 复用，因此所有字段都是可写的，
 * 每次 `reset*` 系列方法负责重置需要的部分。
 * ⚠️ 不要在这里 `new Vec3()`——那会每步产生垃圾，破坏确定性（docs/10 §3.3）。
 */
export abstract class Contact {
  id = 0;
  /** 是否球-球接触 */
  isSS = false;

  /** 两个物体的 uid */
  idi = 0;
  idj = 0;
  /**
   * 球体侧（**永远是球**）。
   * 三种接触（球-球 / 球-面 / 球-尖头）的 `bi` 都是球，所以这里用 BallBody，
   * 这样力臂计算可以直接取 `bi.radius`。
   */
  bi!: BallBody;
  /** 另一侧（球 / 多面体 / 球杆尖头） */
  bj!: Body;

  /** 接触法线（由 bj 指向 bi 或反之，见具体子类） */
  protected readonly _normal = new Vec3();
  /** 接触点 */
  readonly contactPoint = new Vec3();
  /** 穿透深度 */
  protected _penetration = 0;

  /** Time of Impact（CCD 用） */
  toi = 0;
  /** 接触寿命（CCD 用） */
  life = 0;

  /** 接近速度（负值表示相互接近） */
  protected _closeSpeed = 0;

  /** 力臂：从物体中心指向接触点 */
  protected readonly _armI = new Vec3();
  protected _armLenI = 0;

  /** 相对速度缓存（世界空间） */
  protected readonly relativeVelW = new Vec3();
  protected relVelDirty = true;

  /** 速度变更计数缓存（用于判断相对速度缓存是否失效） */
  protected vChangedCountI = 0;

  get normal(): Readonly<Vec3> {
    return this._normal;
  }

  get penetration(): number {
    return this._penetration;
  }

  /** 接近速度：< 0 表示正在接近（docs/06 §5.4 `getCloseSpeed`） */
  getCloseSpeed(): number {
    return this._closeSpeed;
  }

  /** 更新力臂。球-球与球-面都是固定为球半径（docs/06 §4.3 / §4.4） */
  abstract updateForceArm(): void;

  /**
   * 更新相对速度与接近速度。
   *
   * 来源：docs/06 §5.4 `solveContact` 第 1 步。
   * TODO(M2)：补上角速度项（球体旋转会改变接触点的相对速度）。
   */
  updateRelVelocity(): void {
    this.relativeVelW.subVectors(this.bi.v, this.bj.v);
    this.relDirtyReset();
    this._closeSpeed = this.relativeVelW.dot(this._normal);
  }

  protected relDirtyReset(): void {
    this.vChangedCountI = this.bi.vChangedCount;
    this.relVelDirty = false;
  }

  /** 穿透分离（docs/06 §5.4 `_solvePene`） */
  solvePenetration(): void {
    if (this._penetration <= -EPSILON) return;
    const totalInvMass = this.bi.invMass + this.bj.invMass;
    if (totalInvMass <= 0) return;
    const correction = this._penetration / totalInvMass;
    this.bi.position.addScaled(this._normal, correction * this.bi.invMass);
    this.bj.position.addScaled(this._normal, -correction * this.bj.invMass);
  }
}
