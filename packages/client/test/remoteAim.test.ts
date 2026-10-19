/**
 * T2「对手球杆」的**纯逻辑**护栏（`view/remoteAim.ts`）。
 *
 * 这些数字决定"对手的杆看起来顺不顺"，而且全是能在 Node 里钉住的纯函数：
 * 平滑系数、最短弧、超时/热座/自己座位 的显隐判定。
 */
import { describe, expect, it } from 'vitest';
import {
  REMOTE_AIM_TAU,
  REMOTE_AIM_TIMEOUT_MS,
  shouldShowRemoteAim,
  smoothingAlpha,
  smoothAngle,
  smoothScalar,
  stepRemoteAim,
  type RemoteAimPose,
} from '../src/view/remoteAim.js';

const pose: RemoteAimPose = {
  aimYaw: 0,
  aimPitch: 0,
  power: 0.5,
  spinSide: 0,
  spinTop: 0,
  cueX: 0,
  cueZ: 0,
};

describe('平滑', () => {
  it('alpha：dt/τ，夹到 0..1', () => {
    expect(smoothingAlpha(0)).toBe(0);
    expect(smoothingAlpha(REMOTE_AIM_TAU / 2)).toBeCloseTo(0.5, 9);
    expect(smoothingAlpha(REMOTE_AIM_TAU * 3)).toBe(1); // 不许过冲
    expect(smoothingAlpha(-1)).toBe(0);
  });

  it('线性量按 alpha 逼近', () => {
    expect(smoothScalar(0, 1, 0.25)).toBeCloseTo(0.25, 12);
    expect(smoothScalar(0, 1, 1)).toBe(1);
  });

  it('🔴 角度走最短弧：+179° → −179° 时**不会**甩一整圈', () => {
    const a = (179 * Math.PI) / 180;
    const b = (-179 * Math.PI) / 180;
    const mid = smoothAngle(a, b, 0.5);
    // 中点应落在 ±180° 附近（≈180.0°），而不是 0°
    const deg = (Math.abs(mid) * 180) / Math.PI;
    expect(deg).toBeGreaterThan(179);
  });

  it('stepRemoteAim 一次推进后所有量都更靠近目标', () => {
    const target: RemoteAimPose = {
      aimYaw: 0.4,
      aimPitch: 0.2,
      power: 0.9,
      spinSide: 0.5,
      spinTop: -0.5,
      cueX: 0.1,
      cueZ: -0.2,
    };
    const next = stepRemoteAim(pose, target, 0.5);
    expect(next.aimYaw).toBeCloseTo(0.2, 9);
    expect(next.power).toBeCloseTo(0.7, 9);
    expect(next.cueX).toBeCloseTo(0.05, 9);
    expect(next.cueZ).toBeCloseTo(-0.1, 9);
  });
});

describe('显隐判定', () => {
  const ok = {
    active: true,
    receivedAtMs: 1000,
    nowMs: 1200,
    hotseat: false,
    fromSeat: 0,
    mySeat: 1,
  };

  it('🟢 对手俯身 + 新鲜 + 联机 + 不是我 ⇒ 显示', () => {
    expect(shouldShowRemoteAim(ok)).toBe(true);
  });

  it('🔴 对手站着 ⇒ 不显示（站着举杆会挡视线）', () => {
    expect(shouldShowRemoteAim({ ...ok, active: false })).toBe(false);
  });

  it('🔴 超时 ⇒ 不显示（对手掉线时杆不许僵在那儿）', () => {
    expect(shouldShowRemoteAim({ ...ok, nowMs: 1000 + REMOTE_AIM_TIMEOUT_MS + 1 })).toBe(false);
  });

  it('🔴 单机热座 ⇒ 不显示（两人共视，画第二根杆只会穿帮）', () => {
    expect(shouldShowRemoteAim({ ...ok, hotseat: true })).toBe(false);
  });

  it('🔴 自己发的姿态 ⇒ 不显示（防御：服务端本就不会回发）', () => {
    expect(shouldShowRemoteAim({ ...ok, fromSeat: 1 })).toBe(false);
  });
});
