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

  /**
   * 本接触的弹性系数与摩擦系数。
   *
   * 🔴 **2026-10 从 `1.chunk.js` 核对出的关键结构**：
   *    这两个值挂在 **Contact 上**，而不是靠求解器临时从两个刚体算出来。
   *    每种接触在 `reset*` 里按自己的语义设置：
   *
   *    | 接触类型 | restitution | friction |
   *    |---|---|---|
   *    | 球-球 | `min(bi, bj)` | `sqrt(bi · bj)` |
   *    | 球-面 | `min(ball, poly)` | `sqrt(ball · poly)` |
   *    | 球-尖头 | **0**（固定） | **0.9**（固定） |
   *
   * ⚠️ 尖头的 `friction = 0.9` 是**塞杆能成立的根本原因**：
   *    旋转只能来自切向摩擦冲量，而摩擦锥上限是 `μ · jn`。
   *    球-球 μ ≈ 0.01、球-面 μ ≈ 0.039（都很小，符合「清脆不粘」），
   *    只有球杆尖头用 0.9，才能把足够大的切向冲量灌进母球。
   */
  restitution = 0;
  friction = 0;

  /** 滚动摩擦（原版 `Contact.rollingFriction = 0.013`） */
  rollingFriction = 0.013;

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

  /**
   * 接近速度：`< 0` 表示正在接近（docs/06 §5.4 `getCloseSpeed`）。
   *
   * 🔴 **必须惰性重算**，不能只返回缓存字段。
   *
   * 岛式求解器是**按接近速度挑选最紧急接触**的：
   * ```js
   * if (contact.getCloseSpeed() < -EPSILON) this.solveContact(contact)
   * ```
   * 如果这个值停在 0（缓存从未刷新），求解器会认为「没有任何接触在接近」，
   * 于是**一个接触都不解**——表现为球直接穿过台面掉下去、母球穿过红球堆。
   * 这个 bug 在开发期真实发生过，所以这里直接把重算写进 getter，
   * 让「忘记刷新缓存」在结构上不可能发生。
   */
  getCloseSpeed(): number {
    this.updateRelVelocity();
    return this._closeSpeed;
  }

  /**
   * 重叠深度（**正数 = 真的重叠**）。
   *
   * ⚠️ 必须显式提供，因为两种接触的 `_penetration` **符号约定相反**：
   * - 球-球：`_penetration = (ri + rj) − d` → 重叠时**为正**
   * - 球-面：`_penetration = dist − radius` → 重叠时**为负**（且 > −EPSILON 会被夹成 0）
   *
   * 这是原版就存在的历史包袱（`docs/06` §4.3 / §4.4 两段伪码符号不同）。
   * 与其在求解器里到处判断类型，不如让每种接触自己回答「重叠了多少」。
   */
  abstract getOverlap(): number;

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
