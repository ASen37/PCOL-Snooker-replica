/**
 * 规则层的**球状态视图**（本工程自己的类型，**不依赖物理内核内部结构**）。
 *
 * ## 为什么要有这一层
 *
 * 移植插件的规则函数时，插件吃的是宿主（原版 PCOL）的球对象，
 * 形状是 `{ i, n, x, y, z, r, active }`（`i` = 下标、`n` = 球号、`r` = 半径）。
 *
 * ⚠️ 那个形状**不是**本工程的 `BallBody`（`physics/body/BallBody.ts`）：
 * 后者的位置在 `position: Vec3`、半径在 `radius`、下标要靠 `World.balls.indexOf()`。
 * 直接让规则层去读 `BallBody` 会把「规则」和「物理内核」焊死
 * （docs/10 §1.3 的分层要求，也是 M3 判罚可单测、可回放的前提）。
 *
 * 所以本模块提供：
 *
 * | 名字 | 作用 |
 * |---|---|
 * | `BallView` / `CueBallView` | 规则层认的**只读**球形状（`x/y/z/r/active/i/n`） |
 * | `RULE_BALL_RADIUS` | 兜底半径（复用 `masks.ts` 的插件常量 `RADIUS = 0.02625`） |
 * | `adaptBall()` / `adaptBalls()` | 从**任何**符合 `PhysicsBallLike` 的对象转过来 |
 * | `PhysicsBallView` | 活视图：每次读属性都取物理世界的当前值 |
 * | `isTouching()` / `touchingBalls()` / `touchingStatus()` | 贴球判定（移植自插件 @67） |
 *
 * `PhysicsBallLike` 是**结构类型**：`BallBody` 天然满足它，
 * 但测试里的手写球对象也满足它 —— 于是规则层的单测不需要物理世界。
 *
 * ## ⚠️ 给使用方的一条 lint 提示
 *
 * 本模块 `import` 了 `masks.js` 的常量，而 `masks.js` **不**转出本模块的类型。
 * 调用方（测试尤其）请**直接从 `rules/ballView.ts` 取类型**：
 *
 * ```ts
 * import { RADIUS, RED } from '../rules/masks.js';
 * import { type BallView } from '../rules/ballView.js';   // ✅
 * ```
 *
 * 从 `masks.js` 去取 `BallView` 虽然也能编译（`src/index.ts` 的 `export *` 会带上），
 * 但 typescript-eslint 的类型服务在两个模块相互引用时会解析成 `error` 类型，
 * 于是 `return [球, 球]` 这类写法会被 `no-unsafe-return` 误报。
 */
import { RADIUS, TOUCH_EPS, ballOnNumbers, COLOUR_ALL, isBallOn } from './masks.js';

// ---------------------------------------------------------------- 类型

/** 水平位置（`x` 沿球台长边，`z` 沿短边；**y 是高度**） */
export interface Vec2XZ {
  x: number;
  z: number;
}

/** 三维位置（插件的 `{x, y, z}`，`y` 为球心高度） */
export interface Vec3XZY {
  x: number;
  y: number;
  z: number;
}

/**
 * 规则层的球视图（**只读**）。
 *
 * 字段名与插件逐字一致，便于逐行对照移植：
 * - `i` 下标（球在球组里的位置，**唯一身份**；15 颗红球的球号都是 1）
 * - `n` 球号（0 白、1 红、2 黄、3 绿、4 棕、5 蓝、6 粉、7 黑）
 * - `x` / `y` / `z` 球心位置（米）
 * - `r` 半径（米；0 表示「未知，用 `RULE_BALL_RADIUS` 兜底」）
 * - `active` 是否还在台面上
 */
export interface BallView {
  readonly i: number;
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly active: boolean;
}

/** 母球的视图（没有球号语义，位置可能有版本号用于缓存） */
export interface CueBallView extends BallView {
  /**
   * 位置版本号（可选）。
   *
   * `PhysicsBallView` 适配器每步会 +1，用来让「按位置缓存」的函数
   * （例如 `touchingStatus`）知道该重算。手写测试对象可以不提供。
   */
  readonly version?: number;
}

/**
 * 物理层「看起来像球」的最小结构。
 *
 * ⚠️ 只要求**结构性**满足：`BallBody`、测试里的手写对象都能直接传进来。
 *    这是规则层不依赖物理内核的具体类、却又能从真实世界取数的关键。
 */
