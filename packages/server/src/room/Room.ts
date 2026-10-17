import type { GameStatePayload, RoomStatePayload, SeatInfo } from '@pcol/protocol';
import type { CollisionMeshJson, ShotParams } from '@pcol/sim-core';
import { ErrorCode, ServerError } from '../errors.js';
import { loadCollisionMeshJson } from '../sim/mesh.js';
import { TableAuthority, type ShotOutcome } from '../sim/TableAuthority.js';

/**
 * 座位。
 *
 * ⚠️ 设计决议（docs/10 §6.2）：玩家的「相机」是**纯本地对象**，不进协议；
 *    服务端只关心「这个座位上坐着谁」以及「轮到谁」。
 */
export interface Seat {
  index: number;
  /** 玩家标识（服务端生成，全局唯一且不复用） */
  playerId: string;
  displayName: string;
  stickName: string;
  /** 是否已连接 */
  connected: boolean;
  /** 是否是人类（false 表示 AI） */
  human: boolean;
}

/** 本期固定双人对战（docs/10 §0.2 R3：不做房间列表/观战） */
export const MAX_SEATS = 2;

export interface RoomOptions {
  /** 碰撞网格；缺省从仓库 `assets/config/` 读（进程内缓存） */
  mesh?: CollisionMeshJson;
  /** 球位数据（默认 `BALL_SET`） */
  ballSet?: readonly number[];
}

/**
 * 一个双人对战房间。
 *
 * 来源：docs/10 §1.2 架构图、§8.3 联机形态
 *
 * ⚠️ 权威模型（docs/10 §5.2）：
 *    服务端是唯一跑物理与规则的地方（`TableAuthority`）。客户端只发 `SHOT`，
 *    收到 `SHOT_RESULT`（含关键帧 Trace）后播放。
 *
 * ⚠️ 本类**不碰任何 socket**（不 import `ws`）：房间是纯领域对象，
 *    谁坐在哪个座位上由 `Hub` 维护。这样房间逻辑可以在单元测试里
 *    不起服务器就跑（`test/room.test.ts`）。
 */
export class Room {
  readonly id: string;
  readonly seats: Seat[] = [];
  /** 这张台子的权威物理与局面状态 */
  readonly table: TableAuthority;

  /**
   * `playerId` 的流水号。
   *
   * ⚠️ 必须**单调递增**、不随座位回收回退：否则「座位 0 换人后 playerId 与
   *    旧连接相同」，会让「谁是谁」在日志与重连语义里彻底糊掉。
   */
  private playerSeq = 0;

  constructor(id: string, options: RoomOptions = {}) {
    this.id = id;
    this.table = new TableAuthority({
      mesh: options.mesh ?? loadCollisionMeshJson(),
      ...(options.ballSet ? { ballSet: options.ballSet } : {}),
    });
  }

  /** 已完成杆数（关键帧序号） */
  get shotSeq(): number {
    return this.table.shotSeq;
  }

  get isFull(): boolean {
    return this.seats.length >= MAX_SEATS;
  }

  get isEmpty(): boolean {
    return this.seats.length === 0;
  }

  seatOf(playerId: string): Seat | undefined {
    return this.seats.find((s) => s.playerId === playerId);
  }

  /** 当前轮到的座位（`frame.playerIndex` 是座位号，不是数组下标） */
  currentSeat(): Seat | undefined {
    return this.seats.find((s) => s.index === this.table.playerIndex);
  }

  /**
   * 加入一个座位；返回分配到的座位，房间满则返回 `null`。
   *
   * ⚠️ **座位回收**：有人退出后，新玩家坐回**最小空闲座位号**，
   *    而不是让座位号一直往上涨。本期不做断线重连（docs/16 §5 D5），
   *    所以「退出 = 让座」是这里唯一诚实的语义。
   */
  join(displayName: string, stickName: string, human = true): Seat | null {
    if (this.isFull) return null;

    let index = 0;
    while (this.seats.some((s) => s.index === index)) index += 1;

    this.playerSeq += 1;
    const seat: Seat = {
      index,
      playerId: `${this.id}-p${this.playerSeq}`,
      displayName,
      stickName,
      connected: true,
      human,
    };
    this.seats.push(seat);
    this.seats.sort((a, b) => a.index - b.index);
    return seat;
  }

