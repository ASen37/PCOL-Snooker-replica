/**
 * 光照探针的**网格与缓存逻辑**（`PcolLightProbeManager` 里不依赖 GPU 的那一半）。
 *
 * 规格来源：`docs/13-光照探针逆向.md`（唯一权威）+ `docs/12-PcolIBL与HDR逆向.md` §5。
 * 数学部分直接复用 `../lightProbes.js` 的纯函数（那一层已被 `lightProbes.test.ts` 覆盖），
 * 本文件只负责**原版管理器里除贴图之外的全部状态**：
 *
 * | 原版成员 | 本文件对应 | 说明 |
 * | --- | --- | --- |
 * | `_probes: PcolLightProbe[]` | `probes: ProbeEntry[]` | 30 个探针（位置 + 辐照度贴图） |
 * | `_groups: PcolLightProbeGroupCube[]` | `cubes: ProbeCube[]` | 8 个插值单元 + 邻接链 |
 * | `aabb` | `aabb: ProbeAabb` | 视差校正 / DYAO 的包围盒 |
 * | `_cachedIBLDatas` | `getIBLData` / `deleteIBLData` / 内部 `Map` | 每 mesh 一份的 9 分量缓存 |
 * | `updateDynamicRatios` | `updateDynamicRatios` | 调 `lightProbes.computeDynamicRatiosInto` |
 * | `_onMeshTransformDirty` | `markDirty(uniqueId)` | 世界矩阵变了 → 置脏 |
 *
 * ## 为什么要拆出这一层
 *
 * 原版把「探针网格」「贴图创建」「每 mesh 缓存」揉在一个类里，
 * 而 vitest 跑在 Node 上、**没有 WebGL**，`new PcolHdrCubeTexture(...)` 会直接抛错。
 * 拆开之后，下面这些最容易写错的东西全部变成可回归测试的纯逻辑：
 *
 * - 30 个探针的下标顺序（`y*15 + z*5 + x`）与**每层 dataIndex 从 0 重新计数**
 *   （`com-irrd0` 与 `com-irrd1` 各自 15 帧）；
 * - 8 个 cell 的角顺序（`docs/13` §2.4 的硬约定，着色器 `iradSampler0..7` 靠它）；
 * - 「世界坐标 → 用哪 8 个探针 / 哪 8 张贴图」的映射；
 * - `groupId` 缓存命中 / 失效、`isDirty` 重算（`docs/13` §8.3 第 5 条：
 *   三种缓存的粒度**不能合并**）。
 *
 * 🔴 本文件**不 import Babylon**、不碰 DOM，Node 里可以直接跑。
 *
 * ## 三种缓存的粒度（原版行为，别合并）
 *
 * 1. **`IBLData.groupId`**  挂在**每个 mesh** 上：该 mesh 上次落在哪个 cell，
 *    作为下一次 `locateCell` 的起点（`docs/13` §4.1 的「沿邻接链走路」）；
 * 2. **`IBLData.dynamicRatios` / `isDirty`**  同样每 mesh 一份；
 * 3. **8 张 cube 贴图的绑定缓存**（`PcolDyIBLMaterial._lastBindedLPGroupId`）
 *    挂在**材质**上，本文件不涉及——同材质多 mesh 时二者会互相踩。
 */
import {
  assertValidGridConfig,
  aoRangeXZSq,
  cellCornerProbeIndices,
  cellCount,
  cellNeighbors,
  cellSize,
  computeAabbArray,
  computeDynamicRatiosInto,
  DYNAMIC_RATIOS_LENGTH,
  locateCell,
  probeIndexIn,
  type CellCornerProbeIndices,
  type LightProbeGridConfig,
} from './lightProbes.js';

// =============================================================================
// 一、贴图最小接口（**故意不 import Babylon**）
// =============================================================================

/**
 * 网格需要的贴图能力——只有这两个方法。
 *
 * 真正的 `PcolHdrCubeTexture`（`BaseTexture` 子类）天然满足它；
 * 测试里可以塞一个只管计数的假对象，于是**不需要 WebGL**。
 */
export interface ProbeCubeTexture {
  /** 数据到位且 GPU 纹理已创建 —— 原版 `isReadyOrNotBlocking()` */
  isReadyOrNotBlocking(): boolean;
  /** 释放内部纹理 */
  dispose(): void;
}

