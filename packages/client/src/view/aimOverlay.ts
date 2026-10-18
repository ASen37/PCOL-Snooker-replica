/**
 * 瞄准辅助线（**原版贴图平面**复刻：`table-ui` 图集的 `gs1` / `gs2` / `gs3` 三帧）。
 *
 * ## 一、原版是怎么画的（`reverse/bundles/1.chunk.js`，2026-10 核对）
 *
 * 瞄准线是 `gunsight`（类 `vt`，@29809），它是 `table2d` 批处理网格的子节点，
 * 由 **5 段**组成（构造函数 @29883，逐字）：
 *
 * ```js
 * constructor(t /* table2d *\/, e = 1e-4 /* 顶点抬升 *\/) {
 *   const i = H.WHITE, s = H.YELLOW;
 *   let n = this.createLineSeg(e, "gs2", !0),                                  // [0] 母球路线（带尾帽）
 *       r = it.createPlane("gs1", !1, 1, 1, i[0], i[1], i[2], 0, e, 0),        // [1] 幽灵球（第一次撞击点）
 *       a = this.createLineSeg(e, "gs2", !1),                                  // [2] 母球撞后路线
 *       o = it.createPlane("gs1", !1, 1, 1, i[0], i[1], i[2], 0, e, 0),        // [3] 目标球幽灵（p2）
 *       l = this.createLineSeg(e, "gs3", !1);                                  // [4] 目标球路线
 *   n.zIndex = -10; a.zIndex = -10; l.zIndex = -10; r.zIndex = -10; o.zIndex = 10;
 *   vt.setAlphaMode(n, gt.GRADIENT); vt.setAlphaMode(a, gt.GRADIENT); vt.setAlphaMode(l, gt.GRADIENT);
 *   l.copyRGB(s[0], s[1], s[2]);                    // 第 5 段固定 YELLOW
 *   this.segments = [n, r, a, o, l]; this.segAlphas = [1, 0, 0, 0, 0];
 * }
 * ```
 *
 * ### 1.1 配色（原版 `H` 表 @10100，逐字）
 *
 * ```js
 * H.RED = [1, 80/255, 15/255]; H.BLUE = [32/255, 179/255, 1];
 * H.YELLOW = [237/255, 181/255, 30/255]; H.GREEN = [25/255, 205/255, 84/255];
 * H.WHITE = [218/255, 218/255, 218/255];
 * ```
 *
 * 所以**瞄准线本身是灰白色（218/255），不是蓝色**；只有第 [4] 段是黄色。
 * `setColorValid(2^targetNumber & ballOn)`（@31840）**只改第 [3] 段**
 * （p2 处的目标球幽灵）：合法 → `H.WHITE`，非法 → `H.RED`。
 * 第 [4] 段（目标球路线）**永远是黄色**，不随合法性变。
 *
 * ### 1.2 图集帧表（原版 `Q` @18473，逐字）
 *
 * ```js
 * var Q = { w:512, h:512, cache:{}, frames:{
 *   shadow:{x:43,y:307,w:162,h:162},
 *   gs1:{x:286,y:14,w:208,h:208},
 *   gs2:{x:148,y:12,w:125,h:176,headH:30},
 *   gs3:{x:12,y:12,w:125,h:176,headH:30},
 *   powerTrack:{x:12,y:200,w:16,h:40}, respot0:{…}, respot1:{…} },
 *   getUVs:function(t){ const s=512,n=512,r=i.x,a=i.y,o=i.w,l=i.h;
 *     e=[ r/s,(n-(a+l))/n, (r+o)/s,(n-(a+l))/n, (r+o)/s,(n-a)/n, r/s,(n-a)/n ]; … } }
 * ```
 *
 * 三帧的实际像素内容（用 playwright 读 `getImageData` 实测）：
 *
 * | 帧 | 内容 |
 * |---|---|
 * | `gs1` 208×208 | **白色圆环**：外圈 alpha=255，向内渐隐（半径约 0.46R 处已全透明），RGB 纯白 |
 * | `gs2` 125×176 | **带亮边的车道**：左右各 15px alpha=255 的亮边，中间 alpha=102（0.4）；上下各 30px（`headH`）是凹口端帽 |
 * | `gs3` 125×176 | **均匀半透明带**：alpha=153（0.6）铺满，无亮边；端帽形状与 gs2 相同 |
 *
 * ### 1.3 一条 strip 的顶点（`createLineSeg` @31918 + `setSegmentSize` @30001 + `setSegmentDistance` @30086）
 *
 * 每个顶点 6 个 float：`x, y, z, u, v, alpha`。`createLineSeg(frame, withEndCap)` 生成
 * **6 或 8 个顶点**（`withEndCap` 多一对尾帽顶点），位置先在 z=0，UV 直接烘死：
 *
 * ```
 * v0/v1: z=spacing                       uv = 帧**底边**   ← 段起点（靠近球的一侧）
 * v2/v3: z=spacing+headLen               uv = 距帧底 headH 处
 * v4/v5: z=spacing+distance(−headLen)    uv = 距帧顶 headH 处
 * v6/v7: z=spacing+distance              uv = 帧**顶边**   ← 只有 withEndCap 才有
 * 索引: [0,1,3, 0,3,2, 2,3,5, 2,5,4] (+ [4,5,7, 4,7,6])
 * ```
 *
 * 其中 `headLen = headH × width / 帧宽`（`setSegmentSize`：`n = e/2; r = s.headH*e/s.w`；
 * 注意它**永远查 `gs2` 的 headH**，哪怕这一段用的是 gs3——两帧的 headH/w 恰好都是 30/125）。
 * `setSegmentDistance` 的语义是「段占 `[spacing, spacing+distance]`」，所以
 * `syncPrediction` 传的是 `a − spacing`（`a` = 该段锚点到端点的世界距离）。
 *
 * ### 1.4 5 段的尺寸（`setRadius` @32315，逐字）
 *
 * ```js
 * setRadius(t){ vt.setPlaneSize(this.segments[1], 2*t), vt.setPlaneSize(this.segments[3], 2*t),
 *               vt.setSegmentSize(this.segments[0], t, t), vt.setSegmentSize(this.segments[2], t, t),
 *               vt.setSegmentSize(this.segments[4], .5*t, t) }
 * ```
 *
 * | 段 | 贴图 | 形状 | 宽度 | `spacing`（起点空档） |
 * |---|---|---|---|---|
 * | [0] 母球路线 | `gs2` | strip + 尾帽 | `R` | `R` |
 * | [1] 幽灵球 | `gs1` | `2R × 2R` 平面 | — | — |
 * | [2] 母球撞后 | `gs2` | strip | `R` | `R` |
 * | [3] 目标球幽灵 | `gs1` | `2R × 2R` 平面 | — | — |
 * | [4] 目标球路线 | `gs3` | strip | `0.5R` | `R` |
 *
 * ### 1.5 渐隐（`setAlphaMode` @30047）
 *
 * `gt.SOLID=0 / gt.GRADIENT=1`、`mt=[1,0]`、`yt=[4,5,6,7]`：
 * `setVerticesAlphas([4,5,6,7], mt[mode])` ⇒ **GRADIENT 把远端顶点(4..7)的 alpha 设成 0**。
 * 三段 strip **全部**是 GRADIENT ⇒ 线从近端到远端渐隐（所以 [2]/[4] 不需要尾帽）。
 *
 * ### 1.6 🔴 第 [4] 段的「轨迹范围」＝ `setSegmentOpen`（@30062，逐字）
 *
 * 主人说的「目标球的移动有一个轨迹范围」就是它——**不是贴图，而是把 strip 的顶点
 * 沿长度线性张开成一个扇形**：
 *
 * ```js
 * setSegmentOpen(t, e){                    // e = 张开系数
 *   let i = t.distance, s = t.ow, n = .5*s, r = (i - s) * e * 2.8, a = t.v32, o = a[2];
 *   r < 0 && (r = 0);
 *   for (let t = 1, e = a.length/12; t !== e; ++t)
 *     l = (a[12*t+2] - o) / i * r, a[12*t] = -n - l, a[12*t+6] = n + l;
 * }
 * ```
 * 而 `syncPrediction` 末行给出的系数是：
 *
 * ```js
 * vt.setSegmentOpen(u, 1 - Vector2.Dot(l.getOrientation2D(), u.getOrientation2D()))
 * ```
 *
 * 即 **`open = 1 − cos(母球方向, 目标球方向)`**：
 *
 * - **正半球（切角 0°）** → `open = 0` → **完全不张开**（细带）；
 * - **切角 45°** → `open ≈ 0.293`；**切角 90°（极限薄球）** → `open ≈ 1`。
 *
 * 张开量 = `(distance − width) × open × 2.8`，从近端 0 线性长到远端最大。
 * 因为 `distance = min(0.5·targetVSq, 0.4)` 本身也随切角变小（薄球时目标球几乎不动），
 * 两者相乘让扇形半宽始终落在几十厘米量级——**这就是原版那条会张开的黄色扇形**。
 *
 * ### 1.7 `syncPrediction`（@32697）
 *
 * 见 `computeAimSegments()` 的逐步注释（逐字照抄，含 `p = .5·|cue−p1|²` 这种
 * 「平方量 + 速度平方」的原版口径，以及「母球行程 < 2R 时改用 `impactV1` 定方向」的兜底）。
 *
 * ### 1.9 🔴 整条准星的 alpha 门控 ＝ `_onStickRendered`（**问题 A 的答案**）
 *
 * 主人报的「球杆还没落下，瞄准线已经出来了」在原版**是被门控住的**，
 * 而且门控它的**不是** `_tipMotion.isReady()`（见 1.10），是这一行（@157612，逐字）：
 *
 * ```js
 * _onStickRendered() {
 *   let t = this._gView.powerUI, e = this._gView.gunsight,
 *       i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
 *   i = i > .8 ? (i - .8) / .2 : 0;
 *   t.autoAlpha = i, e.alpha = .6 * i, …
 * }
 * ```
 *
 * 三个量的口径（都已在包里核对）：
 *
 * | 量 | 出处 | 值 |
 * |---|---|---|
 * | `_stateTransitionTween` | @116128 `(new W).resetBase(q.Power1.easeInOut, 1.2)` | 1.2 s 补间 |
 * | `renderedRatio` | @13426 `this.render(this.ease(this.uneaseRenderedRatio))` | **缓动后**比例 |
 * | `uneaseRenderedRatio` | 同上 | **线性**比例（= 原版 `stateRatio`） |
 * | `_uiFactor` | @156957 `syncTipMotion(t){… this._uiFactor = t.pullbackProgress}` | 出杆动画进度 |
 * | `q.Power1.easeInOut` | @10341 `t<.5 ? 2*t*t : 4*t-2*t*t-1` | 二次缓入缓出 |
 *
 * 所以 **`gunsight.alpha = 0.6 × ramp`**，而
 * `ramp = clamp(((1−pullback)·eased − 0.8) / 0.2, 0, 1)`：
 * **瞄准线在「缓动后比例 ≤ 0.8」时 alpha 恒为 0**，只在补间最后 20% 里淡入。
 * 解 `Power1.easeInOut(t) = 0.8` 得 `t = 1 − √0.1 ≈ 0.6838`
 * ⇒ 1.2 s 补间里**前 ~0.82 s 完全不画**，最后 ~0.38 s 淡入到 0.6。
 *
 * ⚠️ 注意这里用的是**缓动后**比例（原版 `stateRatio` 是**未缓动**的线性值，
 * 见 @115676 的 `get stateRatio(){return this._stateTransitionTween.uneaseRenderedRatio}`，
 * 而 `Ei.syncPersonCtl` 喂给球杆姿态混合的正是这个线性值）。
 * 两者不能混用：球杆姿势用线性比例（本工程 `stick.render({stateRatio: fpc.aimTransition})` ✓），
 * 准星 alpha 用缓动后比例。
 *
 * ### 1.10 关于 `_tipMotion.isReady()`（**它不是可见性门控**）
 *
 * @132050 的原文是：
 * ```js
 * s.state === Ni.STATE_AIM && 0 !== s.nPhysicsChanged && this._tipMotion.isReady() &&
 *   (s.nPhysicsChanged = 0, t = i.predict(s.getStrokeVars(), 1.6),
 *    e.gunsight.syncPrediction(t, this._model.getContext("ballOn"), 1.6))
 * ```
 * 而 `isReady()` 的定义（@124226，逐字）是：
 * ```js
 * isReady(){ return !this._needsUpdate && 0 === this._pullbackProgress }
 * ```
 * 它门控的是**「这一帧要不要重算预测」**——`pullbackProgress` 只在出杆动画
 * （`updateLength` 里 `_pullbackProgress = _tick/_dura_s1`）期间非 0，
 * 也就是「球杆正在回拉/送杆时不要重算预测」。**与「准星什么时候开始可见」无关。**
 * 本工程对应的等价物是 `gview.tickAim()` 里的 `showAim` 条件（含 `!stroking`），
 * 而**可见性**的等价物是 1.9 的 `aimLineRamp()`。
 *
 * ### 1.8 材质（批处理 `it` @20580 + `assets/shader/planebatch.*.fx`）
 *
 * ```js
 * new K("MeshBatchMat", scene, "planebatch", { attributes:["position","uv","alpha","color"],
 *   uniforms:["world","viewProjection","border","textureSampler","maskSampler"], needAlphaBlending:!0 });
 * ```
 * ```glsl
 * gl_FragColor = vec4(sourceColor.rgb * vColor, sourceColor.a * mask * vAlpha);
 * ```
 *
 * ## 二、本工程的复刻方式（哪部分逐字、哪部分是等价替代）
 *
 * | 原版 | 本工程 | 性质 |
 * |---|---|---|
 * | `Q.frames` / `getUVs` / `headH` / `setRadius` / `setSegmentDistance` / `setSegmentOpen` / `syncPrediction` | `GUNSIGHT_FRAMES` / `frameUv` / `stripVertexUvs` / `aimSegmentMetrics` / `stripVertexZ` / `stripHalfWidths` / `computeAimSegments` | **逐字复刻**（含 `2.8` 魔数、`spacing` 空档、`min(.5·vSq, .4)`、`GRADIENT` 渐隐） |
 * | 5 段 `planebatch` 批处理 | 5 个独立网格 + 一份 `StandardMaterial` | **等价替代**（见 2.1） |
 * | `border` + `maskSampler` 台面裁剪 | `maskUv()` 写进 UV2 + 材质的 `opacityTexture`（`mask-table`） | **同机制**（逐像素裁；UV 公式逐字，见 2.2） |
 * | `H.WHITE / H.YELLOW / H.RED` | `AIM_COLORS` | **逐字复刻** |
 * | `gunsight.alpha × segAlpha` | `mesh.visibility`（`GUNSIGHT_ALPHA = 0.6`） | 等价（`vDiffuseColor.a = material.alpha × mesh.visibility`） |
 *
 * ### 2.1 为什么不移植 `planebatch`
 *
 * `planebatch` 的片元输出只有两项：`sourceColor.rgb × vColor` 与
 * `sourceColor.a × mask × vAlpha`。关掉光照后 stock `StandardMaterial` 逐项等价
 * （`babylon.max.js` 的 `defaultPixelShader` 实测抄录）：
 *
 * ```glsl
 * baseColor = texture2D(diffuseSampler, vDiffuseUV);        // ≡ sourceColor
 * #ifdef ALPHAFROMDIFFUSE  alpha *= baseColor.a;            // × sourceColor.a
 * #ifdef VERTEXCOLOR       baseColor.rgb *= vColor.rgb;     // × vColor.rgb
 * #ifdef VERTEXALPHA       alpha *= vColor.a;               // × vAlpha
 * finalDiffuse = clamp(diffuseBase*diffuseColor + emissiveColor + vAmbientColor, 0, 1) * baseColor.rgb;
 * ```
 *
 * 取 `diffuseColor = 黑`（不吃光照）、`emissiveColor = 白`、`ambientColor = 黑`
 * ⇒ `finalDiffuse = baseColor.rgb`；再取 `specularColor = 黑` ⇒ `finalSpecular = 0`
 * ⇒ **`gl_FragColor = (sourceColor.rgb × vColor, sourceColor.a × vAlpha[× vDiffuseColor.a])`**，
 * 与 `planebatch` 的差别只剩 `mask` 一项（下一节解决）。
 *
 * ### 2.2 `mask` **照原版用纹理逐像素裁**（不是顶点夹取）
 *
 * `mask` 的作用是把这一层 UI 裁进台面：顶点着色器按**世界坐标**算出 `vMaskUV`
 * 去采样 `mask-table`，台面外的地方 alpha=0（原版 `1.pretty.js:806` 给
 * `planebatch` 传的 `border = (台面中心x, 台面中心z, 台面宽, 台面高)`）。
 *
 * 本工程照**同一套机制**做：每个顶点多写一条 **UV2 = 遮罩 UV**（`maskUv()`），
 * 材质挂 `opacityTexture = mask-table`（`coordinatesIndex = 1` 取 UV2、
 * `getAlphaFromRGB = true` 用亮度当 alpha）⇒ 片元里
 * `alpha *= luminance(mask) * level`，与 `planebatch` 的 `mask` 逐项等价。
 *
 * 🔴 这一项对瞄准线是必须的：第 [4] 段的扇形最宽能张开到半宽 ~0.74 m，
 * 不裁的话会明显画到库边/台面之外。
 *
 * 🔴 **历史教训（2026-11 修）**：早期版本用**顶点级夹取**（`clampToFeltRect`）
 * 「等价复刻」这一项 —— 那是模型选错了：夹取会把台面外的顶点**搬回**台面内，
 * 于是「整条落在台面外的条带」被拖进画面并蹋成三角形（母球瞄袋口时第 [2] 段
 * `cue − p1` 退化成噪声，正好整条落在 `|z| > 0.922`）。
 * 原版逐像素裁切 ⇒ 那条带子根本不显示。**顶点坐标现在一个都不改。**
 *
 * 用真遮罩纹理顺带把原版的 **6 个袋口缺口**也复刻上了（旧实现的已知简化）。
 *
 * ### 2.3 颜色走顶点色而不是材质色
 *
 * 5 段共用一份材质（原版也共用同一个批处理 draw call），但第 [3] 段要单独染红 ⇒ 用
 * `VertexBuffer.ColorKind`（4 个 float/顶点）承载「节点 RGB + 顶点 alpha」，与 planebatch 的
 * `color` / `alpha` 两个 attribute **一一对应**（原版 `updateRGB` 把节点 RGB 写满所有顶点，
 * `setVertexAlpha` 改的是 `v32[6n+5]`）。
 *
 * ### 2.4 抬升量
 *
 * 原版世界 y = `playArea.y + 0.001`（批处理网格位置）+ `0.0001`（gunsight 顶点 y）
 * = **台面 + 1.1 mm**（见 `AIM_LINE_Y`）。
 *
 * ## 三、性能
 *
 * 每段一次性建好可更新顶点缓冲，每帧只在「长度/张开/颜色真的变了」时
 * `updateVerticesData` 局部更新——**不 dispose、不重建网格**。5 段合计最多 32 个顶点。
 */
