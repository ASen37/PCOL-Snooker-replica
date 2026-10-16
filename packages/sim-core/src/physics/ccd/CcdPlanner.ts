/**
 * CCD（连续碰撞检测）规划器。
 *
 * ## 🔴 2026-11 重写：从「保守推进 + 子步细分」改成**原版的 TOI 切分**
 *
 * 本文件原来是原版 `PendingStack` 的**替代**实现（保守推进 + 均匀子步细分），
 * 理由写在这里的旧注释里：「照抄残缺的时序逻辑，风险远高于收益」。
 * 那个判断有两个后果，都实测到了：
 *
 * 1. **接触只在子步边界上被检测** ⇒ 撞击是在**已经穿透**的位形上解算的。
 *    子步行程 `v·dt/n ≈ 10.91 mm`（`maxTravelFraction = 0.5`，上限 `0.5R`），
 *    而穿透量最大可达这个数。
 * 2. **穿透会把接触法向转掉**：实测帧 B 的切角 `73.9° → 89.6°`，
 *    `targetVSq` 在相邻 `0.0005 rad` 之间跳 170 倍。
 *
 * 现在按原版补齐 TOI 切分（`1.pretty.js:7765-7820` 的 `__internalStep__`）：
 *
 * ```
 * 本物理步 dt
 *   ├─ 速度积分（重力/角阻尼/滚动阻力，整步口径）
 *   ├─ 离散检测（resting 接触）→ solveList(force = true)
 *   ├─ 建 qCDSP（要扫球-面 TOI 的球）/ qCDSS（要扫球-球 TOI 的球）
 *   └─ while (elapsed < dt || qCDSP 非空)：
 *        ① updateSPToi / updateSSToi  →  把新发现的接触压进 PendingStack
 *        ② remaining = PendingStack.step2(remaining, p2a)   // 切到下一个 TOI
 *        ③ p2a 为空 ⇒ ball.step(remaining) 平推到底，结束本步
 *        ④ 否则 ball.step(consumed) → 更新岛 → solveList(force = false)
 * ```
 *
 * 关键性质：`step2` 把 `remaining` 收窄到**受 `tPrecision` 容差的那一批接触的
 * TOI**，所以在第 ④ 步解算冲量时两球**恰好相切、穿透 = 0**——法向也就在
 * 正确的位形上算出，不再被穿透量转过去。
 *
 * ## 本文件现在只剩「扫描」职责
 *
 * 时间轴切分与待定队列在 `PendingStack.ts`；这里的三个 `scan*` 方法负责
 * **发现** TOI（原版 `CCD.updateSSToi / updateSPToi / dSPB`，
 * `1.pretty.js:7213-7234`），逐字对照。
 *
 * ⚠️ `planSubsteps` 与 `scanEarliestToi` **保留但已不在物理主循环里**：
 *    前者是旧实现的度量，现在只用于对照诊断（「如果还用子步细分，本步要切几份」）；
 *    后者是只读的 TOI 扫描，供调参面板与单测使用。
 */
import { Vec3 } from '../../math/Vec3.js';
import { getParams } from '../../params.js';
import type { BallBody } from '../body/BallBody.js';
import type { PolyBody, PolyGroup } from '../body/PolyBody.js';
import type { SSContact } from '../contact/SSContact.js';
import type { SPContact } from '../contact/SPContact.js';
import { computeSPToi, computeSSToi } from './toi.js';

const MAX_VALUE = Number.MAX_VALUE;

/** 复用的临时向量（避免每步分配，见 docs/10 §3.3） */
const _tmpCand = new Vec3();
const _tmpProj = new Vec3();
const _tmpClosest = new Vec3();
const _tmpToClosest = new Vec3();
const _tmpBackVel = new Vec3();
/** `closestPointOnEdges` 与 `pointInPolygon` 各自的 delta（不能共用，两者会嵌套调用） */
const _tmpCpeDelta = new Vec3();
const _tmpPipDelta = new Vec3();

/** 边的起点 / 终点（`meshLoader` 的 `Edge` 用 `v0`/`v1` 存端点，`vab` 存**边法线**） */
type EdgeLike = { v0: Vec3; v1: Vec3; vab: Vec3 };

