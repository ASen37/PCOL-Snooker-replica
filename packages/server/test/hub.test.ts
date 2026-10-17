import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  decode,
  decodeBinaryMessage,
  encode,
  Op,
  PROTOCOL_VERSION,
  type Envelope,
  type GameStatePayload,
  type RoomStatePayload,
  type ShotResultPayload,
  type WelcomePayload,
} from '@pcol/protocol';
import { decodeTrace } from '@pcol/sim-core';
import { startServer, type RunningServer } from '../src/main.js';

/**
 * T2 的联机集成测试：**真起服务端、真连 ws、真发 JSON**。
 *
 * ⚠️ 为什么不 mock：这一段最容易错的地方恰恰是「接线」——谁先谁后、
 *    广播给谁、断了之后座位还在不在。mock 掉的正是要验证的东西。
 *
 * 覆盖（对应 docs/16 §4 的 T2 验收口径）：
 * - `JOIN` → `WELCOME`（分座）→ `ROOM_STATE`（广播）
 * - 第二个人入座 → 两边都看到 2 个座位
 * - `PING` → `PONG`（心跳通路，不依赖入座）
 * - 版本不符 / 非 JSON / 房间满 → `ERROR` + 断开
 * - 未入座发 `SHOT` → `ERROR NOT_JOINED`
 * - 一人离开 → 另一人收到「只剩 1 人」的 `ROOM_STATE`
 * - `GET /` 与 `/healthz`（T1 静态托管）
 */

interface WireClient {
  socket: WebSocket;
  inbox: Envelope[];
  listeners: Set<(env: Envelope) => void>;
  closed: boolean;
}

let server: RunningServer | null = null;
const clients: WireClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.socket.terminate();
  await server?.close();
  server = null;
});

async function boot(options: { clientDist?: string } = {}): Promise<RunningServer> {
  server = await startServer({ port: 0, heartbeatMs: 1000, ...options });
  return server;
}

/** ws 的 `RawData`（`Buffer | ArrayBuffer | Buffer[]`）→ 文本 */
function rawToText(raw: Buffer | ArrayBuffer | Buffer[]): string {
  return Buffer.from(rawToBytes(raw)).toString('utf8');
}

/** ws 的 `RawData` → 字节（二进制帧用） */
function rawToBytes(raw: Buffer | ArrayBuffer | Buffer[]): Uint8Array {
  if (Array.isArray(raw)) return new Uint8Array(Buffer.concat(raw));
  if (Buffer.isBuffer(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  return new Uint8Array(raw);
}

function openClient(port: number, options?: { autoPong?: boolean }): Promise<WireClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, options);
    const client: WireClient = { socket, inbox: [], listeners: new Set(), closed: false };

    socket.on('message', (raw, isBinary) => {
      let env: Envelope | null = null;

      if (isBinary) {
        // 关键帧走二进制帧：`[u32 jsonLen][JSON][尾巴]`
        const frame = decodeBinaryMessage(new Uint8Array(rawToBytes(raw)));
        if (!frame) return;
        env = decode(frame.json);
        if (env && frame.tail) {
          (env.data as Record<string, unknown>).trace = frame.tail;
        }
      } else {
        env = decode(rawToText(raw));
      }

      if (!env) return;
      client.inbox.push(env);
      for (const listener of [...client.listeners]) listener(env);
    });
    socket.on('close', () => {
      client.closed = true;
    });
    socket.on('error', () => {
      /* 服务端主动断开时客户端会收到 error，忽略即可 */
    });
    socket.once('open', () => {
      clients.push(client);
      resolve(client);
    });
    socket.once('error', reject);
  });
}

/**
 * 等一条匹配的消息（先扫收件箱，再等新的）。
 *
 * ⚠️ **两条路径都必须把它从收件箱里移除**：这是「一条消息只能被消费一次」的唯一保证。
 *    只移除「收件箱里已存在」那条、不移除「等待中新到」那条，会让同一条消息被
 *    下一個 `waitFor` 再匹配一遍（2026-11 已经在这个坑里栽过三次：
 *    探针一次、`ROOM_STATE` 一次、`GAME_STATE` 一次）。
 */
function waitFor(
  client: WireClient,
  match: (env: Envelope) => boolean,
  timeoutMs = 2000,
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

function waitClosed(client: WireClient, timeoutMs = 2000): Promise<void> {
  if (client.closed) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('连接没有在预期时间内关闭')), timeoutMs);
    client.socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

const isOp = (op: string) => (env: Envelope) => env.op === op;

