/**
 * 物理常量的**只读视图**。
 *
 * 来源：docs/06 §1（全部数值原文抄录自 reverse/bundles/1.chunk.js）
 *
 * ## ⚠️ 这些不是「活参数」
 *
 * 真正的参数源是 `src/params.ts` 的 `DEFAULT_PARAMS` + 运行时覆盖。
 * 本文件只是把它按 docs/06 §1 的分节**重新分组导出**，用途有两个：
 * 1. 保持与原版文档的一一对应，便于逐项核对
 * 2. 给测试提供稳定的基线引用
 *
 * **物理代码请用 `getParams()`**，不要直接 import 这里的视图——
 * 否则调参页面改了值，物理却还在读硬编码的常量。
 */
import { DEFAULT_PARAMS as P } from '../params.js';

/** 全局常量（docs/06 §1.1） */
export const GLOBAL = {
  gravity: P.gravity,
  tPrecision: P.tPrecision,
  islandUpdMinDisSq: P.islandUpdMinDisSq,
  airAngularDamping: P.airAngularDamping,
  frictionS: P.frictionS,
  frictionP: P.frictionP,
} as const;

/** 弹性系数表（docs/06 §1.2） */
export const RESTITUTION = P.restitution;

/** 球的物理参数（docs/06 §1.3） */
export const BALL = {
  radius: P.ball.radius,
  mass: P.ball.mass,
  /** 逆质量 = 1 / mass */
  inverseMass: 1 / P.ball.mass,
} as const;

/** 求解器常量（docs/06 §1.4） */
export const SOLVER = P.solver;

/** 轨迹预测器常量（docs/06 §1.5） */
export const PREDICTOR = {
  ...P.predictor,
  /** 预测期碰撞掩码（= side | tunnel = 4 | 8），忽略台面 */
  collisionMask: 12,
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

/** 休眠状态（docs/06 §6.1）。刚体的 `vState` 就取这里的值 */
export const V_STATES = {
  ZERO: 0,
  SLOWER: 1,
  FASTER: 2,
  DIR_CHANGE: 3,
} as const;

export type VStateValue = (typeof V_STATES)[keyof typeof V_STATES];

/** 休眠常量（docs/06 §6.2） */
export const SLEEP = P.sleep;
