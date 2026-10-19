/**
 * 第一人称控制器（`view/fpc.ts`）的**纯逻辑**单元测试。
 *
 * 为什么这个文件能写单测：`fpc.ts` 刻意**不 import 任何 Babylon 符号**
 * （只做数学与状态机，输出 `pose` 与 `shotParams()`），
 * 所以它在 Node 里跑得起来。真正的 GPU/相机接线由 `tools/smoke_render.py`
 * 与 `tools/_shoot_probe.py` 在浏览器里验证。
 *
 * ⚠️ 本文件里出现的每一个数值都应当能在 `1.chunk.js` 里找到出处
 *    （见 `fpc.ts` 文件头的表格）；测试就是把这些出处**钉死**，
 *    避免以后有人"顺手调一下手感"。
 */
import { describe, expect, it } from 'vitest';
import { PLAY_AREA, solveStickGeom, stickMaxTipOffset } from '@pcol/sim-core';
import {
  AIM_HEAD,
  FirstPersonController,
  FPC_TUNING,
  FpcState,
  normalizeWheelDelta,
  PERSON_CONTROLLER,
  spinOffsetFromLocal,
} from '../src/view/fpc.js';
import { spinDotOffset } from '../src/view/hud.js';
import { solveStickConstraint } from '../src/view/stickStroke.js';

const TABLE_CENTER = { x: 0, y: 0.88, z: 0 };
const CUE = { x: -1.04, y: 0.90625, z: -0.145, radius: 0.02625 };

/** 造一个已经跑过一帧、视角摆正的控制器 */
function makeFpc(): FirstPersonController {
  const fpc = new FirstPersonController(TABLE_CENTER);
  fpc.update(0, CUE);
  fpc.resetLook();
  return fpc;
}

/** 推进 `seconds` 秒（按 60fps 的步长，保证与浏览器里的补间一致） */
function advance(fpc: FirstPersonController, seconds: number, cue = CUE): void {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) fpc.update(1 / 60, cue);
}

describe('原版常量（1.chunk.js @361 / @6721）', () => {
  it('personController 逐字一致', () => {
    expect(PERSON_CONTROLLER.eyeStandHeight).toBe(1.7);
    expect(PERSON_CONTROLLER.eyeSquatHeight).toBe(1);
    expect(PERSON_CONTROLLER.innerTrackRadius).toBe(0.38);
  });

  it('trackInfo 逐字一致', () => {
    expect(PERSON_CONTROLLER.trackRadius).toBe(2.05);
    expect(PERSON_CONTROLLER.trackScaleX).toBe(1.55);
  });

  it('过渡时长与角速度参数逐字一致', () => {
    expect(FPC_TUNING.stateTweenSeconds).toBe(1.2);
    expect(FPC_TUNING.squatTweenSeconds).toBe(0.6);
    expect(FPC_TUNING.orbitSpeed).toBe(0.0018);
    expect(FPC_TUNING.orbitInertia).toBe(0.82);
    expect(FPC_TUNING.elevationMax).toBeCloseTo(0.25 * Math.PI, 12);
    expect(FPC_TUNING.defaultPower).toBe(0.5);
    expect(FPC_TUNING.powerWheelStep).toBe(5e-4);
    expect(FPC_TUNING.elevationWheelStep).toBe(2e-4);
    expect(FPC_TUNING.spinSensitivity).toBe(8e-5);
    expect(FPC_TUNING.spinAxisRatio).toBe(1.5);
    expect(FPC_TUNING.spinMaxOffsetFactor).toBe(0.6);
    expect(FPC_TUNING.aimEyeUp).toBe(0.12);
    expect(FPC_TUNING.aimEyeBack).toBe(-0.38);
  });
});

describe('站立态（STAND）', () => {
  it('初始眼高 = 1.7 m', () => {
    const fpc = makeFpc();
    expect(fpc.localState).toBe(FpcState.STAND);
    expect(fpc.pose.eye.y).toBeCloseTo(1.7, 9);
  });

  it('眼睛落在「绕球桌中心」的椭圆轨道上（radius 2.05 × scaleX 1.55）', () => {
    const fpc = makeFpc();
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    for (let i = 0; i < 24; i++) {
      fpc.update(1 / 60, CUE);
      const nx = (fpc.pose.eye.x - TABLE_CENTER.x) / rx;
      const nz = (fpc.pose.eye.z - TABLE_CENTER.z) / rz;
      expect(nx * nx + nz * nz).toBeCloseTo(1, 6);
    }
  });

  it('眼高永远高于台面（不会穿到台面以下）', () => {
    const fpc = makeFpc();
    for (let i = 0; i < 60; i++) {
      fpc.squatDown();
      fpc.update(1 / 60, CUE);
      expect(fpc.pose.eye.y).toBeGreaterThan(TABLE_CENTER.y);
      expect(fpc.pose.eye.y).toBeGreaterThan(PERSON_CONTROLLER.eyeSquatHeight - 1e-9);
    }
  });

  it('按住 X 蹲下 → 0.6 s 后眼高降到 1.0 m；松开回到 1.7 m', () => {
    const fpc = makeFpc();
    fpc.squatDown();
    advance(fpc, 0.3);
    const mid = fpc.pose.eye.y;
    expect(mid).toBeLessThan(1.7);
    expect(mid).toBeGreaterThan(1.0);
    advance(fpc, 0.4);
    expect(fpc.pose.eye.y).toBeCloseTo(1.0, 6);

    fpc.standUp();
    advance(fpc, 0.7);
    expect(fpc.pose.eye.y).toBeCloseTo(1.7, 6);
    expect(fpc.isSquatting).toBe(false);
  });
});

