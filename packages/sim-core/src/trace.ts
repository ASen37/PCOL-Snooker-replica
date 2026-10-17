/**
 * 关键帧 Trace：一杆的完整运动记录。
 *
 * ⚠️ 这是本复刻工程相对原版的**新增件**（docs/10 §7.2）。
 *
 * 用途（docs/10 §5.2）：
 * 服务端权威模型下，服务端跑完物理后把**关键帧**下发给客户端，
 * 客户端只做插值播放，**不参与任何判定**。这一份数据同时天然就是：
 * - 联机的同步载荷
 * - 回放格式（原版 `MovieClip` / `Track` / `Timeline` 的替代，docs/09 §4.2 的未知项由此自定）
 * - 复盘/调试工具的数据源
 *
 * 精度约定（docs/10 §7.5，非常重要）：
 * - 服务端**模拟状态**用 `number`（Float64）
 * - 序列化/快照要求**逐位一致**
 * - 但**发往客户端的关键帧可以用 Float32**，因为它只用于渲染插值，
 *   ⚠️ 不要把「回放必须逐位精确」当成需求——那是把渲染层要求误加到权威层。
 */

/** 每帧每球的分量数：位置 xyz + 四元数 xyzw 压缩为 3 个（轴角近似） */
export const FRAME_COMPONENTS_PER_BALL = 6;

/** 一帧记录的球数（全部 22 个球；后续可优化为只发移动中的球，见 docs/10 §10.1 O3） */
export const BALLS_PER_FRAME = 22;

/** 关键帧事件类型 */
export const TraceEventType = {
  /** 母球首次击中目标球 */
  FIRST_KISS: 'FIRST_KISS',
  /** 球入袋 */
  POTTED: 'POTTED',
  /** 球撞库边 */
  CUSHION: 'CUSHION',
  /** 球飞出台面 */
  OFF_TABLE: 'OFF_TABLE',
  /** 全部球停止 */
  SLEEP_ALL: 'SLEEP_ALL',
} as const;

export type TraceEventTypeValue = (typeof TraceEventType)[keyof typeof TraceEventType];

/**
 * 事件。
 *
 * ⚠️ 设计要点（docs/10 §7.2）：客户端 UI（犯规提示、入袋动画、音效）
 * **不需要自己判定**，直接照播这些事件即可。这避免了「客户端与服务端判定不一致」这一整类 bug。
 */
export interface TraceEvent {
  /** 事件发生在第几帧 */
  frame: number;
  type: TraceEventTypeValue;
  /** 涉及的球号列表 */
  ballNumbers: number[];
}

/** 一杆的完整记录 */
export interface Trace {
  /** 一杆的单调序号 */
  shotSeq: number;
  /** 本杆使用的随机种子（供回放复现，docs/10 §5.3） */
  seed: number;
  /** 总帧数 */
  frames: number;
  /**
   * 逐帧球位数据。
   * 长度 = frames × BALLS_PER_FRAME × FRAME_COMPONENTS_PER_BALL
   */
  data: Float32Array;
  /** 事件列表 */
  events: TraceEvent[];
  /**
   * 终局状态哈希。
   * ⚠️ 这**不是**确定性要求，只是**一致性哨兵**——
   *    客户端播完后比对，不匹配说明播放器有 bug（docs/10 §7.2）。
   */
  stateHash: string;
}

/** 新建一个空的 Trace 缓冲 */
export function createTrace(shotSeq: number, seed: number, frames: number): Trace {
  return {
    shotSeq,
    seed,
    frames,
    data: new Float32Array(frames * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL),
    events: [],
    stateHash: '',
  };
}

/** 写入某帧某球的数据 */
export function writeBallFrame(
  trace: Trace,
  frame: number,
  ballIndex: number,
  px: number, py: number, pz: number,
  qx: number, qy: number, qz: number,
): void {
  const base =
    (frame * BALLS_PER_FRAME + ballIndex) * FRAME_COMPONENTS_PER_BALL;
  trace.data[base] = px;
  trace.data[base + 1] = py;
  trace.data[base + 2] = pz;
  trace.data[base + 3] = qx;
  trace.data[base + 4] = qy;
  trace.data[base + 5] = qz;
}

/** 读取某帧某球的数据（写入 out 数组，避免分配） */
export function readBallFrame(
  trace: Trace,
  frame: number,
  ballIndex: number,
  out: Float32Array,
): void {
  const base =
    (frame * BALLS_PER_FRAME + ballIndex) * FRAME_COMPONENTS_PER_BALL;
  for (let i = 0; i < FRAME_COMPONENTS_PER_BALL; i++) {
    out[i] = trace.data[base + i]!;
  }
}