/**
 * 探针辐照度贴图的**创建工厂**。
 *
 * 原版直接在构造函数里 `new PcolHdrCubeTexture(scene, name, url, dataIndex)`。
 * 这里把它抽成一个可注入的工厂，好处有两个：
 *
 * 1. **测试**：Node 里没有 WebGL，注入假工厂就能测网格/缓存逻辑（本文件的主要目的）；
 * 2. **换实现**：将来若要改用 `RawCubeTexture` 或别的加载器，只改一处。
 *
 * 参数：`(name, url 选择器, dataIndex)`。`url` 传的是**辐照度 URL 列表**
 * （每个 y 层一个文件），由工厂自己按下面两条规则选：
 *
 * - `layer` = 该探针属于第几个 y 层（0 起）→ 直接索引 `irradianceUrls[layer]`；
 * - `dataIndex` = **该层内**的帧号（原版 `g` 每层重置为 0，见 `docs/13` §2.3）。
 *
 * 把 `layer` 一起传进来（而不是让工厂去猜「已经建到第几个探针了」）是刻意的：
 * 猜的那版会依赖「工厂何时被调用」这种隐式时序，很难查。
 * 默认工厂见 `PcolLightProbeManager.ts`。
 */
export type ProbeCubeTextureFactory = (
  name: string,
  irradianceUrls: readonly string[],
  layer: number,
  dataIndex: number,
) => ProbeCubeTexture;

// =============================================================================
// 二、数据类型（对应 `docs/13` §2.5 的四个类）
// =============================================================================

/** 一个探针：位置 + 该探针的辐照度立方体贴图（≈ 原版 `PcolLightProbe extends Vector3`） */
export interface ProbeEntry {
  /** 在 `probes` 数组里的下标（= 原版 `probeIndex`） */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 辐照度立方体贴图；工厂返回 `null` 时也可能是 `null`（例如贴图创建失败） */
  texture: ProbeCubeTexture | null;
}

/**
 * 一个插值单元（≈ 原版 `PcolLightProbeGroupCube`）。
 *
 * `probes` 是**探针下标**（8 个角，顺序见 `docs/13` §2.4）而不是探针对象——
 * 网格层不需要自己拿贴图，`PcolLightProbeManager` 会用 `probes` 去索引 `textures`。
 */
export interface ProbeCube {
  /** cell 下标（= 原版 `PcolLightProbeGroupCube.id`），同时是材质的 groupId 缓存键 */
  readonly id: number;
  /** 8 个角探针在探针数组里的下标，顺序固定（着色器 `iradSampler0..7` 的绑定顺序） */
  readonly probes: CellCornerProbeIndices;
  /** 该 cell 自己的尺寸（x 方向各 cell 不等宽，见 `lightProbes.cellSize`） */
  readonly size: readonly [number, number, number];
  /** ⚠️ 名字与坐标轴相反：`front/back` 走 x，`left/right` 走 z（`docs/13` §2.4） */
  readonly front: number | null;
  readonly back: number | null;
  readonly left: number | null;
  readonly right: number | null;
}

/** AABB（≈ 原版 `PcolLightProbeAABB`），视差校正 + DYAO 用 */
export interface ProbeAabb {
  /** 9 个 float：`[position, sizeMin-position, sizeMax-position]`，直接喂 `vAABB` */
  readonly array: Float32Array;
  /** 是否启用动态 AO（配置里有 `aabbAO` 才为 true） */
  readonly useDyao: boolean;
  /** DYAO 的下限系数 */
  readonly aoCenter: number;
  /** DYAO 的水平增量（= `aabbAO[1] - aabbAO[0]`） */
  readonly aoOffset: number;
  /** DYAO 在 y 方向的作用高度 */
  readonly aoRangeY: number;
  /** AABB 水平半跨度的平方和（与 DYAO 是否启用无关） */
  readonly aoRangeXZSq: number;
}

/**
 * 每 mesh 一份的 IBL 缓存数据（≈ 原版 `PcolIBLMeshData`，`docs/13` §2.5）。
 *
 * ⚠️ 原版构造函数里 `isDirty` 被连续赋两次（`false` 然后 `true`），
 * 所以**初始就是脏的**——这里保持同一语义（第一次绑定必算一遍）。
 */
export interface IBLMeshData {
  /** 上次命中的 cell 下标，`-1` = 还没算过（原版哨兵） */
  groupId: number;
  /** 9 个分量：8 个三线性权重 + 1 个 DYAO，直接喂 `effect.setArray("vDynamicRatios", …)` */
  dynamicRatios: Float32Array;
  /** 世界矩阵变了 → 需要重算（原版 `_onMeshTransformDirty`） */
  isDirty: boolean;
}

