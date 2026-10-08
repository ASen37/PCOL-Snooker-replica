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
 * 球杆尖头的默认质量。
 *
 * 🔴 **2026-10 从 `1.chunk.js` 核对出的关键数值**（原骨架写成 10，是错的）：
 * ```js
 * shoot(t, e) { this.tipContact || (this.tipContact = new p(.15)); ... }
 * ```
 * 即 `new TipContact(0.15)`。
 *
 * 这个数直接决定**力度 → 球速**的换算，是手感的核心参数之一：
 * 接触求解里 `j = |v_tip| / (invMass_ball + invMass_tip)`，
 * 而 `invMass_tip = 1/0.15 = 6.667`、`invMass_ball = 1/1.5 = 0.667`，
 * 所以球获得的初速是尖头速度的 `0.667 / 7.333 = 1/11`。
 */
export const DEFAULT_TIP_MASS = 0.15;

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

  constructor(mass = DEFAULT_TIP_MASS) {
    super(-2);
    this.serializable = false;
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.invInertia.zero();
    this.invInertiaScalar = 0;
  }

  override updateDerived(): void {
    this.vSq = this.v.lengthSq();
    this.wSq = 0;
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
   *
   * 质量默认 `DEFAULT_TIP_MASS = 0.15`（原版 `new TipContact(.15)`）。
   */
  override bj = new TipBody();

  constructor() {
    super();
    /**
     * 🔴 尖头接触的固定弹性与摩擦（原版 `TipContact` 构造函数里写死的两个值）：
     * - `restitution = 0`：出杆不反弹（球杆不会把球「弹」回去）
     * - `friction = 0.9`：**极高**，这是塞杆（侧旋/高低杆）能产生的唯一来源
     *
     * ⚠️ 球-球与球-面的 μ 只有 0.01 / 0.039 量级，
     *    如果尖头也用这个量级，母球几乎不会获得旋转，拉杆与跟进会完全失效。
     */
    this.restitution = 0;
    this.friction = 0.9;
  }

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

  /** 尖头接触是一次瞬时冲量，不做穿透分离 */
  override getOverlap(): number {
    return 0;
  }
}
