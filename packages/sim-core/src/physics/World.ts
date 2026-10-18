import { Vec3 } from '../math/Vec3.js';
import { getParams } from '../params.js';
import { BALL_COLLISION_MASK_ALL } from './constants.js';
import type { BallBody } from './body/BallBody.js';
import { setBallFrictionAndRestitution, setBallMassProperties } from './body/BallBody.js';
import type { Body } from './body/Body.js';
import type { PolyBody, PolyGroup } from './body/PolyBody.js';
import { CcdPlanner, type CcdPlan } from './ccd/CcdPlanner.js';
import type { Contact } from './contact/Contact.js';
import { ContactPool } from './contact/ContactPool.js';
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
/**
 * TOI 推进里那个「极小块」的时长（秒）。
 *
 * 我们的 `substep()` 是「先求解、后积分位置」，接触检测在位置积分**之后**，
 * 所以把时间恰好切在接触点可能抓不到接触（浮点上距离恰好等于 2R）。
 * 留这一点点侵入：3.3 m/s 下约 **0.066 mm**，远小于 0.1 mm 的验收标准。
 */
const TOI_EPS = 2e-5;

/** TOI 循环的死循环保护（原版是 100） */
const MAX_TOI_ITER = 200;

export class World {
  readonly balls: BallBody[] = [];
  /** 碰撞网格（按组聚合的平面多边形） */
  meshBody: PolyGroup[] = [];

  /** 母球引用（`reset()` 时取 `balls[0]`） */
  cueBall: BallBody | null = null;

  private readonly contactPool = new ContactPool();
  private readonly islandManager: IslandManager;
  private readonly solver = new Solver();
  private readonly ccd = new CcdPlanner();
  readonly predictionCtx = new PredictionCtx();

  /** 尖头接触对象（复用；质量 0.15，见 `TipContact`） */
  private readonly tipContact = new TipContact();

  /** 复用的临时向量 */
  private readonly _closest = new Vec3();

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

  /**
   * 累加器里「还没被物理消费掉」的时间（秒）。
   *
   * 渲染层用它做**插值**（`LocalMatch.syncBalls`，见那里的说明）：
   * 固定步长 16.7 ms 与 rAF 帧长（≈17.3 ms）不整除 ⇒ 会周期性出现「0 步帧」
   * （球冻结一帧）和「2 步帧」（球一次跳两倍），插值正是为了消掉这个观感。
   *
   * @returns 秒；已消费完为 0，刚好差一点时为接近 `stepSize` 的值
   */
  get stepRemainder(): number {
    return this.accumulator;
  }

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
  /**
   * **预测期**是否改用 TOI 推进（`internalStepToi`）。
   *
   * 只有 `predict()` 期间为 `true`，退出时复位 —— 真实出杆一行都不走这条路，
   * 所以既有物理基线与逐位对齐的真靶数字保持不变。
   */
  private predictToi = false;

  /** 诊断：TOI 路径被进入的次数（阶段 1 调试用，稳定后可留作探针） */
  toiStepCount = 0;

  /** 诊断：真正切到 TOI 的次数（阶段 1 的探针用） */
  toiCutCount = 0;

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
    /*
     * 🔴 2026-11 修（确定性）：休眠阈值必须在**给球定初始能量之前**同步好。
     *
     * `Body.energy` 的字段初始化器读的是模块级 `SLEEP_ENERGY.minEnergy`
     * （见 `body/Body.ts`），而 `SLEEP_ENERGY` 是「活参数的函数」。
     * 旧实现把 `updateSleepEnergies()` 放在这个循环**之后**，于是球的初始能量
     * 取决于「模块被求值的那一刻 `SLEEP_ENERGY` 是什么」——
     * 进程里第一个世界拿到 0、后续世界拿到 0.003，**同一初始状态跑出两种结果**
     * （完整根因链与量化数据见 `physics/sleep.ts` 的 `SLEEP_ENERGY` 说明）。
     *
     * 现在这里显式把每颗球的初始能量对齐到「由当前活参数算出的阈值」，
     * 使初始状态成为**活参数的纯函数**，与世界被创建/重置的先后顺序无关。
     * 数值上等于原版 `RigidBody` 构造时给 `minEnergy` 的口径（`Body` 的注释）。
     */
    updateSleepEnergies();
    for (const ball of this.balls) {
      ball.uid = uid++;
      ball.collisionMask = BALL_COLLISION_MASK_ALL;
      setBallFrictionAndRestitution(ball);
      setBallMassProperties(ball);
      ball.updateDerived();
      ball.updateVProps();
      ball.updateVState();
      // 初始能量 = 当前阈值（不是 0，否则「第一步 motion 低于 minEnergy」就当场判睡）
      ball.energy = SLEEP_ENERGY.minEnergy;
    }
    this.cueBall = this.balls[0] ?? null;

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

