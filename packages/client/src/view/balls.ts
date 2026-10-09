/**
 * 22 个球的网格与材质。
 *
 * 来源：`1.chunk.js` 偏移 ≈41560 / ≈7070（2026-10 核对）
 *
 * ## 原版是怎么建球的
 *
 * ```js
 * const diameter = 2 * this._syncList.ballRadius;      // 0.0525
 * mesh = BABYLON.MeshBuilder.CreateSphere(name, { segments: SEGMENTS[lod], diameter }, scene);
 * mesh.radius = ballRadius;
 * mesh.rotationQuaternion ||= new BABYLON.Quaternion(0, 0, 0, 1);
 * // 每个球还挂一个 2.6 × 半径 的假接触阴影平面
 * ```
 *
 * 注意 **球是程序化生成的**，场景文件里没有任何球模型（docs/01 §4）。
 *
 * ## 球色表（`ballColors`，原版线性空间数值，逐字抄录）
 *
 * | 球号 | 线性 RGB | 换算到显示空间后 |
 * |---|---|---|
 * | 0 母球 | `[0.8, 0.6, 0.4]` | 米白（不是纯白——原版母球偏暖） |
 * | 1 红 | `[0.2, 0, 0.001]` | 红 |
 * | 2 黄 | `[0.5, 0.2, 0]` | 琥珀黄 |
 * | 3 绿 | `[0, 0.058546, 0.015527]` | 深绿 |
 * | 4 咖啡 | `[0.1, 0.017188, 0]` | 棕 |
 * | 5 蓝 | `[0.005218, 0.048421, 0.23805]` | 蓝 |
 * | 6 粉 | `[0.535055, 0.077231, 0.102762]` | 粉 |
 * | 7 黑 | `[0, 0, 0]` | 黑 |
 *
 * 🔴 这些是**线性空间的反射率**，直接喂给 `PcolDyIBLMaterial.diffuseColor`
 *    （着色器末尾自己 `toGammaSpace`）。**不要再转一次 sRGB**。
 *
 * ## 材质：原版 `PcolDyIBLMaterial`（2026-10 接线）
 *
 * 原版 `createBallMaterial(t, e, i, s)`（`1.chunk.js` ≈9175，逐字抄录）：
 *
 * ```js
 * let n = new PcolDyIBLMaterial("ballMat" + t, e, s);
 * n.reflectivityColor = new Color3(.04, .04, .04);
 * n.roughness = .1;
 * n.aoTexture = i.ballAO;                  // 共享贴图，只建一张
 * n.toneMappingMode = 2;
 * n.setLodFallOff(1.5, 3, 5, 2);
 * n.diffuseColor = new Color3(r[0], r[1], r[2]);   // ballColors[t]
 * n.freeze();
 * ```
 *
 * ⚠️ **材质按「球号」共用**（8 份），不是每颗球一份——原版 `_getBallMaterial(t)`
 *    就是按球号缓存的（`this._ballMaterials[t]`），名字也确实是 `ballMat<球号>`。
 *    15 颗红球共用同一份 `ballMat1`。
 *
 * ⚠️ 需要 **WebGL2**：球体材质同时用到 `iradSampler0..7`（8）+ `radSampler` + `aoSampler`
 *    + `environmentBrdfSampler` = **11 个采样器**（见 `PcolDyIBLMaterial` 文件头）。
 *
 * 降级路径：不给 `lightProbeManager` 时退回旧的纯色 `StandardMaterial`
 * （只用于排查「IBL 贴图没就绪 → 球整个不画」这类问题，正常启动不走）。
 */
import { BALL_SET, getParams, parseBallSet, PLAY_AREA } from '@pcol/sim-core';
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import {
  PcolDyIBLMaterial,
  PcolHdrCubeTexture,
  type PcolLightProbeManager,
} from '../engine/index.js';

/** 球色表：原版 `ballColors`（**线性空间**），逐字抄录 */
export const BALL_COLORS_LINEAR: Readonly<Record<number, readonly [number, number, number]>> = {
  0: [0.8, 0.6, 0.4],
  1: [0.2, 0, 0.001],
  2: [0.5, 0.2, 0],
  3: [0, 0.058546, 0.015527],
  4: [0.1, 0.017188, 0],
  5: [0.005218, 0.048421, 0.23805],
  6: [0.535055, 0.077231, 0.102762],
  7: [0, 0, 0],
};

/** 球号 → 中文名（调试与 HUD 用） */
export const BALL_NAMES: Readonly<Record<number, string>> = {
  0: '母球',
  1: '红',
  2: '黄',
  3: '绿',
  4: '咖啡',
  5: '蓝',
  6: '粉',
  7: '黑',
};

