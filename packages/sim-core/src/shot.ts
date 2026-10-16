/**
 * 击球的语义参数 → 物理层 `strokeVars`。
 *
 * ## 为什么需要这一层（docs/10 §7.3）
 *
 * 联机协议**不传** 8 元素的 `strokeVars` 数组，只传语义参数：
 *
 * | 语义参数 | 含义 |
 * |---|---|
 * | `aimYaw` / `aimPitch` | 瞄准方向（水平角 / 垂直角） |
 * | `power` | 力度 0..1 |
 * | `sideSpin` | 左右塞 −1..1 |
 * | `verticalSpin` | 高杆/低杆 −1..1 |
 *
 * 服务端用**已知的球杆规格 + 当前母球位置（+ 台面上的球与库边）**重建 `strokeVars`。
 * 好处有三：
 * 1. 带宽小；
 * 2. 服务端能校验力度范围与角度合法性；
 * 3. **堵掉「客户端伪造几何数组给球一个任意方向的巨大冲量」这条作弊路径**。
 *
 * ## 🔴 2026-10 重写：回到原版的 kissPoint / kissDir 模型
 *
 * 原版 `getStrokeVars()` 的 `[0..5]` 来自**受限杆姿**算出的接触几何
 * （`Ci._updateKissProps` 末段，`stick.ts` 的 `stickKiss`）：
 *
 * ```js
 * kissDir   = normalize(tip − support)                       // 杆头速度方向
 * kissPoint = support + t·kissDir                            // 球面上被打的点（射线球交）
 * // t = raySphere(support → tip 方向, 球心 = 母球, 半径 = R + tipR)
 * ```
 *
 * 旋转**只**来自「打点偏离球心」这一件物理事实：
 *
 * - 打点偏上（`verticalSpin > 0` ⇒ `locTip.y > 0`）⇒ 接触点在球的上后方，
 *   杆头的切向滑移经摩擦（`TipContact` 的 μ = 0.9）给球**上旋（高杆）**；
 * - 打点偏下 ⇒ **下旋（低杆/缩杆）**；打点偏一侧 ⇒ 对应方向的**侧塞**；
 * - 法向冲量沿接触法线、力臂也沿法线，所以**法向分量不产生任何旋转**——
 *   全部旋转都由切向摩擦冲量提供，这与原版 `TipContact` 的解算完全一致。
 *
 * 与旧实现（方式 B「偏角击打」）的差异：旧版把打点放在球心正后方、
 * 把杆头**速度方向**偏转 `spinMaxTangent` 来硬造切向分量——母球虽沿瞄准线走，
 * 但旋转量、接触点、预测线的曲率都与原版不同（主人实测「预测轨迹和原版对不上」）。
 * 本实现回到方式 A：**杆头位置 = 打点、速度沿杆轴**，与原版逐位同构。
 * `TipContact` 物理层无需任何改动（它本来就是按方式 A 写的）。
 *
 * ## 与客户端渲染的关系
 *
 * `solveStickGeom` 同时被两端使用：客户端渲染每帧跑它摆杆；
 * `buildStrokeVars` 在预测/出杆时**再跑一遍同一份纯函数**——
 * 输入相同（母球、角度、塞杆、台面上的球、库边）则输出逐位相同，
 * 所以「画面上那根杆」与「strokeVars 里的接触点」永远一致，
 * 预测线与真实轨迹天然吻合（原版正是这么保证的）。
 */
import { STICK_SPECS } from './data/playArea.js';
import type { BallBody } from './physics/body/BallBody.js';
import { createStrokeVars, type StrokeVars } from './physics/contact/TipContact.js';
import {
  solveStickGeom,
  stickKiss,
  stickMaxTipOffset,
  type StickCushion,
  type StickBall,
} from './stick.js';

/**
 * 力度 → 杆头速度（m/s）。
 *
 * 🔴 **2026-10 从 `1.chunk.js` 提取的原始公式**：
 * ```js
 * getStrokeSpdWithPower(p) { return this.getTouchSpdWithPower(p) * this.getKissSpdMulWithPower(p) }
 * getTouchSpdWithPower(p) { return 0.5 + 11 * p }
 * getKissSpdMulWithPower(p) { return 3.2 + 6 * p }
 * ```
 *
 * | power | 杆头速度 | 母球初速（≈ v/11） |
 * |---|---|---|
 * | 0 | 1.6 | 0.15 m/s |
 * | 0.5 | 37.2 | 3.4 m/s |
 * | 1 | 105.8 | 9.6 m/s |
 *
 * ⚠️ 二次曲线而非线性——「轻推」区间非常细腻、满力区间增长很快，
 * 这是原版手感的一部分，不要改成线性。
 */
export function strokeSpeedWithPower(power: number): number {
  const p = power < 0 ? 0 : power > 1 ? 1 : power;
  return (0.5 + 11 * p) * (3.2 + 6 * p);
}

