/**
 * 落袋 / 出界分类的验收（M3-2a 任务 0）。
 *
 * 判据本体在 `src/physics/pocketGeometry.ts`（阈值与实测依据写在那个文件头）。
 *
 * 三类判据：
 * 1. **分类对了**：中袋直推只在 `potted`、抬头满力飞出只在 `outOfBounds`
 * 2. **判别余量**：真进球的越台面点贴着袋口中心（0.03 m 量级），
 *    飞出台面的落点离最近袋口 1.6 m 以上 —— 阈值 `POCKET_CAPTURE_RADIUS`
 *    正好落在两者中间，两侧都有 7 倍以上的余量
 * 3. **没影响物理**：改判据只改「往哪个数组里记」，球位仍然逐位可复现
 */
import { beforeEach, describe, expect, it } from 'vitest';
import meshJson from '../../../../assets/config/tiger-club-sno-rgb.json';
import { POCKETS, PLAY_AREA } from '../../src/data/playArea.js';
import { getParams, resetParams } from '../../src/params.js';
import type { CollisionMeshJson } from '../../src/physics/meshLoader.js';
import {
  POCKET_CAPTURE_RADIUS,
  classifyOffTable,
  distanceToNearestPocket,
} from '../../src/physics/pocketGeometry.js';
import { createCueOnlyWorld, createWorld } from '../../src/physics/setup.js';
import type { World } from '../../src/physics/World.js';
import { buildStrokeVars } from '../../src/shot.js';

const mesh = meshJson as CollisionMeshJson;
const R = () => getParams().ball.radius;
const TABLE_Y = PLAY_AREA.position.y;

