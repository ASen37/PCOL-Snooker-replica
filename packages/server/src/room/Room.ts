import { makeGameContext, type GameContext, type RefResult } from '@pcol/sim-core';

/**
 * 座位。
 *
 * ⚠️ 设计决议（docs/10 §6.2）：玩家的「相机」是**纯本地对象**，不进协议；
 *    服务端只关心「这个座位上坐着谁」以及「轮到谁」。
 */
export interface Seat {
  index: number;
  /** 玩家标识（服务端生成） */
  playerId: string;
  displayName: string;
  stickName: string;
  /** 是否已连接 */
  connected: boolean;
  /** 是否是人类（false 表示 AI） */
  human: boolean;
}

/**
 * 一个双人对战房间。
 *
 * 来源：docs/10 §1.2 架构图、§8.3 联机形态
 *
 * ⚠️ 权威模型（docs/10 §5.2）：
 *    服务端是唯一跑物理与规则的地方。客户端只发 `SHOT`，
 *    收到 `SHOT_RESULT`（含关键帧 Trace）后播放。
 */
export class Room {
  readonly id: string;
  readonly seats: Seat[] = [];
  readonly context: GameContext = makeGameContext();

  /** 当前是第几杆（单调递增，用作关键帧序号与随机种子来源） */
  shotSeq = 0;

  constructor(id: string) {
    this.id = id;
  }

  get isFull(): boolean {
    return this.seats.length >= 2;
  }

  /** 加入一个座位；返回分配到的座位，房间满则返回 null */
  join(displayName: string, stickName: string, human = true): Seat | null {
    if (this.isFull) return null;
    const index = this.seats.length;
    const seat: Seat = {
      index,
      playerId: `${this.id}-p${index + 1}`,
      displayName,
      stickName,
      connected: true,
      human,
    };
    this.seats.push(seat);
    return seat;
  }

  leave(playerId: string): void {
    const seat = this.seats.find((s) => s.playerId === playerId);
    if (seat) seat.connected = false;
  }

  /**
   * 处理一次击球并产出判定结果。
   *
   * ⚠️ TODO(M4b)：实现。
   *
   * 步骤（docs/10 §5.2 的流程图）：
   * 1. **校验**：是否轮到该玩家、球是否在手中、D 区合法性
   * 2. **种子化**：`rng = seeded(shotSeq)`（docs/10 §5.3）
   * 3. **重建 strokeVars**：用 STICK_SPECS + 母球位置，从语义参数重建 8 元素数组
   * 4. **跑物理**：`world.step()` 直到全部球停止
   * 5. **记录关键帧**：产出 Trace（含事件与 stateHash）
   * 6. **判定规则**：`SnookerRules.checkResult` 写入 RefResult
   * 7. **推进状态**：更新 context.playerIndex / ballOn
   * 8. **广播** `SHOT_RESULT { shotSeq, seed, trace, events, judge }`
   */
  handleShot(playerId: string, shot: unknown): RefResult {
    void playerId;
    void shot;
    throw new Error('Room.handleShot 尚未实现（M4b）');
  }
}
