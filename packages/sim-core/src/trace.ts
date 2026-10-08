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
 * ⚠️ TODO(M4b)：实现。要求是**确定性**哈希（同样的球位 → 同样的字符串），
 *    不能用 `Date.now` 或随机数参与。建议对每球的 position 做定点化后拼接再哈希。
 */
export function computeStateHash(_trace: Trace): string {
  throw new Error('computeStateHash 尚未实现（M4b）');
}

/** 估算 Trace 的字节数（用于带宽预算，docs/10 §5.2 估算一杆约 25–40 KB） */
export function traceByteLength(trace: Trace): number {
  return trace.data.byteLength + trace.events.length * 24 + 64;
}
