import { Vec3 } from '../math/Vec3.js';
import { getParams } from '../params.js';
import { BALL_COLLISION_MASK_ALL } from './constants.js';
import type { BallBody } from './body/BallBody.js';
import { setBallFrictionAndRestitution, setBallMassProperties } from './body/BallBody.js';
import type { Body } from './body/Body.js';
import type { PolyBody, PolyGroup } from './body/PolyBody.js';
import { CcdPlanner, type CcdPlan } from './ccd/CcdPlanner.js';
import { PendingStack } from './ccd/PendingStack.js';
import type { Contact } from './contact/Contact.js';
import { ContactPool } from './contact/ContactPool.js';
import type { SPContact } from './contact/SPContact.js';
import type { SSContact } from './contact/SSContact.js';
import { TipContact, type StrokeVars } from './contact/TipContact.js';
import { closestPointOnPolygon } from './geometry.js';
import { classifyOffTable, type BallOffTableKind } from './pocketGeometry.js';
import { PredictionCtx } from './predictor/PredictionCtx.js';
import { ShotLogRecorder, type ShotLogData } from './ShotLog.js';
import { IslandManager } from './solver/IslandManager.js';
import { Solver, type SolveCallback } from './solver/Solver.js';
import { updateSleepEnergies, SLEEP_ENERGY } from './sleep.js';

/**
 * 接触判定的容差（米）。
 *
 * 静止在台面上的球，其球心到台面的距离**恰好**等于球半径，
 * 若用严格小于（`dist < radius`）判定，会漏掉这个「恰好相切」的接触，
 * 于是重力每步把球往下拉，出现「静置的球缓慢下沉、球位自己漂移」。
 * 容差取得极小（1e-9），只用于吸收浮点误差，不会引入幽灵接触。
 */
const CONTACT_SLOP = 1e-9;

/**
 * TOI 循环的迭代上限（原版 `1.pretty.js:7793` 的 `++I > 100`）。
 *
 * 超过就抛错——这是原版的**主动防线**：正常情况下一物理步内的 TOI 切分
 * 次数是「本步发生的撞击数 + 1」，不可能接近 100。真的逼近 100 说明
 * TOI 计算出现了「零长度推进」的退化（例如两颗球卡在相切位形里反复产生 toi=0），
 * 那时继续跑只会耗死物理线程，必须炸出来。
 */
const MAX_TOI_ITERATIONS = 100;

/**
 * 岛重新校验的位移阈值**平方**（原版 `PHYS.islandUpdMinDisSq = 0.1`，`1.pretty.js:5961`）。
 *
 * `ball.step(consumed)` 之后，位移平方超过它的球会被 `markReupdate`，
 * 它所在的岛下一轮重新校验自己的静止接触。
 */
const ISLAND_UPD_MIN_DIS_SQ = 0.1;

/**
 * 接触对键的进位基数（与 `IslandManager` 的 `PAIR_STRIDE` 同值）。
 *
 * 两侧 uid 量级：多面体从 1000 起、球排在后面，22 球 + 66 面全部 < 2000。
 */
const PAIR_STRIDE = 0x200000;

/**
 * TOI 扫描的输出暂存（模块级，避免每轮分配）。
 *
 * 与原版 `PendingStack` 的两个栈是同一套路：扫描把「发现的接触」先写进这里，
 * 再由调用方 `pendings.add()`。有效长度由扫描函数返回的计数决定。
 */
const _ssOut: SSContact[] = [];
const _spOut: SPContact[] = [];

/** 一次击球后的模拟结果（供规则判定与关键帧记录使用） */
export interface SimulatorResult {
  /** 母球碰到的球数 */
  nKissed: number;
  /** 首个被母球击中的球的下标（-1 表示未击中任何球） */
  firstKissIndex: number;
  /**
   * **落袋**球的下标列表（球从袋口掉下去）。
   *
   * ⚠️ M3-2a 起与 `outOfBoundsIndices` **互斥**（此前是同一份内容，见 `ShotLog.ts`）。
   * 判据见 `physics/pocketGeometry.ts`。
   */
  pottedIndices: number[];
  /**
   * **出界**球的下标列表（球被抬头打飞、越过库边落到台外，没有从袋口下去）。
   *
   * 与 `pottedIndices` 互斥；规则层据此判 `Foul.OFF_TABLE`。
   */
  outOfBoundsIndices: number[];
}

/**
 * 物理世界。
 *
 * 来源：docs/06 §9、§10；主循环时序于 2026-10 从 `1.chunk.js` 的
 * `__internalStep__` 逐段核对（见下文的「与原版的差异」）。
 *
 * ## 单个物理步（`docs/06` §9.1 的七步）
 *
 * ```
 * internalStep()
 *   ├── 0. CCD 规划：本步要不要细分成 n 个子步（CcdPlanner）
 *   └── 对每个子步：
 *         1. 速度积分（重力 + 角阻尼 + 滚动阻力）      integrateVelocity
 *         2. 位置与朝向积分 + 休眠判定                  integratePosition / Body.step
 *         3. 碰撞检测（球-球 + 球-面，含多边形最近点）    detectContacts
 *         4. CCD —— 由第 0 步的子步细分保证，无需额外处理
 *         5. 岛式求解（最紧急接触迭代 + 穿透分离）        solver.solveList
 *         6. 休眠 —— 在第 2 步的 `Body.step` 内完成
 *         7. 出界检测                                   checkOutOfBounds
 * ```
 *
 * ## ⚠️ 与原版的差异（有意为之，逐条记录）
 *
 * | 项 | 原版 | 本实现 | 原因 |
 * |---|---|---|---|
 * | CCD | TOI 栈 + 一步内反复切分时间轴 | 保守推进 + 均匀子步细分 | 原版时序（`step2`/`updateSPToi`/`updateSSToi`/`handleRechecks` 交织）逆向资料不完整 |
 * | 滚动阻力 | `rfPower`/`rfDir` 机制，角速度逐分量衰减 | 贴地时线速度与角速度按同一比例衰减 | 同上；且两者都要靠实测校准 |
 * | 岛管理 | 增量式双向链表 | 每步 union-find 重建 | 见 `IslandManager` 的说明 |
 *
 * 这些差异**只影响「数值细节」**，不影响物理模型的骨架（冲量法、接触级摩擦、
 * 休眠 EMA、出界判据都与原版一致），并且全部落在调参面板可覆盖的范围内。
 *
 * ## CS 架构约束（docs/10 §5.2）
 *
 * 这个类**只跑在服务端**（以及单机模式的本地 server）。
 * 客户端不跑权威物理，只播放服务端下发的关键帧；
 * 客户端的瞄准预测线走 `predict()`，结果仅用于显示。
 */
export class World {
  readonly balls: BallBody[] = [];
  /** 碰撞网格（按组聚合的平面多边形） */
  meshBody: PolyGroup[] = [];

  /** 母球引用（`reset()` 时取 `balls[0]`） */
  cueBall: BallBody | null = null;

  private readonly contactPool = new ContactPool();

  /**
   * **TOI 扫描专用接触池**（与 `contactPool` 完全隔离）。
   *
   * ## 为什么必须隔离（2026-11 实测踩到的坑）
   *
   * `contactPool` 的槽位是按「第几次借出」分配的。而本工程每个 TOI 轮次都要
   * 重跑一次离散检测（见 `internalStep` 第 ① 步），它会把 `contactPool` 的
   * 槽位**从头再分配一遍**。
   *
   * 于是 `PendingStack` 里持有的待定接触会被**覆写**：它虽然还指向同一个
   * 对象，但 `bi` / `bj` / `idi` / `idj` 已经换成了别的球对。
   *
   * 实测症状（`_probe_ctrl.test.ts`）：受控正碰里母球的球-球待定接触
   * 被复用的槽位里**残留着上一轮的库边接触** —— `resetPending` 不重绑
   * `bi/bj`（它假设调用方已经绑好），于是那个待定接触带着
   * `idj = 1054`（右侧库边）、法线 `(-1,0,0)` 被发布，母球在
   * `x = −0.4823` 被 2.28 m 外的库边弹回，**永远撞不到 0.66 m 外的目标球**。
   *
   * 隔离之后 TOI 接触的槽位在整个物理步内只被 TOI 扫描使用，
   * 且每轮扫描的遍历顺序相同 ⇒ 同一个球对每轮拿到**同一个对象**，
   * 这正是原版「`pendings` 里接触对象跨轮稳定」的等价物。
   */
  private readonly toiPool = new ContactPool();
  private readonly islandManager: IslandManager;
  private readonly solver = new Solver();
  private readonly ccd = new CcdPlanner();
  readonly predictionCtx = new PredictionCtx();

  /** 尖头接触对象（复用；质量 0.15，见 `TipContact`） */
  private readonly tipContact = new TipContact();

  /** 复用的临时向量 */
  private readonly _closest = new Vec3();

  // ------------------------------------------------------------ TOI 切分状态
  //
  // 对应原版的 `cPendings / p2a / qCDSP / qCDSS / ssSkips`
  // （`pcol-engine/src/physics/World.ts:31-38`）。

  /**
   * 待定接触栈（按 TOI 升序）。
   *
   * 时间轴切分就是「从它里面弹出到点的接触」——见 `PendingStack.step2`。
   */
  private readonly pendings = new PendingStack();

  /** 本轮要解算的接触（`step2` 的输出；对应原版 `p2a`） */
  private readonly p2a: Contact[] = [];

