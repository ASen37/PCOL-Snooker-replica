import { EPSILON } from '../../math/eps.js';
import { Mat3 } from '../../math/Mat3.js';
import { Vec3 } from '../../math/Vec3.js';
import { getParams } from '../../params.js';
import { V_STATES, type VStateValue } from '../constants.js';
import { SLEEP_ENERGY } from '../sleep.js';

/**
 * 刚体基类。
 *
 * 来源：docs/06 §3、§9.3；休眠与速度状态部分于 2026-10 从
 * `reverse/bundles/1.chunk.js` 逐行核对（见 `sleep.ts` 的头部说明）。
 *
 * ⚠️ 序列化硬要求（docs/10 §5.3）：**完全确定**。
 *    原版用 `-1 - Math.floor(10 * Math.random())` 填不可序列化对象的哨兵，
 *    本实现改为按类型写确定性标签 `serialTag`，见 `serialize()`。
 */
export abstract class Body {
  /** 唯一标识 */
  uid = 0;
  /** 是否参与模拟（出界/被预测器停用后为 false） */
  active = true;

  position = new Vec3();
  /** 线速度 */
  v = new Vec3();
  /** 角速度 */
  w = new Vec3();

  mass = 1;
  invMass = 1;
  readonly invInertia = new Mat3();

  /**
   * 逆转动惯量的**标量**形式。
   *
   * 球体各向同性，`I = 2/5 · m · r²`，所以 `I⁻¹` 是标量，
   * 求解器不必做矩阵运算。多面体（静态）恒为 0。
   * `invInertia` 矩阵保留是给未来非球形刚体用的。
   */
  invInertiaScalar = 0;

  restitution = 0;
  friction = 0;

  collisionGroup = 1;
  collisionMask = 0;

  /**
   * **连续碰撞检测轮次**（原版 `RigidBody.cdRound`）。
   *
   * `World.internalStep` 每把一颗球放进 `qCDSP`（扫球-面 TOI）/ `qCDSS`
   * （扫球-球 TOI）队列就 `cdRound++`；接触对象在 `resetPending*` 里记下
   * 当时的 `cdRound`，于是 `Contact.isOutdated()` 就能判出
   * 「这个待定/静止接触是不是本轮的产物」——本轮没被重新扫到的自动作废。
   *
   * ⚠️ 这是**唯一**的用法（`1.pretty.js:7791 / 7818` 两处 `cdRound++`），
   *    与球的速度缓存无关，不要拿它当版本号用。
   */
  cdRound = 0;

  /**
   * 速度是否需要在本步「再预测一次」（原版 `RigidBody.predictionDirty`）。
   *
   * 原版 `predVelocities()` 开头无条件置 `false`，并且只在**碰撞冲量**路径上
   * 被人为置 `true`（`CCD.updateIsland` 里「静止接触失效」那次，
   * `1.pretty.js:7207`）；TOI 循环里时间推进到某个撞击之后，
   * `1.pretty.js:7814` 只对仍为 `true` 的球跑 `predVelocities(dt − elapsed)`。
   *
   * ⚠️ 本工程**保留这个字段但不用它做过滤**：我们的求解器不写
   *    「静止接触失效」这个事件（见 `World.internalStep` 的说明），
   *    所以那一趟会对**全部**醒着的球跑一遍剩余时间的速度积分——
   *    与原版「步首 predVelocities(dt) + 每段 predVelocities(剩余)」的
   *    重力累积口径保持一致（总时长恰为本步 `dt`）。
   */
  predictionDirty = false;

  /** 速度变更计数（用于缓存失效） */
  vChangedCount = 0;

  // ---------------------------------------------------------------- 休眠
  //
  // 以下字段与 `body.step()`、`predVelocities()` 一起构成原版的休眠系统。
  // 判定用的「能量」是 getMotion() 的指数滑动平均（EMA），而非瞬时速度。

