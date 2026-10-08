/**
 * 场景「美化」pass —— 把 Blender 导出的原始场景调成原版运行时看到的样子。
 *
 * 来源：`1.chunk.js` 的 `beautify(scene)`（偏移 ≈7070，2026-10 逐行核对）
 *
 * ```js
 * beautify(t) {
 *   // 1. 所有材质关掉运行时光照——光照已经烘焙进 *-com.jpg 了
 *   for (let e of t.materials) e.disableLighting = !0;
 *
 *   // 2. 地面改用平铺 lightmap（uScale = 30）
 *   let n = t.getNodeByName("Ground").material, r = new Texture(manifest["ground-tiled"], t);
 *   r.uScale = r.vScale = 30, n.lightmapTexture = r, n.useLightmapAsShadowmap = !0;
 *
 *   // 3. 袋口：法线翻转 + 高光贴图 + 近黑色漫反射
 *   let a = t.getNodeByName("PocketLight"), o = t.getNodeByName("Pocket");
 *   a.includedOnlyMeshes = [o];
 *   let l = o.material;
 *   l.invertNormalMapX = !0, l.invertNormalMapY = !0,
 *   l.specularTexture = new Texture(manifest["pocket-glossy"], t),
 *   l.diffuseColor = new Color3(.002, .002, .002).toGammaSpace();
 * }
 * ```
 *
 * ## 🔴 为什么这一步在 M1-2 必须做（不只是「好看」）
 *
 * 原始场景材质同时有 **`emissive = [1,1,1]` + 烘焙过的 `*-com.jpg` 漫反射**，
 * 而场景里还有一盏 `GameLight`（intensity = 20 的宽角聚光灯）。
 * 两者叠加就是**双重曝光**：实测台面直接白到看不见球。
 *
 * 关掉 `disableLighting` 之后，场景完全由**烘焙贴图自发光**呈现——
 * 这才是原版的样子（docs/05 §2.1）。
 *
 * ## 副作用（有意为之）
 *
 * 关掉场景材质的光照后，`GameLight` 就只照亮**运行时创建的东西**
 * （球与球杆），这正好符合原版的分工：
 * 场景 = 烘焙静态光，动态物体 = 运行时 IBL。
 */
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, type BabylonNS } from '../engine/babylon.js';

export interface BeautifyReport {
  /** 被关掉运行时光照的材质数 */
  materialsDisabled: number;
  /** 地面是否成功挂上平铺 lightmap */
  groundLightmap: boolean;
  /** 袋口是否成功改造 */
  pocketTuned: boolean;
  /** 袋口灯是否被限定到袋口网格 */
  pocketLightScoped: boolean;
}

/**
 * 对场景执行美化 pass。
 *
 * ⚠️ 必须在**创建球与球杆之前**调用：它会把场景里已有的材质全部
 *    `disableLighting = true`，而这些新物体要用自己的受光材质。
 */
