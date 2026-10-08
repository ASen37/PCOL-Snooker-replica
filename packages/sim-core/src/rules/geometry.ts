/**
 * 射线判斯诺克 / 直接可打（**插件逐字移植**）。
 *
 * ## 出处（改动实现时不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）
 * 第 93–224 行：
 *
 * | 插件函数 | 插件行号 | 本文件 |
 * |---|---|---|
 * | `rayBlocker(cue, direction, length, b, cueRadius, eps)` | @94 | `rayBlocker()` |
 * | `isSnookered(balls, ballOn, cuePosition, options)` | @110 | `isSnookered()` |
 * | `hasDirectHit(balls, ballOn, cuePosition, options)` | @148 | `hasDirectHit()` |
 * | `inferColour(balls, direction)` | @203 | `inferColour()` |
 *
 * 判据依据：WPBSA 2024-25 规则书 definitions 17/20、play 3/7/8/11/12
 * （插件文件头第 15–18 行自述；本工程 docs/07 §8.2 决定「以插件的 WPBSA 超集为准」）。
 *
 * ## 移植时的三处**有意的**差异（都不是「改进算法」，只是换成本工程的数据形状）
 *
 * 1. **球对象**：插件用 `{i, n, x, y, z, r, active}`，本工程用 `BallView`
 *    （`rules/ballView.ts`）。插件靠 `balls.find(b => b.i === i)` 反查，
 *    本工程改用 `indexOfBall()`（同样按下标），因为我们的球组里有 15 颗同号红球。
 * 2. **半径**：插件 `radius(b, fallback = RADIUS)`，本工程 `radiusOf(b)`——
 *    同样的 `r > 0 ? r : RADIUS`，`RADIUS` 取自 `masks.ts`（值相同 0.02625）。
 * 3. **一切几何都在水平面 (x, z) 上算**（插件注释原文：
 *    `PCOL rule helpers. x/z are cloth coordinates; y is height.`），
 *    所以本文件的向量运算只取 `x` / `z`，`y` 只用于贴球判定。
 *
 * ⚠️ **一个几何事实**（写下来免得后人以为判据坏了）：
 *    用「两粒球分别挡住目标球**两个极限接触方向**」定义斯诺克时，
 *    **一颗球在物理上不可能挡住两个极限方向**——
 *    挡球半径要覆盖两个切线方向，它自己就会与母球重叠。
 *    所以「一颗球完全挡住」在插件口径下只能是 `snookered: false`（左侧可打），
 *    要判成斯诺克至少需要**两颗**挡球（一上一下）。
 *    本文件保留了插件的这个口径，没有改成「任意遮挡即斯诺克」。
 */
import {
  RADIUS,
  ballOnNumbers,
  type BallView,
  type CueBallView,
  type Vec2XZ,
  type Vec3XZY,
  findCue,
  radiusOf,
  targetsForMask,
} from './ballView.js';

// ---------------------------------------------------------------- 通用小工具

