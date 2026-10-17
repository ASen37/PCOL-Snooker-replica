/**
 * 确定性护栏（docs/10 §5.3 硬性红线）：**同初始状态 + 同击球参数 → 球位逐位一致**。
 *
 * 本文件是为 2026-11 那笔旧账（`docs/10` §32.5「开/关击球日志时球位不一致」）加的
 * **根因级**护栏。旧账的真实根因不是日志，也不是岛屿重建顺序，而是：
 *
 * > `physics/sleep.ts` 的模块级 `SLEEP_ENERGY` 旧实现以 `{0,0,0}` 起步，
 * > 而 `body/Body.ts` 的 `energy = SLEEP_ENERGY.minEnergy` 是**字段初始化器**
 * > ⇒ 进程里**第一个** `World` 的球的初始能量是 `0`，**之后**每个 `World` 是 `0.003`。
 *
 * 也就是说「初始状态」曾经取决于**世界被创建时模块已经被求值到什么程度**。
 * 完整量化数据见 `src/physics/sleep.ts` 里 `SLEEP_ENERGY` 的说明。
 *
 * ## ⚠️ 为什么每条用例都要 `vi.resetModules()` 拿一份**全新模块图**
 *
 * 旧 bug 只在「**模块刚求值、还没建过任何 World**」那一瞬间存在。本文件顶部的
 * 静态 import 在收集阶段就求值完了，跑第一条用例时 `SLEEP_ENERGY` 早已被
 * 某个 `createWorld()` 填成 0.003 ⇒ 后续用例即使写得再严也**抓不到**这个 bug。
 * 所以每条用例都自己 `resetModules()` 再动态 import，保证「这条用例建的第一个世界
 * 就是它那份模块图里的第一个世界」。这样护栏不依赖测试执行顺序
 * （已验证：把修复回退后，本文件 11 条用例里 6 条变红）。
 *
 * ## ⚠️ 口径
 *
 * 全部用 `toBe`（`Object.is`），与 `world.test.ts` 的「两次模拟逐位一致」同源，
 * **不接受任何容差**。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import meshJson from '../../../../assets/config/tiger-club-sno-rgb.json';
import type { CollisionMeshJson } from '../../src/physics/meshLoader.js';
import type { World } from '../../src/physics/World.js';
import type { ShotParams } from '../../src/shot.js';

const mesh = meshJson as CollisionMeshJson;

/**
 * 拿一份全新的模块图（`sleep` / `params` / `setup` / `shot` 互相引用一致）。
 *
 * ⚠️ 动态 import 的**类型**与顶部静态 import 完全相同（同一个源文件），
 *    所以下面所有 helper 仍然可以按 `World` 标注类型。
 */
async function freshGraph() {
  vi.resetModules();
  const params = await import('../../src/params.js');
  const sleep = await import('../../src/physics/sleep.js');
  const setup = await import('../../src/physics/setup.js');
  const shot = await import('../../src/shot.js');
  params.resetParams();
  return { params, sleep, setup, shot };
}

/** 逐位快照（与 `world.test.ts` / `shotLog.test.ts` 同一套口径） */
function snapshot(world: World): number[] {
  const out: number[] = [];
  for (const b of world.balls) {
    out.push(b.position.x, b.position.y, b.position.z);
    out.push(b.v.x, b.v.y, b.v.z);
    out.push(b.w.x, b.w.y, b.w.z);
  }
  return out;
}

/** 断言两份快照逐位相同；失败时报出第一个分歧分量（便于定位） */
function expectBitIdentical(a: number[], b: number[], label: string): void {
  if (a.length !== b.length) throw new Error(`${label}：快照长度 ${a.length} vs ${b.length}`);
  for (let i = 0; i < a.length; i++) {
    /*
     * ⚠️ 只有**真的不同**时才调 `expect`：`Object.is` 是逐位口径（`-0 ≠ 0`、`NaN = NaN`），
     * 而 `expect` 单次约 10 µs——逐分量无条件断言会让这条横扫用例慢 20 倍
     * （实测 10 s → 1.5 s）。失败时的报错信息一条不少。
     */
    if (!Object.is(a[i], b[i])) {
      expect(a[i], `${label}：分量 ${i}（球 ${Math.floor(i / 9)}）`).toBe(b[i]);
      return; // 兜底：`expect` 在严格模式下必然抛，这里不会执行
    }
  }
}

