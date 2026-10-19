/**
 * 🔧 **量化调试面板**（主人 2026-11 要的「把底层数字显示出来」那个面板）。
 *
 * ## 一、它解决什么问题
 *
 * 主人报的 bug「**某些角度母球的行进路线会消失**」我方复现不了，因为主人只能凭截图
 * **目测**母球位置与瞄准方向，而准星对坐标极其敏感 —— 实测：
 * 母球贴球时 `|p1−p0| = 0.000 mm` 会让第 [0] 段整条隐藏，
 * 而母球**净行程**其实有 `1601 mm`（见 `view/aimOverlay.ts` 的 2026-11 注释）。
 *
 * 所以这个面板的任务只有一个：**把当前这一帧的量化数字原样吐出来**，
 * 主人复现时把屏幕上的数字贴回来，我们就能逐位重建同一帧。
 *
 * ## 二、🔴 解耦（硬要求）
 *
 * | 事项 | 做法 |
 * |---|---|
 * | 模块 | **新文件**（本文件），不改 `view/hud.ts` 一行 |
 * | 挂载点 | 自建容器 `#debug-panel`，挂在 `document.body` 下 —— **不在 `#hud` 里** |
 * | 样式 | 自建 `<style>` 注入，选择器**全部以 `#debug-panel` 开头** |
 * | 默认态 | **关闭**：不建容器、不注入样式、不注册热键之外**不调用 `sources()`** |
 * | 关闭时 | `unmount()` 把容器与样式**从 DOM 里摘掉**（不是 `opacity:0`/`hidden`）⇒ 一个像素都不占 |
 * | 数据 | 只读现有对象（`fpc` / `match` / 最后一次预测 / 准星 5 段）；**不写任何游戏状态** |
 *
 * 「关闭时不消耗计算」是**结构性**保证，不是靠自觉：`frame()` 第一行就是
 * `if (!enabled || !bodyEl) return;`，而取数发生在 **`sources()` 里** ——
 * 关闭时这条路径根本走不到（测试 `debugHud.test.ts` 用计数器钉死了这一点）。
 *
 * ## 三、可控（两种开关，任一生效）
 *
 * 1. **URL**：`?debug=1`（`?debug=0` / `?debug=false` 明确关闭），或 `#debug`；
 * 2. **热键**：`` ` ``（Backquote，keyCode 192）或 **F9**（keyCode 120）切换。
 *
 * 两个键都不在 `view/fpcInput.ts` 的原版键表里，也不在 `gview` 的 `V` 里 ⇒ 不会抢键。
 *
 * ## 四、性能
 *
 * - 采样**固定 10 Hz**（`DEBUG_SAMPLE_INTERVAL_MS = 100`），不是每帧；
 * - 采样后先格式化，**文本与上一次逐字相同就直接不碰 DOM**（`lastWritten`）；
 * - 格式化只有几十次 `toFixed`，没有循环、没有分配大数组。
 *
 * ## 五、数字的**出处**（这一节决定面板可不可信）
 *
 * | 量 | 出处 | 说明 |
 * |---|---|---|
 * | `aimYaw` / `aimPitch` / `power` / `sideSpin` / `verticalSpin` | `fpc.shotParams()` | **就是喂给 `buildStrokeVars()` 的那一份**（原版口径） |
 * | `locTip.z` / `locTip.y` | `fpc.spinTipLocal` | 原始米制局部偏移（局部符号：`z>0` = 左塞） |
 * | `cue.x/y/z` | `match.cueBallState()` | 物理世界的母球球心 |
 * | `eye` / `lookAt` | `fpc.pose`（FPC）或观察相机 | 对齐视角用 |
 * | `p0` / `p1` / `p2` / `cue` / `target` / `impactV1` / `cueVSq` / `targetVSq` / `stepsRun` / `stepAtImpact` / 4 个布尔 | **`gview` 存下来的、画当前这一帧准星用的那一次 `PredictionCtx`** | 不是重算的：重算会掩盖「参数变了但指纹没变 ⇒ 复用旧预测」这类真相（`tickAim` 的 `lastAimKey` 是 5 位/4 位/3 位精度） |
 * | `seg[0..4]` 的可见性/长度 | 准星自己的 5 段（`AimOverlay.segments`） | 与画面**同一份对象**：`computeAimSegments()` 的输出 |
 * | `crosshairAlpha` | `AimOverlay.globalAlpha` | 整条准星的 alpha 乘子（原版 `_onStickRendered`）。**它等于 0 时整条准星都不画**，是「路线消失」的头号嫌疑 |
 * | `\|p1−p0\|` / `\|cue−p0\|` | 面板自己按**水平 x/z** 算 | 与 `computeAimSegments()` 完全同口径（它用 `Math.hypot(n, r)`，不含 y） |
 *
 * ## 六、为什么格式化逻辑是**纯函数**
 *
 * `collectDebugSnapshot()` / `formatDebugReport()` / `debugFingerprint()` 都不碰 DOM，
 * 所以 `test/debugHud.test.ts` 能直接把它们钉死（含「给定输入 → 期望文本」）。
 */

import type { PredictionCtx } from '@pcol/sim-core';
import {
  aimMeshName,
  aimSegmentMetrics,
  computeAimSegments,
  PREDICT_MAX_DISTANCE,
  type AimSegmentFrame,
  type SegmentMetric,
} from './aimOverlay.js';
import { FpcState, type FirstPersonController, type Point3 } from './fpc.js';
import type { HudState } from './hud.js';
import { MatchPhase, type LocalMatch } from './localMatch.js';

/** 面板容器的 `id`（自建挂载点；**不在 `#hud` 里**） */
export const DEBUG_PANEL_ID = 'debug-panel';

/** 采样周期（10 Hz）。见文件头 §四 */
export const DEBUG_SAMPLE_INTERVAL_MS = 100;

// ---------------------------------------------------------------- DOM 注入

/** 面板只用这 5 种标签 */
export type DebugTagName = 'div' | 'span' | 'button' | 'pre' | 'style';

/**
 * 面板需要的**极小** DOM 接口（两个方法）。
 *
 * 存在的唯一理由：让「关闭时不建容器」这件事**可以被单测钉死**
 * （测试注入一个计数用的桩，证明关闭时 `create()` 一次都没被调）。
 * 生产默认实现就是 `document.createElement` / `document.body`。
 */
export interface DebugDom {
  create(tag: DebugTagName): HTMLElement;
  host(): HTMLElement | null;
}

/**
 * 默认 DOM。
 *
 * ⚠️ 两个成员都是**箭头函数**：模块顶层不会碰 `document`
 * （否则 `import` 这个文件就会在 Node 里炸），也避免 `document.createElement`
 * 被当作未绑定方法引用（`unbound-method`）。
 */
const DEFAULT_DOM: DebugDom = {
  create: (tag) => document.createElement(tag),
  host: () => document.body,
};

