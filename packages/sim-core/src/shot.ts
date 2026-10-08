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
 * 服务端用**已知的球杆规格 + 当前母球位置**重建 `strokeVars`。好处有三：
 * 1. 带宽小；
 * 2. 服务端能校验力度范围与角度合法性；
 * 3. **堵掉「客户端伪造几何数组给球一个任意方向的巨大冲量」这条作弊路径**。
 */
import { Vec3 } from './math/Vec3.js';
import { getParams } from './params.js';
import { STICK_SPECS } from './data/playArea.js';
import type { BallBody } from './physics/body/BallBody.js';
import { createStrokeVars, type StrokeVars } from './physics/contact/TipContact.js';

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
 *    这是原版手感的一部分，不要改成线性。
 */
export function strokeSpeedWithPower(power: number): number {
  const p = power < 0 ? 0 : power > 1 ? 1 : power;
  return (0.5 + 11 * p) * (3.2 + 6 * p);
}

/** 一次击球的语义参数（联机协议 `SHOT` 载荷就是它） */
export interface ShotParams {
  /** 水平瞄准角（弧度）。0 = +X 方向，π/2 = +Z 方向 */
  aimYaw: number;
  /** 垂直瞄准角（弧度）。正数 = 抬头 */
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

/** 由水平角与垂直角算单位瞄准方向 */
export function aimDirection(yaw: number, pitch: number, out = new Vec3()): Vec3 {
  const cp = Math.cos(pitch);
  return out.set(Math.cos(yaw) * cp, Math.sin(pitch), Math.sin(yaw) * cp);
}

/** 复用的临时向量 */
const _dir = new Vec3();
const _right = new Vec3();
const _up = new Vec3();
const _worldUp = new Vec3(0, 1, 0);

/**
 * 重建 8 元素 `strokeVars`。
 *
 * ## 旋转（塞杆）是怎么产生的
 *
 * ⚠️ 这是本复刻必须自己定的一件事，说明白：
 *
 * 旋转**只能**来自切向摩擦冲量——法向冲量沿接触法线，而力臂也沿法线，
 * 所以 `r × (j·n) = 0`，法向冲量**不产生任何旋转**。因此要打出塞杆，
 * 必须让杆头的**速度方向**偏离接触法线。
 *
 * 于是有两种建模方式：
 *
 * | 方式 | 做法 | 后果 |
 * |---|---|---|
 * | A. 偏心击打（更写实） | 把**杆头位置**移离球心 | 法线随之倾斜 → 母球**偏离瞄准线**（真实台球叫「杆偏/squirt」） |
 * | B. 偏角击打（本实现） | 杆头位置仍在球面正前方，但把**速度方向**偏一下 | 母球**沿瞄准线出杆**，旋转照常产生 |
 *
 * 本实现选 **B**。理由：游戏里玩家看到的瞄准线就是期望的出球方向，
 * 方式 A 会让「瞄准线是对的、球却飞偏了」成为一种持续的困惑；
 * 而斯诺克的核心乐趣在走位与塞杆，不在模拟杆偏。
 * 方式 A 作为可选项记录在 docs/10，将来若要更写实可以切换。
 *
 * 偏角的正切由 `params.shot.spinMaxTangent` 控制（默认 0.5 ≈ 26.6°）。
 *
 * @param cueBall 母球
 * @param shot 语义参数
 * @param out 可复用的输出数组（8 元素）
 */
export function buildStrokeVars(
  cueBall: BallBody,
  shot: ShotParams,
  out: number[] = createStrokeVars(),
): StrokeVars {
  const p = getParams();
  const r = cueBall.radius;

  // ---- 瞄准方向 ----
  aimDirection(shot.aimYaw, shot.aimPitch, _dir);

  // ---- 与瞄准方向正交的「右」与「上」----
  // 右 = normalize(worldUp × dir)；dir 恰好竖直时退化，此时任意水平方向都行
  _right.crossVectors(_worldUp, _dir);
  if (_right.lengthSq() < 1e-12) _right.set(1, 0, 0);
  _right.normalize();
  _up.crossVectors(_dir, _right).normalize();

  // ---- 杆头速度方向 = 瞄准方向 + 塞杆偏角 ----
  const k = p.shot.spinMaxTangent;
  const side = clamp(shot.sideSpin, -1, 1) * k;
  const vert = clamp(shot.verticalSpin, -1, 1) * k;
  const dir = new Vec3()
    .copy(_dir)
    .addScaled(_right, side)
    .addScaled(_up, vert)
    .normalize();

  // ---- 杆头位置：在球的**后方**（与瞄准方向相反那一侧）----
  //
  // ⚠️ 方向不能弄反：解法器用的是 `normal = normalize(ball.position − tipPos)`，
  //    杆头放在球后 → 法线正好等于瞄准方向 → 冲量把母球推向瞄准方向。
  //    若把杆头放到球的前方，法线会反向，`vN >= 0` 会让求解器直接跳过，
  //    表现为「出杆毫无反应」。
  const tipX = cueBall.position.x - _dir.x * r;
  const tipY = cueBall.position.y - _dir.y * r;
  const tipZ = cueBall.position.z - _dir.z * r;

  out[0] = tipX;
  out[1] = tipY;
  out[2] = tipZ;
  out[3] = dir.x;
  out[4] = dir.y;
  out[5] = dir.z;
  out[6] = strokeSpeedWithPower(shot.power);
  out[7] = STICK_SPECS.stickAlpha.tipRadius;

  return out as unknown as StrokeVars;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
