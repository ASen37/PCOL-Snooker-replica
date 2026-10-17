/**
 * 手中球指示（母球下方那圈会转的图标）—— 原版 `GView.respotIcon0` 的复刻。
 *
 * ## 原版依据（`reference/agent-rea-space/work/site/1.pretty.js`）
 *
 * ```js
 * // 构造（@1292 那一行里的片段）
 * this._respotIcon0 = it.createPlane("respot0", !0, .11, .11, H.WHITE[0], H.WHITE[1], H.WHITE[2]),
 * this._respotIcon0.alpha = 0, this._respotIcon0.zIndex = -10,
 *
 * // 每帧自转（@1327）
 * this._respotIcon0.alpha > 0 && (this._icon0Angle += .06,
 *     this._respotIcon0.setOrientation2D(Math.sin(this._icon0Angle), Math.cos(this._icon0Angle), !0)),
 *
 * // 显示 / 隐藏（@1339）
 * showRespotIcons(t) { this._respotIcon0.copyPositionXYZ(t.x, 0, t.z), this._respotIcon0.alpha = .75 }
 * hideRespotIcons()  { this._respotIcon0.alpha = 0, this._respotIcon1.alpha = 0 }
 * ```
 *
 * 三件事逐字照搬：
 * 1. **尺寸 0.11 × 0.11 m**、**alpha 0.75**；
 * 2. **持续自转**：每帧 +0.06 rad（≈3.4°/帧，60 fps 下约 206°/s —— 原版就是这么快，
 *    看起来像「雷达扫描」）；
 * 3. 贴的是 `table-ui` 图集的 **`respot0` 帧**（x=221, y=244, 166×166，图集 512×512）——
 *    一枚**带四个外指三角的圆环**。图标本身是白色，出杆期由 `copyRGB` 着色（本工程用
 *    `diffuseColor` 表示同一件事，默认白色）。
 *
 * ## 为什么要单独一个文件
 *
 * `aimOverlay.ts` 是**自绘顶点**的批处理（`planebatch` 着色器），塞一个带图集的平面进去
 * 得改它的顶点布局与 UV 通道；而这里只需要两块简单的平面。用 Babylon 自带的
 * `StandardMaterial` + UV 偏移取图集帧，代价更小、也不会把瞄准线的渲染路径搅乱。
 *
 * 与瞄准线的差别只在「是不是优化」：原版把两者都塞进同一个 2D 批次（`zIndex = -10`），
 * 我们分两个 mesh —— 视觉上等价（都在台呢之上、球之下）。
 */
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, type BabylonNS } from '../engine/babylon.js';
import { PLAY_AREA } from '@pcol/sim-core';

/** `table-ui` 图集的尺寸（原版 `Q.w/h`；由 `assets/texture/1a2152a3…png` 实测 512×512） */
/** `table-ui` 图集的尺寸（原版 `Q.w/h`；由 `assets/texture/1a2152a3…png` 实测 512×512） */
const ATLAS = 512;

/**
 * 图集帧 `respot0`（原版 `frames.respot0 = { x: 221, y: 244, w: 166, h: 166 }`）——
 * **带四个外指三角的圆环**，用于「母球下方的指示」。
 */
export const RESPOT0_FRAME = { x: 221, y: 244, w: 166, h: 166 } as const;

/**
 * 图集帧 `respot1`（原版 `frames.respot1 = { x: 383, y: 383, w: 120, h: 120 }`）——
 * **一圈带柔和外发光的圆环**，用于「鼠标落点预览」（合法绿 / 非法红）。
 */
export const RESPOT1_FRAME = { x: 383, y: 383, w: 120, h: 120 } as const;

/** 把图集帧换算成 Babylon 纹理的 `u/v` 偏移与缩放（`u + uScale` 落在帧内） */
export function respotFrameUv(
  frame: { x: number; y: number; w: number; h: number },
  size = ATLAS,
): { uOffset: number; vOffset: number; uScale: number; vScale: number } {
  return {
    uOffset: frame.x / size,
    // Babylon 的 V 轴朝上、图集坐标朝下
    vOffset: 1 - (frame.y + frame.h) / size,
    uScale: frame.w / size,
    vScale: frame.h / size,
  };
}

