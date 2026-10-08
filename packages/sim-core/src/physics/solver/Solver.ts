import { EPSILON } from '../../math/eps.js';
import { Vec3 } from '../../math/Vec3.js';
import { getParams } from '../../params.js';
import type { Contact } from '../contact/Contact.js';
import type { Island } from './Island.js';
import type { IslandManager } from './IslandManager.js';

/** 求解过程中的回调；返回 true 表示中断求解（预测器用它捕获首次撞击） */
export type SolveCallback = (contact: Contact) => boolean;

/** 求解统计（对应 docs/08 §2.4 的原版调试面板指标） */
export interface SolveStats {
  /** 本步求解的岛数 */
  nIslands: number;
  /** 本步求解的接触数 */
  nSolvedCts: number;
  /** 求解器被打断的次数（预测器捕获撞击） */
  nInterrupts: number;
}

/**
 * 岛式接触求解器（脉冲法）。
 *
 * 来源：docs/06 §5.4
 *
 * ## 求解流程（原文结构）
 *
 * ```
 * solveList(islands)
 *   └── solveIsland(island)
 *         ├── 最多 maxIter 次 solveMostUrgentChildren(island)
 *         └── solveChildrenPenetration(island)   // 穿透分离
 * ```
 *
 * ## 关键设计点
 *
 * 1. **「最紧急」而非「按顺序」**：每轮找出**接近速度最负**（最快接近）的接触
 *    求解。这是原版的做法，也直接影响手感——`maxIter = 4` 的次数限制下，
 *    按顺序遍历与按紧迫度遍历的收敛结果不同。
 * 2. **弹性取两侧较小值**：`e = Math.min(bi.restitution, bj.restitution)`
 *    （文档 §5.4 原文）。因为台面/库边的弹性低于球，取小值让「球撞台面」
 *    的回弹由台面主导。
 * 3. **含角速度项**：球有旋转，接触点的相对速度必须计入 `w × r`，
 *    否则球永远不会「转起来」，塞杆效果会丢失。
 */
export class Solver {
  static sharedInstance: Solver | null = null;

  /** 求解被中断（预测器捕获到撞击时为 true） */
  interrupt = false;
  private callback: SolveCallback | null = null;

  /** 复用的临时向量（避免每步分配，见 docs/10 §3.3） */
  private readonly _tmpA = new Vec3();
  private readonly _tmpB = new Vec3();
  private readonly _velI = new Vec3();
  private readonly _velJ = new Vec3();
  private readonly _rel = new Vec3();
  private readonly _tangent = new Vec3();
  private readonly _impulse = new Vec3();
  private readonly _dw = new Vec3();

  readonly stats: SolveStats = { nIslands: 0, nSolvedCts: 0, nInterrupts: 0 };

  /**
   * 当前子步时长（秒）。
   *
   * 用于 `bounceThreshold = 2.3 · dt · (g · n)`——原版把阈值挂在
   * `stepSize` 的 setter 上（见 `sleep.ts`），这里由 `World` 每子步写入，
   * 保证子步细分时阈值也跟着缩放。
   */
  stepDt = 0.0167;

  get maxIter(): number {
    return getParams().solver.maxIter;
  }

  /** 替换回调；预测器用 `reset(cb)`，用完 `reset(null)` 复原 */
  reset(callback: SolveCallback | null): void {
    this.callback = callback;
    this.interrupt = false;
    this.stats.nIslands = 0;
    this.stats.nSolvedCts = 0;
    this.stats.nInterrupts = 0;
  }

  /**
   * 求解所有岛。
   *
   * 岛的顺序由 `IslandManager` 保证确定（按根序号升序），
   * 因此求解顺序可复现（docs/10 §3.3）。
   */
  solveList(islandList: IslandManager): void {
    const islands = islandList.islands;
    this.stats.nIslands = islands.length;
    this.stats.nSolvedCts = 0;
    this.stats.nInterrupts = 0;

    for (let i = 0; i < islands.length; i++) {
      if (this.interrupt) return;
      this.solveIsland(islands[i]);
    }
  }

  /** 求解单个岛 */
  solveIsland(island: Island): void {
    island.dirty = false;
    const maxIter = this.maxIter;

    for (let e = 0; e < maxIter; e++) {
      if (this.solveMostUrgentChildren(island)) break;
    }
    // 穿透分离放在迭代之后：先把速度处理好，再统一推出重叠
    this.solveChildrenPenetration(island);
  }