/** 水平距离（插件 `hypot2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)`） */
export function hypot2(a: Vec2XZ, b: Vec2XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** 按**下标**取球（插件 `balls.find(b => b.i === i)` 的等价物） */
function indexOfBall(balls: readonly BallView[], index: number): BallView | undefined {
  for (const b of balls) {
    if (b.i === index) return b;
  }
  return undefined;
}

/** 去重（插件 `const unique = a => [...new Set(a)]`） */
function unique(values: readonly number[]): number[] {
  return [...new Set(values)];
}

// ---------------------------------------------------------------- rayBlocker

/**
 * 射线是否被某颗球挡住。
 *
 * **逐字移植**自插件 `rayBlocker(cue, direction, length, b, cueRadius, eps)`
 * （`extension.js` 第 94–102 行）：
 *
 * ```js
 * // Earliest intersection of a cue-centre ray with a ball's expanded disc.
 * function rayBlocker(cue, direction, length, b, cueRadius, eps) {
 *   const dx = b.x - cue.x, dz = b.z - cue.z;
 *   const projection = dx * direction.x + dz * direction.z;
 *   const rr = cueRadius + radius(b);
 *   const perpendicular2 = dx * dx + dz * dz - projection * projection;
 *   if (perpendicular2 >= rr * rr - eps || projection + rr < 0) return false;
 *   const enter = projection - Math.sqrt(Math.max(0, rr * rr - perpendicular2));
 *   return enter < length - eps && projection + Math.sqrt(Math.max(0, rr * rr - perpendicular2)) > eps;
 * }
 * ```
 *
 * 几何含义：把挡球膨胀成半径 `cueRadius + r_b` 的圆盘，看「母球球心射出的射线」
 * 是否在射程 `length` 之内与其相交，并且交点不在射线起点之后。
 *
 * @param cue 母球球心（只用 `x` / `z`）
 * @param direction **单位**方向（只用 `x` / `z`）
 * @param length 射程（米）——调用方一般传「母球球心到目标球球心的距离减去两半径和」
 * @param b 挡球
 * @param cueRadius 母球半径
 * @param eps 容差（插件 `isSnookered` 默认 `1e-8`）
 */
export function rayBlocker(
  cue: Vec2XZ,
  direction: Vec2XZ,
  length: number,
  b: BallView,
  cueRadius: number,
  eps: number,
): boolean {
  const dx = b.x - cue.x;
  const dz = b.z - cue.z;
  const projection = dx * direction.x + dz * direction.z;
  const rr = cueRadius + radiusOf(b);
  const perpendicular2 = dx * dx + dz * dz - projection * projection;
  if (perpendicular2 >= rr * rr - eps || projection + rr < 0) return false;
  const root = Math.sqrt(Math.max(0, rr * rr - perpendicular2));
  const enter = projection - root;
  return enter < length - eps && projection + root > eps;
}

// ---------------------------------------------------------------- isSnookered

/** `isSnookered()` 的返回类型（字段名与插件一致） */
export interface SnookerResult {
  /** `true` = 被斯诺克；`false` = 有清球线路；`null` = **无法判定**（见 `indeterminate`） */
  snookered: boolean | null;
  /** 是否无法判定（母球在手中、球在缺失、贴球等） */
  indeterminate: boolean;
  /** 至少有一条极限线路畅通的目标球下标 */
  clearTargets: number[];
  /** 每个目标球的极限线路遮挡明细 */
  details: SnookerTargetDetail[];
  /**
   * **有效挡球**的下标：同时挡住左右两条极限线路、
   * 且是所有挡球里离母球最近的那些（自由球的安全限制要用它）。
   */
  effectiveSnookeringBalls: number[];
  /** 无法判定时的原因（可判定时为空串） */
  reason: string;
}

/** 单个目标球的判定明细 */
export interface SnookerTargetDetail {
  /** 目标球下标 */
  target: number;
  /** 母球与目标球贴住/重叠 → 单看这颗球无法判定 */
  indeterminate: boolean;
  /** 挡住「左极限线路」的挡球下标 */
  leftBlockedBy: number[];
  /** 挡住「右极限线路」的挡球下标 */
  rightBlockedBy: number[];
  /** 两侧都挡且离母球最近的挡球下标 */
  effective: number[];
  /** 至少有一条极限线路畅通 */
  clear: boolean;
}

/** `isSnookered()` 的可选项 */
export interface SnookerOptions {
  /**
   * 母球在手中。
   *
   * ⚠️ 插件原文（第 106–109 行）：
   * 「`options.inHand` requires an all-positions proof which this helper does not
   *  attempt: it returns null, never true based on a finite sample of the D.」
   * ——即**永远返回 `null`**，绝不基于有限采样判「是斯诺克」。
   */
  inHand?: boolean;
  /** 母球半径（默认球自己的 `r`） */
  radius?: number;
  /** 容差（默认 `1e-8`） */
  epsilon?: number;
  /** 母球位置（默认从球组里找球号 0） */
  cuePosition?: CueBallView | null;
}

/**
 * 是否被斯诺克（WPBSA definition 17）。
 *
 * **逐字移植**自插件 `isSnookered(balls, ballOn, cuePosition, options)`
 * （`extension.js` 第 104–141 行），含那段设计注释（原文）：
 *
 * > Both extreme physical contacts must be available on at least one ball on.
 * > Cushions and other balls on cannot cause a snooker under definition 17.
 * > `options.inHand` requires an all-positions proof which this helper does not
 * > attempt: it returns null, never true based on a finite sample of the D.
 * > Effective blockers are returned for the free-ball safety restriction.
 *
 * 判据要点：
 * - 「被斯诺克」= **每一个**目标球的两条极限接触线路都至少有一条被挡；
 * - 库边与「其他目标球」不构成斯诺克（definition 17）；
 * - 母球与目标球贴住/重叠时那颗球 `indeterminate`，需要贴球规则另行处理；
 * - 掩码为 `COLOUR_ALL`（252）时，`targets` 是**所有**彩球（插件没有传 `nominatedColour`，
 *   所以这里也不筛——与插件逐字一致）。
 *
 * @param balls 球组（含母球，球号 0）
 * @param ballOn 目标球位掩码
 * @param cuePosition 母球位置（不给则按球号 0 找）
 */
export function isSnookered(
  balls: readonly BallView[],
  ballOn: number,
  cuePosition?: CueBallView | null,
  options: SnookerOptions = {},
): SnookerResult {
  if (options.inHand) {
    return {
      snookered: null,
      indeterminate: true,
      clearTargets: [],
      details: [],
      effectiveSnookeringBalls: [],
      reason: 'All legal cue positions in the D must be considered.',
    };
  }

  const cue = cuePosition ?? options.cuePosition ?? findCue(balls);
  const on = ballOnNumbers(ballOn);
  const targets = balls.filter((b) => b.active && on.includes(b.n));

  if (!cue || targets.length === 0) {
    return {
      snookered: null,
      indeterminate: true,
      clearTargets: [],
      details: [],
      effectiveSnookeringBalls: [],
      reason: 'Cue position or ball on unavailable.',
    };
  }

  const rc = options.radius ?? radiusOf(cue);
  const eps = options.epsilon ?? 1e-8;
  // ⚠️ 掩码 = 252 时 on = [2..7]，所有彩球都是「目标球」，
  //    于是 blockers 里不含任何彩球——与插件第 117 行的口径逐字一致
  const blockers = balls.filter((b) => b.active && b.n > 0 && !on.includes(b.n));

  const details: SnookerTargetDetail[] = targets.map((target) => {
    const distance = hypot2(cue, target);
    const rr = rc + radiusOf(target);
    if (distance <= rr + eps) {
      // 贴住/重叠：单看这颗球无法判定（要贴球规则）
      return {
        target: target.i,
        indeterminate: true,
        leftBlockedBy: [],
        rightBlockedBy: [],
        effective: [],
        clear: false,
      };
    }

    const angle = Math.atan2(target.z - cue.z, target.x - cue.x);
    const halfAngle = Math.asin(Math.min(1, rr / distance));
    const travel = Math.sqrt(distance * distance - rr * rr);

    const edge = (sign: number): number[] => {
      const theta = angle + sign * halfAngle;
      const direction = { x: Math.cos(theta), z: Math.sin(theta) };
      return blockers
        .filter((b) => rayBlocker(cue, direction, travel, b, rc, eps))
        .map((b) => b.i);
    };

    const leftBlockedBy = edge(1);
    const rightBlockedBy = edge(-1);
    const both = unique([...leftBlockedBy, ...rightBlockedBy]);

    let nearest = Number.POSITIVE_INFINITY;
    for (const i of both) {
      const b = indexOfBall(balls, i);
      if (b) nearest = Math.min(nearest, hypot2(cue, b));
    }
    const effective = both.filter((i) => {
      const b = indexOfBall(balls, i);
      return b !== undefined && Math.abs(hypot2(cue, b) - nearest) <= eps;
    });

    return {
      target: target.i,
      indeterminate: false,
      leftBlockedBy,
      rightBlockedBy,
      effective,
      clear: both.length === 0,
    };
  });

  const clearTargets = details.filter((d) => d.clear).map((d) => d.target);
  const indeterminate = clearTargets.length === 0 && details.some((d) => d.indeterminate);
  const snookered = clearTargets.length > 0 ? false : indeterminate ? null : true;

  let effectiveSnookeringBalls = snookered ? details[0].effective.slice() : [];
  for (const d of details) {
    effectiveSnookeringBalls = effectiveSnookeringBalls.filter((i) => d.effective.includes(i));
  }

  return {
    snookered,
    indeterminate,
    clearTargets,
    details,
    effectiveSnookeringBalls,
    reason: '',
  };
}

// ---------------------------------------------------------------- hasDirectHit

/** `hasDirectHit()` 的返回类型（字段名与插件一致） */
export interface DirectHitResult {
  /** `true` = 存在能先碰到目标球的直线；`false` = 每条直线都先碰到非目标球；`null` = 无法判定 */
  hasDirectHit: boolean | null;
  indeterminate: boolean;
  /** 命中的目标球下标（无则 `null`） */
  target: number | null;
  /** 命中的方向（单位向量，只有 `x` / `z`） */
  direction: Vec2XZ | null;
  /** 母球球心与该目标球接触时的球心位置（有值时给出） */
  contactPoint?: Vec3XZY;
  /** 判定说明（与插件英文原文一致，便于逐行对照） */
  reason: string;
}

/** `hasDirectHit()` 的可选项 */
export interface DirectHitOptions {
  /** 母球在手中 → 永远 `null`（理由同 `isSnookered`） */
  inHand?: boolean;
  /** 母球半径 */
  radius?: number;
  /** 容差（默认 `1e-9`） */
  epsilon?: number;
  /** 母球位置 */
  cuePosition?: CueBallView | null;
  /** 可选的路径畅通回调（插件未在本工程里用到，保留签名以对齐移植） */
  isPathClear?: (from: Vec2XZ, to: Vec2XZ) => boolean;
}

/**
 * 是否能直接打到目标球（**只要目标球有任意一部分可见**，不要求两条极限边都可见）。
 *
 * **逐字移植**自插件 `hasDirectHit(balls, ballOn, cuePosition, options)`
 * （`extension.js` 第 143–198 行），含设计注释（原文）：
 *
 * > Proves visibility of any part of a legal ball, not both extreme edges.
 * > Ray collision order can only change at disc tangent angles or the angles
 * > of expanded-disc intersections. Test each angular cell plus its boundaries.
 * > This handles arbitrarily narrow positive gaps without a fixed angle grid.
 *
 * 做法（逐字对应）：
 * 1. 把每颗球化成以母球为原点的「膨胀圆盘」（半径 `rc + r_b`）；
 * 2. 收集所有**临界角**：每颗圆盘的左右切角 + 圆盘两两交点角；
 * 3. 再取每个临界角**与下一个临界角的中点**作为候选方向；
 * 4. 对每个候选方向，取射线最先碰到的圆盘；若最先碰到的（可能多颗并列）
 *    全是「目标球」且距离 > eps，就判定「能直接打到」。
 *
 * 本函数用于判 `Foul.MISS` 的「要不要征求对手意见」：
 * 有直接线路却完全没碰到 → 可疑的 miss；确实被斯诺克 → 不追加 miss 罚。
 */
export function hasDirectHit(
  balls: readonly BallView[],
  ballOn: number,
  cuePosition?: CueBallView | null,
  options: DirectHitOptions = {},
): DirectHitResult {
  const unknown = (reason: string): DirectHitResult => ({
    hasDirectHit: null,
    indeterminate: true,
    target: null,
    direction: null,
    reason,
  });

  if (options.inHand) return unknown('All legal cue positions in the D must be considered.');

  const cue = cuePosition ?? options.cuePosition ?? findCue(balls);
  if (!cue) return unknown('Cue position unavailable.');

  const on = ballOnNumbers(ballOn);
  const rc = options.radius ?? radiusOf(cue);
  const eps = options.epsilon ?? 1e-9;
  const objects = balls.filter((b) => b.n > 0 && b.active);
  if (!objects.some((b) => on.includes(b.n))) return unknown('Ball on unavailable.');

  const circles = objects.map((b) => ({
    b,
    x: b.x - cue.x,
    z: b.z - cue.z,
    r: rc + radiusOf(b),
  }));

  const tau = 2 * Math.PI;
  const normal = (a: number): number => ((a % tau) + tau) % tau;

  // ---- 1. 临界角：每个圆盘的左右切角 + 圆盘两两交点角 ----
  const angles: number[] = [];
  let touching = false;
  for (const c of circles) {
    const d = Math.hypot(c.x, c.z);
    if (d <= c.r + eps) {
      touching = true;
      continue;
    }
    const angle = Math.atan2(c.z, c.x);
    const h = Math.asin(c.r / d);
    angles.push(normal(angle - h), normal(angle + h), normal(angle));
  }

  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d <= eps || d > a.r + b.r + eps || d < Math.abs(a.r - b.r) - eps) continue;
      const along = (a.r * a.r - b.r * b.r + d * d) / (2 * d);
      const height = Math.sqrt(Math.max(0, a.r * a.r - along * along));
      const x = a.x + (along * dx) / d;
      const z = a.z + (along * dz) / d;
      angles.push(
        normal(Math.atan2(z + (height * dx) / d, x - (height * dz) / d)),
        normal(Math.atan2(z - (height * dx) / d, x + (height * dz) / d)),
      );
    }
  }

  angles.sort((a, b) => a - b);

  // ---- 2. 候选方向 = 所有临界角 + 相邻临界角的中点 ----
  const candidates = angles.slice();
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + tau;
    candidates.push(normal((angles[i] + next) / 2));
  }

  // ---- 3. 逐个候选方向求「最先碰到的圆盘」 ----
  for (const angle of candidates) {
    const direction = { x: Math.cos(angle), z: Math.sin(angle) };
    const entries: { i: number; n: number; t: number }[] = [];
    for (const c of circles) {
      const projection = c.x * direction.x + c.z * direction.z;
      const discriminant = c.r * c.r - (c.x * c.x + c.z * c.z - projection * projection);
      if (discriminant < -eps) continue;
      const root = Math.sqrt(Math.max(0, discriminant));
      const near = projection - root;
      const far = projection + root;
      if (far < eps) continue;
      entries.push({ i: c.b.i, n: c.b.n, t: Math.max(0, near) });
    }
    if (entries.length === 0) continue;

    let nearest = Number.POSITIVE_INFINITY;
    for (const e of entries) nearest = Math.min(nearest, e.t);
    const first = entries.filter((e) => Math.abs(e.t - nearest) <= eps);
    if (first.every((e) => on.includes(e.n)) && nearest > eps) {
      const point = {
        x: cue.x + direction.x * nearest,
        y: cue.y,
        z: cue.z + direction.z * nearest,
      };
      if (options.isPathClear && !options.isPathClear(cue, point)) continue;
      return {
        hasDirectHit: true,
        indeterminate: false,
        target: first[0].i,
        direction,
        contactPoint: point,
        reason: 'Direct first contact with a ball on is available.',
      };
    }
  }

  if (touching) {
    return unknown('Cue is touching or overlapping an object; touching-ball ruling required.');
  }
  return {
    hasDirectHit: false,
    indeterminate: false,
    target: null,
    direction: null,
    reason: 'Every straight ray to a ball on first meets a ball not on.',
  };
}

