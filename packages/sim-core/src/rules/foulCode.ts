/**
 * 犯规码位掩码。
 *
 * 来源：docs/07 §4.1（原文抄录）
 *
 * 可以同时标记多种犯规，例如母球入袋 + 击入非法球 = 8 | 4 = 12。
 */
export const FoulCode = {
  /** 未击中目标球 */
  MISS_TARGET: 1,
  /** 先击中非法球 */
  ILLEGAL_FIRST_HIT: 2,
  /** 击入非法球 */
  ILLEGAL_POTTING: 4,
  /** 母球入袋（洗杆） */
  POTTING_CUE_BALL: 8,
  /** 球飞出台面 */
  OFF_TABLE: 16,
} as const;

/**
 * 犯规标签。
 *
 * ⚠️ 原文（docs/07 §4.2）警告：这是**索引**而非位运算——
 *    组合犯规（如 12）直接用 `foulLabels[12]` 会越界。
 *    原版用 `getFoulDescription(foulCode)` 做逐位拼接（见下方实现）。
 */
export const foulLabels: readonly string[] = [
  '',
  'MISS TARGET',
  'ILLEGAL FIRST HIT',
  'ILLEGAL POTTING',
  'POTTING THE CUE BALL',
  'OFF TABLE',
];

/**
 * 把位掩码展开为可读描述。
 *
 * ⚠️ TODO(M3)：原版 `Ve.a.getFoulDescription(foulCode)` 的确切拼接格式
 *    （分隔符、大小写、是否去重）尚未从代码中确认，需要运行时观察原版 UI 才能对齐。
 *    当前实现是「逐位拼接 + 逗号分隔」的合理猜测。
 */
export function getFoulDescription(foulCode: number): string {
  if (foulCode === 0) return '';
  const parts: string[] = [];
  if (foulCode & FoulCode.MISS_TARGET) parts.push(foulLabels[1]);
  if (foulCode & FoulCode.ILLEGAL_FIRST_HIT) parts.push(foulLabels[2]);
  if (foulCode & FoulCode.ILLEGAL_POTTING) parts.push(foulLabels[3]);
  if (foulCode & FoulCode.POTTING_CUE_BALL) parts.push(foulLabels[4]);
  if (foulCode & FoulCode.OFF_TABLE) parts.push(foulLabels[5]);
  return parts.join(' & ');
}
