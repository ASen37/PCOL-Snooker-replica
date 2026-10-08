/**
 * 非法跳球判定的验收（M3-2b 任务 1）。
 *
 * 被验对象是插件的逐字移植（出处与行号见 `src/rules/jump.ts` 文件头）：
 * `lerp` @226、`sampleBall` @227、`ballAt` @228、`sweptOver` @239、
 * `evaluateJump` @271。
 *
 * 这里的轨迹是**手写**的（不跑物理）：`evaluateJump` 是纯函数，
 * 输入是「采样行 + 击球前球位 + 接触事件」，手写才能真正钉住每一条判据
 * ——尤其是 WPBSA play 20 的**三条例外**，它们在真实物理里极难稳定复现。
 * 真实物理产出的轨迹形状由 `test/physics/shotLog.test.ts` 的
 * 「腾空轨迹」一节验收（那里证明 `airborneTrace` 的行确实是这个形状）。
 *
 * ## 坐标系提醒
 *
 * `y` 是**球心高度**：静置在台面上的球是 `台面高度 + 半径`（这个常量下面叫
 * `GROUND`），白球腾空时 `y > GROUND + eps`。
 * `eps = Math.max(1e-6, radius*0.002) ≈ 5.25e-5`（插件第 274 行）。
 */
import { describe, expect, it } from 'vitest';
import { PLAY_AREA } from '../../src/data/playArea.js';
import { ballNumbersToIndices } from '../../src/rules/adjudicate.js';
import { RADIUS, type BallView } from '../../src/rules/ballView.js';
import {
  annotateContactLegality,
  ballAt,
  evaluateJump,
  lerp,
  sampleBall,
  sweptOver,
  type JumpTraceBall,
  type JumpTraceRow,
} from '../../src/rules/jump.js';

const R = RADIUS;
/** 静置球球心高度 = 台面 + 半径 */
const GROUND = PLAY_AREA.position.y + R;
/** 插件第 274 行的腾空容差 */
const EPS = Math.max(1e-6, R * 0.002);

/** 手写一颗球视图 */
function view(i: number, n: number, x: number, z: number, y = GROUND): BallView {
  return { i, n, x, y, z, r: R, active: true };
}

/** 手写一行轨迹里的某颗球 */
function sample(i: number, x: number, y: number, z: number, active = true): JumpTraceBall {
  return { i, x, y, z, active };
}

/** 手写一行轨迹（`x/y/z` 是白球球心，`balls` 是该时刻全球快照） */
function row(
  t: number,
  x: number,
  y: number,
  z: number,
  balls: readonly JumpTraceBall[],
): JumpTraceRow {
  return { t, x, y, z, balls };
}

// ---------------------------------------------------------------- lerp / sampleBall

