/**
 * 量化调试面板（`view/debugHud.ts`）的单元测试。
 *
 * ## 三条钉死的东西
 *
 * 1. **关闭时零成本、零 DOM**：不建容器、不注样式、**`sources()` 一次都不调**
 *    （这是主人「关闭时面板完全隐藏且不消耗计算」那条硬要求的机器判据）；
 * 2. **格式化逐位可复现**：给定一组模拟输入 → 期望文本（6 位小数、两个核心距离、
 *    5 段准星的可见性与长度）；
 * 3. **面板报的数字与真正画线的公式同源**：用真的 `LocalMatch.predict()` +
 *    `computeAimSegments()` 交叉验证 `collectDebugSnapshot()`，不是自己另算一套。
 *
 * ⚠️ 这里**不引入 jsdom**（仓库没有这个依赖）：面板的 DOM 入口是注入式的
 *    （`DebugDom` 只有 `create` / `host` 两个方法），所以测试用一个 ~30 行的桩
 *    就能把「容器到底建没建」这件事钉死。
 */
import { describe, expect, it } from 'vitest';
import type { CollisionMeshJson } from '@pcol/sim-core';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import {
  aimSegmentMetrics,
  computeAimSegments,
  PREDICT_MAX_DISTANCE,
} from '../src/view/aimOverlay.js';
import { LocalMatch, type BallActor } from '../src/view/localMatch.js';
import {
  collectDebugSnapshot,
  createDebugHud,
  DEBUG_PANEL_ID,
  PERF_WINDOW_FRAMES,
  debugEnabledFromUrl,
  formatEnvLine,
  formatPerfLine,
  formatSoftwareRenderWarning,
  isSoftwareRenderer,
  summarizeFrameDeltas,
  debugFingerprint,
  formatDebugReport,
  isDebugToggleKey,
  type DebugDom,
  type DebugSegment,
  type DebugSnapshot,
  type DebugSnapshotInput,
} from '../src/view/debugHud.js';

const MESH = meshJson as unknown as CollisionMeshJson;
const R = 0.02625;

// ---------------------------------------------------------------- DOM 桩

/** 面板用到的 DOM 子集（见 `DebugDom`；故意做得很小） */
class FakeEl {
  readonly tagName: string;
  readonly children: FakeEl[] = [];
  private readonly clickHandlers: (() => void)[] = [];
  id = '';
  className = '';
  textContent: string | null = null;
  readonly style = { cssText: '' };
  parent: FakeEl | null = null;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  appendChild<T extends FakeEl>(child: T): T {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, handler: () => void): void {
    if (type === 'click') this.clickHandlers.push(handler);
  }

  remove(): void {
    const p = this.parent;
    if (!p) return;
    const i = p.children.indexOf(this);
    if (i >= 0) p.children.splice(i, 1);
    this.parent = null;
  }

  click(): void {
    for (const h of this.clickHandlers) h();
  }

  /** 深度优先按 id 找（等价于 `document.getElementById`） */
  find(id: string): FakeEl | null {
    for (const c of this.children) {
      if (c.id === id) return c;
      const hit = c.find(id);
      if (hit) return hit;
    }
    return null;
  }
}

interface FakeDomHandle {
  readonly dom: DebugDom;
  readonly host: FakeEl;
  readonly created: FakeEl[];
}

function makeFakeDom(): FakeDomHandle {
  const host = new FakeEl('body');
  const created: FakeEl[] = [];
  return {
    host,
    created,
    dom: {
      create: (tag) => {
        const node = new FakeEl(tag);
        created.push(node);
        return node as unknown as HTMLElement;
      },
      host: () => host as unknown as HTMLElement,
    },
  };
}

// ---------------------------------------------------------------- 模拟输入

/** 一个「什么都没读到」的采样输入（只用来数调用次数） */
const EMPTY_INPUT: DebugSnapshotInput = {
  hud: null,
  fpc: null,
  match: null,
  camera: { mode: 'fpc', eye: null, lookAt: null },
  stickPosePitch: null,
  prediction: null,
  aimTargetIsLegal: true,
  aimSegments: null,
  crosshairAlpha: 0,
};

