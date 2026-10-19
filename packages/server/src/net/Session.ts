import type { RawData, WebSocket } from 'ws';
import {
  decode,
  encode,
  isClientToServerOp,
  isVersionCompatible,
  Op,
  PROTOCOL_VERSION,
  type Envelope,
  type JoinPayload,
  type PingPayload,
} from '@pcol/protocol';
import { ErrorCode, ServerError } from '../errors.js';
import { MAX_SEATS } from '../room/Room.js';
import type { Hub } from './Hub.js';

/**
 * 一条 WebSocket 连接的全部状态（T2）。
 *
 * 生命周期只有一条直线，没有断线重连（docs/16 §5 D5 的决议）：
 *
 * ```
 * 连上 ──JOIN──────────────────────────────► 已入座 ──SHOT/PLACE_BALL──► (M4b)
 *   │        │ 版本不符 / 房间满 / 重复 JOIN        │
 *   └────────┴────────► ERROR + 断开               └─ 断线 = 让座
 * ```
 *
 * ⚠️ 「先 WELCOME 再 ROOM_STATE」的顺序是**约定的**：
 *    客户端靠 `WELCOME` 才知道自己的 `playerId`/`seat`，
 *    而 `ROOM_STATE` 里的座位表要靠它来认「哪个是我」。
 *    （`docs/16 §4 T2` 把这条写成显式约束，就是因为它极易写反。）
 */
/** 服务端对 `AIM_STATE` 的最小转发间隔（毫秒）：25 Hz，比客户端的 15 Hz 松一档 */
export const AIM_STATE_MIN_INTERVAL_MS = 40;

export class Session {
  /** 入座后才有效 */
  playerId = '';
  roomId = '';

  /**
   * 上一次转发 `AIM_STATE` 的时刻（毫秒）。
   *
   * 服务端侧的**硬节流**：客户端按 15 Hz 发是自觉，自写客户端可以每帧发 ——
   * 这里按 `AIM_STATE_MIN_INTERVAL_MS`（40 ms ≈ 25 Hz）丢弃过密的包。
   */
  private lastAimAtMs = 0;
  seat = -1;

  /**
   * 心跳存活标记。
   *
   * ⚠️ 为什么必须有（docs/16 §6.9）：浏览器崩溃/拔网线时 TCP 不会立刻断，
   *    半开连接会**永久占座**——两个人的房间里一个人「挂着」，另一个人永远等不到对手。
   *    `ws` 的 ping/pong 是唯一能便宜地判死的机制。
   */
  alive = true;

  private joined = false;
  private closed = false;

  constructor(
    private readonly socket: WebSocket,
    private readonly hub: Hub,
  ) {
    socket.on('message', (raw: RawData, isBinary: boolean) => {
      this.onMessage(raw, isBinary);
    });
    socket.on('pong', () => {
      this.alive = true;
    });
    socket.on('close', () => {
      this.onClose();
    });
    socket.on('error', (err: Error) => {
      // 没有 'error' 监听器时 ws 会抛到进程级，一条坏连接就能带走整个服务端
      console.warn(`[pcol] socket error (${this.playerId || '未入座'}):`, err.message);
    });
  }

  get isJoined(): boolean {
    return this.joined;
  }

  /** 原样发送一段已编码的 JSON */
  sendRaw(json: string): void {
    // 只给「还开着」的连接发；`OPEN` 是 ws 同时挂在类与原型上的常量（8.x 实测）
    if (this.closed || this.socket.readyState !== this.socket.OPEN) return;
    this.socket.send(json);
  }

  private send<T>(op: Envelope['op'], data?: T): void {
    this.sendRaw(encode(op, data));
  }

  private sendError(code: string, message: string): void {
    this.send(Op.ERROR, { code, message });
  }

  /** 关掉连接（`4400` 是应用自定义区间，便于在抓包里与协议错误区分） */
  private fail(code: string, message: string): void {
    this.sendError(code, message);
    this.socket.close(4400, code);
  }

  /** 断开（心跳超时/服务端关闭时由 `Hub` 调用） */
  terminate(): void {
    this.socket.terminate();
  }

  /** 发一个 ws 层 ping（由 `Hub` 定时调用；对端浏览器会自动回 pong） */
  ping(): void {
    if (this.closed) return;
    this.socket.ping();
  }

  /**
   * 发一帧二进制。
   *
   * 关键帧（一杆 143–234 KiB）走这条路：`SHOT_RESULT` 是「JSON 前缀 + 二进制尾巴」，
   * 见 `@pcol/protocol` 的 `ShotResultPayload` 与 `encodeBinaryMessage`。
   */
  sendBinary(bytes: Uint8Array): void {
    if (this.closed || this.socket.readyState !== this.socket.OPEN) return;
    this.socket.send(bytes, { binary: true });
  }

