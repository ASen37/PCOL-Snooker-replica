/**
 * 核心裁定函数的验收（M3-2b 任务 2）。
 *
 * 被验对象是插件 `adjudicate()` 的**逐行移植**
 * （`reference/pcol-snooker-enhancements/extension.js` @335–395，
 * 逐行对照与行号见 `src/rules/adjudicate.ts`）。
 *
 * 覆盖要求（M3-2b 任务 4）：
 * - 8 种犯规**每一种**至少一个用例；
 * - 合法进球 / 清彩阶段 / 自由球（含 `FREE_BALL_SNOOKER`）/ 空杆（`MISS`）/
 *   白球落袋（`requiresInHand`）；
 * - `nextBallOn` 的推进正确性（红 → 彩 → 红 … → 清彩）。
 *
 * ## 下标口径（最容易踩错）
 *
 * 插件的 `firstHits` / `potted` / `outOfBounds` / `nominee` 全是**下标**
 * （插件自述 @328–334）。本文件的手写球组专门给每颗球固定的下标常量
 * （`RED_I` / `BLUE_I` …），读起来就是「哪一颗」。
 */
import { describe, expect, it } from 'vitest';
import { PLAY_AREA } from '../../src/data/playArea.js';
import { adjudicate, adjudicateShot, type AdjudicateInput } from '../../src/rules/adjudicate.js';
// ⚠️ 类型从 `ballView.js` 直接取（理由见 `test/rules/geometry.test.ts` 的 import 注释：
//    从 `masks.js` 取类型会让 typescript-eslint 的类型服务解析成 `error` 类型）
import { type BallView } from '../../src/rules/ballView.js';
import {
  BLACK,
  BLUE,
  BROWN,
  COLOUR_ALL,
  GREEN,
  PINK,
  RADIUS,
  RED,
  YELLOW,
} from '../../src/rules/masks.js';
import { Foul, describeFouls } from '../../src/rules/fouls.js';

const R = RADIUS;
const GROUND = PLAY_AREA.position.y + R;

/** 手写一颗球 */
function b(i: number, n: number, x: number, z: number, active = true): BallView {
  return { i, n, x, y: GROUND, z, r: R, active };
}

// 固定下标（读测试时不必回头数数组）
const CUE_I = 0;
const RED_I = 1;
const YELLOW_I = 2;
const GREEN_I = 3;
const BROWN_I = 4;
const BLUE_I = 5;
const PINK_I = 6;
const BLACK_I = 7;

/** 标准精简球组：母球 + 1 红 + 6 彩（位置互不重叠，够规则判定用） */
function table(): BallView[] {
  return [
    b(CUE_I, 0, -1.0, 0.3),
    b(RED_I, 1, 0.5, 0.1),
    b(YELLOW_I, 2, -1.04, -0.29),
    b(GREEN_I, 3, -1.04, 0.29),
    b(BROWN_I, 4, -1.04, 0),
    b(BLUE_I, 5, 0, 0),
    b(PINK_I, 6, 0.86, 0),
    b(BLACK_I, 7, 1.42, 0),
  ];
}

/** 常用输入：红球阶段 */
function redOn(overrides: Partial<AdjudicateInput> = {}): AdjudicateInput {
  return { ballOn: RED, balls: table(), ...overrides };
}

// ---------------------------------------------------------------- 合法击球