  /**
   * 求解岛内最紧急的接触。
   *
   * 原文（docs/06 §5.4 与 `1.chunk.js` 一致）：
   * ```js
   * _solveMostUrgentChildren(island) {
   *   if (island.totalItems === 1) { ...单接触快路径...; return true }
   *   for (let n = 0, o = island.totalItems; n !== o; ++n) {
   *     // 找出当前「最紧急」（接近速度最负）的接触
   *     ...
   *     if (!(worst && worstSpeed < -EPSILON)) return true;
   *     this.solveContact(worst);
   *     if (callback(worst)) { interrupt = true; return true }
   *   }
   *   return false;
   * }
   * ```
   *
   * ## 🔴 内层这个 `totalItems` 次循环绝对不能省
   *
   * 每轮只解**一个**接触。若只解一个就返回，那么外层 `maxIter = 4` 的限制
   * 会让「一个岛每步最多只解 4 个接触」。
   *
   * 而**所有静置在台面上的球，都会通过台面这一个多面体连成同一个岛**
   * （22 个台面接触 + 若干球间接触 = 33 项）。于是：
   * - 正确的实现：每步最多 `4 × 33 = 132` 次接触求解，够用
   * - 漏掉内层循环：每步只能解 4 个 → 剩下 18 个球的重力速度没被抵消
   *   → **它们每步下沉 `g·dt² ≈ 5.3 mm`，然后因为动能太低直接睡着，
   *   永远陷在台面里**
   *
   * 这个 bug 在开发期真实出现过（表现为「开局 18 个球比台面低 5 毫米」）。
   *
   * @returns 是否应当结束本岛的迭代
   */
  private solveMostUrgentChildren(island: Island): boolean {
    const contacts = island.contacts;
    if (contacts.length === 0) return true;

    // 快路径：单接触岛
    if (contacts.length === 1) {
      const c = contacts[0];
      if (c.getCloseSpeed() < -EPSILON) {
        this.solveContact(c);
        return this.fireCallback(c);
      }
      return true;
    }

    // 一般路径：最多求解 totalItems 个最紧急接触
    for (let n = 0; n < contacts.length; n++) {
      let worst: Contact | null = null;
      let worstSpeed = 0;
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const s = c.getCloseSpeed();
        if (s < worstSpeed) {
          worstSpeed = s;
          worst = c;
        }
      }

      if (!worst || worstSpeed >= -EPSILON) return true; // 无接近接触 → 结束

      this.solveContact(worst);
      if (this.fireCallback(worst)) return true;
    }
    return false;
  }

  /** 触发回调；返回 true 表示求解被中断 */
  private fireCallback(contact: Contact): boolean {
    if (this.callback && this.callback(contact)) {
      this.interrupt = true;
      this.stats.nInterrupts++;
      return true;
    }
    return false;
  }

  /** 穿透分离：把重叠的物体推出 */
  private solveChildrenPenetration(island: Island): void {
    for (let i = 0; i < island.contacts.length; i++) {
      const c = island.contacts[i];
      if (c.getOverlap() > EPSILON) this.separate(c);
    }
  }

  /**
   * 位置修正（原版的 `_sloveChildrenPene` + `addPeneOffset`）。
   *
   * ⚠️ 这里**不直接搬动位置**，而是把分离位移记到物体的 `peneOffset` 上，
   *    由下一个子步的 `Body.step()` 统一施加。原因见 `Body.addPeneOffset`。
   *
   * ⚠️ 修正方向（很容易写反，写反的后果是**把球往碰撞面里推**）：
   *    接触法线 `n` 由 `bj` 指向 `bi`，所以
   *    - `bi` 沿 **+n** 移动（远离 bj）
   *    - `bj` 沿 **−n** 移动（远离 bi）
   *
   *    这与冲量方向完全一致（`applyImpulse` 里 bi 取 +impulse、bj 取 −impulse）。
   *    开发期这里写反过一次，表现为「球越推越陷进台面，最后掉出台面」。
   */
  private separate(contact: Contact): void {
    const pen = contact.getOverlap();
    const totalInvMass = contact.bi.invMass + contact.bj.invMass;
    if (totalInvMass <= 0) return;

    // 分离比例：一次修正掉大部分重叠但不完全（避免抖动）
    const BETA = 0.8;
    const correction = (pen * BETA) / totalInvMass;
    const n = contact.normal;

    // 负值 = 重叠（与原版 addPeneOffset 的符号约定一致）
    this._tmpA.scaleVector(correction * contact.bi.invMass, n);
    this._tmpB.scaleVector(-correction * contact.bj.invMass, n);
    contact.bi.addPeneOffset(-pen, this._tmpA);
    contact.bj.addPeneOffset(-pen, this._tmpB);
  }

  /**
   * 求解单个接触（法向脉冲 + 切向摩擦 + 角速度）。
   *
   * ## 与原版 `Contact.solveContact` 的对应关系（2026-10 逐行核对）
   *
   * 原版在**接触局部空间**里算（x = 法向、y/z = 切向），用一个
   * 「局部速度 → 冲量」的有效质量算子 `transformLocVel2Imp` 变换，
   * 逻辑等价于本函数：
   *
   * | 原版 | 本实现 |
   * |---|---|
   * | `s = wor2Loc(相对速度)`，`s.x` = 分离速度 | `vN = v_rel · n`（`< 0` 表示接近） |
   * | `n = -1 - restitution` | `e = contact.restitution`（接触级） |
   * | `r = s.x >= bounceThreshold ? -s.x : n·s.x` | 见 `bounceThreshold` 分支 |
   * | 切向分量 `(-s.y, -s.z)` 全额抵消 | `jt = -vt / denomT`（等价） |
   * | `\|d.yz\| > d.x·friction` 则等比截断 | `\|jt\| ≤ μ · jn` |
   * | `rollingFriction` 记录 `rfPower/rfDir` | 近似为「贴地时角速度同比例衰减」 |
   *
   * ## `bounceThreshold` 这个细节值得单独说
   *
   * 阈值 = `2.3 · dt · (g · n)`：
   * - **台面**（n = +y）：阈值 = `2.3·dt·(−19)` ≈ `−0.73`。球静止时每步的
   *   法向接近速度只有 `g·dt ≈ 0.317`（在阈值之上）→ 走 `s.x >= 阈值` 分支
   *   → **完全非弹性**。这正是「球在台面上不弹跳」的来源。
   * - **垂直库边**（g·n = 0）：阈值 = 0 → 走 `-(1+e)·s.x` 分支 → 按
   *   `restitution.sidehard` 正常反弹。
   *
   * 少了这一条，球会在台面上永远微弹不停，永远进不了休眠。
   */
  solveContact(contact: Contact): void {
    const n = contact.normal;
    const bi = contact.bi;
    const bj = contact.bj;

    // ---- 1. 接触点的相对速度（含角速度项 w × r）----
    this.computeRelativeVelocity(contact, this._rel);
    const vN = this._rel.dot(n);
    if (vN >= 0) return; // 已在分离，不处理

    // ---- 2. 等效质量（平动 + 转动）----
    const invMassSum = bi.invMass + bj.invMass;
    const armI = contact.armI;
    const armJ = contact.armJ;

    // 转动贡献：(I⁻¹ (r × n)) × r · n
    const rotI = this.angularTerm(bi, armI, n);
    const rotJ = this.angularTerm(bj, armJ, n);
    const denom = invMassSum + rotI + rotJ;
    if (denom <= 0) return;

    // ---- 3. 弹性：接触级 restitution + bounceThreshold 抑制低速弹跳 ----
    const e = this.effectiveRestitution(contact, vN);

    // ---- 4. 法向冲量（bias 处理残余穿透，避免抖动）----
    const bias = this.penetrationBias(contact.getOverlap());
    const jn = (-(1 + e) * vN + bias) / denom;
    if (jn <= 0) return;

    this._impulse.scaleVector(jn, n);
    this.applyImpulse(bi, armI, this._impulse, 1);
    this.applyImpulse(bj, armJ, this._impulse, -1);
    this.stats.nSolvedCts++;

    // ---- 5. 切向摩擦 ----
    // 重新计算相对速度（法向冲量已改变速度）
    this.computeRelativeVelocity(contact, this._rel);
    const vnAfter = this._rel.dot(n);
    this._tangent.copy(this._rel).addScaled(n, -vnAfter);
    const tangentLen = this._tangent.length();
    if (tangentLen < EPSILON) return;
    this._tangent.scale(1 / tangentLen);

    // 切向等效质量
    const rotIT = this.angularTerm(bi, armI, this._tangent);
    const rotJT = this.angularTerm(bj, armJ, this._tangent);
    const denomT = invMassSum + rotIT + rotJT;
    if (denomT <= 0) return;

    const vt = this._rel.dot(this._tangent);
    let jt = -vt / denomT;

    // Coulomb 摩擦锥：|jt| ≤ μ · jn
    // ⚠️ μ 来自 **contact.friction**（接触级），不是求解时临时算的
    const maxFriction = contact.friction * jn;
    if (jt > maxFriction) jt = maxFriction;
    else if (jt < -maxFriction) jt = -maxFriction;

    this._impulse.scaleVector(jt, this._tangent);
    this.applyImpulse(bi, armI, this._impulse, 1);
    this.applyImpulse(bj, armJ, this._impulse, -1);
  }

  /**
   * 有效弹性系数（含 `bounceThreshold` 低速抑制）。
   *
   * 对应原版：
   * ```js
   * let n = -1 - t.restitution;
   * let r = s.x >= t.bounceThreshold ? -s.x : n * s.x;
   * ```
   * 其中 `s.x` 是**分离方向**的相对速度（本实现里就是 `vN`）。
   */
  private effectiveRestitution(contact: Contact, vN: number): number {
    const g = getParams().gravity;
    const n = contact.normal;
    const bounceThreshold = 2.3 * this.stepDt * (g.x * n.x + g.y * n.y + g.z * n.z);
    // vN >= 阈值 → 低速接触，按完全非弹性处理
    return vN >= bounceThreshold ? 0 : contact.restitution;
  }

  /**
   * 接触点相对速度：`v_rel = (vi + wi × ri) - (vj + wj × rj)`
   */
  private computeRelativeVelocity(contact: Contact, out: Vec3): void {
    const bi = contact.bi;
    const bj = contact.bj;

    this._velI.crossVectors(bi.w, contact.armI).add(bi.v);
    this._velJ.crossVectors(bj.w, contact.armJ).add(bj.v);
    out.subVectors(this._velI, this._velJ);
  }

  /**
   * 转动对法向等效质量的贡献：`((I⁻¹ (r × n)) × r) · n`
   *
   * 球体的逆惯性张量是**各向同性**的（实心球 `I = 2/5 m r²`），
   * 所以 `I⁻¹` 可以当作标量处理，无需矩阵乘法。
   */
  private angularTerm(
    body: { invInertiaScalar: number },
    arm: Readonly<Vec3>,
    axis: Readonly<Vec3>,
  ): number {
    const invI = body.invInertiaScalar;
    if (invI <= 0) return 0;
    // (r × axis)
    this._tmpA.crossVectors(arm, axis);
    // (I⁻¹ (r × axis)) × r
    this._tmpB.crossVectors(this._tmpA.scale(invI), arm);
    return this._tmpB.dot(axis);
  }

  /**
   * 施加冲量。
   *
   * `sign = +1` 表示对 `bi`（沿 +impulse），`-1` 表示对 `bj`。
   * 同时更新角速度：`Δw = I⁻¹ (r × impulse)`
   *
   * ⚠️ 这里把 `canSleep` 复位为 true（原版 `applyImpulseAtPoint` 的
   *    `this.canSleep = !0`）。规则是：
   *    - **被施加冲量** → 说明这一次接触是被正常求解掉的，允许休眠
   *    - **被施加分离位移** → 说明只是被硬推开，还不稳定，禁止休眠
   *    少了这一句，只要发生过一次穿透分离，球就**永远睡不着**。
   */
  private applyImpulse(
    body: {
      v: Vec3;
      w: Vec3;
      invMass: number;
      invInertiaScalar: number;
      vChangedCount: number;
      canSleep: boolean;
    },
    arm: Readonly<Vec3>,
    impulse: Readonly<Vec3>,
    sign: number,
  ): void {
    body.v.addScaled(impulse, sign * body.invMass);

    const invI = body.invInertiaScalar;
    if (invI > 0) {
      this._dw.crossVectors(arm, impulse).scale(sign * invI);
      body.w.add(this._dw);
    }
    body.canSleep = true;
    body.vChangedCount++;
  }

  /**
   * 穿透偏置（Baumgarte）。
   *
   * 原版用 `tPrecision` 作为时间精度阈值。这里用「每秒允许恢复的穿透深度」形式，
   * 避免速度被拉爆。
   */
  private penetrationBias(penetration: number): number {
    if (penetration <= 0) return 0;
    const slop = 1e-4; // 允许的残余穿透，避免反复抖动
    const beta = 0.2;
    return (beta / getParams().solver.stepSize) * Math.max(0, penetration - slop);
  }
}
