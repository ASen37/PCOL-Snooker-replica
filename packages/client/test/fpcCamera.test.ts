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
      [
        { x: -3.1775, y: 1.7, z: 0 },
        { x: 0, y: 0.93625, z: 0 },
      ],
      [
        { x: 3.1775, y: 1.7, z: 0 },
        { x: 0, y: 0.93625, z: 0 },
      ],
      [
        { x: 0, y: 1.7, z: 2.05 },
        { x: 0, y: 0.93625, z: 0 },
      ],
      [
        { x: 0, y: 1.7, z: -2.05 },
        { x: 0, y: 0.93625, z: 0 },
      ],
      [
        { x: -1.4, y: 1.03, z: -0.15 },
        { x: -1.04, y: 0.93625, z: -0.145 },
      ],
      [
        { x: 2, y: 3, z: -4 },
        { x: -1, y: 0.5, z: 6 },
      ],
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

    // 「跟手」：新模型不会掉队太远。
    // ⚠️ 2026-11 第四轮：阻尼核换成原版 `Ze` 之后，**稳态跟随误差变大了**——
    //    `Ze` 的稳态误差是 `u·(1−damping)/(damping·(1−bias)·gain) = 7.69·u`
    //    （旧的一阶指数是 `4·u`）。这正是原版的形状（起步缓、跟随松）。
    //    这里按**解析值**卡上界，而不是拍一个数字。
    const u = maxTgt / 3; // 每帧的目标位移（拖动是每 3 帧 0.075 m）
    const zeLag =
      (u * (1 - FPC_TUNING.lookZeDamping)) /
      (FPC_TUNING.lookZeDamping * (1 - FPC_TUNING.lookZeBias) * FPC_TUNING.lookZeGain);
    for (const r of rows) expect(dist2D(r.cur, r.tgt)).toBeLessThan(zeLag * 1.05);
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

  it('松开鼠标后有阻尼收尾，且形状是原版 `Ze` 的「缓入 → 第 3 帧峰值 → 缓出」', () => {
    const fpc = makeFpc();
    for (let i = 0; i < 4; i++) fpc.moveLook(100, 0); // 一次大拖动
    const target = { ...fpc.lookTargetPoint };
    // 拖动刚结束时，注视点「当前值」还落在目标后面
    const err0 = dist2D(fpc.lookCurrentPoint, target);
    expect(err0).toBeGreaterThan(0.2);

    const steps: number[] = [];
    let prev = { ...fpc.lookCurrentPoint };
    for (let i = 0; i < 90; i++) {
      fpc.update(1 / 60, CUE);
      const cur = { ...fpc.lookCurrentPoint };
      steps.push(dist2D(prev, cur));
      prev = cur;
    }

    // 1) 首帧**只**吃掉 `damping·(1−bias)·gain = 6.5%` 的误差（原版 `Ze` 的缓入），
    //    而不是旧一阶指数那种「首帧就吃 25%」的猛冲。
    expect(steps[0] / err0).toBeCloseTo(
      FPC_TUNING.lookZeDamping * (1 - FPC_TUNING.lookZeBias) * FPC_TUNING.lookZeGain,
      9,
    );
    // 2) **不是一帧跳完**：过渡跨越 ≥ 10 帧（峰值在第 3 帧，与线上原版实测一致）
    const peak = steps.indexOf(Math.max(...steps.slice(0, 20)));
    expect(peak).toBe(2);
    expect(steps.filter((d) => d > 1e-9).length).toBeGreaterThanOrEqual(10);
    // 3) 单调收敛、不过冲（`Ze` 的两个特征值都是正的实数：0.839181 / 0.595819）
    for (const d of steps.slice(peak)) expect(d).toBeGreaterThanOrEqual(0);
    expect(dist2D(fpc.lookCurrentPoint, target)).toBe(0); // 吸附之后**精确**等于目标
    // 末态还要能「一直停住」：再跑 120 帧，一个 bit 都不动
    const frozen = { ...fpc.lookCurrentPoint };
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    expect(dist2D(fpc.lookCurrentPoint, frozen)).toBe(0);
  });

  it('阻尼核与线上原版 `Ze` 的**解析公式逐帧对齐**（60 fps 逐位相同）', () => {
    // 原版 `Ze.update()`（1.chunk.js @89778）的逐字复算：
    //   _v = bias*_v + (1-bias)*(_v + e*gain);  crt += _v *= damping
    const bias = FPC_TUNING.lookZeBias;
    const gain = FPC_TUNING.lookZeGain;
    const damp = FPC_TUNING.lookZeDamping;
    const eps = FPC_TUNING.lookSnapEps;

    let crt = 0;
    let v = 0;
    const tgt = 0.5; // 200 px × 0.0025 —— **与原版线上实测用的阶跃完全同一个刺激**
    const expected: number[] = [];
    for (let i = 0; i < 60; i++) {
      const e = tgt - crt;
      if (Math.abs(e) < eps) {
        v = 0;
        crt = tgt;
      } else {
        v = bias * v + (1 - bias) * (v + e * gain);
        v *= damp;
        crt += v;
      }
      expected.push(crt);
    }

    const fpc = makeFpc();
    fpc.moveLook(200, 0);
    const actual: number[] = [];
    for (let i = 0; i < 60; i++) {
      fpc.update(1 / 60, CUE);
      actual.push(fpc.lookCurrentPoint.z);
    }
    // 逐位相同（`Object.is`；`toBe` 用的是 `Object.is`）
    for (let i = 0; i < expected.length; i++) expect(actual[i]).toBe(expected[i]);

    // 顺便钉住线上实测的**首 5 帧绝对步长**（原版 200 px 阶跃实测值，8 位小数）
    const firstSteps = actual.map((c, i) => c - (i === 0 ? 0 : actual[i - 1]));
    const measuredOnLine = [0.0325, 0.0466375, 0.05067481, 0.04939961, 0.04555103];
    for (let i = 0; i < measuredOnLine.length; i++) {
      expect(firstSteps[i]).toBeCloseTo(measuredOnLine[i], 8);
    }
  });

  it('阻尼是帧率无关的：30 fps 两步的行程 ≈ 60 fps 四步', () => {
    const a = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    const b = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    a.update(0, CUE);
    b.update(0, CUE);
    a.moveLook(200, 0);
    b.moveLook(200, 0);
    a.update(1 / 30, CUE);
    a.update(1 / 30, CUE);
    for (let i = 0; i < 4; i++) b.update(1 / 60, CUE);
    expect(dist2D(a.lookCurrentPoint, a.lookTargetPoint)).toBeCloseTo(
      dist2D(b.lookCurrentPoint, b.lookTargetPoint),
      12,
    );
    // 144 Hz 也要一致：6 步 ≈ 60 Hz 的 2.5 步（用「残差比」间接验证）
    const c = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    c.update(0, CUE);
    c.moveLook(200, 0);
    for (let i = 0; i < 9; i++) c.update(1 / 144, CUE);
    // 9/144 s 时，60 fps 应该刚好走了 3.75 帧 ⇒ 残差应落在 3 帧与 4 帧之间
    const d = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    d.update(0, CUE);
    d.moveLook(200, 0);
    for (let i = 0; i < 4; i++) d.update(1 / 60, CUE);
    const e = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    e.update(0, CUE);
    e.moveLook(200, 0);
    for (let i = 0; i < 3; i++) e.update(1 / 60, CUE);
    const rc = dist2D(c.lookCurrentPoint, c.lookTargetPoint);
    expect(rc).toBeLessThan(dist2D(e.lookCurrentPoint, e.lookTargetPoint));
    expect(rc).toBeGreaterThan(dist2D(d.lookCurrentPoint, d.lookTargetPoint));
  });

  it('`?look=exp` 回退开关仍然给出上一轮那条一阶指数（首帧 25%）', () => {
    const fpc = new FirstPersonController(TABLE_CENTER, { lookDamper: 'exp' });
    fpc.update(0, CUE);
    fpc.resetLook();
    fpc.moveLook(200, 0);
    const tgt = { ...fpc.lookTargetPoint };
    const before = dist2D(fpc.lookCurrentPoint, tgt);
    fpc.update(1 / 60, CUE);
    const after = dist2D(fpc.lookCurrentPoint, tgt);
    expect(1 - after / before).toBeCloseTo(0.25, 2);
    expect(FPC_TUNING.lookSpringTau).toBeCloseTo(0.058, 6);
    // 且回退路径**没有**吸附停机机制（尾巴永远不为 0，与第四轮之前一致）
    fpc.update(1 / 60, CUE); // 让它彻底停下来是不可能的：连续跑 600 帧仍有残差
    for (let i = 0; i < 600; i++) fpc.update(1 / 60, CUE);
    expect(dist2D(fpc.lookCurrentPoint, tgt)).toBeGreaterThan(0);
  });

  it('`Ze` 的 eps 吸附：误差 < 3e-4 时精确归零并把状态冻结', () => {
    const fpc = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    fpc.update(0, CUE);
    fpc.moveLook(20, 0); // 0.05 m 的小阶跃
    const tgt = { ...fpc.lookTargetPoint };
    for (let i = 0; i < 400; i++) fpc.update(1 / 60, CUE);
    expect(fpc.lookCurrentPoint.z).toBe(tgt.z);
    expect(fpc.cameraDebug().lookIdle).toBe(1);
    // 冻结之后，就算目标被外力改成一个极小的量再放回去，也不会残留漂移
    const z = fpc.lookCurrentPoint.z;
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE);
    expect(fpc.lookCurrentPoint.z).toBe(z);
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
    expect(Math.atan2(Math.sin(fromEye - expected), Math.cos(fromEye - expected))).toBeCloseTo(
      0,
      9,
    );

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
    expect(Math.abs(Math.atan2(Math.sin(r.far - t0), Math.cos(r.far - t0)))).toBeGreaterThan(2.9);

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

  it('收敛分布在多帧上，形状是原版 `Ze` + `_followSpd` 增益补间的缓入（判据已重新 bless）', () => {
    const t = enterAimTrace(1500);
    const steps = t.rows.map((r) => r.dCur);
    const err0 = dist2D(t.curAtSwitch, CUE);

    // ⚠️ 上一轮这里断言的是「单帧步长单调递减」，那条判据描述的是**我们自创的一阶
    //    指数**的形状，而不是原版的形状（原版步长在第 3 帧才到峰值）。
    //    真正的不变量只有一条：**不许一帧跳完**（原始 bug 是单帧跳 20.186°）。
    expect(steps.slice(0, 5).filter((d) => d > 1e-9).length).toBe(5);
    // 首帧只吃 `Ze` 的**一步**，而这一步用的是 `_followSpd.play(0)` 之后刚补间了一帧的 gain：
    //   gain(1 帧) = 0.05 + (0.26 − 0.05)·((1/60)/0.35)
    // 逐字对应原版 `W.update()` 的 `uneaseRenderedRatio = e / duration` + `q.defaultEase`（恒等）。
    const gainAfter1 =
      FPC_TUNING.followSpeedFrom +
      (FPC_TUNING.lookZeGain - FPC_TUNING.followSpeedFrom) *
        (1 / 60 / FPC_TUNING.followSpeedSeconds);
    expect(steps[0] / err0).toBeCloseTo(
      FPC_TUNING.lookZeDamping * (1 - FPC_TUNING.lookZeBias) * gainAfter1,
      9,
    );
    // 比「没有补间、直接用常驻 gain = 0.26」时的 6.5% **小 4 倍以上** —— 这就是缓入
    expect(steps[0] / err0).toBeLessThan(
      FPC_TUNING.lookZeDamping * (1 - FPC_TUNING.lookZeBias) * FPC_TUNING.lookZeGain * 0.3,
    );
    // 过渡跨越 ≥ 10 帧（单帧跳变率 < 总行程的 11%——原版 `Ze` 的峰值在第 3 帧，
    // 解析值 = 0.0506748125 / 0.5 = 10.135%）
    expect(steps.filter((d) => d > err0 * 1e-3).length).toBeGreaterThanOrEqual(10);
    expect(Math.max(...steps)).toBeLessThan(err0 * 0.11);
    // 最终收敛到母球（吸附 => 精确相等）
    expect(dist2D(t.fpc.lookCurrentPoint, CUE)).toBe(0);
    expect(dist2D(t.rows[t.rows.length - 1].cur, CUE)).toBe(0);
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
    // 同样只要求「有过渡、不许一帧跳完」
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps[1]).toBeGreaterThan(0);
    expect(steps.filter((d) => d > 1e-9).length).toBeGreaterThanOrEqual(5);
    expect(Math.max(...steps)).toBeLessThan(dist2D(t.curAtSwitch, CUE));
  });
});