describe('合法击球', () => {
  it('打进红球 → +1，续杆，下一目标变成「任选彩球」', () => {
    const r = adjudicate(redOn({ firstHits: [RED_I], potted: [RED_I] }));
    expect(r.foulCode).toBe(0);
    expect(r.score).toBe(1);
    expect(r.penalty).toBe(0);
    expect(r.nextBallOn).toBe(COLOUR_ALL);
    expect(r.continueBreak).toBe(true);
    expect(r.canonicalPotted).toBe(true);
    expect(r.ballOnUsed).toBe(1);
    expect(r.respots).toEqual([]); // 红球不重摆
    expect(r.requiresInHand).toBe(false);
    expect(r.reasons).toEqual([]);
  });

  it('任选彩球阶段指定黑球并打进 → 得 7 分，且**要重摆**（回到红球）', () => {
    const r = adjudicate({
      ballOn: COLOUR_ALL,
      nominatedColour: 7,
      balls: table(),
      firstHits: [BLACK_I],
      potted: [BLACK_I],
    });
    expect(r.foulCode).toBe(0);
    expect(r.score).toBe(7);
    expect(r.ballOnUsed).toBe(7);
    expect(r.canonicalPotted).toBe(true);
    expect(r.respots).toEqual([BLACK_I]);
    expect(r.respotNumbers).toEqual([7]);
    // 台面还有红球 → 下一杆回到红球
    expect(r.nextBallOn).toBe(RED);
  });

  it('红球阶段直接打彩球 → 先碰错球 + 非法进球（`nominatedColour` 在此时无效）', () => {
    const r = adjudicate(redOn({ nominatedColour: 7, firstHits: [BLACK_I], potted: [BLACK_I] }));
    expect(r.foulCode).toBe(Foul.FIRST_HIT | Foul.POTTING);
    expect(r.score).toBe(-7);
  });

  it('任选彩球阶段（COLOUR_ALL）没指定颜色时，用 `firstHits` 反推（插件 @344）', () => {
    const r = adjudicate({
      ballOn: COLOUR_ALL,
      balls: table(),
      firstHits: [PINK_I],
      potted: [PINK_I],
    });
    expect(r.ballOnUsed).toBe(6);
    expect(r.score).toBe(6);
    // 还有红球 → 下一杆回到红球
    expect(r.nextBallOn).toBe(RED);
  });

  it('清彩阶段：黄球进袋 → +2，下一目标绿球，且**不重摆**（清彩后不再上台）', () => {
    const balls = table().filter((x) => x.n !== 1); // 红球已清完
    const r = adjudicate({ ballOn: YELLOW, balls, firstHits: [YELLOW_I], potted: [YELLOW_I] });
    expect(r.foulCode).toBe(0);
    expect(r.score).toBe(2);
    expect(r.nextBallOn).toBe(GREEN);
    expect(r.canonicalPotted).toBe(true);
    expect(r.respots).toEqual([]);
  });

  it('清彩阶段：黑球进袋 → 本局结束（`nextBallOn = 0`）', () => {
    const balls = table().filter((x) => x.n !== 1);
    const r = adjudicate({ ballOn: BLACK, balls, firstHits: [BLACK_I], potted: [BLACK_I] });
    expect(r.score).toBe(7);
    expect(r.nextBallOn).toBe(0);
  });
});

// ---------------------------------------------------------------- 8 种犯规

