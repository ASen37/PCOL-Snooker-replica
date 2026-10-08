export * from './fpc.js';
export * from './gview.js';

/**
 * TODO(M1/M4a)：待实现的视图模块
 *
 * - camera/          第一人称/第三人称相机的 Babylon 实现
 * - materials/       MaterialFactory（PcolCarpetMaterial / PcolDyIBLMaterial 的装配）
 * - ui/              Menu / HUD / PowerBar / ScoreBar / RoundIndicator
 *                    ⚠️ UI 层决议（docs/10 §10.1 O1）：**暂不引入前端框架**。
 *                    原版 UI 是手写 DOM + index.css（15 KB），可原样复用，
 *                    只把点击事件改为发 WebSocket 消息。等联机 UI 真的长出来再评估。
 * - shaders/         planebatch / powerview 的 .fx 加载与 uniform 绑定
 *                    （docs/05 §5 给出了完整接入流程）
 */
