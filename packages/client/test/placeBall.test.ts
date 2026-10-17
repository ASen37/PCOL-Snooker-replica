/**
 * 手中球摆位**纯逻辑**（`view/placeBall.ts`）的单元测试。
 *
 * 这些几何判定是「摆位能不能用」的全部依据，**必须有测试**（任务书硬要求：
 * 不许只靠手点）。断言值全部来自**可复核的出处**，逐条写在用例注释里：
 *
 * - 原版 config：`{tigerClubSno:{dArea:{cx:-1.04,cz:0,sx:-1.33,sz:0}}}`（`1.chunk.js` @201708）
 * - 原版 `SnookerRules.resetGContext`（@279006）/ `_onRespotCueballResponse`（@75386）
 * - 原版 `Model.isValidInHandPositionUnderRay`（@76396）/ `Simulator.touchBalls`（@274531）
 * - `@pcol/sim-core` 的 `BALL_SET` / `CUSHION_BOUNDS` / `D_AREA_RADIUS` / `PLAY_AREA`
 * - `view/tableMarkings.ts` 的 `BAULK_LINE_X` / `D_AREA_CENTRE` / `D_RADIUS`（第三方交叉验证）
 */
import { describe, expect, it } from 'vitest';
import { BALL_SET, CUSHION_BOUNDS, D_AREA_RADIUS, parseBallSet, PLAY_AREA } from '@pcol/sim-core';
import {
  ballCentreY,
  CUSHION_RECT,
  D_AREA_CENTRE,
  D_RADIUS,
  deriveCushionRect,
  isBallCentreOnTable,
  isInDArea,
  overlapsAnyBall,
  pickNearestBall,
  PlaceReject,
  raySphereHit,
  rayTablePoint,
  resolvePlacement,
  TABLE_PLANE_Y,
  TOUCH_MARGIN_FACTOR,
  validatePlacement,
  type BallLike,
} from '../src/view/placeBall.js';
import {
  BAULK_LINE_X,
  D_AREA_CENTRE as MARKING_D_CENTRE,
  D_RADIUS as MARKING_D_RADIUS,
} from '../src/view/tableMarkings.js';

const R = 0.02625; // 球半径（`getParams().ball.radius` 的当前值）

/** 从 `BALL_SET` 取某号球的球位 */
function spot(number: number): { x: number; z: number } {
  const b = parseBallSet(BALL_SET).find((x) => x.number === number);
  if (!b) throw new Error(`BALL_SET 里没有 ${number} 号球`);
  return { x: b.x, z: b.z };
}

describe('台面几何（全部由 sim-core 数据推导，不手抄数字）', () => {
  it('库边鼻线矩形 = 1.713 × 0.897（由 CUSHION_BOUNDS 推导）', () => {
    expect(CUSHION_RECT.halfX).toBeCloseTo(1.713, 12);
    expect(CUSHION_RECT.halfZ).toBeCloseTo(0.897, 12);

    // 推导过程可复核：两个独立的入口给同一个答案
    expect(deriveCushionRect(CUSHION_BOUNDS)).toEqual(CUSHION_RECT);
    // |z| = 0.897 = 长库鼻线；|x| = 1.713 = 端库鼻线
    const zs: number[] = [];
    for (let i = 1; i < CUSHION_BOUNDS.length; i += 2) zs.push(Math.abs(CUSHION_BOUNDS[i]));
    expect(Math.max(...zs.filter((z) => z < 0.92))).toBeCloseTo(0.897, 12);
    // 袋口外角 |z| ≥ 0.925 必须被排除，否则半宽会算成 1.797
    expect(Math.max(...zs)).toBeCloseTo(1.005, 12);
    expect(CUSHION_RECT.halfX).toBeLessThan(1.797);
  });

  it('台面高度 = PLAY_AREA.position.y = 0.88（与 sim-core 的 createWorld 同源）', () => {
    expect(TABLE_PLANE_Y).toBe(PLAY_AREA.position.y);
    expect(TABLE_PLANE_Y).toBe(0.88);
    expect(ballCentreY(R)).toBeCloseTo(0.88 + R, 12);
  });
});

