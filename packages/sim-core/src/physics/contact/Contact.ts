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
  /**
   * 接触寿命（CCD 用）。
   *
   * 🔴 2026-11（TOI 切分）：照原版 `Contact` 的语义——`life` = **这个待定接触
   * 已经挺过了几轮 TOI 扫描**。
   *
   * - `life === 0`：本轮扫描**首次**发现的待定接触 ⇒ 入 `actings`（resting）并解算；
   * - `life > 0`：上一轮就发现了、本轮仍然存在（`step2` 把消费掉的时间累加进
   *   `life`）⇒ 原版只把它 `markRecheck`，**不再重复 `actings.add`**；
   * - 若下一轮扫描发现它不再碰撞，就 `free()` 丢掉。
   */
  life = 0;

  /**
   * **连续检测轮次**（`Body.cdRound` 的快照）。
   *
   * 原版 `Contact.isOutdated()`：`cdRoundI !== bi.cdRound` ⇒ 该接触是上一轮的
   * 产物。`World` 每把一颗球放进 `qCDSP`/`qCDSS` 队列就 `cdRound++`，
   * 于是「本轮没被重新扫到的接触」自动作废。
   */
  cdRoundI = -1;
  /** 同 `cdRoundI`，球-球接触的第二侧 */
  cdRoundJ = -1;

  /**
   * 被显式作废（球被停用、或球降到 SLOWER 档以下）。
   *
   * 原版 `PendingStack.outdateAllSSWithId(uid)` 与 `World.inactivateBall` 用它。
   */
  markedAsKilled = false;

  /**
   * 本接触是否**已经被发布进 `actings`**（TOI 路径专用，原版靠 `life !== 0` 表达）。
   *
   * ## 🔴 为什么不能只用 `life`（2026-11 实测踩到的坑）
   *
   * 原版用 `life !== 0` 表达「这个待定接触上一轮就发现过了」，前提是
   * **同一个接触对象会在待定队列里存活到下一轮**（对象池 + 栈引用）。
   *
   * 本工程的**球-球**接触满足这个前提（一次扫描里同一个球对拿到同一个槽位），
   * 但**球-面**接触不满足：同一个球对每轮扫描都会 `acquireSP()` 拿到
   * **下一个空槽位**，于是「同一张面、同一颗球」每轮都是**新对象**、
   * `life` 恒为 0 ⇒ `life !== 0` 的过滤失效 ⇒ 它被当成新撞击反复发布
   * ⇒ `elapsed` 永远不前进 ⇒ `TOI 循环溢出`（实测：开球后静置时 100 轮直接炸）。
   *
   * 用一个**显式**标志代替 `life`，由 `World` 在发布时置位、
   * 在借出新对象时清零（`ContactPool.acquireSS/acquireSP`）。
   */
  publishedInToi = false;

  /**
   * 本接触是在**本物理步的第几代**被借出的（`ContactPool.generation`）。
   *
   * TOI 切分用 `ContactPool.reopen()` 开新代，于是
   * 「本代新增的接触」= `pool.contactsFrom(pool.currentGenerationStart)`。
   * 只有它们才需要在本轮被 `solveList(force = false)` 解算
   * （等价原版 `Island.push/merge → dirty = true`）。
   */
  generation = 0;

  /**
   * resting 接触的「上次校验时 `bi` 的位置」（原版 `restingCheckPosI`）。
   *
   * `needsUpdateResting()` 用它判断「这颗球动过没有」——
   * 没动过（差 < 1e-5）就不必重新做离散重叠测试。
   */
  protected readonly restingCheckPosI = new Vec3();
  /** 球-球接触的第二侧位置快照 */
  protected readonly restingCheckPosJ = new Vec3();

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

  /**
   * 更新力臂。球-球与球-面都是固定为球半径（docs/06 §4.3 / §4.4）
   */
  abstract updateForceArm(): void;

  /**
   * 绑定接触的两侧（原版 `Contact.resetWithBiBj`，`1.pretty.js:6298`）。
   *
   * ⚠️ 原版这个方法**只**在对象真的换了才重新绑定（`if (this.bi !== bi || ...)`），
   *    本工程保留这个短路：`resetPending*` 每次都会调它，短路能省掉重复的
   *    `idi/idj` 赋值。
   */
  resetWithBiBj(bi: BallBody, bj: Body): void {
    if (this.bi !== bi || this.bj !== bj) {
      this.bi = bi;
      this.bj = bj;
      this.idi = bi.uid;
      this.idj = bj.uid;
    }
    this.markedAsKilled = false;
  }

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

  // ------------------------------------------------------------ TOI 待定接触
  //
  // 以下四个方法对应原版 `Contact` 的 resting / pending 账本
  // （`1.pretty.js:6307` 的 `isOutdated`、`6312` 的 `startResting`、
  //  `9117/9121` 的 `resort`、`9174/9180/9183` 的 `reset*`）。

  /**
   * 固化「静止接触」状态（原版 `Contact.startResting()`）。
   *
   * ⚠️ 只快照位置，**不改法线/力臂**：法线在 `resetWithBiBj`（检测那一刻）
   *    或 `resetPending*`（TOI 那一刻）已经算好了，之后冲量会把球推开，
   *    若此时重算法线就会把接触法向「转过去」，正是要消除的那个失真。
   */
  freeze(): void {
    this.restingCheckPosI.copy(this.bi.position);
    this.restingCheckPosJ.copy(this.bj.position);
  }

  /**
   * 结算接触的材质系数（原版 `Contact.startResting()`，`1.pretty.js:6312`）。
   *
   * ```js
   * startResting() {
   *   this.restingCheckPosI.copy(this.bi.position);
   *   this.restitution = t.restitution > e.restitution ? e.restitution : t.restitution  // min
   *   this.friction    = t.friction    > e.friction    ? t.friction    : e.friction      // max
   * }
   * ```
   *
   * 🔴 这是全 bundle **唯一**的材质合成点，**弹性取 min、摩擦取 max**
   * （两行共用同一个 `>` 三元式，是照抄的痕迹；详见 `SPContact` 那段
   * 「差 3.87 倍」的说明）。
   *
   * ## 为什么必须单独有这个方法（2026-11 TOI 改造踩到的坑）
   *
   * 本工程的 `resetWithBiBj`（离散检测路径）**顺便**算过这两个值，
   * 但 TOI 路径的 `resetPending*` 是「新建/复用接触 → 只设法线、TOI、穿透」，
   * 走的是**对象池里最后一个用户的残留值**。
   * 实测症状：静置在台面上的球 `contact.friction === 0`、
   * 切向摩擦冲量恒为 0 ⇒ 球**永远不滚**（`w` 恒为 0）、
   * 线速度一分不减（`v.x` 恒等于 1.0 而不是每步 −0.0476）。
   *
   * 所以 TOI 路径必须在发布接触时显式调一次本方法。
   */
  startResting(): void {
    this.freeze();
    this.restitution = Math.min(this.bi.restitution, this.bj.restitution);
    this.friction = Math.max(this.bi.friction, this.bj.friction);
  }

  /**
   * 这个接触是否已经作废（原版 `Contact.isOutdated()`，
   * `1.pretty.js:6307` / `SSContact.isOutdated` @7529）。
   *
   * 判据是**连续检测轮次**：`World` 每轮把进入 `qCDP/qCDS` 的球 `cdRound++`，
   * 只在那一轮重新扫到的接触才会打上新的 `cdRound`，其余全部作废。
   */
  isOutdated(): boolean {
    return this.cdRoundI !== this.bi.cdRound || this.markedAsKilled;
  }

  /**
   * resting 接触是否需要重新校验（原版 `Contact.needsUpdateResting()`）。
   *
   * ⚠️ 用 `almostEquals`（1e-5 阈值），这正是「静止相贴的球不会被反复
   *    `dcdSS` 判死」的原因——见 `Vec3.almostEquals`。
   */
  needsUpdateResting(): boolean {
    return !this.restingCheckPosI.almostEquals(this.bi.position);
  }


  /** 显式作废（球被停用 / 降到 SLOWER 档以下） */
  kill(): void {
    this.markedAsKilled = true;
  }
}
