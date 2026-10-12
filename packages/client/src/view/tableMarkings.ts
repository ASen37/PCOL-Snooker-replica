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
 * ⚠️ **第二十轮（2026-11）修订**：初版这里写的是「核心 ~11 mm、含软边 ~21 mm」，
 * 那是用一张**手抄的相机观测表**把像素换算成毫米得到的，而表里「黑球」那一项
 * 与其他 5 颗球**自相矛盾（差 52 px）**⇒ 相机模型偏差导致毫米换算整体偏大。
 *
 * 改用**确定性**的机位（原版 config 的 `defCam`：`eye = (−3.1775, 1.7, 0)`、
 * `lockedTarget = (0, 0.93625, 0)`、`fov = 0.88`，线上实测确认）重新量：
 *
 * | 口径 | 原版 | 本工程（改前 12 mm） | 工具 |
 * |---|---|---|---|
 * | 贴图 texel | 开球线 = 第 y=802 行、**alpha 恰 13**、相邻 texel **全 0**（硬边 1 texel） | —— | `tools/_ov_line.py` |
 * | texel → 毫米 | 该行横跨 512 texel ↔ 1.794 m ⇒ **3.504 mm/texel** | —— | 同上 |
 * | 屏幕等效宽度 | **1.68 px** | 2.76 px | `tools/mark_baulk.py` |
 * | 屏幕 FWHM | **1 px** | 2 px | 同上 |
 * | 线峰值 RGB | (54.6, 105.0, 61.4) | (50.7, 101.2, 57.6) | 同上 |
 *
 * 解 `out = cloth·(1−a) + V·a` 得 `V ≈ 151`、`a ≈ 0.219`（屏幕空间口径）。
 *
 * ## 四、第二十轮改了什么（主人报「线太浅、太宽」）
 *
 * ⚠️ **测量的结论和「浅」相反**：改前的线**比原版还亮 3~4 个灰阶**
 * （峰值超额 20.3 vs 原版 17.3）。主人看到的「浅」其实是「摊得太开」：
 * 同一份亮度摊在 1.6 倍的像素上（等效宽度 2.76 px vs 1.68 px），于是又宽又虚。
 *
 * | 项 | 改前 | 改后 | 理由 |
 * |---|---|---|---|
 * | 线宽 | 12 mm 硬边 | **9 mm（含软边，核心 4.5 mm）** | 原版 1 texel = 3.5 mm |
 * | 边缘 | 硬边 + MSAA | **核心实心 + 两侧平滑渐隐** | 复刻原版的屏幕剖面 |
 * | α | 0.219 | **0.40** | 收窄后峰值变暗，按屏幕像素实测标定 |
 * | 颜色 `V` | 0.592 | **不动** | 亮度差异来自 α 与覆盖率 |
 *
 * 最终同机位实测（中位数）：峰值超额 本工程 (24.3, 12.7, 22.7) vs 原版 (24.0, 14.8, 22.3)；
 * 等效宽度 2.14 px vs 原版 1.22 px（**仍宽 0.9 px，是已知残留**）。
 *
 * ⚠️ **第二十一轮试过「第三条路」（把 `carpet-overlay` 当贴花源贴图，
 * 让线宽/软边/球位点全部逐字来自原版那张图）**：**取证成功、材质通路失败**，
 * 按「做不到就回退」保留本几何软边版。见下面两节 ——
 * 它们是**给后来者的路标**，比结论本身更有价值。
 *
 * ---
 *
 * ## 五、`carpet-overlay` 的 **texel ↔ 世界** 映射（已反解，将来可直接用）
 *
 * 若将来改走 `OVERLAY_TEXTURE_ENABLED` 正路（在 `view/tableMaterials.ts`，
 * 本模块不能改），这张映射可以直接拿去用，不必重做取证。
 *
 * 实测口径（`tools/texture_pixels.py` 逐像素读 PNG，行号 0 = PNG 顶行）：
 *
 * | 特征 | texel 坐标 | 世界坐标 |
 * |---|---|---|
 * | 开球线 | **整行 y = 802**（1 texel 粗，上下相邻行全 0） | x = −1.04 |
 * | 黑球球位点方块（4×4） | y = 112..115（中心 113.5），x = 260..263 | (1.42, 0) |
 * | 粉球球位点方块 | y = 268..271（中心 269.5） | (0.86, 0) |
 * | 蓝球球位点方块 | y = 510..513（中心 511.5） | (0, 0) |
 * | D 弧弦两端 | x = 180.5 / 343.5（`u` 轴） | z = ∓0.29 |
 * | D 弧顶点 | y = 882 | x = −1.33 |
 *
 * **拟合结果（5 个锚点最小二乘，残差全部 < 2.5 mm）**：
 * ```
 * row(x) = 510.8217 − 279.9055 · x      // 世界 x → PNG 行号
 * col(z) = 262 + z / 0.00356            // 世界 z → PNG 列号
 * ⇒ x 方向 3.573 mm/texel，z 方向 3.56 mm/texel   （**各向异性**，差 0.4%）
 * ⇒ UV = (col/1024, row/1024)
 * ```
 * ⚠️ 这张贴图里 D 弧的形状**完全正确**（弦 166 texel、深度 80 texel ⇒ 弦长 = 2×深度，
 * 对应 R = 0.29），所以映射可信。
 *
 * ---
 *
 * ## 六、⚠️ 已知尝试与失败原因（**别人会重复踩的坑，务必先读这段**）
 *
 * 下面 4 个坑都在这条路上实际踩过。它们**不是**「Babylon 难」，
 * 而是 `StandardMaterial` + `disableLighting` 这条通路的固有语义。
 *
 * ### 坑 1：`disableLighting = true` 时**贴图 RGB 完全不参与**颜色
 * 片元着色器里 `baseColor = vec4(diffuseColor.rgb, diffuseColor.a)` ——
 * 与 `diffuseTexture` 的 RGB **无关**。受控实验（把材质参数与贴图 alpha 当自变量扫）：
 * ```
 * texRgb=255, texAlpha=255/128/98, matAlpha=1.0  → 屏幕像素都是 (255,255,255)
 * texRgb=255, matAlpha=0.5（texAlpha 255/128）   → 屏幕像素都是 (142,172,146)
 * ```
 * alpha 换了三轮，屏幕**逐像素不变**。
 * ⇒ **颜色必须放 `emissiveColor`**（本版就是这么做的：`diffuseColor` 压黑 +
 * `emissiveColor = MARKING_COLOR` + `diffuseTexture` 只提供 alpha）。
 * 这也解释了为什么「贴图的线颜色（纯白）」拿不到。
 *
 * ### 坑 2：`alphaCutOff = 0` 会让**整块网格变不透明**
 * 着色器里 `alpha = clamp((a − alphaCutOff) / max(1e-6, 1 − alphaCutOff), 0, 1)`。
 * `alphaCutOff = 0` ⇒ `alpha = clamp(a / 1e-6) = 1` ⇒ 整个 quad 盖住台呢
 * （症状：play area 变成一整块纯黑/纯 emissive 色）。
 * ⇒ **要么保持默认 0.4 以上，要么干脆不依赖贴图 alpha**。本版走的是后者。
 *
 * ### 坑 3：`new DynamicTexture(name, options, scene, generateMipMaps, X)` 的第 5 参是 `format`，不是 `samplingMode`
 * 3.2.0 的 d.ts：`constructor(name, options, scene, generateMipMaps, samplingMode?, format?)`。
 * 把 `BILINEAR_SAMPLINGMODE`（= 2）当第 5 参传进去 ⇒ `format = 2`（BGRA）
 * ⇒ 上传时通道错位、**整张贴图变黑**。
 *
 * ### 坑 4：`emissiveTexture` + `useEmissiveAsIllumination` 的行为在「热插拔」与「源码启动」下不一致
 * 同一个材质配置，在页面里运行期换贴图能出正确颜色，
 * 写进源码在启动时建同样的东西却给出完全不同的结果（同一组 emissive 从
 * 超额 (24,15,22) 变成 (61,61,61) 且近似全黑）。
 * ⇒ **不要指望这条路可复现**；要用贴图 alpha 就得走 `opacityTexture` 或
 * 让 `OVERLAY_TEXTURE_ENABLED` 在台呢着色器里做（那才是原版的做法）。
 *
 * ### 还有一个数值结论（很有用）
 * `carpet-overlay` 里台面标记的 **alpha 只有 13/255 = 0.051**，而屏幕需要的
 * 混合系数 k ≈ 0.219 ⇒ **差 4.3 倍**。而 `Texture.level` 在 3.2 里**只乘 RGB、不乘 alpha**，
 * `material.alpha` 又被夹在 `[0, 1]` ⇒ **单靠材质旋钮补不上这 4.3 倍**。
 * 原版是靠着色器里的 `overlayTexture.a × vDiffuseOverlayInfos.y` 那个
 * `level`（≈ 4~9 量级）补的 —— 也就是说 **这条路的成败取决于那个乘法，
 * 它在 `tableMaterials.ts` / `PcolCarpetMaterial.ts` 里，不在本模块能碰的范围**。
 *
 * ⚠️ 第二十一轮实测过的「1 texel 贴花」宽度确实到位（等效 1.00~1.05 px），
 * 但如果 alpha 补不上 4.3 倍，峰值就只有目标的 ~1/5（实测超额 (17,−6,14)
 * vs 目标 (24,15,22)），**宽度达标而颜色不达标**，所以没有采用。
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
 * 线的**总宽度**（米）—— 含两侧软边；核心实心区见 `MARKING_LINE_CORE_FRACTION`。
 *
 * ## 这个数是怎么定下来的（第二十轮，2026-11）
 *
 * 两条**互相独立**的证据都指向「原版线比 12 mm 窄得多」：
 *
 * 1. **贴图 texel 反推**：原版的线烘在 `carpet-overlay`（1024×1024）里，
 *    实测开球线就是 **贴图第 y=802 那一行、alpha 恰好 13、上下相邻 texel 全 0**
 *    （`tools/_ov_line.py`）—— 也就是**硬边 1 texel**，没有 alpha 渐变。
 *    而该行横跨 512 texel 对应世界 1.794 m ⇒ **1 texel = 3.504 mm**。
 * 2. **同机位屏幕剖面**：用原版 config 默认机位量屏幕剖面，原版线在屏幕上
 *    是 **1 px 实心**（等效宽度 1.68 px），改前是 **2 px**（2.76 px）。
 *
 * ## 最终取 **9 mm** 是怎么定的
 *
 * 纯按物理宽度应该取 3.5 mm，但屏幕上 1 px = 2.32 mm ⇒ 3.5 mm 只有 1.5 px，
 * 抗锯齿下会过锐并随相机距离闪烁。所以**以屏幕实测为准迭代**：
 *
 * | 线宽 | 屏幕等效宽度 | 峰值超额 R | 结论 |
 * |---|---|---|---|
 * | 12 mm（改前，硬边） | 2.76 px | 20.3 | 太宽、太散 |
 * | 7 mm | 2.4 px | 13.9 | 变暗了（「浅」） |
 * | 5 mm | 2.4 px | 9.3 | 更暗 |
 * | **9 mm** | **2.14 px** | **24.3** | 与原版峰值一致 |
 *
 * 为什么「收窄反而更暗」：屏幕只有 3 px 的跨度，线窄到一定程度后
 * **没有任何一个像素被完全覆盖**，峰值随之下降。
 *
 * ⚠️ **残留**：等效宽度仍比原版宽 ~0.9 px（原版是贴图 1 texel + 纹理过滤，
 * 天然的「一像素亮线 + 软尾」，几何四边形做不出完全一样的剖面）。
 */
