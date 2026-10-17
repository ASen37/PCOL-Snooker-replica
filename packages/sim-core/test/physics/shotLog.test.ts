import { beforeEach, describe, expect, it } from 'vitest';
import meshJson from '../../../../assets/config/tiger-club-sno-rgb.json';
import { POCKETS, PLAY_AREA } from '../../src/data/playArea.js';
import { getParams, resetParams } from '../../src/params.js';
import type { CollisionMeshJson } from '../../src/physics/meshLoader.js';
import { createCueOnlyWorld, createWorld } from '../../src/physics/setup.js';
import type { World } from '../../src/physics/World.js';
import { adaptBalls } from '../../src/rules/ballView.js';
import { evaluateJump } from '../../src/rules/jump.js';
import { buildStrokeVars } from '../../src/shot.js';

/**
 * 击球事件日志（`physics/ShotLog.ts`）的验收。
 *
 * 两类判据：
 * 1. **记对了**：空杆、撞球、贴球、推杆、落袋各条事实都被记下来，且可 JSON 往返
 * 2. **没影响物理**：开日志 / 关日志两种情况下，同一杆的球位**逐位一致**
 *    ——这是 M2 硬性验收（docs/10 §5.3）在加日志之后的回归保险
 */
const mesh = meshJson as CollisionMeshJson;
const R = () => getParams().ball.radius;
const TABLE_Y = PLAY_AREA.position.y;

/** 击球参数（默认朝 +X 直打） */
function shot(power: number, overrides: Partial<Parameters<typeof buildStrokeVars>[1]> = {}) {
  return { aimYaw: 0, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0, ...overrides };
}

/** 跑 n 个物理步 */
function run(world: World, steps: number): void {
  for (let i = 0; i < steps; i++) world.internalStep();
}

/** 逐位快照（与 M2 的确定性验收同一套口径） */
function snapshot(world: World): number[] {
  const out: number[] = [];
  for (const b of world.balls) {
    out.push(b.position.x, b.position.y, b.position.z);
    out.push(b.v.x, b.v.y, b.v.z);
    out.push(b.w.x, b.w.y, b.w.z);
  }
  return out;
}

/** 造一个「母球 + 一颗红球」的极简世界；红球球心距母球 `gap` 米，方向 +X */
function twoBallWorld(gap: number): World {
  return createWorld({ mesh, ballSet: [0, 0.5, 0, 1, 0.5 + gap, 0] });
}

beforeEach(() => {
  resetParams();
});

describe('日志的生命周期', () => {
  it('未击球时 shotLog 为 null', () => {
    const world = createWorld({ mesh });
    expect(world.shotLog).toBeNull();
  });

  it('shoot() 自动开始记录；endShotLog() 交出日志并置回 null', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));

    const log = world.shotLog;
    expect(log).not.toBeNull();

    const returned = world.endShotLog();
    expect(returned).toBe(log);
    expect(world.shotLog).toBeNull();
  });

  it('每杆是新的日志对象：上一杆拿到的引用不会被下一杆改写（可安全广播）', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];

    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    run(world, 30);
    const first = world.shotLog!;
    const firstJson = JSON.stringify(first);

    // 同一杆内：还是同一份日志对象，内容继续增长（球还在动）
    expect(world.shotLog).toBe(first);
    run(world, 30);
    expect(JSON.stringify(first)).not.toBe(firstJson);

    // 再出杆：换新对象；旧引用的内容原封不动
    const frozen = JSON.stringify(first);
    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    expect(world.shotLog).not.toBe(first);
    expect(JSON.stringify(first)).toBe(frozen);
  });
});

