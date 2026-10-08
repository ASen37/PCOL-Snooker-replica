/**
 * 非法跳球判定（**插件逐字移植**）。
 *
 * ## 出处（改动实现时不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）
 * 第 226–326 行：
 *
 * | 插件函数 | 插件行号 | 本文件 | 用途 |
 * |---|---|---|---|
 * | `lerp(a, b, u)` | @226 | `lerp()` | 轨迹采样插值 |
 * | `sampleBall(sample, b)` | @227 | `sampleBall()` | 取某时刻某球的样本 |
 * | `ballAt(trace, b, t)` | @228 | `ballAt()` | 取某球在参数 `t` 处的样本 |
 * | `sweptOver(a, b, objectA, objectB, rr, eps)` | @239 | `sweptOver()` | 是否「从别的球上方掠过」 |
 * | `evaluateJump(trace, ballsAtStart, contactEvents, fallbackRadius)` | @271 | `evaluateJump()` | 综合判定（含 3 条例外） |
 *
 * 判据依据：WPBSA 2024-25 规则书 play 20（跳球）。插件文件头自述
 * 「WPBSA 2024-25: definitions 17/20, play 3/7/8/11/12」；
 * 本工程 docs/07 §8.2 决定「判据以插件的 WPBSA 超集为准」。
 *
 * ## 输入从哪来
 *
 * - `trace`：`physics/ShotLog.ts` 的 `airborneTrace`（**腾空期**的逐行全球快照）。
 *   结构上满足 `JumpTraceRow`，不需要类型转换。
 * - `ballsAtStart`：击球**前**的球组（`BallView`），插件那边是 `shot.before.balls`。
 * - `contactEvents`：`ShotLog.contactEvents`，插件那边是 `shot.contacts`。
 *
 * ## ⚠️ 与本工程其余规则的坐标约定
 *
 * 插件第 15 行的自述：「x/z are cloth coordinates; y is height」。
 * 本文件的 `y` 一律是**球心高度**（米），`groundY` 是「击球瞬间白球球心高度」
 * （= 台面高度 + 半径），与 `evaluateJump()` 第 275 行 `const groundY = cue.y` 一致。
 */
import {
  COLOUR_ALL,
  RADIUS,
  ballOnNumbers,
  radiusOf,
  type BallView,
  type Vec3XZY,
} from './ballView.js';

// ---------------------------------------------------------------- 输入类型

/** 轨迹采样行里的**一颗球**的位置（插件 `trace[k].balls[j]`） */
export interface JumpTraceBall {
  /** 下标（唯一身份） */
  readonly i: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly active: boolean;
}

/**
 * 轨迹采样行（插件 `trace[k] = {t, x, y, z, balls}`）。
 *
 * - `x` / `y` / `z`：这一时刻**白球**球心
 * - `balls`：这一时刻**全部球**的位置。**可选**——插件里的可选是有意的
 *   （第 312 行 `if(!trace[land].balls)` 会把「落地时刻球位不可用」判成
 *   `indeterminate`，而不是瞎猜）。
 */
export interface JumpTraceRow {
  /** 本杆开始后的秒数（插件里是采样序号；两者都只是单调标尺） */
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly balls?: readonly JumpTraceBall[];
}

/**
 * 一次接触事件（插件 `contactEvents` 的元素）。
 *
 * - 球-球接触：`{ t, ballIndex }`（`ballIndex` 是**下标**）
 * - 库边接触：`{ t, kind: 'cushion' }`
 * - `legal`：**只**供例外 20(c) 使用；缺省时按插件注释「treated conservatively」处理
 *   （`prior.legal !== false` 对 `undefined` 成立 → 例外照常生效）
 */
export interface JumpContactEvent {
  readonly t: number;
  readonly ballIndex?: number;
  readonly kind?: 'ball' | 'cushion';
  readonly legal?: boolean;
}

// ---------------------------------------------------------------- 输出类型

