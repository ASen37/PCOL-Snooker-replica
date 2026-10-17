import {
  adaptBalls,
  adjudicateShot,
  advanceFrame,
  BALL_SET,
  buildStrokeVars,
  createFrameState,
  createWorld,
  CUSHION_BOUNDS,
  CUSHION_Y,
  evaluateJump,
  getParams,
  makeStickCushions,
  parseBallSet,
  PlaceReject,
  PLAY_AREA,
  TraceEventType,
  TraceRecorder,
  validatePlacement,
  type AdjudicateResult,
  type BallView,
  type CollisionMeshJson,
  type FrameAdvance,
  type FrameState,
  type PlacementVerdict,
  type ShotLogData,
  type ShotParams,
  type StrokeGeomContext,
  type Trace,
  type World,
} from '@pcol/sim-core';
import { ErrorCode, ServerError } from '../errors.js';

/** 一杆的产出（服务端权威的完整事实） */
export interface ShotOutcome {
  /** 第几杆（从 1 开始） */
  shotSeq: number;
  /** 本杆的随机种子（= shotSeq 派生；`docs/10 §5.3`） */
  seed: number;
  /** 出杆方座位号（判罚会换边，所以必须在推进前就记下来） */
  playerIndex: number;
  trace: Trace;
  /** 规则裁定 */
  judge: AdjudicateResult;
  /** 局面推进（新状态、重摆指令、罚分、是否手中球…） */
  advance: FrameAdvance;
  /** 母球是否手中球（`advance.inHand` 的直通） */
  inHand: boolean;
  /** 执行过的重摆（中文说明，进日志） */
  respotNotes: string[];
  /** 物理步进的帧数（= `trace.frames`） */
  frames: number;
  /** 服务端算这一杆花了多久（毫秒；实测 20–50 ms，`docs/16 §3.6`） */
  durationMs: number;
  /** 是否因为帧数上限被强行截断（正常为 false） */
  truncated: boolean;
}

/**
 * 手中球摆位的结果（`PLACE_BALL` 的唯一判定来源）。
 *
 * `verdict` 就是 `@pcol/sim-core` 的 `validatePlacement()` 输出——
 * **和客户端预览用的是同一个函数**，所以两边说得出同一句话。
 */
export interface PlaceCueBallOutcome {
  readonly verdict: PlacementVerdict;
  /** 真正写进物理世界的球心坐标（被拒时为 `null`，表示世界没被改动） */
  readonly position: { x: number; y: number; z: number } | null;
}

export interface TableAuthorityOptions {
  /** 碰撞网格（`assets/config/tiger-club-sno-rgb.json` 解析后的对象） */
  mesh: CollisionMeshJson;
  /** 球位数据（默认 `BALL_SET`；测试可换） */
  ballSet?: readonly number[];
  /** 物理步长（默认取调参参数 `solver.stepSize`） */
  stepSize?: number;
}

/**
 * 服务端权威桌面（T4）。
 *
 * ## 它是什么
 *
 * 「一个房间的一张台子」：`World`（物理）+ `FrameState`（比分/轮次/ballOn）。
 * 逐字照搬 `client/src/view/localMatch.ts` 的那条链，**不另造一套**：
 *
 * ```
 * buildStrokeVars → World.shoot → 每步 World.step + 录关键帧
 *   → endShotLog → evaluateJump → adjudicateShot → advanceFrame
 *   → 执行重摆 / 母球手中球 → 让世界重新静止
 * ```
 *
 * ## ⚠️ 三条铁律
 *
 * 1. **同步执行**：一杆 20–50 ms 会在事件循环里跑完（`docs/16 §6.2` 已评估可接受）。
 *    多房间/观战时要改成 `await setImmediate()` 分片 —— 那时再改这里。
 * 2. **帧数上限**：`while (!allAsleep)` 必须有界，否则一颗「永不静止」的球能把进程钉死
 *    （`TraceRecorder.maxFrames`）。
 * 3. **只依赖 sim-core 公开接口**：这样「单机也改走 server」（T9）时能原样复用。
 */
export class TableAuthority {
  readonly world: World;
  /** 一局的状态（`docs/07 §7.3` 的 `_gContext` 等价物） */
  frame: FrameState;
  /** 已完成杆数（也是下一杆的种子来源） */
  shotSeq = 0;