// ---------------------------------------------------------------------------

/**
 * 2026-11 第四轮续：**`ai._followSpd` 增益补间**（父代理 §7.6 批准补做）。
 *
 * 原版 `1.chunk.js` @95689：
 * ```js
 * this._followSpd = new j(t => { e.x.gain = t.gain, … })
 *   .reset({ gain: .05 }, { gain: .26 }, q.defaultEase, .35).end()
 * ```
 * - `q.defaultEase = t => t`（**恒等/线性**，@10307）；
 * - 触发点只有两个程序化 look：`gotoState1`（进瞄准）与 `resetLookAt`（`R`）；
 * - 鼠标拖动 `moveLookAt` **不碰**它。
 */
describe('`_followSpd` 增益补间（gain 0.05 → 0.26 / 0.35 s，线性）', () => {
  const STEADY = FPC_TUNING.lookZeGain;

  function fresh(lookDamper: 'ze' | 'exp' = 'ze'): FirstPersonController {
    const fpc = new FirstPersonController(TABLE_CENTER, { lookDamper });
    fpc.update(0, CUE);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE); // 让构造时的 `.end()` 落到位
    return fpc;
  }

  it('构造时相当于 `_followSpd.end()`：常驻 gain = 0.26', () => {
    const fpc = fresh();
    expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
    expect(fpc.cameraDebug().lookGainT).toBeCloseTo(FPC_TUNING.followSpeedSeconds, 12);
  });

  it('`lookTo(..., false)`（进瞄准）触发 `play(0)`：gain 从 0.05 线性爬升', () => {
    const fpc = fresh();
    fpc.setLocalState(FpcState.AIM, false, CUE);
    // 触发那一刻，`_followSpd.play(0)` 只把 time 归零；gain 要在**下一帧 update** 才落地
    expect(fpc.cameraDebug().lookGainT).toBe(0);
    const gains: number[] = [];
    for (let i = 0; i < 21; i++) {
      fpc.update(1 / 60, CUE);
      gains.push(fpc.cameraDebug().lookGain);
    }
    // 逐帧线性：gain(n) = 0.05 + 0.21·(n/60)/0.35
    for (let n = 1; n <= 21; n++) {
      expect(gains[n - 1]).toBeCloseTo(
        FPC_TUNING.followSpeedFrom +
          (STEADY - FPC_TUNING.followSpeedFrom) * (n / 60 / FPC_TUNING.followSpeedSeconds),
        12,
      );
    }
    expect(gains[0]).toBeLessThan(STEADY * 0.3); // 首帧只有 ~0.06
    // 0.35 s = 21 帧后收尾并保持稳态
    expect(gains[20]).toBeCloseTo(STEADY, 12);
    for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE);
    expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
  });

  it('`R` 复位（STAND）走**同一条**路径（原版 `resetLookAt` = `lookTo(origin, false)`）', () => {
    const fpc = fresh();
    fpc.moveLook(200, 0);
    for (let i = 0; i < 90; i++) fpc.update(1 / 60, CUE); // 拖动不改 gain
    expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
    fpc.resetLook();
    expect(fpc.cameraDebug().lookGainT).toBe(0); // 触发了 play(0)
    fpc.update(1 / 60, CUE);
    expect(fpc.cameraDebug().lookGain).toBeLessThan(STEADY * 0.3);
  });

  it('鼠标拖动**不**碰补间（原版 `moveLookAt` 只在 `_isFollowing` 时才 `unfollow()`）', () => {
    const fpc = fresh();
    fpc.setLocalState(FpcState.AIM, true, CUE); // 立刻进瞄准：`_followSpd.end()`
    expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
    fpc.setLocalState(FpcState.STAND, true, CUE);
    for (let i = 0; i < 5; i++) {
      fpc.moveLook(30, 10);
      fpc.update(1 / 60, CUE);
      expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
    }
  });

  it('立即进瞄准（`gotoState1(true)` → `lookTo(..., true)`）会直接吸附并 `end()`', () => {
    const fpc = fresh();
    fpc.setLocalState(FpcState.AIM, true, CUE);
    expect(fpc.cameraDebug().lookGain).toBeCloseTo(STEADY, 12);
    expect(dist2D(fpc.lookCurrentPoint, CUE)).toBe(0); // `reset` 同时写 crt/tgt
    expect(dist2D(fpc.lookTargetPoint, CUE)).toBe(0);
  });

  it('补间是帧率无关的：gain 只与绝对时间有关（30/60/144 fps 同值）', () => {
    const run = (hz: number): FirstPersonController => {
      const f = fresh();
      f.setLocalState(FpcState.AIM, false, CUE);
      for (let i = 0; i < Math.ceil(0.35 * hz); i++) f.update(1 / hz, CUE);
      return f;
    };
    const a = run(30);
    const b = run(60);
    const c = run(144);
    // ✅ gain 本身严格只与时间有关（补间用绝对时间推进）
    expect(a.cameraDebug().lookGain).toBeCloseTo(STEADY, 9);
    expect(b.cameraDebug().lookGain).toBeCloseTo(STEADY, 9);
    expect(c.cameraDebug().lookGain).toBeCloseTo(STEADY, 9);
    // 注视点行程：`Ze` 的分数次幂对**恒定 gain** 是精确的；补间期间 gain 随时间变，
    // 于是那一步只能用步首的 gain ⇒ 有 **一阶**（dt 量级）误差，而不是零。
    // 实测：60↔144 差 < 2%，30↔60 差约 20%（30 fps 时步长大一倍，一阶误差也大一倍）。
    const rem = (f: FirstPersonController): number => dist2D(f.lookCurrentPoint, CUE);
    expect(Math.abs(rem(c) - rem(b)) / rem(b)).toBeLessThan(0.02);
    expect(Math.abs(rem(a) - rem(b)) / rem(b)).toBeLessThan(0.25);
  });

  it('`?look=exp` 回退路径**不**受补间影响（与第四轮之前逐位相同）', () => {
    const fpc = fresh('exp');
    fpc.moveLook(200, 0);
    const tgt = { ...fpc.lookTargetPoint };
    const before = dist2D(fpc.lookCurrentPoint, tgt);
    fpc.update(1 / 60, CUE);
    expect(1 - dist2D(fpc.lookCurrentPoint, tgt) / before).toBeCloseTo(0.25, 2);
    // 进瞄准也不会把它变慢
    fpc.setLocalState(FpcState.AIM, false, CUE);
    const tgt2 = { ...fpc.lookTargetPoint };
    const b2 = dist2D(fpc.lookCurrentPoint, tgt2);
    fpc.update(1 / 60, CUE);
    expect(1 - dist2D(fpc.lookCurrentPoint, tgt2) / b2).toBeCloseTo(0.25, 2);
  });
});

