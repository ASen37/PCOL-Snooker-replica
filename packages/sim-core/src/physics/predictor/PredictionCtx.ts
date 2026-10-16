import { Vec3 } from '../../math/Vec3.js';
import { PREDICTOR } from '../constants.js';
import type { BallBody } from '../body/BallBody.js';

/**
 * 轨迹预测上下文。
 *
 * 来源：docs/06 §8.1
 *
 * ⚠️ 对 CS 架构的关键约束（docs/10 §7.4）：
 *    预测器**只读**本地已知球位、算完即丢弃，因此**可以留在客户端**用于瞄瞄准辅助线，
 *    不破坏「服务端权威」模型。但客户端**绝不能**把预测结果当作真实结果渲染到球位。
 */
export class PredictionCtx {
  /** 预测起始位置（母球初始位置） */
  readonly p0 = new Vec3();
  /** 第一次撞击位置 */
  readonly p1 = new Vec3();
  /** 目标球位置（如有撞击） */
  readonly p2 = new Vec3();
  /** 当前母球位置（每步更新） */
  readonly cue = new Vec3();

  /** 母球最终速度平方 */
  cueVSq = 0;
  /** 撞击前母球速度 */
  readonly impactV1 = new Vec3();
  /** 目标球位置 */
  readonly target = new Vec3();
  /** 目标球最终速度平方 */
  targetVSq = 0;
  /** 目标球号 */
  targetNumber = 0;

  /** 母球引用 */
  private b1: BallBody | null = null;
  /** 目标球引用（如有） */
  private b2: BallBody | null = null;

  impactOccured = false;
  hasImpactTarget = false;

  /**
   * 首次撞击是否发生在**袋口区域**（颚衬垫 / 袋道 / 袋底；`World.makePredictorCallback` 设置）。
   *
   * 🔴 2026-11（瞄顶袋微转杆角 ⇒ 轨迹摇摆的修复）：原版把这种接触**照样记为撞击**
   * （p1 = 首次接触点），`onPredictionEnd` 里靠「袋道网格不对称 + 台面遮罩裁剪」
   * 让撞后路线基本不可见。本工程网格对称，球会按入射角原路弹回台面，
   * 撞后路线成为**可见的假反射线**——所以这里显式压掉（见 `onPredictionEnd`）。
   */
  pocketEntry = false;

  /**
   * 撞击发生在**第几步**（从 1 开始），以及整个预测跑了多少步。
   *
   * ⚠️ 只在诊断时才有意义（`tools/aim_fan_probe.py` 用它把「第 [4] 段为什么不可见」
   *    钉出来）。**注意它不是「撞击落在步数预算最后一步」的判据** ——
   *    实测那 86 个 `targetVSq == 0` 的角度是 `stepAtImpact = 14 / stepsRun = 3`：
   *    循环是因为**母球当场慢到 `getMotion() <= 1`** 而退出的，不是预算耗尽。
   */
  stepAtImpact = 0;
  /** 本次预测共跑了多少步（诊断用） */
  stepsRun = 0;

  /**
   * 进入预测前两个球的碰撞掩码。
   *
   * ⚠️ 必须**原样保存并恢复**。原版 `onPredictionEnd` 把掩码写死成 `0`
   *    （原版约定「0 = 全部组」）；本实现的约定是**位掩码**
   *    （`0` = 不与任何组碰撞，默认值是 14 = ground|side|tunnel）。
   *    照抄原版的 `= 0` 会让母球在预测结束后**穿过所有东西**。
   */
  private b1Mask = 0;
  private b2Mask = 0;

  get cueBall(): BallBody | null {
    return this.b1;
  }

  onPredictionStart(ball: BallBody): void {
    this.b1 = ball;
    this.b2 = null;
    this.impactOccured = false;
    this.hasImpactTarget = false;
    this.pocketEntry = false;
    this.b1Mask = ball.collisionMask;
    this.p0.copy(ball.position);
    this.cue.copy(this.p0);
  }

  /** 返回本步走过的距离（原版用它累计预测时间） */
  onStepped(): number {
    if (!this.b1) return 0;
    const d = this.cue.distanceTo(this.b1.position);
    this.cue.copy(this.b1.position);
    return d;
  }

  onImpact(targetBall: BallBody | null): void {
    if (!this.b1) return;
    this.impactOccured = true;
    this.p1.copy(this.b1.position);
    this.b1.collisionMask = PREDICTOR.collisionMask; // 预测期：只检测库边与袋道
    if (targetBall) {
      this.hasImpactTarget = true;
      this.b2 = targetBall;
      this.b2Mask = targetBall.collisionMask;
      this.p2.copy(targetBall.position);
      targetBall.collisionMask = PREDICTOR.collisionMask;
      this.targetNumber = targetBall.number;
    }
  }