/**
 * 计算终局状态哈希。
 *
 * ⚠️ 这**不是**确定性要求，只是**一致性哨兵**（docs/10 §7.2）：
 *    客户端播完关键帧后自己算一遍，和服务端给的比——不匹配说明**播放器**有 bug。
 *
 * ## 口径
 *
 * - 只吃**最后一帧**的球位（`Trace.data` 的尾部），不看中间过程；
 * - 位置**定点化到 0.01 mm**（1e-5 m）再哈希：Float32 本身只有 ~1e-7 相对精度，
 *   用原始位模式去比会把「渲染层的舍入」误判成不一致；
 * - 未启用的球（`active === false`，写帧时是 `NaN`）统一记成一个哨兵值，
 *   这样「哪颗球被打了」也进了哈希；
 * - **不用** `Date.now` / 随机数（docs/10 §5.3）。
 *
 * @returns 16 位十六进制字符串（两路 FNV-1a 拼起来，够 64 bit 的抗碰撞）
 */
export function computeStateHash(trace: Trace): string {
  const frame = trace.frames - 1;
  const base = frame >= 0 ? frame * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL : -1;

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;

  const mix = (value: number): void => {
    const v = value | 0;
    h1 = Math.imul(h1 ^ (v & 0xff), 0x01000193);
    h1 = Math.imul(h1 ^ ((v >>> 8) & 0xff), 0x01000193);
    h1 = Math.imul(h1 ^ ((v >>> 16) & 0xff), 0x01000193);
    h1 = Math.imul(h1 ^ ((v >>> 24) & 0xff), 0x01000193);
    h2 = Math.imul(h2 + v, 0x85ebca6b) ^ (h2 >>> 13);
  };

  // 未启用球的下标集合也要进哈希（否则「少了一颗球」不会被发现）
  let activeMask = 0;
  for (let i = 0; i < BALLS_PER_FRAME; i++) {
    if (base < 0 || Number.isNaN(trace.data[base + i * FRAME_COMPONENTS_PER_BALL])) continue;
    activeMask |= 1 << i;
  }
  mix(activeMask);
  mix(trace.frames);

  if (base >= 0) {
    for (let i = 0; i < BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL; i++) {
      const value = trace.data[base + i];
      if (Number.isNaN(value)) {
        mix(-0x7fffffff);
        continue;
      }
      mix(Math.round(value * 1e5));
    }
  }

  const u1 = h1 >>> 0;
  const u2 = h2 >>> 0;
  return u1.toString(16).padStart(8, '0') + u2.toString(16).padStart(8, '0');
}

/** 估算 Trace 的字节数（用于带宽预算，docs/10 §5.2） */
export function traceByteLength(trace: Trace): number {
  // 与 `encodeTrace` 的布局一致：24 字节头 + hash + 事件 + 帧数据
  return (
    TRACE_HEADER_BYTES +
    asciiByteLength(trace.stateHash) +
    trace.events.reduce((sum, e) => sum + TRACE_EVENT_HEADER_BYTES + e.ballNumbers.length, 0) +
    trace.data.byteLength
  );
}

// ---------------------------------------------------------------- 录制器

/** 录制器需要的「球」的最小形态（结构类型，避免 trace 依赖物理层的具体类） */
export interface TraceBallLike {
  readonly number: number;
  readonly active: boolean;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  /** 轴角（rotation vector），与 `BallBody.orientation` 同源 */
  readonly orientation: { readonly x: number; readonly y: number; readonly z: number };
}

export interface TraceRecorderOptions {
  shotSeq: number;
  seed: number;
  /** 预估帧数（不够会自动翻倍扩容） */
  expectedFrames?: number;
  /** 帧数上限（超过就停止录制，防止异常一杆吃满内存） */
  maxFrames?: number;
}

/** 默认帧数上限：60 fps × 60 s——真实一杆 4.6–9.0 s，留 6 倍余量 */
export const TRACE_MAX_FRAMES = 3600;

/**
 * 关键帧录制器（T3）。
 *
 * 用法（服务端权威模拟里就这么用）：
 * ```ts
 * const rec = new TraceRecorder({ shotSeq, seed });
 * rec.recordFrame(world.balls);          // 击球前的起始帧
 * while (!world.allAsleep) { world.step(dt); rec.recordFrame(world.balls); }
 * rec.recordEvent('SLEEP_ALL', []);
 * const trace = rec.finish();
 * ```
 *
 * ⚠️ 每帧必须**记满 22 颗球**（`BALLS_PER_FRAME`）：球数不足会补空位。
 *    未启用（落袋/出界）的球写成 `NaN`，播放器据此隐藏——比再加一条位掩码省得多。
 */
