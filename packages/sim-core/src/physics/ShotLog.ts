/**
 * 击球事件日志（docs/07 §8.4 —— M3 的前置件）。
 *
 * ## 为什么需要它
 *
 * 插件的 `adjudicate({ ballOn, nominatedColour, freeBallNominee, balls, firstHits,
 * potted, outOfBounds, jumpFoul, touchingAtStart, pushedTouching })` 是**纯函数**，
 * 但它要的输入（这一杆到底碰了谁、进了谁、飞了谁、有没有推杆、有没有腾空）
 * **物理内核原先什么都不记录**。本模块就是补这一层。
 *
 * 规则层只吃「击球前状态 + 本日志 + 击球后状态」，不读物理内部结构
 * ——于是判罚天然可单测、可回放，服务端与客户端（必要时）能拿同一份日志算出同一结果。
 *
 * ## ⚠️ 三条铁律
 *
 * 1. **只记录，不参与计算。** 本模块的所有写入都发生在物理推进之后/之旁，
 *    不改动任何速度、位置、接触顺序。M2 的硬性验收
 *    「同初始状态 + 同击球参数跑两次，球位逐位一致」在开/关日志两种情况下都必须成立
 *    （`test/physics/shotLog.test.ts` 有一条不变量测试专门盯这件事）。
 * 2. **纯数据。** `ShotLogData` 只有 number / boolean / 普通对象数组，
 *    可以 `JSON.stringify` 直接广播或落盘回放。
 * 3. **开销要小。** 物理每步都会跑：日志对象**每杆只分配一次**，
 *    之后一律 `push` 到已有数组；不开日志时所有钩子都在第一行 `return`。
 *
 * ## 落袋与出界的区分（M3-2a 已落地，此前的临时方案已删除）
 *
 * 物理只有**一个**「球掉下台面」的信号：球心 `position.y < world.lowestBoundY`
 * （= 台面高度 0.88 m，见 `World.lowestBoundY` 的说明——这是对原版的一处有意修正）。
 *
 * 但「掉下去」有两种完全不同的规则含义，**必须分开**：
 *
 * | 情形 | 规则含义 | 日志字段 |
 * |---|---|---|
 * | 球从袋口掉下去 | 落袋 | `potted` |
 * | 球被抬头打飞、越过库边落到台外 | 出界（`Foul.OFF_TABLE`） | `outOfBounds` |
 *
 * 分类判据在 `physics/pocketGeometry.ts`：拿**球心越过台面那一刻**的 `(x, z)`
 * 与 `data/playArea.ts` 的六个袋口中心比对，距离 ≤ `POCKET_CAPTURE_RADIUS`（0.22 m）
 * 判落袋，否则判出界。阈值与依据（真进球 < 0.22、飞出台面 > 1.33，实测 200+ 样本）
 * 一并写在那个文件里。
 *
 * 因此 `potted` 与 `outOfBounds` 从 M3-2a 起是**互斥**的两个列表
 * （此前是同一份内容，那是临时方案）。
 *
 * ## 各字段的采集点与容差
 *
 * | 字段 | 采集点 | 说明 |
 * |---|---|---|
 * | `touchingAtStart` | `begin()`（= `shoot()` 时） | 球心距 ≤ `r1 + r2 + TOUCH_EPS`（插件同款容差 1e-5） |
 * | `firstHits` | `detectContacts()` 的球-球接触 | **同一子步内**同时撞上的球（只有接近中的接触才算，见 `CONTACT_APPROACH_EPS`） |
 * | `pushedTouching` | 同上 | 见 `noteCueContact()` 的判据 |
 * | `potted` / `outOfBounds` | `checkOutOfBounds()` | 互斥，判据见上面的「落袋与出界的区分」 |
 * | `heightTrace` | `internalStep()` 每物理步 | 只采**白球**球心高度；`t` = 本杆开始后的秒数 |
 * | `cueBallHitAnything` | 同 `firstHits` | 白球是否撞上过任何球（空杆判定的直接输入） |
 * | `\*Indices`（M3-2b） | 与对应的球号通道**同一时刻** | **下标**口径（`i`），与球号数组同序同长 |
 * | `contactEvents`（M3-2b） | `detectContacts()` | **白球参与**的球-球 / 库边接触，带下标与 `t` |
 * | `airborneTrace`（M3-2b） | `sampleAirborne()` | **仅在腾空期**逐行深拷贝全球位置快照 |
 *
 * ## ⚠️ 给 M3-2 的两条使用提示
 *
 * 1. **空杆判定必须结合 `touchingAtStart`**：贴着一颗球把它**打离**时
 *    `firstHits` 是空的（白球确实没「撞上」任何球），但按规则这不算空杆
 *    ——插件用 `touchingStatus().deemedHit` 把「贴着的目标球」视同已经碰到
 *    （见 extension.js 第 67–73 行）。别只看 `cueBallHitAnything` 就判 `Foul.MISS`。
 * 2. **`firstHits` 的颗粒度**：本日志按「一次 `detectContacts()` 调用」（CCD 细分时
 *    即一个子步）判定「同时击中」；插件按「一个物理步（`evolution`）+ 接触点相距 < 1e-5」
 *    判定。真要与插件逐位对齐时以插件为准。
 */
import { TOUCH_EPS } from '../rules/masks.js';
import type { BallBody } from './body/BallBody.js';
import type { BallOffTableKind } from './pocketGeometry.js';

/**
 * 球心高度采样点。
 *
 * - `t`：**本杆开始后**的秒数（= 经过的物理步数 × `stepSize`），不是世界绝对时间
 * - `y`：白球**球心**高度（米）。台面上静止时它是 `台面高度 + 球半径 ≈ 0.90625`
 */
