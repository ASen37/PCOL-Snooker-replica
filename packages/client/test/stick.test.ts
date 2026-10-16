/**
 * 球杆摆姿接线（`view/stick.ts`）的单测 —— **专钉主人报的那个 bug**：
 *
 * > 「出杆后球杆还会向前跟随母球移动一段距离。」
 *
 * ## 被钉住的链路
 *
 * ```
 * gview.tick()   : match.cueBallState()      → 活母球（物理每帧在推）
 * gview.tickAim(): stick.render({ cue, … })  → 同一个活母球进 pose
 * stick.render() : aimX = pose.cue.x + fx·back
 * ```
 *
 * 出杆瞬间 `beginStroke()` 会把球心锁存下来，`render()` 改用锁存值；
 * 所以「母球从 A 飞到 B」时球杆**必须停在 A 算出来的位置**，
 * 直到 `resetStroke()`（gview 在「重新进瞄准」的上升沿调用）才解锁。
 *
 * Babylon 只是最小桩（`test/setup/babylonStub.ts`）：这里验证的是**摆姿算术**，
 * 真实网格与观感由 `tools/smoke_render.py` + `tools/stick_follow_probe.py` 负责。
 */
import { describe, expect, it } from 'vitest';
import type { BabylonNS } from '../src/engine/babylon.js';
import { loadStick, STROKE_ANIM, type StickHandle, type StickPose } from '../src/view/stick.js';
import { slowDownDistance, type StrokeSpec } from '../src/view/stickStroke.js';

const BALL_R = 0.02625;
const TIP_R = 0.005;
/**
 * 静止时球杆**原点**（在杆尾附近）到球心的距离。
 *
 * 实测顶点半径剖面（`tools/_stickverts.py`）表明网格原点是杆尾那一端、
 * 局部 +X 指向杆尾；`stick.ts` 的位置公式是
 * `origin = tip − f · (ballRadius + tipRadius − leadingSpace)`，
 * 其中 `tip` 是「杆头中心」（含打点偏移）、`f` 是击球方向。
 * 静止时 `leadingSpace = −0.015`：
 *
 * ```
 * ballRadius + tipRadius − leadingSpace = 0.02625 + 0.005 + 0.015 = 0.04625
 * ```
 * 于是**杆尖顶点**（局部 `x = +0.005`）恰好落在球面上
 * （`0.04625 − 0.005 = 0.04125 = 球心到杆尖`，而球半径 0.02625 + 尖头 0.005 = 0.03125…
 *  —— 线上实测 `tools/_stickclip_probe.py` 的 `tipToCue = +0.015`，
 *  即杆尖离球面 15 mm，与「静止时杆头悬在球外」的原版观感一致）。
 *
 * ⚠️ 这个值**与改动前完全一致（0.04625）**：本轮只改了「方向 / 杆头位置」的接线，
 * 静止间距没动，所以 `stick.test.ts` 的既有基线不需要放宽。
 */
const REST_TIP_GAP = BALL_R + TIP_R - STROKE_ANIM.restLead;
/** `loadStick()` 的 scene 只会被转交给假材质工厂，这个占位永远不会当真的 Scene 用 */
const FAKE_SCENE = {} as never;

/** 出杆前的母球球心（与 `stickStroke.test.ts` / 线上实测同一个点） */
const CUE_A = { x: -1.04, y: 0.90625, z: -0.145 };
/** 出杆之后母球被击走 1.5 m 的位置 */
const CUE_B = { x: 0.46, y: 0.90625, z: -0.145 };
/** 站立态「人的站位」与其侧向单位向量（原版 `hi._update()` 用的两个输入） */
const BODY = { x: 0.5, y: 0, z: 0.25 };
const SIDE = { x: 0, y: 0, z: 1 };

