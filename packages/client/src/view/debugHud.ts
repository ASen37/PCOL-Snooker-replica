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
}

/** 采样的**原始来源**（由 `main.ts` 装配；只读，绝不写游戏状态） */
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
}

// ---------------------------------------------------------------- 纯函数

/** 把点复制成只读纯数据（**不持有**活对象，避免面板把物理世界钉住） */
function copyPoint(p: Point3): DebugVec3 {
  return { x: p.x, y: p.y, z: p.z };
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
  lines.push('--- STATE ---');
  lines.push(`STATE            ${s.stateText}`);
  lines.push(
    `phase            ${s.phase === MatchPhase.SIMULATING ? 'SIMULATING' : 'READY'}(${s.phase})` +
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

  const setStatus = (text: string): void => {
    if (statusEl) statusEl.textContent = text;
  };

  const copyReport = async (): Promise<void> => {
    if (lastText === '') {
      setStatus('还没有采样');
      return;
    }
    const clip = readClipboardWriter();
    if (!clip) {
      setStatus('复制失败：浏览器未提供剪贴板 API，请手动选中文本');
      return;
    }
    try {
      await clip.writeText(lastText);
      setStatus(`已复制 ${lastText.length} 字符`);
    } catch (err) {
      setStatus(`复制失败：${err instanceof Error ? err.message : String(err)}`);
    }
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
      if (nowMs - lastSampleMs < interval) return;
      lastSampleMs = nowMs;

      lastSnapshot = collectDebugSnapshot(sources(), nowMs);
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
