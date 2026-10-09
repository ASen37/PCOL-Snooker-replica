/**
 * 台呢上的**开球线（baulk line）与 D 形区（the "D"）**标记。
 *
 * 对应 `docs/10` §24 的待办 **#24.1**（优先级：高）。
 *
 * ---
 *
 * ## 一、原版是怎么画的（2026-10 运行时实测，**推翻了 docs/10 §18.5 的悬案**）
 *
 * 原版**没有任何**画线的网格。用 Playwright 打开 <http://www.heyzxz.me/pcol/>
 * 枚举 `BABYLON.Engine.Instances[0].scenes[0].meshes` 得到 42 个网格，
 * 球桌相关的只有 `TableInner` / `Frame` / `TableBot` / `Pocket` / `Ground` /
 * `GameLight` / `PocketLight` / `table2d`（2D 批处理，装准星/力度条/阴影）——
 * **没有 line / marking / baulk 之类的东西**（`1.chunk.js` 里 `CreateLines` 出现 0 次）。
 *
 * 真相在**台呢材质的贴图**里：`TableInnerMat`（`PcolCarpetMaterial`）挂了
 * `diffuseOverlayTexture = manifest["carpet-overlay"]`
 * （`assets/texture/1d6ef5b7e6c568c14684b0458ea0f5f4.png`，1024×1024），
 * 而它的着色器（`1.chunk.js` 的 `pcolCarpetPixelShader`，逐字抄录）是：
 *
 * ```glsl
 * #ifdef DIFFUSEOVERLAY
 *   vec4 overlayTexture = texture2D(diffuseOverlaySampler, vDiffuseOverlayUV);
 *   float overlayMixFactor = overlayTexture.a * vDiffuseOverlayInfos.y;
 *   surfaceAlbedo = mix(surfaceAlbedo, toLinearSpace(overlayTexture.rgb), overlayMixFactor);
 * #endif
 * ```
 *
 * 也就是说 **`carpet-overlay` 的 alpha 是混合系数、RGB 是目标反照率**。
 * 实测这张 PNG（浏览器 canvas 逐像素）：
 *
 * | 内容 | RGB | alpha |
 * |---|---|---|
 * | 开球线 + D 弧 + 6 个球位点 | `(255,255,255)` | **1..13**（峰值 13） |
 * | 另外两条竖直短线（在库边 UV 岛上，台面上看不见） | `(0,0,0)` | 51 / 77 / 204 / 230 |
 *
 * **本工程当前有意禁用了这张贴图**（`tableMaterials.ts` 的
 * `OVERLAY_TEXTURE_ENABLED = false`，原因见 `docs/10` §18.3/§18.5「挂上会变纯绿 + 过曝」）。
 * 本模块**不去动那个开关**（它在禁改文件里），而是用**几何**复刻同一个视觉结果。
 *
 * ---
 *
 * ## 二、原版几何（反算，三路交叉验证）
 *
 * 把 overlay 的白色像素经 `TableInner` 的 UV 做重心插值反算成世界坐标
 * （`TableInner` 顶面 633 顶点 / 544 个三角形；注意 Babylon `Texture.invertY`
 * 默认为 `true`，v 要翻转）：
 *
 * | 量 | 实测 | 独立佐证 |
 * |---|---|---|
 * | 开球线 x | **−1.041**（512 个像素的主峰） | 原版 config `dArea.cx = −1.04` |
 * | 开球线 z 跨度 | **±0.897**（1%/99% 分位 ±0.899） | 库边内沿 `CUSHION_BOUNDS` 的 0.897 |
 * | D 圆心 | **(−1.04, 0)** | config `dArea.cx/cz` |
 * | D 半径 | **0.29**（像素到圆心的距离 min 0.2835 / 中位 0.2886 / max 0.2955） | config `sx = −1.33` ⇒ \|−1.33 − (−1.04)\| = 0.29；`BALL_SET` 里黄/绿球正好在 (−1.04, ∓0.29) |
 * | D 弧朝向 | 朝 **−x**（顶点 x = −1.327） | 同上 |
 * | 线宽 | 核心 ~11 mm、含软边 ~21 mm | 开球线法向 alpha 剖面 |
 * | 6 个球位点 | 直径 **10.7 mm**，圆心 = 6 颗彩球球位 | `BALL_SET` 的 2..7 号 |
 *
 * ## 三、原版外观（在基准截图上实测）
 *
 * 用已知世界坐标把开球线投影到 `tools/.reference/pcol-original-01-loading.png`，
 * 沿法向取剖面：开球线处 `RGB(58,108,65)`、紧邻台呢 `RGB(32,96,41)`。
 * 解 `out = cloth·(1−a) + V·a` 三个通道得 **V ≈ 151、a ≈ 0.219**（三通道自洽到 0.2）。
 *
 * ⚠️ 这个 0.219 与着色器里的 `alpha = 13/255 = 0.051` **不矛盾**：着色器是在
 * **线性反照率空间**里把 albedo 往白推 5.1%，而台呢 albedo 特别暗
 * （`(0.008, 0.07, 0.015)`），再经 ACES 色调映射 + gamma 之后，
 * 等效的**屏幕空间**混合就是「往中性灰 151 混 22%」。本模块复刻的是**屏幕结果**。
 *
 * ---
 *
 * ## 四、本工程的实现取舍
 *
 * | 原版 | 本实现 | 说明 |
 * |---|---|---|
 * | 台呢贴图的 alpha 通道 | 一块**独立的透明网格**（一个 draw call） | 不碰 `tableMaterials.ts` 的 overlay 开关 |
 * | albedo 在**线性空间**混白 | 屏幕空间往中性灰 151 混 22% | 等效替代，见上 |
 * | 光照会调制线的亮度（它是 albedo） | `disableLighting` + `emissiveColor`，亮度恒定 | 简化；观感差异见报告 |
 * | 贴图自带抗锯齿软边 | 硬边四边形 + MSAA（引擎开了 `antialias`） | 线宽取核心值 12 mm |
 *
 * ⚠️ 静态几何：**建一次**，之后不更新（没有每帧回调）。
 */