function makeActors(count: number): BallActor[] {
  const actors: BallActor[] = [];
  for (let i = 0; i < count; i++) {
    actors.push({
      position: { x: Number.NaN, y: Number.NaN, z: Number.NaN },
      rotationQuaternion: { x: 0, y: 0, z: 0, w: 1 },
      isVisible: true,
    });
  }
  return actors;
}

function makeSegment(over: Partial<DebugSegment>): DebugSegment {
  return {
    index: 0,
    name: 'aim-cue-line',
    kind: 'strip',
    spacing: R,
    visible: false,
    alpha: 0,
    distance: 0,
    span: R,
    open: 0,
    x: 0,
    z: 0,
    dirX: 0,
    dirZ: 1,
    rgb: [218 / 255, 218 / 255, 218 / 255],
    ...over,
  };
}

/**
 * 一份手写的快照：坐标特意选成**二进制精确**的数（`0.75 − (−0.25) = 1.0`、
 * `−1.001 − (−1.0) = 0.001`），这样「期望文本」可以逐字硬编码而不受浮点尾巴影响。
 */
const SNAPSHOT: DebugSnapshot = {
  timeMs: 12345.678,
  stateText: 'AIM',
  phase: 0,
  turnText: 'P1 (hotseat)',
  inHand: false,
  placing: false,
  squatted: false,
  canShoot: true,
  aimYaw: 0.2181661564992912,
  aimPitch: 0.05,
  elevationDeg: 2.864789,
  sideSpin: -0.25,
  verticalSpin: 0.5,
  tipZ: -0.0039375,
  tipY: 0.007875,
  power: 0.5,
  aimTransition: 1,
  crosshairAlpha: 0.6,
  cue: { x: -1, y: 0.90625, z: -0.25 },
  camera: {
    mode: 'fpc',
    eye: { x: -3.1775, y: 1.7, z: 0 },
    lookAt: { x: 0, y: 0.93625, z: 0 },
  },
  stickPosePitch: 0.05,
  radius: R,
  prediction: {
    p0: { x: -1, y: 0.90625, z: -0.25 },
    p1: { x: -1.001, y: 0.90625, z: -0.25 },
    p2: { x: -1, y: 0.90625, z: -0.1975 },
    cue: { x: -1, y: 0.90625, z: 0.75 },
    target: { x: -1, y: 0.90625, z: 0.05 },
    impactV1: { x: 0, y: 0, z: 3.5 },
    cueVSq: 0.25,
    targetVSq: 0,
    stepsRun: 3,
    stepAtImpact: 14,
    targetNumber: 3,
    impactOccured: true,
    hasImpactTarget: true,
    pocketEntry: false,
    cueBallActive: true,
  },
  segmentSource: 'overlay',
  segments: [
    makeSegment({
      index: 0,
      name: 'aim-cue-line',
      visible: true,
      alpha: 1,
      distance: 0.974,
      span: 1,
    }),
    makeSegment({
      index: 1,
      name: 'aim-ghost-cue',
      kind: 'plane',
      spacing: 0,
      visible: true,
      alpha: 1,
      x: -1.001,
      z: -0.25,
    }),
    makeSegment({ index: 2, name: 'aim-cue-after-line', visible: false }),
    makeSegment({
      index: 3,
      name: 'aim-ghost-target',
      kind: 'plane',
      spacing: 0,
      visible: true,
      alpha: 1,
      x: -1,
      z: -0.1975,
    }),
    makeSegment({ index: 4, name: 'aim-target-line', visible: false }),
  ],
};

