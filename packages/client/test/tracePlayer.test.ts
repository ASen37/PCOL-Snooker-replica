import { describe, expect, it } from 'vitest';
import { createTrace, TraceEventType, writeBallFrame, type Trace } from '@pcol/sim-core';
import { TracePlayer } from '../src/net/tracePlayer.js';

/**
 * 关键帧播放器的测试（T5）。
 *
 * 它只做两件事：**按时间推进帧**、**把区间内的事件吐出来**。
 * 但这两件事都有「差一帧」的经典坑（`> from && <= to`），所以钉死。
 */

function makeTrace(frames: number): Trace {
  const trace = createTrace(1, 1, frames);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < 22; i++) writeBallFrame(trace, f, i, f * 0.1, 0.9, 0, 0, 0, 0);
  }
  trace.events = [
    { frame: 2, type: TraceEventType.FIRST_KISS, ballNumbers: [1] },
    { frame: 5, type: TraceEventType.POTTED, ballNumbers: [1, 0] },
    { frame: 9, type: TraceEventType.SLEEP_ALL, ballNumbers: [] },
  ];
  return trace;
}

describe('TracePlayer', () => {
  it('装载后开始播放，帧号从 0 开始', () => {
    const player = new TracePlayer();
    expect(player.isPlaying).toBe(false);

    player.load(makeTrace(10));
    expect(player.isPlaying).toBe(true);
    expect(player.currentFrame).toBe(0);
    expect(player.totalFrames).toBe(10);
    expect(player.trace).not.toBeNull();
  });

  it('推进 dt 按逻辑帧率换算（1 s ≈ 60 帧）', () => {
    const player = new TracePlayer();
    player.load(makeTrace(120));

    expect(player.advance(0.5)).toBe(true);
    // 0.5 s × 59.88 帧/s ≈ 29.9 帧
    expect(player.currentFrame).toBeGreaterThanOrEqual(28);
    expect(player.currentFrame).toBeLessThanOrEqual(31);
  });

  it('插值系数在 [0,1) 之间', () => {
    const player = new TracePlayer();
    player.load(makeTrace(60));
    player.advance(0.017);
    expect(player.interpolationAlpha).toBeGreaterThanOrEqual(0);
    expect(player.interpolationAlpha).toBeLessThan(1);
  });

  it('播到最后一帧自动停（不会越界成 NaN）', () => {
    const player = new TracePlayer();
    player.load(makeTrace(5));
    expect(player.advance(10)).toBe(false);
    expect(player.isPlaying).toBe(false);
    expect(player.currentFrame).toBe(4);
    expect(player.progress).toBe(1);
  });

  it('单帧关键帧不播放（避免一帧也「播 5 秒」）', () => {
    const player = new TracePlayer();
    player.load(makeTrace(1));
    expect(player.isPlaying).toBe(false);
  });

  it('drainEvents 只吐 (from, to] 区间、并且带上 ballNumbers', () => {
    const player = new TracePlayer();
    player.load(makeTrace(10));

    // 第 0 → 2 帧：只该出现 frame=2 的 FIRST_KISS（「> from」不含 from）
    expect(player.drainEvents(0, 2)).toEqual([
      { frame: 2, type: TraceEventType.FIRST_KISS, ballNumbers: [1] },
    ]);

    // 第 2 → 5 帧：只剩 POTTED（球号信息必须保留，docs/16 §6.4）
    const potted = player.drainEvents(2, 5);
    expect(potted).toHaveLength(1);
    expect(potted[0].type).toBe(TraceEventType.POTTED);
    expect(potted[0].ballNumbers).toEqual([1, 0]);

    // 空区间
    expect(player.drainEvents(5, 5)).toEqual([]);
  });

  it('播放倍速可调', () => {
    const slow = new TracePlayer();
    const fast = new TracePlayer();
    slow.load(makeTrace(120));
    fast.load(makeTrace(120));
    fast.speed = 2;

    slow.advance(0.5);
    fast.advance(0.5);
    expect(fast.currentFrame).toBeGreaterThan(slow.currentFrame);
  });

  it('stop / reset 的语义', () => {
    const player = new TracePlayer();
    player.load(makeTrace(10));
    player.stop();
    expect(player.isPlaying).toBe(false);
    expect(player.trace).not.toBeNull(); // stop 保留数据，方便播完后再读最后一帧

    player.reset();
    expect(player.trace).toBeNull();
    expect(player.totalFrames).toBe(0);
  });

  it('没装载时 advance 直接返回 false（不抛错）', () => {
    const player = new TracePlayer();
    expect(player.advance(1)).toBe(false);
    expect(player.drainEvents(0, 10)).toEqual([]);
  });
});
