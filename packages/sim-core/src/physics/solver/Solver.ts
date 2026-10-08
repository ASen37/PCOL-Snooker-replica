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
      this.solveIsland(islands[i]!);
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
   * 求解最紧急的子接触，最多 `island.totalItems` 次。
   *
   * 原文逻辑（docs/06 §5.4）：
   * - 单接触岛走快路径
   * - 否则每轮找**接近速度最负**的接触；若无接近接触则提前结束
   *
   * @returns 是否应当结束本岛的迭代
   */
  private solveMostUrgentChildren(island: Island): boolean {
    const contacts = island.contacts;
    if (contacts.length === 0) return true;

    // 快路径：单接触岛
    if (contacts.length === 1) {
      const c = contacts[0]!;
      if (c.getCloseSpeed() < -EPSILON) {
        this.solveContact(c);
        return this.fireCallback(c);
      }
      return true;
    }

    // 找最紧急（接近速度最负）的接触
    let worst: Contact | null = null;
    let worstSpeed = 0;
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i]!;
      const s = c.getCloseSpeed();
      if (s < worstSpeed) {
        worstSpeed = s;
        worst = c;
      }
    }

    if (!worst || worstSpeed >= -EPSILON) return true; // 无接近接触 → 结束

    this.solveContact(worst);
    return this.fireCallback(worst);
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
      const c = island.contacts[i]!;
      if (c.penetration > -EPSILON) this.separate(c);
    }
  }

  /**
   * 位置修正（Baumgarte 比例法）。
   *
   * ⚠️ 修正方向：`bi` 沿 `-normal` 移动、`bj` 沿 `+normal` 移动。
   *    因为接触法线由 `bj` 指向 `bi`，所以这是**互相推开**。
   *    `Contact.solvePenetration` 里的写法与此相反，这里按正确方向实现。
   */
  private separate(contact: Contact): void {
    const pen = contact.penetration;
    const totalInvMass = contact.bi.invMass + contact.bj.invMass;
    if (totalInvMass <= 0) return;

    // 分离比例：一次修正掉大部分重叠但不完全（避免抖动）
    const BETA = 0.8;
    const correction = (pen * BETA) / totalInvMass;
    const n = contact.normal;

    contact.bi.position.addScaled(n, -correction * contact.bi.invMass);
    contact.bj.position.addScaled(n, correction * contact.bj.invMass);
  }

  /**
   * 求解单个接触（法向脉冲 + 切向摩擦 + 角速度）。
   *
   * 原文四步（docs/06 §5.4）：
   * 1. 计算相对速度 → 法向相对速度 vN
   * 2. 冲量 j = -(1 + e) * vN / (invMassI + invMassJ + 角速度项)
   * 3. 应用冲量
   * 4. 切向摩擦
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

    // 弹性取两侧较小值（docs/06 §5.4）
    const e = Math.min(bi.restitution, bj.restitution);

    // ---- 3. 法向冲量（bias 处理残余穿透，避免抖动）----
    const bias = this.penetrationBias(contact.penetration);
    const jn = (-(1 + e) * vN + bias) / denom;
    if (jn <= 0) return;

    this._impulse.scaleVector(jn, n);
    this.applyImpulse(bi, armI, this._impulse, 1);
    this.applyImpulse(bj, armJ, this._impulse, -1);
    this.stats.nSolvedCts++;

    // ---- 4. 切向摩擦 ----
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

    // Coulomb 摩擦锥：|jt| ≤ μ * jn
    const mu = Math.sqrt(bi.friction * bj.friction);
    const maxFriction = mu * jn;
    if (jt > maxFriction) jt = maxFriction;
    else if (jt < -maxFriction) jt = -maxFriction;

    this._impulse.scaleVector(jt, this._tangent);
    this.applyImpulse(bi, armI, this._impulse, 1);
    this.applyImpulse(bj, armJ, this._impulse, -1);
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
   */
  private applyImpulse(
    body: { v: Vec3; w: Vec3; invMass: number; invInertiaScalar: number; vChangedCount: number },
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
