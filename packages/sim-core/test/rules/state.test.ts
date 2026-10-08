/**
 * 局状态机的验收（M3-2b 任务 3）。
 *
 * 覆盖要求（M3-2b 任务 4）：
 * - 一条**完整的小局面推演**：开球 → 进红球 → 进彩球 → 犯规换手 → 再上手 →
 *   清彩到结束，逐杆断言比分 / 击球方 / `ballOn`；
 * - **确定性**：同一串击球日志跑两次，最终状态逐位一致（与 M2 同一精神）；
 * - 重摆指令（只产出数据）、同分重摆黑球、认输 / 自由球。
 *
 * 推演用的球组是「母球 + 2 红 + 6 彩」（9 颗），下标固定如下：
 * `0 母球 / 1 红A / 2 红B / 3 黄 / 4 绿 / 5 棕 / 6 蓝 / 7 粉 / 8 黑`。
 */
import { describe, expect, it } from 'vitest';
import { PLAY_AREA } from '../../src/data/playArea.js';
import { adjudicate } from '../../src/rules/adjudicate.js';
// ⚠️ 类型从 `ballView.js` / `state.js` 直接取（理由见 `test/rules/geometry.test.ts`
//    的 import 注释：从 `masks.js` 取类型会被类型服务解析成 `error` 类型）
import { type BallView } from '../../src/rules/ballView.js';
import { COLOUR_ALL, RADIUS, RED, YELLOW } from '../../src/rules/masks.js';
import {
  advanceFrame,
  assessFreeBall,
  cloneFrameState,
  concessionOptions,
  createFrameState,
  frameRemainingPoints,
  respotOrdersFor,
  type FrameAdvance,
  type FrameState,
} from '../../src/rules/state.js';

const R = RADIUS;
const GROUND = PLAY_AREA.position.y + R;
const TABLE_Y = PLAY_AREA.position.y;

// 固定下标
const CUE_I = 0;
const RED_A = 1;
const RED_B = 2;
const YELLOW_I = 3;
const GREEN_I = 4;
const BROWN_I = 5;
const BLUE_I = 6;
const PINK_I = 7;
const BLACK_I = 8;

/** 手写一颗球 */
function b(i: number, n: number, x: number, z: number): BallView {
  return { i, n, x, y: GROUND, z, r: R, active: true };
}

/** 开局球组（母球 + 2 红 + 6 彩） */
function table(): BallView[] {
  return [
    b(CUE_I, 0, -1.0, 0.3),
    b(RED_A, 1, 0.5, 0.1),
    b(RED_B, 1, 0.55, 0.0),
    b(YELLOW_I, 2, -1.04, -0.29),
    b(GREEN_I, 3, -1.04, 0.29),
    b(BROWN_I, 4, -1.04, 0),
    b(BLUE_I, 5, 0, 0),
    b(PINK_I, 6, 0.86, 0),
    b(BLACK_I, 7, 1.42, 0),
  ];
}

/** 一杆的输入（手写事实，模拟物理侧的产出） */
interface Stroke {
  /** 白球首次碰到的球下标 */
  firstHits?: number[];
  /** 落袋球下标 */
  potted?: number[];
  /** 飞出台面的球下标 */
  outOfBounds?: number[];
  /** 非法跳球 */
  jumpFoul?: boolean;
  /** 指定的彩球球号（`ballOn === COLOUR_ALL` 时用） */
  nominatedColour?: number;
}

/** 推演一步：裁定 → 更新状态，并模拟「摆球 / 落袋」对球组的影响 */
function step(
  state: FrameState,
  balls: BallView[],
  stroke: Stroke,
): { state: FrameState; balls: BallView[]; adv: FrameAdvance } {
  const removed = [...(stroke.potted ?? []), ...(stroke.outOfBounds ?? [])];
  // 击球**后**的球组：落袋/出界的球标成非活跃
  const after = balls.map((x) => (removed.includes(x.i) ? { ...x, active: false } : x));
  const result = adjudicate({
    ballOn: state.ballOn,
    nominatedColour: stroke.nominatedColour ?? null,
    balls: after,
    firstHits: stroke.firstHits ?? [],
    potted: stroke.potted ?? [],
    outOfBounds: stroke.outOfBounds ?? [],
    jumpFoul: stroke.jumpFoul ?? false,
  });
  const adv = advanceFrame(state, result, { balls: after });
  // 模拟物理侧执行重摆指令：重摆的球重新活跃（位置保持原样，够状态机用）
  const respotted = after.map((x) =>
    adv.respots.some((o) => o.ballIndex === x.i) ? { ...x, active: true } : x,
  );
  return { state: adv.state, balls: respotted, adv };
}