export interface HeightSample {
  t: number;
  y: number;
}

/**
 * 某一时刻**一颗球**的位置快照（M3-2b 新增）。
 *
 * 逐字对应插件 `sample()` 里 `balls: bs` 的元素（`extension.js` 第 1238 行），
 * 即宿主 `balls(s.g)` 返回的 `{i, n, x, y, z, r, active}` 中我们真正用到的部分。
 *
 * ⚠️ 与 `ShotLogData.firstHits` 等**球号**通道不同，这里带 `i`（下标）：
 *    15 颗红球的球号都是 1，只有下标才是唯一身份（`evaluateJump` 全靠它）。
 */
export interface AirborneBallSample {
  /** 下标（球在 `World.balls` 里的位置，**唯一身份**） */
  i: number;
  /** 球号（0 白、1 红、2…7 彩） */
  n: number;
  /** 球心位置（米） */
  x: number;
  y: number;
  z: number;
  /** 该时刻是否还在台面上 */
  active: boolean;
}

/**
 * 腾空期的一个采样行（M3-2b 新增）。
 *
 * 逐字对应插件的 `shot.trace[k] = { t, x, y, z, balls }`（`extension.js` 第 1238 行）：
 * `x/y/z` 是**白球**球心，`balls` 是这一时刻**所有球**的位置快照。
 * 插件的 `sampleBall()`（@227）正是靠 `sample.balls.find(v => v.i === b.i)` 取别的球，
 * 所以「一行带全部球」这个形状必须保留。
 *
 * ⚠️ `t` 的单位：本工程用**本杆开始后的秒数**（与 `HeightSample.t` 同源）；
 *    插件用「采样序号」（`t = shot.trace.length`）。两者都只是**单调标尺**，
 *    `evaluateJump` / `ballAt` 只用它比较大小与算插值比例，因此语义等价。
 */
export interface AirborneTraceRow {
  /** 本杆开始后的秒数 */
  t: number;
  /** 白球球心（插件 `trace[k].x/y/z`） */
  x: number;
  y: number;
  z: number;
  /** 该时刻全部球的位置快照（插件 `trace[k].balls`） */
  balls: AirborneBallSample[];
}

/** 接触事件的类型：球-球（`'ball'`）或白球-库边（`'cushion'`） */
export type ShotContactKind = 'ball' | 'cushion';

/**
 * 一次接触事件（M3-2b 新增）。
 *
 * 逐字对应插件 `shot.contacts` 的元素（`extension.js` 第 1257 / 1284 行）：
 * ```js
 * shot.contacts.push({t:row.t,kind:'cushion',evolution:...,x:row.x,y:row.y,z:row.z});
 * shot.contacts.push({t:row.t,ballIndex:obj.index,evolution:...,x:row.x,y:row.y,z:row.z,legal:...});
 * ```
 *
 * ⚠️ 物理层**只记事实**：`kind` 与 `ballIndex`。插件的 `legal` 字段由**宿主**算
 *    （它需要 `ballOn` / `nominatedColour` / `freeBallNominee` / `deemedHit` 这些规则信息，
 *    见第 1280–1284 行），本工程同理——留给规则层用
 *    `rules/jump.ts` 的 `annotateContactLegality()` 补，物理层不认识规则。
 *    字段仍然保留在类型里，便于规则层原地写入或另建副本。
 *
 * ⚠️ `legal` 缺失时 `evaluateJump` 的语义：插件注释（第 266–268 行）
 *    「`legal` is only needed for exception 20(c). Missing legal metadata is
 *    treated conservatively」——即 `prior.legal !== false` 对 `undefined` 成立，
 *    于是「先碰到球再返回」的例外照常生效。
 */
export interface ShotContactEvent {
  /** 本杆开始后的秒数 */
  t: number;
  /** 事件类型 */
  kind: ShotContactKind;
  /** 被碰到的球**下标**（`kind === 'cushion'` 时为 `undefined`） */
  ballIndex?: number;
  /** 该次接触在规则上是否合法（**只**用于 `evaluateJump` 的例外 20(c)） */
  legal?: boolean;
}

/**
 * 记录库边接触时要用到的碰撞面特征（结构类型，避免物理记录器依赖 `PolyBody` 具体类）。
 *
 * 四个字段一一对应插件 `recordSolvedContact()` 里的过滤条件
 * （`extension.js` 第 1252 行）：`contact.bj.end || contact.bj.tunnel` 与
 * `Math.abs(normal.y) >= .7`（排除台面/袋口斜面）。`ground` 是插件那边
 * 「台面接触不算撞击」的同一件事（`World.makePredictorCallback` 也这么用）。
 */
export interface PolyLike {
  readonly ground: boolean;
  readonly tunnel: boolean;
  readonly end: boolean;
  readonly normal: { readonly y: number };
}

/**
 * 一次击球的事件日志（纯数据，可 JSON 序列化）。
 *
 * ⚠️ 这里的球号（`number`）**不是**球的唯一标识：15 颗红球的球号都是 `1`。
 *    判罚只需要球号（`ballOn` 位掩码按球号判定；需要重摆的彩球球号唯一），
 *    所以按主人要求记球号；但**「是哪一颗红球」在这个日志里是丢失的**。
 *    插件内部用的是**下标**（`b.i`），M3-2 若需要下标身份，要在这一层再补通道。
 */
export interface ShotLogData {
  /** 白球**首次球-球接触**撞上的球号（同一子步内同时撞上的会一起记进来） */
  firstHits: number[];
  /** **落袋**（从袋口掉下去）的球号，按落袋顺序（母球落袋时含 `0`） */
  potted: number[];
  /** **飞出球台**（越过库边落到台外）的球号，按停用顺序。与 `potted` **互斥** */
  outOfBounds: number[];
  /** 球心高度采样（至少含白球；`heightTrace[0]` 是击球瞬间） */
  heightTrace: HeightSample[];
  /** 击球开始时**与白球相贴**的球号 */
  touchingAtStart: number[];
  /** 上述贴着的球里，在击球瞬间被白球推走的球号（推杆判据） */
  pushedTouching: number[];