  /** 是否已休眠（速度归零、跳过积分） */
  asleep = false;
  /**
   * 休眠能量（EMA）。
   *
   * 🔴 2026-11 修（F3）：初值从 `0` 改成 `minEnergy`。
   *
   * 原版 `RigidBody` 构造时给的是 `minEnergy`；我们原来给 0，于是「刚创建/刚摆好、
   * 还没跑过任何一步」的球能量是 0 ⇒ 只要它第一步的 motion 低于 `minEnergy`
   * （碰撞把速度抹掉之后极易发生）就**当场判睡**。
   * 实测：母球距目标球 2R（相切）时出杆，**第 1 步就 `asleep = true`、v/w 归零**，
   * 撞后 0.5 s 位移 `0.000000 m`（真靶 0.017260）。
   */
  energy = SLEEP_ENERGY.minEnergy;
  /**
   * **本子步求解开始之前**的 motion（`getMotion()`）。
   *
   * 🔴 2026-11 修（F3）：原版 `ball.step(TOI)` 发生在**碰撞之前**，所以它的 EMA
   * 看到的是「撞前的高速」；我们的 `step()` 排在求解**之后**，看到的是被冲量抹平的
   * 速度 ⇒ EMA 永远充不上电 ⇒ 撞完就睡。
   * `World.substep()` 每步在求解前把它记下来，`step()` 用两者的**较大值**参与 EMA。
   */
  motionBefore = 0;
  /**
   * 本步是否**允许**进入休眠。
   *
   * 求解器一旦对这个球做过穿透分离，就会把它置为 false——
   * 因为「刚被推开」说明它仍处在接触中，此时冻住会留下重叠。
   */
  canSleep = true;
  /** 速度状态（相对上一子步） */
  vState: VStateValue = V_STATES.ZERO;

  /** 上一子步的速度方向（单位向量） */
  readonly vProp0Dir = new Vec3();
  /** 上一子步的速度平方 */
  vProp0Sq = 0;

  /** 当前速度方向（单位向量） */
  readonly vDir = new Vec3();
  /** 当前角速度方向（单位向量，仅供调试） */
  readonly wDir = new Vec3();

  /** 速度平方（性能优化：避免重复开方） */
  vSq = 0;
  /** 角速度平方 */
  wSq = 0;
  /** 本子步位移平方（原版用于决定是否重算岛） */
  steppedLenSq = 0;

  // ------------------------------------------------------------ 穿透信息

  /** 最近一次被求解器分离时的穿透深度 */
  penetration = 0;
  /** 分离位移（原版在下一子步把球沿此方向推出） */
  readonly peneOffset = new Vec3();

  /** 是否可以序列化（不可序列化的对象跳过状态保存） */
  serializable = true;

  constructor(uid = 0) {
    this.uid = uid;
  }

  /** 每步之后更新派生量（vSq / wSq 等） */
  updateDerived(): void {
    this.vSq = this.v.lengthSq();
    this.wSq = this.w.lengthSq();
  }

  /**
   * 只重算派生缓存，**不做零速度保护**。
   *
   * `updateVProps()` 会在速度极小时把速度清成 0 并清掉方向向量——
   * 那是运行时的数值卫生手段。但 `World.restore()` 需要**逐位还原**，
   * 一旦调用 `updateVProps()`，被保存下来的微小速度（如 8.5e-4 m/s）
   * 就会被抹成 0，save/restore 不再等价（预测器会因此产生漂移）。
   * 所以还原路径用这个「干净重算」版本。
   */
  refreshDerived(): void {
    this.vSq = this.v.lengthSq();
    this.wSq = this.w.lengthSq();
    if (this.vSq > 0) this.vDir.scaleVector(1 / Math.sqrt(this.vSq), this.v);
    if (this.wSq > 0) this.wDir.scaleVector(1 / Math.sqrt(this.wSq), this.w);
  }

  /** 运动量：休眠判据的输入。球体覆写为含转动惯量的版本 */
  getMotion(): number {
    return this.vSq + this.wSq;
  }

  /**
   * 更新速度派生量（方向 + 能量归零保护）。
   *
   * 原文 `updateVProps()`：速度平方低于 `EPSILON` 时**直接把速度清零**——
   * 这是原版抑制「数值尾巴」（永远趋近于 0 但到不了 0）的手段。
   */
  updateVProps(): void {
    const vsq = this.v.lengthSq();
    if (vsq < EPSILON) {
      this.v.set(0, 0, 0);
      this.vDir.set(0, 0, 0);
      this.vSq = 0;
    } else {
      this.vSq = vsq;
      this.vDir.scaleVector(1 / Math.sqrt(vsq), this.v);
    }

    const wsq = this.w.lengthSq();
    if (wsq < EPSILON) {
      this.w.set(0, 0, 0);
      this.wDir.set(0, 0, 0);
      this.wSq = 0;
    } else {
      this.wSq = wsq;
      this.wDir.scaleVector(1 / Math.sqrt(wsq), this.w);
    }
  }

