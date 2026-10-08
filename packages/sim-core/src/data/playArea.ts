/**
 * 台面与库边几何。
 *
 * 来源：docs/07 §1.4、§3.1（原文抄录）
 */

/**
 * 台面（可击球区域）。
 * 这是标准斯诺克桌尺寸（2.54m × 1.27m）的约 1.44 倍——游戏做了缩放。
 */
export const PLAY_AREA = {
  /** 台面中心 */
  position: { x: 0, y: 0.88, z: 0 },
  /** X 方向长度 */
  width: 3.66,
  /** Z 方向宽度 */
  height: 1.859,
} as const;

/** 库边高度 */
export const CUSHION_Y = 0.92;

/**
 * 库边可视化轮廓的 18 个顶点（x, z 坐标对）。
 *
 * ⚠️ 这是**可视化轮廓**，与实际碰撞体不同（docs/07 §3.3）：
 *    实际碰撞体来自 `assets/config/tiger-club-sno-rgb.json` 的 `side` 组
 *    （120 顶点、60 面），比这个轮廓更精确。
 */
export const CUSHION_BOUNDS: readonly number[] = [
  1.713, 0.897, // 0:  东北角
  0.074, 0.897, // 1:  东北内角
  0.028, 1.005, // 2:  北袋口
  -0.028, 1.005, // 3:  北袋口
  -0.074, 0.897, // 4:  西北内角
  -1.713, 0.897, // 5:  西北角
  -1.824, 0.978, // 6:  袋口外角
  -1.876, 0.925, // 7:  袋口外角
  -1.797, 0.808, // 8:  袋口内角
  -1.797, -0.808, // 9:  袋口内角
  -1.876, -0.925, // 10: 袋口外角
  -1.824, -0.978, // 11: 袋口外角
  -1.713, -0.897, // 12: 西南角
  -0.074, -0.897, // 13: 西南内角
  -0.028, -1.005, // 14: 南袋口
  0.028, -1.005, // 15: 南袋口
  0.074, -0.897, // 16: 东南内角
  1.713, -0.897, // 17: 东南角
];

/** 6 个袋口的位置与类型（docs/07 §3.4） */
export const POCKETS = [
  { index: 0, x: 1.713, z: 0.897, type: 'corner' },
  { index: 1, x: -1.713, z: 0.897, type: 'corner' },
  { index: 2, x: 1.713, z: -0.897, type: 'corner' },
  { index: 3, x: -1.713, z: -0.897, type: 'corner' },
  { index: 4, x: 0, z: 1.005, type: 'middle' },
  { index: 5, x: 0, z: -1.005, type: 'middle' },
] as const;

/**
 * 相机配置（docs/05 §4.1–4.2）
 */
export const CAMERA = {
  /** 垂直视场角（弧度），约 50.4° */
  fov: 0.88,
  /** 近裁剪面 */
  minZ: 0.01,
  /** 初始位置 */
  initialPosition: { x: -4.5, y: 1.7, z: 5 },
} as const;

/**
 * 人物控制器（docs/05 §4.4）
 *
 * ⚠️ CS 架构注意（docs/10 §6.1）：相机与人物**纯本地**，永不进入网络协议。
 *    联机时非击球方也能自由绕桌移动，与原版单机体验一致。
 */
export const PERSON_CONTROLLER = {
  /** 站立时眼睛高度 */
  eyeStandHeight: 1.7,
  /** 蹲下时眼睛高度 */
  eyeSquatHeight: 1.0,
  /** 绕桌行走的内轨半径 */
  innerTrackRadius: 0.38,
} as const;

/**
 * 光照探针网格（docs/05 §1.3、docs/08 §5.4）
 * 30 个探针 = 5 × 3 × 2
 */
export const LIGHT_PROBE_GRID = {
  x: [-1.6, -1.04, 0, 1.04, 1.6],
  z: [-0.7, 0, 0.7],
  y: [0.90625, 1.65],
  aabb: {
    position: [0, 0.90625, 0],
    sizeMin: [-2.2, 0, -1.3],
    sizeMax: [2.2, 1.74, 1.3],
    /** 环境光遮蔽三分量 */
    ao: [0.4, 1.1, 0.1],
  },
} as const;

/**
 * 球杆规格（docs/07 §7.5、docs/08 §5.6）
 *
 * ⚠️ 与联机协议相关（docs/10 §7.3）：服务端用这些已知几何 + 母球位置
 *    来重建 8 元素的 `strokeVars`，客户端只传语义参数。
 */
export const STICK_SPECS = {
  stickAlpha: {
    meshName: 'StickAlpha',
    length: 1.45,
    tipRadius: 0.005,
    buttRadius: 0.015,
  },
} as const;

/** 默认球杆名 */
export const DEFAULT_STICK_NAME = 'stickAlpha';

/** D 区（开球区）半径——由 cushionData.bounds 推导，待运行时精确测量 */
export const D_AREA_RADIUS = 0.29;