  // ------------------------------------------------------------------
  // M3-2b 新增：**下标**身份通道 + 接触事件 + 腾空轨迹
  //
  // ⚠️ 为什么要补下标：插件的 `adjudicate()` / `evaluateJump()` 内部一律用 `b.i`
  //    （见 extension.js 第 328–334 行的自述「Indices identify firstHits
  //    (simultaneous), potted, outOfBounds and nominee」）。15 颗红球的球号都是 1，
  //    只靠球号无法区分「贴的是哪一颗红球」，M3-1 的文件头也把这条记为 M3-2 的待办。
  //    下标在 `World.balls` 的顺序里是稳定的（`addBall` 只在 `reset()` 前调用），
  //    所以「击球前下标」与「击球后下标」指向同一颗球。
  //
  // ⚠️ 这些平行数组与上面的球号数组**同序同长**，只是标识口径不同。
  //    球号数组保持不变，是为了不破坏 M3-1 的既有语义与测试。
  // ------------------------------------------------------------------

  /** 与 `touchingAtStart` **同序**的球下标 */
  touchingAtStartIndices: number[];
  /** 与 `pushedTouching` **同序**的球下标 */
  pushedTouchingIndices: number[];
  /**
   * 与 `firstHits` **同序**的球下标。
   *
   * ⚠️ 语义差别：`firstHits` 与它同时写入，但 `firstHits` 里 15 颗红球会退化成
   *    重复的 `1`，而这里逐个保留「是哪一颗红球」。
   */
  firstHitsIndices: number[];
  /** 与 `potted` **同序**的球下标 */
  pottedIndices: number[];
  /** 与 `outOfBounds` **同序**的球下标 */
  outOfBoundsIndices: number[];
  /**
   * 接触事件序列（按发生顺序）。
   *
   * 供插件 `evaluateJump()` 的 `contactEvents` 参数使用（@271）：
   * 它要判「白球腾空期间有没有碰到过球/库」，以及例外 20(a)/(b)/(c)。
   */
  contactEvents: ShotContactEvent[];
  /**
   * **腾空期**的轨迹采样（含全部球的位置快照）。
   *
   * 对应插件的 `shot.trace`（@1238）。本工程**只在有球腾空时记录**，
   * 理由与内存控制见 `ShotLogRecorder.sampleAirborne()` 的说明。
   * 没有球腾空的击球（例如直线推杆）里它通常是空数组。
   */
  airborneTrace: AirborneTraceRow[];
  /**
   * 腾空轨迹是否**溢出**（达到 `MAX_AIRBORNE_TRACE_ROWS` 后停止记录）。
   *
   * 对应插件的 `shot.overflow`（@1237：`if (t > 15000) { shot.overflow = true; return null; }`）：
   * 插件的宿主在溢出时会请裁判人工确认是否跳球（@1398），本工程同语义
   * ——规则层看到 `traceOverflow === true` 应把结果当作 `indeterminate`。
   */
  traceOverflow: boolean;
  /**
   * 白球是否**撞上**过任何球（空杆时是 `false`）。
   *
   * ⚠️ 与 `firstHits` 恒同步：贴着一颗球把它打离时这里也是 `false`，
   *    判空杆（`Foul.MISS`）必须结合 `touchingAtStart`，见文件头的「给 M3-2 的两条使用提示」。
   */
  cueBallHitAnything: boolean;
}

/** 造一份空日志（每杆一次；之后只往数组里 push，不再分配数组） */
export function createShotLog(): ShotLogData {
  return {
    firstHits: [],
    potted: [],
    outOfBounds: [],
    heightTrace: [],
    touchingAtStart: [],
    pushedTouching: [],
    cueBallHitAnything: false,
    // ---- M3-2b ----
    touchingAtStartIndices: [],
    pushedTouchingIndices: [],
    firstHitsIndices: [],
    pottedIndices: [],
    outOfBoundsIndices: [],
    contactEvents: [],
    airborneTrace: [],
    traceOverflow: false,
  };
}

/**
 * 腾空轨迹的最大行数（与插件 `if (t > 15000) … shot.overflow = true` 同量级）。
 *
 * 取 20000 而不是 15000：本工程的行**只在腾空期**产生，行数远小于插件的
 * 「每物理步一行」；这个上限只是防病态情况（球卡在台上弹跳不停）把内存吃光。
 * 一旦触顶就停止记录并置 `traceOverflow`，规则层据此保守处理。
 */
export const MAX_AIRBORNE_TRACE_ROWS = 20000;

/**
 * 「球算腾空」的判定容差（米）—— 逐字对应插件 `evaluateJump()` 里的
 * `const eps = Math.max(1e-6, rc * 0.002)`（`extension.js` 第 274 行）。
 *
 * 台面上静止的球球心高度就是 `台面 + 半径`，浮点误差在 1e-15 量级；
 * 取 5.25e-5（半径的 0.2%）是为了不把「求解器允许的微小穿透」误判成腾空。
 */
export function airborneEps(radius: number): number {
  return Math.max(1e-6, radius * 0.002);
}

/**
 * 「推杆」判据的速度阈值（m/s）。
 *
 * 对应插件里 `if (!(gained > 1e-7)) return;`（第 1255 / 1275 行）的那个 `1e-7`：
 * 只要白球沿接触法线**压向**相贴球的速度超过它，就算「把贴着的球推走了」。
 */
