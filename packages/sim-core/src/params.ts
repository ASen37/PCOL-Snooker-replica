/**
 * 可外部覆盖的参数集。
 *
 * ## 为什么有这个文件（docs/10 §10.1 O6）
 *
 * 原版把物理常量硬编码在 `1.chunk.js` 里，调手感只能改代码重打包。
 * 而「物理手感」恰恰是本项目最大的风险与工作量（docs/01 §3.1）——
 * docs/08 §7.3 明确写过「没有调试工具，物理调参将极其困难」。
 *
 * 所以把所有可调物理参数集中到这里，提供：
 * - `DEFAULT_PARAMS`：内置默认值（**与原版逐项一致**，是版本控制的基线）
 * - `loadParams(override)`：从外部对象覆盖（服务端读磁盘 / 调参页读写）
 * - `getParams()`：物理代码运行时读取的**活参数**
 * - `setParam(path, value)` / `resetParams()`：供调参面板实时修改
 *
 * ## ⚠️ 权威性约束（重要）
 *
 * 物理跑在**服务端**，所以参数也必须以服务端为准。
 * 调参页面是**独立于游戏 URI 的本机工具**（不进游戏页面），
 * 它的作用是产出一份 `params.default.json`，再由服务端在启动时加载。
 *
 * 如果将来加客户端预测，两端参数必须一致，否则预测会发散——
 * 因此跨机分发时，参数应随房间握手一起下发（TODO，见 docs/10 §7）。
 *
 * ## 与 constants.ts 的关系
 *
 * `constants.ts` 里的 `GLOBAL` / `SOLVER` / `RESTITUTION` 等是
 * **默认值的只读视图**，保留是为了保持与原版文档的一一对应；
 * 物理代码应通过 `getParams()` 读**活参数**，不要直接 import 那些视图。
 */

/** 参数分组：用于调参页面自动渲染表单 */
export type ParamGroup =
  | 'gravity'
  | 'restitution'
  | 'ball'
  | 'friction'
  | 'solver'
  | 'ccd'
  | 'shot'
  | 'predictor'
  | 'sleep';

export interface ParamMeta {
  group: ParamGroup;
  label: string;
  /** 中文说明，页面上作为提示显示 */
  hint: string;
  min: number;
  max: number;
  /** 步长（滑块与数字输入共用） */
  step: number;
  /** 对应的文档出处，便于追溯 */
  doc: string;
  /**
   * 是否「刻意偏离真实值」的参数。
   * 这类参数改回真实值会破坏原版手感，页面上会特别标注。
   */
  intentional?: boolean;
}

/**
 * 参数集结构。
 *
 * 分组与 docs/06 §1 的常量表一一对应。
 */
export interface SimParams {
  /** docs/06 §1.1 全局常量 */
  gravity: { x: number; y: number; z: number };
  /** 时间精度（秒），CCD 的 TOI 阈值 */
  tPrecision: number;
  /** 岛更新的最小距离平方 */
  islandUpdMinDisSq: number;
  /** 空气角阻尼（每步角速度衰减因子） */
  airAngularDamping: number;

  /** 球体滑动摩擦系数（docs/06 §1.1） */
  frictionS: number;
  /** 多面体摩擦系数（docs/06 §1.1） */
  frictionP: number;

  /** 弹性系数表（docs/06 §1.2） */
  restitution: {
    ball: number;
    ground: number;
    sidehard: number;
    sidesoft: number;
    tunnel: number;
    pocket: number;
    default: number;
  };

  /** 球的物理参数（docs/06 §1.3） */
  ball: {
    radius: number;
    mass: number;
  };

  /** 求解器常量（docs/06 §1.4） */
  solver: {
    maxIter: number;
    stepSize: number;
    maxSteps: number;
    /**
     * TOI 推进（见 `World.internalStepToi`）的适用范围。
     *
     * | 值 | 含义 |
     * | --- | --- |
     * | `'off'` | 全部走旧的均匀细分（A/B 与紧急回退） |
     * | `'predict'` | **只有瞄准预测**走 TOI（默认；真实出杆口径零变化） |
     * | `'all'` | 预测**与真实出杆**都走 TOI（阶段 2） |
     *
     * 背景：原版 `predict()` 与真实世界**共用同一个 `internalStep()`，同一个 `stepSize = .0167`**
     * （逆向见 `docs/22-原版TOI求解器时序逆向.md` §4），所以"预测与物理同源"是原版的既成事实。
     */
    toiMode: 'off' | 'predict' | 'all';
  };

