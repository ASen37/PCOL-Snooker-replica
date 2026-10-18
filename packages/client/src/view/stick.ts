/**
 * 球杆（StickAlpha）的加载与摆姿接线。
 *
 * > 出杆动画的状态机在 `view/stickStroke.ts`（纯逻辑、可单测）；
 * > 本文件只负责「把它的结果写进 Babylon 网格」。
 *
 * ## 模型实测（2026-10 直接读 `.babylon` 顶点得到）
 *
 * | 项 | 值 |
 * |---|---|
 * | 顶点数 | 533 |
 * | 长轴 | **X**（`-1.4607` 杆尾 → `+0.0050` 杆头） |
 * | 半径 | 0.015（`buttRadius`）/ 0.005（`tipRadius`） |
 * | 长度 | 1.4657 ≈ `STICK_SPECS.stickAlpha.length` 的 1.45 ✔ |
 * | 自带变换 | **单位变换**（position/rotation/scaling 全是默认值） |
 *
 * ⚠️ 关键：**模型原点在杆头附近**（局部 +X 端，`boundingBox.maximum.x ≈ 0.005`），
 *    杆身朝 −X 生长。原版也是直接把这个网格的世界矩阵写成
 *    「局部 +X = 击球方向、平移 = 杆头位置」，没有额外的支点补偿。
 *
 * ## 🔴 摆姿：照抄原版 `Ei.render`（`1.chunk.js` @111436，逐字）
 *
 * ```js
 * render(t) {
 *   if (0 === this._stateRatio) t.isVisible = !1;
 *   else {
 *     t.isVisible = !0;
 *     const e = t._worldMatrix.m, i = this._composedPosition, s = this._composedRotation;
 *     t._isWorldMatrixFrozen = !0;
 *     let n = Math.cos(s.y), r = Math.sin(s.y), a = Math.cos(s.z), o = Math.sin(s.z);
 *     e[0] = n * a;  e[1] = o;  e[2] = -a * r;  e[3] = 0;
 *     e[4] = -n * o; e[5] = a;  e[6] = o * r;   e[7] = 0;
 *     e[8] = r;      e[9] = 0;  e[10] = n;      e[11] = 0;
 *     e[12] = i.x;   e[13] = i.y; e[14] = i.z;
 *     …
 * ```
 *
 * 这个矩阵**与相机头的 `Ui.update()`（@114200）是同一个公式**，
 * 而 `Ei.update()` 里 `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`
 * 把球杆的角原样灌给相机——所以「球杆 +X == 相机视线」是**构造性成立**的。
 * 实测两处横向夹角 **0.000°**。
 *
 * ### 换算成 Babylon 的 `rotation`
 *
 * Babylon 的 `rotation = (x, y, z)` 走 `RotationYawPitchRoll(y, x, z)`，
 * 在行向量约定下复合矩阵是 `Rz(z)·Rx(x)·Ry(y)`。取 `x = 0` 得
 * ```
 * 首行 = (cos(z)cos(y), sin(z), -cos(z)sin(y))
 * ```
 * 与上面 `Ei.render` 的首行**逐项相同**（`y↔s.y`、`z↔s.z`）。
 * 所以只要 `mesh.rotation = (0, composedRotation.y, composedRotation.z)`
 * 就等价于原版手写的那张矩阵——本文件因此**不需要** `_isWorldMatrixFrozen`，
 * 也仍然走常规世界矩阵更新路径（光照探针的置脏回调照常触发）。
 *
 * ⚠️ **2026-11 修正的一处真 bug**：旧代码写的是
 * `root.rotation.y = Math.atan2(aimDir.z, aimDir.x)`，
 * 而 Babylon 的 `Matrix.RotationYToRef(θ)` 把 `+X` 映到 `(cosθ, 0, **−sinθ**)`
 * （`babylon.js` 里 `t.m[2] = -i`）。于是 `atan2` 直接当 yaw 用会让杆在 ±Z 方向**镜像**：
 * 瞄 ±X 时看着对，瞄 ±Z 时就与视线分开——正是主人说的
 * 「有时候俯身瞄准时球杆并没有和视角绑定」。
 *
 * ## 瞄准态的角度（`Ci.updateAnimation` @106600，逐字）
 *
 * ```js
 * n.y = Math.atan2(t.x, t.z) - .5 * e;   // e = Math.PI，t = kissDir
 * n.z = Math.asin(t.y);
 * …position = kissPoint + kissDir * leadingSpace
 * ```
 * 换算：`rotation.y = −aimYaw`、`rotation.z = −elevation`
 * （`Ei.update` 里 `i.x = a.x, i.y = a.y, i.z = o.z + (a.z − o.z)·u`，
 *  `o` 是站立态 `(0, 0, π/2)`）。
 *
 * 实测反查（原版线上）：母球 `(−1.04, 0.90625, −0.145)`、
 * `kissDir = (0.9971, −0.035, −0.0676)` 时杆的世界矩阵平移 =
 * `(−1.08612, 0.90787, −0.14187)`，与 `cue − (0.02625 + 0.005 + 0.015)·kissDir`
 * **逐位吻合** ⇒ 静止时 `leadingSpace = −0.015`，杆头离球面 15 mm。
 *
 * ## 站立态（`hi` 类 @99091，逐字）
 *
 * ```js
 * _position = new Vector3(NaN, 1.86, NaN), _rotation = new Vector3(0, 0, .5 * Math.PI)
 * _update() { this._position.x = this._personBodyX - .2 * this._azimuthSideX,
 *             this._position.z = this._personBodyZ - .2 * this._azimuthSideZ }
 * ```
 * 也就是**杆立在人身侧后方 0.2 m、离地 1.86 m、竖直**（`rotation.z = π/2`）。
 * 加上 `Ei.render` 的 `stateRatio === 0 → isVisible = false`，于是
 * 出杆 → 0.5 s 后自动起身 → 1.2 s 补间里球杆**竖起来** → 补间结束**消失**。
 * 线上原版实测：`isVisible` 在 1750 ms 还是 true（杆已经立起来），
 * 到 2145 ms 变成 false。
 */