import { PLAY_AREA } from '@pcol/sim-core';
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, type BabylonNS } from '../engine/babylon.js';

/**
 * 预测的「时间」上限（**原版数值 1.6，单位是米不是秒**）。
 *
 * `1.chunk.js` @132142：
 * ```js
 * s.state === Ni.STATE_AIM && 0 !== s.nPhysicsChanged && this._tipMotion.isReady() &&
 *   (s.nPhysicsChanged = 0, t = i.predict(s.getStrokeVars(), 1.6),
 *    e.gunsight.syncPrediction(t, this._model.getContext("ballOn"), 1.6))
 * ```
 * 循环条件是 `h < i`、`h += a.onStepped()`，而 `onStepped()` 返回**母球这一步走过的距离**
 * （`this.cue.distanceTo(this._b1.position)`）——所以单位是米（`sim-core` 如实复刻）。
 */
export const PREDICT_MAX_DISTANCE = 1.6;

/** 图集边长（原版 `Q.w = Q.h = 512`） */
export const GUNSIGHT_ATLAS_SIZE = 512;

/**
 * 原版 `planebatch` 的 `mask` 裁剪切线（台面矩形，米）。
 *
 * 原版把整层 UI 都用台面遮罩 `maskSampler` 裁一刀（`1.pretty.js:801-806` 逐字）：
 * ```js
 * new K("MeshBatchMat", e, "planebatch", {
 *   attributes: ["position", "uv", "alpha", "color"],
 *   uniforms: ["world", "viewProjection", "border", "textureSampler", "maskSampler"], … })
 * n.wrapU = s.Texture.CLAMP_ADDRESSMODE, n.wrapV = s.Texture.CLAMP_ADDRESSMODE,
 * a.setTexture("maskSampler", n),
 * a.setVector4("border", new s.Vector4(r.position.x, r.position.z, r.size.w, r.size.h))
 * ```
 * 也就是说 `border = (台面中心 x, 台面中心 z, 台面 x 长, 台面 z 宽)`，
 * 片元里按**世界坐标**算遮罩 UV 去采样 `mask-table` ——
 * **台面外的像素 alpha=0（逐像素裁掉），顶点坐标一个都不动**。
 *
 * ⚠️ 本工程早期用「顶点级 `clampToFeltRect`」等价复刻这一项，那是**错的**：
 * 顶点夹取会**把台面外的顶点搬回台面内**（几何被剪切/塌缩），而原版是**切像素**。
 * 实测后果（2026-11 主人报的「指向袋口时瞄准线形变」）：
 * 母球瞄进袋口时预测终止在袋内，`cue − p1` 退化成噪声 ⇒ 第 [2] 段「母球撞后路线」
 * 整条落在台面外（`|z| > 0.922`）；原版被遮罩整条切掉（看不见），
 * 我们却把它**拖回台面**并让远端两个顶点蹋成一点 ⇒ 画出一个三角形/分叉。
 *
 * 现在改为**照原版机制**：顶点坐标照原样写，另写一条 UV2 = 遮罩 UV，
 * 材质用 `opacityTexture`（`coordinatesIndex = 1` → 取 UV2、`getAlphaFromRGB = true`）
 * 在片元里乘上去 ⇒ 逐像素裁切、附带原版的 6 个袋口缺口。
 *
 * 下面这个白区常量保留为**实测参照**（遮罩贴图 `0b8abbd0….png` 的白区，
 * 实测自 `assets/texture/0b8abbd09ae011d71d4558e0d30e0c85.png`）：
 *
 * | 量 | 实测 |
 * |---|---|
 * | 遮罩白区 | 全图 98.3%（黑区只有 2 px 的边框 + 6 个袋口缺口） |
 * | 白区世界范围 | `x ∈ [-1.816, +1.816]`、`z ∈ [-0.922, +0.922]` |
 * | 对比：台面 `PLAY_AREA` | `x ±1.83`、`z ±0.9295` |
 * | 对比：库边内沿 `CUSHION_BOUNDS` | `x ±1.713`、`z ±0.897` |
 *
 * 与 `maskUv()` 对得上：`x = 1.816 → u = 0.99617 → 512 px 贴图的第 510 列`
 * （即距右边 2 px 的黑边），`z = 0.922 → v = 0.99596 → 第 510 行`。✓
 */
