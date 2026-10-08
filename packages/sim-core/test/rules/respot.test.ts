/**
 * 彩球重摆 / 剩余分 / 认输判定的验收（M3-2a 任务 2）。
 *
 * 被验对象是插件的逐字移植（出处与行号见 `src/rules/respot.ts` 文件头）：
 * `pinkRespotX` @35、`remainingPoints` @75、`concessionStatus` @85；
 * 贴球状态 `touchingStatus` @67 在 `rules/ballView.ts`（贴球是球视图的属性），
 * 它的单独验收见本文件最后一节。
 *
 * ## 数值怎么来的
 *
 * 斯诺克分值：红 1、黄 2、绿 3、棕 4、蓝 5、粉 6、黑 7；
 * 满分 147 = 15 ×（红 1 + 黑 7）+ 27（2+3+4+5+6+7）。
 * 这些都是**规则分值**，与台面尺寸无关，所以插件里的 `× 8` / `27` / `7` / `65535`
 * 原样保留。
 *
 * 台面尺寸则换成 `data/playArea.ts` 的数据源（见下文的常量核对）。
 */
import { describe, expect, it } from 'vitest';
import {
  BLACK,
  BLUE,
  BROWN,
  COLOUR_ALL,
  CUE,
  GREEN,
  PINK,
  RADIUS,
  RED,
  TOUCH_EPS,
  YELLOW,
} from '../../src/rules/masks.js';
// ⚠️ 类型从 `ballView.js` 直接取（理由见 `test/rules/geometry.test.ts` 的 import 注释）
import { touchingStatus, type BallView } from '../../src/rules/ballView.js';
import {
  PINK_BALL_NUMBER,
  concessionStatus,
  pinkRespotBounds,
  pinkRespotX,
  remainingPoints,
} from '../../src/rules/respot.js';
import { PLAY_AREA } from '../../src/data/playArea.js';
import { BALL_SET, parseBallSet } from '../../src/data/ballSet.js';

/** 球台数据源（核对常量用） */
const PLACEMENTS = parseBallSet(BALL_SET);
const R = RADIUS;

/** 手写一颗球（`y` = 台面 + 半径，与真实静置球一致） */
function ball(i: number, n: number, x: number, z: number, active = true): BallView {
  return { i, n, x, y: PLAY_AREA.position.y + R, z, r: R, active };
}

/** 从 `BALL_SET` 造一个标准开局的球组（母球 + 15 红 + 6 彩） */
function standardBalls(): BallView[] {
  return PLACEMENTS.map((p, i) => ball(i, p.number, p.x, p.z));
}

/** 只保留 `count` 颗红球 */
function withReds(balls: readonly BallView[], count: number): BallView[] {
  let kept = 0;
  const out: BallView[] = [];
  for (const b of balls) {
    if (b.n === 1) {
      if (kept++ >= count) continue;
    }
    out.push(b);
  }
  return out;
}

/** 只保留彩球（红球全部移除，模拟红球阶段结束） */
function withoutReds(balls: readonly BallView[]): BallView[] {
  return balls.filter((b) => b.n !== 1);
}

// ---------------------------------------------------------------- 常量核对

describe('常量核对：本工程的数据源 vs 插件的假设', () => {
  it('粉球点 x 与 `BALL_SET` 一致（插件用宿主的 `b.spot.x`）', () => {
    const pink = PLACEMENTS.find((p) => p.number === PINK_BALL_NUMBER);
    expect(pink).toBeDefined();
    expect(pink!.x).toBe(0.86);
    expect(pink!.z).toBe(0);
  });

  it('台面 x 范围由 `PLAY_AREA.width` 推导，再留「球半径 + 2·TOUCH_EPS」的边距', () => {
    const bounds = pinkRespotBounds(R);
    const margin = R + 2 * TOUCH_EPS;
    expect(bounds.minX).toBeCloseTo(-PLAY_AREA.width / 2 + margin, 12);
    expect(bounds.maxX).toBeCloseTo(PLAY_AREA.width / 2 - margin, 12);
    // 台面半宽 1.83，减去约 0.02627 的边距
    expect(bounds.maxX).toBeCloseTo(1.80373, 5);
  });

  it('球号约定：0 白、1 红、2 黄、3 绿、4 棕、5 蓝、6 粉、7 黑', () => {
    expect([CUE, RED, YELLOW, GREEN, BROWN, BLUE, PINK, BLACK]).toEqual([
      1, 2, 4, 8, 16, 32, 64, 128,
    ]);
    expect(PINK_BALL_NUMBER).toBe(6);
  });
});

