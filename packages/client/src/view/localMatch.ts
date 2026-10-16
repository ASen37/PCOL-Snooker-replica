/**
 * 本地权威对局（M4a 的**单机形态**）。
 *
 * ## 它是什么、为什么现在要有它
 *
 * docs/10 §8.1 定的进程模型是「单机 = 本地跑一个 server 进程」，
 * 但 M4b 之前还没有房间逻辑。为了让 M4a 的验收核心——**「真的能打一杆」**——
 * 现在就能跑通，这里做一层**最小可用的本地权威**：
 *
 * ```
 * 输入（ShotParams）
 *   → sim-core 的 buildStrokeVars()        ← 不自己另造一套（任务书硬要求）
 *   → World.shoot()
 *   → 每帧 World.step(dt)                  ← dt 是渲染帧间隔，累加器在 World 内部
 *   → 把 22 颗球的位置/朝向同步到渲染网格
 *   → 全部球静止 → endShotLog() + evaluateJump() + adjudicateShot() + advanceFrame()
 *   → 执行重摆 / 母球手中球
 * ```
 *
 * ⚠️ **这不是「客户端跑权威物理」**。它与 docs/10 §5.2 的「服务端权威 + 关键帧回放」
 *    并不冲突，只是把「服务端」暂时放在了同一个进程里：
 *    `packages/server` 落地后，`LocalMatch` 会被**原样搬到服务端**，
 *    客户端改吃 `Trace` 关键帧（`GView.applyFrame()` 就是为那一步预留的）。
 *    所以本文件刻意**只依赖 sim-core 的公开接口**，不碰渲染状态。
 *
 * ## 🔴 球的渲染位置与物理位置**同源**（任务书最关键的问题）
 *
 * 核实结果：**同源，且本来就同源**。
 *
 * | 来源 | 代码 | 结果 |
 * |---|---|---|
 * | 渲染球位 | `view/balls.ts` 的 `createBalls()` → `parseBallSet(BALL_SET)`（`@pcol/sim-core`） | `mesh.position = (x, PLAY_AREA.position.y + radius, z)` |
 * | 物理球位 | `sim-core/physics/setup.ts` 的 `createWorld()` → `parseBallSet(BALL_SET)` | `ball.position.set(x, tableY + radius, z)` |
 *
 * 两处用的是**同一份 `BALL_SET`、同一个 `parseBallSet()`、同一个台面高度、
 * 同一个半径**，遍历顺序也一致，所以 `ballMeshes[i]` 与 `world.balls[i]`
 * **下标与坐标一一对应，初值逐位相同**（运行时探针已断言 max |Δ| = 0）。
 *
 * 唯一的隐患是 `view/balls.ts` 把半径**硬编码成 0.02625**，而物理侧读
 * `getParams().ball.radius`（当前也是 0.02625）。一旦调参台改了半径，
 * 渲染与物理就会错位——本已顺手改成读同一个活参数（见 `balls.ts`）。
 *
 * ## 本轮边界（如实声明）
 *
 * | 能力 | 状态 |
 * |---|---|
 * | 出杆（`buildStrokeVars` + `World.shoot`） | ✅ 完整 |
 * | 每帧物理推进（固定步长 + 累加器） | ✅ 完整（累加器在 `World.step` 内部） |
 * | 球位/朝向同步到网格（含落袋隐藏） | ✅ 完整，逐字对应原版 `GView.syncBalls` |
 * | 判罚（`evaluateJump` + `adjudicateShot`） | ✅ 完整 |
 * | 局面推进（`advanceFrame`：比分/续杆/换边/清彩/局终） | ✅ 完整 |
 * | 彩球重摆落点（`RespotOrder.target`） | ✅ 用 `advanceFrame` 给的落点直接摆 |
 * | 母球手中球（`P` 键摆位交互） | ✅ **本轮实现**：纯校验在 `view/placeBall.ts`，交互在 `view/placeBallView.ts`，写回物理在本文件的 `placeCueBall()` |
 * | 自由球提名 / 犯规后选择权（A1–A4） | ❌ 未实现，接口已按 docs/10 §7.1 预留（`DecisionState`） |
 * | 关键帧 `Trace` 产出与回放 | ❌ 未实现（M4b），`GView.applyFrame()` 会抛「未实现」 |
 *
 * ## 🔴 维度 B（回合）的两种模式：**本地热座** vs **固定座位**
 *
 * ### 原版事实（回包核实）
 *
 * 原版单机有两种玩法，**玩家与轮次的对应关系不一样**：
 *
 * ```js
 * // Model.asyncLaunch（@73956）—— 单机只建「自己」这一位玩家（practice）或「自己 + AI」
 * s.push(new GPlayer(p.getLocalUserInfo(), PLAYER_TYPE_USER));
 * const n = te.getSelectedAIInfo();
 * n && s.push(new GPlayer(n, PLAYER_TYPE_AI));
 *
 * // Game.enter（@164118）—— 每个 USER 座位都 reset 同一个本地 FPC
 * case PLAYER_TYPE_USER: this._fpc.reset(this._gView, this._simulator, this._model, s, …), i.push(this._fpc)
 *
 * // 主控制组 `_onModelResponseHandler`（@127996）——「轮到谁」的判据
 * let e = t.getContext("playerIndex") === this._fpc.gPlayerIndex;       // ← isMyTurn 的等价物
 * this._shortcutsBar.allowAim(e).allowPickUp(e && i > 0)
 *
 * // 子控制组切换（@168090）—— 只有「轮到本人 且 inHand === 2」才自动进摆位
 * a === n.gPlayerIndex && 2 === l ? this._activateSubControl("inHand") : this._activateSubControl("gaming")
 * ```
 *
 * - **practice**：`_players` 只有 1 位（USER），`playerIndex` 恒为 0 ⇒ 本地玩家**永远**能打
 *   ——这就是「谁在台上，本地就操控谁」的最简形态；
 * - **single（vs AI）**：`playerIndex` 在 0/1 之间换，`gPlayerIndex === 0` 的那个控制器才被
 *   `activate()`，轮到 AI 时本地玩家**不能**出杆（`allowAim(false)`）。
 *
 * ### 本工程的两档
 *
 * | 模式 | `isMyTurn` | 用途 |
 * |---|---|---|
 * | **本地热座**（`hotseat: true`，**当前单机的默认值**） | **恒为真** | 两个人共用一台机器轮流打：`playerIndex` 变成谁，本地就操控谁（相机/FPC 不变，因为就是同一台机器）。等价于原版 practice 的语义，只是把它推广到「所有座位都是本地人」 |
 * | **固定座位**（`hotseat: false`） | `frame.playerIndex === mySeat` | **M4b 联机必须走这条**：`mySeat` 由服务端下发，只有一个座位是自己的 |
 *
 * ⚠️ 两种模式**必须分开**（任务书要求）：把 `mySeat` 无条件跟着 `playerIndex` 走，
 *    联机时就会「把对手的杆也替人家打了」——那是灾难性的作弊/串号。
 *
 * > 「热座」这个做法在参考插件里也有（`reference/pcol-snooker-enhancements/extension.js`
 * > 的 `syncHotseat()`：把本地 FPC 的 `_gPlayerIndex` 改成当前 `playerIndex`，
 * > 并把 `_playerCtls` 收敛成只剩本地 FPC）。本实现的开关与它同义，
 * > 但写在 `LocalMatch` 这一层（不 patch 内部字段），且**默认只对单机开启**。
 *
 * ## 🔴 母球手中球的 `inHand` 三态（逐字对齐原版，细节见 `view/placeBall.ts` 文件头）
 *
 * | 取值 | 含义 | 本工程的来源 |
 * |---|---|---|
 * | `0` | 不在手中 | `advanceFrame().inHand === false` |
 * | `2` | 在手中 + **仅 D 区** | `advanceFrame().inHand === true`（开球 / 母球落袋；原版 `ctx.inHand = result.requiresInHand ? 2 : 0`） |
 * | `1` | 在手中（台面任意位置） | 放好一次之后自动降档——逐字复刻原版 `_onRespotCueballResponse` 的 `inHand > 1 && (inHand = 1)` |
 */