export const MARKING_LINE_WIDTH = 0.009;

/**
 * 线的**核心实心区**占总宽度的比例（其余部分是两侧的软边渐变）。
 *
 * 原版是贴图 1 texel 的硬边 + 纹理放大过滤出的软边；本工程用
 * 「核心 + 对称渐变」在几何上复刻同一个屏幕剖面：
 * ```
 * |t| ≤ coreFraction        → alpha = 1（实心）
 * coreFraction < |t| ≤ 1    → alpha 从 1 平滑降到 0
 * ```
 * 0.5 ⇒ 总宽 9 mm 里 **4.5 mm 实心**、两侧各 2.25 mm 渐变。
 */
export const MARKING_LINE_CORE_FRACTION = 0.5;

/** 软边的平滑指数。1 = 线性；2 = 平滑起步（观感更接近纹理过滤）。取 2。 */
export const MARKING_LINE_SOFT_EXPONENT = 2;

/**
 * 球位点半径（米）。
 *
 * overlay 里球位点那块斑的包围盒实测 Δx = Δz = 10.7 mm（含软边），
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
 * 而 `TableInner` 顶面实测 y = 0.8789，所以实际离台呢 **1.9 mm**。
 */
export const MARKING_Y_OFFSET = 0.0008;

/**
 * 标记的颜色（中性灰，**直接就是屏幕空间的目标值**）。
 *
 * 由原版基准截图的线法向剖面反解：`out = cloth·(1−a) + V·a`，三通道解得
 * V ≈ 151/255 = **0.592**。材质是 `disableLighting` + `emissiveColor` 的
 * **无光照**材质，所以这个值会原样进入帧缓冲。
 */