export const FELT_CLIP = { x: 1.816, z: 0.922 } as const;

/**
 * 世界 `(x, z)` → 遮罩 UV（原版 `planebatch` 片元里的 `vMaskUV`，逐字）。
 *
 * ```glsl
 * vMaskUV.x = (worldPos.x - border.x) / border.z + 0.5;
 * vMaskUV.y = (worldPos.z - border.y) / border.w + 0.5;
 * ```
 * `border = (PLAY_AREA.position.x, PLAY_AREA.position.z, PLAY_AREA.width, PLAY_AREA.height)`
 * = `(0, 0, 3.66, 1.859)`。
 *
 * 🔴 **这个函数只算 UV，绝不改动顶点坐标** —— 这正是原版 `maskSampler` 的语义，
 * 也是本工程曾经的 bug 所在（旧实现 `clampToFeltRect` 把顶点搬回台面）。
 */
export function maskUv(x: number, z: number): { u: number; v: number } {
  return {
    u: (x - PLAY_AREA.position.x) / PLAY_AREA.width + 0.5,
    v: (z - PLAY_AREA.position.z) / PLAY_AREA.height + 0.5,
  };
}

/**
 * 第 [4] 段扇形张开的魔数（原版 `setSegmentOpen` 里的 `* 2.8`）。
 *
 * ⚠️ 这是原版的**经验值**，没有物理解释；复刻时原样保留。
 */
export const TARGET_FAN_FACTOR = 2.8;

/**
 * gunsight 的总透明度（原版 `_onStickRendered` 里的 `e.alpha = .6 * i`）。
 *
 * `1.chunk.js` @157614（逐字）：
 * ```js
 * _onStickRendered() {
 *   let t = this._gView.powerUI, e = this._gView.gunsight,
 *       i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
 *   i = i > .8 ? (i - .8) / .2 : 0;
 *   t.autoAlpha = i, e.alpha = .6 * i, i > 0 && (…)
 * }
 * ```
 * 满瞄准稳态下 `i = 1` ⇒ **整个准星（含 5 段）的 alpha 上限是 0.6，不是 1**。
 * 🔴 这条很容易漏：漏了会让瞄准线比原版亮 40%。
 *
 * ⚠️ 顺带说明：原版瞄准态下那根**细线**不是准星，而是**力度条** `powerview`
 * （`class pt` @27906：`x ∈ [-0.19, -0.04]`、`z ∈ [-0.01475, -0.01525]` ⇒
 * **0.5 mm 宽、15 cm 长**的细线，功率段用 `H.BLUE`，`bgAlpha = .25`），
 * 它画在球的**朝观众一侧**。准星的带子画在球的**前方**，
 * 所以在原版线上抓到的三张瞄准态截图（`tools/.smoke-out/orig-{14,26,31,40}-*.png`）里
 * 都被那张半透明的 "BASIC CONTROLS" 面板挡住/压暗了，看不见。
 */
export const GUNSIGHT_ALPHA = 0.6;

/**
 * 原版缓动 `q.Power1.easeInOut`（@10341，逐字）：
 * ```js
 * Power1: { easeIn: t => t*t, easeOut: t => 2*t - t*t, easeInOut: t => t < .5 ? 2*t*t : 4*t - 2*t*t - 1 }
 * ```
 *
 * ⚠️ 这是 `_stateTransitionTween` 的缓动函数。它与 `view/fpc.ts` 里的 `easeInOut`
 * （`x²(3−2x)`，smoothstep）**不是同一条曲线**——那条用在本工程的相机/姿态上，
 * 这一条只用于复刻原版准星 alpha 的门控，所以单独放在这里，别混用。
 */
export function power1EaseInOut(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x < 0.5 ? 2 * x * x : 4 * x - 2 * x * x - 1;
}

/**
 * 🔴 **整条准星的可见度**（原版 `_onStickRendered` @157612，逐字）：
 * ```js
 * let i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
 * i = i > .8 ? (i - .8) / .2 : 0;
 * e.gunsight.alpha = .6 * i
 * ```
 *
 * **问题 A 的修复点**：`gunsight.alpha` 不是一进瞄准态就 0.6，而是要等
 * 「缓动后的 STAND→AIM 补间比例」冲过 **0.8** 才开始淡入，在补间末尾（比例 1）到 0.6。
 * 1.2 s 的 `Power1.easeInOut` 下阈值落在 **t ≈ 0.684**（≈ 0.82 s）——
 * 这正是「球杆快落下了，瞄准线才出来」的来源。
 *
 * @param uneaseRatio 原版 `stateRatio`，即**未缓动**的 STAND↔AIM 线性比例（本工程 `fpc.aimTransition`）
 * @param uiFactor 原版 `_uiFactor`（= `tipMotion.pullbackProgress`）：出杆动画进度，
 *                 非 0 时把准星整条压暗；本工程出杆期间直接隐藏，故传 1
 * @returns 0..1（乘到 `GUNSIGHT_ALPHA` 上）
 */
export function aimLineRamp(uneaseRatio: number, uiFactor = 0): number {
  const i = (1 - clamp01(uiFactor)) * power1EaseInOut(uneaseRatio);
  return i > 0.8 ? (i - 0.8) / 0.2 : 0;
}

/** 夹到 0..1 */
function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 瞄准线相对**台面**的抬升量（米）。
 *
 * 原版：`table2d` 批处理网格位于 `playArea.position.y + 0.001`，
 * gunsight 的顶点自己再抬 `1e-4` ⇒ 合计 **+1.1 mm**。
 *
 * ⚠️ 本工程的球阴影（`view/ballShadows.ts`）抬了 **+2 mm**（为了躲 16 位深度缓冲，
 * 把原版的 1 mm 翻了一倍），所以瞄准线现在**低于**阴影平面，理论上球阴影会盖住
 * 线头那一小段。已在浏览器截图里核对（`tools/.smoke-out/` 下的 aim-* 系列截图）：母球阴影与线的重叠
 * 只有球外侧 ~8 mm，且那里本来就被母球自身挡住，**看不出差别**，故保持原版数值。
 */
export const AIM_LINE_Y = 0.0011;

/**
 * 原版 `H` 颜色表里的三个（@10100，逐字）。
 *
 * - `white`：第 [0][1][2] 段 + 合法的第 [3] 段
 * - `yellow`：第 [4] 段固定用它
 * - `red`：第 [3] 段在「预测命中的球不是当前目标球」时改用它
 */
