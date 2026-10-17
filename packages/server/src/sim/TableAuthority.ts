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
  PLAY_AREA,
  TraceEventType,
  TraceRecorder,
  type AdjudicateResult,
  type BallView,
  type CollisionMeshJson,
  type FrameAdvance,
  type FrameState,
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
   * @throws {ServerError} 母球不在台面上（需要先摆球，T7）等前置条件不满足时
   */
  applyShot(params: ShotParams): ShotOutcome {
    const cue = this.world.cueBall;
    if (!cue || !cue.active) {
      throw new ServerError(
        ErrorCode.NOT_IMPLEMENTED,
        '母球不在台面上：手中球摆放（PLACE_BALL）尚未接入，请等待 T7',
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
   * 母球手中球时的兜底摆放。
   *
   * ⚠️ 本期**不做** PLACE_BALL（T7）：玩家不能自己选位置。但**绝不能**让
   *    「母球落袋」变成死局——所以这里先把它放回 D 区开球点，并在 `BALL_IN_HAND`
   *    里如实告诉客户端 `inHand = 2`（将来接上摆放交互时，这条路自动退化成兜底）。
   */
  private prepareCueBallInHand(): string[] {
    const cue = this.world.cueBall;
    if (!cue) return [];
    if (cue.active) return ['母球手中球：本期固定从当前位置出杆（PLACE_BALL 尚未接入）'];

    const spawn = parseBallSet(BALL_SET)[0];
    if (!spawn) return [];
    this.world.placeBall(cue, spawn.x, PLAY_AREA.position.y + cue.radius, spawn.z);
    return ['母球手中球：已自动放回 D 区开球点（PLACE_BALL 尚未接入）'];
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