export const MARKING_COLOR: readonly [number, number, number] = [0.592, 0.592, 0.592];

/**
 * 标记的屏幕空间混合系数。
 *
 * ## 第二十二轮（2026-11）从 0.40 改成 0.26 —— 用**同机位实测**标定
 *
 * 本轮终于有了可复现的对照口径（`tools/marking_profile.py`）：把原版基准截图的
 * 拟合机位（`tools/reference_camera_fit.py`，RMS 10.7 px）复现到本工程，
 * 两张图做**同口径的竖直剖面**，并用**两侧线性去趋势**扣掉台呢的背景梯度。
 *
 * | 量 | 原版基准截图 | 本工程（α=0.40） | 本工程（α=0.26） |
 * |---|---|---|---|
 * | 峰值超额（中位） | **16.2** | 25.0 | 见下表复测 |
 * | 等效宽度 | **3.2 px** | 2.8 px | 同档 |
 * | FWHM | 2 px | 2 px | 同档 |
 *
 * ⇒ 宽度已经同档，**亮度偏高约 1.54 倍**（25.0 / 16.2），所以 α 按同一比例降：
 * `0.40 × (16.2 / 25.0) = 0.259` → 取 **0.26**。
 *
 * ⚠️ **与原版做法的关系**（见 `tableMaterials.ts` 的 `OVERLAY_TEXTURE_ENABLED`）：
 * 原版线上那段 `#ifdef DIFFUSEOVERLAY` **根本没编译**，而且贴图里开球线的
 * alpha 只有 13/255（混合系数上限 ≈0.051）。所以本工程这条线**比原版贴图做法亮得多**，
 * 这是**有意**的（主人 2026-11 的决定：保留几何标记，按**基准截图**对齐而不是按贴图）。
 *
 * 历史（保留，说明这个数是迭代出来的）：
 *
 * | 线宽 / α | 峰值超额 R | 等效宽度 | 结论 |
 * |---|---|---|---|
 * | 12 mm / 0.219（改前） | 20.3 | 2.76 px | 太宽、太散 |
 * | 9 mm / 0.30 | 18.3 | 2.19 px | —— |
 * | 9 mm / 0.40 | 24.3 | 2.14 px | 与原版峰值「看着一致」（当时的尺子不同口径） |
 * | **9 mm / 0.26** | **本轮实测** | —— | 按同机位同口径对齐 |
 *
 * ⚠️ 不能再往上加：**α = 1.0 时这块网格会整个消失**
 * （Babylon 3.2 的 `StandardMaterial` 在 `alpha === 1` 时把它当不透明处理，
 * 而 `diffuseColor` 已被压成黑、`emissiveColor` 又被贴图的 alpha 调制 ⇒ 全黑被剔除）。
 */
