/**
 * 光照探针插值的**纯数学部分**（PCOL `PcolLightProbeManager.updateDynamicRatios` 的移植）。
 *
 * ## 这个文件负责什么、不负责什么
 *
 * 原版把「球/球杆在哪 → 用哪个 cell 的 8 张 irradiance cubemap、各占多少权重」算在一大坨
 * Babylon 类里（`PcolLightProbeManager`，docs/13 §3／§4）。那坨代码真正不可替代的产物只有
 * **九个浮点数**：`vDynamicRatios[0..7]`（cell 八个角的三线性权重）+ `vDynamicRatios[8]`（DYAO）。
 * 本文件把这段数学单独摘出来，做成**纯函数**：
 *
 * - 不 import Babylon、不碰 DOM（`packages/client` 里少见的可回归测试模块），Node 里直接跑；
 * - **无状态、无副作用**：原版的 `groupId` 缓存、每 mesh 一份的 `Float32Array(9)` 都归**管理器**
 *   管（docs/13 §8.3 第 5 条明确要求三种缓存的粒度不能合并），本文件只接受一个可选
 *   `startCell` 起点提示，绝不写入任何模块级变量；
 * - 每帧每 mesh 都要调一次，所以主入口是免分配的 `computeDynamicRatiosInto`。
 *
 * 规格来源：`docs/13-光照探针逆向.md`（唯一权威），交叉参考 `docs/12-…§5`。
 * 下面每条常量/公式后面都标了出处 `docs/13 §x.y`；凡文档没说清、由我补的保守选择都标了「（推断）」。
 *
 * ## 三个必须先记住的坑
 *
 * 1. ⚠️ **邻接命名与坐标轴相反**：`front/back` 是 **x ± 1**，`left/right` 是 **z ± 1**
 *    （docs/13 §2.4 表格下面那一段）。照名字猜方向必错。
 * 2. 🔴 **`w[2] = -1` 是哨兵值，不是权重**：含义是「`ty` 贴着下层平面，上层 4 个采样器整组不要用」
 *    （docs/13 §4.2）；着色器靠 `if (vDynamicRatios[2] >= 0.)` 门控（docs/13 §5.1）。
 * 3. 🔴 **DYAO（第 9 分量）与三线性权重不是同一种量**：前者是 AO 强度系数（`aoCenter+aoOffset` 让它
 *    能到 1.1，可以 > 1），后者必须是和为 1 的凸组合。所以「权重和为 1」只对 `w[0..7]` 成立，
 *    `w[8]` 不参与（docs/13 §4.2 的两条实现细节 / §4.3）。
 */

// =============================================================================
// 一、网格常量（docs/13 §1 的 TCS 配置 + §2.3 的探针生成顺序 + §2.4 的 cell 分组）
// =============================================================================

/**
 * TCS 探针网格 x 方向的探针数（`lpx.length`，docs/13 §1：`lpx = [-1.6, -1.04, 0, 1.04, 1.6]`）。
 *
 * ⚠️ 间距是**不均匀**的（0.56, 1.04, 1.04, 0.56），所以 cell 的 x 尺寸也随 v 变化，
 * 归一化时必须用「当前 cell 自己的」size，不能用某个全局常量。
 */
export const LPX_COUNT = 5;

/** TCS 探针网格 z 方向的探针数（`lpz.length`，docs/13 §1：`lpz = [-0.7, 0, 0.7]`） */
export const LPZ_COUNT = 3;

/**
 * TCS 探针网格 y 层数（`lpy.length`）。
 *
 * 🔴 原版**硬性要求恰好 2 层**：`if (2 !== h.length) throw new Error("Invalid config: Length of py not 2")`
 * （docs/13 §2.3）。原因是 y 方向只生成一层 cell（`R = (nx-1)*(nz-1)`，docs/13 §9），
 * 插值时 y 只做 `[0,1]` 钳制、不做「换层」。
 */
export const LPY_COUNT = 2;

/** 探针总数 = 5 × 3 × 2 = **30**（docs/13 §2.3） */
export const PROBE_COUNT = LPX_COUNT * LPZ_COUNT * LPY_COUNT;

/** 相邻 y 层之间在探针数组里的步长 `w` = `lpx.length * lpz.length` = **15**（docs/13 §2.3／§2.4） */
export const Y_LAYER_STRIDE = LPX_COUNT * LPZ_COUNT;

/** x 方向 cell 数 `A` = `lpx.length - 1` = **4**（docs/13 §2.4） */
export const CELL_X_COUNT = LPX_COUNT - 1;

/** z 方向 cell 数 `E` = `lpz.length - 1` = **2**（docs/13 §2.4） */
export const CELL_Z_COUNT = LPZ_COUNT - 1;

/** cell（插值立方体）总数 `R` = `A * E` = **8**（docs/13 §2.4） */
export const CELL_COUNT = CELL_X_COUNT * CELL_Z_COUNT;