// ---------------------------------------------------------------------------

/**
 * 2026-11 第四轮：**绕桌轨道（A/D）松手后的惯性尾巴**。
 *
 * 这是本轮找到的**真 bug**：原版 `_orbitSpd = new Ke(15, .001)` 的 `eps` 吸附
 * 在本工程里整个缺失，于是 `orbitSpeed` 永不归零、每帧继续给 `angularSpeed` 灌值。
 *
 * | 按下 D 90 帧后松手 | 原版 | 改前 |
 * |---|---|---|
 * | `_orbitSpd` 归零 | 第 9 帧 | 永不 |
 * | 彻底停住 | 第 29 帧 | 第 69 帧 |
 * | 松手后额外转过 | 4.41° | 7.75° |
 */
describe('绕桌轨道（A/D）松手后的停止行为对齐原版 `Ke(15, .001)`', () => {
  /**
   * **原版解析模型**（`1.chunk.js` @92282 `ni.update` + @89486 `Ke.update`）逐帧复算：
   * ```js
   * r.needsUpdate && r.update();            // r = _orbitSpd = Ke(15, .001)
   * this._angularSpd += r.crt;
   * let t = 1 - Math.abs(Math.sin(n.angle)), i = .2 * stateRatio + .8;
   * Math.abs(this._angularSpd *= this._inertia) < 1e-4 ? this._angularSpd = 0 : 0;
   * n.angle += (1 + n.scaleX * t - t) * this._angularSpd * i
   * ```
   * STAND 态 `stateRatio = 0` ⇒ `i = 0.8`。
   */
  function originalOrbitTrace(hold: number, frames: number) {
    const scaleX = PERSON_CONTROLLER.trackScaleX;
    let angle = Math.PI;
    let r = 0;
    let a = 0;
    const rows: Array<{ angle: number; r: number; a: number }> = [];
    for (let i = 0; i < hold + frames; i++) {
      const tgt = i < hold ? FPC_TUNING.orbitSpeed : 0;
      const d = tgt - r; // Ke.update()
      if (Math.abs(d) < FPC_TUNING.orbitSpeedEps) r = tgt;
      else r += d / FPC_TUNING.orbitSpeedStep;
      a += r;
      if (a !== 0) {
        a *= FPC_TUNING.orbitInertia;
        if (Math.abs(a) < FPC_TUNING.orbitStopEps) a = 0;
      }
      const t = 1 - Math.abs(Math.sin(angle));
      angle += (1 + scaleX * t - t) * a * 0.8;
      rows.push({ angle, r, a });
    }
    return rows;
  }

  /** 本工程的实际逐帧轨迹（按住 D `hold` 帧 → 松手 `frames` 帧） */
  function fpcOrbitTrace(hold = 90, frames = 120) {
    const fpc = new FirstPersonController(TABLE_CENTER, { lookDamper: 'ze' });
    fpc.update(0, CUE);
    const angles: number[] = [];
    const speeds: Array<{ r: number; a: number }> = [];
    fpc.orbit(false, true);
    for (let i = 0; i < hold + frames; i++) {
      if (i === hold) fpc.orbit(false, false); // 松手
      fpc.update(1 / 60, CUE);
      const d = fpc.cameraDebug();
      angles.push(d.trackAngle);
      speeds.push({ r: d.orbitSpeed, a: d.angularSpeed });
    }
    return { fpc, angles, speeds, hold };
  }

  it('逐帧轨迹与原版 `ni.update` + `Ke(15,.001)` 的解析复算**逐位相同**', () => {
    const { angles, speeds } = fpcOrbitTrace(90, 120);
    const model = originalOrbitTrace(90, 120);
    for (let i = 0; i < model.length; i++) {
      expect(angles[i]).toBe(model[i].angle);
      expect(speeds[i].r).toBe(model[i].r);
      expect(speeds[i].a).toBe(model[i].a);
    }
  });

  it('`orbitSpeed` 会在 eps=0.001 内直接吸附到目标（原版 `Ke.update` 的第一条分支）', () => {
    const { angles, speeds } = fpcOrbitTrace(90, 120);
    const model = originalOrbitTrace(90, 120);
    // 冲刺阶段：第 10 帧 |0.0018 − crt| 才落进 0.001 里，于是直接吸附到 0.0018
    const snapAt = model.findIndex((m) => m.r === FPC_TUNING.orbitSpeed);
    expect(snapAt).toBe(9); // 0 基下标 ⇒ 第 10 帧
    expect(speeds[snapAt].r).toBe(FPC_TUNING.orbitSpeed);
    for (let i = 0; i < snapAt; i++) expect(speeds[i].r).toBeLessThan(FPC_TUNING.orbitSpeed);
    expect(angles.length).toBe(210);
  });

  it('松手后 30 帧内彻底停住，且总回摆 ≈ 4.86°（= 原版解析值）', () => {
    const { fpc, angles, speeds, hold } = fpcOrbitTrace(90, 120);
    const deg = (r: number): number => (r * 180) / Math.PI;
    const atRelease = angles[hold - 1];
    const extra = Math.abs(deg(angles[angles.length - 1] - atRelease));
    const model = originalOrbitTrace(90, 120);
    const modelExtra = Math.abs(deg(model[model.length - 1].angle - model[hold - 1].angle));
    expect(extra).toBeCloseTo(modelExtra, 10);
    expect(extra).toBeGreaterThan(4.5);
    expect(extra).toBeLessThan(5.2);
    // 30 帧内归零（改前是 69 帧）
    const stop = angles.findIndex(
      (a, i) => i > hold && a === angles[i - 1] && a === angles[angles.length - 1],
    );
    expect(stop - hold).toBeGreaterThan(0);
    expect(stop - hold).toBeLessThanOrEqual(30);
    expect(fpc.cameraDebug().angularSpeed).toBe(0);
    expect(fpc.cameraDebug().orbitSpeed).toBe(0);
    expect(speeds[speeds.length - 1]).toEqual({ r: 0, a: 0 });
  });

  it('松手后不再有任何「永不停的浮点尾巴」（改前会一直漂到第 69 帧）', () => {
    const { angles, hold } = fpcOrbitTrace(90, 120);
    const tail = angles.slice(hold + 30);
    for (let i = 1; i < tail.length; i++) expect(tail[i]).toBe(tail[0]);
  });
});

