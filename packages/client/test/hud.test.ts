/**
 * 塞位图的两条护栏（`view/hud.ts`）：
 * 1. `spinDotOffset()`：归一化塞位 → `.spin-dot` 的 px（四象限 + 满塞位置）；
 * 2. `latchSpin()`：**锁存** —— 只有玩家拖动塞时才按当时几何重算显示值，
 *    瞄准/走位变化不许让圆点漂（2026-11 主人两次反馈的折中）。
 */
import { describe, expect, it } from 'vitest';
import { FPC_TUNING } from '../src/view/fpc.js';
import { latchSpin, SPIN_PAD_RADIUS, spinDotOffset } from '../src/view/hud.js';

describe('latchSpin：塞位图锁存', () => {
  it('第一次：用实测值锁存', () => {
    const s = latchSpin(null, 0.5, -0.25, { side: 0.48, vertical: -0.2 });
    expect(s).toEqual({ rawSide: 0.5, rawVertical: -0.25, side: 0.48, vertical: -0.2 });
  });

  it('🔴 原始值不变 ⇒ 沿用旧值（同一个对象），即使这一帧实测值变了（圆点不许漂）', () => {
    const first = latchSpin(null, 0.5, -0.25, { side: 0.48, vertical: -0.2 });
    const next = latchSpin(first, 0.5, -0.25, { side: -0.9, vertical: 0.9 });
    expect(next).toBe(first);
  });

  it('原始值变了 ⇒ 重新锁存（拖塞 / 清塞 / 复位都走这里）', () => {
    const first = latchSpin(null, 0.5, -0.25, { side: 0.48, vertical: -0.2 });
    const moved = latchSpin(first, 0.6, -0.25, { side: 0.58, vertical: -0.2 });
    expect(moved.side).toBeCloseTo(0.58, 12);
    const cleared = latchSpin(moved, 0, 0, { side: 0, vertical: 0 });
    expect(cleared).toEqual({ rawSide: 0, rawVertical: 0, side: 0, vertical: 0 });
  });

  it('没有杆（站立态，实测为 null）⇒ 用原始值', () => {
    const s = latchSpin(null, -0.3, 0.4, null);
    expect(s.side).toBeCloseTo(-0.3, 12);
    expect(s.vertical).toBeCloseTo(0.4, 12);
  });
});

describe('spinDotOffset：圆点映射（四象限 + 满塞）', () => {
  const R = SPIN_PAD_RADIUS;
  const FULL = R * FPC_TUNING.spinMaxOffsetFactor; // 满塞 = 圆盘半径的 0.6

  it('不加塞 ⇒ 正好在圆心', () => {
    const o = spinDotOffset({ x: 0, y: 0 });
    expect(o.left).toBeCloseTo(R, 12);
    expect(o.top).toBeCloseTo(R, 12);
  });

  it('四象限方向：左塞往左、高杆往上（画面 y 向下）', () => {
    const right = spinDotOffset({ x: 1, y: 0 });
    expect(right.left).toBeGreaterThan(R);
    expect(right.top).toBeCloseTo(R, 12);

    const up = spinDotOffset({ x: 0, y: 1 });
    expect(up.top).toBeLessThan(R); // 高杆 = 画面上方
    expect(up.left).toBeCloseTo(R, 12);

    const left = spinDotOffset({ x: -1, y: 0 });
    expect(left.left).toBeLessThan(R);

    const low = spinDotOffset({ x: 0, y: -1 });
    expect(low.top).toBeGreaterThan(R);
  });

  it('满塞量值 = spinMaxOffsetFactor × 圆盘半径', () => {
    const o = spinDotOffset({ x: 1, y: 0 });
    expect(o.left - R).toBeCloseTo(FULL, 12);
  });
});
