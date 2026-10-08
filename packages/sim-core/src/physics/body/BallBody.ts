import { getParams } from '../../params.js';
import { Vec3 } from '../../math/Vec3.js';
import { Body, SERIAL_TAG_BALL } from './Body.js';

/**
 * 球刚体。
 *
 * 来源：docs/06 §3.1；朝向与转动惯量于 2026-10 从 `1.chunk.js` 核对。
 *
 * 22 个球（1 母 + 15 红 + 6 彩），全部是程序化生成的球体
 * （场景文件里没有球模型，见 docs/01 §4）。
 */
export class BallBody extends Body {
  /** 球号：0=母球, 1=红, 2=黄, 3=绿, 4=咖啡, 5=蓝, 6=粉, 7=黑 */
  number = 1;

  radius = 0;
  /** 半径平方（运动量与转动惯量都要用） */
  radiusSq = 0;

  /** 是否贴地（滚动摩擦计算的前提） */
  onGround = false;

  /**
   * 球的朝向，用**轴角（rotation vector）**表示：方向 = 转轴，模长 = 转角。
   *
   * ⚠️ 选择轴角而不是四元数，理由有三：
   * 1. 关键帧格式（`trace.ts`）每球只留 3 个分量给姿态，轴角天然契合；
   * 2. 积分极简且确定：`orientation += w · dt`（无需归一化、无除法）；
   * 3. 渲染侧把轴角转四元数是一次 `sin/cos`，成本可忽略。
   * 代价是不适合做长时累加（转角会漂），但每杆开始时朝向会被重置，
   * 单杆内的累积量远达不到会暴露误差的程度。
   */
  readonly orientation = new Vec3();

  constructor(uid = 0, number = 1, radius = 0) {
    super(uid);
    this.number = number;
    this.radius = radius;
    this.radiusSq = radius * radius;
  }

  /**
   * 运动量（休眠判定用）。
   *
   * ⚠️ 与基类不同：球的转动要乘 `radiusSq` 折算成等效线速度平方，
   *    否则「原地高速旋转」的球会被当成静止（docs/06 §6.3）。
   *    原文：`getMotion(){ return this.vSq + this.wSq * this.radiusSq }`
   *
   * ⚠️ 这里**直接算**而不读 `vSq`/`wSq` 缓存：缓存只在 `updateDerived()` /
   *    `updateVProps()` 里刷新，而 `getMotion()` 会在击球后立刻被读到
   *    （此时缓存还是旧值，会出现「刚出杆却显示速度为 0」）。
   *    计算量只有 6 次乘法，用正确性换这点开销是划算的。
   */
  override getMotion(): number {
    return this.v.lengthSq() + this.w.lengthSq() * this.radiusSq;
  }

  /**
   * 子步积分：位置 + **朝向**，其余交给基类。
   *
   * 原文 `orientation.integrate(w, t)` 对应这里的 `orientation += w · dt`。
   */
  override step(dt: number): boolean {
    if (!this.asleep) {
      this.orientation.addScaled(this.w, dt);
    }
    return super.step(dt);
  }

  /** 球的类型标签 */
  protected override get serialTag(): number {
    return SERIAL_TAG_BALL;
  }

  /**
   * 序列化：基类字段 + 球专有字段。
   *
   * ⚠️ 这里**必须与 `deserialize` 的读取顺序严格一致**。
   *    额外分量（相对基类）共 10 个：
   *    orientation(3) + asleep(1) + energy(1) + canSleep(1) + vProp0Dir(3) + vProp0Sq(1)
   *    + onGround(1) = 11 个。
   */
  override serialize(out: number[]): void {
    super.serialize(out);
    out.push(this.orientation.x, this.orientation.y, this.orientation.z);
    out.push(this.asleep ? 1 : 0);
    out.push(this.energy);
    out.push(this.canSleep ? 1 : 0);
    out.push(this.vProp0Dir.x, this.vProp0Dir.y, this.vProp0Dir.z);
    out.push(this.vProp0Sq);
    out.push(this.onGround ? 1 : 0);
  }

  override deserialize(data: readonly number[], offset: number): number {
    let o = super.deserialize(data, offset);
    if (o === offset + 1) return o; // 基类判定为「不参与序列化」
    this.orientation.set(data[o++] ?? 0, data[o++] ?? 0, data[o++] ?? 0);
    this.asleep = data[o++] === 1;
    this.energy = data[o++] ?? 0;
    this.canSleep = data[o++] === 1;
    this.vProp0Dir.set(data[o++] ?? 0, data[o++] ?? 0, data[o++] ?? 0);
    this.vProp0Sq = data[o++] ?? 0;
    this.onGround = data[o++] === 1;
    return o;
  }
}

/**
 * 设置球的摩擦与弹性。
 *
 * 来源：docs/06 §3.1 `setBallFrictionAndRestitution`
 *
 * ⚠️ 默认值来自**活参数**（`getParams()`），因此调参页面改动即刻生效：
 * - 摩擦用 `frictionS`（滑动摩擦，默认 0.01）
 * - 弹性用 `restitution.ball`（默认 0.985）
 */
export function setBallFrictionAndRestitution(
  ball: BallBody,
  friction = getParams().frictionS,
  restitution = getParams().restitution.ball,
): void {
  ball.restitution = restitution;
  ball.friction = friction;
}

/**
 * 按质量与半径设置球的平动/转动惯量。
 *
 * 原文：
 * ```js
 * let c = 1 / (.4 * this.mass * this.radiusSq);
 * this.invInertia.set(c,0,0,0,c,0,0,0,c);
 * ```
 * 即实心球 `I = 2/5 · m · r²` 的逆（这里的 0.4 = 2/5）。
 */
export function setBallMassProperties(ball: BallBody, mass = getParams().ball.mass): void {
  ball.mass = mass;
  ball.invMass = mass > 0 ? 1 / mass : 0;
  ball.invInertiaScalar = mass > 0 && ball.radiusSq > 0 ? 1 / (0.4 * mass * ball.radiusSq) : 0;
}