  /**
   * **已经入岛（resting）**的接触集合。
   *
   * 本工程用「每轮重建岛」的模型，所以这里就是「持续接触」的权威名单：
   * 每个物理步开头由离散检测填入，之后 TOI 每发现一个新撞击就追加上去。
   * `detectContacts(true)` 只在第一步跑一次，因此池游标单调推进，
   * `pendings` 里持有的接触对象在整个物理步内**不会被复用改写**。
   */
  private readonly actings: Contact[] = [];

  /**
   * 本物理步里**由 TOI 路径发布**的接触（跨 TOI 轮次保留）。
   *
   * ## 为什么必须跨轮保留（2026-11 实测踩到的坑）
   *
   * `detectContacts` 每轮都会重建 `actings`，而它只收集「**现在真的重叠**」的接触。
   * 而 TOI 发布的接触是在**零穿透**（恰好相切）处解算的 —— 离散判据
   * `dSq < rSum²` 对它**不成立**（相切时是 `===`），所以它下一轮就**从
   * `actings` 消失**了。
   *
   * 后果：`IslandManager.isResting` 认不出它 ⇒ `CcdPlanner.scanSSToi/scanSPToi`
   * 的 `resting` 过滤失效 ⇒ TOI 扫描把它**当成新撞击重新发现一次**
   * （`toi` 仍然是 0）⇒ `life` 又被重置成 0 ⇒ 无限循环
   * （实测：`TOI 循环溢出：本步已切分 101 次`，出现在开球与多球贴库场景）。
   *
   * 所以这里显式保留：每轮重建 `actings` 之后把它们补回去。
   * 球被停用、或接触被显式作废（`isOutdated`）时不再补。
   */
  private readonly toiActings: Contact[] = [];

  /**
   * 已经发布进 `actings` 的接触数（本物理步内的「代」起点）。
   *
   * 与 `ContactPool.reopen()` / `currentGenerationStart` 成对使用：
   * 每轮 TOI 扫描前记下起点，扫描后把新增的那一段发布进 `actings`。
   */
  private generationStart = 0;

  /** 要扫球-面 TOI 的球（原版 `qCDSP`） */
  private readonly qCDSP: BallBody[] = [];
  /** 要扫球-球 TOI 的球（原版 `qCDSS`） */
  private readonly qCDSS: BallBody[] = [];
  /** 本轮已扫过的球 uid（原版 `ssSkips`）：一对球只算一次 TOI */
  private readonly ssSkips: number[] = [];

  /**
   * 「本物理步里已经发布进 `actings` 的接触对」的持久登记（TOI 路径）。
   *
   * 🔴 **这是 `resting` 过滤的权威来源**，不能用 `IslandManager.isResting` 代替。
   *
   * `IslandManager.isResting` 是从**当前轮的 `actings`** 推出来的，而
   * `detectContacts` 每轮都会重建 `actings`、只收「现在真的重叠」的接触 ——
   * TOI 发布的是**零穿透**接触（相切时 `dSq === rSum²`，离散判据不成立），
   * 于是它会被 `actings` 丢掉 ⇒ `isResting` 认不出 ⇒ TOI 扫描把它当新撞击
   * 重新发现（`toi` 仍然 0）⇒ `elapsed` 永不前进 ⇒ **`TOI 循环溢出`**
   * （实测：开球后第 36 步直接抛错，`p2a` 每轮 1 个 `toi=0/pub=0` 的接触、
   * `pendings` 每轮 +2，堆到 200）。
   *
   * 放在 `World` 而不是 `IslandManager`：它描述的是「本步已经结算过的撞击」，
   * 生命周期就是「一个物理步」，与岛的重建节奏无关。
   */
  private readonly publishedPairs = new Set<number>();

  /** 本物理步的 TOI 迭代次数（诊断/性能统计用） */
  toiIterations = 0;

  /**
   * 固定步长（秒）。
   *
   * ⚠️ 用 getter 而不是字段：调参页面可以在运行时改动步长，
   *    字段会在构造时定格，getter 才能反映「活参数」。
   */
  get stepSize(): number {
    return getParams().solver.stepSize;
  }

  private accumulator = 0;

  /** 上一次步进中「球仍醒着」的次数（调参用，见 docs/08 §2.4 的调试面板指标） */
  nAwakened = 0;
  /** 演化代数（每步 +1；原版用 `evolution` 取代时间戳，见 bundle 的 `get timestamp`） */
  evolution = 0;
  /** 物理环境是否已就绪（必须显式 `reset()`） */
  environmentReady = false;

  /**
   * 出界判据：球心 y 低于这个值即判出界（入袋即由此实现）。
   *
   * ## ⚠️ 这里对原版做了一处**有意的修正**
   *
   * 原版：`setMeshBody(t) { this.lowestBoundY = t.lowestPosition.y }`，
   * 而 `lowestPosition` 是**所有碰撞面中心 y 的最小值**。
   *
   * 实测 `assets/config/tiger-club-sno-rgb.json`：
   *
   * | 组 | 面中心 y |
   * |---|---|
   * | `side` | 0.9400 |
   * | `ground` | **0.8800**（台面） |
   * | `tunnel` | 0.6033 ~ 0.7438 |
   *
   * 也就是原版算出来的阈值是 **0.6033**——那是**袋道底面**的高度。
   * 但袋道底面是**实实在在的碰撞面**，球掉进袋口后会被它接住，
   * 球心停在 `0.6033 + 半径 ≈ 0.63`，**高于** 0.6033，
   * 于是 `position.y < lowestBoundY` 永远不成立 → 球卡在袋道里不算入袋。
   *
   * 所以本实现改用**台面高度**作阈值：球心一旦低于台面，说明它已经不在
   * 台面上了，即判入袋。这既符合游戏语义，也不会误伤正常滚动的球
   * （正常球心高度是 `台面 + 半径`，余量正好一个半径）。
   */
  lowestBoundY = -Number.MAX_VALUE;

  /** 本杆的模拟结果 */
  readonly result: SimulatorResult = {
    nKissed: 0,
    firstKissIndex: -1,
    pottedIndices: [],
    outOfBoundsIndices: [],
  };

  /**
   * 每颗球**掉出台面时**的分类（下标同 `balls`）。
   *
   * - `null`：本杆还没有掉出台面
   * - `'potted'`：从袋口掉下去
   * - `'outOfBounds'`：飞出台面
   *
   * 规则层只需要球号/下标时看 `result` 即可；需要知道
   * 「这颗球是不是落袋」时读这里（`result` 的两个列表本身已经互斥）。
   */
  private readonly ballOffTable: (BallOffTableKind | null)[] = [];

  /** 本杆被母球碰过的球下标（用于去重统计 `nKissed`） */
  private readonly kissedFlags = new Set<number>();

  // ------------------------------------------------------------ 击球事件日志
  //
  // ⚠️ 铁律（docs/07 §8.4、docs/10 §5.3）：**日志只记录，绝不参与物理计算**。
  //    这里的所有钩子都发生在物理推进之旁：不改速度、不改位置、不改接触顺序，
  //    不改任何分支的判定结果。`test/physics/shotLog.test.ts` 有一条不变量测试
  //    专门验收「开日志 / 不开日志，同样的击球球位逐位一致」。

  /** 击球事件记录器（跨杆复用；未在击球中时 `data === null`） */
  private readonly shotLogRecorder = new ShotLogRecorder();

  /**
   * 本杆的击球事件日志；**未在击球中时为 `null`**。
   *
   * `shoot()` 会自动 `beginShotLog()`，所以「击球中」= 从出杆到调用 `endShotLog()`。
   */
  get shotLog(): ShotLogData | null {
    return this.shotLogRecorder.data;
  }

  /**
   * 开始记录本杆的击球事件（`shoot()` 内部会自动调用，一般不用手动调）。
   *
   * ⚠️ 每杆会**新建**一个日志对象：上一杆拿到的引用不会被这一杆改写，
   *    服务端可以放心把它塞进广播/存档。
   */
  beginShotLog(): ShotLogData {
    return this.shotLogRecorder.begin(this.cueBall, this.balls, this.evolution, this.stepSize);
  }

  /**
   * 结束本杆的记录并交出日志（未在记录中时返回 `null`）。
   *
   * 约定：服务端在 `allAsleep`（这一杆打完了）时调用一次，把返回的日志交给规则层判罚。
   * 不调用也不会出错，只是日志会继续接收后续步进的球心高度采样。
   */
  endShotLog(): ShotLogData | null {
    return this.shotLogRecorder.end();
  }

  // ------------------------------------------------------------ 事件回调
  //
  // ⚠️ 设计要点（docs/10 §7.2）：事件由**服务端**判定并写进关键帧，
  //    客户端只负责照播，避免「两端判定不一致」这一整类 bug。

  /** 母球首次击中目标球 */
  onFirstKiss: ((ball: BallBody) => void) | null = null;
  /** 球入袋（出界） */
  onPotted: ((ball: BallBody) => void) | null = null;
  /** 球撞到库边/袋口等非台面碰撞面 */
  onCushionHit: ((ball: BallBody, poly: PolyBody) => void) | null = null;
  /** 接触被检出（按确定顺序） */
  onTouchPresolve: ((contact: Contact) => void) | null = null;

  /** CCD 规划结果（诊断/调参面板用） */
  get ccdPlan(): Readonly<CcdPlan> {
    return this.ccd.lastPlan;
  }

