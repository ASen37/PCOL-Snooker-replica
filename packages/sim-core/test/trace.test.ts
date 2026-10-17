import { describe, expect, it } from 'vitest';
import {
  BALLS_PER_FRAME,
  computeStateHash,
  createTrace,
  decodeTrace,
  encodeTrace,
  FRAME_COMPONENTS_PER_BALL,
  readBallFrame,
  traceByteLength,
  TraceEventType,
  TraceRecorder,
  writeBallFrame,
  type TraceBallLike,
} from '../src/trace.js';

/**
 * 关键帧 Trace 的测试（T3）。
 *
 * 这里钉死三件事：
 * 1. **录制器**逐帧写得对（含「球不在台面」的 NaN 哨兵）；
 * 2. **stateHash** 确定性 + 灵敏度（换个球位必须换哈希，否则哨兵等于没有）；
 * 3. **二进制往返**逐位一致 + 非法输入一律拒绝（它要过网络，是协议边界）。
 */

/** 造 22 个「在台面上」的假球 */
function makeBalls(frame = 0): TraceBallLike[] {
  const balls: TraceBallLike[] = [];
  for (let i = 0; i < BALLS_PER_FRAME; i++) {
    const seed = i + 1 + frame;
    balls.push({
      number: i === 0 ? 0 : Math.min(i, 15),
      active: true,
      position: { x: seed * 0.1, y: 0.88 + 0.02625, z: -seed * 0.05 },
      orientation: { x: 0.01 * seed, y: 0.02 * seed, z: 0.03 * seed },
    });
  }
  return balls;
}

function recordFrames(count: number, options: { expectedFrames?: number } = {}): TraceRecorder {
  const rec = new TraceRecorder({ shotSeq: 7, seed: 12345, ...options });
  for (let f = 0; f < count; f++) rec.recordFrame(makeBalls(f));
  return rec;
}