describe('8 种犯规（每一位至少一例）', () => {
  it('Foul.MISS（空杆）：什么都没碰到 → -4', () => {
    const r = adjudicate(redOn({ firstHits: [] }));
    expect(r.foulCode).toBe(Foul.MISS);
    expect(r.score).toBe(-4);
    expect(r.penalty).toBe(4);
    expect(r.reasons).toEqual(['No object ball contacted.']);
    // 红球还在台面上 → 下一杆还是红球
    expect(r.nextBallOn).toBe(RED);
  });

  it('Foul.FIRST_HIT（先碰错球）：先碰黑球 → 罚 7（取错球分值）', () => {
    const r = adjudicate(redOn({ firstHits: [BLACK_I] }));
    expect(r.foulCode).toBe(Foul.FIRST_HIT);
    expect(r.penalty).toBe(7);
    expect(r.score).toBe(-7);
    expect(r.reasons).toEqual(['First contact was not on.']);
  });

  it('Foul.POTTING（非法进球）：红球阶段把蓝球打进 → 罚 5', () => {
    const r = adjudicate(redOn({ firstHits: [RED_I], potted: [BLUE_I] }));
    expect(r.foulCode).toBe(Foul.POTTING);
    expect(r.penalty).toBe(5);
    expect(r.score).toBe(-5);
    // 犯规 → 落袋的彩球要重摆
    expect(r.respots).toEqual([BLUE_I]);
  });

  it('Foul.CUE_POTTED（白球落袋）：罚 4 且需要手中球', () => {
    const r = adjudicate(redOn({ firstHits: [RED_I], potted: [CUE_I] }));
    expect(r.foulCode).toBe(Foul.CUE_POTTED);
    expect(r.penalty).toBe(4);
    expect(r.requiresInHand).toBe(true);
    expect(r.reasons).toEqual(['Cue ball pocketed.']);
  });

  it('母球已不在台面上（未落袋记录）也算手中球', () => {
    const balls = table();
    balls[CUE_I] = b(CUE_I, 0, -1.0, 0.3, false);
    const r = adjudicate({ ballOn: RED, balls, firstHits: [RED_I] });
    expect(r.requiresInHand).toBe(true);
  });

  it('Foul.OFF_TABLE（球离开球台）：绿球飞出台面 → 罚 4（至少 4 分）', () => {
    const r = adjudicate(redOn({ firstHits: [RED_I], outOfBounds: [GREEN_I] }));
    expect(r.foulCode).toBe(Foul.OFF_TABLE);
    expect(r.penalty).toBe(4);
    expect(r.score).toBe(-4);
    expect(r.respots).toEqual([GREEN_I]); // 犯规 → 彩球重摆
  });

  it('Foul.JUMP（非法跳球）：布尔形式与 `evaluateJump` 结果对象两种写法等价', () => {
    const a = adjudicate(redOn({ firstHits: [RED_I], jumpFoul: true }));
    const c = adjudicate(redOn({ firstHits: [RED_I], jumpFoul: { foul: true } }));
    expect(a.foulCode).toBe(Foul.JUMP);
    expect(c.foulCode).toBe(Foul.JUMP);
    expect(a).toEqual(c);
    expect(a.penalty).toBe(4);
    // `{foul:false}` 不罚
    expect(adjudicate(redOn({ firstHits: [RED_I], jumpFoul: { foul: false } })).foulCode).toBe(0);
  });

  it('Foul.PUSH（推杆）：贴着的目标球被推走 → 罚 4', () => {
    const r = adjudicate(
      redOn({ firstHits: [], touchingAtStart: [RED_I], pushedTouching: [RED_I] }),
    );
    expect(r.foulCode).toBe(Foul.PUSH);
    expect(r.penalty).toBe(4);
    // 贴着的球就是目标球 → `deemedHit` 成立，不算空杆
    expect(r.touching.deemedHit).toBe(true);
    expect(r.reasons).toEqual([
      'Striking the cue caused an initially touching ball to move before playing away.',
    ]);
  });

  it('Foul.FREE_BALL_SNOOKER（利用自由球形成违规斯诺克）', () => {
    // 几何：母球在原点，黄球（目标）在 +x 1 m 处；两颗红球对称地卡住它的
    // 左右两条极限线路（球心距母球相等 → 两颗都是「有效挡球」）。
    const balls = [
      b(0, 0, 0, 0), //                                  母球
      b(1, 2, 1, 0), //                                  黄球（目标，球号 2）
      b(2, 1, 0.5, 0.0525), //                           挡球 A（红球，被提名当自由球）
      b(3, 1, 0.5, -0.0525), //                          挡球 B（红球）
    ];
    const r = adjudicate({
      ballOn: YELLOW,
      balls,
      freeBallNominee: 2, //                             提名 A
      firstHits: [2], //                                 先碰到提名球（合法）
    });
    expect(r.freeBallNominee).toBe(2);
    expect(r.freeBallSafety).not.toBeNull();
    expect(r.freeBallSafety!.snookered).toBe(true);
    expect(r.freeBallSafety!.effectiveSnookeringBalls).toContain(2);
    expect(r.foulCode).toBe(Foul.FREE_BALL_SNOOKER);
    expect(r.penalty).toBe(4);
    expect(describeFouls(r.foulCode)).toBe('利用自由球形成违规斯诺克');
  });

  it('多个犯规位可以叠加（先碰错球 + 白球落袋 = 2 | 8）', () => {
    const r = adjudicate(redOn({ firstHits: [BLACK_I], potted: [CUE_I] }));
    expect(r.foulCode).toBe(Foul.FIRST_HIT | Foul.CUE_POTTED);
    expect(describeFouls(r.foulCode)).toBe('先碰错球；白球落袋');
    expect(r.penalty).toBe(7); // 取最大
  });
});