  /**
   * CCD（连续碰撞检测）参数。
   *
   * ⚠️ 这一组是本复刻的**新增件**，原版没有可调项——原版用 TOI 栈
   *    在一步内反复切分时间轴（docs/06 §7.1），本实现改用保守推进 +
   *    子步细分（见 `physics/ccd/CcdPlanner.ts` 的说明）。
   */
  ccd: {
    /** 单个子步允许的最大位移，以**球半径**为单位（越小越不易穿透、越慢） */
    maxTravelFraction: number;
    /** 单步细分的硬上限（防止极端速度拖垮单帧物理） */
    maxSubsteps: number;
  };

  /**
   * 击球（`strokeVars` 重建）参数。
   *
   * ⚠️ 同样是本复刻的**新增件**：原版由 FPC 从鼠标位置直接算出尖头位置，
   *    联机版只传语义参数（power / spin / aim），由服务端重建（docs/10 §7.3）。
   */
  shot: {
    /**
     * 最大塞杆时「杆头速度方向」相对瞄准线的偏角**正切值**。
     *
     * 0.5 ≈ 26.6°。它是旋转强度的总开关，也是唯一需要凭手感校准的击球参数。
     */
    spinMaxTangent: number;
  };

  /** 轨迹预测器常量（docs/06 §1.5） */
  predictor: {
    maxSteps: number;
    maxTime: number;
  };

  /** 休眠常量（docs/06 §6.2） */
  sleep: {
    baseSleepBias: number;
  };
}

/**
 * 内置默认值 —— **与原版逐项一致**。
 *
 * ⚠️ 这些数字是复刻「手感」的第一手资料，都从 `1.chunk.js` 原文抄录。
 *    改动前请先读 docs/06 §1 与 docs/01 §3.2。
 */
export const DEFAULT_PARAMS: Readonly<SimParams> = deepFreeze({
  // ---- 全局（docs/06 §1.1）----
  /**
   * 重力加速度。
   * ⚠️ 刻意取真实值（-9.81）的约 2 倍：让球体在短步长下有更「果断」的减速曲线，
   *    同时提高休眠阈值计算的信噪比（docs/01 §3.2）。
   *    babylon 场景文件里写的 -9.81 是 Blender 导出的美术默认值，运行时被覆盖。
   */
  gravity: { x: 0, y: -19, z: 0 },
  tPrecision: 3e-4,
  islandUpdMinDisSq: 0.1,
  airAngularDamping: 0.99,

  frictionS: 0.01,
  frictionP: 0.15,

  // ---- 弹性系数（docs/06 §1.2）----
  restitution: {
    /** 球-球。⚠️ 刻意接近完全弹性（真实值约 0.97），配合极低滑移摩擦追求「清脆不粘」 */
    ball: 0.985,
    ground: 0.3,
    sidehard: 0.92,
    sidesoft: 0.45,
    tunnel: 0,
    pocket: 0.002,
    default: 0.5,
  },

  // ---- 球（docs/06 §1.3）----
  ball: {
    radius: 0.02625,
    mass: 1.5,
  },

  // ---- 求解器（docs/06 §1.4）----
  solver: {
    maxIter: 4,
    /** 固定步长（秒），约 60 FPS */
    stepSize: 0.0167,
    maxSteps: 10,
    /** 预测期走 TOI（阶段 1）。阶段 2 验证通过后可改成 'all' */
    toiMode: 'predict',
  },

  // ---- CCD（本复刻新增，见 CcdPlanner 说明）----
  ccd: {
    maxTravelFraction: 0.5,
    maxSubsteps: 16,
  },

  // ---- 击球（本复刻新增，见 shot.ts）----
  shot: {
    spinMaxTangent: 0.5,
  },

  // ---- 预测器（docs/06 §1.5）----
  predictor: {
    maxSteps: 70,
    maxTime: 1.6,
  },

  // ---- 休眠（docs/06 §6.2）----
  sleep: {
    baseSleepBias: 0.3,
  },
});

/**
 * 每个可调参数的元信息（调参页面的表单就是由它生成的）。
 *
 * 键为**点路径**，与 `SimParams` 的嵌套结构对应。
 */