/**
 * 归一化坐标的容差 `c` = **1e-5**（docs/13 §4.1 的 `c = 1e-5`）。
 *
 * 它同时干三件事：
 * 1. 定位时把「刚好落在 cell 边界上」的点判给当前 cell（`i < -c` 才往回走）；
 * 2. 归一化后 `< c → 0`、`> 1-c → 1` 的钳制阈值；
 * 3. 判断要不要用上层的阈值（`ty > c`，见 `UPPER_LAYER_SENTINEL`）。
 */
export const WEIGHT_EPSILON = 1e-5;

/** `vDynamicRatios` 的分量个数：8 个三线性权重 + 1 个 DYAO = **9**（docs/13 §0／§4） */
export const DYNAMIC_RATIOS_LENGTH = 9;

/**
 * 🔴 `w[2]` 的哨兵值 **-1**：`ty <= 1e-5` 时写它，表示「下层平面上的点，上层 4 个采样器
 * （`iradSampler2/3/6/7`）整组不要用」（docs/13 §4.2 原文：`... : n[2] = -1`；
 * 消费端 `if (vDynamicRatios[2] >= 0.)`，docs/13 §5.1）。
 *
 * ⚠️ 它让 `w[0..7]` 的和变成 0（`w[0]+w[1]+w[4]+w[5] = 1`，再减 1）——
 * 所以「凸组合」断言在哨兵分支下要改写为「下 4 项之和为 1」（见测试）。
 */
export const UPPER_LAYER_SENTINEL = -1;

// =============================================================================
// 二、配置（docs/13 §1 的 8 字段对象字面量，一个字段都不多不少）
// =============================================================================

/**
 * 探针网格配置——逐字段对应 docs/13 §1 里 `createLightProbeManager` 传给管理器的那个对象字面量。
 *
 * 原版形参名是压缩过的 `i, s, n, r`（docs/13 §2.1），这里用可读名；除 `aabbAO` 之外全是必需字段。
 */
export interface LightProbeGridConfig {
  /** 网格 id（`"tcs"`）。原版用它做贴图名前缀（`id + "-i" + dataIndex`）与 `getGroup` 的调试名 */
  readonly id: string;
  /** 探针的 x 坐标列表（5 个） */
  readonly lpx: readonly number[];
  /** 探针的 z 坐标列表（3 个） */
  readonly lpz: readonly number[];
  /** 探针的 y 层高度列表（**必须恰好 2 个**，docs/13 §2.3） */
  readonly lpy: readonly number[];
  /** AABB 原点（= 下层探针平面中心，docs/13 §2.5） */
  readonly aabbPosition: readonly [number, number, number];
  /** AABB 最小角（世界坐标） */
  readonly aabbSizeMin: readonly [number, number, number];
  /** AABB 最大角（世界坐标） */
  readonly aabbSizeMax: readonly [number, number, number];
  /**
   * `[aoCenter, aoMax, aoRangeY]`——DYAO 的三个参数（docs/13 §2.5 的覆盖逻辑）。
   *
   * 原版语义：**这个字段存在**才 `useDyao = true`（`r.aabbAO && (... this.aabb.useDyao = true)`），
   * 同时 `aoCenter = aabbAO[0]`、`aoOffset = aabbAO[1] - aabbAO[0]`、`aoRangeY = aabbAO[2]`
   * （覆盖掉构造函数里由 AABB 几何推出的临时值）。
   *
   * 所以这里设成可选：**省略 = 不启用 DYAO**，对应原版 `useDyao === false` 的分支
   * （此时 `w[8] = 1`，即完全不压暗，docs/13 §4.3 的 `else n[8] = 1`）。
   * （推断：文档没有直接给「省略 aabbAO」的配置样例，但源码里的 `&&` 守卫就是这个语义。
   * 这里是相对建议签名唯一的放宽，`TCS_GRID` 仍然带这个字段。）
   */
  readonly aabbAO?: readonly [number, number, number];
}

/**
 * 游戏里那份配置，逐字照抄 docs/13 §1（与 docs/12 §5.3 完全一致）：
 *
 * ```js
 * { id: "tcs",
 *   lpx: [-1.6, -1.04, 0, 1.04, 1.6],   // 5
 *   lpz: [-.7, 0, .7],                  // 3
 *   lpy: [.90625, 1.65],                // 必须 2
 *   aabbPosition: [0, .90625, 0],
 *   aabbSizeMin: [-2.2, 0, -1.3],
 *   aabbSizeMax: [2.2, 1.74, 1.3],
 *   aabbAO: [.4, 1.1, .1] }             // aoCenter=0.4, aoOffset=0.7, aoRangeY=0.1
 * ```
 */
