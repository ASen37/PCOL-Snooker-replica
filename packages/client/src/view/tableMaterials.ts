/**
 * 台面与木框材质（**过渡实现**，等 `PcolCarpetMaterial` / `PcolDyIBLMaterial` 落地后替换）。
 *
 * ## 为什么必须有这一步
 *
 * 场景文件里**台面根本没有材质**（`TableInner` / `Frame` 的 `materialId` 是空的，
 * `TableBot` 只有一个 `diffuse = [0,0,0]` 的空占位材质）。原版是运行时才挂材质的：
 *
 * ```js
 * // 1. 台呢
 * const carpetNormal = new Texture(manifest["carpet-normal"], scene);
 * carpetNormal.uScale = carpetNormal.vScale = 30;  carpetNormal.level = 0.6;
 * const carpetTiled = new Texture(manifest["carpet-tiled"], scene);
 * carpetTiled.uScale = carpetTiled.vScale = 30;    carpetTiled.level = 0.8;
 *
 * const u = new PcolCarpetMaterial("TableInnerMat", scene);
 * u.diffuseColor         = new Color3(0.008, 0.07, 0.015);   // ★ 台呢绿
 * u.reflectivityColor    = new Color3(0.012, 0.012, 0.012);
 * u.chaoticTexture       = carpetNormal;
 * u.diffuseBaseTexture   = carpetTiled;
 * u.toneMappingMode      = 3;                                 // ACES Filmic
 * u.diffuseOverlayTexture = new Texture(manifest["carpet-overlay"], scene);
 * u.lightmapTexture      = new Texture(manifest["carpet-light"], scene);
 * scene.getNodeByName("TableInner").material = u;
 *
 * // ★ GameLight 被**改成只照台面的专用灯**
 * const gameLight = scene.getNodeByName("GameLight");
 * gameLight.includedOnlyMeshes = [tableInner];
 * gameLight.intensity = 60;                   // 场景文件里是 20
 * gameLight.angle = 175 / 180 * Math.PI;      // 场景文件里约 160°
 * gameLight.position.y = 3.6;                 // 场景文件里是 3.5
 *
 * // 2. 木框
 * const p = new PcolDyIBLMaterial("FrameMat", scene);
 * p.baseTexture = new Texture(manifest["frame-diffuse"], scene);
 * p.baseTexture.uScale = p.baseTexture.vScale = 4;
 * p.metallic = 1; p.roughness = 0.8;
 * p.metallicRoughnessTexture = new Texture(manifest["frame-roughness"], scene); // uScale=vScale=4
 * p.disableLighting = true;
 * p.environmentTexture = new PcolHdrCubeTexture(manifest["frame-ref"], scene, 256, false, false, false);
 * p.occlusionTexture = new Texture(manifest["frame-light"], scene);
 * p.normalTexture = new Texture(manifest["frame-normal-1024"], scene);
 * p.invertNormalMapX = p.invertNormalMapY = true;
 * scene.getNodeByName("Frame").material = p;
 * ```
 *
 * 来源：`1.chunk.js` 偏移 ≈7960–9000（2026-10 逐行核对）。
 *
 * ## 过渡版做了什么、没做什么
 *
 * | 项 | 过渡版 | 正式版（M1-2b/d） |
 * |---|---|---|
 * | 台呢基色 | ✅ 原版数值 `(0.008, 0.07, 0.015)` | 同 |
 * | 台呢纹理 | ✅ `carpet-tiled`，uScale/vScale = 30，level = 0.8 | 同 |
 * | 光照 | ✅ `GameLight` 按原版改成「只照台面的专用灯」 | 同 |
 * | 法线扰动 | ❌ 缺 `PcolCarpetMaterial` 的 chaotic 通道 | 自定义 GLSL |
 * | 叠加层 | ❌ 缺 overlay 混合 | 自定义 GLSL |
 * | lightmap 三通道 | ❌ 标准材质没有这个语义 | 自定义 GLSL |
 * | 色调映射 | ❌ ACES Filmic 未接 | 自定义 GLSL |
 * | 木框 | ⚠️ 用 `frame-diffuse` 平铺 4 次的普通材质 | PBR + HDR 环境反射 |
 *
 * 也就是说：**颜色、贴图平铺密度、灯光分工都与原版一致**，
 * 缺的是着色器层面的细节（法线扰动 / overlay / lightmap 三分量 / 色调映射）。
 * 所以这个过渡版已经可以用来判断「球在桌上的观感对不对」。
 */
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';

/**
 * 过渡版台面灯的强度。
 *
 * ## 为什么不是原版的 60
 *
 * 原版把 `GameLight.intensity` 设成 **60**，但那是喂给
 * **`PcolCarpetMaterial`**（自带 ACES 色调映射 + `(1 − reflectance)` 衰减）的。
 *
 * 换成 Babylon 标准材质后，光照项会被硬夹到 1：
 * `finalDiffuse = clamp(diffuseBase × diffuseColor + …) × diffuseTexture`
 * → 60 倍光照**直接饱和成白色**，台呢的绿色完全消失
 * （开发期真的拍出过一张纯白台面）。
 *
 * 所以过渡期用一个不会饱和的值；**M1-2b 换上真正的 `PcolCarpetMaterial` 时，
 * 这里要改回 60**。
 */
const INTERIM_TABLE_LIGHT_INTENSITY = 1.6;

