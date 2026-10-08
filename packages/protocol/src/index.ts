/**
 * @pcol/protocol
 *
 * PCOL 复刻工程的网络协议包：消息定义 + 编解码。
 *
 * ## 为什么单独成包
 *
 * 服务端与客户端都要用同一套消息类型。若让 client 依赖 server，
 * 依赖方向就错了（客户端不该依赖服务端实现），而且会把 `ws` 之类的
 * Node 专有依赖拖进浏览器构建。所以协议独立成包，两端都依赖它。
 *
 * ```
 *   packages/server ──┬──> @pcol/protocol
 *   packages/client ──┘
 *   packages/server ─────> @pcol/sim-core
 *   packages/client ─────> @pcol/sim-core   （仅用 predict 画瞄准线）
 * ```
 *
 * ## 同步模型（docs/10 §5.2）
 *
 * **服务端权威 + 关键帧回放**，不做确定性帧同步：
 *
 * ```
 * 客户端                          服务端
 *   │  ← WELCOME / ROOM_STATE ────┤
 *   │  ───── SHOT {语义参数} ────→ │  ① 校验轮次/球在手中/D 区
 *   │                              │  ② rng = seeded(shotSeq)
 *   │                              │  ③ 跑物理至全部球停止
 *   │                              │  ④ 记录关键帧 Trace
 *   │  ←── SHOT_RESULT {trace} ────┤
 *   └─ 关键帧插值播放 + 事件驱动 UI
 * ```
 */

export * from './messages.js';
export * from './codec.js';
