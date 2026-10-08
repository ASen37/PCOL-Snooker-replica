/**
 * 物理常量表。
 *
 * 来源：docs/06 §1（全部数值原文抄录自 reverse/bundles/1.chunk.js）
 *
 * ⚠️ 调参警告：这些数字是复刻「手感」的第一手资料。
 *    任何改动都会立刻被玩家察觉——请与 docs/08 §5.1 的基线逐项对齐后再改。
 */

/** 全局常量（docs/06 §1.1） */
export const GLOBAL = {
  /**
   * 重力加速度。
   * ⚠️ 刻意取真实值的约 2 倍：让球体在短步长下有更「果断」的减速曲线。
   * babylon 场景文件里写的 -9.81 是 Blender 导出的美术默认值，运行时被覆盖。
   */
  gravity: { x: 0, y: -19, z: 0 },
  /** 时间精度（秒），CCD 的 TOI 阈值 */
  tPrecision: 3e-4,
  /** 岛更新的最小距离平方（低于此值不更新岛） */
  islandUpdMinDisSq: 0.1,
  /** 空气角阻尼（每步角速度衰减因子） */
  airAngularDamping: 0.99,
  /** 球体滑动摩擦系数（极低，追求台球「清脆不粘」） */
  frictionS: 0.01,
  /** 多面体摩擦系数 */
  frictionP: 0.15,
} as const;

/** 弹性系数表（docs/06 §1.2） */
export const RESTITUTION = {
  /** 球-球（接近完全弹性；真实值约 0.97） */
  ball: 0.985,
  /** 球-台面 */
  ground: 0.3,
  /** 球-硬库边 */
  sidehard: 0.92,
  /** 球-软库边（缓冲面） */
  sidesoft: 0.45,
  /** 球-袋道（无弹性，直接通过） */
  tunnel: 0,
  /** 球-袋口（几乎无弹性，球入袋） */
  pocket: 0.002,
  /** 未匹配时的默认值 */
  default: 0.5,
} as const;

/** 球的物理参数（docs/06 §1.3） */
export const BALL = {
  radius: 0.02625,
  mass: 1.5,
  /** 逆质量 = 1 / mass */
  inverseMass: 1 / 1.5,
} as const;

/** 求解器常量（docs/06 §1.4） */
export const SOLVER = {
  /** 岛式求解器的最大迭代次数 */
  maxIter: 4,
  /** 物理固定步长（秒），约 60 FPS */
  stepSize: 0.0167,
  /** 单帧最大物理子步数 */
  maxSteps: 10,
} as const;

/** 轨迹预测器常量（docs/06 §1.5） */
export const PREDICTOR = {
  /** 预测最大步数（70 × 0.0167 ≈ 1.17 秒前瞻） */
  maxSteps: 70,
  /** 预测期碰撞掩码（= side | tunnel = 4 | 8），忽略台面 */
  collisionMask: 12,
  /** 预测期时长上限（秒），取自 FPC 的 predict 调用 */
  maxTime: 1.6,
} as const;

/** 碰撞组（docs/06 §3.3） */
export const COLLISION_GROUP = {
  ground: 2,
  side: 4,
  tunnel: 8,
} as const;

/** 球的默认碰撞掩码 = 全部组（2 | 4 | 8 = 14） */
export const BALL_COLLISION_MASK_ALL =
  COLLISION_GROUP.ground | COLLISION_GROUP.side | COLLISION_GROUP.tunnel;

/** 休眠状态（docs/06 §6.1） */
export const V_STATES = {
  ZERO: 0,
  SLOWER: 1,
  FASTER: 2,
  DIR_CHANGE: 3,
} as const;

/** 休眠常量（docs/06 §6.2） */
export const SLEEP = {
  baseSleepBias: 0.3,
} as const;
