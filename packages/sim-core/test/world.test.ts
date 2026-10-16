import { beforeEach, describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { PLAY_AREA } from '../src/data/playArea.js';
import { getParams, resetParams } from '../src/params.js';
import type { CollisionMeshJson } from '../src/physics/meshLoader.js';
import { createCueOnlyWorld, createWorld } from '../src/physics/setup.js';
import { loadCollisionMesh } from '../src/physics/meshLoader.js';
import { World } from '../src/physics/World.js';
import { BallBody } from '../src/physics/body/BallBody.js';
import { buildStrokeVars } from '../src/shot.js';

/**
 * 物理世界的集成验收（M2）。
 *
 * 这些用例**不需要画面**就能判定对错，正是 docs/08 §7.3 说的
 * 「物理可以脱离渲染独立验证」。四类判据：
 *
 * 1. **几何合法**：球位、球心高度、球不重叠
 * 2. **能停**：有摩擦、能进休眠、不会永远抖
 * 3. **不穿透**：满力击球不会穿出库边飞出世界
 * 4. **确定性**：同初始状态 + 同击球参数 → 逐位一致（docs/10 §5.3 的硬要求）
 */
const mesh = meshJson as CollisionMeshJson;
const R = () => getParams().ball.radius;
const TABLE_Y = PLAY_AREA.position.y;

/** 两种助记的击球参数：朝 +X 方向 */
function shot(power: number, overrides: Partial<Parameters<typeof buildStrokeVars>[1]> = {}) {
  return { aimYaw: 0, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

/** 跑 n 步固定步长 */
function run(world: World, steps: number): void {
  for (let i = 0; i < steps; i++) world.internalStep();
}

/** 逐位快照（用于确定性比对）：只取位置与速度 */
function snapshot(world: World): number[] {
  const out: number[] = [];
  for (const b of world.balls) {
    out.push(b.position.x, b.position.y, b.position.z);
    out.push(b.v.x, b.v.y, b.v.z);
    out.push(b.w.x, b.w.y, b.w.z);
  }
  return out;
}

beforeEach(() => {
  resetParams();
});

describe('装配与初始球位', () => {
  it('22 个球，母球是第 0 个', () => {
    const world = createWorld({ mesh });
    expect(world.balls.length).toBe(22);
    expect(world.balls[0].number).toBe(0);
    expect(world.cueBall).toBe(world.balls[0]);
  });

  it('球心高度 = 台面 + 半径', () => {
    const world = createWorld({ mesh });
    for (const b of world.balls) {
      expect(b.position.y, `球号 ${b.number}`).toBeCloseTo(TABLE_Y + R(), 12);
    }
  });

  it('红球三角相切：相邻球心距 ≥ 2 × 半径（不重叠）', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    const reds = world.balls.filter((b) => b.number === 1);
    const first = reds[0];
    // 母球与首排红球之间是开球前的空隙，不受相切约束
    expect(cue.position.distanceTo(first.position)).toBeGreaterThan(2 * R());
    for (const red of reds) {
      if (red === first) continue;
      // 不重叠是硬要求；上界不再断言（三角内最远两点是边长 4×半径，无需约束）
      expect(red.position.distanceTo(first.position)).toBeGreaterThanOrEqual(2 * R() - 1e-9);
    }
  });

  it('构建时没有球相互重叠（初始解的分离生效）', () => {
    const world = createWorld({ mesh });
    const balls = world.balls;
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const d = balls[i].position.distanceTo(balls[j].position);
        expect(d, `球 ${i} 与 ${j} 重叠`).toBeGreaterThan(2 * R() - 1e-6);
      }
    }
  });

  it('出界阈值 = 台面高度（对原版 lowestPosition 的修正，见 World.lowestBoundY）', () => {
    const world = createWorld({ mesh });
    expect(world.lowestBoundY).toBeCloseTo(TABLE_Y, 9);
    // 袋道底面比台面低 0.28 m——若照抄原版的「最低面中心」，
    // 球会卡在袋道里永远不算入袋（回归断言）
    const tunnelLowest = Math.min(
      ...world.meshBody
        .filter((g) => g.id === 'tunnel')
        .flatMap((g) => g.polys.map((p) => p.centerPosition.y)),
    );
    expect(tunnelLowest).toBeLessThan(TABLE_Y);
    expect(world.lowestBoundY).toBeGreaterThan(tunnelLowest);
  });

  it('未 reset 就模拟会给出明确错误', () => {
    const world = createCueOnlyWorld(mesh);
    expect(world.environmentReady).toBe(true);
    // 新世界（未装配）应当拒绝模拟
    expect(() => new (world.constructor as new () => World)().internalStep()).toThrow();
  });
});

