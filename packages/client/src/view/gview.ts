/**
 * 游戏视图主类。
 *
 * 来源：docs/04 §3.3（`Tt` / GView）、docs/05 §6（渲染管线总览）
 *
 * ## ⚠️ CS 架构下最重要的改造（docs/10 §5.4）
 *
 * 原版 `GView` 是**「物理世界 + 渲染视图」的混合体**——
 * 它同时持有 `scene`、`camera`，也持有 `ballMeshes` 与物理同步逻辑。
 *
 * 联机版必须把它改成**纯渲染**：
 *
 * | 原版 | 联机版 |
 * |---|---|
 * | `GView` 持有物理世界 | ❌ 移出——物理只在服务端 |
 * | `syncBalls(bodies)` 从物理同步 | ✅ 改为 `applyFrame(trace, frame)` 从关键帧插值 |
 * | 本地判定回合/犯规 | ❌ 改为订阅服务端事件 |
 * | `gunsight.syncPrediction(...)` | ✅ **保留**——本地预测仅画瞄准线（docs/10 §7.4） |
 *
 * 渲染管线（docs/05 §6）：
 * ```
 * 1. 应用关键帧（插值）→ 更新球体网格
 * 2. 更新光照探针（球谐插值）
 * 3. 更新桌面贴花（planebatch）
 * 4. 更新力度条（powerview）
 * 5. 更新轨迹预测线
 * 6. BabylonJS 渲染
 * ```
 */
import {
  ballNameZh,
  ballOnNumbers,
  CAMERA,
  COLOUR_ALL,
  getParams,
  PLAY_AREA,
  STICK_SPECS,
  stickKiss,
  stickMaxTipOffset,
  type CollisionMeshJson,
  type PredictionCtx,
  type ShotParams,
} from '@pcol/sim-core';
import { COLLISION_MESH_URL, hdrUrl, MAIN_SCENE_URL } from '../assets/manifest.js';
import { BABYLON, createEngine, vec3, type BabylonNS } from '../engine/babylon.js';
import { PcolLightProbeManager } from '../engine/index.js';
import { loadScene, splitSceneUrl } from '../engine/sceneLoader.js';
import {
  aimLineRamp,
  createAimOverlay,
  type AimOverlay,
  type AimSegmentFrame,
} from './aimOverlay.js';
import { createBalls, type BallMeshSet } from './balls.js';
import { createRespotIcons, type RespotIcons } from './respotIcons.js';
import { createFrameLimiter, wallClockDt } from './frameLimiter.js';
import { createBallShadows, type BallShadowSet } from './ballShadows.js';
import {
  FirstPersonController,
  FPC_TUNING,
  FpcState,
  lookAtRotation,
  type CueBallState,
  type FpcPose,
  type FpcStateValue,
} from './fpc.js';
import { latchSpin, type HudState, type LatchedSpin } from './hud.js';
import { createPowerBar, type PowerBarHandle } from './powerBar.js';
import { createIntroFly, introDuration, type IntroFlyHandle, type IntroFlyPose } from './introFly.js';
import { shouldSendAimState, type AimSnapshot } from '../net/aimThrottle.js';
import {
  shouldShowRemoteAim,
  smoothingAlpha,
  stepRemoteAim,
  type RemoteAimPose,
} from './remoteAim.js';
import { InHandLevel, LocalMatch, MatchPhase, type ShotRecord } from './localMatch.js';
import { TracePlayer } from '../net/tracePlayer.js';
import type { GameStatePayload, JudgeResult } from '@pcol/protocol';
import type { Trace, TraceEvent } from '@pcol/sim-core';
import { beautifyScene, type BeautifyReport } from './sceneBeautify.js';
import { applyTableMaterials, type TableMaterialReport } from './tableMaterials.js';
import {
  loadStick,
  slowDownDistance,
  STROKE_ANIM,
  type StickHandle,
  type StickPose,
  type Vec3Like,
} from './stick.js';
import { createTableMarkings } from './tableMarkings.js';

/** 视图加载状态（docs/04 §4.2 的 `Ct` 状态机） */
export const ViewState = {
  ERROR: -1,
  NO_SCENE: 0,
  LOADING: 1,
  READY_TO_BUILD: 2,
  SYNCHRONIZED: 3,
  READY: 4,
} as const;

export type ViewStateValue = (typeof ViewState)[keyof typeof ViewState];

/** 关键帧播放状态（**新增**，docs/10 §6.4 的客户端播放态） */
export const PlaybackState = {
  /** 空闲：等待服务端结果或本地操作 */
  IDLE: 0,
  /** 播放中：正在插值播放关键帧 */
  PLAYING: 1,
} as const;

export type PlaybackStateValue = (typeof PlaybackState)[keyof typeof PlaybackState];

/** 等 `SHOT_RESULT` 的超时（毫秒）。局域网实测 65–130 ms，15 s 只是兜底 */
const SERVER_RESULT_TIMEOUT_MS = 15_000;

/**
 * 相机模式（M4a 新增）。
 *
 * ## 决议：FPC 是**游戏相机**，轨道相机保留为**观察模式**
 *
 * 原版只有一种相机：FPC（「眼睛即相机」，没有角色模型，docs/10 §6.3 的 R6）。
 * M4a 起它是默认相机。但轨道相机**不删**——它对着原版基准截图标定过
 * （台呢 ΔRGB (+0.7,+7.5,+1.7)、木框 (+7.0,+1.6,−4.8)），
 * 而且 `tools/smoke_render.py` / `tools/sample_colors.py` 的取证流程依赖
 * `focusOnBalls()` 那个固定机位。所以：
 *
 * | 模式 | 用途 | 进入方式 |
 * |---|---|---|
 * | `FPC` | 正常游戏（站/蹲、瞄准、出杆） | 默认；按 `V` 从观察模式切回 |
 * | `OBSERVER` | 自由绕看、检查画面、跑自检 | 按 `V`；`focusOnBalls()` 会自动切到它 |
 *
 * `V` 是**本工程新增**的键（原版没有「相机模式」这个概念，因为它只有 FPC）。
 * 这样既有原版的玩法，又不会让既有的渲染取证流程失效。
 */
export const CameraMode = {
  FPC: 'fpc',
  OBSERVER: 'observer',
} as const;

export type CameraModeValue = (typeof CameraMode)[keyof typeof CameraMode];

/**
 * 目标球掩码 → 中文说明（HUD 的 `BALL ON` 那一行）。
 *
 * 用的是 sim-core 的 `ballOnNumbers()` / `ballNameZh()`，**不自己维护一份球名表**。
 * ⚠️ 用中文名而不是 `ballColorName()`（后者是给日志/协议用的英文标识）。
 */
export function describeBallOn(mask: number): string {
  if (mask === 0) return '—（本局结束）';
  const numbers = ballOnNumbers(mask);
  if (numbers.length === 0) return '—';
  if (numbers.length > 1) return `${numbers.map((n) => ballNameZh(n)).join(' / ')}（任选）`;
  return ballNameZh(numbers[0] ?? 0);
}

/**
 * 「这一帧准星到底是用什么画的」的**只读快照**（`view/debugHud.ts` 用）。
 *
 * ⚠️ 存在的理由（**为什么不重算预测**）：`tickAim()` 只在「瞄准参数指纹变了」
 * 时才重跑预测（原版 `nPhysicsChanged`），而指纹是**降精度**的
 * （`aimYaw` 5 位、`aimPitch`/`power` 4 位、塞 3 位）。
 * 所以「当前 `fpc.shotParams()`」与「画在屏幕上的那一次预测」**可能不是同一次**。
 * 调试面板要能逐位复现屏幕上的那一帧，就必须拿到**画线用的那一份**，不能重算。
 *
 * 这里给出的 4 个量全是**读取**：不改任何状态、不改任何渲染行为。
 */
export interface AimDebugSnapshot {
  /** 画当前这一帧准星用的那一次预测（离开瞄准态 / 未就绪时是 `null`） */
  readonly prediction: PredictionCtx | null;
  /** 那一次用的合法性（第 [3] 段配色） */
  readonly targetIsLegal: boolean;
  /** 准星当前**真的在用**的 5 段（`AimOverlay.segments`；不可见时是 `null`） */
  readonly segments: readonly AimSegmentFrame[] | null;
  /** 整条准星的 alpha 乘子（原版 `_onStickRendered` 的 `gunsight.alpha / 0.6`） */
  readonly globalAlpha: number;
}

/**
 * "人"的站位点离母球多远（米）。
 *
 * 杆长 1.47 m，握杆时人站在球后约 1/2 杆长处；这里取 0.66 m —— 与 `fpc` 的站立轨道
 * 量级一致，且只影响 STAND→AIM 的入场过渡（过渡结束后完全用 AIM 位姿）。
 */
/**
 * 对手球杆的退场时长（秒）。
 *
 * 比入场（`FPC_TUNING.stateTweenSeconds` = 1.2 s）短很多：入场是"俯身下去"，
 * 退场只是把杆收起来，拖长了会显得对手还在磨蹭。
 */
const REMOTE_EXIT_SECONDS = 0.6;

const BODY_BACK_OFFSET = 0.55;

/**
 * 与 `fpc.ts` 的 `easeInOut` 同一条曲线（`t*t*(3-2t)`，缓入缓出）
 */