/** 一次击球的语义参数（联机协议 `SHOT` 载荷就是它） */
export interface ShotParams {
  /** 水平瞄准角（弧度）。0 = +X 方向，π/2 = +Z 方向 */
  aimYaw: number;
  /**
   * 仰角（弧度，原版 `_angleV`，游戏内范围 `0..0.25π`）。
   *
   * ⚠️ **正 = 杆尾抬起 = 击球方向向下**（与 `view/stickStroke.ts` 的 `elevation`
   * 同一个量、同一个符号——`Fpc.shotParams()` 原样传它）。
   * 想让母球跳起来用负值（击球方向向上），游戏 UI 不会产生它。
   */
  aimPitch: number;
  /** 力度 0..1 */
  power: number;
  /** 左右塞 −1..1（正 = 右塞） */
  sideSpin: number;
  /** 高杆/低杆 −1..1（正 = 高杆/跟进，负 = 低杆/缩杆） */
  verticalSpin: number;
}

/** 默认瞄准参数（朝 +X 轻推） */
export function defaultShotParams(): ShotParams {
  return { aimYaw: 0, aimPitch: 0, power: 0.5, sideSpin: 0, verticalSpin: 0 };
}

/**
 * 重建 strokeVars 时可带的**环境**（原版 `Ci` 的 `_balls` / `_cushionBody`）。
 *
 * 不带 ⇒ 跳过整段 CORRECTION（杆不被球/库边约束）——
 * 单测与「服务端还没来得及收到布局」的降级路径用。
 * `LocalMatch.predict/shoot` 必须带（与客户端渲染同一份数据）。
 */
export interface StrokeGeomContext {
  /** 母球之外、在台面上的球（`active && number !== 0` 过滤后） */
  readonly others?: readonly StickBall[] | null;
  /** 库边（`makeStickCushions(CUSHION_BOUNDS, CUSHION_Y)` 建一次复用） */
  readonly cushions?: readonly StickCushion[] | null;
}

/**
 * 重建 8 元素 `strokeVars`。
 *
 * 流程（与原版 `getStrokeVars` 读到的几何同源）：
 * 1. 塞杆 → 打点（米）：`locTip.y = +verticalSpin·maxTipOffset`、
 *    `locTip.z = −sideSpin·maxTipOffset`（符号约定见 `view/fpc.ts` 的
 *    `normalizedSpin()`：`verticalSpin = +locTip.y/max`、`sideSpin = −locTip.z/max`）；
 * 2. `solveStickGeom`：打点夹圆 → 杆头/支撑点世界坐标 → 与球/库边求接触 →
 *    分支 A 整体侧移 / 分支 B 抬杆尾（见 `stick.ts` 文件头）；
 * 3. `stickKiss`：`kissPoint` = 球面上被打的点、`kissDir` = 杆头速度方向；
 * 4. `[6] = strokeSpeedWithPower(power)`、`[7] = tipRadius`。
 *
 * ⚠️ 杆头位置由 `solveStickGeom` 直接给出（打点就在球面上、被 R+tipR 的
 * 射线球交精确化），**不再**自己放「球心正后方 R 处」——那是旧方式 B 的几何。
 *
 * @param cueBall 母球
 * @param shot 语义参数
 * @param out 可复用的输出数组（8 元素）
 * @param ctx 球/库边环境（提供时启用 CORRECTION，与客户端渲染同源）
 */
export function buildStrokeVars(
  cueBall: BallBody,
  shot: ShotParams,
  out: number[] = createStrokeVars(),
  ctx?: StrokeGeomContext,
): StrokeVars {
  const r = cueBall.radius;
  const tipRadius = STICK_SPECS.stickAlpha.tipRadius;
  const buttRadius = STICK_SPECS.stickAlpha.buttRadius;
  const maxOffset = stickMaxTipOffset(r, tipRadius, buttRadius);

  const geom = solveStickGeom({
    cue: cueBall.position,
    aimYaw: shot.aimYaw,
    elevation: shot.aimPitch,
    spin: {
      z: -shot.sideSpin * maxOffset,
      y: +shot.verticalSpin * maxOffset,
    },
    ballRadius: r,
    tipRadius,
    buttRadius,
    others: ctx?.others,
    cushions: ctx?.cushions,
  });

  const kiss = stickKiss(cueBall.position, geom.tip, geom.support, r, tipRadius);

  out[0] = kiss.point.x;
  out[1] = kiss.point.y;
  out[2] = kiss.point.z;
  out[3] = kiss.dir.x;
  out[4] = kiss.dir.y;
  out[5] = kiss.dir.z;
  out[6] = strokeSpeedWithPower(shot.power);
  out[7] = tipRadius;

  return out as unknown as StrokeVars;
}
