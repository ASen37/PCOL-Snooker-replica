/**
 * TOI（Time of Impact）数学。
 *
 * 来源：docs/06 §7.2（原文伪码逐项对照）
 *
 * ## 这两个函数在架构里的位置
 *
 * `docs/06` §7.1 描述原版用「TOI 栈」把子步切到撞击瞬间。本复刻的 CCD 采用
 * **保守推进（conservative advancement）+ 子步细分** 实现（见 `PendingStack`），
 * 原因是原版的 TOI 栈要求把 `step2 / updateSPToi / updateSSToi / ball.step`
 * 四者按精确顺序交织，逆向资料只覆盖了其中一部分，照抄风险高于收益。
 *
 * 但 TOI 的**数学本身**是有价值的、且原版伪码完整：既用于
 * **判定某个子步是否安全**（有没有 TOI 落在子步内部），
 * 也是 `M4a` 客户端瞄准预测线做「最早撞击点」的现成工具。
 *
 * ⚠️ 约定：
 * - 返回 `-1` 表示「在 `maxTime` 内不会发生撞击」
 * - 返回 `0` 表示「当前已经接触」
 * - 否则返回撞击发生的时刻（秒，`0 < t <= maxTime`）
 */
import { Vec3 } from '../../math/Vec3.js';
import type { BallBody } from '../body/BallBody.js';
import type { PolyBody } from '../body/PolyBody.js';

/** 复用的临时向量（避免每步分配，见 docs/10 §3.3） */
const _ssRelV = new Vec3();
const _ssRelPos = new Vec3();

/**
 * 球-球 TOI。
 *
 * 解二次方程 `|relPos + relV · t|² = r²`，取**最早**的正根（即首次接触）。
 *
 * ⚠️ 只考虑匀速运动：子步内速度变化（重力）被忽略，所以结果偏保守——
 *    对本用途（判断子步是否安全）足够，因为子步本身很短。
 */
export function computeSSToi(
  a: BallBody,
  b: BallBody,
  maxTime: number,
  relV: Vec3 = _ssRelV,
  relPos: Vec3 = _ssRelPos,
): number {
  relV.subVectors(a.v, b.v);
  relPos.subVectors(a.position, b.position);

  const r = a.radius + b.radius;
  const qa = relV.dot(relV);
  if (qa <= 0) {
    // 相对静止：已经重叠则 t=0，否则永不接触
    return relPos.lengthSq() <= r * r ? 0 : -1;
  }

  const qb = 2 * relPos.dot(relV);
  const qc = relPos.lengthSq() - r * r;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return -1;

  const t = (-qb - Math.sqrt(disc)) / (2 * qa);
  if (t < 0) return -1;
  return t <= maxTime ? t : -1;
}

/**
 * 球-面 TOI。
 *
 * 只用平面距离（与 docs/06 §7.2 一致）——多边形边界由接触检测阶段的
 * 最近点判定负责，TOI 这一层只做「会不会撞上这张平面」的粗筛。
 */
export function computeSPToi(ball: BallBody, poly: PolyBody, maxTime: number): number {
  const n = poly.normal;
  const d = poly.distanceFromPointToPlane(ball.position);
  const vn = ball.v.x * n.x + ball.v.y * n.y + ball.v.z * n.z;

  // 已经在面内侧（穿透侧）且正在远离 → 不会再次接触
  if (d < 0 && vn >= 0) return -1;
  if (vn === 0) return -1;

  const t = -(d - ball.radius) / vn;
  if (t < 0) return -1;
  return t <= maxTime ? t : -1;
}