/**
 * 点到多边形边环的最近点（原地写入 `out`），返回**最近距离**。
 *
 * 原版 `CCD.closestPointOnEdges`（`1.pretty.js:7351`）返回的是**平方距离**：
 * ```js
 * s = t[c], n.subVectors(e, s.va),
 * h = (a = (o = n.dot(s.vab) / s.abDotAb) <= 0 ? s.va
 *        : o >= 1 ? s.vb : r.scaleVector(o, s.vab).add(s.va)).distanceToSq(e),
 * l > h && (l = h, i.copy(a))
 * ```
 * ⚠️ 原版这个函数有**两处**与 `meshLoader` 的数据约定不一致的隐患，这里如实说明：
 *    - 它把 `vab` 当**边向量**用（我们的 `vab` 是边法线）；
 *    - 它用 `va`/`vb` 取端点（我们的字段是 `v0`/`v1`）。
 * 本实现按**本工程的真实数据约定**取端点与边向量（`v1 − v0`），
 * 几何语义与原版完全一致（「点到边环的最近点」），只是取字段的方式不同。
 */
function closestPointOnEdges(poly: PolyBody, point: Readonly<Vec3>, out: Vec3): number {
  let bestSq = MAX_VALUE;
  const edges = poly.edges as unknown as EdgeLike[];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    _tmpCand.subVectors(e.v1, e.v0);
    const abDotAb = _tmpCand.lengthSq();
    const t =
      abDotAb === 0 ? 0 : _tmpCpeDelta.subVectors(point, e.v0).dot(_tmpCand) / abDotAb;
    if (t <= 0) _tmpProj.copy(e.v0);
    else if (t >= 1) _tmpProj.copy(e.v1);
    else _tmpProj.scaleVector(t, _tmpCand).add(e.v0);
    const dSq = _tmpProj.distanceToSquared(point);
    if (bestSq > dSq) {
      bestSq = dSq;
      out.copy(_tmpProj);
    }
  }
  return Math.sqrt(bestSq);
}

/**
 * 点是否在多边形内（原版 `CCD.pointInPolygon`，`1.pretty.js:7328`）。
 *
 * `delta = point − edge.v0`，对每条边取**边法线** `· delta`；
 * 只要符号翻转即判「在外」。
 *
 * ⚠️ 两个工程细节必须写清楚（照抄会崩或判错）：
 * 1. **边法线在 `edge.vab` 里**，不是 `poly.edgeXNormals`。
 *    `meshLoader.buildEdges` 把「边向量」写成 `vab` 字段名，实际存的是
 *    `n × (v1−v0)` 归一化后的**边法线**（并校正为背离面中心）；
 *    而 `poly.edgeXNormals` 从未被填充过（只有 `geometry.isPointInsidePolygon`
 *    那条路径用 `edge.vab`，从没踩到过这个坑）。
 * 2. 因此**边向量要现算** `v1 − v0`（`closestPointOnEdges` 里已经这么做）。
 */
function pointInPolygon(poly: PolyBody, point: Readonly<Vec3>): boolean {
  const edges = poly.edges as unknown as EdgeLike[];
  let side: boolean | null = null;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    _tmpPipDelta.subVectors(point, e.v0);
    const d = e.vab.dot(_tmpPipDelta);
    if (!(side === null || (d > 0 && side === true) || (d <= 0 && side === false))) return false;
    if (side === null) side = d > 0;
  }
  return true;
}

/**
 * 射线-球是否相交（宽筛）。
 *
 * 原版 `CCD.rayIntersect`（`1.pretty.js:7335`）：
 * ```js
 * r = d.subVectors(from, center), a = r.lengthSq() - sumSq, o = r.dot(dir)
 * return !(a > 0 && o > 0) && o * o - a * dirSq >= 0
 * ```
 */
function rayIntersect(
  from: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  dirSq: number,
  center: Readonly<Vec3>,
  sumSq: number,
): boolean {
  const offset = _tmpToClosest.subVectors(from, center);
  const a = offset.lengthSq() - sumSq;
  const o = offset.dot(dir);
  if (a > 0 && o > 0) return false;
  return o * o - a * dirSq >= 0;
}

/**
 * 射线-球最早交点时刻。
 *
 * 原版 `CCD.pRaySphereToi`（`1.pretty.js:7341`）：
 * ```js
 * r = offset.dot(dir), o = offsetSq - sumSq
 * if (o > 0 && r > 0) return Number.MAX_VALUE
 * h = r*r - dirSq*o
 * if (h <= 0) return Number.MAX_VALUE
 * c = (-r - sqrt(h)) / dirSq
 * c < EPSILON && (c = 0)
 * ```
 */