// ---------------------------------------------------------------- 快照结构

/** 一个三维点（只读副本，**不持有**任何活对象引用） */
export interface DebugVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** 相机（对齐视角用）：FPC 给 `pose`，观察模式给轨道相机 */
export interface DebugCamera {
  readonly mode: string;
  readonly eye: DebugVec3 | null;
  readonly lookAt: DebugVec3 | null;
}

/** 一次预测的关键量（`PredictionCtx` 的只读投影） */
export interface DebugPrediction {
  readonly p0: DebugVec3;
  readonly p1: DebugVec3;
  readonly p2: DebugVec3;
  readonly cue: DebugVec3;
  readonly target: DebugVec3;
  readonly impactV1: DebugVec3;
  readonly cueVSq: number;
  readonly targetVSq: number;
  readonly stepsRun: number;
  readonly stepAtImpact: number;
  readonly targetNumber: number;
  readonly impactOccured: boolean;
  readonly hasImpactTarget: boolean;
  readonly pocketEntry: boolean;
  /** 原版 `b1`：预测期母球是否还在台面上（`PredictionCtx.cueBall.active`） */
  readonly cueBallActive: boolean;
}

/** 准星一段的动态状态（`AimSegmentFrame` + 该段的静态尺寸） */
export interface DebugSegment {
  /** 0=母球路线 1=幽灵球 2=母球撞后 3=目标球幽灵 4=目标球路线 */
  readonly index: number;
  /** 网格名（`aimMeshName()`，`tools/verify_fpc.py` 按它找网格） */
  readonly name: string;
  readonly kind: 'strip' | 'plane';
  /** 起点空档（原版 `spacing`，恒为 `R`） */
  readonly spacing: number;
  readonly visible: boolean;
  readonly alpha: number;
  /** 段长实参（原版 `setSegmentDistance`） */
  readonly distance: number;
  /** 世界长度 = `spacing + distance` */
  readonly span: number;
  readonly open: number;
  readonly x: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly rgb: readonly [number, number, number];
}

/** 准星 5 段是从哪来的（面板**如实标注**，不假装） */
export type DebugSegmentSource =
  /** 准星这一帧真的用了这 5 段（`AimOverlay.segments`） */
  | 'overlay'
  /** 准星这一帧没画（不在瞄准态等），面板用同一套公式补算给你看 */
  | 'computed'
  /** 连补算都不可能（没有预测 / 没有球半径） */
  | 'none';

/** 一帧的完整量化快照（纯数据；`formatDebugReport()` 的输入） */
export interface DebugSnapshot {
  readonly timeMs: number;
  /** 帧率统计（面板自己按「每帧 dt」算；关闭/刚开时可能还没有样本） */
  readonly perf: DebugFrameStats | null;
  /** 渲染环境（canvas 尺寸 / 后备缓冲 / dpr；诊断「为什么他那台机器低」用） */
  readonly env: DebugRenderEnv | null;
  readonly stateText: string;
  readonly phase: number;
  readonly turnText: string;
  readonly inHand: boolean;
  readonly placing: boolean;
  readonly squatted: boolean;
  readonly canShoot: boolean;
  readonly aimYaw: number;
  readonly aimPitch: number;
  readonly elevationDeg: number;
  readonly sideSpin: number;
  readonly verticalSpin: number;
  readonly tipZ: number;
  readonly tipY: number;
  readonly power: number;
  readonly aimTransition: number;
  readonly crosshairAlpha: number | null;
  readonly cue: DebugVec3 | null;
  readonly camera: DebugCamera;
  readonly stickPosePitch: number | null;
  readonly radius: number | null;
  readonly prediction: DebugPrediction | null;
  readonly segmentSource: DebugSegmentSource;
  readonly segments: readonly DebugSegment[];
  /** 对手那根杆（T2）；`null` = 不显示该段 */
  readonly otherStick: OtherStickDebug | null;
  readonly localAim: LocalAimDebug | null;
  readonly stickMeshes: string | null;
}

/** 采样的**原始来源**（由 `main.ts` 装配；只读，绝不写游戏状态） */
/**
 * 「对手那根杆」（T2）的实时状态 —— 排查"位置偏离/动画冻结"用。
 *
 * 2026-11：主人报"第二轮对手杆位置偏离"，而生产构建里没有 `window.__pcol`
 * ⇒ 把这些量直接画进调试面板，任何构建下都能看到。
 */
export interface OtherStickDebug {
  /** 判定为可见（会画出来）吗 */
  readonly visible: boolean;
  /** 对手座位（−1 = 还没收到过姿态） */
  readonly fromSeat: number;
  /** 最后一个姿态包的年龄（毫秒） */
  readonly ageMs: number;
  /** 收到的母球位置（姿态包里的 `cue`） */
  readonly cueX: number;
  readonly cueZ: number;
  /** 本地母球球心（对比用） */
  readonly localCueX: number | null;
  readonly localCueZ: number | null;
  /** 那根杆的网格位置（世界坐标） */
  readonly meshX: number | null;
  readonly meshY: number | null;
  readonly meshZ: number | null;
  /** 网格到本地母球的水平距离（米；`null` = 没有杆/没有球） */
  readonly distToCue: number | null;
  /** 是否卡在"出杆动画中"（true ⇒ 姿态包会被忽略） */
  readonly stroking: boolean;
  /** 收到的姿态包总数 */
  readonly packets: number;
  /** 网格当前是否启用（setEnabled 的真实结果） */
  readonly meshEnabled: boolean | null;
  /** 杆轴到其它球的最小间隙（米；<0 穿模） */
  readonly minGap: number | null;
}

/** 上行（本机 → 对手）发包状态 */
export interface LocalAimDebug {
  readonly sink: boolean;
  readonly active: boolean;
  readonly sent: number;
  readonly lastSentAgeMs: number;
}

export interface DebugSnapshotInput {
  /** `gview.hudState()` 的产物（`main.ts` 每帧缓存一份） */
  readonly hud: HudState | null;
  readonly fpc: FirstPersonController | null;
  readonly match: LocalMatch | null;
  readonly camera: DebugCamera;
  readonly stickPosePitch: number | null;
  /** `gview.aimDebug.prediction`：**画当前这一帧准星用的那一次预测** */
  readonly prediction: PredictionCtx | null;
  /** `gview.aimDebug.targetIsLegal` */
  readonly aimTargetIsLegal: boolean;
  /** `gview.aimDebug.segments`（准星真的用了的 5 段；不可见时是 null） */
  readonly aimSegments: readonly AimSegmentFrame[] | null;
  /** `gview.aimDebug.globalAlpha` */
  readonly crosshairAlpha: number;
  /** 帧率统计（面板自己攒的样本；`main.ts` 不传就显示「样本不足」） */
  readonly perf?: DebugFrameStats | null;
  /** 渲染环境（`main.ts` 从 canvas 读；不传就显示 `—`） */
  readonly env?: DebugRenderEnv | null;
  /** 对手那根杆的状态（不传就整段不显示） */
  readonly otherStick?: OtherStickDebug | null;
  /** 本机发包状态（不传就不显示） */
  readonly localAim?: LocalAimDebug | null;
  /** 场景里所有球杆网格（诊断残留用；不传就不显示） */
  readonly stickMeshes?: string | null;
}