export const AIM_COLORS = {
  white: [218 / 255, 218 / 255, 218 / 255] as const,
  yellow: [237 / 255, 181 / 255, 30 / 255] as const,
  red: [1, 80 / 255, 15 / 255] as const,
};

/** 一个图集帧的矩形（原版 `Q.frames.*`；`headH` 只对 strip 帧有意义） */
export interface GunsightFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly headH?: number;
}

/** gunsight 用到的三帧（`1.chunk.js` @18473 逐字；另一个 `shadow` 帧见 `ballShadows.ts`） */
export const GUNSIGHT_FRAMES = {
  /** 幽灵球：白色软边圆环，铺在 `2R × 2R` 平面上 */
  gs1: { x: 286, y: 14, w: 208, h: 208 },
  /** 带亮边的车道（母球路线 / 母球撞后路线），**带尾帽** */
  gs2: { x: 148, y: 12, w: 125, h: 176, headH: 30 },
  /** 均匀半透明带（目标球路线），无尾帽 */
  gs3: { x: 12, y: 12, w: 125, h: 176, headH: 30 },
} satisfies Record<string, GunsightFrame>;

export type GunsightFrameName = keyof typeof GUNSIGHT_FRAMES;

/** strip 帧（有 `headH` 的那两个） */
export type StripFrameName = 'gs2' | 'gs3';

/** 帧的四个 UV 边界（v 轴已按 Babylon `invertY = true` 翻好） */
export interface FrameUv {
  readonly uLeft: number;
  readonly uRight: number;
  /** 帧**底边**（图集里 y 较大的一侧）的 v */
  readonly vBottom: number;
  /** 帧**顶边**（图集里 y 较小的一侧）的 v */
  readonly vTop: number;
}

/**
 * 取帧的 UV 边界（原版 `Q.getUVs` 的中间量，逐字）。
 *
 * ```js
 * e = [ r/s, (n-(a+l))/n,  (r+o)/s, (n-(a+l))/n,  (r+o)/s, (n-a)/n,  r/s, (n-a)/n ]
 * ```
 * 注意 `n-(a+l)`：图集 y 轴向下、UV 的 v 轴向上（Babylon 纹理默认 `invertY = true`），
 * 所以**图集里越靠上的行 → v 越大**。`vBottom` 是帧底边（小 v）、`vTop` 是帧顶边（大 v）。
 */
export function frameUv(name: GunsightFrameName): FrameUv {
  const f = GUNSIGHT_FRAMES[name];
  const n = GUNSIGHT_ATLAS_SIZE;
  return {
    uLeft: f.x / n,
    uRight: (f.x + f.w) / n,
    vBottom: (n - (f.y + f.h)) / n,
    vTop: (n - f.y) / n,
  };
}

/**
 * 原版 `Q.getUVs(name)` 的**逐字**结果（8 个数，顺序 = `createPlane` 的顶点序）：
 * `(minX,minZ) (maxX,minZ) (maxX,maxZ) (minX,maxZ)`。
 *
 * ⚠️ 「下」指**图集里的下**；由于 UV 翻转，它的 v 反而更小。
 */
export function frameUvs(name: GunsightFrameName): number[] {
  const { uLeft, uRight, vBottom, vTop } = frameUv(name);
  return [uLeft, vBottom, uRight, vBottom, uRight, vTop, uLeft, vTop];
}

/**
 * 一条 strip 的顶点 UV（原版 `createLineSeg` @31918，逐字）。
 *
 * ```js
 * let p = s.headH / n, f = 1 - p;                       // n = 帧高
 * g = [ 0,t,0, a,o,1,            0,t,0, l,h,1,          // v0/v1 帧底边
 *       0,t,0, a+(c-a)*p, o+(d-o)*p, 1, … ,             // v2/v3 距帧底 headH
 *       0,t,0, a+(c-a)*f, o+(d-o)*f, 1, … ,             // v4/v5 距帧顶 headH
 *       (i && (g.push(0,t,0,c,d,1, 0,t,0,u,_,1), …)) ];  // v6/v7 帧顶边（仅带尾帽）
 * ```
 * 其中 `(a,o)` = 帧左下、`(l,h)` = 帧右下、`(u,_)` = 帧右上、`(c,d)` = 帧左上。
 * u 方向的插值两端相同（`c === a`），所以实际只有 v 在动。
 *
 * @param name strip 用的帧（`gs2` 或 `gs3`）
 * @param withEndCap 是否生成尾帽的那一对顶点（原版 `createLineSeg` 的第 3 个实参）
 */
export function stripVertexUvs(name: StripFrameName, withEndCap: boolean): number[] {
  const f = GUNSIGHT_FRAMES[name];
  const { uLeft, uRight, vBottom, vTop } = frameUv(name);
  const headH = f.headH ?? 0;
  const p = headH / f.h;
  const vHead = vBottom + (vTop - vBottom) * p;
  const vBody = vBottom + (vTop - vBottom) * (1 - p);
  const out = [
    uLeft,
    vBottom,
    uRight,
    vBottom,
    uLeft,
    vHead,
    uRight,
    vHead,
    uLeft,
    vBody,
    uRight,
    vBody,
  ];
  if (withEndCap) out.push(uLeft, vTop, uRight, vTop);
  return out;
}

/**
 * 一条 strip 的三角形索引（原版 `createLineSeg`，逐字）。
 *
 * ```js
 * m = [0,1,3, 0,3,2, 2,3,5, 2,5,4];
 * i && m.push(4,5,7, 4,7,6);
 * ```
 */
export function stripIndices(withEndCap: boolean): number[] {
  const out = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4];
  if (withEndCap) out.push(4, 5, 7, 4, 7, 6);
  return out;
}

/** 一个平面的三角形索引（原版 `createPlane` 逐字：`[0,1,2, 0,2,3]`） */
export const PLANE_INDICES: readonly number[] = [0, 1, 2, 0, 2, 3];

/** 一段的静态尺寸（原版 `setRadius` 决定，**不随预测变化**） */
export interface SegmentMetric {
  /** 0=母球路线 1=幽灵球 2=母球撞后 3=目标球幽灵 4=目标球路线 */
  readonly index: number;
  readonly frame: GunsightFrameName;
  readonly kind: 'strip' | 'plane';
  /** strip = 世界宽度（`setSegmentSize` 第 2 个实参）；plane = 正方形边长 */
  readonly width: number;
  /** 段起点相对锚点的空档（原版 `t.spacing`，恒为 `R`） */
  readonly spacing: number;
  /** 帧底 `headH` 像素对应的世界长度（`setSegmentSize` 的 `headH × width / w`） */
  readonly headLen: number;
  readonly withEndCap: boolean;
}

/**
 * 5 段的静态尺寸（原版 `vt.setRadius` @32315，逐字）。
 *
 * ```js
 * setPlaneSize(segments[1], 2*t); setPlaneSize(segments[3], 2*t);
 * setSegmentSize(segments[0], t, t); setSegmentSize(segments[2], t, t);
 * setSegmentSize(segments[4], .5*t, t);
 * ```
 *
 * ⚠️ `setSegmentSize` 里的 `headLen` **永远查 `gs2`**（`let s = Q.getFrame("gs2")`），
 * 哪怕第 [4] 段用的是 gs3；两帧的 `headH`/`w` 恰好都是 30/125，所以数值相同。
 * 这里照抄原版口径（传 `'gs2'`），免得将来单独改了 gs3 的 headH 反而与原版不一致。
 */
export function aimSegmentMetrics(radius: number): SegmentMetric[] {
  const headLenOf = (width: number): number => {
    const f = GUNSIGHT_FRAMES.gs2;
    return ((f.headH ?? 0) * width) / f.w;
  };
  return [
    {
      index: 0,
      frame: 'gs2',
      kind: 'strip',
      width: radius,
      spacing: radius,
      headLen: headLenOf(radius),
      withEndCap: true,
    },
    {
      index: 1,
      frame: 'gs1',
      kind: 'plane',
      width: 2 * radius,
      spacing: 0,
      headLen: 0,
      withEndCap: false,
    },
    {
      index: 2,
      frame: 'gs2',
      kind: 'strip',
      width: radius,
      spacing: radius,
      headLen: headLenOf(radius),
      withEndCap: false,
    },
    {
      index: 3,
      frame: 'gs1',
      kind: 'plane',
      width: 2 * radius,
      spacing: 0,
      headLen: 0,
      withEndCap: false,
    },
    {
      index: 4,
      frame: 'gs3',
      kind: 'strip',
      width: 0.5 * radius,
      spacing: radius,
      headLen: headLenOf(0.5 * radius),
      withEndCap: false,
    },
  ];
}

/**
 * 一条 strip 各顶点的**局部 z**（原版 `setSegmentSize` + `setSegmentDistance`，逐字）。
 *
 * 原版（`t.v32` 每 6 个 float 一个顶点，下标 `6*i+2` 是 z）：
 * ```js
 * setSegmentSize:   a[2] = a[8] = spacing;  a[14] = a[20] = spacing + headLen;
 * setSegmentDistance(distance) {
 *   const n = a[14] - a[2];                        // = headLen
 *   switch (顶点数) {
 *     case 8: i = distance - 2*n; i < 0 && (i = 0);
 *             a[26] = a[32] = a[14] + i;           // v4/v5
 *             a[38] = a[44] = a[26] + n;           // v6/v7
 *     case 6: i = distance - n; i < 0 && (i = 0);
 *             a[26] = a[32] = a[14] + i;           // v4/v5
 *   }
 * }
 * ```
 * 注意原版在距离过短（`distance < 2·headLen` / `< headLen`）时把中间量**夹到 0**，
 * 于是尾帽可能被推到 `spacing + distance` 之外——这里如实照抄。
 */
export function stripVertexZ(metric: SegmentMetric, distance: number): number[] {
  const z0 = metric.spacing;
  const z2 = z0 + metric.headLen;
  if (metric.withEndCap) {
    const body = Math.max(distance - 2 * metric.headLen, 0);
    const z4 = z2 + body;
    const z6 = z4 + metric.headLen;
    return [z0, z0, z2, z2, z4, z4, z6, z6];
  }
  const body = Math.max(distance - metric.headLen, 0);
  const z4 = z2 + body;
  return [z0, z0, z2, z2, z4, z4];
}