export const PARAM_META: Readonly<Record<string, ParamMeta>> = {
  'gravity.x': {
    group: 'gravity',
    label: '重力 X 分量',
    hint: '横向重力。原版为 0（球桌水平）；非零会让球整体往一侧偏，一般用于试验。',
    min: -5,
    max: 5,
    step: 0.1,
    doc: 'docs/06 §1.1',
  },
  'gravity.y': {
    group: 'gravity',
    label: '重力加速度 Y',
    hint: '刻意取真实值（-9.81）的约 2 倍，让球减速曲线更果断。改回真实值手感会明显变「飘」。',
    min: -30,
    max: -5,
    step: 0.1,
    doc: 'docs/06 §1.1 / docs/01 §3.2',
    intentional: true,
  },
  'gravity.z': {
    group: 'gravity',
    label: '重力 Z 分量',
    hint: '纵向重力。原版为 0；同 X 分量，用于试验。',
    min: -5,
    max: 5,
    step: 0.1,
    doc: 'docs/06 §1.1',
  },
  tPrecision: {
    group: 'solver',
    label: '时间精度 tPrecision',
    hint: 'CCD 的 TOI 阈值（秒）。调大更省性能但高速球可能穿透。',
    min: 1e-5,
    max: 5e-3,
    step: 1e-4,
    doc: 'docs/06 §1.1',
  },
  islandUpdMinDisSq: {
    group: 'solver',
    label: '岛更新最小距离平方',
    hint: '低于此值不更新岛。调大收敛慢，调小抖动多。',
    min: 0.001,
    max: 1,
    step: 0.001,
    doc: 'docs/06 §1.1',
  },
  airAngularDamping: {
    group: 'friction',
    label: '空气角阻尼',
    hint: '每步角速度衰减因子。越小旋转停得越快。',
    min: 0.9,
    max: 1,
    step: 0.001,
    doc: 'docs/06 §1.1',
  },
  frictionS: {
    group: 'friction',
    label: '球体滑动摩擦 frictionS',
    hint: '极低值，追求台球「清脆不粘」的手感。调大球会明显变「黏」。',
    min: 0,
    max: 0.2,
    step: 0.001,
    doc: 'docs/06 §1.1',
    intentional: true,
  },
  frictionP: {
    group: 'friction',
    label: '多面体摩擦 frictionP',
    hint: '库边/台面多面体的摩擦系数。',
    min: 0,
    max: 0.5,
    step: 0.005,
    doc: 'docs/06 §1.1',
  },
  'restitution.ball': {
    group: 'restitution',
    label: '球-球弹性',
    hint: '⚠️ 刻意接近完全弹性（真实值约 0.97）。这是「清脆」感的主要来源。',
    min: 0.8,
    max: 1,
    step: 0.001,
    doc: 'docs/06 §1.2 / docs/01 §3.2',
    intentional: true,
  },
  'restitution.ground': {
    group: 'restitution',
    label: '球-台面弹性',
    hint: '台面回弹。台球几乎不弹跳，所以值较低。',
    min: 0,
    max: 1,
    step: 0.01,
    doc: 'docs/06 §1.2',
  },
  'restitution.sidehard': {
    group: 'restitution',
    label: '球-硬库边弹性',
    hint: '高弹性。这是「撞库后球能跑多远」的决定性参数。',
    min: 0,
    max: 1,
    step: 0.005,
    doc: 'docs/06 §1.2',
  },
  'restitution.sidesoft': {
    group: 'restitution',
    label: '球-软库边弹性',
    hint: '缓冲面（袋口附近）。明显低于硬库边。',
    min: 0,
    max: 1,
    step: 0.005,
    doc: 'docs/06 §1.2',
  },
  'restitution.tunnel': {
    group: 'restitution',
    label: '球-袋道弹性',
    hint: '0 = 球直接通过，不反弹。',
    min: 0,
    max: 1,
    step: 0.001,
    doc: 'docs/06 §1.2',
  },
  'restitution.default': {
    group: 'restitution',
    label: '未匹配面默认弹性',
    hint: '碰撞面特征标记都没命中时用的兜底值。正常情况下不该被触发，可用来排查网格数据问题。',
    min: 0,
    max: 1,
    step: 0.01,
    doc: 'docs/06 §1.2',
  },
  'restitution.pocket': {
    group: 'restitution',
    label: '球-袋口弹性',
    hint: '几乎无弹性，球入袋即落。调大会出现「袋口弹出来」。',
    min: 0,
    max: 0.2,
    step: 0.001,
    doc: 'docs/06 §1.2',
  },
  'ball.radius': {
    group: 'ball',
    label: '球半径（米）',
    hint: '⚠️ 改动会连锁影响球位数据与袋口判定，一般不要动。',
    min: 0.01,
    max: 0.05,
    step: 0.00025,
    doc: 'docs/06 §1.3',
  },
  'ball.mass': {
    group: 'ball',
    label: '球质量（千克）',
    hint: '只影响受力大小，与逆质量相关。单改它一般看不出差别。',
    min: 0.5,
    max: 5,
    step: 0.05,
    doc: 'docs/06 §1.3',
  },
  'solver.maxIter': {
    group: 'solver',
    label: '岛式求解最大迭代',
    hint: '次数越多收敛越准、越慢。调小可能出现接触残留（球轻微重叠）。',
    min: 1,
    max: 16,
    step: 1,
    doc: 'docs/06 §1.4',
  },
  'solver.stepSize': {
    group: 'solver',
    label: '物理固定步长（秒）',
    hint: '默认 0.0167 ≈ 60 FPS。调小更精确但更吃性能；调大会出现穿透。',
    min: 0.004,
    max: 0.033,
    step: 0.0001,
    doc: 'docs/06 §1.4',
  },
  'solver.maxSteps': {
    group: 'solver',
    label: '单帧最大子步数',
    hint: '防止低帧率下物理「追不上」导致卡顿。',
    min: 1,
    max: 40,
    step: 1,
    doc: 'docs/06 §1.4',
  },
  'ccd.maxTravelFraction': {
    group: 'ccd',
    label: 'CCD 单子步位移上限（× 球半径）',
    hint:
      '单个子步内球最多移动多远（相对球半径）。0.5 表示「半步半径」。' +
      '调大 → 子步更少、更快，但高速球可能穿过库边；调小 → 更稳但更慢。',
    min: 0.05,
    max: 1,
    step: 0.05,
    doc: 'docs/06 §7（本复刻的实现参数）',
  },
  'ccd.maxSubsteps': {
    group: 'ccd',
    label: 'CCD 单步最大子步数',
    hint:
      '单帧物理最多把一步切成几份。上限太低会让极端力度下的球穿透库边，' +
      '太高会让单帧物理耗时飙升（表现为掉帧）。',
    min: 1,
    max: 64,
    step: 1,
    doc: 'docs/06 §7（本复刻的实现参数）',
  },
  'shot.spinMaxTangent': {
    group: 'shot',
    label: '塞杆最大偏角正切',
    hint:
      '杆头速度方向相对瞄准线的最大偏离（正切值，0.5 ≈ 26.6°）。' +
      '它是旋转的总开关：调小球会「怎么打都不转」，调大球会「一碰就飞转」。' +
      '⚠️ 本实现里它只影响旋转，不会让母球偏离瞄准线。',
    min: 0,
    max: 1.2,
    step: 0.01,
    doc: 'docs/10 §7.3（本复刻的击球参数化）',
  },
  'predictor.maxSteps': {
    group: 'predictor',
    label: '预测最大步数',
    hint: '70 步 × 0.0167 ≈ 1.17 秒前瞻。影响瞄准辅助线能看到多远。',
    min: 10,
    max: 200,
    step: 1,
    doc: 'docs/06 §1.5',
  },
  'predictor.maxTime': {
    group: 'predictor',
    label: '预测时长上限（秒）',
    hint: '与原版 FPC 调用 predict 时传的 1.6 对应。',
    min: 0.2,
    max: 5,
    step: 0.1,
    doc: 'docs/06 §1.5',
  },
  'sleep.baseSleepBias': {
    group: 'sleep',
    label: '休眠基础偏差',
    hint: '影响球多快被判为「已停止」。调小球会「抖很久」，调大球会「突然定住」。',
    min: 0.01,
    max: 2,
    step: 0.01,
    doc: 'docs/06 §6.2',
  },
};