// ---------------------------------------------------------------- 粉球重摆

describe('pinkRespotX（插件 @35）：粉球重摆落点', () => {
  const bounds = pinkRespotBounds(R);

  it('台面只有母球与粉球 → 六分点本身是空的，原地重摆', () => {
    const pink = ball(20, 6, 0.86, 0);
    expect(pinkRespotX([ball(0, 0, -1.04, -0.145), pink], pink, bounds.minX, bounds.maxX)).toBe(0.86);
  });

  it('六分点被一颗红球占住 → 往 +x（黑球端）让位到刚接触的位置', () => {
    const pink = ball(20, 6, 0.86, 0);
    const red = ball(1, 1, 0.86, 0.05);
    const x = pinkRespotX([ball(0, 0, -1.04, -0.145), pink, red], pink, bounds.minX, bounds.maxX);
    expect(x).not.toBeNull();
    // 禁区 = 红球 x ± 半弦长；横向偏移 0.05 → 半弦长 < 两半径和
    const rr = 2 * R + 2 * TOUCH_EPS;
    const half = Math.sqrt(rr * rr - 0.05 * 0.05);
    expect(x!).toBeCloseTo(0.86 + half, 12);
    expect(x!).toBeGreaterThan(0.86);
    // 让位后**三维球心距**恰好是两半径和 + 2·容差（x 方向只让开半弦长，z 方向还差 0.05）
    const distance = Math.hypot(x! - red.x, 0 - red.z);
    expect(distance).toBeCloseTo(rr, 9);
  });

  it('与粉球无关的球（横向偏移超过两半径和）→ 不构成禁区', () => {
    const pink = ball(20, 6, 0.86, 0);
    const far = ball(1, 1, 0.86, 0.2);
    expect(pinkRespotX([ball(0, 0, -1.04, -0.145), pink, far], pink, bounds.minX, bounds.maxX)).toBe(0.86);
  });

  it('+x 方向排满（黑球端着）→ 回头往 −x（开球区）让位', () => {
    const pink = ball(20, 6, 0.86, 0);
    // 从 0.86 一直到 maxX 全部被占：用一排紧挨着的红球当「墙」
    const wall: BallView[] = [];
    let i = 1;
    for (let x = 0.86; x <= bounds.maxX + 0.1; x += 0.05) {
      wall.push(ball(i++, 1, x, 0));
    }
    const x = pinkRespotX([ball(0, 0, -1.04, -0.145), pink, ...wall], pink, bounds.minX, bounds.maxX);
    expect(x).not.toBeNull();
    expect(x!).toBeLessThan(0.86);
    expect(x!).toBeGreaterThanOrEqual(bounds.minX);
  });

  it('两侧都排满 → 返回 null（调用方应当报错或换摆法）', () => {
    const pink = ball(20, 6, 0.86, 0);
    const wall: BallView[] = [];
    let i = 1;
    for (let x = bounds.minX; x <= bounds.maxX + 0.1; x += 0.05) {
      wall.push(ball(i++, 1, x, 0));
    }
    expect(pinkRespotX([ball(0, 0, -1.04, -0.145), pink, ...wall], pink, bounds.minX, bounds.maxX)).toBeNull();
  });

  it('非活跃球不构成禁区（插件 `if(!active(b) || b.i===pink.i)continue;`）', () => {
    const pink = ball(20, 6, 0.86, 0);
    const potted = ball(1, 1, 0.87, 0.01, false);
    expect(pinkRespotX([ball(0, 0, -1.04, -0.145), pink, potted], pink, bounds.minX, bounds.maxX)).toBe(0.86);
  });

  it('粉球自己不会挡自己（按 `i` 排除）', () => {
    const pink = ball(20, 6, 0.86, 0);
    expect(pinkRespotX([pink], pink, bounds.minX, bounds.maxX)).toBe(0.86);
  });

  it('x 轴语义：+x 是黑球端、−x 是开球区（插件第 33–34 行的注释含义）', () => {
    // 本工程的球位数据必须与这层语义一致：黄/绿/棕在开球区（−x）、黑球在 +x
    // ⚠️ `BALL_SET` 里的第二个数是**球号**，所以这里按球号取（掩码常量不能当球号用）
    const at = (number: number) => PLACEMENTS.find((p) => p.number === number)!;
    const yellow = at(2);
    const blue = at(5);
    const pinkBall = at(PINK_BALL_NUMBER);
    const black = at(7);
    expect(yellow.x).toBeLessThan(blue.x);
    expect(blue.x).toBeLessThan(pinkBall.x);
    expect(pinkBall.x).toBeLessThan(black.x);
    // 开球区三颗彩球（黄/绿/棕）都在 x = −1.04 的 Baulk 线上，母球开局也在这一列
    expect(at(3).x).toBeCloseTo(yellow.x, 12);
    expect(at(4).x).toBeCloseTo(yellow.x, 12);
    expect(at(0).x).toBeCloseTo(yellow.x, 12);
    expect(yellow.z).toBeLessThan(0);
    expect(at(3).z).toBeGreaterThan(0);
    expect(at(4).z).toBeCloseTo(0, 12);
    // 球号 → 掩码的映射与球位数据一致
    expect(BLUE).toBe(1 << 5);
    expect(BLACK).toBe(1 << 7);
    expect(YELLOW).toBe(1 << 2);
  });
});