// ---------------------------------------------------------------- 纯函数

/** 把点复制成只读纯数据（**不持有**活对象，避免面板把物理世界钉住） */
function copyPoint(p: Point3): DebugVec3 {
  return { x: p.x, y: p.y, z: p.z };
}

/** `MatchPhase` → 名字（**必须逐值映射**：只判 `SIMULATING` 会把 `PLAYBACK` 印成 `READY`） */
function describePhaseName(phase: number): string {
  switch (phase) {
    case MatchPhase.READY:
      return 'READY';
    case MatchPhase.SIMULATING:
      return 'SIMULATING';
    case MatchPhase.PLAYBACK:
      return 'PLAYBACK';
    case MatchPhase.WAITING:
      return 'WAITING';
    default:
      return 'UNKNOWN';
  }
}

/** `HudState` → `STATE` 那一行（与 `view/hud.ts` 的口径一致，但面板独立显示） */
function describeState(hud: HudState | null): string {
  if (!hud) return '—';
  if (hud.phase === MatchPhase.SIMULATING) return 'SIMULATING';
  if (hud.placing) return 'PLACING BALL';
  if (hud.fpcState === FpcState.AIM) return hud.squatted ? 'AIM (CROUCHING)' : 'AIM';
  return hud.squatted ? 'STAND (CROUCHING)' : 'STAND';
}

/** `HudState` → 「轮到谁」 */
function describeTurn(hud: HudState | null): string {
  if (!hud) return '—';
  const who = `P${hud.playerIndex + 1}`;
  if (hud.hotseat) return `${who} (hotseat)`;
  return hud.isMyTurn ? `${who} (yours)` : `${who} (waiting)`;
}

/** `PredictionCtx` → 纯数据投影 */
function toDebugPrediction(p: PredictionCtx): DebugPrediction {
  return {
    p0: copyPoint(p.p0),
    p1: copyPoint(p.p1),
    p2: copyPoint(p.p2),
    cue: copyPoint(p.cue),
    target: copyPoint(p.target),
    impactV1: copyPoint(p.impactV1),
    cueVSq: p.cueVSq,
    targetVSq: p.targetVSq,
    stepsRun: p.stepsRun,
    stepAtImpact: p.stepAtImpact,
    targetNumber: p.targetNumber,
    impactOccured: p.impactOccured,
    hasImpactTarget: p.hasImpactTarget,
    pocketEntry: p.pocketEntry,
    cueBallActive: p.cueBall?.active ?? false,
  };
}

/** 一段 → 纯数据投影；`frame` 缺失（准星没画）时按「不可见」如实报 */
function toDebugSegment(
  metric: SegmentMetric,
  index: number,
  frame: AimSegmentFrame | undefined,
): DebugSegment {
  const distance = frame?.distance ?? 0;
  return {
    index,
    name: aimMeshName(index),
    kind: metric.kind,
    spacing: metric.spacing,
    visible: frame?.visible ?? false,
    alpha: frame?.alpha ?? 0,
    distance,
    span: distance + metric.spacing,
    open: frame?.open ?? 0,
    x: frame?.x ?? 0,
    z: frame?.z ?? 0,
    dirX: frame?.dirX ?? 0,
    dirZ: frame?.dirZ ?? 0,
    rgb: frame?.rgb ?? [0, 0, 0],
  };
}

/**
 * 采样一帧（**纯读取**）。
 *
 * 预测**不在这里重算**：用的是 `gview` 存下来的、画当前这一帧准星的那一次结果。
 * 唯一「补算」的情况是准星这一帧没画（`segmentSource = 'computed'`），
 * 那时用导出的 `computeAimSegments()`（同一套公式、同一份 `metrics`）补出来，
 * 并在报告里**明确标注**来源。
 */
export function collectDebugSnapshot(input: DebugSnapshotInput, nowMs: number): DebugSnapshot {
  const { hud, fpc, match } = input;
  const params = fpc?.shotParams() ?? null;
  const tip = fpc?.spinTipLocal ?? null;
  const cue = match?.cueBallState() ?? null;
  const radius = match?.world.cueBall?.radius ?? null;
  const metrics = radius === null ? null : aimSegmentMetrics(radius);

  let frames: readonly AimSegmentFrame[] = [];
  let segmentSource: DebugSegmentSource = 'none';
  const overlayFrames = input.aimSegments;
  if (metrics && overlayFrames && overlayFrames.length === metrics.length) {
    frames = overlayFrames;
    segmentSource = 'overlay';
  } else if (metrics && input.prediction) {
    frames = computeAimSegments(
      input.prediction,
      input.aimTargetIsLegal,
      metrics,
      PREDICT_MAX_DISTANCE,
    );
    segmentSource = 'computed';
  }

  return {
    timeMs: nowMs,
    perf: input.perf ?? null,
    env: input.env ?? null,
    otherStick: input.otherStick ?? null,
    localAim: input.localAim ?? null,
    stickMeshes: input.stickMeshes ?? null,
    stateText: describeState(hud),
    phase: hud?.phase ?? MatchPhase.READY,
    turnText: describeTurn(hud),
    inHand: hud?.inHand ?? false,
    placing: hud?.placing ?? false,
    squatted: hud?.squatted ?? false,
    canShoot: hud?.canShoot ?? false,
    aimYaw: params?.aimYaw ?? 0,
    aimPitch: params?.aimPitch ?? 0,
    elevationDeg: hud?.elevationDeg ?? 0,
    sideSpin: params?.sideSpin ?? 0,
    verticalSpin: params?.verticalSpin ?? 0,
    tipZ: tip?.z ?? 0,
    tipY: tip?.y ?? 0,
    power: params?.power ?? 0,
    aimTransition: fpc?.aimTransition ?? 0,
    // 只有准星这一帧**真的在用**那 5 段时，alpha 乘子才有意义（否则是上一帧的残留值）
    crosshairAlpha: segmentSource === 'overlay' ? input.crosshairAlpha : null,
    cue: cue ? { x: cue.x, y: cue.y, z: cue.z } : null,
    camera: input.camera,
    stickPosePitch: input.stickPosePitch,
    radius,
    prediction: input.prediction ? toDebugPrediction(input.prediction) : null,
    segmentSource,
    segments: metrics
      ? metrics.map((m, i) => toDebugSegment(m, i, i < frames.length ? frames[i] : undefined))
      : [],
  };
}

/** 定宽数字（`null` → `—`），默认 6 位小数 */
function num(v: number | null, digits = 6): string {
  return v === null ? '—' : v.toFixed(digits);
}