import {
  adaptBalls,
  adjudicateShot,
  advanceFrame,
  BALL_SET,
  buildStrokeVars,
  CUSHION_BOUNDS,
  CUSHION_Y,
  createFrameState,
  createWorld,
  evaluateJump,
  getParams,
  makeStickCushions,
  parseBallSet,
  PLAY_AREA,
  strokeSpeedWithPower,
  type AdjudicateResult,
  type BallView,
  type CollisionMeshJson,
  type FrameAdvance,
  type FrameState,
  type PredictionCtx,
  type RespotOrder,
  type ShotLogData,
  type ShotParams,
  type StrokeGeomContext,
  type World,
} from '@pcol/sim-core';

/**
 * 渲染侧的「球」需要的最小接口。
 *
 * ⚠️ 刻意用**结构类型**而不是 `BabylonNS.Mesh`：
 * 这样本模块可以在 Node 的单测里用假对象驱动（见 `test/localMatch.test.ts`），
 * 也方便将来把同一套同步逻辑用到关键帧播放器上。
 */
export interface BallActor {
  /** 世界坐标（直接被写 x/y/z） */
  readonly position: { x: number; y: number; z: number };
  /** 朝向四元数（`balls.ts` 建球时显式赋过值，不会是 null） */
  readonly rotationQuaternion: { x: number; y: number; z: number; w: number } | null;
  /** 是否可见（落袋/出界的球会被隐藏） */
  isVisible: boolean;
  /** Babylon 的 `setEnabled`（关掉整个节点的渲染与拾取） */
  setEnabled?(enabled: boolean): void;
}

