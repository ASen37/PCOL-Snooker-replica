/**
 * 球在台呢上的**假接触阴影**（blob shadow，不是阴影贴图）。
 *
 * 来源：`1.chunk.js` 偏移 ≈41737 / ≈9758 / ≈37628 / ≈40326 / ≈43850，
 *       着色器 `assets/shader/planebatch.{vertex,fragment}.fx`（2026-10 核对）
 *
 * ## 一、原版是怎么做的
 *
 * **① 每颗球建一块平面**（`_smartCreateBallMesh`，≈41737，逐字抄录）：
 *
 * ```js
 * if (!o.shadow) {
 *   const t = z[this._sceneId];
 *   let e = it.createPlane("shadow", !1, 2.6 * o.radius, 2.6 * o.radius, 0, 0, 0);
 *   t.customizeShadow(e);
 *   this._tableView.addChildb(e, !1);
 *   o.shadow = e;
 * }
 * ```
 *
 * 注意最后三个实参 `0, 0, 0` —— `createPlane` 的签名是
 * `createPlane(frame, withOrientation, width, height, r, g, b, offsetX, offsetY, offsetZ)`，
 * 所以它们是这块平面的 **RGB**，即**平面颜色被显式设成纯黑**
 * （`J` 的构造函数默认是 `(1,1,1)`）。第 3/4 个实参 `2.6 * radius` 是**边长**
 * （width / height），不是「2.6 倍直径」。
 *
 * **② 透明度**（`customizeShadow`，≈9758）：
 *
 * ```js
 * customizeShadow: function (t) { t.alpha = t.displayAlpha = .8 }
 * ```
 *
 * **③ 每帧跟随**（`syncBalls`，≈37628）：
 *
 * ```js
 * const i = this._playArea.position.y;          // ← 阈值 = 台面高度
 * ...
 * r.position.y < i
 *   ? n.shadow.alpha = 0                        // 球心低于台面（进袋/离台）→ 隐藏
 *   : (n.shadow.alpha = n.shadow.displayAlpha,  // 否则 = 0.8
 *      n.shadow.copyPositionXYZ(n.position.x, 0, n.position.z));
 * ```
 *
 * `copyPositionXYZ(x, 0, z)` 里的 `0` 是**平面在批处理网格里的局部 y**，
 * 不是世界 y——批处理网格自己是
 * `this.position.copyFromFloats(r.position.x, r.position.y + .001, r.position.z)`
 * （`table2d` 构造函数，≈20580），所以阴影的世界 y = **playArea.y + 0.001**。
 *
 * **④ 时间轴回放**（≈40326）与 **⑤ 销毁**（≈43850）：
 *
 * ```js
 * n[t].shadow.copyPositionXYZ(x, 0, z), n[t].shadow.alpha = n[t].shadow.displayAlpha
 * _disposeBallMesh(t){ t.shadow && (t.shadow.dispose(), t.shadow = null), t.dispose() }
 * ```
 *
 * ## 二、那块平面用的材质（已查清：**不是** `StandardMaterial`）
 *
 * 平面被挂到 `this._tableView`，而 `_tableView = new it("table2d", scene, tableUI, tableMask, playArea)`
 * （≈42920）。`it` 是**批处理网格**（`class it extends s.Mesh`，≈20580）：
 *
 * ```js
 * let a = new K("MeshBatchMat", e, "planebatch",
 *   { attributes: ["position", "uv", "alpha", "color"],
 *     uniforms: ["world", "viewProjection", "border", "textureSampler", "maskSampler"],
 *     needAlphaBlending: !0 });                       // ← 标准 alpha 混合
 * n.wrapU = s.Texture.CLAMP_ADDRESSMODE; n.wrapV = s.Texture.CLAMP_ADDRESSMODE;
 * a.setTexture("sourceSampler", i);                    // i = tableUI（图集）
 * a.setTexture("maskSampler", n);                      // n = tableMask
 * a.setVector4("border", new s.Vector4(r.position.x, r.position.z, r.size.w, r.size.h));
 * ```
 *
 * `K extends s.ShaderMaterial`，着色器就是本仓库 `assets/shader/` 里的那两个文件，
 * **逐字**（`planebatch.fragment.fx`）：
 *
 * ```glsl
 * vec4 sourceColor = texture2D(sourceSampler, vUV);
 * float mask = texture2D(maskSampler, vMaskUV).r;
 * gl_FragColor = vec4( sourceColor.rgb * vColor, sourceColor.a * mask * vAlpha);
 * ```
 *
 * 代入阴影平面的参数（`vColor` = 平面 RGB = **(0,0,0)**、`vAlpha` = 0.8、
 * `sourceColor` = 图集 `shadow` 帧）：
 *
 * > **输出颜色 = 纯黑，输出 alpha = 图集 alpha × 台面遮罩 × 0.8**，
 * > 配合 `needAlphaBlending: true` 的默认 `alphaMode = ALPHA_COMBINE`
 * > 得到 `dst × (1 − a)` —— 也就是**把台呢压暗**。
 *
 * 图集帧本身（`1a2152a3740bde223ab5523cc9458021.png` 的 `shadow` 帧，162×162）
 * 软边全在 **alpha 通道**里：中心 alpha=1、四角 alpha=0、均值 0.41（实测），
 * RGB 是灰的但被 `vColor` 乘成 0，所以**它的 RGB 完全没用**。
 *
 * ## 三、本工程怎么复刻（等价，不引 planebatch）
 *
 * 原版那块平面是 `table2d` 批处理的子项，和力度条 / 准星 / respot 图标共用一个
 * draw call、一份自研 `ShaderMaterial`。本工程还没有 UI 层，为一块阴影单独引
 * 一整套批处理属于过度设计；而且 `engine/materials/*`、`engine/shaders/*`
 * 是**禁改目录**（见任务约束）。
 *
 * 所以这里用 stock `StandardMaterial` 复刻**同一个混合结果**：
 *
 * | 原版 planebatch | 本工程 `StandardMaterial` | 结果 |
 * |---|---|---|
 * | `vColor = (0,0,0)` | `diffuseColor` / `emissiveColor` / `ambientColor` = 黑 + `disableLighting` | 片段 RGB = 0 |
 * | `sourceColor.a` | `diffuseTexture.hasAlpha = true` + `useAlphaFromDiffuseTexture = true` | alpha = 图集 alpha |
 * | `vAlpha`（平面 alpha，0.8） | `mesh.visibility = 0.8` | alpha × 0.8 |
 * | `mask`（台面遮罩） | **不做**（见下） | 少了台面边界裁剪 |
 * | `needAlphaBlending: !0` → `ALPHA_COMBINE` | 默认 `alphaMode` 也是 `ALPHA_COMBINE` | `dst × (1 − a)`，压暗台呢 |
 *
 * ⚠️ `mesh.visibility` 之所以能当「平面 alpha」用：Babylon 3.2 绑定时
 * `vDiffuseColor.a = material.alpha * mesh.visibility`
 * （`babylon.max.js` → `StandardMaterial.bindForSubMesh`），
 * 而像素着色器里 `#ifdef ALPHAFROMDIFFUSE alpha *= baseColor.a;`
 * （`defaultPixelShader`）。两者相乘正好是「图集 alpha × 0.8」，
 * 且 `visibility` 是**逐网格**的，与材质共用不冲突。
 *
 * ⚠️ **不复制 `mask`**：原版把 UI 裁到台面内框（`mask-table` 贴图 + `border` uniform，
 * UV 在顶点着色器里按**世界坐标**算），越界部分不画。阴影跟着球走，而球永远在台面内
 * （进袋的 alpha 已经 =0），唯一可能越界的是「贴着袋口的球」那一两帧——那里本来就是
 * 一个黑洞，看不出差别。要复刻它得每帧把世界坐标投影成 mask 的 UV
 * （`StandardMaterial` 的贴图 UV 来自顶点属性，做不出「随位置滑动」的投影），
 * 收益与代价不成比例。**这是已知偏离，不是遗漏。**
 *
 * ## 四、本工程的坐标与阈值
 *
 * | 量 | 原版 | 本工程 | 依据 |
 * |---|---|---|---|
 * | 台面高度 | `playArea.position.y = 0.88` | `PLAY_AREA.position.y = 0.88` | `1.chunk.js` ≈7344；物理 `ground` 碰撞面中心 y = 0.8800（`docs/06` §11） |
 * | 阴影世界 y | `0.88 + 0.001` | `0.88 + SHADOW_Y_OFFSET` | 见 `SHADOW_Y_OFFSET` 的说明 |
 * | 隐藏阈值 | `ball.position.y < playArea.position.y` | 同左（`isShadowVisible`） | 球心低于**台面**（不是「台面 + 半径」）即隐藏 |
 * | 平面尺寸 | `2.6 × radius`（边长） | 同左 | 半径 0.02625 → 边长 0.06825 |
 * | 平面 alpha | `alpha = displayAlpha = 0.8` | 同左 | `customizeShadow` |
 *
 * ⚠️ **平面不能挂成球的子节点**：球的 `rotationQuaternion` 每帧在转，
 * 子节点会跟着翻滚。所以它是一块独立的网格，只在 x/z 上跟随
 * （原版也是这么做的——它挂在批处理网格上，而不是挂在球上）。
 */