describe('瞄准态（AIM）：眼睛 = 母球后方 0.38 m、上方 0.12 m', () => {
  it('过渡 1.2 s 后眼高 ≈ 球心 + 0.12', () => {
    const fpc = makeFpc();
    fpc.setAimYaw(0);
    fpc.setLocalState(FpcState.AIM, false, CUE);
    advance(fpc, 0.1);
    expect(fpc.aimTransition).toBeLessThan(1);
    advance(fpc, 1.3);
    expect(fpc.aimTransition).toBeCloseTo(1, 6);
    expect(fpc.pose.eye.y).toBeCloseTo(CUE.y + 0.12, 6);
    expect(fpc.pose.eye.y).toBeCloseTo(1.02625, 6);
  });

  it('眼睛在母球的「−瞄准方向」那一侧，距离正好 0.38 m', () => {
    const fpc = makeFpc();
    for (const yaw of [0, Math.PI / 2, Math.PI, -1.2, 2.7]) {
      // ⚠️ 顺序要紧：`setLocalState` 会用「当前站位 → 母球」对齐瞄准角，
      //    所以必须先切状态、再设角度。
      fpc.setLocalState(FpcState.AIM, true, CUE);
      fpc.setAimYaw(yaw);
      fpc.update(0, CUE);
      const dx = fpc.pose.eye.x - CUE.x;
      const dz = fpc.pose.eye.z - CUE.z;
      expect(Math.hypot(dx, dz)).toBeCloseTo(PERSON_CONTROLLER.innerTrackRadius, 6);
      // 眼睛方向应当与瞄准方向相反
      const dot = (dx * Math.cos(yaw) + dz * Math.sin(yaw)) / Math.hypot(dx, dz);
      expect(dot).toBeCloseTo(-1, 6);
    }
  });

  it('注视点 = 母球 (x,z) + 0.03 高度（原版 lookAtCtl._origin.y = playArea.y + R + .03）', () => {
    const fpc = makeFpc();
    fpc.setAimYaw(0.7);
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    expect(fpc.pose.lookAt.x).toBeCloseTo(CUE.x, 6);
    // 线上原版实测：lockedTarget = (−1.04, 0.93625, −0.145)，0.93625 = 0.88 + 0.02625 + 0.03
    expect(fpc.pose.lookAt.y).toBeCloseTo(0.93625, 6);
    expect(fpc.pose.lookAt.z).toBeCloseTo(CUE.z, 6);
  });

  it('进入瞄准时会按「当前站位 → 母球」对齐瞄准角（不瞬移）', () => {
    const fpc = makeFpc();
    const eye = { ...fpc.pose.eye };
    fpc.setLocalState(FpcState.AIM, false, CUE);
    const expected = Math.atan2(CUE.z - eye.z, CUE.x - eye.x);
    expect(fpc.currentAimYaw).toBeCloseTo(expected, 9);
  });
});

describe('出杆的充要条件（docs/10 §6.2）', () => {
  it('A==AIM && B==MY_TURN 才可出杆', () => {
    const fpc = makeFpc();
    expect(fpc.canSubmitShot(true)).toBe(false); // 站着
    fpc.setLocalState(FpcState.AIM, true, CUE);
    expect(fpc.canSubmitShot(true)).toBe(true);
    expect(fpc.canSubmitShot(false)).toBe(false); // 不是我的回合
  });

  it('有待决策时不可出杆', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.setDecisionState(1);
    expect(fpc.canSubmitShot(true)).toBe(false);
  });

  it('决策等待期间维度 A 仍可自由走动（维度正交给出的收益）', () => {
    const fpc = makeFpc();
    fpc.setDecisionState(2);
    const before = { ...fpc.pose.eye };
    fpc.orbit(false, true);
    advance(fpc, 0.5);
    expect(fpc.pose.eye.x).not.toBe(before.x);
  });
});

describe('绕桌行走（A/D 一维轨道）', () => {
  it('AIM 态按 D 会改瞄准角（原版就是靠绕母球转来瞄准）', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    const yaw0 = fpc.currentAimYaw;
    fpc.orbit(false, true);
    advance(fpc, 0.5);
    expect(fpc.currentAimYaw).not.toBeCloseTo(yaw0, 6);
  });

  it('STAND 态按 D 会沿椭圆轨道移动，A 反向且惯性使其平滑停下', () => {
    const fpc = makeFpc();
    const x0 = fpc.pose.eye.x;
    fpc.orbit(false, true);
    advance(fpc, 0.4);
    const x1 = fpc.pose.eye.x;
    expect(x1).not.toBeCloseTo(x0, 6);

    // 松手后仍有惯性（不会一帧归零）
    fpc.orbit(false, false);
    fpc.update(1 / 60, CUE);
    const x2 = fpc.pose.eye.x;
    fpc.update(1 / 60, CUE);
    expect(fpc.pose.eye.x).not.toBe(x2);

    // 1 秒后应当停下（角速度被 0.82 衰减到阈值以下）
    advance(fpc, 2);
    const x3 = fpc.pose.eye.x;
    advance(fpc, 0.5);
    expect(fpc.pose.eye.x).toBeCloseTo(x3, 9);
  });
});