/** 对局阶段（对应原版 `Te.a` 的 `READY` / `SIMULATING`） */
export const MatchPhase = {
  /** 可以瞄准、出杆 */
  READY: 0,
  /** 球在动，物理占用中 */
  SIMULATING: 1,
} as const;

export type MatchPhaseValue = (typeof MatchPhase)[keyof typeof MatchPhase];

/** 一杆的完整记录（自检探针就是读它） */
export interface ShotRecord {
  /** 第几杆（从 1 开始） */
  readonly seq: number;
  /** 本杆的语义参数 */
  readonly params: ShotParams;
  /** 本杆的杆头速度（m/s，`strokeSpeedWithPower` 的结果） */
  readonly tipSpeed: number;
  /** 母球在击球**前**的位置 */
  readonly cueBefore: { x: number; y: number; z: number };
  /** 物理结果摘要（`World.result` + `ShotLog`） */
  readonly nKissed: number;
  readonly firstKissIndex: number;
  readonly pottedIndices: readonly number[];
  readonly outOfBoundsIndices: readonly number[];
  /** 击球日志的摘要（完整对象见 `rawLog`） */
  readonly log: {
    readonly firstHitsIndices: readonly number[];
    readonly pottedIndices: readonly number[];
    readonly outOfBoundsIndices: readonly number[];
    readonly touchingAtStartIndices: readonly number[];
    readonly pushedTouchingIndices: readonly number[];
    readonly cueBallHitAnything: boolean;
    readonly airborneRows: number;
    readonly contactEvents: number;
  };
  /** 原始击球日志（联机时要换成 `Trace`，见 docs/10 §7.2） */
  readonly rawLog: ShotLogData | null;
  /** 非法跳球判定 */
  readonly jump: { foul: boolean; reason: string; indeterminate: boolean };
  /** 规则裁定 */
  readonly judge: AdjudicateResult;
  /** 局面推进 */
  readonly advance: FrameAdvance;
  /** 本杆执行的重摆指令（中文说明可读） */
  readonly respotNotes: readonly string[];
}

export interface LocalMatchOptions {
  /** 已解析的碰撞网格（`assets/config/tiger-club-sno-rgb.json`） */
  mesh: CollisionMeshJson;
  /** 22 个球的渲染 actor（下标与 `World.balls` 一一对应） */
  actors: readonly BallActor[];
  /** 我的座位（**固定座位模式**下由服务端下发；单机默认 0） */
  mySeat?: number;
  /**
   * **本地热座**开关（默认 `true` = 单机）。
   *
   * `true`：谁轮到现在，本地就操控谁（`isMyTurn` 恒为真）——两个人共用一台机器轮流打。
   * `false`：只有 `playerIndex === mySeat` 时才轮到自己——**M4b 联机必须走这条**。
   * 语义出处与两档的区别见文件头。
   */
  hotseat?: boolean;
  /** 球位数据（默认 `BALL_SET`；测试可换成自定义球位） */
  ballSet?: readonly number[];
  /** 每次「一杆结束」的回调（HUD/日志用） */
  onShotFinished?: (record: ShotRecord) => void;
}

/** 母球手中球等级（与原版 `_gContext.inHand` 的三态一一对应） */
export const InHandLevel = {
  /** 0：不在手中——不可移动 */
  NONE: 0,
  /** 1：在手中——台面任意合法位置 */
  ANYWHERE: 1,
  /** 2：在手中 + 限定区域——开球 / 母球落袋，只能放 D 区 */
  D_AREA: 2,
} as const;

export type InHandLevelValue = (typeof InHandLevel)[keyof typeof InHandLevel];

/**
 * 本地权威对局。
 *
 * ⚠️ 生命周期：`new LocalMatch(...)` 之后物理世界立即就绪（内部调 `createWorld`，
 *    它会 `reset()`）。`update(dt)` 必须在渲染循环里每帧调用。
 */
export class LocalMatch {
  /** 物理世界（**唯一权威**） */
  readonly world: World;

  /**
   * 库边几何（建一次复用；`buildStrokeVars` 的打点限制输入）。
   *
   * 与 `view/stick.ts` 渲染用的是同一份 `CUSHION_BOUNDS` / `CUSHION_Y` ⇒
   * 「画面上的杆」与「物理收到的 strokeVars」同源。
   */
  private readonly _stickCushions = makeStickCushions(CUSHION_BOUNDS, CUSHION_Y);

  private readonly _actors: readonly BallActor[];
  private readonly _mySeat: number;
  private readonly _hotseat: boolean;
  private readonly _onShotFinished: ((record: ShotRecord) => void) | undefined;

  private _phase: MatchPhaseValue = MatchPhase.READY;
  private _frame: FrameState;
  private _seq = 0;
  private _last: ShotRecord | null = null;