/**
 * 一条 strip 各顶点的**半宽**（默认 `width/2`，第 [4] 段再叠加扇形张开量）。
 *
 * 原版 `setSegmentOpen` @30062 逐字：
 * ```js
 * let i = t.distance, s = t.ow, n = .5*s, r = (i - s) * e * 2.8, a = t.v32, o = a[2], l = 0;
 * r < 0 && (r = 0);
 * for (let t = 1; t !== a.length/12; ++t)
 *   l = (a[12*t+2] - o) / i * r, a[12*t] = -n - l, a[12*t+6] = n + l;
 * ```
 * `o` 是顶点 0 的 z（= `spacing`），`a[12*t+2]` 是顶点 `2t` 的 z ⇒
 * **张开量按「沿段方向走过的比例」线性增长**：近端 0、远端 `r`。
 * 原版循环从 `t=1` 起（顶点对 (0,1) 不动），而它的比例本来就是 0，故这里对所有顶点统一算。
 *
 * @param open 张开系数（`1 − cos(母球方向, 目标球方向)`）
 */
export function stripHalfWidths(metric: SegmentMetric, distance: number, open: number): number[] {
  const half = metric.width / 2;
  const fan = Math.max((distance - metric.width) * open * TARGET_FAN_FACTOR, 0);
  return stripVertexZ(metric, distance).map((z) =>
    distance > 0 ? half + ((z - metric.spacing) / distance) * fan : half,
  );
}

/**
 * 第 [4] 段的张开系数：`open = 1 − dot(母球方向, 目标球方向)`（原版 `syncPrediction` 末行）。
 *
 * 两个方向先归一化，所以结果落在 `[0, 2]`。原版不做 clamp，这里只夹 cos 的数值误差。
 */
export function segmentOpen(
  cueDirX: number,
  cueDirZ: number,
  targetDirX: number,
  targetDirZ: number,
): number {
  const ln = Math.hypot(cueDirX, cueDirZ);
  const rn = Math.hypot(targetDirX, targetDirZ);
  if (ln < 1e-9 || rn < 1e-9) return 0;
  const cos = (cueDirX * targetDirX + cueDirZ * targetDirZ) / (ln * rn);
  return 1 - Math.max(-1, Math.min(1, cos));
}

/** 预测结果里瞄准线真正要用的字段（`sim-core` 的 `PredictionCtx` 结构兼容） */
export interface AimPrediction {
  readonly p0: { x: number; y: number; z: number };
  /** 第一次撞击位置（母球球心） */
  readonly p1: { x: number; y: number; z: number };
  /** 第一次撞击时**目标球**的位置 */
  readonly p2: { x: number; y: number; z: number };
  /** 预测结束时的母球位置（没撞到东西时就是路线终点） */
  readonly cue: { x: number; y: number; z: number };
  /** 预测结束时目标球的位置 */
  readonly target: { x: number; y: number; z: number };
  /** 撞击瞬间母球的速度矢量（原版 `impactV1`；母球行程 < 2R 时用它定方向） */
  readonly impactV1: { x: number; y: number; z: number };
  readonly targetNumber: number;
  /** 母球最终速度平方（原版用它算「撞后还能走多远」） */
  readonly cueVSq: number;
  /** 目标球最终速度平方 */
  readonly targetVSq: number;
  readonly impactOccured: boolean;
  readonly hasImpactTarget: boolean;
}

/** 一段在某一帧里的**动态**状态（对应原版节点的 position/orientation/distance/open/alpha/rgb） */
export interface AimSegmentFrame {
  /** 该段是否画（原版 `segAlpha > 0`） */
  visible: boolean;
  /** 该段的 alpha（原版 `segAlpha`；渲染时再乘 `gunsight.alpha`） */
  alpha: number;
  /** 节点 RGB（原版 `copyRGB`） */
  rgb: readonly [number, number, number];
  /** 锚点世界 x / z（原版 `copyPositionXYZ`） */
  x: number;
  z: number;
  /** **未归一化**的方向（原版 `setOrientation2D` 的实参；渲染时归一化） */
  dirX: number;
  dirZ: number;
  /** 段长（原版 `setSegmentDistance` 的实参；段占 `[spacing, spacing+distance]`） */
  distance: number;
  /** 张开系数（原版 `setSegmentOpen` 的实参，仅第 [4] 段非 0） */
  open: number;
}

/**
 * 母球撞后还能走多远（原版 `syncPrediction` 中段）。
 *
 * ```js
 * var p = .5*((n = t.cue.x - t.p1.x)*n + (r = t.cue.z - t.p1.z)*r), f = .5*t.cueVSq;
 * a = Math.min(p + f, i - a);      // i = maxTime，右式的 a = 母球到撞击点的距离
 * ```
 * ⚠️ `p` 用的是 `0.5·|cue−p1|²`（**平方量**），不是投影长度——原版口径如此，如实照抄。
 */
export function cueAfterDistance(
  prediction: AimPrediction,
  distanceToImpact: number,
  maxTime: number,
): number {
  const n = prediction.cue.x - prediction.p1.x;
  const r = prediction.cue.z - prediction.p1.z;
  const p = 0.5 * (n * n + r * r);
  const f = 0.5 * prediction.cueVSq;
  return Math.min(p + f, maxTime - distanceToImpact);
}

/** 第 [4] 段（目标球路线）的长度（原版 `a = Math.min(.5 * t.targetVSq, .4)`） */
export function targetTrailDistance(targetVSq: number): number {
  return Math.min(0.5 * targetVSq, 0.4);
}

/**
 * 把一次预测结果拆成 5 段（原版 `vt.syncPrediction` @32697，逐字）。
 *
 * ```js
 * syncPrediction(t, e /* ballOn *\/, i /* maxTime *\/) {
 *   let l = segments[0], h = segments[1], c = segments[2], d = segments[3], u = segments[4], _ = t.p0;
 *   this.needsSync = !1, l.copyPositionXYZ(_.x, 0, _.z);
 *   if (!t.impactOccured) {                     // ① 没撞到：只画母球路线
 *     setSegAlpha(1..4, 0);
 *     n = t.cue.x - _.x; r = t.cue.z - _.z; a = sqrt(n*n + r*r);
 *     a <= l.spacing ? setSegAlpha(0, 0)
 *       : (setSegAlpha(0,1), l.setOrientation2D(n/a, r/a, !0), setSegmentDistance(l, a - l.spacing));
 *     return void this.setColorValid(!0) }
 *   n = t.p1.x - _.x; r = t.p1.z - _.z; a = sqrt(n*n + r*r);
 *   a <= 2*l.spacing ? (setSegAlpha(0,0), l.setOrientation2D(t.impactV1.x, t.impactV1.z))
 *     : (setSegAlpha(0,1), l.setOrientation2D(n/a, r/a, !0), setSegmentDistance(l, a - l.spacing));
 *   setSegAlpha(1, 1), h.copyPositionXYZ(t.p1.x, 0, t.p1.z);      // ② 幽灵球
 *   var p = .5*((n = t.cue.x - t.p1.x)*n + (r = t.cue.z - t.p1.z)*r), f = .5*t.cueVSq;
 *   (a = Math.min(p + f, i - a)) <= c.spacing ? setSegAlpha(2, 0)  // ③ 母球撞后
 *     : (c.copyPositionXYZ(t.p1.x,0,t.p1.z), setSegAlpha(2,1), c.setOrientation2D(n, r),
 *        setSegmentDistance(c, a - c.spacing));
 *   if (!t.hasImpactTarget) { setSegAlpha(3,0), setSegAlpha(4,0); return void this.setColorValid(!0) }
 *   setSegAlpha(3,1), d.copyPositionXYZ(t.p2.x, 0, t.p2.z),       // ④ 目标球幽灵
 *   this.setColorValid(Math.pow(2, t.targetNumber) & e);
 *   (a = Math.min(.5*t.targetVSq, .4)) <= u.spacing ? setSegAlpha(4,0)   // ⑤ 目标球路线（扇形）
 *     : (u.copyPositionXYZ(t.p2.x,0,t.p2.z), setSegAlpha(4,1),
 *        u.setOrientation2D(t.target.x - t.p2.x, t.target.z - t.p2.z),
 *        setSegmentDistance(u, a - u.spacing),
 *        setSegmentOpen(u, 1 - Vector2.Dot(l.getOrientation2D(), u.getOrientation2D())))
 * }
 * ```
 *
 * ⚠️ 一个容易抄错的细节：第 ③ 段的 `a` 是**先算绝对距离、再被复用**——
 * `a = min(p + f, maxTime − a)`，右式的 `a` 是**母球到撞击点的距离**（见 `cueAfterDistance`）。
 *
 * @param targetIsLegal 预测命中的球是不是当前目标球（`2^targetNumber & ballOn`）
 * @param metrics `aimSegmentMetrics(radius)` 的结果
 * @param maxTime 预测预算（原版 1.6 米）
 */