  /**
   * 本步的接触 / 岛计数（诊断与调参面板用；与 `docs/08 §2.4` 的原版面板指标对应）。
   *
   * `actings` = 本工程的「静止接触集合」大小（见 `actings` 的说明）。
   */
  get contactCounts(): { ss: number; sp: number; islands: number; items: number; actings: number } {
    const c = this.contactPool.counts;
    return {
      ss: c.ss,
      sp: c.sp,
      islands: this.islandManager.nIslands,
      items: this.islandManager.totalItems,
      actings: this.actings.length,
    };
  }

  constructor(maxBodies = 64) {
    this.islandManager = new IslandManager(maxBodies);
    Solver.sharedInstance = this.solver;
  }

  // ------------------------------------------------------------ 装配

  /** 加入一个球（必须在 `reset()` 之前） */
  addBall(ball: BallBody): void {
    if (this.environmentReady) throw new Error('addBall 必须在 reset() 之前调用');
    this.balls.push(ball);
  }

  /** 设置碰撞网格（必须在 `reset()` 之前） */
  setMeshBody(groups: readonly PolyGroup[]): void {
    if (this.environmentReady) throw new Error('setMeshBody 必须在 reset() 之前调用');
    this.meshBody = groups.slice();

    // 出界阈值取**台面高度**（见 lowestBoundY 的说明）；
    // 网格里没有台面时退回原版的「最低面中心」语义。
    let groundY = Number.NaN;
    let lowest = Number.POSITIVE_INFINITY;
    for (const g of this.meshBody) {
      for (const p of g.polys) {
        if (p.ground && Number.isNaN(groundY)) groundY = p.centerPosition.y;
        if (p.centerPosition.y < lowest) lowest = p.centerPosition.y;
      }
    }
    this.lowestBoundY = Number.isFinite(groundY)
      ? groundY
      : Number.isFinite(lowest)
        ? lowest
        : -Number.MAX_VALUE;
  }

  /**
   * 建立物理环境（必须在任何模拟之前调用）。
   *
   * 对应原版的 `_rebuildEnvironment()` + `reset()`：
   * - 分配 uid（多面体在前、球在后，两者不冲突）
   * - 给球套用**活参数**里的摩擦/弹性/质量属性
   * - 做一次初始碰撞检测，让「开局时红球相互紧贴」也能被正确分离
   */
  reset(): void {
    if (this.meshBody.length === 0) throw new Error('reset() 之前必须先调用 setMeshBody()');
    if (this.balls.length === 0) throw new Error('reset() 之前必须先调用 addBall()');

    this.environmentReady = true;
    this.evolution++;

    // ---- uid 分配：沿用「多面体在前、球在后」的约定 ----
    let maxPolyUid = -1;
    for (const g of this.meshBody) {
      for (const p of g.polys) {
        if (p.uid > maxPolyUid) maxPolyUid = p.uid;
      }
    }
    let uid = maxPolyUid + 1;
    for (const ball of this.balls) {
      ball.uid = uid++;
      ball.collisionMask = BALL_COLLISION_MASK_ALL;
      setBallFrictionAndRestitution(ball);
      setBallMassProperties(ball);
      ball.updateDerived();
      ball.updateVProps();
      ball.updateVState();
    }
    this.cueBall = this.balls[0] ?? null;

    updateSleepEnergies();
    this.accumulator = 0;
    this.clearResult();

    // 初始接触（开局红球三角是相切的，必须先解一次，否则第一步会出现穿透）
    this.detectContacts();
    this.solver.stepDt = this.stepSize;
    this.solver.solveList(this.islandManager);
  }

  // ------------------------------------------------------------ 主循环

  /** 物理世界主循环；返回本帧执行的子步数 */
  step(deltaTime: number): number {
    if (!this.environmentReady) {
      throw new Error('reset() 必须在任何模拟开始前显式调用');
    }

    this.accumulator += deltaTime;
    const { stepSize, maxSteps } = getParams().solver;
    let nSteps = 0;

    while (this.accumulator >= stepSize && nSteps < maxSteps) {
      this.accumulator -= stepSize;
      nSteps++;
      this.internalStep();
    }

    if (nSteps === 0) this.nAwakened = this.countAwake();
    return nSteps;
  }

