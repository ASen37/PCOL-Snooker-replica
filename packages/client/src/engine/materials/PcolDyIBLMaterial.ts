/**
 * `PcolDyIBLMaterial` —— 球与球杆的**动态 IBL 材质**（原版自研，BabylonJS `PushMaterial` 子类）。
 *
 * 来源：`docs/12-PcolIBL与HDR逆向.md` §1（逐字还原）+ §7.1（3.2 移植要点）。
 * **这是一个「照抄」实现**：逻辑顺序、uniform 名、define 名、UBO 布局都与原版一致；
 * 引用规格时正文标注为 §x.y。
 *
 * ## 它和姊妹材质 `PcolCarpetMaterial` 的关系
 *
 * 结构照抄台呢材质（同一个作者、同一套写法）：`MaterialDefines` 子类 +
 * `isReadyForSubMesh` / `buildUniformLayout` / `bindForSubMesh` 三段式。
 * 差别在光照模型：台呢是**解析光**（`lightFragment`），本材质是**环境 IBL**：
 *
 * - `radSampler`：一张预烘焙的 radiance 立方体贴图（镜面反射，按粗糙度选 LOD）；
 * - `iradSampler0..7`：**8 张**辐照度立方体贴图，按 `vDynamicRatios[0..7]`
 *   加权求和（三线性插值在**纹理域**做，不是球谐系数）；
 * - `vDynamicRatios[8]`：DYAO（动态 AO，球靠近库边/袋口时自动压暗）。
 *
 * ## 🔴 必须 WebGL2
 *
 * 本材质的片元着色器最多同时声明 **13 个采样器**：
 *
 * | 用途 | 采样器 | 个数 |
 * | --- | --- | --- |
 * | 辐照度探针 | `iradSampler0..7`（`samplerCube`） | 8 |
 * | 镜面 radiance | `radSampler`（`samplerCube`） | 1 |
 * | 反照率 | `diffuseSampler` | 1 |
 * | 环境光遮蔽 | `aoSampler` | 1 |
 * | 反射率/粗糙度 | `reflectivityRoughnessSampler` | 1 |
 * | 环境 BRDF LUT | `environmentBrdfSampler` | 1 |
 *
 * **WebGL1 只有 8 个纹理单元**，编译期必然失败（`docs/13` §8.3 第 1 条）。
 * Babylon 3.2 会自动优先 WebGL2，所以运行时通常没问题；但如果设备只给出 WebGL1，
 * 症状是**着色器链接失败**（不是「画面变暗」），届时只能裁剪采样器数量。
 * 注意球体材质实际上不用 `diffuseSampler` / `reflectivityRoughnessSampler`
 * （宏没定义 → 采样器不进 effect），但 `iradSampler0..7` + `radSampler` +
 * `aoSampler` + `environmentBrdfSampler` 已经是 **11 个**，仍然超 WebGL1 上限。
 *
 * ## 三个容易踩的坑
 *
 * 1. **`vDynamicRatios` 是 loose uniform，不在 UBO 里**（§7.1 / §1.7.6）：
 *    它由片元着色器自己声明 `uniform float vDynamicRatios[9];`，用
 *    `effect.setArray(...)` 上传；**不要**把它加进 `buildUniformLayout`，
 *    否则 UBO 布局会与 UboDeclaration 错位。
 * 2. **`vAABB` 在 UBO 里是 `mat4`、非 UBO 里是 `mat3`**（§7.1 第 11 条）：
 *    `buildUniformLayout` 必须按 **16** 记长，但上传时用 `updateMatrix3x3`
 *    塞 9 个 float（着色器只用 `vAABB[0..2].xyz` 这些常量下标，两种布局都能编译）。
 *    长度写 9 会让它后面的 `pointSize` 偏移错位。
 * 3. **`MAINUV1` / `MAINUV2` 的置位时机**（§1.4 的顺序陷阱）：
 *    `_areTexturesDirty` 分支里先清成 `false`，随后
 *    `MaterialHelper.PrepareDefinesForMergedUV` 会在「纹理矩阵是单位阵」时
 *    重新把它们置 `true`。片元着色器用 `#define vDiffuseUV vMainUV1` 这种宏，
 *    `MAINUV1` 没被置位就会引用未声明的 varying → 编译失败。
 */
import { BABYLON, type BabylonNS } from '../babylon.js';
import { registerPcolDyIBLShaders } from '../shaders/pcolDyIBL.js';
import type { PcolLightProbeManager } from '../PcolLightProbeManager.js';

