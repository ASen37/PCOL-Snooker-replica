import type { SimulatorResult } from '../physics/World.js';
import type { GameContext, RefResult } from './gameContext.js';

/**
 * 规则基类。
 *
 * 来源：docs/04 §3.4（`ue` 规则基类）、`1.chunk.js` 偏移 ≈278014
 *
 * 原版是抽象类，两个方法都 `throw new Error('Override me!')`：
 * ```js
 * resetGContext(t) { t.inHand = 2; t.ballOn = 0; throw new Error("Override me!"); }
 * checkResult(t, e, i) { throw new Error("Override me!" + t + e + i); }
 * ```
 *
 * ⚠️ CS 架构约束（docs/10 §9）：规则必须能 **headless 运行**——
 *    不得 import 任何 DOM / Babylon 符号。本包已由 tsconfig 的 `lib` 强制（见 sim-core/tsconfig.json）。
 */
export abstract class Rules {
  /**
   * 重置游戏上下文（开球 / 重开一局）。
   *
   * 原版 `SnookerRules` 实现：`t.inHand = 2; t.ballOn = RED;`
   */
  abstract resetGContext(ctx: GameContext): void;

  /**
   * 判定一杆的结果。
   *
   * 来源：docs/07 §4.4 + `1.chunk.js` 偏移 ≈279006 的 `checkResult` 原文。
   *
   * @param ctx 游戏上下文（会被就地修改）
   * @param result 物理模拟结果
   * @param refResult 输出：得分与犯规码
   */
  abstract checkResult(
    ctx: GameContext,
    result: SimulatorResult,
    refResult: RefResult,
  ): void;

  /** 合法目标球判定（子类可覆盖） */
  abstract isLegalTarget(ballNumber: number, ballOn: number): boolean;

  /** 合法入袋判定（子类可覆盖） */
  abstract isLegalPot(ballNumber: number, ballOn: number): boolean;
}