import { PLAY_AREA } from '@pcol/sim-core';
import { textureUrl } from '../assets/manifest.js';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';

/**
 * 图集里 `shadow` 帧的矩形（原版 `Q.frames.shadow`，逐字抄录）。
 *
 * 该帧是一块**软黑斑**：alpha 从中心的 1 渐变到四角的 0，RGB 是灰的
 * （原版 `vColor = (0,0,0)` 会把它乘成 0，所以灰度没有意义）。
 */
export const SHADOW_FRAME = { x: 43, y: 307, w: 162, h: 162 } as const;

/** 图集尺寸（原版 `Q.w = Q.h = 512`） */
export const SHADOW_ATLAS_SIZE = 512;

/** 平面 alpha（原版 `customizeShadow`：`t.alpha = t.displayAlpha = .8`） */
export const SHADOW_ALPHA = 0.8;

/**
 * 平面边长系数（**原版数值**）。
 *
 * `createPlane("shadow", !1, 2.6 * o.radius, 2.6 * o.radius, …)` 的第 3/4 个实参
 * 是 width / height，所以边长 = `2.6 × 球半径`（半径 0.02625 → 0.06825 m），
 * **不是** 2.6 × 直径。
 */
export const SHADOW_SIZE_FACTOR = 2.6;

/**
 * 阴影平面相对台面的抬高量（米）。
 *
 * 原版是 +0.001（`table2d` 批处理网格的位置 = `playArea.position.y + .001`）。
 * 本工程取 **0.002**（原版的两倍）：
 *
 * - 相机的 `minZ = 0.01`（原版数值）而 `maxZ` 是 Babylon 默认的 **10000**，
 *   这个深度范围下台面附近的深度分辨率只有 ~0.04 mm（24 位）/ ~11 mm（16 位，
 *   低端 GPU / 移动端可能只给 16 位），1 mm 在 16 位深度缓冲上会 z-fighting；
 * - 2 mm 相对 68 mm 宽的平面是 3%，肉眼无法从「浮空」上分辨出来
 *   （实测特写低角度截图无 z-fighting 闪烁、无可见的浮空缝）。
 *
 * ⚠️ 这里**没有**用 `material.zOffset`（多边形偏移）：Babylon 3.2 的
 * `gl.polygonOffset(zOffset, 0)` 只给 factor、不给 units，掠射角下偏移量按深度斜率
 * 放大，反而可能让阴影「爬到球的下缘之上」形成光晕。抬高 y 更可控。
 */
