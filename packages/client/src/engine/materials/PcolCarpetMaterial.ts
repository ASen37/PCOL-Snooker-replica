/**
 * `PcolCarpetMaterial` —— 台呢材质（原版自研，BabylonJS `PushMaterial` 子类）。
 *
 * 来源：`docs/11-PcolCarpetMaterial逆向.md`（从 `1.chunk.js` 逐字节提取）。
 * **这是一个「照抄」实现**，逻辑顺序、uniform 名、define 名、UBO 布局都与原版一致；
 * 引用规格时正文标注为 §x.y。
 *
 * ## 它为什么长得这么怪
 *
 * - **台呢的绿色来自 uniform**（`vDiffuseColor`），不是贴图。四个贴图全是调制：
 *   `diffuseOverlay` 插值叠加、`diffuseBase` 乘性调制、`chaotic` 只改法线、
 *   `lightmap` 的 R/G/B **三分量各管一件事**（§6）。
 * - **`texture.level` 一个旋钮管三处**：diffuseBase 的 mix 因子、overlay 的 alpha 倍率、
 *   混沌法线的强度（level=0 时法线贴图完全不生效）。
 * - **`tonemappingMode` 是编译期分支**（`#if TONEMAPPINGMODE == n`），
 *   所以它走的是 **textures dirty** 通道（原版的 `expandToProperty` 就是这么挂的）。
 *
 * ## 与原版的两处关系
 *
 * | 项 | 处理 |
 * |---|---|
 * | 片元着色器「无法线 + CHAOTIC」分支缺右括号 | **已修正**（生成器注释里写明）。该分支在带法线的台呢网格上不会编译到 |
 * | `SPECULARTERM` 从未被赋值（原版死代码） | **保留原样**——所有高光项不生效，`reflectance` 恒为 `max(reflectivityColor)` |
 */
import { BABYLON, type BabylonNS } from '../babylon.js';
import { registerPcolCarpetShaders } from '../shaders/pcolCarpet.js';

registerPcolCarpetShaders(BABYLON);

/**
 * 本材质的 defines（规格 §0.2）。
 *
 * ⚠️ 构造函数末尾**必须** `rebuild()`：`MaterialDefines` 用 `_keys` 记录有哪些字段，
 *    `reset()` 与 `toString()`（喂给着色器编译器的那串宏）都依赖它。
 */
class PcolCarpetMaterialDefines extends BABYLON.MaterialDefines {
  MAINUV1 = false;
  MAINUV2 = false;

  CHAOTIC = false;
  CHAOTICDIRECTUV = 0;
  DIFFUSEBASE = false;
  DIFFUSEBASEDIRECTUV = 0;
  DIFFUSEOVERLAY = false;
  DIFFUSEOVERLAYDIRECTUV = 0;
  LIGHTMAP = false;
  LIGHTMAPDIRECTUV = 0;

  TONEMAPPINGMODE = 0;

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

  /** 原版恒定开启（PBR 版 PBR 路径） */
  PBR = true;
  USEPHYSICALLIGHTFALLOFF = true;

  constructor() {
    super();
    this.rebuild();
  }

  /**
   * 原版覆写：`reset()` 会把所有布尔字段清成 false，
   * 但 `PBR` / `USEPHYSICALLIGHTFALLOFF` 必须恒为 true（否则着色器走错分支）。
   */
  override reset(): void {
    super.reset();
    this.PBR = true;
    this.USEPHYSICALLIGHTFALLOFF = true;
  }
}

/** 四个纹理通道的键名（规格 §4.2），顺序与原版一致 */
const TEXTURE_SLOTS = ['chaotic', 'diffuseBase', 'diffuseOverlay', 'lightmap'] as const;
type TextureSlot = (typeof TEXTURE_SLOTS)[number];

/** 供 `prepareDefinesForMergedUV` 使用的 define 名（大写） */
const DEFINE_NAME: Record<TextureSlot, string> = {
  chaotic: 'CHAOTIC',
  diffuseBase: 'DIFFUSEBASE',
  diffuseOverlay: 'DIFFUSEOVERLAY',
  lightmap: 'LIGHTMAP',
};

