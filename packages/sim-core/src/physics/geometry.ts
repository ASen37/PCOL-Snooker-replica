/**
 * 碰撞几何工具：凸平面多边形的最近点。
 *
 * ## 为什么必须有这个文件（M2 的关键点）
 *
 * `docs/06` §9.2 的球-面检测伪码只写了「球心到平面的距离 < 球半径」，
 * 并把 `contactPoint` 当成已知量传进去——**接触点的计算被省略了**。
 *
 * 如果只判平面距离，会出现两种错误：
 * 1. **幽灵接触**：球明明在多边形之外（例如贴着袋口、已经越过库边端点），
 *    只要它离该面所在**平面**足够近，就会被判成碰撞。
 *    典型症状是「球在袋口附近被一股看不见的力弹开」。
 * 2. **边角漏判**：球从多边形边缘/顶点方向逼近时，真正的最近点在**边上**，
 *    而平面投影点落在面外，距离算错。
 *
 * 所以这里做的是**几何正确**的版本：先在平面内判断投影点是否落在多边形内，
 * 落在内部 → 最近点就是投影点；落在外部 → 最近点取所有边上距离最小的点。
 *
 * ## 数据约定（见 meshLoader.ts）
 *
 * - 面法线 `normal` **直接信任 JSON**，不要用绕序叉积推导（绕序是 CW）
 * - 边法线 `edge.vab` 已按「背离面中心」校正，因此
 *   **点在多边形内 ⟺ 对所有边都有 `(p − v0) · edgeNormal ≤ 0`**
 */
import { Vec3 } from '../math/Vec3.js';
import type { PolyBody } from './body/PolyBody.js';

/** 复用临时向量，避免每步分配（确定性要求，见 docs/10 §3.3） */
const _proj = new Vec3();
const _d = new Vec3();
const _ab = new Vec3();
const _ap = new Vec3();
const _candidate = new Vec3();

/**
 * 点到线段的最近点。
 *
 * @param p 目标点
 * @param a 线段起点
 * @param b 线段终点
 * @param out 写入最近点
 */
export function closestPointOnSegment(
  p: Readonly<Vec3>,
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  out: Vec3,
): Vec3 {
  _ab.subVectors(b, a);
  const abLenSq = _ab.lengthSq();
  if (abLenSq <= 0) return out.copy(a);

  _ap.subVectors(p, a);
  // 把参数 t 夹到 [0, 1]：线段外则退化为端点
  let t = _ap.dot(_ab) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  return out.copy(a).addScaled(_ab, t);
}

/**
 * 点是否落在凸多边形内（含边界）。
 *
 * 依赖边法线朝外这一约定；判定时把点先投影到面所在平面上，
 * 所以对「略微离开平面」的点同样有效。
 */
export function isPointInsidePolygon(poly: PolyBody, point: Readonly<Vec3>): boolean {
  const edges = poly.edges;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    _d.subVectors(point, e.v0);
    if (_d.dot(e.vab) > 0) return false;
  }
  return true;
}

/**
 * 多边形上离 `point` 最近的点。
 *
 * @param poly 凸平面多边形
 * @param point 查询点（通常是球心）
 * @param out 写入最近点
 * @returns 最近点到 `point` 的距离
 */
export function closestPointOnPolygon(poly: PolyBody, point: Readonly<Vec3>, out: Vec3): number {
  // 1. 投影到面所在平面
  const signedDist = poly.distanceFromPointToPlane(point);
  _proj.copy(point).addScaled(poly.normal, -signedDist);

  // 2. 投影点落在多边形内 → 最近点就是它
  if (isPointInsidePolygon(poly, _proj)) {
    out.copy(_proj);
    return Math.abs(signedDist);
  }

  // 3. 落在外面 → 遍历所有边取最近的线段点
  let bestSq = Number.POSITIVE_INFINITY;
  const edges = poly.edges;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    closestPointOnSegment(_proj, e.v0, e.v1, _candidate);
    const dsq = _candidate.distanceToSquared(point);
    if (dsq < bestSq) {
      bestSq = dsq;
      out.copy(_candidate);
    }
  }

  return Math.sqrt(bestSq);
}
