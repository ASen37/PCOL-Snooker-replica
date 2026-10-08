import { EPSILON } from '../../math/eps.js';
import type { Contact } from '../contact/Contact.js';
import type { Island } from './Island.js';
import type { IslandManager } from './IslandManager.js';

/** 求解过程中的回调；返回 true 表示中断求解（预测器用它捕获首次撞击） */
export type SolveCallback = (contact: Contact) => boolean;

/**
 * 岛式接触求解器（脉冲法）。
 *
 * 来源：docs/06 §5.4
 *
 * 求解流程：
 * ```
 * solveList(islandList, allDirty)
 *   └── solveIsland(island)
 *         ├── 最多 maxIter 次 _solveMostUrgentChildren(island)
 *         └── _sloveChildrenPene(island)   // 穿透分离
 * ```
 *
 * ⚠️ `maxIter = 4`（docs/06 §1.4）。这个数字与「每次都找最紧急的接触」
 *    共同决定了收敛行为，改动会直接影响手感。
 */
export class Solver {
  static sharedInstance: Solver | null = null;

  private _maxIter = 4;
  /** 求解被中断（预测器捕获到撞击时为 true） */
  interrupt = false;
  private callback: SolveCallback | null = null;

  get maxIter(): number {
    return this._maxIter;
  }

  /** 替换回调；预测器用 `reset(cb)`，用完 `reset(null)` 复原 */
  reset(callback: SolveCallback | null): void {
    this.callback = callback;
    this.interrupt = false;
  }

  /** 主入口：求解所有脏岛 */
  solveList(islandList: IslandManager, allDirty: boolean): void {
    // TODO(M2)：按 docs/06 §5.4 遍历岛链表；
    //           allDirty 时求解全部，否则只求解 dirty 的岛。
    void islandList;
    void allDirty;
  }

  /** 求解单个岛 */
  solveIsland(island: Island): void {
    island.dirty = false;
    for (let e = 0; e < this._maxIter; e++) {
      if (this.solveMostUrgentChildren(island)) break;
    }
    this.solveChildrenPenetration(island);
  }

  /**
   * 求解最紧急的子接触，最多 maxIter 次。
   *
   * 原文逻辑：每次找出**接近速度最大**（最负）的接触并求解；
   * 若已无接近接触则提前返回。单接触岛走快路径。
   */
  private solveMostUrgentChildren(island: Island): boolean {
    // TODO(M2)：实现「找最紧急接触」循环（docs/06 §5.4 原文伪码已给出）
    void island;
    return true;
  }

  /** 穿透分离 */
  private solveChildrenPenetration(island: Island): void {
    // TODO(M2)：遍历岛内接触调用 contact.solvePenetration()
    void island;
  }

  /**
   * 求解单个接触（脉冲法）。
   *
   * 原文四步（docs/06 §5.4）：
   * 1. 计算相对速度 → 法向相对速度 vN
   * 2. 冲量 j = -(1 + e) * vN / (invMassI + invMassJ + ...)
   * 3. 应用冲量：bi.v += n * j * bi.invMass；bj.v -= n * j * bj.invMass
   * 4. 切向摩擦
   *
   * ⚠️ e 取两侧弹性系数的**较小值**（`Math.min(contact.bi.restitution, contact.bj.restitution)`）。
   */
  solveContact(contact: Contact): void {
    contact.updateRelVelocity();
    const vN = contact.getCloseSpeed();
    if (vN >= -EPSILON) return;

    const e = Math.min(contact.bi.restitution, contact.bj.restitution);
    const invMassSum = contact.bi.invMass + contact.bj.invMass;
    if (invMassSum <= 0) return;

    // TODO(M2)：补上角速度项（物体的转动惯量贡献），当前只做平动脉冲
    const j = (-(1 + e) * vN) / invMassSum;

    contact.bi.v.addScaled(contact.normal, j * contact.bi.invMass);
    contact.bj.v.addScaled(contact.normal, -j * contact.bj.invMass);

    contact.bi.vChangedCount++;
    contact.bj.vChangedCount++;

    // TODO(M2)：切向摩擦（frictionS = 0.01，极低滑移摩擦）
  }
}
