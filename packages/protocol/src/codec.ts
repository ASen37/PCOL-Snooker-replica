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

/**
 * 母球放置指令（`GAME_STATE.inHand > 0` 时有效；T7 起由**服务端**校验）。
 *
 * ## 只有 x/z 是服务端认的
 *
 * - `x` / `z`：球心在台面上的投影（米）。服务端用 `@pcol/sim-core` 的
 *   `validatePlacement()` 校验（台面内 / 不重叠 / `inHand === 2` 时在 D 区内）；
 * - `y`：**可选，且服务端一律忽略**——球心高度恒为「台面 + 球半径」，
 *   由服务端自己算。允许客户端带上它是为了兼容早期版本（那时客户端自己摆球），
 *   但**绝不能**把它当成权威高度：否则一个改过包的客户端就能把球放到台面以下
 *   （物理世界的 `placeBall` 接受任意 y）。
 */
export interface PlaceBallPayload {
  x: number;
  z: number;
  /** 兼容字段，服务端忽略（见上） */
  y?: number;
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
  /**
   * 是否还在台面上（`false` = 已落袋/已出界）。
   *
   * ⚠️ 客户端**必须**靠它决定「这颗球该不该显示」：只发坐标的话，
   *    落袋的球会停在落袋前最后一刻的位置，看起来像「球卡在袋口」。
   */
  active: boolean;
}

