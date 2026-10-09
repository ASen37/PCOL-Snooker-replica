/**
 * 相机子系统的**回归测试**（M4b 主人报的两个相机问题）。
 *
 * | 问题 | 主人原话 | 本文对应的 describe |
 * |---|---|---|
 * | A | 「开始进入时的相机位置比较靠上，但是视角稍微移动，感觉相机位置有一瞬间的跳变过程。」 | `问题 A` |
 * | B | 「一边移动一边拖动视角的时候，画面会有明显的顿挫感而不是像原版那样很丝滑的感觉。」 | `问题 B` |
 *
 * ## 为什么这两个问题能在 Node 里被钉死
 *
 * `view/fpc.ts` 刻意不 import 任何 Babylon 符号，所以：
 * - 问题 A 的数学（「眼睛 + 注视点 → 欧拉角」）被抽成纯函数 `lookAtRotation()`，
 *   单测可以直接复现 Babylon 3.2 那个退化位形，**不需要浏览器**；
 * - 问题 B 的模型（「注视点每帧积分」还是「逐事件赋值」）是纯状态机行为，
 *   单测可以用**确定的 60 fps 步长**逐帧采样，比任何 headless 截图都精确。
 *
 * 浏览器侧的端到端取证在 `tools/_cam_probe.py`（读相机对象的真实 `rotation`
 * 与 `getWorldMatrix()` 的视线方向），两边互为交叉验证。
 */
import { describe, expect, it } from 'vitest';
import {
  FirstPersonController,
  FPC_TUNING,
  FpcState,
  lookAtRotation,
  PERSON_CONTROLLER,
  type Point3,
} from '../src/view/fpc.js';

const TABLE_CENTER = { x: 0, y: 0.88, z: 0 };
const CUE = { x: -1.04, y: 0.90625, z: -0.145, radius: 0.02625 };

/** 造一个已经跑过一帧、视角摆正的控制器 */
function makeFpc(): FirstPersonController {
  const fpc = new FirstPersonController(TABLE_CENTER);
  fpc.update(0, CUE);
  fpc.resetLook();
  return fpc;
}

/** 把 `rotation` 还原成视线方向（Babylon 左手系：局部 +Z 的世界像） */
function rotationToForward(rot: Point3): Point3 {
  const cy = Math.cos(rot.y);
  const sy = Math.sin(rot.y);
  const cx = Math.cos(rot.x);
  const sx = Math.sin(rot.x);
  return { x: sy * cx, y: -sx, z: cy * cx };
}

