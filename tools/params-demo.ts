/**
 * 调参页面的实时预览：**简化**物理沙盒。
 *
 * ## ⚠️ 这不是游戏物理引擎
 *
 * 完整的物理引擎在 `packages/sim-core`（岛式接触求解 + CCD + 休眠），
 * 目前还只有骨架（M2 未开工）。本文件是一个**刻意简化**的预览：
 *
 * | 本预览 | 真正的引擎 |
 * |---|---|
 * | 单个球 + 四面墙 | 22 个球 + 60 个库边面（多边形）+ 袋道 |
 * | 圆-线段碰撞 | 球-球 + 球-面（平面多边形）接触池 |
 * | 单次顺序求解 | 岛式接触求解（连通分量 + 脉冲迭代） |
 * | 无 CCD | TOI 栈防高速穿透 |
 *
 * **它的唯一职责**：让调参时能立刻看出参数往哪个方向变化，
 * 而不是替玩家评估手感。真正的手感评估要等 M2 完成后在游戏里做。
 *
 * ## 它真实读取的参数
 *
 * 全部来自 `getParams()`，所以改一个数预览立刻变：
 * - `gravity.y`              球的下落加速度
 * - `restitution.sidehard`   撞墙回弹（这是最直观的一个）
 * - `frictionS`              滚动摩擦（球滚多久停下）
 * - `airAngularDamping`      角速度衰减
 * - `solver.stepSize`        每步时长（影响模拟精度与速度）
 * - `ball.radius`            球半径
 * - `sleep.baseSleepBias`    判定「已停止」的阈值
 */
import { getParams } from '@pcol/sim-core';

export interface DemoBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 角速度（仅用于视觉旋转） */
  spin: number;
}

export interface DemoStats {
  /** 累计撞墙次数 */
  bounces: number;
  /** 从发射到停止经过的模拟时间（秒） */
  settleTime: number;
  /** 是否已停止 */
  settled: boolean;
  /** 已推进的物理步数 */
  steps: number;
}

/** 沙盒世界尺寸（米）。刻意做小，让球在屏幕上够大、看得清。 */
const WORLD = { w: 1.6, h: 0.9 };

/**
 * 简化沙盒。
 *
 * 内部用**真实引擎的固定步长**推进，所以改 `solver.stepSize` 会同时改变
 * 精度与「看起来的模拟速度」——这一点与原版行为一致。
 */
export class DemoWorld {
  ball: DemoBall = { x: WORLD.w * 0.25, y: WORLD.h * 0.5, vx: 0, vy: 0, spin: 0 };
  stats: DemoStats = { bounces: 0, settleTime: 0, settled: true, steps: 0 };

  private accumulator = 0;

  get worldWidth(): number {
    return WORLD.w;
  }

  get worldHeight(): number {
    return WORLD.h;
  }

  /** 用当前参数给球一个初始速度（「发射」按钮） */
  launch(): void {
    const p = getParams();
    this.ball.x = WORLD.w * 0.2;
    this.ball.y = WORLD.h * 0.7;
    // 初速与球质量无关（真实台球里出杆速度由杆决定）
    this.ball.vx = 2.6;
    this.ball.vy = -1.1;
    this.ball.spin = 12;
    this.stats = { bounces: 0, settleTime: 0, settled: false, steps: 0 };
    this.accumulator = 0;
    void p;
  }

  /** 复位（球停在中间，不动） */
  resetPose(): void {
    this.ball = { x: WORLD.w * 0.25, y: WORLD.h * 0.5, vx: 0, vy: 0, spin: 0 };
    this.stats = { bounces: 0, settleTime: 0, settled: true, steps: 0 };
    this.accumulator = 0;
  }

  /**
   * 推进给定的真实时间。
   *
   * 用固定步长累加器（与原版 World.step 同构），
   * 并受 `solver.maxSteps` 限制单次最大子步数。
   */
  advance(deltaSeconds: number): void {
    const p = getParams();
    const dt = p.solver.stepSize;
    const maxSteps = p.solver.maxSteps;

    this.accumulator += deltaSeconds;
    let n = 0;
    while (this.accumulator >= dt && n < maxSteps) {
      this.stepOnce(dt);
      this.accumulator -= dt;
      n++;
    }
  }

  /** 单个物理子步（简化版：重力 → 位置 → 墙面碰撞 → 摩擦 → 休眠判定） */
  private stepOnce(dt: number): void {
    const p = getParams();
    const b = this.ball;
    const r = p.ball.radius;

    if (this.stats.settled) return;

    // ---- 1. 重力 ----
    b.vy += p.gravity.y * dt;

    // ---- 2. 空气角阻尼 ----
    b.spin *= p.airAngularDamping;

    // ---- 3. 位置 ----
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // ---- 4. 墙面碰撞（用不同弹性系数区分，便于对比） ----
    const minX = r;
    const maxX = WORLD.w - r;
    const minY = r;
    const maxY = WORLD.h - r;

    // 左右墙用「硬库边」弹性
    if (b.x < minX) {
      b.x = minX + (minX - b.x);
      b.vx = Math.abs(b.vx) * p.restitution.sidehard;
      this.stats.bounces++;
    } else if (b.x > maxX) {
      b.x = maxX - (b.x - maxX);
      b.vx = -Math.abs(b.vx) * p.restitution.sidehard;
      this.stats.bounces++;
    }

    // 上下墙用「台面」弹性（球落下时的回弹）
    if (b.y < minY) {
      b.y = minY + (minY - b.y);
      b.vy = Math.abs(b.vy) * p.restitution.ground;
      this.stats.bounces++;
    } else if (b.y > maxY) {
      b.y = maxY - (b.y - maxY);
      b.vy = -Math.abs(b.vy) * p.restitution.ground;
      this.stats.bounces++;
    }

    // ---- 5. 滚动摩擦（与原版 World.integrateVelocity 同构的算法） ----
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 0) {
      const frictionForce = p.frictionS * p.ball.mass * Math.abs(p.gravity.y);
      const decel = Math.min(frictionForce / p.ball.mass, speed / dt);
      const k = Math.max(0, 1 - (decel / speed) * dt);
      b.vx *= k;
      b.vy *= k;
    }

    // ---- 6. 休眠判定（简化版；原版有完整的能量阈值体系，见 docs/06 §6.3） ----
    const newSpeed = Math.hypot(b.vx, b.vy);
    const sleepThreshold = p.sleep.baseSleepBias * 0.05;
    if (newSpeed < sleepThreshold) {
      b.vx = 0;
      b.vy = 0;
      this.stats.settled = true;
    }

    this.stats.steps++;
    this.stats.settleTime += dt;
  }
}
