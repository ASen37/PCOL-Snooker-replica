import { decode, encode, Op, type Envelope, type JoinPayload } from '@pcol/protocol';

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

  /** 建立连接并发送 JOIN */
  connect(join: Omit<JoinPayload, 'protocolVersion'>): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url);
      this.socket = socket;

      socket.addEventListener('open', () => {
        socket.send(
          encode(Op.JOIN, {
            roomId: join.roomId,
            displayName: join.displayName,
            stickName: join.stickName,
            protocolVersion: 1,
          } satisfies JoinPayload),
        );
        resolve();
      });

      socket.addEventListener('error', () => reject(new Error('WebSocket 连接失败')));
      socket.addEventListener('message', (ev) => this.onMessage(String(ev.data)));
      socket.addEventListener('close', () => this.emit('close', null));
    });
  }

  private onMessage(raw: string): void {
    const env: Envelope | null = decode(raw);
    if (!env) {
      // 协议边界上的一切输入都不可信：格式非法就直接断开
      this.socket?.close();
      return;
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