    /*
     * ---- 🔴 帧锁步：用 `round` 而不是 `while (>=)`（2026-11 主人报「母球运动不连续」）----
     *
     * ## 症状与实测
     *
     * 物理固定步长 `0.0167 s`（16.7 ms），而 rAF 帧长实测 **≈16.4~17.3 ms**。
     * 两者不整除时，`while (accumulator >= stepSize)` 会周期性地「凑不满一步」：
     * 那一帧**一步都不跑**（球冻结），下一帧一次补两步（位移翻倍）。
     *
     * | 出杆后 150 帧的每帧步数 | 帧数 |
     * | --- | --- |
     * | 0 步（球完全不动） | 41 |
     * | 1 步 | 105 |
     * | 2 步（一次跳两倍） | 4 |
     *
     * 母球每帧位移因此是 `60, 60, 60, **115**, 57, 57, **109**, …`（mm）
     * —— 肉眼就是「卡一下再跳两格」，**力度越大单步位移越大、越刺眼**；
     * 球杆/俯仰的物理侧量也跟着停一帧再跳。
     *
     * ## 做法
     *
     * 每帧按 `round(accumulator / stepSize)` 决定跑几步（并夹到 `[0, maxSteps]`）：
     * - 帧长 ≈ 一个步长 ⇒ **每帧稳定 1 步**（不再有 0 步帧/2 步帧的节拍）；
     * - 帧长 ≈ 两/三个步长（30Hz / 165Hz）⇒ 稳定 2/3 步；
     * - 时间仍然守恒：每跑一步就减一个 `stepSize`，长跑不会漂。
     *
     * ## 为什么不改 `stepSize`
     *
     * `stepSize = 0.0167` 是**原版口径**（`_stepSize = .0167`，见逆向文档 §4），
     * 所有真靶数字都是它测出来的 —— 改它会动整个物理基线。
     * 这里只改「什么时候跑、一次跑几步」，**每一步的长度与内容都没变**。
     */
    /*
     * ⚠️ `round` 只在「帧长 ≈ 一个步长」时用（0.5~1.5 倍）。
     *
     * 高刷屏（165Hz ⇒ 帧长 6 ms = 0.36 个步长）时 `round(0.36) = 0` ⇒ 每帧 0 步、
     * 偶尔 1 步 ⇒ **反而更抖**。所以那里回退到经典的 `floor`（等价于 `while (>=)`）
     * ——那是原版口径，也不会比改前更差。将来若要在高刷屏上也丝滑，
     * 需要的是**渲染插值**（帧间插值），而不是改步进策略。
     */
    const ratio = this.accumulator / stepSize;
    const frameLocked = ratio >= 0.5 && ratio <= 1.5;
    const wanted = frameLocked ? Math.round(ratio) : Math.floor(ratio);
    while (nSteps < wanted && nSteps < maxSteps) {
      this.accumulator -= stepSize;
      nSteps++;
      this.internalStep();
    }
    /*
     * 夹住病态值：一帧塞进太多步（切标签页回来）时把余量清掉，
     * 否则下一帧又会因为 `round` 很大而连环补步。
     */
    if (nSteps >= maxSteps && this.accumulator > stepSize * maxSteps) this.accumulator = 0;
    if (this.accumulator < 0) this.accumulator = 0;

