import {
  decode,
  decodeBinaryMessage,
  encode,
  Op,
  PROTOCOL_VERSION,
  type Envelope,
  type ErrorPayload,
  type JoinPayload,
  type ShotResultPayload,
  type WelcomePayload,
} from '@pcol/protocol';

/** 握手超时：服务端没在这么久内回 WELCOME 就算失败（而不是永远转圈） */
const HANDSHAKE_TIMEOUT_MS = 5000;

/** 一帧 ws 数据拆出来的样子：JSON 信封 + 可选的二进制尾巴 */
interface Frame {
  json: string;
  tail: Uint8Array | null;
}

/**
 * 把 `MessageEvent.data` 归一成 `{ json, tail }`。
 *
 * - 文本帧 = 纯 JSON（控制消息）
 * - 二进制帧 = `[u32 jsonLen][JSON][尾巴]`（只有 `SHOT_RESULT` 走这条，
 *   因为关键帧一杆 143–234 KiB，塞进 JSON 会膨胀 8–33 倍）
 */
function readFrame(data: unknown): Frame | null {
  if (typeof data === 'string') return { json: data, tail: null };
  if (data instanceof ArrayBuffer) return decodeBinaryMessage(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) {
    return decodeBinaryMessage(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  return null;
}

/**
 * 联机客户端连接。
 *
 * 职责（docs/10 §1.2）：
 * - 与本地/远端服务端建立 WebSocket
 * - 发送**唯一一种**游戏输入：`SHOT`（语义参数）
 * - 接收 `GAME_STATE` 与 `SHOT_RESULT`（关键帧）交给 view 播放
 *
 * ⚠️ 设计约束（docs/10 §5.2）：
 *    客户端**不跑权威物理**。收到的关键帧只用于插值渲染，
 *    收到的 judge（得分/犯规）直接照播，不自行判定。
 */
export class NetClient {
  private socket: WebSocket | null = null;
  private readonly handlers = new Map<string, Set<(data: unknown) => void>>();
  private playerId = '';
  private seat = -1;
  private nextShotId = 1;

  constructor(private readonly url: string) {}

  get myPlayerId(): string {
    return this.playerId;
  }

  get mySeat(): number {
    return this.seat;
  }

  /**
   * 建立连接并入座。
   *
   * ⚠️ 完成点（resolve）是**收到 `WELCOME`**，不是 `open`（docs/16 §4 T2）：
   *    `open` 只证明 TCP/WS 握手成功，此时 `seat` 还是 -1；
   *    只有服务端分好座位，客户端才算真正「在房间里」。
   *    服务端拒绝（版本不符/房间满）时会先回 `ERROR` 再断开，
   *    这里把它变成一句**能看懂**的报错，而不是右上角一个「连不上」。
   */
  connect(join: Omit<JoinPayload, 'protocolVersion'>): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url);
      // 关键帧是二进制帧；不设这个，浏览器会给 Blob（还要异步读，徒增复杂度）
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      let settled = false;

      const timer = setTimeout(() => {
        done(new Error(`连接 ${this.url} 后 ${HANDSHAKE_TIMEOUT_MS} ms 内没有收到 WELCOME`));
      }, HANDSHAKE_TIMEOUT_MS);

      const done = (err?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };

      socket.addEventListener('open', () => {
        socket.send(
          encode(Op.JOIN, {
            roomId: join.roomId,
            displayName: join.displayName,
            stickName: join.stickName,
            protocolVersion: PROTOCOL_VERSION,
          } satisfies JoinPayload),
        );
      });

      socket.addEventListener('error', () => {
        done(new Error(`无法连接服务端：${this.url}`));
      });

      socket.addEventListener('message', (ev) => {
        const frame = readFrame(ev.data);
        if (!frame) {
          // 帧格式非法：协议边界上不做容错（docs/10 §5.2）
          console.error('[pcol] 收到无法解析的帧，断开连接');
          socket.close();
          return;
        }

        // 握手期单独处理：WELCOME 成功，ERROR 失败
        if (!settled) {
          const early = decode(frame.json);
          if (early?.op === Op.ERROR) {
            const e = early.data as ErrorPayload | undefined;
            done(new Error(`${e?.code ?? 'ERROR'}：${e?.message ?? '服务端拒绝了连接'}`));
            return;
          }
          if (early?.op === Op.WELCOME) {
            const w = early.data as WelcomePayload;
            this.playerId = w.playerId;
            this.seat = w.seat;
            this.emit(Op.WELCOME, w);
            done();
            return;
          }
        }

        this.onMessage(frame);
      });

      socket.addEventListener('close', () => {
        // 握手还没完成就断了：把「为什么」说清楚（ERROR 那条已经在上面处理过）
        done(new Error('与服务端的连接被关闭'));
        this.emit('close', null);
      });
    });
  }

  private onMessage(frame: Frame): void {
    const env: Envelope | null = decode(frame.json);
    if (!env) {
      // 协议边界上的一切输入都不可信：格式非法就直接断开
      this.socket?.close();
      return;
    }

    // 关键帧在二进制尾巴里：填进载荷，调用方拿到的 `SHOT_RESULT` 才是完整的
    if (frame.tail && env.op === Op.SHOT_RESULT) {
      const data = (env.data ?? {}) as ShotResultPayload;
      data.trace = frame.tail;
      env.data = data;
    }

    if (env.op === Op.WELCOME) {
      const d = env.data as { playerId: string; seat: number };
      this.playerId = d.playerId;
      this.seat = d.seat;
    }

    this.emit(env.op, env.data);
  }

  /** 订阅某类消息 */
  on<T>(op: string, handler: (data: T) => void): () => void {
    let set = this.handlers.get(op);
    if (!set) {
      set = new Set();
      this.handlers.set(op, set);
    }
    const h = handler as (data: unknown) => void;
    set.add(h);
    return () => set.delete(h);
  }

  private emit(op: string, data: unknown): void {
    this.handlers.get(op)?.forEach((h) => h(data));
  }

  /**
   * 提交一杆。
   *
   * ⚠️ 只发语义参数（docs/10 §7.3）。服务端会校验轮次与合法性，
   *    不合法则回 `ERROR` 而不是执行。
   */
  submitShot(shot: {
    power: number;
    aimYaw: number;
    aimPitch: number;
    spinSide: number;
    spinTop: number;
  }): number {
    const clientShotId = this.nextShotId++;
    this.send(Op.SHOT, { ...shot, clientShotId });
    return clientShotId;
  }

  /**
   * 上报自己的瞄准姿态（T2「双方看得见对方的球杆」）。
   *
   * ⚠️ 节流在**调用方**（`view/gview.ts` 每帧算 `shouldSendAimState()`）：
   *    这里只管"连着呢就发"。理由同 `submitShot()`——网络层不持有玩法状态。
   *
   * ⚠️ 没连上时**静默返回**（不抛）：这条是持续流，不该因为它把游戏打断
   *    （`submitShot()` 会抛，因为玩家确实点了一杆，需要看到错误）。
   */
  sendAimState(state: {
    active: boolean;
    aimYaw: number;
    aimPitch: number;
    spinSide: number;
    spinTop: number;
    power: number;
    cue: { x: number; z: number };
  }): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    this.send(Op.AIM_STATE, state);
    return true;
  }

  /** 放置母球（`inHand` 为 1 或 2 时有效） */
  placeBall(x: number, y: number, z: number): void {
    this.send(Op.PLACE_BALL, { x, y, z });
  }

  private send(op: string, data?: unknown): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('尚未连接到服务端');
    }
    this.socket.send(encode(op as never, data));
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }
}
