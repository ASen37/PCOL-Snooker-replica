export * from './connection.js';
export * from './tracePlayer.js';

/**
 * TODO(M4a)：待实现的联机模块
 *
 * - predictiveLine.ts   瞄准预测线的本地计算
 *
 *   ⚠️ 架构约束（docs/10 §7.4）：轨迹预测器**可以留在客户端**——
 *   它只读本地已知球位（来自 GAME_STATE），算出预测线仅用于显示，算完即丢弃，
 *   不影响权威状态，因此不破坏「服务端权威」模型。
 *   但**绝不能**把预测结果当作真实结果渲染到球位上。
 *
 *   客户端的预测需要 `@pcol/sim-core` 的 `World.predict()`，
 *   这是 client 唯一使用内核的场景。
 */