  private onMessage(raw: RawData, isBinary: boolean): void {
    if (this.closed) return;

    // 控制消息一律是 JSON 文本；二进制帧属于协议误用（关键帧是 S→C 方向）
    if (isBinary) {
      this.fail(ErrorCode.BAD_MESSAGE, '二进制帧不被接受：控制消息必须是 JSON 文本');
      return;
    }

    const env = decode(rawToString(raw));
    if (!env) {
      // docs/10 §5.2：协议边界上的一切输入都不可信——格式非法直接断开，不做容错
      this.fail(ErrorCode.BAD_MESSAGE, '无法解析的消息信封（应形如 {"op":"PING","data":{...}}）');
      return;
    }

    if (!isClientToServerOp(env.op)) {
      this.fail(ErrorCode.BAD_DIRECTION, `opcode ${env.op} 只能由服务端发出`);
      return;
    }

    try {
      this.dispatch(env);
    } catch (err) {
      if (err instanceof ServerError) {
        // 入座失败（版本/满员/重复）必须断开：半入座的连接没有意义
        if (CLOSING_CODES.has(err.code)) this.fail(err.code, err.message);
        else this.sendError(err.code, err.message);
        return;
      }
      console.error('[pcol] 处理消息时未预期的异常:', err);
      this.fail('INTERNAL', '服务端内部错误');
    }
  }

  private dispatch(env: Envelope): void {
    switch (env.op) {
      case Op.JOIN:
        this.handleJoin(env.data);
        return;

      case Op.PING: {
        const t = asRecord(env.data)?.t;
        const clientT = typeof t === 'number' && Number.isFinite(t) ? t : 0;
        const payload: PingPayload = { t: clientT };
        this.send(Op.PONG, { ...payload, serverT: Date.now() });
        return;
      }

      case Op.AIM_STATE: {
        /*
         * T2「双方看得见对方的球杆」：自己的瞄准姿态 → 转发给对手。
         *
         * ⚠️ **没有房间就静默丢弃**（不抛 `ServerError`）：这条消息在入座前也可能被
         *    客户端节流器排进队列，为一帧姿态把连接掐掉不值得。
         *
         * ⚠️ 节流：客户端本来就按 15 Hz 发，但服务端**不能信**客户端的节流
         *    （自写客户端可以每帧发）⇒ 这里硬性 ≤ 25 Hz，超了直接丢。
         */
        if (!this.roomId) return;
        const now = Date.now();
        if (now - this.lastAimAtMs < AIM_STATE_MIN_INTERVAL_MS) return;
        this.lastAimAtMs = now;
        this.hub.relayAimState(this.roomId, this.seat, env.data);
        return;
      }

      case Op.SHOT: {
        const room = this.requireRoom();
        // ⚠️ 同步跑完物理（一杆 20–50 ms，docs/16 §6.2）：这期间事件循环被占住。
        //    多房间/观战时要改成 `await setImmediate()` 分片，别在这里偷偷加异步。
        const outcome = room.handleShot(this.playerId, env.data);
        this.hub.announceShot(room, outcome);
        return;
      }

      case Op.PLACE_BALL: {
        /*
         * 手中球摆放（T7）：**服务端权威**。
         *
         * 客户端只发「我想把母球放在 (x, z)」这个**意图**；轮次 / 是否手中球 /
         * 落点是否合法（台面内、不重叠、D 区内）全部由 `Room.handlePlaceBall()` 校验，
         * 而它调的 `validatePlacement()` 与客户端预览是 `@pcol/sim-core` 里的**同一个函数**
         * （`docs/16 §6.6`：两边各写一份判定必然漂移）。
         *
         * 校验失败一律抛 `ServerError` → 上面统一回 `ERROR`（带中文原因），
         * **不广播、不改局面**；成功则只广播 `GAME_STATE`——
         * 摆球不是一杆，没有关键帧也没有判罚（理由见 `Room.handlePlaceBall` 的注释）。
         */
        const room = this.requireRoom();
        const result = room.handlePlaceBall(this.playerId, env.data);
        this.hub.broadcast(room.id, Op.GAME_STATE, room.gameStatePayload());
        console.info(`[pcol] ${result.note}（房间 ${room.id}）`);
        return;
      }

      default:
        // 预留 opcode（CHAT/SPECTATE/A1/A3/A4）在本期一律明确拒绝
        throw new ServerError(ErrorCode.UNSUPPORTED, `opcode ${env.op} 本期未实现`);
    }
  }

