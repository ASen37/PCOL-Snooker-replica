/**
 * 预测期碰撞掩码的回归（「母球行进轨迹指向袋口时形变」的**真根因**）。
 *
 * ## 原版是什么
 *
 * 原版 `onImpact` 里写死 `collisionMask = 12`，而它的碰撞判据是**「跳过表」**：
 * `if (a.collisionGroup & b.collisionMask) skip`（`1.pretty.js` @7214 / @7280）
 * ⇒ 12 = 跳过 `side | tunnel` ⇒ **只碰台面**：母球撞完继续在台面上滚。
 *
 * ## 我们错在哪
 *
 * 我们的判据是**「包含表」**（`World.detectContacts`：
 * `if ((group.collisionGroup & ball.collisionMask) === 0) continue`）
 * ⇒ 照抄 12 变成「只碰 `side | tunnel`、**忽略台面**」= **语义正好反了**。
 * 后果：预测期母球撞完就**穿布下坠**，被判定出界，撞后那一段轨迹整条跑偏
 * —— 这就是主人看到的「指向袋口时轨迹形变」。
 *
 * ## 真靶（子代理直接调原版线上 `Simulator.predict`，同一初始位形）
 *
 * 母球 `(0.2, 0)`、瞄向 `(0.4589, −0.9659)`：
 *
 * | | 末位置 `cue.y` | `cueVSq` |
 * |---|---|---|
 * | 原版 | **0.9062**（= 台面 + 半径，还在滚） | 2.075 |
 * | 我们（掩码 = 12） | **0.8798**（< 0.88 = 穿到布下面） | 6.28 |
 * | 我们（掩码 = ground） | **0.9063** ✅ | **2.0658** ✅ |
 */
import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { getParams } from '../src/params.js';
import type { CollisionMeshJson } from '../src/physics/meshLoader.js';
import { createCueOnlyWorld } from '../src/physics/setup.js';
import { buildStrokeVars } from '../src/shot.js';

const mesh = meshJson as CollisionMeshJson;

/** 朝 +X 方向的击球参数 */
function shot(power: number, overrides: Record<string, number> = {}) {
  return { aimYaw: 0, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

describe('预测期碰撞掩码（「指向袋口形变」真根因回归）', () => {
  it('瞄袋口方向：母球撞后仍在台面上滚，且 cueVSq 与原版同量级', () => {
    // 原版活靶的同一初始位形：母球 (0.2, 0)、瞄向 (0.4589, −0.9659)
    const world = createCueOnlyWorld(mesh, 0.2, 0);
    const cue = world.balls[0];
    const yaw = Math.atan2(-0.9659, 0.4589);
    const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: yaw })));

    // 撞到了（否则这条用例没在测「撞后」那段）
    expect(ctx.impactOccured).toBe(true);

    const ballRadius = getParams().ball.radius;
    const tableY = 0.88; // PLAY_AREA 的台面高度（球心静止 = 台面 + 半径）

    // ① 母球不许穿到布下面去（改前 cue.y = 0.8798 < 0.88 + R）
    expect(ctx.cue.y).toBeGreaterThan(tableY + ballRadius - 1e-3);
    // ② 撞后速度平方与原版同量级（改前 6.28 = 原版 2.075 的 3 倍）
    expect(ctx.cueVSq).toBeLessThan(3);
    expect(ctx.cueVSq).toBeGreaterThan(1);
  });
});