export const MARKING_ALPHA = 0.26;

/** D 弧的细分段数（半圆；半径 0.29 → 每段 14 mm，弓高误差 0.09 mm） */
export const D_ARC_SEGMENTS = 64;

/** 球位点圆的细分段数 */
export const SPOT_SEGMENTS = 16;

/** 渐变贴图的宽度（像素） */
export const MARKING_GRADIENT_TEXELS = 32;

// ---------------------------------------------------------------- 纯几何

/** 一块只有位置与索引的平面几何（y 恒为 0，由网格自己抬到台面高度） */
export interface MarkingGeometry {
  /** 顶点位置，`[x, y, z]` 三元组平铺 */
  readonly positions: number[];
  /** 三角形索引 */
  readonly indices: number[];
}

/** 一块只有位置、UV 与索引的平面几何（y 恒为 0，由网格自己抬到台面高度） */
export interface MarkingGeometry {
  /** 顶点位置，`[x, y, z]` 三元组平铺 */
  readonly positions: number[];
  /** 顶点 UV，`[u, v]` 二元组平铺 —— **u 是「横向位置」**，用来采样软边渐变 */
  readonly uvs: number[];
  /** 三角形索引 */
  readonly indices: number[];
}

/**
 * **线宽剖面的 alpha 分布**（纯函数，线宽 / 软边分布的全部逻辑都在这里，可单测）。 @param t 横向归一化位置，`t = 0` 是线的**中心**，`|t| = 1` 是线的**外沿**
 * @param coreFraction 核心实心区占总宽的比例（0..1）
 * @param exponent 软边平滑指数（≥1；1 = 线性）
 * @returns `[0, 1]` 的 alpha 系数：1 = 完全不透明，0 = 完全透明
 *
 * 形状：
 * ```
 * |t| ≤ coreFraction        → 1
 * coreFraction < |t| ≤ 1    → (1 − s)^exponent ，s = (|t| − core)/(1 − core)
 * |t| > 1                   → 0
 * ```
 */
