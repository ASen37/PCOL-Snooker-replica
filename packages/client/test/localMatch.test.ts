/**
 * 本地权威对局（`view/localMatch.ts`）的单元测试。
 *
 * 这里跑的是**真正的物理内核**（`sim-core` 的 `World`），只是把渲染网格换成了
 * 假 actor——因为 `BallActor` 是**结构类型**（只有 `position` / `rotationQuaternion` /
 * `isVisible` / `setEnabled`），所以可以在 Node 里完整驱动一杆。
 *
 * 覆盖三件事：
 * 1. 🔴 **球的渲染位置与物理位置同源**（本轮任务书最关键的问题）；
 * 2. 出杆 → 每帧 `step(dt)` → 球停 → `ShotLog` / 判罚 / 局面推进，一条链走通；
 * 3. 落袋/出界时把渲染球隐藏（对应原版 `syncBalls` 的 `n.isVisible = !1`）。
 */
import { describe, expect, it } from 'vitest';
import {
  adaptBalls,
  BALL_SET,
  computeStateHash,
  createTrace,
  createWorld,
  parseBallSet,
  readBallFrame,
  writeBallFrame,
  type CollisionMeshJson,
  type Trace,
} from '@pcol/sim-core';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import {
  InHandLevel,
  LocalMatch,
  AUTO_STAND_DELAY_SECONDS,
  MatchPhase,
  rotationVectorToQuaternion,
  type BallActor,
} from '../src/view/localMatch.js';

const MESH = meshJson as unknown as CollisionMeshJson;

/** 造一批假的渲染 actor（下标与 `World.balls` 一一对应） */
function makeActors(count: number): BallActor[] {
  const actors: BallActor[] = [];
  for (let i = 0; i < count; i++) {
    const actor: BallActor = {
      position: { x: Number.NaN, y: Number.NaN, z: Number.NaN },
      rotationQuaternion: { x: 0, y: 0, z: 0, w: 1 },
      isVisible: true,
      setEnabled(enabled: boolean): void {
        actor.isVisible = enabled;
      },
    };
    actors.push(actor);
  }
  return actors;
}

const BALL_COUNT = parseBallSet(BALL_SET).length;

describe('球的渲染位置与物理位置同源', () => {
  it('LocalMatch 一建好就把渲染 actor 同步成物理球位，最大偏差 = 0', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });

    expect(match.world.balls.length).toBe(BALL_COUNT);
    expect(match.maxMeshPhysicsDelta()).toBe(0);

    // 逐球比对：坐标**逐位相同**（两处都来自 parseBallSet(BALL_SET)）
    const placements = parseBallSet(BALL_SET);
    for (let i = 0; i < placements.length; i++) {
      const pl = placements[i];
      const ball = match.world.balls[i];
      const actor = actors[i];
      expect(actor.position.x).toBe(pl.x);
      expect(actor.position.z).toBe(pl.z);
      expect(actor.position.y).toBe(ball.position.y);
      // 球心高度 = 台面 + 半径
      expect(actor.position.y).toBeCloseTo(0.88 + ball.radius, 12);
    }
  });

  it('球数不一致时直接抛错（而不是「打一杆才发现错位」）', () => {
    expect(() => new LocalMatch({ mesh: MESH, actors: makeActors(3) })).toThrow(/同源同序/);
  });

  it('物理世界单独建一遍，球位与渲染侧完全一致（证明两处同源）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const ref = createWorld({ mesh: MESH });
    for (let i = 0; i < BALL_COUNT; i++) {
      expect(match.world.balls[i].position.x).toBe(ref.balls[i].position.x);
      expect(match.world.balls[i].position.y).toBe(ref.balls[i].position.y);
      expect(match.world.balls[i].position.z).toBe(ref.balls[i].position.z);
      expect(match.world.balls[i].number).toBe(ref.balls[i].number);
    }
  });
});

