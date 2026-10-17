/**
 * 手中球摆放（`PLACE_BALL`）的**服务端权威**验收（T7）。
 *
 * ## 为什么这些用例必须真跑
 *
 * T7 之前 `PLACE_BALL` 是一条 `ERROR NOT_IMPLEMENTED`，母球由服务端**自动**放回 D 区开球点。
 * 接上之后，这条消息变成「客户端唯一能指定球位的入口」——**校验漏一条就是外挂**：
 *
 * | 漏掉哪条 | 后果 |
 * |---|---|
 * | 轮次 | 对手能在你瞄准时把母球搬到袋口 |
 * | 是不是手中球 | 任何时刻都能「瞬移母球」，等于重开一杆 |
 * | 落点合法性 | 母球可以放进袋里 / 嵌进库里 / 叠在红球堆上 |
 *
 * 所以这里按**三道校验**各来一条，再加一条「正常摆下 → 广播 GAME_STATE」的**真 ws** 用例
 * （沿用 `hub.test.ts` 的接线口径：真起服务端、真连 ws、真发 JSON）。
 *
 * ## 与「自动放回 D 区」兜底的关系
 *
 * 兜底仍在（`TableAuthority.prepareCueBallInHand`）：一杆刚结束时先把母球放到 D 区开球点，
 * 保证「没有母球的局面」不存在。玩家随后发 `PLACE_BALL` 才是**换位置**。
 * 因此本文件的起点是「房间刚建好 ⇒ 开球 ⇒ 母球已经在台上且 `requiresInHand = true`」，
 * 与真实对局完全一致（不是造出来的假状态）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  decode,
  encode,
  Op,
  PROTOCOL_VERSION,
  type Envelope,
  type GameStatePayload,
  type WelcomePayload,
} from '@pcol/protocol';
import { BALL_SET, PLAY_AREA, parseBallSet } from '@pcol/sim-core';
import { ErrorCode, ServerError } from '../src/errors.js';
import { Room } from '../src/room/Room.js';
import { startServer, type RunningServer } from '../src/main.js';

// ---------------------------------------------------------------- 纯房间级用例

/** 从 `BALL_SET` 取某号球的球位（摆放合法性用真实数据，不手抄数字） */
function spot(number: number): { x: number; z: number } {
  const b = parseBallSet(BALL_SET).find((x) => x.number === number);
  if (!b) throw new Error(`BALL_SET 里没有 ${number} 号球`);
  return { x: b.x, z: b.z };
}

/** 母球半径（与物理世界同一个活参数：用世界里的真值，避免写死） */
function cueRadius(room: Room): number {
  const cue = room.table.world.cueBall;
  if (!cue) throw new Error('物理世界里没有母球');
  return cue.radius;
}

/** 断言抛出的 `ServerError` 码（顺便把 message 带出来给后续断言文案） */
function expectCode(fn: () => unknown, code: string): string {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ServerError);
    expect((err as ServerError).code).toBe(code);
    return (err as ServerError).message;
  }
  throw new Error(`没有抛错，期望 ${code}`);
}

