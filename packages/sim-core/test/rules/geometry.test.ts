/**
 * 射线判斯诺克 / 直接可打 / 彩球推断的验收（M3-2a 任务 1）。
 *
 * 被验对象是插件的逐字移植（出处与行号见 `src/rules/geometry.ts` 文件头）：
 * `rayBlocker` @94、`isSnookered` @110、`hasDirectHit` @148、`inferColour` @203。
 *
 * ## 测试怎么摆球（把几何算清楚，不靠调参）
 *
 * 母球在原点、目标球在 `+x` 方向 `d = 0.5` 处，两球半径都是 `R = 0.02625`：
 *
 * | 量 | 值 |
 * |---|---|
 * | 两半径和 `rr` | `0.0525` |
 * | 切线半角 `halfAngle` | `asin(rr / d) = asin(0.105) = 0.10519390…` |
 * | 极限线路射程 `travel` | `sqrt(d² − rr²) = 0.49723611…` |
 * | 挡球的膨胀半径 | `rc + r_b = 2R = 0.0525` |
 *
 * 「极限线路」= 母球球心射到「母球表面恰好擦到目标球表面」的方向。
 * 挡球要挡住某条极限线路，它的球心到那条直线的**垂距**必须 ≤ `2R`。
 *
 * ## ⚠️ 一条实测出来的几何事实（免得后人以为判据坏了）
 *
 * 挡球在母球视角下的**张角**（`2·asin(2R / 挡球距离)`）必须**小于**目标球的张角
 * （`2·asin(2R / 目标距离)`），它才可能「只挡住一条极限线路」。
 * 挡球离母球太近（例如 0.25 m，张角 0.42 rad > 目标球的 0.21 rad）时，
 * 一放上去两条极限线路**一起被挡**。所以本文件的构型把挡球放在
 * `t ∈ [0.7, 0.9]`（离母球约 0.35 ~ 0.45 m）处。
 */
import { describe, expect, it } from 'vitest';
import {
  BLACK,
  BLUE,
  BROWN,
  COLOUR_ALL,
  GREEN,
  PINK,
  RADIUS,
  RED,
  TOUCH_EPS,
  YELLOW,
} from '../../src/rules/masks.js';
// ⚠️ `BallView` 等**类型**从 `ballView.js` 直接取（不要绕 `masks.js`）：
//    两个模块相互引用时 typescript-eslint 的类型服务会把 `masks.js` 侧解析成 error 类型，
//    于是 `return [球, 球]` 这类写法会被 `no-unsafe-return` 误报（`tsc` 本身没问题）。
import { adaptBall, type BallView, type PhysicsBallLike } from '../../src/rules/ballView.js';
import {
  hasDirectHit,
  inferColour,
  isSnookered,
  rayBlocker,
  type SnookerOptions,
} from '../../src/rules/geometry.js';

const R = RADIUS;

/** 目标球与母球的距离（本文件所有构型都用它） */
const DISTANCE = 0.5;

const HALF_ANGLE = Math.asin((2 * R) / DISTANCE);
const TRAVEL = Math.sqrt(DISTANCE * DISTANCE - (2 * R) * (2 * R));

/** 手写一颗球（不依赖物理世界） */
function ball(i: number, n: number, x: number, z: number, y = 0.90625, r = R): BallView {
  return { i, n, x, y, z, r, active: true };
}

/** 母球（球号 0） */
function cue(x = 0, z = 0, y = 0.90625): BallView {
  return ball(0, 0, x, z, y);
}

/** 目标球在 +x 方向 d 处（默认红球） */
function targetAhead(d = DISTANCE, n = 1, i = 1): BallView {
  return ball(i, n, d, 0);
}

/**
 * 造一颗挡球：摆在**左（`sign=+1`）/ 右（`sign=-1`）极限射线**上离母球 `t · travel` 处，
 * 再沿法线偏移 `off`（正负都朝「远离另一条射线」的一侧）。
 *
 * 实测构型（`halfAngle = 0.1051939…`、`travel = 0.4972361…`）：
 *
 * | 参数 | 位置 | 结果 |
 * |---|---|---|
 * | `t=0.9, off=0.02` | `(0.4429, ±0.0669)` | 只挡**同侧**极限线路（另一条与中央线路都让开） |
 * | `t=0.9, off=0.06` | `(0.4387, ±0.1067)` | 两条都不挡（完全让开） |
 * | `t=0.7, off=0` | `(0.3461, ±0.0365)` | 单颗挡同侧；**两颗对称**时中央线路也被挡死 |
 */
