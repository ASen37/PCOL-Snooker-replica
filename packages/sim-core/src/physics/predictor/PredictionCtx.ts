import { Vec3 } from '../../math/Vec3.js';
import { PREDICTOR } from '../constants.js';
import type { BallBody } from '../body/BallBody.js';

/**
 * 轨迹预测上下文。
 *
 * 来源：docs/06 §8.1
 *
 * ⚠️ 对 CS 架构的关键约束（docs/10 §7.4）：
 *    预测器**只读**本地已知球位、算完即丢弃，因此**可以留在客户端**用于瞄瞄准辅助线，
 *    不破坏「服务端权威」模型。但客户端**绝不能**把预测结果当作真实结果渲染到球位。
 */
export class PredictionCtx {
  /** 预测起始位置（母球初始位置） */
  readonly p0 = new Vec3();
  /** 第一次撞击位置 */
  readonly p1 = new Vec3();
  /** 目标球位置（如有撞击） */
  readonly p2 = new Vec3();
  /** 当前母球位置（每步更新） */
  readonly cue = new Vec3();

  /** 母球最终速度平方 */
  cueVSq = 0;
  /** 撞击前母球速度 */
  readonly impactV1 = new Vec3();
  /** 目标球位置 */
  readonly target = new Vec3();
  /** 目标球最终速度平方 */
  targetVSq = 0;
  /** 目标球号 */
  targetNumber = 0;

  /** 母球引用 */
  private b1: BallBody | null = null;
  /** 目标球引用（如有） */
  private b2: BallBody | null = null;

  impactOccured = false;
  hasImpactTarget = false;

  /**
   * 进入预测前两个球的碰撞掩码。
   *
   * ⚠️ 必须**原样保存并恢复**。原版 `onPredictionEnd` 把掩码写死成 `0`
   *    （原版约定「0 = 全部组」）；本实现的约定是**位掩码**
   *    （`0` = 不与任何组碰撞，默认值是 14 = ground|side|tunnel）。
   *    照抄原版的 `= 0` 会让母球在预测结束后**穿过所有东西**。
   */
  private b1Mask = 0;
  private b2Mask = 0;

  get cueBall(): BallBody | null {
    return this.b1;
  }

  onPredictionStart(ball: BallBody): void {
    this.b1 = ball;
    this.b2 = null;
    this.impactOccured = false;
    this.hasImpactTarget = false;
    this.b1Mask = ball.collisionMask;
    this.p0.copy(ball.position);
    this.cue.copy(this.p0);
  }

  /** 返回本步走过的距离（原版用它累计预测时间） */
  onStepped(): number {
    if (!this.b1) return 0;
    const d = this.cue.distanceTo(this.b1.position);
    this.cue.copy(this.b1.position);
    return d;
  }

  onImpact(targetBall: BallBody | null): void {
    if (!this.b1) return;
    this.impactOccured = true;
    this.p1.copy(this.b1.position);
    this.b1.collisionMask = PREDICTOR.collisionMask; // 预测期：只检测库边与袋道
    if (targetBall) {
      this.hasImpactTarget = true;
      this.b2 = targetBall;
      this.b2Mask = targetBall.collisionMask;
      this.p2.copy(targetBall.position);
      targetBall.collisionMask = PREDICTOR.collisionMask;
      this.targetNumber = targetBall.number;
    }
  }

  onPredictionEnd(): void {
    if (this.b1) {
      this.cueVSq = this.b1.vSq;
      this.b1.collisionMask = this.b1Mask;
    }
    if (this.b2) {
      this.target.copy(this.b2.position);
      this.targetVSq = this.b2.vSq;
      this.b2.collisionMask = this.b2Mask;
    }
  }
}