// ---------------------------------------------------------------------------

/**
 * 2026-11 第五轮：**瞄准态侧向转头弹簧**（主人报「俯身瞄准时拖动转视角一顿一顿、
 * 没有站立时的阻尼感」）。
 *
 * 原版（`1.pretty.js` @3724 / @3747 / @3750）：
 * ```js
 * this._locLookAtOffset = [new Ze(.4, .25, .5, .001), new Ze(.4, .25, .5, .001)];
 * this._lookAtSpd = new j(t => { e[0].gain = t.gain, e[1].gain = t.gain })
 *   .reset({ gain: .01 }, { gain: .25 }, q.Power1.easeIn, .5).end();
 * moveSideLookAt(t, e) { e[0].to(e[0].tgt + .5 * t), e[1].to(e[1].tgt + .5 * e) }
 * resetSideLookAt(t) { t ? (e[0].reset(0), e[1].reset(-this._locOrigX), this._lookAtSpd.end())
 *                        : (e[0].to(0), e[1].to(-this._locOrigX),
 *                           this._lookAtSpd.play((1 - |e[0].crt| / clampMax) ** 2 * .5)) }
 * ```
 * 即：拖动只写 `Ze.tgt`，每帧走一步 `Ze.update()` 让 `crt` 追——**屏幕视角更新率 =
 * 帧率**，与站立注视点同一套「丝滑」机制。本工程改前在 `moveLook` 里直接写当前值
 * （一事件一阶跃 ⇒ 顿挫 + 无阻尼）。
 */
