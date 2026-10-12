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
 * 是否给台呢挂 `carpet-overlay` 贴图（原版做法）。
 *
 * ## 2026-11 重新取证后的结论：**可以开，而且它只影响那几条标记**
 *
 * 旧注释说「挂上会让台呢变纯绿 + 过曝」——**那个结论是错的**：
 * 它是在 `PcolCarpetMaterial` 整条路径一起打开时观察到的，
 * 而绿/过曝来自那条路径本身（`PCOL_TABLE_LIGHT_INTENSITY = 60`），与这张贴图无关。
 *
 * 现在的取证方式换成了 **A/B 差分掩膜**（`scene.render()` 之后在同一个 JS 任务内
 * 用 `gl.readPixels` 读回，避免与 60fps 渲染循环抢帧）：
 *
 * | 量 | 实测 |
 * |---|---|
 * | 开/关 overlay 的逐像素差 | **4464 个像素**（占全屏 0.48%） |
 * | 差分位置 | **只有**开球线（一整条水平线）+ 6 个球位点 + 几个小方块 |
 * | 台呢其余部分 | **一个像素都没变** |
 *
 * ⇒ 这张贴图**除标记以外 alpha 全为 0**，按 `mix(albedo, white, a×level)` 语义
 * 它本来就只会画出那几条标记。✅ 开它是安全的。
 *
 * ## ⚠️ 但它画出来的标记**极淡**，而且原版**自己也没画**
 *
 * 贴图里开球线那一行是 **alpha 13/255 ≈ 5%**、RGB 纯白 ⇒
 * 混合系数 `k = 13/255 × level`。而**原版线上**读到的 `level = 1`：
 *
 * ```
 * 原版 TableInnerMat.diffuseOverlayTexture.level = 1     （2026-11 实测）
 * 原版 TableInnerMat.diffuseOverlayTexture.uScale = 1 / vScale = 1
 * ```
 *
 * ⇒ 原版线上开球线的混合系数只有 **≈ 0.051**，几乎不可见。
 * 更要紧的是：**原版那段 `#ifdef DIFFUSEOVERLAY` 根本没有被编译进去**
 * （线上实测 `subMesh.effect.defines` 里 **没有** `DIFFUSEOVERLAY`）——
 * 也就是说**原版游戏里台呢上其实看不到开球线/D/球位点**。
 *
 * 结论与处置见 `docs/10` §27：本工程**有意偏离**，保留几何标记（主人 2026-11 的决定），
 * 但把原版做法也实现成可开关的一条路，供对照与将来切换。
 */
export const OVERLAY_TEXTURE_ENABLED = false;

/**
 * `carpet-overlay` 的 `level`（着色器里 `overlayMixFactor = overlayTexture.a × level`）。
 *
 * 原版线上实测 = **1**。本工程与之逐字一致。
 *
 * ⚠️ 贴图里开球线的 alpha 只有 13/255 ⇒ 即使 level=1，混合系数也只有 0.051；
 *    想让线更明显就得加大这个值（`mix` 会把它夹在 [0,1]，
 *    所以 level≈4.3 时开球线到达它自己的上限）。
 */
export const OVERLAY_TEXTURE_LEVEL = 1;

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
   * 台呢是否使用原版的 `PcolCarpetMaterial`（自研着色器）。
   *
   * ⚠️ **注意默认值的实际含义**：`gview.ts` 传的是
   * `location.search 里没有 carpet=interim` ⇒ **默认就是 true（走 PCOL）**；
   * 这个字段本身不传时按 `undefined` 处理，而下面 `applyTableMaterials()` 的
   * 判断是 `=== false` 才切过渡材质，所以 `undefined` 等价于 **true**。
   *
   * ## 2026-11 更新：早期注释里那些 artifact 已经不成立
   *
   * `tools/_pcolint.py` 实测这条路径**对 `GameLight.intensity` 有响应**：
   *
   * | intensity | 台面采样（世界 (0.6,0) 附近）RGB |
   * |---|---|
   * | 60 | (41, 125, 54) |
   * | 20 | (18, 53, 23) |
   * | 8 | (11, 28, 13) |
   *
   * ⇒ 当年「调 intensity 画面几乎不变」的结论是在**过渡材质**上做的消融，
   * 不能推广到这条路径。绿/过曝来自当时**同时**打开的那条路径 + 错误的
   * `carpet-overlay` 结论（overlay 本身只改那几条标记，见 `OVERLAY_TEXTURE_ENABLED`）。
   *
   * ⚠️ **已知偏离（本轮没修）**：同机位下 PCOL 的台呢比过渡材质**亮一档**
   * （台心 22 vs 15、绿通道 59 vs 40），因为它末尾有 ACES 色调映射。
   * 要一致需要重新标定 `PCOL_TABLE_LIGHT_INTENSITY`。
   */
  usePcolCarpetMaterial?: boolean;
  /** 调试：跳过的台呢贴图通道（消融用） */
  skipTextures?: readonly string[];
  /**
   * 调试：强制挂上 `carpet-overlay`（覆盖 `OVERLAY_TEXTURE_ENABLED`）。
   *
   * 用途是把「原版做法」这条路留着可对照：`?overlay=1`。
   * ⚠️ 它只会画出**极淡**的开球线（混合系数 ≈0.051），详见 `OVERLAY_TEXTURE_ENABLED` 的注释。
   */
  forceOverlayTexture?: boolean;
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
        : createPcolCarpetMaterial(scene, options.skipTextures ?? [], options.forceOverlayTexture === true);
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
  /** 调试：强制挂 overlay（覆盖 `OVERLAY_TEXTURE_ENABLED`），见该常量的注释 */
  forceOverlay = false,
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
  overlay.level = OVERLAY_TEXTURE_LEVEL;   // 原版线上实测 = 1（见常量注释）

  // lightmap：R/G/B 三分量各管一件事（加法 / 乘法 / 反射抑制）
  const lightmap = new BABYLON.Texture(textureUrl('carpet-light'), scene);

  const mat = new PcolCarpetMaterial('TableInnerMat', scene);
  mat.diffuseColor = color3(...CARPET_DIFFUSE_LINEAR);
  mat.reflectivityColor = color3(...CARPET_REFLECTIVITY_LINEAR);
  // 消融开关：?skip=overlay,lightmap 可以逐个关掉通道定位问题
  if (!skip.includes('chaotic')) mat.chaoticTexture = chaotic;
  if (!skip.includes('diffuseBase')) mat.diffuseBaseTexture = diffuseBase;
  // ✅ 2026-11 重新取证：**开它是安全的**，A/B 差分掩膜证明它只改那几条标记
  //    （4464 px，占全屏 0.48%；台呢其余部分逐像素不变）。
  //    旧的「变纯绿」结论是整条 PCOL 路径一起打开时的误判，见常量注释与 docs/10 §27。
  //
  //    ⚠️ 但它画出来的开球线 alpha 只有 13/255、混合系数 ≈0.051（原版 level=1），
  //       而且**原版线上根本没编译 DIFFUSEOVERLAY** ⇒ 原版游戏里看不到这些标记。
  //       所以本工程默认仍关闭，把它们交给几何标记（有意偏离），
  //       用 `?overlay=1` 可以打开这条「原版做法」对照。
  if (!skip.includes('overlay') && (OVERLAY_TEXTURE_ENABLED || forceOverlay)) {
    mat.diffuseOverlayTexture = overlay;
  }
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