    if (nSteps === 0) this.nAwakened = this.countAwake();
    return nSteps;
  }

  /** 单个物理步（见类注释里的七步结构） */
  internalStep(): void {
    if (!this.environmentReady) {
      throw new Error('reset() 必须在任何模拟开始前显式调用');
    }

    this.evolution++;
    updateSleepEnergies();

    const dt = this.stepSize;

    /*
     * ---- 🔴 预测期：走 TOI 推进（对齐原版 `internalStep` @7792 的时序）----
     *
     * 真实出杆**不走这里**（`predictToi` 只在 `predict()` 期间为 true），
     * 所以既有物理基线与逐位对齐的真靶数字零变化。
     */
    /*
     * ⚠️ `solver.stepDt` 必须在**任何**推进之前写好：它决定
     * `bounceThreshold = 2.3·stepDt·(g·n)`（见下面 `internalStep` 的注释）。
     * 2026-11 踩到：TOI 分支早期 return 时漏了这句 ⇒ `stepDt` 停留在旧值
     * ⇒ 台面/库边接触被误判成「高速撞击」、恢复系数全错
     * ⇒ 实测 `toiMode='all'` 只切 1 次却让球位差出 527 mm、静置步数 +31%。
     */
    this.solver.stepDt = dt;

    const toiMode = getParams().solver.toiMode;
    if (toiMode !== 'off' && (toiMode === 'all' || this.predictToi)) {
      this.internalStepToi(dt);
      this.shotLogRecorder.sampleCueHeight(this.cueBall, this.evolution);
      this.shotLogRecorder.sampleAirborne(this.balls, this.evolution);
      return;
    }

    const n = this.ccd.planSubsteps(this.balls, this.meshBody, dt);

    /*
     * ⚠️ `solver.stepDt` 用**整个物理步**，不用子步时长。
     *
     * 它只影响 `bounceThreshold = 2.3·stepDt·(g·n)`。原版把它挂在 `stepSize` 上，
     * 语义是「本步的正常重力接近速度 `g·stepSize` 以内的接触都按完全非弹性处理」。
     * 若改成按子步缩放（`2.3·(dt/n)·19`），n 大时阈值会小于单步的重力接近速度
     * ⇒ 台面接触被误判成「高速撞击」、按 `restitution.ground` 弹起来
     * ⇒ 静置的球开始微跳、永远睡不着。
     */
    this.solver.stepDt = dt;

    if (n <= 1) {
      this.substep(dt, true);
    } else {
      // CCD：把一步均分成 n 份，每份跑一次「求解 → 位置积分 → 重新检测 → 求解新接触」。
      // 只要单份内位移 < 球半径 × maxTravelFraction，就不可能漏检碰撞面。
      const sub = dt / n;
      for (let k = 0; k < n; k++) this.substep(sub, k === 0);
    }

    // 击球日志：每物理步采一次白球球心高度（**纯记录**，放在整个步之后，
    // 采样不改变任何物理量；未在记录中时这里是空调用）。
    this.shotLogRecorder.sampleCueHeight(this.cueBall, this.evolution);
    // 击球日志（M3-2b）：同一时刻的**全球快照**。只有「有球腾空」时才会真正落盘，
    // 平时只是在双缓冲里原地改写（零分配），见 `ShotLogRecorder.sampleAirborne()`。
    this.shotLogRecorder.sampleAirborne(this.balls, this.evolution);
  }

  /**
   * **预测期**的 TOI 推进（对齐原版 `internalStep` 的 TOI 循环，@7792）。
   *
   * ## 为什么需要它（2026-11 主人报「贴球时目标球轨迹范围跳变」）
   *
   * 均匀子步细分（`planSubsteps`，单份位移 ≤ `0.5R ≈ 13 mm`）是"保守推进"：
   * 接触是在子步**末尾**被检测到的，那一刻球已经**侵入**最多约 11 mm
   * ⇒ 记下来的撞击点 `p1` 被量化到子步边界（实测 `reach` 只有 110.5 / 121.4 / 132.3 mm 三档），
   * 接触法线误差可达十几度 ⇒ 目标球方向、`targetVSq`、扇形长度全都跳变。
   *
   * 原版不是这样：它的 TOI 循环**每轮只推进到最早接触时刻**，在零穿透处求解，再走剩余时间。
   * 本方法用同样的思路，但只对**球-球**求解析 TOI（球-面留着走原来的细分，见下）：
   *
   * ```text
   * while 还有剩余时间:
   *   求最早的球-球接触时刻 t*（相对剩余时间）
   *   没有 ⇒ 把剩余时间整段走完，结束
   *   有   ⇒ 先推进到 t*（零穿透），再用一个**极小块**触发接触检测（`TOI_EPS`）
   * ```
   *
   * ## 为什么"极小块"是必须的
   *
   * 我们的 `substep()` 是「先求解、后积分位置」，接触检测发生在**位置积分之后**。
   * 若把时间恰好切在接触点，两球距离是**恰好等于** 2R（浮点上未必严格小于）
   * ⇒ `detectContacts` 可能抓不到。所以留 `TOI_EPS` 的一点点侵入
   * （`TOI_EPS = 2e-5 s`，3.3 m/s 下约 **0.066 mm**），远小于验收标准 0.1 mm。
   *
   * ## 代价与边界
   *
   * - 每次接触多一次 `substep()`；角阻尼/滚动阻力只在 `first` 子步施加（见 `integrateVelocity`），
   *   所以拆细**不会**重复施加；重力按子步施加以保持原口径。
   * - 只对球-球求 TOI：球-面（网格多面体）的 TOI 需要完整的 poly 求交，留给阶段 2。
   * - `MAX_TOI_ITER` 是死循环保护（原版是 100）。
   *
   * @param dt 本物理步的时长（`stepSize`）
   */
  private internalStepToi(dt: number): void {
    this.toiStepCount++;
    let remaining = dt;
    let first = true;
    let iter = 0;
    /*
     * ⚠️ 已回退「本步每对最多切一次」的尝试（2026-11）：
     *    那个判据太粗暴 —— 第一次切分后有时**还差一点没到接触**
     *    （`TOI` 用切分前速度算，而这一段里滚动阻力在减速），
     *    于是必须再切一次才能撞上；禁掉之后预测期直接**漏撞**（量表 ghost 误差 965 mm）。
     *    正确判据应该是「**这一次切分是否真的产生了接触**」（切完检查两球是否已 ≤ 2R），
     *    而不是"每对本步只切一次"。留给下一轮。
     */

    while (remaining > 1e-12) {
      if (++iter > MAX_TOI_ITER) {
        // 兜底：剩下的一次走完（宁可损失精度，也不许卡死）
        this.substep(remaining, first);
        return;
      }

      const toi = this.earliestBallToi(remaining);
      if (toi === null) {
        /*
         * 🔴 本步内**没有**球-球接触 ⇒ 必须退回**均匀细分**，不能一整步走完！
         *
         * 2026-11 实测踩到：`remaining = 16.7 ms`、母球 3.27 m/s ⇒ 一步走 **54.6 mm**，
         * 而球对直径只有 52.5 mm ⇒ 母球**直接穿过目标球**（`targetVSq = 0`、
         * 撞击记到了 1 m 外的库边上）。
         */
        this.substepUniform(remaining, first);
        return;
      }

      /*
       * 🔴 **一次 `substep` 走到「接触 + TOI_EPS」**，不要拆成「推进 + 极小块」两步。
       *
       * 为什么这一点是关键（2026-11 阶段 2 门禁实测）：
       *
       * 我们的 `substep()` 每次都会先 `solveList(force=true)`（**解全部接触**）—— 这是刻意偏离，
       * 因为重力按子步施加、台面持续接触必须每子步被抵消。但拆成两次 `substep` 就意味着
       * 球-球接触在「极小块」那一次里被解了**两次**（位置积分前 force 一次 + 积分后
       * `freshPass` 一次）⇒ 冲量翻倍 ⇒ 能量注入
       * （实测 `toiMode='all'`：静置步数 222 → 292（+31%）、球位最大差 527 mm）。
       *
       * 合成一次后，`force=true` 那一趟发生在**两球尚未接触**时（不会碰这对球），
       * 球-球接触只在 `freshPass`（`solveList(false, freshPass=true)`，**只解新接触**）
       * 里结算一次 —— 正是原版 TOI 循环里 `solveList(e, false)` 的语义。
       *
       * `TOI_EPS` 保留一点点侵入（3.3 m/s 下约 0.066 mm）：`detectContacts` 的判据是
       * 严格 `distanceSq >= rSum² ⇒ 跳过`，恰好相切时可能抓不到。
       */
      this.toiCutCount++;
      const adv = Math.min(remaining, toi + TOI_EPS);
      if (adv <= 1e-12) return;
      this.substep(adv, first);
      first = false;
      remaining -= adv;
    }
  }

  /**
   * 把一段时长按**均匀细分**推进（保守推进，保底路径）。
   *
   * 判据与原 `internalStep` 完全一致（`CcdPlanner.planSubsteps`：单份位移 ≤ `0.5R`），
   * 所以「预测期没有球-球接触」的那一段与改前**逐位相同**。
   *
   * @param dt 要推进的时长
   * @param first 是否为本物理步的第一个子步（角阻尼/滚动阻力只在它为 true 时施加）
   */
  private substepUniform(dt: number, first: boolean): void {
    const n = this.ccd.planSubsteps(this.balls, this.meshBody, dt);
    if (n <= 1) {
      this.substep(dt, first);
      return;
    }
    const sub = dt / n;
    for (let k = 0; k < n; k++) this.substep(sub, first && k === 0);
  }

  /**
   * 求「最早会在 `maxDt` 内接触的球-球时刻」（秒）。没有则 `null`。
   *
   * 用相对速度解二次方程 `|Δp + Δv·t|² = (r1+r2)²`，取最小的正根；
   * **已经在接触的一对跳过**（它们由求解器当作持续接触处理，否则会自锁在同一时刻）。
   */
  private earliestBallToi(maxDt: number): number | null {
    let best: number | null = null;
    const balls = this.balls;
    const n = balls.length;
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (!a.active) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (!b.active) continue;
        /*
         * 🔴 **不能**因为某颗球在睡就跳过这一对！
         *
         * 静置的目标球就是最典型的情况：它睡着、等着被撞醒。
         * 2026-11 实测踩到：这里原本写 `if (a.asleep) continue` ⇒
         * 所有「静止目标球」的配对都被跳过 ⇒ `earliestBallToi` 永远返回 null
         * ⇒ 退化成均匀细分（量表数字与改前**一模一样**，一度以为 TOI 没生效）。
         * 只有**两颗都在睡**时才是真的什么都不会发生。
         */
        if (a.asleep && b.asleep) continue;

        // 碰撞掩码：与原版「跳过表」同义（这里用包含表，见 detectContacts）
        /*
         * ⚠️ **球-球不看碰撞掩码**：`detectContacts` 的球-球分支只判 `active` 与距离，
         *    掩码只在「球 vs 网格组」时生效。2026-11 踩过：这里加了掩码检查 ⇒
         *    球的 `collisionGroup` 与对方 `collisionMask` 相与为 0 ⇒ 所有配对被跳过
         *    ⇒ TOI 永远返回 null（`cuts = 0`，一度以为 TOI 结构没生效）。
         */

        const sum = a.radius + b.radius;
        const dx = b.position.x - a.position.x;
        const dy = b.position.y - a.position.y;
        const dz = b.position.z - a.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        // 已经重叠/接触：跳过（持续接触交给求解器）
        if (distSq <= sum * sum * (1 + 1e-9)) continue;

        const vx = b.v.x - a.v.x;
        const vy = b.v.y - a.v.y;
        const vz = b.v.z - a.v.z;
        const vSq = vx * vx + vy * vy + vz * vz;
        if (vSq < 1e-18) continue; // 不动的一对不会自己撞上

        const bq = dx * vx + dy * vy + dz * vz; // = (Δp·Δv)
        if (bq >= 0) continue; // 在远离
        const c = distSq - sum * sum;
        const disc = bq * bq - vSq * c;
        if (disc < 0) continue; // 擦不到
        const t = (-bq - Math.sqrt(disc)) / vSq;
        if (t <= 1e-12 || t > maxDt) continue;
        if (best === null || t < best) best = t;
      }
    }
    return best;
  }

  /**
   * 单个物理子步。
   *
   * ## ⚠️ 顺序：**先求解，后积分位置**（与 `docs/06` §9.1 的伪码顺序不同）
   *
   * 原版 `__internalStep__` 的实际时序是
   * `predVelocities(重力) → solveList(force=true) → TOI 循环{ step(位置) → 更新岛 → solveList(force=false) }`，
   * 也就是**速度求解发生在位置积分之前**。
   *
   * 这个顺序不是细节，它决定「静置的球会不会每步下沉」：
   * - 若先积分位置再求解：重力让球每步下沉 `g·dt² ≈ 5.3 mm`，
   *   求解器只能**事后**把它推回来，稳态下球会陷进台面约半个毫米到几毫米。
   * - 先求解再积分：求解器先把重力带来的接近速度抵消掉，
   *   位置积分时 `v ≈ 0`，球稳定停在台面高度上。
   *
   * `docs/06` §9.1 的伪码是**简化描述**，这里按 bundle 的实际时序实现。
   *
   * ## 🔴 2026-11：位置积分之后还有一次「检测 + 只解新接触」
   *
   * 原版 TOI 循环每推进一段就 `actings.add(新接触)` 然后 `solveList(actings, false)`。
   * 这一段在本工程原来**缺失**，后果是「位置积分过程中新出现的球-球接触」只能等到
   * **下一个子步开头**才被检测到；而那一刻 `integrateVelocity` 已经把重力重新施加了一遍
   * ⇒ 母球会在同一次 `solveList` 里先被解掉球-球冲量、再被自己的台面接触
   * 二次求解，刚获得的上旋被啃掉。
   *
   * 原版为什么不会：母球吃到球-球切向冲量后 `v.y > 0`（离开台面），台面接触是
   * 「分离中」因而不会被解——前提是台面接触在球-球冲量**之前**就已经结算过。
   *
   * 实测（正碰、母球 v0 = 1、w = 0、两球 3R）：
   *
   * | | 撞点步末 `w.z` | 撞后 0.5 s 位移 |
   * |---|---|---|
   * | 缺这一段（旧行为） | −3.055163 | 0.006729 m |
   * | 补上这一段 | **−7.929416** | **0.016904 m** |
   * | 真靶 | −7.931774 | 0.017260 m |
   *
   * ⚠️ 第二次检测用 `emitEvents = false`：它只为「发现新接触」服务，**不重复抛事件、
   *    不重复写击球日志**。两次检测看到的位置序列是同一串（只有 `integratePosition`
   *    会改位置），事件的时序与「每子步只检测一次」时完全一致，总数也不变。
   *
   * @param dt 本子步时长（秒）
   * @param first 是否为本物理步的**第一个**子步（角阻尼与滚动阻力只在它为 true 时施加）
   */
  private substep(dt: number, first: boolean): void {
    this.integrateVelocity(dt, first); //          1. 速度积分
    /*
     * 🔴 F3（2026-11）：记下「求解开始之前」的 motion，供 `Body.step()` 的休眠 EMA 使用。
     *
     * 原版 `ball.step(TOI)` 在碰撞**之前**跑，所以它的 EMA 看到的是撞前的高速；
     * 我们的 `step()` 排在求解**之后**，看到的已经是被冲量抹平的速度 ⇒ EMA 充不上电
     * ⇒「出杆后第一个子步就撞到球」时母球**当场判睡、v/w 归零**
     * （实测：母球距目标球 2R 时出杆，第 1 步 `asleep = true`，撞后 0.5 s 位移 0.000000 m）。
     *
     * ⚠️ **必须排除竖直分量** `v.y`：这一步排在 `integrateVelocity` 之后，而重力
     *   每步都会往 `v.y` 踢进 `g·dt ≈ −0.317`（平方就是 0.1，远大于 `maxEnergy` 0.0135）。
     *   若直接取 `getMotion()`，所有静置的球都会被钳在最大能量上 ⇒ **永远睡不着**
     *   （实测：开局静置 2 秒全部球都醒着、轻推的球跑 3000 步不停）。
     *   而那个 `v.y` 紧接着就被台面接触冲量抹掉，本来就不代表球的真实运动。
     */
    for (const b of this.balls) {
      const vy = b.v.y;
      b.motionBefore = Math.max(0, b.vSq - vy * vy) + b.wSq * b.radiusSq;
    }
    // 位置积分**之前**的检测：只为「把现有接触交给求解器」，不抛事件 / 不写日志
    // （事件统一由下面那次「仍在接近」的检测负责，见 `detectContacts` 的说明）。
    this.detectContacts(false); //               3. 碰撞检测
    /*
     * `force = true`：本子步的接触（持续接触 + 新接触）全部求解。
     *
     * ⚠️ 这里**不能**沿用「第一个子步 force=true、后续 force=false」（原版的写法）：
     *    原版重力每物理步只施加一次，持续接触解一次就够；本工程重力按 CCD 子步施加
     *    （见 `integrateVelocity`），后续子步的 `g·dt_sub` 必须由台面接触抵消，
     *    否则球每子步下沉 `g·dt_sub²`。
     *    真正需要「只解新接触」的是**位置积分之后**那一趟（见下面 `force = false`）——
     *    「撞后地面接触把刚获得的上旋啃掉」正是发生在那一趟。
     */
    this.solver.solveList(this.islandManager, true); // 5. 岛式求解
    const nAwake = this.integratePosition(dt); // 2. 位置/朝向 + 6. 休眠

    // 位置积分后重新检测（**抛出事件 / 写日志**），并**只解新出现的接触**
    // （原版 TOI 循环里的 `solveList(false)`；`IslandManager` 用「接触对键的差集」
    //   判定哪些岛含新接触）。持续接触在这一趟不会被重新求解。
    // `freshPass = true`：这些接触是「本子步刚撞出来的」，原版在 TOI（零穿透）处求解，
    // 这里不叠加 Baumgarte 穿透偏置、并把位置修正当场结算（见 `Solver.solveList`）。
    this.detectContacts(true);
    this.solver.solveList(this.islandManager, false, true);

    this.checkOutOfBounds(); //                  7. 出界检测

    this.nAwakened = nAwake;
    // 全部球都睡着 → 清空时间累加器，避免醒来时「补跑」一大堆子步
    if (nAwake === 0) this.accumulator = 0;
  }

  /**
   * 第 1 步：速度积分（重力 + 角阻尼 + 滚动阻力）。
   *
   * ## 🔴 2026-11：三个量各有各的施加频率
   *
   * | 量 | 原版（`predVelocities(stepSize)`） | 本实现 |
   * |---|---|---|
   * | 空气角阻尼 `×0.99` | 每物理步 1 次 | `first` 子步 1 次 |
   * | 滚动阻力削顶 `0.2357 rad/s` | 每物理步 1 次 | `first` 子步 1 次 |
   * | 重力 `g·dt` | 每物理步 1 次 | **每子步** 1 次 |
   *
   * ### 为什么角阻尼 / 滚动阻力必须回到整步口径
   *
   * 原来它们写在 `substep()` 里 ⇒ CCD 把一步切成 n 份时被施加 **n 次**
   * （角阻尼乘 n 次、滚动阻力削 n 份，而且中间还夹着 n 次台面摩擦求解）。
   * 实测撞前 `w.z` 因此比真靶低 **3.5%**：
   * 我们 −8.645985 / 真靶 −8.787035（`tools/.smoke-out/_orig-phys-targets.md`）。
   * 改成「第一个子步按整步量纲施加一次」后是 **−8.7871**（差 0.03%）。
   *
   * ### 为什么重力反而不回到整步口径
   *
   * 若把整步的重力一次性加上，弹道就退化成 `dt = stepSize` 的一阶欧拉：
   * 实测抬头飞出的落点会短 ~4%，`test/physics/offTable.test.ts` 与
   * `shotLog.test.ts` 里整片实测基线都要跟着漂。
   *
   * 代价是「持续贴地」的球每个子步都会重新获得 `g·dt_sub` 的法向接近速度，
   * 所以**位置积分之前**那一次求解必须用 `force = true`（见 `substep` 的说明）——
   * 否则后续子步的重力没有接触来抵消，球会每子步下沉 `g·dt_sub²`
   * （这正是 `substep` 上面那段「先求解后积分」反复强调不能碰的护栏）。
   *
   * @param dt 本子步时长（秒）
   * @param first 是否为本物理步的第一个子步
   */
  private integrateVelocity(dt: number, first: boolean): void {
    const p = getParams();
    const g = p.gravity;
    const stepDt = p.solver.stepSize;
    // 角阻尼「每物理步乘 0.99」⇒ 只在第一个子步施加，后续子步乘 1
    const wDamp = first ? p.airAngularDamping : 1;

    for (const ball of this.balls) {
      if (!ball.active || ball.asleep) continue;

      // 重力（每子步）
      ball.v.x += g.x * dt;
      ball.v.y += g.y * dt;
      ball.v.z += g.z * dt;

      // 空气角阻尼（每物理步一次）
      if (first) ball.w.scale(wDamp);

      /*
       * ---- 滚动阻力（贴地时）----
       *
       * 🔴 2026-11 重写（主人报「母球到后面不容易停下来，微小进动 0.8~1.5 s；
       *    感觉原版更容易停」）。
       *
       * ## 旧实现为什么失效
       *
       * 旧代码在这里对 `v` 与 `w` **按同一比例**缩放：
       * ```ts
       * const speed = ball.v.length();                      // ← 含重力踢进来的 v.y
       * const factor = Math.max(0, 1 - (decel / speed) * dt);
       * ball.v.scale(factor); ball.w.scale(factor);
       * ```
       * 问题在于这一步排在**重力之后**（上面 `ball.v.y += g.y * dt`），
       * 于是 `|v| ≈ 0.318`（只有 y 分量），每步的绝对损耗 `0.19 × 0.0167 = 0.00317`
       * **98% 落在 `v.y` 上**，而 `v.y` 紧接着被台面接触冲量抹掉 ⇒ 水平方向
       * 实际只减掉 `0.19 · v_h/|v| ≈ 0.6·v_h` —— 一条**比例阻尼**（指数尾巴），
       * **永远到不了 0**，只能靠睡眠 EMA 把它判死。实测等效减速：
       * v0=0.05 我们 **0.0336 m/s²** vs 原版 **0.1105**。
       *
       * ## 原版是什么
       *
       * 原版在**接触层**累积滚动摩擦角冲量（`1.pretty.js:6195-6212`）：
       * `rfPower = jn · rollingFriction / armLen`，`rollingFriction = 0.013`（球-布；球-球 0），
       * 然后在 `predVelocities`（`:7436-7442`）里对 `w` 做**逐分量固定量削顶**
       * （削到 0、不反向）。它是**库仑**特征：每步削掉一个常量
       * `rfPower = 0.013·1.5·19·0.0167/0.02625 ≈ 0.2357 rad/s`。
       *
       * ## 这一版做什么（最小止血）
       *
       * 直接把这个角冲量削顶放到这里（`v` **不碰** —— 线速度由接触摩擦经
       * 「滚动约束」耦合回来，这正是原版机制）。与原版的差别只是口径：
       * 原版按 `rfDir` 逐分量削顶，这里沿 `w` 反向整体缩放。
       *
       * ## 实测（与原版活靶逐算例对照，`dt = 0.0167`）
       *
       * | 初始条件 | 原版 | 旧实现 | 本实现 |
       * |---|---|---|---|
       * | 滚动 v0 = 0.1 | 100 步 / 1.670 s | 143 步 | **99 步** |
       * | 滚动 v0 = 0.05 | 80 步 / 1.336 s | 98 步 | **79 步** |
       * | 滚动 v0 = 0.02 | 77 步 | 80 步 | **76 步** |
       * | 纯自旋 w0 = −2.5 | 76 步 | 79 步 | **76 步** |
       *
       * 更关键的是「看起来停了却还在动」的时长：原版 0.25~0.52 s，
       * 旧实现 1.3~1.6 s ⇒ 改后落到原版量级。
       *
       * ⚠️ 另有一条**独立**的实测结论：把这块滚动阻力**整个关掉**之后，
       *    我们与原版的衰减曲线**逐点一致、静止步数完全相同**
       *    （v0=0.1 → 390/390 步、v0=0.05 → 163/163 步，`|v|/|w|` 最大差 3.5e-8）
       *    ⇒ 除滚动阻力外，两条管线等价。所以这一处就是「停不下来」的全部原因。
       */
      // 滚动阻力削顶：**每物理步只做一次**，且按整步量纲算削顶量
      // （原来在子步里按子步 dt 削，削顶量被切成 n 份、又和中间的摩擦求解交替，
      //   实测撞前 w.z 比真靶低 3.5%）。
      if (first && ball.onGround) {
        const wLen = ball.w.length();
        if (wLen > 0) {
          // `0.013` = 原版球-布的 `rollingFriction`（球-球是 0），由原版线上活靶实测确认。
          const chop = (0.013 * ball.mass * Math.abs(g.y) * stepDt) / ball.radius;
          ball.w.scale(Math.max(0, wLen - chop) / wLen);
        }
      }

      ball.updateVProps();
      ball.updateVState();
    }
  }

  /**
   * 第 2 步：位置与朝向积分（并在内部完成第 6 步的休眠判定）。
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
   * 第 3 步：碰撞检测。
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
   * @param emitEvents 是否抛出事件 / 写击球日志（默认 true）。
   *
   *   `World.substep()` 每个子步检测**两次**：位置积分之前一次（`emitEvents = false`）、
   *   位置积分之后一次（`emitEvents = true`）。这样做的原因是**事件必须发生在求解之前**：
   *
   *   - 位置积分后检测到的「球-球接触」此刻还**在接近**（`getCloseSpeed() < 0`），
   *     击球日志的 `firstHits` / `contactEvents` 判据（`closingSpeed > CONTACT_APPROACH_EPS`）
   *     才能成立；
   *   - 若把事件挂在「下一子步开头」的检测上，那时冲量已经施加，两球在分开，
   *     判据会全部落空（实测：满力开球 `cueBallHitAnything === false`、`firstHits` 为空）。
   *
   *   两次检测看到的位置序列是**同一串**（只有 `integratePosition` 会改位置），
   *   所以事件总数与「每子步只检测一次」时完全一致，不存在重复上报。
   */
  detectContacts(emitEvents = true): void {
    const pool = this.contactPool;
    pool.beginStep();

    const balls = this.balls;
    const groups = this.meshBody;
    const cue = this.cueBall;

    // 击球日志：贴着的球一旦分开，「初始相贴」状态即失效（纯记录）
    if (emitEvents) this.shotLogRecorder.checkSeparations(cue);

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

        // 唤醒：只要有一颗在动，另一颗就不能继续睡
        // （沉睡球的 step() 会直接返回，冲量施加了也不会体现到位置上）
        if (a.asleep !== b.asleep) {
          a.wakeUp();
          b.wakeUp();
        }

        if (!emitEvents) continue;

        // 母球碰到球 → 记录结果并抛出事件
        //
        // ⚠️ `nKissed` 统计的是**不同的球数**，不是接触次数：
        //    两球贴上之后接触会连续存在很多步，按接触计数会得到荒谬的数字。
        if (cue && (a === cue || b === cue)) {
          const other = a === cue ? b : a;
          const idx = balls.indexOf(other);

          // 击球日志：每一对球-球接触都交给记录器（它自己按接近速度判「算不算撞上」）。
          // ⚠️ 放在 M2 的 kissedFlags 去重**之外**：日志语义不应受去重影响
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

        this.onTouchPresolve?.(c);
      }
    }

    // 击球日志：结算本次检测里「同时」碰到的球（纯记录）
    if (emitEvents) this.shotLogRecorder.commitStepHits();

    // ---- 2. 球-面 ----
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      if (!ball.active || ball.asleep) continue;

      // 贴地状态每子步重算（滚动摩擦的前提）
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

          if (poly.ground) ball.onGround = true;
          if (!emitEvents) continue;

          if (!poly.ground) {
            this.onCushionHit?.(ball, poly);
            // 击球日志：白球吃到非台面接触 → 之后的推动不算「初始推杆」（纯记录）；
            // M3-2b 起同一次调用还会记一条库边接触事件（供 evaluateJump 的例外 20(c)，
            // 记录器内部按 `ground/tunnel/end` 与法线倾角过滤，见 ShotLog.ts）。
            this.shotLogRecorder.noteCueCushion(cue, ball, poly, this.evolution);
          }

          this.onTouchPresolve?.(c);
        }
      }
    }

    // ---- 3. 按接触集合重建岛 ----
    this.islandManager.buildIslands(pool.active);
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
    /*
     * 🔴 预测期改用 TOI 推进（见 `internalStepToi`）。
     *
     * 只在这里打开：真实出杆的 `internalStep()` 永远走均匀细分那条路，
     * 所以既有的物理基线与逐位对齐的真靶数字**零变化**。
     */
    this.predictToi = true;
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
    this.predictToi = false;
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
      if (
        !contact.isSS &&
        ((other as Partial<PolyBody>).pocket ||
          (other as Partial<PolyBody>).tunnel ||
          (other as Partial<PolyBody>).end)
      ) {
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