import { CUSHION_BOUNDS, CUSHION_Y, getParams, STICK_SPECS } from '@pcol/sim-core';
import { MANIFEST, STICK_SCENE_URL, textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import { PcolDyIBLMaterial, type PcolLightProbeManager } from '../engine/index.js';
import { splitSceneUrl } from '../engine/sceneLoader.js';
import {
  makeCushions,
  PoseSmoother,
  power1EaseInOut,
  power1EaseOut,
  power3EaseInOut,
  solveStickConstraint,
  type StickConstraintInput,
  type StickConstraintResult,
  STROKE_ANIM,
  TipMotion,
  type StrokeSpec,
  type Vec3Like,
} from './stickStroke.js';

export {
  maxTipOffset,
  makeCushion,
  makeCushions,
  slowDownDistance,
  solveStickConstraint,
  STROKE_ANIM,
  stickTipDistance,
  TipMotion,
  type StickConstraintInput,
  type StickConstraintResult,
  type StickCushion,
  type StrokeSpec,
  type Vec3Like,
} from './stickStroke.js';

// `PoseSmoother` 已在上面按值 import（本文件自己要用），这里再 re-export 一次
// 会让 eslint 的 type-aware 规则解析不出类型，所以走这条独立的导出语句。
export { PoseSmoother };

/** 球杆精灵的可调项 */
export interface StickOptions {
  /**
   * 光照探针管理器（球杆的 IBL 光源）。
   *
   * 给了 → 按原版建 `PcolDyIBLMaterial`；省略/`null` → 退回旧的
   * `StandardMaterial`（降级路径，只在排查 IBL 贴图未就绪时用）。
   */
  lightProbeManager?: PcolLightProbeManager | null;
  /** 站立态杆位离地高度（原版 `hi._position.y = 1.86`） */
  standHeight?: number;
}

/** 球杆位姿（一帧内的全部输入） */
export interface StickPose {
  /**
   * 母球球心（世界坐标）。
   *
   * ⚠️ **出杆动画期间（`beginStroke()` 之后、`resetStroke()` 之前）本字段会被忽略**，
   *    改用「出杆瞬间锁存的那颗球的球心」——理由见 `loadStick()` 里 `lockedCue`
   *    的大段注释（主人报的「出杆后球杆跟着母球走」就是这个）。
   */
  readonly cue: Vec3Like;
  /** 站立态「人的站位」（绕桌椭圆上的点） */
  readonly body: Vec3Like;
  /** 站立态杆位要用的侧向单位向量（「人 → 注视点」的左手方向） */
  readonly side: Vec3Like;
  /** 水平瞄准角（弧度，`0 = +X`） */
  readonly aimYaw: number;
  /** 仰角（弧度，正 = 抬杆尾） */
  readonly elevation: number;
  /** STAND ↔ AIM 过渡比例（0..1） */
  readonly stateRatio: number;
  /**
   * 出杆动画的前后位移（原版 `leadingSpace`）。
   *
   * 静止（拉杆前）= −0.015；动作中先变得更负（回拉），再穿到正值（随挥）。
   */
  readonly leadingSpace: number;
  /**
   * 塞杆的**局部**偏移（原版 `Ci._locTipPoint`）。
   *
   * | 字段 | 含义 | 来源 |
   * |---|---|---|
   * | `.z` | 横向：`+` = 杆头偏**左** = 左塞 | `fpc.spinTipLocal.z`（**原样透传** `fpc` 的 `locTip.z`） |
   * | `.y` | 纵向：`+` = 杆头偏上 = 高杆 | `fpc.spinTipLocal.y` |
   *
   * ⚠️ 这里的 `.z` **不是** `fpc.sideSpin`：`sideSpin > 0` 是**右**塞，
   *    而 `.z > 0` 是**左**塞，两者**反号**（换算在 `fpc.spinOffsetFromLocal()`）。
   *    曾经把这两个量当成同一个符号 ⇒ 画面加塞左右颠倒（见 `fpc.spinTipLocal`）。
   *
   * ⚠️ 省略 / `null` = 不加塞。
   */
  readonly spin?: { readonly z: number; readonly y: number } | null;
  /**
   * 除母球之外的**在台面上的球**（原版 `_balls` 里 `active && number !== 0` 的那些）。
   *
   * 🔴 这是「球杆扫过挡在路上的其它球」那条限制的输入。
   *    之前 `StickPose` 没有这份数据，`solveStickConstraint` 的 `others` 恒为空数组
   *    ⇒ **只有库边限制生效**，母球后方若有别的球，杆身照样穿过去（主人实测确认）。
   *
   * ⚠️ 只需要 `position` 与 `radius`；`position` 是**球心世界坐标**。
   */
  readonly balls?: readonly { readonly position: Vec3Like; readonly radius: number }[] | null;
}

export interface StickHandle {
  readonly mesh: BabylonNS.Mesh | null;
  /**
   * 最近一次 `render()` 解出的受限几何（`null` = 还没渲染过）。
   *
   * 🔴 2026-11 解冻项新增：`gview` 要拿它的 `poseElevation` 喂给 FPC，
   * 好让**相机俯仰跟随受限杆轴** —— 原版 `Ei.update()`（`1.pretty.js` @3976）就是
   * ```js
   * a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)
   * //            ↑ 玩家水平角            ↑ = animatedRotation.z = asin(受限 kissDir.y)
   * ```
   * 即「水平角保持玩家输入、俯仰角跟随受限杆轴」。
   */
  readonly constraint: StickConstraintResult | null;
  /**
   * **平滑之后**的摆姿俯仰（球杆与相机**共用**同一个值）。
   *
   * 原版 `Ci.updateAnimation` 的 `animatedRotation.z` 就是这个量 ——
   * 它由 `_lerpFactor` 平滑出来、而**不是**直接取当帧的解；
   * 随后 `Ei.update()` 又把它灌给相机头（见 `StickHandle.constraint`）
   * ⇒ 原版里「杆的俯仰」与「相机的俯仰」是**同一个平滑值**。
   *
   * ⚠️ 未触发修正时它逐位等于输入瞄准角，所以调用方可以无条件使用。
   * `null` 只在「球杆加载失败」的空句柄上出现（此时相机应该退回玩家输入）。
   */
  readonly posePitch: number | null;
  /**
   * 按一帧位姿摆杆（**每帧调用**）。
   *
   * 可见性也由这里决定（原版 `Ei.render` 的 `0 === stateRatio → isVisible = false`），
   * 除非调用过 `setForceVisible(true)`（渲染自检入口用）。
   */
  render(pose: StickPose): void;
  /** 强制可见（渲染自检用；`focusOnBalls()` 会打开） */
  setForceVisible(force: boolean): void;
  /**
   * 诊断开关：关掉球杆打点限制（**只给 `tools/_stickclip_probe.py` 做"修复前"
   * 对照截图用**，游戏逻辑里永远不调）。
   *
   * 关掉之后 `render()` 退回「版本 A」的几何 —— 球杆中心线从球心沿瞄准方向
   * 伸出去，不留球半径的余量，于是贴库时杆身会扫进库边实体。
   * 这就是主人报的「穿模」在修复前的形态。
   */
  setConstraintEnabled(enabled: boolean): void;
  /**
   * 开始一次出杆动画。
   *
   * @param spec 力度 / 接触速度 / 减速距离 / 杆头半径 / 球半径 / 杆轴方向
   * @param cue  出杆瞬间的母球球心（用于算触球点）
   * @returns 物理出杆应当**延迟**的秒数（原版 `_phxStrokeDelay = tipMotion.launch(ctl)`）
   */
  beginStroke(spec: StrokeSpec, cue: Vec3Like): number;
  /**
   * 推进出杆动画（每帧在物理之前调用）。
   *
   * @returns `true` = 动画还在跑
   */
  advanceStroke(dt: number, cue: Vec3Like, cueRadius: number): boolean;
  /** 当前是否正在播动画 */
  readonly stroking: boolean;
  /** 当前动画的 `leadingSpace`（`render` 用） */
  get leadingSpace(): number;
  /**
   * 复位出杆动画（把 `leadingSpace` 放回静止的 −0.015）。
   *
   * 逐字对应原版 `$i.reset()`：`this._length = this._gap, this._pullbackProgress = 0`。
   * 原版在控制组 `activate()` 里调它；**必须做这一步**，否则上一杆的随挥位移
   * 会留在 `leadingSpace` 上，下次进瞄准时杆头会出现在球的前面。
   */
  resetStroke(): void;
  dispose(): void;
}

/**
 * 加载球杆并返回可操控的句柄。
 *
 * 加载失败**不抛异常**——球杆是「锦上添花」，而画面本身（球桌 + 22 个球）
 * 已经能看。所以这里返回一个 `mesh = null` 的空句柄，并在控制台给一条 warn，
 * 保证渲染自检不会因为一根杆子而整体失败。
 */
export async function loadStick(
  scene: BabylonNS.Scene,
  options: StickOptions = {},
): Promise<StickHandle> {
  const target = splitSceneUrl(STICK_SCENE_URL);

  let mesh: BabylonNS.Mesh | null = null;
  try {
    mesh = await new Promise<BabylonNS.Mesh | null>((resolve) => {
      BABYLON.SceneLoader.ImportMesh(
        '',
        target.rootUrl,
        target.filename,
        scene,
        (meshes) => {
          const found = meshes.find((m): m is BabylonNS.Mesh => m instanceof BABYLON.Mesh);
          resolve(found ?? null);
        },
        undefined,
        (_scene, message) => {
          console.warn('[pcol] 球杆模型加载失败（不影响球桌渲染）:', message);
          resolve(null);
        },
      );
    });
  } catch (err) {
    console.warn('[pcol] 球杆模型加载异常（不影响球桌渲染）:', err);
    return createEmptyHandle();
  }

  if (!mesh) return createEmptyHandle();

  // ---- 材质（原版 IBL；没有管理器时退回旧的标准材质）----
  const lightProbeManager = options.lightProbeManager ?? null;
  const bundle = createStickMaterial(scene, lightProbeManager);
  mesh.material = bundle.material;

  /*
   * ⚠️ 球杆**不挂父节点**：原版是直接把这个网格的世界矩阵写成
   * 「局部 +X = 击球方向、平移 = 杆头位置」。我们走常规的 `position` + `rotation`
   * 路径（数学上与原版手写矩阵等价，见文件头），也就必须让它的局部变换
   * **就是世界变换**——所以不设 parent。
   */
  mesh.rotation = vec3(0, 0, 0);
  mesh.scaling = vec3(1, 1, 1);
  mesh.isPickable = false;

  let forceVisible = false;
  /** 诊断开关（见 `StickHandle.setConstraintEnabled` 的说明） */
  let constraintEnabled = true;
  /*
   * ---- 出杆后锁存的「几何基准」母球球心（`null` = 没锁，用每帧传进来的活母球）----
   *
   * 🔴 修的就是主人报的这条：「出杆后球杆还会向前跟随母球移动一段距离」。
   *
   * ### 原来的链路（谁把活母球喂给了谁）
   *
   * ```
   * gview.tick()   : const cue = match.cueBallState()      // ① 活母球：物理每帧在推它
   * gview.tickAim(): this.stick.render({ cue, … })         // ② 同一个活母球塞进 pose
   * 本文件 render() : const aimX = pose.cue.x + fx * back  // ③ 杆头 = 母球 + 常数
   * ```
   *
   * `back = leadingSpace − (ballRadius + tipRadius)`，静止时 `leadingSpace = −0.015`
   * ⇒ `back = −0.04625`。所以**瞄准态**（球不动）算出来的杆位是正确的；
   * 可一旦母球被击走，③ 就是个「杆头跟着母球平移」的公式——球走 1 m，杆走 1 m。
   *
   * 逐帧取证（`tools/stick_follow_probe.py`，页面内 rAF 逐帧记
   * 球杆世界矩阵平移 与 母球球心）：修复前连读 7 个帧对里
   * `Δ杆sx == Δ母球cx` **逐位相同**（`dx = sx − cx` 恒为 −0.04625），
   * 那 7 帧球杆跟着母球走了 1.45 m，而球杆自己的送杆动画总位移只有 0.1275 m。
   *
   * ### 修法：锁存几何基准
   *
   * `beginStroke()` 把**出杆瞬间**的母球球心记下来（那一刻物理还没发杆，球还在原地），
   * `render()` 一律用它；直到 `resetStroke()` 才解锁。
   *
   * ⚠️ 锁存必须发生在**本文件内部**：`StickPose.cue` 是 `gview.tickAim()` 每帧
   *    现构造的，`render(pose)` 是唯一的收口点，在这里换掉基准就不用动 `gview.ts`。
   *
   * ⚠️ 解锁时机与 `gview.ts` 的调用点配合得上：
   *    `if (fpc.isAiming && !this.wasAiming) this.stick?.resetStroke();`
   *    出杆后 FPC 会先自动起身（`isAiming` 变 false），玩家再进瞄准时就是
   *    「false → true」的上升沿 ⇒ `resetStroke()` 被调用 ⇒ 锁存解除，
   *    杆头重新跟着（已经静止的）活母球走。
   *
   * 行为对齐原版：`Ei.updateAnimation` 里同样写
   * `position = kissPoint + kissDir·leadingSpace`，而那个 `kissPoint` 是
   * `$i.launch()` 时 `_kissPoint.copy(...)` **锁存**下来的，出杆后不再跟球。
   */
  let lockedCue: Vec3Like | null = null;
  const tipMotion = new TipMotion();

  /*
   * ---- 受限俯仰的**单调/限速**过滤器（2026-11 主人报「贴库时拧滚轮，视野直接跳变、还会反向」）----
   *
   * 实测（贴库位形：母球 (1.700319, 0.149738)、yaw 3.277665）：
   *
   * | 输入 `elevation` | 解出的 `poseElevation` |
   * | --- | --- |
   * | 0.5200 | 0.4566 |
   * | 0.5400 | 0.5750 |
   *
   * 输入只动 **1.15°**，受限俯仰却动了 **6.8°**，而且先低于输入、后高于输入 ⇒
   * `solveStickConstraint` 在贴库让位时的解**不连续、非单调**（几何分支翻转）。
   * 相机与球杆都吃这个值 ⇒ 观感就是「一滚就跳一下」，甚至**反向**。
   *
   * 这里不改几何求解（`stickStroke.ts` 里那套是经过大量实测的），只加一道**表现层**护栏：
   * 1. **单调**：玩家在加仰角时输出不许变小（减仰角时不许变大）—— 消掉「反向」；
   * 2. **限速**：每帧变化不超过 `MAX_CONSTRAINED_PITCH_STEP` —— 消掉「跳一下」；
   * 3. 输入不再变化时，输出按同一限速**慢慢回到**真实解。
   *
   * ⚠️ 只影响「杆的摆姿 + 相机俯仰」；`ShotParams.aimPitch` 仍是玩家原值，
   *    物理、命中、回放完全不受影响。
   */
  const MAX_CONSTRAINED_PITCH_STEP = 0.045; // rad/帧 ≈ 2.6°：6.8° 的跳变会被摊到 3 帧
  let lastInputElevation = Number.NaN;
  let lastConstrainedElevation = Number.NaN;

  /** 见上面注释的三条护栏；返回要喂给 `smoother` 的俯仰 */
  function sanitizeConstrainedElevation(inputElevation: number, solvedElevation: number): number {
    if (!Number.isFinite(lastConstrainedElevation) || !Number.isFinite(lastInputElevation)) {
      lastInputElevation = inputElevation;
      lastConstrainedElevation = solvedElevation;
      return solvedElevation;
    }
    const inputDir = Math.sign(inputElevation - lastInputElevation);
    let out = solvedElevation;
    if (inputDir > 0 && out < lastConstrainedElevation) out = lastConstrainedElevation;
    if (inputDir < 0 && out > lastConstrainedElevation) out = lastConstrainedElevation;
    const delta = out - lastConstrainedElevation;
    if (Math.abs(delta) > MAX_CONSTRAINED_PITCH_STEP) {
      out = lastConstrainedElevation + Math.sign(delta) * MAX_CONSTRAINED_PITCH_STEP;
    }
    lastInputElevation = inputElevation;
    lastConstrainedElevation = out;
    return out;
  }
  const standHeight = options.standHeight ?? STROKE_ANIM.standHeight;
  const ballRadius = getParams().ball.radius;
  const tipRadius = STICK_SPECS.stickAlpha.tipRadius;
  const buttRadius = STICK_SPECS.stickAlpha.buttRadius;

  /*
   * ---- 库边几何（建一次，别每帧重建）----
   *
   * 原版 `Ei.reset(t, e, i)` 里 `i` 就是 `gView.cushionBody`（`E` 的实例），
   * 由 `tiger-club-sno-rgb.json` 的 `cushionData` 建出来。本工程用
   * `sim-core` 的 `CUSHION_BOUNDS`（同一份 36 个数的点表）+ `CUSHION_Y`（0.92）。
   */
  const cushions = makeCushions(CUSHION_BOUNDS, CUSHION_Y);

  /**
   * 最近一次解出的**受限几何**（`render()` 里每帧更新）。
   *
   * `beginStroke()` 要用它的 `dir` 当 `kissDir`（原版 `getKissDir()` 是
   * 「物竞天择之后」的那个方向，不重新算）。
   */
  let constraint: StickConstraintResult | null = null;

  /*
   * ---- 原版的自适应姿态平滑 ----
   * （`Ci.updateAnimation` @3517 + `Ci._correctWorTipAndSupportWithDetection` @3506）
   *
   * 🔴 2026-11：主人实测「球杆抬升时视角有明显的**阶梯变化**（旋转视角就能感觉出来）」。
   *
   * 让位角是「取最小可行角」求出来的，而可行性判据里有**几何开关**
   * （球落到杆尖前方就跳过检测、杆身高过库边顶就跳过库边检测），
   * 于是解在某些位形上会突然从 8.7° 掉到 5.7° —— 实测最大相邻跳变 **2.95°**。
   *
   * 原版没有这个问题：它除了用连续解析式，**还有一层自适应平滑**，
   * 逻辑与逐字对照见 `stickStroke.ts` 的 `PoseSmoother`。本文件只负责持有它：
   * 姿态用 `smoother.yaw/elevation` 摆，`posePitch` 把 `elevation` 交给 FPC
   * ⇒ 杆与相机永远用**同一个平滑值**（这正是原版 `Ei.update()` 的做法）。
   */
  const smoother = new PoseSmoother();

  const handle: StickHandle = {
    mesh,

    get constraint(): StickConstraintResult | null {
      return constraint;
    },

    get posePitch(): number {
      return smoother.elevation;
    },

    render(pose: StickPose): void {
      const visible = pose.stateRatio !== 0 || forceVisible;
      mesh.isVisible = visible;
      if (!visible) {
        // 下次可见时直接吸附到当时的解，避免从旧姿态淡入
        smoother.reset();
        return;
      }

      /*
       * ---- 球杆打点限制（原版 `Ci._updateKissProps` 的整条链）----
       *
       * 🔴 这是主人报的「球杆穿模」的正面修复：限制**不是**固定常数，而是
       *    用真实几何算出来的（杆身是一根锥形圆柱，与库边轮廓、
       *    与其它球做最近距离检测），算出来之后要么整体侧移、要么整根杆转开。
       *    推导与逐字对照见 `stickStroke.ts` 的 `solveStickConstraint()`。
       *
       * ⚠️ 出杆动画期间用**锁存**的球心（`lockedCue`），不是 `pose.cue`（活母球）：
       *    否则母球一被击走，杆位就跟着它平移（见 `lockedCue` 的注释）。
       */
      const base = lockedCue ?? pose.cue;
      const spin = pose.spin ?? { z: 0, y: 0 };
      const constraintInput: StickConstraintInput = {
        cue: base,
        aimYaw: pose.aimYaw,
        elevation: pose.elevation,
        spin: { z: spin.z, y: spin.y },
        ballRadius,
        tipRadius,
        buttRadius,
        cushions,
        // 除母球外的在台面上的球（见 `StickPose.balls` 的说明）。
        others: pose.balls ?? [],
      };
      const solved = solveStickConstraint(constraintInput);
      constraint = solved;
      // ---- 自适应平滑（位置 + 朝向一起平滑；见 `PoseSmoother` 的注释）----
      smoother.update(
        solved.poseYaw,
        // 受限俯仰先过单调/限速护栏（见 `sanitizeConstrainedElevation` 的注释）
        sanitizeConstrainedElevation(pose.elevation, solved.poseElevation),
        solved.support.y,
        solved.corrected,
        solved.tip,
        -solved.dir.x,
        -solved.dir.y,
        -solved.dir.z,
      );
      /*
       * 「修复前」的对照几何（只在 `setConstraintEnabled(false)` 时走）：
       * 球杆**中心线**直接从球心沿瞄准方向伸出去 —— 没有球半径的余量。
       * 这正是 `tools/_stickclip_probe.py` 在修复前量到的穿模形态。
       */
      /*
       * ⚠️ 2026-11（主人报「抬杆是**瞬时**的」）：位置与方向都必须用**平滑后**的值。
       *
       * 只平滑朝向是不够的 —— 让位时 `solved.dir` 会突跳，而网格位置
       * `origin = tip + f·(leadingSpace − R − tipR)` 正是由它算出来的
       * ⇒ 朝向在慢慢转、**位置已经跳完了**，看上去就是「杆被瞬间抬起来」。
       * 原版 `Ci.updateAnimation`（@3517）的 `_lerpFactor` 是同时 lerp
       * `animatedPosition` 与 `animatedRotation` 的。
       */
      const tip = constraintEnabled
        ? { x: smoother.tipX, y: smoother.tipY, z: smoother.tipZ }
        : base;
      const dirX = constraintEnabled
        ? smoother.aimX
        : Math.cos(pose.elevation) * Math.cos(pose.aimYaw);
      const dirY = constraintEnabled ? smoother.aimY : -Math.sin(pose.elevation);
      const dirZ = constraintEnabled
        ? smoother.aimZ
        : Math.cos(pose.elevation) * Math.sin(pose.aimYaw);

      // ---- state1（瞄准态）的目标位姿 ----
      /*
       * `solved.dir` = **杆头 → 杆尾** 的单位向量；而球杆网格的局部 **+X 必须与
       * 相机视线（击球方向）对齐**（原版实测 0.000°，`tools/verify_fpc.py` 是护栏），
       * 所以摆姿用的「前向」是 `f = −solved.dir`（= 击球方向）。
       *
       * 位置：实测顶点半径剖面（`tools/_stickverts.py`）表明**网格原点在杆头那一端**
       * （杆头顶点 `x ≈ +0.005`，杆尾在 `x ≈ −1.4607`）——
       * `x = −1.4241` 处半径 **0.01502** 是**粗的杆尾**，
       * `x = −0.0316` 处半径 **0.00520** 是**细的杆头** ⇒ 杆身向 **−X** 延伸，
       * 也就是 **局部 +X 就是击球方向（杆尾 → 杆头）**。所以原点要摆在杆头**后面**：
       * ```
       * origin = tip − f · (ballRadius + tipRadius − leadingSpace)
       *        = tip + f · (leadingSpace − ballRadius − tipRadius)
       * ```
       * `leadingSpace = −0.015` 静止时括号里是
       * `−0.015 − 0.02625 − 0.005 = −0.04625`，于是
       * **杆尖顶点**落在 `tip − f·(R + tipR) − f·tipLocal = tip − 0.02625·f`
       * —— 正好贴在球面上（实测 `tools/_stickclip_probe.py`：tipToCue = +0.015）。
       *
       * ⚠️ 这一版之前写成 `tipRadius − ballRadius + leadingSpace = −0.03625`，
       * 比正确值少 10 mm ⇒ 杆尖会离开球面 15 mm。已用 `stick.test.ts` 的
       * `REST_TIP_GAP = 0.04625` 钉住。
       */
      const fx = dirX;
      const fy = dirY;
      const fz = dirZ;
      const back = pose.leadingSpace - ballRadius - tipRadius;
      const aimX = tip.x + fx * back;
      const aimY = tip.y + fy * back;
      const aimZ = tip.z + fz * back;
      /*
       * 旋转角：`f.y = −sin(elev)`、`f.x = cos(elev)cos(yaw)`、`f.z = cos(elev)sin(yaw)`
       * ⇒ `rotation.y = −yaw`、`rotation.z = −elev`。
       *
       * 🔴 2026-11 解冻项：这里用**受限后的** `poseYaw` / `poseElevation`。
       *
       * 旧版用的是原样回传的输入角（`solved.aimYaw` / `solved.elevation`）—— 那是
       * 「网格朝向死锁为相机视线」时代的写法，代价是让位的旋转自由度**整个失效**：
       * 实测 98 个会撞的位形，修好 0 个，于是整条接线被撤掉、主人报的穿模一直挂着。
       *
       * 原版不是这样。`Ei.updateAnimation`（`1.pretty.js` @3527）用**受限后的** `kissDir`
       * 反解朝向，`Ei.update()` 又把受限俯仰灌给相机头（见 `StickHandle.constraint` 的说明）
       * ⇒ 杆的朝向跟着受限杆轴走（`stickStroke.ts` 的 `poseAngles` 就是那个直接反解）。
       *
       * ⚠️ 未触发修正时 `poseElevation` = `asin(dir.y) ≈ 2.0°`（`support − tip` 自带的
       * 「桥手高」抬升，原版常态杆就是尾端微翘的），`poseYaw` = `aimYaw`
       * （`atan2` 只吃水平分量、分支 B 绕水平 `normal` 旋转不动水平方向）⇒
       * `tools/verify_fpc.py` 的 0.000° 水平夹角依然成立。
       */
      // ⚠️ 用**平滑后**的角（`smoother.yaw` / `smoother.elevation`），不是当帧原始解
      const aimRotY = -smoother.yaw;
      const aimRotZ = -smoother.elevation;

      // ---- state0（站立态）的位姿：人身侧后方 0.2 m、离地 1.86 m、竖直 ----
      const standX = pose.body.x - STROKE_ANIM.standSideOffset * pose.side.x;
      const standZ = pose.body.z - STROKE_ANIM.standSideOffset * pose.side.z;
      const standRotZ = STROKE_ANIM.standRotZ;

      // ---- 按 `Ei.update()` 混合（l = min(1, t/.9)，h = min(1, t/.7)）----
      const t = pose.stateRatio;
      const l = Math.min(1, t / 0.9);
      const h = Math.min(1, t / 0.7);
      const cx = power3EaseInOut(l);
      const cy = power1EaseInOut(l);
      const cr = power1EaseOut(h);

      mesh.position.set(
        standX + (aimX - standX) * cx,
        standHeight + (aimY - standHeight) * cy,
        standZ + (aimZ - standZ) * cx,
      );
      // `Ei.update()`：i.x = a.x, i.y = a.y, i.z = o.z + (a.z − o.z) * u
      mesh.rotation.set(0, aimRotY, standRotZ + (aimRotZ - standRotZ) * cr);

      /*
       * 第二条 dirty 路径（`docs/13` §7；`PcolLightProbeManager._onMeshTransformDirty`）。
       *
       * 原版球杆是手工写 `_worldMatrix` 并冻结的（`_isWorldMatrixFrozen = !0`），
       * 那条路径**不会**触发 `registerAfterWorldMatrixUpdate`，所以原版额外调了
       * `t.material._lightProbeManager._onMeshTransformDirty(t)`。
       *
       * ⚠️ 本工程写的是 `position` / `rotation`，走常规世界矩阵更新路径，
       *    理论上不会漏；但仍然照原版显式调一次，保证将来改成手工矩阵时不会静默丢置脏。
       */
      lightProbeManager?._onMeshTransformDirty(mesh);
    },

    setForceVisible(force: boolean): void {
      forceVisible = force;
    },

    setConstraintEnabled(enabled: boolean): void {
      constraintEnabled = enabled;
    },

    beginStroke(spec: StrokeSpec, cue: Vec3Like): number {
      /*
       * 锁存几何基准（此刻物理还没发杆，`cue` 就是静止的母球球心）。
       *
       * 用副本而不是引用：`gview.tick()` 里的 `cue` 是
       * `match.cueBallState()` 每帧新建的对象，但锁存成引用仍然是坏习惯
       * ——万一将来换成复用同一个 Vec3，这里就会跟着变。
       */
      lockedCue = { x: cue.x, y: cue.y, z: cue.z };
      /*
       * `kissDir` 必须与**击球方向同向**（`sim-core/shot.ts` 的注释钉着这一条：
       * `tipPos = ball.position − dir·R`，方向反了法线就反向、求解器直接跳过，
       * 表现成「出杆毫无反应」）。而 `constraint.dir` 是**杆头 → 杆尾**方向，
       * 也就是击球方向的反向 ⇒ 这里取反。
       *
       * 为什么用受限后的方向：贴库/大仰角时杆轴与瞄准方向不一样（杆被限制），
       * 物理的触球点与击球方向应该跟着画面上的杆走。
       */
      const dir = constraint?.dir;
      const effective: StrokeSpec = dir
        ? { ...spec, kissDir: { x: -dir.x, y: -dir.y, z: -dir.z } }
        : spec;
      return tipMotion.launch(effective, cue);
    },

    advanceStroke(dt: number, cue: Vec3Like, cueRadius: number): boolean {
      /*
       * ⚠️ 这里**照旧传活母球**（刻意不锁存），不是漏改：
       *
       * `TipMotion.updateLength` 的**随挥阶段**要用「母球现在离触球点多远」来算
       * 「杆头不许穿进球」的上限（原版 `raySphere` 那条）。球被推走后上限才放开、
       * 杆才送得出去——`test/stickStroke.test.ts` 的
       * 「60 fps + 母球按真实速度离开 → 随挥真的送出去」钉的就是这条。
       * 若这里也塞锁存的球心，上限恒为 0，**随挥会被完全抑制**（杆头卡在触球点）。
       *
       * 位置基准的锁存只发生在 `render()` 里，两者互不干扰：
       * `advanceStroke` 决定 `leadingSpace`（动画进度，**该动就动**），
       * `render` 决定这个位移从**哪个锚点**出发（锚点锁死，不被母球拖走）。
       */
      return tipMotion.advance(dt, cue, cueRadius);
    },

    get stroking(): boolean {
      return tipMotion.needsUpdate;
    },

    get leadingSpace(): number {
      return tipMotion.length;
    },

    resetStroke(): void {
      /*
       * 解除锁存：下一次进瞄准时，杆头又要跟着**活**母球走
       * （母球可能已经被摆到别处，比如手中球重摆）。
       *
       * gview 的调用点是「重新进瞄准」的上升沿
       * （`if (fpc.isAiming && !this.wasAiming) this.stick?.resetStroke();`），
       * 所以出杆→自动起身→再按 W 这条路一定会走到这里。
       */
      lockedCue = null;
      tipMotion.reset();
    },

    dispose(): void {
      mesh.dispose();
      bundle.dispose();
    },
  };

  return handle;
}
/**
 * 球杆材质与它拥有的贴图。
 *
 * 两条路径（IBL / 降级）返回同一个形状，调用方只管 `material` 与 `dispose()`——
 * 贴图的归属就不会在调用点漏掉（旧代码在这里手工 dispose 了两张贴图）。
 */
interface StickMaterialBundle {
  readonly material: BabylonNS.Material;
  dispose(): void;
}

/**
 * 建球杆材质：有管理器走**原版 IBL**，没有则退回旧的标准材质。
 *
 * 原版 `rt.stickAlpha.createMaterial(name, scene, lightProbeManager)` 的配置逐字见文件头。
 */
function createStickMaterial(
  scene: BabylonNS.Scene,
  lightProbeManager: PcolLightProbeManager | null,
): StickMaterialBundle {
  const colorTex = new BABYLON.Texture(textureUrl('stickAlpha.color'), scene);

  if (!lightProbeManager) {
    const glossyTex = new BABYLON.Texture(textureUrl('stickAlpha.glossy'), scene);
    const material = new BABYLON.StandardMaterial('stick-mat', scene);
    material.diffuseTexture = colorTex;
    material.specularTexture = glossyTex;
    material.specularColor = color3(0.8, 0.8, 0.8);
    material.specularPower = 48;
    material.ambientColor = color3(0, 0, 0);
    return {
      material,
      dispose(): void {
        material.dispose();
        colorTex.dispose();
        glossyTex.dispose();
      },
    };
  }

  // ---- 原版 `stickAlpha.createMaterial`：参数顺序与数值逐字照抄 ----
  const glossyTex = new BABYLON.Texture(textureUrl('stickAlpha.glossy'), scene);
  const material = new PcolDyIBLMaterial('stickAlphaMat', scene, lightProbeManager);
  material.radianceLevel = 0.12;
  material.irradianceLevel = 1;
  material.roughness = 1;
  material.useRadianceLodRoughness = true;
  material.reflectivityRoughnessTexture = glossyTex;
  material.toneMappingMode = 2;
  material.diffuseTexture = colorTex;
  material.setLodFallOff(1.5, 10, 2, 1.5);
  material.freeze();

  return {
    material,
    dispose(): void {
      material.dispose();
      colorTex.dispose();
      glossyTex.dispose();
    },
  };
}

function createEmptyHandle(): StickHandle {
  return {
    mesh: null,
    constraint: null,
    posePitch: null,
    render: () => undefined,
    setForceVisible: () => undefined,
    beginStroke: () => 0,
    advanceStroke: () => false,
    stroking: false,
    leadingSpace: STROKE_ANIM.restLead,
    setConstraintEnabled: () => undefined,
    resetStroke: () => undefined,
    dispose: () => undefined,
  };
}

/** 球杆贴图的 manifest 键（集中在这里，便于核对） */
export const STICK_TEXTURE_KEYS = {
  color: MANIFEST['stickAlpha.color'],
  glossy: MANIFEST['stickAlpha.glossy'],
} as const;