  /** 击球**前**的球组快照（判罚要用「击球前那一刻」的球位，见 `adjudicateShot` 的注释） */
  private _ballsBefore: BallView[] = [];

  /** 母球手中球等级（`InHandLevel`；0 = 不在手中，1 = 台面任意，2 = 仅 D 区） */
  private _inHand: InHandLevelValue = InHandLevel.NONE;

  /** 站立/瞄准切换的自动回站计时（原版 `ts._strokToStandUpDelay = .5`） */
  private _autoStandCountdown = -1;
  /** 计时到点后置位，等调用方 `consumeAutoStand()` 取走 */
  private _autoStandPending = false;

  constructor(options: LocalMatchOptions) {
    this.world = createWorld({ mesh: options.mesh, ...(options.ballSet ? { ballSet: options.ballSet } : {}) });
    this._actors = options.actors;
    this._mySeat = options.mySeat ?? 0;
    // 默认「本地热座」= 单机（两个人共用一台机器）；联机由服务端下发座位时传 false
    this._hotseat = options.hotseat ?? true;
    this._onShotFinished = options.onShotFinished;
    this._frame = createFrameState();

    if (this._actors.length !== this.world.balls.length) {
      throw new Error(
        `渲染球数（${this._actors.length}）与物理球数（${this.world.balls.length}）不一致——` +
          '它们必须同源同序（见 localMatch.ts 文件头）。',
      );
    }
    // 开局先同步一次，确保画面上的球位就是物理世界的球位
    this.syncBalls();
  }

  // ------------------------------------------------------------ 查询

  get phase(): MatchPhaseValue {
    return this._phase;
  }

  /**
   * 是否轮到本人。
   *
   * ## 🔴 两种模式（这正是「只能打一杆」那个 bug 的根因所在）
   *
   * | 模式 | 判据 |
   * |---|---|
   * | **本地热座**（`hotseat === true`） | **恒为真**——谁在台上，本地就操控谁 |
   * | **固定座位**（`hotseat === false`） | `frame.playerIndex === mySeat` |
   *
   * 原版 `_onModelResponseHandler` 的等价物是 `playerIndex === fpc.gPlayerIndex`；
   * 单机 practice 里玩家只有一位（`playerIndex` 恒为 0），所以那条判据在单机下
   * **永远成立**——热座模式就是把这个语义推广到「所有座位都在本机」。
   *
   * ⚠️ **绝不能**写成「`mySeat` 无条件跟着 `playerIndex` 走」：M4b 联机时
   *    `mySeat` 是服务端给的固定座位，跟着走就等于替对手出杆。
   */
  get isMyTurn(): boolean {
    return this._hotseat || this._frame.playerIndex === this._mySeat;
  }

  /** 是否处于「本地热座」模式（单机默认） */
  get hotseat(): boolean {
    return this._hotseat;
  }

  /** 固定座位模式下「我」的座位号（热座模式下无意义，HUD 仍可用它标注） */
  get mySeat(): number {
    return this._mySeat;
  }

  /** 当前该谁打（0 / 1） */
  get playerIndex(): number {
    return this._frame.playerIndex;
  }

  /** 当前局面（只读） */
  get frame(): Readonly<FrameState> {
    return this._frame;
  }

  /** 最近一杆的记录 */
  get lastShot(): ShotRecord | null {
    return this._last;
  }

  /** 已完成杆数 */
  get shotCount(): number {
    return this._seq;
  }

  /**
   * 是否需要「自动站起」。
   *
   * 原版 `ts._updateWithTipMotion` 里 `(this._strokToStandUpDelay -= n) < 0 &&
   * (s.launchingController.gotoState0(), ...)`——出杆后 **0.5 s** 自动起身。
   * 本方法返回 true 表示这一帧刚好到点，调用方（gview）据此把 FPC 切回 STAND。
   *
   * ⚠️ 计时**在 `update()` 里递减**（不是在这里），因为 `tick()` 每帧只调一次
   *    `update()`；而到点这件事必须用「越过零」的边沿判定，
   *    否则写得不好就会变成「恰好等于 0 的那一帧才触发」——
     *    浮点递减几乎不可能正好落在 0 上，结果就是**永远不自动起身**（踩过）。
   */
  consumeAutoStand(): boolean {
    if (!this._autoStandPending) return false;
    this._autoStandPending = false;
    return true;
  }

  // ------------------------------------------------------------ 出杆

  /**
   * `buildStrokeVars` 的几何上下文：**除母球外在台面上的球 + 库边**。
   *
   * 🔴 必须喂：原版 `getStrokeVars()` 读的 kissPoint/kissDir 是
   * `_updateKissProps` **校正后**的结果，而预测线与真实出杆吃同一份 strokeVars。
   * 漏传 ⇒ strokeVars 不含让位，预测轨迹与画面上那根受限杆分叉（正是
   * 「母球预测行进轨迹和原版不一样」的根因之一）。
   */
  private _strokeCtx(): StrokeGeomContext {
    const others = this.world.balls
      .filter((b) => b.active && b.number !== 0)
      .map((b) => ({ position: b.position, radius: b.radius }));
    return { others, cushions: this._stickCushions };
  }