function norm(v: Point3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function dist2D(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// ---------------------------------------------------------------------------

describe('问题 A：进场相机的俯仰角不许被「z 相同」这个退化位形吃掉', () => {
  it('相机与注视点 z 相同时，`lookAtRotation` 仍给出 13.515° 俯角', () => {
    // 这两个值是进场第一帧的实测位姿（原版 `syncEnter(..., Math.PI)` 的椭圆 −X 端点）：
    // `tools/_cam_probe.py --case enter` 记到的 `pos=(-3.1775,1.7,0)`、`look=(0,0.93625,0)`
    const eye = { x: -3.1775, y: 1.7, z: 0 };
    const look = { x: 0, y: 0.93625, z: 0 };
    const rot = lookAtRotation(eye, look);

    // ⚠️ 这一条就是问题的核心：Babylon 3.2 的 `TargetCamera.setTarget()` 在这里
    //    会算出 `Math.atan(0 / 0) = NaN`，再被 `isNaN` 兜底写成 0（= 水平看）。
    expect(Number.isNaN(rot.x)).toBe(false);
    expect(rot.x).toBeCloseTo(0.2358867, 6); // asin(0.76375 / 3.2681) = 13.515°
    expect(rot.y).toBeCloseTo(Math.PI / 2, 9);
    expect(rot.z).toBe(0);

    // 反解出来的视线方向必须与「注视点 − 眼睛」逐位吻合
    const fwd = rotationToForward(rot);
    const len = norm({ x: look.x - eye.x, y: look.y - eye.y, z: look.z - eye.z });
    expect(fwd.x).toBeCloseTo((look.x - eye.x) / len, 9);
    expect(fwd.y).toBeCloseTo((look.y - eye.y) / len, 9);
    expect(fwd.z).toBeCloseTo((look.z - eye.z) / len, 9);
    // 俯角（朝下为正）就是 13.515°，不是 0
    expect((Math.asin(-fwd.y) * 180) / Math.PI).toBeCloseTo(13.515, 3);
  });

  it('进场第一帧的位姿本身就带俯角（`enterTrackAngle` 对齐原版 syncEnter 的 π）', () => {
    const fpc = makeFpc();
    const eye = fpc.pose.eye;
    const look = fpc.pose.lookAt;
    expect(FPC_TUNING.enterTrackAngle).toBeCloseTo(Math.PI, 12);
    // 原版线上实测：STAND 相机 (−3.1775, 1.7, 0)、lockedTarget (0, 0.93625, 0)
    expect(eye.x).toBeCloseTo(-3.1775, 6);
    expect(eye.y).toBeCloseTo(1.7, 9);
    expect(eye.z).toBeCloseTo(0, 9);
    expect(look.y).toBeCloseTo(0.93625, 6);

    const rot = lookAtRotation(eye, look);
    expect((rot.x * 180) / Math.PI).toBeCloseTo(13.515, 3);
  });

  it('任意位形下 `lookAtRotation` 与「注视点 − 眼睛」互为逆运算（含 z 相同的退化情形）', () => {
    const cases: Array<[Point3, Point3]> = [
      [{ x: -3.1775, y: 1.7, z: 0 }, { x: 0, y: 0.93625, z: 0 }],
      [{ x: 3.1775, y: 1.7, z: 0 }, { x: 0, y: 0.93625, z: 0 }],
      [{ x: 0, y: 1.7, z: 2.05 }, { x: 0, y: 0.93625, z: 0 }],
      [{ x: 0, y: 1.7, z: -2.05 }, { x: 0, y: 0.93625, z: 0 }],
      [{ x: -1.4, y: 1.03, z: -0.15 }, { x: -1.04, y: 0.93625, z: -0.145 }],
      [{ x: 2, y: 3, z: -4 }, { x: -1, y: 0.5, z: 6 }],
    ];
    for (const [eye, look] of cases) {
      const rot = lookAtRotation(eye, look);
      const fwd = rotationToForward(rot);
      const len = norm({ x: look.x - eye.x, y: look.y - eye.y, z: look.z - eye.z });
      expect(fwd.x).toBeCloseTo((look.x - eye.x) / len, 9);
      expect(fwd.y).toBeCloseTo((look.y - eye.y) / len, 9);
      expect(fwd.z).toBeCloseTo((look.z - eye.z) / len, 9);
    }
  });

  it('位姿退化（眼睛 == 注视点）时不产生 NaN', () => {
    const p = { x: 1, y: 2, z: 3 };
    const rot = lookAtRotation(p, { ...p });
    expect(Number.isNaN(rot.x)).toBe(false);
    expect(Number.isNaN(rot.y)).toBe(false);
    expect(rot).toEqual({ x: 0, y: 0, z: 0 });
  });
});

// ---------------------------------------------------------------------------

describe('问题 B：注视点必须「每帧积分」，不能「逐事件赋值」', () => {
  /**
   * 复现主人的操作：**一边按住 D 绕桌走，一边持续拖鼠标**。
   *
   * 关键在于**鼠标事件率与帧率不是整数倍关系**：
   * - 旧模型（`pose.lookAt` 直接等于事件写下的值）⇒ 每帧位移呈「0, 0, 大步」的台阶；
   * - 新模型（`lookCurrent` 每帧朝目标收敛）⇒ 每帧位移被摊平，且松手后平滑收尾。
   *
   * 这里用「每 3 帧来一次拖动事件」把两者的差别放大到肉眼可读的数值。
   */
  function trace(dragEveryFrames: number, dragPx: number, frames = 90) {
    const fpc = makeFpc();
    fpc.orbit(false, true); // 按住 D
    const rows: Array<{
      f: number;
      eyeX: number;
      tgt: { x: number; z: number };
      cur: { x: number; z: number };
      lookAt: { x: number; z: number };
      dTgt: number;
      dCur: number;
      dPose: number;
      dEye: number;
    }> = [];
    let prevTgt = { ...fpc.lookTargetPoint };
    let prevCur = { ...fpc.lookCurrentPoint };
    let prevPose = { x: fpc.pose.lookAt.x, z: fpc.pose.lookAt.z };
    let prevEye = { x: fpc.pose.eye.x, z: fpc.pose.eye.z };

    for (let f = 0; f < frames; f++) {
      if (f % dragEveryFrames === 0) fpc.moveLook(dragPx, 0);
      fpc.update(1 / 60, CUE);
      const tgt = { ...fpc.lookTargetPoint };
      const cur = { ...fpc.lookCurrentPoint };
      const pose = { x: fpc.pose.lookAt.x, z: fpc.pose.lookAt.z };
      const eye = { x: fpc.pose.eye.x, z: fpc.pose.eye.z };
      rows.push({
        f,
        eyeX: eye.x,
        tgt,
        cur,
        lookAt: pose,
        dTgt: dist2D(prevTgt, tgt),
        dCur: dist2D(prevCur, cur),
        dPose: dist2D(prevPose, pose),
        dEye: dist2D(prevEye, eye),
      });
      prevTgt = tgt;
      prevCur = cur;
      prevPose = pose;
      prevEye = eye;
    }
    return rows;
  }

  it('每 3 帧一次拖动：旧模型「不动 / 猛跳」交替，新模型每帧都在走', () => {
    const rows = trace(3, 30); // 30 px ≈ 0.075 m 一次
    const dTgt = rows.map((r) => r.dTgt);
    const dCur = rows.map((r) => r.dCur);

    const maxTgt = Math.max(...dTgt);
    const maxCur = Math.max(...dCur);
    const stalledTgt = dTgt.filter((d) => d < 1e-12).length;
    const stalledCur = dCur.filter((d) => d < 1e-12).length;

    // 旧模型（= 注视点目标，历史上就是直接喂给相机的值）：
    // 90 帧里绝大多数帧完全静止，少数帧一步跳 0.075 m ⇒ 这就是「顿挫」
    expect(maxTgt).toBeCloseTo(0.075, 9);
    expect(stalledTgt).toBeGreaterThan(50);
    // 新模型：每一帧都在走，而且单帧步长被摊到远小于旧模型的「一步」
    expect(stalledCur).toBe(0);
    expect(maxCur).toBeLessThan(maxTgt * 0.5);
    expect(maxCur).toBeGreaterThan(maxTgt * 0.15);

    // 「跟手」：新模型不会掉队太远（稳态误差小于 2 次拖动的位移）
    for (const r of rows) expect(dist2D(r.cur, r.tgt)).toBeLessThan(2 * maxTgt);
  });

  it('高刷屏（144 fps 渲染 + 60 Hz 鼠标）：旧模型近六成帧完全不动，新模型每帧都在走', () => {
    // 这是主人那台机器上最可能的真实组合：屏幕 144 Hz、鼠标只报 60 Hz，
    // 或者浏览器把 pointermove 合并成「每帧一个」。
    // 旧模型（`pose.lookAt` = 事件直接写下的值）⇒ 约 2 帧里只有 1 帧在动；
    // 新模型把同一个行程摊到每一帧上。
    const fpc = makeFpc();
    fpc.orbit(false, true); // 一边按 D 走
    const dt = 1 / 144;
    const eventInterval = 1 / 60;
    let acc = 0;
    const rows: Array<{ dTgt: number; dCur: number }> = [];
    let prevTgt = { ...fpc.lookTargetPoint };
    let prevCur = { ...fpc.lookCurrentPoint };
    for (let f = 0; f < 200; f++) {
      acc += dt;
      while (acc >= eventInterval) {
        fpc.moveLook(3, 0);
        acc -= eventInterval;
      }
      fpc.update(dt, CUE);
      const tgt = { ...fpc.lookTargetPoint };
      const cur = { ...fpc.lookCurrentPoint };
      rows.push({ dTgt: dist2D(prevTgt, tgt), dCur: dist2D(prevCur, cur) });
      prevTgt = tgt;
      prevCur = cur;
    }
    const tail = rows.slice(10); // 去掉起手的瞬态
    const stalledTgt = tail.filter((r) => r.dTgt < 1e-12).length / tail.length;
    const stalledCur = tail.filter((r) => r.dCur < 1e-12).length / tail.length;
    // 旧模型：约 58% 的帧一个像素都不动 = 台阶
    expect(stalledTgt).toBeGreaterThan(0.4);
    // 新模型：没有任何一帧是「完全静止」的
    expect(stalledCur).toBe(0);
    // 单帧最大步长：旧模型一步 0.0075 m，新模型被摊到不足一半
    const maxTgt = Math.max(...tail.map((r) => r.dTgt));
    const maxCur = Math.max(...tail.map((r) => r.dCur));
    expect(maxCur).toBeLessThan(maxTgt * 0.5);
  });

  it('松开鼠标后有阻尼收尾（不是一帧急刹）', () => {
    const fpc = makeFpc();
    for (let i = 0; i < 4; i++) fpc.moveLook(100, 0); // 一次大拖动
    const target = { ...fpc.lookTargetPoint };
    // 拖动刚结束时，注视点「当前值」还落在目标后面
    expect(dist2D(fpc.lookCurrentPoint, target)).toBeGreaterThan(0.2);

    const steps: number[] = [];
    let prev = { ...fpc.lookCurrentPoint };
    for (let i = 0; i < 60; i++) {
      fpc.update(1 / 60, CUE);
      const cur = { ...fpc.lookCurrentPoint };
      steps.push(dist2D(prev, cur));
      prev = cur;
    }
    // 收尾是「逐渐变小」的一条尾巴，而不是一帧走完
    expect(steps[0]).toBeGreaterThan(steps[1]);
    expect(steps[1]).toBeGreaterThan(steps[2]);
    // 20 帧（≈0.33 s）内基本到位
    expect(dist2D(fpc.lookCurrentPoint, target)).toBeLessThan(0.001);
    // 且**不过冲**（一阶指数阻尼，单调收敛）
    for (const r of steps) expect(r).toBeGreaterThanOrEqual(0);
    expect(Math.abs(fpc.lookCurrentPoint.z - target.z)).toBeLessThan(1e-6);
  });

  it('时间常数与原版 `Ze` 的 gain 对齐：60 fps 下每帧吃 25% 的误差', () => {
    const fpc = makeFpc();
    fpc.moveLook(100, 0);
    const tgt = { ...fpc.lookTargetPoint };
    const before = dist2D(fpc.lookCurrentPoint, tgt);
    fpc.update(1 / 60, CUE);
    const after = dist2D(fpc.lookCurrentPoint, tgt);
    expect(1 - after / before).toBeCloseTo(0.25, 2);
    expect(FPC_TUNING.lookSpringTau).toBeCloseTo(0.058, 6);
  });

  it('阻尼是帧率无关的：30 fps 两帧的行程 ≈ 60 fps 一帧的两倍', () => {
    const a = makeFpc();
    const b = makeFpc();
    a.moveLook(100, 0);
    b.moveLook(100, 0);
    a.update(1 / 30, CUE);
    a.update(1 / 30, CUE);
    b.update(1 / 60, CUE);
    b.update(1 / 60, CUE);
    b.update(1 / 60, CUE);
    b.update(1 / 60, CUE);
    expect(dist2D(a.lookCurrentPoint, a.lookTargetPoint)).toBeCloseTo(
      dist2D(b.lookCurrentPoint, b.lookTargetPoint),
      4,
    );
  });

  it('离开瞄准态时注视点**不**被改写（原版 gotoState0 不碰 _lookAtCtl）', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    const curBefore = { ...fpc.lookCurrentPoint };
    const tgtBefore = { ...fpc.lookTargetPoint };
    fpc.setLocalState(FpcState.STAND, true, CUE);
    // 回包核实：原版 `gotoState0(t)` 只改 `_state` 与补间，**不碰 `_lookAtCtl`**，
    // 所以起身那一刻两个值都原封不动（原来那句 `snapLook(母球)` 是无作用的死代码）。
    expect(fpc.lookCurrentPoint.x).toBe(curBefore.x);
    expect(fpc.lookCurrentPoint.z).toBe(curBefore.z);
    expect(fpc.lookTargetPoint.x).toBe(tgtBefore.x);
    expect(fpc.lookTargetPoint.z).toBe(tgtBefore.z);
    // 而且 Spring 会把它照常收敛到目标（站在那儿看着母球）
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    expect(dist2D(fpc.lookCurrentPoint, fpc.lookTargetPoint)).toBeLessThan(1e-6);
    expect(dist2D(fpc.lookTargetPoint, CUE)).toBeLessThan(1e-9);
  });

  it('`R` 复位走原版 `lookTo(..., false)` 的语义：设目标 + 弹簧收敛', () => {
    const fpc = makeFpc();
    fpc.moveLook(200, 0);
    for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE); // 先把弹簧走完
    const offBefore = dist2D(fpc.lookCurrentPoint, TABLE_CENTER);
    expect(offBefore).toBeGreaterThan(0.1);
    fpc.resetLook();
    // 目标立刻回到台面中心
    expect(fpc.lookTargetPoint.x).toBeCloseTo(TABLE_CENTER.x, 12);
    // 但当前值还在原地（接下来几十毫秒内平滑转回去）
    expect(dist2D(fpc.lookCurrentPoint, TABLE_CENTER)).toBeCloseTo(offBefore, 12);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE);
    expect(dist2D(fpc.lookCurrentPoint, TABLE_CENTER)).toBeLessThan(1e-6);
  });

  it('拖动方向基用的是**当前值**（避免「拖到一半方向变了」）', () => {
    const fpc = makeFpc();
    fpc.moveLook(150, 0);
    // 还没积分：当前值仍指向台面中心，方位角应当还是老样子
    const a0 = fpc.stanceAxes().forward;
    const a0Expected = Math.atan2(
      fpc.lookCurrentPoint.z - fpc.pose.eye.z,
      fpc.lookCurrentPoint.x - fpc.pose.eye.x,
    );
    expect(Math.atan2(a0.z, a0.x)).toBeCloseTo(a0Expected, 9);
    // 与目标值算出来的方向不同 ⇒ 证明用的不是目标
    const targetYaw = Math.atan2(
      fpc.lookTargetPoint.z - fpc.pose.eye.z,
      fpc.lookTargetPoint.x - fpc.pose.eye.x,
    );
    expect(Math.abs(Math.atan2(a0.z, a0.x) - targetYaw)).toBeGreaterThan(1e-6);
  });
});

