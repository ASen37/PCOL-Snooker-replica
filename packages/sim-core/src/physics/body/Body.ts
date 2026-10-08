import { Mat3 } from '../../math/Mat3.js';
import { Vec3 } from '../../math/Vec3.js';

/**
 * 刚体基类。
 *
 * 来源：docs/06 §3、§9.3
 *
 * ⚠️ TODO(M2)：`serialize` / `deserialize` 尚未实现。
 *    实现时**必须**处理原版的一个缺陷：`ri.serialize` 中有
 *    `t.push(-1 - Math.floor(10 * Math.random()))` 这样的随机哨兵值，
 *    它会让「保存 → 还原」不可复现，破坏预测器与关键帧回放。
 *    正确做法见下方 `SERIALIZE_SENTINEL`。
 */
export abstract class Body {
  /** 唯一标识 */
  uid = 0;
  /** 是否参与模拟 */
  active = true;

  position = new Vec3();
  /** 线速度 */
  v = new Vec3();
  /** 角速度 */
  w = new Vec3();

  mass = 1;
  invMass = 1;
  readonly invInertia = new Mat3();

  /**
   * 逆转动惯量的**标量**形式。
   *
   * 球体各向同性，`I = 2/5 · m · r²`，所以 `I⁻¹` 是标量，
   * 求解器不必做矩阵运算。多面体（静态）恒为 0。
   * `invInertia` 矩阵保留是给未来非球形刚体用的。
   */
  invInertiaScalar = 0;

  restitution = 0;
  friction = 0;

  collisionGroup = 1;
  collisionMask = 0;

  /** CCD 轮次计数 */
  cdRound = 0;
  /** 速度变更计数（用于缓存失效） */
  vChangedCount = 0;
  /** 休眠状态 */
  isSleeping = 0;
  /** 速度平方（性能优化：避免重复开方） */
  vSq = 0;

  /** 是否可以序列化（不可序列化的对象跳过状态保存） */
  serializable = true;

  constructor(uid = 0) {
    this.uid = uid;
  }

  /** 每步之后更新派生量（vSq 等） */
  abstract updateDerived(): void;
}

/**
 * 序列化哨兵值。
 *
 * 🔴 对应原版 `ri.serialize` 的随机兜底缺陷（docs/10 §5.3）。
 * 必须是一个**不可能与合法 uid 冲突**的确定性常量，绝不能是随机数。
 * 选用负值，因为 uid 为正整数。
 */
export const SERIALIZE_SENTINEL = -1;