describe('Room.handlePlaceBall：三道校验', () => {
  it('① 轮次不对 ⇒ ERROR NOT_YOUR_TURN（对手不能替你摆）', () => {
    const room = new Room('place-turn');
    room.join('ALICE', 'stickAlpha'); // 座位 0（开局先手）
    const bob = room.join('BOB', 'stickBeta'); // 座位 1
    expect(room.table.playerIndex).toBe(0); // 开局轮到座位 0

    const message = expectCode(
      () => room.handlePlaceBall(bob!.playerId, { x: -1.15, z: 0.05 }),
      ErrorCode.NOT_YOUR_TURN,
    );
    expect(message).toContain('不能摆球');
    // 局面没被碰过：母球还在开球点
    expect(room.gameStatePayload().balls[0]?.x).toBeCloseTo(spot(0).x, 12);
    expect(room.shotSeq).toBe(0);
  });

  it('② 不是手中球 ⇒ ERROR NOT_IN_HAND（任何时刻都能摆就是外挂）', () => {
    const room = new Room('place-inhand');
    const alice = room.join('ALICE', 'stickAlpha');
    // 开局等级是 2；置 0 模拟「一杆进行中 / 已经出过杆」
    room.table.inHandLevel = 0;

    const message = expectCode(
      () => room.handlePlaceBall(alice!.playerId, { x: -1.15, z: 0.05 }),
      ErrorCode.NOT_IN_HAND,
    );
    expect(message).toContain('不在手中');
    expect(room.gameStatePayload().balls[0]?.x).toBeCloseTo(spot(0).x, 12);
  });

  it('③ 落点不合法 ⇒ ERROR PLACE_REJECTED（中文原因 = 纯逻辑给的那句话）', () => {
    const room = new Room('place-reject');
    const alice = room.join('ALICE', 'stickAlpha');
    const before = room.gameStatePayload().balls[0];
    expect(before?.active).toBe(true);

    // (0.5, 0) 在台面内、远离所有球，但不在 D 区内（开局 inHand = 2）
    const outsideD = expectCode(
      () => room.handlePlaceBall(alice!.playerId, { x: 0.5, z: 0 }),
      ErrorCode.PLACE_REJECTED,
    );
    expect(outsideD).toContain('D 区');

    // 叠在咖啡球身上（D 区正中心）⇒ 重叠
    const brown = spot(4);
    const overlap = expectCode(
      () => room.handlePlaceBall(alice!.playerId, { x: brown.x, z: brown.z }),
      ErrorCode.PLACE_REJECTED,
    );
    expect(overlap).toContain('重叠');

    // 三次都被拒 ⇒ 权威球位一动没动
    expect(room.gameStatePayload().balls[0]?.x).toBeCloseTo(before.x, 12);
    expect(room.gameStatePayload().balls[0]?.z).toBeCloseTo(before.z, 12);
  });

  it('④ 正常摆下 ⇒ 权威球位就是那个点（y 由服务端算，客户端给的不作数）', () => {
    const room = new Room('place-ok');
    const alice = room.join('ALICE', 'stickAlpha');
    const r = cueRadius(room);

    // y 故意给一个荒谬值：服务端**必须忽略**它（协议 `PlaceBallPayload.y` 只是兼容字段）
    const result = room.handlePlaceBall(alice!.playerId, { x: -1.15, z: 0.05, y: -5 });
    expect(result.playerIndex).toBe(0);
    expect(result.position.x).toBeCloseTo(-1.15, 12);
    expect(result.position.z).toBeCloseTo(0.05, 12);
    expect(result.position.y).toBeCloseTo(PLAY_AREA.position.y + r, 12);
    expect(result.note).toContain('母球');

    const cue = room.table.world.cueBall;
    expect(cue?.active).toBe(true);
    expect(cue?.position.x).toBeCloseTo(-1.15, 12);
    expect(cue?.position.y).toBeCloseTo(PLAY_AREA.position.y + r, 12);
    expect(cue?.position.z).toBeCloseTo(0.05, 12);

    // 摆球不是一杆：杆数不动
    expect(room.shotSeq).toBe(0);

    // 广播出去的那份 `GAME_STATE` 也必须已经是新球位（否则客户端会看到旧位置）
    const payload = room.gameStatePayload();
    const cueSnapshot = payload.balls[0];
    expect(cueSnapshot?.x).toBeCloseTo(-1.15, 12);
    expect(cueSnapshot?.z).toBeCloseTo(0.05, 12);
    /*
     * 摆完之后等级**从 2 降到 1**（台面任意位置）——
     * 原版 `_onRespotCueballResponse`（`1.pretty.js` @2608）的 `inHand > 1 && (inHand = 1)`。
     *
     * 这正是主人记的「按 P 还能再摆」：降档之后 `Room` 的自动进入判据（`inHand === 2`）
     * 不再成立，再摆要玩家自己按 `P`；而且第二摆的合法区域是**全台**（见下一条用例）。
     */
    expect(payload.inHand).toBe(1);
    // 规则层的布尔不变（母球仍在手中，出杆之前一直有效）
    expect(room.table.frame.requiresInHand).toBe(true);
  });

  it('⑤ 降档只影响「要不要再按 P」，**不放大可放区域**：第二摆仍须在 D 区内', () => {
    /*
     * 🔴 2026-11 主人实测：「为什么我都能放到 D 形区外面了」。
     * 原版 `projectionInSideValidRegion` 在 snooker 类里被整段重写成 `this._dArea...`
     * （`1.pretty.js` @8251），**不看 `inHand`** ⇒ 等级 1 与 2 的可放区域一样。
     * 上一版把等级 1 当成「整张台面」，正是主人踩到的那个口子。
     */
    const room = new Room('place-again');
    const alice = room.join('ALICE', 'stickAlpha');

    // 首摆必须在 D 区内
    room.handlePlaceBall(alice!.playerId, { x: -1.15, z: 0.05 });
    expect(room.table.inHandLevel).toBe(1);

    // 第二摆：D 区之外、但台面内的点 ⇒ **仍然拒绝**
    const msg = expectCode(
      () => room.handlePlaceBall(alice!.playerId, { x: 0.5, z: 0 }),
      ErrorCode.PLACE_REJECTED,
    );
    expect(msg).toContain('D 区');
    // 母球一动没动（被拒时不改世界）
    expect(room.gameStatePayload().balls[0]?.x).toBeCloseTo(-1.15, 12);

    // 第二摆在 D 区内换了位置 ⇒ 接受，等级还是 1
    const result = room.handlePlaceBall(alice!.playerId, { x: -1.20, z: 0.10 });
    expect(result.position.x).toBeCloseTo(-1.20, 12);
    expect(room.gameStatePayload().inHand).toBe(1);
  });

  it('载荷非法（缺 x / x 不是数字 / 整个载荷缺失）⇒ BAD_PAYLOAD，而不是默默当成 (0,0)', () => {
    const room = new Room('place-payload');
    const alice = room.join('ALICE', 'stickAlpha');
    // 缺字段：错误里点名是哪个字段（否则现场只能看到「载荷非法」四个字）
    expect(
      expectCode(() => room.handlePlaceBall(alice!.playerId, {}), ErrorCode.BAD_PAYLOAD),
    ).toContain('x');
    expectCode(
      () => room.handlePlaceBall(alice!.playerId, { x: '1', z: 0 }),
      ErrorCode.BAD_PAYLOAD,
    );
    // 连对象都不是：错误里要提示载荷长什么样
    expect(
      expectCode(() => room.handlePlaceBall(alice!.playerId, null), ErrorCode.BAD_PAYLOAD),
    ).toContain('PLACE_BALL');
    // 母球没被这些坏消息挪走
    expect(room.gameStatePayload().balls[0]?.x).toBeCloseTo(spot(0).x, 12);
  });
});