  /**
   * 出杆。
   *
   * @returns 是否被接受（正在模拟中、或母球不在台面上时拒绝）
   */
  shoot(params: ShotParams): boolean {
    if (this._phase !== MatchPhase.READY) return false;
    const cue = this.world.cueBall;
    if (!cue || !cue.active) return false;

    // ---- 判罚要用「击球前」的球位，先拍照 ----
    this._ballsBefore = adaptBalls(this.world.balls);

    const cueBefore = { x: cue.position.x, y: cue.position.y, z: cue.position.z };

    // 🔴 构造 strokeVars 一律走 sim-core 的 `buildStrokeVars`，绝不另造一套；
    //    第 4 参把球/库边环境喂进去（与客户端渲染的打点限制同源）
    const vars = buildStrokeVars(cue, params, undefined, this._strokeCtx());
    this.world.shoot(cue, vars);

    this._seq++;
    this._phase = MatchPhase.SIMULATING;
    // 杆已经出去了，母球不再「在手中」（原版 `checkResult` 里 `t.inHand = 0`）
    this._inHand = InHandLevel.NONE;
    // 原版出杆后 0.5 s 自动站起来（见 consumeAutoStand 的说明）
    this._autoStandCountdown = 0.5;
    this._autoStandPending = false;

    // 先记下参数与杆头速度；判罚结果等球停了再补
    this._pendingShot = {
      seq: this._seq,
      params: { ...params },
      tipSpeed: vars[6] ?? 0,
      cueBefore,
    };
    return true;
  }

  /** 出杆后、判罚前的中间态 */
  private _pendingShot: {
    seq: number;
    params: ShotParams;
    tipSpeed: number;
    cueBefore: { x: number; y: number; z: number };
  } | null = null;

  // ------------------------------------------------------------ 每帧推进

  /**
   * 推进一帧。
   *
   * ⚠️ **固定步长与累加器在 `World.step()` 内部**（`solver.stepSize` + `maxSteps`），
   *    这里传的就是渲染帧间隔 `dt`。物理**不与渲染帧率耦合**：
   *    `World.step(0.016)` 跑 1 个子步、`World.step(0.033)` 跑 2 个子步，
   *    结果在浮点意义上一致（`maxSteps` 上限内）。
   *
   * @param dt 帧间隔（秒）
   */
  update(dt: number): void {
    // 出杆后 0.5 s 自动起身（原版 `_strokToStandUpDelay`）
    if (this._autoStandCountdown > 0) {
      this._autoStandCountdown -= dt;
      if (this._autoStandCountdown <= 0) this._autoStandPending = true;
    }

    if (this._phase !== MatchPhase.SIMULATING) return;
    if (this.world.allAsleep) {
      this.finishShot();
      return;
    }

    // ⚠️ 防大跳：切标签页回来时 dt 可能是好几秒，
    //    虽然 World 内部有 maxSteps 兜着，这里再夹一道，避免「一帧追十几秒」
    const clamped = Math.min(Math.max(dt, 0), 0.25);
    this.world.step(clamped);
    this.syncBalls();

    if (this.world.allAsleep) this.finishShot();
  }

  // ------------------------------------------------------------ 一杆结束：判罚 + 推进局面