describe('力度 / 仰角 / 杆法（原版数值）', () => {
  it('初始力度 = 0.5（原版 activate()）', () => {
    expect(makeFpc().currentPower).toBe(0.5);
  });

  it('滚轮步长 5e-4，并夹在 0..1', () => {
    const fpc = makeFpc();
    fpc.addPower(200);
    expect(fpc.currentPower).toBeCloseTo(0.6, 12);
    fpc.addPower(-10000);
    expect(fpc.currentPower).toBe(0);
    fpc.addPower(10000);
    expect(fpc.currentPower).toBe(1);
  });

  it('仰角：Alt+滚轮往上（deltaY < 0）变大，上限 0.25π', () => {
    const fpc = makeFpc();
    fpc.addElevation(-200);
    expect(fpc.currentElevation).toBeCloseTo(0.04, 12);
    fpc.addElevation(-10000);
    expect(fpc.currentElevation).toBeCloseTo(0.25 * Math.PI, 12);
    fpc.addElevation(10000);
    expect(fpc.currentElevation).toBe(0);
  });

  it('加塞：右拖 = 右塞（正）、上拖 = 高杆（正）', () => {
    const fpc = makeFpc();
    fpc.moveSpin(60, -40);
    expect(fpc.sideSpin).toBeGreaterThan(0);
    expect(fpc.verticalSpin).toBeGreaterThan(0);
    // 8e-5 × 60 = 0.0048；maxTipOffset = 0.6R = 0.01575
    expect(fpc.sideSpin).toBeCloseTo(0.0048 / 0.01575, 6);
    expect(fpc.verticalSpin).toBeCloseTo(0.0032 / 0.01575, 6);
  });

  it('加塞：左拖 = 左塞（负）、下拖 = 低杆（负）', () => {
    const fpc = makeFpc();
    fpc.moveSpin(-60, 40);
    expect(fpc.sideSpin).toBeLessThan(0);
    expect(fpc.verticalSpin).toBeLessThan(0);
  });

  it('加塞的十字死区：|x/y| > 1.5 时纵向被清零（原版 moveLocTip）', () => {
    const fpc = makeFpc();
    fpc.moveSpin(100, -10); // ratio = 10 > 1.5
    expect(fpc.verticalSpin).toBe(0);
    expect(fpc.sideSpin).toBeGreaterThan(0);

    const fpc2 = makeFpc();
    fpc2.moveSpin(10, -100); // ratio = 0.1 < 1/1.5
    expect(fpc2.sideSpin).toBe(0);
    expect(fpc2.verticalSpin).toBeGreaterThan(0);
  });

  it('加塞幅值不超过 1（超出的偏移被等比缩回 maxTipOffset 圆内）', () => {
    const fpc = makeFpc();
    for (let i = 0; i < 50; i++) fpc.moveSpin(60, -60);
    // 斜向拖到底 → 落在 maxTipOffset 圆的 45° 上，两个分量都是 √2/2
    expect(Math.hypot(fpc.sideSpin, fpc.verticalSpin)).toBeCloseTo(1, 9);
    expect(fpc.sideSpin).toBeCloseTo(Math.SQRT1_2, 9);
    expect(fpc.verticalSpin).toBeCloseTo(Math.SQRT1_2, 9);
  });

  it('C 清塞', () => {
    const fpc = makeFpc();
    fpc.moveSpin(60, -40);
    fpc.clearSpin();
    expect(fpc.sideSpin).toBe(0);
    expect(fpc.verticalSpin).toBe(0);
    // 顺手钉住「没有 -0」这件事（HUD 会显示成 "-0.0"）
    expect(Object.is(fpc.sideSpin, -0)).toBe(false);
  });

  it('setSpinNormalized 与 moveSpin 的符号口径一致', () => {
    const fpc = makeFpc();
    // ⚠️ 斜向拉满会被缩回半径 1 的圆内（原版 `_updateKissProps` 的 LOC_TIP 分支也是这么做的）
    fpc.setSpinNormalized(1, 1);
    expect(fpc.sideSpin).toBeCloseTo(Math.SQRT1_2, 9);
    expect(fpc.verticalSpin).toBeCloseTo(Math.SQRT1_2, 9);

    // 单轴拉满则是 1
    fpc.setSpinNormalized(1, 0);
    expect(fpc.sideSpin).toBeCloseTo(1, 9);
    expect(fpc.verticalSpin).toBe(0);

    fpc.setSpinNormalized(-0.5, -0.25);
    expect(fpc.sideSpin).toBeCloseTo(-0.5, 9);
    expect(fpc.verticalSpin).toBeCloseTo(-0.25, 9);
  });
});