/** `respot0` 的 UV（旧名字保留，测试与调用方都在用） */
export function respot0Uv(
  frame: { x: number; y: number; w: number; h: number } = RESPOT0_FRAME,
  size = ATLAS,
): { uOffset: number; vOffset: number; uScale: number; vScale: number } {
  return respotFrameUv(frame, size);
}

/** 原版 `showRespotIcons` 的 alpha（`= .75`） */
export const RESPOT_MARKER_ALPHA = 0.75;
/** 原版 `createPlane("respot0", …, .11, .11)` 的边长（米） */
export const RESPOT_MARKER_SIZE = 0.11;
/** 原版 `createPlane("respot1", …, .08, .08)` 的边长（米） */
export const RESPOT_PREVIEW_SIZE = 0.08;
/** 原版鼠标预览的 alpha（`s.alpha = .8`） */
export const RESPOT_PREVIEW_ALPHA = 0.8;
/** 原版自转步长：每帧 `_icon0Angle += .06`（rad） */
export const RESPOT_SPIN_PER_FRAME = 0.06;
/** 图标离台呢的高度：原版用 2D 批次的 `zIndex` 叠在台面之上，这里用极小的 y 偏移等价 */
const LIFT = 0.0006;

/**
 * 建一块「贴在台呢上的图集面片」（平躺、自发光、不吃场景光）。
 *
 * 手中球指示（`respot0`）与鼠标预览（`respot1`）只有**帧、尺寸、透明度**不同，
 * 所以共用这一个工厂 —— 两处的 UV 换算与材质开关也就不用各写一遍。
 */
export function createRespotQuad(
  scene: BabylonNS.Scene,
  options: {
    name: string;
    frame: { x: number; y: number; w: number; h: number };
    sizeMeters: number;
    alpha: number;
    tint: { r: number; g: number; b: number };
  },
): { mesh: BabylonNS.Mesh; material: BabylonNS.StandardMaterial } {
  // 自己 new 一份图集实例：Babylon 内部按 URL 缓存图像数据，但 UV 变换是实例级的，
  // 共用会把瞄准线（`gs1/gs2/gs3`）的 UV 一起改掉。
  const atlas = new BABYLON.Texture(textureUrl('table-ui'), scene);
  atlas.name = `${options.name}-table-ui`;
  // 图标是「白色形状 + alpha 通道」，所以必须开 hasAlpha，否则整块方形都会被画出来
  atlas.hasAlpha = true;
  atlas.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  atlas.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const uv = respotFrameUv(options.frame);
  atlas.uOffset = uv.uOffset;
  atlas.vOffset = uv.vOffset;
  atlas.uScale = uv.uScale;
  atlas.vScale = uv.vScale;

  const mesh = BABYLON.MeshBuilder.CreatePlane(
    options.name,
    { size: options.sizeMeters, sideOrientation: BABYLON.Mesh.DOUBLESIDE },
    scene,
  );
  mesh.isPickable = false;
  mesh.isVisible = false;
  // 叠在台呢之上、球之下
  mesh.renderingGroupId = 0;
  mesh.rotationQuaternion = spin(0);

  const material = new BABYLON.StandardMaterial(`${options.name}-mat`, scene);
  material.diffuseTexture = atlas;
  material.diffuseColor = new BABYLON.Color3(options.tint.r, options.tint.g, options.tint.b);
  material.emissiveColor = new BABYLON.Color3(options.tint.r, options.tint.g, options.tint.b);
  material.disableLighting = true;
  material.alpha = options.alpha;
  // ALPHAFROMDIFFUSE 的开关（Babylon 3.2 没有 `material.hasAlpha`，那是 5.x 才有的）
  material.useAlphaFromDiffuseTexture = true;
  material.backFaceCulling = false;
  mesh.material = material;

  return { mesh, material };
}

/**
 * 建一个「鼠标落点预览」圆环（原版 `respotIcon1`，@1292 / @2979）。
 *
 * 原版：
 * ```js
 * this._respotIcon1 = it.createPlane("respot1", !1, .08, .08)   // .08 m，纯色面片
 * e = i.mouseCameraRay(...), s.alpha = .8,
 * isValid ? (s.copyRGB(GREEN…), valid = !0) : (s.copyRGB(RED…), valid = !1),
 * s.copyPositionXYZ(n.x, 0, n.z)
 * ```
 * 贴图就是图集里的 `respot1` 帧 —— 一圈带柔和外发光的圆环。
 */
