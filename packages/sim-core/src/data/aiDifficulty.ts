/**
 * AI 难度参数。
 *
 * 来源：docs/07 §6.1（原文抄录）
 *
 * | 参数 | 含义 | 越小越… |
 * |---|---|---|
 * | `range` | 瞄准搜索范围（弧度） | 小 = 只看近处球 |
 * | `abf` | 角度偏差因子（Angle Bias Factor） | 小 = 更准 |
 * | `bcf` | 轨迹变化因子（Bearing Change Factor） | 小 = 更稳 |
 * | `chaoticSeed` | 混沌种子（控制随机性） | — |
 * | `mpm` | 力度上限误差（Maximum Power Margin） | 小 = 更准 |
 * | `bpm` | 力度基准误差（Base Power Margin） | 小 = 更准 |
 *
 * ⚠️ AI 决策细节仍是静态分析盲区（docs/09 §4.1）：
 *    知道参数但不知道算法。具体用法见 docs/07 §6.3 的推断。
 *
 * ⚠️ CS 架构（docs/10 §5.5）：AI 跑在**服务端**，与联机路径一致。
 *    原版 15 处 `Math.random` 集中在 AI，服务端权威模型下无害，
 *    但每杆种子需随结果下发以保证可回放（docs/10 §5.3）。
 */

export interface AIDifficulty {
  /** AI 标识（同时作为 userId） */
  readonly id: string;
  readonly displayName: string;
  readonly level: number;
  readonly range: number;
  readonly abf: number;
  readonly bcf: number;
  readonly chaoticSeed: number;
  readonly mpm: number;
  readonly bpm: number;
}

export const AI_DIFFICULTIES: readonly AIDifficulty[] = [
  {
    id: 'ai1',
    displayName: 'AI-1',
    level: 2.5,
    range: 1.9,
    abf: 1.2,
    bcf: 1.6,
    chaoticSeed: 3,
    mpm: 0.8,
    bpm: 1.2,
  },
  {
    id: 'ai2',
    displayName: 'AI-2',
    level: 4,
    range: 2.5,
    abf: 1.0,
    bcf: 1.0,
    chaoticSeed: 3,
    mpm: 0.7,
    bpm: 1.0,
  },
  {
    id: 'ai3',
    displayName: 'AI-3',
    level: 5,
    range: 3.3,
    abf: 0.72,
    bcf: 0.82,
    chaoticSeed: 2,
    mpm: 0.45,
    bpm: 0.8,
  },
];

/** 练习模式：不设 AI（`selectedIndex = -1`，docs/07 §6.4） */
export const PRACTICE_MODE_INDEX = -1;