export const TCS_GRID: LightProbeGridConfig = {
  id: 'tcs',
  lpx: [-1.6, -1.04, 0, 1.04, 1.6],
  lpz: [-0.7, 0, 0.7],
  lpy: [0.90625, 1.65],
  aabbPosition: [0, 0.90625, 0],
  aabbSizeMin: [-2.2, 0, -1.3],
  aabbSizeMax: [2.2, 1.74, 1.3],
  aabbAO: [0.4, 1.1, 0.1],
};

// =============================================================================
// 三、类型
// =============================================================================

/** cell 的 8 个角在探针数组里的下标，顺序见 `cellCornerProbeIndices` 的表格 */
export type CellCornerProbeIndices = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * cell 的四邻（docs/13 §2.4 原文）：
 *
 * ```js
 * T.right = k - A >= 0 ? u[k - A] : null;   // → z cell - 1
 * T.front = k % A < A - 1 ? u[k + 1] : null; // → x cell + 1
 * T.left  = k + A < R ? u[k + A] : null;     // → z cell + 1
 * T.back  = k % A > 0 ? u[k - 1] : null;     // → x cell - 1
 * ```
 *
 * ⚠️ 名字和方向**反着**：`front/back` 走 x，`left/right` 走 z。`null` = 走到网格边界了。
 */
export interface CellNeighbors {
  /** x cell - 1（⚠️ 名字叫 back，方向是 −x） */
  readonly back: number | null;
  /** x cell + 1（⚠️ 名字叫 front，方向是 +x） */
  readonly front: number | null;
  /** z cell - 1（⚠️ 名字叫 right，方向是 −z） */
  readonly right: number | null;
  /** z cell + 1（⚠️ 名字叫 left，方向是 +z） */
  readonly left: number | null;
}

/**
 * `computeDynamicRatiosInto` 的目标容器：`number[]` 或 `Float32Array(9)` 都能满足。
 *
 * 之所以不直接写 `number[]`：管理器里那份缓存是 `PcolIBLMeshData.dynamicRatios = new Float32Array(9)`
 * （docs/13 §2.5），`Float32Array` 并不满足 `number[]` 类型，但这个免分配入口正是要直接写进它。
 * 本类型是 `number[]` 的**放宽**（任何 `number[]` 都满足它），语义仍与建议签名一致。
 *
 * ⚠️ 不校验长度：调用方必须保证容器能放下 9 个分量（每帧调用，省掉一切多余检查）。
 */
export interface DynamicRatiosTarget {
  [index: number]: number;
  length: number;
}

// =============================================================================
// 四、网格结构（探针下标 / 位置、cell 的角、邻接、原点与尺寸）
// =============================================================================

/**
 * 探针在**探针数组**里的下标——**TCS 网格专用**（docs/13 §2.3 原文）：
 *
 * ```js
 * index = yLayer * 15 + zIdx * 5 + xIdx      // 15 = lpx.length * lpz.length
 * ```
 *
 * 生成顺序是三层循环 `y → z → x`（docs/13 §2.3），所以 y 是最外层、x 是最内层。
 *
 * ⚠️ 这里按建议签名只收三个下标、不含 cfg，因此 5/3/15 是**写死的 TCS 常量**；
 * 换成其它网格请用 `probeIndexIn`。`TCS_GRID` 之外的配置在工程里目前不存在（docs/13 §1 只有一个网格）。
 */
export function probeIndex(xIdx: number, yLayer: number, zIdx: number): number {
  return yLayer * Y_LAYER_STRIDE + zIdx * LPX_COUNT + xIdx;
}

/** 通用版 `probeIndex`：步长由 cfg 决定（`docs/13 §2.3` 的 `_ * (lpz*lpx) + m*lpx + v`） */
export function probeIndexIn(
  cfg: LightProbeGridConfig,
  xIdx: number,
  yLayer: number,
  zIdx: number,
): number {
  return yLayer * (cfg.lpx.length * cfg.lpz.length) + zIdx * cfg.lpx.length + xIdx;
}

/** 探针总数（docs/13 §2.3：`lpx.length * lpz.length * lpy.length`） */
export function probeCount(cfg: LightProbeGridConfig): number {
  return cfg.lpx.length * cfg.lpz.length * cfg.lpy.length;
}

/** cell 总数 `R = (lpx.length-1) * (lpz.length-1)`（docs/13 §2.4）；任一方向少于 2 个探针时为 0 */
export function cellCount(cfg: LightProbeGridConfig): number {
  return Math.max(0, cfg.lpx.length - 1) * Math.max(0, cfg.lpz.length - 1);
}

/**
 * 由探针下标反查世界坐标 `[x, y, z]`（`probeIndex` 的逆）。
 *
 * 只是给测试/工具用的**非热路径**辅助函数，所以这里做越界校验并抛错——
 * 原版压缩代码里越界会静默拿到 `undefined`，那种错很难查（`PcolLightProbe` 是 `Vector3` 子类，
 * 见 docs/13 §2.5）。
 */
