/**
 * 「瞄袋口」的预测语义回归 —— 假反射线（V 形）与轨迹摇摆两个问题的共同归宿。
 *
 * ## 原版是什么（`1.pretty.js` @9444 逐字）
 *
 * 原版预测回调**只跳过 `bj.ground`**——袋口颚/袋道/袋底接触**照样记为撞击**：
 * `p1` = 首次接触位置，瞄准线 seg[0] 终点因此**恒为「首次接触点」**，随杆角连续变化。
 * 原版「撞后路线」（seg[2]）在这种球上基本不可见，靠两个**偶然因素**：
 * ① 袋道网格不对称（球撞袋道后获横向漂移，线被旋到沿颚切向）；
 * ② 台面遮罩把大部分线段裁掉。原版**没有**显式过滤。
 *
 * ## 本工程的演化（如实记录）
 *
 * 1. **2026-11 第一版修复**（主人报「V 形反射轨迹」）：把袋口区域接触**跳过不记撞击**。
 *    假反射线消失了，但引入了新回归（主人报「瞄顶袋微转杆角 ⇒ 轨迹摇摆」）：
 *    seg[0] 终点变成球的**最终位置**——在「进袋 vs 擦颚弹回」边界上随杆角**跳变**，
 *    且跳变量是「袋内 vs 台面」级别（0.5 m 以上），视觉上就是剧烈摇摆。
 * 2. **2026-11 第二版修复**（本文件）：**回退跳过**，恢复原版「袋口接触记为撞击」
 *    （p1 连续），同时把原版那两个偶然因素换成**显式等价物**：
 *    - `PredictionCtx.pocketEntry`：袋口区域接触打标记；
 *    - `onPredictionEnd`：`pocketEntry`（或球已掉出台面被停用）⇒ `cue ← p1`、
 *      `cueVSq ← 0` ⇒ 撞后段长度 `min(.5·|cue−p1|²+.5·cueVSq, maxTime−a) = 0` ⇒ seg[2] 隐藏。
 *
 *    本工程网格**对称**，球撞颚后按入射角原路弹回——不显式压掉的话撞后路线会
 *    成为画回台面的假反射线（第一版修复想消掉的东西）。
 *
 * ## 为什么「压掉」是对的
 *
 * 球进了袋（或擦到袋口区域）之后，「母球撞后还能走多远」对玩家**没有意义**——
 * 原版干脆也不可见。真正被玩家读到的信息是「这杆进袋/擦袋」，由 seg[0] 终点
 * （= p1，首次接触点）承载；它必须随杆角**连续**（本文件第二个用例直接钉死）。
 */
import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { getParams } from '../src/params.js';
import type { CollisionMeshJson } from '../src/physics/meshLoader.js';
import { createCueOnlyWorld } from '../src/physics/setup.js';
import { buildStrokeVars } from '../src/shot.js';

const mesh = meshJson as CollisionMeshJson;

/** 击球参数（`aimYaw`：0 = +X，π/2 = +Z） */
function shot(power: number, overrides: Record<string, number> = {}) {
  return { aimYaw: Math.PI / 2, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

/** 瞄准线的「母球路线终点」：撞到东西 = p1（首次接触点），否则 = 最终位置 */
function endpoint(ctx: { impactOccured: boolean; p1: { x: number; z: number }; cue: { x: number; z: number } }) {
  return ctx.impactOccured ? ctx.p1 : ctx.cue;
}

const TABLE_Y = 0.88; // 台面高度（球心静止 = 台面 + 半径 ≈ 0.9062）

describe('瞄袋口的预测', () => {
  it('母球直进中袋：撞后路线被显式压掉，绝不画回台面', () => {
    const world = createCueOnlyWorld(mesh, 0, 0);
    const cue = world.balls[0];
    const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5)));

    // 没有撞到任何**球**
    expect(ctx.hasImpactTarget).toBe(false);

    if (ctx.impactOccured) {
      // 撞击发生在袋口区域（颚或袋道）⇒ 触发显式压制
      expect(ctx.pocketEntry).toBe(true);
      // 压制的形态：cue 对齐 p1、cueVSq = 0 ⇒ 撞后段长度 0 ⇒ seg[2] 隐藏
      expect(ctx.cueVSq).toBe(0);
      expect(ctx.cue.x).toBeCloseTo(ctx.p1.x, 10);
      expect(ctx.cue.z).toBeCloseTo(ctx.p1.z, 10);
      // 终点在袋口走廊里（而不是被弹回台面）
      expect(ctx.p1.z).toBeGreaterThan(0.93);
    } else {
      // 球从颚之间干净穿过、没有任何接触：终点 = 掉落后的位置（低于静止高度）
      expect(ctx.cue.y).toBeLessThan(TABLE_Y + getParams().ball.radius);
      expect(Math.abs(ctx.cue.x)).toBeLessThan(0.06);
      expect(ctx.cue.z).toBeGreaterThan(0.93);
    }
  });

  it('摇摆回归：微转杆角（±0.03 rad）seg[0] 终点连续，且绝不回到台面', () => {
    // 母球在默认开球位，瞄中袋（0, 1.005）——即主人报障的场景之一
    const world = createCueOnlyWorld(mesh, -1.04, -0.145);
    const cue = world.balls[0];
    const yaw0 = Math.atan2(1.005 - -0.145, 0 - -1.04); // ≈ 0.8329

    const N = 21;
    const STEP = 0.003; // rad（≈0.17°，比「微小视角转动」还小一档）
    let prev: { x: number; z: number } | null = null;
    for (let i = 0; i < N; i++) {
      const yaw = yaw0 + (i - (N - 1) / 2) * STEP;
      const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: yaw })));
      const end = endpoint(ctx);

      // 终点始终落在袋口走廊（中袋 x≈0 附近；z 含颚衬垫最外沿 ≈0.88）——不回台面
      expect(Math.abs(end.x)).toBeLessThan(0.2);
      expect(end.z).toBeGreaterThan(0.85);

      if (prev) {
        const d = Math.hypot(end.x - prev.x, end.z - prev.z);
        // 相邻 3 mrad 的终点跳变：修复前在「进袋/弹回」边界上是 0.5 m 级；
        // 修复后 p1 沿颚衬垫连续滑动，正常 ≤ 几 mm，边界折叠处 ~0.1 m 封顶。
        expect(d).toBeLessThan(0.1);
      }
      prev = end;
    }
  });

  it('摇摆回归：角袋（顶袋）瞄准同样连续', () => {
    // 母球在默认开球位，瞄左上顶袋（-1.713, 0.897）——距离 ≈1.24 m < 1.6 m 预算
    const world = createCueOnlyWorld(mesh, -1.04, -0.145);
    const cue = world.balls[0];
    const yaw0 = Math.atan2(0.897 - -0.145, -1.713 - -1.04); // ≈ 2.1431

    const N = 21;
    const STEP = 0.003;
    let prev: { x: number; z: number } | null = null;
    for (let i = 0; i < N; i++) {
      const yaw = yaw0 + (i - (N - 1) / 2) * STEP;
      const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: yaw })));
      const end = endpoint(ctx);

      // 终点贴着角袋中心（袋口捕获半径 0.22 的走廊）
      expect(Math.hypot(end.x - -1.713, end.z - 0.897)).toBeLessThan(0.25);

      if (prev) {
        const d = Math.hypot(end.x - prev.x, end.z - prev.z);
        expect(d).toBeLessThan(0.1);
      }
      prev = end;
    }
  });
});