export const PUSH_APPROACH_EPS = 1e-7;

/**
 * 「真的撞上了」的接近速度阈值（m/s）。
 *
 * 对应插件 `recordSolvedContact()`（第 1248 行）：
 * ```js
 * if (!shot?.physical || s.predicting || !(closeSpeed < -1e-6)) return;
 * ```
 * ——插件的 `closeSpeed` 是「球-球相互靠近的速度」，只有**确实在靠近**
 * （接近速度 > 1e-6）才记一次接触；静止贴着的两颗球之间的接触事件一律不记。
 *
 * ⚠️ 这条过滤很关键，原因是本引擎的球-球接触判据是
 * `distance² < (r1 + r2)²`（严格小于），而两颗**精确相切**的球在
 * 双精度下可能恰好落进「重叠一个 ulp」的一侧 —— 于是「击球开始时相贴、
 * 然后朝反方向把球打离」这种合法打法，第一步也会被检出一次接触。
 * 若不加这条过滤，日志会把「打离贴球」错记成「碰到过球」，
 * 进而让规则层把一次合法击球判成空杆（MISS）。加过滤后与插件行为一致。
 */
export const CONTACT_APPROACH_EPS = 1e-6;

/**
 * 白球相对某颗球沿接触法线的**接近速度**（m/s，正值 = 正在压过去）。
 *
 * 取 `n̂ = normalize(other.pos − cue.pos)`，返回 `(vCue − vObj) · n̂`。
 * 插件里同名量写作 `closeSpeed = (vObj − vCue) · n̂`（符号相反），
 * 判定条件是 `closeSpeed < -1e-6` ⇔ 这里 `approach > 1e-6`。
 *
 * ⚠️ 用的是**求解之前**的速度（`detectContacts()` 位于求解器之前），
 *    因此它描述的是「撞击发生前两者在不在靠近」，而不是撞击之后的结果。
 */
function closingSpeed(cueBall: BallBody, other: BallBody): number {
  const dx = other.position.x - cueBall.position.x;
  const dy = other.position.y - cueBall.position.y;
  const dz = other.position.z - cueBall.position.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len === 0) return 0;
  return (
    ((cueBall.v.x - other.v.x) * dx +
      (cueBall.v.y - other.v.y) * dy +
      (cueBall.v.z - other.v.z) * dz) /
    len
  );
}

/**
 * 贴球是否已经分开的容差。
 *
 * 对应插件 `Math.hypot(...) > q.r + b.r + PCOLCore.TOUCH_EPS * 2`（第 1242 行）：
 * 分开的判定比「贴上」的判定宽一倍容差，避免在临界点上反复抖动。
 */
const SEPARATION_EPS = 2 * TOUCH_EPS;

/**
 * 找出击球开始时与白球相贴的球。
 *
 * 逐字对应插件的 `touchingStatus()`（第 67–73 行）：
 * ```js
 * const touched = cue ? balls.filter(b => b.n > 0 && active(b) &&
 *   Math.hypot(cue.x-b.x, cue.y-b.y, cue.z-b.z) <= radius(cue) + radius(b) + TOUCH_EPS) : [];
 * ```
 * 即：**三维球心距** ≤ 两半径和 + `TOUCH_EPS`，且排除母球自己与非活跃球。
 */
export function findTouchingBalls(cueBall: BallBody, balls: readonly BallBody[]): BallBody[] {
  const out: BallBody[] = [];
  for (const b of balls) {
    if (b === cueBall || !b.active || b.number === 0) continue;
    if (cueBall.position.distanceTo(b.position) <= cueBall.radius + b.radius + TOUCH_EPS) {
      out.push(b);
    }
  }
  return out;
}

/**
 * 击球事件记录器（`World` 持有一个，跨杆复用）。
 *
 * 设计要点：
 * - `begin()` **每杆新建**一个 `ShotLogData`（一杆一次分配，可以忽略）；
 *   上一杆的日志对象不会被复用改写，调用方拿到引用后可以放心广播/存档。
 * - 内部状态只有「当前日志 + 初始相贴集合 + 本子步接触球号 + 起始代数/步长 + 挂起标志」，
 *   全部在 `begin()` 时重置一次，之后每步只做常数级读写。
 * - `setSuspended(true)` 期间**所有写入都停**（预测器会调用 `shoot()`，
 *   但预测期的接触不是真实击球，绝不能污染日志）。
 */
export class ShotLogRecorder {
  /** 当前日志；未在击球中为 `null` */
  private log: ShotLogData | null = null;

  /**
   * 仍在「初始相贴」状态的球（用**对象引用**而不是球号：
   * 红球球号会重复，用球号会把 15 颗红球混为一谈）。
   */
  private readonly touchingInitial = new Set<BallBody>();

  /** 本次碰撞检测里白球「撞上」的球（复用数组，由 `commitStepHits()` 汇总进 `firstHits`） */
  private readonly stepHits: BallBody[] = [];

  /** 本杆开始时的演化代数，用于把采样换算成「本杆开始后的秒数」 */
  private startEvolution = 0;
  /** 固定步长（秒），`begin()` 时从世界取一次 */
  private stepSize = 0;
  /** 是否挂起（预测期） */
  private suspended = false;

  /**
   * 本杆开始时的球组引用（`begin()` 时存一次）。
   *
   * 只用来把球对象换算成**下标**（`indexOf`），球组本身在 `reset()` 之后不再增删，
   * 所以这个引用在整个记录期内都有效。用 O(n) 的 `indexOf` 而不是建 Map：
   * 只有真正发生接触/贴球时才调用，n = 22，开销可忽略。
   */
  private balls: readonly BallBody[] = [];

