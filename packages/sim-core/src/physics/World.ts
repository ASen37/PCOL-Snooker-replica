import type { Vec3 } from '../math/Vec3.js';
import { getParams } from '../params.js';
import type { BallBody } from './body/BallBody.js';
import type { PolyBody, PolyGroup } from './body/PolyBody.js';
import { PendingStack } from './ccd/PendingStack.js';
import { PredictionCtx } from './predictor/PredictionCtx.js';
import { IslandManager } from './solver/IslandManager.js';
import { Solver } from './solver/Solver.js';

/** 一次击球后的模拟结果（供规则判定与关键帧记录使用） */
export interface SimulatorResult {
  /** 母球碰到的球数 */
  nKissed: number;
  /** 首个被母球击中的球的下标（0 表示未击中任何球） */
  firstKissIndex: number;
  /** 入袋球的下标列表 */
  pottedIndices: number[];
  /** 出界球的下标列表 */
  outOfBoundsIndices: number[];
}

/**
 * 物理世界。
 *
 * 来源：docs/06 §9、§10
 *
 * 主循环（固定步长 1/60 秒）：
 * ```
 * step(deltaTime)
 *   accumulator += deltaTime
 *   while accumulator >= stepSize && nSteps < maxSteps:
 *       internalStep(stepSize)
 *       accumulator -= stepSize
 * ```
 *
 * internalStep 七步（docs/06 §9.1）：
 *   1. 积分速度（重力 + 阻尼 + 地面摩擦）
 *   2. 位置更新
 *   3. 碰撞检测
 *   4. CCD（TOI 处理）
 *   5. 岛式求解
 *   6. 休眠检测
 *   7. 出界检测
 *
 * ⚠️ CS 架构注意（docs/10 §5.2）：
 *    这个类**只跑在服务端**（以及单机模式的本地 server）。
 *    客户端不跑权威物理，只播放服务端下发的关键帧。
 *    客户端的瞄准预测线走 `predict()`，但结果仅用于显示。
 */
export class World {
  readonly balls: BallBody[] = [];
  readonly meshBody: PolyGroup[] = [];

  private readonly islandManager: IslandManager;
  private readonly solver = new Solver();
  private readonly pendingStack = new PendingStack();
  readonly predictionCtx = new PredictionCtx();

  /**
   * 固定步长（秒）。
   *
   * ⚠️ 用 getter 而不是字段：调参页面可以在运行时改动步长，
   *    字段会在构造时定格，getter 才能反映「活参数」。
   */
  get stepSize(): number {
    return getParams().solver.stepSize;
  }
  private accumulator = 0;

  /** 上一次步进中「球被唤醒」的次数（调参用，见 docs/08 §2.4 的调试面板指标） */
  nAwakened = 0;

  constructor(maxBodies = 64) {
    this.islandManager = new IslandManager(maxBodies);
    Solver.sharedInstance = this.solver;
  }

  /** 物理世界主循环；返回本帧执行的子步数 */
  step(deltaTime: number): number {
    this.accumulator += deltaTime;
    const { stepSize, maxSteps } = getParams().solver;
    let nSteps = 0;
    while (this.accumulator >= stepSize && nSteps < maxSteps) {
      this.internalStep();
      this.accumulator -= stepSize;
      nSteps++;
    }
    return nSteps;
  }

  /**
   * 单个物理子步。
   *
   * ⚠️ TODO(M2)：按 docs/06 §9.1 的七步逐项实现。
   *    当前只有积分与位置更新两步的骨架。
   */
  internalStep(): void {
    this.integrateVelocity();
    this.integratePosition();
    // TODO(M2): 3. 碰撞检测      (docs/06 §9.2)
    // TODO(M2): 4. CCD TOI 处理  (this.pendingStack.step2)
    // TODO(M2): 5. 岛式求解      (this.solver.solveList)
    // TODO(M2): 6. 休眠检测      (docs/06 §6.3)
    // TODO(M2): 7. 出界检测      (outOfBoundsHandler)
  }