export class TraceRecorder {
  private data: Float32Array;
  private readonly events: TraceEvent[] = [];
  private frames = 0;
  private readonly shotSeq: number;
  private readonly seed: number;
  private readonly maxFrames: number;

  constructor(options: TraceRecorderOptions) {
    this.shotSeq = options.shotSeq;
    this.seed = options.seed;
    this.maxFrames = options.maxFrames ?? TRACE_MAX_FRAMES;
    const capacity = Math.max(16, options.expectedFrames ?? 512);
    this.data = new Float32Array(capacity * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL);
  }

  /** 已录制的帧数 */
  get frameCount(): number {
    return this.frames;
  }

  /** 是否已经吃满帧数上限（调用方应当停止物理循环并告警） */
  get isFull(): boolean {
    return this.frames >= this.maxFrames;
  }

  /** 录一帧（`balls` 的顺序必须与 `World.balls` 一致） */
  recordFrame(balls: readonly TraceBallLike[]): void {
    if (this.frames >= this.maxFrames) return;
    if (this.frames * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL >= this.data.length) {
      this.grow();
    }
    const frame = this.frames;
    const stride = BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL;
    const base = frame * stride;

    for (let i = 0; i < BALLS_PER_FRAME; i++) {
      const ball = balls[i];
      const offset = base + i * FRAME_COMPONENTS_PER_BALL;
      if (!ball || !ball.active) {
        // NaN 哨兵：这颗球此刻不在台面上
        this.data.fill(Number.NaN, offset, offset + FRAME_COMPONENTS_PER_BALL);
        continue;
      }
      this.data[offset] = ball.position.x;
      this.data[offset + 1] = ball.position.y;
      this.data[offset + 2] = ball.position.z;
      this.data[offset + 3] = ball.orientation.x;
      this.data[offset + 4] = ball.orientation.y;
      this.data[offset + 5] = ball.orientation.z;
    }
    this.frames = frame + 1;
  }

  /** 记一条事件，挂在**最近一帧**上 */
  recordEvent(type: TraceEventTypeValue, ballNumbers: readonly number[] = []): void {
    if (this.frames === 0) return;
    this.events.push({ frame: this.frames - 1, type, ballNumbers: [...ballNumbers] });
  }

  /** 收尾：截断数据、算 `stateHash`，返回只读产物 */
  finish(): Trace {
    const frames = this.frames;
    const stride = BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL;
    const data =
      frames === 0 ? new Float32Array(0) : this.data.slice(0, frames * stride);
    const trace: Trace = {
      shotSeq: this.shotSeq,
      seed: this.seed,
      frames,
      data,
      events: this.events.slice(),
      stateHash: '',
    };
    trace.stateHash = computeStateHash(trace);
    return trace;
  }

  private grow(): void {
    const next = new Float32Array(this.data.length * 2);
    next.set(this.data);
    this.data = next;
  }
}

// ---------------------------------------------------------------- 二进制序列化

/**
 * 二进制布局（D2 的 (c) 案：单个自描述 payload，docs/17 §7.1）。
 *
 * ```
 * 偏移  长度            内容
 * 0     4               magic 'PCT1'
 * 4     1               formatVersion（首版 1）
 * 5     1               ballCount（22）
 * 6     2               frames（uint16）
 * 8     4               shotSeq（uint32）
 * 12    4               seed（uint32）
 * 16    4               eventCount（uint32）
 * 20    4               hashLen（uint32，ASCII 字节数）
 * 24    hashLen         stateHash（ASCII hex）
 * …     events[]        每条 { frame:u16, type:u8, ballCount:u8, balls:u8[ballCount] }
 * …     frames×22×6     Float32 小端
 * ```
 *
 * ⚠️ **小端固定**（不跟随宿主字节序）：抓包/跨机器复现时不至于「同一份数据两种解释」。
 * ⚠️ `stateHash` 限定 ASCII（本工程由 `computeStateHash` 产出十六进制），
 *    因此不需要 `TextEncoder`——`sim-core` 必须同构，不能用 DOM/Node 专有 API。
 */
const TRACE_MAGIC = 0x50_43_54_31; // 'PCT1'
export const TRACE_FORMAT_VERSION = 1;
export const TRACE_HEADER_BYTES = 24;
export const TRACE_EVENT_HEADER_BYTES = 4;