describe('rotationVectorToQuaternion（物理轴角 → 渲染四元数）', () => {
  it('零向量 → 单位四元数', () => {
    const q = { x: 9, y: 9, z: 9, w: 9 };
    rotationVectorToQuaternion({ x: 0, y: 0, z: 0 }, q);
    expect(q).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });

  it('绕 +Y 转 90°：q = (0, sin45°, 0, cos45°)', () => {
    const q = { x: 0, y: 0, z: 0, w: 0 };
    rotationVectorToQuaternion({ x: 0, y: Math.PI / 2, z: 0 }, q);
    expect(q.x).toBeCloseTo(0, 12);
    expect(q.y).toBeCloseTo(Math.SQRT1_2, 12);
    expect(q.z).toBeCloseTo(0, 12);
    expect(q.w).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it('永远给出单位四元数（模长 = 1）', () => {
    const q = { x: 0, y: 0, z: 0, w: 0 };
    for (const rv of [
      { x: 0.3, y: -1.2, z: 2.4 },
      { x: -7, y: 0.001, z: 0 },
      { x: 1, y: 1, z: 1 },
    ]) {
      rotationVectorToQuaternion(rv, q);
      expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 12);
    }
  });
});

describe('打一杆：出杆 → 逐帧 step → 球停 → 判罚 → 推进局面', () => {
  it('低力度正对红球堆出杆：母球动、日志有记录、判罚与局面都产出了', () => {
    const actors = makeActors(BALL_COUNT);
    let finished: unknown = null;
    const match = new LocalMatch({
      mesh: MESH,
      actors,
      onShotFinished: (r) => {
        finished = r;
      },
    });

    const before = match.world.balls.map((b) => ({ x: b.position.x, z: b.position.z }));

    expect(match.phase).toBe(MatchPhase.READY);
    expect(match.isMyTurn).toBe(true);

    /*
     * 力度 0.25 → 0.45 朝 +X（红球堆方向）。
     *
     * 🔴 2026-11：台面摩擦合成改回原版的 `max(0.01, 0.15) = 0.15`（见 `sim-core`
     *    的 `SPContact.ts`，**已由原版线上真靶确认**：原版球-台布摩擦就是 0.15）
     *    之后，0.25 的力度**滚不到红球堆** ⇒ `cueBallHitAnything = false`。
     *    本用例要钉的是「出杆 → 撞到球 → 判罚 → 推进」链路，所以把力度提到能撞上的量级，
     *    并同步更新下面那条核对 `params.power` 的断言。
     */
    const ok = match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.45, sideSpin: 0, verticalSpin: 0 });
    expect(ok).toBe(true);
    expect(match.phase).toBe(MatchPhase.SIMULATING);

    // 以固定步长把这一杆推完（dt 传 1/60，累加器在 World 内部）
    let frames = 0;
    const dt = 1 / 60;
    while (match.phase === MatchPhase.SIMULATING && frames < 60 * 60) {
      match.update(dt);
      frames++;
    }
    expect(match.phase).toBe(MatchPhase.READY);
    expect(frames).toBeLessThan(60 * 60);

    // ---- 球真的动了 ----
    let moved = 0;
    for (let i = 0; i < BALL_COUNT; i++) {
      const b = match.world.balls[i];
      const delta = Math.hypot(b.position.x - before[i].x, b.position.z - before[i].z);
      if (delta > 1e-4) moved++;
    }
    // ⚠️ 2026-11 摩擦修正后 0.25 力度滚不到球堆 ⇒ 至少母球必须动
    expect(moved).toBeGreaterThanOrEqual(1);

    // ---- 渲染 actor 跟着物理走（同步过） ----
    for (let i = 0; i < BALL_COUNT; i++) {
      expect(actors[i].position.x).toBe(match.world.balls[i].position.x);
      expect(actors[i].position.z).toBe(match.world.balls[i].position.z);
    }
    expect(match.maxMeshPhysicsDelta()).toBe(0);

    // ---- 记录 / 日志 / 判罚 / 推进 ----
    const rec = match.lastShot;
    expect(rec).not.toBeNull();
    expect(finished).toBe(rec);
    expect(rec!.seq).toBe(1);
    expect(rec!.params.power).toBe(0.45);
    // 杆头速度用的是 sim-core 的同一条公式：(0.5 + 11p)(3.2 + 6p)
    expect(rec!.tipSpeed).toBeCloseTo((0.5 + 11 * 0.45) * (3.2 + 6 * 0.45), 9);
    // 母球确实碰到了球（正对红球堆）
    expect(rec!.log.cueBallHitAnything).toBe(true);
    expect(rec!.log.firstHitsIndices.length).toBeGreaterThan(0);
    expect(rec!.nKissed).toBeGreaterThan(0);
    // 判罚：第一杆朝红球堆，目标就是红球 → 不该判犯规
    expect(rec!.judge.foulCode).toBe(0);
    expect(rec!.judge.ballOnUsed).toBe(1);
    // 局状态机产出了下一步（换手或续杆，且都带中文说明）
    expect(rec!.advance.state.nRounds).toBe(1);
    expect(rec!.advance.notes.length).toBeGreaterThan(0);
  }, 120_000);

  it('SIMULATING 期间拒绝再次出杆', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.3, sideSpin: 0, verticalSpin: 0 })).toBe(
      true,
    );
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.3, sideSpin: 0, verticalSpin: 0 })).toBe(
      false,
    );
  });

  it('出杆后按 `AUTO_STAND_DELAY_SECONDS` 报一次「自动起身」，且只报一次', () => {
    /*
     * 延迟常量本身与原版的取值差异（原版 0.5 s，本工程 0.25 s）写在
     * `AUTO_STAND_DELAY_SECONDS` 的注释里，这里只钉住**行为**：
     * 到点触发一次、且是「越过零」的边沿判定。
     */
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.3, sideSpin: 0, verticalSpin: 0 });
    const before = Math.floor((AUTO_STAND_DELAY_SECONDS - 0.08) * 60);
    const after = Math.ceil((AUTO_STAND_DELAY_SECONDS + 0.08) * 60);

    let fired = 0;
    let frames = 0;
    // 到点之前：还不该起身
    while (frames < before) {
      match.update(1 / 60);
      if (match.consumeAutoStand()) fired++;
      frames++;
    }
    expect(fired).toBe(0);

    // 越过延迟之后：应当恰好触发一次（这条断言盯的是「越过零的边沿判定」——
    // 写成「恰好等于 0 才触发」的话，浮点递减几乎永远命不中，就会永远不自动起身）
    while (frames < after) {
      match.update(1 / 60);
      if (match.consumeAutoStand()) fired++;
      frames++;
    }
    expect(fired).toBe(1);
    expect(match.consumeAutoStand()).toBe(false);
  });

  it('READY 期间 predict() 只画线、不改世界（save/restore 生效）', () => {
    /*
     * ⚠️ 这里刻意把母球摆在离红球只有 0.2 m 的地方。
     *
     * 原因：`World.predict()` 的循环条件是
     * `travelled < maxTime && ++steps < maxSteps && !impactOccured && getMotion() > 1`，
     * 而 `travelled` 累加的是**走过的距离**、`maxTime` 是 1.6（`params.predictor.maxTime`）。
     * 于是预测最多只能「走 1.6 m」——而开球位到红球堆有 1.96 m，
     * **从 D 区出杆的预测线根本到不了红球**。这是 M2 内核的既有语义
     * （原版也是 `predict(vars, 1.6)`，同样是距离口径），本工程不改它。
     * 所以这个测试用近距球位来验证「预测不改世界」这件事本身。
     */
    const ballSet = [0, 0.7, 0, 1, 0.9, 0];
    const actors = makeActors(parseBallSet(ballSet).length);
    const match = new LocalMatch({ mesh: MESH, actors, ballSet });
    const snapshot = match.world.balls.map((b) => ({
      x: b.position.x,
      y: b.position.y,
      z: b.position.z,
      as: b.asleep,
    }));

    const ctx = match.predict({ aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 });
    expect(ctx).not.toBeNull();
    expect(ctx!.impactOccured).toBe(true);
    expect(ctx!.hasImpactTarget).toBe(true);
    expect(ctx!.targetNumber).toBe(1);

    for (let i = 0; i < match.world.balls.length; i++) {
      const b = match.world.balls[i];
      expect(b.position.x).toBe(snapshot[i].x);
      expect(b.position.y).toBe(snapshot[i].y);
      expect(b.position.z).toBe(snapshot[i].z);
      expect(b.asleep).toBe(snapshot[i].as);
    }
    // 渲染侧也不该被预测改掉
    expect(match.maxMeshPhysicsDelta()).toBe(0);
  });
});