// ---------------------------------------------------------------- inferColour

/** `inferColour()` 的返回类型（字段名与插件一致） */
export interface InferredColour {
  /** 推断出的彩球球号（2..7）；无法唯一推断时为 `null` */
  colour: number | null;
  /** 该球的**下标**（唯一身份） */
  ballIndex: number | null;
  /** 说明（沿用插件的英文原因串，便于逐行对照） */
  reason: string;
}

/**
 * 从**出杆方向**推断被瞄的彩球（在击球**之前**用，不看结果）。
 *
 * **逐字移植**自插件 `inferColour(balls, direction)`
 * （`extension.js` 第 200–224 行），含设计注释（原文）：
 *
 * > Nominate BEFORE the stroke from the current horizontal aim, never from its
 * > eventual outcome. A farther ball on the same ray cannot obscure the intent
 * > to hit the nearer ball. Touching/tangent/tied contacts need a declaration.
 * ——「必须在出杆**之前**按当前水平瞄准方向指定，绝不能用事后结果反推。
 *    同一条射线上更远的球不能掩盖打近球的意图。贴球/相切/并列接触需要明确声明。」
 *
 * 原因串（与插件一致）：`invalid-aim` / `touching` / `no-direct-target` /
 * `ambiguous` / `blocked-by-red` / `direct`。
 */