export interface TableMaterialReport {
  /** 台呢材质是否挂上 */
  tableInner: boolean;
  /** 木框材质是否挂上 */
  frame: boolean;
  /** GameLight 是否被改成「只照台面」 */
  gameLightScoped: boolean;
}

/**
 * 给台面与木框挂上过渡材质，并按原版重新配置 `GameLight`。
 *
 * ⚠️ 必须在 `beautifyScene()` **之后**调用：beautify 会把场景里带烘焙贴图的
 *    材质设成 `disableLighting`，而台面材质是自己新建的、需要受光。
 */
export function applyInterimTableMaterials(scene: BabylonNS.Scene): TableMaterialReport {
  const report: TableMaterialReport = {
    tableInner: false,
    frame: false,
    gameLightScoped: false,
  };

  const tableInner = scene.getNodeByName('TableInner') as BabylonNS.AbstractMesh | null;

  // ---------------------------------------------------------------- 台呢
  if (tableInner) {
    // ⚠️ 用 `toGammaSpace()`：原版把线性色交给 PBR 着色器，而标准材质的
    //    `diffuseColor` 走的是 gamma 空间。原版自己在袋口材质上也这么做了
    //    （`new Color3(.002,.002,.002).toGammaSpace()`），照它的惯例来。
    const mat = new BABYLON.StandardMaterial('TableInnerMat-interim', scene);
    mat.diffuseColor = color3(0.008, 0.07, 0.015).toGammaSpace();

    const tiled = new BABYLON.Texture(textureUrl('carpet-tiled'), scene);
    tiled.uScale = 30;
    tiled.vScale = 30;
    tiled.level = 0.8; // 原版：d.level = .8
    mat.diffuseTexture = tiled;

    // 台呢不该有明显高光（原版反射率只有 0.012）
    mat.specularColor = color3(0.012, 0.012, 0.012).toGammaSpace();
    mat.specularPower = 64;
    mat.ambientColor = color3(0, 0, 0);

    tableInner.material = mat;
    report.tableInner = true;
  }

  // ---------------------------------------------------------------- GameLight
  // 原版把它从「房间环境光」改造成**只照台面的专用灯**（强度 20 → 60）。
  // 这一步很关键：房间是靠烘焙贴图自发光呈现的，GameLight 只负责台呢。
  const gameLight = scene.getNodeByName('GameLight') as BabylonNS.SpotLight | null;
  if (gameLight && tableInner) {
    gameLight.includedOnlyMeshes = [tableInner];
    gameLight.diffuse = color3(1, 1, 1);
    gameLight.intensity = INTERIM_TABLE_LIGHT_INTENSITY;
    gameLight.angle = (175 / 180) * Math.PI;
    gameLight.position.y = 3.6;
    report.gameLightScoped = true;
  }

  // ---------------------------------------------------------------- 木框
  const frame = scene.getNodeByName('Frame') as BabylonNS.AbstractMesh | null;
  if (frame) {
    const mat = new BABYLON.StandardMaterial('FrameMat-interim', scene);
    const base = new BABYLON.Texture(textureUrl('frame-diffuse'), scene);
    base.uScale = 4; // 原版：p.baseTexture.uScale = p.baseTexture.vScale = 4
    base.vScale = 4;
    mat.diffuseTexture = base;
    mat.specularColor = color3(0.18, 0.16, 0.14);
    mat.specularPower = 32;
    // ⚠️ 原版木框是 `disableLighting = true`（靠 HDR 环境贴图反射）。
    //    过渡版没有环境贴图，若也关掉光照会全黑，所以这里保持受光。
    mat.ambientColor = color3(0, 0, 0);
    frame.material = mat;
    report.frame = true;
  }

  return report;
}

/**
 * 给台面与木框补一盏极弱的兜底光（过渡用）。
 *
 * ## 为什么木框也需要它
 *
 * 原版把 `GameLight` 限定成**只照台呢**，而木框材质是
 * `disableLighting = true` + **HDR 环境贴图反射**（`frame-ref`）来呈现的。
 *
 * 过渡版没有环境贴图，木框一旦没人照就是**纯黑**的
 * （开发期拍出过「绿色台面 + 全黑围栏」）。所以这里把木框也纳入这盏弱光，
 * 等 M1-2d 接上 HDR 环境反射后就可以把它摘掉。
 *
 * 强度刻意很低，不改变「原版数值决定的主调」。
 */
export function addTableAmbientFill(
  scene: BabylonNS.Scene,
): BabylonNS.HemisphericLight | null {
  const targets: BabylonNS.AbstractMesh[] = [];
  const tableInner = scene.getNodeByName('TableInner') as BabylonNS.AbstractMesh | null;
  const frame = scene.getNodeByName('Frame') as BabylonNS.AbstractMesh | null;
  if (tableInner) targets.push(tableInner);
  if (frame) targets.push(frame);
  if (targets.length === 0) return null;

  const fill = new BABYLON.HemisphericLight('pcol-table-fill', vec3(0, 1, 0), scene);
  fill.intensity = 0.4;
  fill.diffuse = color3(0.9, 0.9, 0.85);
  fill.groundColor = color3(0.08, 0.09, 0.08);
  fill.specular = color3(0.05, 0.05, 0.05);
  fill.includedOnlyMeshes = targets;
  return fill;
}
