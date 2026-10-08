/**
 * 游戏上下文与判定结果。
 *
 * 来源：docs/07 §7.3、§7.4，以及 `1.chunk.js` 的 `makeGContext` / `makeRefResult`
 * （偏移 ≈190253，原文抄录）
 */

/**
 * ⚠️ `inHand` 的准确语义（2026-10 核验修正，docs/07 §2.2）
 *
 * 这是**「母球是否在手中（ball in hand）」**，**不是**斯诺克术语的「自由球（free ball）」。
 *
 * | 取值 | 含义 | 母球可放置区域 |
 * |---|---|---|
 * | `0` | 不在手中 | 不可移动 |
 * | `1` | 在手中 | **整张台面**（校验走 `projectionOnTable`） |
 * | `2` | 在手中 + 限定区域 | **仅 D 区内**（校验走 `_dArea`） |
 *
 * 佐证：`_onRespotCueballResponse()` 在放置完成后 `if (inHand > 1) inHand = 1`。
 *
 * **真正的自由球规则原版没有实现**（作者在 GitHub Known Issues 中明确说明）。
 * 复刻版的改进计划见 docs/07 §10（A3）。
 */
export const InHandState = {
  NONE: 0,
  ON_TABLE: 1,
  IN_D_AREA: 2,
} as const;

/** 玩家类型（docs/07 §7.4） */
export const PlayerType = {
  USER: 0,
  AI: 1,
} as const;

/** 游戏上下文（每回合共享） */
export interface GameContext {
  /** 当前回合数 */
  nRounds: number;
  /** 母球是否在手中（见 InHandState） */
  inHand: number;
  /** 当前玩家索引 */
  playerIndex: number;
  /** 当前必须击打的球（位掩码） */
  ballOn: number;
}

export function makeGameContext(): GameContext {
  return { nRounds: 0, inHand: 0, playerIndex: -1, ballOn: 0 };
}

/** 规则判定结果 */
export interface RefResult {
  /** 本杆得分；负值表示罚分（对手得分） */
  score: number;
  /** 犯规码位掩码，0 表示无犯规 */
  foulCode: number;
}

export function makeRefResult(): RefResult {
  return { score: 0, foulCode: 0 };
}

/** 玩家信息（docs/07 §8.2） */
export interface UserInfo {
  userId: string;
  displayName: string;
  level: number;
  stickName: string;
}

export function makeUserInfo(
  userId: string,
  displayName: string,
  level: number,
  stickName: string,
): UserInfo {
  return { userId, displayName, level, stickName };
}
