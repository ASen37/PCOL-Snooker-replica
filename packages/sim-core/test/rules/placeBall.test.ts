/**
 * 手中球摆位**纯逻辑**的验收（T7）。
 *
 * ## 为什么这份测试在 `sim-core` 里（而 `client/test/placeBall.test.ts` 还在）
 *
 * T7 把整套逻辑从 `client/src/view/placeBall.ts` 搬到了 `src/rules/placeBall.ts`，
 * 服务的对象从「客户端预览」变成「客户端预览 **和** 服务端 `PLACE_BALL` 校验」。
 * 所以几何/合法性这部分**必须由搬入方自己测**——服务端跑的那份代码就在这个包里，
 * 只靠客户端测试覆盖等于「用消费者的测试给生产者背书」。
 *
 * 客户端那份测试**故意保留不动**：它是「re-export 之后导出面没变、行为没变」的
 * 回归证据（`client/src/view/placeBall.ts` 现在只有一行 `export … from '@pcol/sim-core'`）。
 *
 * ## 断言值怎么来的（全部可复核）
 *
 * - 原版 config `{tigerClubSno:{dArea:{cx:-1.04,cz:0,sx:-1.33,sz:0}}}`（`1.chunk.js` @201708）
 * - 原版 `SnookerRules.resetGContext`（@279006）/ `_onRespotCueballResponse`（@75386）
 * - 原版 `Model.isValidInHandPositionUnderRay`（@76396）/ `Simulator.touchBalls`（@274531）
 * - 本包的 `BALL_SET` / `CUSHION_BOUNDS` / `D_AREA_RADIUS` / `PLAY_AREA`（**不手抄数字**）
 */
import { describe, expect, it } from 'vitest';
import { BALL_SET, parseBallSet } from '../../src/data/ballSet.js';
import { CUSHION_BOUNDS, D_AREA_RADIUS, PLAY_AREA } from '../../src/data/playArea.js';
import {
  ballCentreY,
  CUSHION_RECT,
  D_AREA_CENTRE,
  D_RADIUS,
  deriveCushionRect,
  isBallCentreOnTable,
  isInDArea,
  overlapsAnyBall,
  PlaceReject,
  TABLE_PLANE_Y,
  TOUCH_MARGIN_FACTOR,
  validatePlacement,
  type BallLike,
} from '../../src/rules/placeBall.js';

const R = 0.02625; // 球半径（`getParams().ball.radius` 的当前值）

/** 从 `BALL_SET` 取某号球的球位 */
function spot(number: number): { x: number; z: number } {
  const b = parseBallSet(BALL_SET).find((x) => x.number === number);
  if (!b) throw new Error(`BALL_SET 里没有 ${number} 号球`);
  return { x: b.x, z: b.z };
}

describe('台面 / D 区几何（全部由本包数据推导）', () => {
  it('库边鼻线矩形 = 1.713 × 0.897，推导入口唯一', () => {
    expect(CUSHION_RECT.halfX).toBeCloseTo(1.713, 12);
    expect(CUSHION_RECT.halfZ).toBeCloseTo(0.897, 12);
    expect(deriveCushionRect(CUSHION_BOUNDS)).toEqual(CUSHION_RECT);
    // 袋口外角 |z| ≥ 0.925 必须被排除，否则半宽会算成 1.797
    expect(CUSHION_RECT.halfX).toBeLessThan(1.797);
  });

  it('D 区：圆心 = 咖啡球位 = (−1.04, 0)，半径 = D_AREA_RADIUS = 0.29', () => {
    const brown = spot(4);
    expect(D_AREA_CENTRE.x).toBeCloseTo(brown.x, 12);
    expect(D_AREA_CENTRE.z).toBeCloseTo(brown.z, 12);
    expect(D_RADIUS).toBe(D_AREA_RADIUS);
    expect(D_RADIUS).toBeCloseTo(0.29, 12);
    // 原版 config dArea = {cx:-1.04, cz:0, sx:-1.33, sz:0} ⇒ 半径 = |sx − cx|
    expect(Math.abs(-1.33 - -1.04)).toBeCloseTo(D_RADIUS, 12);
  });

  it('台面高度 = PLAY_AREA.position.y；球心高度 = 台面 + 半径', () => {
    expect(TABLE_PLANE_Y).toBe(PLAY_AREA.position.y);
    expect(ballCentreY(R)).toBeCloseTo(PLAY_AREA.position.y + R, 12);
  });
});

describe('D 区边界（半圆，不是整圆）', () => {
  it('黄 / 绿球正好在 D 的直径两端 ⇒ 在 D 区内', () => {
    expect(isInDArea(spot(2).x, spot(2).z)).toBe(true);
    expect(isInDArea(spot(3).x, spot(3).z)).toBe(true);
  });

  it('开球线另一侧（x > cx）一律不在 D 区内，哪怕离圆心很近', () => {
    expect(isInDArea(D_AREA_CENTRE.x + 0.001, D_AREA_CENTRE.z)).toBe(false);
    expect(isInDArea(0, 0)).toBe(false);
    expect(isInDArea(D_AREA_CENTRE.x, D_RADIUS + 1e-9)).toBe(false);
  });

  it('半径之外不在 D 区内；弧上/弧内的点在内', () => {
    // ⚠️ 不测「恰好落在弧上」：`-1.33 − (−1.04)` 在 IEEE754 下比 0.29 大一个 ulp，
    //    原版 `projectionInside` 也是 `<=`，同样会判假——这是浮点边界，不是语义差异。
    expect(isInDArea(-1.33 + 1e-9, 0)).toBe(true);
    expect(isInDArea(-1.34, 0)).toBe(false);
    expect(isInDArea(-1.04 - 0.29 * Math.SQRT1_2, 0.29 * Math.SQRT1_2)).toBe(true);
    expect(isInDArea(-1.04 - 0.21, 0.21)).toBe(false); // 对角线 0.297 > 0.29
  });
});