describe('D 区几何（原版 dArea 的等价推导）', () => {
  it('圆心 = 咖啡球球位 = 开球线中点 = (−1.04, 0)，半径 = 0.29', () => {
    const brown = spot(4);
    expect(D_AREA_CENTRE.x).toBeCloseTo(brown.x, 12);
    expect(D_AREA_CENTRE.z).toBeCloseTo(brown.z, 12);
    expect(D_AREA_CENTRE.x).toBeCloseTo(-1.04, 12);
    expect(D_AREA_CENTRE.z).toBeCloseTo(0, 12);
    expect(D_RADIUS).toBe(D_AREA_RADIUS);
    expect(D_RADIUS).toBeCloseTo(0.29, 12);
    // 原版 config dArea = {cx:-1.04, cz:0, sx:-1.33, sz:0} ⇒ 半径 = |sx − cx|
    expect(Math.abs(-1.33 - -1.04)).toBeCloseTo(D_RADIUS, 12);
  });

  it('与 view/tableMarkings.ts 的独立推导逐位一致（第三方交叉验证）', () => {
    expect(D_AREA_CENTRE.x).toBe(MARKING_D_CENTRE.x);
    expect(D_AREA_CENTRE.z).toBe(MARKING_D_CENTRE.z);
    expect(D_RADIUS).toBe(MARKING_D_RADIUS);
    expect(BAULK_LINE_X).toBeCloseTo(D_AREA_CENTRE.x, 12);
    // 母球开球位就在开球线上（原版 CUE_BALL_INITIAL_POSITION）
    expect(spot(0).x).toBeCloseTo(BAULK_LINE_X, 12);
  });

  it('黄球 / 绿球正好落在 D 的直径两端 ⇒ 判为「在 D 区内」', () => {
    // 黄 (−1.04, −0.29)、绿 (−1.04, +0.29)
    expect(isInDArea(spot(2).x, spot(2).z)).toBe(true);
    expect(isInDArea(spot(3).x, spot(3).z)).toBe(true);
    // 弧内侧的点（原版 config 的 sx/sz 那条直径的正前方）
    //
    // ⚠️ **不测「恰好落在弧上」**：`-1.33 − (−1.04)` 在 IEEE754 下是
    //    `-0.29000000000000004`（比 0.29 大一个 ulp），于是 `d² <= r²` 判假。
    //    原版 `_dArea.projectionInside` 用的也是 `<=`，同样会在这里判假——
    //    这是**浮点边界**，不是语义差异，所以测试只用明确在内侧的点。
    expect(isInDArea(-1.33 + 1e-9, 0)).toBe(true);
    expect(isInDArea(-1.3, 0)).toBe(true);
    expect(isInDArea(-1.04, 0)).toBe(true);
  });

  it('开球线另一侧（x > cx）一律不在 D 区内，哪怕离圆心很近', () => {
    expect(isInDArea(-1.04 + 0.001, 0)).toBe(false);
    expect(isInDArea(0, 0)).toBe(false);
    expect(isInDArea(-1.04, 0.29 + 1e-9)).toBe(false);
  });

  it('半径之外不在 D 区内（半圆而不是整圆）', () => {
    expect(isInDArea(-1.04, 0.29)).toBe(true);
    expect(isInDArea(-1.34, 0)).toBe(false); // 弧外 0.01
    expect(isInDArea(-1.04 - 0.29 * Math.SQRT1_2, 0.29 * Math.SQRT1_2)).toBe(true); // 45° 弧上
    expect(isInDArea(-1.04 - 0.21, 0.21)).toBe(false); // 对角线 0.297 > 0.29
  });

  it('母球开球位 (−1.04, −0.145) 在 D 区内', () => {
    const cue = spot(0);
    expect(isInDArea(cue.x, cue.z)).toBe(true);
    expect(isBallCentreOnTable(cue.x, cue.z, R)).toBe(true);
  });
});

describe('台面范围判定', () => {
  it('台面中心可以放；贴着库边（球心距 = half − r）也可以放', () => {
    expect(isBallCentreOnTable(0, 0, R)).toBe(true);
    expect(isBallCentreOnTable(CUSHION_RECT.halfX - R, 0, R)).toBe(true);
    expect(isBallCentreOnTable(0, CUSHION_RECT.halfZ - R, R)).toBe(true); // 取等号：贴着库边
  });

  it('球心再往外 1 µm 就不行（球会嵌进库里）', () => {
    expect(isBallCentreOnTable(CUSHION_RECT.halfX - R + 1e-6, 0, R)).toBe(false);
    expect(isBallCentreOnTable(0, CUSHION_RECT.halfZ - R + 1e-6, R)).toBe(false);
    expect(isBallCentreOnTable(-2.5, 0, R)).toBe(false);
  });

  it('中袋豁口之外（原版布料多边形允许、本实现不允许的那一小块）被判为台面外', () => {
    // z = 0.9 > 0.897 − r：那里是袋口，不是台面
    expect(isBallCentreOnTable(0, 0.9, R)).toBe(false);
    expect(isBallCentreOnTable(0, 0.897 - R, R)).toBe(true);
  });
});