function raySphereToi(
  dir: Readonly<Vec3>,
  dirSq: number,
  offset: Readonly<Vec3>,
  offsetSq: number,
  sumSq: number,
): number {
  const proj = offset.dot(dir);
  const c = offsetSq - sumSq;
  if (c > 0 && proj > 0) return MAX_VALUE;
  const disc = proj * proj - dirSq * c;
  if (disc <= 0) return MAX_VALUE;
  let t = (-proj - Math.sqrt(disc)) / dirSq;
  if (t < 1e-10) t = 0;
  return t;
}

/** 一次 CCD 规划的结果（诊断与调试面板用） */
export interface CcdPlan {
  /** 本步需要的子步数（1 = 无需细分） */
  substeps: number;
  /** 本步内最快的球速（m/s） */
  maxSpeed: number;
  /** 最快球的单步位移（m） */
  maxTravel: number;
  /** 单个子步允许的最大位移（m） */
  safeTravel: number;
  /**
   * 本步内最早的 TOI（秒）；`-1` 表示未发现即将发生的撞击。
   * ⚠️ 只在 `collectToi` 打开时计算，默认不扫（省开销）。
   */
  earliestToi: number;
}

/**
 * CCD 规划器（原版 `PendingStack` 的替代实现，见文件头说明）。
 */
export class CcdPlanner {
  readonly lastPlan: CcdPlan = {
    substeps: 1,
    maxSpeed: 0,
    maxTravel: 0,
    safeTravel: 0,
    earliestToi: -1,
  };

  /**
   * 规划本步的子步数。
   *
   * @param balls 全部球体
   * @param groups 碰撞网格（仅 `collectToi` 为真时需要）
   * @param dt 本步时长（秒）
   * @param collectToi 是否顺便扫描最早 TOI（诊断/测试用）
   */
  planSubsteps(
    balls: readonly BallBody[],
    groups: readonly PolyGroup[],
    dt: number,
    collectToi = false,
  ): number {
    const params = getParams();
    const plan = this.lastPlan;
    plan.substeps = 1;
    plan.maxSpeed = 0;
    plan.maxTravel = 0;
    plan.earliestToi = -1;

    if (dt <= 0) {
      plan.safeTravel = 0;
      return 1;
    }

    // ---- 1. 测最快球速（只算醒着且参与模拟的球）----
    // ⚠️ 这里直接算 |v| 而不读 `vSq`：`vSq` 是上一子步的派生量，
    //    而本函数在速度积分之前调用，读它会有一步的滞后。
    let maxSpeed = 0;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (!b.active || b.asleep) continue;
      const s = b.v.length();
      if (s > maxSpeed) maxSpeed = s;
    }
    plan.maxSpeed = maxSpeed;

    // ---- 2. 位移上限 → 子步数 ----
    const radius = params.ball.radius > 0 ? params.ball.radius : 1;
    const safeTravel = Math.max(1e-6, radius * params.ccd.maxTravelFraction);
    plan.safeTravel = safeTravel;

    const maxTravel = maxSpeed * dt;
    plan.maxTravel = maxTravel;

    let n = maxTravel <= safeTravel ? 1 : Math.ceil(maxTravel / safeTravel);
    if (n < 1) n = 1;
    if (n > params.ccd.maxSubsteps) n = params.ccd.maxSubsteps;
    plan.substeps = n;

    // ---- 3. 可选：TOI 扫描（给出最早的撞击时刻，供诊断与测试）----
    if (collectToi && n > 1) {
      plan.earliestToi = this.scanEarliestToi(balls, groups, dt);
    }