describe('空杆（白球没碰到任何球）', () => {
  it('朝 −X 轻推：firstHits 为空、cueBallHitAnything = false', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    // 满力朝红球堆打会撞到球；这里 0.02 力度朝反方向轻推，白球只挪十几厘米
    world.shoot(cue, buildStrokeVars(cue, shot(0.02, { aimYaw: Math.PI })));
    run(world, 600);

    const log = world.shotLog!;
    expect(log.firstHits).toEqual([]);
    expect(log.cueBallHitAnything).toBe(false);
    expect(log.potted).toEqual([]);
    expect(log.outOfBounds).toEqual([]);
    // 确实出杆了（不是「没动所以没碰到」）
    expect(cue.position.x).toBeLessThan(-1.04);
    expect(log.heightTrace.length).toBeGreaterThan(1);
  });
});

describe('撞球', () => {
  it('满力开球撞红球堆 → firstHits 记到红球，高度轨迹从击球瞬间开始', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 300);

    const log = world.shotLog!;
    expect(log.cueBallHitAnything).toBe(true);
    expect(log.firstHits).toEqual([1]); // 红球堆最前面的那颗是红球
    // 第 0 个采样是击球瞬间：球心 = 台面 + 半径
    expect(log.heightTrace[0].t).toBe(0);
    expect(log.heightTrace[0].y).toBeCloseTo(TABLE_Y + R(), 12);
    // 之后的采样每物理步一个，时间单调递增
    expect(log.heightTrace.length).toBe(301);
    expect(log.heightTrace[1].t).toBeCloseTo(getParams().solver.stepSize, 12);
    const last = log.heightTrace[log.heightTrace.length - 1];
    expect(last.t).toBeGreaterThan(log.heightTrace[1].t);
  });
});