describe('瞄准态侧向转头弹簧（Ze(.4,.25,.5,.001) + `_lookAtSpd` 补间）', () => {
  const DX = 200;
  /** 拖动 dx 像素后 `.tgt` 的增量：`.5 * (.0025 * dx)`（原版 `moveSideLookAt` 的 .5 增益） */
  const TGT = FPC_TUNING.sideLookGain * (FPC_TUNING.lookSensitivity * DX); // 0.25

  function freshAim(immediate = true): FirstPersonController {
    const fpc = new FirstPersonController(TABLE_CENTER);
    fpc.update(0, CUE);
    fpc.setLocalState(FpcState.AIM, immediate, CUE);
    return fpc;
  }

  it('拖动**只写目标**：事件到达那一帧 `crt` 一个 bit 都不动', () => {
    const fpc = freshAim();
    expect(fpc.cameraDebug().sideLook).toBe(0);
    fpc.moveLook(DX, 0);
    expect(fpc.cameraDebug().sideLookTgt).toBeCloseTo(TGT, 12);
    expect(fpc.cameraDebug().sideLook).toBe(0); // ← 改前这里会直接跳到 0.25
    expect(fpc.cameraDebug().sideLookIdle).toBe(0); // 解除停机态
  });

  it('下一帧（1/60）`crt` 走 `Ze` 第一步：v = damping·(1−bias)·e₀·gain = 0.01875', () => {
    const fpc = freshAim();
    fpc.moveLook(DX, 0);
    fpc.update(1 / 60, CUE);
    // 稳态 gain = 0.25（补间已 end）；第一步 v = .5·.6·(0.25·0.25) = 0.01875
    const e0 = TGT;
    const v1 = FPC_TUNING.sideZeDamping * (1 - FPC_TUNING.sideZeBias) * e0 * FPC_TUNING.sideZeGain;
    expect(fpc.cameraDebug().sideLook).toBeCloseTo(v1, 12);
    expect(v1).toBeCloseTo(0.01875, 12);
    // 速度状态确实存下来了（第二帧不再是第一步公式）
    fpc.update(1 / 60, CUE);
    expect(fpc.cameraDebug().sideLook).not.toBeCloseTo(2 * v1, 12);
  });

  it('连续帧收敛、`|e| < 1e-3` 吸附停机（「能停下来」且尾部一个 bit 不动）', () => {
    const fpc = freshAim();
    fpc.moveLook(DX, 0);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE);
    expect(fpc.cameraDebug().sideLookIdle).toBe(1);
    expect(fpc.cameraDebug().sideLook).toBeCloseTo(fpc.cameraDebug().sideLookTgt, 12);
    const frozen = fpc.cameraDebug().sideLook;
    for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE);
    expect(fpc.cameraDebug().sideLook).toBe(frozen);
  });

  it('`R` 复位走缓动分支：只写目标 + 按「离中心越远 gain 越低」回放 `_lookAtSpd`', () => {
    const fpc = freshAim();
    fpc.moveLook(DX, 0);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE); // 收敛到 0.25
    fpc.resetLook();
    const dbg = fpc.cameraDebug();
    expect(dbg.sideLookTgt).toBe(0);
    expect(dbg.sideLook).toBeCloseTo(TGT, 12); // crt 还在原地，由弹簧爬回去
    // play((1 − |crt|/clampMax)² · 0.5)：crt=0.25 ⇒ u ≈ 0.8863 ⇒ t ≈ 0.3927
    const u = 1 - TGT / FPC_TUNING.sideLookClamp;
    expect(dbg.sideGainT).toBeCloseTo(u * u * FPC_TUNING.sideGainSeconds, 12);
    // 回中过程单调且最终吸附到 0
    let prev = dbg.sideLook;
    for (let i = 0; i < 60; i++) {
      fpc.update(1 / 60, CUE);
      const now = fpc.cameraDebug().sideLook;
      expect(now).toBeLessThanOrEqual(prev + 1e-12);
      prev = now;
    }
    expect(fpc.cameraDebug().sideLookIdle).toBe(1);
    expect(fpc.cameraDebug().sideLook).toBe(0);
  });

  it('`gotoState1(true)`（immediate 进瞄准）：瞬移 crt=tgt + `end()` 补间', () => {
    const fpc = freshAim();
    fpc.moveLook(DX, 0);
    for (let i = 0; i < 10; i++) fpc.update(1 / 60, CUE); // 停在半路
    expect(fpc.cameraDebug().sideLook).toBeGreaterThan(0);
    fpc.setLocalState(FpcState.STAND, true, CUE);
    fpc.setLocalState(FpcState.AIM, true, CUE);
    const dbg = fpc.cameraDebug();
    expect(dbg.sideLook).toBe(0);
    expect(dbg.sideLookTgt).toBe(0);
    expect(dbg.lookDist).toBeCloseTo(PERSON_CONTROLLER.innerTrackRadius, 12);
    expect(dbg.sideGainT).toBe(FPC_TUNING.sideGainSeconds); // end()
    expect(dbg.sideLookIdle).toBe(1);
  });

  it('帧率无关：同样 0.5 s 墙钟时间，30/60/144 Hz 的 `crt` 一致（gain 恒定时分数幂精确）', () => {
    const run = (hz: number): number => {
      const f = freshAim();
      f.moveLook(DX, 0);
      for (let i = 0; i < Math.round(0.5 * hz); i++) f.update(1 / hz, CUE);
      return f.cameraDebug().sideLook;
    };
    const a = run(30);
    const b = run(60);
    const c = run(144);
    expect(b).toBeCloseTo(a, 9);
    expect(c).toBeCloseTo(b, 9);
  });
});