  /**
   * 单个物理步。
   *
   * ## 🔴 2026-11：从「子步细分」改成**原版的 TOI 切分**
   *
   * 逐字对照 `1.pretty.js:7765-7820`（`__internalStep__`）与参考复刻
   * `reference/agent-rea-space/pcol-engine/src/physics/World.ts:280-411`。
   *
   * ```
   * 本物理步 dt
   *   ├─ (strict) pendings.removeAllSS()
   *   ├─ cdRound++ 逐球 → predVelocities(dt)          // 重力 + 角阻尼 + 滚动阻力
   *   ├─ 离散检测（把现有接触填进 actings）→ solveList(force = true)
   *   ├─ 建 qCDSP / qCDSS（按 vState 分档）
   *   └─ while (elapsed < dt || qCDSP 非空)：
   *        ① updateSPToi(qCDSP) / flushRechecks / updateSSToi(qCDSS)
   *        ② consumed = pendings.step2(dt − elapsed, p2a)
   *        ③ p2a 为空 → ball.step(consumed) 平推到底 → 出界检测 → break
   *        ④ 否则 ball.step(consumed) → markReupdate → 更新岛
   *           → predVelocities(dt − elapsed)（只对 predictionDirty 的球）
   *           → 处理 p2a（life === 0 的入 actings）/ solveList(force = false)
   *           → 按 vState 重建 qCDSP / qCDSS
   * ```
   *
   * ## 为什么这一改动能把 `p1` 拉回解析真值
   *
   * `PendingStack.step2` 把 `remaining` 收窄到**最早那个 TOI**（同批 ±`tPrecision`
   * 容差），所以第 ④ 步的 `ball.step(consumed)` 结束、冲量被解算时，
   * 两球**恰好相切、穿透 = 0**（`SSContact.resetPending` 把 `_penetration` 钉成 0）。
   *
   * 旧实现（子步细分）只能在子步边界上离散检测，撞击那一刻早过去了
   * （子步行程 `v·dt/n ≈ 10.91 mm`），于是：
   * - `p1` 被量化到子步边界 ⇒ 平台 + 最大 `+9.62 mm` 偏差；
   * - 穿透把接触法向转掉 ⇒ 切角 `73.9° → 89.6°`、`targetVSq` 抖 170 倍。
   */
  internalStep(): void {
    if (!this.environmentReady) {
      throw new Error('reset() 必须在任何模拟开始前显式调用');
    }

    this.evolution++;
    updateSleepEnergies();

    const dt = this.stepSize;
    /*
     * `solver.stepDt` 现在按**本轮剩余时间**逐次写入（见 `solveList` 之前那几处），
     * 这里先给整步值打底：`bounceThreshold = 2.3·stepDt·(g·n)`。
     *
     * ⚠️ 它**不能**按子步/TOI 段缩放得太小：`stepDt` 决定「多慢的接触算完全非弹性」。
     *    阈值小于单步的重力接近速度 `g·dt` 时，台面接触会被误判成「高速撞击」、
     *    按 `restitution.ground` 弹起来 ⇒ 静置的球微跳、永远睡不着。
     *    原版在 TOI 循环里写的是 `T − x`（整步减已用时间），
     *    最坏情况（本步最后一段）会显著小于 `dt`——原版接受这个代价，
     *    因为它每段都重新解一次持续接触。
     */
    this.solver.stepDt = dt;

    // ---- 0. 清账本（原版 `b ? i.removeAllSS() : ...`，本工程恒 strict）----
    this.pendings.freeAll();
    this.p2a.length = 0;
    this.actings.length = 0;
    this.toiActings.length = 0;
    this.publishedPairs.clear();
    this.qCDSP.length = 0;
    this.qCDSS.length = 0;
    this.ssSkips.length = 0;
    this.toiIterations = 0;

    /*
     * ---- 1+2. 先离散检测，再速度积分，再求解 ----
     *
     * ## 🔴 为什么「检测」必须排在「速度积分」之前（2026-11 实测教训）
     *
     * 原版 `predVelocities(t)`（`1.pretty.js:7434`）做两件事：
     * `v += acc·t`（把重力累积器加进速度）和把 `predictionDirty = false`。
     * 重力**不是**在速度积分时立刻加进去的——它是 `acc` 累积器，
     * 所以原版在「检测 → 求解」这一段的 `getMotion()` 看到的仍是**上一步末**的速度。
     *
     * 本工程的 `predVelocities` 直接把 `g·dt` 写进了 `v`。如果把它排在
     * `detectContacts` **之前**，那么：
     * - 离散检测看到的是「已经被重力拉了一把」的位形（球会比真实位置低 `g·dt²`）；
     * - 更要紧的是 `Body.step()` 的休眠 EMA 读到 `getMotion()` 里那 0.317 m/s
     *   的竖直分量（平方 0.1，是 `maxEnergy` 0.0135 的 7 倍）⇒ **永远睡不着**。
     *
     * 所以顺序必须是「**检测（球还在上一步末的位形） → 速度积分 → 求解**」，
     * 这样求解器解掉的正是「本步重力带来的那一点接近速度」，
     * 位置积分时 `v.y ≈ 0`、球稳稳停在台面高度上，EMA 也读到干净的运动量。
     *
     * ⚠️ 与原版的差别：原版的检测在 `CCD.initIslands`（`reset()` 时一次）
     *    + `updateIsland`（增量维护）里，且**每轮 TOI 迭代都会重跑一遍**；
     *    本工程没有增量结构，所以改成「每个 TOI 轮次完整重建一次」
     *    （见第 ④ 步循环开头的 `detectContacts`）。
     */
    this.detectContacts();
    // ⚠️ `detectContacts` 把接触写进 `ContactPool.active`，而求解器读的是
    //    `actings`（本工程的「静止接触集合」）。这里把两者对齐。
    this.actings.length = 0;
    for (const c of this.contactPool.active) this.actings.push(c);

    /*
     * 速度积分（整步口径，见 `predVelocities` 的说明）。
     *
     * 🔴 **整个物理步只做这一次**，施加在位置积分之前。这是 2026-11 TOI 改造里
     * 最关键的一处顺序决定，实测教训：
     *
     * ```
     * 曾经的写法：循环内「step(consumed) → 求解 → predVelocities(剩余)」
     *   → 第 k 轮扫描用的速度是**第 k−1 轮之后**的速度，
     *     而位置却已经推进到第 k 轮的开头
     *   → 扫出来的 TOI 与位置不自洽
     *   → 实测正碰（v0 = 1、三维间距 1.98 mm）时球**仍然穿透 0.664 mm**
     * ```
     *
     * 改成「步首一次性施加」之后，位置与速度在整个 TOI 循环里始终自洽，
     * `ball.step(consumed)` 推到 TOI 时两球恰好相切、穿透 = 0
     * （实测：撞击时刻 `d − 2R` 恒为 `0.0e+0`）。
     *
     * ⚠️ **`detectContacts` 必须排在它之前**（实测：排到后面球会每步下沉
     *    `g·dt² = 5.3 mm`，10 步沉 26 mm）。原因见上面那段顺序说明。
     *
     * ⚠️ 代价：原版在 TOI 循环里会**再施一次** `predVelocities(dt − elapsed)`
     *    （`1.pretty.js:7814`），于是它的空气角阻尼每段都乘 0.99。
     *    我们只在步首乘一次 0.99——这一条比原版更接近「每物理步 0.99」
     *    这个在旧注释里被记录下来的实测口径（也是旧基线 `w.z = −8.7871` 的依据）。
     */
    for (const ball of this.balls) {
      if (ball.active) this.predVelocities(ball, dt);
    }

    /*
     * 🔴 F3（2026-11）：记下「求解开始之前」的 motion，供 `Body.step()` 的休眠 EMA 使用。
     *
     * 原版 `ball.step(TOI)` 在碰撞**之前**跑，所以它的 EMA 看到的是撞前的高速；
     * 我们的求解顺序不同，靠这个快照补上（撞点那一步 `step()` 看到的是被冲量抹平的速度）。
     *
     * ⚠️ 必须**排除竖直分量** `v.y`：它是本步刚被重力踢进来的（`g·dt ≈ 0.317`），
     *    平方就是 0.1，远大于 `maxEnergy` 0.0135 ⇒ 否则静置的球会被钳在最大能量上。
     *    那个 `v.y` 紧接着就被台面接触冲量抹掉，本来也不代表球的真实运动。
     */
    for (const b of this.balls) {
      const vy = b.v.y;
      b.motionBefore = Math.max(0, b.vSq - vy * vy) + b.wSq * b.radiusSq;
    }

    // ---- 3. 求解（本步的接触全部解一遍）----
    this.islandManager.buildIslands(this.actings);
    this.solver.solveList(this.islandManager, true);

    /*
     * ---- 3. 建连续检测队列 ----
     *
     * ## 🔴 与本工程「每轮完整重建接触集合」的架构对齐（两处**有意**偏离原版）
     *
     * ### (a) 不用 `vState` 分档
     *
     * 原版（`1.pretty.js:7791` / `7818`）是：
     * ```js
     * y.vState > SLOWER ? (y.cdRound++, h.push(y), d.push(y))     // qCDSP + qCDSS
     *                   : y.vState > ZERO && d.push(y)            // 只进 qCDSS
     * ```
     * 也就是**只有「本轮比上一轮更快 / 有方向变化」的球才扫球-面 TOI**。
     *
     * `vState` 是「相对上一轮」的量，而本工程的滚动阻力让高速直冲的球
     * 在绝大部分轮次里都是 `SLOWER` ⇒ 它**根本不进 `qCDSP`**、球-面 TOI
     * 永远不扫 ⇒ 球直接**穿过库边**飞出世界。
     * 实测：单球 9.5 m/s 朝 +X，第 19 步 `x = 1.8267`（库边面在 `1.74875`）、
     * `sp = 0`、`qCDSP` 为空，第 22 步被判出界（`world.test.ts` 的「母球穿出了库边」）。
     *
     * 改成「扫全部醒着的球」后，安全性由两个 TOI 函数自身的判据兜住：
     * `spToi` 在「法向接近速度 ≥ 0」时直接退出、`ssToi` 在「正在分离」时直接退出，
     * 所以静置的球不会被误判成撞击。
     *
     * ### (b) **不做 `cdRound++`**
     *
     * 原版用 `Contact.isOutdated()`（`cdRoundI !== bi.cdRound`）来「作废上一轮
     * 没被重新扫到的待定接触」。但本工程**每个 TOI 轮次都完整重建一次接触集合**
     * （第 ① 步的 `detectContacts`），作废逻辑已经完全由「重建」承担。
     *
     * 若仍然每轮 `cdRound++`，`PendingStack.resort()` 会把**本轮刚扫描出来的**
     * 待定接触（它们的 `cdRoundI` 是加一**之前**的值）全部判成 `isOutdated`
     * 丢掉 ⇒ `step2` 一个都弹不出来 ⇒ `elapsed` 永远不前进、`pendings` 越积越多
     * （实测：每轮 +12，第 100 轮直接 `TOI 循环溢出`）。
     *
     * 所以 `cdRound` 在本工程里**不参与**接触生命周期，只在 `reset()` 时统一清零。
     */
    for (const ball of this.balls) {
      if (!ball.active) continue;
      // ⚠️ 仍然排除「完全静止」的球（性能）：`spToi` / `ssToi` 对零速度球
      //    都会立刻退出，扫它纯属浪费。这是**绝对**判据，不是 `vState`
      //    那种「相对上一轮」的分档，不存在「高速球因减速掉出队列」的问题。
      if (ball.vSq === 0 && ball.wSq === 0) continue;
      this.qCDSP.push(ball);
      this.qCDSS.push(ball);
    }

    // ---- 4. TOI 循环（原版 `1.pretty.js:7792-7819`）----
    let elapsed = 0;
    while (elapsed < dt || this.qCDSP.length !== 0) {
      if (++this.toiIterations > MAX_TOI_ITERATIONS) {
        throw new Error(`TOI 循环溢出：本步已切分 ${this.toiIterations} 次（上限 ${MAX_TOI_ITERATIONS}）`);
      }

      let remaining = dt - elapsed;
      // strict 模式下 TOI 预算就是「本步剩余时间」；否则不限（原版 `b ? S : MAX_VALUE`）
      const budget = remaining;

      /*
       * ---- ① 重建静止接触集合 `actings`（原版 `CCD.updateIslands`）----       *
       * 🔴 这一步**必须每轮做**，它是本工程最容易被忽略的一环，实测教训：
       *
       * 原版的静止接触由 `CCD.initIslands`（`reset()` 时一次）+ `CCD.updateIsland`
       * （增量 re-validation）维护，**每轮 TOI 迭代都会跑一遍**
       * （`1.pretty.js:7788` 的 `updateIslands(e, !0)` 与 `7813` 的 `updateIslands(e, !1)`）。
       *
       * 本工程没有那套增量结构，所以用「每轮完整离散检测」代替。曾经只在步首做一次，
       * 后果是**台面接触在 `ball.step()` 之后失效**：
       *
       * - 球在台面上静止时 `vState === ZERO` ⇒ 不进 `qCDSP`（球-面 TOI 队列）；
       * - 而 TOI 扫描自己**不负责**「保持已有接触」，它只找**新的**撞击；
       * - 于是重力把球往下拉 `g·dt²`、每步下沉 **5.3 mm**，10 步沉了 26 mm
       *   （实测 `_probe_sink.test.ts`：`Δ` 每步 −5298.91 µm 线性累积）。
       *
       * 每轮重建之后球稳稳停在台面高度上（实测 `Δ = 0.0000 µm`）。
       */
      this.detectContacts(elapsed === 0);
      // ⚠️ `detectContacts` 重建了 `actings`（只收「现在真的重叠」的接触），
      //    而 TOI 发布的是**零穿透**接触、离散判据抓不到它 ⇒ 必须补回来，
      //    否则 `resting` 过滤失效、TOI 扫描会把它无限重复发布（见 `toiActings`）。
      for (let i = 0; i < this.toiActings.length; i++) {
        const c = this.toiActings[i];
        if (!c.bi.active || (c.isSS && !c.bj.active)) continue;
        this.actings.push(c);
      }

      // 重置 TOI 接触池游标：每轮都从槽位 0 重新借，配合「遍历顺序固定」
      // 让同一个球对每轮拿到**同一个对象**（`pendings` 引用的稳定性）。
      this.toiPool.resetCursors();

      // 开新「接触代」：本代借出的接触 = 本轮的 TOI 新发现
      this.toiPool.reopen();

      // ② 扫 TOI：把新发现的撞击压进 `pendings`
      this.rescanToi(budget);

      // ② 把时间推进到下一个（或下一批同时的）撞击
      remaining = this.pendings.step2(remaining, this.p2a);

      // ③ 本轮没有到点的接触 ⇒ **平推到本步结束**（原版 `1.pretty.js:7802-7808`）
      //
      // ```js
      // if (0 === l.length) {
      //   this.nAwakened = 0;
      //   for (...) t[i].active && (t[i].step(S) || this.nAwakened++, t[i].position.y < e && ...);
      //   0 === this.nAwakened && (i.freeAll(), this.accumulator = 0);
      //   break
      // }
      // ```
      //
      // ## 🔴 实测残留：这一步会让「跨过 `tPrecision` 才发生的撞击」迟到一步
      //
      // 平推用的速度是**本步开始时**的那一份（本工程的速度积分整步只做一次，
      // 见上面第 1 步的说明），而扫 TOI 用的也是同一份 ⇒ 单段内自洽。
      // 但如果一次平推跨过 `tPrecision` 之后才发生撞击，那个撞击**要等到
      // 下一个物理步才会被离散检测发现**，于是撞击是在「已经穿透」的位形上
      // 解算的——实测**最深 3.36 mm**（`2R = 52.5 mm` 的 6.4%）。
      //
      // 我试过在平推里加「每段 ≤ `tPrecision` + 重扫」（本文件 2026-11 的一版），
      // **实测无效**：TOI 迭代次数、穿透量逐位不变。原因是那些残留穿透**并非**
      // 来自平推段——它们是主循环「已经走到 TOI、解算完冲量之后」的残留，
      // 见 `p1` 的实测（撞击时刻两球中心距 − 2R 恒为 **0.0e+0**，即精确零穿透）。
      // 所以那版加固已回退，只保留这份实测记录。
      //
      // ⚠️ 这个残留不会污染 `p1`：`p1` 记的是 `onTouchPresolve` 触发那一刻的球位，
      //    而那一次回调发生在**主循环的 TOI 解算**里（零穿透）。详见最终报告。
      if (this.p2a.length === 0) {
        this.nAwakened = 0;
        for (const ball of this.balls) {
          if (!ball.active) continue;
          if (ball.step(remaining)) this.nAwakened++;
        }
        this.checkOutOfBounds();
        if (this.nAwakened === 0) {
          this.pendings.freeAll();
          this.accumulator = 0;
        }
        break;
      }

      // ④ 位置积分到 TOI（零穿透处），再解算新接触
      //
      // ⚠️ 这里**不再**重新施加 `predVelocities`——速度在步首已经一次性结算完，
      //    所以「扫 TOI 用的速度」与「step 用的速度」是同一份，位置与速度自洽。
      //    见 `internalStep` 第 1 步那段「最关键的一处顺序决定」。
      if (remaining > 0) {
        elapsed += remaining;
        this.nAwakened = 0;
        for (const ball of this.balls) {
          if (ball.active && !ball.step(remaining)) this.nAwakened++;
        }
        // 位移超阈值的球 → 它所在的岛下一轮重算（原版 `markReupdate`）
        for (const c of this.p2a) {
          if (c.bi.steppedLenSq > ISLAND_UPD_MIN_DIS_SQ) this.islandManager.markReupdate(c.bi.uid);
          if (c.isSS && c.bj.steppedLenSq > ISLAND_UPD_MIN_DIS_SQ) {
            this.islandManager.markReupdate(c.bj.uid);
          }
        }
      }

      // ④b 发布本批接触：**本轮首次**发现的入 `actings`
      for (let i = 0; i < this.p2a.length; i++) {
        const c = this.p2a[i];
        if (!c.bi.active || (c.isSS && !c.bj.active)) continue;
        /*
         * ⚠️ 过滤条件用 `publishedInToi` 而**不是**原版的 `life !== 0`。
         *
         * 球-面接触每轮扫描都会拿到**新对象**（`life` 恒为 0），用 `life` 判会把它
         * 当成新撞击反复发布 ⇒ `elapsed` 永不前进 ⇒ `TOI 循环溢出`（实测 100 轮炸）。
         * 详见 `Contact.publishedInToi` 的说明。
         */
        if (c.publishedInToi) continue;
        c.publishedInToi = true;
        // 原版 `actings.add(c); c.startResting()`：快照位置 + 结算材质系数
        // （弹性取 min、摩擦取 max）。**不能省**——TOI 路径的 `resetPending*`
        // 不算法线以外的材质量，漏了这一步球就永远不滚（见 `Contact.startResting`）。
        c.startResting();
        this.actings.push(c);
        this.toiActings.push(c);
        this.publishedPairs.add(c.idi * PAIR_STRIDE + c.idj);
        this.islandManager.markBodiesDirty(c.idi, c.idj);
        this.onTouchPresolve?.(c);
        // 击球日志：TOI 处才算「真的撞上」（与离散检测同一套判据）
        this.emitContactEvent(c);
      }
      this.p2a.length = 0;

      // ④c 只解「接触集合变过」的岛
      this.solver.stepDt = dt - elapsed;
      this.islandManager.buildIslands(this.actings);
      this.solver.solveList(this.islandManager, false);
      // ④d 重建下一轮的 TOI 扫描队列
      //
      // 与第 3 步同理：扫全部「动着的」球、**不**做 `cdRound++`
      //（见第 3 步的实测说明）。
      for (const ball of this.balls) {
        if (!ball.active) continue;
        if (ball.vSq === 0 && ball.wSq === 0) continue;
        this.qCDSP.push(ball);
        this.qCDSS.push(ball);
      }

    }

    // 击球日志：每物理步采一次白球球心高度（**纯记录**，放在整个步之后，
    // 采样不改变任何物理量；未在记录中时这里是空调用）。
    this.shotLogRecorder.sampleCueHeight(this.cueBall, this.evolution);
    // 击球日志（M3-2b）：同一时刻的**全球快照**。只有「有球腾空」时才会真正落盘，
    // 平时只是在双缓冲里原地改写（零分配），见 `ShotLogRecorder.sampleAirborne()`。
    this.shotLogRecorder.sampleAirborne(this.balls, this.evolution);
  }