export const SHADOW_Y_OFFSET = 0.002;

/** 阴影网格的名字前缀（原版所有平面都叫 `shadow`；本工程需要唯一网格名） */
export const SHADOW_MESH_PREFIX = 'ball-shadow-';

/**
 * 阴影网格的 4 个 UV（**平铺成 8 个数**），顺序与 `MeshBuilder.CreateGround`
 * 的顶点顺序一致。
 *
 * ## 为什么需要重排
 *
 * 原版 `Q.getUVs("shadow")`（≈18329，逐字抄录）返回的是
 * `createPlane` 的顶点顺序，即「(minX,minZ) → (maxX,minZ) → (maxX,maxZ) → (minX,maxZ)」：
 *
 * ```js
 * e = [ r/s, (n-(a+l))/n,      // (uLeft , vBottom)
 *       (r+o)/s, (n-(a+l))/n,  // (uRight, vBottom)
 *       (r+o)/s, (n-a)/n,      // (uRight, vTop)
 *       r/s, (n-a)/n ];        // (uLeft , vTop)
 * ```
 *
 * 而 Babylon `VertexData.CreateGround` 的顶点顺序是
 * `(-x,+z) → (+x,+z) → (-x,-z) → (+x,-z)`（源码：`row` 是 z 的**降序**、
 * `col` 是 x 的升序），所以本工程按 `[6,7, 4,5, 0,1, 2,3]` 重排。
 *
 * 说明：v 的公式 `(n-(a+l))/n` / `(n-a)/n` 与 Babylon `Texture` 的
 * **默认 `invertY = true`**（源码 `function Texture(url, scene, noMipmap, invertY = true, …)`）
 * 是自洽的——图集里 y 越小（越靠上）的行对应越大的 v。
 * 不过这块斑是**中心对称**的，即使翻转也看不出区别。
 */
