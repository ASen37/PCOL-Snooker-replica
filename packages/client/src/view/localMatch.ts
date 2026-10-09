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
 * | 母球手中球（`P` 键摆位交互） | ⚠️ **降级**：只把母球自动放回 D 区初始点并在 HUD 标注，不做「点桌面选位置」那条交互 |
 * | 自由球提名 / 犯规后选择权（A1–A4） | ❌ 未实现，接口已按 docs/10 §7.1 预留（`DecisionState`） |
 * | 关键帧 `Trace` 产出与回放 | ❌ 未实现（M4b），`GView.applyFrame()` 会抛「未实现」 |
 */
import {
  adaptBalls,
  adjudicateShot,
  advanceFrame,
  BALL_SET,
  buildStrokeVars,
  createFrameState,
  createWorld,
  evaluateJump,
  getParams,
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
  /** 我的座位（单机恒为 0；联机由服务端下发） */
  mySeat?: number;
  /** 球位数据（默认 `BALL_SET`；测试可换成自定义球位） */
  ballSet?: readonly number[];
  /** 每次「一杆结束」的回调（HUD/日志用） */
  onShotFinished?: (record: ShotRecord) => void;
}

/**
 * 本地权威对局。
 *
 * ⚠️ 生命周期：`new LocalMatch(...)` 之后物理世界立即就绪（内部调 `createWorld`，
 *    它会 `reset()`）。`update(dt)` 必须在渲染循环里每帧调用。
 */
export class LocalMatch {
  /** 物理世界（**唯一权威**） */
  readonly world: World;

  private readonly _actors: readonly BallActor[];
  private readonly _mySeat: number;
  private readonly _onShotFinished: ((record: ShotRecord) => void) | undefined;

  private _phase: MatchPhaseValue = MatchPhase.READY;
  private _frame: FrameState;
  private _seq = 0;
  private _last: ShotRecord | null = null;

  /** 击球**前**的球组快照（判罚要用「击球前那一刻」的球位，见 `adjudicateShot` 的注释） */
  private _ballsBefore: BallView[] = [];

  /** 本杆是否还需要把母球放回手中球位（`advance.inHand`） */
  private _pendingInHand = false;

  /** 站立/瞄准切换的自动回站计时（原版 `ts._strokToStandUpDelay = .5`） */
  private _autoStandCountdown = -1;
  /** 计时到点后置位，等调用方 `consumeAutoStand()` 取走 */
  private _autoStandPending = false;

  constructor(options: LocalMatchOptions) {
    this.world = createWorld({ mesh: options.mesh, ...(options.ballSet ? { ballSet: options.ballSet } : {}) });
    this._actors = options.actors;
    this._mySeat = options.mySeat ?? 0;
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

  /** 是否轮到本人（维度 B 的**本地权威**版本；联机时改由服务端下发） */
  get isMyTurn(): boolean {
    return this._frame.playerIndex === this._mySeat;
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

    // 🔴 构造 strokeVars 一律走 sim-core 的 `buildStrokeVars`，绝不另造一套
    const vars = buildStrokeVars(cue, params);
    this.world.shoot(cue, vars);

    this._seq++;
    this._phase = MatchPhase.SIMULATING;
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

    // ---- 母球手中球（降级实现：自动放回 D 区初始点，见文件头的边界表） ----
    this._pendingInHand = advance.inHand;
    if (advance.inHand) {
      const cue = this.world.cueBall;
      const spawn = parseBallSet(BALL_SET)[0];
      if (cue && spawn) {
        this.world.placeBall(
          cue,
          spawn.x,
          PLAY_AREA.position.y + cue.radius,
          spawn.z,
        );
        respotNotes.push('母球手中球：本轮降级为自动放回 D 区初始点（P 键摆位交互未实现）');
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
    const vars = buildStrokeVars(cue, params);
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

  /** 是否处于「母球手中球」 */
  get inHand(): boolean {
    return this._frame.requiresInHand || this._pendingInHand;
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