/**
 * 球体球面分段数。
 *
 * ⚠️ 原版按 LOD 取一个分段数表（`SEGMENTS[lod]`）；那张表在压缩代码里
 *    没有可靠地定位到，这里取一个固定值。球半径只有 2.6 cm，
 *    16 段在台面距离下已经看不出棱角；将来接 FPC 贴近观察时再按需要调高。
 */
const BALL_SEGMENTS = 16;

/** 线性 RGB → sRGB（显示空间） */
export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** 取某个球号的显示空间颜色（**只给降级路径与调试用**；IBL 路径要线性值） */
export function ballDisplayColor(number: number): [number, number, number] {
  const lin = BALL_COLORS_LINEAR[number] ?? [0.5, 0.5, 0.5];
  return [linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])];
}

/**
 * 球共享的贴图（≈ 原版 `sharedTextures`，由 `addSharedTextures` 建一次）。
 *
 * 原版：
 * ```js
 * t.ballAO = new U(scene, "ballAO", manifest["ball-ao-new"]);   // U = PcolHdrCubeTexture
 * ```
 *
 * 🔴 **它必须是立方体贴图，不能是普通 2D 贴图**（这里踩过坑）：
 * `bccbcdf0859ab8fd3ba7f7adac09c284.png` 是一张 **128×768 的「立方体条带图」**
 * （6 个 128×128 的面竖直堆叠），不是一张普通的球面 UV 贴图。
 * 当初用 `new BABYLON.Texture(...)` 建，着色器就走了 2D 分支
 * （`toLinearSpace(texture2D(aoSampler, vAoUV).rgb).r`），而球面 UV 的 `v ∈ [0,1]`
 * 会横跨全部 6 块 → **球面上出现 6 条横向明暗条带**（母球最明显；原版没有）。
 * 换成 `PcolHdrCubeTexture`（`isCube = true`）后，`PcolDyIBLMaterial` 自动置
 * `AODIRECTUV = 10`，改走 `textureCube(aoSampler, normalW).r`，条带消失。
 * 详见 `engine/PcolHdrCubeTexture.ts` 的文件头。
 */
export interface BallSharedTextures {
  /** 球体环境光遮蔽贴图，名字沿用原版的 `ballAO`；**所有球共用这一张** */
  readonly ballAO: BabylonNS.BaseTexture;
}

/**
 * 建球共享贴图（原版 `addSharedTextures`）。**整个场景只调用一次**，
 * 由 `createBalls` 内部持有并在 `dispose()` 时释放。
 *
 * ⚠️ `PcolHdrCubeTexture` 按 URL 缓存解码结果，所以即使被误调用多次也不会重复解码；
 *    但**语义上仍只建一张**（原版如此），别在每颗球里各建一份。
 */
export function createBallSharedTextures(scene: BabylonNS.Scene): BallSharedTextures {
  const ballAO = new PcolHdrCubeTexture(scene, 'ballAO', textureUrl('ball-ao-new'));
  return { ballAO };
}

/**
 * 建一个球的材质（原版 `createBallMaterial`，参数顺序与之一致：
 * `(球号, scene, 共享贴图, 光照探针管理器)`）。
 *
 * ⚠️ `diffuseColor` 传的是**线性空间**的 `BALL_COLORS_LINEAR`，不要再 `toGammaSpace`——
 *    着色器最后自己转（见文件头）。
 */
export function createBallMaterial(
  number: number,
  scene: BabylonNS.Scene,
  shared: BallSharedTextures,
  lightProbeManager: PcolLightProbeManager,
): PcolDyIBLMaterial {
  const material = new PcolDyIBLMaterial(`ballMat${number}`, scene, lightProbeManager);
  material.reflectivityColor = color3(0.04, 0.04, 0.04);
  material.roughness = 0.1;
  material.aoTexture = shared.ballAO;
  material.toneMappingMode = 2;
  material.setLodFallOff(1.5, 3, 5, 2);

  const rgb = BALL_COLORS_LINEAR[number] ?? [0.5, 0.5, 0.5];
  material.diffuseColor = color3(rgb[0], rgb[1], rgb[2]);
  material.freeze();
  return material;
}

/** 降级材质：没有光照探针管理器时用的纯色标准材质（M1-2a 的旧外观） */
function createFallbackBallMaterial(
  number: number,
  scene: BabylonNS.Scene,
): BabylonNS.StandardMaterial {
  const [r, g, b] = ballDisplayColor(number);
  const material = new BABYLON.StandardMaterial(`ball-mat-${number}`, scene);
  material.diffuseColor = color3(r, g, b);
  // 球是抛光树脂：高光紧、颜色偏白
  material.specularColor = color3(0.9, 0.9, 0.9);
  material.specularPower = 64;
  material.ambientColor = color3(0, 0, 0);
  return material;
}