// ---------------------------------------------------------------- 完整推演

describe('完整的小局面推演（逐杆断言比分 / 击球方 / ballOn）', () => {
  /** 把一条剧本跑完，返回每一杆之后的状态快照 */
  function playScript(): { states: FrameState[]; advs: FrameAdvance[] } {
    const states: FrameState[] = [];
    const advs: FrameAdvance[] = [];
    let state = createFrameState();
    let balls = table();
    // 剧本：玩家 0 拿 15 分（红 1 + 黑 7 + 红 1 + 粉 6），一次空杆犯规换手，
    // 玩家 1 接手清彩 27 分 + 罚分 4 分 = 31 分，本局结束。
    const script: Stroke[] = [
      { firstHits: [RED_A], potted: [RED_A] }, //                     1. 进红A → +1
      { firstHits: [BLACK_I], potted: [BLACK_I], nominatedColour: 7 }, // 2. 进黑 → +7
      { firstHits: [RED_B], potted: [RED_B] }, //                     3. 进红B → +1
      { firstHits: [PINK_I], potted: [PINK_I], nominatedColour: 6 }, // 4. 进粉 → +6
      { firstHits: [] }, //                                           5. 空杆犯规 → 换手
      { firstHits: [YELLOW_I], potted: [YELLOW_I] }, //               6. 进黄 → +2
      { firstHits: [GREEN_I], potted: [GREEN_I] }, //                 7. 进绿 → +3
      { firstHits: [BROWN_I], potted: [BROWN_I] }, //                 8. 进棕 → +4
      { firstHits: [BLUE_I], potted: [BLUE_I] }, //                   9. 进蓝 → +5
      { firstHits: [PINK_I], potted: [PINK_I] }, //                  10. 进粉 → +6
      { firstHits: [BLACK_I], potted: [BLACK_I] }, //                11. 进黑 → +7，本局结束
    ];
    for (const s of script) {
      const out = step(state, balls, s);
      state = out.state;
      balls = out.balls;
      states.push(state);
      advs.push(out.adv);
    }
    return { states, advs };
  }

  it('每一杆之后的比分 / 击球方 / ballOn 都符合规则', () => {
    const { states, advs } = playScript();

    // 开球状态
    expect(states[0].playerIndex).toBe(0);
    expect(states[0].players.map((p) => p.score)).toEqual([1, 0]);
    expect(states[0].ballOn).toBe(COLOUR_ALL); // 进了红球 → 下一杆任选彩球
    expect(states[0].requiresInHand).toBe(false);

    // 第 2 杆：玩家 0 打进黑球 → 8 分，回到红球
    expect(states[1].players.map((p) => p.score)).toEqual([8, 0]);
    expect(states[1].ballOn).toBe(RED);
    expect(states[1].players[0].break).toBe(8);

    // 第 3 杆：进红B → 9 分
    expect(states[2].players.map((p) => p.score)).toEqual([9, 0]);
    expect(states[2].ballOn).toBe(COLOUR_ALL);

    // 第 4 杆：进粉 → 15 分；红球清完 → 下一杆黄球，进入清彩阶段
    expect(states[3].players.map((p) => p.score)).toEqual([15, 0]);
    expect(states[3].ballOn).toBe(YELLOW);
    expect(states[3].clearingPhase).toBe(true);
    expect(states[3].players[0].break).toBe(15);
    expect(states[3].players[0].maxBreak).toBe(15);

    // 第 5 杆：玩家 0 空杆犯规（-4）→ 玩家 1 得 4 分并接手，单杆归零
    expect(advs[4].penaltyPoints).toBe(4);
    expect(states[4].players.map((p) => p.score)).toEqual([15, 4]);
    expect(states[4].players[0].break).toBe(0);
    expect(states[4].players[0].penalty).toBe(-4); // 插件口径：负分累加
    expect(states[4].playerIndex).toBe(1);
    expect(states[4].ballOn).toBe(YELLOW); // 清彩阶段犯规 → 目标球不变

    // 第 6–10 杆：玩家 1 连清黄绿棕蓝粉（2+3+4+5+6 = 20 分）
    expect(states[5].players.map((p) => p.score)).toEqual([15, 6]);
    expect(states[6].players.map((p) => p.score)).toEqual([15, 9]);
    expect(states[7].players.map((p) => p.score)).toEqual([15, 13]);
    expect(states[8].players.map((p) => p.score)).toEqual([15, 18]);
    expect(states[9].players.map((p) => p.score)).toEqual([15, 24]);
    expect(states[9].ballOn).toBe(1 << 7); // 黑球

    // 第 11 杆：黑球进袋 → 31 分，本局结束，玩家 1 胜
    expect(states[10].players.map((p) => p.score)).toEqual([15, 31]);
    expect(states[10].ballOn).toBe(0);
    expect(states[10].finished).toBe(true);
    expect(states[10].winner).toBe(1);
    expect(states[10].players[1].break).toBe(27); // 清彩满分
    expect(states[10].players[1].maxBreak).toBe(27);
    expect(states[10].nRounds).toBe(11);
  });

  it('每一杆都产出一条中文说明（日志 / UI 可直接用）', () => {
    const { advs } = playScript();
    expect(advs[0].notes[0]).toBe('玩家 1 得 1 分，继续这一杆');
    expect(advs[4].notes[0]).toContain('犯规');
    expect(advs[4].notes[0]).toContain('罚 4 分');
    expect(advs[10].notes.join('')).toContain('本局结束');
  });

  it('球组不会被推演改动（每步都返回新数组 / 新对象）', () => {
    const state = createFrameState();
    const balls = table();
    const snapshot = JSON.stringify(balls);
    const out = step(state, balls, { firstHits: [RED_A], potted: [RED_A] });
    expect(JSON.stringify(balls)).toBe(snapshot);
    expect(out.state).not.toBe(state);
    expect(out.balls).not.toBe(balls);
    expect(state.players[0].score).toBe(0); // 入参状态没被改
  });
});