// ---------------------------------------------------------------- 自由球

describe('自由球（合法使用）', () => {
  it('红球阶段提名蓝球当自由球并打进 → 得 1 分（按红球计分）且蓝球重摆', () => {
    const r = adjudicate(redOn({ freeBallNominee: BLUE_I, firstHits: [BLUE_I], potted: [BLUE_I] }));
    expect(r.foulCode).toBe(0);
    expect(r.freeBallNominee).toBe(BLUE_I);
    expect(r.score).toBe(1);
    expect(r.nextBallOn).toBe(COLOUR_ALL);
    expect(r.respots).toEqual([BLUE_I]);
  });

  it('提名球号不合法（提了当前目标球本身）→ 判 FIRST_HIT，提名作废', () => {
    const r = adjudicate(redOn({ freeBallNominee: RED_I, firstHits: [RED_I] }));
    expect(r.freeBallNominee).toBeNull();
    expect(r.foulCode).toBe(Foul.FIRST_HIT);
    expect(r.reasons[0]).toBe('Invalid free-ball nomination.');
  });
});

// ---------------------------------------------------------------- nextBallOn 推进

describe('nextBallOn 的推进（红 → 彩 → 红 … → 清彩）', () => {
  it('一整套推进序列与插件 `adjudicate` 的分支完全一致', () => {
    const advance = (mask: number, over: Partial<AdjudicateInput> = {}): number =>
      adjudicate({ ballOn: mask, balls: table(), ...over }).nextBallOn;

    // 红球阶段进红球 → 任选彩球
    expect(advance(RED, { firstHits: [RED_I], potted: [RED_I] })).toBe(COLOUR_ALL);
    // 任选彩球阶段进黑球、且还有红球 → 回到红球
    expect(
      advance(COLOUR_ALL, { nominatedColour: 7, firstHits: [BLACK_I], potted: [BLACK_I] }),
    ).toBe(RED);
    // 任选彩球阶段**没进球**（被罚） → 仍是红球（还有红球）
    expect(advance(COLOUR_ALL, { firstHits: [BLACK_I] })).toBe(RED);
    // 红球阶段犯规（还有红球）→ 仍是红球
    expect(advance(RED, {})).toBe(RED);

    // 红球清完之后：红球阶段失误 → 黄球
    const noRed = table().filter((x) => x.n !== 1);
    const advNoRed = (mask: number, over: Partial<AdjudicateInput> = {}): number =>
      adjudicate({ ballOn: mask, balls: noRed, ...over }).nextBallOn;
    expect(advNoRed(RED, {})).toBe(YELLOW);
    // 任选彩球阶段进彩球、但红球已清完 → 黄球
    expect(
      advNoRed(COLOUR_ALL, { nominatedColour: 7, firstHits: [BLACK_I], potted: [BLACK_I] }),
    ).toBe(YELLOW);

    // 清彩阶段逐颗推进：黄→绿→棕→蓝→粉→黑→（结束）
    const chain: [number, number, number][] = [
      // [当前掩码, 该球下标, 期望的下一掩码]
      [YELLOW, YELLOW_I, GREEN],
      [GREEN, GREEN_I, BROWN],
      [BROWN, BROWN_I, BLUE],
      [BLUE, BLUE_I, PINK],
      [PINK, PINK_I, BLACK],
      [BLACK, BLACK_I, 0],
    ];
    for (const [mask, index, expected] of chain) {
      expect(advNoRed(mask, { firstHits: [index], potted: [index] }), `掩码 ${mask}`).toBe(
        expected,
      );
    }
  });

  it('黑球阶段犯规 → 本局结束（插件 @390 的那一条唯一表态）', () => {
    const balls = table().filter((x) => x.n !== 1);
    const r = adjudicate({ ballOn: BLACK, balls, firstHits: [YELLOW_I] });
    expect(r.score).toBeLessThan(0);
    expect(r.nextBallOn).toBe(0);
  });
});