describe('shotParams()：交给 sim-core buildStrokeVars 的语义参数', () => {
  it('仰角直接映射成 aimPitch', () => {
    const fpc = makeFpc();
    fpc.setAimYaw(1.234);
    fpc.setElevation(0.2);
    fpc.setPower(0.75);
    fpc.setSpinNormalized(0.4, -0.6);
    expect(fpc.shotParams()).toEqual({
      aimYaw: 1.234,
      aimPitch: 0.2,
      power: 0.75,
      sideSpin: 0.4,
      verticalSpin: -0.6,
    });
  });
});

describe('滚轮归一化（原版 deltaY * (1 + 39 * deltaMode)）', () => {
  it('像素模式（deltaMode 0）原样', () => {
    expect(normalizeWheelDelta(120, 0)).toBe(120);
  });
  it('行模式（deltaMode 1）放大 40 倍', () => {
    expect(normalizeWheelDelta(3, 1)).toBe(3 * 40);
  });
  it('页模式（deltaMode 2）放大 79 倍', () => {
    expect(normalizeWheelDelta(1, 2)).toBe(79);
  });
});

describe('相机约束（任务书要求：不穿台面、不穿出房间）', () => {
  it('无论怎么转，眼睛都在轨道/内圈上，不会跑到桌子下面或房间外', () => {
    const fpc = makeFpc();
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    for (let i = 0; i < 400; i++) {
      fpc.orbit(i % 80 < 40, i % 80 >= 40);
      fpc.update(1 / 60, CUE);
      const d = Math.hypot(
        (fpc.pose.eye.x - TABLE_CENTER.x) / rx,
        (fpc.pose.eye.z - TABLE_CENTER.z) / rz,
      );
      // 站立轨道是固定的椭圆；圆内圈只在瞄准态出现，两者都在这个椭圆之内
      expect(d).toBeLessThanOrEqual(1 + 1e-6);
      expect(fpc.pose.eye.y).toBeGreaterThan(1.0 - 1e-9);
      expect(fpc.pose.eye.y).toBeLessThan(1.7 + 1e-9);
    }
  });

  it('注视点被夹在台面矩形内（原版 lookAtCtl.reset 的 clamp 半径 = 台面半宽/半高）', () => {
    const fpc = makeFpc();
    // 疯狂往上/往右拖，注视点也不许跑到台面之外
    for (let i = 0; i < 40; i++) fpc.moveLook(100000, -100000);
    fpc.update(0, CUE);
    const t = fpc.lookTargetPoint;
    expect(t.x).toBeLessThanOrEqual(0.5 * PLAY_AREA.width + 1e-9);
    expect(t.x).toBeGreaterThanOrEqual(-0.5 * PLAY_AREA.width - 1e-9);
    expect(t.z).toBeLessThanOrEqual(0.5 * PLAY_AREA.height + 1e-9);
    expect(t.z).toBeGreaterThanOrEqual(-0.5 * PLAY_AREA.height - 1e-9);
  });
});

/**
 * 出杆后「注视点跟随母球」（原版 `lookAtCtl.follow(ball)`，`1.pretty.js` @3214）。
 *
 * 🔴 2026-11 主人报「起身抬杆有点生硬」。根因不是相机路径（那条已经逐字对齐：
 * 1.2 s easeInOut + 反向回退），而是**起身时注视点被插值到台心 (0,0)**
 * （单机实测摆幅 1.04 m）——镜头一边升一边把视线甩开刚打的那一杆。
 * 原版靠 `follow(cueBall)` 让视线留在球上（实测 2.1 s 时 `look=(-0.671,-0.172)`）。
 */
describe('出杆后注视点跟随母球（方案 A：原版 follow(cueBall)）', () => {
  it('跟随期间注视点朝母球收敛，**不会**跑回台心', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    expect(fpc.isFollowingCue).toBe(false);

    // 出杆：母球滚到 +0.5 m 处并停住，跟随 1 s
    const rolled = { x: CUE.x + 0.5, z: CUE.z };
    for (let i = 0; i < 60; i++) {
      fpc.followLookAt(rolled.x, rolled.z);
      fpc.update(1 / 60, CUE);
    }
    expect(fpc.isFollowingCue).toBe(true);

    // 起身：切 STAND（切 STAND 不解绑，只有「进瞄准 / 拖鼠标」才解绑），补间走完 1.2 s
    fpc.setLocalState(FpcState.STAND, false, CUE);
    advance(fpc, 1.3);
    fpc.unfollowLookAt(); // 与 `GView.updateCueFollow()` 在比例归零时做的事一致

    expect(fpc.aimTransition).toBeCloseTo(0, 6);
    const look = fpc.pose.lookAt;
    // 离母球停点很近，而离台心很远（原来的 bug 是跑去 (0,0)）
    expect(Math.hypot(look.x - rolled.x, look.z - rolled.z)).toBeLessThan(0.15);
    expect(Math.hypot(look.x - 0, look.z - 0)).toBeGreaterThan(0.5);
  });

  it('解绑后（unfollow）目标定住、`gain` 升回 0.26 继续收敛', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    for (let i = 0; i < 30; i++) {
      fpc.followLookAt(CUE.x + 1, CUE.z);
      fpc.update(1 / 60, CUE);
    }
    expect(fpc.isFollowingCue).toBe(true);

    fpc.unfollowLookAt();
    expect(fpc.isFollowingCue).toBe(false);

    // 解绑之后再「喂」位置也不会自己重新跟（要显式再调 followLookAt）
    for (let i = 0; i < 10; i++) fpc.update(1 / 60, CUE);
    expect(fpc.isFollowingCue).toBe(false);
  });

  it('拖鼠标 / 进瞄准都会解绑（原版 `moveLookAt` 与 `lookTo` 都以 `unfollow()` 开头）', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    for (let i = 0; i < 10; i++) {
      fpc.followLookAt(CUE.x + 0.3, CUE.z);
      fpc.update(1 / 60, CUE);
    }
    expect(fpc.isFollowingCue).toBe(true);
    fpc.moveLook(20, 0);
    expect(fpc.isFollowingCue).toBe(false);

    for (let i = 0; i < 10; i++) {
      fpc.followLookAt(CUE.x + 0.3, CUE.z);
      fpc.update(1 / 60, CUE);
    }
    expect(fpc.isFollowingCue).toBe(true);
    fpc.setLocalState(FpcState.STAND, true, CUE);
    fpc.setLocalState(FpcState.AIM, true, CUE);
    expect(fpc.isFollowingCue).toBe(false);
  });
});