/** 事件类型 ↔ 序列化用的 u8（顺序即协议，**只能追加不能重排**） */
const EVENT_TYPES: readonly TraceEventTypeValue[] = [
  TraceEventType.FIRST_KISS,
  TraceEventType.POTTED,
  TraceEventType.CUSHION,
  TraceEventType.OFF_TABLE,
  TraceEventType.SLEEP_ALL,
];

function asciiByteLength(text: string): number {
  return text.length;
}

/** 序列化一杆的关键帧 */
export function encodeTrace(trace: Trace): Uint8Array {
  const hash = trace.stateHash;
  const eventsBytes = trace.events.reduce(
    (sum, e) => sum + TRACE_EVENT_HEADER_BYTES + e.ballNumbers.length,
    0,
  );
  const total = TRACE_HEADER_BYTES + hash.length + eventsBytes + trace.data.byteLength;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, TRACE_MAGIC, false); // magic 用大端写死，抓包一眼能认出
  view.setUint8(4, TRACE_FORMAT_VERSION);
  view.setUint8(5, BALLS_PER_FRAME);
  view.setUint16(6, trace.frames, true);
  view.setUint32(8, trace.shotSeq, true);
  view.setUint32(12, trace.seed, true);
  view.setUint32(16, trace.events.length, true);
  view.setUint32(20, hash.length, true);

  let offset = TRACE_HEADER_BYTES;
  for (let i = 0; i < hash.length; i++) bytes[offset + i] = hash.charCodeAt(i) & 0x7f;
  offset += hash.length;

  for (const event of trace.events) {
    view.setUint16(offset, event.frame, true);
    const typeIndex = EVENT_TYPES.indexOf(event.type);
    view.setUint8(offset + 2, typeIndex < 0 ? 0xff : typeIndex);
    view.setUint8(offset + 3, event.ballNumbers.length);
    offset += TRACE_EVENT_HEADER_BYTES;
    for (const ballNumber of event.ballNumbers) {
      view.setUint8(offset, ballNumber & 0xff);
      offset += 1;
    }
  }

  // 帧数据：逐 float32 写成小端（不假设宿主字节序）
  const stride = BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL;
  for (let i = 0; i < trace.frames * stride; i++) {
    view.setFloat32(offset, trace.data[i], true);
    offset += 4;
  }

  return bytes;
}

/** 反序列化；格式非法返回 `null`（调用方应把它当作协议错误） */
export function decodeTrace(bytes: Uint8Array): Trace | null {
  if (bytes.byteLength < TRACE_HEADER_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== TRACE_MAGIC) return null;
  const version = view.getUint8(4);
  if (version !== TRACE_FORMAT_VERSION) return null;
  if (view.getUint8(5) !== BALLS_PER_FRAME) return null;

  const frames = view.getUint16(6, true);
  const shotSeq = view.getUint32(8, true);
  const seed = view.getUint32(12, true);
  const eventCount = view.getUint32(16, true);
  const hashLen = view.getUint32(20, true);

  let offset = TRACE_HEADER_BYTES;
  if (offset + hashLen > bytes.byteLength) return null;
  let hash = '';
  for (let i = 0; i < hashLen; i++) hash += String.fromCharCode(bytes[offset + i] & 0x7f);
  offset += hashLen;

  const events: TraceEvent[] = [];
  for (let i = 0; i < eventCount; i++) {
    if (offset + TRACE_EVENT_HEADER_BYTES > bytes.byteLength) return null;
    const frame = view.getUint16(offset, true);
    const typeIndex = view.getUint8(offset + 2);
    const ballCount = view.getUint8(offset + 3);
    offset += TRACE_EVENT_HEADER_BYTES;
    if (offset + ballCount > bytes.byteLength) return null;
    const ballNumbers: number[] = [];
    for (let b = 0; b < ballCount; b++) ballNumbers.push(view.getUint8(offset + b));
    offset += ballCount;
    const type = EVENT_TYPES[typeIndex];
    if (!type) return null;
    events.push({ frame, type, ballNumbers });
  }

  const stride = BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL;
  const expected = stride * frames * 4;
  if (offset + expected !== bytes.byteLength) return null;

  const data = new Float32Array(frames * stride);
  for (let i = 0; i < frames * stride; i++) {
    data[i] = view.getFloat32(offset + i * 4, true);
  }

  return { shotSeq, seed, frames, data, events, stateHash: hash };
}

