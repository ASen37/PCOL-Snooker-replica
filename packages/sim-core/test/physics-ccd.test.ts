import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { Vec3 } from '../src/math/Vec3.js';
import { getParams } from '../src/params.js';
import { BallBody } from '../src/physics/body/BallBody.js';
import { CcdPlanner } from '../src/physics/ccd/CcdPlanner.js';
import { computeSPToi, computeSSToi } from '../src/physics/ccd/toi.js';
import { loadCollisionMesh } from '../src/physics/meshLoader.js';
import { computeSleepEnergies } from '../src/physics/sleep.js';

/**
 * CCD 与休眠阈值的测试。
 *
 * 前者对照 docs/06 §7.2 的闭式解；后者对照 2026-10 从
 * `1.chunk.js` 提取的公式（docs/06 §6.2 原文是 NaN）。
 */
const R = 0.02625;

describe('computeSSToi（球-球 TOI）', () => {
  it('正面接近：解出解析解 t = 间隙 / 相对速度', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0);
    b.position.set(1, 0, 0);
    a.v.set(1, 0, 0);
    b.v.set(0, 0, 0);

    // 间隙 = 1 − 0.2 = 0.8，相对速度 1 → t = 0.8
    expect(computeSSToi(a, b, 2)).toBeCloseTo(0.8, 12);
  });

  it('背向分离：返回 -1', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0);
    b.position.set(1, 0, 0);
    a.v.set(-1, 0, 0);
    expect(computeSSToi(a, b, 2)).toBe(-1);
  });

  it('超出 maxTime：返回 -1', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0);
    b.position.set(1, 0, 0);
    a.v.set(1, 0, 0);
    expect(computeSSToi(a, b, 0.5)).toBe(-1);
  });

  it('已经重叠且相对静止：返回 0', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0);
    b.position.set(0.05, 0, 0);
    expect(computeSSToi(a, b, 1)).toBe(0);
  });

  it('擦肩而过（判别式 < 0）：返回 -1', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0);
    b.position.set(1, 0, 1); // z 向偏移 1，远大于半径和
    a.v.set(1, 0, 0);
    expect(computeSSToi(a, b, 5)).toBe(-1);
  });
});

describe('computeSPToi（球-面 TOI）', () => {
  const groups = loadCollisionMesh(meshJson);
  const ground = groups.find((g) => g.id === 'ground')!.polys[0];

  it('自由下落撞台面：t = (高度差 − 半径) / 速度', () => {
    const ball = new BallBody(1, 0, R);
    // 球心离台面 0.03，半径 0.02625 → 需要再落 0.00375
    ball.position.set(0, 0.88 + 0.03, 0);
    ball.v.set(0, -1, 0);
    expect(computeSPToi(ball, ground, 1)).toBeCloseTo(0.00375, 12);
  });

  it('已经在面内侧且正在远离：返回 -1', () => {
    const ball = new BallBody(1, 0, R);
    ball.position.set(0, 0.87, 0); // 已穿透（d < 0）
    ball.v.set(0, 1, 0); // 正在远离
    expect(computeSPToi(ball, ground, 1)).toBe(-1);
  });

  it('速度与法线平行（切向滑行）：不产生 TOI', () => {
    const ball = new BallBody(1, 0, R);
    ball.position.set(0, 0.88 + 0.1, 0);
    ball.v.set(5, 0, 0);
    // vn = 0 → 分母为 0，直接返回 -1（绝不允许出现 NaN）
    const t = computeSPToi(ball, ground, 1);
    expect(t).toBe(-1);
    expect(Number.isNaN(t)).toBe(false);
  });
});