describe('拖动转视角 = 平移「注视点」（原版 lookAtCtl.moveLookAt）', () => {
  it('横向拖 100 px → 注视点沿「侧向」平移 0.25 m（1 px = 0.0025 m）', () => {
    const fpc = makeFpc();
    const before = { ...fpc.lookTargetPoint };
    // ⚠️ 方位角要在**拖动前**取：注视点一动，「人 → 注视点」的方向也跟着变
    //    （原版 `setSlope` 每帧从 `lockedTarget − bodyPosition` 重算）。
    const { forward } = fpc.stanceAxes();
    fpc.moveLook(100, 0);
    fpc.update(0, CUE);
    const after = fpc.lookTargetPoint;
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    expect(moved).toBeCloseTo(0.0025 * 100, 9);
    // 移动方向应当与拖动前的「人 → 注视点」垂直（原版走的就是 `side` 轴）
    const dot = ((after.x - before.x) * forward.x + (after.z - before.z) * forward.z) / moved;
    expect(Math.abs(dot)).toBeLessThan(1e-9);
  });

  it('纵向拖 100 px → 沿「前向」平移 0.375 m（原版 `e *= 1.5`）', () => {
    const fpc = makeFpc();
    const before = { ...fpc.lookTargetPoint };
    fpc.moveLook(0, 100);
    fpc.update(0, CUE);
    const after = fpc.lookTargetPoint;
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    expect(moved).toBeCloseTo(0.0025 * 100 * FPC_TUNING.lookVerticalGain, 9);
  });

  it('R 复位把注视点放回台面中心（原版 resetLookAt → lookTo(_origin)）', () => {
    const fpc = makeFpc();
    fpc.moveLook(300, 200);
    // 先让相机挪开一点，否则「看着原点」的位移可能为 0
    fpc.orbit(false, true);
    advance(fpc, 0.5);
    fpc.resetLook();
    fpc.update(0, CUE);
    expect(fpc.lookTargetPoint.x).toBeCloseTo(TABLE_CENTER.x, 9);
    expect(fpc.lookTargetPoint.z).toBeCloseTo(TABLE_CENTER.z, 9);
  });
});

describe('出杆后冻结母球锚点（修复「相机粘着母球跑」）', () => {
  it('holdAimAt 之后，母球滚走也不影响眼睛与注视点', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    const eye0 = { ...fpc.pose.eye };
    const look0 = { ...fpc.pose.lookAt };

    fpc.holdAimAt(CUE);
    // 母球滚到台子另一头
    const rolled = { x: 1.4, y: CUE.y, z: 0.5, radius: CUE.radius };
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, rolled);

    expect(fpc.pose.eye.x).toBeCloseTo(eye0.x, 9);
    expect(fpc.pose.eye.z).toBeCloseTo(eye0.z, 9);
    expect(fpc.pose.lookAt.x).toBeCloseTo(look0.x, 9);
    expect(fpc.pose.lookAt.z).toBeCloseTo(look0.z, 9);
  });

  it('起身过程中（stateRatio 1→0）相机从冻结点退到站立轨道，不会跟着母球走', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    fpc.holdAimAt(CUE);
    fpc.setLocalState(FpcState.STAND, false, CUE);
    const rolled = { x: 1.4, y: CUE.y, z: 0.5, radius: CUE.radius };
    const xs: number[] = [];
    for (let i = 0; i < 90; i++) {
      fpc.update(1 / 60, rolled);
      xs.push(fpc.pose.eye.x);
    }
    // 站定之后眼高回到 1.7 m（原版 `ri.update`）
    expect(fpc.pose.eye.y).toBeCloseTo(PERSON_CONTROLLER.eyeStandHeight, 6);
    // 眼睛最终落在站立椭圆上（而不是跑到 rolled 母球旁边）
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    const nx = (fpc.pose.eye.x - TABLE_CENTER.x) / rx;
    const nz = (fpc.pose.eye.z - TABLE_CENTER.z) / rz;
    expect(nx * nx + nz * nz).toBeCloseTo(1, 6);
    expect(Math.abs(fpc.pose.eye.x - rolled.x)).toBeGreaterThan(1);
  });

  it('再次进瞄准会解锁锚点（重新以真实母球为中心）', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    fpc.holdAimAt(CUE);
    const far = { x: 1.0, y: CUE.y, z: 0.0, radius: CUE.radius };
    fpc.setLocalState(FpcState.STAND, false, CUE);
    advance(fpc, 1.5, far);
    fpc.setLocalState(FpcState.AIM, true, far);
    fpc.update(0, far);
    expect(fpc.aimAnchorPoint.x).toBeCloseTo(far.x, 9);
  });
});

