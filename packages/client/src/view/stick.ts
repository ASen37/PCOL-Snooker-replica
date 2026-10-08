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
 * ## 材质
 *
 * 原版用 `PcolDyIBLMaterial`（IBL）。M1-2 这一步先用 `StandardMaterial`，
 * 贴图用 manifest 里现成的两张：
 * - `stickAlpha.color`（jpg）→ 漫反射
 * - `stickAlpha.glossy`（png）→ 高光
 *
 * IBL 版本要等非标准 HDR 解码就位（docs/05 §1.2）。
 */
import { getParams } from '@pcol/sim-core';
import { MANIFEST, STICK_SCENE_URL, textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import { splitSceneUrl } from '../engine/sceneLoader.js';

/** 球杆精灵的可调项 */
export interface StickOptions {
  /** 杆头与球面之间留的空隙（米）。真实出杆时几乎是贴着球的 */
  tipGap?: number;
  /** 抬杆角度（弧度）。正数 = 杆尾抬高、杆头压低 */
  elevation?: number;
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

  // ---- 材质（原版是 IBL，这里先用标准材质 + 现成贴图）----
  const material = new BABYLON.StandardMaterial('stick-mat', scene);
  const colorTex = new BABYLON.Texture(textureUrl('stickAlpha.color'), scene);
  const glossyTex = new BABYLON.Texture(textureUrl('stickAlpha.glossy'), scene);
  material.diffuseTexture = colorTex;
  material.specularTexture = glossyTex;
  material.specularColor = color3(0.8, 0.8, 0.8);
  material.specularPower = 48;
  material.ambientColor = color3(0, 0, 0);
  mesh.material = material;

  // ---- 支点：一个只做朝向的父节点，杆身相对它固定偏移 ----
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
    },
    setVisible(visible: boolean): void {
      mesh.setEnabled(visible);
    },
    dispose(): void {
      mesh.dispose();
      material.dispose();
      colorTex.dispose();
      glossyTex.dispose();
      root.dispose();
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