  private readonly cushions: ReturnType<typeof makeStickCushions>;
  private readonly stepSize: number;

  constructor(options: TableAuthorityOptions) {
    this.world = createWorld({
      mesh: options.mesh,
      ...(options.ballSet ? { ballSet: options.ballSet } : {}),
    });
    this.frame = createFrameState();
    this.cushions = makeStickCushions(CUSHION_BOUNDS, CUSHION_Y);
    this.stepSize = options.stepSize ?? getParams().solver.stepSize;
  }

  /** 当前该谁出杆（0 / 1） */
  get playerIndex(): number {
    return this.frame.playerIndex;
  }

  /** 当前目标球掩码（0 = 本局结束） */
  get ballOn(): number {
    return this.frame.ballOn;
  }

  /** 22 个球的当前球位（GAME_STATE 用） */
  snapshot(): Array<{ number: number; x: number; y: number; z: number; active: boolean }> {
    return this.world.balls.map((b) => ({
      number: b.number,
      x: b.position.x,
      y: b.position.y,
      z: b.position.z,
      active: b.active,
    }));
  }

  /**
   * 跑一杆。
   *
   * @throws {ServerError} 母球不在台面上（手中球兜底摆放都没成功）等前置条件不满足时
   */
  applyShot(params: ShotParams): ShotOutcome {
    const cue = this.world.cueBall;
    if (!cue || !cue.active) {
      /*
       * T7 之后这条路**理论上到不了**：母球手中球时 `prepareCueBallInHand()` 一定会把它
       * 放回台面（至少是 D 区开球点），所以「没有母球」只剩「世界没建好」这一种可能。
       * 留作硬护栏：真到了这里，宁可回一条看得懂的错，也不要跑出一个没有母球的怪物理。
       */
      throw new ServerError(
        ErrorCode.BAD_STATE,
        '母球不在台面上，无法出杆（手中球兜底摆放没有生效）',
      );
    }

    const started = Date.now();
    const ballsBefore = adaptBalls(this.world.balls);
    // 出杆方要在 `advanceFrame` 换边**之前**记下来（判罚会把 playerIndex 推到对手）
    const shooter = this.frame.playerIndex;

    this.shotSeq += 1;
    // 种子来自 shotSeq：可复现、不用 Math.random（docs/10 §5.3）
    const seed = this.shotSeq >>> 0;

    const vars = buildStrokeVars(cue, params, undefined, this.strokeGeom());
    this.world.shoot(cue, vars);

    const recorder = new TraceRecorder({ shotSeq: this.shotSeq, seed });
    // 起始帧：出杆那一瞬间（球还没动），这样播放从「瞄准的姿态」开始
    recorder.recordFrame(this.world.balls);

    const events = new EventTracker(recorder);
    while (!this.world.allAsleep) {
      this.world.step(this.stepSize);
      recorder.recordFrame(this.world.balls);
      events.poll(this.world.shotLog);
      if (recorder.isFull) break;
    }

    const truncated = !this.world.allAsleep;
    if (truncated) {
      // 超时保护：强制停球，避免「永不静止」的局面把房间卡死
      for (const ball of this.world.balls) {
        ball.v.set(0, 0, 0);
        ball.w.set(0, 0, 0);
      }
      console.warn(
        `[pcol] 一杆超过 ${recorder.frameCount} 帧仍未静止，已强制停止（shotSeq=${this.shotSeq}）`,
      );
    }

    const log = this.world.endShotLog();
    recorder.recordEvent(TraceEventType.SLEEP_ALL, []);
    // ⚠️ stateHash 描述的是**关键帧的最后一帧**（客户端播完应当就是这个状态），
    //    不含重摆/母球回位之后的位置——那些由随后的 GAME_STATE 下发。
    const trace = recorder.finish();

    const ballsAfter = adaptBalls(this.world.balls);
    const radius = getParams().ball.radius;

    const jump = evaluateJump(
      log?.airborneTrace ?? [],
      ballsBefore,
      log?.contactEvents ?? [],
      radius,
    );
    const judge = adjudicateShot({
      ballOn: this.frame.ballOn,
      ballsBefore,
      ballsAfter,
      log: log ?? {},
      jumpFoul: jump.foul || jump.indeterminate ? { foul: jump.foul } : false,
    });
    const advance = advanceFrame(this.frame, judge, { balls: ballsAfter });
    this.frame = advance.state;

    const respotNotes = this.applyRespot(advance);
    if (advance.inHand) respotNotes.push(...this.prepareCueBallInHand());
    this.settle();

    return {
      shotSeq: this.shotSeq,
      seed,
      playerIndex: shooter,
      trace,
      judge,
      advance,
      inHand: advance.inHand,
      respotNotes,
      frames: trace.frames,
      durationMs: Date.now() - started,
      truncated,
    };
  }

