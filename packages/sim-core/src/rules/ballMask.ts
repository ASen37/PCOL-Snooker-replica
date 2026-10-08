/**
 * 球号位掩码。
 *
 * 来源：docs/07 §5（原文抄录）
 *
 * 每个球号对应一个位：球号 n 的掩码 = 1 << n。
 * 因此掩码值本身就是「目标球集合」的紧凑表示。
 */
export const BallMask = {
  /** 母球 */
  CUE: 1 << 0, // 1
  /** 红球 */
  RED: 1 << 1, // 2
  YELLOW: 1 << 2, // 4
  GREEN: 1 << 3, // 8
  BROWN: 1 << 4, // 16
  BLUE: 1 << 5, // 32
  PINK: 1 << 6, // 64
  BLACK: 1 << 7, // 128
} as const;

/** 所有彩球的掩码（排除母球和红球）= 0b111111100 = 252 */
export const COLOR_ALL =
  BallMask.YELLOW | BallMask.GREEN | BallMask.BROWN | BallMask.BLUE | BallMask.PINK | BallMask.BLACK;

/** 球号 → 掩码 */
export const BALL_MASK_BY_NUMBER: readonly number[] = [
  BallMask.CUE,
  BallMask.RED,
  BallMask.YELLOW,
  BallMask.GREEN,
  BallMask.BROWN,
  BallMask.BLUE,
  BallMask.PINK,
  BallMask.BLACK,
];

/** 球号 → 分值（0=母球无分值；1 红=1 分；彩球为各自球号分值） */
export const BALL_SCORE_BY_NUMBER: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7];

/** 球号 → 颜色名（HUD 与日志用） */
export const BALL_NAME_BY_NUMBER: readonly string[] = [
  'CUE',
  'RED',
  'YELLOW',
  'GREEN',
  'BROWN',
  'BLUE',
  'PINK',
  'BLACK',
];

/** 检查球号是否属于目标球集合（ballOn 位掩码） */
export function isTargetBall(ballNumber: number, ballOn: number): boolean {
  const mask = BALL_MASK_BY_NUMBER[ballNumber];
  return mask !== undefined && (mask & ballOn) !== 0;
}

/** 检查球号是否为彩球 */
export function isColorBall(ballNumber: number): boolean {
  const mask = BALL_MASK_BY_NUMBER[ballNumber];
  return mask !== undefined && (mask & COLOR_ALL) !== 0;
}

/**
 * 球的颜色值（RGB，0..1 线性空间）。
 *
 * 来源：docs/07 §1.2（原文抄录）
 * 注意：球体贴图缺失时原版用这些颜色值程序化生成球体。
 */
export const BALL_COLOR_BY_NUMBER: readonly (readonly [number, number, number])[] = [
  [1, 1, 1], // 母球：白色
  [0.2, 0, 0.001], // 红
  [0.5, 0.2, 0], // 黄
  [0, 0.058546, 0.015527], // 绿
  [0.1, 0.017188, 0], // 咖啡
  [0.005218, 0.048421, 0.23805], // 蓝
  [0.535055, 0.077231, 0.102762], // 粉
  [0, 0, 0], // 黑
];