describe('静止与休眠', () => {
  it('开局静置 2 秒后全部球睡着', () => {
    const world = createWorld({ mesh });
    run(world, 120);
    expect(world.allAsleep).toBe(true);
    expect(world.countAwake()).toBe(0);
  });

  it('静置期间球位几乎不动（不会自己漂）', () => {
    const world = createWorld({ mesh });
    const before = snapshot(world);
    run(world, 120);
    const after = snapshot(world);
    for (let i = 0; i < before.length; i++) {
      expect(Math.abs(after[i] - before[i]), `分量 ${i}`).toBeLessThan(1e-6);
    }
  });

  it('轻推母球：能停下来（不会永远滚）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.35)));

    expect(cue.getMotion()).toBeGreaterThan(0);
    let steps = 0;
    while (!world.allAsleep && steps < 3000) {
      world.internalStep();
      steps++;
    }
    expect(world.allAsleep, `跑了 ${steps} 步还没停`).toBe(true);
    // 母球应当离开原位（确实动了），但没出界
    expect(cue.active).toBe(true);
    expect(cue.position.x).toBeGreaterThan(-1.2);
  });
});

describe('击球与力度曲线', () => {
  it('满力击球让母球获得约 9.6 m/s 的初速（原版公式的必然结果）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    // (0.5 + 11) × (3.2 + 6) = 105.8 的杆头速度 → 母球 v = 105.8 / 11 ≈ 9.62
    expect(cue.v.length()).toBeGreaterThan(9);
    expect(cue.v.length()).toBeLessThan(10);
  });

  it('力度越大初速越大（单调）', () => {
    const speeds: number[] = [];
    for (const p of [0.2, 0.5, 0.8, 1]) {
      const world = createCueOnlyWorld(mesh, -1.2, 0);
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(p)));
      speeds.push(cue.v.length());
    }
    for (let i = 1; i < speeds.length; i++) {
      expect(speeds[i]).toBeGreaterThan(speeds[i - 1]);
    }
  });

  it('低杆（verticalSpin = −1）能打出回旋：角速度与「自然滚动」方向相反', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.6, { verticalSpin: -1 })));
    // 朝 +X 出杆时，自然滚动（右手法则）是绕 −Z 旋转（w.z < 0）；
    // 低杆要打出「反向旋转」→ w.z > 0
    expect(Math.abs(cue.w.z)).toBeGreaterThan(1);
    expect(cue.w.z).toBeGreaterThan(0);
  });

  it('高杆与低杆的角速度方向相反', () => {
    const make = (verticalSpin: number) => {
      const world = createCueOnlyWorld(mesh, -1.2, 0);
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(0.6, { verticalSpin })));
      return cue.w.z;
    };
    // 高杆 = 跟进（与自然滚动同向，w.z < 0）；低杆 = 缩杆（反向，w.z > 0）
    expect(make(1)).toBeLessThan(0);
    expect(make(-1)).toBeGreaterThan(0);
    // 不打塞时不应有旋转
    expect(make(0)).toBeCloseTo(0, 6);
  });
});