describe('lerp / sampleBall / ballAt（轨迹采样工具）', () => {
  it('lerp 是逐分量线性插值（插件 @226）', () => {
    expect(lerp({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }, 0.5)).toEqual({ x: 1, y: 2, z: 3 });
    expect(lerp({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }, 0)).toEqual({ x: 0, y: 0, z: 0 });
    expect(lerp({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }, 1)).toEqual({ x: 2, y: 4, z: 6 });
  });

  it('sampleBall：带 balls 时按下标找；找不到退回「击球前位置 + active:false」（插件 @227）', () => {
    const b = view(3, 1, 1.5, 0.5);
    const withBalls: JumpTraceRow = row(0, 0, GROUND, 0, [sample(3, 2, GROUND, 0.25)]);
    expect(sampleBall(withBalls, b)).toEqual({ x: 2, y: GROUND, z: 0.25, active: true });

    // 该行没有这颗球 → 用「击球前的位置」但标成非活跃（这是插件对「无记录」的表达）
    const missing: JumpTraceRow = row(0, 0, GROUND, 0, [sample(9, 2, GROUND, 0.25)]);
    expect(sampleBall(missing, b)).toEqual({ x: 1.5, y: GROUND, z: 0.5, active: false });

    // 不带 balls → 直接用它自己（「只有白球轨迹」的退化口径）
    const bare: JumpTraceRow = { t: 0, x: 0, y: GROUND, z: 0 };
    expect(sampleBall(bare, b)).toEqual({ x: 1.5, y: GROUND, z: 0.5, active: true });
  });

  it('ballAt：在相邻两行之间插值；时刻相同不除零（插件 @228 的 `|| 1`）', () => {
    const b = view(3, 1, 0, 0);
    const trace = [
      row(0, 0, GROUND, 0, [sample(3, 0, GROUND, 0)]),
      row(1, 1, GROUND + 0.1, 0, [sample(3, 2, GROUND + 0.1, 0)]),
    ];
    expect(ballAt(trace, b, 0.5)).toEqual({ x: 1, y: GROUND + 0.05, z: 0 });
    // 超出末行 → 直接给末行（不插值）
    expect(ballAt(trace, b, 9)).toEqual({ x: 2, y: GROUND + 0.1, z: 0 });

    // 两行时刻相同时 `(next.t - a.t || 1)` 让 u = 0 → 取前一行，不产生 NaN
    const same = [
      row(5, 0, GROUND, 0, [sample(3, 0, GROUND, 0)]),
      row(5, 1, GROUND, 0, [sample(3, 2, GROUND, 0)]),
    ];
    expect(ballAt(same, b, 5)).toEqual({ x: 0, y: GROUND, z: 0 });
  });
});

// ---------------------------------------------------------------- sweptOver

describe('sweptOver（是否从上方掠过，插件 @239）', () => {
  const object = 0.3;
  const rr = 2 * R;

  it('白球贴地滚过同一高度 → 不算「掠过」（这是正常击球）', () => {
    const a = { x: 0, y: GROUND, z: 0 };
    const b = { x: 0.6, y: GROUND, z: 0 };
    const oa = { x: object, y: GROUND, z: 0 };
    // 相对高度恒为 0 → `q.y > eps` 永不成立
    expect(sweptOver(a, b, oa, oa, rr, EPS)).toBeNull();
  });

  it('白球明显高于对方表面且水平投影落在圆盘内 → 判「掠过」，并给出参数 u', () => {
    const y = GROUND + 0.05;
    const a = { x: 0, y, z: 0 };
    const b = { x: 0.6, y, z: 0 };
    const oa = { x: object, y: GROUND, z: 0 };
    const hit = sweptOver(a, b, oa, oa, rr, EPS);
    expect(hit).not.toBeNull();
    expect(hit!.u).toBeGreaterThan(0);
    expect(hit!.u).toBeLessThan(1);
    // 命中点就在对方球的正上方附近（水平距离远小于两半径和）
    expect(Math.abs(hit!.position.x - object)).toBeLessThan(rr);
    expect(hit!.position.y).toBeCloseTo(y, 12);
  });

  it('水平方向完全错开 → 不算掠过（那是普通的擦身而过）', () => {
    const y = GROUND + 0.05;
    const a = { x: 0, y, z: 0.5 };
    const b = { x: 0.6, y, z: 0.5 };
    const oa = { x: object, y: GROUND, z: 0 };
    expect(sweptOver(a, b, oa, oa, rr, EPS)).toBeNull();
  });
});

// ---------------------------------------------------------------- evaluateJump

/** 常见局面：母球在原点 + 一颗红球（球号 1）在给定位置 */
function scene(objectX: number, objectZ = 0): { balls: BallView[]; objectIndex: number } {
  const balls = [view(0, 0, 0, 0), view(1, 1, objectX, objectZ)];
  return { balls, objectIndex: 1 };
}