import {
  BALL_SET,
  CUSHION_BOUNDS,
  D_AREA_RADIUS,
  parseBallSet,
  PLAY_AREA,
  type BallPlacement,
} from '@pcol/sim-core';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';

// ---------------------------------------------------------------- 规则几何
//
// 🔴 **这些常数全部从「规则引擎真正用的那份数据」推导，不另抄一份数字。**

/**
 * 6 颗彩球的球位（`BALL_SET` 里的 2..7 号）。
 *
 * 开球线、D 圆心、D 半径、球位点**全部**由它推导 —— 这样「画出来的线」
 * 与「摆球用的数据」在**构造上**不可能不一致。
 */
const COLOUR_BALL_SPOTS: readonly BallPlacement[] = parseBallSet(BALL_SET).filter(
  (b) => b.number >= 2 && b.number <= 7,
);

function spotOf(number: number): BallPlacement {
  const s = COLOUR_BALL_SPOTS.find((b) => b.number === number);
  if (!s) throw new Error(`BALL_SET 里没有 ${number} 号球（开球线/D 区几何需要它）`);
  return s;
}

/** 咖啡球（4 号）球位：开球线的中点，也是 D 的圆心 */
const BROWN_SPOT = spotOf(4);

/**
 * 开球线（= D 的直径线）的世界 x。
 *
 * = 咖啡球球位 x = **−1.04**，与原版 config 的 `dArea.cx` 一致，
 * 也等于 `CUE_BALL_INITIAL_POSITION.x`（开球母球就摆在这条线上）。
 */
export const BAULK_LINE_X: number = BROWN_SPOT.x;

/** D 区圆心（世界 x/z）= 开球线中点 */
export const D_AREA_CENTRE = { x: BROWN_SPOT.x, z: BROWN_SPOT.z } as const;