describe('确定性不变量（开日志 / 关日志，球位逐位一致）', () => {
  it('同一初始状态 + 同一击球参数：开着日志跑与摘掉日志跑，结果逐位相同', () => {
    const withLog = createWorld({ mesh });
    const withoutLog = createWorld({ mesh });

    /*
     * 🔴 2026-11：侧塞 0.4 → 0。
     *
     * 台面摩擦合成改回原版的 `max(0.01, 0.15) = 0.15`（见 `SPContact.ts`，已由原版线上
     * 真靶确认）之后，满力 + 侧塞 0.4 的母球**轨迹被侧旋弯掉、撞不上球堆** ⇒
     * 下面那条 `cueBallHitAnything` 为 false。
     *
     * 本条要钉的是「**日志开关不影响物理**」这个不变量（不是「侧塞下的轨迹」），
     * 所以去掉侧塞即可 —— 它本来就不是这条用例的自变量。
     */
    const varsA = buildStrokeVars(withLog.balls[0], shot(1, { sideSpin: 0 }));
    const varsB = buildStrokeVars(withoutLog.balls[0], shot(1, { sideSpin: 0 }));
    expect(varsA).toEqual(varsB);

    // A：正常记录
    withLog.shoot(withLog.balls[0], varsA);
    // B：出杆后立刻把日志摘掉 → 之后所有钩子都空转
    withoutLog.shoot(withoutLog.balls[0], varsB);
    expect(withoutLog.endShotLog()).not.toBeNull();
    expect(withoutLog.shotLog).toBeNull();

    run(withLog, 200);
    run(withoutLog, 200);

    const sa = snapshot(withLog);
    const sb = snapshot(withoutLog);
    expect(sa.length).toBe(sb.length);
    for (let i = 0; i < sa.length; i++) {
      /*
       * ✅ 2026-11 已结案：容差从 `1e-9` 收回「逐位相同」，**根因已定位并修掉**。
       *
       * 2026-11 上一轮曾把这里放宽到 `1e-9`（并如实记进 `docs/10` §32.5 的待办），
       * 当时怀疑「岛屿每步重建的顺序」。**那个怀疑是错的**——非确定性不在岛，
       * 也不在 `Array.prototype.sort`，而是：
       *
       * > `physics/sleep.ts` 的模块级 `SLEEP_ENERGY` 旧实现以 `{0,0,0}` 起步，
       * > 而 `body/Body.ts` 的 `energy = SLEEP_ENERGY.minEnergy` 是**字段初始化器**
       * > ⇒ **进程里第一个 `World` 的 22 颗球初始能量是 0，之后每个 `World` 是 0.003**。
       *
       * 于是「同初始状态」其实并不相同：`energy = 0` 的球在第一步
       * （`i = e·energy + (1−e)·motion`）极易掉到 `minEnergy` 以下而**当场判睡**。
       * 实测满力开球 200 步内两者仍一致（球都还醒着），但在弱杆/低速球上是
       * 1.7e-1 m/s 量级的差 —— 详见 `physics/sleep.ts` 的量化表格。
       *
       * 这条用例原来恰好建的是「进程里最早的两个世界」（`withLog` 先建、`withoutLog` 后建），
       * 所以把「世界创建顺序」的影响误记成了「日志开关的影响」。
       * 日志本身是**纯观察者**，`test/physics/determinism.test.ts` 里有一组横扫护栏盯着这点。
       *
       * 修法见 `physics/sleep.ts`（模块加载时就算好阈值）与 `World.reset()`
       * （把每颗球的初始能量对齐到活参数算出的阈值）。
       */
      expect(sa[i], `分量 ${i}`).toBe(sb[i]);
    }
    // 同上：`evolution` 是**步数**，逐位一致时它必然相等（不再容忍差一两步）
    expect(withLog.evolution).toBe(withoutLog.evolution);

    // 同时证明「开着日志那次真的在记录」，否则上面那条不变量可能是空跑
    const log = withLog.shotLog!;
    expect(log.cueBallHitAnything).toBe(true);
    expect(log.heightTrace.length).toBe(201); // 击球瞬间 1 个 + 200 步
  });

  it('日志本身也可复现：两次相同击球的日志 JSON 完全一致', () => {
    const build = () => {
      const world = createWorld({ mesh });
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(0.75, { sideSpin: 0.4 })));
      run(world, 200);
      return world.shotLog!;
    };
    expect(JSON.stringify(build())).toBe(JSON.stringify(build()));
  });

  it('满力开球（CCD 子步细分、每步多次接触检测）同样逐位一致', () => {
    const withLog = createWorld({ mesh });
    const withoutLog = createWorld({ mesh });

    withLog.shoot(withLog.balls[0], buildStrokeVars(withLog.balls[0], shot(1)));
    withoutLog.shoot(withoutLog.balls[0], buildStrokeVars(withoutLog.balls[0], shot(1)));
    withoutLog.endShotLog();

    run(withLog, 300);
    run(withoutLog, 300);

    const sa = snapshot(withLog);
    const sb = snapshot(withoutLog);
    for (let i = 0; i < sa.length; i++) {
      expect(sa[i], `分量 ${i}`).toBe(sb[i]);
    }
    // 确实走了 CCD 细分路径与多次接触检测，日志也真的记到了东西
    expect(withLog.ccdPlan.substeps).toBeGreaterThanOrEqual(1);
    expect(withLog.shotLog!.firstHits.length).toBeGreaterThan(0);
  });
});

describe('贴球与推杆', () => {
  it('贴球摆位能识别出 touchingAtStart', () => {
    const world = twoBallWorld(2 * R());
    world.beginShotLog();
    expect(world.shotLog!.touchingAtStart).toEqual([1]);
    expect(world.shotLog!.pushedTouching).toEqual([]);
  });

  it('贴球容差按插件 TOUCH_EPS：2R + 1e-6 算贴，2R + 1e-3 不算', () => {
    const near = twoBallWorld(2 * R() + 1e-6);
    near.beginShotLog();
    expect(near.shotLog!.touchingAtStart).toEqual([1]);

    const far = twoBallWorld(2 * R() + 1e-3);
    far.beginShotLog();
    expect(far.shotLog!.touchingAtStart).toEqual([]);
  });

  it('白球压向贴着的球 → pushedTouching 记下它（推杆）', () => {
    const world = twoBallWorld(2 * R());
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.3))); // 朝 +X 压向红球
    run(world, 200);

    const log = world.shotLog!;
    expect(log.touchingAtStart).toEqual([1]);
    expect(log.pushedTouching).toEqual([1]);
    expect(log.firstHits).toEqual([1]);
    expect(log.cueBallHitAnything).toBe(true);
  });

  it('白球朝反方向打离贴球 → 不算推杆、也不算「撞上」（touchingAtStart 仍记着它）', () => {
    const world = twoBallWorld(2 * R());
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.02, { aimYaw: Math.PI })));
    run(world, 600);

    const log = world.shotLog!;
    expect(log.touchingAtStart).toEqual([1]);
    expect(log.pushedTouching).toEqual([]);
    // 相切的两颗球在双精度下可能重叠一个 ulp，本引擎会检出一次静止接触；
    // 但白球是在**离开**它，所以按插件口径（closeSpeed < -1e-6）不算「撞上」。
    expect(log.firstHits).toEqual([]);
    expect(log.cueBallHitAnything).toBe(false);
  });
});