/** `x y z` 三连（6 位小数） */
function vec(v: DebugVec3 | null, digits = 6): string {
  return v === null ? '—' : `${v.x.toFixed(digits)} ${v.y.toFixed(digits)} ${v.z.toFixed(digits)}`;
}

/** 布尔 → `true`/`false`（报告里可读性比 0/1 好） */
function bool(v: boolean): string {
  return v ? 'true' : 'false';
}

// ---------------------------------------------------------------- 帧率统计

/**
 * 一帧的耗时统计（**面板自己按「每帧 dt」算**，不依赖 Babylon 的 `engine.fps`）。
 *
 * ## 为什么不用 `engine.getFps()`
 *
 * 1. Babylon 的 `fps` 是**500 ms 平滑**后的值 —— 正好会把「偶发卡顿」抹平，
 *    而「感觉帧率低」在大半情况下就是**单帧抖动**而不是平均值低；
 * 2. 面板要能独立回答「是不是**渲染**慢」，所以量的是**两次 `frame()` 之间的墙钟间隔**
 *    （= 一帧的端到端耗时，含 JS + GPU 提交 + 浏览器合成）。
 */
export interface DebugFrameStats {
  /** 统计窗口内的帧数 */
  readonly frames: number;
  /** 窗口时长（秒） */
  readonly seconds: number;
  /** 平均帧（ms） */
  readonly frameMs: number;
  /** 平均 fps（= 1000 / `frameMs`） */
  readonly fps: number;
  /** 窗口内**最差**一帧（ms） */
  readonly worstMs: number;
  /** 窗口内 p95 帧（ms）—— 比最差值更能代表「常态抖动」 */
  readonly p95Ms: number;
  /** 慢于 55 fps（> 18.2 ms）的帧数 */
  readonly slowFrames: number;
  /** 长于 2 个 60fps 帧（> 33.4 ms）的帧数 —— 肉眼可见的「卡一下」 */
  readonly stutterFrames: number;
}

/** 渲染环境（诊断「为什么他那台机器低」；纯数据，`main.ts` 从 DOM 读） */
export interface DebugRenderEnv {
  /** canvas 的 CSS 尺寸 */
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** 后备缓冲（真正要着色的像素数；`canvas.width/height`） */
  readonly bufferWidth: number;
  readonly bufferHeight: number;
  readonly devicePixelRatio: number;
  /** GPU 名称（WebGL `WEBGL_debug_renderer_info`；取不到就是 null） */
  readonly gpu?: string | null;
  /** Babylon 的硬件缩放级别（1 = 满分辨率；2 = 每边减半 ⇒ 像素 1/4） */
  readonly hardwareScaling?: number | null;
  /** Babylon 实际渲染分辨率（含硬件缩放的影响） */
  readonly renderWidth?: number | null;
  readonly renderHeight?: number | null;
  /** 设置里的帧率上限（`0` = 不限）；null/缺省 = 没接 */
  readonly fpsCap?: number | null;
  /** 因限帧而跳过的累计帧数（诊断用） */
  readonly skippedFrames?: number | null;
}

/** 帧率统计窗口的帧数上限（60 fps 下约 4 s） */
export const PERF_WINDOW_FRAMES = 240;

/** 「慢帧」阈值：55 fps */
const SLOW_FRAME_MS = 1000 / 55;
/** 「卡顿」阈值：低于 30 fps 的单帧 */
const STUTTER_FRAME_MS = 1000 / 30;
/** 超过这个间隔的 dt 一律丢弃（切标签页 / 断点 / 首帧） */
const MAX_PLAUSIBLE_FRAME_MS = 500;

/**
 * 把一串「每帧间隔（ms）」汇总成统计（**纯函数**，可单测）。
 *
 * 返回 `null` 表示样本太少（少于 2 帧），这时候报数字只会误导。
 */
export function summarizeFrameDeltas(deltas: readonly number[]): DebugFrameStats | null {
  const samples = deltas.filter((d) => Number.isFinite(d) && d > 0 && d <= MAX_PLAUSIBLE_FRAME_MS);
  if (samples.length < 2) return null;

  let sum = 0;
  let worst = 0;
  let slow = 0;
  let stutter = 0;
  for (const d of samples) {
    sum += d;
    if (d > worst) worst = d;
    if (d > SLOW_FRAME_MS) slow += 1;
    if (d > STUTTER_FRAME_MS) stutter += 1;
  }
  const frameMs = sum / samples.length;

  // p95：排序取 95% 分位（样本最多几百个，这点开销可以忽略；只在 10 Hz 采样时算）
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  const p95Ms = sorted[idx] ?? frameMs;

  return {
    frames: samples.length,
    seconds: sum / 1000,
    frameMs,
    fps: frameMs > 0 ? 1000 / frameMs : 0,
    worstMs: worst,
    p95Ms,
    slowFrames: slow,
    stutterFrames: stutter,
  };
}

/**
 * GPU 是不是**软件渲染**（= 没用到显卡）。
 *
 * 2026-11 实测到的真实案例：朋友用 Edge 打开，面板显示
 * `Microsoft Basic Render Driver`（WARP，软件光栅化）⇒ **19.9 fps / 100% 掉帧**；
 * 同一台机器换夸克就变成 `NVIDIA RTX 4060` ⇒ **165 fps**。
 *
 * 这个判定值钱的地方在于：**用户不可能自己看懂那串 GPU 名字**，
 * 而"开着硬件加速 / 关着硬件加速"在帧率上差一个数量级。
 */
export function isSoftwareRenderer(gpu: string | null | undefined): boolean {
  if (!gpu) return false;
  return /swiftshader|basic render driver|llvmpipe|softpipe|microsoft basic|software rasterizer/i.test(
    gpu,
  );
}

/** 软件渲染时给出**可执行**的一句话（不是"帧率低"这种废话） */
export function formatSoftwareRenderWarning(gpu: string | null | undefined): string | null {
  if (!isSoftwareRenderer(gpu)) return null;
  return (
    '⚠️ 软件渲染       当前 GPU 是「' +
    (gpu ?? '') +
    '」= **完全没用到显卡**（软件光栅化，CPU 在画每个像素）。\n' +
    '                  修法：浏览器设置里打开「使用图形加速/硬件加速」并**重启浏览器**；\n' +
    '                  Edge 再看 edge://gpu 的 Problems Detected（驱动被拉黑时要更新显卡驱动）。'
  );
}

/** 帧率一行（报告与面板共用同一套文字，避免两处口径不一致） */
export function formatPerfLine(perf: DebugFrameStats): string {
  return (
    `fps              ${perf.fps.toFixed(1)}` +
    `（${perf.frames} 帧 / ${perf.seconds.toFixed(2)} s；` +
    `平均帧 ${perf.frameMs.toFixed(2)} ms，p95 ${perf.p95Ms.toFixed(2)} ms，最差 ${perf.worstMs.toFixed(2)} ms）`
  );
}