function blockerOnEdge(
  sign: 1 | -1,
  options: { t?: number; off?: number; i?: number; n?: number } = {},
): BallView {
  const { t = 0.9, off = 0.02, i = 2, n = 7 } = options;
  const a = t * TRAVEL;
  const ux = Math.cos(HALF_ANGLE);
  const uz = Math.sin(HALF_ANGLE) * sign;
  const nx = -Math.sin(HALF_ANGLE);
  const nz = Math.cos(HALF_ANGLE) * sign;
  return ball(i, n, ux * a + nx * off * sign, uz * a + nz * off * sign);
}

/** 对称的两颗挡球（一上一下，`t=0.7`）：可行方向被全部挡死 → `hasDirectHit = false` */
function blockerPair(): BallView[] {
  return [blockerOnEdge(1, { t: 0.7, off: 0, i: 2 }), blockerOnEdge(-1, { t: 0.7, off: 0, i: 3 })];
}

describe('rayBlocker（插件 @94）', () => {
  it('正对挡球 → 挡住；完全让开 → 不挡', () => {
    const cuePoint = { x: 0, z: 0 };
    const straight = { x: 1, z: 0 };
    const onAxis = ball(2, 7, 0.2, 0);
    const offAxis = ball(3, 7, 0.2, 0.2);
    expect(rayBlocker(cuePoint, straight, 1, onAxis, R, 1e-8)).toBe(true);
    expect(rayBlocker(cuePoint, straight, 1, offAxis, R, 1e-8)).toBe(false);
  });

  it('挡球在射线起点之后 → 不挡（`projection + rr < 0`）', () => {
    const behind = ball(2, 7, -0.2, 0);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, behind, R, 1e-8)).toBe(false);
  });

  it('射程不够（目标在挡球前面）→ 不挡（`enter < length - eps`）', () => {
    const far = ball(2, 7, 0.5, 0);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.1, far, R, 1e-8)).toBe(false);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 1.0, far, R, 1e-8)).toBe(true);
  });

  it('垂距恰好等于膨胀半径 → 判「不挡」（插件用 `perpendicular2 >= rr² − eps`）', () => {
    // 膨胀半径 = 2R = 0.0525，球心放在正上方恰好 2R 处
    const grazing = ball(2, 7, 0.2, 2 * R);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, grazing, R, 1e-8)).toBe(false);
  });
});

describe('无遮挡：能直接打到 → hasDirectHit=true、isSnookered=false', () => {
  const balls = [cue(), targetAhead()];

  it('hasDirectHit', () => {
    const result = hasDirectHit(balls, RED);
    expect(result.hasDirectHit).toBe(true);
    expect(result.indeterminate).toBe(false);
    expect(result.target).toBe(1);
    expect(result.direction).not.toBeNull();
    expect(result.direction!.z).toBeCloseTo(0, 9);
    expect(result.direction!.x).toBeCloseTo(1, 9);
    expect(result.reason).toBe('Direct first contact with a ball on is available.');
  });

  it('isSnookered', () => {
    const result = isSnookered(balls, RED);
    expect(result.snookered).toBe(false);
    expect(result.indeterminate).toBe(false);
    expect(result.clearTargets).toEqual([1]);
    expect(result.effectiveSnookeringBalls).toEqual([]);
    // 无挡球时左右两条极限线路都不被挡
    expect(result.details[0].leftBlockedBy).toEqual([]);
    expect(result.details[0].rightBlockedBy).toEqual([]);
  });

  it('目标球缺失（掩码里没有任何活跃球）→ 无法判定', () => {
    const noReds = [cue(), ball(1, 7, DISTANCE, 0)];
    const result = isSnookered(noReds, RED);
    expect(result.snookered).toBeNull();
    expect(result.indeterminate).toBe(true);
    expect(result.reason).toBe('Cue position or ball on unavailable.');
    expect(hasDirectHit(noReds, RED).reason).toBe('Ball on unavailable.');
  });
});