export function shadowGroundUvs(): number[] {
  const { x, y, w, h } = SHADOW_FRAME;
  const n = SHADOW_ATLAS_SIZE;
  const uLeft = x / n;
  const uRight = (x + w) / n;
  const vBottom = (n - (y + h)) / n;
  const vTop = (n - y) / n;
  // [v0=(-x,+z), v1=(+x,+z), v2=(-x,-z), v3=(+x,-z)]
  return [uLeft, vTop, uRight, vTop, uLeft, vBottom, uRight, vBottom];
}

/**
 * 原版 `Q.getUVs("shadow")` 的**逐字**结果（8 个数，`createPlane` 顶点顺序）。
 *
 * 只用来交叉验证 `shadowGroundUvs()` 的重排是对的（见单元测试），
 * 运行时不用它。
 */
export function shadowFrameUvs(): number[] {
  const { x, y, w, h } = SHADOW_FRAME;
  const n = SHADOW_ATLAS_SIZE;
  const r = x;
  const a = y;
  const o = w;
  const l = h;
  return [
    r / n,
    (n - (a + l)) / n,
    (r + o) / n,
    (n - (a + l)) / n,
    (r + o) / n,
    (n - a) / n,
    r / n,
    (n - a) / n,
  ];
}

/**
 * 该不该显示阴影（原版 `r.position.y < i` 的语义，`i = this._playArea.position.y`）。
 *
 * 阈值就是**台面高度本身**：球心低于台面 ⇒ 球已落进袋里/掉出台面 ⇒ 隐藏阴影。
 * 注意**不含半径**——静止在台呢上的球球心是 `台面 + 半径`，本来就大于阈值。
 *
 * @param ballCenterY 球心世界 y
 * @param tableY 台面世界 y（`PLAY_AREA.position.y`）
 */
export function isShadowVisible(ballCenterY: number, tableY: number): boolean {
  return ballCenterY >= tableY;
}

export interface BallShadowSet {
  /** 阴影网格，下标与 `BallMeshSet.meshes` 一一对应 */
  readonly meshes: BabylonNS.Mesh[];
  /** 22 块阴影共用的材质（原版所有平面同属一个批处理网格） */
  readonly material: BabylonNS.StandardMaterial;
  /** 图集贴图（`table-ui`），`dispose()` 时释放 */
  readonly texture: BabylonNS.Texture;
  /** 每帧调用：跟随球的 x/z、按球的高度切换可见性 */
  update(): void;
  dispose(): void;
}

export interface CreateBallShadowsOptions {
  /** 要跟随的球（`BallMeshSet.meshes`），下标决定阴影的下标 */
  readonly ballMeshes: readonly BabylonNS.Mesh[];
  /** 球半径，默认取物理内核参数（`2.6 × radius` 是平面边长） */
  radius?: number;
  /** 台面高度，默认真实台面高度 `PLAY_AREA.position.y` */
  tableY?: number;
}

/**
 * 给每颗球建一块阴影平面（22 块），并返回一个每帧调用的 `update()`。
 *
 * ⚠️ **必须在球建好之后**调用（要读球的初始 x/z 来摆第一帧的位置）。
 * ⚠️ 贴图是异步加载的：`table-ui` 就绪之前 `StandardMaterial.isReady()` 为 false，
 *    阴影**不渲染**（不是变黑），几帧后自动出现。
 */