export function probePosition(
  cfg: LightProbeGridConfig,
  probeIdx: number,
): readonly [number, number, number] {
  const perLayer = cfg.lpx.length * cfg.lpz.length;
  if (!Number.isInteger(probeIdx) || probeIdx < 0 || probeIdx >= probeCount(cfg)) {
    throw new RangeError(
      `探针下标越界：${probeIdx}，合法范围 [0, ${probeCount(cfg) - 1}]（网格 ${cfg.id}）`,
    );
  }
  const yLayer = Math.floor(probeIdx / perLayer);
  const rest = probeIdx - yLayer * perLayer;
  const zIdx = Math.floor(rest / cfg.lpx.length);
  const xIdx = rest - zIdx * cfg.lpx.length;
  return [cfg.lpx[xIdx], cfg.lpy[yLayer], cfg.lpz[zIdx]];
}

/**
 * cell `k` 的 8 个角探针在探针数组里的下标（docs/13 §2.4 原文，`A = lpx.length-1 = 4`、`w = 15`）：
 *
 * ```js
 * x = k + Math.floor(k / A);        // 等价于 m * lpx.length + v
 * S = x + 1;  C = S + A;  I = C + 1;
 * probes = [d[x], d[S], d[S+w], d[x+w], d[C], d[I], d[I+w], d[C+w]]
 * ```
 *
 * 展开后的角顺序——**这是全工程的硬约定**：着色器 `iradSampler0..7` 的绑定顺序、
 * `vDynamicRatios[0..7]` 的语义、`PcolIBLMeshData` 的 8 张贴图全部按它排（docs/13 §2.4／§5.2）：
 *
 * | 角 | 位置 | 探针下标（`v = k % A`、`m = floor(k/A)`） |
 * |---|---|---|
 * | 0 | (x0, y0, z0) | `m*5 + v` |
 * | 1 | (x1, y0, z0) | `m*5 + v + 1` |
 * | 2 | (x1, y1, z0) | `m*5 + v + 1 + 15` |
 * | 3 | (x0, y1, z0) | `m*5 + v + 15` |
 * | 4 | (x0, y0, z1) | `m*5 + v + 5` |
 * | 5 | (x1, y0, z1) | `m*5 + v + 6` |
 * | 6 | (x1, y1, z1) | `m*5 + v + 6 + 15` |
 * | 7 | (x0, y1, z1) | `m*5 + v + 5 + 15` |
 *
 * 🔴 数一数方向：0→1 是 **x + 1**、0→4 是 **z + 1**、0→3 才是 **y + 1**。
 * 用「0,1,2,3 是底面一圈」这种直觉去读会错位。
 *
 * 前置条件：`cellCount(cfg) > 0`（不校验，见模块头「不负责什么」）。
 */
export function cellCornerProbeIndices(
  cfg: LightProbeGridConfig,
  k: number,
): CellCornerProbeIndices {
  const a = cfg.lpx.length - 1;
  const w = cfg.lpx.length * cfg.lpz.length;
  const x0 = k + Math.floor(k / a); // 文档里的 x：z0 行、x0 列的探针
  const x1 = x0 + 1; // 文档里的 S：z0 行、x1 列
  const z1x0 = x1 + a; // 文档里的 C：z1 行、x0 列（跨一行就多 lpz 一个步长的 x）
  const z1x1 = z1x0 + 1; // 文档里的 I：z1 行、x1 列
  return [x0, x1, x1 + w, x0 + w, z1x0, z1x1, z1x1 + w, z1x0 + w];
}

/**
 * cell 的四邻（docs/13 §2.4 原文公式）。
 *
 * ⚠️ 再次强调：`front/back` = x ± 1，`left/right` = z ± 1，名字与坐标轴相反。
 * 之所以照抄这套反名字：后面 `PcolLightProbeGroupCube` 的字段名就是这些，
 * 改了名会让「原版行为 ↔ 复刻代码」的对照失效（docs/13 §8.1 第 3 条也要求保留邻接链的写法）。
 */
export function cellNeighbors(cfg: LightProbeGridConfig, k: number): CellNeighbors {
  const a = cfg.lpx.length - 1;
  const r = cellCount(cfg);
  return {
    right: k - a >= 0 ? k - a : null,
    front: k % a < a - 1 ? k + 1 : null,
    left: k + a < r ? k + a : null,
    back: k % a > 0 ? k - 1 : null,
  };
}

/** cell `k` 的原点 = `probes[0]` 的位置 = `(lpx[v], lpy[0], lpz[m])`（docs/13 §4.1：归一化以它为基准） */
export function cellOrigin(
  cfg: LightProbeGridConfig,
  k: number,
): readonly [number, number, number] {
  const a = cfg.lpx.length - 1;
  const v = k % a;
  const m = (k - v) / a;
  return [cfg.lpx[v], cfg.lpy[0], cfg.lpz[m]];
}