describe('一颗挡球挡在中央：两条极限线路都被挡 → 判斯诺克，并能报出是哪颗球', () => {
  // 挡球正对母球与目标球连线（球心距 0.2）：它对两条极限射线的垂距都远小于膨胀半径
  const blocker = ball(2, 7, 0.2, 0);
  const balls = [cue(), targetAhead(), blocker];

  it('isSnookered=true、clearTargets 为空、挡球下标被报出', () => {
    const result = isSnookered(balls, RED);
    const detail = result.details[0];
    expect({
      snookered: result.snookered,
      clearTargets: result.clearTargets,
      left: detail.leftBlockedBy,
      right: detail.rightBlockedBy,
      effective: detail.effective,
      effectiveSnookeringBalls: result.effectiveSnookeringBalls,
    }).toEqual({
      snookered: true,
      clearTargets: [],
      left: [2],
      right: [2],
      effective: [2],
      effectiveSnookeringBalls: [2],
    });
  });

  it('hasDirectHit=false：每条直线都先碰到挡球', () => {
    const result = hasDirectHit(balls, RED);
    expect(result.hasDirectHit).toBe(false);
    expect(result.target).toBeNull();
    expect(result.reason).toBe('Every straight ray to a ball on first meets a ball not on.');
  });

  it('挡球让开（横向偏 0.2 m）→ 不再挡任何线路，恢复可打', () => {
    const far = ball(2, 7, 0.2, 0.2);
    const result = isSnookered([cue(), targetAhead(), far], RED);
    expect(result.snookered).toBe(false);
    expect(result.clearTargets).toEqual([1]);
    expect(hasDirectHit([cue(), targetAhead(), far], RED).hasDirectHit).toBe(true);
  });
});

describe('两颗挡球（上下各一）→ 判斯诺克，并能报出有效挡球', () => {
  const balls = [cue(), targetAhead(), ...blockerPair()];

  it('isSnookered=true、clearTargets 为空、左线路被 2 挡、右线路被 3 挡', () => {
    const result = isSnookered(balls, RED);
    expect(result.snookered).toBe(true);
    expect(result.clearTargets).toEqual([]);
    expect([...result.effectiveSnookeringBalls].sort()).toEqual([2, 3]);
    const detail = result.details[0];
    expect(detail.leftBlockedBy).toEqual([2]);
    expect(detail.rightBlockedBy).toEqual([3]);
    expect(detail.clear).toBe(false);
  });

  it('hasDirectHit：每条直线都先碰到非目标球 → false', () => {
    const result = hasDirectHit(balls, RED);
    expect(result.hasDirectHit).toBe(false);
    expect(result.indeterminate).toBe(false);
    expect(result.target).toBeNull();
    expect(result.reason).toBe('Every straight ray to a ball on first meets a ball not on.');
  });

  it('一近一远的两颗挡球 → 有效挡球只留最近的那颗（插件的「取最近」逻辑）', () => {
    const near = blockerOnEdge(1, { i: 2, n: 7, t: 0.4, off: 0 });
    const far = blockerOnEdge(-1, { i: 3, n: 7, t: 0.8, off: 0 });
    const result = isSnookered([cue(), targetAhead(), near, far], RED);
    expect(result.snookered).toBe(true);
    expect(result.effectiveSnookeringBalls).toEqual([2]);
  });

  it('两颗挡球各挡一条时，各自只报自己那颗', () => {
    const result = isSnookered(balls, RED);
    expect(result.details).toHaveLength(1);
    expect(result.details[0].leftBlockedBy).not.toContain(3);
    expect(result.details[0].rightBlockedBy).not.toContain(2);
  });
});