  /**
   * 球全部静止 → 收杆、判罚、推进局面。
   *
   * 顺序（与 docs/07 §8.2 的插件宿主一致）：
   * ```
   * endShotLog() → evaluateJump() → adjudicateShot() → advanceFrame()
   *   → 执行重摆 / 母球手中球 → 同步球位
   * ```
   */
  private finishShot(): void {
    const pending = this._pendingShot;
    this._phase = MatchPhase.READY;
    if (!pending) return;

    const log = this.world.endShotLog();
    const ballsAfter = adaptBalls(this.world.balls);
    const radius = getParams().ball.radius;

    // ---- 非法跳球（rules/jump.ts）：只有真的腾空过才有轨迹 ----
    const jump = evaluateJump(
      log?.airborneTrace ?? [],
      this._ballsBefore,
      log?.contactEvents ?? [],
      radius,
    );

    // ---- 规则裁定（M3 的公开接口，逐字用它） ----
    const judge = adjudicateShot({
      ballOn: this._frame.ballOn,
      ballsBefore: this._ballsBefore,
      ballsAfter,
      log: log ?? {},
      jumpFoul: jump.foul || jump.indeterminate ? { foul: jump.foul } : false,
    });

    // ---- 局面推进 ----
    const advance = advanceFrame(this._frame, judge, { balls: ballsAfter });
    this._frame = advance.state;

    // ---- 重摆：advanceFrame 已经算好落点，照单执行 ----
    const respotNotes: string[] = [];
    const orders: readonly RespotOrder[] = advance.respots;
    for (const order of orders) {
      const ball = this.world.balls[order.ballIndex];
      if (!ball || !order.target) {
        respotNotes.push(order.note + '（无落点，跳过）');
        continue;
      }
      // 母球不在这里重摆（它走「手中球」那条路）
      if (ball.number === 0) continue;
      this.world.placeBall(ball, order.target.x, order.target.y, order.target.z);
      respotNotes.push(order.note);
    }

    // ---- 母球手中球：进入 `inHand = 2`（仅 D 区），**由玩家自己点台面摆位** ----
    //
    // 原版出处：
    //  - `SnookerRules.checkResult`（@279868）：`t.inHand = 0`，母球不在台面上时改成 `2`；
    //  - 插件宿主的口径（`reference/.../extension.js` @1409）：`ctx.inHand = result.requiresInHand ? 2 : 0`；
    //  - `_onRespotCueballResponse`（@75386）：放好一次之后 `inHand > 1 ⇒ inHand = 1`。
    //
    // ⚠️ 安全网（**保留**）：母球真的落袋时它在物理世界里是 `active = false`，
    //    此时 `cueBallState()` 返回 null —— 瞄准、球杆、出杆全都拿不到锚点。
    //    为了「绝不会卡死在没有母球的局面」，这里先把母球放回 D 区开球点，
    //    但**保留 `inHand = 2`**，玩家可以再用 `P` 把它摆到 D 区里任何地方。
    this._inHand = advance.inHand ? InHandLevel.D_AREA : InHandLevel.NONE;
    if (advance.inHand) {
      const cue = this.world.cueBall;
      const spawn = parseBallSet(BALL_SET)[0];
      if (cue && spawn && !cue.active) {
        this.world.placeBall(cue, spawn.x, PLAY_AREA.position.y + cue.radius, spawn.z);
        respotNotes.push('母球手中球：先自动放回 D 区开球点（按 P 可在 D 区内自由摆位）');
      } else if (cue && spawn) {
        respotNotes.push('母球手中球：按 P 在 D 区内摆放母球');
      }
    }

    this.syncBalls();

    const record: ShotRecord = {
      seq: pending.seq,
      params: pending.params,
      tipSpeed: pending.tipSpeed,
      cueBefore: pending.cueBefore,
      nKissed: this.world.result.nKissed,
      firstKissIndex: this.world.result.firstKissIndex,
      pottedIndices: [...this.world.result.pottedIndices],
      outOfBoundsIndices: [...this.world.result.outOfBoundsIndices],
      log: {
        firstHitsIndices: [...(log?.firstHitsIndices ?? [])],
        pottedIndices: [...(log?.pottedIndices ?? [])],
        outOfBoundsIndices: [...(log?.outOfBoundsIndices ?? [])],
        touchingAtStartIndices: [...(log?.touchingAtStartIndices ?? [])],
        pushedTouchingIndices: [...(log?.pushedTouchingIndices ?? [])],
        cueBallHitAnything: log?.cueBallHitAnything ?? false,
        airborneRows: log?.airborneTrace.length ?? 0,
        contactEvents: log?.contactEvents.length ?? 0,
      },
      rawLog: log,
      jump: { foul: jump.foul, reason: jump.reason, indeterminate: jump.indeterminate },
      judge,
      advance,
      respotNotes,
    };

    this._last = record;
    this._pendingShot = null;
    this._onShotFinished?.(record);

    // 重摆/回位会把球唤醒 → 再推进几步让它们重新睡着，
    // 否则下一帧 `update()` 会以为「还在模拟中」（`allAsleep` 为 false）
    this.settleAfterBookkeeping();
  }

  /**
   * 重摆与母球回位之后让世界重新静止。
   *
   * `World.placeBall()` 会把球 `asleep = false`，此时 `allAsleep` 为 false。
   * 这些球并不真的在动（速度已清零），所以只跑极少的步数让休眠判定收敛。
   */
  private settleAfterBookkeeping(): void {
    if (this.world.allAsleep) return;
    const dt = getParams().solver.stepSize;
    for (let i = 0; i < 8 && !this.world.allAsleep; i++) {
      this.world.step(dt);
    }
    // 兜底：仍没睡着就手动置为静止（只影响渲染，不改位置）
    for (const ball of this.world.balls) {
      if (!ball.asleep) {
        ball.v.set(0, 0, 0);
        ball.w.set(0, 0, 0);
      }
    }
    this.syncBalls();
  }

  // ------------------------------------------------------------ 球位同步