export interface PhysicsBallLike {
  readonly number: number;
  readonly radius: number;
  readonly active: boolean;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

/** 兜底球半径（= 插件 `RADIUS`，见 `masks.ts`）。测试与无半径的球视图都用它 */
export const RULE_BALL_RADIUS = RADIUS;

// ---------------------------------------------------------------- 取值

/** 球视图的半径（`r > 0` 用它，否则回落到 `RULE_BALL_RADIUS`）—— 逐字对应插件的 `radius(b)` */
export function radiusOf(ball: BallView, fallback = RULE_BALL_RADIUS): number {
  return ball.r > 0 ? ball.r : fallback;
}

/** 球是否在台面上 —— 对应插件 `const active = b => b.active !== false` */
export function isActive(ball: BallView): boolean {
  return ball.active;
}

/** 找母球（球号 0 且 active）—— 对应插件到处出现的 `balls.find(b => b.n === 0 && active(b))` */
export function findCue(balls: readonly BallView[]): BallView | null {
  for (const b of balls) {
    if (b.n === 0 && b.active) return b;
  }
  return null;
}

/**
 * 球号位掩码 → 目标球视图列表。
 *
 * 逐字对应插件的
 * ```js
 * const on = ballOnNumbers(ballOn);
 * const targets = balls.filter(b => active(b) && on.includes(b.n));
 * ```
 * 掩码若为 `COLOUR_ALL`（252）且给了 `nominatedColour`，则**只认那一颗彩球**
 * —— 与插件 `touchingStatus()`（第 70 行）的口径一致。
 */
export function targetsForMask(
  balls: readonly BallView[],
  ballOn: number,
  nominatedColour: number | null = null,
): BallView[] {
  if (ballOn === COLOUR_ALL && nominatedColour !== null) {
    return balls.filter((b) => b.active && b.n === nominatedColour);
  }
  const on = ballOnNumbers(ballOn);
  return balls.filter((b) => b.active && on.includes(b.n));
}

// ---------------------------------------------------------------- 适配

/**
 * 把物理球转成规则层球视图。
 *
 * @param ball 任何结构上像球的对象（`BallBody` 即可）
 * @param index 下标（= 球在 `World.balls` 里的位置；**唯一身份**）
 */
export function adaptBall(ball: PhysicsBallLike, index: number): BallView {
  return {
    i: index,
    n: ball.number,
    x: ball.position.x,
    y: ball.position.y,
    z: ball.position.z,
    r: ball.radius,
    active: ball.active,
  };
}

/** 批量适配（顺序即下标） */
export function adaptBalls(balls: readonly PhysicsBallLike[]): BallView[] {
  return balls.map((b, i) => adaptBall(b, i));
}

/**
 * 「活视图」适配器：**每次读取都反映物理世界的当前状态**。
 *
 * ⚠️ 关键点：`adaptBall()` 是**快照**（拿到之后就固定了），
 *    而物理世界每步都在动。规则函数要吃「击球前那一刻」的球位，
 *    所以这里在每次属性读取时现取，并用 `version` 暴露「位置变过没有」。
 *
 * ```ts
 * const view = new PhysicsBallView(world, 0); // 母球
 * view.x; // 总是当前值
 * ```
 */
export class PhysicsBallView implements CueBallView {
  private readonly ball: PhysicsBallLike;
  private readonly index: number;

  constructor(ball: PhysicsBallLike, index: number) {
    this.ball = ball;
    this.index = index;
  }

  get i(): number {
    return this.index;
  }

  get n(): number {
    return this.ball.number;
  }

  get x(): number {
    return this.ball.position.x;
  }

  get y(): number {
    return this.ball.position.y;
  }

  get z(): number {
    return this.ball.position.z;
  }

  get r(): number {
    return this.ball.radius;
  }

  get active(): boolean {
    return this.ball.active;
  }

  /**
   * 位置版本号。
   *
   * 取「球号 + 位置分量的整数化」的组合——只要球位变了，值就变。
   * 这足够 `touchingStatus()` 之类的缓存判据使用，且**不引入任何状态**
   * （不写物理对象，符合「规则层只读」的要求）。
   */
  get version(): number {
    return (
      (this.ball.number + 1) * 1e9 +
      Math.round(this.ball.position.x * 1e6) * 1e3 +
      Math.round(this.ball.position.z * 1e6)
    );
  }
}

// ---------------------------------------------------------------- 贴球

/**
 * 两颗球是否相贴。
 *
 * 逐字对应插件（第 69 行与 `touchingStatus()`）：
 * ```js
 * Math.hypot(cue.x-b.x, cue.y-b.y, cue.z-b.z) <= radius(cue) + radius(b) + TOUCH_EPS
 * ```
 * 注意是**三维球心距**（含高度），不是水平距离——球腾空时不算贴。
 *
 * @param eps 额外容差（默认 `TOUCH_EPS`）
 */
export function isTouching(a: BallView, b: BallView, eps = TOUCH_EPS): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) <= radiusOf(a) + radiusOf(b) + eps;
}

/**
 * 与母球相贴的球（不含母球自己、不含非活跃球）。
 *
 * 逐字对应插件 `touchingStatus()` 里的
 * ```js
 * const touched = cue ? balls.filter(b => b.n > 0 && active(b) && Math.hypot(...) <= ...) : [];
 * ```
 */