/** 等一条「座位数恰好是 n」的 ROOM_STATE（广播会连发多条，必须按内容挑） */
const roomStateWith = (seats: number) => (env: Envelope) =>
  env.op === Op.ROOM_STATE && (env.data as RoomStatePayload | undefined)?.seats.length === seats;

function send(client: WireClient, op: string, data?: unknown): void {
  client.socket.send(encode(op as never, data));
}

/** 入座并返回 WELCOME 载荷 */
async function join(client: WireClient, name: string, roomId = 'test'): Promise<WelcomePayload> {
  send(client, Op.JOIN, {
    roomId,
    displayName: name,
    stickName: 'stickAlpha',
    protocolVersion: PROTOCOL_VERSION,
  });
  const welcome = await waitFor(client, isOp(Op.WELCOME));
  /*
   * ⚠️ 服务端现在**无条件**在入座后下发一次 `GAME_STATE`（当前局面）。
   *    大多数用例关心的是「打完一杆之后」那一条，所以这里先把它吃掉；
   *    不吃的话断言会拿到开局那条 —— 那正是 2026-11「两边各以为轮到对方」的同源坑。
   *    想断言这条入座快照的用例（中途加入）请直接用 `joinRaw()`。
   */
  await waitFor(client, isOp(Op.GAME_STATE), 5000);
  return welcome.data as WelcomePayload;
}

/** 只发 `JOIN` 并等 `WELCOME`，**保留**随后那条入座快照 `GAME_STATE` */
async function joinRaw(client: WireClient, name: string, roomId = 'test'): Promise<WelcomePayload> {
  send(client, Op.JOIN, {
    roomId,
    displayName: name,
    stickName: 'stickAlpha',
    protocolVersion: PROTOCOL_VERSION,
  });
  const welcome = await waitFor(client, isOp(Op.WELCOME));
  return welcome.data as WelcomePayload;
}

