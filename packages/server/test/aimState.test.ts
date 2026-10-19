/**
 * T2「双方看得见对方的球杆」—— **服务端转发**的验收（真 ws）。
 *
 * 盯四件事：
 * 1. **只转发给对手**：A 发的姿态 B 收得到、A **自己收不到**（否则自己屏幕上会多一根假杆）；
 * 2. **`playerIndex` 由服务端填**：客户端硬塞一个座位号也会被覆盖（防冒充）；
 * 3. **不合法载荷静默丢弃**：这是 15 Hz 的持续流，回 `ERROR` 会把链路刷爆；
 * 4. **服务端硬节流**：客户端一秒发一堆，对手收到的必须显著更少（防自写客户端刷屏）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  decode,
  encode,
  Op,
  PROTOCOL_VERSION,
  sanitizeAimState,
  type AimStatePayload,
  type Envelope,
  type WelcomePayload,
} from '@pcol/protocol';
import { startServer, type RunningServer } from '../src/main.js';

interface WireClient {
  socket: WebSocket;
  inbox: Envelope[];
  listeners: Set<(env: Envelope) => void>;
}

const clients: WireClient[] = [];
let server: RunningServer | undefined;

afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.close();
  await server?.close();
  server = undefined;
});

function rawToText(raw: Buffer | ArrayBuffer | Buffer[]): string {
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

function openClient(port: number): Promise<WireClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const client: WireClient = { socket, inbox: [], listeners: new Set() };
    socket.on('message', (raw) => {
      const env = decode(rawToText(raw));
      if (!env) return;
      client.inbox.push(env);
      for (const listener of [...client.listeners]) listener(env);
    });
    socket.on('error', () => {
      /* 服务端主动断开时会收到 error，忽略 */
    });
    socket.once('open', () => {
      clients.push(client);
      resolve(client);
    });
    socket.once('error', reject);
  });
}

function waitFor(
  client: WireClient,
  match: (env: Envelope) => boolean,
  timeoutMs = 4000,
): Promise<Envelope> {
  const hit = client.inbox.find(match);
  if (hit) {
    client.inbox.splice(client.inbox.indexOf(hit), 1);
    return Promise.resolve(hit);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('等待消息超时'));
    }, timeoutMs);
    const listener = (env: Envelope): void => {
      if (!match(env)) return;
      cleanup();
      const at = client.inbox.indexOf(env);
      if (at >= 0) client.inbox.splice(at, 1);
      resolve(env);
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      client.listeners.delete(listener);
    };
    client.listeners.add(listener);
  });
}

const isOp = (op: string) => (env: Envelope) => env.op === op;

function send(client: WireClient, op: string, data?: unknown): void {
  client.socket.send(encode(op as never, data));
}

async function join(client: WireClient, roomId: string, name: string): Promise<WelcomePayload> {
  send(client, Op.JOIN, {
    roomId,
    displayName: name,
    stickName: 'stickAlpha',
    protocolVersion: PROTOCOL_VERSION,
  });
  const welcome = (await waitFor(client, isOp(Op.WELCOME))) as Envelope<WelcomePayload>;
  await waitFor(client, isOp(Op.GAME_STATE));
  return welcome.data as WelcomePayload;
}

/** 一条合法姿态（贴库那种位形，数值本身不重要） */
function aimState(over: Partial<AimStatePayload> = {}): Record<string, unknown> {
  return {
    active: true,
    aimYaw: -3.109177,
    aimPitch: 0.035,
    spinSide: 0.5,
    spinTop: -0.25,
    power: 0.63,
    cue: { x: 1.747591, z: 0.665172 },
    ...over,
  };
}

