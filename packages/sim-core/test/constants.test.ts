import { describe, expect, it } from 'vitest';
import { BALL, COLLISION_GROUP, GLOBAL, PREDICTOR, RESTITUTION, SOLVER } from '../src/physics/constants.js';
import { AI_DIFFICULTIES } from '../src/data/aiDifficulty.js';
import { BALL_SET, RED_TRIANGLE, parseBallSet } from '../src/data/ballSet.js';
import { CUSHION_BOUNDS, PLAY_AREA, STICK_SPECS } from '../src/data/playArea.js';
import { COLOR_ALL, isColorBall, isTargetBall } from '../src/rules/ballMask.js';

/**
 * 常量基线测试。
 *
 * ⚠️ 这些数字是复刻「手感」的第一手资料（docs/06 §1、docs/08 §5）。
 *    本测试的作用是：**任何无意的改动都会在这里被拦住**。
 *    如果确实要调参，请连同 docs 的基线一起改，而不是悄悄改代码。
 */
describe('物理常量基线（docs/06 §1）', () => {
  it('重力是刻意的 -19，不是真实的 -9.81', () => {
    expect(GLOBAL.gravity).toEqual({ x: 0, y: -19, z: 0 });
  });

  it('球-球弹性 0.985（接近完全弹性）', () => {
    expect(RESTITUTION.ball).toBe(0.985);
  });

  it('库边弹性：硬 0.92 / 软 0.45；袋口 0.002', () => {
    expect(RESTITUTION.sidehard).toBe(0.92);
    expect(RESTITUTION.sidesoft).toBe(0.45);
    expect(RESTITUTION.pocket).toBe(0.002);
  });

  it('球半径与质量', () => {
    expect(BALL.radius).toBe(0.02625);
    expect(BALL.mass).toBe(1.5);
    expect(BALL.inverseMass).toBeCloseTo(0.6667, 4);
  });

  it('固定步长 0.0167s，最大子步 10，求解迭代 4 次', () => {
    expect(SOLVER.stepSize).toBe(0.0167);
    expect(SOLVER.maxSteps).toBe(10);
    expect(SOLVER.maxIter).toBe(4);
  });

  it('轨迹预测 70 步，碰撞掩码 = 台面组', () => {
    expect(PREDICTOR.maxSteps).toBe(70);
    /*
     * 🔴 2026-11 修（「母球行进轨迹指向袋口时形变」的真根因）：
     * 这里的掩码**不是** `4 | 8`，而是**台面组**（= 2）。
     *
     * 原版 `onImpact` 写死 `collisionMask = 12`，但它的判据是**「跳过表」**
     * （`a.collisionGroup & b.collisionMask → skip`，`1.pretty.js` @7214/@7280）
     * ⇒ 12 = 跳过 `side | tunnel` ⇒ **只碰台面**。
     * 我们的判据是**「包含表」**（`World.detectContacts`：
     * `if ((group.collisionGroup & ball.collisionMask) === 0) continue`）
     * ⇒ 照抄 12 会变成「只碰库边/袋道、忽略台面」—— **语义正好反了**：
     * 预测期母球撞完就穿布下坠、被判定出界，撞后那段轨迹整条跑偏。
     */
    expect(PREDICTOR.collisionMask).toBe(COLLISION_GROUP.ground);
    expect(PREDICTOR.collisionMask).toBe(2);
  });
});

describe('球位数据（docs/07 §1.1）', () => {
  it('共 22 组，每组 3 个值', () => {
    expect(BALL_SET.length).toBe(22 * 3);
  });

  it('解析后为 22 个球：1 母 + 15 红 + 6 彩', () => {
    const balls = parseBallSet();
    expect(balls).toHaveLength(22);

    const byNumber = new Map<number, number>();
    for (const b of balls) byNumber.set(b.number, (byNumber.get(b.number) ?? 0) + 1);

    expect(byNumber.get(0)).toBe(1); // 母球
    expect(byNumber.get(1)).toBe(15); // 红球
    for (const n of [2, 3, 4, 5, 6, 7]) expect(byNumber.get(n)).toBe(1); // 六个彩球
  });

  it('第 1 组是母球（球号 0），位置在 D 区一侧', () => {
    const first = parseBallSet()[0];
    expect(first.number).toBe(0);
    expect(first.x).toBeCloseTo(-1.04, 10);
    expect(first.z).toBeCloseTo(-0.145, 10);
  });

  it('红球三角的排布符合几何推算', () => {
    const reds = parseBallSet().filter((b) => b.number === 1);
    expect(reds[0].x).toBeCloseTo(RED_TRIANGLE.firstRowX, 10);
    expect(reds[14].x).toBeCloseTo(RED_TRIANGLE.lastRowX, 10);
    // 球相切：相邻球心距 = 2 × 球半径
    const dist = Math.hypot(reds[1].x - reds[0].x, reds[1].z - reds[0].z);
    expect(dist).toBeCloseTo(RED_TRIANGLE.spacing, 10);
    expect(RED_TRIANGLE.spacing).toBeCloseTo(BALL.radius * 2, 12);
  });
});

describe('台面与库边（docs/07 §1.4、§3.1）', () => {
  it('台面尺寸 3.66 × 1.859，台面高度 0.88', () => {
    expect(PLAY_AREA.width).toBe(3.66);
    expect(PLAY_AREA.height).toBe(1.859);
    expect(PLAY_AREA.position.y).toBe(0.88);
  });

  it('库边轮廓是 18 个顶点（36 个数）', () => {
    expect(CUSHION_BOUNDS.length).toBe(18 * 2);
  });

  it('球杆规格', () => {
    expect(STICK_SPECS.stickAlpha.length).toBe(1.45);
    expect(STICK_SPECS.stickAlpha.tipRadius).toBe(0.005);
    expect(STICK_SPECS.stickAlpha.buttRadius).toBe(0.015);
  });
});

describe('球号位掩码（docs/07 §5）', () => {
  it('COLOR_ALL = 252（排除母球与红球）', () => {
    expect(COLOR_ALL).toBe(252);
  });

  it('isTargetBall 按位与判定', () => {
    expect(isTargetBall(1, 2)).toBe(true); // 红球是目标
    expect(isTargetBall(5, 2)).toBe(false); // 蓝球不是
    expect(isTargetBall(5, COLOR_ALL)).toBe(true);
  });

  it('isColorBall 区分彩球与红球', () => {
    expect(isColorBall(2)).toBe(true);
    expect(isColorBall(1)).toBe(false);
    expect(isColorBall(0)).toBe(false); // 母球
  });
});

describe('AI 难度参数（docs/07 §6.1）', () => {
  it('三档难度，参数逐项对齐文档', () => {
    expect(AI_DIFFICULTIES).toHaveLength(3);

    expect(AI_DIFFICULTIES[0]).toMatchObject({
      id: 'ai1', range: 1.9, abf: 1.2, bcf: 1.6, chaoticSeed: 3, mpm: 0.8, bpm: 1.2,
    });
    expect(AI_DIFFICULTIES[1]).toMatchObject({
      id: 'ai2', range: 2.5, abf: 1.0, bcf: 1.0, chaoticSeed: 3, mpm: 0.7, bpm: 1.0,
    });
    expect(AI_DIFFICULTIES[2]).toMatchObject({
      id: 'ai3', range: 3.3, abf: 0.72, bcf: 0.82, chaoticSeed: 2, mpm: 0.45, bpm: 0.8,
    });
  });
});
