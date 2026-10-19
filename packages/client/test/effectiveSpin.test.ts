/**
 * P0 护栏：**塞位图显示的是「物理真正打到的点」**，不是玩家的原始拖动值。
 *
 * 2026-11 主人报：贴库时拖低杆，塞位图显示低杆，但实际打不出低杆（因为杆被库边抬起）。
 * 物理的冲量由 `kissPoint` 决定（`sim-core/shot.ts`），所以显示必须跟 `kissPoint` 走。
 */
import { describe, expect, it } from 'vitest';
import { CUSHION_NOSE_SEGMENTS, CUSHION_Y, getParams, stickKiss } from '@pcol/sim-core';
import { FirstPersonController, type CueBallState } from '../src/view/fpc.js';
import { makeCushionsFromSegments, solveStickConstraint } from '../src/view/stickStroke.js';

const R = getParams().ball.radius;
const TIP_R = 0.005;
const BUTT_R = 0.015;
const MAX = Math.min(0.6 * R, 0.99 * (R - 0.5 * (TIP_R + BUTT_R)));
const CUE_Y = 0.88 + R;
const cushions = makeCushionsFromSegments(CUSHION_NOSE_SEGMENTS, CUSHION_Y);

/** 造一个只有球心状态的 FPC（`update(0, …)` 只为刷新球半径） */
function makeFpc(): FirstPersonController {
  const fpc = new FirstPersonController();
  const cue: CueBallState = { x: 0, y: CUE_Y, z: 0, radius: R };
  fpc.update(0, cue);
  return fpc;
}

/** 给定位形与拖动量，返回「物理真正打到的塞位」 */
function effective(
  cueX: number,
  cueZ: number,
  aimYaw: number,
  side: number,
  vertical: number,
): { side: number; vertical: number } {
  const r = solveStickConstraint({
    cue: { x: cueX, y: CUE_Y, z: cueZ },
    aimYaw,
    elevation: 0,
    spin: { z: -side * MAX, y: +vertical * MAX },
    ballRadius: R,
    tipRadius: TIP_R,
    buttRadius: BUTT_R,
    cushions,
  });
  const kiss = stickKiss({ x: cueX, y: CUE_Y, z: cueZ }, r.tip, r.support, R, TIP_R);
  const fpc = makeFpc();
  fpc.setAimYaw(aimYaw);
  return fpc.effectiveSpinFromKiss(kiss, { x: cueX, y: CUE_Y, z: cueZ });
}

describe('effectiveSpinFromKiss：塞位图显示物理真实打点（P0）', () => {
  it('🟢 台面中央（自由位形）：与拖动值同号，量值约 90%（杆微抬吃掉一点）', () => {
    const low = effective(-0.5, 0.3, 0, 0, -1);
    expect(low.vertical).toBeLessThan(0); // 低杆仍是低杆
    expect(low.vertical).toBeLessThan(-0.8);
    expect(Math.abs(low.side)).toBeLessThan(1e-9);

    const high = effective(-0.5, 0.3, 0, 0, +1);
    expect(high.vertical).toBeGreaterThan(0.8);
  });

  it('🔴 左右符号：自由位形下拖右塞（+1）必须显示为正、拖左塞（−1）必须显示为负（4 个瞄准角）', () => {
    /*
     * 2026-11 主人报「左右塞显示反了」：轴第一次取成了数学右手系 `(−sin, cos)`，
     * 而 Babylon 是左手系（瞄准 +X 时画面右是 −Z）⇒ 圆点正好镜像。
     * 这条用例把四个瞄准角都钉住，防止再翻。
     */
    for (const aimYaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const right = effective(-0.5, 0.3, aimYaw, +1, 0);
      const left = effective(-0.5, 0.3, aimYaw, -1, 0);
      expect(
        right.side,
        `aimYaw=${((aimYaw * 180) / Math.PI).toFixed(0)}° 右塞应为正`,
      ).toBeGreaterThan(0.8);
      expect(left.side, `aimYaw=${((aimYaw * 180) / Math.PI).toFixed(0)}° 左塞应为负`).toBeLessThan(
        -0.8,
      );
    }
  });

  it('🔴 贴右库（杆被抬起）：拖低杆打不到低杆 —— 显示值必须与拖动值明显不同', () => {
    const noseX = 1.797 - R - 0.002;
    const eff = effective(noseX, 0.3, Math.PI, 0, -1);
    // 关键断言：塞位图会用这个值 ⇒ 它**不等于**拖动值（这正是主人看到"图上是低杆"的原因）
    expect(Math.abs(eff.vertical - -1)).toBeGreaterThan(0.5);
  });

  it('🔴 贴右库拖左塞：左右**符号**保持正确（左仍是负），量值可被几何轻微改变', () => {
    const noseX = 1.797 - R - 0.002;
    const left = effective(noseX, 0.3, Math.PI, -1, 0);
    expect(left.side).toBeLessThan(0);
    const right = effective(noseX, 0.3, Math.PI, +1, 0);
    expect(right.side).toBeGreaterThan(0);
  });

  it('归一化后不会超出 −1..1（HUD 圆点不会跑出圆盘）', () => {
    const noseX = 1.797 - R - 0.002;
    for (const side of [-1, -0.5, 0, 0.5, 1]) {
      for (const vertical of [-1, -0.5, 0, 0.5, 1]) {
        const eff = effective(noseX, 0.3, Math.PI, side, vertical);
        expect(eff.side).toBeGreaterThanOrEqual(-1);
        expect(eff.side).toBeLessThanOrEqual(1);
        expect(eff.vertical).toBeGreaterThanOrEqual(-1);
        expect(eff.vertical).toBeLessThanOrEqual(1);
      }
    }
  });
});