  /** 让座（断线/主动离开）；返回被移除的座位 */
  leave(playerId: string): Seat | undefined {
    const index = this.seats.findIndex((s) => s.playerId === playerId);
    if (index < 0) return undefined;
    const [seat] = this.seats.splice(index, 1);
    return seat;
  }

  /** 广播用的房间状态（`ROOM_STATE` 的载荷） */
  statePayload(): RoomStatePayload {
    return {
      roomId: this.id,
      seats: this.seats.map(
        (s): SeatInfo => ({
          index: s.index,
          playerId: s.playerId,
          displayName: s.displayName,
          stickName: s.stickName,
          connected: s.connected,
          human: s.human,
        }),
      ),
    };
  }

  /**
   * 权威局面（`GAME_STATE` 的载荷）。
   *
   * ⚠️ `inHand` 直接取规则状态 `requiresInHand`：开球、母球落袋、以及**摆好之后到出杆之前**
   *    都是 `2`（仅 D 区）。T7 起这条语义要连起来读：
   *    - 服务端先把母球放回 D 区开球点（兜底，保证没有「无母球」局面）；
   *    - 玩家随后可以用 `PLACE_BALL` 在 D 区内自选位置，服务端校验通过就广播新的 `GAME_STATE`；
   *    - 出杆时 `advanceFrame()` 重新算 `requiresInHand`。
   *    为什么不降成 `1`（台面任意位置）：`TableAuthority.placeCueBall()` 的注释里有完整理由。
   */
  gameStatePayload(): GameStatePayload {
    const frame = this.table.frame;
    return {
      playerIndex: frame.playerIndex,
      ballOn: frame.ballOn,
      inHand: frame.requiresInHand ? 2 : 0,
      scores: [frame.players[0].score, frame.players[1].score],
      balls: this.table.snapshot(),
    };
  }

  /**
   * 处理一次击球并产出权威结果。
   *
   * 步骤（`docs/10 §5.2` 的流程图，实现在 `TableAuthority.applyShot`）：
   * 校验（轮次 / 母球在台面）→ 种子化 → 重建 strokeVars → 跑物理并录关键帧
   * → 判定 → 推进局面 → 重摆 / 母球手中球 → 广播（由 `Hub` 做）。
   *
   * @throws {ServerError} 未入座 / 没轮到该玩家 / 载荷非法 / 母球不在台面
   */
  handleShot(playerId: string, shot: unknown): ShotOutcome {
    const seat = this.seatOf(playerId);
    if (!seat) {
      throw new ServerError(ErrorCode.NOT_JOINED, '先 JOIN 入座才能出杆');
    }
    if (this.table.playerIndex !== seat.index) {
      throw new ServerError(
        ErrorCode.NOT_YOUR_TURN,
        `现在轮到座位 ${this.table.playerIndex}，你是座位 ${seat.index}`,
      );
    }

    return this.table.applyShot(parseShotPayload(shot));
  }

  /**
   * 处理一次**手中球摆放**（`PLACE_BALL`，T7）。
   *
   * ## 三道校验（顺序即优先级，任一不过就回一条明确的中文 ERROR）
   *
   * 1. **轮次**：只有轮到的那一方能摆（否则对手就能趁你等着时把母球搬到袋口）；
   * 2. **是否处于手中球状态**：`frame.requiresInHand` 为假时**任何时刻都不能摆**——
   *    这一条是关键，少了它 `PLACE_BALL` 就成了「随时瞬移母球」的外挂；
   * 3. **落点是否合法**：委托 `table.placeCueBall()`，它调的是 `@pcol/sim-core` 的
   *    `validatePlacement()`（台面内 / 不重叠 / 手中球时在 D 区内），**与客户端预览同一个函数**。
   *
   * ## 与「自动放回 D 区」兜底的关系
   *
   * 兜底（`TableAuthority.prepareCueBallInHand`）在**一杆刚结束时**就把母球放到 D 区开球点，
   * 所以本方法进来时母球通常已经在台面上了——这里做的是「把它挪到玩家选的点」。
   * 两条路不冲突：兜底保证局面不会卡死，本方法保证玩家的选择被权威确认。
   *
   * ## 为什么只广播 `GAME_STATE`（没有 `SHOT_RESULT`）
   *
   * 摆球不是一杆：没有关键帧、没有判罚、不推进轮次。客户端需要知道的全部事实
   * （新球位 + `inHand`）都在 `GAME_STATE` 里，多造一条消息只会增加两端不一致的机会。
   *
   * @throws {ServerError} 未入座 / 没轮到该玩家 / 不是手中球 / 载荷非法 / 落点不合法
   */
  handlePlaceBall(playerId: string, payload: unknown): PlaceBallResult {
    const seat = this.seatOf(playerId);
    if (!seat) {
      throw new ServerError(ErrorCode.NOT_JOINED, '先 JOIN 入座才能摆放母球');
    }
    if (this.table.playerIndex !== seat.index) {
      throw new ServerError(
        ErrorCode.NOT_YOUR_TURN,
        `现在轮到座位 ${this.table.playerIndex}，你是座位 ${seat.index}，不能摆球`,
      );
    }
    if (!this.table.frame.requiresInHand) {
      throw new ServerError(
        ErrorCode.NOT_IN_HAND,
        '母球不在手中：只有开球或母球落袋后（手中球）才能摆放',
      );
    }

    const { x, z } = parsePlaceBallPayload(payload);
    const outcome = this.table.placeCueBall(x, z);
    const position = outcome.position;
    if (!outcome.verdict.ok || !position) {
      throw new ServerError(
        ErrorCode.PLACE_REJECTED,
        `落点不合法（x=${x.toFixed(3)}, z=${z.toFixed(3)}）：${outcome.verdict.reason}`,
      );
    }

    return {
      playerIndex: seat.index,
      position,
      note: `座位 ${seat.index} 把母球摆到 (${position.x.toFixed(3)}, ${position.z.toFixed(3)})`,
    };
  }
}