registerPcolDyIBLShaders(BABYLON);

/**
 * 本材质的 defines（§1.4 全集，逐项默认值照抄）。
 *
 * ⚠️ 构造函数末尾**必须** `rebuild()`：`MaterialDefines` 用 `_keys` 记录有哪些字段，
 * `reset()` 与 `toString()`（喂给着色器编译器的那串宏）都依赖它。
 */
class PcolDyIBLMaterialDefines extends BABYLON.MaterialDefines {
  MAINUV1 = false;
  MAINUV2 = false;
  DIFFUSE = false;
  DIFFUSEDIRECTUV = 0;
  AO = false;
  AODIRECTUV = 0;
  DYAO = false;
  REFLECTIVITYROUGHNESS = false;
  REFLECTIVITYROUGHNESSDIRECTUV = 0;
  TONEMAPPINGMODE = 0;
  RADIANCE = false;
  IRRADIANCE = false;
  USEPARALLAXCORRECTION = false;
  USELODFALLOFF = false;
  USERADIANCELODROUGHNESS = false;
  LODBASEDMICROSURFACE = false;
  ENVIRONMENTBRDF = false;

  CLIPPLANE = false;
  ALPHATEST = false;
  DEPTHPREPASS = false;
  POINTSIZE = false;
  NORMAL = false;
  UV1 = false;
  UV2 = false;
  VERTEXCOLOR = false;
  VERTEXALPHA = false;
  INSTANCES = false;

  /** 从 `PBRMaterialDefines` 抄来的两件遗留物：着色器里**从未使用** */
  PBR = true;
  USEPHYSICALLIGHTFALLOFF = true;

  constructor() {
    super();
    this.rebuild();
  }

  /** 原版覆写：这两个宏必须恒为 true */
  override reset(): void {
    super.reset();
    this.PBR = true;
    this.USEPHYSICALLIGHTFALLOFF = true;
  }
}

/** `lodFallOffFactor` 的字段（原版是个匿名对象字面量，这里给个名字） */
export interface LodFallOffFactor {
  /** 近端距离：这段距离内用 LOD0 */
  near: number;
  /** ⚠️ 原版存的是 `far - near`（差值），不是 `far` 本身 */
  farSubNear: number;
  /** radiance 的最大 LOD 增量 */
  radMax: number;
  /** irradiance 的最大 LOD 增量 */
  iradMax: number;
}

/** `lodFallOffFactor` 的初值（§1.3；`farSubNear = 0` 表示 `USELODFALLOFF` 关） */
function makeLodFallOffFactor(): LodFallOffFactor {
  return { near: 0, farSubNear: 0, radMax: 0, iradMax: 0 };
}

export class PcolDyIBLMaterial extends BABYLON.PushMaterial {
  /** 漫反射反照率（**线性空间**，无 `diffuseTexture` 时就是最终反照率） */
  readonly lodFallOffFactor: LodFallOffFactor = makeLodFallOffFactor();

  /** radiance 强度（会与管理器相乘），默认 1 */
  radianceLevel = 1;

  /** irradiance 强度（会与管理器相乘），默认 1 */
  irradianceLevel = 1;

  /** 是否让 radiance 的 LOD 跟随粗糙度（`log2(尺寸 * roughness²)`） */
  useRadianceLodRoughness = false;

  private _diffuseColor = new BABYLON.Color3(1, 1, 1);
  private _reflectivityColor = new BABYLON.Color3(0.04, 0.04, 0.04);
  private _roughness = 0;
  private _toneMappingMode = 1;

  private _diffuseTexture: BabylonNS.BaseTexture | null = null;
  private _aoTexture: BabylonNS.BaseTexture | null = null;
  private _reflectivityRoughnessTexture: BabylonNS.BaseTexture | null = null;

  /** 光照探针管理器（第 3 个构造参数注入，可为 `null` → 全部 IBL 宏关闭） */
  private _lightProbeManager: PcolLightProbeManager | null = null;

  /** 环境 BRDF LUT：由引擎内置 base64 PNG 生成（§1.2，**不需要任何美术资产**） */
  private _environmentBRDFTexture: BabylonNS.BaseTexture | null = null;