  private handleJoin(data: unknown): void {
    if (this.joined) {
      throw new ServerError(ErrorCode.ALREADY_JOINED, '已经在座位上了，重复 JOIN 无意义');
    }

    const payload = parseJoinPayload(data);

    if (!isVersionCompatible(payload.protocolVersion)) {
      throw new ServerError(
        ErrorCode.VERSION_MISMATCH,
        `协议版本不一致：服务端 ${PROTOCOL_VERSION}，客户端 ${payload.protocolVersion}。两边需要用同一个版本。`,
      );
    }

    const room = this.hub.rooms.getOrCreate(payload.roomId);
    const seat = room.join(payload.displayName, payload.stickName);
    if (!seat) {
      throw new ServerError(ErrorCode.ROOM_FULL, `房间 ${room.id} 已经坐满两人`);
    }

    this.joined = true;
    this.playerId = seat.playerId;
    this.roomId = room.id;
    this.seat = seat.index;

    // ⚠️ 顺序约束：先 WELCOME（告诉对方自己是谁），再广播 ROOM_STATE
    this.send(Op.WELCOME, {
      playerId: seat.playerId,
      roomId: room.id,
      seat: seat.index,
      protocolVersion: PROTOCOL_VERSION,
    });
    this.hub.broadcastRoomState(room.id);

    /*
     * 🔴 **必须**把当前局面发给刚入座的人。
     *
     * 为什么（2026-11 主人实测的一个**对局卡死**）：
     * 一开始 `GAME_STATE` 只在「打完一杆」时广播，于是**重进房间**的人拿到的是
     * 客户端自己那份「全新开局」状态：比分 0:0、轮到座位 0、球位是开球摆位。
     * 而留下的人手里是真实局面。两边各以为轮到对方 ⇒ **互相等，谁都动不了**，
     * 而且球位对不上，看起来像「进了另一个房间」。
     *
     * ⚠️ 无条件发（房间刚建也发）：这样「新加入」与「中途加入」走同一条路，
     *    客户端不必区分「我是第一个还是第二个」，也就不会再出现两种真相。
     */
    this.send(Op.GAME_STATE, room.gameStatePayload());

    /*
     * 日志里**必须带座位号与 playerId 短码**：
     * `displayName` 只是给人看的标签，去重也挡不住「两个人都手填了 BOB」这种极端情况；
     * 座位号 + `playerId` 才是真正的身份（`playerId` 形如 `default-p3`，取尾段即可）。
     */
    const tag = `${seat.displayName} [座位 ${seat.index} / ${seat.playerId.split('-').pop()}]`;
    console.info(
      `[pcol] 入座：${tag} → 房间 ${room.id}（${room.seats.length}/${MAX_SEATS}）` +
        `，已同步局面（第 ${room.shotSeq} 杆后，轮到座位 ${room.table.frame.playerIndex}）`,
    );
  }

  /** 取当前房间；未入座则拒绝 */
  private requireRoom() {
    if (!this.joined) {
      throw new ServerError(ErrorCode.NOT_JOINED, '请先发 JOIN 入座，再发这条消息');
    }
    const room = this.hub.rooms.get(this.roomId);
    if (!room) {
      throw new ServerError(ErrorCode.NOT_JOINED, '房间已不存在（所有人都离开了）');
    }
    return room;
  }

  private onClose(): void {
    if (this.closed) return;
    this.closed = true;
    this.hub.detach(this);
  }
}

/** 这些错误码意味着连接不该继续（见 `onMessage` 的注释） */
const CLOSING_CODES = new Set<string>([
  ErrorCode.BAD_MESSAGE,
  ErrorCode.BAD_DIRECTION,
  ErrorCode.VERSION_MISMATCH,
  ErrorCode.ROOM_FULL,
  ErrorCode.ALREADY_JOINED,
]);

function rawToString(raw: RawData): string {
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** `roomId`：只允许 URL 安全的短标识（它将来可能进 URL） */
const ROOM_ID = /^[A-Za-z0-9_-]{1,32}$/;

function parseJoinPayload(data: unknown): JoinPayload {
  const o = asRecord(data);
  if (!o) throw new ServerError(ErrorCode.BAD_PAYLOAD, 'JOIN 缺少载荷');

  const roomId = o.roomId;
  if (typeof roomId !== 'string' || !ROOM_ID.test(roomId)) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, 'roomId 必须是 1–32 位的字母/数字/下划线/连字符');
  }

  const version = o.protocolVersion;
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, 'protocolVersion 必须是数字');
  }

  return {
    roomId,
    displayName: readLabel(o.displayName, 'displayName', 'PLAYER'),
    stickName: readLabel(o.stickName, 'stickName', 'stickAlpha'),
    protocolVersion: version,
  };
}

/** 显示名/球杆名：修剪、限长；缺省用兜底值（不因为昵称没填就把人挡在门外） */
function readLabel(value: unknown, field: string, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, `${field} 必须是字符串`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return fallback;
  if (trimmed.length > 32) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, `${field} 最长 32 个字符`);
  }
  return trimmed;
}
