/**
 * 力度条（原版 `powerview`，`class pt` @27906）。
 *
 * ──────────────────────────────────────────────────────────── 原版怎么做的
 *
 * 关键发现（`1.chunk.js` 里 `ws._onStickRendered()`）：
 *
 * ```js
 * t._isWorldMatrixFrozen = !0;
 * t._worldMatrix.copyFrom(this._activeStickMesh._worldMatrix);
 * t._updateBoundingInfo();
 * ```
 *
 * ⇒ 力度条的**世界矩阵直接复制自球杆网格**，也就是它是**球杆的附属物**：
 *
 * | 项 | 原版值 |
 * |---|---|
 * | 几何 | `x ∈ [-0.19, -0.04]`、`y = 0.01`、`z ∈ [-0.01525, -0.01475]`（**球杆本地坐标**） |
 * | 尺寸 | 15 cm 长、0.5 mm 宽；偏在杆身一侧 1.5 cm、高 1 cm |
 * | 贴图 | 图集帧 `powerTrack {x:12, y:200, w:16, h:40}`（`table-ui`） |
 * | 高亮色 | `H.BLUE = [32/255, 179/255, 1]` = **`#20b3ff`** |
 * | 底条 | `bgAlpha = 0.25` |
 * | 填充 | `highlightLen = trackLen * percent - offsetX`（`offsetX = -0.04`）；顶点着色器 `vLen = -position.x` ⇒ **从靠母球那端往观众方向生长** |
 * | 显隐 | `autoAlpha = (1 - uiFactor) * renderedRatio` 再过 `i > .8 ? (i-.8)/.2 : 0` |
 *
 * ──────────────────────────────────────────────────────────── 我们的实现
 *
 * 直接把两个四边形**挂到球杆网格下**（`parent = stickMesh`），自动继承球杆的
 * 位置/朝向/俯仰；等价于原版"复制世界矩阵"，但不需要每帧拷贝。
 *
 * ⚠️ 起点做了 +1 cm 微调：原版球杆网格原点在**球面附近**，我们的原点在球面后约 2 cm
 * （见 `stick.ts` 的位置公式），所以本地 x 取 `[-0.16, -0.01]` 才能让条子像原版那样
 * **贴着母球边缘**开始。
 */

import type * as BabylonNS from 'babylonjs';
import { textureUrl } from '../assets/manifest.js';

/** 图集帧（原版 `Q.frames.powerTrack`） */
const ATLAS_FRAME = { x: 12, y: 200, w: 16, h: 40 } as const;
const ATLAS_SIZE = 512;

/** 球杆本地坐标下的条子范围（单位 m；见文件头 +1 cm 微调说明） */
const BAR = {
  xNear: -0.04,
  xFar: -0.19,
  y: 0.01,
  z: -0.015,
  /** 条的一半宽度（原版 `z ∈ [-0.01525, -0.01475]` ⇒ 总宽 0.5 mm） */
  halfWidth: 0.00025,
} as const;

/** 原版 `H.BLUE` = [32/255, 179/255, 1] */
const BLUE = [32 / 255, 179 / 255, 1] as const;
/** 原版 `bgAlpha` */
const BG_ALPHA = 0.25;

export interface PowerBarHandle {
  /** 每帧更新：力度（0..1）与整体透明度（0..1） */
  update(percent: number, alpha: number): void;
  dispose(): void;
  /** 探针：当前高亮长度（米） */
  readonly highlightLen: number;
}

function frameUv(): { u0: number; v0: number; u1: number; v1: number } {
  const u0 = ATLAS_FRAME.x / ATLAS_SIZE;
  const u1 = (ATLAS_FRAME.x + ATLAS_FRAME.w) / ATLAS_SIZE;
  const v1 = 1 - ATLAS_FRAME.y / ATLAS_SIZE;
  const v0 = 1 - (ATLAS_FRAME.y + ATLAS_FRAME.h) / ATLAS_SIZE;
  return { u0, v0, u1, v1 };
}