describe('台面范围边界', () => {
  it('贴着库边（球心距 = half − r）可以放，再往外 1 µm 就不行', () => {
    expect(isBallCentreOnTable(0, 0, R)).toBe(true);
    expect(isBallCentreOnTable(CUSHION_RECT.halfX - R, 0, R)).toBe(true);
    expect(isBallCentreOnTable(0, CUSHION_RECT.halfZ - R, R)).toBe(true);
    expect(isBallCentreOnTable(CUSHION_RECT.halfX - R + 1e-6, 0, R)).toBe(false);
    expect(isBallCentreOnTable(0, CUSHION_RECT.halfZ - R + 1e-6, R)).toBe(false);
  });

  it('中袋豁口之外被判为台面外（那是袋口，不是台面）', () => {
    expect(isBallCentreOnTable(0, 0.9, R)).toBe(false);
    expect(isBallCentreOnTable(0, 0.897 - R, R)).toBe(true);
  });
});

describe('重叠判定（逐字复刻原版 touchBalls 的 1.02 余量）', () => {
  const balls: BallLike[] = [
    { x: 0, z: 0, radius: R },
    { x: 0.5, z: 0, radius: R, active: false }, // 已落袋 → 不参与
  ];

  it('球心距门槛 = 2.02 r；恰好等于门槛时不算重叠（原版的 − EPS）', () => {
    expect(TOUCH_MARGIN_FACTOR).toBe(1.02);
    const limit = R * TOUCH_MARGIN_FACTOR + R;
    expect(overlapsAnyBall(limit + 1e-6, 0, R, balls)).toBe(-1);
    expect(overlapsAnyBall(limit - 1e-6, 0, R, balls)).toBe(0);
    // 严格相切（2r）也算重叠——原版要留出 2% 的缝
    expect(overlapsAnyBall(2 * R, 0, R, balls)).toBe(0);
  });

  it('已落袋的球不参与；ignoreIndex 能排除自己', () => {
    expect(overlapsAnyBall(0.5, 0, R, balls)).toBe(-1);
    expect(overlapsAnyBall(0, 0, R, balls, 0)).toBe(-1);
    expect(overlapsAnyBall(0, 0, R, balls, 1)).toBe(0);
  });
});

describe('落点合法性（validatePlacement == 服务端与客户端共用的那一个函数）', () => {
  const outsideD = { x: 0.5, z: 0 };

  it('合法：D 区内的点（inHand = 2）', () => {
    const v = validatePlacement({ x: -1.15, z: 0.05, radius: R, inHand: 2 });
    expect(v.ok).toBe(true);
    expect(v.code).toBe(PlaceReject.OK);
    expect(v.overlapIndex).toBe(-1);
  });

  it('非法 1：inHand = 0（不在手中）⇒ NOT_IN_HAND', () => {
    const v = validatePlacement({ ...outsideD, radius: R, inHand: 0 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.NOT_IN_HAND);
    expect(v.reason).toContain('不在手中');
  });

  it('非法 2：台面外 ⇒ OUTSIDE_TABLE', () => {
    const v = validatePlacement({ x: 1.9, z: 0, radius: R, inHand: 1 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OUTSIDE_TABLE);
  });

  it('非法 3：inHand = 2 但不在 D 区内 ⇒ OUTSIDE_D_AREA', () => {
    const v = validatePlacement({ ...outsideD, radius: R, inHand: 2 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OUTSIDE_D_AREA);
    expect(v.reason).toContain('D 区');
  });

  it('非法 4：非有限数 / 非正半径 ⇒ 拒绝，而不是静默接受', () => {
    expect(validatePlacement({ x: NaN, z: 0, radius: R, inHand: 1 }).ok).toBe(false);
    expect(validatePlacement({ x: 0, z: Infinity, radius: R, inHand: 1 }).ok).toBe(false);
    expect(validatePlacement({ x: 0, z: 0, radius: 0, inHand: 1 }).ok).toBe(false);
    expect(validatePlacement({ x: 0, z: 0, radius: -1, inHand: 1 }).ok).toBe(false);
  });

  it('贴球：把母球放到另一颗球身上 ⇒ OVERLAP，并指出是第几个', () => {
    /*
     * ⚠️ 重叠判定排在**区域判定之后**：2026-11 起 `inHand > 0` 一律要求 D 区，
     *    所以夹具必须放在 D 区内（以前 1 档允许全台，用台面中部也能过）。
     */
    const balls: BallLike[] = [
      { x: -1.28, z: 0.05, radius: R }, // 母球自己（ignoreIndex 排除）
      { x: -1.12, z: 0.05, radius: R }, // 红球（在 D 区内）
    ];
    const hit = { x: -1.12, z: 0.05 };
    const v = validatePlacement({ ...hit, radius: R, inHand: 1, balls, ignoreIndex: 0 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OVERLAP);
    expect(v.overlapIndex).toBe(1);
    // 只挪开一点点（仍在 2.02 r 的门槛内）依然算重叠
    const closer = validatePlacement({
      x: hit.x + R * TOUCH_MARGIN_FACTOR + R - 1e-6,
      z: hit.z,
      radius: R,
      inHand: 1,
      balls,
      ignoreIndex: 0,
    });
    expect(closer.code).toBe(PlaceReject.OVERLAP);
  });

  it('requireInHand = false（摆球编辑器）只受台面/重叠约束', () => {
    const v = validatePlacement({ ...outsideD, radius: R, inHand: 0, requireInHand: false });
    expect(v.ok).toBe(true);
  });
});
