import { describe, expect, it } from 'vitest';
import {
  CLIENT_TO_SERVER_OPS,
  decode,
  encode,
  isClientToServerOp,
  isReservedOp,
  isServerToClientOp,
  isVersionCompatible,
  Op,
  PROTOCOL_VERSION,
  RESERVED_OPS,
  SERVER_TO_CLIENT_OPS,
  type OpValue,
} from '../src/index.js';

/**
 * 协议层的护栏测试。
 *
 * 这一段的价值不在「编解码能用」（那太容易了），而在**登记完整性**：
 * 新增一个 opcode 却忘了放进方向表，服务端就会在运行时把一条合法消息当成
 * 协议误用拒掉——这类 bug 在局域网现场才会被发现，且极难查。
 */

const ALL_OPS = Object.values(Op);

describe('opcode 登记完整性', () => {
  it('每个 opcode 恰好属于一个方向', () => {
    for (const op of ALL_OPS) {
      const memberships =
        Number(CLIENT_TO_SERVER_OPS.includes(op)) + Number(SERVER_TO_CLIENT_OPS.includes(op));
      expect(memberships, `${op} 应恰好登记在一个方向表里`).toBe(1);
    }
  });

  it('方向判定与方向表一致', () => {
    for (const op of ALL_OPS) {
      expect(isClientToServerOp(op)).toBe(CLIENT_TO_SERVER_OPS.includes(op));
      expect(isServerToClientOp(op)).toBe(SERVER_TO_CLIENT_OPS.includes(op));
    }
  });

  it('预留 opcode 也必须在方向表里（否则将来接上时是死码）', () => {
    for (const op of RESERVED_OPS) {
      expect(isReservedOp(op)).toBe(true);
      expect(isClientToServerOp(op) || isServerToClientOp(op)).toBe(true);
    }
  });

  it('PONG 是服务端 → 客户端（PING 的回显）', () => {
    expect(isServerToClientOp(Op.PONG)).toBe(true);
    expect(isClientToServerOp(Op.PONG)).toBe(false);
  });

  it('本期实现的 11 个 opcode 都已登记，预留 7 个', () => {
    const implemented = ALL_OPS.filter((op) => !isReservedOp(op));
    expect(implemented).toHaveLength(11);
    expect(RESERVED_OPS).toHaveLength(7);
  });
});

describe('encode / decode', () => {
  it('往返保留 op 与载荷', () => {
    const raw = encode(Op.PONG, { t: 42, serverT: 99 });
    const env = decode(raw);
    expect(env).toEqual({ op: Op.PONG, data: { t: 42, serverT: 99 } });
  });

  it('JOIN / WELCOME 自动带版本号，其它消息不带', () => {
    expect(decode(encode(Op.JOIN, {}))?.v).toBe(PROTOCOL_VERSION);
    expect(decode(encode(Op.WELCOME, {}))?.v).toBe(PROTOCOL_VERSION);
    expect(decode(encode(Op.PING, {}))?.v).toBeUndefined();
  });

  it('带 id 时保留 id', () => {
    expect(decode(encode(Op.PING, { t: 1 }, 7))?.id).toBe(7);
  });

  it.each([
    ['非 JSON', 'not-json {{{'],
    ['JSON 但不是对象', '"PING"'],
    ['null', 'null'],
    ['缺 op', '{"data":{}}'],
    ['op 不是字符串', '{"op":1}'],
    ['op 未登记', '{"op":"NOT_A_REAL_OP"}'],
  ])('拒绝非法输入：%s', (_label, raw) => {
    expect(decode(raw)).toBeNull();
  });
});

describe('版本协商', () => {
  it('只接受完全相等的版本（docs/10 §7.1：不匹配直接拒绝）', () => {
    expect(isVersionCompatible(PROTOCOL_VERSION)).toBe(true);
    expect(isVersionCompatible(PROTOCOL_VERSION + 1)).toBe(false);
    expect(isVersionCompatible('1')).toBe(false);
    expect(isVersionCompatible(undefined)).toBe(false);
  });
});

describe('OpValue 类型', () => {
  it('Op 表里没有重复值', () => {
    const values: OpValue[] = ALL_OPS;
    expect(new Set(values).size).toBe(values.length);
  });
});