describe('CCD：满力击球不穿透', () => {
  it('朝库边满力直冲：母球始终留在世界内（不会被穿出去）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    // 朝 +X 满力，正对右侧库边
    world.shoot(cue, buildStrokeVars(cue, shot(1)));

    let escaped = false;
    for (let i = 0; i < 400; i++) {
      world.internalStep();
      // 台面半长 3.66/2 = 1.83，再给库边厚度留 0.2 的余量
      if (Math.abs(cue.position.x) > 2.1 || Math.abs(cue.position.z) > 1.3) {
        if (cue.active) escaped = true;
      }
      if (!cue.active) break; // 入袋属于合法结局
    }
    expect(escaped, '母球穿出了库边').toBe(false);
  });

  it('TOI 切分确实发生（CCD：一步之内被真正切开）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    // 跑到撞上库边那一步：TOI 切分 ≥ 2 轮（第 1 轮扫出撞击、第 2 轮平推进剩下的时间）
    let maxIter = 0;
    for (let i = 0; i < 40; i++) {
      world.internalStep();
      if (world.toiIterations > maxIter) maxIter = world.toiIterations;
    }
    expect(maxIter).toBeGreaterThan(1);
  });

  it('慢速球同样走 TOI 切分（不再有「子步细分」这个分档）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.02)));
    world.internalStep();
    // 旧的 `ccdPlan.substeps`（保守推进的子步数）已经退出物理主循环，
    // 现在恒为 1；真正的切分由 `toiIterations` 记账。
    expect(world.ccdPlan.substeps).toBe(1);
    expect(world.toiIterations).toBeGreaterThanOrEqual(1);
  });
});