  /**
   * 更新速度状态（docs/06 §6.1 的四种状态）。
   *
   * 原文 `updateVState()`：
   * ```js
   * 0 === vSq ? ZERO : vSq > vProp0_sq ? FASTER : (1 - EPSILON) > vDir·vProp0_dir ? DIR_CHANGE : SLOWER
   * ```
   */
  updateVState(): void {
    const e = this.vSq;
    if (e === 0) {
      this.vState = V_STATES.ZERO;
    } else if (e > this.vProp0Sq) {
      this.vState = V_STATES.FASTER;
    } else {
      this.vState = 1 - EPSILON > this.vDir.dot(this.vProp0Dir) ? V_STATES.DIR_CHANGE : V_STATES.SLOWER;
    }
  }

  /** 入睡：速度清零，能量归零 */
  setSleep(): void {
    if (this.asleep) return;
    this.asleep = true;
    this.energy = 0;
    this.vProp0Dir.set(0, 0, 0);
    this.vProp0Sq = 0;
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.vSq = 0;
    this.wSq = 0;
    this.vState = V_STATES.ZERO;
  }

  /**
   * 唤醒。
   *
   * ⚠️ 能量不是置 0 而是置为 `wakeUpEnergy`——否则刚醒来就会立刻满足休眠条件，
   *    出现「球被撞了一下却纹丝不动」。
   */
  wakeUp(): void {
    if (!this.asleep) return;
    this.asleep = false;
    this.energy = SLEEP_ENERGY.wakeUpEnergy;
  }

  /**
   * 记录一次穿透分离（原版 `addPeneOffset`）。
   *
   * 求解器**不直接搬动位置**，而是把「该往哪推、推多少」记在这里，
   * 由下一个子步的 `step()` 统一施加。这样做的两个好处：
   * 1. 分离发生在位置积分之后不会与速度积分打架；
   * 2. `step()` 施加分离位移时会把 `canSleep` 置 false——刚被推开说明仍在接触中，
   *    此时冻住会把重叠永久留在场景里。
   *
   * @param penetration 带符号穿透深度（**负值 = 重叠**）
   * @param offset 分离位移（世界向量）
   */
  addPeneOffset(penetration: number, offset: Readonly<Vec3>): void {
    // 只保留最深的那个（原版：`t < this.penetration && (...)`）
    if (penetration < this.penetration) {
      this.penetration = penetration;
      this.peneOffset.copy(offset);
      if (penetration < -0.001) this.wakeUp();
    }
  }

  /**
   * 单个子步的积分 + 休眠判定。
   *
   * 原文 `step(t)`（2026-10 从 bundle 核对）：
   * ```js
   * step(t) {
   *   if (this.asleep) { steppedLenSq = 0; penetration = 0; return true; }
   *   position.addScaled(v, t);
   *   if (penetration !== 0) { position.add(peneOffset); penetration = 0; canSleep = false; }
   *   orientation.integrate(w, t);
   *   acc.copy(gravity);
   *   steppedLenSq = vSq * t;
   *   let e = Math.pow(baseSleepBias, t);
   *   let i = e * energy + (1 - e) * getMotion();
   *   if (i > maxEnergy) i = maxEnergy;
   *   else if (i < minEnergy && canSleep) { setSleep(); return true; }
   *   energy = i;
   *   vProp0_dir.copy(vDir);
   *   vProp0_sq = vSq;
   *   return false;
   * }
   * ```
   *
   * @returns 本次调用后是否处于休眠状态（原版用它统计「还醒着的球数」）
   */
  step(dt: number): boolean {
    if (this.asleep) {
      this.steppedLenSq = 0;
      this.penetration = 0;
      return true;
    }

    this.position.addScaled(this.v, dt);

    // 上一子步求解器留下的分离位移，在这里补上（原版的 peneOffset 机制）
    if (this.penetration !== 0) {
      this.position.add(this.peneOffset);
      this.penetration = 0;
      this.canSleep = false;
    }

    this.steppedLenSq = this.vSq * dt;

    const e = Math.pow(getParams().sleep.baseSleepBias, dt);
    /*
     * 🔴 F3：EMA 用「**本子步求解之前**的 motion」与「当前 motion」的较大值。
     *
     * 原版 `ball.step(TOI)` 在碰撞之前跑，所以它的 EMA 看到撞前的高速；
     * 我们的 `step()` 在求解之后，看到的是被冲量抹平的速度 ⇒ 永远充不上电
     * ⇒ 「出杆后第一个子步就撞球」时母球当场判睡（实测位移 0.000000 m）。
     */
    const motion = Math.max(this.getMotion(), this.motionBefore);
    let i = e * this.energy + (1 - e) * motion;
    if (i > SLEEP_ENERGY.maxEnergy) {
      i = SLEEP_ENERGY.maxEnergy;
    } else if (i < SLEEP_ENERGY.minEnergy && this.canSleep) {
      this.setSleep();
      return true;
    }
    this.energy = i;
    this.vProp0Dir.copy(this.vDir);
    this.vProp0Sq = this.vSq;
    return false;
  }