describe('落袋 / 出界的球在渲染侧被隐藏（原版 syncBalls 的 isVisible = false）', () => {
  it('把球标成 inactive 后 syncBalls 会隐藏它', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    expect(actors[5].isVisible).toBe(true);

    // 直接改物理状态（模拟落袋），再同步
    const ballView = adaptBalls(match.world.balls);
    expect(ballView[5].active).toBe(true);
    match.world.balls[5].active = false;
    match.syncBalls();

    expect(actors[5].isVisible).toBe(false);
    // 其它球不受影响
    expect(actors[4].isVisible).toBe(true);
  });
});

describe('🔴 维度 B：本地热座 vs 固定座位（「只能打一杆」的根因）', () => {
  /**
   * 打一杆**必定换手**的开局：母球 (−0.5, 0) 正对 0.3 m 外的一颗红球。
   *
   * 为什么不用标准开局：标准开球要从 D 区走 1.96 m 才碰到红球堆，
   * 这一杆又慢又容易变成「空杆犯规」（会连带触发自由球评估）。
   * 近距离红球 ⇒ 合法击中红球、不得分 ⇒ 一定换手，而且几百毫秒就停。
   */
  const HANDOVER_BALL_SET = [0, -0.5, 0, 1, -0.2, 0];

  function shootUntilReady(match: LocalMatch): number {
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.2, sideSpin: 0, verticalSpin: 0 })).toBe(
      true,
    );
    let frames = 0;
    while (match.phase === MatchPhase.SIMULATING && frames < 60 * 60) {
      match.update(1 / 60);
      frames++;
    }
    expect(match.phase).toBe(MatchPhase.READY);
    return frames;
  }

  it('热座模式（默认）：换手后 isMyTurn 仍为真，本地继续操控当前该打的人', () => {
    const actors = makeActors(2);
    const match = new LocalMatch({ mesh: MESH, actors, ballSet: HANDOVER_BALL_SET });
    expect(match.hotseat).toBe(true);
    expect(match.isMyTurn).toBe(true);
    expect(match.frame.playerIndex).toBe(0);

    shootUntilReady(match);

    // 确实换了手（不得分 ⇒ 换边）
    expect(match.frame.playerIndex).toBe(1);
    expect(match.lastShot?.judge.foulCode).toBe(0);
    // 🔴 这就是「只能打一杆」的修复点：热座下仍然轮得到本地玩家
    expect(match.isMyTurn).toBe(true);
  });

  it('固定座位模式（联机形态）：换手后 isMyTurn 为假，直到轮回自己的座位', () => {
    const actors = makeActors(2);
    const fixed = new LocalMatch({
      mesh: MESH,
      actors,
      ballSet: HANDOVER_BALL_SET,
      hotseat: false,
      mySeat: 0,
    });
    expect(fixed.hotseat).toBe(false);
    expect(fixed.mySeat).toBe(0);
    expect(fixed.isMyTurn).toBe(true);

    shootUntilReady(fixed);

    expect(fixed.frame.playerIndex).toBe(1);
    expect(fixed.isMyTurn).toBe(false); // 轮到对手 ⇒ 本地不能出杆
  });

  it('固定座位模式下 mySeat=1 时同理（不是把 mySeat 跟着 playerIndex 走）', () => {
    const actors = makeActors(2);
    const seat1 = new LocalMatch({
      mesh: MESH,
      actors,
      ballSet: HANDOVER_BALL_SET,
      hotseat: false,
      mySeat: 1,
    });
    expect(seat1.isMyTurn).toBe(false); // 开局轮到 P1，P2 还轮不到

    shootUntilReady(seat1);
    expect(seat1.frame.playerIndex).toBe(1);
    expect(seat1.isMyTurn).toBe(true); // 换到自己 ⇒ 能打
  });
});