export function markingLineAlpha(
  t: number,
  coreFraction: number = MARKING_LINE_CORE_FRACTION,
  exponent: number = MARKING_LINE_SOFT_EXPONENT,
): number {
  if (!Number.isFinite(t)) return 0;
  if (!(coreFraction >= 0 && coreFraction <= 1)) {
    throw new Error(`核心占比必须在 [0,1]，收到 ${coreFraction}`);
  }
  if (!(exponent >= 1)) throw new Error(`软边指数必须 ≥ 1，收到 ${exponent}`);
  const a = Math.abs(t);
  if (a <= coreFraction) return 1;
  if (a >= 1) return 0;
  if (coreFraction >= 1) return 1;
  const s = (a - coreFraction) / (1 - coreFraction);
  return Math.pow(1 - s, exponent);
}

/** 把 `t ∈ [−1, 1]` 映射到 UV 的 u（`u = 0.5 + t/2`），并夹到 `[0, 1]` */
export function tToU(t: number): number {
  return Math.min(1, Math.max(0, 0.5 + t / 2));
}

/**
 * 渐变贴图的**像素内容生成**（纯函数：返回归一化数组，真正建贴图的代码只做搬运）。
 *
 * 第 i 个 texel 的中心位于 `t = 2·(i + 0.5)/n − 1`（texel 中心约定）。
 * `u = 0` 与 `u = 1` 两端的 texel 因此**不是** 0 而是 `alpha(±(1 − 1/n))` ——
 * 这是**故意**的：纹理采样在边界会 clamp，若两端强行置 0，线在 `|t| = 1` 附近
 * 会多出一条比设计更硬的台阶。真正的「到边为 0」由几何宽度决定。
 *
 * @returns `[r, g, b, a]` 依次平铺，长度 `texels * 4`；`r=g=b=1`
 */