describe('aimBasis()：相机与球杆共用的朝向基（原版 Ei.render == Ui.update）', () => {
  it('forward 的水平投影 = 瞄准方向', () => {
    const fpc = makeFpc();
    for (const yaw of [0, Math.PI / 2, Math.PI, -1.2, 2.7]) {
      fpc.setAimYaw(yaw);
      const b = fpc.aimBasis();
      expect(Math.atan2(b.forward.z, b.forward.x)).toBeCloseTo(yaw, 9);
      expect(b.forward.y).toBeCloseTo(-Math.sin(fpc.currentElevation), 9);
    }
  });

  it('三个基向量两两正交且都是单位向量（原版矩阵是纯旋转）', () => {
    const fpc = makeFpc();
    fpc.setAimYaw(0.83);
    fpc.setElevation(0.31);
    const { forward, up, side } = fpc.aimBasis();
    const dot = (a: typeof forward, b: typeof forward): number => a.x * b.x + a.y * b.y + a.z * b.z;
    const len = (a: typeof forward): number => Math.sqrt(dot(a, a));
    for (const v of [forward, up, side]) expect(len(v)).toBeCloseTo(1, 9);
    expect(dot(forward, up)).toBeCloseTo(0, 9);
    expect(dot(forward, side)).toBeCloseTo(0, 9);
    expect(dot(up, side)).toBeCloseTo(0, 9);
  });

  it('瞄准态眼睛 == 母球 + locX·forward + 0.12·up（原版 Ui.update 逐位复算）', () => {
    // 复现线上原版实测的那一组角度：
    // 实测 pos−cue = (−0.38723, 0.13364, −0.0016)，aimYaw = 0.004133、elevation = 0.03503
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.setAimYaw(0.004133);
    fpc.setElevation(0.03503);
    fpc.update(0, CUE);
    const b = fpc.aimBasis();
    const locX =
      FPC_TUNING.aimEyeBack + AIM_HEAD.locXPerElevation * (0.03503 / AIM_HEAD.elevationToLocRatio);
    const d = {
      x: b.forward.x * locX + b.up.x * 0.12,
      y: b.forward.y * locX + b.up.y * 0.12,
      z: b.forward.z * locX + b.up.z * 0.12,
    };
    expect(d.x).toBeCloseTo(-0.38723, 4);
    expect(d.y).toBeCloseTo(0.13364, 4);
    expect(d.z).toBeCloseTo(-0.0016, 4);
    expect(fpc.pose.eye.x - CUE.x).toBeCloseTo(-0.38723, 4);
  });
});

/*
 * ===========================================================================
 * 加塞左右符号的护栏
 * ===========================================================================
 *
 * 主人 2026-11 实测：「按住 Alt 拖动加塞时，往右拖、画面上的杆头却往左偏；
 * 而且左上角的塞位图也不准确」。根因是 `fpc.spinTipLocal` 里**多取了一次反**：
 *
 * - 原版 `Ci._locTipPoint.z` 的局部 `+Z`，其世界像 `(−sin φ, 0, cos φ)`
 *   （`1.pretty.js` @3490-3496 的 `t[8..10]`，`φ = aimYaw`）；
 * - Babylon `LookAtLH` 的屏幕右方向 `cross(up, forward) = (sin φ, 0, −cos φ)`
 *   正好是它的**反向** ⇒ `locTip.z > 0` 是玩家看到的**左**方；
 * - 原版 `moveStickTip(-dx, -dy)`（@4200）⇒ 右拖让 `locTip.z` 变**负** ⇒ 杆头往右；
 * - 复刻的 `moveSpin()` / `sideSpin` 都照此实现，**只有 `spinTipLocal` 又取反**
 *   ⇒ 球杆摆姿左右颠倒，而 HUD 走的是没取反的 `sideSpin` ⇒ 两处互相打架。
 *
 * 下面两条护栏分别钉住「画面方向」与「HUD 与画面同向」。
 * 两者都走**真实几何链**（`sim-core` 的 `solveStickGeom` + Babylon 的
 * `LookAtLH` 屏幕右方向），不是拿符号自证符号。
 */