/** 只要 `uniqueId` 就够了——测试可以用 `{ uniqueId: 1 }` 这样的字面量 */
export interface HasUniqueId {
  readonly uniqueId: number;
}

/** 只要 `position` 就够了——原版 `updateDynamicRatios` 只读 `mesh.position` */
export interface HasPosition {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

/** `updateDynamicRatios` 的入参：两者都满足（`AbstractMesh` 天然满足） */
export type IBLMeshLike = HasUniqueId & HasPosition;

// =============================================================================
// 三、网格：探针、cell、AABB 的构造与查询
// =============================================================================

/**
 * `tcs` 网格（30 探针 / 8 cell / 1 个 AABB）。
 *
 * 构造时就把原版构造函数里那段三重循环 + cell 邻接链**全部算完**，
 * 之后只剩「按坐标查」与「按 mesh 缓存」两件事。
 */
export class ProbeGrid {
  readonly config: LightProbeGridConfig;

  /** 30 个探针，下标 = `yLayer * 15 + zIdx * 5 + xIdx`（`docs/13` §2.3） */
  readonly probes: readonly ProbeEntry[];

  /** 8 个插值单元（`A * E = 4 * 2`），下标即 groupId */
  readonly cubes: readonly ProbeCube[];

  /** 视差校正 / DYAO 用；配置没给 AABB 时为 `null` */
  readonly aabb: ProbeAabb | null;

  /** 每 mesh 一份的缓存：`String(mesh.uniqueId) → IBLMeshData`（原版用对象字面量当字典） */
  private readonly _iblDatas = new Map<string, IBLMeshData>();

  /**
   * @param config 探针网格配置（`lightProbes.TCS_GRID`）。`lpy` 必须恰好 2 层，
   *   否则 `assertValidGridConfig` 抛错（原版 `"Invalid config: Length of py not 2"`）。
   * @param createTexture 辐照度贴图工厂。为 `null` 时探针的 `texture` 全是 `null`
   *   （纯数学模式：测缓存逻辑时用，或将来做「只算权重不采样」的降级路径）。
   * @param irradianceUrls 辐照度 HDR URL 列表（每个 y 层一个），原样转交给工厂。
   */
  constructor(
    config: LightProbeGridConfig,
    createTexture: ProbeCubeTextureFactory | null = null,
    irradianceUrls: readonly string[] = [],
  ) {
    assertValidGridConfig(config);
    this.config = config;

    const { lpx, lpz, lpy } = config;

    // ---- 探针：三层循环 y → z → x（原版顺序，不能改：着色器按这个下标记贴图）----
    const probes: ProbeEntry[] = [];
    if (lpx.length > 0 && lpz.length > 0 && lpy.length > 0) {
      for (let yLayer = 0; yLayer < lpy.length; yLayer++) {
        // 🔴 原版 `g` 在**每层开头重置为 0**：两层各用一个 HDR 文件，
        //    每层内部的 dataIndex 都从 0 数到 14（`docs/13` §2.3）。
        //    写成全局自增会让第 2 层去取 com-irrd1 的第 15..29 帧 → 越界回绕到帧 0，
        //    30 个探针全用同一张图（贴图全就绪、只是光完全不对，最难查的一类错）。
        let dataIndex = 0;
        for (let zIdx = 0; zIdx < lpz.length; zIdx++) {
          for (let xIdx = 0; xIdx < lpx.length; xIdx++) {
            const index = probeIndexIn(config, xIdx, yLayer, zIdx);
            const texture = createTexture
              ? createTexture(`${config.id}-i${dataIndex}`, irradianceUrls, yLayer, dataIndex)
              : null;
            probes.push({
              index,
              x: lpx[xIdx],
              y: lpy[yLayer],
              z: lpz[zIdx],
              texture,
            });
            dataIndex++;
          }
        }
      }
    }
    this.probes = probes;

    // ---- cell：原版 `A = lpx.length-1`、`E = lpz.length-1`、`R = A*E` ----
    const r = cellCount(config);
    const cubes: ProbeCube[] = [];
    for (let k = 0; k < r; k++) {
      cubes.push({
        id: k,
        probes: cellCornerProbeIndices(config, k),
        size: cellSize(config, k),
        front: null,
        back: null,
        left: null,
        right: null,
      });
    }
    // 邻接链：必须**先建完所有 cell** 再连（`lightProbes.cellNeighbors` 返回下标）
    for (let k = 0; k < r; k++) {
      const n = cellNeighbors(config, k);
      const cube = cubes[k] as Mutable<ProbeCube>;
      cube.front = n.front;
      cube.back = n.back;
      cube.left = n.left;
      cube.right = n.right;
    }
    this.cubes = cubes;

    // ---- AABB：原版要求三个字段齐全，否则 aabb = null ----
    this.aabb = ProbeGrid.buildAabb(config);
  }