  /**
   * 速度积分（原版 `RigidBody.predVelocities`，`1.pretty.js:7434`）。
   *
   * ```js
   * predVelocities(t) {
   *   this.predictionDirty = false;
   *   if (this.asleep) return;
   *   this.v.addScaled(this.acc, t);            // 重力累积器 × t
   *   if (this.rfPower !== 0) { ...逐分量削顶 w... this.rfPower = 0 }
   *   this.w.scale(this.airAngularDamping);     // ★ 每次调用都乘（与 t 无关）
   *   this.__vStateDirty = true; this.vProp_dirty = true; this.vChangedCount++;
   * }
   * ```
   *
   * ## 与旧实现的差别（有意对齐原版）
   *
   * | 量 | 旧实现（子步细分） | 原版 / 本实现 |
   * |---|---|---|
   * | 重力 | 每子步 `g·dt_sub` | `g·t`，`t` = 本段时长（TOI 循环里是 `dt − elapsed`） |
   * | 空气角阻尼 | **只第一个子步**乘 | **每次调用都乘**（原版如此） |
   * | 滚动阻力削顶 | 只第一个子步、按整步量纲 | 每次调用、按 `t` 缩放 |
   *
   * ### ⚠️ 角阻尼的施加次数变了，这是**照原版**的结果
   *
   * 原版一物理步里 `predVelocities` 会被调用多次（步首 + TOI 循环里每个
   * `predictionDirty` 的球各一次），每次都对 `w` 乘 `airAngularDamping = 0.99`。
   * 所以「空气角阻尼」在原版里**不是每步一次**，而是「每段一次」。
   * 旧注释里那句「原版每物理步 1 次」是读错了。
   *
   * 代价：本步发生 n 次撞击时 `w` 会被多乘 n 次 0.99。
   * 实测量级：`0.99^n`，n = 3 时是 0.9703（−3%），而撞前滚动阻力每步削
   * `0.2357/|w| ≈ 2.7%`——**同一量级**，所以必须在基线清单里显式记账。
   *
   * ### 滚动阻力为什么要按 `t` 缩放
   *
   * 原版是**接触层**累积的角冲量（`rfPower = jn·rollingFriction/armLen`），
   * 在 `predVelocities` 里被削掉；`jn` 本身就是「本次接触求解的法向冲量」，
   * 与时间无关，所以严格说原版也是「每次调用削一次定值」。
   * 本工程把它实现成「贴地时按 `rollingFriction·m·g·t / R` 削顶」——
   * 按 `t` 缩放才与「重力按 `t` 累积」保持同一量纲（旧实现按整步量纲削，
   * 在校准里给出 99/79/76 步的静止步数，见 `integrateVelocity` 的旧注释）。
   */
  private predVelocities(ball: BallBody, dt: number): void {
    ball.predictionDirty = false;
    if (ball.asleep) return;

    const p = getParams();
    const g = p.gravity;

    // 重力（按本段时长累积，与 `Body.step` 里的 `acc.copy(gravity)` 等价）
    ball.v.x += g.x * dt;
    ball.v.y += g.y * dt;
    ball.v.z += g.z * dt;

    // 空气角阻尼（每次调用都乘——原版如此）
    if (dt > 0) ball.w.scale(p.airAngularDamping);

    // 滚动阻力削顶（贴地时；`0.013` = 原版球-布的 `rollingFriction`）
    if (ball.onGround && dt > 0) {
      const wLen = ball.w.length();
      if (wLen > 0) {
        const chop = (0.013 * ball.mass * Math.abs(g.y) * dt) / ball.radius;
        ball.w.scale(Math.max(0, wLen - chop) / wLen);
      }
    }

    ball.updateVProps();
    ball.updateVState();
  }

