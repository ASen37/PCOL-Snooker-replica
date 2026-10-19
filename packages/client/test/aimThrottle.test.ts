/**
 * T2「对手球杆同步」—— **发送节流**的护栏（`net/aimThrottle.ts`）。
 *
 * 这条逻辑很容易写成"每帧都发"或"永远不发"，两种都能"看起来能用"，
 * 但前者浪费带宽、后者对手根本看不见杆。所以把阈值逐条钉住。
 */
import { describe, expect, it } from 'vitest';
import {
  AIM_STATE_EPSILON,
  AIM_STATE_HEARTBEAT_MS,
  AIM_STATE_MIN_INTERVAL_MS,
  angleDelta,
  shouldSendAimState,
  type AimSnapshot,
} from '../src/net/aimThrottle.js';

const base: AimSnapshot = {
  active: true,
  aimYaw: 0,
  aimPitch: 0,
  spinSide: 0,
  spinTop: 0,
  power: 0.5,
  cueX: 0,
  cueZ: 0,
};

/** 上一次发送时刻取一个很大的过去值 ⇒ 时间门不拦 */
const RECENT = 9_900;

describe('shouldSendAimState', () => {
  it('第一次一定发', () => {
    expect(shouldSendAimState(null, base, 0, 0)).toBe(true);
  });

  it('什么都没变 ⇒ 不发', () => {
    expect(shouldSendAimState(base, { ...base }, 10_000, RECENT)).toBe(false);
  });

  it('🔴 时间门：间隔不足 1/15 s ⇒ 即使变了也不发', () => {
    const moved = { ...base, aimYaw: 0.5 };
    expect(AIM_STATE_MIN_INTERVAL_MS).toBeCloseTo(66.67, 1);
    expect(shouldSendAimState(base, moved, 30, 0)).toBe(false); // 30 ms < 66.7 ms
    expect(shouldSendAimState(base, moved, 80, 0)).toBe(true); // 80 ms > 66.7 ms
  });

  it('🔴 俯身状态变化**绕过**时间门（对端据此显隐球杆，晚一帧就是"杆闪一下"）', () => {
    expect(shouldSendAimState(base, { ...base, active: false }, 5, 0)).toBe(true);
  });

  it('水平角超过 0.3° 才发', () => {
    const justUnder = { ...base, aimYaw: AIM_STATE_EPSILON.yaw * 0.9 };
    const justOver = { ...base, aimYaw: AIM_STATE_EPSILON.yaw * 1.1 };
    expect(shouldSendAimState(base, justUnder, 10_000, RECENT)).toBe(false);
    expect(shouldSendAimState(base, justOver, 10_000, RECENT)).toBe(true);
  });

  it('🔴 角度按最短弧比较：从 +179° 转到 −179° 只差 2°，不是 358°', () => {
    const a = { ...base, aimYaw: (179 * Math.PI) / 180 };
    const b = { ...base, aimYaw: (-179 * Math.PI) / 180 };
    expect(Math.abs(angleDelta(a.aimYaw, b.aimYaw))).toBeCloseTo((2 * Math.PI) / 180, 9);
    // 2° > 阈值 0.3° ⇒ 要发；关键是「只差 2°」而不是 358°（否则会被当成巨大跳变）
    expect(shouldSendAimState(a, b, 10_000, RECENT)).toBe(true);
    // 反向同理：从 −179° 到 +179° 也是 2°
    expect(Math.abs(angleDelta(b.aimYaw, a.aimYaw))).toBeCloseTo((2 * Math.PI) / 180, 9);
  });

  it('力度 / 母球位置 / 塞的变化也会触发', () => {
    expect(shouldSendAimState(base, { ...base, power: 0.52 }, 10_000, RECENT)).toBe(true);
    expect(shouldSendAimState(base, { ...base, cueX: 0.01 }, 10_000, RECENT)).toBe(true);
    expect(shouldSendAimState(base, { ...base, spinSide: 0.3 }, 10_000, RECENT)).toBe(true);
  });
  it('🔴 心跳：姿态一点没变，但超过心跳间隔 ⇒ 仍然要发（否则对手 4 s 后看不见杆）', () => {
    expect(shouldSendAimState(base, { ...base }, AIM_STATE_HEARTBEAT_MS - 1, 0)).toBe(false);
    expect(shouldSendAimState(base, { ...base }, AIM_STATE_HEARTBEAT_MS + 1, 0)).toBe(true);
  });

  it('心跳不会突破最小间隔（两者同时满足才能发得出去）', () => {
    // 距上次 30 ms：既没到心跳、也没到最小间隔 ⇒ 不发
    expect(shouldSendAimState(base, { ...base }, 30, 0)).toBe(false);
  });
});