/** 渲染环境一行（像素倍数最能解释「同款机器差别巨大」） */
export function formatEnvLine(env: DebugRenderEnv): string {
  const pixels = env.cssWidth * env.cssHeight;
  const bufferPixels = env.bufferWidth * env.bufferHeight;
  const ratio = pixels > 0 ? bufferPixels / pixels : 1;
  const lines = [
    `渲染环境         canvas ${env.cssWidth}×${env.cssHeight} CSS` +
      ` · 后备缓冲 ${env.bufferWidth}×${env.bufferHeight}` +
      ` · dpr ${env.devicePixelRatio.toFixed(2)} · **每帧 ${ratio.toFixed(2)} 倍像素**`,
  ];
  if (env.renderWidth != null && env.renderHeight != null) {
    const scaling = env.hardwareScaling ?? 1;
    /*
     * Babylon 的 `hardwareScalingLevel` 语义容易读反：**越小 = 分辨率越高**。
     * `adaptToDeviceRatio` 会把它设成 `1 / dpr`（dpr 1.5 ⇒ 0.67），
     * 所以这里换算成「每边 ×N」再说一遍，免得看报告的人以为被缩到了 67%。
     */
    const perAxis = scaling > 0 ? 1 / scaling : 1;
    const note =
      Math.abs(scaling - 1) < 1e-6
        ? '满分辨率'
        : perAxis > 1
          ? `每边 ×${perAxis.toFixed(2)}（按 dpr 超采样）`
          : `每边缩到 1/${(1 / perAxis).toFixed(2)}（省填充率）`;
    lines.push(
      `渲染分辨率       ${env.renderWidth}×${env.renderHeight}` +
        `（hardwareScaling ${scaling.toFixed(2)} ⇒ ${note}）`,
    );
  }
  if (env.gpu) lines.push(`GPU              ${env.gpu}`);
  return lines.join('\n');
}

/**
 * 一帧 → **可整段复制**的报告文本（纯函数）。
 *
 * 所有坐标一律 **6 位小数**；角度同时给**弧度**与**度**；
 * 两个核心距离同时给**米**与**毫米**（主人截图里报的是毫米）。
 */