describe('重叠判定（逐字复刻原版 touchBalls 的 1.02 余量）', () => {
  const balls: BallLike[] = [
    { x: 0, z: 0, radius: R },
    { x: 0.5, z: 0, radius: R, active: false }, // 已落袋 → 不参与
  ];

  it('余量系数就是原版的 1.02 ⇒ 球心距门槛 = 2.02 r', () => {
    expect(TOUCH_MARGIN_FACTOR).toBe(1.02);
    const limit = R * TOUCH_MARGIN_FACTOR + R;
    expect(overlapsAnyBall(limit + 1e-6, 0, R, balls)).toBe(-1);
    expect(overlapsAnyBall(limit - 1e-6, 0, R, balls)).toBe(0);
    // 严格相切（2r）也算「重叠」——原版要留出 2% 的缝
    expect(overlapsAnyBall(2 * R, 0, R, balls)).toBe(0);
  });

  it('已落袋的球不参与判定', () => {
    expect(overlapsAnyBall(0.5, 0, R, balls)).toBe(-1);
  });

  it('ignoreIndex 排除自己（否则摆位时永远与自己重叠）', () => {
    expect(overlapsAnyBall(0, 0, R, balls, 0)).toBe(-1);
    expect(overlapsAnyBall(0, 0, R, balls, 1)).toBe(0);
  });
});