/** `PLACE_BALL` 处理成功后的产出（`Session` 用它写日志并广播 `GAME_STATE`） */
export interface PlaceBallResult {
  /** 摆放方的座位号 */
  playerIndex: number;
  /** 权威球心坐标（服务端算的 y，客户端给的不作数） */
  position: { x: number; y: number; z: number };
  /** 中文说明（进日志） */
  note: string;
}

/** 力度/塞/角度的合法范围（协议边界不可信，docs/10 §5.2） */
const SHOT_RANGE = {
  power: [0, 1] as const,
  spin: [-1, 1] as const,
};

function readNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, `${field} 必须是有限数字`);
  }
  return value;
}

function readRanged(value: unknown, field: string, [min, max]: readonly [number, number]): number {
  const n = readNumber(value, field);
  if (n < min || n > max) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, `${field} 必须在 ${min}..${max} 之间（收到 ${n}）`);
  }
  return n;
}

/**
 * `PLACE_BALL` 载荷 → `{x, z}`。
 *
 * ⚠️ 只有 x/z 被采信，`y` **一律忽略**：球心高度 = 台面 + 球半径，由服务端算。
 *    接受客户端给的 y 等于允许「把球放到台面以下」，那是给改包留后门
 *    （`World.placeBall()` 本身不校验高度，见协议 `PlaceBallPayload` 的注释）。
 */
function parsePlaceBallPayload(data: unknown): { x: number; z: number } {
  if (typeof data !== 'object' || data === null) {
    throw new ServerError(
      ErrorCode.BAD_PAYLOAD,
      'PLACE_BALL 缺少载荷（应形如 {"x":-1.1,"z":0.02}）',
    );
  }
  const o = data as Record<string, unknown>;
  return { x: readNumber(o.x, 'x'), z: readNumber(o.z, 'z') };
}

/**
 * `SHOT` 载荷 → `ShotParams`。
 *
 * ⚠️ 字段名刻意不同：协议用 `spinSide/spinTop`（面向玩家），
 *    sim-core 用 `sideSpin/verticalSpin`（面向物理，符号约定见 `shot.ts`）。
 *    这里做**唯一一次**换算，别在两个地方各写一份。
 */
function parseShotPayload(data: unknown): ShotParams {
  if (typeof data !== 'object' || data === null) {
    throw new ServerError(ErrorCode.BAD_PAYLOAD, 'SHOT 缺少载荷');
  }
  const o = data as Record<string, unknown>;

  return {
    aimYaw: readNumber(o.aimYaw, 'aimYaw'),
    aimPitch: readNumber(o.aimPitch, 'aimPitch'),
    power: readRanged(o.power, 'power', SHOT_RANGE.power),
    sideSpin: readRanged(o.spinSide, 'spinSide', SHOT_RANGE.spin),
    verticalSpin: readRanged(o.spinTop, 'spinTop', SHOT_RANGE.spin),
  };
}