  // ------------------------------------------------------------ 序列化

  /**
   * 序列化时的类型标签。
   *
   * 🔴 这是对原版缺陷的**结构性修复**（docs/10 §5.3）。
   *
   * 原版 `ri.serialize` 里有这样一行：
   * ```js
   * t.push(-1 - Math.floor(10 * Math.random()));
   * ```
   * 用**随机数**给「不可序列化的对象」填哨兵值。后果是：
   * 同一个物理状态序列化两次会得到不同的字节 →
   * 「保存 → 还原」不再可复现 → 预测器与关键帧回放都会漂移。
   *
   * 本实现按类型写**确定性标签**：
   * - 可序列化对象 → `serialTag`（Body = 1 / BallBody = 2）
   * - 不可序列化对象 → `SERIALIZE_SENTINEL`（常量 -1）
   *
   * 于是随机数在结构上就**无处可插**，不需要靠纪律去防守。
   */
  protected get serialTag(): number {
    return SERIAL_TAG_BODY;
  }

  /** 把状态写入数组（只写已知字段，**不给随机数留位置**） */
  serialize(out: number[]): void {
    out.push(this.serializable ? this.serialTag : SERIALIZE_SENTINEL);
    out.push(this.active ? 1 : 0);
    out.push(this.position.x, this.position.y, this.position.z);
    out.push(this.v.x, this.v.y, this.v.z);
    out.push(this.w.x, this.w.y, this.w.z);
  }

  /**
   * 从数组还原状态。
   *
   * @returns 下一个对象应当读取的偏移量
   */
  deserialize(data: readonly number[], offset: number): number {
    let o = offset;
    const tag = data[o++] ?? SERIALIZE_SENTINEL;
    if (tag === SERIALIZE_SENTINEL) return o; // 该对象本就不参与序列化
    if (tag !== this.serialTag) {
      throw new Error(`序列化数据与对象类型不匹配：期望标签 ${this.serialTag}，读到 ${tag}`);
    }
    this.active = data[o++] === 1;
    this.position.set(data[o++] ?? 0, data[o++] ?? 0, data[o++] ?? 0);
    this.v.set(data[o++] ?? 0, data[o++] ?? 0, data[o++] ?? 0);
    this.w.set(data[o++] ?? 0, data[o++] ?? 0, data[o++] ?? 0);
    return o;
  }
}

/** Body 的类型标签 */
export const SERIAL_TAG_BODY = 1;
/** BallBody 的类型标签 */
export const SERIAL_TAG_BALL = 2;

/** 每个基础刚体序列化的分量数（标签 + active + pos3 + v3 + w3） */
export const BODY_SERIAL_SIZE = 11;

/**
 * 序列化哨兵值。
 *
 * 对应原版 `ri.serialize` 的随机兜底缺陷（docs/10 §5.3）。
 * 必须是一个**不可能与合法对象标签冲突**的确定性常量，绝不能是随机数。
 */
export const SERIALIZE_SENTINEL = -1;
