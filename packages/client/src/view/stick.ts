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
import { getParams, STICK_SPECS } from '@pcol/sim-core';
import { MANIFEST, STICK_SCENE_URL, textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import { PcolDyIBLMaterial, type PcolLightProbeManager } from '../engine/index.js';
import { splitSceneUrl } from '../engine/sceneLoader.js';
import {
  power1EaseInOut,
  power1EaseOut,
  power3EaseInOut,
  STROKE_ANIM,
  TipMotion,
  type StrokeSpec,
  type Vec3Like,
} from './stickStroke.js';

export {
  slowDownDistance,
  STROKE_ANIM,
  stickTipDistance,
  TipMotion,
  type StrokeSpec,
  type Vec3Like,
} from './stickStroke.js';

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
  /** 母球球心（世界坐标） */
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
}

export interface StickHandle {
  readonly mesh: BabylonNS.Mesh | null;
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
  const tipMotion = new TipMotion();
  const standHeight = options.standHeight ?? STROKE_ANIM.standHeight;
  const ballRadius = getParams().ball.radius;
  const tipRadius = STICK_SPECS.stickAlpha.tipRadius;

  const handle: StickHandle = {
    mesh,

    render(pose: StickPose): void {
      const visible = pose.stateRatio !== 0 || forceVisible;
      mesh.isVisible = visible;
      if (!visible) return;

      // ---- state1（瞄准态）的目标位姿 ----
      const ce = Math.cos(pose.elevation);
      const se = Math.sin(pose.elevation);
      const ax = Math.cos(pose.aimYaw);
      const az = Math.sin(pose.aimYaw);
      // 球杆局部 +X 在世界里的像（= 相机视线方向，见文件头）
      const fx = ax * ce;
      const fy = -se;
      const fz = az * ce;
      // `position = kissPoint + kissDir · leadingSpace`，kissPoint ≈ 球心 − (R + tipR)·dir
      const back = pose.leadingSpace - (ballRadius + tipRadius);
      const aimX = pose.cue.x + fx * back;
      const aimY = pose.cue.y + fy * back;
      const aimZ = pose.cue.z + fz * back;
      const aimRotY = -pose.aimYaw;
      const aimRotZ = -pose.elevation;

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

    beginStroke(spec: StrokeSpec, cue: Vec3Like): number {
      return tipMotion.launch(spec, cue);
    },

    advanceStroke(dt: number, cue: Vec3Like, cueRadius: number): boolean {
      return tipMotion.advance(dt, cue, cueRadius);
    },

    get stroking(): boolean {
      return tipMotion.needsUpdate;
    },

    get leadingSpace(): number {
      return tipMotion.length;
    },

    resetStroke(): void {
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
    render: () => undefined,
    setForceVisible: () => undefined,
    beginStroke: () => 0,
    advanceStroke: () => false,
    stroking: false,
    leadingSpace: STROKE_ANIM.restLead,
    resetStroke: () => undefined,
    dispose: () => undefined,
  };
}

/** 球杆贴图的 manifest 键（集中在这里，便于核对） */
export const STICK_TEXTURE_KEYS = {
  color: MANIFEST['stickAlpha.color'],
  glossy: MANIFEST['stickAlpha.glossy'],
} as const;