function makeQuad(
  scene: BabylonNS.Scene,
  name: string,
  x0: number,
  x1: number,
  material: BabylonNS.Material,
): BabylonNS.Mesh {
  const mesh = new BABYLON.Mesh(name, scene);
  const { u0, v0, u1, v1 } = frameUv();
  const zL = BAR.z - BAR.halfWidth;
  const zR = BAR.z + BAR.halfWidth;
  const data = new BABYLON.VertexData();
  data.positions = [x0, 0, zL, x1, 0, zL, x0, 0, zR, x1, 0, zR];
  data.uvs = [u0, v0, u1, v0, u0, v1, u1, v1];
  data.indices = [0, 1, 3, 0, 3, 2];
  data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

function makeSolidMaterial(
  scene: BabylonNS.Scene,
  name: string,
  color: { r: number; g: number; b: number },
  alpha: number,
): BabylonNS.StandardMaterial {
  const mat = new BABYLON.StandardMaterial(name, scene);
  mat.diffuseColor = new BABYLON.Color3(0, 0, 0);
  mat.specularColor = new BABYLON.Color3(0, 0, 0);
  mat.emissiveColor = new BABYLON.Color3(color.r, color.g, color.b);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.alpha = alpha;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  return mat;
}

function makeMaterial(
  scene: BabylonNS.Scene,
  atlas: BabylonNS.Texture,
  name: string,
  color: { r: number; g: number; b: number },
  alpha: number,
): BabylonNS.StandardMaterial {
  const mat = new BABYLON.StandardMaterial(name, scene);
  mat.diffuseTexture = atlas;
  mat.diffuseTexture.hasAlpha = true;
  mat.diffuseColor = new BABYLON.Color3(color.r, color.g, color.b);
  mat.specularColor = new BABYLON.Color3(0, 0, 0);
  mat.emissiveColor = new BABYLON.Color3(color.r, color.g, color.b);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.alpha = alpha;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  return mat;
}

/**
 * 建力度条并挂到球杆网格下（原版是复制球杆世界矩阵，等价）。
 *
 * @param stickMesh 球杆网格（局部 +X = 击球方向，原点在杆头一侧）
 */
export function createPowerBar(scene: BabylonNS.Scene, stickMesh: BabylonNS.Mesh): PowerBarHandle {
  const atlas = new BABYLON.Texture(textureUrl('table-ui'), scene);

  const bgMat = makeMaterial(scene, atlas, 'power-bar-bg', { r: 1, g: 1, b: 1 }, BG_ALPHA);
  /*
   * 高亮段用**纯色**，不贴图集：
   * 图集帧沿长度有渐变，而我们是"缩放几何 + 固定 UV"来实现填充的，
   * 长度一变可见段的贴图颜色就跟着变（主人实测：只有满力时颜色才对）。
   * 原版着色器里高亮段也是 `highlightColor` 乘贴图，而 0.5 mm 宽的线上
   * 贴图细节根本不可见 ⇒ 直接用纯色 `#20b3ff` 等价且稳定。
   */
  const fillMat = makeSolidMaterial(
    scene,
    'power-bar-fill',
    { r: BLUE[0], g: BLUE[1], b: BLUE[2] },
    1,
  );

  const bg = makeQuad(scene, 'power-bar-bg', BAR.xFar, BAR.xNear, bgMat);
  const fill = makeQuad(scene, 'power-bar-fill', BAR.xFar, BAR.xNear, fillMat);
  for (const m of [bg, fill]) {
    m.parent = stickMesh;
    m.position.y = BAR.y;
  }
  /*
   * 🔴 两个四边形共面，而 `bg` 是半透明（alpha 0.25）、`fill` 是不透明：
   * Babylon 的透明物体在**不透明之后**才画 ⇒ `bg` 会盖在 `fill` 上，
   * 把蓝色洗成淡蓝（主人实测"不满力时颜色偏浅、满力才对"就是这个）。
   * ⇒ 用渲染组强制顺序：组 0 先画 bg，组 1 再画 fill。
   */
  bg.renderingGroupId = 0;
  fill.renderingGroupId = 1;
  // 组内次序由网格的 `alphaIndex` 决定（材质上没有这个属性）
  bg.alphaIndex = 0;
  fill.alphaIndex = 1;

  const trackLen = BAR.xNear - BAR.xFar;
  let highlight = 0;
  let visible = false;

  const applyScale = (): void => {
    /*
     * 高亮从**靠母球那端**（`xNear`）往观众方向长，与 `powerview` 的
     * `vLen = -position.x` 判定等价。
     *
     * ⚠️ Babylon 的 `scaling` 绕**网格原点**（x = 0），要让 `xNear` 端原地不动，
     *    平移量必须是 `xNear * (1 - ratio)`（写成 `xFar * …` 就会从远端长）。
     */
    const ratio = Math.max(1e-4, Math.min(1, highlight / trackLen));
    fill.scaling.x = ratio;
    fill.position.x = BAR.xNear * (1 - ratio);
  };

  return {
    get highlightLen() {
      return highlight;
    },
    update(percent: number, alpha: number): void {
      const a = Math.max(0, Math.min(1, alpha));
      highlight = trackLen * Math.max(0, Math.min(1, percent));
      applyScale();
      bgMat.alpha = BG_ALPHA * a;
      fillMat.alpha = a;
      const show = a > 0.001;
      if (show !== visible) {
        bg.setEnabled(show);
        fill.setEnabled(show);
        visible = show;
      }
    },
    dispose(): void {
      bg.dispose();
      fill.dispose();
      bgMat.dispose();
      fillMat.dispose();
      atlas.dispose();
    },
  };
}
