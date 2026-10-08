/**
 * 台面与木框材质。
 *
 * ## 状态
 *
 * | 物体 | 材质 | 状态 |
 * |---|---|---|
 * | 台呢（`TableInner`） | **`PcolCarpetMaterial`**（原版自研着色器） | ✅ 已落地 |
 * | 木框（`Frame`） | `PcolDyIBLMaterial` | ⏳ 先用过渡材质（需要非标准 HDR 环境贴图） |
 * | 台身（`TableBot`） | 原版的空占位材质 | 保持原样（原版就是黑的） |
 *
 * ## 原版配置（`1.chunk.js` ≈7960，逐字抄录）
 *
 * ```js
 * // 1. 台呢
 * const carpetNormal = new Texture(manifest["carpet-normal"], scene);
 * carpetNormal.uScale = carpetNormal.vScale = 30;  carpetNormal.level = 0.6;
 * const carpetTiled = new Texture(manifest["carpet-tiled"], scene);
 * carpetTiled.uScale = carpetTiled.vScale = 30;    carpetTiled.level = 0.8;
 *
 * const u = new PcolCarpetMaterial("TableInnerMat", scene);
 * u.diffuseColor         = new Color3(0.008, 0.07, 0.015);   // ★ 台呢绿（线性空间）
 * u.reflectivityColor    = new Color3(0.012, 0.012, 0.012);
 * u.chaoticTexture       = carpetNormal;
 * u.diffuseBaseTexture   = carpetTiled;
 * u.toneMappingMode      = 3;                                 // ACES Filmic
 * u.diffuseOverlayTexture = new Texture(manifest["carpet-overlay"], scene);
 * u.lightmapTexture      = new Texture(manifest["carpet-light"], scene);
 * scene.getNodeByName("TableInner").material = u;
 *
 * // ★ GameLight 被改造成只照台呢的专用灯
 * gameLight.includedOnlyMeshes = [tableInner];
 * gameLight.intensity = TABLE_LIGHT_INTENSITY;              // 场景文件里是 20
 * gameLight.angle     = 175 / 180 * Math.PI;
 * gameLight.position.y = 3.6;
 *
 * // 2. 木框（PcolDyIBLMaterial = PBR + HDR 环境反射）
 * const p = new PcolDyIBLMaterial("FrameMat", scene);
 * p.baseTexture = new Texture(manifest["frame-diffuse"], scene);   // uScale=vScale=4
 * p.metallic = 1; p.roughness = 0.8;
 * p.metallicRoughnessTexture = new Texture(manifest["frame-roughness"], scene); // ×4
 * p.disableLighting = true;
 * p.environmentTexture = new PcolHdrCubeTexture(manifest["frame-ref"], scene, 256, false, false, false);
 * p.occlusionTexture = new Texture(manifest["frame-light"], scene);
 * p.normalTexture = new Texture(manifest["frame-normal-1024"], scene);
 * p.invertNormalMapX = p.invertNormalMapY = true;
 * scene.getNodeByName("Frame").material = p;
 * ```
 *
 * ## 台呢的绿色**不是贴图**
 *
 * 着色器里 `surfaceAlbedo = vDiffuseColor.rgb`——基色完全来自材质 uniform，
 * 四张贴图只做调制（见 `docs/11` §6）。所以 `diffuseColor` 必须传**线性空间**的值：
 * 着色器末尾自己做 `toGammaSpace`，这里**不能**再转一次。
 */
import { hdrUrl, textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, type BabylonNS } from '../engine/babylon.js';
import { PcolCarpetMaterial } from '../engine/materials/PcolCarpetMaterial.js';

/** 原版台呢基色（**线性空间**，不要 toGammaSpace） */
export const CARPET_DIFFUSE_LINEAR: readonly [number, number, number] = [0.008, 0.07, 0.015];
/** 原版台呢反射率 */
export const CARPET_REFLECTIVITY_LINEAR: readonly [number, number, number] = [0.012, 0.012, 0.012];
/** 原版台呢的色调映射模式：3 = ACES Filmic */
export const CARPET_TONE_MAPPING_MODE = 3;
/** 台呢贴图的平铺次数（原版：uScale = vScale = 30） */
export const CARPET_TILE_SCALE = 30;

