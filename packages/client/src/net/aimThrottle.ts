/**
 * 对手球杆同步（T2）的**发送节流**：什么时候值得把姿态发出去。
 *
 * ## 为什么要节流
 *
 * 姿态是每帧都变的连续量，无脑每帧发 = 60–165 Hz × 90 字节，纯浪费带宽，
 * 而且对手那边还得再插值 —— 采样太密反而让"抖动"更明显。
 *
 * ## 两条规则
 *
 * 1. **时间门**：最快 `MIN_INTERVAL_MS`（= 15 Hz）一条；
 * 2. **变化门**：与上次发出去的相比，差异超过阈值才发。
 *
 * 阈值是"肉眼看得出"的下限：
 *
 * | 量 | 阈值 | 依据 |
 * | --- | --- | --- |
 * | 水平角 | 0.3° | 杆长 1.47 m ⇒ 杆头在瞄准线端点移动约 7 mm，屏幕上看得出 |
 * | 仰角 | 0.2° | 同上，且仰角对画面姿态的影响更敏感，取更小的值 |
 * | 力度 | 1% | HUD 力度条一格 |
 * | 母球位置 | 2 mm | 摆球/换人时母球会跳，2 mm 以内看不出 |
 * | **俯身状态变化** | 立刻发 | 对端据此显隐球杆，晚一帧就是"杆闪一下" |
 */
export interface AimSnapshot {
  readonly active: boolean;
  readonly aimYaw: number;
  readonly aimPitch: number;
  readonly spinSide: number;
  readonly spinTop: number;
  readonly power: number;
  readonly cueX: number;
  readonly cueZ: number;
}

/** 最快发送间隔（毫秒）：15 Hz */
export const AIM_STATE_MIN_INTERVAL_MS = 1000 / 15;

/**
 * **心跳间隔**（毫秒）：即使姿态一点没变，也至少这么频繁地重发一次。
 *
 * 🔴 2026-11 实测发现的真 bug：对手那边有 4 s 超时（`REMOTE_AIM_TIMEOUT_MS`），
 * 而「变化门」在玩家**静止瞄准**时一条都不发 ⇒ 4 s 后对手屏幕上的杆**凭空消失**。
 * 心跳把「静止」和「走了」区分开：静止时每 1 s 仍然报一次到。
 */
export const AIM_STATE_HEARTBEAT_MS = 1000;

/** 变化阈值（见文件头表格） */
export const AIM_STATE_EPSILON = {
  yaw: (0.3 * Math.PI) / 180,
  pitch: (0.2 * Math.PI) / 180,
  power: 0.01,
  cue: 0.002,
} as const;

/** 最短弧的角差（弧度，结果落在 −π..π） */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * 要不要把 `next` 发出去。
 *
 * @param prev 上一次**发出去**的快照（`null` = 还没发过 ⇒ 一定发）
 * @param next 这一帧的姿态
 * @param nowMs 当前时间（毫秒；由调用方传，便于测试）
 * @param lastSentMs 上一次发送的时刻（毫秒）
 */
export function shouldSendAimState(
  prev: AimSnapshot | null,
  next: AimSnapshot,
  nowMs: number,
  lastSentMs: number,
): boolean {
  if (!prev) return true;
  /*
   * 🔴 俯身状态变化**绕过时间门**：对端靠它显隐球杆，
   * 晚 60 ms 就会看到"杆闪一下再出现"。这条优先于节流。
   */
  if (prev.active !== next.active) return true;
  if (nowMs - lastSentMs < AIM_STATE_MIN_INTERVAL_MS) return false;
  // 心跳：静止瞄准也要定期报到（否则对手的 4 s 超时会把杆隐藏掉）
  if (nowMs - lastSentMs >= AIM_STATE_HEARTBEAT_MS) return true;
  if (Math.abs(angleDelta(prev.aimYaw, next.aimYaw)) > AIM_STATE_EPSILON.yaw) return true;
  if (Math.abs(next.aimPitch - prev.aimPitch) > AIM_STATE_EPSILON.pitch) return true;
  if (Math.abs(next.power - prev.power) > AIM_STATE_EPSILON.power) return true;
  if (Math.abs(next.spinSide - prev.spinSide) > 1e-6) return true;
  if (Math.abs(next.spinTop - prev.spinTop) > 1e-6) return true;
  if (Math.abs(next.cueX - prev.cueX) > AIM_STATE_EPSILON.cue) return true;
  if (Math.abs(next.cueZ - prev.cueZ) > AIM_STATE_EPSILON.cue) return true;
  return false;
}
