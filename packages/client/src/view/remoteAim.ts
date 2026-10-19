/**
 * 对手球杆（T2）的**纯逻辑**：姿态平滑 + 显隐判定。
 *
 * 放在独立文件里是为了能在 Node 里单测 —— `gview.ts` 一 import 就拖进 Babylon，
 * 那部分只能靠浏览器 E2E。
 *
 * ## 为什么必须平滑
 *
 * 对手的姿态是 15 Hz 采样过来的，直接照着摆会让球杆"一格一格跳"（60 fps 下每 4 帧
 * 才动一次）。这里按时间常数 τ **指数逼近**，并把水平角按**最短弧**插值 ——
 * 否则从 +179° 转到 −179° 时杆会横着甩一整圈。
 */
import { angleDelta } from '../net/aimThrottle.js';

/** 平滑时间常数（秒）：越小跟得越紧、越容易看到抖动 */
export const REMOTE_AIM_TAU = 0.08;

/** 多收不到新姿态就算"对手不再瞄准"（毫秒） */
export const REMOTE_AIM_TIMEOUT_MS = 4000;

/** 一帧要平滑的量 */
export interface RemoteAimPose {
  aimYaw: number;
  aimPitch: number;
  power: number;
  spinSide: number;
  spinTop: number;
  cueX: number;
  cueZ: number;
}

/** 指数逼近系数：`dt / τ` 截到 0..1（避免大 dt 时过冲） */
export function smoothingAlpha(dt: number, tau = REMOTE_AIM_TAU): number {
  if (!(dt > 0)) return 0;
  const a = dt / tau;
  return a >= 1 ? 1 : a;
}

/**
 * 把 `current` 朝 `target` 推进一步（线性量；角度请用 {@link smoothAngle}）。
 */
export function smoothScalar(current: number, target: number, alpha: number): number {
  if (alpha >= 1) return target;
  return current + (target - current) * alpha;
}

/**
 * 角度平滑：沿**最短弧**走，避免跨 ±π 时甩一整圈。
 */
export function smoothAngle(current: number, target: number, alpha: number): number {
  if (alpha >= 1) return target;
  return current + angleDelta(current, target) * alpha;
}

/**
 * 一帧推进（在 `target` 与 `pose` 之间插值）。
 *
 * @param pose   当前平滑后的姿态（会被读，不会被改）
 * @param target 收到的目标姿态
 * @param alpha  平滑系数（见 {@link smoothingAlpha}）
 */
export function stepRemoteAim(
  pose: RemoteAimPose,
  target: RemoteAimPose,
  alpha: number,
): RemoteAimPose {
  return {
    aimYaw: smoothAngle(pose.aimYaw, target.aimYaw, alpha),
    aimPitch: smoothScalar(pose.aimPitch, target.aimPitch, alpha),
    power: smoothScalar(pose.power, target.power, alpha),
    spinSide: smoothScalar(pose.spinSide, target.spinSide, alpha),
    spinTop: smoothScalar(pose.spinTop, target.spinTop, alpha),
    cueX: smoothScalar(pose.cueX, target.cueX, alpha),
    cueZ: smoothScalar(pose.cueZ, target.cueZ, alpha),
  };
}

/**
 * 要不要把对手的杆**画出来**。
 *
 * 四条同时满足才画：
 * 1. 对手正在俯身（`active`）—— 站着时举着杆会挡视线（原版也不显示）；
 * 2. 最近一条姿态还没超时（`REMOTE_AIM_TIMEOUT_MS`）—— 对手掉线时杆不许僵在那儿；
 * 3. 不是单机热座（同一台机器两人共视，画第二根杆只会穿帮）；
 * 4. 这条姿态**不是我自己的**（服务端不会回发，但防御一下）。
 */
export function shouldShowRemoteAim(args: {
  active: boolean;
  receivedAtMs: number;
  nowMs: number;
  hotseat: boolean;
  fromSeat: number;
  mySeat: number;
}): boolean {
  if (args.hotseat) return false;
  if (!args.active) return false;
  if (args.fromSeat === args.mySeat) return false;
  return args.nowMs - args.receivedAtMs < REMOTE_AIM_TIMEOUT_MS;
}