export function touchingBalls(cue: BallView, balls: readonly BallView[]): BallView[] {
  const out: BallView[] = [];
  for (const b of balls) {
    if (b.n === 0 || !b.active) continue;
    if (isTouching(cue, b)) out.push(b);
  }
  return out;
}

/** `touchingStatus()` 的返回值（字段名与插件一致） */
export interface TouchingStatus {
  /** 与母球相贴的球的下标（插件 `indices`） */
  indices: number[];
  /** 其中**算作已碰目标球**的那些球的下标（插件 `eligibleIndices`） */
  eligibleIndices: number[];
  /**
   * 「合法打离即视为已碰目标」是否成立。
   *
   * 判空杆（`Foul.MISS`）必须结合它，见 `physics/ShotLog.ts` 文件头的使用提示。
   */
  deemedHit: boolean;
  /** 目标球是「任选彩球」且贴着彩球时必须明确声明 */
  requiresColourDeclaration: boolean;
  /** 判定容差（永远是 `TOUCH_EPS`，透出来便于日志与测试） */
  tolerance: number;
}

/**
 * 贴球状态（决定「贴球打离算不算碰到目标」）。
 *
 * **逐字移植**自插件 `touchingStatus({balls, ballOn, nominatedColour, freeBallNominee})`
 * （`reference/pcol-snooker-enhancements/extension.js` 第 67–73 行）：
 *
 * ```js
 * function touchingStatus({balls,ballOn,nominatedColour=null,freeBallNominee=null}) {
 *   const cue=balls.find(b=>b.n===0 && active(b));
 *   const touched=cue?balls.filter(b=>b.n>0 && active(b) &&
 *     Math.hypot(cue.x-b.x,cue.y-b.y,cue.z-b.z)<=radius(cue)+radius(b)+TOUCH_EPS):[];
 *   const on=ballOn===COLOUR_ALL?(nominatedColour?[nominatedColour]:[]):ballOnNumbers(ballOn);
 *   const eligible=freeBallNominee!=null?touched.filter(b=>b.i===freeBallNominee)
 *                                       :touched.filter(b=>on.includes(b.n));
 *   return {indices:touched.map(b=>b.i),eligibleIndices:eligible.map(b=>b.i),
 *           deemedHit:eligible.length>0,
 *           requiresColourDeclaration:ballOn===COLOUR_ALL && touched.some(b=>b.n>=2),
 *           tolerance:TOUCH_EPS};
 * }
 * ```
 *
 * ⚠️ 本工程的 `ballOn` 语义与插件一致（位掩码；`COLOUR_ALL` = 252），
 *    但**球号约定也一致**（0 白、1 红、2…7 彩），所以逐字移植成立。
 */
export function touchingStatus(options: {
  balls: readonly BallView[];
  ballOn: number;
  nominatedColour?: number | null;
  freeBallNominee?: number | null;
  cuePosition?: CueBallView | null;
}): TouchingStatus {
  const { balls, ballOn, nominatedColour = null, freeBallNominee = null } = options;
  const cue = options.cuePosition ?? findCue(balls);
  const touched = cue ? touchingBalls(cue, balls) : [];
  const on = ballOn === COLOUR_ALL ? (nominatedColour !== null ? [nominatedColour] : []) : ballOnNumbers(ballOn);
  const eligible =
    freeBallNominee !== null
      ? touched.filter((b) => b.i === freeBallNominee)
      : touched.filter((b) => on.includes(b.n));

  return {
    indices: touched.map((b) => b.i),
    eligibleIndices: eligible.map((b) => b.i),
    deemedHit: eligible.length > 0,
    requiresColourDeclaration: ballOn === COLOUR_ALL && touched.some((b) => b.n >= 2),
    tolerance: TOUCH_EPS,
  };
}

/** 球号是否属于目标球集合（转出 `masks.ts` 的纯位判定，方便规则模块只 import 本文件） */
export { isBallOn };

/**
 * 把 `masks.ts` 的插件常量与球号工具**转出**一份。
 *
 * 理由：规则层的调用方（`geometry.ts` / `respot.ts` / 未来的 `adjudicate`）
 * 只需要 import 一个模块就能同时拿到「球视图」与「掩码/容差常量」，
 * 减少 import 行数、也让「规则层只吃插件口径常量」这件事一目了然。
 * 值的唯一定义处仍然是 `masks.ts`，这里只是再导出。
 */
export {
  COLOUR_ALL,
  CUE,
  RADIUS,
  RED,
  TOUCH_EPS,
  YELLOW,
  GREEN,
  BROWN,
  BLUE,
  PINK,
  BLACK,
  ballOnNumbers,
  ballMaskOf,
  MASK_BY_BALL_NUMBER,
} from './masks.js';