  // ------------------------------------------------------------ 腾空轨迹
  //
  // 记录策略：**只在有球腾空时**才逐行落盘（详见 `sampleAirborne()`）。
  // 为了做到这一点，每步都要先算一份「当前时刻的全球快照」，但它是在
  // **双缓冲**里原地改写的，不产生分配；只有真正落盘时才深拷贝一份。

  /** 击球瞬间的白球球心高度（= 插件 `evaluateJump` 的 `groundY`） */
  private groundY = Number.NaN;
  /** 腾空判定容差（`airborneEps(球半径)`） */
  private eps = 0;
  /** 是否处于「腾空记录期」（从起跳到全部落地那一步为止） */
  private tracing = false;
  /** 双缓冲：`rowBalls[0]` / `rowBalls[1]`，`bufferIndex` 指向「当前步」的那一份 */
  private readonly rowBalls: AirborneBallSample[][] = [[], []];
  /** `rowBalls[i]` 对应的时刻（秒） */
  private readonly rowTime = [0, 0];
  /** `rowBalls[i]` 对应的白球球心 */
  private readonly rowCue: { x: number; y: number; z: number }[] = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
  ];
  /** 当前步用哪一份缓冲（0 / 1） */
  private bufferIndex = 0;

  /** 当前日志（未在击球中为 `null`） */
  get data(): ShotLogData | null {
    return this.log;
  }

  /** 是否正在有效记录（既要有日志，又不能处于挂起状态） */
  private get recording(): boolean {
    return this.log !== null && !this.suspended;
  }

  /** 把演化代数换算成「本杆开始后的秒数」（与 `HeightSample.t` 同一标尺） */
  private timeOf(evolution: number): number {
    return (evolution - this.startEvolution) * this.stepSize;
  }

  /**
   * 开始记录一杆。
   *
   * @param cueBall 母球（环境未就绪时为 `null`，此时只建空日志）
   * @param balls 全部球
   * @param evolution 当前演化代数
   * @param stepSize 固定步长（秒）
   */
  begin(
    cueBall: BallBody | null,
    balls: readonly BallBody[],
    evolution: number,
    stepSize: number,
  ): ShotLogData {
    // 预测期：给一个立刻会被丢弃的日志，**不动**内部状态（真日志必须原地冻结）
    if (this.suspended) return createShotLog();

    const log = createShotLog();
    this.log = log;
    this.balls = balls;
    this.startEvolution = evolution;
    this.stepSize = stepSize;
    this.stepHits.length = 0;
    this.touchingInitial.clear();
    this.tracing = false;
    this.bufferIndex = 0;
    this.rowBalls[0].length = 0;
    this.rowBalls[1].length = 0;

    if (cueBall !== null) {
      const touched = findTouchingBalls(cueBall, balls);
      for (const b of touched) {
        log.touchingAtStart.push(b.number);
        log.touchingAtStartIndices.push(balls.indexOf(b));
        this.touchingInitial.add(b);
      }
      // 采样第 0 点 = 击球瞬间（规则层判跳球时要的 `groundY = cue.y` 就是它）
      log.heightTrace.push({ t: 0, y: cueBall.position.y });
      // 腾空判定的地面参考系（插件 `evaluateJump` 第 275 行 `const groundY = cue.y`）
      this.groundY = cueBall.position.y;
      this.eps = airborneEps(cueBall.radius);
      // 预填「击球瞬间」的全球快照到缓冲 0（**不落盘**）。
      // 它是「起跳前的地面行」：`evaluateJump()` 用
      // `while (start>0 && trace[start].y>groundY+eps) start--`（@306）往回找起跳点，
      // 若第一行就是腾空行，它会一路退到 0 而把整段轨迹当成起始点。
      // 只有真的发生腾空时这一行才会被写进 `airborneTrace`。
      this.fillRow(0, balls, 0);
      this.bufferIndex = 1;
    } else {
      this.groundY = Number.NaN;
      this.eps = 0;
    }
    return log;
  }

  /** 结束记录并交出日志（未在记录中返回 `null`） */
  end(): ShotLogData | null {
    const log = this.log;
    this.log = null;
    this.touchingInitial.clear();
    this.stepHits.length = 0;
    this.tracing = false;
    return log;
  }

  /** 挂起 / 恢复记录（预测器专用；挂起期间所有写入都跳过，内部状态保持冻结） */
  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
  }

  // ------------------------------------------------------------ 事件钩子

  /**
   * 每个子步：与白球相贴的球一旦分开（或已被停用），就不再算「初始相贴」。
   *
   * 对应插件第 1238–1243 行（`sample()` 里逐个 watch 检查）：
   * ```js
   * if (!b?.active || Math.hypot(q.x-b.x,q.y-b.y,q.z-b.z) > q.r + b.r + PCOLCore.TOUCH_EPS * 2)
   *   watch.initial = false;
   * ```
   */
  checkSeparations(cueBall: BallBody | null): void {
    if (!this.recording || this.touchingInitial.size === 0) return;
    if (cueBall === null) return;

    for (const b of this.touchingInitial) {
      const reach = cueBall.radius + b.radius + SEPARATION_EPS;
      if (!b.active || cueBall.position.distanceTo(b.position) > reach) {
        this.touchingInitial.delete(b);
      }
    }
  }

  /**
   * 白球撞到库边/袋口等**非台面**碰撞面。
   *
   * 对应插件第 1257–1258 行：白球吃到非球接触后
   * `for (const item of shot.touchWatches.values()) item.initial = false;`
   * ——「已经先吃到库了，之后再把贴着的球撞走就不算初始推杆」。
   */
  noteCueCushion(cueBall: BallBody | null, ball: BallBody, poly?: PolyLike, evolution = 0): void {
    if (!this.recording) return;
    if (cueBall === null || ball !== cueBall) return;

    // ---- M3-1 行为：先吃到库 → 之后的推动不算「初始推杆」----
    this.touchingInitial.clear();

    // ---- M3-2b 新增：白球-库边接触事件（供 evaluateJump 的例外 20(c)）----
    //
    // 判据逐条对应插件 `recordSolvedContact()` 的非球-球分支（第 1250–1259 行）：
    // - `if (!contact.isSS)`：只有**非**球-球接触才可能是库边事件；
    // - `if (!q || contact.bj.end || contact.bj.tunnel || !normal || Math.abs(normal.y) >= .7) return;`
    //   —— 白球必须参与、排除袋道末端（`end`）与袋道面（`tunnel`）、
    //      排除法线近乎竖直的面（那是台面/袋口斜面，不是库边）。
    // ⚠️ **已简化**：插件还要求「白球沿法线获得的速度 > 1e-7」（它读的是求解**之后**
    //    的速度，本记录器在检测阶段没有这个量）。少这一条只会让库边事件**多**记，
    //    而 20(c) 是**免责**例外，所以偏差方向是「偏袒击球方」，不会制造冤判。
    if (poly === undefined) return;
    if (poly.ground || poly.tunnel || poly.end) return;
    if (Math.abs(poly.normal.y) >= 0.7) return;
    this.log!.contactEvents.push({ t: this.timeOf(evolution), kind: 'cushion' });
  }

  /**
   * 白球与某颗球的接触被检出（`World.detectContacts()` 里**每一对**球-球接触都会调用）。
   *
   * 两件事：
   * 1. 若这次接触是**真的撞上**（接近速度 > `CONTACT_APPROACH_EPS`），记进 `stepHits`，
   *    由 `commitStepHits()` 汇总成 `firstHits`；
   * 2. 若这颗球本来与白球相贴 → 检查「白球是不是在**压向**它」（推杆判据）。
   *
   * ⚠️ 与 `World.result.firstKissIndex` 的**语义差别**（有意为之）：
   *    `result` 记的是「碰到过」（任何接触，M2 的基线口径）；
   *    本日志记的是「**撞上过**」（只算接近中的接触，插件口径）。
   *    两者不一致的唯一现实场景就是「击球开始时相贴，然后打离」——
   *    那种情况在插件里靠 `touchingAtStart` + `deemedHit` 处理，不算空杆。
   *
   * ## 推杆判据（与插件的等价性说明）
   *
   * 插件在**求解之后**看这颗球**获得的**沿「白球 → 它」方向的速度
   * （第 1271–1275 行）：
   * ```js
   * const gained = ((obj.v - beforeV) · (obj.position - q.position)) / |...|;
   * if (!(gained > 1e-7)) return;
   * ```
   * 本实现用的是**求解之前**的接近速度 `(vCue − vObj) · n̂`（见 `closingSpeed`），
   * 两者同号同义（被压向 → 求解后必然获得同向速度），只是本实现不去读求解结果。
   * 阈值同为 `1e-7`（`PUSH_APPROACH_EPS`）。
   *
   * ⚠️ **已简化**：插件还区分「贴着的球是被第三颗球推动的」（那种不算推杆）。
   *    本实现把这个情形交给 `checkSeparations()` 兜住
   *    ——第三颗球把它推离白球时两者即分离，`initial` 标记随之清除。
   *    如果第三颗球把它推得**仍与白球相贴**、且方向是压向白球，本实现会误判成推杆。
   *    这属于 M3-2 判罚精修的范围，届时可在 `adjudicate` 侧结合接触序列再筛。
   */
  noteCueContact(cueBall: BallBody, other: BallBody): void {
    if (!this.recording) return;

    const approach = closingSpeed(cueBall, other);
    // 静止相贴/擦过不算「撞上」（见 CONTACT_APPROACH_EPS 的说明）
    if (approach <= CONTACT_APPROACH_EPS) return;

    this.stepHits.push(other);

    if (this.touchingInitial.delete(other) && approach > PUSH_APPROACH_EPS) {
      this.log!.pushedTouching.push(other.number);
      this.log!.pushedTouchingIndices.push(this.balls.indexOf(other));
    }
  }

  /**
   * **任意一对**球的接触被检出（M3-2b 新增；`World.detectContacts()` 里每一对都会调用）。
   *
   * 只记事实：`{ t, kind:'ball', ballIndex }`，按下标（唯一身份）。
   * 判定「算不算撞上」用的是与 `noteCueContact()` 同一条容差
   * （插件的 `closeSpeed < -1e-6`，见 `CONTACT_APPROACH_EPS`），
   * 因为插件记录接触事件时用的也是这条过滤（`extension.js` 第 1248 行）。
   *
   * ⚠️ 与 M3-1 的 `noteCueContact()` **互不影响**：后者写的是 `firstHits` /
   *    `pushedTouching`（M2 基线口径 + 插件推杆口径），本方法写的是 M3-2b 的
   *    接触事件序列。两者分开是为了不给 M3-1 的既有不变量测试增加风险。
   *
   * @param a 参与接触的一颗球
   * @param b 参与接触的另一颗球
   * @param evolution 当前演化代数（用来算事件的 `t`）
   */
  noteContact(a: BallBody, b: BallBody, evolution: number): void {
    if (!this.recording) return;

    // ⚠️ 插件的 `shot.contacts` **只记白球参与的接触**：
    //    `const q = contact.bi.number===0 ? contact.bi : contact.isSS &&
    //     contact.bj.number===0 ? contact.bj : null; … if (!q) {…; return;}`
    //    （`extension.js` 第 1249–1269 行），球-球之间的碰撞（红球撞红球）不进事件序列。
    //    这里照抄这条口径：既与插件等价，也避免日志被大堆彩球互撞灌满。
    const other = a.number === 0 ? b : b.number === 0 ? a : null;
    if (other === null) return;

    // 与插件一致：只有**确实在靠近**的接触才算一次事件
    if (closingSpeed(a, b) <= CONTACT_APPROACH_EPS) return;

    this.log!.contactEvents.push({
      t: this.timeOf(evolution),
      kind: 'ball',
      ballIndex: this.balls.indexOf(other),
    });
  }

  /**
   * 结算一次碰撞检测里攒下的接触：若 `firstHits` 还空着，就把它填上。
   *
   * ⚠️ 插件用「同一个 `evolution` + 接触点相距 < 1e-5」判定「同时击中」
   *    （第 1395 行），即颗粒度是**一个物理步**；本实现的颗粒度是
   *    **一次 `detectContacts()` 调用**（CCD 细分时即一个子步），比插件更细一点，
   *    更贴近「真正同时」的物理含义。M3-2 若要与插件逐位对齐再讨论。
   */
  commitStepHits(): void {
    if (!this.recording) return;
    if (this.stepHits.length === 0) return;

    const log = this.log!;
    if (log.firstHits.length === 0) {
      for (const b of this.stepHits) {
        log.firstHits.push(b.number);
        log.firstHitsIndices.push(this.balls.indexOf(b));
      }
      log.cueBallHitAnything = true;
    }
    this.stepHits.length = 0;
  }

  /**
   * 球离开台面（`World.checkOutOfBounds()` 里停用一颗球时调用）。
   *
   * **正式语义（M3-2a 起）**：按 `kind` 写进 `potted` 或 `outOfBounds` 之一，
   * 两者**互斥**。分类由 `physics/pocketGeometry.ts` 的 `classifyOffTable()` 给出
   * （判据与实测依据见该文件头部）。
   *
   * @param ball 掉出台面的球
   * @param kind `'potted'` = 从袋口掉下去；`'outOfBounds'` = 飞出台面
   */
  noteBallOffTable(ball: BallBody, kind: BallOffTableKind): void {
    if (!this.recording) return;
    const log = this.log!;
    const index = this.balls.indexOf(ball);
    if (kind === 'potted') {
      log.potted.push(ball.number);
      log.pottedIndices.push(index);
    } else {
      log.outOfBounds.push(ball.number);
      log.outOfBoundsIndices.push(index);
    }
  }

  /**
   * 采集一次球心高度（每物理步一次，只采白球）。
   *
   * @param cueBall 白球（没有白球时跳过）
   * @param evolution 当前演化代数（用来换算「本杆开始后的秒数」）
   */
  sampleCueHeight(cueBall: BallBody | null, evolution: number): void {
    if (!this.recording || cueBall === null) return;
    this.log!.heightTrace.push({
      t: this.timeOf(evolution),
      y: cueBall.position.y,
    });
  }

  /**
   * 采集一次「全球腾空轨迹」（M3-2b 新增；每物理步一次）。
   *
   * ## 记录什么、为什么这样记
   *
   * 插件的 `sample()`（`extension.js` 第 1233–1245 行）每物理步压一行
   * `{t, x, y, z, balls: 全球的当前位置}`，最多 15000 行。22 颗球 × 每步一行
   * 在本工程里意味着**每杆几十万个对象**（一杆几千步），服务端每局几十杆，
   * 内存与 GC 都吃不消，而 `evaluateJump()` 真正会读的那些球位**只落在
   * 白球腾空的时段**（`sweptOver` 判「从上方掠过」、`ballAt` 取落地时刻的位置）。
   *
   * 所以本实现只在**有球腾空**时落盘，并且：
   *
   * 1. 起跳那一步**先补一行起跳前的快照**——`evaluateJump()` 用
   *    `while (start>0 && trace[start].y>groundY+eps) start--`（第 306 行）
   *    往回找「起跳点」，找不到地面行就会把整段轨迹当成起始点；
   * 2. 全部落地的**那一步也要落盘**——`land` 的定义是「白球 y 回到地面的第一个采样」
   *    （第 307–308 行），少了这一行 `trace[land]` 就不存在；
   * 3. 平时只维护一份**双缓冲**的当前快照（原地改写，零分配），
   *    只有落盘时才深拷贝。
   *
   * 于是内存开销与「腾空时长」成正比：没有球明显腾空的击球
   * （例如直线推杆）`airborneTrace` 通常**完全是空的**，一分钱不花；
   * 只有撞库/撞击瞬间求解器带来的零点几毫米弹起才会落进寥寥几行
   * （那也在插件同一套 `eps` 判据下算腾空，此处照抄）。
   *
   * ## ⚠️ 纯记录
   *
   * 本方法只读球位、只写日志，不改变任何物理量；不开日志时第一行就返回。
   *
   * @param balls 全部球
   * @param evolution 当前演化代数
   */
  sampleAirborne(balls: readonly BallBody[], evolution: number): void {
    if (!this.recording) return;
    // 没有母球就没有「地面参考系」，判不了腾空（插件同样以 `cue.y` 为基准）
    if (!Number.isFinite(this.groundY)) return;

    const log = this.log!;
    const t = this.timeOf(evolution);
    const cur = this.bufferIndex;
    const prev = 1 - cur;

    // ---- 1. 原地填「当前步」快照（零分配：数组长度不够才补元素）----
    this.fillRow(cur, balls, t);

    // ---- 2. 当前这一步有没有球腾空（判据与插件第 286 行同一形状）----
    let airborne = false;
    for (const b of balls) {
      if (b.active && b.position.y > this.groundY + this.eps) {
        airborne = true;
        break;
      }
    }

    // ---- 3. 腾空状态机 ----
    if (log.traceOverflow) {
      // 已溢出：不再落盘（规则层会看到 `traceOverflow` 并按不确定处理）
    } else if (this.tracing) {
      this.appendRow(log, this.rowBalls[cur], this.rowCue[cur], t);
      // 全部落地的那一步也要记（见方法说明第 2 条），之后收工
      if (!airborne) this.tracing = false;
    } else if (airborne) {
      // 起跳：先补「上一步」的快照（它一定是地面行：上一步还没腾空）
      this.appendRow(log, this.rowBalls[prev], this.rowCue[prev], this.rowTime[prev]);
      this.appendRow(log, this.rowBalls[cur], this.rowCue[cur], t);
      this.tracing = true;
    }

    // ---- 4. 交换双缓冲 ----
    this.bufferIndex = prev;
  }

  /**
   * 把当前球位原地写进第 `slot` 份缓冲（不分配新对象）。
   *
   * 缓冲里的 `AirborneBallSample` 是**复用**的：对象数固定为球数，
   * 每步只改字段。落盘时由 `appendRow()` 深拷贝。
   */
  private fillRow(slot: number, balls: readonly BallBody[], t: number): void {
    const row = this.rowBalls[slot];
    if (row.length !== balls.length) {
      row.length = 0;
      for (let k = 0; k < balls.length; k++) {
        row.push({ i: k, n: 0, x: 0, y: 0, z: 0, active: false });
      }
    }
    const cuePos = this.rowCue[slot];
    let cueSeen = false;
    for (let k = 0; k < balls.length; k++) {
      const b = balls[k];
      const s = row[k];
      s.i = k;
      s.n = b.number;
      s.x = b.position.x;
      s.y = b.position.y;
      s.z = b.position.z;
      s.active = b.active;
      if (b.number === 0) {
        cuePos.x = b.position.x;
        cuePos.y = b.position.y;
        cuePos.z = b.position.z;
        cueSeen = true;
      }
    }
    if (!cueSeen) {
      // 没有母球时给一个确定性的占位（`ballAt` 的白球行不会是 NaN）
      cuePos.x = 0;
      cuePos.y = Number.isFinite(this.groundY) ? this.groundY : 0;
      cuePos.z = 0;
    }
    this.rowTime[slot] = t;
  }

  /**
   * 把一份快照**深拷贝**进日志。
   *
   * 必须深拷贝：`rowBalls` 里的元素是双缓冲的复用对象，直接 push 引用会被
   * 下一步原地改写（那样整段轨迹都会变成最后一步的球位）。
   */
  private appendRow(
    log: ShotLogData,
    src: readonly AirborneBallSample[],
    cue: { x: number; y: number; z: number },
    t: number,
  ): void {
    if (log.airborneTrace.length >= MAX_AIRBORNE_TRACE_ROWS) {
      log.traceOverflow = true;
      this.tracing = false;
      return;
    }
    const balls: AirborneBallSample[] = [];
    for (const s of src) {
      balls.push({ i: s.i, n: s.n, x: s.x, y: s.y, z: s.z, active: s.active });
    }
    log.airborneTrace.push({ t, x: cue.x, y: cue.y, z: cue.z, balls });
  }
}