export function gradientStripPixels(
  texels: number = MARKING_GRADIENT_TEXELS,
  coreFraction: number = MARKING_LINE_CORE_FRACTION,
  exponent: number = MARKING_LINE_SOFT_EXPONENT,
): number[] {
  if (!Number.isInteger(texels) || texels < 4) {
    throw new Error(`渐变 texel 数必须是 ≥ 4 的整数，收到 ${texels}`);
  }
  const out: number[] = new Array<number>(texels * 4);
  for (let i = 0; i < texels; i++) {
    const t = (2 * (i + 0.5)) / texels - 1;
    const a = markingLineAlpha(t, coreFraction, exponent);
    out[i * 4] = 1;
    out[i * 4 + 1] = 1;
    out[i * 4 + 2] = 1;
    out[i * 4 + 3] = a;
  }
  return out;
}

/**
 * 一条沿给定方向铺开的**带软边长条**（开球线与 D 弧共用同一个生成器）。
 *
 * 顶点布局：第 i 个横截面上两个顶点 = `[t = −1, t = +1]`
 * （即 `2i` 是「−侧」、`2i + 1` 是「+侧」），UV 的 `u` 分别是 0 与 1。
 *
 * @param stations 横截面的**中心点**（世界 x/z）
 * @param normals  每个横截面的**单位法向**（世界 x/z，指向「+侧」）
 * @param width    总宽度（米，含软边）
 */
export function softEdgeStrip(
  stations: readonly (readonly [number, number])[],
  normals: readonly (readonly [number, number])[],
  width: number = MARKING_LINE_WIDTH,
): MarkingGeometry {
  if (!(width > 0)) throw new Error(`线宽必须为正，收到 ${width}`);
  if (stations.length !== normals.length) {
    throw new Error(`站点数 ${stations.length} 与法向数 ${normals.length} 不一致`);
  }
  if (stations.length < 2) throw new Error(`长条至少需要 2 个横截面，收到 ${stations.length}`);
  const half = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < stations.length; i++) {
    const [cx, cz] = stations[i];
    const [nx, nz] = normals[i];
    const len = Math.hypot(nx, nz);
    if (!(len > 0)) throw new Error(`第 ${i} 个法向是零向量`);
    const ux = nx / len;
    const uz = nz / len;
    positions.push(cx - ux * half, 0, cz - uz * half);
    uvs.push(0, i / (stations.length - 1));
    positions.push(cx + ux * half, 0, cz + uz * half);
    uvs.push(1, i / (stations.length - 1));
  }
  const indices: number[] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = 2 * i;
    indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  return { positions, uvs, indices };
}

/**
 * **开球线**（= D 的直径线）：一条沿 z 铺开、法向为 +x 的软边长条。
 *
 * 世界几何不变：`x = BAULK_LINE_X`（−1.04），`z ∈ ±BAULK_LINE_HALF_LENGTH`。
 */
export function baulkLineStrip(width: number = MARKING_LINE_WIDTH): MarkingGeometry {
  const z0 = -BAULK_LINE_HALF_LENGTH;
  const z1 = BAULK_LINE_HALF_LENGTH;
  return softEdgeStrip(
    [
      [BAULK_LINE_X, z0],
      [BAULK_LINE_X, z1],
    ],
    [
      [1, 0],
      [1, 0],
    ],
    width,
  );
}

/**
 * **D 形弧**：半圆环带（`segments` 个四边形），带软边。
 *
 * 参数化：`p(θ) = (cx − r·cosθ, cz + r·sinθ)`，θ 从 −π/2 扫到 +π/2。
 * - θ = 0 ⇒ `(cx − r, cz)` = 弧顶（朝 −x）
 * - θ = ±π/2 ⇒ `(cx, cz ± r)` = 直径两端（正好是黄/绿球球位）
 */