describe('CcdPlanner（保守推进规划）', () => {
  const groups = loadCollisionMesh(meshJson);
  const params = getParams();

  it('慢球不需要细分', () => {
    const planner = new CcdPlanner();
    const ball = new BallBody(1, 0, R);
    ball.v.set(0.5, 0, 0); // 0.5 m/s × 0.0167 = 0.0084 m < 0.0131 m
    expect(planner.planSubsteps([ball], groups, params.solver.stepSize)).toBe(1);
  });

  it('快球按「单步位移 / 安全位移」取整细分', () => {
    const planner = new CcdPlanner();
    const ball = new BallBody(1, 0, R);
    ball.v.set(10, 0, 0); // 10 × 0.0167 = 0.167 m
    const n = planner.planSubsteps([ball], groups, params.solver.stepSize);
    const safe = R * params.ccd.maxTravelFraction;
    expect(n).toBe(Math.ceil((10 * params.solver.stepSize) / safe));
    expect(n).toBeGreaterThan(1);
  });

  it('子步数受 maxSubsteps 硬上限约束', () => {
    const planner = new CcdPlanner();
    const ball = new BallBody(1, 0, R);
    ball.v.set(1e4, 0, 0);
    expect(planner.planSubsteps([ball], groups, params.solver.stepSize)).toBe(
      params.ccd.maxSubsteps,
    );
  });

  it('细分后每个子步的位移都小于安全阈值（这正是「不穿透」的保证）', () => {
    const planner = new CcdPlanner();
    const ball = new BallBody(1, 0, R);
    const speed = 9.6; // 满力击球的母球初速量级
    ball.v.set(speed, 0, 0);
    const n = planner.planSubsteps([ball], groups, params.solver.stepSize);
    const perSubstep = (speed * params.solver.stepSize) / n;
    expect(perSubstep).toBeLessThanOrEqual(R * params.ccd.maxTravelFraction + 1e-12);
  });

  it('睡眠球不参与规划（避免被唤醒前就触发细分）', () => {
    const planner = new CcdPlanner();
    const ball = new BallBody(1, 0, R);
    ball.v.set(50, 0, 0);
    ball.setSleep();
    expect(planner.planSubsteps([ball], groups, params.solver.stepSize)).toBe(1);
    expect(planner.lastPlan.maxSpeed).toBe(0);
  });

  it('TOI 扫描能发现即将发生的撞击', () => {
    const planner = new CcdPlanner();
    const a = new BallBody(1, 0, R);
    const b = new BallBody(2, 1, R);
    a.position.set(0, 0.90625, 0);
    b.position.set(0.2, 0.90625, 0);
    a.v.set(10, 0, 0);
    const t = planner.scanEarliestToi([a, b], groups, params.solver.stepSize);
    // 间隙 = 0.2 − 0.0525 = 0.1475，速度 10 → t ≈ 0.01475 s
    expect(t).toBeGreaterThan(0);
    expect(t).toBeCloseTo(0.01475, 6);
  });
});

describe('休眠能量阈值（docs/06 §6.2 的 NaN 补全）', () => {
  it('默认参数下 minEnergy = 0.003', () => {
    const e = computeSleepEnergies(19, 0.0167, 0.3);
    expect(e.minEnergy).toBe(0.003);
  });

  it('maxEnergy = 4.5 × min、wakeUpEnergy = 1.4 × min', () => {
    const e = computeSleepEnergies(19, 0.0167, 0.3);
    expect(e.maxEnergy).toBeCloseTo(0.0135, 12);
    expect(e.wakeUpEnergy).toBeCloseTo(0.0042, 12);
  });

  it('重力或步长变化会改变阈值（原版在 stepSize setter 里重算）', () => {
    const a = computeSleepEnergies(19, 0.0167, 0.3);
    const b = computeSleepEnergies(9.81, 0.0167, 0.3);
    expect(b.minEnergy).toBeLessThan(a.minEnergy);
  });
});

describe('Vec3 的 TOI 输入不被污染', () => {
  it('computeSSToi 复用临时向量但结果只依赖入参', () => {
    const a = new BallBody(1, 1, 0.1);
    const b = new BallBody(2, 1, 0.1);
    a.position.set(0, 0, 0).copy(new Vec3(0, 0, 0));
    b.position.set(1, 0, 0);
    a.v.set(1, 0, 0);
    const t1 = computeSSToi(a, b, 2);
    const t2 = computeSSToi(a, b, 2);
    expect(t1).toBe(t2);
    // 入参对象的字段不该被改写
    expect(a.v.x).toBe(1);
    expect(b.position.x).toBe(1);
  });
});