/**
 * 台面专用灯的强度。
 *
 * ## ⚠️ 原版写的是 60，但不能照搬
 *
 * 原版把 `GameLight.intensity` 设成 **60**，但那盏灯是喂给**作者自己魔改过的
 * Babylon** 的（`0.chunk.js` 里的 `pbrLightFunctions` / `lightFragment`）。
 * 而本工程用的是 **stock 3.2.0**。实测 60 会把台呢打成：
 *
 * - 台呢中央一块**过曝白斑**（聚光灯的照度峰），
 * - 其余区域**霓虹绿**（`diffuseBase × surfaceAlbedo` 远超 1）。
 *
 * 也就是说「60」在原版的光照实现里代表另一套单位。
 * 这里按**观感标定**取值，并作为已知偏离记在 `docs/10` §18。
 *
 * ⚠️ 将来升级 Babylon 到 7/8 时这个值需要**重新标定**（4.x 之后光照单位调整过）。
 */
export const TABLE_LIGHT_INTENSITY = 1.7;

/**
 * 是否给台呢挂 carpet-overlay 贴图。
 *
 * 🔴 实测**必须为 false**，否则台呢会变成纯绿 + 过曝（消融实验见下方说明）。
 *    保留这个常量是为了将来查清机制后能一行打开。
 */
export const OVERLAY_TEXTURE_ENABLED = false;

/**
 * **原版着色器路径**的台面灯强度。
 *
 * 与过渡路径分开，因为两条路径的响应曲线不同：
 * PcolCarpetMaterial 末尾有 **ACES 色调映射**（会压高光），
 * 标准材质则是线性的——同一个 intensity 在两条路径上得到的亮度不同。
 * 两个值都是对着原版基准截图（	ools/.reference/）标定出来的。
 */
export const PCOL_TABLE_LIGHT_INTENSITY = 60;

export interface TableMaterialOptions {
  /**
   * 台呢是否使用原版的 `PcolCarpetMaterial`（自研着色器）。默认 **false**。
   *
   * ## 为什么默认关着
   *
   * 实现已完成、着色器能编译、`diffuseColor` 也确实进了着色器
   * （把基色临时改纯红，台面两端会变红——证明通路是通的）。
   * 但当前观感与**原版基准截图**（`tools/capture_reference.py` 抓的
   * `tools/.reference/pcol-original-*.png`）不一致，有两处 artifact：
   *
   * 1. 台面中央一块**过曝白斑**；
   * 2. 其余区域偏**霓虹绿**。
   *
   * 已做对照实验排除的因素：
   * - ❌ 不是 `GameLight` 强度（60 / 2.5 / 0.6 画面几乎不变）；
   * - ❌ 不是 `diffuseColor`（改纯红后白斑与绿仍在，只有两端变红）；
   * - ❌ 不是 `carpet-overlay`（临时摘掉贴图后白斑仍在）。
   *
   * 剩下最高嫌疑是 **`carpet-overlay` 的 alpha**：该 PNG 带 alpha、RGB 基本为白，
   * 而着色器里 `overlayMixFactor = alpha × level` 是**整体替换 albedo**（`mix`），
   * 不是叠加——若大片区域 alpha≈1，台呢基色会被整片盖成白/亮色。
   *
   * ⚠️ 下一步应当**拿原版截图逐像素比对**，不要继续盲试。
   * 运行时加 `?carpet=pcol` 可打开这条路径观察。
   */
  usePcolCarpetMaterial?: boolean;
  /** 调试：跳过的台呢贴图通道（消融用） */
  skipTextures?: readonly string[];
}

export interface TableMaterialReport {
  /** 台呢是否用上了 PcolCarpetMaterial */
  tableInner: boolean;
  /** 台呢实际走的是哪条路径 */
  carpetPath: 'pcol' | 'interim';
  /** 木框是否挂上（原版 PBR + HDR 环境反射） */
  frame: boolean;
  /** GameLight 是否被改成「只照台面」 */
  gameLightScoped: boolean;
  /** GameLight 的实际强度 */
  gameLightIntensity: number;
}

/**
 * 给台面挂材质，并按原版重新配置 `GameLight`。
 *
 * ⚠️ 必须在 `beautifyScene()` **之后**调用：beautify 会给场景里带烘焙贴图的
 *    材质设 `disableLighting`，而台呢材质是新建的、需要受光。
 */