/** 球杆几何（与 `view/fpc.ts` 的 `maxTipOffset()` 用同一组常量） */
const TIP_RADIUS = 0.005;
const BUTT_RADIUS = 0.015;
/** 打点上限 = 0.6·球半径（原版 `Ci.bind` 的 `maxTipOffset`） */
const MAX_TIP = stickMaxTipOffset(CUE.radius, TIP_RADIUS, BUTT_RADIUS);

interface V3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Babylon `Matrix.LookAtLH` 的**屏幕右方向**（世界向量）。
 * `xAxis = normalize(cross(up, zAxis))`，`zAxis` = 视线方向 = 瞄准方向
 * ⇒ `cross((0,1,0), (cos φ, 0, sin φ)) = (sin φ, 0, −cos φ)`。
 */
function screenRight(aimYaw: number): V3 {
  return { x: Math.sin(aimYaw), y: 0, z: -Math.cos(aimYaw) };
}

function dot3(a: V3, b: V3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** 杆头（击球点）相对球心的**世界**偏移 —— 走 `sim-core` 的真实变换链 */
function tipOffsetWorld(fpc: FirstPersonController, aimYaw: number): V3 {
  const g = solveStickGeom({
    cue: { x: CUE.x, y: CUE.y, z: CUE.z },
    aimYaw,
    elevation: 0,
    spin: fpc.spinTipLocal,
    ballRadius: CUE.radius,
    tipRadius: TIP_RADIUS,
    buttRadius: BUTT_RADIUS,
  });
  return { x: g.tip.x - CUE.x, y: g.tip.y - CUE.y, z: g.tip.z - CUE.z };
}

describe('加塞符号①：Alt 右拖 ⇒ 击球点往右（原版 @4200 + @3490-3496）', () => {
  it('右拖往右、左拖往左；换好几个瞄准角都成立', () => {
    for (const yaw of [0, Math.PI / 2, 0.7, -1.3, 2.4]) {
      const right = makeFpc();
      right.setAimYaw(yaw);
      // 无塞时杆头正对球心（偏移在屏幕右方向上的投影为 0）
      expect(dot3(tipOffsetWorld(right, yaw), screenRight(yaw))).toBeCloseTo(0, 9);
      right.moveSpin(80, 0);
      expect(right.sideSpin).toBeGreaterThan(0); // 口径：正 = 右塞
      expect(dot3(tipOffsetWorld(right, yaw), screenRight(yaw))).toBeGreaterThan(0);

      const lft = makeFpc();
      lft.setAimYaw(yaw);
      lft.moveSpin(-80, 0);
      expect(lft.sideSpin).toBeLessThan(0);
      expect(dot3(tipOffsetWorld(lft, yaw), screenRight(yaw))).toBeLessThan(0);
    }
  });

  it('上拖 ⇒ 高杆：击球点在球心**上方**；下拖 ⇒ 低杆（画面上下同理）', () => {
    const up: V3 = { x: 0, y: 1, z: 0 };
    const high = makeFpc();
    high.moveSpin(0, -80); // 鼠标往上
    expect(high.verticalSpin).toBeGreaterThan(0);
    expect(dot3(tipOffsetWorld(high, 0), up)).toBeGreaterThan(0);

    const low = makeFpc();
    low.moveSpin(0, 80); // 鼠标往下
    expect(low.verticalSpin).toBeLessThan(0);
    expect(dot3(tipOffsetWorld(low, 0), up)).toBeLessThan(0);
  });

  it('`spinTipLocal` 与 `sideSpin` 是同一次换算的两种写法（唯一换算点）', () => {
    const fpc = makeFpc();
    fpc.moveSpin(80, -60);
    const off = spinOffsetFromLocal(fpc.spinTipLocal.z, fpc.spinTipLocal.y, MAX_TIP);
    expect(off.x).toBeCloseTo(fpc.sideSpin, 12);
    expect(off.y).toBeCloseTo(fpc.verticalSpin, 12);
    // 横向两者**反号**：局部 +Z 是画面左，而 sideSpin 正 = 右塞
    expect(fpc.spinTipLocal.z).toBeCloseTo(-fpc.sideSpin * MAX_TIP, 12);
    expect(fpc.spinTipLocal.y).toBeCloseTo(fpc.verticalSpin * MAX_TIP, 12);
  });

  it('client 薄壳 `solveStickConstraint` 原样透传 tip（gview→stick 这一段没有第二次翻转）', () => {
    const yaw = 0.8;
    const fpc = makeFpc();
    fpc.setAimYaw(yaw);
    fpc.moveSpin(80, 0);
    const viaClient = solveStickConstraint({
      cue: { x: CUE.x, y: CUE.y, z: CUE.z },
      aimYaw: yaw,
      elevation: 0,
      spin: fpc.spinTipLocal,
      ballRadius: CUE.radius,
      tipRadius: TIP_RADIUS,
      buttRadius: BUTT_RADIUS,
      cushions: [],
    });
    const delta: V3 = {
      x: viaClient.tip.x - CUE.x,
      y: viaClient.tip.y - CUE.y,
      z: viaClient.tip.z - CUE.z,
    };
    const viaSim = tipOffsetWorld(fpc, yaw);
    expect(delta.x).toBeCloseTo(viaSim.x, 12);
    expect(delta.y).toBeCloseTo(viaSim.y, 12);
    expect(delta.z).toBeCloseTo(viaSim.z, 12);
    expect(dot3(delta, screenRight(yaw))).toBeGreaterThan(0); // 右拖 ⇒ 往右
  });
});

describe('塞位图②：HUD 圆点与画面杆头同源同向（`view/hud.ts` 的 spinDotOffset）', () => {
  it('不加塞时圆点落在圆心（`.spin-pad` 含边框 24×24 ⇒ 内容区 22×22 ⇒ 圆心 11,11）', () => {
    expect(spinDotOffset({ x: 0, y: 0 })).toEqual({ left: 11, top: 11 });
  });

  it('满塞落在半径的 0.6 处（= 画面杆头 0.6·球半径 的上限）', () => {
    const f = FPC_TUNING.spinMaxOffsetFactor;
    expect(spinDotOffset({ x: 1, y: 0 }).left).toBeCloseTo(11 * (1 + f), 12);
    expect(spinDotOffset({ x: 0, y: 1 }).top).toBeCloseTo(11 * (1 - f), 12);
  });

  it('加塞之后，圆点的移动方向与画面杆头的偏移方向**完全一致**', () => {
    for (const yaw of [0, 0.9, -2.2]) {
      const fpc = makeFpc();
      fpc.setAimYaw(yaw);
      fpc.moveSpin(70, -70); // 右上斜拖（ratio = 1，不触发十字死区）

      const base = spinDotOffset({ x: 0, y: 0 });
      const now = spinDotOffset({ x: fpc.sideSpin, y: fpc.verticalSpin });
      const tip = tipOffsetWorld(fpc, yaw);

      // 画面：杆头偏移在屏幕右方向上的分量 > 0
      const tipRight = dot3(tip, screenRight(yaw));
      expect(tipRight).toBeGreaterThan(0);
      // HUD：圆点往右
      expect(now.left - base.left).toBeGreaterThan(0);
      // **同向**：HUD 的横向位移符号 == 画面杆头的横向位移符号
      expect(Math.sign(now.left - base.left)).toBe(Math.sign(tipRight));

      // 纵向同理：圆点是 CSS 的 top（向下为正），画面杆头的高杆分量在世界 +Y
      const tipUp = dot3(tip, { x: 0, y: 1, z: 0 });
      expect(tipUp).toBeGreaterThan(0);
      expect(now.top - base.top).toBeLessThan(0);
      expect(Math.sign(base.top - now.top)).toBe(Math.sign(tipUp));
    }
  });
});

/**
 * 🔴 「一俯身抬杆就是 45°」的回归护栏（2026-11 主人实测）。
 *
 * 原版 `activate()`（`1.pretty.js` @3864）在**每次轮到某人、控制组激活**时复位：
 * ```js
 * … this._stickCtl.setAngleV(0), this._headCtl.resetAimPoint(t), this.strokePower = .5, …
 * ```
 * 本工程的 `elevation` 只有 `Alt+滚轮` 一个入口、**从不复位** ⇒ 上一杆为库边球把杆抬到
 * 45°（`elevationMax = 0.25π`）之后，每一杆一俯身都还是 45°，得自己拧回来。
 */
describe('resetAimInputs：回合开始时复位一次性瞄准输入（原版 activate()）', () => {
  it('仰角归零、力度回 50%', () => {
    const fpc = makeFpc();
    fpc.setElevation(0.25 * Math.PI); // 拧到最大（就是主人看到的 45°）
    fpc.setPower(0.92);
    expect(fpc.currentElevation).toBeCloseTo(0.25 * Math.PI, 9);
    expect(fpc.currentPower).toBeCloseTo(0.92, 9);

    fpc.resetAimInputs();
    expect(fpc.currentElevation).toBe(0);
    expect(fpc.currentPower).toBeCloseTo(0.5, 9);
  });

  it('🔴 三项一起复位：仰角归零、力度回 50%、**塞也清零**；瞄准角与俯身状态不动', () => {
    const fpc = makeFpc();
    fpc.update(0, CUE);
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 90; i++) fpc.update(1 / 60, CUE);
    const yaw0 = fpc.currentAimYaw;
    const ratio0 = fpc.aimTransition;
    fpc.setSpinNormalized(0.4, -0.3);
    fpc.setElevation(0.4);
    fpc.setPower(0.8);

    fpc.resetAimInputs();

    expect(fpc.currentAimYaw).toBeCloseTo(yaw0, 12);
    expect(fpc.aimTransition).toBeCloseTo(ratio0, 12);
    expect(fpc.currentElevation).toBe(0);
    expect(fpc.currentPower).toBeCloseTo(0.5, 9);
    /*
     * 🔴 2026-11（主人报「击球之后下次击球还是上次的塞」）：塞**必须**一起清零。
     * 以前这里断言"塞保持不动"，正是那个 bug 的固化。
     */
    const params = fpc.shotParams();
    expect(params.sideSpin).toBe(0);
    expect(params.verticalSpin).toBe(0);
    // 瞄准角与俯身过渡不受影响
    expect(fpc.currentAimYaw).toBeCloseTo(yaw0, 12);
    expect(fpc.aimTransition).toBeCloseTo(ratio0, 12);
  });
});
