import type { AIDifficulty } from '../data/aiDifficulty.js';
import type { GameContext } from '../rules/gameContext.js';
import type { World } from '../physics/World.js';

/**
 * AI 决策的输入：一杆的语义参数。
 *
 * ⚠️ 这与联机协议 `SHOT` 的载荷**同构**（docs/10 §7.3）：
 *    人类玩家与 AI 产生的都是同一组语义参数，
 *    由服务端用已知球杆几何 + 母球位置重建 8 元素的 `strokeVars`。
 */
export interface ShotDecision {
  /** 力度 0..1 */
  power: number;
  /** 水平瞄准角（弧度） */
  aimYaw: number;
  /** 垂直瞄准角（弧度） */
  aimPitch: number;
  /** 侧旋 -1..1 */
  spinSide: number;
  /** 上下旋 -1..1 */
  spinTop: number;
}

/**
 * AI 控制器。
 *
 * 来源：docs/07 §6.3（决策流程为**推断**，非逆向所得）
 *
 * ⚠️ 静态分析盲区（docs/09 §4.1）：只拿到了参数表，
 *    **无法确定**原版 AI 的算法——是贪心、蒙特卡洛搜索还是启发式评分。
 *    也无法确定 `chaoticSeed` 的确切用法与「思考时间」的分布。
 *
 * 复刻策略（docs/09 §4.1 建议）：先用简单贪心
 * （遍历所有合法目标球，用轨迹预测器评估成功率，选最优），再逐步优化。
 *
 * ⚠️ CS 架构（docs/10 §5.5）：AI 跑在**服务端**，
 *    与联机路径一致（联机时也需要一个双方都信任的 AI 实例）。
 *    服务端 headless 跑 AI 的 70 步前向预测没有画面压力。
 */
export class AIController {
  constructor(
    private readonly difficulty: AIDifficulty,
    private readonly world: World,
  ) {}

  /**
   * 为当前局面选择一杆。
   *
   * ⚠️ TODO(M4b)：实现。
   *
   * 建议步骤（docs/07 §6.3 的推断流程）：
   * 1. 遍历所有合法目标球（用 `ctx.ballOn` 掩码筛）
   * 2. 对每个候选球计算理想角度与力度
   * 3. 用 `world.predict()` 模拟击球结果（70 步 / 1.6 秒）
   * 4. 按 `range` / `abf` / `bcf` 评估成功率，选最优
   * 5. 按 `mpm` / `bpm` / `chaoticSeed` 加入误差
   *
   * ⚠️ 随机性必须走 `Rng`（src/rng.ts），**不得**直接调用 `Math.random()`，
   *    否则该杆不可回放（docs/10 §5.3）。
   */
  decide(_ctx: GameContext): ShotDecision {
    throw new Error('AIController.decide 尚未实现（M4b）');
  }

  /**
   * 「思考」延迟（秒），用于让 AI 出杆有合理的停顿感（docs/09 §5.4）。
   *
   * 原版：`this._aiThinkingRandomDelay = 1 + Math.random()`，即 1~2 秒。
   * 本实现改为接受一个 [0,1) 的随机数参数，由调用方传入种子化 RNG 的值。
   */
  thinkingDelay(rand01: number): number {
    return 1 + rand01;
  }

  /** 出杆前的短暂延迟；原版 `this._shootingDelay = 1 + Math.random()` */
  shootingDelay(rand01: number): number {
    return 1 + rand01;
  }

  get info(): AIDifficulty {
    return this.difficulty;
  }

  /**
   * ⚠️ 改进项 A4（docs/07 §10.2）：标准斯诺克要求击打彩球时**声明目标色**。
   *    原版没有这个交互，作者自陈「还在想怎么做」。
   *    AI 的「声明」其实天然存在（它已经算出了要打哪颗），
   *    所以实现 A4 时 AI 侧几乎零成本——**人类玩家侧才需要 UI**。
   */
  get nominatesTargetColor(): boolean {
    return false;
  }
}