// ---------------------------------------------------------------- 确定性

describe('确定性（同一串击球日志跑两次，最终状态逐位一致）', () => {
  /** 把整条剧本跑完并返回最终状态的 JSON */
  function runOnce(): string {
    let state = createFrameState();
    let balls = table();
    const script: Stroke[] = [
      { firstHits: [RED_A], potted: [RED_A] },
      { firstHits: [BLACK_I], potted: [BLACK_I], nominatedColour: 7 },
      { firstHits: [RED_B], potted: [RED_B] },
      { firstHits: [] }, // 犯规换手
      { firstHits: [YELLOW_I], potted: [YELLOW_I] },
      { firstHits: [GREEN_I], outOfBounds: [GREEN_I] }, // 出界犯规
      { firstHits: [BROWN_I], potted: [BROWN_I] },
      { firstHits: [BLUE_I], potted: [BLUE_I] },
      { firstHits: [PINK_I], potted: [PINK_I] },
      { firstHits: [BLACK_I], potted: [BLACK_I] },
    ];
    for (const s of script) {
      const out = step(state, balls, s);
      state = out.state;
      balls = out.balls;
    }
    return JSON.stringify({ state, balls });
  }

  it('两次运行逐位一致', () => {
    expect(runOnce()).toBe(runOnce());
  });

  it('重摆黑球阶段的裁决也确定（不掷币）', () => {
    const tied = createFrameState();
    tied.players[0].score = 23;
    tied.players[1].score = 30; // 玩家 0 打进黑球 → 30 : 30（同分）
    tied.ballOn = 1 << 7; // 黑球
    tied.playerIndex = 0;

    const enter = step(tied, table(), { firstHits: [BLACK_I], potted: [BLACK_I] });
    expect(enter.state.players.map((p) => p.score)).toEqual([30, 30]);
    expect(enter.state.respotBlack).toBe(true);
    expect(enter.state.finished).toBe(false);
    expect(enter.state.playerIndex).toBe(1); // 默认由上一杆对手先打（确定性替代掷币）

    // 重摆黑球阶段：玩家 1 打进黑球 → 玩家 1 胜
    const win = step(enter.state, enter.balls, { firstHits: [BLACK_I], potted: [BLACK_I] });
    expect(win.state.finished).toBe(true);
    expect(win.adv.respotBlackWinner).toBe(1);
    expect(win.state.ballOn).toBe(0);
  });
});

// ---------------------------------------------------------------- 重摆指令