export function computeAimSegments(
  prediction: AimPrediction,
  targetIsLegal: boolean,
  metrics: readonly SegmentMetric[],
  maxTime: number = PREDICT_MAX_DISTANCE,
): AimSegmentFrame[] {
  const out: AimSegmentFrame[] = metrics.map(() => ({
    visible: false,
    alpha: 0,
    rgb: AIM_COLORS.white,
    x: 0,
    z: 0,
    dirX: 0,
    dirZ: 1,
    distance: 0,
    open: 0,
  }));
  const seg0 = out[0];
  const seg1 = out[1];
  const seg2 = out[2];
  const seg3 = out[3];
  const seg4 = out[4];
  const m0 = metrics[0];
  const m2 = metrics[2];
  const m4 = metrics[4];

  // 第 [4] 段固定黄色（原版 `l.copyRGB(H.YELLOW)`，**不随合法性变**）
  seg4.rgb = AIM_COLORS.yellow;

  const p0 = prediction.p0;
  // ---- 第 [0] 段锚点恒为母球起点 ----
  seg0.x = p0.x;
  seg0.z = p0.z;

  if (!prediction.impactOccured) {
    // ① 没撞到：只画母球路线到预测终点；其余 4 段全部 segAlpha = 0
    const n = prediction.cue.x - p0.x;
    const r = prediction.cue.z - p0.z;
    const a = Math.hypot(n, r);
    if (a > m0.spacing) {
      seg0.visible = true;
      seg0.alpha = 1;
      seg0.dirX = n / a;
      seg0.dirZ = r / a;
      seg0.distance = a - m0.spacing;
    }
    // `setColorValid(!0)`：第 [3] 段复位成白（此刻它不可见，但颜色要复位）
    seg3.rgb = AIM_COLORS.white;
    return out;
  }

  const n0 = prediction.p1.x - p0.x;
  const r0 = prediction.p1.z - p0.z;
  const a0 = Math.hypot(n0, r0);
  /**
   * `p1` 是否是**退化样本**（母球起手就贴着第一颗球，`|p1−p0| ≤ 2·spacing`）。
   *
   * 这个标志有两个用途（第二个是 2026-11 修的双线 bug）：
   * 1. 第 [0] 段改用「母球实际净行程」来画（否则路线整条消失）；
   * 2. **第 [2] 段必须关掉**——退化时 `p1 ≈ p0`，于是
   *    「p0 → cue」与「p1 → cue」是**同一个向量**，两段画出来完全重合，
   *    玩家看到的是「母球轨迹出现两条、而且重叠」（主人实测报的就是这个）。
   */
  const degenerateImpact = a0 <= 2 * m0.spacing;
  // ---- 第 [0] 段：母球 → 撞击点 ----
  if (degenerateImpact) {
    /*
     * 🔴 2026-11 修（主人报「某些角度母球的行进路线会消失」）：
     * **`p1` 是退化样本时，改用「母球实际净行程」画这一段**，只要它真的会走。
     *
     * ## 退化样本是什么
     *
     * `PredictionCtx.onImpact`（原版同款，`1.pretty.js` @9464）把 `p1` 记成
     * **回调触发那一刻**的母球位置，而回调是在 `internalStep` **位置积分之前**的
     * `solveList` 里触发的（原版 @7788-7790：`updateIslands → predVelocities → solveList`，
     * 位置积分在之后的 TOI 循环里）。所以**母球一开始就贴着第一颗障碍物**时
     * `p1 == p0` 精确成立 ⇒ `a0 = 0`。
     * 实测（本工程 `World.predict`，母球贴黄球、只留母球+黄球）：
     * `|p1−p0| = 0.000 mm`，而母球**真的会走**（`|cue−p0| = 1601 mm`，它推着黄球一路走）。
     *
     * ## 原版怎么做（2026-11 活靶实测，`http://www.heyzxz.me/pcol/`）
     *
     * 原版 @1202 的判据与本工程逐字相同：`a <= 2*l.spacing ⇒ setSegAlpha(0,0)`
     * （`spacing = R`，见 @1185 `setSegmentSize(segments[0], t, t)`）。实测原版在
     * 「母球贴住第一颗球」时 `|p1−p0|` 恰好是**几何间隙**（贴死 0.0 / 2.0 / 5.0 / 10.0 /
     * 20.0 / 40.0 / 52.5 mm），也就是说**原版同样把这一段压掉了**：
     *
     * | 位形（瞄 +Z，棕球/黄球挡路） | 原版 `\|p1−p0\|` | 原版 seg[0] | 本工程修前 |
     * |---|---|---|---|
     * | 贴死（gap 0） | 0.0 mm | 隐藏 | 隐藏 |
     * | gap 10 mm | 10.0 mm | 隐藏 | 隐藏 |
     * | gap 52.5 mm | 52.5 mm | 隐藏 | 隐藏 |
     * | gap 60 mm | 60.0 mm | **画** | 画 |
     *
     * 原版为什么能这么写：那里 `p1` 与 `p0` 重合，**这段长度本来就是 0**，
     * 硬画只会得到一条 0 长度的带子；原版在同一分支里仍然
     * `l.setOrientation2D(t.impactV1.x, t.impactV1.z)`（@1202）——那个方向**只**被
     * 第 [4] 段的 `setSegmentOpen` 读去算张开系数，不是拿来画的。
     *
     * ## 为什么本工程要偏离（主人拍板的目标）
     *
     * 「母球行进段（seg[0]）只要**真的会走**就必须可见」。贴球/近球（第一颗球在
     * 2R ≈ 5.25 cm 内）时 `p1` 退化成 `p0`，但**母球会继续走**（推着目标球走，
     * 实测 `|cue−p0|` 可达 1.6 m 满预算）——此时 seg[0] 若照原版压掉，
     * 玩家看到的是「路线整条消失」（主人报的现象）。
     * 所以这里退化成**与「没撞到」分支同一套公式**：用母球的实际净位移
     * `cue − p0` 定方向与长度，`distance = |cue−p0| − spacing`（`<= spacing` 仍然隐藏，
     * 即母球几乎没动时依旧不画，避免画出 0 长度的带子）。
     *
     * ⚠️ 这是**严格超集**：只在「原版隐藏、但母球真的会走」的位形上多画一段，
     * 不会让任何原本可见的线段消失；也不再需要动 `2R` 这个原版阈值。
     */
    const tn = prediction.cue.x - p0.x;
    const tr = prediction.cue.z - p0.z;
    const travel = Math.hypot(tn, tr);
    if (travel > m0.spacing) {
      seg0.visible = true;
      seg0.alpha = 1;
      seg0.dirX = tn / travel;
      seg0.dirZ = tr / travel;
      seg0.distance = travel - m0.spacing;
    } else {
      // 母球基本没动（例如贴着球打正碰、当场停死）：照原版隐藏，只留兜底方向
      seg0.visible = false;
      seg0.alpha = 0;
      seg0.dirX = prediction.impactV1.x;
      seg0.dirZ = prediction.impactV1.z;
    }
  } else {
    seg0.visible = true;
    seg0.alpha = 1;
    seg0.dirX = n0 / a0;
    seg0.dirZ = r0 / a0;
    seg0.distance = a0 - m0.spacing;
  }

  // ---- 第 [1] 段：幽灵球（母球第一次撞击时所在的位置） ----
  seg1.visible = true;
  seg1.alpha = 1;
  seg1.x = prediction.p1.x;
  seg1.z = prediction.p1.z;

  // ---- 第 [2] 段：母球撞后路线 ----
  //
  // ⚠️ 退化样本（贴球起手）时**不画**：那一刻 `p1 ≈ p0`，
  //    「p1 → cue」与第 [0] 段的「p0 → cue」是同一个向量，两段会完全重合，
  //    看起来就是「母球轨迹出现两条、而且重叠」（2026-11 主人实测）。
  //    此时第 [0] 段已经画完了母球的**整段**行程（撞前 ≈ 撞后），信息不缺。
  const n1 = prediction.cue.x - prediction.p1.x;
  const r1 = prediction.cue.z - prediction.p1.z;
  const after = cueAfterDistance(prediction, a0, maxTime);
  if (!degenerateImpact && after > m2.spacing) {
    seg2.visible = true;
    seg2.alpha = 1;
    seg2.x = prediction.p1.x;
    seg2.z = prediction.p1.z;
    seg2.dirX = n1;
    seg2.dirZ = r1;
    seg2.distance = after - m2.spacing;
  }

  if (!prediction.hasImpactTarget) {
    // 没撞到球（只有库边/袋口）：后两段关掉，颜色复位
    seg3.rgb = AIM_COLORS.white;
    return out;
  }

  // ---- 第 [3] 段：目标球幽灵（合法性配色就落在这里） ----
  seg3.visible = true;
  seg3.alpha = 1;
  seg3.x = prediction.p2.x;
  seg3.z = prediction.p2.z;
  seg3.rgb = targetIsLegal ? AIM_COLORS.white : AIM_COLORS.red;

  // ---- 第 [4] 段：目标球路线（「轨迹范围」= 按切角张开的扇形） ----
  const trail = targetTrailDistance(prediction.targetVSq);
  if (trail > m4.spacing) {
    seg4.visible = true;
    seg4.alpha = 1;
    seg4.x = prediction.p2.x;
    seg4.z = prediction.p2.z;
    seg4.dirX = prediction.target.x - prediction.p2.x;
    seg4.dirZ = prediction.target.z - prediction.p2.z;
    seg4.distance = trail - m4.spacing;
    /*
     * 🔴 张开系数的「母球方向」在退化位形（贴球起手）必须用 **`impactV1`**，
     *    不能用第 [0] 段的朝向。原版 @1202 就是这么做的：
     *
     * ```js
     * a <= 2*spacing ? ( setSegAlpha(0, 0), l.setOrientation2D(t.impactV1.x, t.impactV1.z) ) : …
     * // @1206: setSegmentOpen(u, 1 - Dot(seg0.getOrientation2D(), seg4.getOrientation2D()))
     * ```
     * 也就是那个方向**只**用来算张开系数，不拿去画线。
     *
     * 我们上一版在退化分支里把第 [0] 段的朝向设成了「母球**净行程** p0 → cue」，
     * 而贴球发力时母球可能定杆/缩杆，净行程指向**斜后方** ⇒
     * `1 − cos` 冲到 1.32（真实碰撞的切角不可能 >90°，所以上限本来只有 1）
     * ⇒ 黄色扇形爆炸；力度一变（停 → 跟进）方向翻号 ⇒ **扇形跳变**。
     * 2026-11 主人实测现象与调试快照（`open=1.321836`、`|p1−p0|=49.5 mm ≤ 2·spacing`）都对上。
     */
    const openDirX = degenerateImpact ? prediction.impactV1.x : seg0.dirX;
    const openDirZ = degenerateImpact ? prediction.impactV1.z : seg0.dirZ;
    seg4.open = segmentOpen(openDirX, openDirZ, seg4.dirX, seg4.dirZ);
  }

  return out;
}

