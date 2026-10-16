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

/** 碰撞组（docs/06 §3.3） */
export const COLLISION_GROUP = {
  ground: 2,
  side: 4,
  tunnel: 8,
} as const;

/** 轨迹预测器常量（docs/06 §1.5） */
export const PREDICTOR = {
  ...P.predictor,
  /*
   * 预测期碰撞掩码。
   *
   * 🔴 2026-11 修（主人报「母球行进轨迹当指向袋口时发生形变」的**真根因**）。
   *
   * 原版在 `onImpact` 里写死 `collisionMask = 12`，而它的碰撞判据是
   * **「跳过表」**：`if (a.collisionGroup & b.collisionMask) skip`
   * （`1.pretty.js` @7214 / @7280）⇒ 原版的 12 = 跳过 `side | tunnel`
   * ⇒ **只碰台面**（母球撞完继续在台面上滚）。
   *
   * 我们的判据是**「包含表」**（见 `World.detectContacts`：
   * `if ((group.collisionGroup & ball.collisionMask) === 0) continue`）
   * ⇒ 照抄 12 的意思变成「只碰 `side | tunnel`、**忽略台面**」——
   * **语义正好反了**：母球在预测期撞完就**穿布下坠**，被判定出界，轨迹整条跑偏。
   *
   * 实测（子代理直接调原版线上 `Simulator.predict` 的活靶，同一初始位形）：
   *
   * | | 末位置 `cue.y` | `cueVSq` |
   * |---|---|---|
   * | 原版 | **0.9062**（= 台面 + 半径，还在滚） | 2.075 |
   * | 我们（改前） | **0.8798**（< 0.88 = 穿到布下去了） | 6.28 |
   */
  collisionMask: COLLISION_GROUP.ground,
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