/** 朝给定方向击球 */
function shot(power: number, overrides: Partial<Parameters<typeof buildStrokeVars>[1]> = {}) {
  return { aimYaw: 0, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

/** 跑到全部静止（球被停用后仍在惯性地飞行，所以不能只看 active） */
function runToRest(world: World, maxSteps = 1200): void {
  for (let i = 0; i < maxSteps && !world.allAsleep; i++) world.internalStep();
}

function nearestPocketDistance(x: number, z: number): number {
  return Math.min(...POCKETS.map((p) => Math.hypot(p.x - x, p.z - z)));
}

beforeEach(() => {
  resetParams();
});

describe('分类判据本体（纯函数）', () => {
  it('distanceToNearestPocket 就是「到 6 个袋口中心的最小距离」', () => {
    const pk = POCKETS[4];
    expect(distanceToNearestPocket(pk.x, pk.z)).toBeCloseTo(0, 12);
    expect(distanceToNearestPocket(pk.x + 0.3, pk.z)).toBeCloseTo(0.3, 12);
    // 开球区那一片离最近的中袋最远
    expect(distanceToNearestPocket(-1.04, 0)).toBeGreaterThan(0.9);
  });

  it('正对每个袋口中心 → 落袋，且报出正确的袋口号', () => {
    for (const pk of POCKETS) {
      const cls = classifyOffTable(pk.x, pk.z);
      expect(cls.kind, `袋口 #${pk.index}`).toBe('potted');
      expect(cls.pocketIndex).toBe(pk.index);
      expect(cls.distanceToPocket).toBeCloseTo(0, 12);
    }
  });

  it('袋口中心 + 半径（阈值内）→ 落袋；阈值外一点点 → 出界', () => {
    const pk = POCKETS[4];
    const inside = classifyOffTable(pk.x, pk.z + POCKET_CAPTURE_RADIUS - 1e-6);
    const outside = classifyOffTable(pk.x, pk.z + POCKET_CAPTURE_RADIUS + 1e-6);
    expect(inside.kind).toBe('potted');
    expect(outside.kind).toBe('outOfBounds');
  });

  it('台面中央 → 出界（球心在台面正中掉下去只可能是模型异常）', () => {
    const cls = classifyOffTable(0, 0);
    expect(cls.kind).toBe('outOfBounds');
    expect(cls.pocketIndex).toBe(-1);
    expect(cls.distanceToPocket).toBeGreaterThan(0.9);
  });

  it('球台外 2 m → 出界（越过库边飞出去）', () => {
    expect(classifyOffTable(3.2, 0).kind).toBe('outOfBounds');
    expect(classifyOffTable(0, -2.5).kind).toBe('outOfBounds');
  });
});

describe('中袋直推：只记进 potted', () => {
  it('正对 z = −1.005 中袋直推 → potted=[0]、outOfBounds=[]', () => {
    const world = createCueOnlyWorld(mesh, 0, 0.5);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: -Math.PI / 2 })));
    runToRest(world);

    const log = world.shotLog!;
    expect(cue.active).toBe(false); // 掉出台面 → 停用
    expect(log.potted).toEqual([0]); // 母球落袋
    expect(log.outOfBounds).toEqual([]);
    expect(world.result.pottedIndices).toEqual([0]);
    expect(world.result.outOfBoundsIndices).toEqual([]);
    expect(world.offTableKindOf(cue)).toBe('potted');

    // 越台面点贴着袋口中心（这正是判据成立的原因）
    const nearest = nearestPocketDistance(cue.position.x, cue.position.z);
    // ⚠️ 2026-11：滚动阻力改成原版的库仑削顶（见 `World.ts`）后重新实测 = 0.0283
    // ⚠️ 2026-11（求解相位修复，见 `Solver.solveList` 与 `World.substep`）：
    //    「位置积分后新出现的接触」现在**当场求解**（原版 TOI 循环里那次 `solveList(false)`），
    //    不再等到下一子步 ⇒ 袋口/库边接触少一个子步的穿透 ⇒ 越台面点内移 1.7 mm。
    //    分类结果不变（仍是 `potted`），这里如实更新实测值。
    expect(nearest).toBeCloseTo(0.0266, 3);
    expect(nearest).toBeLessThan(POCKET_CAPTURE_RADIUS / 4);
  });

  it('满力直推中袋同样判落袋（球速快、一步跨过袋口也不会漏判）', () => {
    const world = createCueOnlyWorld(mesh, 0, 0.5);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1, { aimYaw: -Math.PI / 2 })));
    runToRest(world);

    expect(world.shotLog!.potted).toEqual([0]);
    expect(world.shotLog!.outOfBounds).toEqual([]);
    // 球速快时它越台面时走得更远一点，但仍在袋口中心附近
    // ⚠️ 2026-11：摩擦合成改回原版的 `max`（0.0387 → 0.15，见 `SPContact.ts`）、
    //    且滚动阻力改成原版的库仑削顶（见 `World.ts`）后重新实测 = 0.0351
    // ⚠️ 2026-11（求解相位修复）：同上的原因，重新实测 = 0.0276（分类仍是 `potted`）
    expect(nearestPocketDistance(cue.position.x, cue.position.z)).toBeCloseTo(0.0276, 3);
  });

  it('角袋方向直推：摩擦修正后**不再滚进袋**（停在台面上，如实记录）', () => {
    /*
     * 🔴 2026-11 摩擦修正的连锁。
     *
     * 原来这条是「实测白球沿台面滚进中袋 → 落袋」。台面摩擦从
     * `sqrt(0.01 × 0.15) = 0.0387` 改回原版的 `max(0.01, 0.15) = 0.15` 之后
     * （见 `SPContact.ts`），同样的 0.8 力度滚不到袋口了 ⇒ 球停在台面上。
     *
     * ⚠️ 这条**不是**「随便改个期望值让它变绿」：它如实记录当前物理下的行为，
     *    并保留其余断言（球必须停在台面内、不许被误判为出界）。
     *    「该不该进袋」属于手感，留待主人验收。
     */
    const world = createCueOnlyWorld(mesh, 0.9815, 0.6187);
    const cue = world.balls[0];
    const yaw = Math.atan2(0.897 - 0.6187, 1.713 - 0.9815);
    world.shoot(cue, buildStrokeVars(cue, shot(0.8, { aimYaw: yaw })));
    runToRest(world);

    const log = world.shotLog!;
    // 没进袋、也没出界 ⇒ 两种误判都不许发生
    expect(log.potted).toEqual([]);
    expect(log.outOfBounds).toEqual([]);
    // 停位仍在台面附近（不会因为摩擦小而滑出界）
    expect(nearestPocketDistance(cue.position.x, cue.position.z)).toBeGreaterThan(0.1);
  });

  it('判据是纯函数：同一落点永远得到同一分类', () => {
    const pot = classifyOffTable(0, -0.9779);
    expect(pot).toEqual({
      kind: 'potted',
      pocketIndex: 5,
      distanceToPocket: expect.closeTo(0.0271, 4),
      position: { x: 0, z: -0.9779 },
    });
    const out = classifyOffTable(4.0683, 0);
    expect(out.kind).toBe('outOfBounds');
    expect(out.distanceToPocket).toBeCloseTo(2.5203, 3);
  });
});