/** 水平瞄准 +X 的一帧位姿 */
function pose(cue: { x: number; y: number; z: number }, over: Partial<StickPose> = {}): StickPose {
  return {
    cue,
    body: BODY,
    side: SIDE,
    aimYaw: 0,
    elevation: 0,
    stateRatio: 1,
    leadingSpace: STROKE_ANIM.restLead,
    ...over,
  };
}

/** 出杆参数（与原版开球那一杆同参数） */
function spec(power = 0.5): StrokeSpec {
  return {
    power,
    touchSpeed: 0.5 + 11 * power,
    slowDownDistance: slowDownDistance(power, BALL_R, TIP_R, 0),
    tipRadius: TIP_R,
    ballRadius: BALL_R,
    kissDir: { x: 1, y: 0, z: 0 },
  };
}

/** 水平瞄准时的杆头（网格原点）x：`cue.x − (R − tipR − leadingSpace)` */
function aimX(cueX: number, leadingSpace: number): number {
  return cueX + leadingSpace - (BALL_R + TIP_R);
}

async function makeStick(): Promise<{ handle: StickHandle; mesh: BabylonNS.Mesh }> {
  const handle = await loadStick(FAKE_SCENE, {});
  const mesh = handle.mesh;
  if (!mesh) throw new Error('球杆网格桩没挂上（loadStick 走了空句柄分支）');
  // `stateRatio === 0 → isVisible = false` 是原版行为，测试里要能读站立位姿就强制可见
  handle.setForceVisible(true);
  return { handle, mesh };
}

describe('球杆摆姿：瞄准态（基线公式，别改坏）', () => {
  it('球杆原点 = 球心 + leadingSpace − (R + tipR)，静止时离球心 0.04625 m', async () => {
    const { handle, mesh } = await makeStick();
    handle.render(pose(CUE_A));
    expect(mesh.isVisible).toBe(true);
    expect(mesh.position.x).toBeCloseTo(aimX(CUE_A.x, STROKE_ANIM.restLead), 4);
    expect(CUE_A.x - mesh.position.x).toBeCloseTo(REST_TIP_GAP, 4);
    expect(REST_TIP_GAP).toBeCloseTo(0.04625, 12);
    /*
     * 🔴 2026-11 定稿（摆姿 = 原版直接反解）：水平出杆的**未受限**姿态不再是
     * rotation.z = 0 —— `support − tip` 自带的「桥手高」抬升（0.5R + midR = 23 mm
     * over 0.66 m）让常态杆尾微翘 `asin(dir.y) ≈ 2.006°`（原版 `Ei.updateAnimation`
     * 用受限 `kissDir` 反解，同样是这个基线）。钉住这个值：它同时是相机
     * constrainedPitch 的常态输入（见 `fpc.ts` / `verify_fpc.py` 的口径说明）。
     */
    expect(mesh.rotation.z).toBeCloseTo(-0.03502355122154843, 12);
  });
});

