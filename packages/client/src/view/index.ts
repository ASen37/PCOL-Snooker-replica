export * from './fpc.js';
export * from './gview.js';
export * from './balls.js';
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
 * - ui/              Menu / HUD / PowerBar / ScoreBar / RoundIndicator
 *                    ⚠️ UI 层决议（docs/10 §10.1 O1）：**暂不引入前端框架**。
 *                    原版 UI 是手写 DOM + index.css（15 KB），可原样复用，
 *                    只把点击事件改为发 WebSocket 消息。等联机 UI 真的长出来再评估。
 */