  /** 与 `LocalMatch._strokeCtx()` 同源：母球之外的球 + 库边 */
  private strokeGeom(): StrokeGeomContext {
    const others = this.world.balls
      .filter((b) => b.active && b.number !== 0)
      .map((b) => ({ position: b.position, radius: b.radius }));
    return { others, cushions: this.cushions };
  }

  /** 照单执行重摆（母球不在这里，它走手中球那条路） */
  private applyRespot(advance: FrameAdvance): string[] {
    const notes: string[] = [];
    for (const order of advance.respots) {
      const ball = this.world.balls[order.ballIndex];
      if (!ball || !order.target) {
        notes.push(`${order.note}（无落点，跳过）`);
        continue;
      }
      if (ball.number === 0) continue;
      this.world.placeBall(ball, order.target.x, order.target.y, order.target.z);
      notes.push(order.note);
    }
    return notes;
  }

  /**
   * 母球手中球时的**兜底摆放**（T7 之后只是「玩家还没摆」的那条路）。
   *
   * ## 它与 `PLACE_BALL` 的关系（T7 定下的口径）
   *
   * ```
   * 一杆打完 → 母球落袋 → advanceFrame 判定 requiresInHand
   *   ① 服务端先把母球放回 D 区开球点（就是本方法）——保证「没有母球的局面」不存在
   *   ② GAME_STATE 如实下发 inHand = 2
   *   ③ 玩家可以随时发 PLACE_BALL，把它挪到 D 区内的任意合法点（由 `placeCueBall()` 校验）
   * ```
   *
   * 三步是**兜底在前、权威在后**：谁都不摆（掉线/超时/不会按键）时对局照样能继续，
   * 摆了就以服务端校验过的那个点为准。所以本方法的文案必须是「**尚未摆放**，
   * 已自动放回 D 区开球点」——不能再说成「固定从当前位置出杆」那种已经过时的降级说法。
   */
  private prepareCueBallInHand(): string[] {
    const cue = this.world.cueBall;
    if (!cue) return [];
    if (cue.active) return ['母球手中球：等待玩家用 PLACE_BALL 自行摆放（未摆放前保持当前位置）'];

    const spawn = parseBallSet(BALL_SET)[0];
    if (!spawn) return [];
    this.world.placeBall(cue, spawn.x, PLAY_AREA.position.y + cue.radius, spawn.z);
    return ['母球手中球：尚未摆放，已自动放回 D 区开球点（可用 PLACE_BALL 在 D 区内自选位置）'];
  }