  /**
   * 「这个接触对已经在静止接触中吗」——TOI 扫描的 `resting` 谓词。
   *
   * ⚠️ **同时查两处**：
   * 1. `IslandManager.isResting`：当前轮的离散接触（球-面/球-球的重叠对）；
   * 2. `publishedPairs`：本步已经由 TOI 发布的撞击对（即便它因为零穿透
   *    而没被离散检测收进 `actings`）。
   *
   * 第 2 条是**必须**的，否则零穿透接触会被反复当成新撞击发布
   * （见 `publishedPairs` 的实测说明）。
   */
  private readonly restingCallback = (a: number, b: number): boolean =>
    this.publishedPairs.has(a * PAIR_STRIDE + b) || this.islandManager.isResting(a, b);

  /**
   * 扫一遍 TOI 队列，把新发现的撞击压进 `pendings`。
   *
   * 逐字对应原版 `1.pretty.js:7794-7801`：
   *
   * ```js
   * if (0 !== h.length) {                       // h = qCDSP
   *   for (...) s.updateSPToi(h[t], this.meshBody, a, e, i);
   *   h.length = 0
   * }
   * if (this.nRechecks && this.flushRechecks(d, C), 0 !== d.length) {   // d = qCDSS
   *   for (...) s.updateSSToi(d[n], t, r, e, p, C, i), p.push(d[n].uid);
   *   d.length = 0, p.length = 0
   * }
   * ```
   *
   * ## ⚠️ 与那份实现的三处**有意差异**（逐条记录）
   *
   * 1. **没有 `flushRechecks`**。原版用它处理「上一轮扫出来、但当前 TOI 落在
   *    本轮预算之外」的接触（`life > 0` 的那些）。本工程改成**每轮把
   *    `qCDSP/qCDSS` 里的球全部重扫一遍**——语义覆盖相同（都会重新算 TOI），
   *    代价是每轮多扫一次。见最终报告「做不到逐位对齐」一节。
   * 2. **球-球扫描排在球-面扫描之后**（原版顺序相同），但原版中间夹着
   *    `flushRechecks`；本工程两者紧邻。
   * 3. `qCDSP/qCDSS` 为空时直接返回（原版靠两个 `if` 分别判）。
   *
   * @param budget 本轮的 TOI 预算（秒）。strict 模式下 = 本步剩余时间
   */
  private rescanToi(budget: number): void {
    // ---- 球-面 ----
    if (this.qCDSP.length !== 0) {
      const ballQueue = this.qCDSP;
      const out = _spOut;
      for (let i = 0; i < ballQueue.length; i++) {
        const n = this.ccd.scanSPToi(
          ballQueue[i],
          this.meshBody,
          this.restingCallback,
          out,
          this.acquireSP,
        );
        for (let k = 0; k < n; k++) this.pendings.add(out[k]);
      }
      ballQueue.length = 0;
    }

    // ---- 球-球 ----
    if (this.qCDSS.length !== 0) {
      const ballQueue = this.qCDSS;
      const out = _ssOut;
      for (let i = 0; i < ballQueue.length; i++) {
        const ball = ballQueue[i];
        const n = this.ccd.scanSSToi(
          ball,
          this.balls,
          this.restingCallback,
          this.ssSkips,
          budget,
          out,
          this.acquireSS,
        );
        for (let k = 0; k < n; k++) this.pendings.add(out[k]);
        this.ssSkips.push(ball.uid);
      }
      ballQueue.length = 0;
      this.ssSkips.length = 0;
    }
  }

  /** 从接触池借一个球-球接触（作为回调传给 `CcdPlanner`，避免每轮闭包分配） */
  private readonly acquireSS = (): SSContact => this.toiPool.acquireSS();
  /** 从接触池借一个球-面接触 */
  private readonly acquireSP = (): SPContact => this.toiPool.acquireSP();

  /**
   * 位置与朝向积分（并在内部完成休眠判定）。
   *
   * 原版是 `ball.step(consumed)` 直接调用——本工程的 `Body.step` 与之逐行对应
   * （含 `peneOffset` 补偿与 EMA 休眠），所以这里是薄封装。
   *
   * @returns 积分后仍**醒着**的球数
   */
  private integratePosition(dt: number): number {
    let awake = 0;
    for (const ball of this.balls) {
      if (!ball.active) continue;
      if (!ball.step(dt)) awake++;
    }
    return awake;
  }

  // ------------------------------------------------------------ 碰撞检测

