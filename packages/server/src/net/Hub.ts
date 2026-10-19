import type { WebSocket } from 'ws';
import {
  encode,
  encodeBinaryMessage,
  Op,
  sanitizeAimState,
  type OpValue,
  type ShotResultPayload,
} from '@pcol/protocol';
import { encodeTrace } from '@pcol/sim-core';
import type { RoomOptions } from '../room/Room.js';
import type { Room } from '../room/Room.js';
import { RoomManager } from '../room/RoomManager.js';
import type { ShotOutcome } from '../sim/TableAuthority.js';
import { Session } from './Session.js';

export interface HubOptions {
  /**
   * 心跳间隔（毫秒）。默认 30 s。
   *
   * 判死规则是「连续两个周期没有 pong」⇒ 最坏 60 s 才发现一条死连接。
   * 对局域网回合制游戏足够；不要为此把间隔调到 1 s（那是无谓的包量）。
   */
  heartbeatMs?: number;
  /** 建房间时的参数（碰撞网格 / 球位）；缺省由 `Room` 自行从仓库加载 */
  room?: RoomOptions;
}

/**
 * 连接与房间的接线层（T2）。
 *
 * 职责边界（与 `Room` 严格分开）：
 *
 * | 层 | 知道什么 | 不知道什么 |
 * |---|---|---|
 * | `Room` | 座位、比分、权威上下文 | 任何 socket |
 * | `Hub` | socket 集合、广播、心跳 | 物理与规则 |
 *
 * ⚠️ **不做 roomId → sessions 的二次索引**：广播时按 `session.roomId` 线性过滤。
 *    双人局域网最多几条连接，这份 O(n) 换来的是「索引不会与真实座位漂移」。
 *    真到要跑几十个房间时再换结构（那时也该先把「一杆同步跑物理」改成异步分片，
 *    见 docs/16 §6.2）。
 */
export class Hub {
  readonly rooms: RoomManager;

  private readonly sessions = new Set<Session>();
  private readonly heartbeatMs: number;
  private timer: NodeJS.Timeout | null = null;

