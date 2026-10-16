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

  /**
   * 本次 `solveList` 是否**抑制穿透偏置**（见 `solveList` 的 `freshPass` 说明）。
   *
   * 只在「解本子步刚撞出来的接触」那一趟为 true；其余（含 `shoot()` 的单次
   * `solveContact`）都是 false，行为与之前完全一致。
   */
  private suppressPenetrationBias = false;

  /**
   * 本次 `solveList` 是否**当场结算穿透分离**（TOI 路径，见 `separate()`）。
   *
   * 与 `suppressPenetrationBias` 同生共死：两者都只在「解本子步刚撞出来的接触」
   * 那一趟为 true。
   */
  private applyPenetrationNow = false;

  /** 复用的临时向量（避免每步分配，见 docs/10 §3.3） */
  private readonly _tmpA = new Vec3();
  private readonly _tmpB = new Vec3();
  private readonly _velI = new Vec3();
  private readonly _velJ = new Vec3();
  private readonly _rel = new Vec3();
  private readonly _impulse = new Vec3();
  private readonly _dw = new Vec3();
  /** 局部接触系的切向基（`e1`） */
  private readonly _t1 = new Vec3();
  /** 局部接触系的切向基（`e2`） */
  private readonly _t2 = new Vec3();
  /** 有效质量矩阵 `K`（行主序 3×3；求逆后原地变成 `K⁻¹`） */
  private readonly _K = new Float64Array(9);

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
   * 求解岛列表。
   *
   * 岛的顺序由 `IslandManager` 保证确定（按根序号升序），
   * 因此求解顺序可复现（docs/10 §3.3）。
   *
   * ## 🔴 `force` 参数（2026-11 新增，照抄原版 `Solver.solveList(t, e)`）
   *
   * 原版 `1.pretty.js:6214`：
   * ```js
   * solveList(t, e) {
   *   let i = t.entry;
   *   if (e) for (; i;) this.solveIsland(i), i = i.next;
   *   else    for (; i;) i.dirty && this.solveIsland(i), i = i.next;
   * }
   * ```
   * `force = true` 解**所有**岛；`force = false` 只解 `dirty` 的岛。
   *
   * 原版一个物理步里只调用一次 `force = true`（步首，见 `__internalStep__` 的
   * `solver.solveList(actings, !0)`），其后 TOI 循环里的每一次都是 `force = false`
   * ——这正是「**同一物理步内，已经解过的持续接触不再重复求解**」这条不变量的实现方式。
   *
   * 少了它会出现「撞后地面接触被二次求解、把刚获得的上旋啃掉」：
   * 母球撞点步末 `w.z` 只有真靶的 39%、撞后 0.5 s 位移只有真靶的 39%
   * （真靶 −7.931774 / 0.017260 m，见 `tools/.smoke-out/_orig-phys-targets.md`）。
   *
   * ⚠️ 「一个岛脏了」的判据由 `IslandManager` 维护，见 `buildIslands`：只有
   *    **包含「相对上一子步新出现的接触」的岛**才是脏的。
   *
   * ⚠️ 本工程的 `World.substep()` 在**位置积分之前**那一趟用的是 `force = true`
   *    （而不是「第一个子步 true、后续 false」）。原因写在 `World.substep` 里：
   *    重力按 CCD 子步施加，后续子步的 `g·dt_sub` 必须由台面接触抵消，否则球每子步下沉。
   *    `force = false` 用在**位置积分之后**那一趟（`freshPass`）——也就是「撞后地面接触
   *    把刚获得的上旋啃掉」真正发生的地方。
   *
   * ## 🔴 `freshPass` 参数（2026-11 新增）
   *
   * `true` 表示这一趟解的是「**本子步位置积分之后才刚撞出来的接触**」——
   * 原版在 TOI 时刻求解，那时两球**恰好相切**（`penetration === 0`），所以
   * `targetN` 里只有 `-(1+e)·vN` 一项；本工程没有真正的 TOI，撞击点是在
   * **穿透已经发生之后**才被检测到的（穿透量最高可达 `v·dt_sub`，实测 4.8 mm）。
   * 若照常叠加 Baumgarte 偏置，法向冲量会被抬高约 3%：
   *
   * | | 法向冲量 J_n | 母球撞后 `v.x` | 目标球撞后 `v` |
   * |---|---|---|---|
   * | 真靶（TOI、零穿透） | 1.347036 | **+0.006786** | 0.898024 |
   * | 带偏置（本项目旧行为） | 1.38894 | **−0.021151** | 0.924572 |
   *
   * `v.x` 从「几乎停住」翻成「往回走」，撞后 0.5 s 位移因此少掉一半以上。
   * 所以这一趟**不叠加穿透偏置**：刚撞出来的重叠交给 `solveChildrenPenetration`
   * 用位置修正（`peneOffset`）逐步推出——正是原版的做法
   * （原版 `solveContact` 里没有 Baumgarte 项，只有 `_sloveChildrenPene`）。
   */
  solveList(islandList: IslandManager, force = true, freshPass = false): void {
    const islands = islandList.islands;
    this.stats.nIslands = 0;
    this.stats.nSolvedCts = 0;
    this.stats.nInterrupts = 0;

    const savedSuppress = this.suppressPenetrationBias;
    const savedApplyNow = this.applyPenetrationNow;
    this.suppressPenetrationBias = freshPass;
    this.applyPenetrationNow = freshPass;

    for (let i = 0; i < islands.length; i++) {
      if (this.interrupt) {
        this.suppressPenetrationBias = savedSuppress;
        this.applyPenetrationNow = savedApplyNow;
        return;
      }
      const island = islands[i];
      // `force = false` 时只解脏岛：持续接触（上一子步就已经存在且已解过）不再重复求解
      if (!force && !island.dirty) continue;
      this.stats.nIslands++;
      this.solveIsland(island);
    }
    this.suppressPenetrationBias = savedSuppress;
    this.applyPenetrationNow = savedApplyNow;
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
   * ## 两条路径
   *
   * 1. **常规（`applyPenetrationNow === false`）**：**不直接搬动位置**，而是把分离位移
   *    记到物体的 `peneOffset` 上，由下一个子步的 `Body.step()` 统一施加。
   *    原因见 `Body.addPeneOffset`。
   * 2. **TOI 路径（`applyPenetrationNow === true`，只在 `solveList` 的 `freshPass` 里）**：
   *    当场把位置搬到「刚好相切」的位形。
   *
   * ## 为什么有两种
   *
   * `freshPass` 解的是「本子步位置积分之后才刚撞出来的接触」——原版在 TOI 时刻
   * **先把球推进到刚好接触的位形、再解冲量**（`PendingStack.step2` 的 TOI 推进）。
   * 本工程没有 TOI，撞击点是在穿透已经发生之后才被发现的（穿透量最高 `v·dt_sub`，
   * 实测 4.8 mm）。若这时仍然走「记下偏移、下一步再推」的常规路径，那个偏移会在
   * **撞点步之后**才生效，把母球往后拽回 ~1.9 mm —— 撞后 0.5 s 位移因此从
   * 真靶的 0.017260 掉到 0.015196。当场结算就等价于原版的 TOI 推进。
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

    // 分离比例：一次修正掉大部分重叠但不完全（避免抖动）。
    // TOI 路径要「刚好相切」，所以一次修正到位。
    const BETA = this.applyPenetrationNow ? 1 : 0.8;
    const correction = (pen * BETA) / totalInvMass;
    const n = contact.normal;

    // 负值 = 重叠（与原版 addPeneOffset 的符号约定一致）
    this._tmpA.scaleVector(correction * contact.bi.invMass, n);
    this._tmpB.scaleVector(-correction * contact.bj.invMass, n);

    if (this.applyPenetrationNow) {
      /*
       * TOI 路径：当场搬位置。
       *
       * ⚠️ 静态体（多面体，`invMass === 0`）**绝对不能搬** —— 那会把整张台面推走
       *    （开发期真实踩过：球越推越陷进台面，最后掉出台面）。
       * ⚠️ `canSleep = false`：刚被推开说明仍在接触中，此时冻住会把重叠永久留在场景里
       *    （与 `Body.step()` 施加 `peneOffset` 时的行为一致）。
       */
      contact.bi.position.add(this._tmpA);
      contact.bi.canSleep = false;
      if (contact.bj.invMass > 0) {
        contact.bj.position.add(this._tmpB);
        contact.bj.canSleep = false;
      }
      return;
    }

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
    const armI = contact.armI;
    const armJ = contact.armJ;

    // ---- 1. 接触点的相对速度（含角速度项 w × r）----
    this.computeRelativeVelocity(contact, this._rel);
    const vN = this._rel.dot(n);
    if (vN >= 0) return; // 已在分离，不处理

    const e = this.effectiveRestitution(contact, vN);
    const bias = this.penetrationBias(contact.getOverlap());
    const targetN = -(1 + e) * vN + bias;
    if (targetN <= 0) return;

    /*
     * ---- 2. 局部接触系：`e0` = 法向、`e1`/`e2` = 切向正交补 ----
     *
     * 🔴 2026-11 重构（**照原版 `solveContact`，`1.pretty.js:6195-6213`**）。
     *
     * ## 为什么必须改成「一次求解」
     *
     * 旧实现是**顺序**的：先解法向 `jn` → 施加 → **重算**相对速度 → 再解切向 `jt`。
     * 在 `K` 为对角阵时它与原版的 `K⁻¹·target` **数值等价**（子代理在两引擎对拍里
     * 验证过，逐位一致到 8 位小数），所以「有效质量算错」的说法**不成立**。
     *
     * 但**等价只在"单次求解"的意义上成立**。一旦写成"先法向、重算、再切向"，
     * 有削顶的非线性摩擦就会让切向冲量反过来改变下一步的法向解 ⇒ **注入能量**。
     * 摩擦小的时候（旧 μ = 0.0387）看不出来；`μ` 改回原版的 `0.15` 之后立刻显形：
     * `test/physics/shotLog.test.ts` 的「平推一颗球，白球从未真正离台」实测
     * 弹起 **8.2 mm**（设计容差是 <1 mm 的穿透量级）。
     *
     * ## 原版的做法（`1.pretty.js:6195-6213` 逐字）
     *
     * ```js
     * i.transformTranspose(t.getRelativeVelocity(), s)      // 相对速度转到局部系
     * r = s.x >= t.bounceThreshold ? -s.x : n * s.x         // 法向目标
     * c = o.set(r, -s.y, -s.z)                              // ★ 法向 + 切向一次写好
     * e.transform(c, d)                                     // ★ impulse = K⁻¹ · target
     * _ = sqrt(d.y*d.y + d.z*d.z), p = d.x * t.friction     // 库仑锥
     * 超限则 d.y *= p/_, d.z *= p/_                          // 只**削顶**，不回代重解
     * i.transform(d, u)                                     // 转回世界系
     * t.bi.applyImpulseAtPoint(u, t.armI, p / t.armLenI)
     * ```
     *
     * 所以我们照抄：**一次 `K⁻¹·target` 拿到全部冲量，再只对切向削顶**。
     *
     * ## 与旧实现的两处**有意保留**的差异
     *
     * 1. 保留 `bias`（Baumgarte 穿透偏置）—— 原版不在这里做，而是靠 `solveChildrenPene`
     *    单独推位置；我们保留是为了不改变既有稳定性。
     * 2. 不在这里施加滚动摩擦（原版在这个函数尾部有 `rfPower`）—— 我们的滚动阻力在
     *    `World.ts` 里单独实现，语义不同但实测影响 < 1 mm，本轮不动。
     */
    const e0 = n;
    const e1 = this._t1;
    const e2 = this._t2;
    buildTangentBasis(n, e1, e2);

    // ---- 3. 有效质量矩阵 `K`（局部基下的 3×3）----
    //
    // `K(a,b) = invMassSum·(a·b) + C_I(a,b) + C_J(a,b)`，其中球体的逆惯性张量各向同性，
    // 于是 `C(a,b) = invI · ((r·r)(a·b) − (r·a)(r·b))`。
    // 参照原版 `updateImpulseTransform`：`K = 1/m·I − [r]ₓ I⁻¹ [r]ₓ`（局部系），两者等价。
    const invMassSum = bi.invMass + bj.invMass;
    const cI = bi.invInertiaScalar;
    const cJ = bj.invInertiaScalar;
    const basis = [e0, e1, e2];
    const K = this._K;
    for (let a = 0; a < 3; a += 1) {
      for (let b = 0; b < 3; b += 1) {
        const aa = basis[a];
        const bb = basis[b];
        const ab = aa.dot(bb);
        K[a * 3 + b] = invMassSum * ab + rotCoupling(cI, armI, aa, bb, ab) + rotCoupling(cJ, armJ, aa, bb, ab);
      }
    }

    // ---- 4. `K⁻¹`（完整 3×3；奇异则放弃这次接触）----
    if (!invert3x3InPlace(K)) return;

    // ---- 5. `target = (法向目标, −切向相对速度)` ⇒ `impulse = K⁻¹ · target` ----
    const vt1 = this._rel.dot(e1);
    const vt2 = this._rel.dot(e2);
    const t1 = -vt1;
    const t2 = -vt2;
    const jn = K[0] * targetN + K[1] * t1 + K[2] * t2;
    let jt1 = K[3] * targetN + K[4] * t1 + K[5] * t2;
    let jt2 = K[6] * targetN + K[7] * t1 + K[8] * t2;
    if (jn <= 0) return;

    // ---- 6. 库仑摩擦锥：只**削顶**（不回代重解）----
    const tangentLen = Math.sqrt(jt1 * jt1 + jt2 * jt2);
    const maxFriction = contact.friction * jn;
    if (tangentLen > maxFriction) {
      const scale = maxFriction / tangentLen;
      jt1 *= scale;
      jt2 *= scale;
    }

    // ---- 7. 转回世界系并施加 ----
    this._impulse.set(
      jn * e0.x + jt1 * e1.x + jt2 * e2.x,
      jn * e0.y + jt1 * e1.y + jt2 * e2.y,
      jn * e0.z + jt1 * e1.z + jt2 * e2.z,
    );
    this.applyImpulse(bi, armI, this._impulse, 1);
    this.applyImpulse(bj, armJ, this._impulse, -1);
    this.stats.nSolvedCts++;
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
   *
   * ⚠️ `suppressPenetrationBias` 为真时返回 0：那是「本子步刚撞出来的接触」那一趟，
   *    原版在 TOI（零穿透）求解，本工程没有 TOI，再叠加偏置会把法向冲量抬高约 3%
   *    （见 `solveList` 的表格）。
   */
  private penetrationBias(penetration: number): number {
    if (this.suppressPenetrationBias) return 0;
    if (penetration <= 0) return 0;
    const slop = 1e-4; // 允许的残余穿透，避免反复抖动
    const beta = 0.2;
    return (beta / getParams().solver.stepSize) * Math.max(0, penetration - slop);
  }
}

