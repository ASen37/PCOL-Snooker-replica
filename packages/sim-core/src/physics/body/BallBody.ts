import { Body } from './Body.js';

/**
 * 球刚体。
 *
 * 来源：docs/06 §3.1
 *
 * 22 个球（1 母 + 15 红 + 6 彩），全部是程序化生成的球体
 * （场景文件里没有球模型，见 docs/01 §4）。
 */
export class BallBody extends Body {
  /** 球号：0=母球, 1=红, 2=黄, 3=绿, 4=咖啡, 5=蓝, 6=粉, 7=黑 */
  number = 1;

  radius = 0;

  /** 是否贴地（摩擦力计算的前提） */
  onGround = false;

  constructor(uid = 0, number = 1, radius = 0) {
    super(uid);
    this.number = number;
    this.radius = radius;
  }

  override updateDerived(): void {
    this.vSq = this.v.lengthSq();
  }

  /** 运动量（休眠判定用，docs/06 §6.3） */
  getMotion(): number {
    return this.vSq;
  }
}

/**
 * 球-球弹性统一设为 0.985，摩擦设为 0.01。
 *
 * 来源：docs/06 §3.1 `setBallFrictionAndRestitution`
 */
export function setBallFrictionAndRestitution(ball: BallBody, friction = 0.01, restitution = 0.985): void {
  ball.restitution = restitution;
  ball.friction = friction;
}