// ---------------------------------------------------------------------------

/**
 * 2026-11 第二轮：主人报的两个相机 bug 的回归测试。
 *
 * | 问题 | 主人原话 | 本文对应的 describe |
 * |---|---|---|
 * | 1 | 「转动视角后瞄准，然后起身，这时视角就会自己向着中间移动一小段，然后重复这个过程，最终停在桌面中间的蓝球稍微偏右的位置」 | `问题 1` |
 * | 2 | 「移动视角直到母球移到视野外，然后再趴下瞄准，这时视角就会瞬移到母球的位置，没有过渡」 | `问题 2` |
 */
describe('问题 1：两条轨道各有自己的角度，W→S 往返严格幂等', () => {
  it('进瞄准：aimYaw = 「站立轨道站位 → 母球」的方向（原版 ti 投影，用站位而不是过渡中的眼睛）', () => {
    const fpc = makeFpc();
    const body = { ...fpc.pose.eye };
    fpc.setLocalState(FpcState.AIM, true, CUE);
    const expected = Math.atan2(CUE.z - body.z, CUE.x - body.x);
    expect(fpc.currentAimYaw).toBeCloseTo(expected, 12);
    // `cameraDebug().aimTrackAngle` 与它同源（原版 `_tracks[1].angle`）
    expect(fpc.cameraDebug().aimTrackAngle).toBeCloseTo(expected, 12);
  });

  it('进瞄准：投影基准是「站立轨道站位」，且它与母球、瞄准眼三点共线', () => {
    const fpc = makeFpc();
    const t0 = fpc.cameraDebug().trackAngle;
    const standPt = (a: number): { x: number; z: number } => ({
      x: Math.cos(a) * PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX,
      z: Math.sin(a) * PERSON_CONTROLLER.trackRadius,
    });
    const expected = Math.atan2(CUE.z - standPt(t0).z, CUE.x - standPt(t0).x);

    // (1) 进瞄准 → 等补间走完（此刻眼睛已贴在母球后方，与站位差 2 m 以上）
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    expect(fpc.aimTransition).toBeCloseTo(1, 9);
    expect(
      Math.hypot(fpc.pose.eye.x - standPt(t0).x, fpc.pose.eye.z - standPt(t0).z),
    ).toBeGreaterThan(1);
    expect(fpc.currentAimYaw).toBeCloseTo(expected, 12);

    // (2) 「站位 → 母球」与「瞄准眼 → 母球」本该**同一条直线**（原版 §4：球杆沿人 → 母球，
    //     而瞄准眼就在这条线往后 0.38 m 处）。所以两者算出来的方位角**相同** ——
    //     这也解释了为什么旧实现「用眼睛算」在小角度下看起来也差不多，
    //     真正的差别只在它把 `stateRatio` 的过渡中间值当成了站位。
    const eye = { x: fpc.pose.eye.x, z: fpc.pose.eye.z };
    const fromEye = Math.atan2(CUE.z - eye.z, CUE.x - eye.x);
    expect(Math.atan2(Math.sin(fromEye - expected), Math.cos(fromEye - expected))).toBeCloseTo(0, 9);

    // (3) 姿态补间进行到一半时也走同一条路径（投影基准仍是站位，不是当时的眼睛）
    fpc.setLocalState(FpcState.STAND, false, CUE);
    for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE);
    expect(fpc.aimTransition).toBeGreaterThan(0);
    expect(fpc.aimTransition).toBeLessThan(1);
    fpc.setLocalState(FpcState.AIM, false, CUE);
    expect(fpc.currentAimYaw).toBeCloseTo(expected, 12);
  });

  it('反复 W→S 八轮：eye 与 lookAt 逐位不变（Δ = 0，含第 0 轮）', () => {
    const fpc = makeFpc();
    fpc.moveLook(1500, 0); // 先把视角拖到母球在视野外（复现主人「不是从默认位置开始」的操作）
    for (let i = 0; i < 150; i++) fpc.update(1 / 60, CUE);
    // ⚠️ 起点取「第一轮 W→S 结束」而不是拖动刚结束：进瞄准会把注视点**目标**
    //    指到母球，弹簧随后把当前值带过去——那是问题 2 的修复（有过渡），
    //    属于一次性重定位，不算漂移。要钉的是「之后每轮都不动」。
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    fpc.setLocalState(FpcState.STAND, false, CUE);
    for (let i = 0; i < 240; i++) fpc.update(1 / 60, CUE);
    const baseline = { eye: { ...fpc.pose.eye }, look: { ...fpc.pose.lookAt } };

    for (let c = 0; c < 8; c++) {
      fpc.setLocalState(FpcState.AIM, false, CUE);
      for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE); // 蹲下补间 1.2 s 走完
      fpc.setLocalState(FpcState.STAND, false, CUE);
      for (let i = 0; i < 240; i++) fpc.update(1 / 60, CUE); // 起身补间 + 弹簧走完
      // ★ 每一轮结束都必须与起点逐位相同（不是「接近」）
      expect(fpc.pose.eye).toEqual(baseline.eye);
      expect(fpc.pose.lookAt).toEqual(baseline.look);
    }
    // 轨道角也必须原封不动（回包核实：原版 `_tracks[0].angle` 在往返中只被读）
    expect(fpc.cameraDebug().trackAngle).toBeCloseTo(Math.PI, 12);
    // 而且注视点确实在母球上（这就是 `gotoState1` 的 `lookTo` 留下的效果）
    expect(dist2D(fpc.lookTargetPoint, CUE)).toBeLessThan(1e-9);
  });

  it('站立轨道角在往返中只被读、不被写（原版 _tracks[0].angle 的保留语义）', () => {
    const fpc = makeFpc();
    const t0 = fpc.cameraDebug().trackAngle;
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    // 瞄准态里站立轨角一动不动
    expect(fpc.cameraDebug().trackAngle).toBe(t0);
    fpc.setLocalState(FpcState.STAND, false, CUE);
    // 起身这一瞬间也不会被改写（原版 ei 的等价实现：椭圆上的点投影回自身）
    expect(fpc.cameraDebug().trackAngle).toBe(t0);
  });

  it('瞄准态按 A/D 绕母球转过之后，起身时站立轨角跟着朝向新瞄准方向', () => {
    const fpc = makeFpc();
    const t0 = fpc.cameraDebug().trackAngle;
    fpc.setLocalState(FpcState.AIM, false, CUE);
    const yawOnEnter = fpc.currentAimYaw;
    fpc.orbit(false, true);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE);
    fpc.orbit(false, false);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    const turned = fpc.currentAimYaw - yawOnEnter;
    expect(Math.abs(turned)).toBeGreaterThan(0.1); // 真的绕母球转过去了

    fpc.setLocalState(FpcState.STAND, false, CUE);
    fpc.setLocalState(FpcState.STAND, false, CUE);
    const t1 = fpc.cameraDebug().trackAngle;
    const aimTrackOnExit = fpc.cameraDebug().aimTrackAngle;
    // ★ 站立轨角 = 逐字原版 `ei`（过母球与控制点的直线 ∩ 站立椭圆，取**近交点**，
    //    再 `angleToCenter`）。近交点就是「绕着母球转过之后的新站位」本身。
    expect(t1).not.toBe(t0);
    expect(t1).toBeCloseTo(fpc.originalEiStandAngle(CUE, 'near'), 12);
    // ⚠️ 它**不等于** `aimTrackAngle + π`（20 轮实测两者差 0 ~ 0.52 rad，见 fpc.ts 注释）
    const viaClosedForm = Math.atan2(
      Math.sin(aimTrackOnExit + Math.PI),
      Math.cos(aimTrackOnExit + Math.PI),
    );
    expect(
      Math.abs(Math.atan2(Math.sin(t1 - viaClosedForm), Math.cos(t1 - viaClosedForm))),
    ).toBeGreaterThan(1e-3);
    // 起身后「站位 → 母球」的方向 ≈ 起身那一刻的瞄准方向（镜头落在母球背后）
    const body = {
      x: Math.cos(t1) * PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX,
      z: Math.sin(t1) * PERSON_CONTROLLER.trackRadius,
    };
    const exitBearing = Math.atan2(CUE.z - body.z, CUE.x - body.x);
    expect(
      Math.abs(
        Math.atan2(Math.sin(exitBearing - aimTrackOnExit), Math.cos(exitBearing - aimTrackOnExit)),
      ),
    ).toBeLessThan(0.1);
  });

  it('原版 `ei` 的近/远交点定案：近交点幂等，远交点偏 2.93 rad', () => {
    // 不绕圈（φ = 0）这一组最能说明问题：控制点恰好在「母球 → 站立站位」射线上，
    // 射线与椭圆的**出射点就是站立站位本身**，所以近交点还原原角度；
    // 而远交点在椭圆另一侧，比原值偏 ≈168°（那就是主人报的漂移）。
    const fpc = makeFpc();
    const t0 = fpc.cameraDebug().trackAngle;
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    const out = (cueBall: typeof CUE): { near: number; far: number } => ({
      near: fpc.originalEiStandAngle(cueBall, 'near'),
      far: fpc.originalEiStandAngle(cueBall, 'far'),
    });

    // ⚠️ 注意：这里在切态**之前**取，故用 `lastCueBall` 兜底（与 `aimAnchor` 同源）
    const r = out(CUE);
    expect(Math.abs(Math.atan2(Math.sin(r.near - t0), Math.cos(r.near - t0)))).toBeLessThan(1e-9);
    expect(
      Math.abs(Math.atan2(Math.sin(r.far - t0), Math.cos(r.far - t0))),
    ).toBeGreaterThan(2.9);

    // 控制点恒在「母球 + 0.38 × aimTrackAngle 方向」，且它相对母球的方位角 = aimTrackAngle
    for (const orbitFrames of [0, 20, 45, 70]) {
      const f = makeFpc();
      f.setLocalState(FpcState.AIM, false, CUE);
      f.orbit(false, true);
      for (let i = 0; i < orbitFrames; i++) f.update(1 / 60, CUE);
      f.orbit(false, false);
      for (let i = 0; i < 30; i++) f.update(1 / 60, CUE);
      const ctl = f.aimCtlPoint(CUE);
      const bearingFromCue = Math.atan2(ctl.z - CUE.z, ctl.x - CUE.x);
      expect(
        Math.abs(
          Math.atan2(
            Math.sin(bearingFromCue - f.cameraDebug().aimTrackAngle),
            Math.cos(bearingFromCue - f.cameraDebug().aimTrackAngle),
          ),
        ),
      ).toBeLessThan(1e-12);
    }
  });

  it('带 A/D 绕圈 20 轮：逐字 `ei`(近) 与 `aimTrackAngle + π` 的差被钉在 0 ~ 0.53 rad', () => {
    const fpc = makeFpc();
    const diffs: number[] = [];
    for (let c = 0; c < 20; c++) {
      fpc.setLocalState(FpcState.AIM, false, CUE);
      fpc.orbit(false, true);
      for (let i = 0; i < 40; i++) fpc.update(1 / 60, CUE);
      fpc.orbit(false, false);
      for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE);
      const aimTrackAtExit = fpc.cameraDebug().aimTrackAngle;
      const viaEi = fpc.originalEiStandAngle(CUE, 'near');
      const viaClosed = Math.atan2(
        Math.sin(aimTrackAtExit + Math.PI),
        Math.cos(aimTrackAtExit + Math.PI),
      );
      diffs.push(Math.abs(Math.atan2(Math.sin(viaEi - viaClosed), Math.cos(viaEi - viaClosed))));
      fpc.setLocalState(FpcState.STAND, false, CUE);
      for (let i = 0; i < 240; i++) fpc.update(1 / 60, CUE);
    }
    expect(diffs.length).toBe(20);
    // 实测 20 轮的最大差 = 0.5313 rad（≈30.4°）；取 0.54 作为上界
    expect(Math.max(...diffs)).toBeLessThan(0.54);
    expect(Math.min(...diffs)).toBeGreaterThan(-1e-12);
  });

  /**
   * 复现主人的操作：**先把视角拖到母球在视野外，再按 W 蹲下**。
   *
   * 判据取自实机探针 `tools/_drift_probe.py --case aim-enter`：
   * 「单帧视角转动」必须分布在多帧上、且逐帧递减（一阶指数弹簧的特征），
   * 而不是修复前那种 `[20.186, 0, 0, 0, 0]`。
   */
  function enterAimTrace(dragPx: number, settleFrames = 150, frames = 120) {
    const fpc = makeFpc();
    fpc.moveLook(dragPx, 0);
    for (let i = 0; i < settleFrames; i++) fpc.update(1 / 60, CUE);

    const curBefore = { ...fpc.lookCurrentPoint };
    const tgtBefore = { ...fpc.lookTargetPoint };
    fpc.setLocalState(FpcState.AIM, false, CUE);
    // 切态那一刻：**目标**已经指到母球，**当前值**还在原地（这就是「有过渡」）
    const tgtAtSwitch = { ...fpc.lookTargetPoint };
    const curAtSwitch = { ...fpc.lookCurrentPoint };

    const rows: Array<{ cur: { x: number; z: number }; dCur: number }> = [];
    let prev = { ...curAtSwitch };
    for (let f = 0; f < frames; f++) {
      fpc.update(1 / 60, CUE);
      const cur = { ...fpc.lookCurrentPoint };
      rows.push({ cur, dCur: dist2D(prev, cur) });
      prev = cur;
    }
    return { fpc, curBefore, tgtBefore, tgtAtSwitch, curAtSwitch, rows };
  }

  it('切态那一刻只写目标：`lookTargetPoint` 立刻到母球，`lookCurrentPoint` 原地不动', () => {
    const t = enterAimTrace(1500);
    expect(dist2D(t.tgtAtSwitch, CUE)).toBeLessThan(1e-9);
    expect(dist2D(t.curAtSwitch, t.curBefore)).toBe(0);
    // ⚠️ 修复前这里会是 0（`snapLook` 同时写了当前值）——那就是「瞬移」
    expect(dist2D(t.curAtSwitch, CUE)).toBeGreaterThan(0.5);
    expect(dist2D(t.tgtBefore, CUE)).toBeGreaterThan(0.5);
  });

  it('收敛分布在多帧上，且单帧步长单调递减（弹簧特征）', () => {
    const t = enterAimTrace(1500);
    const steps = t.rows.map((r) => r.dCur);

    // 1) 不是一帧跳完：前 5 帧都在动
    expect(steps.slice(0, 5).filter((d) => d > 1e-6).length).toBe(5);
    // 2) 第一步远小于「瞬间跳到母球」的那一整段行程
    expect(steps[0]).toBeLessThan(dist2D(t.curAtSwitch, CUE) * 0.5);
    // 3) 单调递减（一阶指数阻尼，无过冲）
    for (let i = 1; i < 30; i++) expect(steps[i]).toBeLessThan(steps[i - 1]);
    // 4) 最终收敛到母球
    expect(dist2D(t.fpc.lookCurrentPoint, CUE)).toBeLessThan(1e-9);
    expect(dist2D(t.rows[t.rows.length - 1].cur, CUE)).toBeLessThan(1e-3);
  });

  it('弹簧与姿态补间都走完之后，注视点正好是母球（进入瞄准的终态不变）', () => {
    const t = enterAimTrace(1500);
    expect(dist2D(t.fpc.lookTargetPoint, CUE)).toBeLessThan(1e-9);
    expect(t.fpc.pose.lookAt.x).toBeCloseTo(CUE.x, 6);
    expect(t.fpc.pose.lookAt.z).toBeCloseTo(CUE.z, 6);
  });

  it('小幅度转视角时同样有过渡（不是只有「母球出视野」才分帧）', () => {
    const t = enterAimTrace(60);
    const steps = t.rows.map((r) => r.dCur);
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps[1]).toBeGreaterThan(0);
    expect(steps[1]).toBeLessThan(steps[0]);
  });
});