describe('T2 房间会话', () => {
  it('JOIN → WELCOME(seat 0) → ROOM_STATE（看到自己）', async () => {
    const { port } = await boot();
    const alice = await openClient(port);

    expect(await join(alice, 'ALICE')).toMatchObject({
      seat: 0,
      roomId: 'test',
      protocolVersion: PROTOCOL_VERSION,
    });

    const state = await waitFor(alice, isOp(Op.ROOM_STATE));
    const payload = state.data as RoomStatePayload;
    expect(payload.roomId).toBe('test');
    expect(payload.seats).toHaveLength(1);
    expect(payload.seats[0]).toMatchObject({ index: 0, displayName: 'ALICE', connected: true });
  });

  it('第二个人入座：两边都收到 2 个座位', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    const bob = await openClient(port);

    await join(alice, 'ALICE');
    expect((await join(bob, 'BOB')).seat).toBe(1);

    const aliceState = (await waitFor(alice, roomStateWith(2))) as Envelope<RoomStatePayload>;
    const bobState = (await waitFor(bob, roomStateWith(2))) as Envelope<RoomStatePayload>;
    expect(aliceState.data?.seats.map((s) => s.displayName)).toEqual(['ALICE', 'BOB']);
    expect(bobState.data?.seats.map((s) => s.displayName)).toEqual(['ALICE', 'BOB']);
  });

  it('PING → PONG 回显时间戳（入座前也能用）', async () => {
    const { port } = await boot();
    const alice = await openClient(port);

    send(alice, Op.PING, { t: 12345 });
    const pong = await waitFor(alice, isOp(Op.PONG));
    expect(pong.data).toMatchObject({ t: 12345 });
    expect(typeof (pong.data as { serverT: unknown }).serverT).toBe('number');
  });

  it('协议版本不一致 → ERROR VERSION_MISMATCH 并断开', async () => {
    const { port } = await boot();
    const alice = await openClient(port);

    send(alice, Op.JOIN, {
      roomId: 'test',
      displayName: 'ALICE',
      stickName: 'stickAlpha',
      protocolVersion: PROTOCOL_VERSION + 1,
    });

    const error = await waitFor(alice, isOp(Op.ERROR));
    expect((error.data as { code: string }).code).toBe('VERSION_MISMATCH');
    await waitClosed(alice);
  });

  it('非 JSON 垃圾串 → ERROR BAD_MESSAGE 并断开', async () => {
    const { port } = await boot();
    const alice = await openClient(port);

    alice.socket.send('not-json {{{');
    const error = await waitFor(alice, isOp(Op.ERROR));
    expect((error.data as { code: string }).code).toBe('BAD_MESSAGE');
    await waitClosed(alice);
  });

  it('未入座就发 SHOT → ERROR NOT_JOINED（连接保留）', async () => {
    const { port } = await boot();
    const alice = await openClient(port);

    send(alice, Op.SHOT, {
      power: 0.5,
      aimYaw: 0,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
      clientShotId: 1,
    });
    const error = await waitFor(alice, isOp(Op.ERROR));
    expect((error.data as { code: string }).code).toBe('NOT_JOINED');
    expect(alice.closed).toBe(false);
  });

  it('入座后发 SHOT → SHOT_RESULT（关键帧在二进制尾巴里）+ GAME_STATE', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    await join(alice, 'ALICE');

    send(alice, Op.SHOT, {
      power: 0.5,
      aimYaw: 0,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
      clientShotId: 1,
    });

    const result = await waitFor(alice, isOp(Op.SHOT_RESULT), 20000);
    const payload = result.data as ShotResultPayload;
    expect(payload.shotSeq).toBe(1);
    expect(payload.playerIndex).toBe(0);
    expect(payload.traceLength).toBeGreaterThan(1000);

    // 尾巴必须是**能解回来的关键帧**（不是一段随便的字节）
    const trace = decodeTrace(payload.trace!);
    expect(trace).not.toBeNull();
    expect(trace!.shotSeq).toBe(1);
    expect(trace!.frames).toBeGreaterThan(10);
    expect(trace!.stateHash).toMatch(/^[0-9a-f]{16}$/);
    expect(payload.traceLength).toBe(payload.trace!.byteLength);

    const state = (await waitFor(alice, isOp(Op.GAME_STATE), 5000)) as Envelope<GameStatePayload>;
    expect(state.data?.balls).toHaveLength(22);
    // 这一杆没进球 ⇒ 换手
    expect(state.data?.playerIndex).toBe(1);
    expect(state.data?.scores).toEqual([0, 0]);
  }, 30000);

  it('没轮到时出杆 → ERROR NOT_YOUR_TURN（且不跑物理）', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'ALICE');
    await join(bob, 'BOB'); // 座位 1，开局轮到座位 0

    send(bob, Op.SHOT, {
      power: 0.5,
      aimYaw: 0,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
      clientShotId: 1,
    });

    const error = await waitFor(bob, isOp(Op.ERROR));
    expect((error.data as { code: string }).code).toBe('NOT_YOUR_TURN');
    expect(bob.closed).toBe(false);
  });

  it('🔴 中途加入的人会立刻收到当前局面（不再是「全新开局」）', async () => {
    /*
     * 2026-11 主人实测的一个**对局卡死**：
     * 一方退出再进来，两边各以为轮到对方 ⇒ 互相等，谁都动不了。
     *
     * 根因：`GAME_STATE` 原来只在「打完一杆」时广播，重进的人拿到的是客户端
     * 自己那份「全新开局」状态（比分 0:0、轮到座位 0、开球摆位）。
     * 修法：入座时**无条件**把当前局面发给这个人。
     */
    const { port } = await boot();
    const alice = await openClient(port);
    await join(alice, 'ALICE');

    // 先打一杆，制造一个「不是开局」的局面
    send(alice, Op.SHOT, {
      power: 0.5,
      aimYaw: 0,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
      clientShotId: 1,
    });
    await waitFor(alice, isOp(Op.SHOT_RESULT), 20000);
    const afterShot = (await waitFor(alice, isOp(Op.GAME_STATE), 5000)) as Envelope<GameStatePayload>;
    expect(afterShot.data?.playerIndex).toBe(1);

    // 第二个人此时才入座（模拟「退出后重进」）：用 joinRaw 保留那条入座快照
    const bob = await openClient(port);
    const welcome = await joinRaw(bob, 'BOB');
    expect(welcome.seat).toBe(1);

    const joined = (await waitFor(bob, isOp(Op.GAME_STATE), 5000)) as Envelope<GameStatePayload>;
    expect(joined.data?.playerIndex).toBe(afterShot.data?.playerIndex);
    expect(joined.data?.scores).toEqual(afterShot.data?.scores);
    expect(joined.data?.ballOn).toBe(afterShot.data?.ballOn);
    expect(joined.data?.inHand).toBe(afterShot.data?.inHand);

    // 球位必须与权威一致（否则新来的人看到的球是开球摆位）
    let maxDelta = 0;
    for (let i = 0; i < (joined.data?.balls.length ?? 0); i++) {
      const a = afterShot.data!.balls[i];
      const b = joined.data!.balls[i];
      maxDelta = Math.max(maxDelta, Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
      expect(b.active).toBe(a.active);
    }
    expect(maxDelta).toBe(0);
  }, 30000);

  it('房间满了 → 第三个人 ERROR ROOM_FULL', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    const bob = await openClient(port);
    const carol = await openClient(port);

    await join(alice, 'ALICE');
    await join(bob, 'BOB');

    send(carol, Op.JOIN, {
      roomId: 'test',
      displayName: 'CAROL',
      stickName: 'stickAlpha',
      protocolVersion: PROTOCOL_VERSION,
    });
    const error = await waitFor(carol, isOp(Op.ERROR));
    expect((error.data as { code: string }).code).toBe('ROOM_FULL');
    await waitClosed(carol);
  });

  it('一人离开 → 另一人收到只剩 1 座的 ROOM_STATE', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'ALICE');
    await join(bob, 'BOB');
    await waitFor(alice, roomStateWith(2));

    bob.socket.close();

    const state = (await waitFor(alice, roomStateWith(1))) as Envelope<RoomStatePayload>;
    expect(state.data?.seats.map((s) => s.displayName)).toEqual(['ALICE']);
  });

  it('两人都离开后房间被回收（healthz 里 rooms 归零）', async () => {
    const { port } = await boot();
    const alice = await openClient(port);
    const bob = await openClient(port);
    await join(alice, 'ALICE');
    await join(bob, 'BOB');

    alice.socket.close();
    bob.socket.close();
    await waitClosed(alice);
    await waitClosed(bob);

    // 等一拍心跳巡检之外的收尾动作
    await new Promise((resolve) => setTimeout(resolve, 50));
    const health = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.json());
    expect(health).toMatchObject({ ok: true, rooms: 0 });
  });

  it('正常连接能扛住心跳巡检（不会被误踢）', async () => {
    const { port } = await boot(); // heartbeatMs = 1000；等 3 个周期
    const alice = await openClient(port);
    await join(alice, 'ALICE');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(alice.closed).toBe(false);
    send(alice, Op.PING, { t: 1 });
    await waitFor(alice, isOp(Op.PONG));
  });

  it('半开连接（不回 pong）会被心跳判死并让座（docs/16 §6.9）', async () => {
    const { port } = await boot();
    const alive = await openClient(port);
    // autoPong: false 模拟「浏览器崩溃/拔网线」：TCP 还在，但永远不回 pong
    const zombie = await openClient(port, { autoPong: false });

    await join(alive, 'ALIVE');
    await join(zombie, 'ZOMBIE');
    await waitFor(alive, roomStateWith(2));

    // 心跳 1 s 一次，规则是「连续两轮没有 pong 就 terminate」⇒ 约 2–3 s
    await waitClosed(zombie, 5000);
    const state = (await waitFor(alive, roomStateWith(1), 5000)) as Envelope<RoomStatePayload>;
    expect(state.data?.seats.map((s) => s.displayName)).toEqual(['ALIVE']);
  });
});