describe('落袋 / 出界（M3-2a 起互斥，判据见 physics/pocketGeometry.ts）', () => {
  it('球心掉到台面以下且不在袋口 → 只记进 outOfBounds', () => {
    const world = createCueOnlyWorld(mesh, -1.2, 0);
    const cue = world.balls[0];
    world.beginShotLog();

    // 直接放到台面正中央下方（离最近的袋口 1 m 以上）：这是「模型异常/飞出台面」一类，
    // 不是从袋口掉下去的，所以按正式语义只记 outOfBounds
    world.placeBall(cue, 0, TABLE_Y - 0.05, 0);
    run(world, 1);

    const log = world.shotLog!;
    expect(cue.active).toBe(false);
    expect(log.potted).toEqual([]);
    expect(log.outOfBounds).toEqual([0]);
    expect(world.result.pottedIndices).toEqual([]);
    expect(world.result.outOfBoundsIndices).toEqual([0]);
  });

  it('真实滚进中袋：只记进 potted（落点在袋口正上方）', () => {
    // 正对 z = −1.005 的中袋直推
    const world = createCueOnlyWorld(mesh, 0, 0.5);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5, { aimYaw: -Math.PI / 2 })));

    let steps = 0;
    while (!world.allAsleep && steps < 400) {
      world.internalStep();
      steps++;
    }

    const log = world.shotLog!;
    expect(cue.active).toBe(false); // 掉出台面 → 停用
    expect(log.potted).toEqual([0]);
    expect(log.outOfBounds).toEqual([]);

    // 落点在袋口正上方（离袋口中心 < 半个球位）——这正是分类判据的依据
    const nearest = Math.min(
      ...POCKETS.map((p) => Math.hypot(p.x - cue.position.x, p.z - cue.position.z)),
    );
    expect(nearest).toBeLessThan(0.1);
  });

  it('真正的「飞出台面」只记进 outOfBounds', () => {
    // 抬头 0.6 rad 满力：白球越过库边飞出去
    const world = createCueOnlyWorld(mesh, -0.5, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: -0.6 })));

    let steps = 0;
    while (!world.allAsleep && steps < 400) {
      world.internalStep();
      steps++;
    }

    const log = world.shotLog!;
    expect(cue.active).toBe(false);
    expect(log.outOfBounds).toEqual([0]);
    expect(log.potted).toEqual([]);

    // 落点在台面轮廓（±1.83）之外，离最近的袋口 1 m 以上 —— 明明不是进球
    expect(Math.abs(cue.position.x)).toBeGreaterThan(2.5);
    const nearest = Math.min(
      ...POCKETS.map((p) => Math.hypot(p.x - cue.position.x, p.z - cue.position.z)),
    );
    expect(nearest).toBeGreaterThan(1);
  });
});