describe('贴库 / 库边附近的边界情形', () => {
  it('母球贴着目标球（球心距 ≤ 两半径和 + 容差 1e-8）→ 那颗球 indeterminate，整体无法判定', () => {
    const touching = [cue(), ball(1, 1, 2 * R + 1e-9, 0)];
    const result = isSnookered(touching, RED);
    expect(result.snookered).toBeNull();
    expect(result.indeterminate).toBe(true);
    expect(result.details[0].indeterminate).toBe(true);
  });

  it('球心距刚好超过贴球容差（两半径和 + 1e-6）→ 正常判定，不 indeterminate', () => {
    const result = isSnookered([cue(), ball(1, 1, 2 * R + 1e-6, 0)], RED);
    expect(result.indeterminate).toBe(false);
    expect(result.snookered).toBe(false);
  });

  it('母球与某颗球重叠 → hasDirectHit 无法判定（要贴球规则）', () => {
    const overlapping = [cue(), ball(1, 1, R, 0)];
    const result = hasDirectHit(overlapping, RED);
    expect(result.hasDirectHit).toBeNull();
    expect(result.indeterminate).toBe(true);
    expect(result.reason).toBe(
      'Cue is touching or overlapping an object; touching-ball ruling required.',
    );
  });

  it('挡球恰好擦过射线（垂距 = 膨胀半径 − 1 mm）→ 判挡住；再让开 2 mm → 判不挡', () => {
    const onEdge = ball(2, 7, 0.2, 2 * R - 1e-3);
    const clear = ball(3, 7, 0.2, 2 * R + 2e-3);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, onEdge, R, 1e-8)).toBe(true);
    expect(rayBlocker({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, clear, R, 1e-8)).toBe(false);
  });

  it('挡球贴库（z 很大）但不在线路上 → 不影响判定', () => {
    // 台面半宽 0.8971，挡球贴在北库上
    const cushionBall = ball(2, 7, 0.25, 0.8971 - R);
    const result = isSnookered([cue(), targetAhead(), cushionBall], RED);
    expect(result.snookered).toBe(false);
    expect(result.details[0].leftBlockedBy).toEqual([]);
    expect(result.details[0].rightBlockedBy).toEqual([]);
  });

  it('母球在手中 → 两个函数都返回「无法判定」，绝不当成「是斯诺克」', () => {
    const balls = [cue(), targetAhead()];
    for (const options of [{ inHand: true }, { inHand: true, radius: R }] as SnookerOptions[]) {
      const snooker = isSnookered(balls, RED, undefined, options);
      expect(snooker.snookered).toBeNull();
      expect(snooker.indeterminate).toBe(true);
      expect(snooker.reason).toBe('All legal cue positions in the D must be considered.');
      expect(hasDirectHit(balls, RED, undefined, options).hasDirectHit).toBeNull();
    }
  });

  it('彩球阶段（掩码 252）用某一颗彩球当目标 → 其他彩球不算挡球', () => {
    // 粉球在 0.5 处；黑球在 (1.2, 0.5) → 对粉球的线路完全让开
    const balls = [cue(), ball(1, 6, DISTANCE, 0), ball(2, 7, 1.2, 0.5)];
    const result = isSnookered(balls, COLOUR_ALL);
    expect(result.details).toHaveLength(2);
    for (const detail of result.details) {
      expect(detail.leftBlockedBy).toEqual([]);
      expect(detail.rightBlockedBy).toEqual([]);
      expect(detail.clear).toBe(true);
    }
    expect(result.snookered).toBe(false);
  });

  it('彩球阶段：红球挡在彩球线路上 → 红球是挡球，判斯诺克', () => {
    const balls = [cue(), ball(1, 6, DISTANCE, 0), ball(2, 1, 0.25, 0)];
    const result = isSnookered(balls, COLOUR_ALL);
    const detail = result.details[0];
    expect(detail.target).toBe(1);
    expect(detail.leftBlockedBy).toEqual([2]);
    expect(detail.rightBlockedBy).toEqual([2]);
    expect(result.snookered).toBe(true);
    expect(result.effectiveSnookeringBalls).toEqual([2]);
  });
});

