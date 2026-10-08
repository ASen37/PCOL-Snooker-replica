/**
 * 第一人称控制器（FPC）。
 *
 * 来源：docs/04 §3.5（`Xe` FPC、`Ke` 水平 look、`Ze` 竖直 look、`ni` 身体状态）、
 *       docs/05 §4.3–4.4（相机模式与人物控制器）
 *
 * ## ⚠️ CS 架构的核心决议（docs/10 §6）
 *
 * **相机是纯本地对象，永不进入网络协议。**
 *
 * 原版 FPC 是 `STATE_STAND ↔ STATE_AIM` 两态，其中 AIM 隐含「我能出杆」。
 * 联机版必须拆成**两个正交维度**：
 *
 * ```
 * 维度 A（本地，永远可动）：  STAND  ↔  AIM        ← 随时可切
 * 维度 B（权威，服务端下发）： MY_TURN / OPPONENT_TURN
 * ```
 *
 * **出杆可提交的充要条件**：`维度A == AIM && 维度B == MY_TURN`
 *
 * 其余所有时间，玩家可以绕桌走、蹲下、贴台面看球——**体验与单机一致**，
 * 只是「出杆键」有时不响应。这正是需求 R5 的实现方式。
 *
 * 额外收益：
 * 1. **不需要任何回滚/影子状态**——对手击球期间客户端只是在播放关键帧动画
 * 2. **不需要角色模型**（R6 已确认）——原版本来就只有「眼睛即相机」
 */

/** 维度 A：本地交互状态（对应原版 `Ni` 状态机的两态） */
export const FpcState = {
  /** 站立：可绕桌行走、旋转视角 */
  STAND: 0,
  /** 瞄准：锁定瞄准线，可调力度、出杆 */
  AIM: 1,
} as const;

export type FpcStateValue = (typeof FpcState)[keyof typeof FpcState];

/**
 * 维度 C（**新增**）：决策等待态。
 *
 * ⚠️ 来源：docs/10 §7.1 的架构影响分析。
 *
 * A1（犯规后对手选择权）与 A4（声明目标色）会引入**额外的决策停顿**。
 * 原版是「一人一杆、犯规即换边」的单向流程，加上这两条后，
 * 回合之间会出现等待决策的间隙。它同样必须是**服务端权威**的。
 *
 * 本期不实现这两个改进项，但状态机先预留位，避免 M3 时重构。
 */
export const DecisionState = {
  /** 无需决策 */
  NONE: 0,
  /** 本地需要做决策（如选择目标色） */
  LOCAL_PENDING: 1,
  /** 等待对手做决策 */
  REMOTE_PENDING: 2,
} as const;

export type DecisionStateValue = (typeof DecisionState)[keyof typeof DecisionState];

/**
 * 相机与人物控制器。
 *
 * ⚠️ TODO(M4a)：实现。
 *
 * 参考原版行为（docs/05 §4.4）：
 * - 绕桌行走：以球桌中心为原点，沿椭圆轨迹移动（`innerTrackRadius = 0.38`）
 * - 蹲下瞄准：视角从 `eyeStandHeight = 1.7` 降至 `eyeSquatHeight = 1.0`
 * - 侧向微调、前进/后退、视角旋转
 *
 * 操作按键（docs/07 §9）：W/S/A/D 移动、Q/E 旋转、C 蹲下/站起、R 重置、Space 出杆。
 */
export class FirstPersonController {
  /** 维度 A：本地交互状态 */
  private state: FpcStateValue = FpcState.STAND;
  /** 维度 C：决策等待态 */
  private decision: DecisionStateValue = DecisionState.NONE;

  /** 眼睛高度（站立 1.7 / 蹲下 1.0），由 Tween 平滑过渡 */
  eyeHeight = 1.7;

  get localState(): FpcStateValue {
    return this.state;
  }

  get decisionState(): DecisionStateValue {
    return this.decision;
  }

  /**
   * 是否可以提交出杆。
   *
   * 充要条件：维度 A 为 AIM **且** 轮到本人。
   *
   * @param isMyTurn 维度 B，由服务端权威状态决定
   */
  canSubmitShot(isMyTurn: boolean): boolean {
    return this.state === FpcState.AIM && isMyTurn;
  }

  /** 切换瞄准/站立（本地操作，与服务端无关） */
  toggleAim(): void {
    this.state = this.state === FpcState.AIM ? FpcState.STAND : FpcState.AIM;
  }

  /**
   * 设置决策等待态（由服务端消息驱动，如 AWAIT_CHOICE / AWAIT_NOMINATION）。
   *
   * ⚠️ 注意：决策等待期间**维度 A 依然可操作**——玩家仍能绕桌走动。
   */
  setDecisionState(s: DecisionStateValue): void {
    this.decision = s;
  }
}
