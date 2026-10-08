import { Room } from './Room.js';

/**
 * 房间管理。
 *
 * ⚠️ 本期范围（docs/10 §0.2 R3）：
 *    **仅双人对战**，不做房间列表、观战、聊天。所以这里只是一个
 *    「默认房间 + 按需新建」的极简实现。
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();

  /** 取默认房间（单机模式与「快速开始」用） */
  getOrCreate(roomId = 'default'): Room {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Room(roomId);
      this.rooms.set(roomId, room);
    }
    return room;
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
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