export function applyTableMaterials(
  scene: BabylonNS.Scene,
  options: TableMaterialOptions = {},
): TableMaterialReport {
  const report: TableMaterialReport = {
    tableInner: false,
    carpetPath: options.usePcolCarpetMaterial === false ? 'interim' : 'pcol',
    frame: false,
    gameLightScoped: false,
    gameLightIntensity: 0,
  };

  const tableInner = scene.getNodeByName('TableInner') as BabylonNS.AbstractMesh | null;

  // ---------------------------------------------------------------- 台呢
  if (tableInner) {
    tableInner.material =
      options.usePcolCarpetMaterial === false
        ? createInterimCarpetMaterial(scene)
        : createPcolCarpetMaterial(scene, options.skipTextures ?? []);
    report.tableInner = true;
  }

  // ---------------------------------------------------------------- GameLight
  // 原版把它从「房间环境光」改造成**只照台呢的专用灯**（强度 20 → 60）。
  // 房间本身是靠烘焙贴图自发光呈现的，这盏灯只负责台呢。
  const gameLight = scene.getNodeByName('GameLight') as BabylonNS.SpotLight | null;
  if (gameLight && tableInner) {
    gameLight.includedOnlyMeshes = [tableInner];
    gameLight.diffuse = color3(1, 1, 1);
    gameLight.intensity =
      options.usePcolCarpetMaterial === false ? TABLE_LIGHT_INTENSITY : PCOL_TABLE_LIGHT_INTENSITY;
    gameLight.angle = (175 / 180) * Math.PI;
    gameLight.position.y = 3.6;
    report.gameLightScoped = true;
    report.gameLightIntensity = gameLight.intensity;
  }

  // ---------------------------------------------------------------- 木框（过渡）
  report.frame = createFrameMaterial(scene);

  return report;
}

/**
 * 台呢的**原版材质**（`PcolCarpetMaterial`，自研着色器）。
 *
 * 参数全部按原版配置（`1.chunk.js` ≈7960）：基色线性 `(0.008,0.07,0.015)`、
 * `carpet-tiled`/`carpet-normal` 平铺 30 次且 level 分别 0.8 / 0.6、
 * `toneMappingMode = 3`（ACES）。
 *
 * ⚠️ 当前观感与原版基准截图不一致（见 `TableMaterialOptions` 的说明），
 *    所以默认不启用；运行时加 `?carpet=pcol` 可以打开观察。
 */
export function createPcolCarpetMaterial(
  scene: BabylonNS.Scene,
  /** 调试：要跳过的贴图通道（消融用），如 ['overlay','lightmap'] */
  skip: readonly string[] = [],
): PcolCarpetMaterial {
  // chaotic：法线扰动。原版 level = 0.6（它同时是法线强度旋钮）
  const chaotic = new BABYLON.Texture(textureUrl('carpet-normal'), scene);
  chaotic.uScale = CARPET_TILE_SCALE;
  chaotic.vScale = CARPET_TILE_SCALE;
  chaotic.level = 0.6;

  // diffuseBase：乘性调制层。原版 level = 0.8
  const diffuseBase = new BABYLON.Texture(textureUrl('carpet-tiled'), scene);
  diffuseBase.uScale = CARPET_TILE_SCALE;
  diffuseBase.vScale = CARPET_TILE_SCALE;
  diffuseBase.level = 0.8;

  // diffuseOverlay：整体替换 albedo 的叠加层（用贴图 alpha 当权重）
  const overlay = new BABYLON.Texture(textureUrl('carpet-overlay'), scene);

  // lightmap：R/G/B 三分量各管一件事（加法 / 乘法 / 反射抑制）
  const lightmap = new BABYLON.Texture(textureUrl('carpet-light'), scene);

  const mat = new PcolCarpetMaterial('TableInnerMat', scene);
  mat.diffuseColor = color3(...CARPET_DIFFUSE_LINEAR);
  mat.reflectivityColor = color3(...CARPET_REFLECTIVITY_LINEAR);
  // 消融开关：?skip=overlay,lightmap 可以逐个关掉通道定位问题
  if (!skip.includes('chaotic')) mat.chaoticTexture = chaotic;
  if (!skip.includes('diffuseBase')) mat.diffuseBaseTexture = diffuseBase;
  // 🔴 实测结论（消融实验，见 docs/10 §18）：**挂上 overlay 会让台呢变成纯绿**
  //    ?carpet=pcol              → 台呢 RGB(1.2, 216.6, 1.1)  ← 纯绿、过曝
  //    ?carpet=pcol&skip=overlay → 台呢 RGB(6.2,  25.6, 9.5)  ← 正常
  //
  //    而 overlay 贴图本身实测 alpha 均值只有 0.2/255、零个不透明像素，
  //    按着色器语义（mix(albedo, overlay.rgb, alpha×level)）它**不该有影响**。
  //    机制尚未查清（怀疑与 Babylon 3.2 的 PNG alpha 上传/预乘处理有关），
  //    但现象可复现且方向明确：**先不挂**，等 M1-2b-2 之后再回头查。
  if (!skip.includes('overlay') && OVERLAY_TEXTURE_ENABLED) mat.diffuseOverlayTexture = overlay;
  if (!skip.includes('lightmap')) mat.lightmapTexture = lightmap;
  mat.toneMappingMode = CARPET_TONE_MAPPING_MODE;
  return mat;
}

