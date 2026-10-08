/**
 * CCD（连续碰撞检测）规划器。
 *
 * ## ⚠️ 名字与职责：这是对原版的一次**有意替换**
 *
 * 原版 `docs/06` §7.1 的 `PendingStack` 是一个 **TOI 栈**：把「即将发生的接触」
 * 按 TOI 排序，配合 `step2 / updateSPToi / updateSSToi / ball.step` 在一步之内
 * **反复切分时间轴**，直到本步时间用完。
 *
 * 从 `reverse/bundles/1.chunk.js` 的 `__internalStep__` 可以确认这套循环确实存在，
 * 而且比文档描述的更复杂（`handleRechecks` / `markReupdate` / `ssSkips` /
 * `p2a` 接触列表相互交织）。逆向资料只覆盖了其中一部分，
 * **照抄残缺的时序逻辑，风险远高于收益**。
 *
 * 所以本复刻改用**保守推进 + 子步细分**：
 *
 * ```
 * 单个物理步 dt
 *   ├─ 测出本步内最快的球速 v_max
 *   ├─ 若 v_max · dt > 球半径 × maxTravelFraction，则把 dt 均分成 n 份
 *   └─ 每份都跑完整的「积分 → 检测 → 求解」管线
 * ```
 *
 * ## 为什么这在物理上等价于「不穿透」
 *
 * 只要单个子步内的位移小于球半径的一定比例，球就**不可能在两次检测之间
 * 越过一个厚度不小于该比例的碰撞面**——包括球-球（两球相对位移更小）
 * 和球-库边（库边面沿法线的有效厚度就是球半径）。
 *
 * ## 代价与边界
 *
 * - **只在高速时生效**：`n > 1` 仅出现在 `v_max · dt > 0.5 × radius`，
 *   即约 `0.79 m/s` 以上。慢速球（绝大多数时间）的 `n = 1`，
 *   走的正是 `docs/06` §9.1 描述的那条单步管线。
 * - 子步细分会让**快球**的数值结果比原版更准（重力与摩擦积分更细）。
 *   这是「更准」而不是「不同」，但确实意味着极限力度下的手感需要实测校准。
 * - `maxSubsteps` 是硬上限，防止极端速度把单帧物理拖垮。
 */
import { getParams } from '../../params.js';
import type { BallBody } from '../body/BallBody.js';
import type { PolyBody, PolyGroup } from '../body/PolyBody.js';
import { computeSPToi, computeSSToi } from './toi.js';

/** 一次 CCD 规划的结果（诊断与调试面板用） */
export interface CcdPlan {
  /** 本步需要的子步数（1 = 无需细分） */
  substeps: number;
  /** 本步内最快的球速（m/s） */
  maxSpeed: number;
  /** 最快球的单步位移（m） */
  maxTravel: number;
  /** 单个子步允许的最大位移（m） */
  safeTravel: number;
  /**
   * 本步内最早的 TOI（秒）；`-1` 表示未发现即将发生的撞击。
   * ⚠️ 只在 `collectToi` 打开时计算，默认不扫（省开销）。
   */
  earliestToi: number;
}

/**
 * CCD 规划器（原版 `PendingStack` 的替代实现，见文件头说明）。
 */
export class CcdPlanner {
  readonly lastPlan: CcdPlan = {
    substeps: 1,
    maxSpeed: 0,
    maxTravel: 0,
    safeTravel: 0,
    earliestToi: -1,
  };

  /**
   * 规划本步的子步数。
   *
   * @param balls 全部球体
   * @param groups 碰撞网格（仅 `collectToi` 为真时需要）
   * @param dt 本步时长（秒）
   * @param collectToi 是否顺便扫描最早 TOI（诊断/测试用）
   */
  planSubsteps(
    balls: readonly BallBody[],
    groups: readonly PolyGroup[],
    dt: number,
    collectToi = false,
  ): number {
    const params = getParams();
    const plan = this.lastPlan;
    plan.substeps = 1;
    plan.maxSpeed = 0;
    plan.maxTravel = 0;
    plan.earliestToi = -1;

    if (dt <= 0) {
      plan.safeTravel = 0;
      return 1;
    }

    // ---- 1. 测最快球速（只算醒着且参与模拟的球）----
    // ⚠️ 这里直接算 |v| 而不读 `vSq`：`vSq` 是上一子步的派生量，
    //    而本函数在速度积分之前调用，读它会有一步的滞后。
    let maxSpeed = 0;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (!b.active || b.asleep) continue;
      const s = b.v.length();
      if (s > maxSpeed) maxSpeed = s;
    }
    plan.maxSpeed = maxSpeed;

    // ---- 2. 位移上限 → 子步数 ----
    const radius = params.ball.radius > 0 ? params.ball.radius : 1;
    const safeTravel = Math.max(1e-6, radius * params.ccd.maxTravelFraction);
    plan.safeTravel = safeTravel;

    const maxTravel = maxSpeed * dt;
    plan.maxTravel = maxTravel;

    let n = maxTravel <= safeTravel ? 1 : Math.ceil(maxTravel / safeTravel);
    if (n < 1) n = 1;
    if (n > params.ccd.maxSubsteps) n = params.ccd.maxSubsteps;
    plan.substeps = n;

    // ---- 3. 可选：TOI 扫描（给出最早的撞击时刻，供诊断与测试）----
    if (collectToi && n > 1) {
      plan.earliestToi = this.scanEarliestToi(balls, groups, dt);
    }

    return n;
  }

  /**
   * 扫描本步内最早的 TOI（球-球 + 球-面）。
   *
   * ⚠️ 这是 `docs/06` §7.2 那两个公式的**只读应用**：它不修改任何状态，
   *    因此可以安全地在任何时刻调用（包括客户端瞄准预测）。
   *
   * @returns 最早 TOI（秒）；`-1` 表示本步内无撞击
   */
  scanEarliestToi(
    balls: readonly BallBody[],
    groups: readonly PolyGroup[],
    dt: number,
  ): number {
    let earliest = -1;

    // 球-球
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active || a.asleep) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b.active) continue;
        const t = computeSSToi(a, b, dt);
        if (t >= 0 && (earliest < 0 || t < earliest)) earliest = t;
      }
    }

    // 球-面
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active || a.asleep) continue;
      for (let g = 0; g < groups.length; g++) {
        const polys: readonly PolyBody[] = groups[g].polys;
        for (let p = 0; p < polys.length; p++) {
          const poly = polys[p];
          if ((poly.collisionGroup & a.collisionMask) === 0) continue;
          const t = computeSPToi(a, poly, dt);
          if (t >= 0 && (earliest < 0 || t < earliest)) earliest = t;
        }
      }
    }

    return earliest;
  }
}