/** 参数分组的中文标签（页面分组表头用） */
export const GROUP_LABELS: Readonly<Record<ParamGroup, string>> = {
  gravity: '重力与全局',
  restitution: '弹性系数',
  ball: '球',
  friction: '摩擦与阻尼',
  solver: '求解器',
  ccd: 'CCD 防穿透',
  shot: '击球（塞杆）',
  predictor: '轨迹预测器',
  sleep: '休眠',
};

/** 分组渲染顺序 */
export const GROUP_ORDER: readonly ParamGroup[] = [
  'gravity',
  'friction',
  'restitution',
  'ball',
  'shot',
  'solver',
  'ccd',
  'predictor',
  'sleep',
];

// ---------------------------------------------------------------- 运行时状态

let active: SimParams = clone(DEFAULT_PARAMS);

/** 取活参数（物理代码读这个，不要读 constants.ts 的只读视图） */
export function getParams(): Readonly<SimParams> {
  return active;
}

/** 深层深拷贝（参数结构只有两层，手写即可，不引入依赖） */
function clone(p: Readonly<SimParams>): SimParams {
  return {
    gravity: { ...p.gravity },
    tPrecision: p.tPrecision,
    islandUpdMinDisSq: p.islandUpdMinDisSq,
    airAngularDamping: p.airAngularDamping,
    frictionS: p.frictionS,
    frictionP: p.frictionP,
    restitution: { ...p.restitution },
    ball: { ...p.ball },
    solver: { ...p.solver },
    ccd: { ...p.ccd },
    shot: { ...p.shot },
    predictor: { ...p.predictor },
    sleep: { ...p.sleep },
  };
}

