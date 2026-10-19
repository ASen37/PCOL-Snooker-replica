/**
 * T2「双方看得见对方的球杆」—— 协议层护栏（版本 3）。
 *
 * 盯三件事：
 * 1. `AIM_STATE` 是**双向**消息（客户端上报 / 服务端转发），两侧方向表里都要有；
 * 2. 载荷能原样 JSON round-trip（对手据此摆杆，抖一点就能看出来）；
 * 3. 版本升到 3，且 `JOIN`/`WELCOME` 会带上版本号（旧客户端握手被拒）。
 */
import { describe, expect, it } from 'vitest';
import {
  CLIENT_TO_SERVER_OPS,
  Op,
  PROTOCOL_VERSION,
  SERVER_TO_CLIENT_OPS,
  type AimStatePayload,
} from '../src/messages.js';
import { decode, encode } from '../src/codec.js';

const STATE: AimStatePayload = {
  playerIndex: 1,
  active: true,
  aimYaw: -3.109177,
  aimPitch: 0.035024,
  spinSide: 0.5,
  spinTop: -0.25,
  power: 0.63,
  cue: { x: 1.747591, z: 0.665172 },
};

describe('AIM_STATE 协议（T2）', () => {
  it('🟢 双向：两个方向表里都有它', () => {
    expect(CLIENT_TO_SERVER_OPS).toContain(Op.AIM_STATE);
    expect(SERVER_TO_CLIENT_OPS).toContain(Op.AIM_STATE);
  });

  it('🟢 载荷 JSON round-trip 逐位一致（对手摆杆要靠它）', () => {
    const raw = encode(Op.AIM_STATE, STATE);
    const env = decode(raw);
    expect(env).not.toBeNull();
    expect(env!.op).toBe(Op.AIM_STATE);
    expect(env!.data).toEqual(STATE);
  });

  it('🟢 版本 3：JOIN / WELCOME 都带版本号（旧客户端握手会被拒）', () => {
    expect(PROTOCOL_VERSION).toBe(3);
    expect(JSON.parse(encode(Op.JOIN, { name: 'a' })).v).toBe(3);
    expect(JSON.parse(encode(Op.WELCOME, { seat: 0 })).v).toBe(3);
  });

  it('🟡 `AIM_STATE` 不夹带版本号（只有握手消息带）', () => {
    expect(JSON.parse(encode(Op.AIM_STATE, STATE)).v).toBeUndefined();
  });
});
