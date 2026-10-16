/**
 * 「母球瞄袋口出现 V 形反射轨迹」的回归。
 *
 * ## 原版是什么
 *
 * 原版预测回调（`1.pretty.js` @9445）只跳过 `bj.ground`——**袋道接触照样记为撞击**：
 * 瞄正中袋 p0.5 的活靶（`tools/predict_pocket_probe.py`）显示原版 `impactOccured=true`，
 * p1 记在袋口 (0, 0.897, 0.978)。但原版的「撞后路线」**不显形**，靠的是三个叠加的
 * 偶然因素：① `lowestBoundY=0.6033`，球深深掉进袋道（cue.y 掉到 0.5609）；
 * ② 袋道网格不对称，球获横向漂移 vx≈0.058，seg[2] 方向被旋成 (0.994, −0.107)；
 * ③ 台面遮罩白区只到 z≤0.922，0.6 m 的线被裁掉约 80%。
 *
 * ## 我们错在哪
 *
 * 复刻版网格对称：球撞袋道斜面后原路弹回，且 `lowestBoundY=0.88`（刻意偏离，
 * 见 World.ts 文档）把球停在**p1 后方 5 mm** ⇒ seg[2] 方向直指台面 (0, −1)，
 * 0.27 m 整条落在台面内 ⇒ 瞄准 overlay 画出假的「母球反射轨迹」（V 形）。
 *
 * ## 修复
 *
 * `World.makePredictorCallback`：袋口区域（pocket 颚 / tunnel 袋道 / end 袋底）
 * 接触不记为撞击（球正在进袋，不存在「撞后路线」）。球继续下坠，被
 * `checkOutOfBounds` 判出界停用，`impactOccured` 保持 false ⇒ overlay 走
 * 「没撞到」分支只画 seg[0] 进袋线。原版 `syncPrediction` 对此分支的绘制逻辑
 * 逐字保留（aimOverlay 状态机 ①）。
 *
 * 代价（可接受）：擦袋口颚弹出这类「接触袋口区域又回台面」的球，撞后不再画
 * 折线，只画一条 p0→末位置的直线——原版这种情况同样依赖偶然因素显形，
 * 行为本就未定义；普通库边（sidehard/sidesoft，无 pocket 标记）不受影响。
 */
import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { getParams } from '../src/params.js';
import type { CollisionMeshJson } from '../src/physics/meshLoader.js';
import { createCueOnlyWorld } from '../src/physics/setup.js';
import { buildStrokeVars } from '../src/shot.js';

const mesh = meshJson as CollisionMeshJson;

/** 朝 +Z（中袋方向）的击球参数 */
function shot(power: number, overrides: Record<string, number> = {}) {
  return { aimYaw: Math.PI / 2, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

describe('瞄袋口的预测（V 形反射轨迹修复）', () => {
  it('母球直进中袋：袋道接触不记为撞击，没有「撞后路线」', () => {
    const world = createCueOnlyWorld(mesh, 0, 0);
    const cue = world.balls[0];
    const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5)));

    // 修复前：袋口颚接触触发 impactOccured，p1 记在袋口，球被弹回停在 p1 后方，
    // overlay 于是从 p1 朝台面画出 0.27 m 的假反射线。
    expect(ctx.impactOccured).toBe(false);
    expect(ctx.hasImpactTarget).toBe(false);

    // 球确实进袋了（没有弹回台面）：停在袋口深处、低于台面高度。
    expect(Math.abs(ctx.cue.x)).toBeLessThan(0.05);
    expect(ctx.cue.z).toBeGreaterThan(0.95);
    const tableY = 0.88; // PLAY_AREA 台面高度（球心静止 = 台面 + 半径）
    expect(ctx.cue.y).toBeLessThan(tableY + getParams().ball.radius);
  });
});