  /**
   * 把物理世界的球位同步到渲染网格。
   *
   * **逐字对应原版 `GView.syncBalls`（`1.chunk.js` @37347）**：
   * ```js
   * syncBalls(t, e) {
   *   const i = this._playArea.position.y, s = this._ballMeshes;
   *   for (let e = 0, a = t.length; e !== a; ++e) {
   *     n = s[e]; r = t[e];
   *     r.active
   *       ? (n.isVisible = !0,
   *          n.position.copyFrom(r.states.position),
   *          n.rotationQuaternion.copyFrom(r.states.orientation),
   *          r.position.y < i ? n.shadow.alpha = 0
   *                            : (n.shadow.alpha = n.shadow.displayAlpha,
   *                               n.shadow.copyPositionXYZ(n.position.x, 0, n.position.z)))
   *       : n.isVisible && (n.isVisible = !1, n.shadow.alpha = 0);
   *   }
   *   this.requireRender()
   * }
   * ```
   * 球阴影那一段本工程由 `view/ballShadows.ts` 的 `update()` 每帧负责
   * （`ballShadows.update()` 已经读 `ball.isVisible` 与球心高度，行为等价）。
   */
  syncBalls(): void {
    const balls = this.world.balls;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      const actor = this._actors[i];
      if (!ball || !actor) continue;

      if (ball.active) {
        actor.isVisible = true;
        actor.setEnabled?.(true);
        actor.position.x = ball.position.x;
        actor.position.y = ball.position.y;
        actor.position.z = ball.position.z;
        if (actor.rotationQuaternion) {
          // ⚠️ 物理侧的 `orientation` 是**轴角（rotation vector）**，
          //    渲染侧要的是四元数 → 这里做一次转换（见 BallBody.orientation 的说明）。
          rotationVectorToQuaternion(ball.orientation, actor.rotationQuaternion);
        }
      } else if (actor.isVisible) {
        actor.isVisible = false;
        actor.setEnabled?.(false);
      }
    }
  }

  /** 物理球位与渲染球位的最大误差（自检用：验证「同源」这件事） */
  maxMeshPhysicsDelta(): number {
    let max = 0;
    for (let i = 0; i < this.world.balls.length; i++) {
      const b = this.world.balls[i];
      const a = this._actors[i];
      if (!b || !a) continue;
      max = Math.max(
        max,
        Math.abs(a.position.x - b.position.x),
        Math.abs(a.position.y - b.position.y),
        Math.abs(a.position.z - b.position.z),
      );
    }
    return max;
  }

  /** 母球当前状态（FPC 瞄准态要用） */
  cueBallState(): { x: number; y: number; z: number; radius: number } | null {
    const cue = this.world.cueBall;
    if (!cue || !cue.active) return null;
    return { x: cue.position.x, y: cue.position.y, z: cue.position.z, radius: cue.radius };
  }

  /**
   * 瞄准预测（**只用于画线，绝不写回球位**——docs/10 §7.4）。
   *
   * 逐字对应原版 `ts._defaultUpdateHandler`：
   * ```js
   * if (s.state === Ni.STATE_AIM && 0 !== s.nPhysicsChanged && this._tipMotion.isReady()) {
   *   s.nPhysicsChanged = 0;
   *   let t = i.predict(s.getStrokeVars(), 1.6);
   *   e.gunsight.syncPrediction(t, this._model.getContext("ballOn"), 1.6)
   * }
   * ```
   * 也就是说：**只在瞄准态、且杆法/方向真的变过时才重算**（一次 70 步）。
   * 调用方（`gview`）负责做这个「变过没有」的判断。
   *
   * ⚠️ 内部会 `save()` / `restore()` 整个物理世界，所以：
   *    1. **不能在 `SIMULATING` 期间调用**（会和真在跑的模拟互相踩）；
   *    2. 调用后 `world.result` 会被清空 —— 所以 `finishShot()` 必须先把结果抄进
   *       `ShotRecord`，别指望之后还能从 `world.result` 读。
   */
  predict(params: ShotParams): PredictionCtx | null {
    if (this._phase !== MatchPhase.READY) return null;
    const cue = this.world.cueBall;
    if (!cue || !cue.active) return null;
    // 与 `shoot()` 同一份几何上下文 ⇒ 预测与出杆的 strokeVars 逐位一致（原版口径）
    const vars = buildStrokeVars(cue, params, undefined, this._strokeCtx());
    return this.world.predict(cue, vars);
  }

  /** 力度 → 杆头速度（HUD 显示用；调的是 sim-core 的同一个公式） */
  tipSpeedFor(power: number): number {
    return strokeSpeedWithPower(power);
  }

  /** 当前目标球掩码（HUD 用） */
  get ballOnMask(): number {
    return this._frame.ballOn;
  }

  /** 母球手中球等级（0 / 1 / 2；语义见文件头与 `view/placeBall.ts`） */
  get inHandLevel(): InHandLevelValue {
    return this._inHand;
  }

  /** 是否处于「母球手中球」（等级 > 0，即可以摆位） */
  get inHand(): boolean {
    return this._inHand > 0;
  }

  /**
   * 直接设置手中球等级（**仅供探针/测试**；正常流程由 `finishShot()` 与 `placeCueBall()` 维护）。
   *
   * 存在的理由：`advanceFrame` 只给布尔（`requiresInHand`），而「台面任意位置」
   * 那一档（等级 1）在正常流程里只在「已经放好一次」之后出现——
   * 端到端验收需要一个能直接造出等级 1 的入口。
   */
  setInHandLevel(level: InHandLevelValue): void {
    this._inHand = level;
  }

  // ------------------------------------------------------------ 手中球摆位

  /**
   * 把母球放到 `(x, z)`（**写回物理世界 + 同步渲染网格**）。
   *
   * ## 校验在哪
   *
   * **合法性判定不在这里**：`view/placeBall.ts` 的 `validatePlacement()` 是纯函数
   * （台面内 / 不重叠 / `inHand===2` 时在 D 区内），由调用方先跑一遍再把结果拿给用户看。
   * 本方法只负责「状态 + 写物理」，并在写之前**再查一次手中球等级**（纵深防御：
   * 状态不符就拒绝，绝不静默接受）。
   *
   * ## 逐字对齐的原版行为
   *
   * ```js
   * // Model._onRespotCueballResponse（@75386）
   * t.respotIndexXYZ(0,e,i,s);            // 摆球（i = spotY = 台面 + 半径）
   * this._gContext.inHand > 1 && (this._gContext.inHand = 1);   // 放完降档
   * ```
   *
   * @returns 是否真的写进去了
   */
  placeCueBall(x: number, z: number): boolean {
    return this.placeBallAtIndex(0, x, z);
  }

  /**
   * 把**任意一颗球**放到 `(x, z)`（摆球编辑器用；母球走 `placeCueBall()`）。
   *
   * ⚠️ 除母球外的球不检查手中球等级（原版没有「摆任意球」这个功能，
   *    这是参考插件 `PCOLPractice` 的自由摆球思路，见
   *    `reference/pcol-snooker-enhancements/extension.js` 的 `placeSelectedBall()`），
   *    但仍然要求这一杆已经结束（`phase === READY`）。
   *
   * @param force 🔴 **调试专用**：跳过母球的「必须在手中」检查。
   *   `Shift+P` 摆球编辑器传 `true`（否则「不在手中时挪母球」会被拒，
   *   主人实测到的「物理层拒绝了这次摆位（状态不符）」就是这个）。
   *   ⚠️ 正常的 `P` 手中球流程**必须**用默认 `false` —— 不然就等于绕过了规则；
   *   ⚠️ `force` 路径**不动 `_inHand`**（调试挪球不该顺手把母球变成「可在任意位置放置」）。
   */
  placeBallAtIndex(index: number, x: number, z: number, force = false): boolean {
    if (this._phase !== MatchPhase.READY) return false;
    const ball = this.world.balls[index];
    if (!ball) return false;
    if (ball.number === 0 && !force && this._inHand <= 0) return false;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;

    this.world.placeBall(ball, x, PLAY_AREA.position.y + ball.radius, z);
    // 放好一次之后把「限定区域」这一层约束降掉（原版 `_onRespotCueballResponse`）
    if (ball.number === 0 && !force && this._inHand > InHandLevel.ANYWHERE) {
      this._inHand = InHandLevel.ANYWHERE;
    }
    this.settleAfterBookkeeping();
    return true;
  }

  /** 台面上球心的高度（= 台面 + 半径；与 `sim-core` 的 `createWorld` 同源） */
  centreY(radius: number): number {
    return PLAY_AREA.position.y + radius;
  }
}

/**
 * 轴角（rotation vector）→ 四元数。
 *
 * `orientation` 的方向是转轴、模长是转角（`BallBody.orientation` 的注释）。
 * 对单位轴 `u`、转角 `θ`：`q = (u·sin(θ/2), cos(θ/2))`
 * ——与 Babylon 的 `Quaternion.RotationAxis(axis, angle)` 逐字一致
 * （Babylon 的四元数就是 `(x, y, z, w)`，且左手系的旋转矩阵由它算出）。
 *
 * ⚠️ 本工程的球是**纯色球面**（AO 走立方体贴图按法线采样），
 *    朝向在视觉上不可见，所以这里不做逐位对齐；将来球上加了 LOGO 再校准。
 */
export function rotationVectorToQuaternion(
  rv: { x: number; y: number; z: number },
  out: { x: number; y: number; z: number; w: number },
): void {
  const angle = Math.sqrt(rv.x * rv.x + rv.y * rv.y + rv.z * rv.z);
  if (angle < 1e-9) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    out.w = 1;
    return;
  }
  const half = angle / 2;
  const s = Math.sin(half) / angle;
  out.x = rv.x * s;
  out.y = rv.y * s;
  out.z = rv.z * s;
  out.w = Math.cos(half);
}