describe('重摆指令（只产出数据，不碰物理）', () => {
  it('犯规打进黑球 → 黑球放回黑球点（mode=spot）', () => {
    const balls = table();
    const orders = respotOrdersFor(balls, [BLACK_I]);
    expect(orders).toHaveLength(1);
    expect(orders[0].mode).toBe('spot');
    expect(orders[0].ballNumber).toBe(7);
    expect(orders[0].target).toEqual({ x: 1.42, y: TABLE_Y + R, z: 0 });
  });

  it('自己的点位被别的球占住 → 沿 x 找最近的空位（mode=search）', () => {
    const balls = table();
    // 把蓝球挪到黑球点上「占位」（另一颗球，不是黑球自己）
    balls[BLUE_I] = b(BLUE_I, 5, 1.42, 0);
    const orders = respotOrdersFor(balls, [BLACK_I]);
    expect(orders[0].mode).toBe('search');
    expect(orders[0].target).not.toBeNull();
    // 让它沿 +x（黑球端）让开：落点必须离占位球足够远
    const target = orders[0].target!;
    expect(Math.hypot(target.x - 1.42, target.z - 0)).toBeGreaterThanOrEqual(2 * R);
    expect(target.y).toBe(TABLE_Y + R);
  });

  it('advanceFrame 会把 `respots` 直接翻成落点指令（下标 → 球号 + 坐标）', () => {
    const balls = table();
    const state = createFrameState();
    const out = step(state, balls, { firstHits: [RED_A], potted: [BLUE_I] });
    expect(out.adv.state.players.map((p) => p.score)).toEqual([0, 5]); // 罚 5 分给对手
    expect(out.adv.respots.map((o) => o.ballNumber)).toEqual([5]);
    expect(out.adv.respots[0].target).toEqual({ x: 0, y: TABLE_Y + R, z: 0 });
  });
});

// ---------------------------------------------------------------- 同分重摆黑球

describe('同分重摆黑球（插件把它留给宿主：@389）', () => {
  it('黑球进袋后同分 → 进入重摆黑球：ballOn 回到黑球、白球手中球、不结束', () => {
    const state = createFrameState();
    state.players[0].score = 43;
    state.players[1].score = 50; // 玩家 0 打进黑球（+7）→ 50 : 50
    state.ballOn = 1 << 7;
    state.playerIndex = 0;

    const out = step(state, table(), { firstHits: [BLACK_I], potted: [BLACK_I] });
    expect(out.adv.respotBlack).toBe(true);
    expect(out.state.respotBlack).toBe(true);
    expect(out.state.finished).toBe(false);
    expect(out.state.winner).toBeNull();
    expect(out.state.ballOn).toBe(1 << 7);
    expect(out.state.requiresInHand).toBe(true);
    expect(out.adv.inHand).toBe(true);
    // 分数不再变化（只是把双方拉平）
    expect(out.state.players.map((p) => p.score)).toEqual([50, 50]);
    // 黑球重摆指令
    expect(out.adv.respots.map((o) => o.ballNumber)).toEqual([7]);
    expect(out.state.clearingPhase).toBe(false);
  });

  it('黑球阶段犯规后恰好同分 → 同样进入重摆黑球', () => {
    const state = createFrameState();
    state.players[0].score = 50;
    state.players[1].score = 43; // 玩家 0 犯规罚 7 → 50 : 50
    state.ballOn = 1 << 7;
    state.playerIndex = 0;

    const out = step(state, table(), { firstHits: [YELLOW_I] });
    expect(out.state.players.map((p) => p.score)).toEqual([50, 50]);
    expect(out.state.respotBlack).toBe(true);
    expect(out.state.ballOn).toBe(1 << 7);
  });

  it('重摆黑球阶段犯规 → 犯规方输', () => {
    const state = createFrameState();
    state.players[0].score = 10;
    state.players[1].score = 10;
    state.ballOn = 1 << 7;
    state.respotBlack = true;
    state.playerIndex = 0;
    state.finished = false;

    const out = step(state, table(), { firstHits: [YELLOW_I] }); // 空杆/先碰错球
    expect(out.state.finished).toBe(true);
    expect(out.adv.respotBlackWinner).toBe(1);
    expect(out.state.respotBlack).toBe(false);
    expect(out.state.winner).toBe(1);
  });

  it('比分不同则不重摆，直接判定胜负', () => {
    const state = createFrameState();
    state.players[0].score = 20;
    state.players[1].score = 10;
    state.ballOn = 1 << 7;
    state.playerIndex = 0;

    const out = step(state, table(), { firstHits: [BLACK_I], potted: [BLACK_I] });
    expect(out.state.players.map((p) => p.score)).toEqual([27, 10]);
    expect(out.state.respotBlack).toBe(false);
    expect(out.state.finished).toBe(true);
    expect(out.state.winner).toBe(0);
  });
});

// ---------------------------------------------------------------- 自由球 / 认输