/**
 * 造一组与 `n` 正交的切向基 `(t1, t2)`（右手系：`t2 = n × t1`）。
 *
 * 原版是在 `Contact.updateSpaceTransform` 里用 `setComponents(n, a, o)` 一次造出
 * 「局部 x = 法向」的整张变换矩阵（`1.pretty.js:6347-6357`）；这里只需要两个切向基向量，
 * 因为球体的逆惯性张量各向同性 ⇒ 两个切向方向的**有效质量相同**，取哪组基都不影响结果
 * （只影响中间量的数值表示）。
 */
function buildTangentBasis(n: Readonly<Vec3>, t1: Vec3, t2: Vec3): void {
  // 取一个与 n 不平行的参考轴，避免退化
  if (Math.abs(n.y) < 0.9) t1.set(0, 1, 0);
  else t1.set(1, 0, 0);
  t1.addScaled(n, -t1.dot(n)).normalize();
  t2.crossVectors(n, t1);
}

/**
 * 有效质量矩阵里**转动那一份**的贡献：
 * `C(a,b) = invI · ((r·r)(a·b) − (r·a)(r·b))`。
 *
 * 由 `C(a,b) = ((I⁻¹(r×a)) × r)·b` 在「逆惯性张量各向同性」时展开而来
 * （用 `(r×a) × r = a(r·r) − r(r·a)`）。与原版
 * `K = 1/m·I − [r]ₓ I⁻¹ [r]ₓ` 等价（同一项，符号由 `[r]ₓ` 的自反对称性给出）。
 */