/*
 * ---------------------------------------------------------------------------
 * 已落地（M3-2a）：把「掉下台面」分类成「落袋」与「飞出台面」
 * ---------------------------------------------------------------------------
 *
 * 判据已实现在 `physics/pocketGeometry.ts`（`classifyOffTable()`），
 * `World.checkOutOfBounds()` 用它决定「往哪个数组里记」，`noteBallOffTable()`
 * 据此写 `potted` 或 `outOfBounds`（互斥）。验收见 `test/physics/offTable.test.ts`：
 *
 * - 中袋直推 → 只在 `potted`
 * - 抬头满力飞出 → 只在 `outOfBounds`
 * - 越台面点贴着袋口中心（< 0.03）与飞到台外（> 1.3）的判别余量
 *
 * ⚠️ 曾经考虑过的另一条路（**没有采用**，理由记录在此以免后人重走）：
 * 用碰撞面的 `poly.pocket` / `tunnel` 特征位打「已进袋道」标记。
 * 实测在 200+ 个真进球样本里**约有一半**全程没有碰到任何袋口面
 * （球速快时一步跨过袋口，只有袋腔在球下方而球并未接触它），
 * 所以那条路会漏判，不能作为主判据。
 *
 * ---------------------------------------------------------------------------
 * M3-2b 已落地：`heightTrace` 的完整性与接触事件序列
 * ---------------------------------------------------------------------------
 * 插件的 `evaluateJump(trace, ballsAtStart, contactEvents, radius)` 吃的是
 * **所有活动球的球心轨迹**（`trace[k].balls`）**加上接触事件的时间戳**，
 * 用来判断「有没有球从另一颗球上方飞过」以及三种例外情形。
 *
 * M3-1 只采白球球心高度、不带事件的缺陷已经补上：
 *   - `airborneTrace`：腾空期的逐行快照（含每球的 `i/n/x/y/z/active`）
 *   - `contactEvents`：`{ t, kind, ballIndex?, legal? }` 事件序列
 *   - `traceOverflow`：轨迹溢出的显式标志（对应插件的 `shot.overflow`）
 * 移植后的判定在 `rules/jump.ts`（`evaluateJump`）。
 *
 * ⚠️ 记忆点：**只有腾空期才有 `airborneTrace`**。规则层若需要「每一刻所有球在哪」，
 *    那是本日志**不提供**的（代价太高，见 `sampleAirborne()` 的说明）；
 *    `evaluateJump` 已经按「缺失即不确定」保守处理（插件第 312 行的分支）。
 */