/** 一处「腾空掠过」的明细（`evaluateJump` 返回的 `details[i]`） */
export interface JumpPassageDetail {
  /** 被掠过的球下标 */
  ballIndex: number;
  /** 掠过发生的时刻 */
  t: number;
  /** 成立时命中的例外（插件英文原文，便于逐行对照） */
  exception?: string;
  /** 是否判为犯规 */
  foul?: boolean;
  /** 是否无法判定（需要裁判） */
  indeterminate?: boolean;
  /** 说明（插件英文原文 / 本工程补的中文原因） */
  reason?: string;
}

/** `evaluateJump()` 的返回类型（字段名与插件一致） */
export interface JumpResult {
  /** 是否判非法跳球 */
  foul: boolean;
  /** 判为跳球的球下标（去重） */
  offendingBalls: number[];
  /** 总结论（插件英文原文） */
  reason: string;
  /** 是否有需要人工裁决的边界情形 */
  indeterminate: boolean;
  /** 每一处掠过的明细 */
  details: JumpPassageDetail[];
}

/** 去重（插件 `const unique = a => [...new Set(a)]`） */
function unique(values: readonly number[]): number[] {
  return [...new Set(values)];
}

// ---------------------------------------------------------------- lerp

/**
 * 三维线性插值。
 *
 * **逐字移植**自插件 `lerp(a, b, u)`（`extension.js` 第 226 行）：
 * ```js
 * function lerp(a, b, u) { return {x:a.x+(b.x-a.x)*u, y:a.y+(b.y-a.y)*u, z:a.z+(b.z-a.z)*u}; }
 * ```
 * 只取 `x` / `y` / `z` 三个分量，输入多出来的字段（`i`/`n`/`r`/`active`）被忽略
 * ——与插件一致。
 */
export function lerp(a: Vec3XZY, b: Vec3XZY, u: number): Vec3XZY {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
  };
}

// ---------------------------------------------------------------- sampleBall

/** `sampleBall()` 的返回：某颗球在某一采样行的位置（插件返回 `{...b, active:false}` 时只用到这几个字段） */
export interface JumpSamplePoint extends Vec3XZY {
  readonly active: boolean;
}

/**
 * 取「某采样行里的某颗球」。
 *
 * **逐字移植**自插件 `sampleBall(sample, b)`（`extension.js` 第 227 行）：
 * ```js
 * function sampleBall(sample, b) {
 *   return sample.balls ? sample.balls.find(v => v.i === b.i) || {...b,active:false} : b;
 * }
 * ```
 * 语义要点：
 * - 采样行**带** `balls` 时：按下标找；**找不到**就返回「击球前的位置 + `active:false`」
 *   ——这是插件对「该球这一行没有记录」的显式表达，`evaluateJump` 用
 *   `oa.active === false` 跳过这一段（第 288 行）。
 * - 采样行**不带** `balls` 时：直接返回传入的球（即「只有白球轨迹」的退化口径）。
 */
export function sampleBall(sample: JumpTraceRow, b: BallView): JumpSamplePoint {
  if (!sample.balls) return { x: b.x, y: b.y, z: b.z, active: b.active };
  const found = sample.balls.find((v) => v.i === b.i);
  if (found) return { x: found.x, y: found.y, z: found.z, active: found.active };
  return { x: b.x, y: b.y, z: b.z, active: false };
}

// ---------------------------------------------------------------- ballAt

/**
 * 取某球在时刻 `t` 的位置（在轨迹行之间线性插值）。
 *
 * **逐字移植**自插件 `ballAt(trace, b, t)`（`extension.js` 第 228–235 行）：
 * ```js
 * function ballAt(trace, b, t) {
 *   let j = 0;
 *   while (j + 1 < trace.length && trace[j + 1].t < t) j++;
 *   if (j + 1 === trace.length) return sampleBall(trace[j], b);
 *   const a = trace[j], next = trace[j+1];
 *   const u = Math.max(0, Math.min(1, (t-a.t) / (next.t-a.t || 1)));
 *   return lerp(sampleBall(a,b),sampleBall(next,b),u);
 * }
 * ```
 * ⚠️ `(next.t - a.t || 1)`：两行时刻相同时退化成 `u = 0`（取前者），
 *    而不是除以 0 变成 `Infinity`/`NaN`。这条细节必须保留。
 */
