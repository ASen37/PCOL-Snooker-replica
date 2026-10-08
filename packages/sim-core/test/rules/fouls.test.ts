import { describe, expect, it } from 'vitest';
import { FoulCode } from '../../src/rules/foulCode.js';
import {
  FOUL_ENTRIES,
  FOUL_LABELS_ZH,
  FOUL_MASK_ALL,
  Foul,
  describeFouls,
} from '../../src/rules/fouls.js';

/**
 * 犯规码（插件口径，WPBSA 超集）的基线测试。
 *
 * 期望值**逐字**来自 `reference/pcol-snooker-enhancements/extension.js`：
 * - 第 23 行：`const FOUL = Object.freeze({MISS:1, FIRST_HIT:2, POTTING:4, CUE_POTTED:8,
 *                                       OFF_TABLE:16, JUMP:32, FREE_BALL_SNOOKER:64, PUSH:128});`
 * - 第 787 行：`const FOULS = [[1,'未先碰到目标球'], ...];`
 * - 第 791 行：`const description = code => FOULS.filter(([bit]) => code & bit)...join('；');`
 */
describe('犯规码位掩码（插件第 23 行原文）', () => {
  it('8 个位的数值逐项对齐', () => {
    expect(Foul.MISS).toBe(1);
    expect(Foul.FIRST_HIT).toBe(2);
    expect(Foul.POTTING).toBe(4);
    expect(Foul.CUE_POTTED).toBe(8);
    expect(Foul.OFF_TABLE).toBe(16);
    expect(Foul.JUMP).toBe(32);
    expect(Foul.FREE_BALL_SNOOKER).toBe(64);
    expect(Foul.PUSH).toBe(128);
  });

  it('每一位都是 2 的幂且互不重叠（可以位或组合）', () => {
    const bits = Object.values(Foul);
    expect(bits).toHaveLength(8);
    let union = 0;
    for (const b of bits) {
      expect(b & (b - 1), `${b} 不是 2 的幂`).toBe(0);
      expect(union & b, `第 ${b} 位与已有位重叠`).toBe(0);
      union |= b;
    }
    expect(union).toBe(255);
    expect(union).toBe(FOUL_MASK_ALL);
  });

  it('组合犯规 = 位或（母球落袋 + 非法进球 = 12）', () => {
    const code = Foul.CUE_POTTED | Foul.POTTING;
    expect(code).toBe(12);
    expect(code & Foul.CUE_POTTED).toBeTruthy();
    expect(code & Foul.POTTING).toBeTruthy();
    expect(code & Foul.MISS).toBeFalsy();
  });

  it('低 5 位与 rules/foulCode.ts（原版基底）逐位相同', () => {
    expect(Foul.MISS).toBe(FoulCode.MISS_TARGET);
    expect(Foul.FIRST_HIT).toBe(FoulCode.ILLEGAL_FIRST_HIT);
    expect(Foul.POTTING).toBe(FoulCode.ILLEGAL_POTTING);
    expect(Foul.CUE_POTTED).toBe(FoulCode.POTTING_CUE_BALL);
    expect(Foul.OFF_TABLE).toBe(FoulCode.OFF_TABLE);
    // 原版没有的高 3 位：跳球 / 自由球违规斯诺克 / 推杆
    expect(Object.keys(FoulCode)).toHaveLength(5);
  });
});

describe('中文标签（插件第 787 行逐字）', () => {
  it('FOUL_ENTRIES 与插件数组逐字一致', () => {
    expect(FOUL_ENTRIES).toEqual([
      [1, '未先碰到目标球'],
      [2, '先碰错球'],
      [4, '非法进球'],
      [8, '白球落袋'],
      [16, '球离开球台'],
      [32, '非法跳球'],
      [64, '利用自由球形成违规斯诺克'],
      [128, '出杆推动了相贴球（推杆）'],
    ]);
  });

  it('FOUL_LABELS_ZH 是按位权升序的 8 条文案', () => {
    expect(FOUL_LABELS_ZH).toEqual([
      '未先碰到目标球',
      '先碰错球',
      '非法进球',
      '白球落袋',
      '球离开球台',
      '非法跳球',
      '利用自由球形成违规斯诺克',
      '出杆推动了相贴球（推杆）',
    ]);
    expect(FOUL_LABELS_ZH).toHaveLength(8);
  });
});

describe('describeFouls：位掩码 → 中文串（插件第 791 行的 description）', () => {
  it('无犯规 → 空串', () => {
    expect(describeFouls(0)).toBe('');
  });

  it('单个位 → 该条文案', () => {
    expect(describeFouls(Foul.MISS)).toBe('未先碰到目标球');
    expect(describeFouls(Foul.CUE_POTTED)).toBe('白球落袋');
    expect(describeFouls(Foul.PUSH)).toBe('出杆推动了相贴球（推杆）');
  });

  it('多个位 → 用「；」连接，顺序按位权从小到大', () => {
    expect(describeFouls(Foul.FIRST_HIT | Foul.CUE_POTTED)).toBe('先碰错球；白球落袋');
    expect(describeFouls(12)).toBe('非法进球；白球落袋');
    expect(describeFouls(Foul.MISS | Foul.FIRST_HIT | Foul.POTTING)).toBe(
      '未先碰到目标球；先碰错球；非法进球',
    );
    // 传入顺序不影响输出顺序（固定按位权）
    expect(describeFouls(Foul.CUE_POTTED | Foul.FIRST_HIT)).toBe('先碰错球；白球落袋');
  });

  it('全 8 位 → 8 条文案拼一起', () => {
    expect(describeFouls(FOUL_MASK_ALL)).toBe(FOUL_LABELS_ZH.join('；'));
    expect(describeFouls(FOUL_MASK_ALL).split('；')).toHaveLength(8);
  });

  it('未知的高位被忽略（不会拼出空串或乱码）', () => {
    expect(describeFouls(256)).toBe('');
    expect(describeFouls(1 | 256)).toBe('未先碰到目标球');
  });
});