  /**
   * 把母球放到 `(x, z)`（**服务端权威的 `PLACE_BALL` 落地实现**，T7）。
   *
   * ## 它做与不做的事
   *
   * - **做**：调用 `@pcol/sim-core` 的 `validatePlacement()`（与客户端预览**同一个函数**）
   *   → 通过才 `World.placeBall()` → 让世界重新静止；
   * - **不做**：不判「轮到谁 / 是不是手中球」（那是房间层的职责，见 `Room.handlePlaceBall`），
   *   但**在判据里仍然带着** `inHand`（`requiresInHand ? 2 : 0`）——纵深防御：
   *   万一房间层漏判一次，这里也会给出 `not-in-hand` 而不是默默把球摆到台面上。
   * - **忽略客户端给的 y**：球心高度恒为「台面 + 球半径」，由这里算（协议侧见 `PlaceBallPayload`）。
   *
   * ## 为什么摆完之后**不清掉** `requiresInHand`
   *
   * 原版 `_onRespotCueballResponse`（@75386）是 `inHand > 1 && (inHand = 1)`：
   * 放完一次从「仅 D 区」降成「台面任意位置」，**直到出杆**才归 0。
   * 本工程的两处限制让「降成 1」做不到如实：
   * 1. `FrameState.requiresInHand` 是**布尔**（`rules/state.ts` 不在 T7 的改动范围）；
   * 2. 客户端 `LocalMatch.setTurnInfo()` 把 `inHand > 0` 一律读成「仅 D 区」。
   * 于是降成 1 会造成「服务端按全台接受、客户端预览按 D 区判非法」的分歧。
   * **保持 2 是两边一致的保守解**：玩家可以反复微调位置，但每一步都受 D 区约束。
   * 出杆时 `advanceFrame()` 会重新算 `requiresInHand`，所以这个状态不会粘住。
   */
  placeCueBall(x: number, z: number): PlaceCueBallOutcome {
    const cue = this.world.cueBall;
    if (!cue) {
      return {
        verdict: {
          ok: false,
          code: PlaceReject.NOT_IN_HAND,
          reason: '台面上没有母球（物理世界未初始化）',
          overlapIndex: -1,
        },
        position: null,
      };
    }

    const verdict = validatePlacement({
      x,
      z,
      radius: cue.radius,
      // 手中球等级：本服务端只有 2（仅 D 区）与 0（不在手中）两档，理由见方法注释
      inHand: this.frame.requiresInHand ? 2 : 0,
      balls: this.world.balls.map((b) => ({
        x: b.position.x,
        z: b.position.z,
        radius: b.radius,
        active: b.active,
      })),
      // 母球自己必须排除，否则「放回原处」会被判成与自己重叠
      ignoreIndex: this.world.balls.indexOf(cue),
    });
    if (!verdict.ok) return { verdict, position: null };

    const y = PLAY_AREA.position.y + cue.radius;
    this.world.placeBall(cue, x, y, z);
    // `placeBall()` 会把球唤醒（asleep = false），这里让世界重新安静下来，
    // 否则下一杆的「球还在动」判据会被这颗刚摆好的球带偏（与重摆同一条路）。
    this.settle();

    return { verdict, position: { x, y, z } };
  }

  /**
   * 重摆/回位之后让世界重新静止。
   *
   * `World.placeBall()` 会把球唤醒；这些球并没有真的在动（速度已清零），
   * 所以只需要极少的步数让休眠判定收敛（与 `LocalMatch.settleAfterBookkeeping` 同口径）。
   */
  private settle(): void {
    if (this.world.allAsleep) return;
    for (let i = 0; i < 8 && !this.world.allAsleep; i++) {
      this.world.step(this.stepSize);
    }
    for (const ball of this.world.balls) {
      if (!ball.asleep) {
        ball.v.set(0, 0, 0);
        ball.w.set(0, 0, 0);
      }
    }
  }
}

/**
 * 把 `ShotLog` 的增量变化翻成关键帧事件。
 *
 * ⚠️ 为什么在服务端做：客户端 UI（犯规提示/入袋动画/音效）**不该自己判定**
 *    （`docs/10 §7.2`）。事件一次算好、随关键帧下发，就消掉了「两端判定不一致」整类 bug。
 */
class EventTracker {
  private pottedSeen = 0;
  private outSeen = 0;
  private cushionSeen = 0;
  private kissed = false;

  constructor(private readonly recorder: TraceRecorder) {}

  poll(log: ShotLogData | null): void {
    if (!log) return;

    if (!this.kissed && log.firstHits.length > 0) {
      this.kissed = true;
      this.recorder.recordEvent(TraceEventType.FIRST_KISS, log.firstHits);
    }

    if (log.potted.length > this.pottedSeen) {
      const fresh = log.potted.slice(this.pottedSeen);
      this.pottedSeen = log.potted.length;
      this.recorder.recordEvent(TraceEventType.POTTED, fresh);
    }

    if (log.outOfBounds.length > this.outSeen) {
      const fresh = log.outOfBounds.slice(this.outSeen);
      this.outSeen = log.outOfBounds.length;
      this.recorder.recordEvent(TraceEventType.OFF_TABLE, fresh);
    }

    // 库边事件没有球号（`ShotContactEvent.ballIndex` 对库边是 undefined），只记「发生了」
    let cushions = 0;
    for (const event of log.contactEvents) if (event.kind === 'cushion') cushions += 1;
    if (cushions > this.cushionSeen) {
      this.cushionSeen = cushions;
      this.recorder.recordEvent(TraceEventType.CUSHION, []);
    }
  }
}

/** 「球位前后对比」用的公开类型（测试与日志用） */
export type BallViews = readonly BallView[];