    return n;
  }

  /**
   * 扫描本步内最早的 TOI（球-球 + 球-面）。
   *
   * ⚠️ 这是 `docs/06` §7.2 那两个公式的**只读应用**：它不修改任何状态，
   *    因此可以安全地在任何时刻调用（包括客户端瞄准预测）。
   *
   * @returns 最早 TOI（秒）；`-1` 表示本步内无撞击
   */
  scanEarliestToi(
    balls: readonly BallBody[],
    groups: readonly PolyGroup[],
    dt: number,
  ): number {
    let earliest = -1;

    // 球-球
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active || a.asleep) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b.active) continue;
        const t = computeSSToi(a, b, dt);
        if (t >= 0 && (earliest < 0 || t < earliest)) earliest = t;
      }
    }

    // 球-面
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active || a.asleep) continue;
      for (let g = 0; g < groups.length; g++) {
        const polys: readonly PolyBody[] = groups[g].polys;
        for (let p = 0; p < polys.length; p++) {
          const poly = polys[p];
          if ((poly.collisionGroup & a.collisionMask) === 0) continue;
          const t = computeSPToi(a, poly, dt);
          if (t >= 0 && (earliest < 0 || t < earliest)) earliest = t;
        }
      }
    }

    return earliest;
  }

  // ============================================================ TOI 扫描
  //
  // 以下三个方法逐字对应原版 `CCD.updateSSToi / updateSPToi / dSPB`
  // （`1.pretty.js:7213-7234`）。它们的**唯一职责**是把「即将发生的接触」
  // 按精确 TOI 压进 `PendingStack`；时间轴切分在 `PendingStack.step2` 里。

  /**
   * 球-球 TOI 扫描（原版 `CCD.updateSSToi`，`1.pretty.js:7213`）。
   *
   * ```js
   * updateSSToi(ball, balls, pool, actings, skips, toiBudget, pendings) {
   *   for (o of balls)
   *     if (!o.active || o == ball
   *         || ball.collisionGroup & o.collisionMask
   *         || o.collisionGroup & ball.collisionMask
   *         || skips.indexOf(o.uid) !== -1
   *         || actings.isResting(ball.uid, o.uid)) continue;
   *     else if (this.ccdSS(ball, o, toiBudget, c)) { pendings.add(c); c = pool.acquire() }
   * }
   * ```
   *
   * 三条关键过滤：
   * 1. `skips` —— 本轮已经扫过的球不再重复扫（一对球只算一次 TOI）；
   * 2. `actings.isResting` —— **已经在静止接触中的球对不再进入待定队列**
   *    （否则「一直贴着的两颗球」会被反复当新撞击解算）；
   * 3. 碰撞组位掩码。
   */
  scanSSToi(
    ball: BallBody,
    balls: readonly BallBody[],
    resting: (a: number, b: number) => boolean,
    skipUids: readonly number[],
    toiBudget: number,
    out: SSContact[],
    acquire: () => SSContact,
  ): number {
    let found = 0;
    for (let i = 0; i < balls.length; i++) {
      const other = balls[i];
      if (!other.active || other === ball) continue;
      if ((ball.collisionGroup & other.collisionMask) !== 0) continue;
      if ((other.collisionGroup & ball.collisionMask) !== 0) continue;
      if (skipUids.indexOf(other.uid) !== -1) continue;
      if (resting(ball.uid, other.uid)) continue;

      const toi = this.ssToi(ball, other, toiBudget);
      if (toi < 0) continue;
      const c = acquire();
      c.resetWithBiBj(ball, other);
      c.resetPending(toi);
      out[found++] = c;
    }
    return found;
  }

  /**
   * 球-面 TOI 扫描（原版 `CCD.updateSPToi`，`1.pretty.js:7217`）。
   *
   * ```js
   * updateSPToi(ball, meshBody, pool, actings, pendings) {
   *   let l = MAX_VALUE, o = [];
   *   for (g of groups) (h = this.dSPB(ball, g, pool, actings, l, o)) < l && (l = h);
   *   if (o.length !== 0) {
   *     if (l !== MAX_VALUE) { l += tPrecision;
   *       for (c of o) c.toi <= l ? pendings.add(c) : c.free() }
   *     else for (...) o[p].free();
   *     o.length = 0
   *   }
   * }
   * ```
   *
   * ⚠️ 收尾那个 `l += tPrecision` 的过滤是**关键**：它保证同一批里只留下
   *    「与最近 TOI 相差不超过 `tPrecision`」的面接触——也就是
   *    「球同时撞上库边的两张面」会被一起送进求解器，而更晚的面不进本批。
   *
   * @returns 本批找到的接触数（写入 `out`）
   */
  scanSPToi(
    ball: BallBody,
    groups: readonly PolyGroup[],
    resting: (a: number, b: number) => boolean,
    out: SPContact[],
    acquire: () => SPContact,
  ): number {
    const found: SPContact[] = _spScratch;
    found.length = 0;
    let closest = MAX_VALUE;
    for (let g = 0; g < groups.length; g++) {
      const t = this.scanGroupToi(ball, groups[g], resting, closest, found, acquire);
      if (t < closest) closest = t;
    }
    const n = found.length;
    if (n === 0) return 0;

    let outCount = 0;
    if (closest !== MAX_VALUE) {
      const limit = closest + getParams().tPrecision;
      for (let i = 0; i < n; i++) {
        const c = found[i];
        if (c.toi <= limit) out[outCount++] = c;
      }
    }
    found.length = 0;
    return outCount;
  }

  /**
   * 扫一个多面体组（原版 `CCD.dSPB`，`1.pretty.js:7231`）。
   *
   * ```js
   * dSPB(ball, group, pool, actings, closestSoFar, out) {
   *   let closest = closestSoFar, budget = closest + tPrecision, c = pool.acquire();
   *   for (poly of group.polys)
   *     if (!actings.isResting(ball.uid, poly.uid) && this.ccdSP(ball, poly, budget, c)) {
   *       out.push(c);
   *       if (c.toi < closest) { closest = c.toi; budget = closest + tPrecision }
   *       c = pool.acquire()
   *     }
   *   return closest
   * }
   * ```
   *
   * `budget` 会随着发现更近的面**动态收紧**，所以本函数返回的
   * 「本组最近 TOI」与 `out` 里留下的接触是自洽的。
   */
  scanGroupToi(
    ball: BallBody,
    group: PolyGroup,
    resting: (a: number, b: number) => boolean,
    closestSoFar: number,
    out: SPContact[],
    acquire: () => SPContact,
  ): number {
    const tp = getParams().tPrecision;
    let closest = closestSoFar;
    let budget = closest + tp;
    const polys = group.polys;
    for (let p = 0; p < polys.length; p++) {
      const poly = polys[p];
      if (resting(ball.uid, poly.uid)) continue;
      const toi = this.spToi(ball, poly, budget);
      if (toi < 0) continue;
      const c = acquire();
      c.resetWithBiBj(ball, poly);
      c.resetPending(toi, poly.normal);
      out.push(c);
      if (toi < closest) {
        closest = toi;
        budget = closest + tp;
      }
    }
    return closest;
  }

  // ============================================================ 单接触 TOI 数学
  //
  // 原版 `CCD.ccdSS` / `CCD.ccdSP`（含 `__ccdspFar` / `__ccdspNear`）。
  // 返回 `-1` 表示「`budget` 内不会撞上」。

  /**
   * 球-球 TOI（原版 `CCD.ccdSS`，`1.pretty.js:7263`）。
   *
   * ```js
   * ccdSS(ballA, ballB, toiBudget, n) {
   *   r = ballA.position - ballB.position, a = ballA.v - ballB.v;
   *   if (a.dot(r) > 0) return false;                       // 正在分离
   *   _ = r.lengthSq(), p = rA² + rB² + 2·rA·rB;
   *   if (_ < p) { n.resetPendingWithToiPene(bi, bj, 0, .5·(sqrt(_) - rA - rB)); return true }
   *   f = this.pRaySphereToi(a, a.dot(a), r, _, p);
   *   return f < toiBudget ? (n.resetPendingWithToiPene(bi, bj, f, 0), true) : false
   * }
   * ```
   *
   * ⚠️ 注意两处的 `toi`/`pene` 分工：
   *    - **已经重叠**（`_ < p`）⇒ `toi = 0`、`pene = 半个重叠量`（负值）；
   *    - **还没接触** ⇒ `toi = 解析 TOI`、`pene = 0` ← **这正是「零穿透」的来源**。
   */
  ssToi(ballA: BallBody, ballB: BallBody, toiBudget: number): number {
    const offset = _tmpToClosest.subVectors(ballA.position, ballB.position);
    const relVel = _tmpBackVel.subVectors(ballA.v, ballB.v);
    if (relVel.dot(offset) > 0) return -1; // 正在分离

    const rI = ballA.radius;
    const rJ = ballB.radius;
    const offsetSq = offset.lengthSq();
    const sumSq = ballA.radiusSq + ballB.radiusSq + 2 * rI * rJ;
    // 已经重叠 ⇒ 立刻可解（toi = 0）
    if (offsetSq < sumSq) return 0;

    const toi = raySphereToi(relVel, relVel.dot(relVel), offset, offsetSq, sumSq);
    return toi < toiBudget ? toi : -1;
  }

  /**
   * 球-面 TOI（原版 `CCD.ccdSP`，`1.pretty.js:7279`）。
   *
   * ```js
   * ccdSP(ball, poly, toiBudget, contact) {
   *   if (ball.collisionMask & poly.collisionGroup) return false;
   *   if (poly.bR !== 0 && !rayIntersect(ball.position, ball.v, ball.vSq,
   *                                      poly.bCenter, ball.radiusSq + poly.bRSq + 2·ball.radius·poly.bR))
   *     return false;
   *   n = poly.distanceFromPointToPlane(ball.position), r = ball.radius;
   *   if (n - r >= -EPSILON) {                      // 球心在面外侧（还没贴到）
   *     l = ball.v.dot(poly.normal);
   *     return !(l >= 0) && this.__ccdspFar(n, ball, poly, l, budget, contact)
   *   }
   *   return n > EPSILON - r && this.__ccdspNear(n, ball, poly, budget, contact)
   * }
   * ```
   *
   * ⚠️ 与原版不同的一点：原版把**取消条件**写成
   *    `if (ball.collisionMask & poly.collisionGroup) return false`，
   *    而本工程 `detectContacts` 的约定是
   *    `if ((group.collisionGroup & ball.collisionMask) === 0) continue`（保留）。
   *    两者是**相反**的写法，但本工程这一侧的约定已被 22 球 × 66 面的既有基线
   *    钉死（球能正常撞库边/落袋），所以这里按**本工程的约定**写，
   *    只保留「不撞就退出」这个语义，避免把位掩码的含义搞反。
   */
  spToi(ball: BallBody, poly: PolyBody, toiBudget: number): number {
    if ((poly.collisionGroup & ball.collisionMask) === 0) return -1;
    if (poly.bCenter !== null && poly.bR !== 0) {
      const rr = ball.radiusSq + poly.bRSq + 2 * ball.radius * poly.bR;
      if (!rayIntersect(ball.position, ball.v, ball.vSq, poly.bCenter, rr)) return -1;
    }
    const distFromPlane = poly.distanceFromPointToPlane(ball.position);
    const radius = ball.radius;
    if (distFromPlane - radius >= -1e-10) {
      const vn = ball.v.dot(poly.normal);
      if (vn >= 0) return -1;
      return ccdSpFar(distFromPlane, ball, poly, vn, toiBudget);
    }
    return distFromPlane > 1e-10 - radius ? ccdSpNear(distFromPlane, ball, poly, toiBudget) : -1;
  }
}