export function ballAt(trace: readonly JumpTraceRow[], b: BallView, t: number): Vec3XZY {
  let j = 0;
  while (j + 1 < trace.length && trace[j + 1].t < t) j++;
  const row = trace[j];
  if (!row) return { x: b.x, y: b.y, z: b.z };
  if (j + 1 === trace.length) {
    const only = sampleBall(row, b);
    return { x: only.x, y: only.y, z: only.z };
  }
  const next = trace[j + 1];
  const u = Math.max(0, Math.min(1, (t - row.t) / (next.t - row.t || 1)));
  const a = sampleBall(row, b);
  const c = sampleBall(next, b);
  return lerp(a, c, u);
}

// ---------------------------------------------------------------- sweptOver

/** `sweptOver()` 命中时的返回（插件 `{u, position}`） */
export interface SweptOverHit {
  /** 相对参数（0..1），落在这两行之间 */
  u: number;
  /** 白球在该参数处的位置 */
  position: Vec3XZY;
}

/**
 * 白球在这一段位移里是否**从某颗球的上方掠过**（而不是撞上它）。
 *
 * **逐字移植**自插件 `sweptOver(a, b, objectA, objectB, rr, eps)`
 * （`extension.js` 第 237–263 行），含两段设计注释（原文）：
 *
 * > Relative swept-disc overlap, retaining only points with the cue above
 * > the object's surface. Merely lifting the cue/using masse is not a foul.
 *
 * > Total distance squared is convex. Endpoints and horizontal closest
 * > approach catch above-surface passage without treating overlap caused
 * > by the collision solver's penetration tolerance as an illegal jump.
 *
 * 即：
 * 1. 把两颗球都换成**相对位移**（白球相对被掠过球的位置 `p` 与相对速度 `v`）；
 * 2. 只在「水平投影进入 `rr` 圆盘」的参数区间 `[lo, hi]` 内检查；
 * 3. 在这个区间里取 4 个候选参数（水平最近点、区间中点、两端各内缩 1e-4），
 *    只要有一个满足「**球心高于对方表面**（`q.y > eps`）**且** 水平投影在圆盘内
 *    且 三维球心距 ≥ `rr`」——就是「从上方掠过」；
 * 4. 一颗球**只是被抬起来 / 打旋转球**不构成犯规（这就是「仅抬起白球不犯规」的实现）。
 *
 * @param a 本段的起点采样行（白球位置）
 * @param b 本段的终点采样行（白球位置）
 * @param objectA 被掠过球在 `a` 时刻的位置
 * @param objectB 被掠过球在 `b` 时刻的位置
 * @param rr 两球半径和（`rc + r_object`）
 * @param eps 容差（`evaluateJump` 传 `Math.max(1e-6, rc*0.002)`）
 */