export function dArcStrip(
  segments: number = D_ARC_SEGMENTS,
  width: number = MARKING_LINE_WIDTH,
): MarkingGeometry {
  if (!Number.isInteger(segments) || segments < 2) {
    throw new Error(`D 弧段数必须是 ≥ 2 的整数，收到 ${segments}`);
  }
  if (!(width > 0)) throw new Error(`D 弧宽度必须为正，收到 ${width}`);
  const stations: [number, number][] = [];
  const normals: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = -Math.PI / 2 + (Math.PI * i) / segments;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    stations.push([D_AREA_CENTRE.x - D_RADIUS * c, D_AREA_CENTRE.z + D_RADIUS * s]);
    // 径向朝外 = (−cosθ, +sinθ)，即「+侧」在弧的外圈
    normals.push([-c, s]);
  }
  return softEdgeStrip(stations, normals, width);
}

/**
 * **球位点**：一个带软边的圆盘。
 *
 * UV 用「从圆心向外的径向参数」`u = 0.5 + (r/R)/2` ⇒ 贴图中心（u = 0.5）
 * 落在圆心，边缘 u = 1 渐隐。用分段环（而不是三角扇）才能让 u 沿半径变化。
 */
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
  const positions: number[] = [];
  const uvs: number[] = [];
  // 中心点 + 外圈
  positions.push(cx, 0, cz);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < segments; i++) {
    const a = (2 * Math.PI * i) / segments;
    positions.push(cx + radius * Math.cos(a), 0, cz + radius * Math.sin(a));
    uvs.push(1, 0.5);
  }
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    indices.push(0, 1 + i, 1 + ((i + 1) % segments));
  }
  return { positions, uvs, indices };
}

/** 把若干块几何拼成一块（索引整体平移） */
export function mergeGeometry(parts: readonly MarkingGeometry[]): MarkingGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const part of parts) {
    const n = part.positions.length / 3;
    if (part.uvs.length !== n * 2) {
      throw new Error(`几何的 UV 数 (${part.uvs.length}) 与顶点数 (${n}) 不匹配`);
    }
    positions.push(...part.positions);
    uvs.push(...part.uvs);
    for (const idx of part.indices) indices.push(idx + base);
    base += n;
  }
  return { positions, uvs, indices };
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
  const parts: MarkingGeometry[] = [baulkLineStrip(), dArcStrip()];
  if (withSpots) {
    for (const s of markingSpots()) parts.push(spotDisc(s.x, s.z));
  }
  return mergeGeometry(parts);
}

/** 网格 / 材质名（自检探针按名字找它们） */
export const MARKING_MESH_NAME = 'table-markings';
export const MARKING_MATERIAL_NAME = 'table-markings-mat';

/** 软边渐变贴图的名字（自检探针按名字找它） */
export const MARKING_GRADIENT_TEXTURE_NAME = 'table-markings-gradient';

// ---------------------------------------------------------------- Babylon

/**
 * 建**软边渐变贴图**。横向（u）是 alpha 渐变，纵向（v）每一行都相同。
 *
 * - 颜色通道全 255（配合 `diffuseColor = 黑` 被压掉，只剩 alpha 起作用）；
 * - alpha 通道 = `gradientStripPixels()`（**纯函数**，单测覆盖）；
 * - `wrapU = CLAMP`（两端夹住，不要重复）；
 * - `hasAlpha = true`；
 * - 建完**不再写**（静态贴图，不走每帧上传）。
 *
 * ⚠️ **两个踩过的坑，都写下来**：
 *
 * 1. 必须设 `hasAlpha`：Babylon 3.2 的 `StandardMaterial` 只有在
 *    `diffuseTexture.hasAlpha`（或挂了 `opacityTexture`）时才把贴图 alpha
 *    并入最终透明度。
 * 2. **不能做成 `N × 1`**：`DynamicTexture` 默认 `TRILINEAR_SAMPLINGMODE`，
 *    会为 1 px 高的贴图生成 mipmap，而 mip 最低层是 1×1 ——
 *    采样被混到低层，**整条线的峰值 alpha 被拉低、边缘被糊宽**。
 *    实测：`N × 1` 时线峰值超额从 20 掉到 13.9、等效宽度反而变大，
 *    正好把「又浅又宽」复现了一遍。
 *    ⇒ 做成 `N × N`（各行相同）+ `BILINEAR` + `update(false)`，只采 mip 第 0 层。
 *
 * ⚠️ 另有一个**不生效但必须知道**的坑：`alphaCutOff = 0` 时
 * `default.fragment.fx` 里 `alpha = clamp((a − 0) / max(1e-6, 1 − 0)) = 1`，
 * 会让整块网格变成**不透明**（把台呢整片盖住）。本版靠
 * `material.alpha = 0.4 < 1` 走透明混合，`alphaCutOff` 保持默认即可。
 */