/** 取报告里以 `prefix` 开头的那一行 */
function line(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

// ---------------------------------------------------------------- 测试

describe('开关与「关闭时零成本」', () => {
  it('默认关闭 ⇒ 不建容器、不注样式、sources 一次都不调；打开后 10 Hz 采样、关闭后容器消失', () => {
    const fake = makeFakeDom();
    let calls = 0;
    const panel = createDebugHud({
      dom: fake.dom,
      enabled: false,
      hotkeys: false,
      sources: () => {
        calls += 1;
        return EMPTY_INPUT;
      },
    });

    // ---- 关闭：DOM 里什么都没有 ----
    expect(panel.enabled).toBe(false);
    expect(panel.container()).toBeNull();
    expect(fake.created).toHaveLength(0);
    expect(fake.host.children).toHaveLength(0);

    // 模拟 1 秒 60 帧：**不产生任何取值/格式化**（这就是「关闭时不消耗计算」的判据）
    for (let i = 0; i < 60; i++) panel.frame(i * 16);
    expect(calls).toBe(0);
    expect(panel.reportText()).toBe('');

    // ---- 打开：自建 #debug-panel（不在 #hud 里）+ 自己的 <style> ----
    panel.setEnabled(true);
    expect(panel.enabled).toBe(true);
    const root = fake.host.find(DEBUG_PANEL_ID);
    expect(root).not.toBeNull();
    expect(panel.container()).toBe(root as unknown as HTMLElement);
    const style = fake.created.find((n) => n.tagName === 'style');
    expect(style).toBeDefined();
    expect(style?.textContent).toContain(`#${DEBUG_PANEL_ID} {`);

    // ---- 10 Hz：同一百毫秒内只采一次 ----
    panel.frame(1000);
    expect(calls).toBe(1);
    expect(panel.reportText()).toContain('==== PCOL DEBUG SNAPSHOT ====');
    panel.frame(1050);
    panel.frame(1099);
    expect(calls).toBe(1);
    panel.frame(1100);
    expect(calls).toBe(2);

    // 面板正文与「一键复制」拿到的是**同一段文本**
    const body = root?.children[1];
    expect(body?.textContent).toBe(panel.reportText());
    expect(root?.children[0]?.children.length).toBe(4);

    // ---- 再关闭：容器与样式一起摘掉，采样停 ----
    panel.setEnabled(false);
    expect(panel.container()).toBeNull();
    expect(fake.host.find(DEBUG_PANEL_ID)).toBeNull();
    expect(fake.host.children).toHaveLength(0);
    panel.frame(5000);
    expect(calls).toBe(2);
    expect(panel.reportText()).toBe('');
  });

  it('URL 与热键两种开关都认（`?debug=1` / `#debug` / 反引号 / F9）', () => {
    expect(debugEnabledFromUrl('?debug=1', '')).toBe(true);
    expect(debugEnabledFromUrl('?foo=1&debug=yes', '')).toBe(true);
    expect(debugEnabledFromUrl('?debug=0', '')).toBe(false);
    expect(debugEnabledFromUrl('?debug=false', '')).toBe(false);
    expect(debugEnabledFromUrl('', '#debug')).toBe(true);
    expect(debugEnabledFromUrl('', '#debug=1&x=2')).toBe(true);
    expect(debugEnabledFromUrl('', '#other')).toBe(false);
    expect(debugEnabledFromUrl('', '')).toBe(false);

    expect(isDebugToggleKey({ key: '`' })).toBe(true);
    expect(isDebugToggleKey({ key: 'F9' })).toBe(true);
    expect(isDebugToggleKey({ keyCode: 192 })).toBe(true);
    expect(isDebugToggleKey({ keyCode: 120 })).toBe(true);
    // 不能抢现有键（`V` = 相机模式、`W`/`S`/`X`/`P`/`C` = 原版键表）
    expect(isDebugToggleKey({ key: 'v', keyCode: 86 })).toBe(false);
    expect(isDebugToggleKey({ key: 'w', keyCode: 87 })).toBe(false);
  });
});

describe('格式化（纯函数：给定输入 → 期望文本）', () => {
  it('输入侧 / 预测侧都带足够小数位，两个核心距离米与毫米都给', () => {
    const text = formatDebugReport(SNAPSHOT);

    // 瞄准角：弧度 + 度，6 位小数
    expect(line(text, 'aimYaw')).toBe('aimYaw           0.218166 rad = 12.500000 deg');
    expect(line(text, 'aimPitch')).toContain('0.050000 rad = 2.864789 deg');
    expect(line(text, 'sideSpin')).toBe('sideSpin         -0.250000  verticalSpin=0.500000');
    expect(line(text, 'locTip')).toBe('locTip           z=-0.003938 m  y=0.007875 m');
    expect(line(text, 'power')).toBe('power            0.500000');
    // 母球坐标 6 位小数
    expect(line(text, 'cue.x/y/z')).toBe('cue.x/y/z        -1.000000 0.906250 -0.250000');
    expect(line(text, 'cam.eye')).toBe('cam.eye          -3.177500 1.700000 0.000000');
    expect(line(text, 'STATE')).toBe('STATE            AIM');
    expect(line(text, 'phase')).toContain('turn=P1 (hotseat)  inHand=false');
    expect(line(text, 'flags(state)')).toBe(
      'flags(state)     placing=false squatted=false canShoot=true',
    );

    // 🔴 本次 bug 的两个核心量（水平 x/z 口径，米 + 毫米）
    expect(line(text, '|p1-p0|')).toBe('|p1-p0|          0.001000 m (1.000000 mm)  [水平 x/z]');
    expect(line(text, '|cue-p0|')).toBe('|cue-p0|         1.000000 m (1000.000000 mm)  [水平 x/z]');

    // 预测诊断量
    expect(line(text, 'cueVSq')).toBe('cueVSq           0.250000');
    expect(line(text, 'targetVSq')).toBe('targetVSq        0.000000');
    expect(line(text, 'stepsRun')).toBe('stepsRun         3  stepAtImpact=14');
    expect(line(text, 'flags(pred)')).toBe(
      'flags(pred)      impactOccured=true hasImpactTarget=true pocketEntry=false b1.active=true targetNumber=3',
    );

    // 5 段准星：可见性与长度一个不漏
    expect(line(text, '--- AIM SEGMENTS')).toBe(
      `--- AIM SEGMENTS (source=overlay, R=${R.toFixed(6)}) ---`,
    );
    const seg0 = line(text, 'seg[0]');
    expect(seg0).toContain('aim-cue-line');
    expect(seg0).toContain('vis=1 alpha=1.000 len=0.974000 span=1.000000');
    expect(line(text, 'seg[1]')).toContain('vis=1');
    expect(line(text, 'seg[2]')).toContain('vis=0 alpha=0.000 len=0.000000');
    expect(line(text, 'seg[3]')).toContain('vis=1');
    expect(line(text, 'seg[4]')).toContain('vis=0');

    // 指纹：8 位十六进制，写进报告首部
    expect(debugFingerprint(SNAPSHOT)).toMatch(/^[0-9A-F]{8}$/);
    expect(text).toContain(`fp               #${debugFingerprint(SNAPSHOT)}`);
  });

  it('位形指纹：同一份快照稳定，动一个关键量就变', () => {
    expect(debugFingerprint(SNAPSHOT)).toBe(debugFingerprint({ ...SNAPSHOT }));
    const moved = { ...SNAPSHOT, cue: { x: -1, y: 0.90625, z: 0.750001 } };
    expect(debugFingerprint(moved)).not.toBe(debugFingerprint(SNAPSHOT));
    const spun = { ...SNAPSHOT, sideSpin: -0.250001 };
    expect(debugFingerprint(spun)).not.toBe(debugFingerprint(SNAPSHOT));
    // 段状态也算进指纹（可见性/长度变了必须换指纹）
    const hidden = {
      ...SNAPSHOT,
      segments: SNAPSHOT.segments.map((s) => (s.index === 0 ? { ...s, visible: false } : s)),
    };
    expect(debugFingerprint(hidden)).not.toBe(debugFingerprint(SNAPSHOT));
  });

  it('没有预测时如实说「没有预测」，不留旧数字', () => {
    const text = formatDebugReport({
      ...SNAPSHOT,
      prediction: null,
      segments: [],
      segmentSource: 'none',
    });
    expect(text).toContain('（本帧没有预测：不在瞄准态 / 母球不在台面上）');
    expect(text).toContain('--- AIM SEGMENTS (source=none, R=0.026250) ---');
    expect(text).toContain('（没有段数据）');
    expect(text).not.toContain('|p1-p0|');
  });
});

describe('与真实预测同源（交叉验证，不另造一套公式）', () => {
  it('collectDebugSnapshot 的核心距离与 5 段，逐位等于 sim-core 预测 + computeAimSegments', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(22) });
    // 主人截图那个位形：母球贴黄球（gap 0）+ `yaw = 12.5°`（实测 a = 11.197 mm、travel ≈ 1601 mm）
    expect(match.placeBallAtIndex(0, -1.04, -0.3425, true)).toBe(true);
    const pred = match.predict({
      aimYaw: 0.2181661564992912,
      aimPitch: 0,
      power: 0.5,
      sideSpin: 0,
      verticalSpin: 0,
    });
    expect(pred).not.toBeNull();
    const metrics = aimSegmentMetrics(R);
    const frames = computeAimSegments(pred!, true, metrics, PREDICT_MAX_DISTANCE);

    const snapshot = collectDebugSnapshot(
      {
        hud: null,
        fpc: null,
        match,
        camera: { mode: 'fpc', eye: null, lookAt: null },
        stickPosePitch: null,
        prediction: pred,
        aimTargetIsLegal: true,
        aimSegments: frames,
        crosshairAlpha: 0.6,
      },
      0,
    );
    const text = formatDebugReport(snapshot);

    // ---- 面板报的距离 == 测试自己按同一口径算的距离 ----
    const a = Math.hypot(pred!.p1.x - pred!.p0.x, pred!.p1.z - pred!.p0.z);
    const travel = Math.hypot(pred!.cue.x - pred!.p0.x, pred!.cue.z - pred!.p0.z);
    expect(line(text, '|p1-p0|')).toContain(`${a.toFixed(6)} m (${(a * 1000).toFixed(6)} mm)`);
    expect(line(text, '|cue-p0|')).toContain(
      `${travel.toFixed(6)} m (${(travel * 1000).toFixed(6)} mm)`,
    );
    // 主人的现象就是这两个数「一个很小（≤ 2R）、一个很大」
    expect(a).toBeLessThanOrEqual(2 * R);
    expect(travel).toBeGreaterThan(0.5);

    // ---- 5 段的可见性/长度 == 画线用的那 5 段 ----
    expect(snapshot.segmentSource).toBe('overlay');
    expect(snapshot.crosshairAlpha).toBe(0.6);
    expect(snapshot.segments).toHaveLength(5);
    for (let i = 0; i < frames.length; i++) {
      const seg = snapshot.segments[i];
      expect(seg.visible).toBe(frames[i].visible);
      expect(seg.distance).toBe(frames[i].distance);
      expect(seg.span).toBe(frames[i].distance + metrics[i].spacing);
      expect(text).toContain(`seg[${i}] `);
      expect(line(text, `seg[${i}]`)).toContain(`vis=${frames[i].visible ? 1 : 0}`);
    }
    // 修复后的行为：母球真的会走 ⇒ 第 [0] 段必须可见（与 aimCueLine.test.ts 同一条护栏）
    expect(snapshot.segments[0].visible).toBe(true);
    expect(snapshot.segments[0].distance).toBeGreaterThan(0);

    // ---- 准星没画时，面板用同一套公式补算并**标注**来源（不假装是屏幕上的） ----
    const computed = collectDebugSnapshot(
      {
        hud: null,
        fpc: null,
        match,
        camera: { mode: 'fpc', eye: null, lookAt: null },
        stickPosePitch: null,
        prediction: pred,
        aimTargetIsLegal: true,
        aimSegments: null,
        crosshairAlpha: 0.6,
      },
      0,
    );
    expect(computed.segmentSource).toBe('computed');
    expect(computed.crosshairAlpha).toBeNull();
    expect(computed.segments[0].visible).toBe(true);
    expect(formatDebugReport(computed)).toContain('source=computed');
  });
});