// ---------------------------------------------------------------- 剩余分

describe('remainingPoints（插件 @75）：台面剩余分', () => {
  it('掩码为 0 或 65535（本局结束）→ 0 分', () => {
    const balls = standardBalls();
    expect(remainingPoints(balls, 0)).toBe(0);
    expect(remainingPoints(balls, 65535)).toBe(0);
  });

  it('标准开局（15 红全在）→ 147 分；彩球阶段 → 154 分', () => {
    const balls = standardBalls();
    expect(remainingPoints(balls, RED)).toBe(147);
    expect(remainingPoints(balls, COLOUR_ALL)).toBe(154);
    // 红球阶段不管正打哪颗彩球，都按「红球数 × 8 + 27」算
    expect(remainingPoints(balls, BLACK)).toBe(147);
    expect(remainingPoints(balls, YELLOW)).toBe(147);
  });

  it('只剩 5 颗红球 → 5 × 8 + 27 = 67 分', () => {
    expect(remainingPoints(withReds(standardBalls(), 5), RED)).toBe(67);
  });

  it('红球清完、正打某颗彩球 → 台面剩余彩球分值之和（27）', () => {
    const coloursOnly = withoutReds(standardBalls());
    for (const mask of [YELLOW, GREEN, BROWN, BLUE, PINK, BLACK]) {
      expect(remainingPoints(coloursOnly, mask)).toBe(27);
    }
    // 彩球阶段再多一颗黑球的分（收官那颗黑球）
    expect(remainingPoints(coloursOnly, COLOUR_ALL)).toBe(34);
  });

  it('彩球被逐颗打掉后剩余分相应减少（算法确实在读台面，不是常量）', () => {
    const coloursOnly = withoutReds(standardBalls());
    // ⚠️ 这里的参数是**球号**（黑 7、粉 6），不是掩码常量
    const drop = (ballNumber: number): number =>
      remainingPoints(
        coloursOnly.filter((b) => b.n !== ballNumber),
        YELLOW,
      );
    expect(drop(7)).toBe(20); // 27 − 7
    expect(remainingPoints(coloursOnly.filter((b) => b.n !== 7 && b.n !== 6), YELLOW)).toBe(14); // 20 − 6
    expect(remainingPoints(coloursOnly.filter((b) => b.n >= 2 && b.n <= 4), GREEN)).toBe(9); // 2+3+4
  });

  it('自由球按「目标球分值」补一份（红球 8 分、彩球阶段 7 分、指定彩球取该球分值）', () => {
    const balls = standardBalls();
    expect(remainingPoints(balls, RED, { freeBall: true })).toBe(155); // 147 + 8
    expect(remainingPoints(balls, COLOUR_ALL, { freeBall: true })).toBe(161); // 154 + 7
    expect(remainingPoints(balls, BLACK, { freeBall: true })).toBe(154); // 147 + 7
    expect(remainingPoints(balls, BLUE, { freeBall: true })).toBe(152); // 147 + 5
  });

  it('口径与 docs/07 §7.1 的球位数据一致（15 红 × 8 + 27 = 147 满分）', () => {
    expect(15 * 8 + 27).toBe(147);
    expect(2 + 3 + 4 + 5 + 6 + 7).toBe(27);
  });

  it('18 颗红球（异常数据）也算得出来，不崩（171 = 18 × 8 + 27）', () => {
    const many = [...standardBalls()];
    for (let k = 0; k < 3; k++) many.push(ball(100 + k, 1, 1.1 + k * 0.05, 0));
    expect(remainingPoints(many, RED)).toBe(171);
  });
});