  /** 探针总数（`tcs` = 30） */
  get probeCount(): number {
    return this.probes.length;
  }

  /** cell 总数（`tcs` = 8）——即 `hasGroup()` 的判据 */
  get cubeCount(): number {
    return this.cubes.length;
  }

  /** 原版 `hasGroup()`：有没有插值单元。`IRRADIANCE` define 靠它 */
  hasGroup(): boolean {
    return this.cubes.length > 0;
  }

  /**
   * 原版 `getGroup(id)`。⚠️ 越界的 `groupId`（例如 `-1`）回退到第 0 个 cell——
   * 原版此时会拿到 `undefined` 再 `.probes` 崩掉，这里不复制那个崩溃。
   */
  getCube(groupId: number): ProbeCube {
    if (this.cubes.length === 0) {
      throw new Error(
        `网格 ${this.config.id} 没有插值单元（cellCount = 0），无法 getCube(${groupId})`,
      );
    }
    const index =
      Number.isInteger(groupId) && groupId >= 0 && groupId < this.cubes.length ? groupId : 0;
    const cube = this.cubes[index];
    if (!cube) {
      // 不可达（上面已经保证 index 在范围内）；写出来是为了不靠 `!` 断言
      throw new Error(`网格 ${this.config.id} 的 cell ${index} 不存在`);
    }
    return cube;
  }

  /**
   * 取某个 cell 的 8 张贴图（顺序 = `ProbeCube.probes` = 着色器 `iradSampler0..7`）。
   *
   * 测试里用它直接断言「世界坐标 → 该用哪 8 张贴图」，不需要 GPU。
   */
  getCubeTextures(groupId: number): Array<ProbeCubeTexture | null> {
    return this.getCube(groupId).probes.map(
      (i: number) => this.probes[i]?.texture ?? null,
    );
  }

  /**
   * 把「该 cell 的 8 个角探针」翻译成贴图与权重——**这是本模块对材质最有用的一个接口**。
   *
   * 返回值里的 `textures[i]` 与 `ratios[i]` 严格同序，都对应着色器的
   * `iradSampler{i}` / `vDynamicRatios[i]`（`docs/13` §5.1 的对应表）。
   */
  getCubeBindings(
    groupId: number,
    dynamicRatios: ArrayLike<number>,
  ): { textures: Array<ProbeCubeTexture | null>; ratios: number[] } {
    const textures = this.getCubeTextures(groupId);
    const ratios: number[] = [];
    for (let i = 0; i < textures.length; i++) ratios.push(dynamicRatios[i] ?? 0);
    return { textures, ratios };
  }

  /** 所有辐照度贴图（就绪检查用），顺序为探针下标顺序 */
  get irradianceTextures(): Array<ProbeCubeTexture | null> {
    return this.probes.map((p) => p.texture);
  }

  // ---------------------------------------------------------------- mesh 缓存

  /**
   * 原版 `getIBLData(meshId, onlyExisting = false)`。
   *
   * 键是 `String(meshId)`（原版把 `uniqueId` 拼成字符串当对象键）；
   * `onlyExisting = true` 时只查不建，不存在返回 `undefined`
   * —— `watchMesh` 用它判断「是否已经登记过」。
   */
  getIBLData(meshId: number, onlyExisting = false): IBLMeshData | undefined {
    const key = String(meshId);
    const existing = this._iblDatas.get(key);
    if (existing) return existing;
    if (onlyExisting) return undefined;

    const data: IBLMeshData = {
      groupId: -1,
      dynamicRatios: new Float32Array(DYNAMIC_RATIOS_LENGTH),
      // ⚠️ 原版构造里 `isDirty = false` 紧接着又被赋 `true`，最终初始就是 true
      //    （`docs/13` §2.5）——保证第一次绑定必定算一遍权重。
      isDirty: true,
    };
    this._iblDatas.set(key, data);
    return data;
  }