export interface GameStatePayload {
  /** 轮到哪位玩家 */
  playerIndex: number;
  /** 当前必须击打的球（位掩码） */
  ballOn: number;
  /** 母球是否在手中：0=否 / 1=已摆过一次 / 2=首摆（**1 与 2 的可放区域都是 D 区**） */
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

/**
 * 一杆的结果。
 *
 * ## ⚠️ 为什么用「JSON 前缀 + 二进制尾巴」的一帧（D2 的 (c) 案）
 *
 * 关键帧一杆 **143–234 KiB 原始**（`docs/16 §6.3` 实测），把它塞进 JSON 会：
 * - 变成 `number[]`（膨胀 8–12 倍）或 base64（膨胀 33% 且多一次解析）；
 * - 让「控制消息」与「大块数据」混在一起，将来想压缩/分片都没地方下手。
 *
 * 所以 `SHOT_RESULT` 走**一个二进制 ws 帧**：
 *
 * ```
 * [u32 jsonLen][json envelope（UTF-8）][关键帧二进制尾巴]
 * ```
 *
 * 好处：**一次发送**（不用两帧做关联）、控制字段仍是可读 JSON、尾巴是裸字节，
 * `perMessageDeflate` 对整帧生效（满力一杆 234 KiB → 约 81 KiB）。
 */
export interface ShotResultPayload {
  /** 一杆的单调序号 */
  shotSeq: number;
  /** 本杆使用的随机种子（供回放复现，docs/10 §5.3） */
  seed: number;
  /**
   * 关键帧二进制的字节数（= 二进制尾巴的长度）。
   *
   * 客户端可以据此校验「尾巴收全了没有」，也让只读 JSON 的日志工具知道有大块数据。
   */
  traceLength: number;
  /**
   * 关键帧数据。
   *
   * ⚠️ **不随 JSON 传输**：只在二进制帧的尾巴里出现，由
   * `decodeBinaryMessage()` 解析后填进这里。只发 JSON 的场景（测试/日志）下它缺省。
   */
  trace?: Uint8Array;
  /**
   * 本杆实际采用的出杆参数（**服务端夹取后的权威值**）。
   *
   * 🔴 对手要用它在**本地复现同一段出杆动画**（`docs/19` §10）：
   * `stick.beginStroke()` 返回的「物理延迟」是这组参数的**纯函数** ⇒
   * 两端算出的延迟逐位相同 ⇒ 「球在杆碰到它的那一刻开始动」对双方同时成立。
   *
   * 协议版本 2 起必填（版本 1 没有它，对手只能立刻起播关键帧，
   * 于是比出杆方早 0.4–0.7 s 看到球动 —— 2026-11 主人实测的「不同步」）。
   */
  shot: {
    power: number;
    aimYaw: number;
    aimPitch: number;
    spinSide: number;
    spinTop: number;
  };
  /** 出杆**瞬间**的母球球心（服务端权威值；对手据此摆杆） */
  cue: { x: number; y: number; z: number };
  /** 判定结果 */
  judge: JudgeResult;
  /** 出杆方 */
  playerIndex: number;
}

export interface BallInHandPayload {
  playerIndex: number;
  /** 0=否 / 1=已摆过一次 / 2=首摆（1 与 2 都只能放 D 区，等级只影响自动进摆位与否） */
  inHand: number;
}

/**
 * `AIM_STATE` 的载荷（T2：对手球杆同步）。
 *
 * ## 为什么这些字段、为什么能这么小
 *
 * 对手要"看见我的杆"，需要且只需要：**杆在哪儿、朝哪、抬多少、加了多少塞、力度条多长**。
 * 球的位置也要带上 —— 摆球（手中球）时母球会移动，光有瞄准角摆不出来。
 *
 * ## 编码
 *
 * 协议信封是 JSON（见 `encode()`），所以这里直接用普通数字，不做定点打包：
 * 15 Hz × 约 90 字节 ≈ 1.3 KB/s，相对关键帧（一杆 143–234 KiB）完全可忽略。
 *
 * ## 谁填 `playerIndex`
 *
 * **服务端**。客户端发上来的 `playerIndex` 一律**忽略并覆盖**（座位真相在服务端，
 * 与 `SHOT` 的处理一致 —— 否则对手可以冒充另一个人摆杆）。
 * 所以客户端发送时这个字段可以省略。
 */
export interface AimStatePayload {
  /** 发送者座位（**服务端填**；客户端发上来的会被覆盖） */
  playerIndex?: number;
  /** 是否正在俯身瞄准（`false` ⇒ 对手那边**不显示**球杆） */
  active: boolean;
  /** 水平瞄准角（弧度，`0 = +X`，与 `ShotParams.aimYaw` 同向） */
  aimYaw: number;
  /** 仰角（弧度，正 = 抬杆尾，与 `ShotParams.aimPitch` 同向） */
  aimPitch: number;
  /** 左右塞（−1..1，正 = 右塞，与 `ShotParams.sideSpin` 同向） */
  spinSide: number;
  /** 高杆/低杆（−1..1，正 = 高杆，与 `ShotParams.verticalSpin` 同向） */
  spinTop: number;
  /** 力度（0..1，与 `ShotParams.power` 同向） */
  power: number;
  /** 母球球心（米，只用水平两轴；`y` 由客户端按球半径现算） */
  cue: { x: number; z: number };
}

/**
 * 把客户端发来的 `AIM_STATE` 载荷**校验并夹取**成可信形状；不可救药时返回 `null`。
 *
 * ## 为什么校验放在协议层
 *
 * 这是**纯函数**（不碰世界、不碰会话），服务端与测试都直接用它，
 * 于是"什么算合法"只有一份定义。服务端只负责"合法就转发、不合法就丢弃"。
 *
 * ## 具体规则
 *
 * | 字段 | 规则 |
 * | --- | --- |
 * | `active` | `=== true` 才算俯身（其余一律 `false`） |
 * | `aimYaw` | 必须有限数（允许任意角，不做周期折叠 —— 客户端本来就发弧度） |
 * | `aimPitch` | 必须有限数，夹到 `±π/2` |
 * | `spinSide` / `spinTop` / `power` | 缺省 `0`，夹到 `−1..1` |
 * | `cue` | **必须有**有限的 `x` / `z`（没有母球位置就摆不出杆）⇒ 否则整条丢弃 |
 * | `playerIndex` | **一律丢弃**（座位真相在服务端，客户端说的不算） |
 */
export function sanitizeAimState(raw: unknown): AimStatePayload | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const finite = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const cueRaw = r.cue;
  if (typeof cueRaw !== 'object' || cueRaw === null) return null;
  const cx = finite((cueRaw as Record<string, unknown>).x);
  const cz = finite((cueRaw as Record<string, unknown>).z);
  if (cx === null || cz === null) return null;