// ============================================================ 球-面 TOI 的两个分支
//
// 原版 `CCD.__ccdspFar`（`1.pretty.js:7291`）与 `CCD.__ccdspNear`（`7309`）。
// 它们是自由函数（不依赖 `this`），所以移出类外，避免热点路径上的属性查找。

/** 复用的球-面 TOI 临时数组（模块级，与原版的 `m = []` 同一套路） */
const _spScratch: SPContact[] = [];

/**
 * 球心还在面**外侧**（`distFromPlane − radius >= -EPSILON`）且正在靠近。
 *
 * ```js
 * u = poly.normal, y = radius·u, v = (radius - distFromPlane) / vn;
 * v < EPSILON && (v = 0);
 * if (v > toiBudget) return false;
 * b = (position + v·v_ball) - y;               // TOI 时刻的球心在面平面上的投影
 * if (pointInPolygon(poly, b)) { toi = v; pene = 0; normal = u; return true }
 * closestPointOnEdges(poly, b, x);
 * C = x - position; (v = pRaySphereToi(-v_ball, vSq, C, |C|², radiusSq)) <= budget
 *   ? (toi = v, pene = 0, closest = x, true) : false
 * ```
 *
 * 两条命中路径：投影点落在**面内**（正面撞上）或落在**边上**（擦到棱）。
 * 两者都 `pene = 0`。
 */