/**
 * D 区半径 —— **直接复用 `@pcol/sim-core` 的规则常数**（0.29），不在这里另写一个数。
 *
 * ⚠️ 该常数目前**在 sim-core 里没有任何使用点**（`inHand = 2` 的落点校验尚未实现，
 *    见 `docs/07` §2.2）。所以本模块另外用两条**独立**的路径钉住它：
 * 1. `docs/07` §2.1 / 原版 config：`dArea = {cx: −1.04, cz: 0, sx: −1.33, sz: 0}`
 *    ⇒ 半径 = `|sx − cx| = 0.29`；
 * 2. `BALL_SET`：黄球 `(−1.04, −0.29)`、绿球 `(−1.04, +0.29)` 正好落在
 *    「D 的直径两端」，⇒ 半径 = `|z_green − z_brown| = 0.29`。
 * 三者相等这件事由 `test/tableMarkings.test.ts` 断言。
 */
export const D_RADIUS: number = D_AREA_RADIUS;

/**
 * 开球线的半长（沿 z）。
 *
 * 实测 overlay 里开球线像素的 z ∈ [−0.912, +0.917]，1%/99% 分位 ±0.899 ——
 * 也就是**顶到两侧库边内沿**。库边内沿 = `CUSHION_BOUNDS` 里
 * 「直库」顶点的 \|z\| 最大值（0.897），排除袋口外角（\|z\| ≥ 0.925）。
 */
export const BAULK_LINE_HALF_LENGTH: number = (() => {
  /** 袋口外角的最小 \|z\|（`CUSHION_BOUNDS` 里的 0.925 / 0.978 / 1.005） */
  const POCKET_CORNER_MIN_ABS_Z = 0.92;
  let max = 0;
  for (let i = 1; i < CUSHION_BOUNDS.length; i += 2) {
    const z = Math.abs(CUSHION_BOUNDS[i]);
    if (z < POCKET_CORNER_MIN_ABS_Z && z > max) max = z;
  }
  return max;
})();

// ---------------------------------------------------------------- 外观参数

/**
 * 线宽（米）。
 *
 * 原版是贴图里一条**软边**的线：核心（alpha ≥ 12）约 11 mm、含软边约 21 mm。
 * 这里取核心值附近的 12 mm —— 硬边四边形 + MSAA，视觉上与原版一致。
 */
export const MARKING_LINE_WIDTH = 0.012;

/**
 * 球位点半径（米）。
 *
 * overlay 里球位点那块**斑**的包围盒实测 Δx = Δz = 10.7 mm（含软边），
 * 取直径 10.7 mm、半径 5.35 mm。
 */
export const MARKING_SPOT_RADIUS = 0.00535;

/**
 * 标记相对**台面**的抬高量（米）。
 *
 * ⚠️ 是「相对台面」不是「相对球心」——踩过的坑见 `view/aimOverlay.ts` 的
 * `AIM_LINE_Y`（线要躺在台呢上，不能浮到球心高度）。
 *
 * 取 0.8 mm，与 `AIM_LINE_Y` 同值：台面 `PLAY_AREA.position.y = 0.88`，
 * 而 `TableInner` 顶面实测 y = 0.8789，所以实际离台呢 **1.9 mm** ——
 * 既远离 z-fighting（相机 `minZ = 0.01`、`maxZ = 10000`，台面附近深度分辨率很低），
 * 又看不出浮空。
 */
export const MARKING_Y_OFFSET = 0.0008;

/**
 * 标记的颜色（中性灰，**直接就是屏幕空间的目标值**）。
 *
 * 由 `tools/.reference/pcol-original-01-loading.png` 的开球线法向剖面反解：
 * `out = cloth·(1−a) + V·a`，三通道解得 V ≈ 151/255 = **0.592**。
 * 材质是 `disableLighting` + `emissiveColor` 的**无光照**材质，
 * 所以这个值会原样进入帧缓冲（没有被光照/色调映射再加工）。
 */
export const MARKING_COLOR: readonly [number, number, number] = [0.592, 0.592, 0.592];

/** 标记的屏幕空间混合系数（同上反解：a ≈ 0.219） */
export const MARKING_ALPHA = 0.219;

/** D 弧的细分段数（半圆；半径 0.29 → 每段 14 mm，弓高误差 0.09 mm） */
export const D_ARC_SEGMENTS = 64;

/** 球位点圆的细分段数 */
export const SPOT_SEGMENTS = 16;