export function createBallShadows(
  scene: BabylonNS.Scene,
  options: CreateBallShadowsOptions,
): BallShadowSet {
  const radius = options.radius ?? 0.02625;
  const tableY = options.tableY ?? PLAY_AREA.position.y;
  const size = SHADOW_SIZE_FACTOR * radius;
  const balls = options.ballMeshes;

  // ---- 图集贴图：整张 table-ui，UV 只取 shadow 那一块（烘进顶点）----
  // ⚠️ 自己 new 一份 Texture 实例（Babylon 的内部纹理按 URL 缓存，不会重复上传），
  //    这样 hasAlpha / wrap 的改动不会波及将来复用同一张图集的 UI。
  const texture = new BABYLON.Texture(textureUrl('table-ui'), scene);
  texture.name = 'ball-shadow-table-ui';
  // hasAlpha 是 ALPHAFROMDIFFUSE 的开关（`_shouldUseAlphaFromDiffuseTexture()` 要求它）
  texture.hasAlpha = true;
  // 原版：`tableUI.wrapU = tableUI.wrapV = Texture.CLAMP_ADDRESSMODE`
  texture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  // ---- 材质：22 块共用一份（原版所有平面同属一个批处理网格）----
  const material = new BABYLON.StandardMaterial('ball-shadow-mat', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  // 纯黑：对应原版 `createPlane(..., 0, 0, 0)` 的 vColor
  material.diffuseColor = color3(0, 0, 0);
  material.emissiveColor = color3(0, 0, 0);
  material.specularColor = color3(0, 0, 0);
  // 场景环境光 × 材质环境色才是 vAmbientColor，这里按黑锁死（原版也不吃光照）
  material.ambientColor = color3(0, 0, 0);
  material.disableLighting = true;
  // 单面剔除（保持默认 true，这里显式写出来是为了记录实测结论）：
  // `MeshBuilder.CreateGround` 的四边形朝上就是**正面**——运行时只把 backFaceCulling
  // 从 false 改成 true、其余一律不动，逐像素差分 = 0（22738 个被压暗的像素完全一致）。
  // 所以按单面渲染即可（与普通贴花一致），相机转到台面以下时也不会在台呢背面看到黑斑。
  material.backFaceCulling = true;
  // 不写 `alphaMode`：StandardMaterial 默认就是 Engine.ALPHA_COMBINE，
  // 即 `src × srcA + dst × (1 − srcA)`；src 是纯黑 ⇒ `dst × (1 − a)`（压暗）。

  const uvs = shadowGroundUvs();
  const meshes: BabylonNS.Mesh[] = [];

  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i];
    const mesh = BABYLON.MeshBuilder.CreateGround(
      `${SHADOW_MESH_PREFIX}${i}`,
      // 1 个 subdivision = 一个四边形（等价于原版 createPlane 的 2 三角形）
      { width: size, height: size, subdivisions: 1, updatable: true },
      scene,
    );
    // 用图集里 shadow 那一块替换掉地面的默认 UV（0..1）
    mesh.updateVerticesData(BABYLON.VertexBuffer.UVKind, uvs);

    mesh.material = material;
    // 原版每块平面的 alpha = displayAlpha = 0.8；共用材质时改由逐网格的 visibility 承担
    mesh.visibility = SHADOW_ALPHA;
    // 阴影不参与拾取、不接收阴影贴图（场景里也没有阴影贴图）
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    // 平面水平（CreateGround 的法线 +Y），贴在台面之上 SHADOW_Y_OFFSET
    mesh.position = vec3(ball.position.x, tableY + SHADOW_Y_OFFSET, ball.position.z);

    meshes.push(mesh);
  }

  return {
    meshes,
    material,
    texture,

    update(): void {
      for (let i = 0; i < meshes.length; i++) {
        const ball = balls[i];
        const shadow = meshes[i];
        if (!ball || !shadow) continue;

        // 原版 `r.active` 为 false 时 → `n.isVisible = !1, n.shadow.alpha = 0`
        const visible = ball.isVisible && isShadowVisible(ball.position.y, tableY);
        const target = visible ? SHADOW_ALPHA : 0;
        if (shadow.visibility !== target) shadow.visibility = target;
        if (!visible) continue;

        // 原版 `copyPositionXYZ` 自带「三个分量都没变就短路」的早退，这里照做
        const p = ball.position;
        if (shadow.position.x !== p.x || shadow.position.z !== p.z) {
          shadow.position.x = p.x;
          shadow.position.z = p.z;
        }
        // y 恒为 `台面 + SHADOW_Y_OFFSET`（球是圆的，阴影永远平铺在台呢上）
      }
    },

    dispose(): void {
      for (const m of meshes) m.dispose();
      meshes.length = 0;
      // ⚠️ 材质 dispose 默认不释放纹理，所以图集要单独释放一次
      material.dispose();
      texture.dispose();
    },
  };
}