export function formatDebugReport(s: DebugSnapshot): string {
  const p = s.prediction;
  // 与 `computeAimSegments()` 同口径：**水平 x/z** 距离（它用的是 `Math.hypot(n, r)`）
  const dP1P0 = p ? Math.hypot(p.p1.x - p.p0.x, p.p1.z - p.p0.z) : null;
  const dCueP0 = p ? Math.hypot(p.cue.x - p.p0.x, p.cue.z - p.p0.z) : null;

  const lines: string[] = [];
  lines.push('==== PCOL DEBUG SNAPSHOT ====');
  lines.push(`fp               #${debugFingerprint(s)}`);
  lines.push(`t                ${(s.timeMs / 1000).toFixed(3)} s`);
  /*
   * 帧率放在**最前面**：主人报「卡」时第一眼要的就是这三个数。
   * 判据（写给下一次看报告的人）：
   *   - `fps` 低 + `p95` 贴近 `平均帧`  ⇒ 整条流水线都慢（分辨率 / GPU 太弱 / 填充率）
   *   - `fps` 还行 + `最差` 很高       ⇒ **偶发卡顿**（GC、着色器编译、贴图上传、物理尖峰）
   *   - `每帧 N 倍像素` > 1            ⇒ 高 dpr 屏在渲 2×~4× 像素，最常见的原因
   */
  lines.push('--- FPS ---');
  if (s.perf) {
    lines.push(formatPerfLine(s.perf));
    const pct = s.perf.frames > 0 ? (s.perf.slowFrames / s.perf.frames) * 100 : 0;
    lines.push(
      `掉帧             慢于 55fps：${s.perf.slowFrames} 帧（${pct.toFixed(1)}%）` +
        ` · 长于 33ms（肉眼卡顿）：${s.perf.stutterFrames} 帧`,
    );
  } else {
    lines.push('fps              —（样本不足：面板刚打开，等 1 秒再看）');
  }
  if (s.env && s.env.fpsCap != null) {
    const cap = s.env.fpsCap;
    const skipped = s.env.skippedFrames ?? 0;
    lines.push(
      cap > 0
        ? `帧率上限         ${cap}（设置面板 O；到目前为止跳过 ${skipped} 帧）`
        : `帧率上限         不限（设置面板 O 可限到 60/120/240）`,
    );
  }
  if (s.env) {
    lines.push(formatEnvLine(s.env));
    /*
     * 🔴 软件渲染的警告放在**最前面**：它是「帧率低一个数量级」的唯一决定性原因，
     * 而用户从 GPU 名字里读不出这件事
     * （2026-11 实测：Edge 走的是 `Microsoft Basic Render Driver` ⇒ 19.9 fps / 100% 掉帧；
     *  同一台机器换用能拿到独显的浏览器 ⇒ 165 fps）。
     */
    const softwareWarning = formatSoftwareRenderWarning(s.env.gpu);
    if (softwareWarning) lines.push(softwareWarning);
    const ratio =
      s.env.cssWidth * s.env.cssHeight > 0
        ? (s.env.bufferWidth * s.env.bufferHeight) / (s.env.cssWidth * s.env.cssHeight)
        : 1;
    /*
     * 只在**真的低帧**时才提示：165 Hz 的机器按 2.25 倍像素渲染完全没问题，
     * 那种情况下弹「先把缩放调回 100%」纯属噪音（2026-11 主人朋友的截图就是如此）。
     */
    const fpsLow = s.perf !== null && s.perf.fps < 50;
    if (ratio > 1.5 && fpsLow) {
      lines.push(
        `提示             每帧要画 ${ratio.toFixed(1)} 倍像素，且当前 fps < 50：` +
          `先把浏览器缩放调回 100% / 换低 dpr 的窗口，再谈其它优化`,
      );
    }
  } else {
    lines.push('渲染环境         —');
  }
  lines.push('--- STATE ---');
  lines.push(`STATE            ${s.stateText}`);
  lines.push(
    `phase            ${describePhaseName(s.phase)}(${s.phase})` +
      `  turn=${s.turnText}  inHand=${bool(s.inHand)}`,
  );
  lines.push(
    `flags(state)     placing=${bool(s.placing)} squatted=${bool(s.squatted)} canShoot=${bool(s.canShoot)}`,
  );
  lines.push(
    `aimTransition    ${num(s.aimTransition)}` +
      `  crosshairAlpha=${num(s.crosshairAlpha)}  <- 0 表示整条准星都不画`,
  );
  lines.push('--- INPUT ---');
  lines.push(
    `aimYaw           ${num(s.aimYaw)} rad = ${((s.aimYaw * 180) / Math.PI).toFixed(6)} deg`,
  );
  lines.push(
    `aimPitch         ${num(s.aimPitch)} rad = ${((s.aimPitch * 180) / Math.PI).toFixed(6)} deg` +
      `  elevationDeg=${num(s.elevationDeg)}`,
  );
  lines.push(`sideSpin         ${num(s.sideSpin)}  verticalSpin=${num(s.verticalSpin)}`);
  lines.push(`locTip           z=${num(s.tipZ)} m  y=${num(s.tipY)} m`);
  lines.push(`power            ${num(s.power)}`);
  lines.push(`cue.x/y/z        ${vec(s.cue)}`);
  lines.push(`cam.mode         ${s.camera.mode}`);
  lines.push(`cam.eye          ${vec(s.camera.eye)}`);
  lines.push(`cam.lookAt       ${vec(s.camera.lookAt)}`);
  lines.push(`stick.posePitch  ${num(s.stickPosePitch)} rad`);
  lines.push('--- PREDICTION ---');
  if (!p) {
    lines.push('（本帧没有预测：不在瞄准态 / 母球不在台面上）');
  } else {
    lines.push(`p0               ${vec(p.p0)}`);
    lines.push(`p1               ${vec(p.p1)}`);
    lines.push(`p2               ${vec(p.p2)}`);
    lines.push(`cue              ${vec(p.cue)}`);
    lines.push(`target           ${vec(p.target)}`);
    lines.push(`impactV1         ${vec(p.impactV1)}`);
    lines.push(
      `|p1-p0|          ${num(dP1P0)} m (${num(dP1P0 === null ? null : dP1P0 * 1000)} mm)  [水平 x/z]`,
    );
    lines.push(
      `|cue-p0|         ${num(dCueP0)} m (${num(dCueP0 === null ? null : dCueP0 * 1000)} mm)  [水平 x/z]`,
    );
    lines.push(`cueVSq           ${num(p.cueVSq)}`);
    lines.push(`targetVSq        ${num(p.targetVSq)}`);
    lines.push(`stepsRun         ${p.stepsRun}  stepAtImpact=${p.stepAtImpact}`);
    lines.push(
      `flags(pred)      impactOccured=${bool(p.impactOccured)} hasImpactTarget=${bool(p.hasImpactTarget)}` +
        ` pocketEntry=${bool(p.pocketEntry)} b1.active=${bool(p.cueBallActive)}` +
        ` targetNumber=${p.targetNumber}`,
    );
  }
  if (s.otherStick) {
    const o = s.otherStick;
    lines.push('--- OTHER STICK (T2 对手那根杆) ---');
    lines.push(
      `visible=${o.visible ? 1 : 0}  fromSeat=P${o.fromSeat + 1}  age=${o.ageMs.toFixed(0)}ms  ` +
        `stroking=${o.stroking ? 1 : 0}  packets=${o.packets}`,
    );
    lines.push(`packetCue       x=${num(o.cueX)}  z=${num(o.cueZ)}`);
    lines.push(
      `localCue        x=${o.localCueX === null ? '—' : num(o.localCueX)}  ` +
        `z=${o.localCueZ === null ? '—' : num(o.localCueZ)}`,
    );
    lines.push(
      `otherStickMesh  x=${o.meshX === null ? '—' : num(o.meshX)}  ` +
        `y=${o.meshY === null ? '—' : num(o.meshY)}  z=${o.meshZ === null ? '—' : num(o.meshZ)}`,
    );
    lines.push(`distToCue       ${o.distToCue === null ? '—' : o.distToCue.toFixed(3) + ' m'}`);
    lines.push('meshEnabled     ' + (o.meshEnabled === null ? '-' : o.meshEnabled ? '1' : '0'));
    lines.push(
      'minGap          ' +
        (o.minGap === null
          ? '-'
          : o.minGap.toFixed(3) + ' m' + (o.minGap < 0 ? '  <-- 穿模!' : '')),
    );
    lines.push('stickMeshes     ' + (s.stickMeshes === null ? '-' : s.stickMeshes));
    const la = s.localAim;
    if (la) {
      lines.push(
        `sendState       sink=${la.sink ? 1 : 0}  active=${la.active ? 1 : 0}  sent=${la.sent}  ` +
          `lastSentAge=${la.lastSentAgeMs < 0 ? '—' : la.lastSentAgeMs.toFixed(0) + 'ms'}`,
      );
    }
  }

  lines.push(`--- AIM SEGMENTS (source=${s.segmentSource}, R=${num(s.radius)}) ---`);
  if (s.segments.length === 0) {
    lines.push('（没有段数据）');
  }
  for (const seg of s.segments) {
    lines.push(
      `seg[${seg.index}] ${seg.name.padEnd(20)} ${seg.kind.padEnd(5)}` +
        ` vis=${seg.visible ? 1 : 0} alpha=${seg.alpha.toFixed(3)}` +
        ` len=${seg.distance.toFixed(6)} span=${seg.span.toFixed(6)} open=${seg.open.toFixed(6)}` +
        ` anchor=(${seg.x.toFixed(6)}, ${seg.z.toFixed(6)})` +
        ` dir=(${seg.dirX.toFixed(6)}, ${seg.dirZ.toFixed(6)})`,
    );
  }
  lines.push('==== 复制本段文字即可逐位复现同一帧 ====');
  return lines.join('\n');
}

/** FNV-1a 32 位（纯函数；只用于「两帧是否同一帧」的快速比对，不是密码学哈希） */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * **位形指纹**：把关键量按固定小数位拼成一个串再哈希 → 8 位十六进制。
 *
 * 用途：主人报数时可以只报指纹，我们就能瞬间判断「是不是同一帧」；
 * 或者对两次快照的指纹，若相同则该帧的所有关键量（含 5 段可见性与长度）逐位一致。
 */
