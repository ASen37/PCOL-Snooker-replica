/**
 * 帧率上限的**纯逻辑**（可单测，不碰 Babylon/engine）。
 *
 * ## 为什么要限帧
 *
 * 渲染循环是 `requestAnimationFrame` 驱动的，**默认没有上限**：在 165Hz/240Hz 屏上
 * 会一直按显示器刷新率画（我们这边实测 165fps），代价是功耗、发热、风扇噪音，
 * 而且原版的动力学是「每帧一次」的 **60fps 硬假设** —— 限到 60 最贴原版。
 *
 * ## 怎么限（**截止时刻累加**，不是「上次渲染 + 间隔」）
 *
 * ```ts
 * nextDeadline += interval;              // 单调递增，不随抖动累积误差
 * if (now < nextDeadline) return false;  // 这一帧跳过（只做一次比较，几乎零成本）
 * ```
 *
 * ⚠️ 一个物理事实（不是 bug）：在 **165Hz** 屏上把上限设成 60 或 120，
 *    单帧间隔只能在「2 个 vsync」和「3 个 vsync」之间交替（165/60、165/120 都不是整数），
 *    观感上可能觉得**轻微不均匀**。240 与「不限」在 165Hz 屏上等价于不限。
 */

/** 一帧限流器 */
export interface FrameLimiter {
  /** 现在该不该渲染这一帧（`cap <= 0` 时恒为 `true`，一次比较都不做） */
  shouldRender(nowMs: number): boolean;
  /** 改上限（运行时立即生效；`0` = 不限）。改完会把节奏对齐到「现在」 */
  setCap(cap: number): void;
  /** 当前上限（`0` = 不限） */
  readonly cap: number;
  /** 上一次跳过的帧数统计（诊断用：跳帧率高说明上限设得比显示器低很多） */
  readonly skipped: number;
}

/** 允许的「跳帧后重新对齐」阈值：落后超过这个量就不再补帧，直接对齐到现在 */
const REALIGN_AFTER_MS = 250;

/**
 * 建一个限流器。
 *
 * @param cap 初始上限（fps；`0` 或负数 = 不限）
 */
export function createFrameLimiter(cap = 0): FrameLimiter {
  let limit = normalizeCap(cap);
  let nextDeadline = Number.NaN;
  let skipped = 0;

  const reset = (nowMs?: number): void => {
    nextDeadline = nowMs === undefined ? Number.NaN : nowMs + 1000 / limit;
  };

  return {
    get cap(): number {
      return limit;
    },
    get skipped(): number {
      return skipped;
    },

    shouldRender(nowMs: number): boolean {
      if (!Number.isFinite(nowMs)) return true;
      if (limit <= 0) return true; // 不限：零成本

      const interval = 1000 / limit;
      if (!Number.isFinite(nextDeadline)) {
        nextDeadline = nowMs + interval;
        return true;
      }
      if (nowMs < nextDeadline) {
        // 这一帧跳过：只做一次比较就返回，几乎零成本
        skipped += 1;
        return false;
      }
      nextDeadline += interval;
      /*
       * 落后太多（切标签页回来 / 断点 / 长时间 GC）就不要连补一堆帧：
       * 直接对齐到「现在 + 一个间隔」，否则会看到一阵快进。
       */
      if (nowMs - nextDeadline > REALIGN_AFTER_MS) nextDeadline = nowMs + interval;
      return true;
    },

    setCap(next: number): void {
      limit = normalizeCap(next);
      reset();
    },
  };
}

/**
 * 「上一帧 → 这一帧」的 dt（秒），**按墙钟算**，与 `engine.getDeltaTime()` 无关。
 *
 * ## 为什么不能用 `engine.getDeltaTime()`
 *
 * Babylon 的 `_renderLoop` **每个 rAF** 都 `beginFrame()/endFrame()`，所以
 * `getDeltaTime()` 是「上一个 rAF → 这一个」的间隔。我们一旦跳帧（限帧），
 * 它仍然是 16.7 ms，而真实过去的是 66.7 ms ⇒ **游戏慢放**。
 * 2026-11 实测：cap=15 时俯身 72 帧本该 1198 ms，实际 **4684 ms**（≈4 倍慢放）。
 *
 * 所以 dt 必须从**我们自己上一次真正渲染的时刻**算：跳过的帧会把时长累积到下一帧。
 *
 * @param lastMs 上一次真正渲染的时刻（`0`/非有限 = 首帧）
 * @param nowMs  这一帧的时刻
 * @returns 秒；首帧给 `1/60`，之后夹在 `[0, MAX_DT_SECONDS]` 之间（防切标签页大跳变）
 */
export function wallClockDt(lastMs: number, nowMs: number): number {
  if (!Number.isFinite(nowMs)) return 1 / 60;
  if (!Number.isFinite(lastMs) || lastMs <= 0) return 1 / 60;
  const dt = (nowMs - lastMs) / 1000;
  if (!(dt > 0)) return 1 / 60;
  return Math.min(dt, MAX_DT_SECONDS);
}

/** dt 的上限（秒）：挡住「切标签页回来 / 断点」那种巨大跳变 */
export const MAX_DT_SECONDS = 0.1;

/** 把任意输入规整成合法上限（只接受 0 或有限正数） */
function normalizeCap(cap: number): number {
  if (!Number.isFinite(cap) || cap <= 0) return 0;
  // 上限太高没有意义（超过 1000fps 等于不限），顺手夹住，避免 interval 变成 0
  return Math.min(cap, 1000);
}