/**
 * cell `k` 的尺寸（docs/13 §2.4 原文）：
 *
 * ```js
 * size = (s[1].x - s[0].x, s[3].y - s[0].y, s[4].z - s[0].z)
 * ```
 *
 * 代入 TCS 后是 `(lpx[v+1]-lpx[v], lpy[1]-lpy[0], lpz[m+1]-lpz[m])`。
 *
 * ⚠️ **文档这里有一处自相矛盾**（详见最终报告）：docs/13 §2.4／§4.1 把结果写成
 * **`(2.64, 0.74375, 1.4)`**，但把 TCS 配置代进上面这条公式根本得不到这两个数：
 * - y 分量 0.74375 ✓（y 只有一层 cell，cell 高 = 全网格高）；
 * - z 分量应是 **0.7**（`lpz` 相邻差），文档的 1.4 恰好是 `lpz` 的**全跨度**；
 * - x 分量随 v 变化：**0.56 / 1.04 / 1.04 / 0.56**（`lpx` 间距不均匀），
 *   全跨度是 3.2，文档的 2.64 两个都不是。
 *
 * 我按**公式**（而不是文档给出的数值）实现：cell 尺寸必须能让 8 个 cell 严丝合缝地铺满 5×3 网格，
 * 否则归一化 `(p - origin) / size` 会立刻越界。（推断：文档的数值更可能是抄录时串了下标。）
 */
export function cellSize(cfg: LightProbeGridConfig, k: number): readonly [number, number, number] {
  const a = cfg.lpx.length - 1;
  const v = k % a;
  const m = (k - v) / a;
  return [cfg.lpx[v + 1] - cfg.lpx[v], cfg.lpy[1] - cfg.lpy[0], cfg.lpz[m + 1] - cfg.lpz[m]];
}

// =============================================================================
// 五、cell 定位（docs/13 §4.1 的「沿邻接链走路」）
// =============================================================================

/**
 * 找到世界坐标 `(px, pz)` 落在哪个 cell（返回 cell 下标；y 不参与，因为 y 只有一层 cell）。
 *
 * 原版（docs/13 §4.1）不是查表，而是**从上次命中的 cube 出发沿邻接链走路**：
 * `e.groupId` 缓存了该 mesh 上次所在的 cube，首次为 `-1` → 用 `_groups[0]`。
 * 这里保留同一套走法（而不是直接按坐标算下标），因为：
 *
 * - 复刻目标是行为等价，将来网格变密时局部搜索才不退化（docs/13 §8.1 第 3 条）；
 * - 走路逻辑本身有边界语义需要被测试钉死。
 *
 * 走路规则（原文 `for (; i > d.size.x + c && d.front;) ...` 等）：
 * - x：`px - origin.x < -c` → 沿 `back`（**−x**）走；否则沿 `front`（**+x**）走；
 * - z：`pz - origin.z < -c` → 沿 `right`（**−z**）走；否则沿 `left`（**+z**）走；
 * - 走到网格边界就停（邻接为 `null`），于是**网格外的坐标被夹在最边上的 cell**，
 *   随后的 `t` 钳制会把权重收敛到边界探针上——这就是「越界 = clamp」的实现方式（推断，见 §4.1 注释）。
 *
 * @param startCell 起点提示（原版 `e.groupId`）。省略 = `0`，等价于原版首次调用的 `_groups[0]`。
 *   ⚠️ 越界或非整数会被夹回 0（推断：原版 `this._groups[e.groupId]` 在脏缓存下会拿到 `undefined`
 *   直接崩，这里不复制这个崩溃）。
 * @returns cell 下标；配置退化（`cellCount === 0`）时返回 **-1**（推断：原版此时根本不会进这段代码，
 *   因为外层是 `if (this._groups.length > 0)`）。
 */
export function locateCell(
  cfg: LightProbeGridConfig,
  px: number,
  pz: number,
  startCell = 0,
): number {
  const a = cfg.lpx.length - 1;
  const r = cellCount(cfg);
  if (r <= 0) return -1;

  let cell = Number.isInteger(startCell) && startCell >= 0 && startCell < r ? startCell : 0;
  let v = cell % a;
  let m = (cell - v) / a;

  // ---- x 方向 ----
  let dx = px - cfg.lpx[v];
  if (dx < -WEIGHT_EPSILON) {
    // back（−x）：原版 `for (; d.back && (d = d.back, !((i = ...) >= -c));)`
    while (v > 0) {
      cell -= 1;
      v -= 1;
      dx = px - cfg.lpx[v];
      if (dx >= -WEIGHT_EPSILON) break;
    }
  } else {
    // front（+x）：原版 `for (; i > d.size.x + c && d.front;) d = d.front, i = ...`
    while (v < a - 1 && dx > cfg.lpx[v + 1] - cfg.lpx[v] + WEIGHT_EPSILON) {
      cell += 1;
      v += 1;
      dx = px - cfg.lpx[v];
    }
  }

  // ---- z 方向（起点是 x 走完之后所在的那个 cell，与原版一致）----
  let dz = pz - cfg.lpz[m];
  if (dz < -WEIGHT_EPSILON) {
    // right（−z）
    while (m > 0) {
      cell -= a;
      m -= 1;
      dz = pz - cfg.lpz[m];
      if (dz >= -WEIGHT_EPSILON) break;
    }
  } else {
    // left（+z）
    while (m < cfg.lpz.length - 2 && dz > cfg.lpz[m + 1] - cfg.lpz[m] + WEIGHT_EPSILON) {
      cell += a;
      m += 1;
      dz = pz - cfg.lpz[m];
    }
  }

  return cell;
}

