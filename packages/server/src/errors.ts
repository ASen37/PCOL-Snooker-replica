/**
 * 服务端错误码。
 *
 * ⚠️ 为什么要有码（而不是只回一句人话）：
 *    `docs/10 §7.1` 要求「版本不匹配直接拒绝，并在 WELCOME 里回明确原因」——
 *    玩家界面上要能区分「房间满了」和「版本不一致」，否则只能看到「连不上」。
 *    客户端按 `code` 分支，`message` 只用于日志与提示文案。
 */
export class ServerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ServerError';
  }
}

/** 常用错误码（集中一处，免得两端各写一份字符串） */
export const ErrorCode = {
  /** 载荷不是合法 JSON 信封 */
  BAD_MESSAGE: 'BAD_MESSAGE',
  /** 载荷字段缺失/越界 */
  BAD_PAYLOAD: 'BAD_PAYLOAD',
  /** 客户端发了服务端才该发的消息（或反之） */
  BAD_DIRECTION: 'BAD_DIRECTION',
  /** 协议版本不一致（docs/10 §7.1） */
  VERSION_MISMATCH: 'VERSION_MISMATCH',
  /** 重复 JOIN */
  ALREADY_JOINED: 'ALREADY_JOINED',
  /** 还没 JOIN 就发别的消息 */
  NOT_JOINED: 'NOT_JOINED',
  /** 还没轮到这位玩家 */
  NOT_YOUR_TURN: 'NOT_YOUR_TURN',
  /** 房间已坐满两人 */
  ROOM_FULL: 'ROOM_FULL',
  /** 本阶段未实现的 opcode（预留项） */
  UNSUPPORTED: 'UNSUPPORTED',
  /** 本阶段未实现的业务（如权威模拟） */
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
} as const;
