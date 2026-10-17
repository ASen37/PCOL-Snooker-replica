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
   *
   * ## 🔴 同名去重（2026-11 主人实测：日志里两个 `PLAYER 1`）
   *
   * 两个窗口都不带 `?name=` 时，客户端默认名都是 `'PLAYER 1'`
   * （`client/src/main.ts` 的 `queryParam('name') ?? 'PLAYER 1'`）⇒
   * 服务端日志、`ROOM_STATE`、对手 HUD 上全是同一个名字，**分不清谁是谁**。
   *
   * 去重放在**服务端**而不是客户端：
   * - 客户端各改各的默认名解决不了「两个人手填了同名」；
   * - 名字是**房间里**的唯一标签（比分栏、`ROOM_STATE` 都靠它），只有服务端知道全局；
   * - 客户端不需要改一行即可获得「PLAYER 1 / PLAYER 2」。
   *
   * 规则：与**现存座位**重名时，从 2 开始往后找第一个没被占用的 `名字 (n)`。
   * （用后缀而不是「PLAYER 2」这种整体替换，是因为主人可能自己填了 `BOB`，
   *   那样 `BOB (2)` 比 `PLAYER 2` 更如实。）
   */
  join(displayName: string, stickName: string, human = true): Seat | null {
    if (this.isFull) return null;

    let index = 0;
    while (this.seats.some((s) => s.index === index)) index += 1;

    this.playerSeq += 1;
    const seat: Seat = {
      index,
      playerId: `${this.id}-p${this.playerSeq}`,
      // ⚠️ 去重后的名字才是「房间里唯一的名字」，日志/HUD/比分栏都用它
      displayName: this.uniqueDisplayName(displayName),
      stickName,
      connected: true,
      human,
    };
    this.seats.push(seat);
    this.seats.sort((a, b) => a.index - b.index);
    return seat;
  }

  /**
   * 取一个在**本房间内唯一**的显示名。
   *
   * ## 规则：把名字里的数字往上加，而不是加后缀
   *
   * 2026-11 主人看到日志 `PLAYER 1` / `PLAYER 1 (2)` 后明确要求：
   * 「**不能直接把 1 改成 2 吗？**」—— 对，直接改成 `PLAYER 2` 更干净，也像原版。
   *
   * | 输入 | 已占用 `PLAYER 1` 时得到 |
   * | --- | --- |
   * | `PLAYER 1` | **`PLAYER 2`** |
   * | `PLAYER 7` | `PLAYER 8` |
   * | `BOB` | `BOB 2`（没有数字就补一个，保持可读） |
   * | `BOB 3` | `BOB 4` |
   *
   * 只跟**现存座位**比：有人让座后名字会被释放，下一位可以重新用回原名。
   */
  private uniqueDisplayName(raw: string): string {
    const taken = new Set(this.seats.map((s) => s.displayName));
    if (!taken.has(raw)) return raw;

    // 末尾的整数（`PLAYER 1` → 前缀 `PLAYER `、数字 1）；没有就当前缀处理
    const m = /^(.*?)(\d+)$/.exec(raw);
    const prefix = m ? m[1] : `${raw} `;
    // `PLAYER 1` 被占 ⇒ 从 2 开始试；`PLAYER 7` 被占 ⇒ 从 8 开始试
    let n = m ? Number(m[2]) + 1 : 2;
    for (let guard = 0; guard < 100; guard += 1, n += 1) {
      const candidate = `${prefix}${n}`;
      if (!taken.has(candidate)) return candidate;
    }
    // 理论上到不了（一个房间最多 2 个座位）；保底给个一定唯一的名字
    return `${prefix}${this.playerSeq}`;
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
      seats: this.seats.map((s): SeatInfo => ({
        index: s.index,
        playerId: s.playerId,
        displayName: s.displayName,
        stickName: s.stickName,
        connected: s.connected,
        human: s.human,
      })),
    };
  }

  /**
   * 权威局面（`GAME_STATE` 的载荷）。
   *
   * ⚠️ `inHand` 取的是 `TableAuthority.inHandLevel`（**0/1/2 三态**，原版 `_gContext.inHand`）：
   * - 开球 / 犯规 / 母球落袋 ⇒ `2`（**仅 D 区**）；
   * - 玩家摆好一次 ⇒ `1`（原版 `inHand > 1 && (inHand = 1)`，**区域仍是 D 区**）；
   * - 出杆后由 `advanceFrame()` 重新判定 ⇒ 回到 `0` 或 `2`。
   *
   * 配合服务端兜底（`prepareCueBallInHand()` 先把母球放回 D 区开球点），
   * 完整时序是：
   * ```
   * 一杆结束 → 兜底放回 D 区 → GAME_STATE(inHand=2) → 玩家 PLACE_BALL（D 区内）
   *          → GAME_STATE(inHand=1) → 玩家可再按 P 在 D 区内再摆 → 出杆
   * ```
   */
  gameStatePayload(): GameStatePayload {
    const frame = this.table.frame;
    return {
      playerIndex: frame.playerIndex,
      ballOn: frame.ballOn,
      inHand: this.table.inHandLevel,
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
    /*
     * 判据用**等级**（`inHandLevel`）而不是规则的布尔：
     * 等级 1（摆过一次之后）仍然允许再摆 —— 原版 `P` 键的条件就是 `inHand > 0`，
     * 不是 `inHand === 2`。`placeCueBall()` 会按等级自己收紧合法区域。
     */
    if (this.table.inHandLevel === 0) {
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
      // `placeCueBall()` 已经把等级从 2 降到 1（原版 `inHand > 1 && (inHand = 1)`），
      // 所以这条 note 里的等级是**摆完之后**的值。
      note:
        `座位 ${seat.index} 把母球摆到 (${position.x.toFixed(3)}, ${position.z.toFixed(3)})` +
        `；手中球等级 → ${this.table.inHandLevel}`,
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
    throw new ServerError(
      ErrorCode.BAD_PAYLOAD,
      `${field} 必须在 ${min}..${max} 之间（收到 ${n}）`,
    );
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