describe('落点合法性（validatePlacement）', () => {
  const onTableOutsideD = { x: 0.5, z: 0 };
  /** D 区内、且不压咖啡球的一个点（圆心 (-1.04,0)、半径 0.29、朝 -x 半圆） */
  const inD = { x: -1.20, z: 0.05 };

  it('inHand = 0：母球不在手中 ⇒ 拒绝（原版 P 键 ss:READY + inHand>0 才进摆位）', () => {
    const v = validatePlacement({ ...onTableOutsideD, radius: R, inHand: 0 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.NOT_IN_HAND);
    expect(v.reason).toContain('不在手中');
  });

  it('inHand = 0 但 requireInHand=false（摆球编辑器）⇒ 允许', () => {
    const v = validatePlacement({
      ...onTableOutsideD,
      radius: R,
      inHand: 0,
      requireInHand: false,
    });
    expect(v.ok).toBe(true);
    expect(v.code).toBe(PlaceReject.OK);
  });

  it('台面外 ⇒ 拒绝', () => {
    const v = validatePlacement({ x: 1.9, z: 0, radius: R, inHand: 1 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OUTSIDE_TABLE);
  });

  it('inHand = 2（开球）在 D 区外 ⇒ 拒绝（任务书验收点 3 的第三种）', () => {
    // (0.5, 0) 在台面内、也远离所有球，但不在 D 区
    const v = validatePlacement({ ...onTableOutsideD, radius: R, inHand: 2 });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OUTSIDE_D_AREA);
    expect(v.reason).toContain('D 区');
  });

  it('inHand = 2 在 D 区内 ⇒ 允许', () => {
    const v = validatePlacement({ x: -1.15, z: 0.05, radius: R, inHand: 2 });
    expect(v.ok).toBe(true);
    expect(v.code).toBe(PlaceReject.OK);
  });

  it('🔴 inHand = 1（已摆过一次）**也**只准 D 区 —— 原版 snooker 的投影无条件走 `_dArea`', () => {
    /*
     * 2026-11 主人实测：「为什么我都能放到 D 形区外面了」。
     * 根因是上一版把等级 1 实现成「整张台面」（照 `docs/07 §2.2` 的表读错了）：
     * 原版 `projectionInSideValidRegion` 在 snooker 类里被**整段重写**成
     * `this._dArea.projectionInside(...)`（`1.pretty.js` @8251），**不看 `inHand`**。
     * ⇒ 等级只决定「要不要自动进摆位」「要不要再按 P」，**不改变可放区域**。
     */
    const outside = validatePlacement({ ...onTableOutsideD, radius: R, inHand: 1 });
    expect(outside.ok).toBe(false);
    expect(outside.code).toBe(PlaceReject.OUTSIDE_D_AREA);

    // D 区内的点，两档都该允许
    expect(validatePlacement({ ...inD, radius: R, inHand: 1 }).ok).toBe(true);
    expect(validatePlacement({ ...inD, radius: R, inHand: 2 }).ok).toBe(true);
  });

  it('与另一颗球重叠 ⇒ 拒绝，并指出是哪一颗（点在 D 区里）', () => {
    /*
     * ⚠️ 重叠判定排在区域判定**之后**，所以这条用例的点必须在 D 区内 ——
     *    2026-11 之前 1 档允许全台，这条一直用台面中部的点，D 区收紧后它会先撞上
     *    `OUTSIDE_D_AREA`。夹具因此挪进 D 区（红球也跟着挪）。
     */
    const balls: BallLike[] = [
      { x: -1.28, z: 0.05, radius: R }, // 母球自己（ignoreIndex 排除）
      { x: -1.12, z: 0.05, radius: R }, // 红球（仍在 D 区内）
    ];
    const v = validatePlacement({
      x: -1.12,
      z: 0.05,
      radius: R,
      inHand: 1,
      balls,
      ignoreIndex: 0,
    });
    expect(v.ok).toBe(false);
    expect(v.code).toBe(PlaceReject.OVERLAP);
    expect(v.overlapIndex).toBe(1);
    expect(v.reason).toContain('重叠');
  });

  it('非有限数（NaN / 负半径）⇒ 拒绝，而不是静默接受', () => {
    expect(validatePlacement({ x: NaN, z: 0, radius: R, inHand: 1 }).ok).toBe(false);
    expect(validatePlacement({ x: 0, z: 0, radius: 0, inHand: 1 }).ok).toBe(false);
    expect(validatePlacement({ x: 0, z: 0, radius: -1, inHand: 1 }).ok).toBe(false);
  });
});

describe('射线求交（原版 intersectionWithRay 的等价物）', () => {
  const down = { x: 0, y: -1, z: 0 };

  it('相机在台面正上方往下看 ⇒ 交点是相机正下方', () => {
    const p = rayTablePoint({ x: 0.3, y: 1.7, z: -0.2 }, down, TABLE_PLANE_Y);
    expect(p).not.toBeNull();
    expect(p!.x).toBeCloseTo(0.3, 12);
    expect(p!.y).toBe(TABLE_PLANE_Y);
    expect(p!.z).toBeCloseTo(-0.2, 12);
  });

  it('斜射：45° 朝 −x 打，落点偏移 = 眼高（1.7 − 0.88）', () => {
    const p = rayTablePoint(
      { x: 0, y: 1.7, z: 0 },
      { x: -Math.SQRT1_2, y: -Math.SQRT1_2, z: 0 },
      TABLE_PLANE_Y,
    );
    expect(p!.x).toBeCloseTo(-(1.7 - TABLE_PLANE_Y), 9);
  });

  it('抬头看天（方向朝上）⇒ 没有交点（原版会夹到 0，本实现更严）', () => {
    expect(rayTablePoint({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 1, z: 0 }, TABLE_PLANE_Y)).toBeNull();
  });

  it('与台面平行 ⇒ 没有交点', () => {
    expect(rayTablePoint({ x: 0, y: 1.7, z: 0 }, { x: 1, y: 0, z: 0 }, TABLE_PLANE_Y)).toBeNull();
  });

  it('resolvePlacement 一步给出落点与判定（预览用的那条链）', () => {
    const hit = resolvePlacement(
      { x: -1.15, y: 1.7, z: 0 },
      { x: 0, y: -1, z: 0 },
      { radius: R, inHand: 2 },
    );
    expect(hit).not.toBeNull();
    expect(hit!.spot.x).toBeCloseTo(-1.15, 12);
    expect(hit!.verdict.ok).toBe(true);

    const miss = resolvePlacement(
      { x: 0, y: 1.7, z: 0 },
      { x: 0, y: 1, z: 0 },
      { radius: R, inHand: 2 },
    );
    expect(miss).toBeNull();
  });

  it('球与射线：打中时 t 是到球面的距离，最近的球优先', () => {
    const origin = { x: 0, y: 1.7, z: 0 };
    // 两颗球都**正好在射线路径上**（x = z = 0），只是远近不同
    const near = { x: 0, y: 1.0, z: 0, radius: 0.05 };
    const far = { x: 0, y: ballCentreY(R), z: 0, radius: R };
    const t = raySphereHit(origin, down, { x: 0, y: far.y, z: 0 }, R);
    expect(t).toBeCloseTo(1.7 - (0.88 + R) - R, 9);
    expect(raySphereHit(origin, down, { x: 0.5, y: far.y, z: 0 }, R)).toBeNull();
    // 「最近的优先」与数组顺序无关
    expect(pickNearestBall(origin, down, [near, far])).toBe(0);
    expect(pickNearestBall(origin, down, [far, near])).toBe(1);
    // 偏离射线的球被跳过；已落袋的球也被跳过
    expect(pickNearestBall(origin, down, [{ ...near, x: 9 }, far])).toBe(1);
    expect(pickNearestBall(origin, down, [{ ...near, x: 9, active: false }, far])).toBe(1);
    expect(pickNearestBall(origin, down, [{ ...near, x: 9 }])).toBe(-1);
  });
});