// =============================================================================
// 六、DYAO（第 9 分量，docs/13 §4.3）
// =============================================================================

/**
 * `PcolLightProbeAABB.array`：9 个 float，严格按 `[position, sizeMin-position, sizeMax-position]` 排
 * （docs/13 §2.5 原文）。着色器里的 `vAABB`（`mat3`/`mat4`）就是它，用于
 * `USEPARALLAXCORRECTION` 的射线-AABB 求交（docs/13 §5.1）。
 *
 * TCS 代入结果（docs/13 §2.5 逐字给出）：
 * `[0, .90625, 0, -2.2, -.90625, -1.3, 2.2, .83375, 1.3]`
 */
export function computeAabbArray(cfg: LightProbeGridConfig): number[] {
  const [ox, oy, oz] = cfg.aabbPosition;
  const [minX, minY, minZ] = cfg.aabbSizeMin;
  const [maxX, maxY, maxZ] = cfg.aabbSizeMax;
  return [ox, oy, oz, minX - ox, minY - oy, minZ - oz, maxX - ox, maxY - oy, maxZ - oz];
}

/**
 * `aoRangeXZSq`（docs/13 §2.5）：AABB **水平半跨度**的平方和
 * `(0.5*(maxX-minX))² + (0.5*(maxZ-minZ))²`，TCS = 2.2² + 1.3² = **6.53**。
 *
 * ⚠️ 它由 `aabbSizeMin/Max` 算出、**与 `aabbAO` 无关**（`aabbAO` 只覆盖
 * `aoCenter/aoOffset/aoRangeY`），所以即使不启用 DYAO 这个值也存在。
 */
export function aoRangeXZSq(cfg: LightProbeGridConfig): number {
  const halfX = 0.5 * (cfg.aabbSizeMax[0] - cfg.aabbSizeMin[0]);
  const halfZ = 0.5 * (cfg.aabbSizeMax[2] - cfg.aabbSizeMin[2]);
  return halfX * halfX + halfZ * halfZ;
}

/**
 * DYAO（动态 AO）权重 `w[8]`（docs/13 §4.3 原文）：
 *
 * ```js
 * var u = this.aabb;
 * if (u && u.useDyao) {
 *   (a = Math.max(0, r.y - u.array[1])) < u.aoRangeY
 *     ? (n[8] = 1 - a / u.aoRangeY,
 *        _ = (i = r.x - u.array[0]) * i + (s = r.z - u.array[2]) * s,
 *        n[8] *= u.aoCenter + u.aoOffset * Math.min(1, _ / u.aoRangeXZSq))
 *     : n[8] = 0;
 * } else n[8] = 1;
 * ```
 *
 * 代入 TCS（`array[1] = .90625`、`aoCenter = .4`、`aoOffset = .7`、`aoRangeY = .1`、`aoRangeXZSq = 6.53`）：
 *
 * ```
 * w8 = (1 - max(0, py - 0.90625) / 0.1) * (0.4 + 0.7 * min(1, (px² + pz²) / 6.53))
 * ```
 *
 * 语义（几点容易读错的地方）：
 * - 只在 `0 ≤ py - 0.90625 < 0.1` 时有效，**到 AABB 顶面（≈1.00625）就直接跳成 0**，不是缓降到 0；
 * - `py` 低于 0.90625 时**没有**任何补偿（`Math.max(0, ...)`），系数恒为 1；
 * - 水平项让「离球桌中心越远越暗」，并在 `px²+pz² ≥ 6.53` 时饱和到 `0.4+0.7 = 1.1`——
 *   🔴 **可以大于 1**，消费端是 `ao = mix(1.0, ao, vAoInfos.y * w8)`（docs/13 §5.1），
 *   大于 1 表示比 `aoTexture` 本身压得更暗。所以它**不是权重**，不参与「和为 1」。
 * - 没有 `aabb` 或 `useDyao === false` → 返回 **1**（完全不压暗）。
 *
 * （推断）`aoRangeXZSq <= 0` 时原版会算出 `0/0 = NaN`（零尺寸 AABB 且点正好在原点）并污染 uniform；
 * 这里改成饱和到 1（与 `_ > 0` 时的极限一致），保证输出永远是有限数。
 */