/** 对外接口（**与几何简化版逐字一致**，`gview.tickAim` 无需改动） */
export interface AimOverlay {
  setVisible(visible: boolean): void;
  /**
   * 整条准星的全局 alpha 乘子（原版 `gunsight.alpha / 0.6`，见 `aimLineRamp`）。
   *
   * 与 `setVisible` 分开是**故意的**：`setVisible` 是「这一帧该不该有准星」的
   * 离散开关（原版 `_onDeactive` 把 alpha 直接归零），而 `globalAlpha` 是
   * 每帧都在变的补间量。`tickAim` 每帧调它一次，参数没变时内部直接返回。
   */
  setGlobalAlpha(alpha: number): void;
  /** 用一次预测结果刷新；`prediction` 为 null 时全部隐藏 */
  update(prediction: AimPrediction | null, targetIsLegal: boolean): void;
  /**
   * 最近一次 `update()` 写入的 5 段（**只读**）。
   *
   * 给 `view/debugHud.ts` 用：调试面板要显示「每一段准星的可见性与长度」，
   * 必须是**画在屏幕上的那一份**，而不是另算一份。
   * 不可见（`setVisible(false)` / `update(null, …)`）时是 `null`。
   */
  readonly segments: readonly AimSegmentFrame[] | null;
  /**
   * 整条准星**当前**的 alpha 乘子（`setGlobalAlpha` 写入的最后一个值，**只读**）。
   *
   * 给 `view/debugHud.ts` 用：它等于 0 时整条准星都不画
   * （原版 `_onStickRendered` 的淡入门控），是「路线整条消失」的头号嫌疑。
   */
  readonly globalAlpha: number;
  dispose(): void;
}

/** 段号 → 网格名（**沿用几何简化版的命名**；`tools/verify_fpc.py` 按名字找网格） */
export function aimMeshName(index: number): string {
  switch (index) {
    case 0:
      return 'aim-cue-line';
    case 1:
      return 'aim-ghost-cue';
    case 2:
      return 'aim-cue-after-line';
    case 3:
      return 'aim-ghost-target';
    default:
      return 'aim-target-line';
  }
}

/** 一段的渲染句柄（strip 与 plane 共用） */
interface SegmentHandle {
  readonly metric: SegmentMetric;
  readonly mesh: BabylonNS.Mesh;
  /** 顶点色（rgba） */
  readonly colors: Float32Array;
  /** 局部坐标（xyz，可更新） */
  readonly positions: Float32Array;
  /** 遮罩 UV（UV2，`maskUv(worldX, worldZ)`；每帧随锚点/朝向重写） */
  readonly maskUvs: Float32Array;
  /** 上一次写进缓冲的颜色，用来跳过无变化的更新 */
  lastRgb: readonly [number, number, number] | null;
  lastDistance: number;
  lastOpen: number;
  lastX: number;
  lastZ: number;
  lastRotY: number;
}

/**
 * 建瞄准辅助线（原版 `new vt(table2d)`）。
 *
 * @param scene 场景
 * @param ballRadius 球半径 `R`（原版 `gunsight.setRadius(ballRadius)`，@40178）
 */