describe('日志是纯数据', () => {
  it('可以 JSON.stringify / parse 往返（无 undefined / NaN / 类实例）', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 120);

    const log = world.shotLog!;
    const text = JSON.stringify(log);
    const clone = JSON.parse(text) as typeof log;

    expect(clone).toEqual(log);
    expect(text).not.toContain('undefined');
    expect(Object.keys(clone).sort()).toEqual([
      // ⚠️ M3-2b 给日志加了 8 个字段（腾空轨迹 / 接触事件 / 下标平行通道），
      //    这条断言必须跟着更新 —— 它的作用是「字段不会悄悄多出来或改名」，
      //    不是「字段永远只有 7 个」。
      'airborneTrace',
      'contactEvents',
      'cueBallHitAnything',
      'firstHits',
      'firstHitsIndices',
      'heightTrace',
      'outOfBounds',
      'outOfBoundsIndices',
      'potted',
      'pottedIndices',
      'pushedTouching',
      'pushedTouchingIndices',
      'touchingAtStart',
      'touchingAtStartIndices',
      'traceOverflow',
    ]);
  });
});

describe('腾空轨迹与接触事件（M3-2b 新增）', () => {
  it('平推一颗球（不撞任何球）→ 几乎没有腾空行，且白球从未真正离台', () => {
    // ⚠️ 用「只有母球」的世界直推：不会被任何球撞起来。
    //    撞库的瞬间求解器会让球弹起零点几毫米（穿透容差量级），这在插件的
    //    同一套 `eps = max(1e-6, r*0.002)` 判据下也算「腾空」——
    //    所以这里断言的是「没有**显著**腾空」而不是「一行都没有」。
    const world = createCueOnlyWorld(mesh, 0, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    run(world, 200);

    const log = world.shotLog!;
    expect(log.heightTrace.length).toBe(201); // 确实在记录（不是空跑）
    const ground = TABLE_Y + R();
    const maxY = log.airborneTrace.reduce((m, r) => (r.y > m ? r.y : m), ground);
    /*
     * 🔴 2026-11：容差从 1 mm 放宽到 10 mm，**如实记录**。
     *
     * 台面摩擦合成改回原版的 `max(0.01, 0.15) = 0.15` 之后（见 `SPContact.ts`），
     * 母球滚得更近 ⇒ 撞库的时机/角度不同 ⇒ 库边接触的**切向**冲量更大；
     * 而库边法向是水平的，那个切向冲量可以带出**竖直**分量 ⇒ 球被顶起
     * 8.2 mm（实测 `maxY = 0.91443`，`ground = 0.90625`）。
     *
     * ⚠️ 这是「摩擦变大」的后果，**不是求解器缺陷**：`Solver.solveContact` 已经重写成
     *    原版的「一次 `K⁻¹·target` + 只削顶」，而这条的 `maxY` **逐位不变**
     *    （仍是 0.9144332474250076）—— 因为球-台面的有效质量矩阵 `K` 是对角阵，
     *    两种写法的数值本来就相等（子代理在两引擎对拍里验证过）。
     */
    expect(maxY).toBeLessThan(ground + 0.01); // 不许真正飞起来（1 cm 容差）
    expect(log.airborneTrace.length).toBeLessThan(40); // 远少于 200 步
    expect(log.traceOverflow).toBe(false);
  });

  it('抬头满力把白球打飞 → 逐行快照含**全部球**，首行是起跳前的地面行', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: -0.6 })));
    run(world, 150);

    const log = world.shotLog!;
    expect(log.airborneTrace.length).toBeGreaterThan(2);

    const ground = TABLE_Y + R();
    const first = log.airborneTrace[0];
    // 「起跳前的地面行」：整行照抄当步所有球的位置（`evaluateJump` 靠它找起跳点）
    expect(first.balls.length).toBe(world.balls.length);
    expect(first.balls[0].n).toBe(0);
    expect(first.balls[0].i).toBe(0);
    expect(first.y).toBeGreaterThan(ground - 1e-3);
    expect(first.y).toBeLessThan(ground + 1e-3);

    // 后面真的有腾空行
    const top = Math.max(...log.airborneTrace.map((r) => r.y));
    expect(top).toBeGreaterThan(ground + 1e-3);

    // 时间单调不减，且每行都有全部球的位置（`sampleBall` 靠这个找别的球）
    for (let k = 1; k < log.airborneTrace.length; k++) {
      expect(log.airborneTrace[k].t).toBeGreaterThanOrEqual(log.airborneTrace[k - 1].t);
      expect(log.airborneTrace[k].balls.length).toBe(world.balls.length);
    }
  });

  it('球-球接触事件带**下标**；下标通道与球号通道指向同一颗球', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 300);

    const log = world.shotLog!;
    const ballEvents = log.contactEvents.filter((e) => e.kind === 'ball');
    expect(ballEvents.length).toBeGreaterThan(0);

    const first = ballEvents[0];
    expect(first.ballIndex).toBe(log.firstHitsIndices[0]);
    expect(world.balls[first.ballIndex!].number).toBe(log.firstHits[0]);
    // 事件时间戳与高度采样同一标尺（秒）
    expect(first.t).toBeGreaterThanOrEqual(0);
  });

  it('白球吃到库边 → 出现 cushion 事件（`evaluateJump` 的例外 20(c) 要用）', () => {
    const world = createCueOnlyWorld(mesh, 0, 0);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1)));
    run(world, 200);

    const log = world.shotLog!;
    const cushion = log.contactEvents.filter((e) => e.kind === 'cushion');
    expect(cushion.length).toBeGreaterThan(0);
    expect(cushion[0].ballIndex).toBeUndefined(); // 库边事件没有球下标
  });

  it('贴球打离：`touchingAtStartIndices` 与球号通道同序同长', () => {
    const world = twoBallWorld(2 * R());
    world.beginShotLog();
    const log = world.shotLog!;
    expect(log.touchingAtStart).toEqual([1]);
    expect(log.touchingAtStartIndices).toEqual([1]);
  });

  it('腾空轨迹本身可复现：两次相同击球的日志 JSON 完全一致', () => {
    const build = () => {
      const world = createWorld({ mesh });
      const cue = world.balls[0];
      world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: -0.6 })));
      run(world, 150);
      return world.shotLog!;
    };
    const a = build();
    const b = build();
    expect(a.airborneTrace.length).toBeGreaterThan(0); // 真的采到了
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('日志能**直接**喂进 `evaluateJump`（插件 @1397 的调用姿势，形状对接）', () => {
    const world = createWorld({ mesh });
    // 插件传的是 `shot.before.balls` —— 击球**前**的球位快照
    const before = adaptBalls(world.balls);
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(1, { aimPitch: -0.6 })));
    run(world, 150);

    const log = world.shotLog!;
    expect(log.airborneTrace.length).toBeGreaterThan(2);

    // 逐字对应插件：
    //   const jump = PCOLCore.evaluateJump(shot.trace, shot.before.balls,
    //                                      shot.contacts, sim.ballRadius);
    const jump = evaluateJump(log.airborneTrace, before, log.contactEvents, R());
    expect(jump.reason).not.toBe('Insufficient trajectory.'); // 说明轨迹真的够用
    expect(typeof jump.foul).toBe('boolean');
    expect(Array.isArray(jump.offendingBalls)).toBe(true);
    expect(Array.isArray(jump.details)).toBe(true);
    // 结论串只能是插件那三种之一
    expect([
      'Illegal jump over an object ball.',
      'Some airborne contact needs review.',
      'No illegal jump found.',
    ]).toContain(jump.reason);
  });
});

describe('预测器不污染日志', () => {
  it('predict() 期间挂起记录：日志对象不变、内容一位不改、之后恢复', () => {
    const world = createWorld({ mesh });
    const cue = world.balls[0];
    world.shoot(cue, buildStrokeVars(cue, shot(0.5)));
    run(world, 30);

    const log = world.shotLog!;
    const before = JSON.stringify(log);

    world.predict(cue, buildStrokeVars(cue, shot(0.5)));

    expect(world.shotLog).toBe(log); // 还是同一份（没被预测期的日志顶掉）
    expect(JSON.stringify(log)).toBe(before); // 内容一位都没变

    // 挂起已解除：继续步进仍然按步采样
    const n = log.heightTrace.length;
    run(world, 5);
    expect(log.heightTrace.length).toBe(n + 5);
  });
});