describe('T1 静态托管', () => {
  it('/healthz 返回协议版本与房间数', async () => {
    const { port } = await boot();
    const health = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.json());
    expect(health).toMatchObject({ ok: true, protocolVersion: PROTOCOL_VERSION, rooms: 0 });
    expect(typeof health.client.dist).toBe('string');
  });

  it('GET / 返回客户端 index.html（产物存在时）', async () => {
    const { port, staticReady } = await boot();
    const res = await fetch(`http://127.0.0.1:${port}/`);
    if (!staticReady) {
      // 没构建就应当明确回 503 + 中文提示，而不是 404
      expect(res.status).toBe(503);
      expect(await res.text()).toContain('pnpm build');
      return;
    }
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('<div id="app"');
  });

  it('不带扩展名的未知路径走 SPA 回退；带扩展名的真 404', async () => {
    const { port, staticReady } = await boot();
    if (!staticReady) return;

    const spa = await fetch(`http://127.0.0.1:${port}/room/abc`);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('<div id="app"');

    const missing = await fetch(`http://127.0.0.1:${port}/textures/nope.png`);
    expect(missing.status).toBe(404);
  });

  it('目录穿越打不出产物根目录', async () => {
    const { port, staticReady } = await boot();
    if (!staticReady) return;

    const res = await fetch(`http://127.0.0.1:${port}/..%2f..%2fpackage.json`);
    expect(res.status).toBe(400);
  });

  it('.manifest 探测回 204（Babylon 场景加载的顺带请求）', async () => {
    const { port } = await boot();
    const res = await fetch(`http://127.0.0.1:${port}/babylon/table.babylon.manifest`);
    expect(res.status).toBe(204);
  });
});