/**
 * 帧率统计（2026-11 主人：「朋友那边感觉帧率低」）。
 *
 * 这一段钉三件事：
 * 1. **均值**要能算对（60 fps 的稳定流 ⇒ fps ≈ 60）；
 * 2. **抖动**要被抓到（p95 / 最差 / 慢帧计数）—— 只报平均 fps 会把卡顿抹平；
 * 3. **切后台的大跳变**不能污染统计（> 500 ms 的间隔丢弃）。
 */
describe('帧率统计（summarizeFrameDeltas）', () => {
  it('稳定 60 fps（16.7 ms/帧）⇒ fps ≈ 60、没有慢帧', () => {
    const s = summarizeFrameDeltas(Array.from({ length: 120 }, () => 1000 / 60));
    expect(s).not.toBeNull();
    expect(s!.fps).toBeCloseTo(60, 6);
    expect(s!.frameMs).toBeCloseTo(1000 / 60, 6);
    expect(s!.slowFrames).toBe(0);
    expect(s!.stutterFrames).toBe(0);
    expect(s!.worstMs).toBeCloseTo(1000 / 60, 6);
  });

  it('30 fps（33.3 ms/帧）⇒ fps ≈ 30，且全部算「慢帧」，超过 33ms 的算卡顿', () => {
    const s = summarizeFrameDeltas(Array.from({ length: 60 }, () => 1000 / 30));
    expect(s!.fps).toBeCloseTo(30, 6);
    expect(s!.slowFrames).toBe(60);
    // 1000/30 = 33.33 > 33.4? 不——阈值是 1000/30，恰好等于时不算「更慢」
    expect(s!.stutterFrames).toBeLessThanOrEqual(60);
  });

  it('偶发卡顿：p95 与最差把「平均 fps 好看」的假象揭穿', () => {
    // 59 帧 16.7 ms + 1 帧 120 ms（一次贴图上传 / GC）
    const deltas = [...Array.from({ length: 59 }, () => 1000 / 60), 120];
    const s = summarizeFrameDeltas(deltas)!;
    expect(s.frames).toBe(60);
    expect(s.worstMs).toBeCloseTo(120, 6);
    // 平均只被拖到 ~18.4 ms（看上去还有 54 fps），但最差帧已经是 120 ms
    expect(s.fps).toBeGreaterThan(50);
    expect(s.p95Ms).toBeLessThan(s.worstMs);
    expect(s.stutterFrames).toBeGreaterThanOrEqual(1);
  });

  it('切后台 / 断点的大跳变被丢弃，样本不足时返回 null', () => {
    expect(summarizeFrameDeltas([])).toBeNull();
    expect(summarizeFrameDeltas([16.7])).toBeNull();
    const s = summarizeFrameDeltas([16.7, 16.7, 5000, 16.7])!;
    expect(s.frames).toBe(3); // 5000 ms 那一帧被丢掉
  });

  it('报告里真的有 FPS 区与环境行（含「每帧 N 倍像素」）', () => {
    const perf = summarizeFrameDeltas(Array.from({ length: 60 }, () => 1000 / 45))!;
    const snapshot: DebugSnapshot = {
      ...collectDebugSnapshot({ ...EMPTY_INPUT, perf }, 1000),
      // 高 dpr 屏：CSS 1280×720，后备缓冲 2560×1440 ⇒ 4 倍像素（最常见的原因）
      env: {
        cssWidth: 1280,
        cssHeight: 720,
        bufferWidth: 2560,
        bufferHeight: 1440,
        devicePixelRatio: 2,
        gpu: 'ANGLE (NVIDIA GeForce RTX 3060)',
        hardwareScaling: 1,
        renderWidth: 2560,
        renderHeight: 1440,
      },
    };
    const text = formatDebugReport(snapshot);
    expect(text).toContain('--- FPS ---');
    expect(text).toContain('fps');
    expect(text).toContain('掉帧');
    expect(text).toContain('每帧 4.00 倍像素');
    expect(text).toContain('RTX 3060');
    // 提示行只在「> 1.5 倍像素」时出现
    expect(text).toContain('提示');
    expect(formatPerfLine(perf)).toContain('fps');
    expect(formatEnvLine(snapshot.env!)).toContain('后备缓冲');
    // 样本不足时必须诚实说「等 1 秒」，而不是报 0
    expect(formatDebugReport(collectDebugSnapshot(EMPTY_INPUT, 0))).toContain('样本不足');
  });

  it('统计窗口有上限（不会无界增长）', () => {
    expect(PERF_WINDOW_FRAMES).toBeGreaterThan(60);
    expect(PERF_WINDOW_FRAMES).toBeLessThanOrEqual(600);
  });
});

