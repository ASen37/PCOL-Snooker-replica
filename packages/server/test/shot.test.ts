import { describe, expect, it } from 'vitest';
import {
  BALLS_PER_FRAME,
  FRAME_COMPONENTS_PER_BALL,
  decodeTrace,
  encodeTrace,
  readBallFrame,
  type CollisionMeshJson,
  type ShotParams,
} from '@pcol/sim-core';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { Room } from '../src/room/Room.js';
import { ErrorCode, ServerError } from '../src/errors.js';
import { TableAuthority } from '../src/sim/TableAuthority.js';

/**
 * T4 的实锤：**服务端真的在跑物理**。
 *
 * 这些测试跑的是真 `World`（22 球 + 真库边几何），不是 mock——
 * 因为这一段最容易错的地方恰恰是「接对了接口、跑错了数据」。
 *
 * 覆盖：
 * 1. 一杆之后球真的动了，且**关键帧的最后一帧 == 权威球位**（播放不会差一点）；
 * 2. 同参数的两次**独立**运行，终局与关键帧**逐位一致**（可复现性，docs/16 §6.1）；
 * 3. 空杆（没碰到任何球）→ 犯规 + 罚分 + 换手（规则链真的接上了）；
 * 4. 母球不在台面 → 明确报错而不是跑出个怪物理；
 * 5. 房间层面：座位 0 打完轮到座位 1，座位 0 不能连打。
 */

const MESH = meshJson as unknown as CollisionMeshJson;

/** 开球姿态：从 D 区朝球堆方向中等力度轻推 */
const BREAK: ShotParams = { aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 };

/** 朝后（板墙方向）轻推：一定碰不到任何球 ⇒ 空杆犯规 */
const MISS: ShotParams = { aimYaw: Math.PI, aimPitch: 0, power: 0.15, sideSpin: 0, verticalSpin: 0 };

function makeAuthority(): TableAuthority {
  return new TableAuthority({ mesh: MESH });
}

function cueBallRoom(): Room {
  return new Room('shot', { mesh: MESH });
}

