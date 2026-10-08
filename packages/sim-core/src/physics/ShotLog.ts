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
 * ## ⚠️⚠️ 落袋判定的现状（必读，这一条是「如实上报」而不是「假装有」）
 *
 * **物理目前没有独立的落袋判定，也没有可靠的「袋口 vs 飞出台面」区分。**
 * 现状是 `World.checkOutOfBounds()` 的唯一判据：
 *
 * > 球心 `position.y < world.lowestBoundY`（= 台面高度 0.88 m）→ 停用该球，
 * > 同时计入 `result.pottedIndices` **和** `result.outOfBoundsIndices`。
 *
 * 这条判据本身是**有意的、经过验证的**修正（见 `World.lowestBoundY` 的注释：
 * 原版用「最低碰撞面中心 y」= 袋道底面 0.6033，球会被袋道接住而永远不算入袋），
 * 它**足以判出「球掉下去了」**——这在台面上只可能是落袋或飞出台面两种情形。
 * 但它**分不出是哪一种**：`potted` 与 `outOfBounds` 现在永远是两个**内容相同**的列表。
 *
 * 因此本模块按现状如实填写：**同一个事件同时写进 `potted` 与 `outOfBounds`**。
 * 这是**临时方案**，不是最终语义。M3-2 判 `Foul.OFF_TABLE` / `Foul.POTTING` 之前
 * 必须先补上分类，正式做法见本文件末尾「正式方案（M3-2 待办）」。
 *
 * ## 各字段的采集点与容差
 *
 * | 字段 | 采集点 | 说明 |
 * |---|---|---|
 * | `touchingAtStart` | `begin()`（= `shoot()` 时） | 球心距 ≤ `r1 + r2 + TOUCH_EPS`（插件同款容差 1e-5） |
 * | `firstHits` | `detectContacts()` 的球-球接触 | **同一子步内**同时撞上的球（只有接近中的接触才算，见 `CONTACT_APPROACH_EPS`） |
 * | `pushedTouching` | 同上 | 见 `noteCueContact()` 的判据 |
 * | `potted` / `outOfBounds` | `checkOutOfBounds()` | 见上面的现状说明 |
 * | `heightTrace` | `internalStep()` 每物理步 | 只采**白球**球心高度；`t` = 本杆开始后的秒数 |
 * | `cueBallHitAnything` | 同 `firstHits` | 白球是否撞上过任何球（空杆判定的直接输入） |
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
  /** 落袋球号，按落袋顺序（母球落袋时含 `0`） */
  potted: number[];
  /** 飞出球台的球号，按停用顺序（⚠️ 现状与 `potted` 内容相同，见文件头说明） */
  outOfBounds: number[];
  /** 球心高度采样（至少含白球；`heightTrace[0]` 是击球瞬间） */
  heightTrace: HeightSample[];
  /** 击球开始时**与白球相贴**的球号 */
  touchingAtStart: number[];
  /** 上述贴着的球里，在击球瞬间被白球推走的球号（推杆判据） */
  pushedTouching: number[];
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
  };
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

  /** 本次碰撞检测里白球「撞上」的球号（复用数组，由 `commitStepHits()` 汇总进 `firstHits`） */
  private readonly stepHits: number[] = [];

  /** 本杆开始时的演化代数，用于把采样换算成「本杆开始后的秒数」 */
  private startEvolution = 0;
  /** 固定步长（秒），`begin()` 时从世界取一次 */
  private stepSize = 0;
  /** 是否挂起（预测期） */
  private suspended = false;

  /** 当前日志（未在击球中为 `null`） */
  get data(): ShotLogData | null {
    return this.log;
  }

  /** 是否正在有效记录（既要有日志，又不能处于挂起状态） */
  private get recording(): boolean {
    return this.log !== null && !this.suspended;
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
    this.startEvolution = evolution;
    this.stepSize = stepSize;
    this.stepHits.length = 0;
    this.touchingInitial.clear();

    if (cueBall !== null) {
      for (const b of findTouchingBalls(cueBall, balls)) {
        log.touchingAtStart.push(b.number);
        this.touchingInitial.add(b);
      }
      // 采样第 0 点 = 击球瞬间（规则层判跳球时要的 `groundY = cue.y` 就是它）
      log.heightTrace.push({ t: 0, y: cueBall.position.y });
    }
    return log;
  }

  /** 结束记录并交出日志（未在记录中返回 `null`） */
  end(): ShotLogData | null {
    const log = this.log;
    this.log = null;
    this.touchingInitial.clear();
    this.stepHits.length = 0;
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
  noteCueCushion(cueBall: BallBody | null, ball: BallBody): void {
    if (!this.recording) return;
    if (cueBall !== null && ball === cueBall) this.touchingInitial.clear();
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

    this.stepHits.push(other.number);

    if (this.touchingInitial.delete(other) && approach > PUSH_APPROACH_EPS) {
      this.log!.pushedTouching.push(other.number);
    }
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
      for (const n of this.stepHits) log.firstHits.push(n);
      log.cueBallHitAnything = true;
    }
    this.stepHits.length = 0;
  }

  /**
   * 球离开台面（`World.checkOutOfBounds()` 里停用一颗球时调用）。
   *
   * ⚠️ **临时方案**：现同时写进 `potted` 与 `outOfBounds`，因为物理当前只产出
   *    「球心低于台面」这一个信号，分不出「落袋」与「飞出台面」。
   *    正式方案见文件末尾。
   */
  noteBallOffTable(ball: BallBody): void {
    if (!this.recording) return;
    const log = this.log!;
    log.potted.push(ball.number);
    log.outOfBounds.push(ball.number);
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
      t: (evolution - this.startEvolution) * this.stepSize,
      y: cueBall.position.y,
    });
  }
}