describe('🔴 出杆后球杆不得被母球拖着走（本轮修复）', () => {
  it('母球被击走 1.5 m：球杆**原地不动**，锚点停在出杆瞬间的球心', async () => {
    const { handle, mesh } = await makeStick();
    handle.render(pose(CUE_A));
    const locked = mesh.position.x;
    expect(locked).toBeCloseTo(CUE_A.x - REST_TIP_GAP, 4);

    // 出杆：这一刻物理还没发杆（`pendingShot` 要等 S1+S2），球还在 A
    handle.beginStroke(spec(0.5), CUE_A);

    /*
     * 之后 gview 每帧传进来的 `cue` 都是**已经跑远**的活母球 B
     * ——修复前这里 `aimX = pose.cue.x + fx·back` 会让杆瞬间跳到 B 附近
     * （逐帧探针实测：连续 7 个帧对里 Δ杆sx 与 Δ母球cx 逐位相同）。
     */
    handle.render(pose(CUE_B));
    expect(mesh.position.x).toBeCloseTo(locked, 9);
    expect(mesh.position.x).not.toBeCloseTo(aimX(CUE_B.x, STROKE_ANIM.restLead), 6);

    // 再走几帧、再喂新的活母球位置，杆依然不动
    for (let i = 1; i <= 5; i++) {
      handle.advanceStroke(1 / 60, { x: CUE_B.x + i * 0.05, y: CUE_B.y, z: CUE_B.z }, BALL_R);
      handle.render(pose({ x: CUE_B.x + i * 0.05, y: CUE_B.y, z: CUE_B.z }));
      expect(mesh.position.x).toBeCloseTo(locked, 9);
    }
  });

  it('resetStroke()（gview 在「重新进瞄准」时调用）解除锁存 → 重新跟活母球', async () => {
    const { handle, mesh } = await makeStick();
    handle.render(pose(CUE_A));
    const locked = mesh.position.x;
    handle.beginStroke(spec(0.5), CUE_A);
    handle.render(pose(CUE_B));
    expect(mesh.position.x).toBeCloseTo(locked, 9);

    // 「出杆 → 自动起身 → 玩家再按 W 进瞄准」：`wasAiming` 走 false → true 的上升沿
    handle.resetStroke();
    handle.render(pose(CUE_B));
    expect(mesh.position.x).toBeCloseTo(aimX(CUE_B.x, STROKE_ANIM.restLead), 4);
    expect(mesh.position.x).not.toBeCloseTo(locked, 6);
  });

  it('advanceStroke 照旧吃「活母球」：随挥上限才放得开，杆真的送得出去', async () => {
    const { handle } = await makeStick();
    handle.render(pose(CUE_A));
    const delay = handle.beginStroke(spec(0.5), CUE_A);

    // 物理在 delay 之后发杆：母球以 3 m/s 离开（原版实测开球 ≈ 2.7 m/s）
    let t = 0;
    let cueX = CUE_A.x;
    while (handle.stroking && t < 3) {
      t += 1 / 60;
      if (t > delay) cueX += 3 / 60;
      handle.advanceStroke(1 / 60, { x: cueX, y: CUE_A.y, z: CUE_A.z }, BALL_R);
    }
    // distance_s3 = .015 + .5·.25·.9 = .1275：若 advanceStroke 也传锁存球心，
    // 「不许穿进球」的上限恒为 0，这里会退化成 ≈ 0（随挥被完全抑制）
    expect(handle.leadingSpace).toBeGreaterThan(0.1);
  });
});

describe('站立态（抬杆姿势）不依赖母球 —— 原版 hi._update() 那条路', () => {
  it('stateRatio = 0：杆立在人身侧后方 0.2 m、离地 1.86 m、竖直，与母球位置无关', async () => {
    const { handle, mesh } = await makeStick();
    handle.render(pose(CUE_A, { stateRatio: 0 }));
    const y = mesh.position.y;
    const x = mesh.position.x;
    const z = mesh.position.z;
    expect(y).toBeCloseTo(STROKE_ANIM.standHeight, 9);
    expect(x).toBeCloseTo(BODY.x - STROKE_ANIM.standSideOffset * SIDE.x, 9);
    expect(z).toBeCloseTo(BODY.z - STROKE_ANIM.standSideOffset * SIDE.z, 9);
    expect(mesh.rotation.z).toBeCloseTo(STROKE_ANIM.standRotZ, 12);

    // 换一个母球位置，站立位姿必须逐位不变
    handle.render(pose(CUE_B, { stateRatio: 0 }));
    expect(mesh.position.x).toBeCloseTo(x, 12);
    expect(mesh.position.y).toBeCloseTo(y, 12);
    expect(mesh.position.z).toBeCloseTo(z, 12);
  });

  it('stateRatio = 0 且没有 setForceVisible → isVisible = false（原版 Ei.render）', async () => {
    const handle = await loadStick(FAKE_SCENE, {});
    handle.render(pose(CUE_A, { stateRatio: 0 }));
    expect(handle.mesh?.isVisible).toBe(false);
  });
});


