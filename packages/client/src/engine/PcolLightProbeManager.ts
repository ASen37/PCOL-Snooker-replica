/**
 * `PcolLightProbeManager` —— 光照探针管理器（给球与球杆提供 PBR/IBL 光照的那一半）。
 *
 * 规格来源：`docs/12-PcolIBL与HDR逆向.md` §5 + `docs/13-光照探针逆向.md`（逐条标注 §x.y）。
 *
 * ## 它管什么
 *
 * 原版这个类（`1.chunk.js` 类体约 234306–238303）同时管三件事，本移植保持同一分工：
 *
 * | 职责 | 落在哪 |
 * | --- | --- |
 * | 30 个探针 / 8 个 cell / 邻接链 / 每 mesh 缓存 / 9 分量权重 | `probeGrid.ts`（**纯逻辑，可单测**） |
 * | 贴图创建与就绪、mesh 挂钩、对外 API | **本文件** |
 * | 权重怎么进着色器 | `materials/PcolDyIBLMaterial.ts` |
 *
 * 拆分的唯一理由是**可测试性**：vitest 跑在 Node 上、没有 WebGL，
 * `new PcolHdrCubeTexture(...)` 在那边必然抛错；把网格与缓存抽到 `probeGrid.ts`
 * 之后，最易错的部分（下标顺序、groupId 缓存、dirty 传播）全都能回归。
 *
 * ## 贴图布局（这是本类最容易写错的地方）
 *
 * - **radiance**：`ball-ref-g8.rad` → `b5198a9d….hdr`，256×1536 = **1 帧**；
 * - **irradiance**：`com-irrd0` → `819e3489….hdr`，960×384 = **15 帧**（每帧 6 面 × 64²）；
 *   `com-irrd1` → `19cfc57b….hdr`，480×192 = **15 帧**（每帧 6 面 × 32²）。
 *
 * 每个探针 = 「某个 irradiance 文件的第 `dataIndex` 帧」的一张 cubemap 实例。
 * ⚠️ **`dataIndex` 在每一层内从 0 重新计数**（`docs/13` §2.3 的 `g` 在层循环开头重置）：
 * 下层 15 个探针取 `com-irrd0` 的帧 0..14，上层 15 个取 `com-irrd1` 的帧 0..14。
 * 写成全局自增会让第 2 层去要第 15..29 帧 → 越界回绕到帧 0，30 个探针全用同一张图
 * （贴图全就绪、只是光完全不对，属于最难查的一类错）。
 *
 * ⚠️ **同一个 URL 只解码一次**：`PcolHdrCubeTexture` 内部按 URL 缓存解码结果，
 * 所以 15 帧不会触发 15 次 RGBE 解码；但**每个探针仍需要自己的实例**，
 * 因为每个实例负责把自己的那一帧上传成 GPU 纹理。
 *
 * ## 🔴 为什么必须 WebGL2
 *
 * 片元着色器最多同时用 **13 个采样器**：
 * `iradSampler0..7`（8 个 `samplerCube`）+ `radSampler` + `diffuseSampler`
 * + `aoSampler` + `reflectivityRoughnessSampler` + `environmentBrdfSampler`。
 * **WebGL1 只有 8 个纹理单元**，编译期就会失败（`docs/13` §8.3 第 1 条）。
 * 本工程由 Babylon 3.2 自动优先 WebGL2；若落到 WebGL1，只能裁剪材质用到的
 * 采样器数量（球体材质实际只用 `iradSampler0..7` + `radSampler` + `aoSampler`
 * + `environmentBrdfSampler` = 11 个，仍然超）。
 *
 * ## 两条 dirty 路径（**别漏第二条**）
 *
 * 世界矩阵变化 → 该 mesh 的权重需要重算。原版有两条入口（`docs/13` §7 偏移
 * 111797 / 151327 与 §8.3 第 3 条）：
 *
 * 1. **常规**：`watchMesh(mesh)` 注册 `mesh.registerAfterWorldMatrixUpdate(...)`，
 *    由 Babylon 在世界矩阵更新后回调；
 * 2. **手工写 `_worldMatrix` 的路径**（本作的球杆渲染 / 时间轴渲染会冻结并手写
 *    世界矩阵，那条路**不触发**上面的回调）→ 游戏侧直接调用
 *    `mesh.material._lightProbeManager._onMeshTransformDirty(mesh)`。
 *
 * 所以本类必须**公开** `_onMeshTransformDirty(mesh)`（原版是私有闭包，
 * 靠压缩后的属性名被外部直接调用）。
 */
