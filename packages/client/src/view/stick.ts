/**
 * 球杆（StickAlpha）的加载与摆姿。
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
 * ⚠️ 关键：**模型原点是杆头**（局部 +X 端），杆身朝 −X 生长。
 *    所以「绕自身原点旋转」正好等于「以杆头为支点抬起杆尾」——
 *    这正是真实出杆时杆的姿态，不需要额外的支点补偿。
 *
 * ## 材质：原版 `rt.stickAlpha.createMaterial`（2026-10 接线）
 *
 * 原版（`1.chunk.js` ≈23640，逐字抄录）：
 *
 * ```js
 * createMaterial: function(t, e, i) {          // (name, scene, lightProbeManager)
 *   const s = new PcolDyIBLMaterial(t, e, i);
 *   s.radianceLevel = .12;
 *   s.irradianceLevel = 1;
 *   s.roughness = 1;
 *   s.useRadianceLodRoughness = true;
 *   s.reflectivityRoughnessTexture = new Texture(manifest["stickAlpha.glossy"], e);
 *   s.toneMappingMode = 2;
 *   s.diffuseTexture = new Texture(manifest["stickAlpha.color"], e);
 *   s.setLodFallOff(1.5, 10, 2, 1.5);
 *   s.freeze();
 *   return s;
 * }
 * ```
 *
 * 材质名走原版的 `getStickMaterialName("stickAlpha")` = **`stickAlphaMat`**。
 *
 * ⚠️ 与球一样需要 **WebGL2**（`iradSampler0..7` + `radSampler` + `diffuseSampler`
 *    + `reflectivityRoughnessSampler` + `environmentBrdfSampler` = 13 个采样器）。
 *
 * ## 第二条 dirty 路径（关键，别漏）
 *
 * 原版球杆**不**用普通变换：它的 `render(t)`（`1.chunk.js` ≈111436）直接
 * `t._isWorldMatrixFrozen = !0` 后手写 `t._worldMatrix.m`，那条路**不会**触发
 * `registerAfterWorldMatrixUpdate`，所以原版在末尾额外调了一句
 * `t.material._lightProbeManager._onMeshTransformDirty(t)`。
 *
 * ⚠️ **本工程的球杆没有手工写 `_worldMatrix`**（见 `aimAt` 的注释：它挂在
 * `root` 这个 TransformNode 下，走常规世界矩阵更新路径），所以不调也不会错；
 * 但 `aimAt` 里仍然照原版显式调了一次，理由写在那段代码旁。
 */
import { getParams } from '@pcol/sim-core';
import { MANIFEST, STICK_SCENE_URL, textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import { PcolDyIBLMaterial, type PcolLightProbeManager } from '../engine/index.js';
import { splitSceneUrl } from '../engine/sceneLoader.js';

/** 球杆精灵的可调项 */
export interface StickOptions {
  /** 杆头与球面之间留的空隙（米）。真实出杆时几乎是贴着球的 */
  tipGap?: number;
  /** 抬杆角度（弧度）。正数 = 杆尾抬高、杆头压低 */
  elevation?: number;
  /**
   * 光照探针管理器（球杆的 IBL 光源）。
   *
   * 给了 → 按原版建 `PcolDyIBLMaterial`；省略/`null` → 退回旧的
   * `StandardMaterial`（降级路径，只在排查 IBL 贴图未就绪时用）。
   */
  lightProbeManager?: PcolLightProbeManager | null;
}

export interface StickHandle {
  readonly mesh: BabylonNS.Mesh | null;
  readonly root: BabylonNS.TransformNode | null;
  /**
   * 把球杆摆到「正准备击打某颗球」的姿态。
   *
   * @param cuePosition 母球球心（世界坐标）
   * @param aimDir 瞄准方向（单位向量，水平面内）
   */
  aimAt(cuePosition: BabylonNS.Vector3, aimDir: BabylonNS.Vector3): void;
  setVisible(visible: boolean): void;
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

  // ---- 支点：一个只做朝向的父节点，杆身相对它固定偏移 ----
  //
  // ⚠️ `root` 只做**父节点**用（本工程没有手工写 `_worldMatrix`，见 `aimAt`）。
  const root = new BABYLON.TransformNode('stick-root', scene);
  mesh.parent = root;
  mesh.rotation = vec3(0, 0, 0);
  mesh.scaling = vec3(1, 1, 1);

  // 模型原点在杆头，`boundingBox.maximum.x` 就是杆头相对原点的偏移
  const tipOffset = mesh.getBoundingInfo().boundingBox.maximum.x;
  const radius = getParams().ball.radius;
  const tipGap = options.tipGap ?? 0.01;
  const elevation = options.elevation ?? -0.09; // ≈ −5.2°，抬起杆尾

  // 杆头落在球心正后方 (radius + gap) 处
  const standoff = radius + tipGap - tipOffset;

  mesh.position = vec3(-standoff, 0, 0);
  mesh.rotation.z = elevation;

  return {
    mesh,
    root,
    aimAt(cuePosition: BabylonNS.Vector3, aimDir: BabylonNS.Vector3): void {
      root.position.copyFrom(cuePosition);
      // Babylon 是左手系：绕 Y 旋转 θ 会把 +X 映射到 (cosθ, 0, sinθ)
      root.rotation.y = Math.atan2(aimDir.z, aimDir.x);

      /*
       * 🔴 第二条 dirty 路径（`docs/13` §7 偏移 111797；`PcolLightProbeManager`
       *    `_onMeshTransformDirty` 的文档注释）。
       *
       * 原版球杆是**手工写 `_worldMatrix` 并冻结**的（`1.chunk.js` ≈111436 的
       * `render(t)`：`t._isWorldMatrixFrozen = !0` 然后直接改 `t._worldMatrix.m`），
       * 那条渲染路径**不会**触发 `registerAfterWorldMatrixUpdate`，
       * 所以原版在那段代码末尾显式调用：
       *
       * ```js
       * t.material._lightProbeManager._onMeshTransformDirty(t)
       * ```
       *
       * ⚠️ 本工程的球杆**不是**那条路径：`root` 只是普通 TransformNode，摆姿写的是
       * `root.position / root.rotation`，走的是**常规**世界矩阵更新
       * （Babylon 3.2 的 `AbstractMesh.computeWorldMatrix` 在父节点变化时会重算并
       * notify `onAfterWorldMatrixUpdateObservable` → `watchMesh` 登记的回调会跑到，
       * 已核对 3.2.0 的 `babylon.js` 实现）。所以这里**不调也不会漏**。
       *
       * 仍然照原版显式调一次，只为一件事：与参考实现逐句对应，将来若为了性能把
       * 球杆改成手工写 `_worldMatrix`（原版就是这么做的）不会静默漏掉置脏。
       * `_onMeshTransformDirty` 是箭头函数字段，`this` 已绑死，可直接调用。
       */
      lightProbeManager?._onMeshTransformDirty(mesh);
    },
    setVisible(visible: boolean): void {
      mesh.setEnabled(visible);
    },
    dispose(): void {
      mesh.dispose();
      bundle.dispose();
      root.dispose();
    },
  };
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
    root: null,
    aimAt: () => undefined,
    setVisible: () => undefined,
    dispose: () => undefined,
  };
}

/** 球杆贴图的 manifest 键（集中在这里，便于核对） */
export const STICK_TEXTURE_KEYS = {
  color: MANIFEST['stickAlpha.color'],
  glossy: MANIFEST['stickAlpha.glossy'],
} as const;