  /**
   * 离散碰撞检测（原版 `CCD.initIslands` + `CCD.updateIsland` 的合并等价物）。
   *
   * 来源：docs/06 §9.2（结构）+ 本文件对「接触点」的补全（见 `geometry.ts`）
   *
   * - 球-球：O(n²)，n = 22，完全可接受
   * - 球-面：包围球粗筛 → **平面距离**粗筛 → **多边形最近点**精筛
   *
   * ⚠️ 顺序必须确定（球按数组序、面按组序与组内序），否则接触的求解顺序
   *    会随对象地址变化，破坏「同状态跑两次逐位一致」的确定性要求
   *    （docs/10 §3.3）。
   *
   * ## 🔴 2026-11（TOI 切分）：每个 TOI 轮次都调用一次
   *
   * 原来（子步细分）每个子步调用两次；现在**每个 TOI 轮次调用一次**
   * （见 `internalStep` 第 ① 步）。它同时完成两件事：
   *
   * 1. 重建 `actings`（本工程的「静止接触集合」）——这是台面接触在
   *    `ball.step()` 之后**不会失效**的唯一保证（见 `internalStep` 的实测说明）；
   * 2. 刷新 `islandManager` 的 resting 对集合，供 TOI 扫描跳过持续接触。
   *
   * @param emitEvents 是否抛事件 / 写击球日志。
   *
   *   **只有本物理步的第一轮为 true**：`nKissed` 统计的是「碰到的**不同球数**」，
   *   每轮都上报会把同一个接触反复计入（实测会让 `firstHits` 出现重复项）。
   *   TOI 路径发现的新撞击由 `internalStep` 第 ④b 步单独上报（`emitContactEvent`）。
   */
  detectContacts(emitEvents = true): void {
    const pool = this.contactPool;
    pool.beginStep();

    const balls = this.balls;
    const groups = this.meshBody;

    // 击球日志：贴着的球一旦分开，「初始相贴」状态即失效（纯记录）
    if (emitEvents) this.shotLogRecorder.checkSeparations(this.cueBall);

    // ---- 1. 球-球 ----
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.active) continue;

      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b.active) continue;

        const rSum = a.radius + b.radius;
        if (a.position.distanceToSquared(b.position) >= rSum * rSum) continue;

        const c = pool.acquireSS();
        c.resetWithBiBj(a, b);
        c.freeze();

        // 唤醒：只要有一颗在动，另一颗就不能继续睡
        // （沉睡球的 step() 会直接返回，冲量施加了也不会体现到位置上）
        if (a.asleep !== b.asleep) {
          a.wakeUp();
          b.wakeUp();
        }

        if (emitEvents) this.emitContactEvent(c);
      }
    }

    if (emitEvents) this.shotLogRecorder.commitStepHits();

    // ---- 2. 球-面 ----
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      if (!ball.active) continue;

      // 贴地状态每轮重算（滚动摩擦的前提）。
      // ⚠️ 不过滤 `asleep`：沉睡球也有台面接触，把它排除会让它下一步「没有支撑」
      //    而在第一帧下沉（原版 `updateIsland` 同样不跳过沉睡球——`dcdSP` 只看几何）。
      ball.onGround = false;

      for (let g = 0; g < groups.length; g++) {
        const group = groups[g];
        if ((group.collisionGroup & ball.collisionMask) === 0) continue;

        const polys = group.polys;
        for (let k = 0; k < polys.length; k++) {
          const poly = polys[k];

          // 粗筛 1：包围球（实测只有 54/66 个面有包围球，没有的只能跳过这一层）
          if (poly.bCenter) {
            const rr = poly.bR + ball.radius;
            if (ball.position.distanceToSquared(poly.bCenter) > rr * rr) continue;
          }

          // 粗筛 2：平面距离。最近点距离 **≥** 平面距离，所以这一步不会误杀。
          if (poly.distanceFromPointToPlane(ball.position) > ball.radius + CONTACT_SLOP) continue;

          // 精筛：多边形上的最近点（凸多边形包含性 + 边/顶点最近点）
          const dist = closestPointOnPolygon(poly, ball.position, this._closest);
          if (dist > ball.radius + CONTACT_SLOP) continue;

          const c = pool.acquireSP();
          c.resetRestingWithPeneCP(ball, poly, dist - ball.radius, this._closest);
          c.freeze();

          if (poly.ground) ball.onGround = true;
          if (emitEvents) this.emitContactEvent(c);
        }
      }
    }

    // ---- 3. 按接触集合重建岛 ----
    this.islandManager.buildIslands(pool.active);
  }

  /**
   * 抛出一个接触的事件 / 写击球日志（**唯一的**事件出口）。
   *
   * 拆出这个方法是为了让 TOI 路径也能产生事件：离散检测在每个物理步开头跑一次，
   * 而真正的**新撞击**是 `PendingStack` 在 TOI 处发现的（`internalStep` 第 ④b 步）。
   * 两条路径共用这一处，事件口径才一致。
   *
   * ⚠️ `onTouchPresolve` **不由本方法抛**：它同时是预测器的求解回调，
   *    而预测器的语义是「`solveList` 里解到这个接触时中断」。
   *    调用方（`internalStep` 的 TOI 发布点）在合适的时机单独调它。
   */
  private emitContactEvent(c: Contact): void {
    if (c.isSS) {
      // 球-球的 `bi` / `bj` 两侧都是球（`Contact.bi` 的类型是 `BallBody`，
      // 而 `bj` 在基类里是通用 `Body`，所以这里只对 `bj` 做断言）。
      const a = c.bi;
      const b = c.bj as BallBody;
      const cue = this.cueBall;

      if (cue && (a === cue || b === cue)) {
        const other = a === cue ? b : a;
        const idx = this.balls.indexOf(other);

        // 击球日志：每一对球-球接触都交给记录器（它自己按接近速度判「算不算撞上」）。
        // ⚠️ 放在 kissedFlags 去重**之外**：日志语义不应受去重影响
        //    （相贴打离时本引擎会检出一次静止接触，去重会把它当成「已经碰过」）。
        this.shotLogRecorder.noteCueContact(cue, other);

        if (!this.kissedFlags.has(idx)) {
          this.kissedFlags.add(idx);
          this.result.nKissed = this.kissedFlags.size;
          if (this.result.firstKissIndex < 0) {
            this.result.firstKissIndex = idx;
            this.onFirstKiss?.(other);
          }
        }
      }

      // 击球日志（M3-2b）：球-球接触事件。记录器内部**只保留白球参与**的那些
      // （插件 `recordSolvedContact()` 第 1249–1269 行的口径），非母球的
      // 球-球碰撞会被它自己过滤掉；所以这里可以对每一对放心调用。
      this.shotLogRecorder.noteContact(a, b, this.evolution);
      return;
    }

    const ball = c.bi;
    const poly = c.bj as PolyBody;
    if (poly.ground) return;
    this.onCushionHit?.(ball, poly);
    // 击球日志：白球吃到非台面接触 → 之后的推动不算「初始推杆」（纯记录）；
    // M3-2b 起同一次调用还会记一条库边接触事件（供 evaluateJump 的例外 20(c)，
    // 记录器内部按 `ground/tunnel/end` 与法线倾角过滤，见 ShotLog.ts）。
    this.shotLogRecorder.noteCueCushion(this.cueBall, ball, poly, this.evolution);
  }

  // ------------------------------------------------------------ 出界 / 落袋

  /**
   * 第 7 步：判定球是否离开台面，并**分类**成落袋或出界。
   *
   * 唯一物理信号仍是「球心 `y < lowestBoundY`（= 台面高度 0.88）」
   * （见 `lowestBoundY` 的说明：这是对原版的一处有意修正）。
   * 但**分类**要另判——同样是「掉下去了」，从袋口下去是落袋，
   * 被抬头打飞越过库边是出界（规则上要罚 `Foul.OFF_TABLE`）。
   *
   * 分类判据与依据见 `physics/pocketGeometry.ts`：
   * 用**越台面那一刻**的 `(x, z)` 与 6 个袋口中心比对，距离 ≤ `POCKET_CAPTURE_RADIUS` 即落袋。
   *
   * ⚠️ 这段逻辑**只决定「往哪个数组里记」**：停用球的时机、`onPotted` 的抛出时机、
   * 球的位置与速度都和分类无关，因此不改变任何物理量
   * （M2 的「同状态跑两次球位逐位一致」不受影响）。
   *
   * ⚠️ `onPotted` 对**两种情形都会抛**（它是「球离开台面」的既有回调，名字是历史遗留）。
   * 需要区分时读 `result.pottedIndices` / `result.outOfBoundsIndices`
   * 或 `offTableKindOf(ball)`，不要靠这个回调的触发来判断「是不是进球」。
   */
  private checkOutOfBounds(): void {
    const lowest = this.lowestBoundY;
    for (let i = 0; i < this.balls.length; i++) {
      const ball = this.balls[i];
      if (!ball.active) continue;
      if (ball.position.y >= lowest) continue;

      // 分类必须在停用**之前**做 —— 位置就是「越过台面那一刻」的位置
      const cls = classifyOffTable(ball.position.x, ball.position.z);
      this.ballOffTable[i] = cls.kind;

      this.inactivateBall(ball);
      if (cls.kind === 'potted') this.result.pottedIndices.push(i);
      else this.result.outOfBoundsIndices.push(i);

      // 击球日志：落袋与出界是**两个不同的列表**（互斥），见 ShotLog.ts
      this.shotLogRecorder.noteBallOffTable(ball, cls.kind);
      this.onPotted?.(ball);
    }
  }

  /** 停用一个球（出界 / 预测器临时停用其他球） */
  inactivateBall(ball: BallBody): void {
    if (!ball.active) return;
    ball.active = false;
  }

  // ------------------------------------------------------------ 击球

  /**
   * 击球：给母球施加球杆尖头的冲量。
   *
   * 来源：`1.chunk.js` 偏移 ≈255368（2026-10 核对，docs/06 §9.3 的引用偏移有误）：
   *
   * ```js
   * shoot(t, e) {
   *   this.tipContact || (this.tipContact = new TipContact(.15));
   *   this.tipContact.resetTip(t, e);
   *   this.solver.solveContact(this.tipContact);
   *   this.tipContact.free();
   *   t.wakeUp();
   * }
   * ```
   *
   * ⚠️ 只需要「解一次接触」——尖头是一个质量 0.15 的虚拟球体，
   *    一次冲量就把 `power` 换算成了母球初速（比值 1/11，见 `TipContact`）。
   */
  shoot(cueBall: BallBody, strokeVars: StrokeVars): void {
    this.clearResult();
    // 击球日志：出杆即开新日志（在施加冲量之前，才能正确采到「击球前就相贴」的球）
    this.beginShotLog();
    this.tipContact.resetTip(cueBall, strokeVars);
    this.solver.stepDt = this.stepSize;
    this.solver.solveContact(this.tipContact);
    cueBall.wakeUp();

    /*
     * 🔴 2026-11：出杆后立刻做一次接触检测。
     *
     * `World.substep()` 现在每个子步检测两次，**事件只由「位置积分之后」的那一次上报**
     * （理由见 `detectContacts` 的说明）。于是「出杆瞬间就已经相贴、而且被压向对方」
     * 这一类接触会在**子步开头**那次不抛事件的检测里就被求解掉，等到抛事件的那次
     * 它们已经在分开了 ⇒ 日志的 `pushedTouching` / `firstHits` 会全部落空
     * （实测：`twoBallWorld(2R)` + `shoot(power 0.3)` 得到 `pushedTouching = []`）。
     *
     * 出杆这一刻本来就该上报一次接触（贴球推杆正是靠它），所以这里补一次检测。
     * 它只重建接触集合与岛，不改任何速度/位置。
     */
    this.detectContacts();
  }

  /** 清空上一杆的结果记录 */
  clearResult(): void {
    this.result.nKissed = 0;
    this.result.firstKissIndex = -1;
    this.result.pottedIndices.length = 0;
    this.result.outOfBoundsIndices.length = 0;
    this.ballOffTable.length = 0;
    this.kissedFlags.clear();
  }

  // ------------------------------------------------------------ 掉出台面的分类查询

  /**
   * 某颗球**上一次掉出台面**时的分类（`null` = 本杆还没掉出去）。
   *
   * `result.pottedIndices` / `outOfBoundsIndices` 已经互斥，一般直接用它们即可；
   * 这个方法给「按球查」的场景（例如 HUD 显示「这颗球是进袋还是飞出去了」）。
   */
  offTableKindOf(ball: BallBody): BallOffTableKind | null {
    const index = this.balls.indexOf(ball);
    return index < 0 ? null : (this.ballOffTable[index] ?? null);
  }

  // ------------------------------------------------------------ 轨迹预测

  /**
   * 轨迹预测（瞄准辅助线用）。
   *
   * 来源：docs/06 §8.2（原文伪码），并修掉了原文的两处问题：
   *
   * 1. 🔴 **handler 保存/恢复用了同一个变量**（docs/06 §10.3 的翻译瑕疵）——
   *    照抄会导致「预测一次后，前处理与出界回调被永久置空」。
   *    本实现用**独立变量**保存/恢复。
   * 2. 🔴 原文伪码**漏了 `save()`**，却在中途 `restore()`——
   *    那样还原的是上一次的快照，预测会把真实世界改坏。
   *
   * @param maxTime 预测时长上限（秒），默认 `params.predictor.maxTime`
   */
  predict(
    cueBall: BallBody,
    strokeVars: StrokeVars,
    maxTime = getParams().predictor.maxTime,
  ): PredictionCtx {
    const ctx = this.predictionCtx;
    const maxSteps = getParams().predictor.maxSteps;

    // ---- 1. 保存回调与状态（⚠️ 用不同的变量，不要合成一个）----
    const savedPresolve: ((c: Contact) => void) | null = this.onTouchPresolve;
    const savedPotted: ((b: BallBody) => void) | null = this.onPotted;
    const savedCushion: ((b: BallBody, p: PolyBody) => void) | null = this.onCushionHit;
    const savedFirstKiss: ((b: BallBody) => void) | null = this.onFirstKiss;

    this.save();

    // ---- 2. 预测模式：禁用所有会改变世界或记录结果的回调 ----
    this.onTouchPresolve = null;
    this.onPotted = null;
    this.onCushionHit = null;
    this.onFirstKiss = null;
    // 击球日志同理挂起：预测期也会走 `shoot()` 与整个物理管线，
    // 那些接触不是真实击球，绝不能写进（也不能冲掉）真实的那份日志。
    this.shotLogRecorder.setSuspended(true);
    this.solver.reset(this.makePredictorCallback(cueBall, ctx));

    // ---- 3. 启动预测 ----
    ctx.onPredictionStart(cueBall);
    this.shoot(cueBall, strokeVars);
    ctx.impactV1.copy(cueBall.v);

    // ---- 4. 模拟循环 ----
    //
    // 🔴 循环条件逐字对齐原版（`1.chunk.js` @331537 附近）：
    //    `while (travelled < maxTime && ++steps < maxSteps && !(cue.getMotion() < 1))`
    //
    // ⚠️ 本工程原来多了一条 `!ctx.impactOccured`（撞到就退出）—— **原版没有这一条**。
    //    原版撞到之后**继续推进**（此时母球/目标球的碰撞掩码已被收窄成
    //    `PREDICTOR.collisionMask`，所以后续只可能撞库边/袋道），直到母球几乎静止。
    //
    //    差别是决定性的：早退会让下列这些量**全部停留在撞前**——
    //      · `cue`（母球末位置）≈ 撞击点 ⇒ `|cue − p1|` 只剩毫米级 ⇒ 撞后段的**方向成了噪声**；
    //      · `cueVSq` = 撞前速度平方；`targetVSq` = **0**（目标球这一步还没被积分）。
    //    ⇒ 瞄准线里「母球撞后路线」与「目标球轨迹范围（扇形）」的长度
    //      `min(.5·vSq, .4)` 会在 0 与非 0 之间跳 ⇒ 主人看到的**概率性闪没**，
    //      以及「不同力度下母球轨迹差别过大」。
    let travelled = 0;
    let steps = 0;
    while (travelled < maxTime && ++steps < maxSteps && cueBall.getMotion() > 1) {
      this.solver.interrupt = false;
      this.internalStep();
      travelled += ctx.onStepped();
      if (!ctx.impactOccured) ctx.impactV1.copy(cueBall.v);
      else if (ctx.stepAtImpact === 0) ctx.stepAtImpact = steps;
    }
    ctx.stepsRun = steps;

    // ---- 5. 恢复回调与物理状态 ----
    this.onTouchPresolve = savedPresolve;
    this.onPotted = savedPotted;
    this.onCushionHit = savedCushion;
    this.onFirstKiss = savedFirstKiss;
    this.shotLogRecorder.setSuspended(false);
    this.solver.reset(null);
    ctx.onPredictionEnd();
    this.restore();

    return ctx;
  }

  /**
   * 预测器的求解回调：捕获母球的**首次非台面接触**并中断求解。
   *
   * 来源：docs/06 §5.5 `predictorCallback`，逐字对照 `1.pretty.js` @9444：
   * ```js
   * function(t) {
   *   let e, i, s = this.predictionCtx;
   *   if (s.impactOccured || t.bj.ground) return !1;      // 只跳过台面
   *   t.idi === s._b1.uid ? (e = t.bi, i = t.bj) : (e = t.bj, i = t.bi),
   *   this.meshBody = this.simplifiedMeshBody,            // 撞后只留 ground 切片
   *   s.onImpact(t.isSS ? i : null);
   *   …停用其余球…
   *   return !0
   * }
   * ```
   *
   * 🔴 2026-11（主人报「瞄顶袋微转杆角 ⇒ 轨迹摇摆」）：**回退**上一轮「袋口区域接触
   * 不记撞击」的改动——袋口颚/袋道/袋底接触**照原版记为撞击**（p1 = 首次接触点）。
   * 上一版的 seg[0] 终点是球的**最终位置**，在「进袋 vs 擦颚弹回」边界上随杆角
   * 跳变（摇摆的根因）；恢复 p1 后终点连续。
   *
   * 原版「撞后不画假反射线」的两块拼图本工程早已就位：`onImpact` 把掩码收窄成
   * **只碰台面**（等价原版 `meshBody = ground 切片`），求解顺序也是
   * 先 `solveContact` 再回调（颚衬垫的反弹照常被解算，球被导向袋内）。
   * 剩下的一块——网格对称导致的「弹回台面」显式压掉——在
   * `PredictionCtx.onPredictionEnd` 的 `pocketEntry` 分支做。
   *
   * 另补了一处原版没有的防护：原版直接假设「`idi` 不是母球那就是 `bj`」，
   * 遇到与母球无关的接触会误解；这里先判断接触是否真的涉及母球。
   */
  private makePredictorCallback(cueBall: BallBody, ctx: PredictionCtx): SolveCallback {
    return (contact: Contact): boolean => {
      if (ctx.impactOccured) return false;

      const involvesCue = contact.idi === cueBall.uid || contact.idj === cueBall.uid;
      if (!involvesCue) return false;

      // 台面接触不算「撞击」——否则预测线在起手第一步就会断掉
      const other = contact.idi === cueBall.uid ? contact.bj : contact.bi;
      if (!contact.isSS && (other as Partial<PolyBody>).ground) return false;

      // 袋口区域（颚/袋道/袋底）接触照常记为撞击，但打上 `pocketEntry` 标记——
      // `onPredictionEnd` 据此压掉「撞后路线」（本工程网格对称，不压会画出假反射线；
      // 原版靠袋道网格不对称 + 遮罩裁剪隐掉，见 PredictionCtx.pocketEntry 的注释）。
      if (!contact.isSS &&
          ((other as Partial<PolyBody>).pocket || (other as Partial<PolyBody>).tunnel || (other as Partial<PolyBody>).end)) {
        ctx.pocketEntry = true;
      }

      ctx.onImpact(contact.isSS ? (other as BallBody) : null);

      // 停用其他球：预测只关心母球与目标球
      for (const ball of this.balls) {
        if (ball !== cueBall && ball !== other) this.inactivateBall(ball);
      }
      return true;
    };
  }

  // ------------------------------------------------------------ 存档

  /** 序列化缓冲（复用，避免每杆分配） */
  private readonly serialData: number[] = [];
  private savedAccumulator = 0;

  /**
   * 保存物理状态。
   *
   * 🔴 硬要求（docs/10 §5.3）：必须**完全确定**。
   *    原版 `ri.serialize` 用随机数填不可序列化对象的哨兵，
   *    本实现改为确定性标签，见 `Body.serialize`。
   */
  save(): void {
    if (!this.environmentReady) {
      throw new Error('save() 必须在环境就绪后调用（先 reset()）');
    }
    const d = this.serialData;
    d.length = 0;
    d.push(this.evolution);
    for (const ball of this.balls) ball.serialize(d);
    this.savedAccumulator = this.accumulator;
  }

  /** 从缓冲还原物理状态（预测器与状态快照的基础） */
  restore(): void {
    if (!this.environmentReady) {
      throw new Error('restore() 必须在环境就绪后调用（先 reset()）');
    }
    const d = this.serialData;
    let o = 0;
    this.evolution = d[o++] ?? 0;
    for (const ball of this.balls) {
      o = ball.deserialize(d, o);
      // 派生量按还原后的原始状态重算。
      // ⚠️ 用 `refreshDerived()` 而不是 `updateVProps()`：后者会把微小速度
      //    清成 0，破坏「逐位还原」这个硬要求。
      ball.refreshDerived();
      ball.updateVState();
    }
    this.accumulator = this.savedAccumulator;

    // 状态回退后，旧的接触与岛不再成立
    this.contactPool.beginStep();
    this.islandManager.clear();
  }

  // ------------------------------------------------------------ 查询

  /** 醒着的球数 */
  countAwake(): number {
    let n = 0;
    for (const ball of this.balls) {
      if (ball.active && !ball.asleep) n++;
    }
    return n;
  }

  /** 全部球是否都已停止（服务端用它判断「这一杆结束了」） */
  get allAsleep(): boolean {
    for (const ball of this.balls) {
      if (ball.active && !ball.asleep) return false;
    }
    return true;
  }

  /** 把某个球放回台面并唤醒（摆球 / 重置母球用） */
  placeBall(ball: BallBody, x: number, y: number, z: number): void {
    ball.position.set(x, y, z);
    ball.v.set(0, 0, 0);
    ball.w.set(0, 0, 0);
    ball.orientation.set(0, 0, 0);
    ball.active = true;
    ball.asleep = false;
    // 🔴 F3：摆好的球不能是「零能量」——否则它第一步就可能被判睡（见 `Body.energy` 的说明）。
    //    用 `wakeUpEnergy`（与 `Body.wakeUp()` 一致），不用 `minEnergy`：它刚被摆到台面上，
    //    状态等价于「刚被唤醒」，给一点余量更稳。
    ball.energy = SLEEP_ENERGY.wakeUpEnergy;
    ball.canSleep = true;
    ball.penetration = 0;
    ball.updateDerived();
    ball.updateVProps();
    ball.updateVState();
  }

  /** 仅供调试：某个物体引用是否仍是世界的一部分 */
  contains(body: Body): boolean {
    return this.balls.includes(body as BallBody);
  }
}

export { CcdPlanner, Solver };
