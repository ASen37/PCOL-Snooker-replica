import type { BallBody } from '../body/BallBody.js';
import { Body } from '../body/Body.js';
import { Contact } from './Contact.js';

/**
 * `strokeVars` 是**8 元素数组**。
 *
 * 来源：docs/10 §7.3（已核验）
 *
 * ```
 * [0..2] 球杆尖头位置   tipX, tipY, tipZ
 * [3..5] 击球方向       dirX, dirY, dirZ
 * [6]    力度           power（由 getStrokeSpdWithPower 算出）
 * [7]    尖头半径       tipRadius（0.005）
 * ```
 *
 * 由 FPC 的 `getStrokeVars()` 提供，其中只覆写 `[6]`，其余在瞄准过程中同步更新。
 *
 * ⚠️ 联机协议**不直接传这个数组**（docs/10 §7.3）：
 *    只传语义参数（power / spin / aim），由服务端用已知球杆几何 + 当前母球位置重建它，
 *    以避免客户端用畸形几何数组注入任意冲量。
 */
export interface StrokeVars extends ArrayLike<number> {
  0: number; 1: number; 2: number; // 尖头位置
  3: number; 4: number; 5: number; // 击球方向
  6: number;                        // 力度
  7: number;                        // 尖头半径
  length: 8;
}

/** 创建一个空的 strokeVars（8 元素） */
export function createStrokeVars(): number[] {
  return [0, 0, 0, 0, 0, 0, 0, 0];
}

/**
 * 虚拟的球杆尖头物体。
 *
 * 来源：docs/06 §4.5
 *
 * 关键特性：`invInertia` 为**零矩阵**——尖头不转动，
 * 所以它只施加平动冲量，不会给球带来旋转。
 */
class TipBody extends Body {
  /** 尖头半径（默认取 stickAlpha 的 tipRadius，见 docs/07 §7.5） */
  radius = 0.005;

  constructor() {
    super(-2);
    this.serializable = false;
    this.mass = 10;
    this.invMass = 1 / 10;
    this.invInertia.zero();
    this.restitution = 0;
    this.friction = 0.9;
  }

  override updateDerived(): void {
    this.vSq = this.v.lengthSq();
  }
}

/**
 * 球杆尖头接触。
 *
 * 来源：docs/06 §4.5
 *
 * 原文对应 `resetTip(ball, strokeVars)`：
 * ```js
 * this.bi = ball;
 * this.bj.radius = strokeVars[7];
 * this.bj.v.set(strokeVars[3], strokeVars[4], strokeVars[5]).scale(strokeVars[6]);
 * this._normal.set(
 *     ball.position.x - strokeVars[0],
 *     ball.position.y - strokeVars[1],
 *     ball.position.z - strokeVars[2]
 * ).normalize();
 * ```
 */
export class TipContact extends Contact {
  override isSS = false;

  /**
   * 虚拟球体（代表球杆尖头）。
   * 弹性 0、摩擦 0.9 定义在 TipBody 上（docs/06 §4.5）。
   */
  override bj = new TipBody();

  resetTip(ball: BallBody, strokeVars: StrokeVars): void {
    this.bi = ball;
    this.idi = ball.uid;
    this.idj = this.bj.uid;

    // `bj` 的声明类型已是 TipBody，这里直接取半径即可
    this.bj.radius = strokeVars[7];
    this.bj.v.set(strokeVars[3], strokeVars[4], strokeVars[5]).scale(strokeVars[6]);

    this._normal
      .set(
        ball.position.x - strokeVars[0],
        ball.position.y - strokeVars[1],
        ball.position.z - strokeVars[2],
      )
      .normalize();

    this.updateForceArm();
  }

  override updateForceArm(): void {
    this._armLenI = this.bi.radius;
    this._armI.scaleVector(-this._armLenI, this._normal);
  }
}