function rotCoupling(
  invI: number,
  arm: Readonly<Vec3>,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  ab: number,
): number {
  if (invI <= 0) return 0;
  const rr = arm.dot(arm);
  return invI * (rr * ab - arm.dot(a) * arm.dot(b));
}

/**
 * 3×3 求逆（行主序，**原地**把 `m` 变成 `m⁻¹`）。
 *
 * 标准伴随矩阵公式；`det` 过小（奇异，例如两侧都无质量、力臂全零）时返回 `false`
 * 并**不修改** `m`，调用方据此放弃这次接触。
 */
function invert3x3InPlace(m: Float64Array): boolean {
  const a = m[0];
  const b = m[1];
  const c = m[2];
  const d = m[3];
  const e = m[4];
  const f = m[5];
  const g = m[6];
  const h = m[7];
  const i = m[8];

  const A = e * i - f * h;
  const B = c * h - b * i;
  const C = b * f - c * e;
  const det = a * A + d * B + g * C;
  if (Math.abs(det) < 1e-12) return false;
  const s = 1 / det;

  m[0] = A * s;
  m[1] = B * s;
  m[2] = C * s;
  m[3] = (f * g - d * i) * s;
  m[4] = (a * i - c * g) * s;
  m[5] = (c * d - a * f) * s;
  m[6] = (d * h - e * g) * s;
  m[7] = (b * g - a * h) * s;
  m[8] = (a * e - b * d) * s;
  return true;
}
