import { describe, expect, it } from 'vitest';
import {
  BINARY_PREFIX_BYTES,
  decode,
  decodeBinaryMessage,
  encode,
  encodeBinaryMessage,
  Op,
  type ShotResultPayload,
} from '../src/index.js';

/**
 * 「JSON 前缀 + 二进制尾巴」这一帧的编解码测试。
 *
 * 它只在**关键帧**这一条路上用（`SHOT_RESULT`，一杆 143–234 KiB），
 * 但它是**协议边界**：服务端发、客户端收，格式错了要能被明确拒绝，
 * 而不是 silently 解析出半个关键帧、然后在画面上表现为「球瞬移」。
 */

const FRAME = (tail?: Uint8Array): Uint8Array => encodeBinaryMessage(encode(Op.SHOT_RESULT, { shotSeq: 3 }), tail);

describe('encodeBinaryMessage / decodeBinaryMessage', () => {
  it('往返保留 JSON 与尾巴', () => {
    const tail = new Uint8Array([1, 2, 3, 0, 255]);
    const frame = FRAME(tail);

    const back = decodeBinaryMessage(frame);
    expect(back).not.toBeNull();
    expect(back!.tail).toEqual(tail);

    const env = decode(back!.json);
    expect(env?.op).toBe(Op.SHOT_RESULT);
    expect(env?.data).toEqual({ shotSeq: 3 });
  });

  it('没有尾巴时 tail 为 null（而不是空数组）', () => {
    const back = decodeBinaryMessage(FRAME());
    expect(back).not.toBeNull();
    expect(back!.tail).toBeNull();
  });

  it('中文载荷也能正确往返（犯规文案是中文）', () => {
    const json = encode(Op.SHOT_RESULT, { shotSeq: 1, judge: { score: -4, foulCode: 8, foulText: '母球落袋；未碰到目标球' } });
    const back = decodeBinaryMessage(encodeBinaryMessage(json));
    expect(back).not.toBeNull();
    expect(decode(back!.json)?.data).toEqual({
      shotSeq: 1,
      judge: { score: -4, foulCode: 8, foulText: '母球落袋；未碰到目标球' },
    });
  });

  it('emoji（代理对）不会被拆坏', () => {
    const json = encode(Op.ROOM_STATE, { roomId: '测试🎱' });
    const back = decodeBinaryMessage(encodeBinaryMessage(json));
    expect(decode(back!.json)?.data).toEqual({ roomId: '测试🎱' });
  });

  it('前 4 字节是小端的 JSON 长度', () => {
    const json = '{"op":"PING"}';
    const frame = encodeBinaryMessage(json, new Uint8Array([7]));
    const view = new DataView(frame.buffer);
    expect(view.getUint32(0, true)).toBe(json.length);
    // 前缀之后紧接着就是 JSON 本身
    const text = new TextDecoder().decode(
      frame.subarray(BINARY_PREFIX_BYTES, BINARY_PREFIX_BYTES + json.length),
    );
    expect(text).toBe(json);
    expect(frame[frame.byteLength - 1]).toBe(7);
  });

  it('接受 ArrayBuffer（浏览器 ws 在 binaryType=arraybuffer 下给的就是它）', () => {
    const tail = new Uint8Array([9, 9]);
    const frame = FRAME(tail);
    const back = decodeBinaryMessage(frame.buffer.slice(0));
    expect(back!.tail).toEqual(tail);
  });

  it.each([
    ['空帧', new Uint8Array(0)],
    ['不足前缀', new Uint8Array([1, 2])],
  ])('拒绝非法输入：%s', (_label, bytes) => {
    expect(decodeBinaryMessage(bytes)).toBeNull();
  });

  it('声明长度超过实际字节数就拒绝（截断帧不能当半条关键帧用）', () => {
    const frame = FRAME(new Uint8Array([1, 2, 3]));
    const view = new DataView(frame.buffer);
    view.setUint32(0, frame.byteLength, true); // 谎报长度
    expect(decodeBinaryMessage(frame)).toBeNull();
  });
});

describe('ShotResultPayload 的形状', () => {
  it('trace 是可选的（只在二进制尾巴里出现）', () => {
    const payload: ShotResultPayload = {
      shotSeq: 1,
      seed: 1,
      traceLength: 0,
      judge: { score: 0, foulCode: 0 },
      playerIndex: 0,
    };
    const json = encode(Op.SHOT_RESULT, payload);
    expect(JSON.parse(json).data.trace).toBeUndefined();
    expect(decode(json)?.data).toEqual(payload);
  });
});