import type { BabylonNS } from './babylon.js';
import { PcolHdrCubeTexture } from './PcolHdrCubeTexture.js';
import { TCS_GRID, type LightProbeGridConfig } from './lightProbes.js';
import {
  ProbeGrid,
  type HasUniqueId,
  type IBLMeshData,
  type IBLMeshLike,
  type ProbeAabb,
  type ProbeCube,
  type ProbeCubeTextureFactory,
} from './probeGrid.js';

/**
 * 创建真实贴图的默认工厂——就是原版构造函数里的那一句
 * `new PcolHdrCubeTexture(scene, name, url, dataIndex)`。
 *
 * `scene` 由管理器闭包持有；`layer` 选 URL（每个 y 层一个 HDR 文件），
 * `dataIndex` 是该层内的帧号（0..14）。原版命名：radiance 是 `<id>-r`，
 * 辐照度是 `<id>-i<dataIndex>`。
 */
export function createPcolHdrCubeTextureFactory(
  scene: BabylonNS.Scene,
): ProbeCubeTextureFactory {
  return (name, irradianceUrls, layer, dataIndex) => {
    const url = irradianceUrls[layer];
    if (!url) {
      // ⚠️ **不做回退**：回退到第 0 层会让「两层共用一个文件」变成一个静默的
      //    视觉错误（上层的探针光照完全不对），比直接抛错难查得多。
      throw new Error(
        `光照探针缺少第 ${layer} 层的 irradiance URL` +
          `（irradianceUrls.length = ${irradianceUrls.length}；` +
          `docs/12 §5.3 要求两层各一个文件）`,
      );
    }
    return new PcolHdrCubeTexture(scene, name, url, dataIndex);
  };
}

/**
 * `mesh.onDispose` 的类型在 3.2 里是 `Nullable<() => void>`，
 * 但运行时要能带上 mesh 实参（原版 `_onMeshDisposed(t)` 就用了）。
 * 这里用一个宽松的本地类型，避免为 Babylon 的 d.ts 缺陷到处断言。
 */
interface MeshWithDisposeHook {
  onDispose: (() => void) | null;
  registerAfterWorldMatrixUpdate(func: (mesh: unknown) => void): void;
}

/** 光照探针管理器 */
export class PcolLightProbeManager {
  /** radiance 环境立方体贴图；`radianceUrl` 为空时为 `null`（材质据此关掉 `RADIANCE`） */
  readonly radianceMap: PcolHdrCubeTexture | null;

  /** radiance 强度（材质侧再乘自己的 `radianceLevel`），默认 1 */
  radianceLevel = 1;

  /** irradiance 强度（材质侧再乘自己的 `irradianceLevel`），默认 1 */
  irradianceLevel = 1;

  /** 网格 + 每 mesh 缓存（纯逻辑那一半） */
  readonly grid: ProbeGrid;

  /** 网格配置（= `lightProbes.TCS_GRID`，除非调用方另给） */
  readonly config: LightProbeGridConfig;

  /** 就绪标志。原版粘住（一旦 true 不再回落）——见 `isReady()` */
  private _isReady = false;