function easeInOutRatio(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

export interface GViewOptions {
  canvas: HTMLCanvasElement;
}
export interface LaunchOptions {
  /** 进度回调（0..1），用于页面上的加载提示 */
  onProgress?: (ratio: number) => void;
  /**
   * 每帧回调（M4a 新增）：把 HUD 需要的状态推给页面层。
   *
   * `GView` 自己**不碰 DOM**（HUD 在 `view/hud.ts`，由 `main.ts` 装好），
   * 这样这个类仍然只有「场景 + 相机 + 网格」三件事。
   */
  onFrame?: (state: HudState) => void;
}

/**
 * 游戏视图。
 *
 * ## 分步推进（每步都能用 `tools/smoke_render.py` 自检）
 *
 * | 步骤 | 内容 | 状态 |
 * |---|---|---|
 * | M1-1 | 球桌场景 + 自由视角 | ✅ |
 * | **M1-2a** | **22 个球 + 球杆** | ✅ |
 * | M1-2b | `Pcol*` 材质（台呢/木框/球） | ✅ 台呢 `PcolCarpetMaterial`、木框 PBR+HDR 环境反射已落地 |
 * | **M1-2c** | **光照探针（30 探针球谐插值）** | ✅ 管理器 + 球/杆接线 |
 * | **M1-2d** | **非标准 HDR 解码 + IBL** | ✅ 球与球杆用原版 `PcolDyIBLMaterial` |
 * | **M1-2e** | **球在台呢上的假阴影（blob shadow）** | ✅ 22 块 `ball-shadow-*`，见 `view/ballShadows.ts` |
 */
export class GView {
  private state: ViewStateValue = ViewState.NO_SCENE;
  private playback: PlaybackStateValue = PlaybackState.IDLE;

  readonly canvas: HTMLCanvasElement;

  private engine: BabylonNS.Engine | null = null;
  private scene: BabylonNS.Scene | null = null;
  private camera: BabylonNS.ArcRotateCamera | null = null;

  /** 22 个球的网格（下标与物理世界的 `World.balls` 一一对应） */
  private balls: BallMeshSet | null = null;
  /**
   * 22 块球阴影（假接触阴影，`view/ballShadows.ts`）。
   *
   * ⚠️ 生命周期与球绑定：`dispose()` 里**紧跟球之前**释放
   * （原版 `_disposeBallMesh` 就是「先 dispose 阴影，再 dispose 球」）。
   */
  private ballShadows: BallShadowSet | null = null;
  private stick: StickHandle | null = null;
  private tableFill: BabylonNS.HemisphericLight | null = null;

  // ------------------------------------------------------------ M4a 新增

  /** 第一人称相机（原版唯一的相机；「眼睛即相机」） */
  private fpcCamera: BabylonNS.TargetCamera | null = null;
  /** 第一人称控制器（纯逻辑，见 `view/fpc.ts`） */
  private fpc: FirstPersonController | null = null;
  /** 本地权威对局（物理 + 判罚 + 球位同步） */
  private match: LocalMatch | null = null;
  /** 瞄准辅助线（**简化版**，见 `view/aimOverlay.ts` 文件头） */
  private aimOverlay: AimOverlay | null = null;
  /** 手中球指示（原版 respotIcon0；见 view/respotIcons.ts） */
  private respotIcons: RespotIcons | null = null;
  /**
   * 「轮到你 + 手中球等级 2」时自动进摆位态的回调（`main.ts` 接到 `placeHandle.toggleInHand`）。
   *
   * 为什么不直接调 `placeBallView`：`GView` 不认识那个控制器（它由 `main.ts` 装配），
   * 反转依赖比让视图层互相 import 干净。
   */
  private onAutoPlaceInHand: (() => void) | null = null;

  /** 强制退出手中球摆位的回调（见 `setCancelPlaceInHand`） */
  private onCancelPlaceInHand: (() => void) | null = null;

  /**
   * 上一次「已经提示过手中球」的等级（`0` = 没有手中球）。
   *
   * 🔴 2026-11（主人报「母球落袋 / 开局首杆 都没有手中球提示」）：
   * 提示与自动摆位原来只写在联机的 `applyGameStateNow()` 里（收到 `GAME_STATE` 时调一次），
   * **单机（热座）路径根本没有调用者** —— `LocalMatch` 自己维护 `_inHand`，却没人把它说给玩家。
   * 这里用一个上升沿标记把它接到单机，行为与联机路径一致。
   */
  private promptedInHandLevel = 0;

  /** 注册「自动进入手中球摆位」的回调（原版 @5430 的 `_activateSubControl("inHand")`） */
  setAutoPlaceInHand(handler: (() => void) | null): void {
    this.onAutoPlaceInHand = handler;
  }

  /**
   * 注册「强制退出手中球摆位」的回调（`main.ts` 接到 `placeHandle.toggleInHand`）。
   *
   * 🔴 2026-11：`GAME_STATE.inHand` 是单个数字，非当前击球方也可能读到 2；
   * 若它因此进了摆位态，必须能被动关掉 —— 见 `enforceTurnGate()`。
   */
  setCancelPlaceInHand(handler: (() => void) | null): void {
    this.onCancelPlaceInHand = handler;
  }

  /**
   * **单机**把「手中球」说给玩家（联机走 `applyGameStateNow()`，两条路径行为一致）。
   *
   * 触发条件 = 「轮到我」且 `inHand === 2`（仅 D 区）的一次**上升沿**：
   * - 提示：`手中球：在「D」区内点击台面放置母球（ESC 取消）`；
   * - 自动进入摆位态（原版 `_activateSubControl('inHand')`），玩家不用先知道按 `P`。
   *
   * 摆好一次后 `LocalMatch` 会把等级降成 `1`（可再摆），那时不再自动进 —— 与原版一致。
   */
  private syncInHandPrompt(): void {
    /*
     * 菜单/暂停期间不提示手中球（否则还没进对局台面上就冒出摆位标记与提示）。
     * 这里直接返回并把"已提示等级"归零，进对局后能正常再触发一次。
     */
    if (!this.gameInputEnabled) {
      this.promptedInHandLevel = 0;
      return;
    }
    const match = this.match;
    const level = match?.inHandLevel ?? 0;
    if (level === this.promptedInHandLevel) return;
    const risingTo2 = level === 2 && match?.isMyTurn === true;
    this.promptedInHandLevel = level;
    if (!risingTo2) return;
    this.setMessage('手中球：在「D」区内点击台面放置母球（ESC 取消）', 'info');
    this.onAutoPlaceInHand?.();
  }
  /**
   * 设置面板 → 帧率上限（`0` = 不限）。运行时立即生效。
   *
   * 顺便把「跳帧率」记进诊断快照（见 `renderInfo()` 的说明）：
   * 上限设得比显示器低很多时，跳过的帧会占大头，这是**预期**行为。
   */
  setFpsCap(cap: number): void {
    this.frameLimiter.setCap(cap);
  }

  /** 当前帧率上限（`0` = 不限；探针与面板用） */
  get fpsCap(): number {
    return this.frameLimiter.cap;
  }

  /** 因为限帧而跳过的帧数（诊断用） */
  get skippedFrames(): number {
    return this.frameLimiter.skipped;
  }

  /**
   * 设置面板 → 渲染倍率（**每边像素倍数**；`0` = 跟随屏幕 dpr）。
   *
   * 换算成 Babylon 的 `hardwareScalingLevel`（它的语义是**越小分辨率越高**）：
   * ```
   * 跟随屏幕 ⇒ 1 / min(dpr, 2)      // 与构造时 `adaptToDeviceRatio` 完全一致
   * 指定倍数 ⇒ 1 / 倍数
   * ```
   * 真正的写入在渲染循环里每次纠偏（见 `applyRenderScale`）。
   */
  setRenderScale(scale: number): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const perAxis = Number.isFinite(scale) && scale > 0 ? scale : Math.min(dpr, 2);
    this.renderScaleLevel = 1 / Math.max(0.1, perAxis);
    this.applyRenderScale();
  }

  /** 当前目标渲染倍率（每边像素倍数；探针用） */
  get renderScale(): number {
    return Number.isFinite(this.renderScaleLevel) ? 1 / this.renderScaleLevel : 1;
  }

  /** 把目标缩放级别写进引擎（变了才写；`NaN` = 不干预，保持 Babylon 自己算的） */
  private applyRenderScale(): void {
    const engine = this.engine;
    if (!engine || !Number.isFinite(this.renderScaleLevel)) return;
    const current = engine.getHardwareScalingLevel();
    if (Math.abs(current - this.renderScaleLevel) < 1e-6) return;
    engine.setHardwareScalingLevel(this.renderScaleLevel);
  }

  /**
   * 渲染环境（**诊断「为什么他那台机器卡」用**）：GPU 名称、WebGL 版本、
   * 硬件缩放级别与实际渲染分辨率。
   *
   * 为什么不放 `main.ts` 自己问：引擎是 `GView` 私有的，而 `getGlInfo()` 必须由
   * **创建上下文的那个 engine** 回答（另开一个 WebGL 上下文去查 GPU 名称既浪费
   * 又可能影响性能）。
   *
   * 上下文丢失（`webglcontextlost`）时返回 `null`，不让面板跟着崩。
   */
  renderInfo(): {
    vendor: string;
    renderer: string;
    version: string;
    hardwareScaling: number;
    renderWidth: number;
    renderHeight: number;
  } | null {
    const engine = this.engine;
    if (!engine) return null;
    try {
      const info = engine.getGlInfo();
      return {
        vendor: info.vendor,
        renderer: info.renderer,
        version: info.version,
        hardwareScaling: engine.getHardwareScalingLevel(),
        renderWidth: engine.getRenderWidth(),
        renderHeight: engine.getRenderHeight(),
      };
    } catch {
      return null;
    }
  }
  /** 当前相机模式 */
  private camMode: CameraModeValue = CameraMode.FPC;

  /** 每帧回调（HUD） */
  private onFrame: ((state: HudState) => void) | undefined;

  /** 上一帧是否在瞄准态（用于在「切进瞄准」的那一刻复位出杆动画） */
  private wasAiming = false;

  // ------------------------------------------------------------ 联机（服务端权威）

  /** 关键帧播放器（只在联机模式用；单机时永远空闲） */
  private readonly player = new TracePlayer();

  /**
   * 帧率上限（`0` = 不限）。见 `view/frameLimiter.ts` 与设置面板的「帧率上限」。
   *
   * 为什么放在 `GView`：渲染循环在这里（`engine.runRenderLoop`），
   * 限帧必须在**渲染之前**做决定，否则这一帧的 GPU 成本已经付出去了。
   */
  private readonly frameLimiter = createFrameLimiter(0);

  /**
   * 目标「硬件缩放级别」（Babylon 的语义：**越小 = 分辨率越高**；`NaN` = 不干预）。
   *
   * 设置面板的「渲染倍率」会被换算成这个值（`1 / 每边倍数`）。
   * 为什么每帧纠偏一次：用户可能在两块屏之间拖窗口导致 dpr 变化，
   * 而 Babylon 的 `resize()` 只按**当前**的 `_hardwareScalingLevel` 除，
   * 不会替我们重新算 `1/dpr`。一次 `get` + 一次比较的成本可以忽略。
   */
  private renderScaleLevel = Number.NaN;

  /** 上一个**真正渲染**的帧的墙钟时刻（毫秒；`0` = 还没跑过）。用来自己算 dt，见渲染循环 */
  private lastRenderMs = 0;
  /**
   * 上一次看到的「轮到谁」（`match.playerIndex`）。`-1` = 还没记录。
   *
   * 用途：回合**变化**的那一刻复位一次性瞄准输入（仰角 / 力度），对齐原版 `activate()`。
   * 见 `FirstPersonController.resetAimInputs()` 的注释。
   */
  private lastTurnIndex = -1;
  /** 播放期间到达的 `GAME_STATE`：**等播完再应用**（否则球会先跳一下） */
  private pendingGameState: GameStatePayload | null = null;
  /** 本杆的判罚（播完才提示，避免与画面对不上） */
  private shotJudge: JudgeResult | null = null;
  /** 联机：把 `SHOT` 发出去的回调（`main.ts` 接到 `NetClient`） */
  private shotSubmitter: ((params: ShotParams) => void) | null = null;
  /** 已提交、正在等服务端结果（期间不许重复出杆） */
  private awaitingServer = false;
  /** 提交时刻（毫秒）；用于「服务端一直不回」的超时兜底 */
  private awaitingSince = 0;
  /** 是否为联机模式（服务端权威） */
  private online = false;

  /**
   * 上一次画瞄准线用的「瞄准参数指纹」。
   *
   * 逐字对应原版的 `s.nPhysicsChanged !== 0`：**只在杆法/方向/力度/仰角真的变过
   * 才重跑 70 步预测**，否则每帧白烧一次 CPU。
   */
  private lastAimKey = '';

  /**
   * 上一次画准星用的预测与合法性（**只读留档**，供 `view/debugHud.ts` 逐位复现）。
   *
   * ⚠️ 必须存「画线用的那一份」而不是让调试面板重算：`lastAimKey` 是**降精度**指纹
   * （见 `AimDebugSnapshot` 的说明），参数微变时屏幕上是旧预测、重算却得到新的
   * ⇒ 面板会**报出一个屏幕上并不存在的帧**。存这一份的成本是每帧一次赋值。
   */
  private lastPrediction: PredictionCtx | null = null;
  private lastAimLegal = true;

  /**
   * 光照探针管理器（球与球杆的 IBL 光源，**必须先于这些材质创建**）。
   *
   * 原版 `createLightProbeManager(scene)`（`1.chunk.js` ≈9241）：
   * `new PcolLightProbeManager(scene, manifest["ball-ref-g8.rad"],
   * [manifest["com-irrd0"], manifest["com-irrd1"]])`——
   * 配置对象用管理器的默认值 `TCS_GRID`，不传。
   */
  private lightProbes: PcolLightProbeManager | null = null;

  /** 场景美化 pass 的结果（自检/调试用） */
  private beautify: BeautifyReport | null = null;
  /** 台面/木框过渡材质的结果 */
  private tableMaterials: TableMaterialReport | null = null;

  /** 绑定一次，便于 `dispose()` 摘掉 */
  private readonly onResize = (): void => {
    this.engine?.resize();
  };

  constructor(options: GViewOptions) {
    this.canvas = options.canvas;
  }

  get viewState(): ViewStateValue {
    return this.state;
  }

  get playbackState(): PlaybackStateValue {
    return this.playback;
  }

  /** 场景里的网格名（调试/自检用） */
  get meshNames(): string[] {
    return this.scene?.meshes.map((m) => m.name) ?? [];
  }

  /** 22 个球的网格（下标与物理世界一致；供 M4a 的关键帧播放更新位置） */
  get ballMeshes(): BabylonNS.Mesh[] {
    return this.balls?.meshes ?? [];
  }

  /**
   * 22 块球阴影的网格（下标与 `ballMeshes` 一一对应）。
   *
   * **调试/自检用**：`tools/.smoke-out/_shadow_probe.py` 靠它读每块阴影的
   * 世界坐标与 `visibility`，验证「阴影真的贴在球正下方、球进袋后 alpha=0」——
   * 光看截图分不清「阴影没错位」还是「阴影碰巧在球下面」。
   */
  get ballShadowMeshes(): BabylonNS.Mesh[] {
    return this.ballShadows?.meshes ?? [];
  }

  /** 球杆句柄 */
  get stickHandle(): StickHandle | null {
    return this.stick;
  }

  /**
   * Babylon 场景（**摆位交互层用**）。
   *
   * `view/placeBallView.ts` 要用它做两件原版 `GView` 本来就有的事：
   * 1. `scene.createPickingRayToRef(...)`（原版 `GView.mouseCameraRay()`）；
   * 2. `scene.activeCamera`（拾取射线要用的相机）。
   *
   * ⚠️ 刻意只加这一个 getter：`GView` 自己**不认识摆位**（那套逻辑与新模块在
   *    `view/placeBall*.ts`），这样 `gview.ts` 的改动面保持最小。
   */
  get babylonScene(): BabylonNS.Scene | null {
    return this.scene;
  }

  /**
   * 当前生效的相机（**自检/探针用**）。
   *
   * FPC 模式下是 `fpc-camera`（`TargetCamera`），观察模式下是 `orbit-camera`。
   * 出杆后「相机不跟母球」的取证就靠读它的 `position` 与 `getTarget()`。
   */
  get activeCamera(): BabylonNS.Camera | null {
    return this.scene?.activeCamera ?? null;
  }

  /** 球杆出杆动画是否在播（自检探针用） */
  get stickStroking(): boolean {
    return this.stick?.stroking ?? false;
  }

  /** 出杆动画的 `leadingSpace`（自检探针用；静止时是 −0.015） */
  get stickLeadingSpace(): number {
    return this.stick?.leadingSpace ?? STROKE_ANIM.restLead;
  }

  /** 是否已经按了出杆、但物理还没发杆（出杆动画期间，自检探针用） */
  get shotPending(): boolean {
    return this.pendingShot !== null;
  }

  /** 台面/木框过渡材质的结果 */
  get tableMaterialReport(): TableMaterialReport | null {
    return this.tableMaterials;
  }

  /** 场景美化 pass 的结果 */
  get beautifyReport(): BeautifyReport | null {
    return this.beautify;
  }

  /**
   * 光照探针管理器（**调试/自检用**）。
   *
   * `isReady()` 为 false 时球与球杆的材质都不就绪 → 它们**整个不渲染**。
   * 所以「球消失了」的第一件事就是看这里（其次看控制台的
   * `[pcol] PcolHdrCubeTexture 加载失败：…`）。
   */
  get lightProbeManager(): PcolLightProbeManager | null {
    return this.lightProbes;
  }

  /**
   * 启动流程（docs/04 §2 第 4 步）。
   *
   * ⚠️ 与原版的差异：联机版**不**在本地建物理世界，只加载场景、球与球杆。
   *
   * 步骤：
   * 1. 创建 Engine（canvas）
   * 2. 加载主场景（`MAIN_SCENE_URL`）
   * 3. **自建相机**——实测场景文件里 0 个相机，原版也是运行时代码建的（docs/05 §4）
   * 4. 场景美化（`beautifyScene`）
   * 5. 台面 / 木框材质
   * 6. **光照探针管理器**（`PcolLightProbeManager`）——必须早于球/杆材质
   * 7. 程序化生成 22 个球（`view/balls.ts`）
   * 8. 加载球杆模型（`view/stick.ts`）
   * 9. 状态 → READY
   */
  async launch(options: LaunchOptions = {}): Promise<void> {
    this.state = ViewState.LOADING;

    try {
      // ---- 1. 引擎 ----
      this.engine = createEngine(this.canvas);
      options.onProgress?.(0.1);

      // ---- 2. 场景 ----
      this.scene = await loadScene(this.engine, splitSceneUrl(MAIN_SCENE_URL), {
        onProgress: (r) => options.onProgress?.(0.1 + r * 0.6),
      });

      // 场景自带的灯光是 Blender 导出的普通光源（`GameLight` 是一盏宽角聚光灯）。
      // ⚠️ 它稍后会被 `applyTableMaterials` **改成只照台面的专用灯**——
      //    这是原版的做法，房间本身靠烘焙贴图自发光呈现。
      if (this.scene.lights.length === 0) {
        const hemi = new BABYLON.HemisphericLight('pcol-fallback', vec3(0, 1, 0), this.scene);
        hemi.intensity = 0.8;
      }

      // ---- 3. 相机（场景里没有，必须自建）----
      this.camera = this.createOrbitCamera(this.scene);
      options.onProgress?.(0.7);

      // ---- 4. 场景美化（关闭烘焙材质的运行时光照、地面 lightmap、袋口）----
      this.beautify = beautifyScene(this.scene);

      // ---- 5. 台面与木框的材质 + GameLight 改造成专用台面灯 ----
      //     原版是运行时挂 PcolCarpetMaterial / PcolDyIBLMaterial，
      //     过渡实现用的是**同一批原版数值**，见 tableMaterials.ts
      // 默认走原版着色器；?carpet=interim 切到过渡材质做对比
      const usePcolCarpet = new URLSearchParams(location.search).get('carpet') !== 'interim';
      const skipTextures = (new URLSearchParams(location.search).get('skip') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      this.tableMaterials = applyTableMaterials(this.scene, {
        usePcolCarpetMaterial: usePcolCarpet,
        skipTextures,
        // `?overlay=1` 打开「原版做法」的 carpet-overlay 对照（⚠️ 极淡，见 tableMaterials.ts）
        forceOverlayTexture: new URLSearchParams(location.search).get('overlay') === '1',
      });
      // 台呢上的开球线 / D 形区（原版烘在 carpet-overlay 贴图里，本工程用静态几何复刻；
      // 这块网格随场景 dispose，不需要单独持有引用 —— 见 view/tableMarkings.ts 文件头）
      createTableMarkings(this.scene);

      // ---- 6. 光照探针管理器（球与球杆的 IBL 光源）----
      //
      // 🔴 **必须在建球 / 建球杆材质之前**：两种材质在构造函数里就持有管理器引用，
      //    之后靠它在 `isReadyForSubMesh` 里轮询贴图加载进度。
      //
      // 参数逐字对应原版 `createLightProbeManager`（`1.chunk.js` ≈9241）：
      // radiance = `ball-ref-g8.rad`，irradiance = `[com-irrd0, com-irrd1]`（两层各一个文件）；
      // 配置对象不传——管理器默认就是 `lightProbes.TCS_GRID`。
      //
      // ⚠️ 30 张探针立方体贴图 + 1 张 radiance 是**异步 + 惰性重试**加载的
      //    （`PcolHdrCubeTexture.isReady()` 每次调用都会重试），
      //    就绪之前球/杆材质的 `isReady()` 一直是 false → **不渲染**（不是变黑）。
      //    若控制台出现 `[pcol] PcolHdrCubeTexture 加载失败：…`，球杆会是「消失」而不是「变暗」。
      this.lightProbes = new PcolLightProbeManager(this.scene, hdrUrl('ball-ref-g8.rad'), [
        hdrUrl('com-irrd0'),
        hdrUrl('com-irrd1'),
      ]);

      // ---- 7. 22 个球（位置数据与物理内核共用同一份 BALL_SET）----
      this.balls = createBalls(this.scene, { lightProbeManager: this.lightProbes });

      // ---- 7b. 22 块球阴影（原版 `_smartCreateBallMesh` 里与球一起建）----
      //
      // 逐字依据（`1.chunk.js` ≈41737）：
      //   `let e = it.createPlane("shadow", !1, 2.6 * o.radius, 2.6 * o.radius, 0, 0, 0);
      //    t.customizeShadow(e); this._tableView.addChildb(e, !1); o.shadow = e`
      // 本工程用 standard 材质等价复刻同一混合结果，理由与误差见 `ballShadows.ts` 文件头。
      //
      // ⚠️ 必须在球之后（要拿球的初始 x/z 摆第一帧位置）。
      this.ballShadows = createBallShadows(this.scene, { ballMeshes: this.balls.meshes });

      // ---- 8. 球杆 ----
      this.stick = await loadStick(this.scene, { lightProbeManager: this.lightProbes });
      this.aimStickAtOpeningPose();

      // 注：M1-2d 之前这里挂过一盏 `addDynamicFillLight` 半球补光（球/杆当时用
      // StandardMaterial，只吃场景灯光）。现在两者都换成 `PcolDyIBLMaterial`——
      // 那个材质**不吃任何场景光源**（defines 里没有 LIGHT 系列、着色器也不引用
      // `vLightData*`），所以补光已经是空转，已移除；球/杆的光照全部来自 IBL 探针。
      options.onProgress?.(0.85);

      // ---- 9. M4a：第一人称相机 + 本地权威对局 + 瞄准线 ----
      if (options.onFrame) this.onFrame = options.onFrame;
      await this.setupGameplay();
      options.onProgress?.(0.95);

      // ---- 10. 渲染循环 ----
      this.engine.runRenderLoop(() => {
        /*
         * ---- 帧率上限（设置面板里可改）----
         *
         * 跳过时**整帧都不做**（tick + render 都省），因为代价本来就在渲染这一侧；
         * 动力学按 `dt` 归一，所以降到 60/120 不会改变物理结果，只是时刻采样更粗。
         */
        const nowMs = performance.now();
        if (!this.frameLimiter.shouldRender(nowMs)) return;
        this.applyRenderScale();
        /*
         * 🔴 dt **必须自己按墙钟算**，不能用 `engine.getDeltaTime()`。
         *
         * Babylon 的 `_renderLoop` 每个 rAF 都会 `beginFrame()/endFrame()`，
         * 所以 `getDeltaTime()` 是「上一个 rAF → 这一个」的间隔；我们一旦跳帧，
         * 它仍然是 16.7 ms，而真实过去的是 66.7 ms（cap=15）⇒ **游戏慢放 4 倍**。
         * 2026-11 实测：cap=15 时俯身 72 帧本该 1198 ms，实际 **4684 ms**。
         *
         * 自己算就没这个问题：跳过的是「整帧」（逻辑 + 渲染），
         * 下一个真正跑的帧拿到的是**跨越若干 rAF 的总时长**。
         * `0.1 s` 上限只为挡住「切标签页回来」那种巨大跳变（与既有防大跳同口径）。
         */
        const dt = wallClockDt(this.lastRenderMs, nowMs);
        this.lastRenderMs = nowMs;
        // ⚠️ 顺序有讲究（对照原版 `ts._defaultUpdateHandler`）：
        //   物理推进 → 球位同步 → 相机 → 瞄准线 → 阴影 → 渲染
        this.tick(dt);

        // 阴影每帧跟随球（球的位置由物理更新，任何时刻都可能变），
        // 对应原版渲染循环里的 `syncBalls` 那一段（`1.chunk.js` ≈37628）：
        //   `r.position.y < i ? n.shadow.alpha = 0
        //                     : (n.shadow.alpha = n.shadow.displayAlpha,
        //                        n.shadow.copyPositionXYZ(n.position.x, 0, n.position.z))`
        this.ballShadows?.update();
        this.scene?.render();
      });
      window.addEventListener('resize', this.onResize);

      // ---- 11. 全局键盘：V 切相机模式（本工程新增，理由见 CameraMode）----
      window.addEventListener('keydown', this.onGlobalKeyDown);

      this.state = ViewState.READY;
      options.onProgress?.(1);
    } catch (err) {
      this.state = ViewState.ERROR;
      this.dispose();
      throw err;
    }
  }

  /** 全局键（本工程新增的键都在这里，避免与 `fpcInput.ts` 的原版键表混在一起） */
  private readonly onGlobalKeyDown = (ev: KeyboardEvent): void => {
    // V = 在第一人称与观察相机之间切换
    if (ev.keyCode === 86 && !ev.altKey && !ev.metaKey) {
      ev.preventDefault();
      this.setCameraMode(this.camMode === CameraMode.FPC ? CameraMode.OBSERVER : CameraMode.FPC);
    }
  };

  /**
   * M4a 的装配：建第一人称相机、本地权威对局与瞄准线。
   *
   * ⚠️ **球的渲染位置与物理位置同源**（本方法的 R4 断言就在这里）：
   *    两者都用 `@pcol/sim-core` 的 `parseBallSet(BALL_SET)` 建，
   *    所以 `ballMeshes[i]` 与 `world.balls[i]` 下标与坐标一一对应。
   *    下面 `LocalMatch` 的构造会立刻 `syncBalls()`，并用
   *    `maxMeshPhysicsDelta()` 断言这件事——不同源就当场抛错，而不是「打一杆才发现错位」。
   */
  private async setupGameplay(): Promise<void> {
    if (!this.scene || !this.balls) return;

    // ---- 碰撞网格：从原版同一个 URL 取（`/config/tiger-club-sno-rgb.json`）----
    const res = await fetch(COLLISION_MESH_URL);
    if (!res.ok) {
      throw new Error(`碰撞网格加载失败：${res.status} ${COLLISION_MESH_URL}`);
    }
    const meshJson = (await res.json()) as CollisionMeshJson;

    // ---- 本地权威对局：物理世界就在客户端这一侧（M4b 会搬到服务端）----
    this.match = new LocalMatch({
      mesh: meshJson,
      actors: this.balls.meshes,
      mySeat: 0,
      onShotFinished: (record) => this.onShotResult(record),
    });

    const delta = this.match.maxMeshPhysicsDelta();
    if (delta > 1e-9) {
      throw new Error(
        `球的渲染位置与物理位置不同源！最大偏差 ${delta} m。` +
          '两处必须都用 sim-core 的 parseBallSet(BALL_SET)（见 view/localMatch.ts 文件头）。',
      );
    }
    console.info(
      `[pcol] 物理世界就绪：${this.match.world.balls.length} 球，` +
        `渲染/物理球位最大偏差 = ${delta}`,
    );

    // ---- 第一人称相机 ----
    this.fpc = new FirstPersonController({
      x: PLAY_AREA.position.x,
      y: PLAY_AREA.position.y,
      z: PLAY_AREA.position.z,
    });
    // 先跑一帧把位姿算出来，再把视角摆正到「看着球桌中心」
    const cue = this.match.cueBallState();
    this.fpc.update(0, cue);
    this.fpc.resetLook();

    const cam = new BABYLON.TargetCamera(
      'fpc-camera',
      vec3(this.fpc.pose.eye.x, this.fpc.pose.eye.y, this.fpc.pose.eye.z),
      this.scene,
    );
    cam.fov = CAMERA.fov;
    cam.minZ = CAMERA.minZ;
    /*
     * ⚠️ **不用 `cam.setTarget(...)`**：那个方法在「相机与注视点 z 相同」的位形下
     *    会把俯仰角算成 `atan(0/0) = NaN` 再兜底成 0（详见 `applyFpcPose` 的注释）。
     *    进场第一帧恰好就是这个位形，用它等于进游戏先水平看一帧再跳。
     */
    this.applyFpcPose(cam, this.fpc.pose);
    /*
     * FPC 由我们自己的输入层驱动，**不挂 Babylon 的相机输入**。
     *
     * ⚠️ 这里刻意用基类 `TargetCamera` 而不是 `FreeCamera`：
     *    `FreeCamera` 自带 `inputs` 输入管理器（键盘/鼠标会去改它的 rotation），
     *    而我们的 `FirstPersonController` 已经算好了 `position` 与 `lookAt`，
     *    两者同时写相机会互相打架。`TargetCamera` 没有 `inputs`，正好干净。
     *    （原版也是 `new s.TargetCamera("defCam", …)` + 手写 `lockedTarget`。）
     */
    this.fpcCamera = cam;
    this.applyCameraMode();

    // ---- 瞄准辅助线（简化版）----
    this.aimOverlay = createAimOverlay(this.scene, this.match.world.cueBall?.radius ?? 0.02625);
    /*
     * ---- 手中球指示（原版 `respotIcon0`，@1292/1327/1339）----
     * 建在这里而不是 `placeBallView`：它的可见性由「回合 + 手中球等级」决定，
     * 而不是「有没有进摆位态」—— 只要轮到你在手中球，母球下方那圈就该在转。
     */
    this.respotIcons = createRespotIcons(this.scene);
  }

  // ------------------------------------------------------------ 每帧逻辑

  /**
   * 每帧推进（M4a 的核心）。
   *
   * 顺序对照原版 `ts._defaultUpdateHandler`：
   * ```
   * 1. 物理推进（有球醒着才 step）          原版：if (0 !== i.nAwakened) i.step(n)
   * 2. 球位同步到网格                       原版：e.syncBalls(i.getBalls(), i.evolution)
   * 3. 出杆后 0.5 s 自动站起                原版：(this._strokToStandUpDelay -= n) < 0 && gotoState0()
   * 4. 瞄准态且参数变过 → 重算预测并画线     原版：s.nPhysicsChanged !== 0 && i.predict(...)
   * 5. 球杆跟随瞄准方向                     原版：_stickCtl.render(...)
   * 6. 相机                                 原版：LerpToRef(bodyPosition, headCtl.position, stateRatio, camera.position)
   * ```
   */
  private tick(dt: number): void {
    const match = this.match;
    const fpc = this.fpc;
    if (!match || !fpc) return;

    /*
     * ---- 0. 出杆动画（**必须在物理之前**）----
     *
     * 🔴 2026-11 主人报「出杆动画完毕到母球开始动之间有点卡顿、母球动起来很突然」。
     *
     * 根因就是这个顺序：原来物理（`match.update`）排在这一段**前面**，于是
     * `fireShot()` 施加冲量时这一帧的物理已经跑完了 ⇒ 母球要等**下一帧**才动。
     *
     * 原版是「同帧切片」（`1.pretty.js` @4294）：
     * ```js
     * this._phxStrokeDelay <= t ? (n += t - this._phxStrokeDelay, s._tick -= t - this._phxStrokeDelay,
     *   t = this._phxStrokeDelay, r = !0, i.stroke(...), ...) : this._phxStrokeDelay -= t
     * ```
     * 接触发生在切片**中间**，冲量立刻施加，**剩余时间当场交给物理** ⇒ 同一帧里就动。
     * 本工程照此把「动画 + 到点发杆」整体挪到物理之前，接触帧直接用整帧 `dt` 起步
     * （接触前世界是静止的，等价于原版「先跑 pre 段、再跑 post 段」）。
     */
    const cuePre = match.cueBallState();
    if (cuePre) this.stick?.advanceStroke(dt, cuePre, cuePre.radius);
    const pending = this.pendingShot;
    if (pending) {
      pending.delay -= dt;
      if (pending.delay <= 0) {
        this.pendingShot = null;
        this.fireShot(pending.params);
      }
    }

    // ---- 1. 联机：播放关键帧优先（播放期间**不跑**本地物理）----
    //
    // 两条路互斥：要么本地权威在算（单机），要么在播服务端的录像（联机）。
    // 同时跑会让「本地算出来的球位」与「关键帧的球位」互相覆盖。
    /*
     * 🔴 对手那一杆：先等「出杆提前量」再起播（`docs/19` §10）。
     *
     * 出杆方在本地要等 `strokeLeadInSeconds(power)` 秒（= 杆头碰到球的时刻）才开始播；
     * 对手若收到就播，会比出杆方早 0.4–0.7 s 看到球动 —— 2026-11 主人实测的「不同步」。
     * 这个量只是 `power` 的纯函数，两端算出来逐位相同，所以不需要传时间戳。
     */
    if (this.remoteTraceAt > 0) {
      this.remoteTraceAt -= dt * 1000;
      if (this.remoteTraceAt <= 0) {
        this.remoteTraceAt = 0;
        const buffered = this.pendingTrace;
        this.pendingTrace = null;
        if (buffered) this.playTrace(buffered.trace, buffered.judge);
      }
    }

    /*
     * 🔴 2026-11（主人"第二轮"一切怪现象的根）：关键帧只有 ≤1 帧时
     * `TracePlayer.load()` 会把 `playing` 置 false，于是 `drivePlayback()` 永不调用
     * ⇒ `finishPlayback()` 永不执行 ⇒ `phase` **永久停在 PLAYBACK**、回合不再推进。
     * 兜底：一旦发现"处于回放阶段但播放器没在播"，立刻收尾。
     */
    if (this.match?.phase === MatchPhase.PLAYBACK && !this.player.isPlaying) {
      /*
       * ⚠️ `finishPlayback()` 在 `player.trace === null` 时会**提前 return**（它要先
       * `applyTraceToWorld`），于是"进了回放阶段但没有关键帧"这种状态仍然会永久卡住。
       * 这里分开处理：没有关键帧就只收尾 + 应用暂存局面。
       */
      if (this.player.trace) {
        this.finishPlayback();
      } else {
        this.player.stop();
        this.match.endPlayback();
        const pending = this.pendingGameState;
        this.pendingGameState = null;
        if (pending) this.applyGameStateNow(pending, false);
      }
    }

    /*
     * 🔴 2026-11（面板实测 `stickMeshes: StickAlpha:on@0.00,0.00`）：
     * **自己的球杆**在"不瞄准"时仍处于 `enabled`，而且从未被赋过位姿
     * ⇒ 它停在**世界原点**（球台正中），画出来就是一根"横在台中的杆"。
     * 这就是主人看到的"偏移杆"（它固定在台面上，转自己的视角不会动）。
     * ⇒ 只要不在瞄准/出杆，就把自己的杆网格关掉。
     */
    const localStickNeeded =
      this.fpc?.localState === FpcState.AIM ||
      (this.fpc?.aimTransition ?? 0) > 0.001 ||
      (this.match?.phase === MatchPhase.SIMULATING && this.match?.hotseat !== true) ||
      this.isPlayingTrace;
    this.stick?.mesh?.setEnabled(localStickNeeded);
    /*
     * 回放期间**球杆不隐藏**（主人要求）：上面的 `localStickNeeded` 只看
     * 瞄准/出杆态，回放时两样都不成立会把杆关掉，这里强制打开。
     */
    if (this.replayTrace) this.stick?.mesh?.setEnabled(true);

    if (this.replayTrace && this.replayPlayer) {
      /*
       * ---- 回放中：只推进回放播放器，物理停摆 ----
       *
       * 球位由 `applyFrame()` 按关键帧插值写回网格；球杆保持（主人要求不隐藏）。
       */
      const rp = this.replayPlayer;
      // 机位 1：俯视全景（原版 `C` 切换的那类机位）
      if (this.replayCamMode === 1) {
        const cx = PLAY_AREA.position.x;
        const cz = PLAY_AREA.position.z;
        const angle = (-70 / 180) * Math.PI;
        const radius = 5.4;
        this.writeCameraPose(
          { x: cx + Math.sin(angle) * radius, y: 3.6, z: cz + Math.cos(angle) * radius },
          { x: cx, y: PLAY_AREA.position.y, z: cz },
        );
      }
      if (rp.isPlaying) {
        rp.speed = this.replaySlomo ? 0.25 : 1;
        rp.advance(dt);
        this.applyFrame(this.replayTrace, rp.currentFrame, 0);
        if (!rp.isPlaying) this.setMessage('回放结束', 'info');
      }
    } else if (this.player.isPlaying) {
      this.drivePlayback(dt);
      /*
       * ⚠️ 播放期间 `update()` 不会被调用（本地物理停摆），但「出杆后自动起身」
       *    的计时**必须照走**：否则玩家会举着杆、维持俯身视角站满整段回放
       *    （2026-11 主人实测：「击球后还是俯身视角，没有起身收杆」）。
       */
      match.tickStandTimer(dt);
    } else {
      match.update(dt);
    }

    /*
     * ---- 回合变化 ⇒ 复位一次性瞄准输入（原版 `activate()` @3864）----
     *
     * 原版每次「轮到某人、控制组激活」时都 `setAngleV(0)` + `strokePower = .5`。
     * 我们原来只改不复位 ⇒ 上一杆为库边球抬到 45° 的仰角会一直黏着
     * （2026-11 主人实测：「我一俯身就是这个角度」，还得自己拧回来）。
     *
     * ⚠️ 只在**回合真的换了**、且**轮到我**时做：不能每帧做（会抹掉玩家刚拧好的力度）。
     */
    {
      const turn = this.match?.playerIndex ?? -1;
      if (turn !== this.lastTurnIndex) {
        this.lastTurnIndex = turn;
        if (this.match?.isMyTurn) this.fpc?.resetAimInputs();
      }
    }

    /*
     * ---- 零. 手中球指示（原版 `respotIcon0`，@1327/@1339）----
     *
     * 🔴 可见条件 = **正在摆位**（`placingSource()`），不是「只要轮到你手中球」。
     *
     * 原版是 `je.activate()` 里 `showRespotIcons(...)`、`_onDeactvate()` 里
     * `hideRespotIcons()` —— 也就是**只在手中球子控制组里**才显示。
     * 2026-11 主人实测：母球放好之后那圈图标还挂在下面（当时按等级判断，
     * 而放完降成 1 依然 > 0）；正确行为是**放下就收，再按 P 才重新显示**。
     */
    if (this.respotIcons) {
      const m = this.match;
      const placing = this.placingSource?.() === true;
      const cue =
      this.gameInputEnabled && placing && m && m.inHandLevel > 0 && m.isMyTurn
        ? m.cueBallState()
        : null;
      if (cue) this.respotIcons.showMarker(cue.x, cue.z);
      else this.respotIcons.hideMarker();
      this.respotIcons.update(dt);
    }
    // ---- 0b. 联机：服务端迟迟不回时的兜底 ----
    //
    // 局域网正常是几十毫秒；真收不到（服务端崩了/包丢了）时不能让玩家永久卡在
    // 「已出杆、等结果」——那是比「出杆失败」更难受的状态。
    if (
      this.awaitingServer &&
      this.awaitingSince > 0 &&
      Date.now() - this.awaitingSince > SERVER_RESULT_TIMEOUT_MS
    ) {
      this.onServerError('等服务端结果超时，已恢复可操作（球可能没动，可重新出杆）');
    }

    // ---- 1/2/3 ----
    if (match.consumeAutoStand()) {
      fpc.setLocalState(FpcState.STAND, false, match.cueBallState());
    }

    const cue = match.cueBallState();

    // ---- 3d. 出杆后注视点跟随母球（起身补间一结束就解绑）----
    this.updateCueFollow(fpc);

    // ---- 4. FPC 状态（消化玩家输入，供下面两步用）----
    fpc.update(dt, cue);

    // ---- 5. 瞄准线 + 球杆（顺带把受限俯仰写回 FPC）----
    this.tickAim(match, fpc, cue);

    /*
     * ---- 6. 相机 ----
     *
     * ⚠️ 必须排在 `tickAim()` **之后**：球杆的受限俯仰是在那一步解出来并写进 FPC 的
     * （原版 `Ei.update()` 也是「`_stickCtl.update()` → `setAngles()` → `a.update()`」
     * 这个顺序），而 `fpc.pose` 是**实时 getter** ⇒ 这样相机的「眼睛位置 + 注视方向」
     * 才能在同一帧用上受限俯仰。放在前面会整整晚一帧。
     */
    if (this.replayTrace && this.fpcCamera) {
      /*
       * 回放期间**相机由回放接管**（原版 replay 控制器有自己的机位表）：
       * 机位 0 = 保持不动；机位 1 = 俯视全景（`C` 切换）。
       * ⚠️ 必须在这里接管，否则下面的 FPC 分支会每帧把机位写回去（实测相机不动）。
       */
      if (this.replayCamMode === 1) {
        const cx = PLAY_AREA.position.x;
        const cz = PLAY_AREA.position.z;
        const angle = (-70 / 180) * Math.PI;
        const radius = 5.4;
        this.writeCameraPose(
          { x: cx + Math.sin(angle) * radius, y: 3.6, z: cz + Math.cos(angle) * radius },
          { x: cx, y: PLAY_AREA.position.y, z: cz },
        );
      } else if (this.fpc) {
        // 机位 0 = 回到玩家自己的机位（切回来时不会停在俯视图上）
        this.applyFpcPose(this.fpcCamera, this.fpc.pose);
      }
    } else if (this.camMode === CameraMode.FPC && this.fpcCamera) {
      /*
     * ---- 入场飞入（原版 `_enterAnimation`）----
     *
     * 飞行期间**不走 FPC 机位**：相机由补间直接写（球坐标 → 直角坐标），
     * 完成后再交还给 `applyFpcPose()`，并触发一次 `onIntroDone`（主菜单在那之后显示）。
     */
    if (this.intro && !this.intro.complete) {
      this.intro.update(dt);
      const pose = this.intro.current;
      if (pose) this.applyEntryPose(pose);
      if (this.intro.complete) {
        // 飞完**停在这里**（原版就是不再动），等玩家点模式再走 `beginPlayTransition()`
        this.entryHold = true;
        this.entryPose = this.intro.current;
        const done = this.onIntroDone;
        this.onIntroDone = null;
        this.intro = null;
        done?.();
      }
      /*
       * ⚠️ 这里**不能 return**：本函数后面还要构建 `HudState` 并回调 `onFrame`。
       * 之前提前 return ⇒ 入场期间 HUD 完全没被更新 ⇒ 它停在"可见"的初始态
       * （主人看到的"开场就有 HUD、菜单出来后 HUD 才消失"）。
       */
    } else if (this.entryReturn) {
      /*
       * 退出对局：相机从当前机位**运动回菜单机位**（原版 QUIT 后视角会退回）。
       * 与入场同一套极坐标 + easeInOut；到位后冻结（`entryHold`），等玩家再选模式。
       */
      const r = this.entryReturn;
      r.t = Math.min(r.dur, r.t + dt);
      const k = r.dur > 0 ? r.t / r.dur : 1;
      const e = k < 0.5 ? 2 * k * k : 4 * k - 2 * k * k - 1;
      const lerp = (a: number, b: number): number => a + (b - a) * e;
      let dAngle = r.toAngle - r.fromAngle;
      if (dAngle > Math.PI) dAngle -= 2 * Math.PI;
      if (dAngle < -Math.PI) dAngle += 2 * Math.PI;
      const radius = lerp(r.fromRadius, r.toRadius);
      const angle = r.fromAngle + dAngle * e;
      this.writeCameraPose(
        {
          x: r.cx + Math.sin(angle) * radius,
          y: lerp(r.fromY, r.toY),
          z: r.cz + Math.cos(angle) * radius,
        },
        {
          x: lerp(r.fromLook.x, r.toLook.x),
          y: lerp(r.fromLook.y, r.toLook.y),
          z: lerp(r.fromLook.z, r.toLook.z),
        },
      );
      if (r.t >= r.dur) {
        this.entryReturn = null;
        this.entryHold = true;
        this.entryPose = {
          x: r.cx + Math.sin(r.toAngle) * r.toRadius,
          y: r.toY,
          z: r.cz + Math.cos(r.toAngle) * r.toRadius,
          lookAtX: r.toLook.x,
          lookAtY: r.toLook.y,
          lookAtZ: r.toLook.z,
        };
      }
    } else if (this.playSettle) {
      /*
       * 点了模式：从**入场停留位**平滑运动到开球机位（原版点 START 后才动）。
       * 用 smoothstep 同时插值"眼睛位置"和"注视点"，最后交还 `applyFpcPose`。
       */
      const s = this.playSettle;
      s.t = Math.min(s.dur, s.t + dt);
      const k = s.dur > 0 ? s.t / s.dur : 1;
      // 原版 `Power1.easeInOut`
      const e = k < 0.5 ? 2 * k * k : 4 * k - 2 * k * k - 1;
      const lerp = (a: number, b: number): number => a + (b - a) * e;
      // 角度走最短弧
      let dAngle = s.toAngle - s.fromAngle;
      if (dAngle > Math.PI) dAngle -= 2 * Math.PI;
      if (dAngle < -Math.PI) dAngle += 2 * Math.PI;
      const radius = lerp(s.fromRadius, s.toRadius);
      const angle = s.fromAngle + dAngle * e;
      const eye = {
        x: s.cx + Math.sin(angle) * radius,
        y: lerp(s.fromY, s.toY),
        z: s.cz + Math.cos(angle) * radius,
      };
      const look = {
        x: lerp(s.fromLook.x, s.toLook.x),
        y: lerp(s.fromLook.y, s.toLook.y),
        z: lerp(s.fromLook.z, s.toLook.z),
      };
      this.writeCameraPose(eye, look);
      if (s.t >= s.dur) {
        this.playSettle = null;
        this.entryHold = false;
      }
    } else if (this.entryHold) {
      // 入场停留：相机**一个像素都不动**（不再每帧写 FPC 机位）
    } else {
      this.applyFpcPose(this.fpcCamera, fpc.pose);
    }
    }

    // ---- 7. HUD ----
    this.syncInHandPrompt();
    this.enforceTurnGate();
    this.tickRemoteAim(dt);
    this.onFrame?.(this.hudState());
  }

  /**
   * 把 FPC 的位姿写进 Babylon 相机。
   *
   * ## 🔴 为什么**不能**用 `TargetCamera.setTarget()`（M4b 问题 A 的根因）
   *
   * Babylon 3.2 的 `TargetCamera.setTarget()` 是这样求俯仰角的：
   * ```js
   * Matrix.LookAtLHToRef(this.position, t, this.upVector, this._camMatrix);
   * this._camMatrix.invert();
   * this.rotation.x = Math.atan(this._camMatrix.m[6] / this._camMatrix.m[10]);
   * // …
   * isNaN(this.rotation.x) && (this.rotation.x = 0);
   * ```
   * `invert()` 之后 `m[6] / m[10]` 是「相机局部 Y 轴的 z 分量」除以「局部 Z 轴（视线）的 z 分量」。
   * **当相机与注视点的 z 相同时，这两个数同时为 0** —— 而 FPC 进场的位形恰好如此：
   * 相机 `(−3.1775, 1.7, 0)`、注视点 `(0, 0.93625, 0)`，`atan(0/0) = NaN`，
   * 被那行 `isNaN` 兜底**改写成 0** ⇒ 相机**水平朝前看**，13.515° 的俯角被整个丢掉。
   *
   * 实测（`uv run python tools/_cam_probe.py --case enter`，第 0–49 帧恒定）：
   * ```
   * pos=(3.177500,1.700000,0.000000) look=(0.000000,0.936250,0.000000)
   * rot=(0.000000,-1.570796,0.000000)
   * 实际视线=(-1.000000,-0.000000,0.000000) 期望视线=(-0.972307,-0.233706,0.000000) 夹角=13.515°
   * ```
   * 拖动鼠标让注视点的 z 不再为 0 之后，`atan` 立刻能算出正确俯角 ——
   * 于是**画面在一帧之内俯下来 13.515°**（实测 `Δrot=0.235885`，而 `Δlook` 只有 0.0125 m）。
   * 这正是主人报的「进游戏时相机位置比较靠上，视角稍微一动就有一瞬间的跳变」。
   *
   * ## 解法
   *
   * 不解方程，直接用位姿算 Babylon 的 `rotation`（左手系，相机看向局部 +Z）：
   * ```
   * 局部 +Z 的世界像 = (sin(yaw)·cos(pitch), -sin(pitch), cos(yaw)·cos(pitch))
   * ⇒ yaw   = atan2(dir.x, dir.z)
   *    pitch = asin(-dir.y)
   * ```
   * 已用逐帧实测反查：`rotation = (0.235885, -1.574730, 0)` 时本公式给
   * `(-0.972300, -0.233704, -0.003825)`，与 `mesh.getWorldMatrix()` 读出的真实视线逐位吻合。
   *
   * ⚠️ 三个前提都要保住，否则会被 Babylon 自己覆盖回去：
   * 1. `lockedTarget` 必须保持 `null`（`TargetCamera._getViewMatrix` 里有
   *    `this.lockedTarget && this.setTarget(this._getLockedTargetPosition())`）；
   * 2. `rotationQuaternion` 必须保持 `null`（否则 `_updateCameraRotationMatrix` 走四元数分支）；
   * 3. **不能** `attachControl()`（`FreeCamera._checkInputs` 会在有输入时改 `rotation`）。
   */
  private applyFpcPose(cam: BabylonNS.TargetCamera, pose: FpcPose): void {
    const eye = pose.eye;
    const look = pose.lookAt;
    cam.position.set(eye.x, eye.y, eye.z);

    // 纯数学部分在 `fpc.lookAtRotation()` 里（可在 Node 里被单测钉死，见
    // `test/fpcCamera.test.ts` 的「问题 A 回归」）。
    const rot = lookAtRotation(eye, look);
    cam.rotation.x = rot.x;
    cam.rotation.y = rot.y;
    cam.rotation.z = rot.z;
  }

  /** 瞄准线 + 球杆姿态 */
  private tickAim(match: LocalMatch, fpc: FirstPersonController, cue: CueBallState | null): void {
    const stroking = this.stick?.stroking ?? false;

    /*
     * 刚从站立切进瞄准 → 复位出杆动画。
     *
     * 原版在控制组 `activate()` 里调 `this._tipMotion.reset()`；不做这一步的话，
     * 上一杆随挥留下的 `leadingSpace`（正值 ≈ 0.13 m）会让杆头出现在球的**前面**。
     */
    if (fpc.isAiming && !this.wasAiming) this.stick?.resetStroke();
    this.wasAiming = fpc.isAiming;

    // ---- 球杆（**每帧**由 FPC 的角度 + 站立位姿混合出来）----
    //
    // 依据：原版 `Ei.update()`（@110400）把球杆的两个角
    // `angleH1` / `rotationZ1` 原样灌给相机头（`Ui.setAngles`），
    // 于是「球杆局部 +X == 相机视线方向」是构造性成立的。
    // 所以这里**不给球杆单独的朝向输入**，只喂 FPC 的瞄准角，
    // 由 `stick.render()` 用与原版 `Ei.render` 相同的公式摆姿。
    const axes = fpc.stanceAxes();
    if (cue) {
      this.stick?.render({
        cue,
        body: fpc.standBodyPoint(),
        side: axes.side,
        aimYaw: fpc.currentAimYaw,
        elevation: fpc.currentElevation,
        stateRatio: fpc.aimTransition,
        /*
         * 🔴 2026-11（主人报「出杆后球杆明显回缩一下」）：**不要再按 stroking 门控**。
         *
         * 原来这里写的是 stroking ? this.stick.leadingSpace : STROKE_ANIM.restLead：
         * 杆的动画一结束（stroking 由 true 变 false），渲染立刻改吃**静止位** −0.015，
         * 于是杆从随挥位（+0.15）**一帧弹回 159 mm**（实测网格 x：−0.9272 → −1.0861）。
         * 而同一帧 TipMotion 里的 leadingSpace 其实是**正确的 0.15**（轨迹：
         * −0.015 → 回拉 −0.225 → 送杆 0 → 随挥 +0.15 并保持）⇒ 动画模型没错，是这里喂错了值。
         *
         * 原版随挥结束杆就停在那儿，不会回缩，所以直接吃模型值：
         * 静止时它本来就是 
estLead，出杆后它是随挥终点，只有 
esetStroke() 才拉回静止位。
         */
        leadingSpace: this.stick.leadingSpace,
        /*
         * ---- 🔴 2026-11 解冻项：这两项接线**恢复** ----
         *
         * 它们是「杆身扫过挡在路上的其它球」那条限制的输入。曾经因为「让位做不对、
         * 几何上无解」被撤掉（宁可穿模也不扎台面），理由与实测见 `docs/10` §26.6 / §30。
         * 解冻之后那个前提不成立了：
         *
         * 1. **检测**本来就修对了 —— `cylinderTouches` 的 `sideDir` 必须是
         *    **过杆轴的水平法向**、距离要**相对杆头**（护栏在
         *    `test/stickConstraint.test.ts` 的「其它球的限制（others）必须真的生效」）；
         * 2. **让位**现在真的能落地 —— `solveStickConstraint` 回传受限后的
         *    `poseYaw` / `poseElevation`，`stick.render()` 用它们摆姿，相机俯仰也跟着走
         *    （见本方法末尾的 `setConstrainedPitch`）。
         *
         * 原版证据：`Ei.updateAnimation`（`1.pretty.js` @3527）用**受限后的** `kissDir`
         * 反解杆的朝向，`Ei.update()`（@3976）把受限俯仰灌给相机头
         * ⇒ 原版允许杆在让位时偏离瞄准方向。我们那条「球杆 +X 与相机 forward = 0.000°」
         * 是**比原版更严**的自我约束，正是它砍掉了旋转自由度（实测 98 个会撞的位形
         * 修好 0 个）。解冻后它只在**未触发修正**时成立（那时逐位相等）。
         */
        spin: fpc.spinTipLocal,
        balls: match.world.balls
          .filter((b) => b.number !== 0 && b.active)
          .map((b) => ({ position: b.position, radius: b.radius })),
      });
      /*
       * 把球杆解出来的**受限俯仰**交给 FPC —— 原版 `Ei.update()`（@3976）的
       * `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`：
       * **俯仰跟随受限杆轴、水平角保持玩家输入**。
       *
       * ⚠️ 必须在 `applyFpcPose()` **之前**调用（`fpc.pose` 是实时 getter，
       *    所以相机这一步要排在 `tickAim()` 之后 —— 见 `tick()` 里的顺序说明）。
       */
      /*
       * 把球杆的**平滑摆姿俯仰**交给 FPC —— 原版 `Ei.update()`（@3976）的
       * `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`：
       * **俯仰跟随受限杆轴、水平角保持玩家输入**。
       *
       * ⚠️ 用的是 `posePitch`（**平滑后**）而不是 `constraint.poseElevation`（当帧原始解）：
       *    原版灌给相机的也是 `animatedRotation.z`（平滑值）——
       *    直接用原始解会让视角跟着让位角的突跳一格一格跳（主人实测「阶梯」）。
       *    平滑值在未触发修正时等于玩家仰角，所以这里**不需要**再判 `corrected`。
       *
       * ⚠️ 必须在 `applyFpcPose()` **之前**调用（`fpc.pose` 是实时 getter，
       *    所以相机那一步要排在 `tickAim()` 之后 —— 见 `tick()` 里的顺序说明）。
       */
      /*
       * 🔴 2026-11 修（主人：「俯身到起身的一瞬间，视角会微微向下卡一下，然后再起身」）。
       *
       * 原来这里的判据是 `fpc.isAiming`（**状态**），而起身那一刻状态**立刻**变成 STAND，
       * 可 `stateRatio` 还停在 1（相机仍在瞄准位、1.2 s 补间才刚起步）。
       * 于是「受限俯仰」被当场撤掉，镜头一帧掉回未受限的俯角 ⇒ 那一下向下的卡顿，
       * 之后才继续抬起。
       *
       * 改成按**过渡比例**门控：只要相机还没完全站回去（`aimTransition > 0`），
       * 就沿用球杆解出来的受限俯仰；真正站定（比例归零）才放开。
       */
      const stillAimPose = fpc.isAiming || fpc.aimTransition > 0;
      fpc.setConstrainedPitch(stillAimPose ? (this.stick?.posePitch ?? null) : null);
    }

    /*
     * ---- 力度条（原版 `powerview`）----
     *
     * 原版那根"细线"贴在母球**朝观众一侧**、随力度增长（沿本地 -X）。
     *
     * 🔴 必须放在 `showAim` 的早退**之前**：`showAim` 含 `!stroking`，
     * 而出杆瞬间原版就把力度条 `autoAlpha` 置 0（`_onStickRendered` 里
     * `i = (1 - uiFactor) * renderedRatio`，`uiFactor = pullbackProgress`）。
     * 放在早退之后 ⇒ 出杆期间这里根本不会执行，力度条就停在上次状态、
     * 跟着球杆一起飞出去（主人实测的 bug）。
     */
    {
      const scene = this.scene;
      const stickMesh = this.stick?.mesh ?? null;
      if (scene && stickMesh) {
        // 力度条是**球杆的子物体**（原版直接复制球杆世界矩阵），挂一次即可
        if (!this.powerBar) this.powerBar = createPowerBar(scene, stickMesh);
        /*
         * ⚠️ 还要要求 `fpc.isAiming`：出杆后玩家会"起身"，`aimTransition` 从 1 慢慢降到 0，
         * 若只按 transition 门控，力度条会在收杆过程中**又冒出来一截**。
         * 原版靠 `uiFactor = pullbackProgress`（出杆后保持 1）压住，这里用 `isAiming` 等价。
         */
        if (stroking || this.isPlayingTrace) this.powerBarSuppressed = true;
        // 真正起身之后才解除抑制（下一次瞄准时力度条重新出现）
        if (!fpc.isAiming) this.powerBarSuppressed = false;
        const hidden =
          stroking || this.isPlayingTrace || this.powerBarSuppressed || !fpc.isAiming;
        const barAlpha = hidden ? 0 : aimLineRamp(fpc.aimTransition, 0);
        this.powerBar.update(fpc.shotParams().power, barAlpha);
      }
    }

    const showAim =
      fpc.isAiming &&
      !stroking &&
      this.pendingShot === null &&
      this.camMode === CameraMode.FPC &&
      match.phase === MatchPhase.READY;
    if (!showAim) {
      this.aimOverlay?.setVisible(false);
      this.lastAimKey = '';
      // 准星不在画 ⇒ 调试面板不该再报上一帧的预测（见 `aimDebug`）
      this.lastPrediction = null;
      return;
    }

    /*
     * ---- 🔴 问题 A 的修复：整条准星的 alpha 由补间门控（原版 `_onStickRendered`）----
     *
     * 原版 @157612（逐字）：
     * ```js
     * _onStickRendered() {
     *   let t = this._gView.powerUI, e = this._gView.gunsight,
     *       i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
     *   i = i > .8 ? (i - .8) / .2 : 0;
     *   t.autoAlpha = i, e.alpha = .6 * i
     * }
     * ```
     * 也就是说**进瞄准后前 ~0.82 s（缓动比例 ≤ 0.8 的那一段）准星 alpha 恒为 0**，
     * 只在 1.2 s 补间的最后 20% 里淡入到 0.6 —— 这正是主人说的
     * 「球杆还没落下，瞄准线已经出来了」的原版行为对照。
     *
     * ⚠️ 三个容易搞错的点：
     * 1. `renderedRatio` 是**缓动后**比例；本工程 `fpc.aimTransition` 是**线性**比例
     *    （原版 `stateRatio` 也是线性的），所以这里要自己过一遍 `Power1.easeInOut`
     *    ——`aimLineRamp()` 内部做（不要再套 `fpc` 的 smoothstep，两者不是同一条曲线）。
     * 2. `_uiFactor` = `tipMotion.pullbackProgress` = **出杆动画进度**；出杆期间原版把准星
     *    压到 0，本工程 `showAim` 已经用 `!stroking` 挡住了，所以这里传 1 表示「压到底」。
     * 3. 球杆姿势混合用的是**线性**比例（原版 `Ei.syncPersonCtl` ← `stateRatio`，
     *    见 @109948），所以上面 `stick.render({ stateRatio: fpc.aimTransition })` 不动。
     */
    this.aimOverlay?.setGlobalAlpha(aimLineRamp(fpc.aimTransition, stroking ? 1 : 0));

    // 「参数变过没有」的指纹（原版 `nPhysicsChanged`）
    const params = fpc.shotParams();
    const key = [
      params.aimYaw.toFixed(5),
      params.aimPitch.toFixed(4),
      params.power.toFixed(4),
      params.sideSpin.toFixed(3),
      params.verticalSpin.toFixed(3),
    ].join('|');

    if (key !== this.lastAimKey) {
      this.lastAimKey = key;
      const prediction = match.predict(params);
      const legal = this.isAimTargetLegal(prediction?.targetNumber ?? -1);
      // 留档「这一帧画的是什么」（只读；调试面板靠它逐位复现，见 `aimDebug`）
      this.lastPrediction = prediction;
      this.lastAimLegal = legal;
      this.aimOverlay?.setVisible(true);
      this.aimOverlay?.update(prediction, legal);
    }
  }

  /** 预测命中的那颗球是不是当前目标球（对应原版 `setColorValid(Math.pow(2, targetNumber) & ballOn)`） */
  private isAimTargetLegal(targetNumber: number): boolean {
    if (!this.match || targetNumber < 0) return true;
    const mask = this.match.ballOnMask;
    if (mask === COLOUR_ALL) return targetNumber >= 2 && targetNumber <= 7;
    return (mask & (1 << targetNumber)) !== 0;
  }

  /**
   * 「这一帧准星是用什么画的」只读快照（**调试面板用**，见 `AimDebugSnapshot`）。
   *
   * 纯读取：不推进状态、不改渲染、不算预测。`view/debugHud.ts` 以 10 Hz 调它。
   */
  get aimDebug(): AimDebugSnapshot {
    return {
      prediction: this.lastPrediction,
      targetIsLegal: this.lastAimLegal,
      segments: this.aimOverlay?.segments ?? null,
      globalAlpha: this.aimOverlay?.globalAlpha ?? 0,
    };
  }

  // ------------------------------------------------------------ 出杆

  /**
   * 待发杆（**出杆动画**期间）。
   *
   * 🔴 原版 `_launchShot`（`1.chunk.js` @130443）：
   * ```js
   * _launchShot(t) { const e = this._tipMotion;
   *   t.isReadyToStroke() && e.isReady() && this._model.reportPlayerStroke(t.gPlayerIndex) && (
   *     this._evtBus.emit(Ge.SHOTTING_START),
   *     t === this._fpc && (this._evtManager.enabled = !1, t.follow(this._simulator.getBallAtIndex(0))),
   *     this._strokToStandUpDelay = .5,
   *     this._phxStrokeDelay = e.launch(t),        // ← 物理出杆被推迟这么多秒
   *     this.update = this._updateWithTipMotion,
   *     this._startRecording(t)) }
   * ```
   * 也就是：**先播杆的动画（回拉 → 送杆），接触那一刻才真的把冲量交给物理**。
   * 本工程照做——`submitShot()` 只负责启动动画并记下延迟，
   * 到点在 `tick()` 里才调 `match.shoot()`。
   */
  private pendingShot: { params: ShotParams; delay: number } | null = null;

  /**
   * 对手那一杆「还要等多少毫秒才起播」（0 = 没有在等）。
   *
   * 出杆方本地要等 `strokeLeadInSeconds(power)` 秒（杆头碰到球的时刻）才起播，
   * 对手收到 `SHOT_RESULT` 后必须等同样久，否则两端画面差 0.4–0.7 s。
   * 见 `receiveTrace()` 与 `docs/19` §10。
   */
  private remoteTraceAt = 0;

  /**
   * 出杆后是否让**注视点**跟着母球（原版 `_launchShot` 的 `t.follow(cueBall)`，@4283）。
   *
   * 生命周期：`submitShot()` 置真 → 每帧把渲染网格的母球位置喂给 FPC
   * → 起身补间比例归零时解绑（原版 `_defaultUpdateHandler` @4324 的 `unfollow()`）。
   */
  private followCue = false;

  /**
   * 早发 SHOT 之后、**接触之前**就已到达的关键帧。
   *
   * 早发是为了用出杆动画盖住网络延迟（见 `submitShot()`）；结果比接触先到是常态，
   * 这时先存这里，等 `fireShot()`（接触时刻）再 `playTrace()`。
   */
  private pendingTrace: { trace: Trace; judge: JudgeResult } | null = null;

  /**
   * 用当前的 FPC 瞄准参数出杆。
   *
   * ⚠️ **不自己造 `strokeVars`**：`ShotParams` 交给 `LocalMatch.shoot()`，
   *    由它调 `sim-core` 的 `buildStrokeVars()`（任务书硬要求）。
   */
  submitShot(): { accepted: boolean; reason?: string } {
    const match = this.match;
    const fpc = this.fpc;
    if (!match || !fpc) return { accepted: false, reason: '对局尚未就绪' };
    if (!fpc.canSubmitShot(match.isMyTurn)) {
      return { accepted: false, reason: fpc.isAiming ? '现在不是你的回合' : '先按 W 蹲下瞄准' };
    }
    if (match.phase !== MatchPhase.READY) return { accepted: false, reason: '球还在滚动' };
    if (this.pendingShot || this.stick?.stroking) return { accepted: false, reason: '正在出杆' };
    // 联机：已经发出去一杆，等服务端回来之前不许再发（否则本地会出两次杆）
    if (this.online && this.awaitingServer) {
      return { accepted: false, reason: '已提交，正在等服务端结果' };
    }

    const cue = match.cueBallState();
    if (!cue) return { accepted: false, reason: '母球不在台面上' };

    const params = fpc.shotParams();

    /*
     * 🔴 冻结母球锚点（本轮对「出杆后相机/球杆粘着母球跑」的正面修复）。
     *
     * 起身补间要走 1.2 s，这期间母球早就滚出去好几米。锚点一冻，
     * `fpc.pose` 与球杆就都用出杆那一刻的球位，不再读活着的母球。
     */
    fpc.holdAimAt(cue);

    /*
     * 出杆瞬间开始**注视点跟随母球**（原版 `_launchShot` 的
     * `t.follow(this._simulator.getBallAtIndex(0))`，`1.pretty.js` @4283）。
     *
     * ⚠️ 只跟注视点，不跟相机位置；起身补间一结束就解绑（见 `updateCueFollow()`）。
     *    不跟的话，起身时视线会被插值到**台心**（实测摆幅 1.04 m），
     *    观感就是「镜头一边升一边把视线甩开刚打的那一杆」。
     */
    this.followCue = true;
    fpc.followLookAt(cue.x, cue.z);

    // ---- 启动球杆的出杆动画，并拿到「物理延迟」----
    const ballRadius = getParams().ball.radius;
    const tipRadius = STICK_SPECS.stickAlpha.tipRadius;
    // 出杆几何必须用**精确**基向量（imBasis() 是给相机/准星的平滑值，见 fpc.ts）
    const basis = fpc.aimBasisExact();
    const delay =
      this.stick?.beginStroke(
        {
          power: params.power,
          // 原版 `getStickTouchSpd()` = `getTouchSpdWithPower(power)` = `0.5 + 11 * power`
          touchSpeed: 0.5 + 11 * params.power,
          slowDownDistance: slowDownDistance(
            params.power,
            ballRadius,
            tipRadius,
            fpc.currentElevation,
          ),
          tipRadius,
          ballRadius,
          kissDir: basis.forward,
        },
        cue,
      ) ?? 0;

    this.pendingShot = { params, delay };

    /*
     * ---- 联机：**按下空格就把 SHOT 发出去**（不等到接触时刻）----
     *
     * 🔴 为什么要早发：出杆动画本身要 ~0.9 s，正好用来**盖住网络往返 + 服务端算**的
     *    那 100–250 ms。原版没有网络，接触即动；我们要是不早发，玩家会看到
     *    「杆已经碰到球了，球却还在原地等」——2026-11 主人报的「卡顿 + 突然」。
     *
     * 早发之后：结果到了先**缓存**（`receiveTrace()` 看到 `pendingShot` 就暂存），
     * 等 `fireShot()` 那一刻（= 接触）再起播 ⇒ 球在杆碰到它的一瞬间开始动。
     *
     * 服务端拒绝了怎么办：`onServerError()` 会把 `awaitingServer` 清掉，
     * 接触时 `fireShot()` 看到它已经是 false 就**不进 WAITING**，这次挥杆作废。
     */
    if (this.online) {
      if (!this.shotSubmitter) return { accepted: false, reason: '联机通道未接好' };
      this.awaitingServer = true;
      this.awaitingSince = Date.now();
      this.pendingTrace = null;
      this.shotSubmitter(params);
    }
    return { accepted: true };
  }

  /**
   * 出杆后把**渲染网格的母球位置**喂给 FPC 的注视点（原版 `follow(cueBall)`），
   * **起身补间比例归零时解绑**（原版 `_defaultUpdateHandler` @4324）。
   *
   * ⚠️ 为什么用网格而不是 `match.cueBallState()`：
   *    联机回放关键帧时**物理世界是冻住的**（关键帧只写网格），
   *    用物理球位就只能在单机里跟对人。网格在两种模式下都是「眼睛看到的那颗球」。
   */
  private updateCueFollow(fpc: FirstPersonController): void {
    if (!this.followCue) return;
    const mesh = this.balls?.meshes[0];
    if (mesh) fpc.followLookAt(mesh.position.x, mesh.position.z);
    if (fpc.localState === FpcState.STAND && fpc.aimTransition === 0) {
      this.followCue = false;
      fpc.unfollowLookAt();
    }
  }

  /**
   * 随挥减速距离（原版 `Ei.getSlowDownDistance`，@111100）：
   *
   * ```js
   * getSlowDownDistance(t, e) { let i = .015 + t * e * .9, s = this._state1.kissToTable; return i > s ? s : i }
   * ```
   * 具体实现在 `view/stickStroke.ts` 的 `slowDownDistance()`（纯逻辑，可单测）。
   */

  /** 最近一杆的记录（自检探针用） */
  get lastShot(): ShotRecord | null {
    return this.match?.lastShot ?? null;
  }

  // ------------------------------------------------------------ 回放 API

  /** 是否正在回放（`main.ts` 用它来隐藏 HUD / 锁输入） */
  get replayActive(): boolean {
    return this.replayTrace !== null;
  }

  /** 回放是否正在播放（false = 暂停） */
  get replayPlaying(): boolean {
    return this.replayPlayer?.isPlaying === true;
  }

  /** 回放进度 0..1 */
  get replayProgress(): number {
    return this.replayPlayer?.progress ?? 0;
  }

  /**
   * 开始回放**最近一杆**（原版 replay 控制器的 `_play(0)`）。
   *
   * @returns 是否成功进入回放（没有可回放的杆 / 已在回放中 ⇒ false）
   */
  startReplay(): boolean {
    const match = this.match;
    const trace = match?.lastTrace ?? null;
    if (!match || !trace || trace.frames <= 0) return false;
    if (this.replayTrace) return false;

    this.replayTrace = trace;
    const player = new TracePlayer();
    player.load(trace);
    this.replayPlayer = player;
    this.replaySlomo = false;
    // 从第 0 帧贴上去（原版也是先 seek(0) 再播）
    this.applyFrame(trace, 0, 0);
    player.seek(0);
    player.load(trace);
    return true;
  }

  /** 播放 / 暂停（原版 SPACE） */
  replayPlay(): void {
    const player = this.replayPlayer;
    if (!player || !this.replayTrace) return;
    // 播到末尾再按播放 ⇒ 从头再来（和原版 `_play(0)` 一致）
    if (player.progress >= 1) {
      player.load(this.replayTrace);
      this.applyFrame(this.replayTrace, 0, 0);
      return;
    }
    player.play();
  }

  replayPause(): void {
    this.replayPlayer?.pause();
  }

  /** 拖动/点击进度条：ratio 0..1 */
  replaySeek(ratio: number): void {
    const player = this.replayPlayer;
    const trace = this.replayTrace;
    if (!player || !trace) return;
    const last = Math.max(0, trace.frames - 1);
    const frame = Math.round(Math.min(1, Math.max(0, ratio)) * last);
    player.seek(frame);
    this.applyFrame(trace, frame, 0);
  }

  /** 切换回放机位（原版 `C`）：0 = 当前机位 / 1 = 俯视全景 */
  replayCycleCamera(): void {
    this.replayCamMode = this.replayCamMode === 0 ? 1 : 0;
  }

  /** 当前回放机位（0 / 1） */
  get replayCameraMode(): number {
    return this.replayCamMode;
  }

  /** 慢动作（原版按住 S：`timeScale = .25`） */
  replaySetSlowMotion(on: boolean): void {
    this.replaySlomo = on;
  }

  get replaySlowMotion(): boolean {
    return this.replaySlomo;
  }

  /**
   * **重开一局**（暂停盒子的 RESTART）：所有球复位、开球方换人、留在对局里。
   *
   * ⚠️ 与 QUIT 的区别：QUIT 只回菜单、球位保持；复位发生在这里和下次开局。
   */
  restartMatch(): boolean {
    const match = this.match;
    if (!match) return false;
    if (this.replayTrace) this.exitReplay();
    // 瞄准态先起身（原版 RESTART 也会把俯身收掉）
    this.fpc?.standUp();
    match.restart();
    this.setMessage('新的一局：所有球已复位，换人开球', 'info');
    return true;
  }

  /** 退出回放：把球位恢复成对局当前状态（原版切回 gaming 也会重新同步） */
  exitReplay(): void {
    this.replayTrace = null;
    this.replayPlayer = null;
    this.replaySlomo = false;
    this.replayCamMode = 0;
    this.match?.syncBalls();
  }

  /**
   * 一杆结束：把判罚写进 HUD 的提示框。
   *
   * 原版是 `Ve.a.getFoulDescription(t.foulCode)` → `_uiLayer.message("FOUL", …)`
   * （`1.chunk.js` @167695），本工程直接吃 `AdjudicateResult` 的
   * `reasons`（插件英文原文）+ `advanceFrame` 的中文 `notes`。
   */
  private onShotResult(record: ShotRecord): void {
    const { judge, advance } = record;

    if (judge.foulCode !== 0) {
      const potted = record.pottedIndices.map((i) => this.match?.world.balls[i]?.number ?? i);
      const pottedText =
        potted.length > 0 ? `（落袋：${potted.map((n) => ballNameZh(n)).join('、')}）` : '';
      this.setMessage(
        `犯规：${judge.reasons.join('；') || '见犯规码'}${pottedText} —— 罚 ${advance.penaltyPoints} 分给对手`,
        'error',
      );
      return;
    }

    if (judge.score > 0) {
      this.setMessage(
        `打进 +${judge.score} 分${advance.notes.length ? ' · ' + advance.notes.join('；') : ''}`,
        'info',
      );
      return;
    }

    this.setMessage(advance.notes.join('；') || '本杆未得分', 'warn');
  }

  /** 本地权威对局（自检探针用） */
  get localMatch(): LocalMatch | null {
    return this.match;
  }

  /** 第一人称控制器（自检探针 / 输入层用） */
  get firstPersonController(): FirstPersonController | null {
    return this.fpc;
  }

  /** 当前相机模式 */
  get cameraMode(): CameraModeValue {
    return this.camMode;
  }

  /** 切换相机模式（`V` 键与 `focusOnBalls()` 用） */
  setCameraMode(mode: CameraModeValue): void {
    this.camMode = mode;
    this.applyCameraMode();
  }

  private applyCameraMode(): void {
    if (!this.scene) return;
    /*
     * 观察模式强制显示球杆（渲染自检要看清杆的姿态）；
     * 回到 FPC 后交还给原版规则：`stateRatio === 0`（站立）就隐藏。
     */
    this.stick?.setForceVisible(this.camMode === CameraMode.OBSERVER);
    if (this.camMode === CameraMode.FPC && this.fpcCamera) {
      this.camera?.detachControl(this.canvas);
      this.scene.activeCamera = this.fpcCamera;
      return;
    }
    this.scene.activeCamera = this.camera;
    this.camera?.attachControl(this.canvas, true);
  }

  // ------------------------------------------------------------ HUD 状态

  /** 切回正常瞄准态时用（`main.ts` 装配摆位层时注入，见 `setPlacingSource`） */
  private placingSource: (() => boolean) | undefined;

  /** 塞位图的锁存结果（见 `hud.ts` 的 `latchSpin()`；拖动塞时才刷新） */
  private latchedSpin: LatchedSpin | null = null;

  // ------------------------------------------------------------ T2 对手球杆

  /** 对手那根杆（懒加载；加载失败就是 `null`，玩法不受影响） */
  /** 力度条（原版 `powerview`；见 `view/powerBar.ts`） */
  private powerBar: PowerBarHandle | null = null;

  /*
   * ---- 回放（原版 `replay` 控制器 / `replay-control`）----
   *
   * 回放对象 = **最近一杆**（`LocalMatch.lastTrace`，两人拿到的是同一杆），
   * 由玩家主动触发。回放期间：HUD 隐藏、球杆保留、物理停摆。
   */
  private replayPlayer: TracePlayer | null = null;
  private replayTrace: Trace | null = null;
  /** 慢动作（原版按住 S：`timeScale = .25`） */
  private replaySlomo = false;

  /** 回放机位：0 = 当前 FPC 机位，1 = 俯视全景（原版 `C` 切换机位） */
  private replayCamMode = 0;

  /** 入场飞入动效（原版 `_enterAnimation`；见 `view/introFly.ts`） */
  private intro: IntroFlyHandle | null = null;

  /** 入场飞行结束后回调（主菜单在那之后才显示） */
  private onIntroDone: (() => void) | null = null;

  /**
   * 入场飞完之后**停在原地**（原版行为）。
   *
   * ⚠️ 之前飞完立刻交还给 `applyFpcPose()` ⇒ 相机会"跳"回开球机位
   * （主人实测：动画播完又切到开局机位）。原版是停在那儿等玩家点模式。
   */
  private entryHold = false;

  /** 入场停留时的相机位姿（点模式后从这里补间到开球机位） */
  private entryPose: IntroFlyPose | null = null;

  /**
   * 对局输入是否启用（菜单 / 暂停 / ABOUT 期间为 false）。
   *
   * 🔴 主人实测：入场飞完后还停在主菜单，但台面上已经出现"手中球"标记与摆位提示。
   *    根因是手中球提示只看「轮到我 + inHandLevel」，不看「是否已进对局」。
   */
  private gameInputEnabled = false;

  /** 退出对局时把相机送回菜单机位的补间（原版 QUIT 会让视角退回） */
  private entryReturn: {
    t: number;
    dur: number;
    cx: number;
    cz: number;
    fromRadius: number;
    fromAngle: number;
    fromY: number;
    toRadius: number;
    toAngle: number;
    toY: number;
    fromLook: { x: number; y: number; z: number };
    toLook: { x: number; y: number; z: number };
  } | null = null;

  /**
   * 点模式后的"入场位 → 开球位"补间。
   *
   * ⚠️ 用**和入场同一套极坐标语言**（绕台中心的 radius/angle + `Power1.easeInOut`），
   * 而不是直线插值：原版从菜单进对局也有一次相机运动，观感和入场是一致的。
   */
  private playSettle: {
    t: number;
    dur: number;
    cx: number;
    cz: number;
    fromRadius: number;
    fromAngle: number;
    fromY: number;
    toRadius: number;
    toAngle: number;
    toY: number;
    fromLook: { x: number; y: number; z: number };
    toLook: { x: number; y: number; z: number };
  } | null = null;

  /**
   * 出杆后是否**抑制**力度条，直到玩家真正起身（`fpc.isAiming === false`）为止。
   *
   * 原版：`_onStickRendered` 里 `i = (1 - uiFactor) * renderedRatio`，而
   * `uiFactor = tipMotion.pullbackProgress` 在出杆后保持 1 ⇒ 力度条一直压住，
   * 直到下一次进入瞄准。我们这里用等价的显式标志，避免收杆瞬间闪一下。
   */
  private powerBarSuppressed = false;

  private remoteStick: StickHandle | null = null;
  /** 正在加载第二根杆（防止每帧重复发起） */
  private remoteStickLoading = false;

  /**
   * 诊断计数器（T2 排查用；`remoteAimInfo()` 会带出去）。
   *
   * 2026-11：主人报"出杆位置/动画不对"，而诊断脚本里 `remoteStick` 一直是 `null` ——
   * 光看结果分不清是"没收到姿态""判定不可见""加载失败"还是"根本没调渲染"。
   * 这四个计数一眼就能定位。
   */
  private otherStickStats = {
    /** 收到过多少次对手姿态 */
    aimPackets: 0,
    /** `tickRemoteStick()` 跑过多少帧 */
    ticks: 0,
    /** 其中"判定可见"的帧数 */
    visibleTicks: 0,
    /** `loadStick()` 发起次数 */
    loadCalls: 0,
    /** 加载成功（拿到 mesh）次数 */
    loadOk: 0,
    /** 加载失败/空句柄次数 */
    loadBad: 0,
    /** `render()` 被调用的次数 */
    renders: 0,
    /** `playOtherStroke()` 被调用次数 */
    strokes: 0,
  };

  /**
   * 对手姿态：`target` 是**收到的**（15 Hz 采样），`pose` 是**平滑后的**（每帧逼近）。
   * `null` = 还没收到过。
   */
  private remoteAim: {
    target: RemoteAimPose;
    pose: RemoteAimPose;
    active: boolean;
    fromSeat: number;
    receivedAtMs: number;
    /** STAND → AIM 的入场过渡比例（0..1，已缓动），就是 `StickPose.stateRatio` */
    stateRatio: number;
    /** 入场过渡的**线性**进度（0..1），用于套缓动曲线 */
    entryRaw: number;
    /** 是否正在播"他出杆"的动画（`beginStroke()` 之后、动画结束之前） */
    stroking: boolean;
    /** 出杆瞬间锁存的母球球心（动画期间用，避免跟着活球跑） */
    strokeCue: Vec3Like | null;
  } | null = null;

  /**
   * 上一帧的「是否轮到我」。
   *
   * 🔴 2026-11：用来检测 **true → false** 的下降沿 ⇒ 强制站起来。
   * 否则会出现：对手已经出杆、球在动，而休息方还蹲在瞄准姿态里（主人截图）。
   */
  private lastWasMyTurn: boolean | null = null;

  /** 上行：把本帧姿态交给 `main.ts`（它接到 `net.sendAimState()`） */
  private localAimSink: ((state: AimSnapshot) => void) | null = null;
  /** 上一次**发出去**的姿态与时刻（节流用，见 `net/aimThrottle.ts`） */
  private lastSentAim: AimSnapshot | null = null;
  private lastSentAimMs = 0;

  /** 上行诊断：累计发包数（排"为什么对手收不到"用） */
  private aimSentCount = 0;

  /**
   * 对手球杆的退场进度（1 = 完全显示，0 = 已收起）。
   *
   * 🔴 2026-11（主人报「击球完毕后没有退场动画，是直接消失的」）：
   * 原来一旦 `shouldShowRemoteAim()` 为假就立刻 `setEnabled(false)` ⇒ 硬切。
   * 现在先让 `stateRatio` 从当前值降到 0（0.6 s，杆会往站位方向收回），
   * 降到 0 之后才真正隐藏。
   */
  private remoteStickExit = 1;

  /** 探针：上行发包状态（调试面板显示） */
  localAimStats(): { sink: boolean; active: boolean; sent: number; lastSentAgeMs: number } {
    const active = this.fpc?.localState === FpcState.AIM;
    return {
      sink: this.localAimSink !== null,
      active,
      sent: this.aimSentCount,
      lastSentAgeMs: this.lastSentAimMs === 0 ? -1 : performance.now() - this.lastSentAimMs,
    };
  }

  /** 注册上行通道（`main.ts` 装配联机时注入） */
  setLocalAimSink(sink: ((state: AimSnapshot) => void) | null): void {
    this.localAimSink = sink;
    if (!sink) {
      this.lastSentAim = null;
      this.lastSentAimMs = 0;
    }
  }

  /**
   * 收到**对手**的瞄准姿态（`AIM_STATE` → 这里）。
   *
   * 只记状态，不碰渲染 —— 渲染在 `tickRemoteAim()` 里按帧平滑，
   * 这样即使网络抖一下，画面也是连续逼近而不是"跳一格"。
   */
  applyRemoteAim(data: {
    playerIndex?: number;
    active: boolean;
    aimYaw: number;
    aimPitch: number;
    spinSide: number;
    spinTop: number;
    power: number;
    cue: { x: number; z: number };
  }): void {
    const fromSeat = typeof data.playerIndex === 'number' ? data.playerIndex : -1;
    const target: RemoteAimPose = {
      aimYaw: data.aimYaw,
      aimPitch: data.aimPitch,
      power: data.power,
      spinSide: data.spinSide,
      spinTop: data.spinTop,
      cueX: data.cue.x,
      cueZ: data.cue.z,
    };
    // 第一次收到 ⇒ 直接对齐（否则杆会从原点一路飘过来）
    const pose = this.remoteAim?.pose ?? { ...target };
    this.otherStickStats.aimPackets++;
    const prev = this.remoteAim;
    /*
     * 🔴 2026-11 实测（`tools/_diag3.py`）：
     * 出杆方一旦离开 AIM 就会发一条 `active === false` 的姿态包，
     * 把刚由 `playOtherStroke()` 设成 true 的 `active` 又打回 false ⇒
     * ① 判定不可见 ⇒ `advanceStroke()` 不再被调用 ⇒ **动画卡在后拉第一帧**；
     * ② 杆按"站立位"画 ⇒ 主人看到的**位置不对**。
     * 所以：**出杆动画期间忽略姿态包**（只刷新时间戳，别让超时把它收走）。
     */
    /*
     * 🔴🔴 2026-11（主人关键观察："杆停在**开球点**、像是上次击球的位置"）：
     * 上面那条"出杆期间忽略姿态包"是**错的方向** —— 一旦 `stroking` 因为任何原因
     * 没被清掉（比如动画那几帧 `remoteStick` 还没加载好），`pose` 就永远冻在
     * **第一条**姿态包（= 开球点），后面所有包都被吃掉，杆就停在旧位置。
     *
     * 正确做法：**姿态永远跟着包走**（`target`/`pose` 照常更新），
     * 出杆期间唯一需要保护的是"别因为 `active=false` 而隐藏" ⇒ 只冻结 `active`。
     */
    const keepActive = prev?.stroking === true;
    this.remoteAim = {
      target,
      pose,
      active: keepActive || data.active === true,
      fromSeat,
      receivedAtMs: performance.now(),
      // 第一次出现 ⇒ 直接用满（不播入场）；从"没在瞄"变"在瞄" ⇒ 从 0 开始播入场
      stateRatio: prev ? (prev.active ? prev.stateRatio : 0) : 1,
      entryRaw: prev ? (prev.active ? prev.entryRaw : 0) : 1,
      stroking: prev?.stroking ?? false,
      strokeCue: prev?.strokeCue ?? null,
    };
  }

  /**
   * **他出杆了** —— 驱动"别人那根杆"的入场 + 击球动画（①，2026-11）。
   *
   * ## 为什么要自己播
   *
   * 之前只播了**球**的关键帧，杆停在"俯身瞄准"的最后一帧 ⇒ 观感是
   * 「杆一动不动，球突然飞出去」。原版里对手的杆是完整的两段动画：
   * ① 从站位**俯身入场**（`stateRatio` 0→1）；
   * ② **击球**（后拉 → 前送 → 随挥，`beginStroke()` + `advanceStroke()`）。
   *
   * ## 与关键帧的同步
   *
   * `beginStroke()` 返回的"物理延迟"是这组参数的**纯函数**（`docs/19` §10），
   * 服务端也算同一份 ⇒ 球在杆碰到它的那一刻才开始动，两边一致。
   *
   * @param shot 服务端夹取后的权威出杆参数
   * @param cue  出杆瞬间的母球球心
   */
  playOtherStroke(
    shot: { power: number; aimYaw: number; aimPitch: number; spinSide: number; spinTop: number },
    _cue: Vec3Like,
  ): void {
    const aim = this.remoteAim;
    if (!aim) return;
    /*
     * 🔴 2026-11（主人报「一播出杆动画杆的位置就变」）：
     * 这里原来把**球心也换成服务端 `data.cue`**，并把整个 `pose` 用 `shot` 覆盖一遍。
     * 出杆前杆跟的是"15 Hz 姿态包里的母球位置"（带平滑），出杆瞬间换成另一个来源，
     * 哪怕只差几毫米，杆也会**啪地挪一下**。
     *
     * ⇒ 出杆瞬间**只覆盖瞄准角 / 力度 / 塞**，球心继续用当前平滑姿态里的值
     *   （`aim.pose.cueX/cueZ`）；`data.cue` 只在"还没收到过姿态"时才当兜底。
     */
    const max = stickMaxTipOffset(
      getParams().ball.radius,
      STICK_SPECS.stickAlpha.tipRadius,
      STICK_SPECS.stickAlpha.buttRadius,
    );
    /*
     * 🔴 2026-11 最终修法（主人报「一播出杆动画杆的位置就变」，实测横向跳 500+ mm）：
     *
     * 之前每次都在"出杆瞬间换源"——换球心、换 yaw/pitch、换 stateRatio，每换一次杆就跳一次。
     * 彻底的做法：**渲染用的 `pose` 一个字段都不碰**，`shot` 参数只喂给 `beginStroke()`。
     * 出杆前与出杆中用的是同一份位姿 ⇒ 物理上不可能跳，动的只有 `leadingSpace`。
     */
    /*
     * 🔴 **必须**把入场进度顶回 1（2026-11 最终定位）：
     * `stick.ts` 的 `render()` 里网格位置是 **STAND↔AIM 的插值**，权重 `cx = f(stateRatio)`。
     * 出杆方离开瞄准时会先发一条 `active = false` 的姿态包 ⇒ `stateRatio` 被清 0
     * ⇒ 杆已经掉到"站位"（离母球约 0.5 m）上，出杆动画再从那儿开始 ⇒ 主人看到的横向跳变。
     * 出杆这一刻对手必然是俯身的，所以这里顶回 1 是**语义正确**的。
     */
    aim.stateRatio = 1;
    aim.entryRaw = 1;
    aim.strokeCue = {
      x: aim.pose.cueX,
      y: PLAY_AREA.position.y + (this.match?.cueBallState()?.radius ?? 0.02625),
      z: aim.pose.cueZ,
    };
    aim.stroking = true;
    aim.receivedAtMs = performance.now();

    this.otherStickStats.strokes++;
    const handle = this.remoteStick;
    if (!handle) return; // 还没加载出来 ⇒ 只播球的动画（退化为原行为，不会卡住）
    const ce = Math.cos(shot.aimPitch);
    const forward = {
      x: Math.cos(shot.aimYaw) * ce,
      y: -Math.sin(shot.aimPitch),
      z: Math.sin(shot.aimYaw) * ce,
    };
    const ballRadius = getParams().ball.radius;
    const tipRadius = STICK_SPECS.stickAlpha.tipRadius;
    void handle.beginStroke(
      {
        power: shot.power,
        touchSpeed: 0.5 + 11 * shot.power,
        slowDownDistance: slowDownDistance(shot.power, ballRadius, tipRadius, shot.aimPitch),
        tipRadius,
        ballRadius,
        kissDir: forward,
      },
      // ⚠️ 锁存球心用**渲染用的那个**（`aim.strokeCue`），与服务端 `data.cue` 解耦：
      //    实测两者不一致时杆会整根平移（`lockedCue` 是模块级变量，直接决定后续所有帧的几何基准）。
      aim.strokeCue,
    );
    void max;
  }

  /** 每帧：上行发送（节流）+ 下行平滑与渲染 */
  private tickRemoteAim(dt: number): void {
    this.pumpLocalAim();
    this.tickRemoteStick(dt);
  }

  /**
   * 轮次门：**不是我的回合就不许蹲着**。
   *
   * 只在 `isMyTurn` 的**下降沿**动手（`true → false`），避免每帧都调 `forceStand()`
   * 把"正常站起来"的过渡动画打断。
   */
  private enforceTurnGate(): void {
    const isMyTurn = this.match?.isMyTurn ?? false;
    const prev = this.lastWasMyTurn;
    this.lastWasMyTurn = isMyTurn;
    /*
     * 不是我回合却在摆位（手里球提示错给了休息方）⇒ 立刻退出去。
     * 不按"下降沿"判：启动时就可能是 false ⇒ 用"状态本身错了"当条件（取消是幂等的）。
     */
    if (!isMyTurn && (this.placingSource?.() ?? false)) {
      this.onCancelPlaceInHand?.();
      this.setMessage('手中球是对方的：等你回合再摆母球', 'info');
    }
    if (prev === true && isMyTurn === false) {
      this.fpc?.forceStand(this.match?.cueBallState() ?? null);
      // 顺手把"别人那根杆"的瞄准态收起来：主人报的「球在动、对手还蹲着」就是这里
      if (this.remoteAim) this.remoteAim.active = false;
    }
  }

  /** 上行：自己的姿态按 `shouldSendAimState()` 节流后交给 sink */
  private pumpLocalAim(): void {
    const sink = this.localAimSink;
    const match = this.match;
    const fpc = this.fpc;
    if (!sink || !match || !fpc) return;
    const cue = match.cueBallState();
    if (!cue) return;
    const state: AimSnapshot = {
      active: fpc.localState === FpcState.AIM,
      aimYaw: fpc.currentAimYaw,
      aimPitch: fpc.currentElevation,
      spinSide: fpc.sideSpin,
      spinTop: fpc.verticalSpin,
      power: fpc.currentPower,
      cueX: cue.x,
      cueZ: cue.z,
    };
    const now = performance.now();
    if (!shouldSendAimState(this.lastSentAim, state, now, this.lastSentAimMs)) return;
    this.lastSentAim = state;
    this.lastSentAimMs = now;
    this.aimSentCount++;
    sink(state);
  }

  /** 下行：平滑对手姿态 + 摆动第二根杆 */
  private tickRemoteStick(dt: number): void {
    this.otherStickStats.ticks++;
    const aim = this.remoteAim;
    if (!aim) return;
    /*
     * 🔴 2026-11（实测 `visible=0` 却仍能看到杆停在开球点）：
     * 显隐必须**每帧无条件**执行，且要放在所有分支之前 ——
     * 否则一旦走了别的 `return`，`setEnabled(false)` 就轮不到 ⇒ 网格带着旧位置一直画着。
     */
    const nowMs = performance.now();
    const visibleNow =
      aim.stroking ||
      shouldShowRemoteAim({
        active: aim.active,
        receivedAtMs: aim.receivedAtMs,
        nowMs,
        hotseat: this.match?.hotseat ?? true,
        fromSeat: aim.fromSeat,
        mySeat: this.match?.mySeat ?? 0,
      });
    /*
     * 退场过渡：不再"瞬间消失"（见 `remoteStickExit` 的注释）。
     * `REMOTE_EXIT_SECONDS` 取 0.6 s —— 比入场（1.2 s）快，符合"收杆"的手感。
     */
    if (visibleNow) {
      this.remoteStickExit = 1;
    } else {
      this.remoteStickExit = Math.max(0, this.remoteStickExit - dt / REMOTE_EXIT_SECONDS);
    }
    const shown = visibleNow || this.remoteStickExit > 0;
    this.remoteStick?.mesh?.setEnabled(shown);

    const alpha = smoothingAlpha(dt);
    aim.pose = stepRemoteAim(aim.pose, aim.target, alpha);

    /*
     * 入场过渡：**与本地俯身完全同一个参数**（`FPC_TUNING.stateTweenSeconds` = 1.2 s）
     * 并套同一条缓动曲线 —— 主人实测「入场太快、且与对手视角不同步」就是这里。
     */
    if (aim.active && aim.entryRaw < 1) {
      aim.entryRaw = Math.min(1, aim.entryRaw + dt / FPC_TUNING.stateTweenSeconds);
      aim.stateRatio = easeInOutRatio(aim.entryRaw);
    }

    /*
     * 出杆动画期间**强制可见**：杆已经动了，就不该因为"对方不瞄了"而中途消失。
     * （正常瞄准时仍按 `shouldShowRemoteAim()` 的四条判定。）
     */
    const visible = shown;

    /*
     * 🔴 出杆动画必须**无条件推进**（放在"可见性"判断之前）。
     *
     * 2026-11（主人报「第二轮瞄准时对手杆位置错、击球瞬间才跳回母球」）：
     * 原来这一句在 `visible` 判断之后，某帧一旦判定不可见就提前 `return`
     * ⇒ `advanceStroke()` 永不调用 ⇒ `stroking` 永远为真
     * ⇒ `applyRemoteAim()` 的"出杆期间忽略姿态包"把后续所有姿态都吃掉
     * ⇒ 姿态冻在上一杆，直到下一杆开始才纠正。
     */
    if (aim.stroking) {
      const handle0 = this.remoteStick;
      const cue = aim.strokeCue ?? this.match?.cueBallState() ?? null;
      if (!handle0 || !cue) {
        aim.stroking = false; // 没有杆/没有球 ⇒ 直接结束，避免永久卡住
      } else {
        const still = handle0.advanceStroke(dt, cue, getParams().ball.radius);
        if (!still) {
          aim.stroking = false;
          /*
           * 🔴🔴 2026-11 最终真凶（主人第二轮数据：`packetCue=(0.8868,0.2862)` 但
           * `otherStickMesh=(0.4548,-0.4323)` = 上一次击球时的母球位置）：
           * `stick.ts` 的 `render()` 用的是它**内部**的 `lockedCue`
           * （`const base = lockedCue ?? pose.cue`），只在 `resetStroke()` 里清。
           * 我只清了 gview 侧的 `aim.strokeCue`，`lockedCue` 仍残留
           * ⇒ 之后每帧都按"上次出杆的球心"算位置（= 偏移到上次击球位置），
           * 直到下一次 `beginStroke()` 重新锁存才跳回母球（= 击球瞬间才回来）。
           */
          handle0.resetStroke();
          /*
           * 🔴🔴 2026-11 真凶：出杆结束后**必须**清掉锁存球心。
           * 否则后续每一帧渲染都用它（`remoteStickPose(…, lockedCue)`）⇒
           * 杆永远画在**上一次击球的位置**；直到下一次 `playOtherStroke()`
           * 把它更新成当前母球 ⇒ 出现"击球瞬间才跳回母球"的现象。
           */
          aim.strokeCue = null;
        }
      }
      // 兜底：动画不可能超过 3 s（正常 0.3–0.6 s）
      if (aim.stroking && performance.now() - aim.receivedAtMs > 3000) aim.stroking = false;
    }

    if (!visible) {
      /*
       * 🔴 2026-11（主人第二轮"杆偏离"的真凶）：
       * 这里原来仍然给杆喂 **STAND 位姿**（`stateRatio = 0`）再 `render()`，
       * 而实测 `distToCue = 1.06 m` —— 说明那根杆**并没有被隐藏**，
       * 而是画在了"站位"上（看起来就是一根停在台边的杆）。
       * ⇒ 不可见时**直接禁用网格**，一个像素都不画。
       */
      this.remoteStick?.mesh?.setEnabled(false);
      return;
    }
    this.remoteStick?.mesh?.setEnabled(true);
    this.otherStickStats.visibleTicks++;
    /*
     * 🔴 2026-11（主人报「一播出杆动画杆的位置就变」，实测跳 498 mm）：
     * 根因是 `stick.ts` 的 `let lockedCue` 是**模块级**变量 —— `loadStick()` 调两次会共享
     * 同一份状态（mesh 也可能被复用），于是"自己那根杆"和"对手那根杆"抢同一份几何，
     * 出杆瞬间位置来回跳。
     *
     * ⇒ **不建第二根杆**：等待时自己那根杆本来就不可见（`stateRatio === 0`），
     *   直接把这一根拿来画对手的位姿即可，零共享冲突。
     */
    const handle = this.remoteStick;
    if (!handle || !handle.mesh) {
      this.loadRemoteStick();
      return;
    }
    const cueNow = aim.stroking ? aim.strokeCue : null;
    /*
     * 🔴 2026-11（主人报「第二轮瞄准时对手杆偏离、击球瞬间跳回母球」）：
     * `render()` 的网格位置是 **STAND↔AIM 按 `stateRatio` 插值**，而那个 STAND 位姿是我们
     * 猜的站位点（母球后方 0.66 m、眼高 1.7 m）—— 只要 `stateRatio` 没走满，杆就画在错位置；
     * 出杆时 `stateRatio` 被顶回 1 ⇒ 瞬间跳回母球。
     * ⇒ 别人那根杆**永远按 AIM 位姿画**（`stateRatio = 1`），`active` 只控制显隐。
     */
    handle.render(this.remoteStickPose(aim.pose, aim.stateRatio * this.remoteStickExit, cueNow));
    this.otherStickStats.renders++;
  }

  /** 第二次懒加载（失败就彻底放弃：`remoteStickLoading` 保持 true，不会每帧重试） */
  /**
   * 懒加载"别人那根杆"（**独立 mesh**，与玩家自己那根互不影响）。
   *
   * ⚠️ 加载失败/空句柄时把 `remoteStickLoading` 放回去，允许下次可见时重试 ——
   *    2026-11 踩过：原来在检查 `scene` 之前就置了 true，遇到空场景直接退出 ⇒
   *    永久放弃加载，对手那根杆从来不存在。
   */
  private loadRemoteStick(): void {
    if (this.remoteStickLoading) return;
    const scene = this.scene;
    if (!scene) return;
    this.remoteStickLoading = true;
    this.otherStickStats.loadCalls++;
    void loadStick(scene, { lightProbeManager: this.lightProbes })
      .then((handle) => {
        /*
         * 🔴 2026-11（主人实测：转动 P1 视角，P2 画面上那根杆**跟着转** ⇒ 它确实是"对手杆"）：
         * 但面板同时显示 `meshEnabled=0` ⇒ 场景里存在**第二根**对手杆网格。
         * 成因：`loadStick()` 每次 `ImportMesh` 都新建网格；加载失败重试时旧网格
         * 仍留在场景里继续渲染，而 `this.remoteStick` 只指向最新那根。
         * ⇒ 换手时把旧网格 **dispose** 掉（否则它会永远停在最后一次的位姿上）。
         */
        const prevMesh = this.remoteStick?.mesh;
        if (prevMesh && prevMesh !== handle.mesh) prevMesh.dispose();
        this.remoteStick = handle;
        if (!handle.mesh) {
          this.otherStickStats.loadBad++;
          this.remoteStickLoading = false;
        } else {
          this.otherStickStats.loadOk++;
        }
      })
      .catch(() => {
        this.otherStickStats.loadBad++;
        this.remoteStickLoading = false;
      });
  }

  /** 把（平滑后的）对手姿态翻译成 `StickPose` */
  private remoteStickPose(
    pose: RemoteAimPose,
    stateRatio: number,
    lockedCue: Vec3Like | null = null,
  ): StickPose {
    /*
     * 🔴 2026-11（主人报「出杆时杆一下飞出去、没有动画」）：
     * 这里原来写死 `STROKE_ANIM.restLead` ⇒ 后拉 → 前送 → 随挥**全被抹掉**，
     * 画面只剩"球突然飞走"。必须吃球杆自己的动画值（与本地 `render()` 同一口径，
     * 见 `gview` 本地路径的注释：不要按 `stroking` 门控，随挥终点就该停在那儿）。
     */
    const leadingSpace = this.remoteStick?.leadingSpace ?? STROKE_ANIM.restLead;
    const cue = lockedCue
      ? { x: lockedCue.x, y: lockedCue.y, z: lockedCue.z }
      : {
          x: pose.cueX,
          y: PLAY_AREA.position.y + (this.match?.cueBallState()?.radius ?? 0.02625),
          z: pose.cueZ,
        };
    const max = stickMaxTipOffset(
      this.match?.cueBallState()?.radius ?? 0.02625,
      STICK_SPECS.stickAlpha.tipRadius,
      STICK_SPECS.stickAlpha.buttRadius,
    );
    /*
     * 🔴 2026-11（主人报「一播出杆动画杆的位置就变」，实测横向跳 501 mm）：
     * 这里原来把 `body` 填成**母球自己**、`side` 填成 `(0,0,1)` —— 那是**占位值**。
     * `render()` 在 `stateRatio < 1`（STAND↔AIM 过渡）时会用它们做插值，
     * 于是"杆从半米外飞过来"。
     *
     * ⇒ 按 `fpc` 的口径算真实值：
     *  - `side` = 水平右向量 `(−sin yaw, 0, cos yaw)`（与 `fpc.stanceAxes()` 同一条公式）；
     *  - `body` = 站位眼点：沿瞄准方向后退约 0.66 m、抬到站立眼高。
     */
    /*
     * 🔴 2026-11（主人报「入场动画没了 / 杆偏离」的两难）：
     * `render()` 的入场是 **STAND 位姿 → AIM 位姿** 的插值，而 STAND 位姿由 `body`/`side` 决定。
     * 之前把 `body` 放在"球后 0.66 m、眼高 1.7 m"（猜的站位）⇒ 入场一开始杆就在 1 m 外，
     * 看起来就是"偏离"；我后来干脆取消插值 ⇒ 入场动画消失。
     *
     * ⇒ 折中：`body` 就放在**球后 0.55 m、球的高度**。入场的观感是"杆从球后方平着送进来"，
     *   既有过渡，又不会跑到台边。
     */
    const forward = { x: Math.cos(pose.aimYaw), z: Math.sin(pose.aimYaw) };
    const body = {
      x: cue.x - forward.x * BODY_BACK_OFFSET,
      y: cue.y,
      z: cue.z - forward.z * BODY_BACK_OFFSET,
    };
    return {
      cue,
      body,
      side: { x: -Math.sin(pose.aimYaw), y: 0, z: Math.cos(pose.aimYaw) },
      aimYaw: pose.aimYaw,
      elevation: pose.aimPitch,
      stateRatio,
      leadingSpace,
      spin: { z: -pose.spinSide * max, y: pose.spinTop * max },
      /*
       * 🔴 2026-11（主人报「等待方画面里对手杆会穿模，击球方正常」）：
       * 本地那根杆喂了 `balls`（除母球外的活球），避让求解器才会躲球；
       * 这里之前**没喂** ⇒ `solveStickConstraint` 的 `others` 恒为空
       * ⇒ 对手那根杆直接穿过球。两边用的是同一份球位，直接照本地口径喂进去。
       */
      balls: this.match
        ? this.match.world.balls
            .filter((b) => b.number !== 0 && b.active)
            .map((b) => ({ position: b.position, radius: b.radius }))
        : [],
    };
  }

  /**
   * 注入「当前是否摆位态」的只读来源。
   *
   * 摆位逻辑住在 `view/placeBall*.ts`（由 `main.ts` 装配），`GView` **不持有**它——
   * 这个回调只是让 `hudState()` 能如实报出 `placing`，从而让 HUD 文案与探针
   * （`__pcol.api.hudState()`）看到同一份真相。
   */
  setPlacingSource(source: (() => boolean) | undefined): void {
    this.placingSource = source;
  }

  /**
   * 探针：对手球杆当前的状态（E2E / 自检用）。
   *
   * `visible` 用的是与 `tickRemoteStick()` **同一个判定函数**（`shouldShowRemoteAim()`），
   * 所以"探针说可见"就等于"画面上真的会画出来"。
   */
  /** 探针/调试面板用：对手那根杆的网格世界坐标（没有杆时 `null`） */
  /** 探针：场景里**所有**球杆网格（名字 + 是否启用 + y），用来抓"多出来的残留网格" */
  stickMeshes(): { name: string; enabled: boolean; x: number; z: number }[] {
    const scene = this.scene;
    if (!scene) return [];
    return scene.meshes
      .filter((m) => /stick/i.test(m.name))
      .map((m) => ({
        name: m.name,
        enabled: m.isEnabled(),
        x: m.position.x,
        z: m.position.z,
      }));
  }

  /**
   * 开关**对局输入**（菜单 / 暂停 / ABOUT 期间关掉）。
   *
   * 关掉时：手中球提示不再触发、台面上的手中球标记与摆位预览都不显示。
   * 原版这些界面打开时整层游戏输入也是关的。
   */
  setGameInputEnabled(enabled: boolean): void {
    if (this.gameInputEnabled === enabled) return;
    this.gameInputEnabled = enabled;
    if (!enabled) {
      this.respotIcons?.hideMarker();
      this.aimOverlay?.setVisible(false);
    }
  }

  /** 探针：对局输入是否启用 */
  get inputEnabled(): boolean {
    return this.gameInputEnabled;
  }

  /**
   * 退出对局：相机从当前机位运动回**菜单机位**（半径 3.1 m / −70° / 看向台心）。
   *
   * 原版 QUIT 后视角会自己退回菜单，这里用与入场相同的极坐标 + `Power1.easeInOut`。
   */
  returnToEntry(duration = 1.4): void {
    const cam = this.fpcCamera;
    const from = this.entryPose;
    if (!cam) return;
    const cx = PLAY_AREA.position.x;
    const cz = PLAY_AREA.position.z;
    // 起点取**当前相机**（可能已经俯身/移动），终点是固定的菜单机位
    const current: IntroFlyPose = {
      x: cam.position.x,
      y: cam.position.y,
      z: cam.position.z,
      lookAtX: from ? from.lookAtX : cx,
      lookAtY: from ? from.lookAtY : PLAY_AREA.position.y,
      lookAtZ: from ? from.lookAtZ : cz,
    };
    const fromRadius = Math.hypot(current.x - cx, current.z - cz);
    const fromAngle = Math.atan2(current.x - cx, current.z - cz);
    const toRadius = 3.1;
    const toAngle = (-70 / 180) * Math.PI;
    this.entryReturn = {
      t: 0,
      dur: Math.max(0.2, duration),
      cx,
      cz,
      fromRadius,
      fromAngle,
      fromY: current.y,
      toRadius,
      toAngle,
      toY: this.fpc?.pose.eye.y ?? 1.62,
      fromLook: { x: current.lookAtX, y: current.lookAtY, z: current.lookAtZ },
      toLook: { x: cx, y: PLAY_AREA.position.y + 0.02, z: cz },
    };
  }

  /** 探针：是否正在"退回菜单机位" */
  get returningToMenu(): boolean {
    return this.entryReturn !== null;
  }

  /**
   * 直接把"眼睛 + 注视点"写成相机位姿（rotation 口径，和 `applyFpcPose` 一致）。
   *
   * ⚠️ `lockedTarget` 必须保持 `null`：否则 Babylon 的 `_getViewMatrix` 会
   * 用 `setTarget()` 把 `rotation` 覆盖回去（见 `applyFpcPose` 的注释）。
   */
  private writeCameraPose(
    eye: { x: number; y: number; z: number },
    look: { x: number; y: number; z: number },
  ): void {
    const cam = this.fpcCamera;
    if (!cam) return;
    cam.lockedTarget = null;
    cam.position.set(eye.x, eye.y, eye.z);
    const rot = lookAtRotation(eye, look);
    cam.rotation.x = rot.x;
    cam.rotation.y = rot.y;
    cam.rotation.z = rot.z;
  }

  private applyEntryPose(pose: IntroFlyPose): void {
    this.writeCameraPose(pose, { x: pose.lookAtX, y: pose.lookAtY, z: pose.lookAtZ });
  }

  /** 入场停留中（主菜单显示、相机不动） */
  get introHolding(): boolean {
    return this.entryHold;
  }

  /**
   * 点了模式：从入场停留位运动到开球机位（原版点 START 之后的那段移动）。
   *
   * 终点取**当前 FPC 位姿**（站立眼高 + 看向母球），插值结束后交给 `applyFpcPose()`。
   */
  beginPlayTransition(duration = 0): void {
    const from = this.entryPose;
    if (!from || !this.fpc) {
      /*
       * 兜底：没有入场停留位姿（例如入场被跳过、或老页面残留状态）时，
       * **必须**解除停留，否则相机会被永久冻在入场机位 ——
       * 表现就是"鼠标拖动不了视角"。
       */
      this.entryHold = false;
      return;
    }
    const to = this.fpc.pose;
    // 绕台中心的极坐标（和入场同一套参数）
    const cx = PLAY_AREA.position.x;
    const cz = PLAY_AREA.position.z;
    const fromRadius = Math.hypot(from.x - cx, from.z - cz);
    const fromAngle = Math.atan2(from.x - cx, from.z - cz);
    const toRadius = Math.hypot(to.eye.x - cx, to.eye.z - cz);
    const toAngle = Math.atan2(to.eye.x - cx, to.eye.z - cz);
    /*
     * 时长：沿用入场的原版公式（角度差 + 距离差），但给一个 1.2 s 的下限，
     * 否则菜单里点到开球位的角度差很小、几乎看不出运动。
     */
    const auto = Math.max(1.2, introDuration(fromRadius, fromAngle) + 0.4);
    this.playSettle = {
      t: 0,
      dur: duration > 0 ? duration : auto,
      cx,
      cz,
      fromRadius,
      fromAngle,
      fromY: from.y,
      toRadius,
      toAngle,
      toY: to.eye.y,
      fromLook: { x: from.lookAtX, y: from.lookAtY, z: from.lookAtZ },
      toLook: { x: to.lookAt.x, y: to.lookAt.y, z: to.lookAt.z },
    };
  }

  /**
   * 开始入场飞入（原版 `_enterAnimation`）。
   *
   * `from` 一般是"加载完成时相机所在的位置"（观察机位 / 默认机位），
   * 目标由原版公式固定：半径 3.1 m、角度 -70°、眼高 `eyeHeight`、看向球台中心。
   */
  startIntro(): void {
    /*
     * 起点 = 原版的 **`camInitialPosition`**（`reverse/bundles/1.chunk.js` 里
     * tiger-club 场景配置写死的 `{x:-4.5, y:1.7, z:5}`），看向球台中心。
     *
     * ⚠️ 之前用"当前相机位"当起点是错的：场景加载完相机已经在台边，
     * 极坐标半径/角度与终点几乎相同 ⇒ 补间几乎不动（主人反馈"入场运动没做/和原版不同"）。
     */
    const from: IntroFlyPose = {
      x: -4.5,
      y: 1.7,
      z: 5,
      lookAtX: PLAY_AREA.position.x,
      lookAtY: PLAY_AREA.position.y,
      lookAtZ: PLAY_AREA.position.z,
    };
    this.intro = createIntroFly({
      from,
      lookAt: { x: PLAY_AREA.position.x, y: PLAY_AREA.position.y + 0.02, z: PLAY_AREA.position.z },
      eyeHeight: this.fpc?.pose.eye.y ?? 1.62,
    });
  }

  /** 入场飞行结束后执行一次（主菜单在那之后才显示） */
  setIntroDoneHandler(handler: (() => void) | null): void {
    this.onIntroDone = handler;
  }

  /** 探针：是否还在入场飞行中 */
  get introActive(): boolean {
    return this.intro !== null && !this.intro.complete;
  }

  /** 探针：入场飞行进度 0..1 */
  get introProgress(): number {
    return this.intro ? this.intro.progress : 1;
  }

  /** 探针：对手杆网格当前是否启用 */
  otherStickMeshEnabled(): boolean | null {
    const m = this.remoteStick?.mesh;
    return m ? m.isEnabled() : null;
  }

  otherStickMeshPosition(): { x: number; y: number; z: number } | null {
    const mesh = this.remoteStick?.mesh;
    if (!mesh) return null;
    const p = mesh.position;
    return { x: p.x, y: p.y, z: p.z };
  }

  remoteAimInfo(): {
    visible: boolean;
    fromSeat: number;
    active: boolean;
    ageMs: number;
    pose: RemoteAimPose | null;
    stats: {
      aimPackets: number;
      ticks: number;
      visibleTicks: number;
      loadCalls: number;
      loadOk: number;
      loadBad: number;
      renders: number;
      strokes: number;
      hasStick: boolean;
      hasMesh: boolean;
      stroking: boolean;
      stateRatio: number;
      entryRaw: number;
      leadingSpace: number;
      /** 杆轴到其它球的最小间隙（米；<0 表示穿模） */
      minGap: number | null;
    };
  } | null {
    const aim = this.remoteAim;
    if (!aim) return null;
    const now = performance.now();
    return {
      visible: shouldShowRemoteAim({
        active: aim.active,
        receivedAtMs: aim.receivedAtMs,
        nowMs: now,
        hotseat: this.match?.hotseat ?? true,
        fromSeat: aim.fromSeat,
        mySeat: this.match?.mySeat ?? 0,
      }),
      fromSeat: aim.fromSeat,
      active: aim.active,
      ageMs: now - aim.receivedAtMs,
      pose: aim.pose,
      stats: {
        ...this.otherStickStats,
        hasStick: this.remoteStick !== null,
        hasMesh: this.remoteStick?.mesh != null,
        stroking: aim.stroking,
        stateRatio: aim.stateRatio,
        entryRaw: aim.entryRaw,
        leadingSpace: this.remoteStick?.leadingSpace ?? 0,
        minGap: (() => {
          /*
           * 杆轴 = 从杆头（母球表面外 0.046 m）沿瞄向反方向延伸 1.46 m。
           * 对每颗活球算"球心到轴线的距离 − 球半径 − 杆半径(取最粗 0.015)"，
           * 取最小值。负值 ⇒ 杆穿球（主人报的穿模就是这个）。
           */
          const pose = this.remoteAim?.pose;
          if (!pose || !this.match) return null;
          const cue = this.match.cueBallState();
          if (!cue) return null;
          const dx = Math.cos(pose.aimYaw);
          const dz = Math.sin(pose.aimYaw);
          const tipX = cue.x - dx * 0.046;
          const tipZ = cue.z - dz * 0.046;
          const LEN = 1.46;
          let best: number | null = null;
          for (const b of this.match.world.balls) {
            if (b.number === 0 || !b.active) continue;
            const px = b.position.x - tipX;
            const pz = b.position.z - tipZ;
            const t = Math.max(0, Math.min(LEN, px * -dx + pz * -dz));
            const cx = tipX - dx * t;
            const cz = tipZ - dz * t;
            const d = Math.hypot(b.position.x - cx, b.position.z - cz) - b.radius - 0.015;
            if (best === null || d < best) best = d;
          }
          return best;
        })(),
      },
    };
  }

  /** 把当前状态打包成 HUD 要的形状（`view/hud.ts` 只读它） */
  hudState(): HudState {
    const fpc = this.fpc;
    const match = this.match;
    const state: FpcStateValue = fpc?.localState ?? FpcState.STAND;
    const isMyTurn = match?.isMyTurn ?? false;
    const phase = match?.phase ?? MatchPhase.READY;
    const frame = match?.frame;

    /*
     * ---- 塞位图显示「物理真正打到的塞位」（P0，2026-11）----
     *
     * 贴库/贴球时 `solveStickGeom` 会把杆抬起十几度，玩家拖的「低杆」在球面上实际打到的
     * 点可能翻到上方（实测贴右库拖 vert = −1 实际是 +1.40）。物理冲量由 `kissPoint` 决定，
     * 所以**塞位图必须显示这个点**，否则就是"图上是低杆、打出来不是"。
     * 站立态（没有杆）时退回玩家输入的原始值。
     */
    const rawSide = fpc?.sideSpin ?? 0;
    const rawVertical = fpc?.verticalSpin ?? 0;
    const measured = ((): { side: number; vertical: number } | null => {
      const constraint = this.stick?.constraint;
      const cue = this.match?.cueBallState();
      if (!fpc || !constraint || !cue) return null;
      const kiss = stickKiss(
        { x: cue.x, y: cue.y, z: cue.z },
        constraint.tip,
        constraint.support,
        cue.radius,
        STICK_SPECS.stickAlpha.tipRadius,
      );
      return fpc.effectiveSpinFromKiss(kiss, { x: cue.x, y: cue.y, z: cue.z });
    })();
    /*
     * 🔴 **锁存**（见 `hud.ts` 的 `latchSpin()`）：`measured` 每帧都在变（几何随瞄准变），
     * 但塞位图只在**玩家拖动塞的那一刻**取一次 ⇒ 之后瞄准/走位都不会让圆点漂。
     */
    this.latchedSpin = latchSpin(this.latchedSpin, rawSide, rawVertical, measured);
    const effectiveSpin = this.latchedSpin;

    return {
      // 观察相机下隐藏 HUD（理由见 `view/hud.ts` 的 `HudState.visible`）
      visible: this.camMode === CameraMode.FPC,
      fpcState: state,
      squatted: fpc?.isSquatting ?? false,
      power: fpc?.currentPower ?? 0,
      sideSpin: effectiveSpin?.side ?? fpc?.sideSpin ?? 0,
      verticalSpin: effectiveSpin?.vertical ?? fpc?.verticalSpin ?? 0,
      elevationDeg: ((fpc?.currentElevation ?? 0) * 180) / Math.PI,
      isMyTurn,
      // 本地热座（单机默认）：谁轮到现在，本地就操控谁（见 localMatch.ts 文件头）
      hotseat: match?.hotseat ?? true,
      placing: this.placingSource?.() ?? false,
      canShoot:
        (fpc?.canSubmitShot(isMyTurn) ?? false) &&
        phase === MatchPhase.READY &&
        this.pendingShot === null &&
        !(this.stick?.stroking ?? false),
      phase,
      ballOnText: describeBallOn(match?.ballOnMask ?? 0),
      scores: [frame?.players[0]?.score ?? 0, frame?.players[1]?.score ?? 0],
      currentBreak: frame?.players[frame.playerIndex]?.break ?? 0,
      playerIndex: frame?.playerIndex ?? 0,
      mySeat: match?.mySeat ?? 0,
      /*
       * 🔴 2026-11（主人报「P1 开着球，P2 那边却有手中球提示」）：
       * 协议里的 `GAME_STATE.inHand` 是**单个数字**（"当前该击球的人是否手中球"），
       * 两个客户端都会读到它 ⇒ 必须按"是不是轮到我"过滤，否则休息方也会显示 `IN HAND`。
       */
      inHand: (match?.isMyTurn ?? false) && (match?.inHand ?? false),
      message: this.lastMessage,
      messageKind: this.lastMessageKind,
    };
  }

  /** 最近一条给 HUD 的提示（出杆/判罚） */
  private lastMessage: string | null = null;
  private lastMessageKind: HudState['messageKind'] = 'info';

  /** 设置 HUD 提示（`main.ts` 与一杆结束的回调都会调它） */
  setMessage(message: string | null, kind: HudState['messageKind'] = 'info'): void {
    this.lastMessage = message;
    this.lastMessageKind = kind;
  }

  /**
   * 把球杆摆到开球前的姿态。
   *
   * ⚠️ 现在球杆由 `tickAim()` **每帧**按「FPC 角度 + 站立位姿」重摆
   * （见 `stick.render()` 的注释）。场景刚加载完、FPC 还没建时，
   * 这里先把杆强制显示出来，画面里至少能看到一根杆。
   */
  private aimStickAtOpeningPose(): void {
    this.stick?.setForceVisible(true);
  }

  /**
   * 移动观察相机（**调试/自检专用**）。
   *
   * 存在的理由：`tools/smoke_render.py` 需要在**同一个页面**里从不同距离取景
   * （远景看整体、特写看球的颜色与球杆姿态）。没有这个入口，
   * 自检就只能靠「整个画面有没有变黑」这一个粗判据，看不清细节对不对。
   *
   * @param target 注视点
   * @param radius 相机到注视点的距离
   * @param alpha 水平角（弧度）
   * @param beta 垂直角（弧度）
   */
  setCameraPose(target: BabylonNS.Vector3, radius: number, alpha?: number, beta?: number): void {
    const cam = this.camera;
    if (!cam) return;
    cam.setTarget(target);
    cam.radius = radius;
    if (alpha !== undefined) cam.alpha = alpha;
    if (beta !== undefined) cam.beta = beta;
  }

  /**
   * 把相机对准整张球台（自检特写用）。
   *
   * ⚠️ 两个都踩过的坑：
   * 1. **不要正对母球后方**——那里正是球杆占的位置，相机会钻进杆身里
   *    （拍出过一张「只有一根黑杆」的特写）；
   * 2. **不要用太小的半径**——半径小了只看得到半张台，母球与球杆会出画。
   *    这里按「整张台 + 母球 + 红球堆都在画面内」取景。
   *
   * ## M4a 补充：这个方法会**强制切到观察相机**
   *
   * 理由：它是**渲染取证入口**——`tools/smoke_render.py --closeup` 与
   * `tools/sample_colors.py` 的台呢/木框定量比对都建立在「这个固定机位」上。
   * M4a 之后默认相机变成 FPC（贴着台面的低视角），若这里不改相机，
   * 特写图会变法，与基准截图的 ΔRGB 对比立刻失效——
   * 那是把「相机变了」误读成「材质退化了」。所以：
   *
   * ```
   * focusOnBalls()  ⇒  camMode = OBSERVER（机位与 M1-2 完全一致）
   *                    stick 强制可见（一帧里要看清球杆姿态）
   * ```
   */
  focusOnBalls(radius = 2.7): void {
    this.setCameraMode(CameraMode.OBSERVER);
    // 取证需要看到球杆姿态；游戏内 STAND 是看不到杆的（原版 `Ei.render` 的规则）
    this.stick?.setForceVisible(true);
    const target = vec3(PLAY_AREA.position.x, PLAY_AREA.position.y + 0.05, PLAY_AREA.position.z);
    // 从球台一角斜俯视，一帧里同时看到母球、彩球、红球堆与整根球杆
    this.setCameraPose(target, radius, Math.PI * 1.25, Math.PI / 3.2);
  }

  /**
   * 建一个绕桌观察相机。
   *
   * ## 为什么 M1-1 用 `ArcRotateCamera` 而不是原版的 FPC
   *
   * 原版是**第一人称绕桌行走 + 蹲下瞄准**（docs/05 §4.4），复刻版必须保留
   * （它已经以「相机与回合解耦」的形式写进 `view/fpc.ts` 的骨架）。
   *
   * 但 M1-1 的目的是「确认场景能加载、贴图能解析」——此时用轨道相机
   * 能一键绕到任意角度检查几何与贴图，比第一人称快得多。
   * **FPC 在 M4a 接上，接口已经预留好（`view/fpc.ts`）。**
   *
   * 初始视角取 `CAMERA.initialPosition`（原版相机初始位置），
   * 注视台面中心——这样第一眼看到的就是原版的开场构图。
   */
  private createOrbitCamera(scene: BabylonNS.Scene): BabylonNS.ArcRotateCamera {
    const target = vec3(PLAY_AREA.position.x, PLAY_AREA.position.y, PLAY_AREA.position.z);
    const cam = new BABYLON.ArcRotateCamera(
      'orbit-camera',
      -Math.PI / 2,
      Math.PI / 2.6,
      4.5,
      target,
      scene,
    );

    cam.setPosition(
      vec3(CAMERA.initialPosition.x, CAMERA.initialPosition.y, CAMERA.initialPosition.z),
    );
    cam.setTarget(target);

    // 与原版一致的投影参数（docs/05 §4.1）
    cam.fov = CAMERA.fov;
    cam.minZ = CAMERA.minZ;

    // 操作与限制：别让玩家把相机拖进桌子里或跑到无限远
    cam.attachControl(this.canvas, true);
    cam.lowerRadiusLimit = 0.8;
    cam.upperRadiusLimit = 12;
    cam.wheelDeltaPercentage = 0.01;
    cam.panningSensibility = 0; // M1-1 先禁掉平移，避免转着转着迷失方向

    return cam;
  }

  // ------------------------------------------------------------ 联机：播放与出杆

  /** 是否联机模式（服务端权威） */
  get onlineMode(): boolean {
    return this.online;
  }

  /** 关键帧播放进度 0..1（探针 / 调试面板） */
  get playbackProgress(): number {
    return this.player.progress;
  }

  /** 是否正在播放关键帧 */
  get isPlayingTrace(): boolean {
    return this.player.isPlaying;
  }

  /** 已提交一杆、正在等服务端结果 */
  get waitingForServer(): boolean {
    return this.awaitingServer;
  }

  /**
   * 进入联机模式（收到 `WELCOME` 后调一次）。
   *
   * 三件事，顺序不能乱：
   * 1. **关掉本地权威**：物理在服务端，本地再算一份就会分叉；
   * 2. **切固定座位**：`hotseat=false` + `mySeat`，这样 `isMyTurn` 判据才对
   *    （否则本地热座会给对手也发杆）；
   * 3. **接上出杆通道**：之后的出杆只发消息，不再本地 `shoot()`。
   */
  enterOnline(options: { seat: number; submitShot: (params: ShotParams) => void }): void {
    const match = this.match;
    if (!match) return;
    this.online = true;
    this.shotSubmitter = options.submitShot;
    match.setAuthorityEnabled(false);
    match.setHotseat(false);
    match.setMySeat(options.seat);
    /*
     * 🔴 2026-11（主人报「P1 开完球，P2 那边却有手中球提示」）：
     * `LocalMatch` 构造函数里给的「开局 D 区手中球」是**单机**用的；
     * 联机时权威在服务端，客户端在收到第一条 `GAME_STATE` 之前会短暂"自带手中球"
     * ⇒ 休息方的 HUD 会显示 `PLACING BALL`。
     * 进联机就把本地这一项清掉，一切以服务端下发的为准。
     */
    match.setInHandLevel(InHandLevel.NONE);
    this.promptedInHandLevel = 0;
  }

  /** 服务端报错（例如没轮到你就出杆）→ 解除「等待结果」并提示 */
  onServerError(message: string): void {
    this.awaitingServer = false;
    this.awaitingSince = 0;
    // ⚠️ 必须把阶段退回来：出杆后本地停在 WAITING，服务端拒绝的话
    //    没人会再推进它 ⇒ 玩家会永久卡在「举着杆不能动」的状态
    this.match?.abortAwaiting();
    this.setMessage(message, 'warn');
  }

  /**
   * 应用服务端的权威局面（`GAME_STATE`）。
   *
   * ⚠️ **播放期间只暂存、不应用**：`GAME_STATE` 里的球位是「重摆/母球回位之后」的位置，
   *    而关键帧播的是「停下那一刻」。播放中应用会让球先瞬移到终点、再倒回起点播一遍。
   */
  applyGameState(state: GameStatePayload): void {
    /*
     * ⚠️ 「杆还在挥」也必须延后（2026-11 主人实测的**瞬移 bug**）。
     *
     * 联机现在**按下空格就发 SHOT**（见 `submitShot()`），于是 `SHOT_RESULT` 与
     * `GAME_STATE` 常常在「杆还没碰到球」时就到了。原来这里只挡 `player.isPlaying`，
     * 结果局面被**立刻**应用：球位一帧跳到打完的布局（观感就是
     * 「按下空格，球瞬间变成终局」，完全没有运动过程），
     * 而且 `applyGameStateNow()` 顺手清了 `awaitingServer`，接触时还会误报
     * 「这次出杆没有生效（服务端已拒绝）」。所以判据必须加上 `pendingShot`。
     *
     * 🔴 2026-11 补：**对手那一杆也一样**。对手收到 `SHOT_RESULT` 后要等
     * `remoteTraceAt` 毫秒才起播（`docs/19` §10），这段时间 `pendingShot` 与
     * `isPlaying` 都是假 —— 不把它算进来，`GAME_STATE` 会在这段时间被立刻应用，
     * 球位一帧跳到打完的布局，随后关键帧又从第 0 帧播一遍 ⇒ 球「先瞬移再倒回去」。
     */
    if (this.pendingShot || this.player.isPlaying || this.remoteTraceAt > 0) {
      this.pendingGameState = state;
      return;
    }
    this.applyGameStateNow(state, false);
  }

  private applyGameStateNow(state: GameStatePayload, quiet: boolean): void {
    const match = this.match;
    if (!match) return;

    match.setTurnInfo({
      playerIndex: state.playerIndex,
      ballOn: state.ballOn,
      inHand: state.inHand,
      scores: [state.scores[0] ?? 0, state.scores[1] ?? 0],
    });
    match.syncSnapshot(state.balls);
    /*
     * ⚠️ 这里**不能**清 `awaitingServer`：它是「这一杆还没走完」的标记，
     *    只有 `playTrace()`（真的开始播了）与 `onServerError()`（真的失败了）能清。
     *    早发 SHOT 之后 `GAME_STATE` 会先于接触到达，顺手清掉会让 `fireShot()`
     *    误判成「服务端已拒绝」。
     */

    /*
     * 自动进入手中球摆位（原版 `1.pretty.js` @5430）：
     *
     *     a === n.gPlayerIndex && 2 === l ? this._activateSubControl("inHand")
     *                                    : this._activateSubControl("gaming")
     *
     * 即「轮到你 且 inHand === 2」⇒ 自动进 inHand 子控制组。
     * ⚠️ 只认 `=== 2`：摆好一次降成 1 之后不再自动进，要玩家自己按 P
     *    —— 这正是主人记的「按 P 可以再次摆放」。
     */
    if (state.inHand === 2 && match.isMyTurn) this.onAutoPlaceInHand?.();

    if (quiet) return;
    if (!match.isMyTurn) {
      this.setMessage(`等待对手出杆（座位 ${state.playerIndex + 1}）`, 'info');
    } else if (state.inHand === 2) {
      this.setMessage('手中球：在「D」区内点击台面放置母球（ESC 取消）', 'info');
    } else if (state.inHand === 1) {
      this.setMessage('手中球：可再摆一次（仍在 D 区内，ESC 取消）', 'info');
    } else {
      this.setMessage('轮到你出杆', 'info');
    }
  }

  /**
   * 播放一杆的关键帧（`SHOT_RESULT` → 这里）。
   *
   * 播放期间：不跑本地物理、不能出杆，但**相机照常可动**（维度 A 与回合正交，docs/10 §6.2）。
   */
  playTrace(trace: Trace, judge: JudgeResult): void {
    const match = this.match;
    if (!match) return;
    if (trace.frames <= 0) return;

    this.awaitingServer = false;
    this.awaitingSince = 0;
    // 起播了就不该再有「还在等出杆提前量」的状态（防上一杆的残留把这一杆挡住）
    this.remoteTraceAt = 0;
    this.shotJudge = judge;
    /*
     * ⚠️ **不要**清 `pendingGameState`：早发 SHOT 之后它会在接触之前就到达并被暂存
     *    （见 `applyGameState()` 的说明）。这里清掉的话，播完之后就永远拿不到
     *    「重摆/母球回位之后」的权威局面了，球会停在关键帧最后一帧。
     *    真正的清理点在 `finishPlayback()`（应用完就置空）。
     */

    match.beginPlayback();
    this.player.load(trace);
    // 先把第 0 帧贴上去：否则「服务端还在传、播放还没开始」的那一两帧会停在上一次的球位上
    match.applyTraceFrame(trace, 0, 0);
    // 关键帧只有 1 帧 ⇒ 播放器不会"在播" ⇒ 直接收尾（否则 phase 卡在 PLAYBACK）
    if (!this.player.isPlaying) this.finishPlayback();
  }

  /**
   * **快进到本杆结尾**（切标签页回来时用）。
   *
   * 🔴 2026-11（主人报「切回标签页会重播整杆」）：
   * 关键帧回放是**按帧推进**的，而浏览器会把后台标签页的 `requestAnimationFrame` 停掉
   * ⇒ 回放卡在第一帧，切回来时从那儿继续，看起来就是"整杆重播一遍"。
   *
   * 这里直接跳到最后一帧 + 收尾（应用暂存的权威局面）。返回 `true` 表示确实快进了。
   */
  fastForwardPlayback(): boolean {
    const match = this.match;
    const trace = this.player.trace;
    if (!match || !trace) return false;
    if (!this.player.isPlaying && match.phase !== MatchPhase.PLAYBACK) return false;

    const last = Math.max(0, trace.frames - 1);
    this.player.seek(last);
    this.applyFrame(trace, last, 0);
    this.finishPlayback();
    this.setMessage('已跳到本杆结果（刚才在后台，回放被跳过）', 'info');
    return true;
  }

  /** 每帧推进播放（由 `tick()` 调） */
  private drivePlayback(dt: number): void {
    const match = this.match;
    const trace = this.player.trace;
    if (!match || !trace) {
      this.player.reset();
      return;
    }

    const from = this.player.currentFrame;
    const stillPlaying = this.player.advance(dt);
    const frame = this.player.currentFrame;

    this.applyFrame(trace, frame, this.player.interpolationAlpha);

    for (const event of this.player.drainEvents(from, frame)) this.handleTraceEvent(event);

    if (!stillPlaying) {
      this.finishPlayback();
    }
  }

  /** 关键帧事件 → 表现（事件由服务端算好，客户端不做判定） */
  private handleTraceEvent(event: TraceEvent): void {
    if (event.type === 'POTTED') {
      const names = event.ballNumbers.map((n) => ballNameZh(n)).join('、');
      this.setMessage(`落袋：${names}`, 'info');
    } else if (event.type === 'OFF_TABLE') {
      const names = event.ballNumbers.map((n) => ballNameZh(n)).join('、');
      this.setMessage(`飞出球台：${names}`, 'warn');
    }
    // FIRST_KISS / CUSHION / SLEEP_ALL 目前只记在 Trace 里，不做表现
  }

  /** 播放收尾：校正镜像世界 → 退出播放态 → 应用暂存的局面 → 提示判罚 */
  private finishPlayback(): void {
    const match = this.match;
    const trace = this.player.trace;
    this.player.stop();
    if (!match || !trace) return;

    // 让本地镜像世界停在关键帧的最后一帧（下一次 `predict()` 的起点才是对的）
    match.applyTraceToWorld(trace, trace.frames - 1);
    match.endPlayback();

    const judge = this.shotJudge;
    this.shotJudge = null;
    const pending = this.pendingGameState;
    this.pendingGameState = null;

    if (pending) this.applyGameStateNow(pending, judge !== null);
    if (judge) {
      if (judge.foulCode !== 0) {
        this.setMessage(judge.foulText ?? `犯规（码 ${judge.foulCode}）`, 'error');
      } else if (judge.score > 0) {
        this.setMessage(`本杆 +${judge.score} 分`, 'info');
      }
    }
  }

  /**
   * 应用一帧关键帧数据。
   *
   * ⚠️ 这是取代原版 `syncBalls(bodies, evolution)` 的新接口。
   *    数据来自服务端下发的 `Trace`（docs/10 §7.2），
   *    本方法只做**插值显示**，不参与任何判定。
   */
  applyFrame(trace: Trace, frame: number, alpha: number): void {
    this.match?.applyTraceFrame(trace, frame, alpha);
  }

  /**
   * 出杆动画走到接触点：真正把这一杆「发出去」。
   *
   * | 模式 | 做什么 |
   * | ---- | ------ |
   * | 单机 | `match.shoot()`（本地权威） |
   * | 联机 | 只发 `SHOT` 消息，**本地不动**（等 `SHOT_RESULT` 回来再播） |
   */
  private fireShot(params: ShotParams): void {
    const match = this.match;
    if (!match) return;

    if (this.online) {
      /*
       * 联机：SHOT 早在按下空格时就发出去了（见 `submitShot()`），这里只做「接触时刻」的收尾：
       * 进入 WAITING（关掉瞄准线/出杆权限）并把**已经缓存好**的关键帧立刻起播。
       *
       * ⚠️ 必须进 WAITING 并启动自动起身：
       *    联机不跑本地物理，`phase` 不会自己离开 READY —— 少了这一步，
       *    出杆后球杆一直举着、母球轨迹线还跟着镜头转（2026-11 主人实测）。
       */
      if (!this.awaitingServer) {
        // 服务端已经拒绝/超时：这次挥杆作废，别把玩家锁进等待态
        this.setMessage('这次出杆没有生效（服务端已拒绝）', 'warn');
        return;
      }
      match.beginAwaitingShot();
      const buffered = this.pendingTrace;
      if (buffered) {
        this.pendingTrace = null;
        this.playTrace(buffered.trace, buffered.judge);
      } else {
        this.setMessage('已出杆，等待服务端结果…', 'info');
      }
      return;
    }

    if (!match.shoot(params)) this.setMessage('出杆被物理层拒绝', 'warn');
  }

  /**
   * 收到一杆的关键帧。
   *
   * ⚠️ 如果**杆还没碰到球**（`pendingShot` 还在，出杆动画未结束），先缓存：
   *    早发 SHOT 的目的就是让结果在接触之前到达（见 `submitShot()`），
   *    这时候直接起播会让球在杆还没碰上去时就滚起来。
   *
   * ## 🔴 对手的那一杆：也要等「出杆提前量」（`docs/19` §10）
   *
   * `leadInSeconds` 由调用方用 `strokeLeadInSeconds(power)` 算出来（只在**不是**自己出杆时非 0）。
   * 出杆方本地要等这个延迟才到「接触时刻」，对手必须等同样久 —— 否则两端差
   * 0.4–0.7 s，训练时看到的就是「我的杆还没碰到球，对面画面里球已经飞了」。
   *
   * @param leadInSeconds 起播前要等的秒数（0 = 立刻播；单机恒为 0）
   */
  receiveTrace(trace: Trace, judge: JudgeResult, leadInSeconds = 0): void {
    if (this.pendingShot) {
      this.pendingTrace = { trace, judge };
      return;
    }
    if (leadInSeconds > 0) {
      this.pendingTrace = { trace, judge };
      this.remoteTraceAt = leadInSeconds * 1000;
      return;
    }
    this.playTrace(trace, judge);
  }

  /**
   * 现在能不能**开始俯身瞄准**（`fpcInput` 在 `W` 上会问它）。
   *
   * 🔴 2026-11 主人实测：球还在滚的时候按 W 能蹲下去，而瞄准用的是
   *    `holdAimAt()` 冻住的**出杆瞬间**母球位置 ⇒ 「瞄的是母球运动的起点」。
   * 原版在 `SIMULATING` 期间不接受输入，这里等价地把门关上：
   *
   * | 情形 | 能不能俯身 |
   * | --- | --- |
   * | 单机：球在滚（`phase !== READY`） | ❌ |
   * | 联机：正在播关键帧（球在画面上滚） | ❌ |
   * | 联机：已出杆、等服务端结果 | ❌ |
   * | 其余（球都停稳、轮到你） | ✅ |
   */
  canStartAiming(): boolean {
    const match = this.match;
    if (!match) return false;
    if (match.phase !== MatchPhase.READY) return false;
    /*
     * 🔴 2026-11（主人报「休息的一方还能俯身瞄准」）：
     * 原来的门只管「球是否还在滚」，**没管轮次** ⇒ 对手出杆后休息方可以一直蹲着，
     * 加上 T2 的对手球杆之后就变成"母球在动、对面还蹲着瞄准"。
     * 现在：**不是我的回合就进不了 AIM**（已经在 AIM 的会被 `enforceTurnGate()` 强制起身）。
     */
    if (!match.isMyTurn) return false;
    // 「对手的杆还没碰到球」（`remoteTraceAt > 0`）也算「这一杆还没开始」⇒ 先别俯身
    if (this.player.isPlaying || this.awaitingServer || this.remoteTraceAt > 0) return false;
    return true;
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onGlobalKeyDown);
    this.engine?.stopRenderLoop();

    // 先释放自己造的东西，再释放场景（场景 dispose 会连带清掉挂在它上面的网格）
    this.tableFill?.dispose();
    this.tableFill = null;
    // 瞄准线（LinesMesh）先于场景释放，避免留下悬挂引用
    this.aimOverlay?.dispose();
    this.aimOverlay = null;
    this.fpcCamera?.dispose();
    this.fpcCamera = null;
    this.fpc = null;
    // ⚠️ `LocalMatch` 持有 sim-core 的 `World`（纯数据，没有 GPU 资源），
    //    直接丢引用即可；它**不持有**任何 Babylon 对象（只写了 actor 的位置）
    this.match = null;
    this.stick?.dispose();
    // 阴影先于球释放（原版 `_disposeBallMesh`：`t.shadow && (t.shadow.dispose(), t.shadow = null), t.dispose()`）
    this.ballShadows?.dispose();
    this.ballShadows = null;
    this.balls?.dispose();
    this.remoteStick?.dispose();
    this.remoteStick = null;
    this.remoteAim = null;
    this.stick = null;
    this.balls = null;
    // 🔴 探针管理器持有 31 张 raw cube texture，必须显式释放；
    //    放在球/杆之后：材质内部在下一次绑定时不再去碰它（`dispose()` 已把引用置 null）。
    this.lightProbes?.dispose();
    this.lightProbes = null;

    // 手中球指示的 mesh / 材质 / 图集实例先单独释放（`scene.dispose()` 也会兜底，这里显式些）
    this.respotIcons?.dispose();
    this.respotIcons = null;

    this.scene?.dispose();
    this.engine?.dispose();
    this.scene = null;
    this.engine = null;
    this.camera = null;
    this.state = ViewState.NO_SCENE;
  }
}