export function createMarkingGradientTexture(
  scene: BabylonNS.Scene,
  texels: number = MARKING_GRADIENT_TEXELS,
): BabylonNS.DynamicTexture {
  // ⚠️ `samplingMode` 是**只读属性**，只能从构造函数第 5 个参数传进去。
  const texture = new BABYLON.DynamicTexture(
    MARKING_GRADIENT_TEXTURE_NAME,
    { width: texels, height: texels },
    scene,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  // Babylon 3.2 的 `DynamicTexture.getContext()` 声明就是 `CanvasRenderingContext2D`
  const ctx = texture.getContext();
  const image = ctx.createImageData(texels, texels);
  const px = gradientStripPixels(texels);
  for (let y = 0; y < texels; y++) {
    for (let x = 0; x < texels; x++) {
      const i = (y * texels + x) * 4;
      image.data[i] = Math.round(px[x * 4] * 255);
      image.data[i + 1] = Math.round(px[x * 4 + 1] * 255);
      image.data[i + 2] = Math.round(px[x * 4 + 2] * 255);
      image.data[i + 3] = Math.round(px[x * 4 + 3] * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  texture.update(false);            // `false` = 不生成 mipmap（理由见上面的 ⚠️ 第 2 条）
  texture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.hasAlpha = true;
  return texture;
}

export interface TableMarkings {
  readonly mesh: BabylonNS.Mesh;
  readonly material: BabylonNS.StandardMaterial;
  /** 软边渐变贴图（自检探针按名字找它；`dispose()` 会一并释放） */
  readonly gradient: BabylonNS.DynamicTexture;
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
 * - 材质 `alpha = 0.4 < 1` ⇒ Babylon 把它排进**透明 pass**，在台呢之后渲染；
 * - `backFaceCulling = false`：手工顶点数据的绕序不容易一眼看准，
 *   平躺的贴花从背面看也没有意义，关掉最稳；
 * - `disableLighting = true` + `diffuseColor = 黑` + `emissiveColor` + `diffuseTexture`：
 *   **屏幕结果 = emissiveColor × material.alpha × texture.alpha**
 *   —— 颜色来自 uniform、软边形状来自贴图的 alpha 通道。
 *   （`disableLighting` 下 `diffuseColor.rgb` 不参与，所以必须把颜色放 `emissiveColor`。）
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
  // UV 由几何给出：**u = 横向位置**（0 = −侧外沿、0.5 = 中心、1 = +侧外沿）
  data.uvs = geometry.uvs;
  data.applyToMesh(mesh);

  mesh.position = vec3(0, tableY + MARKING_Y_OFFSET, 0);
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  // 静态几何：世界矩阵算一次就冻住（省掉每帧的脏检查）
  mesh.freezeWorldMatrix();

  const material = new BABYLON.StandardMaterial(MARKING_MATERIAL_NAME, scene);
  material.disableLighting = true;
  // 无光照时漫反射项不贡献颜色（默认 diffuseColor 是白色，必须显式压掉）
  material.diffuseColor = color3(0, 0, 0);
  material.ambientColor = color3(0, 0, 0);
  material.specularColor = color3(0, 0, 0);
  material.emissiveColor = color3(
    MARKING_COLOR[0],
    MARKING_COLOR[1],
    MARKING_COLOR[2],
  );
  const gradient = createMarkingGradientTexture(scene);
  material.diffuseTexture = gradient;
  material.alpha = MARKING_ALPHA;
  material.backFaceCulling = false;
  mesh.material = material;

  return {
    mesh,
    material,
    gradient,
    geometry,
    dispose(): void {
      mesh.dispose();
      material.dispose();
      gradient.dispose();
    },
  };
}