// ---------------------------------------------------------------------------

/**
 * 2026-11 第十三轮：**「球杆跑到屏幕左半侧」= 相机朝向与球杆 yaw 分叉**。
 *
 * 主人原话：「持续转动视角时俯身/起身，球杆跑到屏幕左半侧；如果此时起身，
 * 视角会要求和球杆对齐，我认为这就是为什么视角会微微转动。」
 *
 * ## 根因（`tools/_cue_lat_probe.py` 逐帧实测，原版本地镜像 vs 本工程）
 *
 * 相机的**真实朝向**是 `lookAtRotation(pose.eye, pose.lookAt)`，不是 `aimBasis()` 的 yaw；
 * 球杆的 yaw 恒为 `aimYaw`。两者只有在「眼 / 注视点 / 球杆锚点」共线时才一致。
 * 改前 `aimYaw` 在按下 W 时算一次就冻住，而站位一直在动（过渡期被 A/D 与切轨推动）
 * ⇒ 眼离开射线 ⇒ 实测错位角：俯身 **+12.9°**、起身 **−42°**（并随时间继续恶化），
 * 球杆轴在 0.15 m 深度处的屏幕 x 从 **+147 px（右）** 翻到 **−662 px（左）**。
 *
 * 原版镜像同一操作全程错位 **0.00°**、屏幕 x 恒为正（右）：因为它的 `_angleH` 是
 * **每帧**由 `setCtlPoint(bodyPosition)` 重算的，相机头与球杆用的是同一个 `_angleH`
 * （见 `fpc.ts` 的 `stanceAzimuth()` / `syncTransitionStance()`）。
 *
 * ⚠️ **只钉「错位角」是不够的**：第一版实现把过渡期的瞄准角钉在站位上，
 * 错位角全绿、`lat` 也全对，但**俯身期按住 D 完全转不动**（原版 21.8°/s）。
 * 所以本 describe 里另有一条专门钉「俯身期必须还在转」。
 */