export function beautifyScene(scene: BabylonNS.Scene): BeautifyReport {
  const report: BeautifyReport = {
    materialsDisabled: 0,
    groundLightmap: false,
    pocketTuned: false,
    pocketLightScoped: false,
  };

  // ---- 1. 场景材质全部关闭运行时光照（光照已烘焙进贴图）----
  //
  // ⚠️ 只处理**带漫反射贴图**的材质。
  //
  // 原版能无脑全关，是因为它随后会把台面/木框换成 Pcol 材质；
  // 而本工程在 M1-2b 之前，`TableInner`/`Frame` 还是**没有材质**的状态
  // （用的是 Babylon 自动创建的 defaultMaterial），`TableBot` 用的是空占位材质。
  // 对它们关掉光照 = 漫反射项归零 → **整张桌子变全黑**
  // （开发期真的拍出过一张纯黑的桌子）。判据就是「有没有烘焙贴图可显示」。
  for (const mat of scene.materials) {
    const m = mat as BabylonNS.StandardMaterial;
    if (typeof m.disableLighting !== 'boolean') continue;
    if (!m.diffuseTexture) continue;
    m.disableLighting = true;
    report.materialsDisabled++;
  }

  // ---- 2. 地面：平铺 lightmap ----
  const ground = scene.getNodeByName('Ground') as BabylonNS.AbstractMesh | null;
  const groundMat = ground?.material as BabylonNS.StandardMaterial | null;
  if (groundMat) {
    const lightmap = new BABYLON.Texture(textureUrl('ground-tiled'), scene);
    // uScale = 30 见 docs/05 §3.2：只铺 1 次会在台面上留一条明显的光照接缝
    lightmap.uScale = 30;
    lightmap.vScale = 30;
    groundMat.lightmapTexture = lightmap;
    groundMat.useLightmapAsShadowmap = true;
    report.groundLightmap = true;
  }

  // ---- 3. 袋口 ----
  const pocket = scene.getNodeByName('Pocket') as BabylonNS.AbstractMesh | null;
  const pocketMat = pocket?.material as BabylonNS.StandardMaterial | null;
  if (pocketMat) {
    pocketMat.invertNormalMapX = true;
    pocketMat.invertNormalMapY = true;
    pocketMat.specularTexture = new BABYLON.Texture(textureUrl('pocket-glossy'), scene);
    // 原版写的是 `new Color3(.002,.002,.002).toGammaSpace()`
    const c = color3(0.002, 0.002, 0.002);
    pocketMat.diffuseColor = c.toGammaSpace();
    report.pocketTuned = true;
  }

  // ---- 4. 袋口灯只照袋口 ----
  const pocketLight = scene.getNodeByName('PocketLight') as BabylonNS.Light | null;
  if (pocketLight && pocket) {
    pocketLight.includedOnlyMeshes = [pocket];
    report.pocketLightScoped = true;
  }

  return report;
}

/**
 * 给**运行时创建的动态物体**（球、球杆）加一盏补光。
 *
 * ## 🔴 现状：M1-2d 之后**没有调用点了**
 *
 * 球与球杆在 M1-2d 已改用原版的 `PcolDyIBLMaterial`（IBL 探针光照），
 * 那个材质**不吃任何场景光源**，所以这盏补光对它们已经完全没有作用——
 * `view/gview.ts` 里对它的调用已删除。函数本体保留，用于：
 *
 * - WebGL1 / 探针贴图加载失败时的**降级观察**（临时挂上能让画面至少可看）；
 * - 对照实验：把球/杆换回 `StandardMaterial` 时仍然需要它（见 `balls.ts`
 *   的 `createFallbackBallMaterial`）。
 *
 * ## 它当时解决什么问题
 *
 * 场景里唯一照亮动态物体的是 `GameLight`（正上方的宽角聚光灯）。
 * 只靠它，球被照到的一面很亮、背面**纯黑**——实测每个球都像被切成两半。
 * 真实情况里球是被整个房间的环境光包围的。
 *
 * 原版用 **IBL**（`ball-ref-g8.rad` + `ball-ao-new`）解决这件事，
 * 在那之前用一盏**限制在动态物体上的半球光**做等效替代——半球光的
 * 「天空色 + 地面色」正好近似一个均匀环境。
 *
 * ⚠️ 必须用 `includedOnlyMeshes` 把范围限死：否则它会连场景一起照亮，
 *    把上一步刚调好的烘焙外观冲掉。
 */
export function addDynamicFillLight(
  scene: BabylonNS.Scene,
  meshes: BabylonNS.AbstractMesh[],
): BabylonNS.HemisphericLight | null {
  const targets = meshes.filter((m) => m !== null && m !== undefined);
  if (targets.length === 0) return null;

  const fill = new BABYLON.HemisphericLight('pcol-fill', new BABYLON.Vector3(0, 1, 0), scene);
  fill.intensity = 0.45;
  // 略偏暖的「天空」+ 深色的「地面」，模拟台呢与木框的反射
  fill.diffuse = color3(1.0, 0.97, 0.92);
  fill.groundColor = color3(0.22, 0.24, 0.2);
  fill.specular = color3(0.15, 0.15, 0.15);
  fill.includedOnlyMeshes = targets;
  return fill;
}