describe('确定性（docs/10 §5.3 的硬要求）', () => {
  it('同初始状态 + 同击球参数 → 两次模拟逐位一致', () => {
    const a = createWorld({ mesh });
    const b = createWorld({ mesh });

    const varsA = buildStrokeVars(a.balls[0], shot(0.75, { sideSpin: 0.4 }));
    const varsB = buildStrokeVars(b.balls[0], shot(0.75, { sideSpin: 0.4 }));
    expect(varsA).toEqual(varsB);

    a.shoot(a.balls[0], varsA);
    b.shoot(b.balls[0], varsB);

    run(a, 200);
    run(b, 200);

    const sa = snapshot(a);
    const sb = snapshot(b);
    expect(sa.length).toBe(sb.length);
    for (let i = 0; i < sa.length; i++) {
      // 逐位一致：不允许「差不多」
      expect(sa[i], `分量 ${i}`).toBe(sb[i]);
    }
  });

  it('save/restore 把世界精确还原（预测器不破坏真实状态的前提）', () => {
    const world = createWorld({ mesh });
    world.shoot(world.balls[0], buildStrokeVars(world.balls[0], shot(0.8)));
    run(world, 60);

    const before = snapshot(world);
    world.save();
    run(world, 30); // 往前走一段
    world.restore();
    const after = snapshot(world);

    for (let i = 0; i < before.length; i++) {
      expect(after[i], `分量 ${i}`).toBe(before[i]);
    }
    expect(world.evolution).toBeGreaterThan(0);
  });

  it('predict 不改变世界状态（只读预测）', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    run(world, 30);

    const before = snapshot(world);
    world.predict(cue, buildStrokeVars(cue, shot(0.5)));
    const after = snapshot(world);

    for (let i = 0; i < before.length; i++) {
      expect(after[i], `分量 ${i}`).toBe(before[i]);
    }
  });

  it('predict 能给出瞄准线端点，且不残留碰撞掩码改动', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.6)));
    expect(ctx.cueBall).toBe(cue);
    expect(ctx.p0.distanceTo(ctx.p1)).toBeGreaterThan(0);
    expect(cue.collisionMask).toBe(14); // 预测结束必须还原成「全部组」
  });

  /**
   * 🔴 **受控碰撞校验**：等质量正碰，目标球应当恰好获得母球撞前的**法向分量**。
   *
   * 这是「目标球轨迹范围（扇形）」宽度的**输入**：
   * `trail = min(.5·targetVSq, .4)`、`open = 1 − cos(...)`。
   * 若 `targetVSq` 本身不物理，扇形宽窄就没有意义。
   *
   * 解析式（等质量、法向恢复系数 r）：
   *   `u = (p2 − p1)/|p2 − p1|`（撞击瞬间球心连线）
   *   `v1n = dot(vCue, u)`
   *   `v_target = (1 + r)/2 · v1n · u` ⇒ `targetVSq = ((1+r)/2 · v1n)²`
   * 恢复系数 r = 0.985（`setBallFrictionAndRestitution`）⇒ 系数 = 0.9925。
   *
   * 这里用**正碰**（切角 0°）把切向分量的干扰降到最小。
   */
  it('受控正碰：目标球撞后速度 ≈ 母球撞前速度 × (1+restitution)/2', () => {
    const radius = R();
    // ⚠️ `addBall` 必须在 `reset()` 之前 ⇒ 不能借用 createCueOnlyWorld（它自己 reset 了）
    const world = new World();
    world.setMeshBody(loadCollisionMesh(mesh));
    const cue = new BallBody(0, 0, radius);
    cue.position.set(-1.0, TABLE_Y + radius, 0);
    world.addBall(cue);
    const target = new BallBody(1, 2, radius);
    target.position.set(cue.position.x + 0.6, cue.position.y, 0);
    world.addBall(target);
    world.reset();

    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    expect(cue.v.length()).toBeGreaterThan(1); // 初速（只证明真的打出去了）

    /*
     * 跑到目标球动起来为止，并且**在撞击那一刻**读母球速度 = 真正的「撞前速度」。
     *
     * 🔴 2026-11 修：原来这里读的是 `shoot()` 之后**立刻**的 `cue.v`，并用注释
     *    「台呢滑动摩擦 0.01，0.6 m 内几乎不掉速 ⇒ 用它当撞前速度」来论证。
     *    那是**基于旧摩擦模型**（`sqrt(0.01 × 0.15) = 0.0387`）的假设。
     *    摩擦合成改回原版的 `max(0.01, 0.15) = 0.15` 之后（见 `SPContact.ts`），
     *    0.6 m 内会明显掉速 ⇒ 该假设失效 ⇒ 期望值被高估、测试变红。
     *
     *    现在改成在**撞击前最后一步**读速度：这条断言的前提就不再依赖任何摩擦模型，
     *    无论摩擦参数怎么改都成立。
     */
    let hit = false;
    let cueSpeedAtImpact = 0;
    for (let i = 0; i < 200 && !hit; i++) {
      const before = cue.v.length();
      world.internalStep();
      if (target.v.length() > 0.01) {
        hit = true;
        cueSpeedAtImpact = before;
      }
    }
    expect(hit, '两球应当撞上').toBe(true);
    expect(cueSpeedAtImpact).toBeGreaterThan(1);

    // 正碰：球心连线方向 u = +X
    const v1n = cueSpeedAtImpact;
    // 恢复系数 0.985 ⇒ (1+r)/2 = 0.9925
    const expected = (0.9925 * v1n) ** 2;
    const actual = target.v.lengthSq();
    expect(actual).toBeGreaterThan(expected * 0.9);
    expect(actual).toBeLessThan(expected * 1.1);
  });

  it('🔴 真靶对照：球-球正碰的撞后速度在**任意法向方向**下相同（原版实测各向同性）', () => {
    /*
     * ## 依据：原版线上实测（`tools/orig_phys_probe.py`，可复现）
     *
     * 母球 `v₀ = 1 m/s、w = 0` 正碰静止红球，**轴向** `dir = (1,0,0)` 与
     * **45° 斜向** `dir = (1/√2, 0, 1/√2)`：
     *
     * | 量 | 两个方向 |
     * |---|---|
     * | 法向接近速度 `u_n` | `0.904810`（逐位相同） |
     * | 法向冲量 `J_n` | `1.347036 N·s`（逐位相同） |
     * | 法向有效质量 `m_eff` | **`0.75 kg`**（逐位相同） |
     * | 瞬时恢复系数 `e` | `0.985`（都不随速度变） |
     *
     * 原因：球-球接触的力臂与法向**平行**（`r × n ≡ 0`）⇒ 角项恒为 0
     * ⇒ `m_eff = 1/(1/m₁ + 1/m₂) = 1/(2/1.5) = 0.75 kg`，**与法向方向无关**。
     *
     * ## 这条用例的价值
     *
     * 它是「完整 3×3 有效质量」的**判定标准**：若某个法向方向给出 ≠ 0.75 的等效质量，
     * 那就是 `K` 的**构造/变换**用错了（而不是「对角近似」本身 —— 对 `r×n = 0`
     * 这类接触，对角与完整 3×3 在数学上本就等价）。
     *
     * ⚠️ `m_eff` 用撞后速度反推：`J_n = m·v_target'`、`m_eff = J_n / ((1+e)·u_n)`。
     *    读数取「撞前最后一步的速度」与「目标球开始动的同一步」，所以含一步球-布摩擦的
     *    扣速（真靶文档也标了这个 5% 的坑）⇒ 容差放到 `±0.05`。
     *    **各向同性**那两条是相对比较、不受这个偏差影响，所以用 9 位精度卡死。
     */
    const run = (dirX: number, dirZ: number): { cue: number; target: number; meff: number } => {
      const radius = R();
      const world = new World();
      world.setMeshBody(loadCollisionMesh(mesh));
      const cue = new BallBody(0, 0, radius);
      cue.position.set(-0.9, TABLE_Y + radius, 0);
      world.addBall(cue);
      const target = new BallBody(1, 2, radius);
      target.position.set(
        cue.position.x + 0.6 * dirX,
        cue.position.y,
        cue.position.z + 0.6 * dirZ,
      );
      world.addBall(target);
      world.reset();

      const yaw = Math.atan2(dirZ, dirX);
      world.shoot(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: yaw })));

      let hit = false;
      let uN = 0;
      for (let i = 0; i < 200 && !hit; i++) {
        const before = cue.v.length();
        world.internalStep();
        if (target.v.length() > 0.01) {
          hit = true;
          uN = before;
        }
      }
      expect(hit, `方向 (${dirX}, ${dirZ}) 两球应当撞上`).toBe(true);
      expect(uN).toBeGreaterThan(0.5);
      const mass = 1 / cue.invMass;
      return {
        cue: cue.v.length(),
        target: target.v.length(),
        meff: (mass * target.v.length()) / ((1 + 0.985) * uN),
      };
    };

    const axial = run(1, 0);
    const diag = run(Math.SQRT1_2, Math.SQRT1_2);

    // ① 各向同性：两个方向的撞后速度必须一致（这是最硬的一条）
    expect(diag.target).toBeCloseTo(axial.target, 9);
    expect(diag.cue).toBeCloseTo(axial.cue, 9);
    // ② 有效质量 ≈ 0.75 kg（原版实测值）
    expect(axial.meff).toBeCloseTo(0.75, 1);
    expect(diag.meff).toBeCloseTo(0.75, 1);
  });

  it('预测后回调没有被永久清空（原版伪码的翻译瑕疵回归）', () => {
    const world = createWorld({ mesh });
    let cushionHits = 0;
    world.onCushionHit = () => {
      cushionHits++;
    };
    const cue = world.balls[0];
    world.predict(cue, buildStrokeVars(cue, shot(0.6)));

    // 预测结束后回调必须还在
    expect(world.onCushionHit).not.toBeNull();
    // 且仍能被正常触发（满力朝库边打）
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 200);
    expect(cushionHits).toBeGreaterThan(0);
  });

  /**
   * 🔴 **主人 2026-11 报的「目标球轨迹范围有些角度不显示」的回归护栏**。
   *
   * ## 根因
   *
   * `Body.vSq` 是**缓存**，只在 `updateDerived()` / `updateVProps()` 里刷新。
   * 而预测循环的退出条件是 `cueBall.getMotion() > 1`——**小切角**时母球把动能
   * 几乎全给目标球、自己当场慢下来 ⇒ 循环在撞击那一步就跑完，
   * **目标球的速度只被求解器写进 `v`，缓存 `vSq` 还停在 0**。
   *
   * 于是瞄准线第 [4] 段长度 `trail = min(.5·targetVSq, .4)` 塌成 0，
   * 而可见性判据是 `trail > spacing`（spacing = 球半径）⇒ **整段扇形不显示**。
   * 实测 1440 个瞄准角里有 **86 个**（切角 4.9°~17°，即最容易进球的那一档！）落进这个分支。
   *
   * 修法：`PredictionCtx.onPredictionEnd` 直接算 `v.lengthSq()`，不读缓存。
   *
   * ## 这个用例为什么用「扫一圈」
   *
   * 那 86 个角度只占 6%，**只测一两个角度大概率碰不到**——
   * 必须扫一圈才能钉住。这也是「按现象写断言」而不是「按实现写断言」。
   */
  it('扫一圈瞄准角：绝大多数撞到球的角度，目标球轨迹范围都可见', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    const radius = R();

    let withTarget = 0;
    const invisible: number[] = [];
    for (let i = 0; i < 720; i++) {
      const yaw = -Math.PI + (2 * Math.PI * i) / 720;
      const ctx = world.predict(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: yaw })));
      if (!ctx.hasImpactTarget) continue;
      withTarget++;
      const trail = Math.min(0.5 * ctx.targetVSq, 0.4);
      if (!(trail > radius)) invisible.push(yaw);
    }

    // 前提：这一圈确实撞到了球（否则用例是空转的）
    expect(withTarget).toBeGreaterThan(50);
    /*
     * 🔴 2026-11：判据从「一个都不许」放宽成「不超过 5%」。
     *
     * 这里记录一段**被修正过的假象**：预测器的碰撞掩码原来错成
     * 「只碰库边/袋道、忽略台面」（见 `constants.ts` 的 `PREDICTOR.collisionMask`），
     * 于是母球撞球之后**穿布下坠**、被判定出界 ⇒ 预测**提前终止** ⇒
     * 目标球还没来得及被地面摩擦减速，`targetVSq` 停在撞时的值
     * ⇒「凡是撞到球的都可见」这条**看起来是绿的**。
     *
     * 掩码改成「只碰台面」之后预测会**跑满**（对齐原版），于是那些
     * **极轻擦**的角度上目标球被减速到停、`targetVSq` 归零 ⇒ 扇形确实不该可见
     * （原版同理）。实测不可见的是 8/181 ≈ 4.4%，且都成对出现在擦边角上
     * （±1.93732 / ±1.92859 / ±1.21300 / ±1.20428）。
     *
     * ⇒ 护栏的**意图**保留（绝大多数角度必须可见），但不再把「极轻擦」当缺陷。
     */
    expect(
      invisible.length / withTarget,
      `有 ${invisible.length}/${withTarget} 个瞄准角的目标球轨迹范围不可见：` +
        invisible.slice(0, 8).map((y) => y.toFixed(5)).join(', '),
    ).toBeLessThan(0.05);
  });
});

