/**
 * Pcol* 渲染扩展的公共基类占位。
 *
 * 来源：docs/05 §1 —— 作者对 BabylonJS 3.2.0 做了**深度魔改**，新增 8 个类：
 *
 * | 类 | 继承 | 功能 |
 * |---|---|---|
 * | `PcolCarpetMaterial` | `PushMaterial` | 台呢/木框材质，4 通道纹理 + PBR + 色调映射 |
 * | `PcolDyIBLMaterial` | `PushMaterial` | 动态 IBL 材质（球体、球杆） |
 * | `PcolLightProbeManager` | — | 30 个光照探针的插值与查询 |
 * | `PcolHdrCubeTexture` | `CubeTexture` | HDR 立方体环境贴图加载（非标准 RGBE） |
 * | `PcolCubeMapData` | — | 立方体环境数据容器（6 面） |
 * | `HDRTools` | — | 非标准 RGBE 读写工具 |
 * | `PanoramaToCubeMapTools` | — | 全景图 → 立方体贴图 |
 * | `CubeMapToSphericalPolynomialTools` | — | 立方体贴图 → 球谐系数（辐照探针） |
 *
 * ## 迁移策略（docs/10 §4.3）
 *
 * **A → B 两步走，但结构从第一天按 B 写**：
 * 1. 先在 BabylonJS 3.2.0 上把这些类做成**外部插件**（本目录），
 *    自己实现 `isReady` / `bindForSubMesh`，底层挂 3.2.0 验证画面
 * 2. M2 物理锁定后再换 BabylonJS 7/8.x，**只改插件的绑定层，shader 与资源不动**
 *
 * 关键论据：场景材质**全部 `disableLighting = true`**（docs/05 §2.1），
 * 光照已烘焙进 `*-com.jpg`。所以真正要移植的自研逻辑只有三块——
 * HDR 解码（纯函数）、探针球谐插值、两个 GLSL shader——**都不依赖引擎深层 API**。
 * 因此升级版本的实际风险远小于 docs/08 §1.1 的描述。
 */

/** 色调映射模式（docs/05 §1.1） */
export const ToneMappingMode = {
  /** `color / (color + 1)` */
  REINHARD: 1,
  /** `1 - exp2(-1.590579 * color)` —— **默认** */
  REINHARD_VARIANT: 2,
  /** ACES Filmic */
  ACES: 3,
} as const;

export type ToneMappingModeValue = (typeof ToneMappingMode)[keyof typeof ToneMappingMode];

/** 默认色调映射模式 */
export const DEFAULT_TONE_MAPPING_MODE = ToneMappingMode.REINHARD_VARIANT;

/**
 * 球杆与球体共用的 PcolDyIBLMaterial 典型配置。
 * 来源：docs/05 §1.2（原文抄录）
 */
export const DYNAMIC_IBL_DEFAULTS = {
  /** 低辐照（台球不需要太强反射） */
  radianceLevel: 0.12,
  /** 全辐射 */
  irradianceLevel: 1,
  /** 完全粗糙 */
  roughness: 1,
  /** 根据粗糙度选择辐照 LOD */
  useRadianceLodRoughness: true,
} as const;
