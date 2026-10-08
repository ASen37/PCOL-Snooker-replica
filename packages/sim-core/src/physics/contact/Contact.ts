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
  protected readonly _armJ = new Vec3();
  protected _armLenI = 0;

  /** 复用临时向量（避免每步分配，见 docs/10 §3.3） */
  private readonly _tmpVelJ = new Vec3();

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

  /** 接触点 */
  get point(): Readonly<Vec3> {
    return this.contactPoint;
  }

  /** 球体力臂（球心 → 接触点） */
  get armI(): Readonly<Vec3> {
    return this._armI;
  }

  /**
   * 另一侧物体的力臂。
   *
   * - 球-球：两球都有力臂（可转动）
   * - 球-面：**多面体是静态的**，力臂恒为 (0,0,0) 且逆惯量为 0
   */
  get armJ(): Readonly<Vec3> {
    return this._armJ;
  }

  /** 接近速度：< 0 表示正在接近（docs/06 §5.4 `getCloseSpeed`） */
  getCloseSpeed(): number {
    return this._closeSpeed;
  }

  /** 更新力臂。球-球与球-面都是固定为球半径（docs/06 §4.3 / §4.4） */
  abstract updateForceArm(): void;

  /**
   * 更新相对速度与接近速度（**含角速度项**）。
   *
   * `v_rel = (vi + wi × ri) − (vj + wj × rj)`
   *
   * ⚠️ 必须带角速度项，否则球永远不会「转起来」——
   *    塞杆（side/top spin）的效果会完全丢失（docs/06 §5.4 第 1 步）。
   */
  updateRelVelocity(): void {
    const bi = this.bi;
    const bj = this.bj;

    // vi + wi × ri
    this.relativeVelW.crossVectors(bi.w, this._armI).add(bi.v);
    // 减去 (vj + wj × rj)
    this._tmpVelJ.crossVectors(bj.w, this._armJ).add(bj.v);
    this.relativeVelW.sub(this._tmpVelJ);

    this.relDirtyReset();
    this._closeSpeed = this.relativeVelW.dot(this._normal);
  }

  protected relDirtyReset(): void {
    this.vChangedCountI = this.bi.vChangedCount;
    this.relVelDirty = false;
  }
}
