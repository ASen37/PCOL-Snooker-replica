/**
 * 协议版本。
 *
 * ⚠️ 版本协商是必须的（docs/10 §7.1）：LAN 场景下两边版本不同是常见事故，
 *    `JOIN` 与 `WELCOME` 都带此字段，不匹配直接拒绝。
 *
 * ## 版本史
 *
 * | 版本 | 变更 |
 * |---|---|
 * | 1 | T1–T7：JOIN / SHOT / PLACE_BALL / SHOT_RESULT / GAME_STATE |
 * | **2** | ① `SHOT_RESULT` 新增 `shot` + `cue`（对手复现同一段出杆动画，`docs/19` §10）；② `GAME_STATE.inHand` 从布尔改为 **0/1/2 两档**（原版语义：2 = 仅 D 区、1 = 台面任意位置，摆完降档）；③ 同名入座由服务端改名（`PLAYER 1 (2)`） |
 *
 * ⚠️ 升版是**故意**的：`inHand` 的语义变了（1 不再是「有手中球」的同义词），
 *    旧客户端把 `1` 读成「仅 D 区」，混跑会得到「服务端按全台接受、客户端按 D 区判非法」。
 *    不如直接握手拒绝。
 */
export const PROTOCOL_VERSION = 2;

/** 默认监听端口（HTTP 与 WebSocket 复用同一端口，docs/10 §8.2） */
export const DEFAULT_PORT = 7777;

/**
 * 消息操作码。
 *
 * ⚠️ 设计要点（docs/10 §7.1）：
 *    - 本期只实现双人对战所需的消息（R2/R3：不做聊天、观战、房间列表）
 *    - 但 `CHAT` / `SPECTATE` 以及 A1/A3/A4 规则改进项引入的决策节点
 *      **先预留 opcode**，这样 M4.5 不必改协议
 */
export const Op = {
  // ---- 服务端 → 客户端 ----
  WELCOME: 'WELCOME',
  ROOM_STATE: 'ROOM_STATE',
  GAME_STATE: 'GAME_STATE',
  SHOT_RESULT: 'SHOT_RESULT',
  BALL_IN_HAND: 'BALL_IN_HAND',
  ERROR: 'ERROR',
  /** `PING` 的回显（含 RTT 测量） */
  PONG: 'PONG',

  // ---- 客户端 → 服务端 ----
  JOIN: 'JOIN',
  SHOT: 'SHOT',
  PLACE_BALL: 'PLACE_BALL',
  PING: 'PING',

  // ---- 预留：本期不实现，但先占 opcode ----
  /** 聊天功能实现前不使用 */
  CHAT: 'CHAT',
  /** 观战功能实现前不使用 */
  SPECTATE: 'SPECTATE',
  /** A1 改进项：犯规后通知对手做选择 */
  AWAIT_CHOICE: 'AWAIT_CHOICE',
  /** A1 改进项：对手的选择（自己打 / 让犯规方再打） */
  CHOOSE_OPTION: 'CHOOSE_OPTION',
  /** A4 改进项：提示声明目标彩球颜色 */
  AWAIT_NOMINATION: 'AWAIT_NOMINATION',
  /** A4 改进项：声明的颜色 */
  NOMINATE_COLOR: 'NOMINATE_COLOR',
  /** A3 改进项：已授予自由球 */
  FREE_BALL_GRANTED: 'FREE_BALL_GRANTED',
} as const;

export type OpValue = (typeof Op)[keyof typeof Op];

/**
 * 每个 opcode 的**合法方向**。
 *
 * ⚠️ 为什么要单独列一份（而不是靠命名约定）：
 *    服务端收到 `WELCOME`、客户端收到 `JOIN` 都属于**协议误用**，必须直接拒绝，
 *    否则「两端各自实现一套 if」迟早会漏掉一条，而且很难在测试里发现。
 *    这张表是两端共用的**唯一真相**。
 */
export const CLIENT_TO_SERVER_OPS: readonly OpValue[] = [
  Op.JOIN,
  Op.SHOT,
  Op.PLACE_BALL,
  Op.PING,
  // 预留（A1/A4）：客户端回传的决策
  Op.CHOOSE_OPTION,
  Op.NOMINATE_COLOR,
];

export const SERVER_TO_CLIENT_OPS: readonly OpValue[] = [
  Op.WELCOME,
  Op.ROOM_STATE,
  Op.GAME_STATE,
  Op.SHOT_RESULT,
  Op.BALL_IN_HAND,
  Op.ERROR,
  Op.PONG,
  // 预留：聊天 / 观战 / A1/A3/A4 的服务端决策通知
  Op.CHAT,
  Op.SPECTATE,
  Op.AWAIT_CHOICE,
  Op.AWAIT_NOMINATION,
  Op.FREE_BALL_GRANTED,
];

/** 预留的操作码集合（便于服务端统一拒绝本期未实现的消息） */
export const RESERVED_OPS: readonly OpValue[] = [
  Op.CHAT,
  Op.SPECTATE,
  Op.AWAIT_CHOICE,
  Op.CHOOSE_OPTION,
  Op.AWAIT_NOMINATION,
  Op.NOMINATE_COLOR,
  Op.FREE_BALL_GRANTED,
];

/** 这条消息是否允许由客户端发出 */
export function isClientToServerOp(op: OpValue): boolean {
  return CLIENT_TO_SERVER_OPS.includes(op);
}

/** 这条消息是否允许由服务端发出 */
export function isServerToClientOp(op: OpValue): boolean {
  return SERVER_TO_CLIENT_OPS.includes(op);
}