describe('母球手中球：inHand 三态与写回物理（原版 0/1/2）', () => {
  it('不在手中（0）时拒绝摆放，且球位一点不动', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const cue = match.world.cueBall!;
    const before = { x: cue.position.x, z: cue.position.z };
    /*
     * 🔴 2026-11 起**开局就是 D 区手中球**（斯诺克开球从 D 区打，原版 `inHand = 2`），
     * 所以这里先把它摆掉（降成 1 = 台面任意），再验证「没有手中球时不能摆」。
     */
    expect(match.inHandLevel).toBe(InHandLevel.D_AREA);
    expect(match.placeCueBall(-1.2, 0.1)).toBe(true);
    match.setInHandLevel(InHandLevel.NONE);
    expect(match.inHandLevel).toBe(InHandLevel.NONE);
    expect(match.inHand).toBe(false);
    const after = { x: cue.position.x, z: cue.position.z };
    expect(match.placeCueBall(-0.8, 0.05)).toBe(false);
    // 「一点不动」= 与**被拒绝之前**完全一致（`before` 是开局球位，那时已经摆过一次了）
    expect(cue.position.x).toBe(after.x);
    expect(cue.position.z).toBe(after.z);
    expect(cue.position.x).not.toBe(before.x);
  });

  it('等级 2 放好一次 ⇒ 自动降档到 1（逐字复刻 _onRespotCueballResponse）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    match.setInHandLevel(InHandLevel.D_AREA);
    expect(match.inHand).toBe(true);

    expect(match.placeCueBall(-1.2, 0.1)).toBe(true);
    const cue = match.world.cueBall!;
    expect(cue.position.x).toBeCloseTo(-1.2, 12);
    expect(cue.position.z).toBeCloseTo(0.1, 12);
    expect(cue.position.y).toBeCloseTo(0.88 + cue.radius, 12);
    expect(cue.active).toBe(true);
    expect(match.inHandLevel).toBe(InHandLevel.ANYWHERE);

    // 渲染侧同步（`maxMeshPhysicsDelta` 必须回到 0）
    expect(match.maxMeshPhysicsDelta()).toBe(0);
    expect(actors[0].position.x).toBeCloseTo(-1.2, 12);

    // 等级 1 = 台面任意位置（比原版宽松的那一档，见 localMatch 文件头）
    expect(match.placeCueBall(0.8, 0.3)).toBe(true);
    expect(cue.position.x).toBeCloseTo(0.8, 12);
    expect(match.maxMeshPhysicsDelta()).toBe(0);
  });

  it('模拟中（SIMULATING）拒绝摆位', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    match.setInHandLevel(InHandLevel.D_AREA);
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.2, sideSpin: 0, verticalSpin: 0 })).toBe(
      true,
    );
    expect(match.placeCueBall(-1.2, 0)).toBe(false);
  });

  it('摆球编辑器：非母球的球不需要「在手中」，但同样要等这一杆结束', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const red = match.world.balls[1];
    expect(red.number).toBe(1);

    expect(match.placeBallAtIndex(1, 0.4, 0.2)).toBe(true);
    expect(red.position.x).toBeCloseTo(0.4, 12);
    expect(red.position.z).toBeCloseTo(0.2, 12);
    expect(match.maxMeshPhysicsDelta()).toBe(0);
    /*
     * 🔴 2026-11 起**开局就是 D 区手中球**，所以母球此刻**是**可以摆的（这不是本用例要测的东西）。
     * 把它消耗掉之后再验证「没有手中球时拒绝」。
     */
    expect(match.placeCueBall(-1.2, 0)).toBe(true);
    match.setInHandLevel(InHandLevel.NONE);
    expect(match.placeCueBall(-1.0, 0)).toBe(false);
  });

  it('出杆会把母球从「手中」清掉（原版 checkResult 的 t.inHand = 0）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    match.setInHandLevel(InHandLevel.D_AREA);
    expect(match.inHand).toBe(true);
    match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.05, sideSpin: 0, verticalSpin: 0 });
    expect(match.inHand).toBe(false);
  });

  it('🔴 母球真的落袋 ⇒ 本杆结束自动进入 inHand = 2，且母球被放回台面（不会卡死）', () => {
    /*
     * 这一条盯的是「advanceFrame 的布尔 inHand → 本工程的 0/1/2 等级」这条链：
     * `finishShot()` 里 `_inHand = advance.inHand ? 2 : 0`，并且把落袋后
     * `active = false` 的母球放回 D 区开球点（安全网）——否则 `cueBallState()`
     * 会返回 null，瞄准/球杆/出杆全都拿不到锚点。
     *
     * 球位：母球 (0, 0.5) 正对南中袋直推（`aimYaw = −π/2`）——
     * 这是 `packages/sim-core/test/physics/offTable.test.ts` 里已经钉死的
     * 「中袋直推必定落袋」位形，不是自己猜的。
     */
    const actors = makeActors(2);
    const match = new LocalMatch({ mesh: MESH, actors, ballSet: [0, 0, 0.5, 1, -0.9, -0.5] });
    const cue = match.world.cueBall;

    expect(
      match.shoot({ aimYaw: -Math.PI / 2, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 }),
    ).toBe(true);
    let frames = 0;
    while (match.phase === MatchPhase.SIMULATING && frames < 60 * 60) {
      match.update(1 / 60);
      frames++;
    }
    expect(match.phase).toBe(MatchPhase.READY);

    // 母球进袋
    expect(match.lastShot?.pottedIndices).toContain(0);
    // 进入「手中球 + 仅 D 区」那一档
    expect(match.inHandLevel).toBe(InHandLevel.D_AREA);
    expect(match.inHand).toBe(true);
    // 安全网：母球仍然在台面上（被放回 D 区开球点），不会出现「没有母球」的死局
    expect(cue.active).toBe(true);
    expect(match.cueBallState()).not.toBeNull();
    expect(match.maxMeshPhysicsDelta()).toBe(0);

    // 而且可以把它摆到 D 区里任意合法位置
    expect(match.placeCueBall(-1.2, 0.12)).toBe(true);
    expect(cue.position.x).toBeCloseTo(-1.2, 12);
    expect(match.inHandLevel).toBe(InHandLevel.ANYWHERE);
  });
});

