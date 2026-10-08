/**
 * 犯规码（**插件口径** = WPBSA 超集）。
 *
 * ## 出处（逐字抄录，不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）
 * 第 23 行：
 *
 * ```js
 * const FOUL = Object.freeze({MISS:1, FIRST_HIT:2, POTTING:4, CUE_POTTED:8,
 *                             OFF_TABLE:16, JUMP:32, FREE_BALL_SNOOKER:64, PUSH:128});
 * ```
 *
 * 第 787 行（标签，连数组结构一起抄）：
 *
 * ```js
 * const FOULS = [[1, '未先碰到目标球'], [2, '先碰错球'], [4, '非法进球'], [8, '白球落袋'],
 *                [16, '球离开球台'], [32, '非法跳球'], [64, '利用自由球形成违规斯诺克'],
 *                [128, '出杆推动了相贴球（推杆）']];
 * ```
 *
 * 第 791 行（描述拼接）：
 *
 * ```js
 * const description = code => FOULS.filter(([bit]) => code & bit).map(([, text]) => text).join('；');
 * ```
 *
 * ## 与 `rules/foulCode.ts`（原版 5 位基底）的关系
 *
 * | 位 | 本模块（插件，8 位） | `foulCode.ts`（原版，5 位） |
 * |---|---|---|
 * | 1 | `Foul.MISS` | `FoulCode.MISS_TARGET` |
 * | 2 | `Foul.FIRST_HIT` | `FoulCode.ILLEGAL_FIRST_HIT` |
 * | 4 | `Foul.POTTING` | `FoulCode.ILLEGAL_POTTING` |
 * | 8 | `Foul.CUE_POTTED` | `FoulCode.POTTING_CUE_BALL` |
 * | 16 | `Foul.OFF_TABLE` | `FoulCode.OFF_TABLE` |
 * | 32/64/128 | `JUMP` / `FREE_BALL_SNOOKER` / `PUSH` | ——（原版没有） |
 *
 * 低 5 位逐位相同（有测试交叉断言）。docs/07 §8.2：两者冲突时**以本模块为准**；
 * `foulCode.ts` 保留下来只为锁住原版行为基线（`SnookerRules` 仍在用）。
 *
 * ⚠️ 本模块**不导出** `FoulCode` / `foulLabels` / `getFoulDescription`：
 *    这些名字属于 `foulCode.ts`，`src/index.ts` 的 `export *` 会因同名不同绑定而报错。
 */

/** 8 种犯规码（位掩码）。可与运算组合，例如「先碰错球 + 白球落袋」= `2 | 8` = 10 */
export const Foul = {
  /** 未先碰到目标球（空杆 / 先碰库） */
  MISS: 1,
  /** 先碰错球 */
  FIRST_HIT: 2,
  /** 非法进球 */
  POTTING: 4,
  /** 白球落袋 */
  CUE_POTTED: 8,
  /** 球离开球台 */
  OFF_TABLE: 16,
  /** 非法跳球 */
  JUMP: 32,
  /** 利用自由球形成违规斯诺克 */
  FREE_BALL_SNOOKER: 64,
  /** 出杆推动了相贴球（推杆） */
  PUSH: 128,
} as const;

/** 全部 8 位的并集（0b11111111 = 255），用于「清掉未知位」之类的校验 */
export const FOUL_MASK_ALL = 255;

/**
 * 犯规码 → 中文标签的**逐字**对照表（插件第 787 行的 `FOULS` 原样）。
 *
 * 数组顺序 = 插件原顺序 = 位权从低到高。用「位 → 文案」的成对结构而不是
 * 纯字符串数组，是为了让 `describeFouls` 能与插件的
 * `FOULS.filter(([bit]) => code & bit)` 写成同一形状，便于逐行对照。
 */
export const FOUL_ENTRIES: readonly (readonly [number, string])[] = [
  [Foul.MISS, '未先碰到目标球'],
  [Foul.FIRST_HIT, '先碰错球'],
  [Foul.POTTING, '非法进球'],
  [Foul.CUE_POTTED, '白球落袋'],
  [Foul.OFF_TABLE, '球离开球台'],
  [Foul.JUMP, '非法跳球'],
  [Foul.FREE_BALL_SNOOKER, '利用自由球形成违规斯诺克'],
  [Foul.PUSH, '出杆推动了相贴球（推杆）'],
];

/** 中文标签数组（下标 = 位序号：0→1、1→2、2→4、…、7→128） */
export const FOUL_LABELS_ZH: readonly string[] = FOUL_ENTRIES.map(([, text]) => text);

/**
 * 把犯规码位掩码翻成中文串，多个用「；」连接。
 *
 * 插件原文（第 791 行）逐字移植：
 * ```js
 * const description = code => FOULS.filter(([bit]) => code & bit).map(([, text]) => text).join('；');
 * ```
 * 因此：`describeFouls(0) === ''`、`describeFouls(10) === '先碰错球；白球落袋'`。
 * 顺序固定按位权从小到大（与插件一致），不受调用方传参顺序影响。
 */
export function describeFouls(code: number): string {
  const parts: string[] = [];
  for (const [bit, text] of FOUL_ENTRIES) {
    if ((code & bit) !== 0) parts.push(text);
  }
  return parts.join('；');
}