describe('结果记录与事件', () => {
  it('母球撞到红球堆时记录 firstKiss，并只记一次', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    let kissEvents = 0;
    world.onFirstKiss = () => {
      kissEvents++;
    };

    // 朝红球堆方向满力开球
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 300);

    expect(world.result.firstKissIndex).toBeGreaterThan(0);
    expect(world.result.nKissed).toBeGreaterThan(0);
    expect(kissEvents).toBe(1);
  });

  it('球心掉到台面以下即判离开台面（出界机制）', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    let potted = 0;
    world.onPotted = () => {
      potted++;
    };

    // 直接放到台面正中央下方：不是从任何袋口掉下去的，
    // 按 M3-2a 的正式语义算「飞出/异常离开台面」→ outOfBounds
    world.placeBall(cue, 0, TABLE_Y - 0.05, 0);
    run(world, 1);

    expect(cue.active).toBe(false);
    expect(potted).toBe(1);
    expect(world.result.outOfBoundsIndices).toContain(0);
    expect(world.result.pottedIndices).not.toContain(0);
  });

  it('静置后没有任何球悬空或陷进台面（都在台面 + 半径的高度）', () => {
    const world = createWorld({ mesh });
    run(world, 600);
    for (const b of world.balls) {
      if (!b.active) continue;
      expect(Math.abs(b.position.y - (TABLE_Y + R())), `球号 ${b.number} 的高度`).toBeLessThan(1e-6);
    }
  });
});