export function computeDyao(cfg: LightProbeGridConfig, px: number, py: number, pz: number): number {
  const ao = cfg.aabbAO;
  if (!ao) return 1; // 原版 else 分支：无 aabb / useDyao=false → 不做动态 AO

  const center = ao[0];
  const offset = ao[1] - ao[0]; // 原版：aoOffset = aabbAO[1] - aabbAO[0]
  const rangeY = ao[2];
  const relY = Math.max(0, py - cfg.aabbPosition[1]);
  if (!(relY < rangeY)) return 0; // relY >= rangeY（含 rangeY <= 0）→ 顶面之外 → 不压暗

  const dx = px - cfg.aabbPosition[0];
  const dz = pz - cfg.aabbPosition[2];
  const distSq = dx * dx + dz * dz;
  const rangeXZSq = aoRangeXZSq(cfg);
  const horizontalFalloff = rangeXZSq > 0 ? Math.min(1, distSq / rangeXZSq) : 1;

  return (1 - relY / rangeY) * (center + offset * horizontalFalloff);
}

// =============================================================================
// 七、主入口：三线性权重 + DYAO（docs/13 §4.2 / §4.3）
// =============================================================================

/**
 * 把归一化坐标钳到 `[0, 1]`（docs/13 §4.1 原文语义）：
 *
 * ```js
 * i < c ? i = 0 : i > 1 - c && (i = 1);
 * ```
 *
 * 注意**恰好等于 `c`** 的值会原样留下来（`< c` 才归零），于是 `ty === c` 会走哨兵分支
 * （判断是 `ty > c`）——这是 `w[2] = -1` 的判定边界，测试里钉死了这一点。
 *
 * （推断）`NaN` 兜底成 0：网格出现重复坐标（size = 0）时 `0/0` 会得到 `NaN`，
 * 原版会把它直接写进 uniform 让整帧变黑；这里选择输出有限数。
 */
function clampUnit(t: number): number {
  if (Number.isNaN(t)) return 0;
  if (t < WEIGHT_EPSILON) return 0;
  if (t > 1 - WEIGHT_EPSILON) return 1;
  return t;
}

/**
 * 三线性权重 + DYAO 的**免分配**版本——每帧每 mesh 调用的那个。
 *
 * 权重公式（docs/13 §4.2 原文，`(tx, ty, tz)` = `(i, a, s)` 归一化坐标，`w` 下标严格对应
 * `cellCornerProbeIndices` 的 8 角顺序）：
 *
 * ```js
 * o = 1 - i; l = 1 - a; h = 1 - s;
 * n[0] = o * l * h;   n[1] = i * l * h;     // 下层：(x0,y0,z0) / (x1,y0,z0)
 * n[4] = o * l * s;   n[5] = i * l * s;     // 下层：(x0,y0,z1) / (x1,y0,z1)
 * a > c ? (n[2] = i * a * h,  n[3] = o * a * h,   // 上层：(x1,y1,z0) / (x0,y1,z0)
 *          n[6] = i * a * s,  n[7] = o * a * s)   // 上层：(x1,y1,z1) / (x0,y1,z1)
 *       : n[2] = -1;
 * ```
 *
 * - 下 4 项（0/1/4/5）**恒有值**，只有 `ty > c` 时才补上上 4 项（2/3/6/7）；
 * - 🔴 `ty <= c` 时 `w[2] = -1`（哨兵）；上 4 项里除 `w[2]` 外的 3 个，原版**不写入、保留上一帧旧值**，
 *   靠着色器的 `if (vDynamicRatios[2] >= 0.)` 一起门控（docs/13 §4.2 实现细节第 1 条）。
 *   这里按文档的建议**显式清零**，因为本函数是无状态的、不能依赖「上一帧」；
 * - ✅ `ty > c` 时 8 项之和恒为 1；哨兵时下 4 项之和恒为 1（docs/13 §4.2 实现细节第 2 条）
 *   —— 即三线性权重是**凸组合**，`w[8]` 不参与；
 * - `w[8]` 走 `computeDyao`，它与探针网格无关（原版那段在 `if (this._groups.length > 0)` **之外**），
 *   所以即使网格退化也照算。
 *
 * @param out 目标容器（`number[]` 或 `Float32Array(9)`）；9 个分量**每次都会被完整覆写**。
 * @param startCell 定位起点提示（原版缓存的 `e.groupId`）；省略 = 0 = 原版首次调用的行为。
 */