  /** 第 1 步：积分速度（重力 + 阻尼 + 摩擦） */
  private integrateVelocity(): void {
    const dt = this.stepSize;
    const g = getParams().gravity;
    const airDamping = getParams().airAngularDamping;
    for (const ball of this.balls) {
      if (ball.isSleeping) continue;

      // 重力
      ball.v.x += g.x * dt;
      ball.v.y += g.y * dt;
      ball.v.z += g.z * dt;

      // 空气阻尼
      ball.w.scale(airDamping);

      // 地面摩擦（滚动阻力）
      if (ball.onGround) {
        const speed = ball.v.length();
        if (speed > 0) {
          const frictionForce = ball.friction * ball.mass * Math.abs(g.y);
          const decel = Math.min(frictionForce / ball.mass, speed / dt);
          ball.v.scale(Math.max(0, 1 - (decel / speed) * dt));
        }
      }
      ball.updateDerived();
    }
  }

  /** 第 2 步：位置更新（角速度不直接改变位置，纯滚动由摩擦体现） */
  private integratePosition(): void {
    const dt = this.stepSize;
    for (const ball of this.balls) {
      if (ball.isSleeping) continue;
      ball.position.addScaled(ball.v, dt);
    }
  }

  /**
   * 碰撞检测。
   *
   * 来源：docs/06 §9.2
   * - 球-球：O(n²)，n = 22，完全可接受
   * - 球-面：先用包围球快速排斥，再做「球心到平面距离」精确判定
   *
   * ⚠️ TODO(M2)：实现并把接触加入 islandManager。
   */
  detectContacts(): void {
    const balls = this.balls;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b) continue;
        const rSum = a.radius + b.radius;
        if (a.position.distanceToSquared(b.position) < rSum * rSum) {
          // TODO(M2): 从 ContactPool 取 SSContact 并 resetWithBiBj(a, b)
        }
      }
    }
    // TODO(M2): 球-面检测（包围球排斥 + 平面距离判定）
  }

  /**
   * 击球：给母球施加球杆尖头的冲量。
   *
   * 来源：docs/06 §9.3 与 `1.chunk.js` 偏移 ≈274358：
   * ```js
   * stroke(t) { this.clearResult(); this._world.shoot(this._world.balls[0], t); ... }
   * ```
   *
   * @param cueBall 母球
   * @param tipPos 尖头位置
   * @param direction 击球方向（单位向量）
   * @param power 力度（0..1）
   */
  shoot(cueBall: BallBody, tipPos: Readonly<Vec3>, direction: Readonly<Vec3>, power: number): void {
    void cueBall;
    void tipPos;
    void direction;
    void power;
    throw new Error('World.shoot 尚未实现（M2）');
  }

  /**
   * 轨迹预测（最多 70 步 / maxTime 秒）。
   *
   * 来源：docs/06 §8.2（原文伪码）
   *
   * ⚠️ 实现时必须注意原版 `predict()` 伪码的一个**翻译瑕疵**（docs/06 §10.3 / docs/10 §10.3）：
   *    原文用**同一个变量**保存与恢复 `touchPresolveHandler` / `outOfBoundsHandler`，
   *    照抄会导致预测一次后永久禁用前处理与出界回调。
   *    正确做法是**用不同变量**保存与恢复（见下方 TODO 注释）。
   */
  predict(cueBall: BallBody, maxTime = getParams().predictor.maxTime): PredictionCtx {
    void cueBall;
    void maxTime;
    throw new Error('World.predict 尚未实现（M2）');
  }

  /**
   * 保存物理状态到内部缓冲。
   *
   * 🔴 实现硬要求（docs/10 §5.3）：序列化必须**完全确定**。
   *    原版 `ri.serialize` 里有 `t.push(-1 - Math.floor(10 * Math.random()))`，
   *    用随机数填不可序列化对象的哨兵值——必须改成 `SERIALIZE_SENTINEL`（见 body/Body.ts）。
   */
  save(): void {
    throw new Error('World.save 尚未实现（M2）');
  }

  /** 从缓冲还原物理状态（预测器与状态快照的基础） */
  restore(): void {
    throw new Error('World.restore 尚未实现（M2）');
  }
}

export { IslandManager, PendingStack, PredictionCtx, Solver };
export type { PolyBody };