/*
 * ---------------------------------------------------------------------------
 * 正式方案（M3-2 待办）：把「掉下台面」分类成「落袋」与「飞出台面」
 * ---------------------------------------------------------------------------
 *
 * 现状（临时）：`potted` == `outOfBounds`（都是「球心 y < 台面高度」）。
 *
 * 正式做法有两条路，可以叠加：
 *
 * 1. **袋口几何判定（推荐主判据）**
 *    球心越过台面那一刻，记下它的 (x, z)，与 `data/playArea.ts` 的 `POCKETS`
 *    六个袋口位置比对：
 *    - 落在某个袋口中心 `POCKET_MOUTH_RADIUS` 以内 → **落袋**（写 `potted`）
 *    - 在台面范围内但不在任何袋口内（例如从库边缺口掉下去）→ **出界**
 *    - 在台面轮廓之外 → 必然是从库边上方飞出去的 → **出界**
 *    袋口中心已在 `POCKETS` 里（4 个角袋 ±1.713/±0.897，2 个中袋 x=0/z=±1.005）。
 *
 * 2. **碰撞面特征（更贴原版、更稳）**
 *    碰撞网格里已经有 `pocket` 特征位（`meshLoader.ts` 的 `poly.pocket`，
 *    18 个袋口面）与 `tunnel` 组（5 个袋道面）。在
 *    `detectContacts()` 的球-面分支里，只要球与 `poly.pocket || poly.tunnel`
 *    的接触成立，就给这颗球打一个「已进袋道」的标记；等它掉到台面以下时，
 *    有标记 → 落袋，无标记 → 飞出台面。
 *    这条路不依赖任何新的几何常量，且与原版数据完全一致。
 *
 * 在此之前，规则层**不要**因为 `outOfBounds` 非空就判 `Foul.OFF_TABLE`：
 * 那会把「正常进球」判成「球离开球台」。M3-2 必须先落地上面任一条。
 *
 * ---------------------------------------------------------------------------
 * 另一条 M3-2 待办：`heightTrace` 的完整性
 * ---------------------------------------------------------------------------
 * 插件的 `evaluateJump(trace, ballsAtStart, contactEvents, radius)` 吃的是
 * **所有活动球的球心轨迹**（`trace[k].balls`）**加上接触事件的时间戳**，
 * 用来判断「有没有球从另一颗球上方飞过」以及几种例外情形。
 * 本日志目前只采**白球**的球心高度（主人的要求是「至少白球」），
 * 且不带接触事件的时间戳。要做**完整**的跳球判罚，M3-2 需要在此基础上补：
 *   - 所有「腾空球」（`y > 台面 + 半径 + eps`）的球心轨迹
 *   - 接触事件序列（`{ t, ballIndex, kind: 'ball' | 'cushion' }`）
 * 只判「白球自己飞出/跳起」的话，现有的 `heightTrace` 已经够用。
 */