export function inferColour(balls: readonly BallView[], direction: Vec2XZ): InferredColour {
  const unknown = (reason: string): InferredColour => ({
    colour: null,
    ballIndex: null,
    reason,
  });

  const cue = findCue(balls);
  const length = Math.hypot(direction?.x ?? Number.NaN, direction?.z ?? Number.NaN);
  if (!cue || !Number.isFinite(length) || length < 1e-9) return unknown('invalid-aim');

  const dx = direction.x / length;
  const dz = direction.z / length;
  const entries: { b: BallView; t: number; tangent: boolean }[] = [];

  for (const b of balls) {
    if (!b.active || b.n < 1) continue;
    const x = b.x - cue.x;
    const z = b.z - cue.z;
    const rr = radiusOf(cue) + radiusOf(b);
    if (Math.hypot(x, z) <= rr + 1e-8) return unknown('touching');
    const projection = x * dx + z * dz;
    const disc = rr * rr - (x * x + z * z - projection * projection);
    if (projection <= 0 || disc < -1e-12) continue;
    entries.push({
      b,
      t: projection - Math.sqrt(Math.max(0, disc)),
      tangent: disc <= 1e-12,
    });
  }

  entries.sort((a, b) => a.t - b.t);
  if (entries.length === 0) return unknown('no-direct-target');

  const first = entries[0];
  if (first.tangent || (entries[1] && entries[1].t - first.t < 1e-7)) return unknown('ambiguous');
  if (first.b.n < 2) return unknown('blocked-by-red');
  return { colour: first.b.n, ballIndex: first.b.i, reason: 'direct' };
}

// ---------------------------------------------------------------- 目标球工具

/**
 * 把球号位掩码翻成「目标球视图列表」。
 *
 * 只是 `targetsForMask()` 的转发（插件里这段逻辑散在
 * `isSnookered` / `hasDirectHit` / `touchingStatus` 三处，本工程集中一份）。
 */
export function targetsOf(balls: readonly BallView[], ballOn: number): BallView[] {
  return targetsForMask(balls, ballOn);
}

/** 插件里的 `RADIUS` 常量值（0.02625），转出便于测试断言 */
export const PLUGIN_RADIUS = RADIUS;