export class PcolCarpetMaterial extends BABYLON.PushMaterial {
  /** 台呢基色（**线性空间**）。原版台呢配置为 `(0.008, 0.07, 0.015)` */
  diffuseColor = new BABYLON.Color3(1, 1, 1);
  /** 反射率（默认 `(0.04,0.04,0.04)`，只有 max 分量真正生效） */
  reflectivityColor = new BABYLON.Color3(0.04, 0.04, 0.04);

  private _chaoticTexture: BabylonNS.BaseTexture | null = null;
  private _diffuseBaseTexture: BabylonNS.BaseTexture | null = null;
  private _diffuseOverlayTexture: BabylonNS.BaseTexture | null = null;
  private _lightmapTexture: BabylonNS.BaseTexture | null = null;

  private _disableLighting = false;
  private _maxSimultaneousLights = 4;
  private _toneMappingMode = 2;

  constructor(name: string, scene: BabylonNS.Scene) {
    super(name, scene);
  }

  override getClassName(): string {
    return 'PcolCarpetMaterial';
  }

  // ------------------------------------------------------------ 纹理属性
  //
  // 原版用 `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` 生成，
  // 语义是「setter 先进脏标记再写字段」。这里手写等价实现，避免依赖装饰器。

  get chaoticTexture(): BabylonNS.BaseTexture | null {
    return this._chaoticTexture;
  }
  set chaoticTexture(value: BabylonNS.BaseTexture | null) {
    this._chaoticTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get diffuseBaseTexture(): BabylonNS.BaseTexture | null {
    return this._diffuseBaseTexture;
  }
  set diffuseBaseTexture(value: BabylonNS.BaseTexture | null) {
    this._diffuseBaseTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get diffuseOverlayTexture(): BabylonNS.BaseTexture | null {
    return this._diffuseOverlayTexture;
  }
  set diffuseOverlayTexture(value: BabylonNS.BaseTexture | null) {
    this._diffuseOverlayTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get lightmapTexture(): BabylonNS.BaseTexture | null {
    return this._lightmapTexture;
  }
  set lightmapTexture(value: BabylonNS.BaseTexture | null) {
    this._lightmapTexture = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  get disableLighting(): boolean {
    return this._disableLighting;
  }
  set disableLighting(value: boolean) {
    this._disableLighting = value;
    this._markAllSubMeshesAsLightsDirty();
  }

  get maxSimultaneousLights(): number {
    return this._maxSimultaneousLights;
  }
  set maxSimultaneousLights(value: number) {
    this._maxSimultaneousLights = value;
    this._markAllSubMeshesAsLightsDirty();
  }

  /**
   * 色调映射模式（0 直通 / 1 Reinhard / 2 指数 / 3 ACES）。
   *
   * ⚠️ 原版把它挂在 **textures dirty** 上——因为着色器里是
   * `#if TONEMAPPINGMODE == n` 的**编译期**分支，改值必须触发重新编译。
   */
  get toneMappingMode(): number {
    return this._toneMappingMode;
  }
  set toneMappingMode(value: number) {
    this._toneMappingMode = value;
    this._markAllSubMeshesAsTexturesDirty();
  }

  // ------------------------------------------------------------ 通道查询

  private textureOf(slot: TextureSlot): BabylonNS.BaseTexture | null {
    switch (slot) {
      case 'chaotic':
        return this._chaoticTexture;
      case 'diffuseBase':
        return this._diffuseBaseTexture;
      case 'diffuseOverlay':
        return this._diffuseOverlayTexture;
      case 'lightmap':
        return this._lightmapTexture;
    }
  }

  // ------------------------------------------------------------ 就绪判断

  override needAlphaBlending(): boolean {
    return this.alpha < 1;
  }

  override needAlphaTesting(): boolean {
    return false;
  }

  override getAlphaTestTexture(): BabylonNS.BaseTexture | null {
    return null;
  }

  /** 规格 §8.1，逐条对应 */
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

    const bag = subMesh as unknown as { _materialDefines?: PcolCarpetMaterialDefines };
    if (!bag._materialDefines) bag._materialDefines = new PcolCarpetMaterialDefines();
    const defines = bag._materialDefines;

    if (
      !this.checkReadyOnEveryCall &&
      subMesh.effect &&
      (defines as unknown as { _renderId: number })._renderId === scene.getRenderId()
    ) {
      return true;
    }

    // prepareDefinesForLights 的返回值（是否需要法线）原版存到 `_needNormals`
    const needNormals = BABYLON.MaterialHelper.PrepareDefinesForLights(
      scene,
      mesh,
      defines,
      true,
      this._maxSimultaneousLights,
      this._disableLighting,
    );
    (defines as unknown as { _needNormals: boolean })._needNormals = needNormals;

    if (defines._areTexturesDirty) {
      defines._needUVs = false;
      defines.MAINUV1 = false;
      defines.MAINUV2 = false;

      if (scene.texturesEnabled) {
        for (const slot of TEXTURE_SLOTS) {
          const tex = this.textureOf(slot);
          const name = DEFINE_NAME[slot];
          if (tex) {
            if (!tex.isReadyOrNotBlocking()) return false;
            BABYLON.MaterialHelper.PrepareDefinesForMergedUV(
              tex,
              defines,
              name,
            );
          } else {
            (defines as unknown as Record<string, unknown>)[name] = false;
          }
        }
      } else {
        for (const slot of TEXTURE_SLOTS) {
          (defines as unknown as Record<string, unknown>)[DEFINE_NAME[slot]] = false;
        }
      }

      // 与纹理是否启用无关：只要进了这个分支就写入
      defines.TONEMAPPINGMODE = this._toneMappingMode;
    }

    if (defines._areMiscDirty) {
      defines.POINTSIZE = this.pointsCloud || scene.forcePointsCloud;
    }

    BABYLON.MaterialHelper.PrepareDefinesForAttributes(
      mesh,
      defines,
      true,
      false,
      false,
    );
    BABYLON.MaterialHelper.PrepareDefinesForFrameBoundValues(
      scene,
      engine,
      defines,
      !!useInstances,
    );

    if (defines.isDirty) {
      defines.markAsProcessed();
      scene.resetCachedMaterial();

      const fallbacks = new BABYLON.EffectFallbacks();
      BABYLON.MaterialHelper.HandleFallbacksForShadows(
        defines,
        fallbacks,
        this.maxSimultaneousLights,
      );

      const attribs = [BABYLON.VertexBuffer.PositionKind];
      if (defines.NORMAL) attribs.push(BABYLON.VertexBuffer.NormalKind);
      if (defines.UV1) attribs.push(BABYLON.VertexBuffer.UVKind);
      if (defines.UV2) attribs.push(BABYLON.VertexBuffer.UV2Kind);
      if (defines.VERTEXCOLOR) attribs.push(BABYLON.VertexBuffer.ColorKind);
      BABYLON.MaterialHelper.PrepareAttributesForInstances(
        attribs,
        defines,
      );

      const uniforms = [
        'world',
        'view',
        'viewProjection',
        'vEyePosition',
        'vLightsType',
        'vDiffuseColor',
        'vReflectivityColor',
        'vFogInfos',
        'vFogColor',
        'pointSize',
        'vChaoticInfos',
        'vDiffuseBaseInfos',
        'vDiffuseOverlayInfos',
        'vLightmapInfos',
        'vClipPlane',
        'chaoticMatrix',
        'diffuseBaseMatrix',
        'diffuseOverlayMatrix',
        'lightmapMatrix',
      ];
      const samplers = [
        'chaoticSampler',
        'diffuseBaseSampler',
        'diffuseOverlaySampler',
        'lightmapSampler',
      ];
      const uniformBuffers = ['Material', 'Scene'];

      // 🔴 **必须用对象形式**。
      //
      // 它按当前 defines 把 LIGHT0..N 相关 uniform（vLightData0 / vLightDiffuse0 …）
      // 与 shadow sampler 追加进 uniformsNames / samplers。
      // 用数组形式（PrepareUniformsAndSamplersList(uniforms, samplers, …)）时，
      // 光照 uniform **没有进 effect 的 uniform 列表** → BindLights 里的
      // setFloat4('vLightData0', …) 静默失效 → 光照完全不生效。
      //
      // 症状（实测）：台面灯的 intensity 从 0.6 调到 60 画面**毫无变化**。
      //
      // 对象形式在 3.2 的 d.ts 里被标成完整的 EffectCreationOptions（要求大量无关字段），
      // 所以这里显式断言——运行时它只读 uniformsNames / samplers / defines / maxSimultaneousLights。
      BABYLON.MaterialHelper.PrepareUniformsAndSamplersList(
        {
          uniformsNames: uniforms,
          uniformBuffersNames: uniformBuffers,
          samplers,
          defines,
          maxSimultaneousLights: this._maxSimultaneousLights,
        } as unknown as BabylonNS.EffectCreationOptions,
        samplers,
        defines,
        this._maxSimultaneousLights,
      );

      subMesh.setEffect(
        engine.createEffect(
          'pcolCarpet',
          {
            attributes: attribs,
            uniformsNames: uniforms,
            uniformBuffersNames: uniformBuffers,
            samplers,
            defines: defines.toString(),
            fallbacks,
            onCompiled: this.onCompiled,
            onError: this.onError,
            indexParameters: { maxSimultaneousLights: this._maxSimultaneousLights },
            maxSimultaneousLights: this._maxSimultaneousLights,
            transformFeedbackVaryings: [],
          },
          engine,
        ),
        defines,
      );

      this.buildUniformLayout();
    }

    if (!subMesh.effect || !subMesh.effect.isReady()) return false;

    (defines as unknown as { _renderId: number })._renderId = scene.getRenderId();
    this._wasPreviouslyReady = true;
    return true;
  }

  /** 规格 §8.2：UBO 成员顺序必须与 `pcolCarpetUboDeclaration` 一致 */
  buildUniformLayout(): void {
    const ub = this._uniformBuffer;
    ub.addUniform('vChaoticInfos', 2);
    ub.addUniform('vDiffuseBaseInfos', 2);
    ub.addUniform('vDiffuseOverlayInfos', 2);
    ub.addUniform('vLightmapInfos', 2);
    ub.addUniform('chaoticMatrix', 16);
    ub.addUniform('diffuseBaseMatrix', 16);
    ub.addUniform('diffuseOverlayMatrix', 16);
    ub.addUniform('lightmapMatrix', 16);
    ub.addUniform('vDiffuseColor', 4);
    ub.addUniform('vReflectivityColor', 3);
    ub.addUniform('pointSize', 1);
    ub.create();
  }

  /** 规格 §8.3 */
  override bindForSubMesh(
    world: BabylonNS.Matrix,
    mesh: BabylonNS.Mesh,
    subMesh: BabylonNS.SubMesh,
  ): void {
    const bag = subMesh as unknown as { _materialDefines?: PcolCarpetMaterialDefines };
    const defines = bag._materialDefines;
    const effect = subMesh.effect;
    if (!defines || !effect) return;

    this._activeEffect = effect;
    this.bindOnlyWorldMatrix(world);

    const scene = this.getScene();
    const mustRebind = this._mustRebind(scene, effect, mesh.visibility);

    if (mustRebind) {
      this._uniformBuffer.bindToEffect(effect, 'Material');
      this.bindViewProjection(effect);

      if (!this._uniformBuffer.useUbo || !this.isFrozen || !this._uniformBuffer.isSync) {
        if (scene.texturesEnabled) {
          for (const slot of TEXTURE_SLOTS) {
            const tex = this.textureOf(slot);
            if (!tex) continue;
            const infoName = `v${slot[0].toUpperCase()}${slot.slice(1)}Infos`;
            this._uniformBuffer.updateFloat2(infoName, tex.coordinatesIndex, tex.level);
            BABYLON.MaterialHelper.BindTextureMatrix(tex, this._uniformBuffer, slot);
          }
        }

        if (this.pointsCloud) {
          this._uniformBuffer.updateFloat('pointSize', this.pointSize);
        }

        this._uniformBuffer.updateColor4(
          'vDiffuseColor',
          this.diffuseColor,
          this.alpha * mesh.visibility,
        );
        this._uniformBuffer.updateColor3('vReflectivityColor', this.reflectivityColor);
      }

      if (scene.texturesEnabled) {
        const samplers: Record<TextureSlot, string> = {
          chaotic: 'chaoticSampler',
          diffuseBase: 'diffuseBaseSampler',
          diffuseOverlay: 'diffuseOverlaySampler',
          lightmap: 'lightmapSampler',
        };
        for (const slot of TEXTURE_SLOTS) {
          const tex = this.textureOf(slot);
          if (tex) effect.setTexture(samplers[slot], tex);
        }
      }
    }

    BABYLON.MaterialHelper.BindClipPlane(effect, scene);

    // 原版三级回退：forcedViewPosition → mirroredCameraPosition → activeCamera.globalPosition
    // ⚠️ 前两者是 **Vector3**，第三个才是 Camera —— 类型不能混着取 `.globalPosition`
    const eye =
      scene._forcedViewPosition ??
      scene._mirroredCameraPosition ??
      scene.activeCamera?.globalPosition ??
      BABYLON.Vector3.Zero();
    const rightHanded = scene.useRightHandedSystem === (scene._mirroredCameraPosition != null);
    effect.setFloat4('vEyePosition', eye.x, eye.y, eye.z, rightHanded ? -1 : 1);

    if ((!mustRebind && this.isFrozen) === false) {
      if (scene.lightsEnabled && !this._disableLighting) {
        BABYLON.MaterialHelper.BindLights(
          scene,
          mesh,
          effect,
          defines,
          this._maxSimultaneousLights,
        );
      }
    }

    this._uniformBuffer.update();
    this._afterBind(mesh);
  }

  // ------------------------------------------------------------ 其余接口

  getAnimatables(): BabylonNS.IAnimatable[] {
    const animatables: BabylonNS.IAnimatable[] = [];
    for (const slot of TEXTURE_SLOTS) {
      const tex = this.textureOf(slot);
      if (tex && tex.animations && tex.animations.length > 0) animatables.push(tex);
    }
    return animatables;
  }

  override getActiveTextures(): BabylonNS.BaseTexture[] {
    const active = super.getActiveTextures();
    for (const slot of TEXTURE_SLOTS) {
      const tex = this.textureOf(slot);
      if (tex) active.push(tex);
    }
    return active;
  }

  override hasTexture(texture: BabylonNS.BaseTexture): boolean {
    if (super.hasTexture(texture)) return true;
    for (const slot of TEXTURE_SLOTS) {
      if (this.textureOf(slot) === texture) return true;
    }
    return false;
  }

  override dispose(forceDisposeEffect?: boolean, forceDisposeTextures?: boolean): void {
    if (forceDisposeTextures) {
      for (const slot of TEXTURE_SLOTS) {
        this.textureOf(slot)?.dispose();
      }
    }
    super.dispose(forceDisposeEffect, forceDisposeTextures);
  }

  override clone(name: string): PcolCarpetMaterial {
    // 原版的 clone 把 name 与 id 都设成同一个字符串（与 Babylon 惯例不同，保持一致）
        // 用泛型参数而不是 s 断言——ESLint 的 no-unnecessary-type-assertion 会拦后者
    const clone = BABYLON.SerializationHelper.Clone<PcolCarpetMaterial>(
      () => new PcolCarpetMaterial(name, this.getScene()),
      this,
    );
    clone.name = name;
    clone.id = name;
    return clone;
  }

  override serialize(): unknown {
    return BABYLON.SerializationHelper.Serialize(this);
  }

  static override Parse(
    source: unknown,
    scene: BabylonNS.Scene,
    rootUrl: string,
  ): PcolCarpetMaterial {
    const src = source as { name: string };
        return BABYLON.SerializationHelper.Parse<PcolCarpetMaterial>(
      () => new PcolCarpetMaterial(src.name, scene),
      source,
      scene,
      rootUrl,
    );
  }
}