export function createAimOverlay(scene: BabylonNS.Scene, ballRadius: number): AimOverlay {
  const metrics = aimSegmentMetrics(ballRadius);

  // ---- 图集：整张 table-ui，UV 只取 gs1/gs2/gs3 三块（烘进顶点） ----
  // ⚠️ 自己 new 一份 Texture 实例（Babylon 内部按 URL 缓存，不会重复上传），
  //    这样 hasAlpha / wrap 的改动不会波及球阴影那一份。
  const texture = new BABYLON.Texture(textureUrl('table-ui'), scene);
  texture.name = 'aim-overlay-table-ui';
  // hasAlpha 是 ALPHAFROMDIFFUSE 的开关（`_shouldUseAlphaFromDiffuseTexture()` 要求它）
  texture.hasAlpha = true;
  // 原版：`tableUI.wrapU = tableUI.wrapV = Texture.CLAMP_ADDRESSMODE`
  texture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  /*
   * ---- 台面遮罩（原版 `planebatch` 的 `maskSampler`，见文件头 §2.2）----
   *
   * 原版 `a.setTexture("maskSampler", n)`，`n` = `mask-table`，`wrapU/V = CLAMP`。
   * 本工程把它挂成材质的 `opacityTexture`：片元里 `alpha *= opacityMap…`，
   * 与 `planebatch` 的 `mask` 逐项等价。
   *
   * ⚠️ 三个开关缺一不可：
   * - `coordinatesIndex = 1` ⇒ 取 **UV2**（每个顶点写的是 `maskUv(worldX, worldZ)`）；
   *   走 `MAINUV2`，而 UV1 留给 `table-ui` 图集。
   * - `getAlphaFromRGB = true` ⇒ 遮罩贴图是**无 alpha 通道的黑白图**
   *   （`assets/texture/0b8abbd0….png`，mode=RGB），必须用亮度当 alpha；
   *   走 Babylon 的 `OPACITYRGB` 分支 `alpha *= (0.3r+0.59g+0.11b) * level`，
   *   白=1（台面内）、黑=0（台面外 + 6 个袋口缺口）。
   * - `wrapU/V = CLAMP_ADDRESSMODE` ⇒ 原版同款（`n.wrapU = s.Texture.CLAMP_ADDRESSMODE`）。
   */
  const maskTexture = new BABYLON.Texture(textureUrl('mask-table'), scene);
  maskTexture.name = 'aim-overlay-mask';
  maskTexture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  maskTexture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  maskTexture.getAlphaFromRGB = true;
  maskTexture.coordinatesIndex = 1;

  /*
   * ---- 材质：5 段共用一份（原版也共用同一个批处理 draw call）----
   *
   * 见文件头 §2.1：`emissiveColor = 白` + `disableLighting` 让
   * `finalDiffuse = baseColor.rgb`，与 planebatch 的 `sourceColor.rgb * vColor` 等价。
   */
  const material = new BABYLON.StandardMaterial('aim-overlay-mat', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.opacityTexture = maskTexture;

  material.diffuseColor = color3(0, 0, 0);
  material.emissiveColor = color3(1, 1, 1);
  material.specularColor = color3(0, 0, 0);
  material.ambientColor = color3(0, 0, 0);
  material.disableLighting = true;
  /*
   * ⚠️ 关掉背面剔除。原版是自定义 `ShaderMaterial`（默认 `backFaceCulling = true`），
   * 但它那套顶点的绕序与本工程 `MeshBuilder.CreateGround` 的正面绕序相反——
   * 复刻时无法用截图区分「原版其实也被剔除」还是「原版靠别的状态兜住」，
   * 所以这里显式关掉：瞄准线是贴在台呢上的水平带子，两面对称，
   * 关掉剔除的代价只有几十个三角形，却能保证任何相机角度都看得见。
   */
  material.backFaceCulling = false;
  // 不写 alphaMode：默认就是 Engine.ALPHA_COMBINE，即 `src × srcA + dst × (1 − srcA)`

  /** 线所在的**世界 y**：台面 + 1.1 mm（见 `AIM_LINE_Y`） */
  const lineY = PLAY_AREA.position.y + AIM_LINE_Y;

  const handles: SegmentHandle[] = [];

  for (const metric of metrics) {
    const name = aimMeshName(metric.index);
    if (metric.kind === 'plane') {
      // ---- 幽灵球平面（原版 `it.createPlane("gs1", !1, 1, 1, …)` + `setPlaneSize`) ----
      // 顶点序与 UV 序都照 `createPlane`：(-h,-h) (+h,-h) (+h,+h) (-h,+h)
      const half = metric.width / 2;
      const positions = new Float32Array([
        -half,
        0,
        -half,
        half,
        0,
        -half,
        half,
        0,
        half,
        -half,
        0,
        half,
      ]);
      const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
      const uvs = new Float32Array(frameUvs(metric.frame));
      const colors = new Float32Array(16);
      // 遮罩 UV（UV2）：每帧随锚点移动重写，见 `pushPlane`
      const maskUvs = new Float32Array(8);
      const mesh = new BABYLON.Mesh(name, scene);
      mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, positions, true, 3);
      mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false, 3);
      mesh.setVerticesData(BABYLON.VertexBuffer.UVKind, uvs, false, 2);
      mesh.setVerticesData(BABYLON.VertexBuffer.UV2Kind, maskUvs, true, 2);
      mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors, true, 4);
      mesh.setIndices(Array.from(PLANE_INDICES));
      mesh.material = material;
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.alwaysSelectAsActiveMesh = true;
      /*
       * 原版 `o.zIndex = 10`（第 [3] 段画在最上层），其余四段是 -10。
       * Babylon 的透明队列按 `alphaIndex` 升序渲染 ⇒ 大的后画。这里等价映射。
       */
      mesh.alphaIndex = metric.index === 3 ? 10 : -10;
      mesh.setEnabled(false);
      handles.push({
        metric,
        mesh,
        colors,
        positions,
        maskUvs,
        lastRgb: null,
        lastDistance: Number.NaN,
        lastOpen: Number.NaN,
        lastX: Number.NaN,
        lastZ: Number.NaN,
        lastRotY: Number.NaN,
      });
      continue;
    }

    // ---- strip（原版 `createLineSeg`）----
    const frame = metric.frame as StripFrameName;
    const uvs = new Float32Array(stripVertexUvs(frame, metric.withEndCap));
    const n = uvs.length / 2;
    const positions = new Float32Array(3 * n);
    const normals = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) normals[3 * i + 1] = 1;
    const colors = new Float32Array(4 * n);
    const maskUvs = new Float32Array(2 * n);
    const mesh = new BABYLON.Mesh(name, scene);
    mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, positions, true, 3);
    mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false, 3);
    mesh.setVerticesData(BABYLON.VertexBuffer.UVKind, uvs, false, 2);
    mesh.setVerticesData(BABYLON.VertexBuffer.UV2Kind, maskUvs, true, 2);
    mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors, true, 4);
    mesh.setIndices(stripIndices(metric.withEndCap));
    mesh.material = material;
    /*
     * 🔴 `hasVertexAlpha = true` 是 VERTEXALPHA 的开关（`babylon.max.js` →
     * `PrepareDefinesForAttributes`）：
     * `defines["VERTEXALPHA"] = mesh.hasVertexAlpha && hasVertexColors && useVertexAlpha`
     * 开了它片元里才有 `alpha *= vColor.a` —— 也就是原版
     * `setAlphaMode(GRADIENT)` 把远端顶点(4..7) alpha 设 0 得到的**渐隐**。
     */
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = -10;
    mesh.setEnabled(false);
    handles.push({
      metric,
      mesh,
      colors,
      positions,
      maskUvs,
      lastRgb: null,
      lastDistance: Number.NaN,
      lastOpen: Number.NaN,
      lastX: Number.NaN,
      lastZ: Number.NaN,
      lastRotY: Number.NaN,
    });
  }

  let overlayVisible = false;
  /**
   * 整条准星的全局 alpha 乘子（原版 `gunsight.alpha / 0.6`，见 `aimLineRamp`）。
   *
   * 初值 1 = 「不额外压暗」，与原版「`stateRatio` 已经到 1 之后才第一次 `syncPrediction`」
   * 的稳态一致；`tickAim()` 每帧都会把它刷成当前补间量。
   */
  let globalAlpha = 1;
  /** 最近一次 `update()` 算出来的 5 段状态（`setGlobalAlpha` 变号时要重刷） */
  let lastSegments: readonly AimSegmentFrame[] | null = null;

  /**
   * 把一段 strip 的局部顶点写进缓冲（只在长度/张开/位置真的变了时调用）。
   *
   * 🔴 **顶点坐标照原版原样写，一个都不夹取** —— 台面外的那部分由
   * `mask-table` 在片元里逐像素裁掉（原版 `planebatch` 的 `mask`，见文件头 §2.2）。
   * 同时按同一个世界坐标算遮罩 UV 写进 UV2。
   */
  const pushStrip = (handle: SegmentHandle, s: AimSegmentFrame, rotY: number): void => {
    const positions = handle.positions;
    if (!positions) return;
    const maskUvs = handle.maskUvs;
    const zs = stripVertexZ(handle.metric, s.distance);
    const halves = stripHalfWidths(handle.metric, s.distance, s.open);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    /*
     * ⚠️ Babylon 的 Y 旋转把局部 +Z 映到 `(sinθ, cosθ)`、局部 +X 映到 `(cosθ, −sinθ)`
     *    （`Matrix.RotationYToRef`），所以局部→世界就是下面两式。
     */
    for (let i = 0; i < zs.length; i++) {
      const h = i % 2 === 0 ? -halves[i] : halves[i];
      positions[3 * i] = h;
      positions[3 * i + 1] = 0;
      positions[3 * i + 2] = zs[i];
      const uv = maskUv(s.x + h * cos + zs[i] * sin, s.z - h * sin + zs[i] * cos);
      maskUvs[2 * i] = uv.u;
      maskUvs[2 * i + 1] = uv.v;
    }
    handle.mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
    handle.mesh.updateVerticesData(BABYLON.VertexBuffer.UV2Kind, maskUvs);
    handle.lastDistance = s.distance;
    handle.lastOpen = s.open;
    handle.lastX = s.x;
    handle.lastZ = s.z;
    handle.lastRotY = rotY;
  };

  /** 幽灵球平面（`2R × 2R`，`gs1`）：位置跟随锚点；同样不夹取，只写遮罩 UV */
  const pushPlane = (handle: SegmentHandle, s: AimSegmentFrame): void => {
    const positions = handle.positions;
    if (!positions) return;
    const maskUvs = handle.maskUvs;
    const half = handle.metric.width / 2;
    const corners: ReadonlyArray<readonly [number, number]> = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [lx, lz] = corners[i];
      positions[3 * i] = lx;
      positions[3 * i + 1] = 0;
      positions[3 * i + 2] = lz;
      const uv = maskUv(s.x + lx, s.z + lz);
      maskUvs[2 * i] = uv.u;
      maskUvs[2 * i + 1] = uv.v;
    }
    handle.mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
    handle.mesh.updateVerticesData(BABYLON.VertexBuffer.UV2Kind, maskUvs);
    handle.lastX = s.x;
    handle.lastZ = s.z;
    handle.lastRotY = 0;
  };

  /**
   * 写一段的顶点色。
   *
   * 原版 `updateRGB` 把**节点 RGB** 写满所有顶点、`setVertexAlpha` 写 `v32[6n+5]`，
   * 再由 `setAlphaMode(GRADIENT)` 把顶点 4..7 的 alpha 设 0 ⇒ 这里合成成
   * 「RGB = 节点色，alpha = 近端 1 / 远端 0」。平面不参与渐隐，alpha 恒为 1。
   */
  const pushColor = (handle: SegmentHandle, rgb: readonly [number, number, number]): void => {
    const n = handle.colors.length / 4;
    for (let i = 0; i < n; i++) {
      handle.colors[4 * i] = rgb[0];
      handle.colors[4 * i + 1] = rgb[1];
      handle.colors[4 * i + 2] = rgb[2];
      handle.colors[4 * i + 3] = handle.metric.kind === 'strip' && i >= 4 ? 0 : 1;
    }
    handle.mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, handle.colors);
    handle.lastRgb = rgb;
  };

  /** 把一帧的 5 段状态写进网格（原版节点级的 position / rotation / alpha / rgb） */
  const apply = (segments: readonly AimSegmentFrame[]): void => {
    for (let i = 0; i < handles.length; i++) {
      const handle = handles[i];
      const s = segments[i];
      if (!s) continue;

      /*
       * 🔴 `globalAlpha` 是**问题 A 的修复点**：原版 `gunsight.alpha = .6 × ramp`
       * （见 `aimLineRamp`），补间没过 0.8 时整条准星 `alpha = 0` ⇒ 一个顶点都不画。
       * 这里把 0 也当「关掉」处理（`setEnabled(false)`），省掉一次全透明绘制。
       */
      const on = overlayVisible && globalAlpha > 0 && s.visible && s.alpha > 0;
      /*
       * 节点 alpha = `gunsight.alpha × segAlpha`（原版 `update()`：
       * `t[s].alpha = i * e[s]`，i = 全局 alpha、e = segAlphas）。
       * 本工程映射到逐网格的 `visibility`（`vDiffuseColor.a = material.alpha × mesh.visibility`）。
       */
      const vAlpha = GUNSIGHT_ALPHA * globalAlpha * s.alpha;
      handle.mesh.setEnabled(on);
      if (handle.mesh.visibility !== vAlpha) handle.mesh.visibility = vAlpha;
      if (!on) continue;

      handle.mesh.position.x = s.x;
      handle.mesh.position.y = lineY;
      handle.mesh.position.z = s.z;

      // 原版 `setOrientation2D` 把局部 +Z 摆到方向 (dirX, dirZ) 上
      let rotY = handle.lastRotY;
      if (handle.metric.kind === 'strip') {
        const len = Math.hypot(s.dirX, s.dirZ);
        rotY = len > 1e-9 ? Math.atan2(s.dirX / len, s.dirZ / len) : 0;
        if (handle.mesh.rotation.y !== rotY) handle.mesh.rotation.y = rotY;
      } else {
        rotY = 0;
      }

      const moved = handle.lastX !== s.x || handle.lastZ !== s.z || handle.lastRotY !== rotY;
      if (handle.metric.kind === 'plane') {
        if (moved) pushPlane(handle, s);
      } else if (moved || handle.lastDistance !== s.distance || handle.lastOpen !== s.open) {
        pushStrip(handle, s, rotY);
      }
      if (handle.lastRgb !== s.rgb) pushColor(handle, s.rgb);
    }
  };

  return {
    setVisible(next: boolean): void {
      overlayVisible = next;
      if (!next) {
        lastSegments = null;
        for (const h of handles) h.mesh.setEnabled(false);
      }
    },

    setGlobalAlpha(next: number): void {
      const v = next < 0 ? 0 : next > 1 ? 1 : next;
      if (v === globalAlpha) return;
      globalAlpha = v;
      // 参数没变时 `apply` 里的 `lastX/lastDistance/lastRgb` 会挡住重复写顶点，
      // 所以这里重建一遍只是重算 `visibility` / `setEnabled`，代价是 5 次比较。
      if (lastSegments) apply(lastSegments);
    },

    update(prediction: AimPrediction | null, targetIsLegal: boolean): void {
      if (!overlayVisible || !prediction) {
        lastSegments = null;
        for (const h of handles) h.mesh.setEnabled(false);
        return;
      }
      lastSegments = computeAimSegments(prediction, targetIsLegal, metrics, PREDICT_MAX_DISTANCE);
      apply(lastSegments);
    },

    /*
     * ---- 两个**只读**观察口（调试面板用，不影响渲染）----
     *
     * 加它们的原因：主人报「某些角度母球的行进路线会消失」时，需要看到
     * **屏幕上那一条线**的 5 段可见性/长度、以及整条准星的 alpha 门控值。
     * 让面板自己再算一遍 `computeAimSegments()` 会**引入第二份真相**
     * （metrics 的球半径、`maxTime`、`targetIsLegal` 任何一处不一致就查错方向），
     * 所以直接读这两份内部状态。
     */
    get segments(): readonly AimSegmentFrame[] | null {
      return lastSegments;
    },

    get globalAlpha(): number {
      return globalAlpha;
    },

    dispose(): void {
      for (const h of handles) h.mesh.dispose();
      handles.length = 0;
      // ⚠️ 材质 dispose 默认不释放纹理，所以两张图集都要单独释放一次
      material.dispose();
      texture.dispose();
      maskTexture.dispose();
    },
  };
}