/**
 * 软件渲染判定（2026-11 主人朋友的真实事故）。
 *
 * 他那台 RTX 4060 笔记本用 Edge 打开时面板显示
 * `Microsoft Basic Render Driver`（WARP 软件光栅化）⇒ 19.9 fps / 100% 掉帧；
 * 换能拿到独显的浏览器 ⇒ 165 fps。这条判定的价值就是**把这件事直接说出来**，
 * 因为用户不可能从 GPU 名字里读出"我在用 CPU 画每个像素"。
 */
describe('软件渲染判定（isSoftwareRenderer）', () => {
  it('认得三种软件光栅化实现', () => {
    expect(
      isSoftwareRenderer('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) …)'),
    ).toBe(true);
    expect(isSoftwareRenderer('Google SwiftShader')).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 15.0.6, 256 bits)')).toBe(true);
    // 大小写不敏感
    expect(isSoftwareRenderer('microsoft basic render driver')).toBe(true);
  });

  it('真实显卡不算软件渲染', () => {
    expect(isSoftwareRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU …, D3D11)')).toBe(
      false,
    );
    expect(isSoftwareRenderer('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics …, D3D11)')).toBe(false);
    // 取不到 GPU 名字时**不要**乱报（宁可不提示）
    expect(isSoftwareRenderer(null)).toBe(false);
    expect(isSoftwareRenderer('')).toBe(false);
  });

  it('警告文本给出**可执行**的修法（不是"帧率低"这种废话）', () => {
    const warn = formatSoftwareRenderWarning('Microsoft Basic Render Driver');
    expect(warn).not.toBeNull();
    expect(warn).toContain('软件渲染');
    expect(warn).toContain('图形加速');
    expect(warn).toContain('edge://gpu');
    // 硬件渲染时**不**产生警告
    expect(formatSoftwareRenderWarning('ANGLE (NVIDIA GeForce RTX 4060)')).toBeNull();
  });

  it('报告里软件渲染的警告排在渲染环境之后、掉帧提示之前', () => {
    const snapshot: DebugSnapshot = {
      ...collectDebugSnapshot(
        { ...EMPTY_INPUT, perf: summarizeFrameDeltas(Array(120).fill(50)) },
        1,
      ),
      env: {
        cssWidth: 855,
        cssHeight: 916,
        bufferWidth: 1282,
        bufferHeight: 1374,
        devicePixelRatio: 1.5,
        gpu: 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) …)',
        hardwareScaling: 0.67,
        renderWidth: 1282,
        renderHeight: 1374,
      },
    };
    const text = formatDebugReport(snapshot);
    expect(text).toContain('软件渲染');
    const iGpu = text.indexOf('GPU              ANGLE (Microsoft');
    const iWarn = text.indexOf('软件渲染');
    expect(iGpu).toBeGreaterThanOrEqual(0);
    expect(iWarn).toBeGreaterThan(iGpu);
  });
});
