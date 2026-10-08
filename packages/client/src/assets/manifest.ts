/**
 * 资源 URL 常量。
 *
 * ⚠️ 命名策略（docs/02 §2）：A 类资源沿用 CDN 的 **MD5 原名**，
 *    这样逆向所得的资源 manifest 常量可以逐字照抄，无需改名映射。
 *
 * 三套加载路径（与原版一致，docs/02 §1）：
 * - A 类：`/textures/<MD5>.<ext>`（webpack 资源模块，21 项）
 * - B 类：`/babylon/<裸名>`（babylon 场景内相对路径，8 项）
 * - C 类：`/shaders/*.fx`、`/textures/rgbnt.png`（运行时拼接，5 项）
 */

const TEXTURES = '/textures';
const BABYLON = '/babylon';
const SHADERS = '/shaders';
const CONFIG = '/config';
const HDR = '/hdr';

/**
 * A 类资源 manifest。
 *
 * 键为**逻辑名**（与原版 `manifest` 对象完全一致），值为 MD5 文件名。
 * 来源：docs/02 §2 的三方映射表（模块 ID 58–78，共 21 项）
 *
 * ⚠️ 注意 77 号 `ball-ref-g8.rad`：逻辑名带 `.rad`，但实际文件是 `.hdr`。
 *    逻辑名只是字典 key，与真实扩展名无关。
 */
export const MANIFEST = {
  'stickAlpha.color': '1d7af82a4bcfa1d965e85bf46a90bb29.jpg', // 58
  'stickAlpha.glossy': 'fea245db64f3c20d58337e086797b65a.png', // 59
  'stickAlpha.model': '3427c4cbb59a2e2ab0efe1f0ecc91863.babylon', // 60
  'table-ui': '1a2152a3740bde223ab5523cc9458021.png', // 61（走 commons）
  'pocket-glossy': '50bfb6586540c6eca915efab8949b3fc.jpg', // 62
  model: '413ac7b2bf52ce05e45f4f6d8497a651.babylon', // 63
  'mask-table': '0b8abbd09ae011d71d4558e0d30e0c85.png', // 64
  'ground-tiled': 'fab6def1bc4a56974cd45ffc0be44b25.jpg', // 65
  'frame-roughness': '912c4020723463fc80e708a4ed8356cf.jpg', // 66
  'frame-ref': '49d071e163c3ec19a212dd057dad38a1.hdr', // 67
  'frame-normal-1024': 'd6e4cbeb6e1babc3e26cb444422bed49.png', // 68
  'frame-light': '5401661d949732feeeb754ef7f93f5be.jpg', // 69
  'frame-diffuse': 'f04dbae40e7d593c7914bf51880dfe87.jpg', // 70
  'com-irrd1': '19cfc57b94b49b3ebac00319a7b7a0f0.hdr', // 71
  'com-irrd0': '819e348970711b27f3ad5f5ffeeac62e.hdr', // 72
  'carpet-tiled': '154a31248c69da93379562cbf6763238.jpg', // 73
  'carpet-overlay': '1d6ef5b7e6c568c14684b0458ea0f5f4.png', // 74
  'carpet-normal': 'd9ffaafe595fd0df1c3eb7f32b7ece5a.jpg', // 75
  'carpet-light': 'dbbde6970d29f635825a2403197b8699.jpg', // 76
  'ball-ref-g8.rad': 'b5198a9d33ee6ddd70a2b62c32cbc866.hdr', // 77
  'ball-ao-new': 'bccbcdf0859ab8fd3ba7f7adac09c284.png', // 78
} as const;

export type ManifestKey = keyof typeof MANIFEST;

/** 取 A 类资源 URL */
export function textureUrl(key: ManifestKey): string {
  return `${TEXTURES}/${MANIFEST[key]}`;
}

/**
 * 取 HDR 环境贴图 URL。
 *
 * ⚠️ HDR **不在** `/textures/` 下：原版把它们放在 CDN 的另一个目录，
 *    本工程对应 `assets/hdr/`（`vite.config.ts` 的 `URL_PREFIXES` 映射 `/hdr/`）。
 *    用 `textureUrl` 取 `.hdr` 会 404。
 */
export function hdrUrl(key: ManifestKey): string {
  return `${HDR}/${MANIFEST[key]}`;
}

/** babylon 场景模型（A 类，但为 .babylon 文件） */
export const MAIN_SCENE_URL = `${BABYLON}/${MANIFEST.model}`;
export const STICK_SCENE_URL = `${BABYLON}/${MANIFEST['stickAlpha.model']}`;

/**
 * B 类：babylon 场景内的裸名纹理。
 *
 * BabylonJS 按**场景文件同目录**拼接相对路径，所以它们与 .babylon 同处 `/babylon/`。
 * 来源：docs/02 §3（8 项，全部已获取）
 */
export const BABYLON_TEXTURES = {
  pillarsCom: `${BABYLON}/pillars-com.jpg`,
  itemsCom: `${BABYLON}/items-com.jpg`,
  roomCom: `${BABYLON}/room-com.jpg`,
  corridorCom: `${BABYLON}/corridor-com.jpg`,
  groundCom: `${BABYLON}/ground-com.jpg`,
  mainlightCom: `${BABYLON}/mainlight-com.jpg`,
  pocketNormal: `${BABYLON}/pocket-normal.jpg`,
  rgbnt: `${BABYLON}/rgbnt.png`,
} as const;

/** C 类：自定义 GLSL 着色器（接入方式见 docs/05 §5） */
export const SHADER_URLS = {
  planebatch: `${SHADERS}/planebatch`,
  powerview: `${SHADERS}/powerview`,
} as const;

/** C 类：物理碰撞网格定义（docs/03、docs/07 §3.3） */
export const COLLISION_MESH_URL = `${CONFIG}/tiger-club-sno-rgb.json`;

/** 页面级资源（原 index.html / index.js 直接引用） */
export const PAGE_ASSETS = {
  loadingIcon: '/page/19fde9655ac9e264f1555d6fdd06c7be.png',
  posterBackground: '/page/71d7e9a206dbcc1777cadd7484cc700e.jpg',
} as const;

/** 服务器路径前缀（原版为 CDN 根，这里同源） */
export const ASSET_BASE = '';