// ---------------------------------------------------------------- 重摆排序

describe('respots 的排序（插件 `.sort((a,b)=>byIndex.get(b).n-byIndex.get(a).n)`）', () => {
  it('一次犯规打进三颗彩球 → 按球号**从大到小**出列', () => {
    const r = adjudicate(redOn({ firstHits: [RED_I], potted: [GREEN_I, BLACK_I, BLUE_I] }));
    expect(r.foulCode).toBe(Foul.POTTING);
    expect(r.respots).toEqual([BLACK_I, BLUE_I, GREEN_I]); // 7 → 5 → 3
    expect(r.respotNumbers).toEqual([7, 5, 3]);
  });
});

// ---------------------------------------------------------------- 便捷封装

describe('adjudicateShot（把 ShotLog + 前后球位直接喂进来）', () => {
  it('用**下标**通道：与手工调 `adjudicate` 的结果一致', () => {
    const balls = table();
    const r = adjudicateShot({
      ballOn: RED,
      ballsBefore: balls,
      ballsAfter: balls,
      log: {
        firstHitsIndices: [RED_I],
        pottedIndices: [RED_I],
        touchingAtStartIndices: [],
        pushedTouchingIndices: [],
        outOfBoundsIndices: [],
      },
    });
    expect(r.score).toBe(1);
    expect(r.nextBallOn).toBe(COLOUR_ALL);
  });

  it('只有**球号**通道时自动映射（M3-1 日志口径）', () => {
    const balls = table();
    const r = adjudicateShot({
      ballOn: RED,
      ballsBefore: balls,
      ballsAfter: balls,
      // 红球球号是 1；蓝球球号是 5
      log: { firstHits: [1], potted: [5] },
    });
    expect(r.foulCode).toBe(Foul.POTTING);
    expect(r.respots).toEqual([BLUE_I]);
  });

  it('贴球在**击球前**的球组里映射（`touchingAtStartIndices` 优先）', () => {
    const balls = table();
    const r = adjudicateShot({
      ballOn: RED,
      ballsBefore: balls,
      ballsAfter: balls,
      log: { touchingAtStart: [1], pushedTouching: [1] },
    });
    expect(r.touching.deemedHit).toBe(true);
    expect(r.foulCode).toBe(Foul.PUSH);
  });

  it('自由球提名给球号 → 内部换算成下标', () => {
    const balls = table();
    const r = adjudicateShot({
      ballOn: RED,
      freeBallNominee: 5, // 蓝球
      ballsBefore: balls,
      ballsAfter: balls,
      log: { firstHits: [5], potted: [5] },
    });
    expect(r.freeBallNominee).toBe(BLUE_I);
    expect(r.score).toBe(1);
  });
});

// ---------------------------------------------------------------- 确定性

describe('确定性（同一输入跑两次结果逐位一致）', () => {
  it('`adjudicate` 是纯函数：两次调用 JSON 完全相同', () => {
    const input = redOn({
      freeBallNominee: BLUE_I,
      firstHits: [BLUE_I],
      potted: [BLUE_I],
      touchingAtStart: [BLUE_I],
    });
    expect(JSON.stringify(adjudicate(input))).toBe(JSON.stringify(adjudicate(input)));
  });

  it('不改写入参（球数组与各列表原样不动）', () => {
    const balls = table();
    const snapshot = JSON.stringify(balls);
    const input = redOn({ potted: [BLACK_I], firstHits: [RED_I] });
    void adjudicate({ ...input, balls });
    expect(JSON.stringify(balls)).toBe(snapshot);
    expect(input.potted).toEqual([BLACK_I]);
  });
});