  constructor(
    scene: BabylonNS.Scene,
    radianceUrl: string | null | undefined,
    irradianceUrls: readonly string[] | null | undefined,
    config: LightProbeGridConfig = TCS_GRID,
    /**
     * 贴图工厂（第 5 个可选参数，原版没有）。
     *
     * 默认 = 真实创建 `PcolHdrCubeTexture`；测试里注入假工厂即可在**没有 WebGL**
     * 的 Node 环境下测网格/缓存逻辑。
     */
    textureFactory: ProbeCubeTextureFactory | null = null,
  ) {
    this.config = config;

    // ---- radiance：原版判据是 `s && s.length`（字符串或数组都行）----
    this.radianceMap =
      radianceUrl && radianceUrl.length > 0
        ? new PcolHdrCubeTexture(scene, `${config.id}-r`, radianceUrl, 0)
        : null;

    // ---- 探针网格（30 张辐照度贴图在这里被创建）----
    const factory = textureFactory ?? createPcolHdrCubeTextureFactory(scene);
    const urls = irradianceUrls ?? [];
    // 工厂收到的 `layer` / `dataIndex` 都由 `ProbeGrid` 算好：
    // `layer` = 第几个 y 层（选哪个 irradiance 文件），
    // `dataIndex` = **该层内**从 0 重新计数的帧号（见 `probeGrid.ts` 里带 🔴 的注释）。
    this.grid = new ProbeGrid(config, factory, urls);

    /*
     * 两个回调必须**绑定 this**：
     * 原版用闭包捕获 `var a = this`（`docs/13` §2.2），ES 类里对应的写法就是
     * 箭头函数字段。漏掉绑定会让回调在 Babylon / 游戏侧调用时 `this === undefined`。
     */
    this._onMeshTransformDirty = (mesh: HasUniqueId): void => {
      this.grid.markDirty(mesh.uniqueId);
    };
    this._onMeshDisposed = (mesh: HasUniqueId): void => {
      this.deleteIBLData(mesh.uniqueId);
    };
  }

  // ---------------------------------------------------------------- 基本查询

  /** 管理器 id（原版 `get id()` → `"tcs"`） */
  get id(): string {
    return this.config.id;
  }

  /** 原版 `hasGroup()`：有没有插值单元 → 材质的 `IRRADIANCE` define */
  hasGroup(): boolean {
    return this.grid.hasGroup();
  }

  /** 原版 `getGroup(i)`：第 i 个 cell */
  getGroup(i: number): ProbeCube {
    return this.grid.getCube(i);
  }

  /** AABB（视差校正 + DYAO）；配置没给 AABB 时为 `null` */
  get aabb(): ProbeAabb | null {
    return this.grid.aabb;
  }

  /** 探针总数（30） */
  get probeCount(): number {
    return this.grid.probeCount;
  }

  // ---------------------------------------------------------------- 就绪

  /**
   * 原版 `isReady()`：`radianceMap` 与**全部 30 个**探针贴图都
   * `isReadyOrNotBlocking()` 才 true。
   *
   * ⚠️ 原版把结果粘在 `_isReady` 上（一旦 true 就不再回落），这里保持一致：
   * 贴图只增不减，每帧重复检查 30 次没有意义。代价是「先就绪、之后某张贴图
   * 被外部 dispose」不会被发现——原版同样如此。
   *
   * 材质侧把它当**轮询点**：HDR 是异步加载的，`PcolHdrCubeTexture.isReady()`
   * 每次调用都会重试一次初始化，所以这里反复问就能推动加载完成。
   */
  isReady(): boolean {
    if (this._isReady) return true;

    if (this.radianceMap && !this.radianceMap.isReadyOrNotBlocking()) return false;
    for (const texture of this.grid.irradianceTextures) {
      if (!texture || !texture.isReadyOrNotBlocking()) return false;
    }
    this._isReady = true;
    return true;
  }

  // ---------------------------------------------------------------- mesh 挂钩

  /**
   * 原版 `watchMesh(mesh)`：登记该 mesh 的变换回调（只登记一次）。
   *
   * 原版守卫写法是 `getIBLData(uniqueId, true) || (创建 + 注册 + onDispose = …)`，
   * 即「已存在就什么都不做」。注册分支里 `mesh.onDispose = this._onMeshDisposed`
   * 是**直接赋值**，会覆盖 mesh 上已有的 `onDispose`（`docs/13` §3 已标为潜在冲突）。
   *
   * 本移植**改为链式调用**：先调既有的 `onDispose`（若有），再删缓存。
   * 语义只增不减，且不会让别人的清理逻辑静默失效；这一处偏差在最终报告里列明。
   */
  watchMesh(mesh: BabylonNS.AbstractMesh): void {
    if (this.grid.getIBLData(mesh.uniqueId, true)) return;

    this.grid.getIBLData(mesh.uniqueId);
    // ⚠️ `registerAfterWorldMatrixUpdate` 的回调形参类型是 `TransformNode`（3.2 的 d.ts），
    //    而 `_onMeshTransformDirty` 只需要一个带 `uniqueId` 的对象，
    //    所以这里不需要任何断言就能直接传（刻意收窄入参就是为了这个）。
    mesh.registerAfterWorldMatrixUpdate(this._onMeshTransformDirty);

    const target = mesh as unknown as MeshWithDisposeHook;
    const previous = target.onDispose;
    target.onDispose = () => {
      previous?.();
      this._onMeshDisposed(mesh);
    };
  }

