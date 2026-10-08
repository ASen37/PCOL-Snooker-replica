import type { SimulatorResult } from '../physics/World.js';
import { BALL_MASK_BY_NUMBER, BallMask, COLOR_ALL, isTargetBall } from './ballMask.js';
import { FoulCode } from './foulCode.js';
import type { GameContext, RefResult } from './gameContext.js';
import { InHandState } from './gameContext.js';
import { Rules } from './Rules.js';

/** 需要「场上活球数」查询能力的接口（由物理世界或模型提供） */
export interface ActiveRedCounter {
  /** 当前活跃（未入袋）的红球数 */
  activeRedCount(): number;
}

/**
 * 斯诺克规则（`std-sno`）。
 *
 * 来源：`1.chunk.js` 偏移 ≈279006 的 `checkResult` / `resetGContext`（原文抄录）
 * + docs/07 §4（犯规码）、§5（球号掩码）、§7（回合流程）
 *
 * 原文关键片段（已逐句移植到下方实现）：
 * ```js
 * resetGContext(t){ t.inHand = 2; t.ballOn = h.RED }
 * checkResult(t, e, i){
 *   const n = e.result; i.score = 0; i.foulCode = 0;
 *   let r = 0, a = e.getBallAtIndex(n.firstKissIndex).number;
 *   if (t.ballOn === this.sysReservedBallOn) return this._liveRespot(...), void(t.inHand = 1);
 *   ...
 * }
 * ```
 *
 * ⚠️ 已知的原版缺陷（作者自陈，docs/07 §10）：
 *    - A1 犯规后**没有**让对手选择「自己打 / 让犯规方再打」——本实现保持原版行为（一律换边）
 *    - A2 无跳球禁止
 *    - A3 **自由球未实现**（`inHand` 与 free ball 无关）
 *    - A4 击打彩球时**无目标色声明**
 *    复刻版先把原版行为原样落地以锁定基线，改进项见 docs/07 §10.5。
 */
export class SnookerRules extends Rules {
  /** 开球/重置时保留的 ballOn（std-sno 为红球） */
  readonly sysReservedBallOn = BallMask.RED;

  constructor(private readonly redCounter: ActiveRedCounter) {
    super();
  }

  override resetGContext(ctx: GameContext): void {
    ctx.inHand = InHandState.IN_D_AREA;
    ctx.ballOn = BallMask.RED;
  }

  override isLegalTarget(ballNumber: number, ballOn: number): boolean {
    return isTargetBall(ballNumber, ballOn);
  }

  override isLegalPot(ballNumber: number, ballOn: number): boolean {
    // 母球入袋永远非法（单独用 POTTING_CUE_BALL 标记）
    if (ballNumber === 0) return false;
    return isTargetBall(ballNumber, ballOn);
  }