function ccdSpFar(
  distFromPlane: number,
  ball: BallBody,
  poly: PolyBody,
  vn: number,
  toiBudget: number,
): number {
  const radius = ball.radius;
  const toi = (radius - distFromPlane) / vn;

  /*
   * 🔴 **这里不能接受「面片外的平面 TOI」**（2026-11 实测踩到的坑）。
   *
   * 多边形的**平面是无限的**，而「球撞上这张面」的充分条件至少有两条：
   *
   * 1. 球心在**面片内**投影（正面撞上）；
   * 2. 球心在面片**边环 / 顶点**附近（擦到棱）——由下面的「边-球」求解负责。
   *
   * 只满足「球心到平面的距离 = 半径」而**投影落在面片之外**时，球其实离这张面很远。
   *
   * 实测症状（`_probe_ctrl.test.ts`）：受控正碰里母球飞到 `x = −0.4823`
   * （离**右侧库边** `x = 1.797` 有 2.28 m），却被这张库边「撞」了一下 ——
   * 平面 TOI = **0.794 s**（`d = 2.28`、`vn = −2.838`），而 `scanGroupToi`
   * 的 `budget` 初值是 `closest + tPrecision`、`closest` 初值是 `MAX_VALUE`
   * ⇒ `0.794 < MAX_VALUE` 成立 ⇒ 接触被发布。
   *
   * 后果：母球被弹回（`v.x: +2.838 → −0.851`）、还拿到 `restitution.sidehard`
   * 的 `e = 0.3`，**永远撞不到 0.6 m 外的目标球**。
   *
   * 修法：只有「TOI 时刻球心在面平面上的投影落在**面片内**」时，平面 TOI 才有效。
   */
  const planeProjection = _tmpCand
    .copy(ball.position)
    .addScaled(ball.v, toi > 0 ? toi : 0)
    .sub(_tmpProj.scaleVector(radius, poly.normal));
  if (toi >= 0 && pointInPolygon(poly, planeProjection)) {
    return toi > toiBudget ? -1 : toi;
  }

  /*
   * ---- 擦到边 / 顶点：用「球心 → 边环最近点」的射线-球求解 ----
   *
   * 判定点取**球心在面平面上的投影**（球要碰到这张面片只可能在边环附近）。
   *
   * ⚠️ `raySphereToi` 的第二个参数是 `|v|²`（分母）：球速度为零时会算出
   *    `-Infinity`，所以必须显式挡掉零速度。
   */
  const centerOnPlane = _tmpCand.subVectors(ball.position, _tmpProj.scaleVector(radius, poly.normal));
  closestPointOnEdges(poly, centerOnPlane, _tmpClosest);
  const toClosest = _tmpToClosest.subVectors(_tmpClosest, ball.position);
  const backVel = _tmpProj.copy(ball.v).scale(-1);
  const distSq = toClosest.lengthSq();
  const speedSq = ball.vSq;
  if (speedSq <= 0) return -1;
  if (distSq <= ball.radiusSq) {
    // 已经贴到边（含顶点）
    return toi >= 0 && toi <= toiBudget ? toi : 0;
  }
  const toi2 = raySphereToi(backVel, speedSq, toClosest, distSq, ball.radiusSq);
  if (toi2 >= 0 && toi2 <= toiBudget && toi2 !== MAX_VALUE) return toi2;
  return -1;
}