  const aimYaw = finite(r.aimYaw);
  const aimPitch = finite(r.aimPitch);
  if (aimYaw === null || aimPitch === null) return null;

  const clampUnit = (v: number | null): number => (v === null ? 0 : v < -1 ? -1 : v > 1 ? 1 : v);
  const halfPi = Math.PI / 2;

  const out: AimStatePayload = {
    active: r.active === true,
    aimYaw,
    aimPitch: aimPitch < -halfPi ? -halfPi : aimPitch > halfPi ? halfPi : aimPitch,
    spinSide: clampUnit(finite(r.spinSide)),
    spinTop: clampUnit(finite(r.spinTop)),
    power: clampUnit(finite(r.power)),
    cue: { x: cx, z: cz },
  };
  return out;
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

// ---------------------------------------------------------------- 二进制帧

/*
 * 这两个全局在 Node 18+ 与所有现代浏览器里都存在，但本包的 tsconfig
 * **故意不含 DOM、也不含 @types/node**（协议包必须同构且零环境依赖）。
 * 所以这里给出最小声明——它不是 polyfill，只是让类型系统认识平台自带的实现，
 * 比手写 UTF-8 编解码安全得多（代理对/中文一律交给平台）。
 */
declare const TextEncoder: new () => { encode(input?: string): Uint8Array };
declare const TextDecoder: new (label?: string) => { decode(input?: Uint8Array): string };

/** 二进制帧的前缀：4 字节 JSON 长度（小端 u32） */
export const BINARY_PREFIX_BYTES = 4;

/** 一帧二进制消息拆开后的样子 */
export interface BinaryEnvelope {
  /** 可直接交给 `decode()` 的 JSON 信封 */
  json: string;
  /** 尾巴（关键帧字节）；没有尾巴时为 `null` */
  tail: Uint8Array | null;
}

/**
 * 组一帧「JSON 前缀 + 二进制尾巴」。
 *
 * @param json 已编码好的信封（`encode()` 的产物）
 * @param tail 大块二进制载荷（如关键帧）
 */
export function encodeBinaryMessage(json: string, tail?: Uint8Array): Uint8Array {
  const jsonBytes = new TextEncoder().encode(json);
  const tailBytes = tail ?? new Uint8Array(0);
  const bytes = new Uint8Array(BINARY_PREFIX_BYTES + jsonBytes.length + tailBytes.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, jsonBytes.length, true);
  bytes.set(jsonBytes, BINARY_PREFIX_BYTES);
  bytes.set(tailBytes, BINARY_PREFIX_BYTES + jsonBytes.length);
  return bytes;
}

/**
 * 拆一帧二进制消息；格式非法返回 `null`（调用方按协议错误处理）。
 */
export function decodeBinaryMessage(bytes: Uint8Array | ArrayBuffer): BinaryEnvelope | null {
  const view0 = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  if (view0.byteLength < BINARY_PREFIX_BYTES) return null;

  const view = new DataView(view0.buffer, view0.byteOffset, view0.byteLength);
  const jsonLength = view.getUint32(0, true);
  const tailOffset = BINARY_PREFIX_BYTES + jsonLength;
  if (tailOffset > view0.byteLength) return null;

  let json: string;
  try {
    // 非法 UTF-8 会被替换成 U+FFFD，随后 `JSON.parse` 必然失败 ⇒ 仍然被下面挡住
    json = new TextDecoder('utf-8').decode(view0.subarray(BINARY_PREFIX_BYTES, tailOffset));
  } catch {
    return null;
  }

  const tail = tailOffset < view0.byteLength ? view0.subarray(tailOffset) : null;
  return { json, tail };
}
