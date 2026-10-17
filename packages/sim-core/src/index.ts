/**
 * @pcol/sim-core
 *
 * PCOL - SNOOKER 复刻工程的**物理内核 + 规则 + 数据**。
 *
 * ## 依赖红线（docs/10 §1.3）
 *
 * 本包**零渲染依赖**，服务端与客户端共用：
 * - `tsconfig.json` 的 `lib` **故意不含 `DOM`** —— 误用 `window`/`document` 会编译期报错
 * - **严禁**依赖 `babylonjs` 或任何渲染库（渲染属于 `@pcol/client`）
 *
 * 这条红线是「物理内核可纯搬运」的前提：逆向核验已确认原版物理与渲染完全解耦
 * （`1.chunk.js` 内 `BABYLON` 符号出现 0 次，docs/10 §4.2）。
 *
 * ## 架构定位（docs/10 §1.2）
 *
 * ```
 *   packages/server ──┐
 *                     ├──> packages/sim-core   ← 本包
 *   packages/client ──┘
 * ```
 *
 * - **服务端**：跑权威物理与规则，产出关键帧 Trace 广播
 * - **客户端**：只用 `predict()` 画瞄准线（结果仅显示，不作为权威）；
 *   并消费服务端下发的 Trace 做插值播放
 *
 * ## 与原版的对应关系
 *
 * | 本包模块 | 原版类（docs/04 §3.6） |
 * |---|---|
 * | `physics/body` | `ri` 刚体、`ai` 球刚体、`oi` 多面体刚体 |
 * | `physics/contact` | `Ui` 接触、SS/SP/Tip |
 * | `physics/solver` | `Ei` 求解器、`qi` 岛、`Wi` 岛管理器 |
 * | `physics/ccd` | `ji` CCD 待处理栈 |
 * | `physics/predictor` | `Ci` 轨迹预测上下文 |
 * | `physics/World` | `hi` 碰撞体世界 |
 * | `rules` | `ue`/`he` 规则（`std-sno`） |
 * | `ai` | `Es` AI 玩家控制器 |
 * | `data` | webpack 模块 96 的球位/台面常量 |
 * | `rng` | ⚠️ **新增件**（替代 15 处 `Math.random`） |
 * | `trace` | ⚠️ **新增件**（关键帧，替代原版 `ws`/MovieClip 回放） |
 */

export * from './math/index.js';
export * from './physics/index.js';
export * from './rules/index.js';
export * from './data/index.js';
export * from './ai/AIController.js';
export * from './params.js';
export * from './rng.js';
export * from './trace.js';
export * from './shot.js';
export * from './stick.js';

// ---- M3-1 新增（插件口径，docs/07 §8.2 决定判据以插件为准）----
//
// ⚠️ 这三个模块**没有**挂进 `physics/index.ts` / `rules/index.ts` 的 barrel：
//    那两个文件不在本轮的允许改动清单里。功能上等价（包入口一样能取到），
//    后续若要把它们并入各自的 barrel，只需把那两行搬过去即可。
export * from './physics/ShotLog.js';
export * from './physics/pocketGeometry.js';
export * from './rules/masks.js';
export * from './rules/fouls.js';
export * from './rules/ballView.js';
export * from './rules/geometry.js';
export * from './rules/respot.js';

// ---- M3-2b 新增（M3 的最后一轮：跳球判定 / 核心裁定 / 局状态机）----
export * from './rules/jump.js';
export * from './rules/adjudicate.js';
export * from './rules/state.js';

// ---- T7 新增（手中球摆位：服务端与客户端共用**同一份**校验）----
//
// 为什么在这一层导出（而不是先挂进 `rules/index.ts`）：`rules/index.ts` 不在 T7 的
// 允许改动清单里；包里已有先例（见上面 M3-1 那段注释），包入口一样能取到。
//
// ⚠️ 别把这一行删掉当成「整理 import」：`client/src/view/placeBall.ts` 是**薄 re-export**，
//    删了它 = 客户端摆位的全部逻辑消失（服务端的 PLACE_BALL 校验也一起没了）。
export * from './rules/placeBall.js';

/** 内核版本标识，随协议协商一起上报 */
export const SIM_CORE_VERSION = '0.0.0';