/** 击球参数（默认朝 +X 直打） */
function stroke(power: number, overrides: Partial<ShotParams> = {}): ShotParams {
  return { aimYaw: 0, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

function run(world: World, steps: number): void {
  for (let i = 0; i < steps; i++) world.internalStep();
}

beforeEach(() => {
  // 只影响本文件顶部那套静态模块；每条用例自己再建新图（见文件头说明）
  vi.resetModules();
});

describe('休眠阈值的加载时序（根因护栏）', () => {
  it('模块一被求值，`SLEEP_ENERGY` 就已由默认参数算好（不是 0）', async () => {
    const g = await freshGraph();

    const d = g.params.DEFAULT_PARAMS;
    const expected = g.sleep.computeSleepEnergies(
      Math.sqrt(d.gravity.x ** 2 + d.gravity.y ** 2 + d.gravity.z ** 2),
      d.solver.stepSize,
      d.sleep.baseSleepBias,
    );
    expect(g.sleep.SLEEP_ENERGY).toEqual(expected);
    expect(g.sleep.SLEEP_ENERGY.minEnergy).toBeGreaterThan(0);

    // 关键：球的**字段初始化器**读的就是这个模块级常量，它必须已经有真实值
    const BallBody = (await import('../../src/physics/body/BallBody.js')).BallBody;
    const ball = new BallBody(0, 0, d.ball.radius);
    expect(ball.energy).toBe(g.sleep.SLEEP_ENERGY.minEnergy);
  });

  it('`World.reset()` 会把每颗球的初始能量对齐到「活参数算出的阈值」', async () => {
    const g = await freshGraph();

    const p = g.params.getParams();
    const expected = g.sleep.computeSleepEnergies(
      Math.sqrt(p.gravity.x ** 2 + p.gravity.y ** 2 + p.gravity.z ** 2),
      p.solver.stepSize,
      p.sleep.baseSleepBias,
    ).minEnergy;
    expect(expected).toBeGreaterThan(0);

    const world = g.setup.createWorld({ mesh });
    for (const b of world.balls) {
      expect(b.energy, `球号 ${b.number} 的初始能量`).toBe(expected);
      expect(b.asleep).toBe(false); // 初始都醒着（睡不睡交给第一步的 EMA 判）
    }
  });
});

describe('世界创建顺序无关（根因护栏）', () => {
  it('先后创建 3 个世界：初始能量相同，弱杆 300 步逐位一致', async () => {
    /*
     * 用**弱杆**（power 0.02，母球 v₀ ≈ 0.217 m/s）：这正是旧 bug 显形的工况 ——
     * `energy = 0` 的世界第 1 步就把母球判睡（`v` 归零），`energy = 0.003` 的世界
     * 继续滚 0.168 m/s ⇒ 第 1 步就差 1.7e-1 m/s。
     * 强杆下两个世界 200 步内都醒着，反而看不出问题（旧用例就是这样漏掉的）。
     */
    const g = await freshGraph();
    const build = (): World => {
      const world = g.setup.createWorld({ mesh });
      const cue = world.balls[0];
      world.shoot(cue, g.shot.buildStrokeVars(cue, stroke(0.02)));
      return world;
    };
    const worlds = [build(), build(), build()];

    const e0 = worlds[0].balls[0].energy;
    for (const w of worlds) expect(w.balls[0].energy).toBe(e0);

    const ref = worlds[0];
    for (let step = 1; step <= 300; step++) {
      for (const w of worlds) w.internalStep();
      expectBitIdentical(snapshot(ref), snapshot(worlds[1]), `第 ${step} 步 vs #2`);
      expectBitIdentical(snapshot(ref), snapshot(worlds[2]), `第 ${step} 步 vs #3`);
    }
    for (const w of worlds) expect(w.evolution).toBe(ref.evolution);

    // 真的走完了整条减速 → 休眠路径（否则这条护栏可能是空跑）
    expect(ref.balls[0].asleep).toBe(true);
  });

  it('中间插一个别的世界，之后建的世界仍与第一个逐位一致', async () => {
    const g = await freshGraph();
    const build = (power: number, ss = 0): World => {
      const world = g.setup.createWorld({ mesh });
      const cue = world.balls[0];
      world.shoot(cue, g.shot.buildStrokeVars(cue, stroke(power, { sideSpin: ss })));
      return world;
    };

    const a = build(0.02);
    run(a, 150);

    // 「插队」：建一个参数不同的世界并跑一段（旧 bug 里这一步会改变后续世界的初始能量）
    const noise = build(0.9, 0.3);
    run(noise, 40);

    const b = build(0.02);
    run(b, 150);

    expectBitIdentical(snapshot(a), snapshot(b), '插队之后');
    expect(a.evolution).toBe(b.evolution);
  });
});

describe('日志是纯观察者（多组参数横扫）', () => {
  const configs: { name: string; power: number; overrides: Partial<ShotParams> }[] = [
    { name: '弱杆（走睡眠路径）', power: 0.02, overrides: {} },
    { name: '轻推', power: 0.3, overrides: {} },
    { name: '中力 + 侧塞', power: 0.75, overrides: { sideSpin: 0.4 } },
    { name: '满力开球', power: 1, overrides: {} },
    { name: '满力 + 反向侧塞', power: 1, overrides: { sideSpin: -0.4 } },
    { name: '抬头 0.6 满力（腾空）', power: 1, overrides: { aimPitch: -0.6 } },
  ];

  for (const cfg of configs) {
    it(`${cfg.name}：开日志 / 关日志 300 步逐位一致`, async () => {
      const g = await freshGraph();
      const build = (logOn: boolean): World => {
        const world = g.setup.createWorld({ mesh });
        const cue = world.balls[0];
        world.shoot(cue, g.shot.buildStrokeVars(cue, stroke(cfg.power, cfg.overrides)));
        // 关日志：出杆后立刻摘掉 → 之后所有日志钩子空转
        if (!logOn) world.endShotLog();
        return world;
      };

      const withLog = build(true);
      const withoutLog = build(false);
      expect(withoutLog.shotLog).toBeNull();
      // 根因护栏：两边的初始休眠能量必须一致（旧 bug 下这里是 0 vs 0.003）
      expect(withoutLog.balls[0].energy).toBe(withLog.balls[0].energy);

      for (let step = 1; step <= 300; step++) {
        withLog.internalStep();
        withoutLog.internalStep();
        expectBitIdentical(snapshot(withLog), snapshot(withoutLog), `${cfg.name} 第 ${step} 步`);
      }
      expect(withLog.evolution).toBe(withoutLog.evolution);

      // 反向证明「开日志那次真的在记录」（否则这条不变量可能是空跑）
      expect(withLog.shotLog!.heightTrace.length).toBe(301);
    });
  }
});