describe('自由球权（`assessFreeBall`，插件 @1314 的核心）', () => {
  it('母球在手中 → 无法自动判定，返回 review', () => {
    const r = assessFreeBall(table(), RED, { inHand: true });
    expect(r.freeBall).toBe(false);
    expect(r.review).toBe(true);
    expect(r.assessment.snookered).toBeNull();
  });

  it('把目标球完全挡住 → 判定为被斯诺克（有自由球权）', () => {
    // 母球在原点，红球目标在 +x；两颗彩球挡住它的左右极限线路
    const balls: BallView[] = [
      b(0, 0, 0, 0),
      b(1, 1, 1, 0),
      b(2, 5, 0.5, 0.0525),
      b(3, 6, 0.5, -0.0525),
    ];
    const r = assessFreeBall(balls, RED, { inHand: false });
    expect(r.freeBall).toBe(true);
    expect(r.review).toBe(false);
  });

  it('犯规后 `advanceFrame` 自动把自由球权写进新状态', () => {
    const balls: BallView[] = [
      b(0, 0, 0, 0),
      b(1, 1, 1, 0),
      b(2, 5, 0.5, 0.0525),
      b(3, 6, 0.5, -0.0525),
    ];
    const state = createFrameState();
    const result = adjudicate({ ballOn: RED, balls, firstHits: [] }); // 空杆犯规
    const adv = advanceFrame(state, result, { balls });
    expect(adv.state.freeBall).toBe(true);
    expect(adv.freeBall).toBe(true);
    expect(adv.state.playerIndex).toBe(1);
  });

  it('`assessFreeBall: false` 时不自动评估（复刻插件「复位重打」的时机）', () => {
    const balls: BallView[] = [b(0, 0, 0, 0), b(1, 1, 1, 0)];
    const state = createFrameState();
    const result = adjudicate({ ballOn: RED, balls, firstHits: [] });
    const adv = advanceFrame(state, result, { balls, assessFreeBall: false });
    expect(adv.state.freeBall).toBe(false);
    expect(adv.freeBallReview).toBe(false);
  });
});

describe('认输提醒与剩余分（转出 M3-2a 的 `concessionStatus` / `remainingPoints`）', () => {
  it('两位玩家各算一份，阈值沿用插件的 20 分', () => {
    const state = createFrameState();
    state.players[0].score = 100;
    state.players[1].score = 10;
    state.ballOn = RED;
    const [p0, p1] = concessionOptions(state, table());
    expect(p0.eligible).toBe(false); // 领先方不需要认输
    expect(p1.playerIndex).toBe(1);
    expect(p1.deficit).toBe(90);
    // 剩 2 颗红球 + 27 分收官 = 2×8+27 = 43
    expect(p1.remaining).toBe(43);
    expect(p1.excess).toBe(47);
    expect(p1.eligible).toBe(true);
    expect(p1.threshold).toBe(20);
  });

  it('剩余分随阶段变化（清彩阶段只剩彩球分）', () => {
    const state = createFrameState();
    state.ballOn = COLOUR_ALL;
    const balls = table().filter((x) => x.n !== 1);
    // 彩球阶段：0 红 → 0×8 + 27 + 7 = 34
    expect(frameRemainingPoints(state, balls)).toBe(34);
  });
});

// ---------------------------------------------------------------- 状态工具

describe('状态工具', () => {
  it('`createFrameState` 默认：0:0、玩家 0 先手、目标红球、白球手中球', () => {
    const s = createFrameState();
    expect(s.players.map((p) => p.score)).toEqual([0, 0]);
    expect(s.playerIndex).toBe(0);
    expect(s.ballOn).toBe(RED);
    expect(s.requiresInHand).toBe(true);
    expect(s.finished).toBe(false);
    expect(s.respotBlack).toBe(false);
    expect(s.winner).toBeNull();
    expect(s.nRounds).toBe(0);
  });

  it('`cloneFrameState` 是深拷贝（改副本不影响原状态）', () => {
    const s = createFrameState();
    const c = cloneFrameState(s);
    c.players[0].score = 42;
    c.ballOn = 0;
    expect(s.players[0].score).toBe(0);
    expect(s.ballOn).toBe(RED);
  });

  it('一局结束后再送一杆进来 → 幂等守卫原样返回，不动比分', () => {
    const state = createFrameState();
    state.finished = true;
    state.winner = 0;
    state.ballOn = 0;
    state.players[0].score = 60;
    state.players[1].score = 20;
    const result = adjudicate({ ballOn: YELLOW, balls: table(), firstHits: [YELLOW_I] });
    const adv = advanceFrame(state, result, { balls: table() });
    expect(adv.notes).toEqual(['本局已结束，忽略本杆']);
    expect(adv.state.ballOn).toBe(0);
    expect(adv.state.finished).toBe(true);
    expect(adv.state.winner).toBe(0);
    expect(adv.state.players.map((p) => p.score)).toEqual([60, 20]);
    expect(adv.state).not.toBe(state); // 仍然返回新对象，调用方不必判空
  });
});