/** 网格 / 材质名（自检探针按名字找它们） */
export const MARKING_MESH_NAME = 'table-markings';
export const MARKING_MATERIAL_NAME = 'table-markings-mat';

// ---------------------------------------------------------------- 纯几何

/** 一块只有位置与索引的平面几何（y 恒为 0，由网格自己抬到台面高度） */
export interface MarkingGeometry {
  /** 顶点位置，`[x, y, z]` 三元组平铺 */
  readonly positions: number[];
  /** 三角形索引 */
  readonly indices: number[];
}

/**
 * **开球线**：一个长条四边形（2 个三角形）。
 *
 * 顶点顺序（俯视，+z 为上）：
 * ```
 * 0 (-x, -H)   1 (+x, -H)
 * 3 (-x, +H)   2 (+x, +H)
 * ```
 */
export function baulkLineQuad(width: number = MARKING_LINE_WIDTH): MarkingGeometry {
  if (!(width > 0)) throw new Error(`开球线宽度必须为正，收到 ${width}`);
  const half = width / 2;
  const x0 = BAULK_LINE_X - half;
  const x1 = BAULK_LINE_X + half;
  const z0 = -BAULK_LINE_HALF_LENGTH;
  const z1 = BAULK_LINE_HALF_LENGTH;
  return {
    positions: [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1],
    indices: [0, 1, 2, 0, 2, 3],
  };
}

/**
 * **D 形弧**：半圆环带（`segments` 个四边形）。
 *
 * 参数化：`p(θ) = (cx − r·cosθ, cz + r·sinθ)`，θ 从 −π/2 扫到 +π/2。
 * - θ = 0 ⇒ `(cx − r, cz)` = 弧顶（朝 −x）
 * - θ = ±π/2 ⇒ `(cx, cz ± r)` = 直径两端（正好是黄/绿球球位）
 *
 * 顶点顺序：第 i 段两个顶点 = `[内圈(2i), 外圈(2i+1)]`。
 */
export function dArcStrip(
  segments: number = D_ARC_SEGMENTS,
  width: number = MARKING_LINE_WIDTH,
): MarkingGeometry {
  if (!Number.isInteger(segments) || segments < 2) {
    throw new Error(`D 弧段数必须是 ≥ 2 的整数，收到 ${segments}`);
  }
  if (!(width > 0)) throw new Error(`D 弧宽度必须为正，收到 ${width}`);
  const inner = D_RADIUS - width / 2;
  const outer = D_RADIUS + width / 2;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = -Math.PI / 2 + (Math.PI * i) / segments;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    positions.push(
      D_AREA_CENTRE.x - inner * c, 0, D_AREA_CENTRE.z + inner * s,
      D_AREA_CENTRE.x - outer * c, 0, D_AREA_CENTRE.z + outer * s,
    );
  }
  for (let i = 0; i < segments; i++) {
    const a = 2 * i;
    indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  return { positions, indices };
}

/** **球位点**：一个圆盘（三角扇，`segments` 个三角形） */
export function spotDisc(
  cx: number,
  cz: number,
  radius: number = MARKING_SPOT_RADIUS,
  segments: number = SPOT_SEGMENTS,
): MarkingGeometry {
  if (!(radius > 0)) throw new Error(`球位点半径必须为正，收到 ${radius}`);
  if (!Number.isInteger(segments) || segments < 3) {
    throw new Error(`球位点段数必须是 ≥ 3 的整数，收到 ${segments}`);
  }
  const positions: number[] = [cx, 0, cz];
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (2 * Math.PI * i) / segments;
    positions.push(cx + radius * Math.cos(a), 0, cz + radius * Math.sin(a));
  }
  for (let i = 0; i < segments; i++) {
    indices.push(0, 1 + i, 1 + ((i + 1) % segments));
  }
  return { positions, indices };
}

/** 把若干块几何拼成一块（索引整体平移） */
export function mergeGeometry(parts: readonly MarkingGeometry[]): MarkingGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const part of parts) {
    positions.push(...part.positions);
    for (const idx of part.indices) indices.push(idx + base);
    base += part.positions.length / 3;
  }
  return { positions, indices };
}