// ---------------------------------------------------------------- 真 ws 用例

interface WireClient {
  socket: WebSocket;
  inbox: Envelope[];
  listeners: Set<(env: Envelope) => void>;
}

let server: RunningServer | null = null;
const clients: WireClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.socket.terminate();
  await server?.close();
  server = null;
});

/** ws 的 `RawData`（`Buffer | ArrayBuffer | Buffer[]`）→ 文本 */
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

/**
 * 等一条匹配的消息（先扫收件箱，再等新的）。
 *
 * ⚠️ 两条路径都**必须**把它从收件箱移除：只移「已在收件箱」那条会让同一条消息被
 * 下一个 `waitFor` 再匹配一遍（`docs/18 §6.1` 与 `hub.test.ts` 的同一课）。
 */
function waitFor(
  client: WireClient,
  match: (env: Envelope) => boolean,
  timeoutMs = 5000,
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

/** 入座并**吃掉**入座时那条 `GAME_STATE`（它描述的是开局，不是我们关心的结果） */
async function join(client: WireClient, name: string): Promise<WelcomePayload> {
  send(client, Op.JOIN, {
    roomId: 'place-ws',
    displayName: name,
    stickName: 'stickAlpha',
    protocolVersion: PROTOCOL_VERSION,
  });
  const welcome = (await waitFor(client, isOp(Op.WELCOME))) as Envelope<WelcomePayload>;
  await waitFor(client, isOp(Op.GAME_STATE));
  return welcome.data as WelcomePayload;
}

describe('PLACE_BALL 的联机链路（真服务端 + 真 ws）', () => {
  it('摆下 → 双方都收到 GAME_STATE（母球在新位置）；非本人摆 → ERROR', async () => {
    server = await startServer({ port: 0, heartbeatMs: 5000 });
    const { port } = server;

    const alice = await openClient(port);
    const bob = await openClient(port);
    expect((await join(alice, 'ALICE')).seat).toBe(0);
    expect((await join(bob, 'BOB')).seat).toBe(1);

    send(alice, Op.PLACE_BALL, { x: -1.15, z: 0.05 });

    const stateA = (await waitFor(alice, isOp(Op.GAME_STATE))) as Envelope<GameStatePayload>;
    const stateB = (await waitFor(bob, isOp(Op.GAME_STATE))) as Envelope<GameStatePayload>;

    for (const state of [stateA, stateB]) {
      expect(state.data?.balls).toHaveLength(22);
      // 摆好一次 ⇒ 等级 2 → 1（台面任意位置），两端拿到的是同一个值
      expect(state.data?.inHand).toBe(1);
      expect(state.data?.balls[0]?.active).toBe(true);
      expect(state.data?.balls[0]?.x).toBeCloseTo(-1.15, 9);
      expect(state.data?.balls[0]?.z).toBeCloseTo(0.05, 9);
    }
    // 两边看到的必须是**同一份**权威数据（不是各自算的）
    expect(stateA.data?.balls[0]?.x).toBe(stateB.data?.balls[0]?.x);

    // 轮到座位 0；座位 1 发 PLACE_BALL 必须被拒，而且连接不断
    send(bob, Op.PLACE_BALL, { x: -1.2, z: 0 });
    const error = (await waitFor(bob, isOp(Op.ERROR))) as Envelope<{
      code: string;
      message: string;
    }>;
    expect(error.data?.code).toBe(ErrorCode.NOT_YOUR_TURN);
    expect(error.data?.message).toContain('不能摆球');

    // 拒绝之后局面没变（母球还停在 alice 摆的那个点）
    send(bob, Op.PING, { t: 1 });
    await waitFor(bob, isOp(Op.PONG));
    expect(bob.inbox.filter((e) => e.op === Op.GAME_STATE)).toHaveLength(0);
  }, 20000);
});