describe('inferColour（插件 @203）：从方向推断被瞄的彩球', () => {
  it('正对黑球 → colour=7', () => {
    const balls = [cue(), ball(1, 7, DISTANCE, 0)];
    const result = inferColour(balls, { x: 1, z: 0 });
    expect(result).toEqual({ colour: 7, ballIndex: 1, reason: 'direct' });
  });

  it('每个彩球球号都能被推断出来（2..7）', () => {
    const cases: [number, number][] = [
      [YELLOW, 2],
      [GREEN, 3],
      [BROWN, 4],
      [BLUE, 5],
      [PINK, 6],
      [BLACK, 7],
    ];
    for (const [, number] of cases) {
      const balls = [cue(), ball(1, number, DISTANCE, 0)];
      const result = inferColour(balls, { x: 1, z: 0 });
      expect(result.colour, `球号 ${number}`).toBe(number);
      expect(result.reason).toBe('direct');
    }
  });

  it('瞄准 -z 方向（角袋方向）→ 推断出该方向的彩球', () => {
    const balls = [cue(), ball(1, 5, 0, -0.6), ball(2, 6, 0.6, 0)];
    const result = inferColour(balls, { x: 0, z: -1 });
    expect(result.colour).toBe(5);
    expect(result.ballIndex).toBe(1);
  });

  it('方向无效（零向量 / 非有限）→ invalid-aim', () => {
    const balls = [cue(), ball(1, 7, DISTANCE, 0)];
    expect(inferColour(balls, { x: 0, z: 0 }).reason).toBe('invalid-aim');
    expect(inferColour(balls, { x: Number.NaN, z: 0 }).reason).toBe('invalid-aim');
  });

  it('线路上更近的是红球 → blocked-by-red（不能把红球当彩球）', () => {
    const balls = [cue(), ball(1, 1, 0.25, 0), ball(2, 7, 0.6, 0)];
    const result = inferColour(balls, { x: 1, z: 0 });
    expect(result.colour).toBeNull();
    expect(result.reason).toBe('blocked-by-red');
  });

  it('方向没打到任何球 → no-direct-target', () => {
    const balls = [cue(), ball(1, 7, DISTANCE, 0.4)];
    const result = inferColour(balls, { x: 1, z: 0 });
    expect(result.reason).toBe('no-direct-target');
  });

  it('与母球相贴 → touching（要求明确声明，不能自动推断）', () => {
    // 粉球球心距 = 两半径和 + 1e-9（`inferColour` 的贴球容差是 1e-8）
    const balls = [cue(), ball(1, 6, 2 * R + 1e-9, 0)];
    expect(inferColour(balls, { x: 1, z: 0 }).reason).toBe('touching');
  });

  it('与射线恰好相切（判别式 ≈ 1e-13）→ ambiguous', () => {
    const rr = 2 * R;
    const tangentZ = Math.sqrt(rr * rr - 1e-13);
    const grazing = ball(1, 6, DISTANCE, -tangentZ);
    const result = inferColour([cue(), grazing], { x: 1, z: 0 });
    expect(result.reason).toBe('ambiguous');
    expect(result.colour).toBeNull();
  });

  it('两颗彩球被同一射线同时打到（进点并列）→ ambiguous（不能替玩家指定）', () => {
    // 两颗彩球的进点公式完全相同（投影相同、横向偏移的绝对值相同）→ 时间差恰好为 0，
    // 但要避开「其中一颗贴着母球」（那是 touching）与「完全擦不到」（那是 no-direct-target）
    const z = 0.04;
    const pink = ball(1, 6, DISTANCE, z);
    const black = ball(2, 7, DISTANCE, -z);
    const result = inferColour([cue(), pink, black], { x: 1, z: 0 });
    expect(result.reason).toBe('ambiguous');
    expect(result.colour).toBeNull();
    expect(result.ballIndex).toBeNull();
  });
});

describe('适配器：物理球 → 规则球视图', () => {
  it('adaptBall 取下标、球号、位置、半径、活跃标志', () => {
    const physicsBall: PhysicsBallLike = {
      number: 6,
      radius: R,
      active: true,
      position: { x: 0.86, y: 0.90625, z: 0 },
    };
    const view = adaptBall(physicsBall, 20);
    expect(view).toEqual({ i: 20, n: 6, x: 0.86, y: 0.90625, z: 0, r: R, active: true });
  });

  it('规则层不依赖物理内核：手写对象也能直接喂给 isSnookered', () => {
    const balls: BallView[] = [
      { i: 0, n: 0, x: 0, y: 0.90625, z: 0, r: R, active: true },
      { i: 1, n: 1, x: DISTANCE, y: 0.90625, z: 0, r: R, active: true },
    ];
    expect(isSnookered(balls, RED).snookered).toBe(false);
  });

  it('半径缺省（r = 0）时回落到插件常量 RADIUS', () => {
    const zeroR: BallView = { i: 1, n: 1, x: DISTANCE, y: 0.90625, z: 0, r: 0, active: true };
    const balls = [cue(), zeroR];
    expect(hasDirectHit(balls, RED).hasDirectHit).toBe(true);
  });
});

describe('插件常量在本工程里没有被悄悄改掉', () => {
  it('RADIUS / TOUCH_EPS 与插件原文一致', () => {
    expect(RADIUS).toBe(0.02625);
    expect(TOUCH_EPS).toBe(1e-5);
  });
});