/**
 * 联机形态（T5/T6）：本地不再跑权威，只**播关键帧** + **镜像服务端局面**。
 *
 * 这一组测试盯的是「两份真相不要打架」：
 * 本地物理绝不能悄悄推进（否则画面会与服务端分叉），
 * 而关键帧必须真的写到渲染网格上。
 */
describe('联机形态：本地权威关闭 + 关键帧播放', () => {
  /** 造一段 3 帧的关键帧：第 0 帧为初始位，之后母球每帧 +0.1 m；第 5 号球第 2 帧起消失 */
  function makeTrace(): Trace {
    const trace = createTrace(1, 1, 3);
    const balls = createWorld({ mesh: MESH }).balls;
    for (let f = 0; f < 3; f++) {
      for (let i = 0; i < balls.length; i++) {
        const ball = balls[i];
        const gone = i === 5 && f >= 2;
        writeBallFrame(
          trace,
          f,
          i,
          gone ? Number.NaN : ball.position.x + (i === 0 ? 0.1 * f : 0),
          gone ? Number.NaN : ball.position.y,
          gone ? Number.NaN : ball.position.z,
          0,
          0,
          0,
        );
      }
    }
    trace.stateHash = computeStateHash(trace);
    return trace;
  }

  it('关掉本地权威后：update() 不推进物理，shoot() 直接拒绝', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const before = match.world.balls.map((b) => b.position.x);

    match.setAuthorityEnabled(false);
    expect(match.authorityEnabled).toBe(false);

    // 就算进入「模拟中」，也不该真的 step（联机时物理不在本地）
    for (let i = 0; i < 30; i++) match.update(1 / 60);

    expect(match.world.balls.map((b) => b.position.x)).toEqual(before);
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 })).toBe(
      false,
    );
  });

  it('回放态：阶段变 PLAYBACK，出杆被拒；结束后回到 READY', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    match.beginPlayback();
    expect(match.phase).toBe(MatchPhase.PLAYBACK);
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 })).toBe(
      false,
    );

    match.endPlayback();
    expect(match.phase).toBe(MatchPhase.READY);
  });

  it('🔴 联机等待态：出杆后立刻离开 READY（关掉瞄准线）+ 0.5 s 自动起身', () => {
    /*
     * 这条盯的是 2026-11 主人实测的一个 bug：
     * 联机出杆后**球杆一直举着、母球轨迹线还跟着镜头转**。
     *
     * 根因：联机不走 `shoot()`，于是它里面那两件事都没发生 ——
     *   ① `_phase` 离开 READY（`gview.ts` 的瞄准线门控正是 `phase === READY`）；
     *   ② `_autoStandCountdown = 0.5`（自动起身）。
     */
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    expect(match.phase).toBe(MatchPhase.READY);

    match.beginAwaitingShot();
    expect(match.phase).toBe(MatchPhase.WAITING);
    // 等待态不能出杆（避免连点），也不能被误当成「可以瞄准」
    expect(match.shoot({ aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 })).toBe(
      false,
    );

    // 0.5 s 后应当自动起身（与单机出杆后同一时序）
    expect(match.consumeAutoStand()).toBe(false);
    for (let i = 0; i < 40; i++) match.update(1 / 60); // 0.667 s
    expect(match.consumeAutoStand()).toBe(true);

    // 服务端拒绝/超时 → 退回可瞄准态，不能把玩家卡死
    match.abortAwaiting();
    expect(match.phase).toBe(MatchPhase.READY);
  });

  it('🔴 自动起身的计时**独立于 update()**：播放关键帧期间也要走', () => {
    /*
     * 2026-11 主人实测（同一 bug 的第二层）：
     * 修好「出杆进 WAITING」之后，**俯身视角仍然不抬起、球杆还举着**。
     *
     * 根因：`update()` 里那句计时在联机播放期间**根本不会被调用**
     * （`GView.tick()` 在播放分支里跳过 `match.update()`），
     * 于是计时冻在 0.48 s 左右，玩家维持俯身看完 7 秒回放。
     *
     * 修法：把计时抽成 `tickStandTimer()`，播放期间由 `tick()` 单独喂。
     */
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    match.beginAwaitingShot();
    match.beginPlayback(); // 模拟「关键帧到了，进播放态」

    // 播放期间不调 update()，只喂 tickStandTimer —— 计时仍然要走到点
    expect(match.consumeAutoStand()).toBe(false);
    for (let i = 0; i < 40; i++) match.tickStandTimer(1 / 60); // 0.667 s
    expect(match.consumeAutoStand()).toBe(true);
  });

  it('等待态收到关键帧 → 直接进 PLAYBACK（不经过 READY）', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    match.beginAwaitingShot();
    match.beginPlayback();
    expect(match.phase).toBe(MatchPhase.PLAYBACK);
    match.endPlayback();
    expect(match.phase).toBe(MatchPhase.READY);
  });

  it('applyTraceFrame 真的把关键帧写到渲染网格（含落袋球隐藏）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const trace = makeTrace();
    const startX = actors[0].position.x;

    // 第 0 帧
    match.applyTraceFrame(trace, 0, 0);
    expect(actors[0].isVisible).toBe(true);
    expect(actors[5].isVisible).toBe(true);

    // 第 1 帧与第 2 帧之间（alpha = 0.5）→ 母球应在两帧中点
    const f1 = new Float32Array(6);
    const f2 = new Float32Array(6);
    readBallFrame(trace, 1, 0, f1);
    readBallFrame(trace, 2, 0, f2);
    match.applyTraceFrame(trace, 1, 0.5);
    expect(actors[0].position.x).toBeCloseTo((f1[0] + f2[0]) / 2, 5);

    // 第 2 帧：5 号球已落袋 → 隐藏
    match.applyTraceFrame(trace, 2, 0);
    expect(actors[5].isVisible).toBe(false);

    // 关键帧只写网格，不写物理世界（物理世界仍是原样）
    expect(match.world.balls[0].position.x).toBe(startX);
  });

  it('两帧之间插值：alpha 起作用（不是硬跳）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    const trace = makeTrace();

    match.applyTraceFrame(trace, 0, 0);
    const x0 = actors[0].position.x;
    match.applyTraceFrame(trace, 0, 0.5);
    const xHalf = actors[0].position.x;
    match.applyTraceFrame(trace, 1, 0);
    const x1 = actors[0].position.x;

    expect(xHalf).toBeGreaterThan(x0);
    expect(xHalf).toBeLessThan(x1);
    expect(xHalf - x0).toBeCloseTo(x1 - xHalf, 6);
  });

  it('syncSnapshot 写进镜像世界 + 网格，并尊重 active（落袋球隐藏）', () => {
    const actors = makeActors(BALL_COUNT);
    const match = new LocalMatch({ mesh: MESH, actors });
    match.setAuthorityEnabled(false);

    const snapshot = match.world.balls.map((b, i) => ({
      number: b.number,
      x: i === 0 ? 0.5 : b.position.x,
      y: b.position.y,
      z: i === 0 ? -0.3 : b.position.z,
      active: i !== 3,
    }));

    match.syncSnapshot(snapshot);

    expect(match.world.balls[0].position.x).toBeCloseTo(0.5, 12);
    expect(actors[0].position.x).toBeCloseTo(0.5, 12);
    expect(match.world.balls[3].active).toBe(false);
    expect(actors[3].isVisible).toBe(false);
    // 镜像之后「渲染位 == 物理位」仍然成立
    expect(match.maxMeshPhysicsDelta()).toBe(0);
  });

  it('setTurnInfo 把轮次/比分/手中球换成服务端的答案', () => {
    const match = new LocalMatch({
      mesh: MESH,
      actors: makeActors(BALL_COUNT),
      hotseat: false,
      mySeat: 1,
    });
    expect(match.isMyTurn).toBe(false); // 开局轮到座位 0

    match.setTurnInfo({ playerIndex: 1, ballOn: 2, inHand: 2, scores: [12, 7] });

    expect(match.isMyTurn).toBe(true);
    expect(match.playerIndex).toBe(1);
    expect(match.ballOnMask).toBe(2);
    expect(match.inHand).toBe(true);
    expect(match.inHandLevel).toBe(InHandLevel.D_AREA);
    expect(match.frame.players[0].score).toBe(12);
    expect(match.frame.players[1].score).toBe(7);
  });

  it('setMySeat / setHotseat 可以在运行期切换（联机握手后才拿得到座位）', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    expect(match.hotseat).toBe(true);

    match.setHotseat(false);
    match.setMySeat(1);
    expect(match.hotseat).toBe(false);
    expect(match.mySeat).toBe(1);
    expect(match.isMyTurn).toBe(false);
  });

  it('applyTraceToWorld 把镜像世界停在关键帧的某一帧（预测起点才对）', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(BALL_COUNT) });
    const trace = makeTrace();

    match.applyTraceToWorld(trace, 2);
    const out = new Float32Array(6);
    readBallFrame(trace, 2, 0, out);
    expect(match.world.balls[0].position.x).toBeCloseTo(out[0], 5);
    expect(match.world.balls[5].active).toBe(false); // 第 2 帧已落袋
    expect(match.world.balls[0].asleep).toBe(true);
  });
});