/** 等一小会儿，断言"没有收到某类消息" */
function settle(ms = 250): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('AIM_STATE 转发（真服务端 + 真 ws）', () => {
  it('🟢 A 发姿态 ⇒ **只有 B** 收到，且 playerIndex 是服务端填的座位号', async () => {
    server = await startServer({ port: 0, heartbeatMs: 5000 });
    const port = server.port;
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'aim-ws', 'ALICE');
    await join(bob, 'aim-ws', 'BOB');

    // 客户端**故意**塞一个假座位号（1），服务端必须覆盖成真实座位 0
    send(alice, Op.AIM_STATE, aimState({ playerIndex: 1 }));

    const got = (await waitFor(bob, isOp(Op.AIM_STATE))) as Envelope<AimStatePayload>;
    expect(got.data?.playerIndex).toBe(0);
    expect(got.data?.active).toBe(true);
    expect(got.data?.cue).toEqual({ x: 1.747591, z: 0.665172 });
    expect(got.data?.power).toBeCloseTo(0.63, 6);

    // A 自己不该收到回声（否则屏幕上会多一根"自己的对手杆"）
    await settle();
    expect(alice.inbox.some(isOp(Op.AIM_STATE))).toBe(false);
  });

  it('🔴 不合法载荷（没有母球位置）⇒ 静默丢弃，对手什么都收不到', async () => {
    server = await startServer({ port: 0, heartbeatMs: 5000 });
    const port = server.port;
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'aim-bad', 'ALICE');
    await join(bob, 'aim-bad', 'BOB');

    send(alice, Op.AIM_STATE, { active: true, aimYaw: 0, aimPitch: 0, power: 0.5 });
    await settle();
    expect(bob.inbox.some(isOp(Op.AIM_STATE))).toBe(false);
    // 也不该回 ERROR（持续流不能把链路刷爆）
    expect(bob.inbox.some(isOp(Op.ERROR))).toBe(false);
    expect(alice.inbox.some(isOp(Op.ERROR))).toBe(false);
  });

  it('🔴 服务端硬节流：连发 12 条，对手收到的必须显著少于 12', async () => {
    server = await startServer({ port: 0, heartbeatMs: 5000 });
    const port = server.port;
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'aim-flood', 'ALICE');
    await join(bob, 'aim-flood', 'BOB');

    // 同 tick 连发（间隔 < 40 ms 的硬节流窗口）
    for (let i = 0; i < 12; i++) send(alice, Op.AIM_STATE, aimState({ power: i / 12 }));
    await settle(400);

    const got = bob.inbox.filter(isOp(Op.AIM_STATE)).length;
    expect(got).toBeGreaterThan(0); // 至少放行一条
    expect(got).toBeLessThan(12); // 但绝不是全部
  });

  it('🟡 入座前发的姿态不会炸（静默丢弃）', async () => {
    server = await startServer({ port: 0, heartbeatMs: 5000 });
    const port = server.port;
    const early = await openClient(port);
    send(early, Op.AIM_STATE, aimState());
    await settle(200);
    expect(early.socket.readyState).toBe(WebSocket.OPEN); // 连接还在
  });
});

describe('sanitizeAimState（纯函数）', () => {
  it('夹取越界值、缺省塞与力度', () => {
    const s = sanitizeAimState({
      active: 'yes', // 非 true ⇒ false
      aimYaw: 0.5,
      aimPitch: 9, // 夹到 π/2
      spinSide: 5, // 夹到 1
      spinTop: -8, // 夹到 −1
      cue: { x: 0.1, z: 0.2 },
    });
    expect(s).not.toBeNull();
    expect(s!.active).toBe(false);
    expect(s!.aimPitch).toBeCloseTo(Math.PI / 2, 9);
    expect(s!.spinSide).toBe(1);
    expect(s!.spinTop).toBe(-1);
    expect(s!.power).toBe(0); // 缺省
  });

  it('剥掉客户端自带的 playerIndex', () => {
    const s = sanitizeAimState(aimState({ playerIndex: 1 }));
    expect(s).not.toBeNull();
    expect(s!.playerIndex).toBeUndefined();
  });

  it('NaN / 缺 cue / 非对象 ⇒ null', () => {
    expect(sanitizeAimState(null)).toBeNull();
    expect(sanitizeAimState('x')).toBeNull();
    expect(sanitizeAimState({ aimYaw: 0, aimPitch: 0 })).toBeNull();
    expect(
      sanitizeAimState({ aimYaw: Number.NaN, aimPitch: 0, cue: { x: 0, z: 0 } }),
    ).toBeNull();
  });
});
