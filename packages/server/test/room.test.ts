import { describe, expect, it } from 'vitest';
import { Room, MAX_SEATS } from '../src/room/Room.js';
import { RoomManager } from '../src/room/RoomManager.js';
import { ErrorCode, ServerError } from '../src/errors.js';

/**
 * 房间领域对象的单元测试（不起服务器）。
 *
 * 这里钉死的是**座位语义**——它比协议容易写错得多：
 * 座位号是 `context.playerIndex` 的取值域，`playerId` 则是「谁」的身份。
 * 两者混用一次，换手/判罚就会错到无法调试。
 */

describe('Room 座位', () => {
  it('座位号从 0 开始、两人满员', () => {
    const room = new Room('r');
    expect(MAX_SEATS).toBe(2);

    const a = room.join('ALICE', 'stickAlpha');
    const b = room.join('BOB', 'stickBeta');
    expect(a?.index).toBe(0);
    expect(b?.index).toBe(1);
    expect(room.isFull).toBe(true);
    expect(room.join('CAROL', 'stickGamma')).toBeNull();
  });

  it('playerId 单调递增、不复用（座位可以回收，身份不行）', () => {
    const room = new Room('r');
    const a = room.join('ALICE', 'stickAlpha');
    room.join('BOB', 'stickBeta');
    room.leave(a!.playerId);

    const c = room.join('CAROL', 'stickGamma');
    expect(c?.index).toBe(0); // 坐回空出来的座位 0
    expect(c?.playerId).not.toBe(a?.playerId); // 但身份是新的
    expect(room.seats.map((s) => s.index)).toEqual([0, 1]);
  });

  /**
   * 🔴 2026-11 主人实测：两个窗口都不带 `?name=` ⇒ 客户端默认名都是 `PLAYER 1`
   * ⇒ 服务端日志、`ROOM_STATE`、HUD 上全是同一个名字，分不清谁是谁。
   *
   * 去重必须在**服务端**（只有它知道房间里已有哪些名字）。
   */
  it('同名入座会被改名：PLAYER 1 → PLAYER 2（原版风格，不加后缀）', () => {
    const room = new Room('r');
    const a = room.join('PLAYER 1', 'stickAlpha');
    const b = room.join('PLAYER 1', 'stickAlpha');

    expect(a?.displayName).toBe('PLAYER 1');
    // 主人 2026-11 的要求：直接把 1 改成 2，而不是 `PLAYER 1 (2)`
    expect(b?.displayName).toBe('PLAYER 2');
    expect(new Set(room.seats.map((s) => s.displayName)).size).toBe(2);

    // 让座后名字被释放：下一位可以重新用回原名
    room.leave(b!.playerId);
    expect(room.join('PLAYER 1', 'stickAlpha')?.displayName).toBe('PLAYER 2');
  });

  it('改名规则：数字往上加；没数字就补一个（BOB → BOB 2）', () => {
    const room = new Room('r');
    room.join('PLAYER 1', 'stickAlpha');
    expect(room.join('PLAYER 1', 'stickAlpha')?.displayName).toBe('PLAYER 2');
    // `PLAYER 2` 已被占 ⇒ 继续往上找 3
    expect(room.join('PLAYER 2', 'stickAlpha')).toBeNull(); // 满员

    const room2 = new Room('r2');
    room2.join('BOB', 'stickAlpha');
    expect(room2.join('BOB', 'stickAlpha')?.displayName).toBe('BOB 2');
  });

  it('statePayload 是按座位号排序的座位表', () => {
    const room = new Room('r');
    room.join('ALICE', 'stickAlpha');
    room.join('BOB', 'stickBeta');

    const payload = room.statePayload();
    expect(payload.roomId).toBe('r');
    expect(payload.seats).toEqual([
      {
        index: 0,
        playerId: 'r-p1',
        displayName: 'ALICE',
        stickName: 'stickAlpha',
        connected: true,
        human: true,
      },
      {
        index: 1,
        playerId: 'r-p2',
        displayName: 'BOB',
        stickName: 'stickBeta',
        connected: true,
        human: true,
      },
    ]);
  });

  it('currentSeat 跟着权威局面的 playerIndex 走（不是数组下标）', () => {
    const room = new Room('r');
    room.join('ALICE', 'stickAlpha');
    room.join('BOB', 'stickBeta');

    // 开局由座位 0 先打（`createFrameState` 的默认先手）
    expect(room.table.frame.playerIndex).toBe(0);
    expect(room.currentSeat()?.displayName).toBe('ALICE');

    room.table.frame.playerIndex = 1;
    expect(room.currentSeat()?.displayName).toBe('BOB');
  });

  it('isEmpty / seatOf / leave 的边界', () => {
    const room = new Room('r');
    expect(room.isEmpty).toBe(true);
    const a = room.join('ALICE', 'stickAlpha');
    expect(room.isEmpty).toBe(false);
    expect(room.seatOf(a!.playerId)?.index).toBe(0);
    expect(room.seatOf('nobody')).toBeUndefined();
    expect(room.leave('nobody')).toBeUndefined();
    expect(room.leave(a!.playerId)?.index).toBe(0);
    expect(room.isEmpty).toBe(true);
  });

  it('handleShot 的校验阶梯：未入座 → 没轮到你 → 载荷非法', () => {
    const room = new Room('r');
    const alice = room.join('ALICE', 'stickAlpha');
    const bob = room.join('BOB', 'stickBeta');
    const shot = { power: 0.5, aimYaw: 0, aimPitch: 0, spinSide: 0, spinTop: 0 };

    // ① 不是这个房间的人
    expect(() => room.handleShot('nobody', shot)).toThrowError(/JOIN/);

    // ② 轮到座位 0，座位 1 的人出杆要被挡
    expect(room.table.frame.playerIndex).toBe(0);
    try {
      room.handleShot(bob!.playerId, shot);
      expect.unreachable('没轮到却出杆，应当抛错');
    } catch (err) {
      expect(err).toBeInstanceOf(ServerError);
      expect((err as ServerError).code).toBe(ErrorCode.NOT_YOUR_TURN);
    }

    // ③ 轮到的人 + 非法载荷（力度越界）→ 明确报 BAD_PAYLOAD，而不是跑出个怪物理
    try {
      room.handleShot(alice!.playerId, { ...shot, power: 1.5 });
      expect.unreachable('力度越界，应当抛错');
    } catch (err) {
      expect((err as ServerError).code).toBe(ErrorCode.BAD_PAYLOAD);
    }
    expect(room.shotSeq).toBe(0); // 三次都没真的出杆
  });
});

describe('RoomManager', () => {
  it('getOrCreate 同一 id 返回同一房间', () => {
    const manager = new RoomManager();
    const a = manager.getOrCreate('default');
    expect(manager.getOrCreate('default')).toBe(a);
    expect(manager.size).toBe(1);
  });

  it('drop 与 sweep 都会回收房间', () => {
    const manager = new RoomManager();
    manager.getOrCreate('a');
    manager.getOrCreate('b');
    expect(manager.size).toBe(2);

    manager.drop('a');
    expect(manager.get('a')).toBeUndefined();

    manager.sweep(); // 两个房间都还空着
    expect(manager.size).toBe(0);
  });

  it('sweep 不碰有人的房间', () => {
    const manager = new RoomManager();
    manager.getOrCreate('a').join('ALICE', 'stickAlpha');
    manager.sweep();
    expect(manager.size).toBe(1);
  });
});