export interface BallMeshSet {
  /** 按球位数据的顺序，下标与物理世界的 `World.balls` 一一对应 */
  readonly meshes: BabylonNS.Mesh[];
  /** 球号 → 网格（同号的球只保留第一个，调试用） */
  readonly byNumber: ReadonlyMap<number, BabylonNS.Mesh>;
  dispose(): void;
}

export interface CreateBallsOptions {
  /**
   * 球半径，默认取物理内核的**活参数** `getParams().ball.radius`。
   *
   * 🔴 M4a 修正：这里原先硬编码 `0.02625`，而物理侧读 `getParams().ball.radius`
   *    （当前也是 0.02625）。两者数值相同所以一直没暴露出问题，但只要调参台
   *    改了半径，**渲染球位与物理球位就会错位**（球心高度 = 台面 + 半径）。
   *    现在两边都指向同一个来源，从根上消掉这份重复。
   *    见 `view/localMatch.ts` 文件头的「球的渲染位置与物理位置同源」一节。
   */
  radius?: number;
  /** 台面高度，默认真实台面高度 */
  tableY?: number;
  /** 调试：打印每个球的落位 */
  onBallCreated?: (index: number, number_: number, mesh: BabylonNS.Mesh) => void;
  /**
   * 光照探针管理器（球与球杆的 IBL 光源）。
   *
   * 给了 → 按原版建 `PcolDyIBLMaterial`（PBR + IBL + AO + 色调映射，**需要 WebGL2**）；
   * 省略/`null` → 退回旧的纯色 `StandardMaterial`。
   *
   * ⚠️ 必须在**建球之前**创建好管理器（材质构造时就持有它的引用）。
   */
  lightProbeManager?: PcolLightProbeManager | null;
}

/**
 * 依物理内核的初始球位创建 22 个球。
 *
 * ⚠️ 位置数据来自 `@pcol/sim-core` 的 `BALL_SET`——**与实际物理世界共用同一份数据**，
 *    所以画面上看到的球位就是服务端权威模拟的初始球位，不存在两套坐标。
 *    这也意味着 M4a 之后「客户端播放关键帧」只需按同样的顺序更新这些网格的位置。
 */
export function createBalls(
  scene: BabylonNS.Scene,
  options: CreateBallsOptions = {},
): BallMeshSet {
  // ⚠️ 半径**必须**与物理内核同源（`getParams().ball.radius`），
  //    否则球心高度（台面 + 半径）会与物理世界差一个半径。
  const radius = options.radius ?? getParams().ball.radius;
  const tableY = options.tableY ?? PLAY_AREA.position.y;
  const diameter = 2 * radius;

  const lightProbeManager = options.lightProbeManager ?? null;
  // 原版 `addSharedTextures`：AO 只有一张，所有球共用
  const shared = lightProbeManager ? createBallSharedTextures(scene) : null;

  const meshes: BabylonNS.Mesh[] = [];
  const byNumber = new Map<number, BabylonNS.Mesh>();
  const materials = new Map<number, BabylonNS.Material>();

  const placements = parseBallSet(BALL_SET);

  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];

    // 同号的球共用同一个材质（15 个红球只建一份——原版 `_getBallMaterial` 同样按球号缓存）
    let material = materials.get(pl.number);
    if (!material) {
      material =
        shared && lightProbeManager
          ? createBallMaterial(pl.number, scene, shared, lightProbeManager)
          : createFallbackBallMaterial(pl.number, scene);
      materials.set(pl.number, material);
    }

    const mesh = BABYLON.MeshBuilder.CreateSphere(
      `ball-${i}-${BALL_NAMES[pl.number] ?? pl.number}`,
      { segments: BALL_SEGMENTS, diameter },
      scene,
    );
    mesh.position = vec3(pl.x, tableY + radius, pl.z);
    // 原版显式给了 rotationQuaternion，后续用四元数驱动旋转（关键帧里就是四元数）
    mesh.rotationQuaternion = new BABYLON.Quaternion(0, 0, 0, 1);
    mesh.material = material;
    // 球很小，用包围球做视锥剔除足够（默认即如此），但要允许它被灯光照到
    mesh.receiveShadows = false;

    meshes.push(mesh);
    if (!byNumber.has(pl.number)) byNumber.set(pl.number, mesh);
    options.onBallCreated?.(i, pl.number, mesh);
  }

  return {
    meshes,
    byNumber,
    dispose(): void {
      for (const m of meshes) m.dispose();
      // ⚠️ 材质 dispose 默认**不**释放纹理（`forceDisposeTextures` 未传），
      //    所以共用 AO 贴图必须在这里显式释放一次。
      for (const m of materials.values()) m.dispose();
      shared?.ballAO.dispose();
      meshes.length = 0;
      materials.clear();
      byNumber.clear();
    },
  };
}