  constructor(options: HubOptions = {}) {
    this.rooms = new RoomManager(options.room);
    this.heartbeatMs = options.heartbeatMs ?? 30_000;
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  /** 接一条新连接 */
  attach(socket: WebSocket): Session {
    const session = new Session(socket, this);
    this.sessions.add(session);
    return session;
  }

  /** 开始心跳巡检 */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.heartbeatMs);
    // 心跳不该把进程钉住（测试里 `close()` 之后要能正常退出）
    this.timer.unref?.();
  }

  /** 停止心跳并断开所有连接 */
  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const session of this.sessions) session.terminate();
    this.sessions.clear();
  }

  /**
   * 一条连接消失时收尾：让座 + 通知同房间的人。
   *
   * 本期**不做断线重连**（docs/16 §5 D5），所以「断线」与「主动退出」在这里
   * 是同一件事：座位立刻空出来。代价是网络抖一下就丢座位——等真要做重连时
   * 应当改成「先标记 `connected:false`，等一个宽限期再让座」。
   */
  detach(session: Session): void {
    if (!this.sessions.delete(session)) return;
    if (!session.roomId) return;

    const room = this.rooms.get(session.roomId);
    if (!room) return;

    const seat = room.leave(session.playerId);
    if (room.isEmpty) {
      this.rooms.drop(room.id);
      console.info(`[pcol] 房间 ${room.id} 已空，回收`);
      return;
    }
    console.info(
      `[pcol] 离座：${seat?.displayName ?? session.playerId}（房间 ${room.id} 还剩 ${room.seats.length} 人）`,
    );
    this.broadcastRoomState(room.id);
  }

  /** 把房间的座位表发给房间里的所有连接 */
  broadcastRoomState(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const json = encode(Op.ROOM_STATE, room.statePayload());
    for (const session of this.sessions) {
      if (session.roomId === roomId) session.sendRaw(json);
    }
  }

  /** 广播一条 JSON 消息给房间里的所有人 */
  broadcast(roomId: string, op: OpValue, data?: unknown): void {
    const json = encode(op, data);
    for (const session of this.sessions) {
      if (session.roomId === roomId) session.sendRaw(json);
    }
  }

  /**
   * 把某个座位的 `AIM_STATE` 转发给**同房间的另一人**（T2「双方看得见对方的球杆」）。
   *
   * ## 三条规矩
   *
   * 1. **不回发自己**：谁也不想在自己的屏幕上看见"自己的杆"被另画一根；
   * 2. **`playerIndex` 由服务端填**：客户端发上来的一律丢弃（`sanitizeAimState()` 已剥掉），
   *    否则对手可以冒充另一个人摆杆；
   * 3. **不合法就静默丢弃**：这条消息是 15 Hz 的持续流，回 `ERROR` 会把链路刷爆，
   *    而且合法客户端根本不会发坏数据（真要发坏的，节流 + 丢弃就够了）。
   *
   * @param roomId   房间
   * @param fromSeat 发送者座位（服务端真相）
   * @param data     客户端原始载荷（**不可信**）
   */
  relayAimState(roomId: string, fromSeat: number, data: unknown): void {
    const payload = sanitizeAimState(data);
    if (!payload) return;
    const json = encode(Op.AIM_STATE, { ...payload, playerIndex: fromSeat });
    for (const session of this.sessions) {
      if (session.roomId === roomId && session.seat !== fromSeat) session.sendRaw(json);
    }
  }

  /**
   * 一杆跑完后对外广播。
   *
   * ## 消息顺序是**有约束的**
   *
   * ```
   * ① SHOT_RESULT（二进制帧：JSON 前缀 + 关键帧尾巴）
   * ② GAME_STATE  （JSON：权威局面 + 22 球球位）
   * ③ BALL_IN_HAND（仅当需要摆母球）
   * ```
   *
   * 客户端必须先收到关键帧才知道「球怎么动的」，再拿 `GAME_STATE` 校正
   * 「动完之后球在哪」——重摆与母球回位**不在关键帧里**，它们发生在
   * `stateHash` 之后。顺序写反，画面会在播放前先跳一下。
   */
  announceShot(room: Room, outcome: ShotOutcome): void {
    const traceBytes = encodeTrace(outcome.trace);

    const payload: ShotResultPayload = {
      shotSeq: outcome.shotSeq,
      seed: outcome.seed,
      traceLength: traceBytes.byteLength,
      // 对手靠这两项在本地**复现同一段出杆动画**，并把关键帧压到「接触时刻」再起播
      // （协议版本 2 起必填，见 `ShotResultPayload.shot`）
      shot: {
        power: outcome.shot.power,
        aimYaw: outcome.shot.aimYaw,
        aimPitch: outcome.shot.aimPitch,
        spinSide: outcome.shot.sideSpin,
        spinTop: outcome.shot.verticalSpin,
      },
      cue: outcome.cueBefore,
      judge: {
        score: outcome.judge.score,
        foulCode: outcome.judge.foulCode,
        ...(outcome.judge.foulCode !== 0
          ? { foulText: outcome.advance.notes.join('；') || outcome.judge.reasons.join('; ') }
          : {}),
      },
      playerIndex: outcome.playerIndex,
    };

    const frame = encodeBinaryMessage(encode(Op.SHOT_RESULT, payload), traceBytes);
    for (const session of this.sessions) {
      if (session.roomId === room.id) session.sendBinary(frame);
    }

    this.broadcast(room.id, Op.GAME_STATE, room.gameStatePayload());

    if (outcome.inHand) {
      this.broadcast(room.id, Op.BALL_IN_HAND, {
        playerIndex: room.table.frame.playerIndex,
        inHand: 2,
      });
    }

    const kib = (traceBytes.byteLength / 1024).toFixed(1);
    console.info(
      `[pcol] 一杆 #${outcome.shotSeq}（座位 ${outcome.playerIndex}）：${outcome.frames} 帧 / ${kib} KiB / ` +
        `${outcome.durationMs} ms；得分 ${outcome.judge.score}，犯规码 ${outcome.judge.foulCode}` +
        `${outcome.truncated ? ' ⚠️ 帧数超限被截断' : ''} → 轮到座位 ${room.table.frame.playerIndex}`,
    );
    for (const note of outcome.respotNotes) console.info(`[pcol]   · ${note}`);
  }

  /**
   * 心跳巡检：上一轮 ping 过还没 pong 的，判死并断开。
   *
   * `terminate()`（而不是 `close()`）是刻意的：对端已经不可达，
   * 走四次挥手等它回 FIN 只会把「占座」再延长一个超时周期。
   */
  private tick(): void {
    for (const session of this.sessions) {
      if (!session.alive) {
        session.terminate();
        continue;
      }
      session.alive = false;
      try {
        session.ping();
      } catch {
        // 连接刚好在 ping 前一刻断了：交给 'close' 事件收尾即可
      }
    }
  }
}
