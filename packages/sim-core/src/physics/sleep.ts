/**
 * 休眠能量阈值。
 *
 * 来源：`reverse/bundles/1.chunk.js`（2026-10 从 bundle 原文提取，**修正了 docs/06 §6.2 的 NaN**）
 *
 * 原版把阈值挂在 `stepSize` 的 **setter** 上——一旦步长变化就重算三个阈值：
 *
 * ```js
 * set stepSize(t) {
 *   this._stepSize = t;
 *   o.minEnergy = Math.round(c.gravity.length() * t * (1 - Math.pow(o.baseSleepBias, t)) * 0.5 * 1e3) / 1e3;
 *   o.maxEnergy = 4.5 * o.minEnergy;
 *   o.wakeUpEnergy = 1.4 * o.minEnergy;
 * }
 * ```
 *
 * 代入原版默认值（`|g| = 19`、`t = 0.0167`、`baseSleepBias = 0.3`）：
 *
 * | 阈值 | 值 |
 * |---|---|
 * | `minEnergy` | **0.003** |
 * | `maxEnergy` | 0.0135 |
 * | `wakeUpEnergy` | 0.0042 |
 *
 * ## 单位与量纲
 *
 * 能量是 `getMotion()` 的指数滑动平均（EMA），而球的
 * `getMotion() = vSq + wSq · radiusSq`——也就是**速度平方量纲**。
 * 所以 `minEnergy = 0.003` 对应线速度约 `√0.003 ≈ 0.055 m/s`。
 *
 * ## 为什么是 EMA 而不是瞬时判据
 *
 * `e = baseSleepBias^dt`，`energy = e · energy + (1 − e) · motion`。
 * 用 EMA 而不是「瞬时速度 < 阈值」，是为了让**低速但仍有轻微抖动**的球
 * （例如刚被求解器分离、仍在接触中微振）不会立刻被判休眠，
 * 从而避免「球在接触中被冻住」导致的穿透残留。
 */
import { DEFAULT_PARAMS, getParams } from '../params.js';

export interface SleepEnergies {
  /** 低于它就允许休眠（需同时 `canSleep`） */
  minEnergy: number;
  /** 能量上限（防止高速球把 EMA 拉爆） */
  maxEnergy: number;
  /** 被唤醒时的初始能量（不是 0，避免刚醒就立刻又睡） */
  wakeUpEnergy: number;
}

/**
 * 由物理量算出三个阈值（**纯函数**，便于测试与调参）。
 *
 * @param gravityLen 重力向量长度
 * @param stepSize 物理固定步长（秒）
 * @param baseSleepBias 休眠基础偏差（原版 0.3）
 */
export function computeSleepEnergies(
  gravityLen: number,
  stepSize: number,
  baseSleepBias: number,
): SleepEnergies {
  const minEnergy =
    Math.round(gravityLen * stepSize * (1 - Math.pow(baseSleepBias, stepSize)) * 0.5 * 1e3) / 1e3;
  return {
    minEnergy,
    maxEnergy: 4.5 * minEnergy,
    wakeUpEnergy: 1.4 * minEnergy,
  };
}

/**
 * 当前生效的阈值。
 *
 * ⚠️ 模块级可变状态——**与原版一致**（原版把这几个值挂在常量模块的静态属性上）。
 *    这是有意的：三个阈值由步长派生，而步长来自活参数 `getParams()`，
 *    每次 `World.internalStep` 都会用 `updateSleepEnergies()` 同步。
 *
 * ## 🔴 2026-11 修（确定性债务「开/关击球日志时球位不一致」的**真正根因**）
 *
 * **旧实现把这三个值初始化成 `0`，等第一次 `World.reset()` 才填上真实值。**
 * 而 `Body` 的字段初始化器是
 * ```ts
 * energy = SLEEP_ENERGY.minEnergy;   // body/Body.ts:72
 * ```
 * 于是「**进程里第一个世界**」的 22 颗球拿到 `energy = 0`，之后创建的每个世界
 * 拿到 `energy = 0.003`。同一份参数、同一套球位，**初始状态就不一样**。
 *
 * 量化后果（满台开局、同一杆 `power = 0.02`，母球 v₀ = 0.2172 m/s）：
 *
 * | | 首步 EMA `i = e·energy + (1−e)·motion`（`e = 0.3^0.0167 = 0.9801`） | 结果 |
 * |---|---|---|
 * | 第 1 个世界（energy = 0） | `0.9801·0 + 0.0199·0.0472 = 0.00094 < minEnergy` | **当场判睡、v 归零** |
 * | 第 2 个世界（energy = 0.003） | `0.9801·0.003 + 0.00094 = 0.00388 > minEnergy` | 正常继续滚 |
 *
 * 差 1.7e-1 m/s，不是「1e-9 浮点噪声」——`test/physics/shotLog.test.ts` 里那条
 * 「开日志 / 关日志球位逐位一致」之所以看到 `1e-9` 量级的差，是因为它恰好是
 * **进程里最早创建的两个世界**（`withLog` 先建、`withoutLog` 后建），
 * 被误当成「日志开关影响物理」。日志本身是纯观察者（`ShotLogRecorder` 的
 * 所有钩子只读球位/速度、写日志数组），6 组击球参数的逐位横扫盯着这件事
 * （`test/physics/determinism.test.ts`）。
 * 归因的直接证据：`#1(开日志)` 与 `#3(开日志)` 差 9.6e-2 m，
 * 而 `#2(关日志)` 与 `#3(开日志)` **逐位相同** —— 差异跟着「创建顺序」走，不跟「日志开关」走。
 *
 * 修法：**模块加载时就用 `DEFAULT_PARAMS` 把阈值算好**——这正是原版的做法
 * （原版常量模块在加载时按硬编码默认步长算一次，`stepSize` setter 再增量更新），
 * 于是「谁先被创建」不再影响任何球的初始能量。
 * `World.reset()` 另外把每颗球的 `energy` 对齐到当前阈值（见那里的说明），
 * 让「初始状态」成为**活参数的纯函数**，而不是「模块被求值时机的函数」。
 */
export const SLEEP_ENERGY: SleepEnergies = computeSleepEnergies(
  Math.sqrt(
    DEFAULT_PARAMS.gravity.x ** 2 + DEFAULT_PARAMS.gravity.y ** 2 + DEFAULT_PARAMS.gravity.z ** 2,
  ),
  DEFAULT_PARAMS.solver.stepSize,
  DEFAULT_PARAMS.sleep.baseSleepBias,
);

/** 上次计算的输入，用于跳过重复计算 */
let lastKey = '';

/**
 * 按当前活参数刷新阈值。
 *
 * 只在输入变化时重算（`Math.pow` 虽然便宜，但没必要每步都做）。
 */
export function updateSleepEnergies(): SleepEnergies {
  const p = getParams();
  const g = p.gravity;
  const gravityLen = Math.sqrt(g.x * g.x + g.y * g.y + g.z * g.z);
  const stepSize = p.solver.stepSize;
  const bias = p.sleep.baseSleepBias;

  const key = `${gravityLen}|${stepSize}|${bias}`;
  if (key !== lastKey) {
    lastKey = key;
    const e = computeSleepEnergies(gravityLen, stepSize, bias);
    SLEEP_ENERGY.minEnergy = e.minEnergy;
    SLEEP_ENERGY.maxEnergy = e.maxEnergy;
    SLEEP_ENERGY.wakeUpEnergy = e.wakeUpEnergy;
  }
  return SLEEP_ENERGY;
}
