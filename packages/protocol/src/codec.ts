import { Op, PROTOCOL_VERSION, RESERVED_OPS, type OpValue } from './messages.js';

/**
 * 消息编解码。
 *
 * 格式决议（docs/10 §2.2 / §7.5）：
 * - **协议控制消息**用 JSON（可读性好、便于调试；LAN 带宽完全够用）
 * - **关键帧二进制数据**不走本模块（`Trace.data` 是 Float32Array，
 *   一杆约 180 帧 × 22 球 × 6 float ≈ 95 KB 原始 / 压缩后 25–40 KB）
 */

/** 所有协议消息的公共信封 */
export interface Envelope<T = unknown> {
  op: OpValue;
  /** 协议版本，用于握手校验；仅握手消息需要 */
  v?: number;
  /** 请求/响应关联 ID（可选） */
  id?: number;
  /** 载荷 */
  data?: T;
}

// ---------------------------------------------------------------- 客户端 → 服务端

export interface JoinPayload {
  roomId: string;
  displayName: string;
  stickName: string;
  protocolVersion: number;
}

/**
 * 击球指令。
 *
 * ⚠️ 只传**语义参数**，不传几何数组（docs/10 §7.3 的核心设计）：
 *    服务端用已知球杆规格（STICK_SPECS）+ 当前母球位置重建 8 元素 `strokeVars`
 *    （结构见 sim-core 的 `TipContact.StrokeVars`）。
 *
 * 三个好处：
 * 1. 带宽极小（6 个数 vs 8 个含冗余几何）
 * 2. 便于服务端校验力度范围与角度合法性
 * 3. **避免客户端用畸形几何数组注入任意冲量**
 */
export interface ShotPayload {
  /** 力度 0..1 */
  power: number;
  /** 水平瞄准角（弧度） */
  aimYaw: number;
  /** 垂直瞄准角（弧度） */
  aimPitch: number;
  /** 侧旋 -1..1 */
  spinSide: number;
  /** 上下旋 -1..1 */
  spinTop: number;
  /** 客户端生成的一杆标识，用于回声匹配 */
  clientShotId: number;
}

/** 母球放置指令（`inHand` 为 1 或 2 时有效，见 sim-core 的 InHandState） */
export interface PlaceBallPayload {
  x: number;
  y: number;
  z: number;
}

export interface PingPayload {
  /** 客户端发送时间戳（毫秒），用于 RTT 测量 */
  t: number;
}

// ---------------------------------------------------------------- 服务端 → 客户端

export interface WelcomePayload {
  playerId: string;
  roomId: string;
  seat: number;
  protocolVersion: number;
}

export interface SeatInfo {
  index: number;
  playerId: string;
  displayName: string;
  stickName: string;
  connected: boolean;
  human: boolean;
}

export interface RoomStatePayload {
  roomId: string;
  seats: SeatInfo[];
}

/** 球位快照（用于开局与重连同步） */
export interface BallSnapshot {
  number: number;
  x: number;
  y: number;
  z: number;
}

export interface GameStatePayload {
  /** 轮到哪位玩家 */
  playerIndex: number;
  /** 当前必须击打的球（位掩码） */
  ballOn: number;
  /** 母球是否在手中：0=否 / 1=台面任意位置 / 2=D 区内 */
  inHand: number;
  /** 双方比分 */
  scores: [number, number];
  /** 22 个球的球位 */
  balls: BallSnapshot[];
}

/**
 * 判定结果。
 *
 * ⚠️ 事件列表让客户端 UI（犯规提示、入袋动画、音效）**无需自己判定**，
 *    直接照播即可（docs/10 §7.2）。这避免了「客户端与服务端判定不一致」这一整类 bug。
 */
export interface JudgeResult {
  /** 本杆得分；负值表示罚分 */
  score: number;
  /** 犯规码位掩码，0 表示无犯规 */
  foulCode: number;
  /** 犯规描述（服务端已格式化，客户端直接显示） */
  foulText?: string;
}

export interface ShotResultPayload {
  /** 一杆的单调序号 */
  shotSeq: number;
  /** 本杆使用的随机种子（供回放复现，docs/10 §5.3） */
  seed: number;
  /** 关键帧数据（二进制，见下方 encode/decodeTrace） */
  traceBytes: Uint8Array;
  /** 判定结果 */
  judge: JudgeResult;
  /** 出杆方 */
  playerIndex: number;
}

export interface BallInHandPayload {
  playerIndex: number;
  /** 0=否 / 1=台面任意位置 / 2=仅 D 区内 */
  inHand: number;
}

export interface ErrorPayload {
  code: string;
  message: string;
}

export interface PongPayload {
  /** 回显客户端时间戳 */
  t: number;
  /** 服务端时间戳 */
  serverT: number;
}

// ---------------------------------------------------------------- 编解码

/** 编码为待发送的 JSON 字符串 */
export function encode<T>(op: OpValue, data?: T, id?: number): string {
  const env: Envelope<T> = { op };
  if (op === Op.JOIN || op === Op.WELCOME) env.v = PROTOCOL_VERSION;
  if (id !== undefined) env.id = id;
  if (data !== undefined) env.data = data;
  return JSON.stringify(env);
}

/**
 * 解码并做**最小校验**。
 *
 * 返回 `null` 表示格式非法——调用方应断开该连接，而不是尝试容错。
 * ⚠️ 安全原则：协议边界上的一切输入都不可信（docs/10 §5.2「作弊面收敛」）。
 *
 * ⚠️ 这里只校验信封，**不校验载荷**。载荷校验属于业务逻辑
 *    （力度范围、轮次、球是否在手中），放在服务端权威层做。
 */
export function decode(raw: string): Envelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const env = parsed as Partial<Envelope>;
  if (typeof env.op !== 'string') return null;
  if (!(Object.values(Op) as string[]).includes(env.op)) return null;
  return env as Envelope;
}

/** 握手版本校验 */
export function isVersionCompatible(theirVersion: unknown): boolean {
  return theirVersion === PROTOCOL_VERSION;
}

/** 是否为预留（本期未实现）操作码 */
export function isReservedOp(op: OpValue): boolean {
  return RESERVED_OPS.includes(op);
}
