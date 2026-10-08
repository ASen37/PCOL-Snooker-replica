import { describe, expect, it } from 'vitest';
import { BALL_MASK_BY_NUMBER, BallMask, COLOR_ALL, isTargetBall } from '../../src/rules/ballMask.js';
import {
  BALL_COLOR_NAME_BY_NUMBER,
  BALL_NAME_ZH_BY_NUMBER,
  BLACK,
  BLUE,
  BROWN,
  COLOUR_ALL,
  COLOUR_BALL_NUMBERS,
  CUE,
  GREEN,
  MASK_BY_BALL_NUMBER,
  PINK,
  RED,
  TOUCH_EPS,
  YELLOW,
  ballColorName,
  ballMaskOf,
  ballNameZh,
  ballOnNumbers,
  isBallOn,
} from '../../src/rules/masks.js';

/**
 * 球号位掩码（插件口径）的基线测试。
 *
 * 数值来源：`reference/pcol-snooker-enhancements/extension.js` 第 21–31 行
 * （`const RED = 2, COLOUR_ALL = 252` 等），以及 docs/07 §5 的位掩码表。
 *
 * ⚠️ 这些数字是判罚的地基：任何无意的改动都必须在这里被拦住。
 */
describe('球号位掩码常量（插件原文：RED = 2, COLOUR_ALL = 252）', () => {
  it('球号 n 占第 n 位', () => {
    expect(CUE).toBe(1); // 1 << 0
    expect(RED).toBe(2); // 插件原文 `const RED = 2`
    expect(YELLOW).toBe(4);
    expect(GREEN).toBe(8);
    expect(BROWN).toBe(16);
    expect(BLUE).toBe(32);
    expect(PINK).toBe(64);
    expect(BLACK).toBe(128);
  });

  it('COLOUR_ALL = 252 = 0b111111100（排除母球与红球）', () => {
    expect(COLOUR_ALL).toBe(252);
    expect(COLOUR_ALL).toBe(YELLOW | GREEN | BROWN | BLUE | PINK | BLACK);
    expect(COLOUR_ALL & RED).toBe(0);
    expect(COLOUR_ALL & CUE).toBe(0);
  });

  it('球号 → 掩码表按球号顺序排好（0..7）', () => {
    expect(MASK_BY_BALL_NUMBER).toEqual([1, 2, 4, 8, 16, 32, 64, 128]);
    expect(MASK_BY_BALL_NUMBER.length).toBe(8);
    expect(COLOUR_BALL_NUMBERS).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it('掩码之间互不重叠（每颗球一位）', () => {
    let union = 0;
    for (const m of MASK_BY_BALL_NUMBER) {
      expect(union & m, `掩码 ${m} 与已有位重叠`).toBe(0);
      union |= m;
    }
    expect(union).toBe(255);
  });
});

/**
 * 与 `rules/ballMask.ts`（原版基底，docs/07 §5）的交叉断言。
 *
 * 两个模块分工不同（见 masks.ts 文件头），但**数值必须永远一致**：
 * 这条测试就是防它们悄悄漂移的那把锁。
 */
describe('与 rules/ballMask.ts（原版基底）数值一致', () => {
  it('COLOR_ALL === COLOUR_ALL === 252', () => {
    expect(COLOR_ALL).toBe(COLOUR_ALL);
    expect(COLOR_ALL).toBe(252);
  });

  it('球号 → 掩码表逐项相同', () => {
    expect(MASK_BY_BALL_NUMBER).toEqual([...BALL_MASK_BY_NUMBER]);
  });

  it('BallMask 对象的每一位都与插件常量相同', () => {
    expect(BallMask.CUE).toBe(CUE);
    expect(BallMask.RED).toBe(RED);
    expect(BallMask.YELLOW).toBe(YELLOW);
    expect(BallMask.GREEN).toBe(GREEN);
    expect(BallMask.BROWN).toBe(BROWN);
    expect(BallMask.BLUE).toBe(BLUE);
    expect(BallMask.PINK).toBe(PINK);
    expect(BallMask.BLACK).toBe(BLACK);
  });

  it('isBallOn 与 isTargetBall 判定一致', () => {
    const cases: [number, number][] = [
      [1, RED],
      [2, COLOUR_ALL],
      [5, RED],
      [5, COLOUR_ALL],
      [0, 255],
      [1, 0],
    ];
    for (const [n, mask] of cases) {
      expect(isBallOn(n, mask), `球号 ${n} vs 掩码 ${mask}`).toBe(isTargetBall(n, mask));
    }
  });
});

describe('ballOnNumbers（插件原文：只枚举 1..7）', () => {
  it('0（没有目标球）→ 空数组', () => {
    expect(ballOnNumbers(0)).toEqual([]);
  });

  it('RED → 只有红球（球号 1）', () => {
    expect(ballOnNumbers(RED)).toEqual([1]);
    expect(ballOnNumbers(2)).toEqual([1]);
  });

  it('COLOUR_ALL → 六个彩球（2..7）', () => {
    expect(ballOnNumbers(COLOUR_ALL)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it('单个彩球掩码 → 只返回那一个球号', () => {
    expect(ballOnNumbers(YELLOW)).toEqual([2]);
    expect(ballOnNumbers(GREEN)).toEqual([3]);
    expect(ballOnNumbers(BROWN)).toEqual([4]);
    expect(ballOnNumbers(BLUE)).toEqual([5]);
    expect(ballOnNumbers(PINK)).toEqual([6]);
    expect(ballOnNumbers(BLACK)).toEqual([7]);
  });

  it('母球那一位（1 << 0）被忽略——母球永远不是「目标球」', () => {
    expect(ballOnNumbers(CUE)).toEqual([]);
    expect(ballOnNumbers(CUE | RED)).toEqual([1]);
  });

  it('全部位置 1 → 1..7（不含 0）', () => {
    expect(ballOnNumbers(0b11111111)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(ballOnNumbers(65535)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('红球 + 黑球 → [1, 7]（按球号升序）', () => {
    expect(ballOnNumbers(RED | BLACK)).toEqual([1, 7]);
  });
});

describe('ballMaskOf / isBallOn', () => {
  it('ballMaskOf 按下标取掩码，越界返回 0', () => {
    expect(ballMaskOf(0)).toBe(1);
    expect(ballMaskOf(7)).toBe(128);
    expect(ballMaskOf(8)).toBe(0);
    expect(ballMaskOf(-1)).toBe(0);
  });

  it('isBallOn 按位与判定', () => {
    expect(isBallOn(1, RED)).toBe(true);
    expect(isBallOn(5, RED)).toBe(false);
    expect(isBallOn(5, COLOUR_ALL)).toBe(true);
    expect(isBallOn(1, 0)).toBe(false);
    // ⚠️ 纯位判定：掩码含第 0 位时母球也为真。
    //    规则层判「目标球」要用 ballOnNumbers(mask)（插件口径，母球永不入选）。
    expect(isBallOn(0, 255)).toBe(true);
    expect(ballOnNumbers(255)).not.toContain(0);
  });
});

describe('球号 → 名称 / 颜色', () => {
  it('中文名逐字取自插件的 COLOURS 数组（球号 4 是「棕球」）', () => {
    expect(BALL_NAME_ZH_BY_NUMBER).toEqual([
      '白球',
      '红球',
      '黄球',
      '绿球',
      '棕球',
      '蓝球',
      '粉球',
      '黑球',
    ]);
    expect(ballNameZh(0)).toBe('白球');
    expect(ballNameZh(1)).toBe('红球');
    expect(ballNameZh(4)).toBe('棕球');
    expect(ballNameZh(7)).toBe('黑球');
  });

  it('未知球号不抛错（日志/UI 容错）', () => {
    expect(ballNameZh(9)).toBe('未知球(9)');
    expect(ballColorName(9)).toBe('unknown');
  });

  it('颜色标识表与中文名同序', () => {
    expect(BALL_COLOR_NAME_BY_NUMBER).toEqual([
      'white',
      'red',
      'yellow',
      'green',
      'brown',
      'blue',
      'pink',
      'black',
    ]);
    expect(ballColorName(0)).toBe('white');
    expect(ballColorName(7)).toBe('black');
  });
});

describe('贴球容差（插件原文 TOUCH_EPS = 1e-5）', () => {
  it('值就是 1e-5（约 0.01 mm）', () => {
    expect(TOUCH_EPS).toBe(1e-5);
  });
});