  /**
   * 上一次绑定到 `iradSampler0..7` 的 groupId（§1.6 / `docs/13` §8.3 第 5 条）。
   *
   * ⚠️ 这个缓存挂在**材质**上，而 `PcolIBLMeshData.groupId` 挂在**每个 mesh** 上——
   * 两者粒度不同，**不要合并**：同材质多 mesh 时前者是「当前 effect 里绑的是哪 8 张图」，
   * 后者是「该 mesh 上次落在哪个 cell」。
   */
  private _lastBindedLPGroupId = -1;

  constructor(
    name: string,
    scene: BabylonNS.Scene,
    lightProbeManager: PcolLightProbeManager | null = null,
  ) {
    super(name, scene);

    this._lightProbeManager = lightProbeManager;
    this._environmentBRDFTexture = BABYLON.TextureTools.GetEnvironmentBRDFTexture(scene);
  }

  override getClassName(): string {
    return 'PcolDyIBLMaterial';
  }

  // ------------------------------------------------------------ 属性

  get diffuseColor(): BabylonNS.Color3 {
    return this._diffuseColor;
  }
  set diffuseColor(value: BabylonNS.Color3) {
    this._diffuseColor = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get reflectivityColor(): BabylonNS.Color3 {
    return this._reflectivityColor;
  }
  set reflectivityColor(value: BabylonNS.Color3) {
    this._reflectivityColor = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get roughness(): number {
    return this._roughness;
  }
  set roughness(value: number) {
    this._roughness = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  /**
   * 色调映射（0 直通 / 1 Reinhard / 2 指数 / 3 ACES）。
   *
   * ⚠️ 着色器里是 `#if TONEMAPPINGMODE == n` 的**编译期**分支，
   * 所以必须走 **textures dirty** 通道（§1.4 末尾：它每帧无条件写入 defines）。
   */
  get toneMappingMode(): number {
    return this._toneMappingMode;
  }
  set toneMappingMode(value: number) {
    this._toneMappingMode = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get diffuseTexture(): BabylonNS.BaseTexture | null {
    return this._diffuseTexture;
  }
  set diffuseTexture(value: BabylonNS.BaseTexture | null) {
    this._diffuseTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get aoTexture(): BabylonNS.BaseTexture | null {
    return this._aoTexture;
  }
  set aoTexture(value: BabylonNS.BaseTexture | null) {
    this._aoTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get reflectivityRoughnessTexture(): BabylonNS.BaseTexture | null {
    return this._reflectivityRoughnessTexture;
  }
  set reflectivityRoughnessTexture(value: BabylonNS.BaseTexture | null) {
    this._reflectivityRoughnessTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  /** 光照探针管理器（构造注入；`dispose()` 后会置 `null`） */
  get lightProbeManager(): PcolLightProbeManager | null {
    return this._lightProbeManager;
  }

  /**
   * 距离 LOD 衰减（§1.3 原文）：
   *
   * ```js
   * this.lodFallOffFactor.near = near;
   * this.lodFallOffFactor.farSubNear = far - near;   // ⚠️ 存的是差值
   * this.lodFallOffFactor.radMax = radMax;
   * this.lodFallOffFactor.iradMax = iradMax;
   * ```
   *
   * 球体用 `setLodFallOff(1.5, 3, 5, 2)`；球杆用 `setLodFallOff(1.5, 10, 2, 1.5)`。
   * 语义：近处（< `near`）用 LOD0；到 `far` 处渐变到 radiance LOD `radMax` /
   * irradiance LOD `iradMax`，用来省掉真实的多级反射率预滤波。
   */
  setLodFallOff(near: number, far: number, radMax: number, iradMax: number): void {
    this.lodFallOffFactor.near = near;
    this.lodFallOffFactor.farSubNear = far - near;
    this.lodFallOffFactor.radMax = radMax;
    this.lodFallOffFactor.iradMax = iradMax;
    // 改动会影响 USELODFALLOFF 宏，必须重编
    this._markAllSubMeshesAsTexturesDirty();
  }

  // ------------------------------------------------------------ 就绪判断

  override needAlphaBlending(): boolean {
    return false;
  }

  override needAlphaTesting(): boolean {
    return false;
  }

  override getAlphaTestTexture(): BabylonNS.BaseTexture | null {
    return null;
  }

  /** 规格 §1.4，逐条对应 */
  override isReadyForSubMesh(
    mesh: BabylonNS.AbstractMesh,
    subMesh: BabylonNS.SubMesh,
    useInstances?: boolean,
  ): boolean {
    if (subMesh.effect && this.isFrozen && this._wasPreviouslyReady) {
      return true;
    }

    const scene = this.getScene();
    const engine = scene.getEngine();

    const bag = subMesh as unknown as { _materialDefines?: PcolDyIBLMaterialDefines };
    if (!bag._materialDefines) bag._materialDefines = new PcolDyIBLMaterialDefines();
    const defines = bag._materialDefines;
    const dirty = defines as unknown as {
      _renderId: number;
      _needNormals: boolean;
    };

    if (
      !this.checkReadyOnEveryCall &&
      subMesh.effect &&
      dirty._renderId === scene.getRenderId()
    ) {
      return true;
    }

    // 原版第一句就是这个（探针光照需要法线；没有 NORMAL 宏时着色器用 dFdx/dFdy 兜底）
    dirty._needNormals = true;

    const manager = this._lightProbeManager;

    if (defines._areTexturesDirty) {
      defines._needUVs = false;
      defines.MAINUV1 = false;
      defines.MAINUV2 = false;

      if (scene.texturesEnabled) {
        // ---- 光照探针：这是本材质与其它材质最大的不同 ----
        if (manager) {
          // 探针贴图是异步加载的 → 没就绪就返回 false（材质侧靠这个轮询推动加载）
          if (!manager.isReady()) return false;

          if (manager.radianceMap) {
            defines.RADIANCE = true;
            defines.USERADIANCELODROUGHNESS = this.useRadianceLodRoughness;
          } else {
            defines.RADIANCE = false;
            defines.USERADIANCELODROUGHNESS = false;
          }
          defines.IRRADIANCE = manager.hasGroup();
          defines.USEPARALLAXCORRECTION = !!manager.aabb;
          defines.USELODFALLOFF = this.lodFallOffFactor.farSubNear > 0;
        } else {
          defines.RADIANCE = false;
          defines.USERADIANCELODROUGHNESS = false;
          defines.IRRADIANCE = false;
          defines.USEPARALLAXCORRECTION = false;
          defines.USELODFALLOFF = false;
        }

        // `textureCubeLodEXT` 需要这个能力位（WebGL2 天然有）
        if (engine.getCaps().textureLOD) defines.LODBASEDMICROSURFACE = true;

        if (this._diffuseTexture) {
          if (!this._diffuseTexture.isReadyOrNotBlocking()) return false;
          BABYLON.MaterialHelper.PrepareDefinesForMergedUV(
            this._diffuseTexture,
            defines,
            'DIFFUSE',
          );
        } else {
          defines.DIFFUSE = false;
        }

        if (this._aoTexture) {
          if (!this._aoTexture.isReadyOrNotBlocking()) return false;
          defines.AO = true;
          // 立方体 AO（AODIRECTUV = 10）走 textureCube，不用 UV
          if (this._aoTexture.isCube) {
            defines.AODIRECTUV = 10;
          } else {
            BABYLON.MaterialHelper.PrepareDefinesForMergedUV(
              this._aoTexture,
              defines,
              'AO',
            );
          }
          defines.DYAO = !!(manager && manager.aabb && manager.aabb.useDyao);
        } else {
          defines.AO = false;
          defines.AODIRECTUV = 0;
          defines.DYAO = false;
        }

        if (this._reflectivityRoughnessTexture) {
          if (!this._reflectivityRoughnessTexture.isReadyOrNotBlocking()) return false;
          BABYLON.MaterialHelper.PrepareDefinesForMergedUV(
            this._reflectivityRoughnessTexture,
            defines,
            'REFLECTIVITYROUGHNESS',
          );
        } else {
          defines.REFLECTIVITYROUGHNESS = false;
        }

        if (this._environmentBRDFTexture) {
          if (!this._environmentBRDFTexture.isReady()) return false;
          defines.ENVIRONMENTBRDF = true;
        } else {
          defines.ENVIRONMENTBRDF = false;
        }
      } else {
        defines.RADIANCE = false;
        defines.USERADIANCELODROUGHNESS = false;
        defines.IRRADIANCE = false;
        defines.USEPARALLAXCORRECTION = false;
        defines.USELODFALLOFF = false;
        defines.DIFFUSE = false;
        defines.AO = false;
        defines.AODIRECTUV = 0;
        defines.DYAO = false;
        defines.REFLECTIVITYROUGHNESS = false;
        defines.ENVIRONMENTBRDF = false;
      }

      // 与纹理是否启用无关：只要进了这个分支就写入（原版语义）
      defines.TONEMAPPINGMODE = this._toneMappingMode;
    }

    if (defines._areMiscDirty) {
      defines.POINTSIZE = this.pointsCloud || scene.forcePointsCloud;
    }

    BABYLON.MaterialHelper.PrepareDefinesForAttributes(mesh, defines, true, false, false);
    BABYLON.MaterialHelper.PrepareDefinesForFrameBoundValues(
      scene,
      engine,
      defines,
      !!useInstances,
    );

    if (defines.isDirty) {
      defines.markAsProcessed();
      scene.resetCachedMaterial();

      // ---- attributes（§1.5）----
      const attribs = [BABYLON.VertexBuffer.PositionKind];
      if (defines.NORMAL) attribs.push(BABYLON.VertexBuffer.NormalKind);
      if (defines.UV1) attribs.push(BABYLON.VertexBuffer.UVKind);
      if (defines.UV2) attribs.push(BABYLON.VertexBuffer.UV2Kind);
      if (defines.VERTEXCOLOR) attribs.push(BABYLON.VertexBuffer.ColorKind);
      BABYLON.MaterialHelper.PrepareAttributesForInstances(attribs, defines);

      // ---- uniforms（§1.6）：注意 UBO 成员名也一并进 uniformsNames ----
      const uniforms = [
        'world',
        'view',
        'viewProjection',
        'vEyePosition',
        'vFogInfos', // 着色器里没有雾效实现，这两个是空转 uniform（§1.6 注）
        'vFogColor',
        'vClipPlane',
        'vDynamicRatios', // 🔴 loose uniform，长度 9，**不在 UBO 里**
        'vDiffuseColor',
        'vDiffuseInfos',
        'diffuseMatrix',
        'vAoInfos',
        'aoMatrix',
        'vReflectivityRoughnessInfos',
        'reflectivityRoughnessMatrix',
        'vLodFallOff',
        'vLightProbeInfos',
        'vReflectivity',
        'vAABB',
        'pointSize',
      ];

      // ---- samplers（§1.6）：13 个 → 必须 WebGL2（见文件头）----
      const samplers = [
        'diffuseSampler',
        'aoSampler',
        'radSampler',
        'iradSampler0',
        'iradSampler1',
        'iradSampler2',
        'iradSampler3',
        'iradSampler4',
        'iradSampler5',
        'iradSampler6',
        'iradSampler7',
        'reflectivityRoughnessSampler',
        'environmentBrdfSampler',
      ];

      // `["Material","Scene"]` 决定了 `#include<__decl__pcolDyIBL*>` 走 UBO 分支
      const uniformBuffers = ['Material', 'Scene'];

      /*
       * 🔴 **故意不调用 `MaterialHelper.PrepareUniformsAndSamplersList`**（与台呢材质的最大差别）。
       *
       * 原版这一句传的是 `(uniforms, samplers, defines)`。实测在**本工程实际加载的**
       * `babylon.js`（非 `babylon.max.js`）里，该函数的签名是
       *
       * ```js
       * PrepareUniformsAndSamplersList = function (uniformsListOrOptions, samplersList, defines) {
       *   ...
       *   for (var lightIndex = 0; lightIndex < maxSimultaneousLights; lightIndex++) {
       *     if (!defines["LIGHT" + lightIndex]) break;   // ← defines 缺失时在这里炸
       * ```
       *
       * 而 `babylon.d.ts` 声明的是 `(uniformsListOrOptions, samplersList?, defines?, maxSimultaneousLights?)`。
       * 两者不一致 → 无论怎么传，只要 `defines` 是 `undefined` 且默认
       * `maxSimultaneousLights = 4`，就会读 `defines["LIGHT0"]` →
       * `TypeError: Cannot read properties of undefined (reading 'LIGHT0')`（实测，浏览器里表现为页面异常）。
       *
       * **这一步对本材质本来就是空转**：它只会往数组里追加光照 uniform 与
       * shadow sampler，而 PcolDyIBLMaterial 不吃场景光源（defines 里没有 LIGHT 系列，
       * 着色器也不引用任何一个 `vLightData*`）。所以直接**不调用**，
       * 行为与原版想要的结果一致，同时躲开这个 3.2.0 的签名陷阱。
       */

      /*
       * ⚠️ 对象形式的 createEffect 在 3.2 的 d.ts 里要求 `EffectCreationOptions`
       * 的**全部字段**（`indexParameters` / `maxSimultaneousLights` /
       * `transformFeedbackVaryings`），而运行时只读我们给的这几个。
       * 台呢材质走的是「显式断言」那条路（它确实需要 maxSimultaneousLights）；
       * 本材质没有光照，于是**老老实实把三个字段都填上**，不引入断言。
       */
      subMesh.setEffect(
        engine.createEffect(
          'pcolDyIBL',
          {
            attributes: attribs,
            uniformsNames: uniforms,
            uniformBuffersNames: uniformBuffers,
            samplers,
            defines: defines.toString(),
            fallbacks: new BABYLON.EffectFallbacks(),
            onCompiled: this.onCompiled,
            onError: this.onError,
            // 本材质没有 `#include<...>[0..n]` 的数组宏，也不吃光照
            indexParameters: {},
            maxSimultaneousLights: 0,
            transformFeedbackVaryings: null,
          },
          engine,
        ),
        defines,
      );

      this.buildUniformLayout();
    }

    if (!subMesh.effect || !subMesh.effect.isReady()) return false;

    // 原版 §1.4 末尾：登记 mesh 的变换回调（`docs/13` §5.2 偏移 221844）
    manager?.watchMesh(mesh);

    dirty._renderId = scene.getRenderId();
    this._wasPreviouslyReady = true;
    return true;
  }

  /**
   * UBO 布局（§1.6 / §7.1 第 11 条）：顺序与 `pcolDyIBLUboDeclaration` **严格一致**。
   *
   * 🔴 `vAABB` 按 **16** 记长：UBO 声明里它是 `mat4`（非 UBO 的
   * `FragmentDeclaration` 里才是 `mat3`）。写 9 会让后面的 `pointSize` 偏移错位。
   */
  buildUniformLayout(): void {
    const ub = this._uniformBuffer;
    ub.addUniform('vDiffuseColor', 4);
    ub.addUniform('vDiffuseInfos', 2);
    ub.addUniform('diffuseMatrix', 16);
    ub.addUniform('vAoInfos', 2);
    ub.addUniform('aoMatrix', 16);
    ub.addUniform('vReflectivityRoughnessInfos', 2);
    ub.addUniform('reflectivityRoughnessMatrix', 16);
    ub.addUniform('vLodFallOff', 4);
    ub.addUniform('vLightProbeInfos', 4);
    ub.addUniform('vReflectivity', 4);
    ub.addUniform('vAABB', 16); // ← mat4（非 UBO 路径下着色器当 mat3 用）
    ub.addUniform('pointSize', 1);
    ub.create();
  }

  /** 规格 §1.6 */
  override bindForSubMesh(
    world: BabylonNS.Matrix,
    mesh: BabylonNS.Mesh,
    subMesh: BabylonNS.SubMesh,
  ): void {
    const effect = subMesh.effect;
    // 没有 effect 说明 `isReadyForSubMesh` 没通过（或已被引擎回收），直接跳过
    if (!effect) return;

    this._activeEffect = effect;
    this.bindOnlyWorldMatrix(world);
    this.bindViewProjection(effect);

    const scene = this.getScene();
    const manager = this._lightProbeManager;
    const mustRebind = this._mustRebind(scene, effect, mesh.visibility);

    // 原版：仅当「不是（UBO + 冻结 + 已同步）」时刷新数据。
    // ⚠️ 非 UBO 环境下 `update()` 内部会逐个 setFloat*/setMatrix*，
    //    所以同一份代码两条路径都能用（§7.1 第 4 条）。
    if (!(this._uniformBuffer.useUbo && this.isFrozen && this._uniformBuffer.isSync)) {
      this._uniformBuffer.bindToEffect(effect, 'Material');

      if (this._diffuseTexture) {
        this._uniformBuffer.updateFloat2(
          'vDiffuseInfos',
          this._diffuseTexture.coordinatesIndex,
          this._diffuseTexture.level,
        );
        BABYLON.MaterialHelper.BindTextureMatrix(
          this._diffuseTexture,
          this._uniformBuffer,
          'diffuse',
        );
      }

      if (this._aoTexture) {
        this._uniformBuffer.updateFloat2(
          'vAoInfos',
          this._aoTexture.coordinatesIndex,
          this._aoTexture.level,
        );
        // ⚠️ 立方体 AO 没有 2D 纹理矩阵（AO 分支里 `isCube` 时跳过）
        if (!this._aoTexture.isCube) {
          BABYLON.MaterialHelper.BindTextureMatrix(this._aoTexture, this._uniformBuffer, 'ao');
        }
      }

      if (this._reflectivityRoughnessTexture) {
        this._uniformBuffer.updateFloat2(
          'vReflectivityRoughnessInfos',
          this._reflectivityRoughnessTexture.coordinatesIndex,
          this._reflectivityRoughnessTexture.level,
        );
        BABYLON.MaterialHelper.BindTextureMatrix(
          this._reflectivityRoughnessTexture,
          this._uniformBuffer,
          'reflectivityRoughness',
        );
      }

      this._uniformBuffer.updateFloat4(
        'vReflectivity',
        this._reflectivityColor.r,
        this._reflectivityColor.g,
        this._reflectivityColor.b,
        this._roughness,
      );

      // ---- 探针参数：x = radiance 立方体边长、y = radiance 强度、z = irradiance 强度 ----
      this._uniformBuffer.updateFloat4(
        'vLightProbeInfos',
        manager && manager.radianceMap ? manager.radianceMap.getSize().width : 0,
        (manager ? manager.radianceLevel : 1) * this.radianceLevel,
        (manager ? manager.irradianceLevel : 1) * this.irradianceLevel,
        0,
      );

      // 视差校正用的 AABB：9 个 float（UBO 里当 mat4，非 UBO 里当 mat3）
      if (manager && manager.aabb) {
        this._uniformBuffer.updateMatrix3x3('vAABB', manager.aabb.array);
      }

      if (this.lodFallOffFactor.farSubNear > 0) {
        this._uniformBuffer.updateFloat4(
          'vLodFallOff',
          this.lodFallOffFactor.near,
          this.lodFallOffFactor.farSubNear,
          this.lodFallOffFactor.radMax,
          this.lodFallOffFactor.iradMax,
        );
      }

      if (this.pointsCloud) {
        this._uniformBuffer.updateFloat('pointSize', this.pointSize);
      }

      this._uniformBuffer.updateColor4(
        'vDiffuseColor',
        this._diffuseColor,
        this.alpha * mesh.visibility,
      );
    } else {
      // 冻结 + UBO 已同步的分支：仍然要绑 UBO（原版把 bindToEffect 放在更新分支之外）
      this._uniformBuffer.bindToEffect(effect, 'Material');
    }

    if (scene.texturesEnabled) {
      // `StandardMaterial.DiffuseTextureEnabled` 是原版就有的全局开关
      if (this._diffuseTexture && BABYLON.StandardMaterial.DiffuseTextureEnabled) {
        effect.setTexture('diffuseSampler', this._diffuseTexture);
      }
      if (this._aoTexture) {
        effect.setTexture('aoSampler', this._aoTexture);
      }
      if (this._reflectivityRoughnessTexture) {
        effect.setTexture('reflectivityRoughnessSampler', this._reflectivityRoughnessTexture);
      }
      if (manager && manager.radianceMap) {
        effect.setTexture('radSampler', manager.radianceMap);
      }
      if (this._environmentBRDFTexture) {
        effect.setTexture('environmentBrdfSampler', this._environmentBRDFTexture);
      }
    }

    BABYLON.MaterialHelper.BindClipPlane(effect, scene);

    // 原版三级回退：forcedViewPosition → mirroredCameraPosition → activeCamera.globalPosition
    // ⚠️ 前两者是 **Vector3**，第三个才是 Camera（`vEyePosition.w` 右手系为 -1，翻法线用）
    const eye =
      scene._forcedViewPosition ??
      scene._mirroredCameraPosition ??
      scene.activeCamera?.globalPosition ??
      BABYLON.Vector3.Zero();
    const rightHanded = scene.useRightHandedSystem === (scene._mirroredCameraPosition != null);
    effect.setFloat4('vEyePosition', eye.x, eye.y, eye.z, rightHanded ? -1 : 1);

    // ---- 探针数据：这三段**不受冻结分支保护**（只要有 effect 就执行）----
    if (manager) {
      const data = manager.getIBLData(mesh.uniqueId);
      if (data) {
        // ① 脏才重算 9 个分量
        if (data.isDirty) manager.updateDynamicRatios(mesh, data);

        // ② 「组变化才换贴图」：与材质粒度的 `_lastBindedLPGroupId` 比较
        if (manager.hasGroup() && (mustRebind || data.groupId !== this._lastBindedLPGroupId)) {
          this._lastBindedLPGroupId = data.groupId;
          const probes = manager.getGroup(data.groupId).probes;
          // ⚠️ 绑定顺序**照抄原版**（0,1,4,5,2,3,6,7）——着色器里的加权顺序是
          //    另一套（0,1,4,5 无条件 + 2,3,6,7 门控），两者都对得上各自的语义。
          effect.setTexture('iradSampler0', this._probeTexture(manager, probes[0]));
          effect.setTexture('iradSampler1', this._probeTexture(manager, probes[1]));
          effect.setTexture('iradSampler4', this._probeTexture(manager, probes[4]));
          effect.setTexture('iradSampler5', this._probeTexture(manager, probes[5]));
          effect.setTexture('iradSampler2', this._probeTexture(manager, probes[2]));
          effect.setTexture('iradSampler3', this._probeTexture(manager, probes[3]));
          effect.setTexture('iradSampler6', this._probeTexture(manager, probes[6]));
          effect.setTexture('iradSampler7', this._probeTexture(manager, probes[7]));
        }

        // ③ 每帧上传 9 个 float（loose uniform，不走 UBO）
        if (manager.hasGroup() || (manager.aabb && manager.aabb.useDyao)) {
          effect.setArray('vDynamicRatios', Array.from(data.dynamicRatios));
        }
      }
    }

    this._uniformBuffer.update();
    this._afterBind(mesh, this._activeEffect);
  }

  /** 取某个探针下标对应的贴图对象（找不到返回 `null`，交给 Babylon 忽略） */
  private _probeTexture(
    manager: PcolLightProbeManager,
    probeIndex: number,
  ): BabylonNS.BaseTexture | null {
    const texture = manager.grid.probes[probeIndex]?.texture ?? null;
    return texture as unknown as BabylonNS.BaseTexture | null;
  }

  // ------------------------------------------------------------ 其余接口

  /**
   * 原版收集三张自有纹理里「带动画」的那些。
   *
   * ⚠️ 3.2 的 `PushMaterial` 基类**没有** `getAnimatables`（它是 `IAnimatable`
   * 的成员，`Material` 只在 `getActiveTextures` 等处有默认实现），
   * 所以这里**不能写 `override`**——加了会报 TS4113。
   */
  getAnimatables(): BabylonNS.IAnimatable[] {
    const animatables: BabylonNS.IAnimatable[] = [];
    for (const tex of [
      this._diffuseTexture,
      this._aoTexture,
      this._reflectivityRoughnessTexture,
    ]) {
      if (tex && tex.animations && tex.animations.length > 0) animatables.push(tex);
    }
    return animatables;
  }

  override getActiveTextures(): BabylonNS.BaseTexture[] {
    const active = super.getActiveTextures();
    for (const tex of [
      this._diffuseTexture,
      this._aoTexture,
      this._reflectivityRoughnessTexture,
    ]) {
      if (tex) active.push(tex);
    }
    return active;
  }

  override hasTexture(texture: BabylonNS.BaseTexture): boolean {
    if (super.hasTexture(texture)) return true;
    return (
      this._diffuseTexture === texture ||
      this._aoTexture === texture ||
      this._reflectivityRoughnessTexture === texture
    );
  }

  /**
   * 释放（§1.6 末尾）。
   *
   * - `forceDisposeTextures` 时释放三张自有纹理；
   * - 环境 BRDF 纹理**只在与场景缓存不是同一份时**才释放
   *   （`TextureTools.GetEnvironmentBRDFTexture` 把它缓存在 `scene._environmentBRDFTexture`
   *    上，多个材质共享同一张，误释放会让别的材质变黑）；
   * - 最后把 `_lightProbeManager` 置 `null`（原版行为）。
   */
  override dispose(forceDisposeEffect?: boolean, forceDisposeTextures?: boolean): void {
    if (forceDisposeTextures) {
      this._diffuseTexture?.dispose();
      this._aoTexture?.dispose();
      this._reflectivityRoughnessTexture?.dispose();
      this._diffuseTexture = null;
      this._aoTexture = null;
      this._reflectivityRoughnessTexture = null;
    }

    const scene = this.getScene() as unknown as {
      _environmentBRDFTexture?: BabylonNS.BaseTexture | null;
    };
    if (scene._environmentBRDFTexture !== this._environmentBRDFTexture) {
      this._environmentBRDFTexture?.dispose();
    }
    this._environmentBRDFTexture = null;

    this._lightProbeManager = null;
    super.dispose(forceDisposeEffect, forceDisposeTextures);
  }

  /** 原版直接抛错（`"PcolDyIBLMaterial no clone implemented"`），保持一致 */
  override clone(_name: string): never {
    throw new Error('PcolDyIBLMaterial no clone implemented');
  }
}