// ---------------------------------------------------------------- 认输

describe('concessionStatus（插件 @85）：认输提醒', () => {
  const balls = withoutReds(standardBalls()); // 只剩彩球 → 剩余 27 分

  it('落后 60 分、台面只剩 27 分 → 达到默认阈值 20，eligible', () => {
    const status = concessionStatus({ balls, ballOn: BLACK, scores: [60, 0], playerIndex: 1 });
    expect(status).toMatchObject({
      eligible: true,
      playerIndex: 1,
      remaining: 27,
      deficit: 60,
      excess: 33,
      threshold: 20,
    });
  });

  it('分差不够（落后 40 分 → excess 13 < 20）→ 不提醒', () => {
    const status = concessionStatus({ balls, ballOn: BLACK, scores: [40, 0], playerIndex: 1 });
    expect(status.excess).toBe(13);
    expect(status.eligible).toBe(false);
  });

  it('领先方（deficit 为负）永远不提醒', () => {
    const status = concessionStatus({ balls, ballOn: BLACK, scores: [0, 60], playerIndex: 1 });
    expect(status.deficit).toBe(-60);
    expect(status.eligible).toBe(false);
  });

  it('阈值可覆盖（插件参数 `threshold = 20`）', () => {
    const status = concessionStatus({ balls, ballOn: BLACK, scores: [40, 0], playerIndex: 1, threshold: 10 });
    expect(status.threshold).toBe(10);
    expect(status.eligible).toBe(true);
  });

  it('分数数组长度不是 2 / 玩家下标越界 / 掩码无效 → 不提醒（插件 `valid` 判定）', () => {
    expect(concessionStatus({ balls, ballOn: BLACK, scores: [60], playerIndex: 0 }).eligible).toBe(false);
    expect(concessionStatus({ balls, ballOn: BLACK, scores: [60, 0, 0], playerIndex: 0 }).eligible).toBe(false);
    expect(concessionStatus({ balls, ballOn: BLACK, scores: [60, 0], playerIndex: 2 }).eligible).toBe(false);
    expect(concessionStatus({ balls, ballOn: 0, scores: [60, 0], playerIndex: 1 }).eligible).toBe(false);
    expect(concessionStatus({ balls, ballOn: 65535, scores: [60, 0], playerIndex: 1 }).eligible).toBe(false);
  });

  it('自由球会把剩余分抬高（`freeBall` 透传给 remainingPoints）', () => {
    const withFree = concessionStatus({ balls, ballOn: BLACK, scores: [60, 0], playerIndex: 1, freeBall: true });
    expect(withFree.remaining).toBe(34);
    expect(withFree.excess).toBe(26);
  });
});