/**
 * 球心已经在面**内侧**（`distFromPlane − radius < -EPSILON`，即已经贴住/穿入）。
 *
 * ```js
 * u = poly.normal, f = radius·u, g = position - f;      // 球心在面平面上的投影
 * if (pointInPolygon(poly, g)) { toi = 0; pene = distFromPlane - radius; normal = u; return true }
 * closestPointOnEdges(poly, g, m);
 * y = m - position, v = |y|², b = radiusSq;
 * if (v <= b) { toi = 0; pene = sqrt(v) - radius; closest = m; return true }
 * S = pRaySphereToi(-v_ball, vSq, y, v, b);
 * S <= budget && S !== MAX_VALUE ? (toi = S, pene = 0, closest = m, true) : false
 * ```
 */
function ccdSpNear(
  distFromPlane: number,
  ball: BallBody,
  poly: PolyBody,
  toiBudget: number,
): number {
  const radius = ball.radius;
  void distFromPlane; // 只用于分支判据（调用方已判），这里不再需要
  const centerOnPlane = _tmpCand.subVectors(ball.position, _tmpProj.scaleVector(radius, poly.normal));
  if (pointInPolygon(poly, centerOnPlane)) return 0;

  closestPointOnEdges(poly, centerOnPlane, _tmpClosest);
  const toClosest = _tmpToClosest.subVectors(_tmpClosest, ball.position);
  const distSq = toClosest.lengthSq();
  if (distSq <= ball.radiusSq) return 0;

  const backVel = _tmpProj.copy(ball.v).scale(-1);
  const toi = raySphereToi(backVel, ball.vSq, toClosest, distSq, ball.radiusSq);
  if (toi >= 0 && toi <= toiBudget && toi !== MAX_VALUE) return toi;
  return -1;
}