  /**
   * 🔴 **第二条 dirty 路径的入口**（`docs/13` §5 末尾 / §8.3 第 3 条）。
   *
   * 常规路径是 `registerAfterWorldMatrixUpdate` 回调；但游戏在**手工写
   * `_worldMatrix` 并冻结**的渲染路径里（本作球杆 / 时间轴），那个回调不会触发，
   * 于是游戏侧直接调用本方法。原版是私有闭包 + 压缩属性名，这里**公开**并保留
   * 同名（带下划线前缀沿用原版命名，方便与原包对照）。
   *
   * 入参刻意只要求 `{ uniqueId }`：这样它既能被 Babylon 的
   * `registerAfterWorldMatrixUpdate`（回调形参是 `TransformNode`）直接使用，
   * 也能被游戏侧用任意 mesh 对象调用，全程不需要类型断言。
   *
   * ⚠️ 它是**箭头函数字段**（不是原型方法），所以 `this` 天然绑死——
   * 作为回调传给 Babylon 或游戏侧时不会丢上下文。原版用闭包 `var a = this` 达到同一效果。
   */
  readonly _onMeshTransformDirty: (mesh: HasUniqueId) => void;

  /** 原版 `_onMeshDisposed(mesh)`：mesh 没了就把缓存删掉（同样是箭头函数字段） */
  readonly _onMeshDisposed: (mesh: HasUniqueId) => void;

  // ---------------------------------------------------------------- 每 mesh 数据

  /** 原版 `getIBLData(meshId, onlyExisting = false)` */
  getIBLData(meshId: number, onlyExisting = false): IBLMeshData | undefined {
    return this.grid.getIBLData(meshId, onlyExisting);
  }

  /** 原版 `deleteIBLData(meshId)` */
  deleteIBLData(meshId: number): void {
    this.grid.deleteIBLData(meshId);
  }

  /**
   * 原版 `updateDynamicRatios(mesh, iblData)`：重算 9 个分量并清 `isDirty`。
   *
   * 材质在 `bindForSubMesh` 里看到 `data.isDirty` 时调用它
   * （`docs/12` §1.6 的 `if (c.isDirty) manager.updateDynamicRatios(subMesh, c)`）。
   */
  updateDynamicRatios(mesh: IBLMeshLike, data: IBLMeshData): number {
    return this.grid.updateDynamicRatios(mesh, data);
  }

  // ---------------------------------------------------------------- 释放

  /**
   * 原版 `dispose()`：释放 8 个 cell（`release()`，纯引用无资源）、
   * 30 个探针（连同贴图）、`radianceMap`，并清空每 mesh 缓存。
   *
   * ⚠️ 原版不把 `_isReady` 复位；这里也不复位，与之一致
   * （管理器被 dispose 后就不该再被查询）。
   */
  dispose(): void {
    this.grid.disposeTextures();
    this.grid.clearIBLDatas();
    this.radianceMap?.dispose();
  }
}

/**
 * 便捷构造：按原版 `createLightProbeManager` 的写法，从 manifest 里的三个 URL 建一个。
 *
 * ⚠️ 本函数**不接线到场景**——调用点（球/球杆材质、`gview.ts`）留给上层。
 * 这里只是把 `docs/12` §5.3 的那段字面量搬成代码，避免上层重复写 `TCS_GRID`。
 */
export function createLightProbeManager(
  scene: BabylonNS.Scene,
  radianceUrl: string,
  irradianceUrls: readonly [string, string],
  config: LightProbeGridConfig = TCS_GRID,
): PcolLightProbeManager {
  return new PcolLightProbeManager(scene, radianceUrl, irradianceUrls, config);
}