// ---------------------------------------------------------------- 贴球状态

describe('touchingStatus（插件 @67）：贴球状态', () => {
  it('无贴球 → 三个列表都空、deemedHit=false', () => {
    const cue = ball(0, 0, 0, 0);
    const red = ball(1, 1, 0.5, 0);
    const status = touchingStatus({ balls: [cue, red], ballOn: RED });
    expect(status.indices).toEqual([]);
    expect(status.eligibleIndices).toEqual([]);
    expect(status.deemedHit).toBe(false);
    expect(status.requiresColourDeclaration).toBe(false);
    expect(status.tolerance).toBe(TOUCH_EPS);
  });

  it('母球贴着红球且目标是红球 → deemedHit=true（合法打离即视为已碰目标）', () => {
    const cue = ball(0, 0, 0, 0);
    const red = ball(1, 1, 2 * R + 1e-9, 0);
    const status = touchingStatus({ balls: [cue, red], ballOn: RED });
    expect(status.indices).toEqual([1]);
    expect(status.eligibleIndices).toEqual([1]);
    expect(status.deemedHit).toBe(true);
  });

  it('母球贴着的是黑球但目标是红球 → 记下贴球但不 deemedHit', () => {
    const cue = ball(0, 0, 0, 0);
    const black = ball(2, 7, 2 * R + 1e-9, 0);
    const status = touchingStatus({ balls: [cue, black], ballOn: RED });
    expect(status.indices).toEqual([2]);
    expect(status.eligibleIndices).toEqual([]);
    expect(status.deemedHit).toBe(false);
  });

  it('彩球阶段贴着彩球 → 要求明确声明目标（`requiresColourDeclaration`）', () => {
    const cue = ball(0, 0, 0, 0);
    const pink = ball(2, 6, 2 * R + 1e-9, 0);
    const status = touchingStatus({ balls: [cue, pink], ballOn: COLOUR_ALL });
    expect(status.requiresColourDeclaration).toBe(true);
    // 没指定彩球时没有 eligible（插件 `nominatedColour ? [nominatedColour] : []`）
    expect(status.eligibleIndices).toEqual([]);
    expect(status.deemedHit).toBe(false);
  });

  it('彩球阶段贴着彩球 + 已指定同一颗 → deemedHit=true', () => {
    const cue = ball(0, 0, 0, 0);
    const pink = ball(2, 6, 2 * R + 1e-9, 0);
    const status = touchingStatus({ balls: [cue, pink], ballOn: COLOUR_ALL, nominatedColour: 6 });
    expect(status.eligibleIndices).toEqual([2]);
    expect(status.deemedHit).toBe(true);
  });

  it('自由球提名优先于掩码（插件 `freeBallNominee != null` 分支）', () => {
    const cue = ball(0, 0, 0, 0);
    const red = ball(1, 1, 2 * R + 1e-9, 0);
    const black = ball(2, 7, -0.4, 0);
    const status = touchingStatus({ balls: [cue, red, black], ballOn: RED, freeBallNominee: 1 });
    // 只有红球相贴（黑球离母球 0.4 m），而且提名就是它
    expect(status.indices).toEqual([1]);
    expect(status.eligibleIndices).toEqual([1]);
    expect(status.deemedHit).toBe(true);

    // 提名一颗**没有相贴**的球 → eligible 为空，deemedHit=false
    const other = touchingStatus({ balls: [cue, red, black], ballOn: RED, freeBallNominee: 2 });
    expect(other.indices).toEqual([1]);
    expect(other.eligibleIndices).toEqual([]);
    expect(other.deemedHit).toBe(false);
  });

  it('非活跃球不算贴球（插件 `active(b)` 过滤）', () => {
    const cue = ball(0, 0, 0, 0);
    const potted = ball(1, 1, 2 * R, 0, false);
    const status = touchingStatus({ balls: [cue, potted], ballOn: RED });
    expect(status.indices).toEqual([]);
  });
});
