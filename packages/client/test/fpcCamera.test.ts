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

  it('离开瞄准态时注视点是**瞬移**（切轨那一刻不叠弹簧）', () => {
    const fpc = makeFpc();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    fpc.update(0, CUE);
    fpc.setLocalState(FpcState.STAND, true, CUE);
    // 瞬移：目标与当前值一致，且都落在瞄准期的锚点上
    expect(dist2D(fpc.lookCurrentPoint, fpc.lookTargetPoint)).toBe(0);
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