function deepFreeze<T>(obj: T): T {
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === 'object') deepFreeze(v);
  }
  return Object.freeze(obj);
}

/** 把 override 的已有字段合并进 target（只覆盖两层的已知字段） */
function mergeInto(target: SimParams, override: Partial<SimParams>): void {
  // SimParams 没有索引签名，按 key 动态访问需要先转到 unknown
  const bag = target as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (!(key in bag)) continue; // 忽略未知字段，便于 JSON 里留注释字段
    const cur = bag[key];
    if (cur && typeof cur === 'object' && typeof value === 'object' && value !== null) {
      Object.assign(cur as Record<string, unknown>, value);
    } else {
      bag[key] = value;
    }
  }
}

/**
 * 用外部对象覆盖参数（部分覆盖即可）。
 *
 * 调用方：服务端启动时读 `params.default.json`；调参页面从内存对象覆盖。
 * ⚠️ 本函数不碰文件系统——`sim-core` 必须保持同构（浏览器/Node 都能跑）。
 */
export function loadParams(override?: Partial<SimParams> | null): Readonly<SimParams> {
  const next = clone(DEFAULT_PARAMS);
  if (override) mergeInto(next, override);
  active = next;
  return active;
}

/** 恢复默认值 */
export function resetParams(): Readonly<SimParams> {
  active = clone(DEFAULT_PARAMS);
  return active;
}

function getIn(obj: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (acc, key) => (acc == null ? undefined : (acc as Record<string, unknown>)[key]),
    obj,
  );
}

/** 按点路径读取参数值，如 `getParam('restitution.ball')` */
export function getParam(path: string): number | undefined {
  const v = getIn(active, path.split('.'));
  return typeof v === 'number' ? v : undefined;
}

/**
 * 按点路径设置参数值。
 *
 * ⚠️ 抛出而不是静默忽略非法路径——调参页面拼错路径时应立刻暴露。
 * 返回是否真的改变了值（用于决定要不要通知订阅者）。
 */
export function setParam(path: string, value: unknown): boolean {
  const keys = path.split('.');
  const last = keys.pop();
  if (last === undefined || last === '') throw new Error(`非法参数路径: ${path}`);

  const parent = getIn(active, keys);
  if (parent == null || typeof parent !== 'object') {
    throw new Error(`参数路径不存在: ${path}`);
  }
  const holder = parent as Record<string, unknown>;
  if (!(last in holder)) throw new Error(`参数路径不存在: ${path}`);

  const prev = holder[last];
  if (typeof prev === 'number' && typeof value === 'number' && prev === value) return false;

  holder[last] = value;
  return true;
}

/** 拍平成 `点路径 → 数值` 的映射（序列化与页面渲染用） */
export function flattenParams(p: Readonly<SimParams> = active): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (node: unknown, prefix: string): void => {
    if (typeof node === 'number') {
      out[prefix] = node;
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        walk(v, prefix ? `${prefix}.${k}` : k);
      }
    }
  };
  walk(p, '');
  return out;
}

/** 从拍平映射还原（导入 JSON 时用；未知路径会被忽略并报告） */
export function applyFlatParams(flat: Record<string, unknown>): {
  applied: number;
  ignored: string[];
} {
  let applied = 0;
  const ignored: string[] = [];
  for (const [path, value] of Object.entries(flat)) {
    try {
      if (setParam(path, value)) applied++;
      else applied++; // 值相同也算成功写入
    } catch {
      ignored.push(path);
    }
  }
  return { applied, ignored };
}

/** 归一化：把数值夹到 meta 声明的范围内（防止手改 JSON 写入离谱的值） */
export function clampToMeta(path: string, value: number): number {
  const meta = PARAM_META[path];
  if (!meta) return value;
  return Math.min(meta.max, Math.max(meta.min, value));
}

/** 参数是否已被改动（与默认值不同） */
export function isDirty(path?: string): boolean {
  const cur = flattenParams();
  const def = flattenParams(DEFAULT_PARAMS);
  if (path) return cur[path] !== def[path];
  return Object.keys(def).some((k) => cur[k] !== def[k]);
}

/** 导出为可序列化对象（JSON.stringify 用） */
export function exportParams(): SimParams {
  return clone(active);
}
