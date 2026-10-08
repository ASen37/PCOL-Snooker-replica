export * from './fpc.js';
export * from './gview.js';
export * from './balls.js';
export * from './ballShadows.js';
export * from './sceneBeautify.js';
export * from './tableMaterials.js';
export * from './stick.js';

/**
 * TODO(M1-2 / M4a)：待实现的视图模块
 *
 * - materials/       MaterialFactory（PcolCarpetMaterial / PcolDyIBLMaterial 的装配）
 * - lights/          PcolLightProbeManager（30 探针球谐插值）
 * - shaders/         planebatch / powerview 的 .fx 加载与 uniform 绑定
 *                    （docs/05 §5 给出了完整接入流程）
 *                    ⚠️ **球阴影不需要它**：那些平面在原版里是 `table2d` 批处理的子项，
 *                    本工程已用 `StandardMaterial` 等价复刻（`view/ballShadows.ts`）。
 *                    `planebatch` 将来只为**力度条 / 准星 / respot 图标**引入。
 * - ui/              Menu / HUD / PowerBar / ScoreBar / RoundIndicator
 *                    ⚠️ UI 层决议（docs/10 §10.1 O1）：**暂不引入前端框架**。
 *                    原版 UI 是手写 DOM + index.css（15 KB），可原样复用，
 *                    只把点击事件改为发 WebSocket 消息。等联机 UI 真的长出来再评估。
 */