/** 6 个彩球球位点的坐标（由 `BALL_SET` 的 2..7 号推导） */
export function markingSpots(): readonly { x: number; z: number }[] {
  return COLOUR_BALL_SPOTS.map((b) => ({ x: b.x, z: b.z }));
}

/** 是否把 6 个球位点也画出来（原版 overlay 里有；置 false 可只留两条线） */
export const MARKING_SPOTS_ENABLED = true;

/** 把「开球线 + D 弧 +（可选）球位点」拼成一块几何 */
export function buildMarkingGeometry(options: { spots?: boolean } = {}): MarkingGeometry {
  const withSpots = options.spots ?? MARKING_SPOTS_ENABLED;
  const parts: MarkingGeometry[] = [baulkLineQuad(), dArcStrip()];
  if (withSpots) {
    for (const s of markingSpots()) parts.push(spotDisc(s.x, s.z));
  }
  return mergeGeometry(parts);
}

// ---------------------------------------------------------------- Babylon

export interface TableMarkings {
  readonly mesh: BabylonNS.Mesh;
  readonly material: BabylonNS.StandardMaterial;
  /** 建出来的几何（自检用：顶点数 / 索引数） */
  readonly geometry: MarkingGeometry;
  dispose(): void;
}

export interface CreateTableMarkingsOptions {
  /** 是否画 6 个球位点，默认 `MARKING_SPOTS_ENABLED` */
  readonly spots?: boolean;
  /** 台面高度，默认 `PLAY_AREA.position.y`（0.88） */
  readonly tableY?: number;
}

/**
 * 建台面标记（**一次性**，之后不需要任何每帧更新）。
 *
 * - 一整块网格（开球线 + D 弧 + 球位点）→ 1 个 draw call；
 * - 材质 `alpha < 1` ⇒ Babylon 把它排进**透明 pass**，在台呢（不透明）之后渲染；
 * - `backFaceCulling = false`：手工顶点数据的绕序不容易一眼看准，
 *   平躺的贴花从背面看也没有意义（桌子底下进不去人），关掉最稳；
 * - `disableLighting = true` + `emissiveColor` = 屏幕空间固定色（理由见文件头）。
 */
export function createTableMarkings(
  scene: BabylonNS.Scene,
  options: CreateTableMarkingsOptions = {},
): TableMarkings {
  const tableY = options.tableY ?? PLAY_AREA.position.y;
  const geometry = buildMarkingGeometry(
    options.spots === undefined ? {} : { spots: options.spots },
  );

  const mesh = new BABYLON.Mesh(MARKING_MESH_NAME, scene);
  const data = new BABYLON.VertexData();
  data.positions = geometry.positions;
  data.indices = geometry.indices;
  // 法线一律 +Y（平躺在台呢上；无光照材质其实用不到，但缺了会在调试时报警告）
  const normals: number[] = [];
  for (let i = 0; i < geometry.positions.length; i += 3) normals.push(0, 1, 0);
  data.normals = normals;
  // 无贴图，UV 全 0 占位（避免某些 define 组合去找不存在的属性）
  const uvs: number[] = new Array<number>((geometry.positions.length / 3) * 2).fill(0);
  data.uvs = uvs;
  data.applyToMesh(mesh);

  mesh.position = vec3(0, tableY + MARKING_Y_OFFSET, 0);
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  // 静态几何：世界矩阵算一次就冻住（省掉每帧的脏检查）
  mesh.freezeWorldMatrix();

  const material = new BABYLON.StandardMaterial(MARKING_MATERIAL_NAME, scene);
  material.disableLighting = true;
  // 无光照时漫反射项不该再贡献颜色（默认 diffuseColor 是白色，必须显式压掉）
  material.diffuseColor = color3(0, 0, 0);
  material.ambientColor = color3(0, 0, 0);
  material.specularColor = color3(0, 0, 0);
  material.emissiveColor = color3(
    MARKING_COLOR[0],
    MARKING_COLOR[1],
    MARKING_COLOR[2],
  );
  material.alpha = MARKING_ALPHA;
  material.backFaceCulling = false;
  mesh.material = material;

  return {
    mesh,
    material,
    geometry,
    dispose(): void {
      mesh.dispose();
      material.dispose();
    },
  };
}