export function createRespotPreview(scene: BabylonNS.Scene): {
  mesh: BabylonNS.Mesh;
  material: BabylonNS.StandardMaterial;
  dispose(): void;
} {
  const { mesh, material } = createRespotQuad(scene, {
    name: 'respot-preview',
    frame: RESPOT1_FRAME,
    sizeMeters: RESPOT_PREVIEW_SIZE,
    alpha: RESPOT_PREVIEW_ALPHA,
    tint: { r: 0, g: 1, b: 0 },
  });
  return {
    mesh,
    material,
    dispose(): void {
      const tex = material.diffuseTexture;
      mesh.dispose();
      material.dispose();
      if (tex) tex.dispose();
    },
  };
}

export interface RespotIcons {
  /** 把指示贴到母球位置（原版 `showRespotIcons`） */
  showMarker(x: number, z: number): void;
  /** 隐藏（原版 `hideRespotIcons`） */
  hideMarker(): void;
  /** 当前是否可见（探针/测试用） */
  readonly markerVisible: boolean;
  /** 当前自转角（弧度；探针用） */
  readonly spinAngle: number;
  /** 每帧推进自转（`dtSeconds` 只用于「按 60 fps 折算帧数」，与原版每帧 +0.06 等价） */
  update(dtSeconds: number): void;
  dispose(): void;
}
/**
 * 建一个「手中球指示」控制器（原版 `respotIcon0`）。
 *
 * @param scene 主场景
 * @param tint  图标颜色（原版 `copyRGB`；默认白色 —— 原版在手中球态也是白色）
 */
export function createRespotIcons(
  scene: BabylonNS.Scene,
  tint: { r: number; g: number; b: number } = { r: 1, g: 1, b: 1 },
): RespotIcons {
  const { mesh, material: mat } = createRespotQuad(scene, {
    name: 'respot-marker',
    frame: RESPOT0_FRAME,
    sizeMeters: RESPOT_MARKER_SIZE,
    alpha: RESPOT_MARKER_ALPHA,
    tint,
  });

  let angle = 0;
  let visible = false;
  const tableY = PLAY_AREA.position.y + LIFT;

  return {
    get markerVisible() {
      return visible;
    },
    get spinAngle() {
      return angle;
    },
    showMarker(x: number, z: number): void {
      mesh.position.set(x, tableY, z);
      if (!visible) {
        mesh.isVisible = true;
        visible = true;
      }
      // 原版 `alpha = .75` 每帧都写
      mat.alpha = RESPOT_MARKER_ALPHA;
      mesh.rotationQuaternion = spin(angle);
    },
    hideMarker(): void {
      if (!visible) return;
      mesh.isVisible = false;
      visible = false;
    },
    update(dtSeconds: number): void {
      if (!visible) return;
      /*
       * 原版是「每帧 +0.06」，不吃 dt。本工程的渲染循环是可变帧率，
       * 所以按 60 fps 折算成角速度，保证**视觉转速**与原版一致（60 fps 下逐帧等价）。
       */
      angle = (angle + RESPOT_SPIN_PER_FRAME * dtSeconds * 60) % (Math.PI * 2);
      mesh.rotationQuaternion = spin(angle);
    },
    dispose(): void {
      const tex = mat.diffuseTexture;
      mesh.dispose();
      mat.dispose();
      if (tex) tex.dispose();
    },
  };
}

/**
 * 平躺 + 自转的四元数。
 *
 * `CreatePlane` 默认立在 XY 面上（法线 +Z）。`RotationYawPitchRoll(yaw, pitch, roll)`
 * 的乘法顺序是 `Ry(yaw)·Rx(pitch)·Rz(roll)` ⇒ `pitch = π/2` 先把它放平，
 * 再让 `yaw = angle` 绕世界 Y 转 —— 正是原版 `setOrientation2D(sin, cos, true)` 的观感。
 */
function spin(angle: number): BabylonNS.Quaternion {
  return BABYLON.Quaternion.RotationYawPitchRoll(angle, Math.PI / 2, 0);
}