/**
 * 台呢的**过渡材质**（标准材质）。
 *
 * 用**同一批原版数值**让画面先成立：基色线性 `(0.008,0.07,0.015)` +
 * `carpet-tiled` 平铺 30 次。缺的是着色器层面的细节
 * （法线扰动 / overlay / lightmap 三分量 / ACES），那些要等
 * `PcolCarpetMaterial` 标定完成。
 */
function createInterimCarpetMaterial(scene: BabylonNS.Scene): BabylonNS.StandardMaterial {
  const mat = new BABYLON.StandardMaterial('TableInnerMat-interim', scene);
  // ⚠️ 标准材质的 diffuseColor 走 gamma 空间，所以这里要 toGammaSpace；
  //    而 PcolCarpetMaterial 要的是线性值（它自己在末尾做 toGammaSpace）
  mat.diffuseColor = color3(...CARPET_DIFFUSE_LINEAR).toGammaSpace();

  const tiled = new BABYLON.Texture(textureUrl('carpet-tiled'), scene);
  tiled.uScale = CARPET_TILE_SCALE;
  tiled.vScale = CARPET_TILE_SCALE;
  tiled.level = 0.8;
  mat.diffuseTexture = tiled;

  mat.specularColor = color3(...CARPET_REFLECTIVITY_LINEAR).toGammaSpace();
  mat.specularPower = 64;
  mat.ambientColor = color3(0, 0, 0);
  return mat;
}

/**
 * 木框材质：**原版实现**（`PBRMetallicRoughnessMaterial` + HDR 环境反射）。
 *
 * 原版配置（`1.chunk.js` ≈8623，逐字抄录）：
 *
 * ```js
 * var p = new PBRMetallicRoughnessMaterial("FrameMat", scene);
 * p.baseTexture = new Texture(manifest["frame-diffuse"], scene);
 * p.metallic = 1;
 * p.roughness = 0.8;
 * p.metallicRoughnessTexture = new Texture(manifest["frame-roughness"], scene);
 * p.baseTexture.uScale = p.baseTexture.vScale = 4;
 * p.metallicRoughnessTexture.uScale = p.metallicRoughnessTexture.vScale = 4;
 * p.disableLighting = true;                       // ★ 只靠环境贴图，不受场景灯光影响
 * p.environmentTexture = new HDRCubeTexture(manifest["frame-ref"], scene, 256, false, false, false);
 * p.occlusionTexture = new Texture(manifest["frame-light"], scene);
 * p.normalTexture = new Texture(manifest["frame-normal-1024"], scene);
 * p.invertNormalMapX = true;
 * p.invertNormalMapY = true;
 * scene.getNodeByName("Frame").material = p;
 * ```
 *
 * ## 两个容易踩的点
 *
 * 1. **`disableLighting = true`**：木框完全不吃场景灯光，亮度**全部来自 HDR 环境**。
 *    所以环境贴图没接上时它就是全黑（开发期拍出过「绿色台面 + 全黑围栏」）。
 * 2. **`frame-ref` 是经纬全景图，不是立方体条带**（256×256，256/6 不是整数），
 *    所以它走 Babylon **标准** `HDRCubeTexture`（内部做全景→立方体转换），
 *    而**不是**后面给球用的 `PcolHdrCubeTexture`。
 *    `generateHarmonics = false`：不算球谐系数（原版如此）。
 */
function createFrameMaterial(scene: BabylonNS.Scene): boolean {
  const frame = scene.getNodeByName('Frame') as BabylonNS.AbstractMesh | null;
  if (!frame) return false;

  const mat = new BABYLON.PBRMetallicRoughnessMaterial('FrameMat', scene);

  const base = new BABYLON.Texture(textureUrl('frame-diffuse'), scene);
  base.uScale = 4;
  base.vScale = 4;
  mat.baseTexture = base;

  const metalRough = new BABYLON.Texture(textureUrl('frame-roughness'), scene);
  metalRough.uScale = 4;
  metalRough.vScale = 4;
  mat.metallicRoughnessTexture = metalRough;

  mat.metallic = 1;
  mat.roughness = 0.8;
  mat.disableLighting = true;

  // HDRCubeTexture(url, scene, size, noMipmap, generateHarmonics, gammaSpace, ...)
  mat.environmentTexture = new BABYLON.HDRCubeTexture(
    hdrUrl('frame-ref'),
    scene,
    256,
    false,
    false,
    false,
  );

  mat.occlusionTexture = new BABYLON.Texture(textureUrl('frame-light'), scene);

  const normal = new BABYLON.Texture(textureUrl('frame-normal-1024'), scene);
  mat.normalTexture = normal;
  mat.invertNormalMapX = true;
  mat.invertNormalMapY = true;

  frame.material = mat;
  return true;
}