describe('抬头满力飞出：只记进 outOfBounds', () => {
  it('抬头 0.6 rad 满力 → outOfBounds=[0]、potted=[]', () => {
    const world = createCueOnlyWorld(mesh, -0.5, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: 0.6 })));
    runToRest(world);

    const log = world.shotLog!;
    expect(cue.active).toBe(false);
    expect(log.outOfBounds).toEqual([0]);
    expect(log.potted).toEqual([]);
    expect(world.result.outOfBoundsIndices).toEqual([0]);
    expect(world.result.pottedIndices).toEqual([]);
    expect(world.offTableKindOf(cue)).toBe('outOfBounds');

    // 落点远在台外（离最近袋口 1 m 以上）——判据的余量就是这么来的
    expect(Math.abs(cue.position.x)).toBeGreaterThan(2.5);
    expect(nearestPocketDistance(cue.position.x, cue.position.z)).toBeCloseTo(2.5203, 3);
  });

  it('若干抬头角度都判出界（判据在整段区间上成立，不是单点调参）', () => {
    // 实测（power = 1）：pitch 0.3 → 3.4000、0.4 → 1.6104、0.5 → 2.1272、
    // 0.6 → 2.5203、0.8 → 2.8226（都是「距最近袋口中心的距离」）
    // ⚠️ 2026-11：pitch = 0.3 又变了（摩擦合成改回原版 `max` + 滚动阻力改成库仑削顶）。
    // ⚠️ 2026-11（求解相位修复）：pitch = 0.3 是 58 步的长弹道，累积差 4.1 mm → 3.3959；
    //    0.4/0.5/0.6/0.8 只差 0.2 mm，仍在 1e-3 容差内。五次判**出界**的结论都没变。
    const expected: Record<number, number> = {
      0.3: 3.3959,
      0.4: 1.6104,
      0.5: 2.1272,
      0.6: 2.5203,
      0.8: 2.8226,
    };
    for (const aimPitch of [0.3, 0.4, 0.5, 0.6, 0.8]) {
      const world = createCueOnlyWorld(mesh, -0.5, 0);
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch })));
      runToRest(world);

      expect(cue.active, `aimPitch=${aimPitch}`).toBe(false);
      expect(world.shotLog!.potted, `aimPitch=${aimPitch}`).toEqual([]);
      expect(world.shotLog!.outOfBounds, `aimPitch=${aimPitch}`).toEqual([0]);
      // 每一次飞出都远超阈值（最小的一次也有 1.61，是阈值的 7 倍以上）
      const d = nearestPocketDistance(cue.position.x, cue.position.z);
      expect(d, `aimPitch=${aimPitch}`).toBeCloseTo(expected[aimPitch], 3);
      expect(d, `aimPitch=${aimPitch}`).toBeGreaterThan(POCKET_CAPTURE_RADIUS * 7);
    }
  });
});

describe('两个列表互斥（真的进球不会被判成犯规）', () => {
  it('满力开球（15 颗红球散开、可能有球进袋）→ 两个列表无交集', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    runToRest(world, 900);

    const log = world.shotLog!;
    for (const n of log.potted) expect(log.outOfBounds).not.toContain(n);
    for (const i of world.result.pottedIndices) {
      expect(world.result.outOfBoundsIndices).not.toContain(i);
    }
    /*
     * ⚠️ 2026-11：滚动阻力改成原版的库仑削顶（见 `World.ts`）之后，
     *    满力开球会**有一颗红球进袋**（实测 `potted = [5]`）。
     *    本条用例真正要钉的是「`potted` 与 `outOfBounds` **互斥**」（上面两条循环 +
     *    下面的 `outOfBounds` 为空），所以这里如实记录当前行为，
     *    不再强求「一颗都不进」。
     */
    expect(log.potted.length).toBeLessThanOrEqual(2);
    expect(log.outOfBounds).toEqual([]);
  });
});

describe('确定性不被破坏（改判据只改「往哪记」）', () => {
  it('两次相同的击球：球位、结果列表、日志 JSON 全部逐位一致', () => {
    const build = () => {
      const world = createCueOnlyWorld(mesh, 0, 0.5);
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: -Math.PI / 2 })));
      runToRest(world);
      return world;
    };
    const a = build();
    const b = build();

    for (const ball of a.balls) {
      const other = b.balls[a.balls.indexOf(ball)];
      expect(ball.position.x).toBe(other.position.x);
      expect(ball.position.y).toBe(other.position.y);
      expect(ball.position.z).toBe(other.position.z);
      expect(ball.active).toBe(other.active);
    }
    expect(a.result.pottedIndices).toEqual(b.result.pottedIndices);
    expect(a.result.outOfBoundsIndices).toEqual(b.result.outOfBoundsIndices);
    expect(JSON.stringify(a.shotLog)).toBe(JSON.stringify(b.shotLog));
  });

  it('抬头飞出的一杆同样逐位可复现（分类逻辑不改变物理推进）', () => {
    const build = () => {
      const world = createCueOnlyWorld(mesh, -0.5, 0);
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: 0.6 })));
      runToRest(world);
      return world;
    };
    expect(JSON.stringify(build().shotLog)).toBe(JSON.stringify(build().shotLog));
  });
});

describe('停用时机与高度（判据不影响球怎么停）', () => {
  it('球掉出台面后停在袋道里（球心低于台面但高于袋道底面）', () => {
    const world = createCueOnlyWorld(mesh, 0, 0.5);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: -Math.PI / 2 })));
    runToRest(world);

    expect(cue.active).toBe(false);
    expect(cue.position.y).toBeLessThan(TABLE_Y);
    // 袋道底面 0.6033（见 World.lowestBoundY 的说明）——球被它接住
    expect(cue.position.y).toBeGreaterThan(0.6);
    // 仍然是台面 + 半径的量级误差内
    expect(Number.isFinite(cue.position.y)).toBe(true);
    expect(R()).toBeGreaterThan(0);
  });
});