describe('evaluateJump：正常低杆不判跳球', () => {
  it('全程贴地的轨迹 → foul=false（抬杆/打旋转球本身不是犯规）', () => {
    const { balls } = scene(0.3);
    // 白球从 x=0 滚到 x=0.6，全程球心贴着台面
    const trace = [
      row(0, 0, GROUND, 0, [sample(0, 0, GROUND, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.1, 0.3, GROUND, 0, [sample(0, 0.3, GROUND, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.2, 0.6, GROUND, 0, [sample(0, 0.6, GROUND, 0), sample(1, 0.3, GROUND, 0)]),
    ];
    const result = evaluateJump(trace, balls, []);
    expect(result.foul).toBe(false);
    expect(result.offendingBalls).toEqual([]);
    expect(result.indeterminate).toBe(false);
    expect(result.reason).toBe('No illegal jump found.');
  });

  it('轨迹不足两行 → 判不了，显式 indeterminate（插件 @272）', () => {
    const { balls } = scene(0.3);
    const result = evaluateJump([row(0, 0, GROUND, 0, [])], balls, []);
    expect(result.foul).toBe(false);
    expect(result.indeterminate).toBe(true);
    expect(result.reason).toBe('Insufficient trajectory.');
  });
});

describe('evaluateJump：白球从另一颗球上方掠过 → 判非法跳球', () => {
  it('越过红球上方且没有任何例外 → foul=true', () => {
    const { balls, objectIndex } = scene(0.3);
    const y = GROUND + 0.05;
    const trace = [
      row(0, 0, y, 0, [sample(0, 0, y, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.1, 0.6, y, 0, [sample(0, 0.6, y, 0), sample(1, 0.3, GROUND, 0)]),
    ];
    const result = evaluateJump(trace, balls, []);
    expect(result.foul).toBe(true);
    expect(result.offendingBalls).toEqual([objectIndex]);
    expect(result.details[0].reason).toBe(
      'Cue passed above an object ball without a recorded exception.',
    );
    expect(result.reason).toBe('Illegal jump over an object ball.');
  });
});

describe('evaluateJump：WPBSA play 20 的三条例外（每一种各一例）', () => {
  /** 「白球腾空掠过 x=0.3 处的红球」的标准轨迹（两行） */
  function overTrace(): JumpTraceRow[] {
    const y = GROUND + 0.05;
    return [
      row(0, 0, y, 0, [sample(0, 0, y, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.1, 0.6, y, 0, [sample(0, 0.6, y, 0), sample(1, 0.3, GROUND, 0)]),
    ];
  }

  /**
   * 同上，但**带上落地行**（三行）：起跳前地面 → 腾空掠过 x=0.3 的红球 → 落在**远侧** x=0.7。
   *
   * 三行是必需的：两行时 `land === trace.length`，插件会判成
   * 「landing not yet recorded」的 `indeterminate`（@311），落不到犯规分支。
   */
  function overTraceWithLanding(): JumpTraceRow[] {
    const y = GROUND + 0.05;
    return [
      row(0, 0, GROUND, 0, [sample(0, 0, GROUND, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.1, 0.3, y, 0, [sample(0, 0.3, y, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.2, 0.7, GROUND, 0, [sample(0, 0.7, GROUND, 0), sample(1, 0.3, GROUND, 0)]),
    ];
  }

  it('例外 20(a)：白球先碰到**另一颗**（且击球时不相贴的）球 → 不算犯规', () => {
    const { balls } = scene(0.3);
    // 再加一颗球（下标 2，蓝球），白球先碰到它
    const withOther: BallView[] = [...balls, view(2, 5, -0.2, 0.3)];
    // 掠过发生在 t ≈ 0.05，接触事件放在它之前
    const result = evaluateJump(overTrace(), withOther, [{ t: 0.01, ballIndex: 2 }]);
    expect(result.foul).toBe(false);
    expect(result.details[0].exception).toBe('20(a): first hit another non-touching object ball.');
  });

  it('例外 20(c)：先碰到过这颗球，之后又吃到库边，再返回 → 不算犯规', () => {
    const { balls, objectIndex } = scene(0.3);
    const result = evaluateJump(overTraceWithLanding(), balls, [
      { t: 0.05, ballIndex: objectIndex }, // 先碰到它（prior）
      { t: 0.07, kind: 'cushion' }, //          中间吃到库边
    ]);
    expect(result.foul).toBe(false);
    expect(result.details[0].exception).toBe('20(c): returned after object/cushion contact.');
  });

  it('例外 20(c) 的 `legal: false` 会**关掉**这条例外（先碰错球不算数）', () => {
    const { balls, objectIndex } = scene(0.3);
    const result = evaluateJump(overTraceWithLanding(), balls, [
      { t: 0.05, ballIndex: objectIndex, legal: false },
      { t: 0.07, kind: 'cushion' },
    ]);
    // 20(c) 被关掉后落到「落点在远侧」的犯规分支（不是 indeterminate）
    expect(result.foul).toBe(true);
    expect(result.indeterminate).toBe(false);
    expect(result.offendingBalls).toEqual([objectIndex]);
  });

  it('例外 20(b)：腾空中碰到了这颗球，但落在它当前位置的**近侧** → 不算犯规', () => {
    const { balls, objectIndex } = scene(0.4);
    const y0 = GROUND;
    const y1 = GROUND + 0.05;
    // 三行：起跳前（地面）→ 腾空 → 落回地面；落地点 x 与红球当前位置 x 相同
    const trace = [
      row(0, 0, y0, 0, [sample(0, 0, y0, 0), sample(1, 0.4, GROUND, 0)]),
      row(0.1, 0.3, y1, 0, [sample(0, 0.3, y1, 0), sample(1, 0.4, GROUND, 0)]),
      row(0.2, 0.4, y0, 0, [sample(0, 0.4, y0, 0), sample(1, 0.4, GROUND, 0)]),
    ];
    const result = evaluateJump(trace, balls, [{ t: 0.12, ballIndex: objectIndex }]);
    expect(result.foul).toBe(false);
    expect(result.details[0].exception).toBe(
      '20(b): hit airborne, landed on near side of the ball current position.',
    );
  });
});

describe('evaluateJump：边界情形给 indeterminate 而不是自动判罚（插件 @269 注释）', () => {
  it('腾空中碰到球、但落地行没有球位快照 → indeterminate', () => {
    const { balls, objectIndex } = scene(0.4);
    const trace: JumpTraceRow[] = [
      row(0, 0, GROUND, 0, [sample(0, 0, GROUND, 0), sample(1, 0.4, GROUND, 0)]),
      row(0.1, 0.3, GROUND + 0.05, 0, [
        sample(0, 0.3, GROUND + 0.05, 0),
        sample(1, 0.4, GROUND, 0),
      ]),
      // ⚠️ 这一行故意不带 balls —— 对应插件 `if(!trace[land].balls)`
      { t: 0.2, x: 0.4, y: GROUND, z: 0 },
    ];
    const result = evaluateJump(trace, balls, [{ t: 0.12, ballIndex: objectIndex }]);
    expect(result.foul).toBe(false);
    expect(result.indeterminate).toBe(true);
    expect(result.details[0].reason).toBe(
      'Contacted ball current position at landing is unavailable.',
    );
    expect(result.reason).toBe('Some airborne contact needs review.');
  });

  it('落地行还不存在于轨迹里（着陆未记录）→ indeterminate', () => {
    const { balls, objectIndex } = scene(0.3);
    const y = GROUND + 0.05;
    const trace = [
      row(0, 0, y, 0, [sample(0, 0, y, 0), sample(1, 0.3, GROUND, 0)]),
      row(0.1, 0.6, y, 0, [sample(0, 0.6, y, 0), sample(1, 0.3, GROUND, 0)]),
    ];
    const result = evaluateJump(trace, balls, [{ t: 0.05, ballIndex: objectIndex }]);
    expect(result.foul).toBe(false);
    expect(result.indeterminate).toBe(true);
    expect(result.details[0].reason).toBe('Contacted ball; landing not yet recorded.');
  });

  it('掠过的球在击球时就与白球相贴 → 不适用「跳球」那套判据（touching 例外）', () => {
    // 母球与红球相贴（球心距 = 2R），白球从它上方过去
    const balls = [view(0, 0, 0, 0), view(1, 1, 2 * R, 0)];
    const y = GROUND + 0.05;
    const trace = [
      row(0, 0, y, 0, [sample(0, 0, y, 0), sample(1, 2 * R, GROUND, 0)]),
      row(0.1, 0.3, y, 0, [sample(0, 0.3, y, 0), sample(1, 2 * R, GROUND, 0)]),
    ];
    const result = evaluateJump(trace, balls, [{ t: 0.02, ballIndex: 1 }]);
    // 相贴球不算「另一个 object」，因此 20(a) 不成立；但 `hitDuringFlight` 也被
    // `!touching.has(object.i)` 挡掉 → 直接落到「无例外 → 犯规」这一支
    expect(result.foul).toBe(true);
  });
});

// ---------------------------------------------------------------- 接触事件合法性

describe('annotateContactLegality（插件 @1280–1284 的宿主逻辑）', () => {
  const balls = [view(0, 0, 0, 0), view(1, 1, 0.3, 0), view(2, 7, 0.6, 0)];

  it('目标球是红球时：先碰红球合法，随后碰到黑球起就不合法', () => {
    const events = [
      { t: 0.01, ballIndex: 1 },
      { t: 0.02, ballIndex: 2 },
      { t: 0.03, kind: 'cushion' as const },
    ];
    const out = annotateContactLegality(events, balls, { ballOn: 1 << 1, deemedHit: false });
    expect(out.map((e) => e.legal)).toEqual([true, false, undefined]);
  });

  it('贴球打离（deemedHit）时所有球-球接触都算合法；库边事件不写 legal', () => {
    const events = [
      { t: 0.01, ballIndex: 2 },
      { t: 0.02, kind: 'cushion' as const },
    ];
    const out = annotateContactLegality(events, balls, { ballOn: 1 << 1, deemedHit: true });
    expect(out[0].legal).toBe(true);
    expect(out[1].legal).toBeUndefined();
  });

  it('不修改入参（返回新数组与新对象）', () => {
    const events = [{ t: 0.01, ballIndex: 2 }];
    const out = annotateContactLegality(events, balls, { ballOn: 1 << 1, deemedHit: false });
    expect(events[0]).not.toBe(out[0]);
    expect('legal' in events[0]).toBe(false);
  });

  it('自由球提名球算合法目标（插件 `obj.index===before.freeBallNominee`）', () => {
    const out = annotateContactLegality([{ t: 0.01, ballIndex: 2 }], balls, {
      ballOn: 1 << 1,
      freeBallNominee: 2,
      deemedHit: false,
    });
    expect(out[0].legal).toBe(true);
  });
});

// ---------------------------------------------------------------- 球号 → 下标

describe('ballNumbersToIndices（便捷封装的映射工具）', () => {
  it('按顺序取第一个还没用过的同号球（15 颗红球各自分明）', () => {
    const balls = [view(0, 0, 0, 0), view(1, 1, 0.3, 0), view(2, 1, 0.4, 0), view(3, 7, 0.6, 0)];
    expect(ballNumbersToIndices([1, 1, 7], balls)).toEqual([1, 2, 3]);
  });

  it('找不到的球号直接丢弃（容错，不抛错）', () => {
    const balls = [view(0, 0, 0, 0)];
    expect(ballNumbersToIndices([5], balls)).toEqual([]);
  });
});
