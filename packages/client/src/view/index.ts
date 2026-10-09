export * from './fpc.js';
export * from './fpcInput.js';
export * from './gview.js';
export * from './hud.js';
export * from './localMatch.js';
export * from './aimOverlay.js';
export * from './balls.js';
export * from './ballShadows.js';
export * from './sceneBeautify.js';
export * from './tableMaterials.js';
export * from './stick.js';

/**
 * M1-2 / M4a 之后仍未实现的视图模块
 *
 * - materials/       MaterialFactory（PcolCarpetMaterial / PcolDyIBLMaterial 的装配）
 * - ui/              Menu / ScoreBar 的完整版（原版菜单/难度选择/房间列表）
 *                    ⚠️ UI 层决议（docs/10 §10.1 O1）：**不引入前端框架**。
 *                    M4a 的 HUD 已按同一决议用 DOM 实现（`view/hud.ts` + `src/hud.css`）。
 * - 关键帧播放器       `GView.applyFrame()` 仍抛「未实现」——它要等服务端下发
 *                    `Trace`（docs/10 §7.2），M4b 落地。
 * - planebatch       `aimOverlay.ts` 现在是**简化版**（两条 `LinesMesh`）；
 *                    原版方案是 `table2d` 批处理 + `planebatch` 着色器，
 *                    见 docs/10 §23.5 与 `assets/shader/planebatch.*.fx`。
 */