  /** 原版 `deleteIBLData(meshId)` */
  deleteIBLData(meshId: number): void {
    this._iblDatas.delete(String(meshId));
  }

  /** 当前缓存了几个 mesh 的数据（测试/调试用） */
  get iblDataCount(): number {
    return this._iblDatas.size;
  }

  /** 已登记的 mesh id 列表（测试/调试用） */
  get iblDataKeys(): string[] {
    return [...this._iblDatas.keys()];
  }

  /**
   * 置脏。**这是 `_onMeshTransformDirty` 的实体**（`docs/13` §3 的私有闭包）。
   *
   * ⚠️ 原版这个闭包是 `getIBLData(uniqueId).isDirty = true`：**会顺手创建**缓存条目。
   * 这里保持同一行为——否则「先收到世界矩阵变化、后第一次 bind」的 mesh
   * （手工写 `_worldMatrix` 的路径就是这样）会漏掉那次置脏。
   */
  markDirty(meshId: number): void {
    const data = this.getIBLData(meshId);
    if (data) data.isDirty = true;
  }

  /**
   * 原版 `updateDynamicRatios(mesh, iblData)`：算 9 个分量并清 `isDirty`。
   *
   * 真正的数学在 `lightProbes.computeDynamicRatiosInto`（无状态纯函数），
   * 这里只负责把结果落到每 mesh 的 `Float32Array(9)` 上，
   * 并把 `groupId` 写回去当**下一次搜索的起点**（局部搜索缓存）。
   *
   * @returns 该 mesh 所在的 cell 下标。
   */
  updateDynamicRatios(mesh: IBLMeshLike, data: IBLMeshData): number {
    data.isDirty = false;

    if (this.cubes.length === 0) {
      // 原版：`if (this._groups.length > 0)` 不成立时整段三线性代码被跳过，
      // `dynamicRatios` 保持初始 0（`computeDynamicRatiosInto` 也会写 0）。
      data.groupId = -1;
      computeDynamicRatiosInto(data.dynamicRatios, this.config, mesh.position.x, mesh.position.y, mesh.position.z, 0);
      return data.groupId;
    }

    const startCell = data.groupId >= 0 ? data.groupId : 0;
    computeDynamicRatiosInto(
      data.dynamicRatios,
      this.config,
      mesh.position.x,
      mesh.position.y,
      mesh.position.z,
      startCell,
    );

    // 缓存「这次落在哪个 cell」：下一次从它出发沿邻接链走（`docs/13` §4.1）。
    // locateCell 是无状态的，这里用同一套输入复算一次拿下标——比让纯函数回传下标
    // 更简单，而且只走几格，开销可以忽略。
    data.groupId = locateCell(this.config, mesh.position.x, mesh.position.z, startCell);
    return data.groupId;
  }

  /** 释放全部探针贴图（管理器 `dispose()` 用） */
  disposeTextures(): void {
    for (const probe of this.probes) {
      probe.texture?.dispose();
      probe.texture = null;
    }
  }

  /** 清空全部 mesh 缓存（原版 `dispose()` 里把 `_cachedIBLDatas` 换成一个新对象） */
  clearIBLDatas(): void {
    this._iblDatas.clear();
  }

  /** 构造 AABB（原版要求 `aabbPosition` / `aabbSizeMin` / `aabbSizeMax` 三个字段都存在） */
  private static buildAabb(config: LightProbeGridConfig): ProbeAabb | null {
    if (!config.aabbPosition || !config.aabbSizeMin || !config.aabbSizeMax) return null;
    const ao = config.aabbAO;
    return {
      array: new Float32Array(computeAabbArray(config)),
      useDyao: !!ao,
      // ⚠️ 原版：先由几何推出临时值，再被 aabbAO 覆盖；没有 aabbAO 时
      //    `aoCenter = 1`、`aoOffset = 0`（= 完全不压暗），但 `useDyao = false`
      //    根本不走那条分支，所以这里只在有 aabbAO 时填真值。
      aoCenter: ao ? ao[0] : 1,
      aoOffset: ao ? ao[1] - ao[0] : 0,
      aoRangeY: ao ? ao[2] : 0,
      aoRangeXZSq: aoRangeXZSq(config),
    };
  }
}

/** 内部小工具：把 `readonly` 字段临时改成可写（只用于构造期连邻接链） */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
