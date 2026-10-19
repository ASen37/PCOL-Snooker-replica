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
  BIDIRECTIONAL_OPS,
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
  it('每个 opcode 的方向登记数正确（`BIDIRECTIONAL_OPS` 里的是**显式双向**）', () => {
    for (const op of ALL_OPS) {
      const memberships =
        Number(CLIENT_TO_SERVER_OPS.includes(op)) + Number(SERVER_TO_CLIENT_OPS.includes(op));
      const expected = BIDIRECTIONAL_OPS.includes(op) ? 2 : 1;
      expect(memberships, `${op} 的方向登记数应为 ${expected}`).toBe(expected);
    }
  });

  it('双向表里的 opcode 必须真的在两个方向表里（防止写成死登记）', () => {
    for (const op of BIDIRECTIONAL_OPS) {
      expect(CLIENT_TO_SERVER_OPS).toContain(op);
      expect(SERVER_TO_CLIENT_OPS).toContain(op);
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

  it('本期实现的 12 个 opcode 都已登记，预留 7 个', () => {
    const implemented = ALL_OPS.filter((op) => !isReservedOp(op));
    // 协议版本 3 起多了 `AIM_STATE`（T2 对手球杆同步）
    expect(implemented).toHaveLength(12);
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

/**
 * `PLACE_BALL` 的载荷形状（T7 起由服务端校验，客户端只发意图）。
 *
 * 这里钉的是**形状而不是判定**：判定在 `@pcol/sim-core` 的 `validatePlacement()`。
 * 两条约束值得单独测：
 * 1. `PLACE_BALL` 是**客户端 → 服务端**（方向表已经管住，这里再钉一次意图）；
 * 2. `y` 是**可选**且服务端忽略——只有 x/z 参与校验（把 y 当权威就等于允许把球放到台面以下）。
 */
describe('PLACE_BALL 载荷', () => {
  it('只带 x/z 也是合法载荷，往返不丢字段', () => {
    const raw = encode(Op.PLACE_BALL, { x: -1.15, z: 0.05 });
    const env = decode(raw);
    expect(env?.op).toBe(Op.PLACE_BALL);
    expect(env?.data).toEqual({ x: -1.15, z: 0.05 });
  });

  it('带 y 也照样编码（兼容字段），但方向仍然是客户端 → 服务端', () => {
    const env = decode(encode(Op.PLACE_BALL, { x: 0, z: 0, y: 0.90625 }));
    expect(env?.data).toEqual({ x: 0, z: 0, y: 0.90625 });
    expect(isClientToServerOp(Op.PLACE_BALL)).toBe(true);
    expect(isServerToClientOp(Op.PLACE_BALL)).toBe(false);
    expect(isReservedOp(Op.PLACE_BALL)).toBe(false);
  });

  it('信封不校验载荷内容（NaN 之类由服务端业务层挡）', () => {
    // `JSON.stringify(NaN)` = null：协议层只保证「能解析出信封」，语义校验在服务端
    const env = decode(encode(Op.PLACE_BALL, { x: NaN, z: 0 }));
    expect(env?.op).toBe(Op.PLACE_BALL);
    expect((env?.data as { x: unknown }).x).toBeNull();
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