  onPredictionEnd(): void {
    if (this.b1) {
      // ⚠️ **不要读 `b1.vSq` 缓存**：见下面 `targetVSq` 的详细说明。
      this.cueVSq = this.b1.v.lengthSq();
      this.b1.collisionMask = this.b1Mask;

      /*
       * 🔴 **首次撞击落在袋口区域 ⇒ 压掉「撞后路线」**（2026-11 修，主人报「瞄顶袋微转杆角轨迹摇摆」）。
       *
       * `pocketEntry` —— 首次撞击就发生在袋口区域（颚/袋道/袋底）。
       * 原版同样把这种接触记为撞击（p1 = 首次接触点），它的「撞后路线」不显形
       * 是靠**袋道网格不对称**（球获横向漂移，线被旋到沿颚切向）+ **台面遮罩裁剪**
       * 两个偶然因素；本工程网格**对称**，球按入射角原路弹回台面，
       * 不压掉就会画出 0.3 m 以上的假反射线（V 形）。
       *
       * 压法：`cue ← p1` 且 `cueVSq ← 0` ⇒ 撞后段长度
       * `min(.5·|cue−p1|² + .5·cueVSq, maxTime−a) = 0 ≤ spacing` ⇒ seg[2] 隐藏。
       *
       * ⚠️ **这段代码在数学上碰不到 seg[0]（母球行进段）** —— 它只写 `cue`/`cueVSq`，
       *    而 `computeAimSegments` 的 seg[0] 只读 `p0`/`p1`（见 `view/aimOverlay.ts`）。
       *    2026-11 复验（主人报「某些角度母球的行进路线会消失」时怀疑是这里把 seg[0]
       *    一起压没了）：把本文件回退成 HEAD 版本（袋口接触 `return false`）后扫
       *    6 个位形 × 720 个瞄准角，**seg[0] 的可见性逐角完全相同**
       *    （差异只在 seg[2]，正是本段的设计目的）。
       *    seg[0] 的可见性只由 `|p1 − p0| ≤ 2R` 决定（原版 @1202 同款判据，
       *    活靶实测：贴死 0.0 mm / gap 10 mm → 10.0 / gap 52.5 mm → 52.5 ⇒ 都隐藏，
       *    gap 60 mm → 60.0 ⇒ 才画）。
       *
       * ---
       *
       * 🔴🔴 **2026-11 二次修（删掉原来的 `|| !this.b1.active` 这一半）** ——
       * 主人报「转动视角时断断续续」。定位（`aimYaw ∈ [1.15, 1.45]` 细扫 601 点，
       * 本工程 vs **原版线上**活靶逐点对照，见下方护栏用例
       * `packages/client/test/aimCueLine.test.ts`）：
       *
       * | | seg[2] 可见性翻转次数 |
       * |---|---|
       * | 本工程（带 `!b1.active`） | **18**（长度在 `0 ↔ 1.46 m` 之间整段开关）|
       * | 原版线上（同 601 个角度） | **0** |
       *
       * 相关性是 **100%** 的：601 个角度里 `cue == p1`（＝本分支命中）的 276 个
       * 全部 seg[2] 隐藏、其余 325 个全部可见，**0 个例外**。
       *
       * 换句话说闪烁与「撞击几何」无关，纯粹是
       * **「预测的 70 步预算内母球会不会滚出台面被 `checkOutOfBounds` 停用」**
       * 这个与瞄准角无关的偶然事件在切换。
       *
       * 原版没有这一半（`1.pretty.js` @9466-9468 的 `onPredictionEnd` 逐字）：
       * ```js
       * onPredictionEnd() {
       *   this.cueVSq = this._b1.vSq, this._b1.collisionMask = 0, this._b1 = null,
       *   this._b2 && (this.target.copy(this._b2.position), this.targetVSq = this._b2.vSq,
       *                this._b2.collisionMask = 0, this._b2 = null)
       * }
       * ```
       * 它**只**读「末位置 + 末速度」，`active` 一个字都没提；而且原版在预测期
       * 把出界回调替换成空函数（@9497 `this.outOfBoundsHandler = o`，`o = () => {}` @9443）
       * —— 出界只影响回调副作用，不影响这里。原版哪怕球真的掉下去，seg[2] 也照画。
       *
       * 所以这一半是**本工程独有的偏差**，按「照原版语义修」删掉；
       * `pocketEntry` 那一半是主人拍板的**有意偏离**（网格对称导致假反射线），保留。
       */
      if (this.impactOccured && this.pocketEntry) {
        this.cue.copy(this.p1);
        this.cueVSq = 0;
      }
    }
    if (this.b2) {
      this.target.copy(this.b2.position);

      /*
       * 🔴 **必须直接算 `v.lengthSq()`，不能读 `b2.vSq` 这个缓存**（2026-11 修）。
       *
       * `Body.vSq` 只在 `updateDerived()` / `updateVProps()` 里刷新（见 `Body.ts`），
       * 而预测循环的退出条件是 `cueBall.getMotion() > 1`。
       *
       * **小切角**（实测切角 4.9°~17°）时母球把动能几乎全部交给目标球，
       * **自己当场慢到 `getMotion() <= 1`** ⇒ 循环在撞击那一步就跑完了
       * （实测 `stepAtImpact = 14 / stepsRun = 3` ⇒ **目标球只被积分了一次**）。
       * 此时目标球的速度是被求解器**直接写进 `v`** 的，**但缓存 `vSq` 还停留在 0**。
       *
       * 后果（主人报的现象）：`targetVSq = 0` ⇒ 第 [4] 段长度
       * `min(.5·targetVSq, .4) = 0` ≤ `spacing` ⇒ **扇形整段不显示**；
       * 而相邻角度（切角略大、母球多撑一步）读到的却是正常值 ⇒ **范围跳变**。
       *
       * 实测：1440 个瞄准角里有 **86 个**落进这个分支，它们的 `targetVSq` 全是 0，
       * 而目标球实际已经移动了 **13.7~14.8 mm**。`getMotion()` 早就有同样的教训
       * （见 `BallBody.getMotion()` 的注释：「缓存只在 updateDerived/updateVProps
       * 里刷新，而 getMotion() 会在击球后立刻被读到」）。
       */
      this.targetVSq = this.b2.v.lengthSq();
      this.b2.collisionMask = this.b2Mask;
    }
  }
}