describe('问题：过渡期「相机朝向 == 球杆 yaw」（球杆不许跑到屏幕左半侧）', () => {
  /** 相机朝向（水平）与 `aimYaw` 的带符号夹角（弧度） */
  function yawErr(fpc: FirstPersonController): number {
    const e = fpc.pose.eye;
    const l = fpc.pose.lookAt;
    const camYaw = Math.atan2(l.z - e.z, l.x - e.x);
    const d = fpc.currentAimYaw - camYaw;
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  it('俯身全程（持续按住 D 绕桌）：错位角 ≤ 0.5°，且不随时间增长', () => {
    const fpc = makeFpc();
    fpc.orbit(false, true);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE); // 先绕起来
    fpc.setLocalState(FpcState.AIM, false, CUE);
    let worst = 0;
    for (let i = 0; i < 100; i++) {
      fpc.update(1 / 60, CUE);
      // 前 30 帧注视点弹簧还在从台心飞向母球（原版同款），那段的偏差属正常过渡
      if (i > 30) worst = Math.max(worst, Math.abs(yawErr(fpc)));
    }
    expect(worst).toBeLessThan((0.5 * Math.PI) / 180);
  });

  it('起身全程（持续按住 D 绕桌）：错位角 ≤ 0.5°（改前会一路涨到 40° 以上）', () => {
    const fpc = makeFpc();
    fpc.orbit(false, true);
    for (let i = 0; i < 60; i++) fpc.update(1 / 60, CUE);
    fpc.setLocalState(FpcState.AIM, false, CUE);
    for (let i = 0; i < 120; i++) fpc.update(1 / 60, CUE); // 俯身稳下来
    fpc.setLocalState(FpcState.STAND, false, CUE);
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      fpc.update(1 / 60, CUE);
      worst = Math.max(worst, Math.abs(yawErr(fpc)));
    }
    expect(worst).toBeLessThan((0.5 * Math.PI) / 180);
  });

  it('来回 W→S 时错位角始终有界（站位一直在转，不许累积）', () => {
    const fpc = makeFpc();
    fpc.orbit(false, true);
    let worst = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
      fpc.setLocalState(FpcState.AIM, false, CUE);
      for (let i = 0; i < 80; i++) {
        fpc.update(1 / 60, CUE);
        if (i > 30) worst = Math.max(worst, Math.abs(yawErr(fpc)));
      }
      fpc.setLocalState(FpcState.STAND, false, CUE);
      for (let i = 0; i < 80; i++) {
        fpc.update(1 / 60, CUE);
        worst = Math.max(worst, Math.abs(yawErr(fpc)));
      }
    }
    expect(worst).toBeLessThan((0.5 * Math.PI) / 180);
  });

  it('俯身期绕桌**必须还在转**（改前「只做 ii」时这里会锁死成 0°/s）', () => {
    /*
     * 原版 `ni.update` 的分岔是 `0 === state ? ii(...) : si(...)`：
     * - 俯身期（AIM）走 `si` ⇒ 站位 = 射线(母球 → 瞄准轨点) ∩ 站立椭圆 ⇒ **站位跟着瞄准转**；
     * - 起身期（STAND）走 `ii` ⇒ 瞄准跟着站位转。
     *
     * 若把俯身期也写成「瞄准跟着站位」，指向会钉在**冻结**的 `trackAngle` 上
     * ⇒ 这 1.2 s 里 A/D 完全失效。实测（`tools/_xa_lean_rotate.py`，原版镜像）：
     * 俯身期按住 D 的球杆 yaw 角速度 **+21.8°/s**、相机 +23.2°/s（同步）；
     * 而「只做 ii」的版本是 **0.0°/s**（`lat/yawErr` 却照样全绿 —— 所以必须单独钉这一条）。
     */
    const fpc = makeFpc();
    fpc.orbit(false, true);
    for (let i = 0; i < 30; i++) fpc.update(1 / 60, CUE); // 站着先把轨道角速度建起来
    const yaw0 = fpc.currentAimYaw;
    fpc.setLocalState(FpcState.AIM, false, CUE); // ← 俯身补间开始（72 帧 ≈ 1.2 s）
    const FRAMES = 80; // 72 帧补间 + 余量，保证跑完
    let worst = 0;
    for (let i = 0; i < FRAMES; i++) {
      fpc.update(1 / 60, CUE);
      // 前 30 帧注视点弹簧还在从台心飞向母球（原版同款，实测原版这段约 +1.5°），
      // 那段的偏差属正常过渡 —— 与本 describe 其它三条护栏同口径。
      if (i > 30) worst = Math.max(worst, Math.abs(yawErr(fpc)));
    }
    expect(fpc.aimTransition).toBeCloseTo(1, 9);
    const turned = Math.abs(
      Math.atan2(Math.sin(fpc.currentAimYaw - yaw0), Math.cos(fpc.currentAimYaw - yaw0)),
    );
    const rateDegPerSec = (turned * 180) / Math.PI / (FRAMES / 60);
    expect(rateDegPerSec).toBeGreaterThan(10); // 原版 21.8°/s；锁死时是 0
    // 而且转的同时必须始终对齐（这才是 `si` 比「钉住」高明的地方）
    expect(worst).toBeLessThan((0.5 * Math.PI) / 180);
  });
});