  override checkResult(ctx: GameContext, result: SimulatorResult, ref: RefResult): void {
    ref.score = 0;
    ref.foulCode = 0;

    /** 累加的本杆得分 */
    let score = 0;
    /** 首次击中的球号（0 = 未击中任何球） */
    const firstKissNumber = result.firstKissIndex === 0 ? 0 : this.kissNumber(result);

    // ---- 保留阶段（开球后的「活球」流程）----
    if (ctx.ballOn === this.sysReservedBallOn) {
      this.liveRespot(result);
      ctx.inHand = InHandState.ON_TABLE;
      return;
    }

    /** 罚分候选（取「绝对值最大」，下限 4 分） */
    let firstHitPenalty = 0;
    let outOfBoundsPenalty = 0;
    /** 首次合法击中球号（-1 表示无） */
    let legalKiss = -1;

    // ---- 判定首次击中 ----
    if (ctx.ballOn === COLOR_ALL) {
      // 彩球阶段：必须击中任意彩球
      if (firstKissNumber <= 1) {
        ref.foulCode |= firstKissNumber === 0 ? FoulCode.MISS_TARGET : FoulCode.ILLEGAL_FIRST_HIT;
        firstHitPenalty = -7;
      } else {
        legalKiss = firstKissNumber;
      }
    } else if (BALL_MASK_BY_NUMBER[firstKissNumber] !== ctx.ballOn) {
      // 指定球阶段：必须先击中指定球
      ref.foulCode |= firstKissNumber === 0 ? FoulCode.MISS_TARGET : FoulCode.ILLEGAL_FIRST_HIT;
      const targetScore = Math.log2(ctx.ballOn);
      firstHitPenalty = Math.min(-firstKissNumber, -targetScore, -4);
    } else {
      legalKiss = firstKissNumber;
    }

    // ---- 出界 ----
    for (const idx of result.outOfBoundsIndices) {
      const n = this.numberAt(result, idx);
      outOfBoundsPenalty = Math.min(outOfBoundsPenalty, -n, -4);
      ref.foulCode |= FoulCode.OFF_TABLE;
    }

    // ---- 入袋 ----
    let potPenalty = 0;
    for (const idx of result.pottedIndices) {
      const n = this.numberAt(result, idx);
      if (n !== 0 && n === legalKiss) {
        score += n;
      } else {
        potPenalty = Math.min(potPenalty, -n, -legalKiss, -4);
        ref.foulCode |= n === 0 ? FoulCode.POTTING_CUE_BALL : FoulCode.ILLEGAL_POTTING;
      }
    }

    // ---- 汇总：罚分取三者中最严重（最负）；无罚分则记得分 ----
    const penalty = Math.min(firstHitPenalty, outOfBoundsPenalty, potPenalty);
    ref.score = penalty === 0 ? score : penalty;

    // ---- 状态推进 ----
    ctx.inHand = InHandState.NONE;

    if (ctx.ballOn === BallMask.BLACK && ref.score !== 0) {
      // 黑球入袋且得分 → 结束（ballOn = 0）
      ctx.ballOn = 0;
      return;
    }

    // 失误或仍在红/彩球阶段 → 需要时重新摆球
    if (ref.score <= 0 || ctx.ballOn === BallMask.RED || ctx.ballOn === COLOR_ALL) {
      if (!this.cueBallActive(result)) ctx.inHand = InHandState.IN_D_AREA;
      this.liveRespot(result);
    }

    // ballOn 推进
    if (ref.score > 0) {
      if (ctx.ballOn === BallMask.RED) ctx.ballOn = COLOR_ALL;
      else if (ctx.ballOn === COLOR_ALL) {
        ctx.ballOn = this.redCounter.activeRedCount() === 0 ? BallMask.YELLOW : BallMask.RED;
      } else {
        // 彩球按分值从小到大推进：黄→绿→咖→蓝→粉→黑
        ctx.ballOn = ctx.ballOn << 1;
      }
    } else if (ctx.ballOn === BallMask.RED || ctx.ballOn === COLOR_ALL) {
      ctx.ballOn = this.redCounter.activeRedCount() === 0 ? BallMask.YELLOW : BallMask.RED;
    }

    // TODO(M3)：补上犯规后的换边与罚分结算
    //   原版在此之后还有 playerIndex 切换与对手罚分累加的逻辑
    //   （HUD 的 fouls/penalty 字段，见 docs/07 §10.4）。
    //   另需注意 A1 改进项：犯规后应让**对手选择**自己打或让犯规方再打（docs/07 §10.2）。
  }

  /** 首次击中球号 */
  private kissNumber(result: SimulatorResult): number {
    return this.numberAt(result, result.firstKissIndex);
  }

  /**
   * 取某下标球的球号。
   *
   * ⚠️ TODO(M3)：这里目前假定调用方把「下标 → 球号」的映射塞进了 SimulatorResult 之外的通道。
   *    正式实现时应由物理世界提供 `getBallAtIndex(i).number`（原版接口）。
   *    为避免半成品接口，此处先返回下标本身，并在实现后替换。
   */
  private numberAt(_result: SimulatorResult, index: number): number {
    return index;
  }

  /** 母球是否仍在台面上 */
  private cueBallActive(result: SimulatorResult): boolean {
    return !result.pottedIndices.includes(0) && !result.outOfBoundsIndices.includes(0);
  }

  /**
   * 重新摆回入袋/出界的彩球。
   *
   * 来源：docs/07 §7.1 第 3 条——彩球入袋后**摆回原位**。
   * ⚠️ TODO(M3)：需要球位重置接口（原版 `respotIndexXYZ`），待与物理世界联调。
   */
  private liveRespot(_result: SimulatorResult): void {
    // TODO(M3)
  }
}