describe('TableAuthority：一杆的完整链路', () => {
  it('真的跑了物理：球位变了，关键帧也录下来了', () => {
    const table = makeAuthority();
    const before = table.snapshot();
    const outcome = table.applyShot(BREAK);

    expect(outcome.shotSeq).toBe(1);
    expect(outcome.seed).toBe(1);
    expect(outcome.playerIndex).toBe(0);
    expect(outcome.inHand).toBe(false);
    expect(outcome.truncated).toBe(false);

    // 一杆至少几十帧（实测开球 424 帧 @0.0167 s ≈ 7 s）
    expect(outcome.frames).toBeGreaterThan(60);
    expect(outcome.trace.frames).toBe(outcome.frames);
    expect(outcome.trace.data.length).toBe(outcome.frames * BALLS_PER_FRAME * FRAME_COMPONENTS_PER_BALL);

    // 球真的动了（红球堆被撞散 ⇒ 至少一颗球位移 > 1 cm）
    const after = table.snapshot();
    let maxMove = 0;
    for (let i = 0; i < before.length; i++) {
      maxMove = Math.max(
        maxMove,
        Math.abs(after[i].x - before[i].x),
        Math.abs(after[i].z - before[i].z),
      );
    }
    expect(maxMove).toBeGreaterThan(0.01);
  }, 20000);

  it('关键帧最后一帧 == 权威球位（客户端播完不会「差一点」）', () => {
    const table = makeAuthority();
    const outcome = table.applyShot(BREAK);
    const trace = decodeTrace(encodeTrace(outcome.trace));
    expect(trace).not.toBeNull();

    const authoritative = table.snapshot();
    const out = new Float32Array(FRAME_COMPONENTS_PER_BALL);
    let maxDelta = 0;
    for (let i = 0; i < BALLS_PER_FRAME; i++) {
      readBallFrame(trace!, trace!.frames - 1, i, out);
      if (Number.isNaN(out[0])) {
        // 这颗球被打掉了；权威侧应当也是不可见（位置保留但不再参与）
        continue;
      }
      maxDelta = Math.max(
        maxDelta,
        Math.abs(out[0] - authoritative[i].x),
        Math.abs(out[1] - authoritative[i].y),
        Math.abs(out[2] - authoritative[i].z),
      );
    }
    // Float32 只用于渲染；0.1 mm 以内完全够（docs/10 §7.5）
    expect(maxDelta).toBeLessThan(1e-4);
  }, 20000);

  it('同参数两次独立运行：终局与关键帧逐位一致（录制不引入随机性）', () => {
    const a = makeAuthority().applyShot(BREAK);
    const b = makeAuthority().applyShot(BREAK);

    expect(b.frames).toBe(a.frames);
    expect(b.trace.stateHash).toBe(a.trace.stateHash);
    expect(b.trace.events).toEqual(a.trace.events);

    let maxDelta = 0;
    for (let i = 0; i < a.trace.data.length; i++) {
      maxDelta = Math.max(maxDelta, Math.abs(a.trace.data[i] - b.trace.data[i]));
    }
    expect(maxDelta).toBe(0);
  }, 30000);

  it('空杆（没碰到任何球）→ 犯规 + 罚分 + 换手', () => {
    const table = makeAuthority();
    const outcome = table.applyShot(MISS);

    expect(outcome.judge.foulCode).not.toBe(0);
    expect(outcome.judge.score).toBeLessThan(0);
    expect(outcome.advance.penaltyPoints).toBeGreaterThan(0);
    expect(table.frame.playerIndex).toBe(1);
    // 罚分记给对手
    expect(table.frame.players[1].score).toBeGreaterThan(0);
  }, 20000);

  it('母球不在台面上 → 明确报错（不跑物理、不推进局面）', () => {
    const table = makeAuthority();
    const cue = table.world.cueBall;
    expect(cue).toBeDefined();
    table.world.inactivateBall(cue!);

    /*
     * T7 之后这条**理论上到不了**：手中球时 `prepareCueBallInHand()` 一定会先把母球
     * 放回台面（至少是 D 区开球点），所以「球台上没有母球」只剩「世界没建好」这一种可能。
     * 这条用例因此改成守护那个**硬护栏**：真到了这里，必须是看得懂的 `BAD_STATE`，
     * 而不是跑出一个没有母球的怪物理（原来的 `NOT_IMPLEMENTED` 是「T7 还没接」的临时口径）。
     */
    try {
      table.applyShot(BREAK);
      expect.unreachable('母球不在台面时出杆应当抛错');
    } catch (err) {
      expect(err).toBeInstanceOf(ServerError);
      expect((err as ServerError).code).toBe(ErrorCode.BAD_STATE);
      expect((err as ServerError).message).toMatch(/母球不在台面上/);
    }
    expect(table.shotSeq).toBe(0);
  });
});

describe('Room：轮次与出杆权', () => {
  it('座位 0 打完 → 座位 1；座位 0 不能连打', () => {
    const room = cueBallRoom();
    const alice = room.join('ALICE', 'stickAlpha')!;
    const bob = room.join('BOB', 'stickBeta')!;

    const shotPayload = {
      power: 0.5,
      aimYaw: 0,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
      clientShotId: 1,
    };

    const first = room.handleShot(alice.playerId, shotPayload);
    expect(first.shotSeq).toBe(1);
    expect(room.table.frame.playerIndex).toBe(1);

    // 座位 0 还想再来一杆：拒绝
    try {
      room.handleShot(alice.playerId, shotPayload);
      expect.unreachable('连打应当被拒绝');
    } catch (err) {
      expect((err as ServerError).code).toBe(ErrorCode.NOT_YOUR_TURN);
    }

    // 轮到座位 1：能打，且 shotSeq 递增
    const second = room.handleShot(bob.playerId, shotPayload);
    expect(second.shotSeq).toBe(2);
    expect(second.seed).toBe(2);
  }, 30000);

  it('GAME_STATE 载荷的形状（22 球 + 比分 + 轮次）', () => {
    const room = cueBallRoom();
    const state = room.gameStatePayload();

    expect(state.balls).toHaveLength(BALLS_PER_FRAME);
    expect(state.balls.map((b) => b.number).slice(0, 2)).toEqual([0, 1]);
    expect(state.playerIndex).toBe(0);
    // 开球前 `requiresInHand = true` ⇒ 2（仅 D 区）
    expect(state.inHand).toBe(2);
    expect(state.scores).toEqual([0, 0]);
    for (const ball of state.balls) {
      expect(Number.isFinite(ball.x)).toBe(true);
      expect(Number.isFinite(ball.y)).toBe(true);
      expect(Number.isFinite(ball.z)).toBe(true);
    }
  });
});