describe('TraceRecorder 录制', () => {
  it('逐帧写入，帧数与数据长度对得上', () => {
    const rec = recordFrames(3);
    expect(rec.frameCount).toBe(3);

    const trace = rec.finish();
    expect(trace.frames).toBe(3);
    expect(trace.shotSeq).toBe(7);
    expect(trace.seed).toBe(12345);
    expect(trace.data.length).toBe(3 * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL);
    expect(trace.events).toEqual([]);
  });

  it('写入的值按 Float32 存（不是 Float64）', () => {
    const rec = new TraceRecorder({ shotSeq: 1, seed: 1 });
    const balls = makeBalls(0);
    balls[0] = {
      number: 0,
      active: true,
      position: { x: 0.1 + 0.2, y: 1.5, z: -2.5 },
      orientation: { x: 0.5, y: 0.25, z: -0.125 },
    };
    rec.recordFrame(balls);

    const trace = rec.finish();
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    readBallFrame(trace, 0, 0, out);
    expect(out[0]).toBe(Math.fround(0.1 + 0.2));
    expect(out[1]).toBe(1.5);
    expect(out[2]).toBe(-2.5);
    expect(out[5]).toBe(-0.125);
  });

  it('不在台面上的球写成 NaN 哨兵（播放器据此隐藏）', () => {
    const rec = new TraceRecorder({ shotSeq: 1, seed: 1 });
    const balls = makeBalls(0);
    balls[5] = { ...balls[5], active: false };
    rec.recordFrame(balls);

    const trace = rec.finish();
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    readBallFrame(trace, 0, 5, out);
    for (let i = 0; i < FRAME_COMPONENTS_PER_BALL; i++) expect(Number.isNaN(out[i])).toBe(true);
    readBallFrame(trace, 0, 4, out);
    expect(Number.isNaN(out[0])).toBe(false);
  });

  it('球数不足时补空位（不会越界，也不会错位）', () => {
    const rec = new TraceRecorder({ shotSeq: 1, seed: 1 });
    rec.recordFrame(makeBalls(0).slice(0, 3));
    const trace = rec.finish();
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    readBallFrame(trace, 0, 0, out);
    expect(Number.isNaN(out[0])).toBe(false);
    readBallFrame(trace, 0, 10, out);
    expect(Number.isNaN(out[0])).toBe(true);
  });

  it('超出预估帧数会自动扩容', () => {
    const rec = recordFrames(40, { expectedFrames: 16 });
    expect(rec.frameCount).toBe(40);
    const trace = rec.finish();
    expect(trace.frames).toBe(40);
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    readBallFrame(trace, 39, 21, out);
    expect(Number.isNaN(out[0])).toBe(false);
  });

  it('帧数上限：到顶后不再写帧并置 isFull（防「永不静止」吃满内存）', () => {
    const rec = recordFrames(5, { expectedFrames: 4 });
    // recordFrames 只造了 expectedFrames=4 的容量，但上限是默认 3600 ⇒ 不触发
    expect(rec.isFull).toBe(false);

    const capped = new TraceRecorder({ shotSeq: 1, seed: 1, maxFrames: 2 });
    capped.recordFrame(makeBalls(0));
    capped.recordFrame(makeBalls(1));
    expect(capped.isFull).toBe(true);
    capped.recordFrame(makeBalls(2));
    expect(capped.frameCount).toBe(2);

    void rec;
  });

  it('事件挂在最近一帧上；没有帧时丢弃', () => {
    const rec = new TraceRecorder({ shotSeq: 1, seed: 1 });
    rec.recordEvent(TraceEventType.SLEEP_ALL, []); // 丢
    rec.recordFrame(makeBalls(0));
    rec.recordEvent(TraceEventType.FIRST_KISS, [1]);
    rec.recordFrame(makeBalls(1));
    rec.recordEvent(TraceEventType.POTTED, [1]);

    expect(rec.finish().events).toEqual([
      { frame: 0, type: TraceEventType.FIRST_KISS, ballNumbers: [1] },
      { frame: 1, type: TraceEventType.POTTED, ballNumbers: [1] },
    ]);
  });

  it('零帧也能收尾（不抛错）', () => {
    const trace = new TraceRecorder({ shotSeq: 1, seed: 1 }).finish();
    expect(trace.frames).toBe(0);
    expect(trace.data.length).toBe(0);
    expect(trace.stateHash).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('computeStateHash（一致性哨兵）', () => {
  it('同样的球位 → 同样的哈希（确定性）', () => {
    const a = recordFrames(4).finish();
    const b = recordFrames(4).finish();
    expect(a.stateHash).toBe(b.stateHash);
    expect(a.stateHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('任一球位变了 → 哈希就变（灵敏度）', () => {
    const a = recordFrames(4).finish();
    const trace = createTrace(7, 12345, 4);
    trace.data.set(a.data);
    trace.frames = 4;
    // 把最后一帧的第 3 颗球往 x 方向挪 1 mm
    const base = (3 * BALLS_PER_FRAME + 3) * FRAME_COMPONENTS_PER_BALL;
    trace.data[base] = trace.data[base] + 0.001;
    expect(computeStateHash(trace)).not.toBe(a.stateHash);
  });

  it('球的启用状态也进哈希（少一颗球必须被发现）', () => {
    const a = recordFrames(2).finish();
    const trace = createTrace(7, 12345, 2);
    trace.data.set(a.data);
    trace.frames = 2;
    const base = (1 * BALLS_PER_FRAME + 9) * FRAME_COMPONENTS_PER_BALL;
    trace.data[base] = Number.NaN;
    expect(computeStateHash(trace)).not.toBe(a.stateHash);
  });

  it('0.01 mm 以内的抖动不算变化（Float32 舍入不该误报）', () => {
    const a = recordFrames(2).finish();
    const trace = createTrace(7, 12345, 2);
    trace.data.set(a.data);
    trace.frames = 2;
    const base = (1 * BALLS_PER_FRAME + 4) * FRAME_COMPONENTS_PER_BALL;
    trace.data[base] = trace.data[base] + 1e-8; // 远小于 1e-5 的量化步长
    expect(computeStateHash(trace)).toBe(a.stateHash);
  });
});

describe('encodeTrace / decodeTrace（二进制往返）', () => {
  it('往返后帧数、序号、种子、事件、球位、哈希全部一致', () => {
    const rec = new TraceRecorder({ shotSeq: 42, seed: 999 });
    for (let f = 0; f < 5; f++) rec.recordFrame(makeBalls(f));
    rec.recordEvent(TraceEventType.FIRST_KISS, [1]);
    rec.recordEvent(TraceEventType.POTTED, [1, 0]);
    const trace = rec.finish();

    const back = decodeTrace(encodeTrace(trace));
    expect(back).not.toBeNull();
    expect(back!.shotSeq).toBe(42);
    expect(back!.seed).toBe(999);
    expect(back!.frames).toBe(5);
    expect(back!.events).toEqual(trace.events);
    expect(back!.stateHash).toBe(trace.stateHash);

    // 逐位一致：Float32Array 的元素是完全相同的数
    expect(back!.data.length).toBe(trace.data.length);
    for (let i = 0; i < trace.data.length; i++) {
      expect(back!.data[i]).toBe(trace.data[i]);
    }
  });

  it('magic 可辨认（抓包一眼看出这是关键帧）', () => {
    const bytes = encodeTrace(recordFrames(1).finish());
    expect(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])).toBe('PCT1');
  });

  it('traceByteLength 与实际字节数一致（带宽预算要对得上）', () => {
    const rec = new TraceRecorder({ shotSeq: 1, seed: 1 });
    for (let f = 0; f < 6; f++) rec.recordFrame(makeBalls(f));
    rec.recordEvent(TraceEventType.POTTED, [1, 2, 3]);
    const trace = rec.finish();
    expect(traceByteLength(trace)).toBe(encodeTrace(trace).byteLength);
  });

  it.each([
    ['空数组', new Uint8Array(0)],
    ['magic 错', new Uint8Array(64)],
    ['只有头的一半', encodeTrace(recordFrames(1).finish()).slice(0, 10)],
    ['帧数据被截断', encodeTrace(recordFrames(2).finish()).slice(0, 60)],
  ])('拒绝非法输入：%s', (_label, bytes) => {
    expect(decodeTrace(bytes)).toBeNull();
  });

  it('格式版本不认识就拒绝（将来改格式不会静默读错）', () => {
    const bytes = encodeTrace(recordFrames(1).finish());
    bytes[4] = 99; // formatVersion
    expect(decodeTrace(bytes)).toBeNull();
  });
});

describe('writeBallFrame / readBallFrame（既有接口不回归）', () => {
  it('写入后读回一致', () => {
    const trace = createTrace(1, 1, 2);
    writeBallFrame(trace, 1, 3, 1, 2, 3, 0.1, 0.2, 0.3);
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    readBallFrame(trace, 1, 3, out);
    expect([...out]).toEqual([1, 2, 3, Math.fround(0.1), Math.fround(0.2), Math.fround(0.3)]);
  });
});