export function sweptOver(
  a: Vec3XZY,
  b: Vec3XZY,
  objectA: Vec3XZY,
  objectB: Vec3XZY,
  rr: number,
  eps: number,
): SweptOverHit | null {
  const p = { x: a.x - objectA.x, y: a.y - objectA.y, z: a.z - objectA.z };
  const v = { x: b.x - objectB.x - p.x, y: b.y - objectB.y - p.y, z: b.z - objectB.z - p.z };
  const A = v.x * v.x + v.z * v.z;
  const B = 2 * (p.x * v.x + p.z * v.z);
  const C = p.x * p.x + p.z * p.z - (rr - eps) * (rr - eps);
  let lo = 0;
  let hi = 1;
  if (A < eps * eps) {
    if (C >= 0) return null;
  } else {
    const D = B * B - 4 * A * C;
    if (D <= 0) return null;
    lo = Math.max(0, (-B - Math.sqrt(D)) / (2 * A));
    hi = Math.min(1, (-B + Math.sqrt(D)) / (2 * A));
    if (lo > hi) return null;
  }
  // Total distance squared is convex. Endpoints and horizontal closest
  // approach catch above-surface passage without treating overlap caused
  // by the collision solver's penetration tolerance as an illegal jump.
  const near = A > 0 ? Math.max(lo, Math.min(hi, -B / (2 * A))) : (lo + hi) / 2;
  const us = [near, (lo + hi) / 2, lo + (hi - lo) * 1e-4, hi - (hi - lo) * 1e-4];
  for (const u of us) {
    const q = { x: p.x + u * v.x, y: p.y + u * v.y, z: p.z + u * v.z };
    const horizontal2 = q.x * q.x + q.z * q.z;
    if (
      q.y > eps &&
      horizontal2 < (rr - eps) * (rr - eps) &&
      horizontal2 + q.y * q.y >= (rr - eps) * (rr - eps)
    ) {
      return { u, position: lerp(a, b, u) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- evaluateJump

/**
 * 综合判定：这一杆有没有**非法跳球**。
 *
 * **逐字移植**自插件 `evaluateJump(trace, ballsAtStart, contactEvents, fallbackRadius)`
 * （`extension.js` 第 265–326 行），含那段设计注释（原文）：
 *
 * > Physics-step trace; optional `trace[k].balls` records moving object centres.
 * > `contactEvents: {t,ballIndex,legal?}`; cushions: `{t,kind:'cushion'}`.
 * > `legal` is only needed for exception 20(c). Missing legal metadata is treated
 * > conservatively; other rule checks still reject an illegal first hit.
 * > Borderline/unfinished airborne paths are indeterminate, not auto-penalised.
 *
 * ## 判据概览
 *
 * 对**每一颗对象球**、逐对相邻采样行：
 * 1. 用 `sweptOver()` 找出「白球从它上方掠过」的区段（`passages`）；
 * 2. 每一段都依次检查 WPBSA play 20 的**三条例外**，命中则不算犯规：
 *    - **20(a)**：`first hit another non-touching object ball`
 *      —— 白球先碰到了**另一颗**（且击球时不相贴的）对象球；
 *    - **20(b)**：`hit airborne, landed on near side of the ball current position`
 *      —— 腾空中碰到了这颗球，且**落在它当前位置的近侧**；
 *    - **20(c)**：`returned after object/cushion contact`
 *      —— 先碰到过这颗球，之后又碰到库边或别的球，再返回；
 * 3. 三条例外都不成立 → 记进 `offendingBalls`（犯规）；
 * 4. 边界情形（落地时刻球位缺失、落地紧贴分界面）→ `indeterminate`，
 *    **不自动判罚**，留给裁判（插件的宿主会弹窗询问，见 @1398）。
 *
 * ## ⚠️ 本工程的调用姿势
 *
 * `trace` 只在**腾空期**才有行（见 `ShotLogRecorder.sampleAirborne()`），
 * 所以 `evaluateJump` 的 `trace[start]` / `trace[land]` 都能落在腾空区间的
 * 首尾之外一行（起跳前 / 落地那步），这正是插件 `while (start>0 && …)`
 * 与 `while (land<trace.length && …)` 所依赖的形状。
 * 若调用方手上的 trace 是**截断的**（例如日志没在记录），
 * `jumpFoul` 应当保守当作 `indeterminate` 处理（同插件的 `shot.overflow`）。
 *
 * @param trace 腾空期轨迹（`ShotLog.airborneTrace`）
 * @param ballsAtStart 击球**前**的球组
 * @param contactEvents 接触事件序列（`ShotLog.contactEvents`）
 * @param fallbackRadius 兜底球半径（球自身 `r <= 0` 时用它）
 */
export function evaluateJump(
  trace: readonly JumpTraceRow[],
  ballsAtStart: readonly BallView[],
  contactEvents: readonly JumpContactEvent[] = [],
  fallbackRadius: number = RADIUS,
): JumpResult {
  // 第 272 行：轨迹不足两行就判不了，直接给「不确定」
  if (!trace || trace.length < 2) {
    return {
      foul: false,
      offendingBalls: [],
      reason: 'Insufficient trajectory.',
      indeterminate: true,
      details: [],
    };
  }

  const firstRow = trace[0];
  const cueBall = ballsAtStart.find((b) => b.n === 0);
  // 第 273 行：`ballsAtStart.find(b => b.n === 0) || {r:fallbackRadius,...trace[0]}`
  const cue = cueBall ?? {
    i: -1,
    n: 0,
    x: firstRow.x,
    y: firstRow.y,
    z: firstRow.z,
    r: fallbackRadius,
    active: true,
  };
  const rc = radiusOf(cue, fallbackRadius);
  const eps = Math.max(1e-6, rc * 0.002);
  // 第 275 行：以**击球瞬间白球球心高度**为地面参考
  const groundY = cue.y;
  const events = contactEvents.slice().sort((a, b) => a.t - b.t);
  const objects = ballsAtStart.filter((b) => b.n > 0 && b.active);

  // 第 278 行：击球时就与白球相贴的对象球（这些球的例外判定要另算）
  const touching = new Set(
    objects
      .filter(
        (b) =>
          Math.hypot(cue.x - b.x, cue.y - b.y, cue.z - b.z) <=
          rc + radiusOf(b, fallbackRadius) + eps,
      )
      .map((b) => b.i),
  );

  // 第 279 行：只保留「涉及对象球」的球-球事件（库边事件不进 contacts）
  const contacts = events.filter(
    (e) => e.ballIndex != null && objects.some((b) => b.i === e.ballIndex),
  );
  const first = contacts[0];

  const offendingBalls: number[] = [];
  const details: JumpPassageDetail[] = [];
  let indeterminate = false;

  for (const object of objects) {
    // ---- 1. 找出这颗球被「从上方掠过」的所有区段 ----
    const passages: { k: number; t: number; position: Vec3XZY }[] = [];
    let wasOver = false;
    for (let k = 0; k < trace.length - 1; k++) {
      const a = trace[k];
      const b = trace[k + 1];
      const oa = sampleBall(a, object);
      const ob = sampleBall(b, object);
      if (oa.active === false || ob.active === false) {
        wasOver = false;
        continue;
      }
      const rr = rc + radiusOf(object, fallbackRadius);
      const over = sweptOver(a, b, oa, ob, rr, eps);
      if (over && !wasOver)
        passages.push({ k, t: a.t + (b.t - a.t) * over.u, position: over.position });
      wasOver = over !== null;
    }

    for (const passage of passages) {
      const detail: JumpPassageDetail = { ballIndex: object.i, t: passage.t };

      // ---- 例外 20(a)：白球先碰到了另一颗（非相贴的）对象球 ----
      if (
        first &&
        first.t <= passage.t &&
        first.ballIndex !== object.i &&
        !touching.has(first.ballIndex ?? -1)
      ) {
        details.push({
          ...detail,
          exception: '20(a): first hit another non-touching object ball.',
        });
        continue;
      }

      // ---- 例外 20(c)：先碰到过这颗球，之后又吃到库边/别的球，再返回 ----
      const prior = contacts.find(
        (e) => e.ballIndex === object.i && e.t <= passage.t && !touching.has(e.ballIndex ?? -1),
      );
      if (
        prior &&
        prior.legal !== false &&
        events.some(
          (e) =>
            e.t > prior.t &&
            e.t < passage.t &&
            (e.kind === 'cushion' || (e.ballIndex != null && e.ballIndex !== object.i)),
        )
      ) {
        details.push({ ...detail, exception: '20(c): returned after object/cushion contact.' });
        continue;
      }

      // ---- 找这一段的起跳点与落地点 ----
      let start = passage.k;
      while (start > 0 && trace[start].y > groundY + eps) start--;
      let land = passage.k + 1;
      while (land < trace.length && trace[land].y > groundY + eps) land++;

      const hitDuringFlight = contacts.find(
        (e) =>
          e.ballIndex === object.i &&
          e.t >= trace[start].t &&
          (land === trace.length || e.t <= trace[land].t),
      );
      if (hitDuringFlight && !touching.has(object.i)) {
        if (land === trace.length) {
          indeterminate = true;
          details.push({
            ...detail,
            indeterminate: true,
            reason: 'Contacted ball; landing not yet recorded.',
          });
          continue;
        }
        if (!trace[land].balls) {
          indeterminate = true;
          details.push({
            ...detail,
            indeterminate: true,
            reason: 'Contacted ball current position at landing is unavailable.',
          });
          continue;
        }
        const objectAtLanding = ballAt(trace, object, trace[land].t);
        const approach = ballAt(trace, object, passage.t);
        const vx = approach.x - trace[start].x;
        const vz = approach.z - trace[start].z;
        const length = Math.hypot(vx, vz);
        const far = length
          ? ((trace[land].x - objectAtLanding.x) * vx + (trace[land].z - objectAtLanding.z) * vz) /
            length
          : 0;
        // 例外 20(b)：腾空中碰到了它，但落在它**近侧**
        if (far <= eps) {
          details.push({
            ...detail,
            exception: '20(b): hit airborne, landed on near side of the ball current position.',
          });
          continue;
        }
        // 落在分界面附近 → 交给裁判，不自动判罚
        if (far < rc + radiusOf(object, fallbackRadius) + eps) {
          indeterminate = true;
          details.push({
            ...detail,
            indeterminate: true,
            reason: 'Landing close to dividing plane; manual decision required.',
          });
          continue;
        }
      }

      // ---- 三条例外都不成立 → 记一次非法跳球 ----
      offendingBalls.push(object.i);
      details.push({
        ...detail,
        foul: true,
        reason: 'Cue passed above an object ball without a recorded exception.',
      });
    }
  }

  return {
    foul: offendingBalls.length > 0,
    offendingBalls: unique(offendingBalls),
    reason: offendingBalls.length
      ? 'Illegal jump over an object ball.'
      : indeterminate
        ? 'Some airborne contact needs review.'
        : 'No illegal jump found.',
    indeterminate,
    details,
  };
}

// ---------------------------------------------------------------- 合法性标注

/**
 * 给球-球接触事件补上 `legal` 字段（**只**供 `evaluateJump` 的例外 20(c) 使用）。
 *
 * 物理层（`physics/ShotLog.ts`）**故意不记**这个字段：它需要 `ballOn` /
 * `nominatedColour` / `freeBallNominee` / `deemedHit` 这些规则信息。
 * 插件的宿主在记录接触时顺手算了它（`extension.js` 第 1280–1284 行）：
 * ```js
 * const target=before.context.ballOn===252 && before.nominatedColour
 *              ? 2**before.nominatedColour : before.context.ballOn;
 * const allowed=before.touching.deemedHit || obj.index===before.freeBallNominee
 *               || PCOLCore.ballOnNumbers(target).includes(obj.number);
 * const firstLegal=!shot.contacts.some(c=>c.ballIndex!=null && c.legal===false);
 * shot.contacts.push({…, legal: allowed && firstLegal});
 * ```
 * 本函数逐条照抄：**第一次**碰到非目标球之后，其余接触的 `legal` 一律为 `false`
 * （因为 `firstLegal` 只在「此前没有任何 `legal===false`」时成立）。
 *
 * ⚠️ 返回**新数组**，不修改输入（日志对象可能还被别处引用着）。
 *
 * @param events 接触事件（保持原顺序）
 * @param balls 击球**后**的球组（用来把下标还原成球号）
 * @param options `ballOn` = 本杆目标球掩码；`nominatedColour` = 指定的彩球；
 *   `freeBallNominee` = 自由球提名球的**下标**；`deemedHit` = 贴球打离是否算已碰
 */
export function annotateContactLegality(
  events: readonly JumpContactEvent[],
  balls: readonly BallView[],
  options: {
    ballOn: number;
    nominatedColour?: number | null;
    freeBallNominee?: number | null;
    deemedHit: boolean;
  },
): JumpContactEvent[] {
  const { ballOn, nominatedColour = null, freeBallNominee = null, deemedHit } = options;
  // 插件：`ballOn===252 && nominatedColour ? 2**nominatedColour : ballOn`
  const target = ballOn === COLOUR_ALL && nominatedColour !== null ? 1 << nominatedColour : ballOn;
  const onNumbers = ballOnNumbers(target);

  const out: JumpContactEvent[] = [];
  let sawIllegal = false;
  for (const e of events) {
    if (e.ballIndex == null) {
      out.push({ ...e });
      continue;
    }
    const obj = balls.find((b) => b.i === e.ballIndex);
    const allowed =
      obj !== undefined && (deemedHit || obj.i === freeBallNominee || onNumbers.includes(obj.n));
    const legal = allowed && !sawIllegal;
    if (!legal) sawIllegal = true;
    out.push({ ...e, legal });
  }
  return out;
}