export function debugFingerprint(s: DebugSnapshot): string {
  const p = s.prediction;
  const flags = p
    ? `${p.stepsRun}/${p.stepAtImpact}/${p.impactOccured ? 1 : 0}${p.hasImpactTarget ? 1 : 0}` +
      `${p.pocketEntry ? 1 : 0}${p.cueBallActive ? 1 : 0}`
    : 'x';
  const key = [
    vec(s.cue),
    num(s.aimYaw),
    num(s.aimPitch),
    num(s.power),
    num(s.sideSpin),
    num(s.verticalSpin),
    num(s.tipZ),
    num(s.tipY),
    p ? vec(p.p0) : 'x',
    p ? vec(p.p1) : 'x',
    p ? vec(p.cue) : 'x',
    p ? num(p.cueVSq) : 'x',
    p ? num(p.targetVSq) : 'x',
    flags,
    s.segments.map((seg) => `${seg.visible ? 1 : 0}:${num(seg.distance)}`).join(','),
  ].join('|');
  return fnv1a(key).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * URL 开关：`?debug=1`（`0`/`false` 明确关闭）或 `#debug`。
 *
 * 纯函数（吃 `search` / `hash` 字符串），所以能直接单测。
 */
export function debugEnabledFromUrl(search: string, hash: string): boolean {
  const flag = new URLSearchParams(search).get('debug');
  if (flag !== null) return flag !== '0' && flag !== 'false';
  return hash
    .replace(/^#/, '')
    .split(/[&,;]/)
    .some((token) => token === 'debug' || token.startsWith('debug='));
}

/** 读当前页面的 URL 开关（不在浏览器里时返回 false） */
function debugEnabledFromLocation(): boolean {
  if (typeof location === 'undefined') return false;
  return debugEnabledFromUrl(location.search, location.hash);
}

/**
 * 热键判定：`` ` ``（反引号）或 **F9**。
 *
 * 入参是结构化类型（只要有 `key` / `keyCode`），所以测试不必造真的 `KeyboardEvent`。
 * 两个键都不在原版键表（`view/fpcInput.ts`）与 `gview` 的 `V` 里。
 */
export function isDebugToggleKey(ev: {
  readonly key?: string;
  readonly keyCode?: number;
}): boolean {
  return ev.key === '`' || ev.key === 'F9' || ev.keyCode === 192 || ev.keyCode === 120;
}

// ---------------------------------------------------------------- 面板实现

/**
 * 面板样式。
 *
 * 🔴 选择器**全部以 `#debug-panel` 开头** ⇒ 关闭时（容器被摘掉）这份样式对画面
 *    零影响；开着时也**碰不到** `#hud` / `.pcol-*` 的任何元素。
 */
const DEBUG_PANEL_CSS = `
#debug-panel {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 20;
  width: 600px;
  max-width: calc(100% - 16px);
  /* 留出底部的原版提示条/消息框（开着面板时也能看见 HUD 在说什么） */
  max-height: calc(100% - 120px);
  overflow: auto;
  padding: 6px 8px 8px;
  background: rgba(8, 10, 14, 0.88);
  color: #cfe3ff;
  border: 1px solid rgba(120, 170, 255, 0.35);
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  line-height: 1.45;
  pointer-events: auto;
  user-select: text;
}
#debug-panel .dbg-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
#debug-panel .dbg-title { color: #ffae2f; font-weight: 700; letter-spacing: 0.08em; }
#debug-panel .dbg-fp { color: #7fd0ff; }
#debug-panel .dbg-copy {
  cursor: pointer;
  background: #1d2a3a;
  color: #cfe3ff;
  border: 1px solid rgba(120, 170, 255, 0.45);
  border-radius: 3px;
  padding: 1px 8px;
  font: inherit;
}
#debug-panel .dbg-status { color: #8ea3b8; margin-left: auto; }
#debug-panel .dbg-body { margin: 0; white-space: pre; }
`;

export interface DebugHudOptions {
  /**
   * 采样回调（**只在「开着 + 到点了」时被调用**）。
   *
   * 取数写在这里而不是写进 `frame()` 的参数，就是为了让「关闭时零计算」
   * 成为结构性事实（关闭时这条路径根本进不去）。
   */
  readonly sources: () => DebugSnapshotInput;
  /** 注入 DOM（默认真实 `document`；测试传桩） */
  readonly dom?: DebugDom;
  /** 初始开关（默认读 URL 的 `?debug=1` / `#debug`） */
  readonly enabled?: boolean;
  /** 是否装热键（默认装；测试传 `false`） */
  readonly hotkeys?: boolean;
  /** 采样周期毫秒（默认 100 = 10 Hz） */
  readonly sampleIntervalMs?: number;
  /**
   * 读渲染环境（canvas 的 CSS 尺寸 / 后备缓冲 / dpr）。
   *
   * 由 `main.ts` 提供而不是面板自己去 `document.getElementById`：
   * 面板要保持「不认识任何渲染实现」（它现在只吃纯数字）。
   */
  readonly envSource?: () => DebugRenderEnv | null;
}

export interface DebugHudHandle {
  /** 当前是否开着 */
  readonly enabled: boolean;
  /** 面板容器（**关闭时是 `null`**——容器真的不在 DOM 里） */
  container(): HTMLElement | null;
  /** 开 / 关（幂等） */
  setEnabled(on: boolean): void;
  /** 切换，返回切换后的状态 */
  toggle(): boolean;
  /** **每帧**调用；关闭/未到采样点时立刻返回（不做任何取值与格式化） */
  frame(nowMs: number): void;
  /** 最近一次采样（关闭或还没采过是 `null`） */
  snapshot(): DebugSnapshot | null;
  /** 最近一次格式化出来的文本（「一键复制」复制的就是它；关闭后是空串） */
  reportText(): string;
  /** 摘掉热键与 DOM（页面卸载时用） */
  dispose(): void;
}

/** 取剪贴板写入器（没有就返回 null，绝不抛） */
function readClipboardWriter(): { writeText(text: string): Promise<void> } | null {
  const clip = globalThis.navigator?.clipboard;
  return clip ?? null;
}

/**
 * 建面板（**不动任何游戏状态**）。
 *
 * 生命周期：
 * ```
 * createDebugHud()  ── 默认关闭 ⇒ 不建容器、不注样式（页面上什么都没有）
 *   setEnabled(true)  ── 建容器 + 注样式 + 立刻允许采样
 *   frame(now)        ── 每帧调；内部 10 Hz 节流 + 文本未变则不碰 DOM
 *   setEnabled(false) ── 摘掉容器与样式（完全消失）
 * ```
 */
export function createDebugHud(options: DebugHudOptions): DebugHudHandle {
  const dom = options.dom ?? DEFAULT_DOM;
  const interval = options.sampleIntervalMs ?? DEBUG_SAMPLE_INTERVAL_MS;
  const sources = options.sources;

  let enabled = options.enabled ?? debugEnabledFromLocation();
  let panel: HTMLElement | null = null;
  let styleEl: HTMLElement | null = null;
  let bodyEl: HTMLElement | null = null;
  let fpEl: HTMLElement | null = null;
  let statusEl: HTMLElement | null = null;

  /** 上一次采样时刻；`−∞` = 下一次 `frame()` 立刻采（刚打开时手感要即时） */
  let lastSampleMs = Number.NEGATIVE_INFINITY;
  /** 上一次**写进 DOM** 的文本（逐字相同就不碰 DOM） */
  let lastWritten = '';
  let lastText = '';
  let lastSnapshot: DebugSnapshot | null = null;

  /**
   * 最近若干帧的**间隔**（ms）。这是帧率统计的唯一数据源。
   *
   * ⚠️ 必须在 `frame()` 的**节流之前**攒：10 Hz 的采样点只够看「平均值」，
   *    而「偶尔卡一下」正是单帧抖动 —— 采样点看不到它。
   */
  const frameDeltas: number[] = [];
  /** 上一帧的时刻（`NaN` = 还没量过 / 刚重置） */
  let lastFrameMs = Number.NaN;

  /** 把这一帧的间隔记进窗口（超过 500 ms 的跳变视为切后台，丢弃并重新起算） */
  const pushFrameDelta = (nowMs: number): void => {
    if (Number.isFinite(lastFrameMs)) {
      const dt = nowMs - lastFrameMs;
      if (dt > 0 && dt <= 500) {
        frameDeltas.push(dt);
        if (frameDeltas.length > PERF_WINDOW_FRAMES) frameDeltas.shift();
      } else if (dt > 500) {
        frameDeltas.length = 0; // 切标签页 / 断点 / 长时间挂起：旧样本没意义
      }
    }
    lastFrameMs = nowMs;
  };

  const setStatus = (text: string): void => {
    if (statusEl) statusEl.textContent = text;
  };

  /**
   * 「一键复制」。
   *
   * 🔴 2026-11（主人报「复制失败：浏览器未提供剪贴板 API」）：
   * 局域网地址 `http://192.168.x.x:7777` **不是安全上下文**，`navigator.clipboard` 不存在；
   * 而主人一直以为复制成功了，结果连贴了同一份旧快照（排查绕了半天）。
   *
   * 三级降级：
   * 1. `navigator.clipboard.writeText()`（安全上下文）；
   * 2. 隐藏 `<textarea>` + `document.execCommand('copy')`（老办法，http 下可用）；
   * 3. 自动全选面板里的文本，提示主人按 `Ctrl+C`。
   */
  const copyReport = async (): Promise<void> => {
    if (lastText === '') {
      setStatus('还没有采样');
      return;
    }

    const clip = readClipboardWriter();
    if (clip) {
      try {
        await clip.writeText(lastText);
        setStatus(`已复制 ${lastText.length} 字符`);
        return;
      } catch {
        /* 落到下一级 */
      }
    }

    // ---- 降级 2：老式 execCommand ----
    try {
      const doc = (globalThis as { document?: unknown }).document as
        (Document & { execCommand?: (cmd: string) => boolean }) | undefined;
      if (doc && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = lastText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        doc.body.appendChild(ta);
        ta.select();
        const ok = doc.execCommand('copy');
        doc.body.removeChild(ta);
        if (ok) {
          setStatus(`已复制 ${lastText.length} 字符（兼容模式）`);
          return;
        }
      }
    } catch {
      /* 落到下一级 */
    }

    // ---- 降级 3：全选文本，让主人自己 Ctrl+C ----
    try {
      const doc = (globalThis as { document?: unknown }).document as
        (Document & { getSelection?: () => Selection | null }) | undefined;
      const pre = bodyEl;
      if (doc && pre && doc.getSelection) {
        const range = doc.createRange();
        range.selectNodeContents(pre);
        const sel = doc.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    } catch {
      /* 忽略：至少还给了提示 */
    }
    setStatus('已全选文本，请按 Ctrl+C 复制');
  };

  const mount = (): void => {
    if (panel) return;
    const host = dom.host();
    if (!host) return;

    styleEl = dom.create('style');
    styleEl.textContent = DEBUG_PANEL_CSS;
    host.appendChild(styleEl);

    const root = dom.create('div');
    root.id = DEBUG_PANEL_ID;
    root.className = 'pcol-debug';

    const head = dom.create('div');
    head.className = 'dbg-head';
    const title = dom.create('span');
    title.className = 'dbg-title';
    title.textContent = 'DEBUG';
    fpEl = dom.create('span');
    fpEl.className = 'dbg-fp';
    fpEl.textContent = '#--------';
    const copyBtn = dom.create('button');
    copyBtn.className = 'dbg-copy';
    copyBtn.textContent = '一键复制';
    copyBtn.addEventListener('click', () => {
      void copyReport();
    });
    statusEl = dom.create('span');
    statusEl.className = 'dbg-status';
    statusEl.textContent = '10 Hz · ` 或 F9 关闭';
    head.appendChild(title);
    head.appendChild(fpEl);
    head.appendChild(copyBtn);
    head.appendChild(statusEl);

    bodyEl = dom.create('pre');
    bodyEl.className = 'dbg-body';
    bodyEl.textContent = '（等待采样…）';

    root.appendChild(head);
    root.appendChild(bodyEl);
    host.appendChild(root);
    panel = root;
  };

  const unmount = (): void => {
    panel?.remove();
    styleEl?.remove();
    panel = null;
    styleEl = null;
    bodyEl = null;
    fpEl = null;
    statusEl = null;
  };

  const setEnabled = (on: boolean): void => {
    if (on === enabled && (on ? panel !== null : panel === null)) return;
    enabled = on;
    if (on) {
      lastSampleMs = Number.NEGATIVE_INFINITY;
      lastWritten = '';
      // 刚打开时旧样本（含关闭期间的巨大跳变）必须丢掉，否则第一屏 fps 是假的
      frameDeltas.length = 0;
      lastFrameMs = Number.NaN;
      mount();
    } else {
      unmount();
      lastSnapshot = null;
      lastText = '';
      lastWritten = '';
    }
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (!isDebugToggleKey(ev)) return;
    const target = ev.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    ev.preventDefault();
    setEnabled(!enabled);
  };

  if (enabled) mount();
  if (options.hotkeys !== false && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  return {
    get enabled(): boolean {
      return enabled;
    },

    container(): HTMLElement | null {
      return panel;
    },

    setEnabled,

    toggle(): boolean {
      setEnabled(!enabled);
      return enabled;
    },

    frame(nowMs: number): void {
      // 🔴 关闭时**在这里就返回**：不取数、不格式化、不碰 DOM（见文件头 §二）
      if (!enabled || !bodyEl) return;

      // 帧率统计**每帧**都攒（10 Hz 的采样看不到单帧抖动）；其余取数仍按 10 Hz 节流
      pushFrameDelta(nowMs);

      if (nowMs - lastSampleMs < interval) return;
      lastSampleMs = nowMs;

      lastSnapshot = collectDebugSnapshot(
        {
          ...sources(),
          perf: summarizeFrameDeltas(frameDeltas),
          env: options.envSource ? options.envSource() : null,
        },
        nowMs,
      );
      lastText = formatDebugReport(lastSnapshot);
      if (lastText === lastWritten) return;
      lastWritten = lastText;
      bodyEl.textContent = lastText;
      if (fpEl) fpEl.textContent = `#${debugFingerprint(lastSnapshot)}`;
    },

    snapshot(): DebugSnapshot | null {
      return lastSnapshot;
    },

    reportText(): string {
      return lastText;
    },

    dispose(): void {
      if (options.hotkeys !== false && typeof window !== 'undefined') {
        window.removeEventListener('keydown', onKeyDown);
      }
      unmount();
      enabled = false;
      lastSnapshot = null;
      lastText = '';
      lastWritten = '';
    },
  };
}
