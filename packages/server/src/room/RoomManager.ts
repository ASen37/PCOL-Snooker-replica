import { Room, type RoomOptions } from './Room.js';

/**
 * 房间管理。
 *
 * ⚠️ 本期范围（docs/10 §0.2 R3）：
 *    **仅双人对战**，不做房间列表、观战、聊天。所以这里只是一个
 *    「默认房间 + 按需新建」的极简实现。
 *
 * ⚠️ 每个房间自带一张权威台子（`Room.table`），建房间 = 建一个 `World`
 *    （约几毫秒 + 一份缓存的碰撞网格）。所以 `sweep()` 回收空房间不只是省内存：
 *    它避免「进过房间就永远留着一个物理世界」。
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly options: RoomOptions;

  constructor(options: RoomOptions = {}) {
    this.options = options;
  }

  /** 取默认房间（单机模式与「快速开始」用） */
  getOrCreate(roomId = 'default'): Room {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Room(roomId, this.options);
      this.rooms.set(roomId, room);
    }
    return room;
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  /** 丢弃一个房间（最后一个人离开时调用） */
  drop(roomId: string): void {
    this.rooms.delete(roomId);
  }

  /** 清理空房间 */
  sweep(): void {
    for (const [id, room] of this.rooms) {
      if (room.seats.length === 0) this.rooms.delete(id);
    }
  }

  get size(): number {
    return this.rooms.size;
  }
}