export function computeDynamicRatiosInto(
  out: DynamicRatiosTarget,
  cfg: LightProbeGridConfig,
  px: number,
  py: number,
  pz: number,
  startCell = 0,
): void {
  assertValidGridConfig(cfg);

  // （推断）非有限输入兜底：无头/异常帧里出现过 NaN 的 mesh.position 会把 9 个 uniform 全污染成
  // NaN，整帧直接黑掉且极难定位。这里退到 AABB 原点（docs/13 §2.5 的 array[0..2]），
  // 结果仍是一个「有意义的」位置（py = 0.90625 = lpy[0]，即下层平面）。
  const x = Number.isFinite(px) ? px : cfg.aabbPosition[0];
  const y = Number.isFinite(py) ? py : cfg.aabbPosition[1];
  const z = Number.isFinite(pz) ? pz : cfg.aabbPosition[2];

  // 第 9 分量先算：它只依赖 AABB，不依赖探针网格（docs/13 §4.3）。
  out[8] = computeDyao(cfg, x, y, z);

  if (cellCount(cfg) <= 0) {
    // 退化网格（lpx 或 lpz 少于 2 个探针 → 没有 cell）：原版此时 `_groups.length === 0`，
    // 整段三线性代码被跳过，`dynamicRatios[0..7]` 保持 `PcolIBLMeshData` 的初始 0
    // （docs/13 §2.5：`new Float32Array(9)`），于是着色器采到 0 辐照度。
    // （推断）这里显式写 0，而不是让调用方自己去清；`w[2]` 保持 0 与「初始数组」一致
    // （着色器此时会多采 4 次、权重全 0，结果相同）。
    for (let i = 0; i < 8; i++) out[i] = 0;
    return;
  }

  const a = cfg.lpx.length - 1;
  const cell = locateCell(cfg, x, z, startCell);
  const v = cell % a;
  const m = (cell - v) / a;

  // 归一化基准：cell 的 probes[0]（docs/13 §4.1）；size 必须用当前 cell 自己的
  // （lpx 间距不均匀，用全局常量必错，见 `cellSize` 的注释）。
  const originX = cfg.lpx[v];
  const originY = cfg.lpy[0];
  const originZ = cfg.lpz[m];
  const sizeX = cfg.lpx[v + 1] - originX;
  const sizeY = cfg.lpy[1] - originY;
  const sizeZ = cfg.lpz[m + 1] - originZ;

  const tx = clampUnit((x - originX) / sizeX);
  const ty = clampUnit((y - originY) / sizeY);
  const tz = clampUnit((z - originZ) / sizeZ);

  const invX = 1 - tx;
  const invY = 1 - ty;
  const invZ = 1 - tz;

  out[0] = invX * invY * invZ; // (x0, y0, z0)
  out[1] = tx * invY * invZ; //   (x1, y0, z0)
  out[4] = invX * invY * tz; //   (x0, y0, z1)
  out[5] = tx * invY * tz; //     (x1, y0, z1)

  if (ty > WEIGHT_EPSILON) {
    out[2] = tx * ty * invZ; //   (x1, y1, z0)
    out[3] = invX * ty * invZ; // (x0, y1, z0)
    out[6] = tx * ty * tz; //     (x1, y1, z1)
    out[7] = invX * ty * tz; //   (x0, y1, z1)
  } else {
    out[2] = UPPER_LAYER_SENTINEL; // 🔴 哨兵：上层 4 个采样器整组跳过（docs/13 §4.2）
    out[3] = 0;
    out[6] = 0;
    out[7] = 0;
  }
}

/**
 * `computeDynamicRatiosInto` 的分配版：返回长度 9 的 `number[]`。
 *
 * 每帧路径请用 `...Into`；本函数给测试、离线烘焙、调试用。
 */
export function computeDynamicRatios(
  cfg: LightProbeGridConfig,
  px: number,
  py: number,
  pz: number,
  startCell = 0,
): number[] {
  const out = new Array<number>(DYNAMIC_RATIOS_LENGTH).fill(0);
  computeDynamicRatiosInto(out, cfg, px, py, pz, startCell);
  return out;
}

/**
 * 配置校验：`lpy` 必须**恰好 2 层**（docs/13 §2.3 原文抛错
 * `"Invalid config: Length of py not 2"`）。
 *
 * 原版在管理器构造时校验一次；本文件是无状态的，所以在两个入口各校验一次
 * （就一次长度比较，每帧的开销可以忽略）。其它退化情况（`lpx`/`lpz` 不足 2 个）
 * 原版**不抛错**、只是不生成 cell，这里也保持一致（走上面的零权重分支）。
 */
export function assertValidGridConfig(cfg: LightProbeGridConfig): void {
  if (cfg.lpy.length !== LPY_COUNT) {
    throw new Error(
      `Invalid config: Length of py not 2（lpy.length = ${cfg.lpy.length}；` +
        `docs/13 §2.3 要求恰好 2 层——y 方向只生成一层 cell，插值不做换层）`,
    );
  }
}
