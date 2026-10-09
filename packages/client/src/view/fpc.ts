/**
 * 第一人称控制器（FPC，M4a 实装）。
 *
 * 来源：docs/04 §3.5（`Xe` FPC、`Ke` 水平 look、`Ze` 竖直 look、`ni` 身体状态）、
 *       docs/05 §4.3–4.4（相机模式与人物控制器）、docs/10 §6（相机与回合解耦）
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
 * 其余所有时间，玩家可以绕桌走、蹲下、贴台面看球。
 *
 * ## 2026-10 从 `1.chunk.js` 逆向出的原版行为（本文件逐项对齐）
 *
 * ### 1. 人物控制器常量（`1.chunk.js` @361，逐字抄录）
 *
 * ```js
 * const _ = { camera: { fov: .88, minZ: .01 },
 *             personController: { eyeStandHeight: 1.7, eyeSquatHeight: 1,
 *                                 innerTrackRadius: .38 } };
 * ```
 * 另有场景配置 `trackInfo: { radius: 2.05, scaleX: 1.55 }`（@6721）。
 *
 * ### 2. 🔴 原版**没有自由 WASD 行走**
 *
 * 这是最容易想当然的一点。主控制组的键表（`1.chunk.js` @126066 附近）是：
 *
 * ```js
 * "68|39": { down: () => { this._fpc.orbit(void 0, 1) }, up: () => { this._fpc.orbit(void 0, 0) } },  // D | →
 * "65|37": { down: () => { this._fpc.orbit(1, void 0) }, up: () => { this._fpc.orbit(0, void 0) } },  // A | ←
 * "87|38": { down: () => { const t = this._fpc; t.active && t.gotoState1() } },                      // W | ↑ = 进 AIM
 * "40|83": { down: () => { this._fpc.gotoState0() } },                                               // ↓ | S = 回 STAND
 * ```
 *
 * 也就是说：**「绕桌行走」是沿着一条固定椭圆轨道的一维移动（A/D 或 ←/→）**，
 * `W/↑` 与 `S/↓` 是「蹲下瞄准 / 站起来」，不是前后走。
 * 行走轨道由 `orbit()` 驱动角速度，参数在 `ni.orbit()`：
 *
 * ```js
 * orbit(t, e) { let i = this._orbitDirs;
 *   void 0 !== t && (i[0] = t ? 1 : 0), void 0 !== e && (i[1] = e ? 1 : 0),
 *   this._orbitSpd.to(.0018 * (i[1] - i[0])); return this }
 * ```
 * 惯性 `_inertia = .82`，位置为
 * `x = center.x + cos(angle)*radius*scaleX`、`z = center.y + sin(angle)*radius`
 * ——即**椭圆轨道**。STAND 用 track0（绕**球桌中心**，radius 2.05 / scaleX 1.55），
 * AIM 用 track1（绕**母球**，radius = innerTrackRadius = 0.38 / scaleX 1）。
 *
 * ### 3. 眼高与姿态
 *
 * `ri`（verticalCtl）：
 * ```js
 * reset(t, e) { this._eyeStandHeight = t; this._squatDeltaH = e - t; ... }   // (1.7, 1)
 * update(t, e, i) { ...; e = (1 - e) * n.renderedRatio; i.y = this._eyeStandHeight + e * this._squatDeltaH }
 * ```
 * 即 `eyeY = 1.7 + (1 - stateRatio) * squatRatio * (1.0 - 1.7)`：
 * **站立态 + 按住蹲下键 → 1.0 m；瞄准态恒为 1.7 m 的「身体高度」**——
 * 但瞄准态的**眼睛**由 `Ui`（headCtl，@112070）单独算出：
 *
 * ```js
 * this._locOrigX = 0, this._locOrigY = .12, this._locOrigZ = 0;
 * reset(t) { this._locOrigX = -t; ... }        // t = innerTrackRadius = 0.38
 * _updateLocs(t) { let e = t / wi; ... }        // wi = -.9 → angleV ≥ 0 时 e 恒为 0
 * ```
 * 而相机最终位置（@157348）是
 * ```js
 * s.Vector3.LerpToRef(n /* bodyPosition *\/, a.position /* headCtl *\/, i /* stateRatio *\/, this._camera.position)
 * this._camera.lockedTarget.copyFromFloats(r.x + a.lookAtOffset.x*i, r.y + a.lookAtOffset.y*i, r.z + a.lookAtOffset.z*i)
 * ```
 * 所以**瞄准态的眼睛 = 母球球心 + R(angleH, angleV) · (−0.38, +0.12, 0)**，
 * 亦即「站在母球后方 0.38 m、比球心高 0.12 m，看着母球」——
 * 眼高约 `0.88 + 0.02625 + 0.12 = 1.026 m`，正是原版「贴台面瞄准」的视角。
 *
 * ### 4. 瞄准方向由「站位」决定，不由鼠标决定（同样容易想当然）
 *
 * `Ci._updateKissProps()` 里 `_angleH = atan2(-a, r) + π`，其中
 * `r = ctlPoint.x - targetPoint.x`、`a = ctlPoint.z - targetPoint.z`，
 * `ctlPoint` = `setCtlPoint(bodyPosition.x, bodyPosition.z)`（**人的站位**），
 * `targetPoint` = 母球。也就是**球杆永远沿着「人 → 母球」这条线**：
 * 玩家靠**绕母球转（A/D）**来选瞄准方向，鼠标只负责「转头」（`moveSideLookAt`），
 * **不改杆的方向**。本文件如实保留这一设计。
 *
 * ### 5. 力度 / 杆法 / 仰角（原版数值，逐字）
 *
 * | 项 | 原版行为 | 出处 |
 * |---|---|---|
 * | 初始力度 | `activate()` 里 `this.strokePower = .5` | @117448 |
 * | 力度范围 | setter 里 `t>1?1:t<0?0:t`，即 **0..1** | @1160x |
 * | 滚轮调力度 | `i.strokePower += 5e-4 * t`（`t` = 归一化后的 deltaY） | @1268x |
 * | 滚轮归一化 | `deltaY * (1 + 39 * deltaMode)` | @776xx |
 * | Alt+滚轮调仰角 | `i.moveStickAngleV(2e-4 * -t)` | @1268x |
 * | 仰角范围 | `_angleVRange = { min: 0, max: .25 * Math.PI }` | @101968 |
 * | Alt+拖动加塞 | `i.moveStickTip(-t, -e)` | @1268x |
 * | 加塞灵敏度 | `moveLocTip(8e-5 * t, 8e-5 * e)` | @110152 |
 * | 加塞死区 | `|t/e| > 1.5 → e = 0；< 1/1.5 → t = 0`（十字形，一次只能一个方向） | @110152 |
 * | 塞杆极限 | `maxTipOffset = min(.6 * ballRadius, .99 * (ballRadius - midRadius))` → **0.6 R** | @103746 |
 * | `C` 清塞 | `clearStickTip(state === STATE_AIM)` | @1268x |
 *
 * ### 6. 本文件**有意偏离**原版的地方（都在注释里标了）
 *
 * | 项 | 原版 | 本实现 | 理由 |
 * |---|---|---|---|
 * | `W/↑` 进瞄准的开关门控 | `ss: READY`（只有轮到你时才能蹲下） | **永远可切** | docs/10 §6.2 主人已拍板「维度 A 永远可动」；「能不能出杆」改由 `canSubmitShot()` 单独把关 |
 * | 帧率 | `Ke`/惯性/角速度都是**每帧**语义 | 按 `dt * 60` 归一 | 原版 60fps 硬假设；归一后高刷屏手感一致 |
 * | 仰角 → `aimPitch` | 原版把 `angleV` 灌进球杆变换，由 `TipContact` 求解出球方向 | **1:1 映射为 `ShotParams.aimPitch`** | 原版那条完整链路（球杆变换 → 尖头弹簧 → 冲量）在本工程由 `sim-core/shot.ts` 的「偏角击打」模型承担（见该文件的方法 A/B 对照）。**这是标定点，不是逐字复刻点** |
 * | 两条轨道共用一个角度 | 原版每条轨道各有 `angle`，切轨时投影（`ei`/`ti`） | 进瞄准时把 `aimYaw` 初始化为「当前站位 → 母球」的方向，出瞄准时反过来 | 观感等价（都是平滑过渡），实现少一半状态 |
 */

import type { ShotParams } from '@pcol/sim-core';

/** 维度 A：本地交互状态（对应原版 `Ni` 状态机的两态） */
export const FpcState = {
  /** 站立：可绕桌行走、旋转视角 */
  STAND: 0,
  /** 瞄准：贴台面瞄准，可调力度、杆法、仰角并出杆 */
  AIM: 1,
} as const;

export type FpcStateValue = (typeof FpcState)[keyof typeof FpcState];

/**
 * 维度 C（**新增**）：决策等待态。
 *
 * ⚠️ 来源：docs/10 §7.1 的架构影响分析。
 * A1（犯规后对手选择权）与 A4（声明目标色）会引入额外的决策停顿。
 * 本期不实现这两个改进项，但状态机先留位。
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
 * 人物控制器常量。
 *
 * 🔴 逐字来自 `1.chunk.js` @361 的 `personController` 与 @6721 的 `trackInfo`。
 * `eyeSquatHeight` 在原版里写作 `1`（不是 `1.0`，数值相同）。
 */
export const PERSON_CONTROLLER = {
  /** 站立时眼睛高度（米） */
  eyeStandHeight: 1.7,
  /** 蹲下时眼睛高度（米） */
  eyeSquatHeight: 1,
  /** 绕母球行走的内轨半径（瞄准态） */
  innerTrackRadius: 0.38,
  /** 绕桌行走的椭圆轨道半径（站立态，`trackInfo.radius`） */
  trackRadius: 2.05,
  /** 椭圆轨道的 X 方向拉伸（`trackInfo.scaleX`） */
  trackScaleX: 1.55,
} as const;

/** 相机与姿态的其余可调量（全部有 bundle 出处，见文件头表格） */
export const FPC_TUNING = {
  /** 轨道角速度目标值（弧度/帧 @60fps）：`_orbitSpd.to(.0018 * (b - a))` */
  orbitSpeed: 0.0018,
  /** 轨道速度的跟随步长（原版 `Ke(15, .001)` 的 `step = 15` 帧） */
  orbitSpeedStep: 15,
  /** 角速度惯性（每帧乘 0.82，原版 `_inertia = .82`） */
  orbitInertia: 0.82,
  /** 角速度归零阈值（原版 `Math.abs(this._angularSpd) < 1e-4`） */
  orbitStopEps: 1e-4,
  /** STAND ↔ AIM 过渡时长（秒）：`resetBase(Power1.easeInOut, 1.2)` */
  stateTweenSeconds: 1.2,
  /** 蹲下/站起过渡时长（秒）：`resetBase(Power1.easeInOut, .6)` */
  squatTweenSeconds: 0.6,
  /** 仰角上限（弧度）：`_angleVRange.max = .25 * Math.PI` */
  elevationMax: 0.25 * Math.PI,
  /** 瞄准态眼睛相对母球球心的局部偏移（原版 headCtl `(-innerTrackRadius, .12, 0)`） */
  aimEyeBack: -0.38,
  aimEyeUp: 0.12,
  /** 转头灵敏度：调用方 `moveLookAt(.0025 * dx, .0025 * dy)` */
  lookSensitivity: 0.0025,
  /** 瞄准态侧向转头限幅：`_locLookAtOffset[0].clamp(.7 * -Math.PI, .7 * Math.PI)` */
  sideLookClamp: 0.7 * Math.PI,
  /** 瞄准态「眼睛到注视点」的距离范围：`clamp(.3 * innerTrackRadius, 1)` / 默认 0.38 */
  lookDistMin: 0.3 * 0.38,
  lookDistMax: 1,
  /** 侧向转头对 lookAt 偏移的增益（`moveSideLookAt` 里乘 0.5） */
  sideLookGain: 0.5,
  /** 加塞灵敏度：`moveLocTip(8e-5 * t, 8e-5 * e)` */
  spinSensitivity: 8e-5,
  /** 加塞死区比例：`|t / e| > 1.5` */
  spinAxisRatio: 1.5,
  /** 塞杆极限 = `min(.6R, .99(R - midRadius))`，球杆规格下取前者 */
  spinMaxOffsetFactor: 0.6,
  /** 滚轮调力度的步长：`strokePower += 5e-4 * deltaY` */
  powerWheelStep: 5e-4,
  /** Alt+滚轮调仰角的步长：`moveStickAngleV(2e-4 * -deltaY)` */
  elevationWheelStep: 2e-4,
  /** 初始力度：`activate()` 里的 `strokePower = .5` */
  defaultPower: 0.5,
  /**
   * 自由看视角的俯仰限幅（弧度）。
   *
   * ⚠️ **本工程新增**：原版把注视点绑在球桌上（`ai` lookAtCtl 有半径/尺寸约束），
   * 所以不会翻过头；本实现的眼睛是可自由转的，必须自己限幅，
   * 否则抬头超过 90° 会让相机的 up 向量翻转（画面倒过来）。
   */
  lookPitchLimit: (85 * Math.PI) / 180,
} as const;

/** 三维点（**故意不用 Babylon 的 `Vector3`**：本模块要保持零渲染依赖，见文件头 §6） */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** 相机位姿：眼睛位置 + 注视点 */
export interface FpcPose {
  readonly eye: Point3;
  readonly lookAt: Point3;
}

/** 每帧读到的母球状态（`null` = 母球不在台面上） */
export interface CueBallState extends Point3 {
  /** 球半径（米） */
  readonly radius: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 缓入缓出（原版 `Power1.easeInOut`；`t` 已在 0..1 内） */
function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** 线性插值 */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 第一人称控制器。
 *
 * ⚠️ **纯逻辑，不 import 任何 Babylon 符号**：
 * 它只算出 `pose`（眼睛 + 注视点）与 `shotParams()`，
 * 由 `gview.ts` 把结果写进真正的 `TargetCamera`。
 * 这样这个类可以在 Node 里被单元测试完整覆盖（见 `test/fpc.test.ts`）。
 */
export class FirstPersonController {
  /** 维度 A：本地交互状态 */
  private state: FpcStateValue = FpcState.STAND;
  /** 维度 C：决策等待态 */
  private decision: DecisionStateValue = DecisionState.NONE;

  /** 站立态轨道角（弧度） */
  private trackAngle = 0;
  /** 轨道角速度（弧度/帧 @60fps，对应原版 `_angularSpd`） */
  private angularSpeed = 0;
  /** 平滑后的轨道角速度目标（对应原版 `_orbitSpd`），仍是「每帧」单位 */
  private orbitSpeed = 0;
  /** A / ← 方向键是否按下（原版 `_orbitDirs[0]`） */
  private orbitLeft = false;
  /** D / → 方向键是否按下（原版 `_orbitDirs[1]`） */
  private orbitRight = false;

  /** STAND → AIM 的过渡比例（0 = 完全站立，1 = 完全瞄准），对应原版 `stateRatio` */
  private stateRatio = 0;
  /** 蹲下比例（0 = 站着，1 = 完全蹲下），对应原版 `standUpDownTween.renderedRatio` */
  private squatRatio = 0;
  /** 蹲下键是否按住 */
  private squatHeld = false;

  /**
   * 水平瞄准角（弧度）。
   *
   * 语义与 `sim-core` 的 `ShotParams.aimYaw` 一致：`0 = +X`，`π/2 = +Z`。
   * 瞄准态下它**就是**「人 → 母球」的方向（见文件头 §4）。
   */
  private aimYaw = 0;
  /** 杆身仰角（弧度），范围 `0 .. 0.25π`（原版 `_angleVRange`） */
  private elevation = 0;
  /** 力度 0..1 */
  private power: number = FPC_TUNING.defaultPower;
  /** 塞杆的局部偏移（对应原版 `_locTipPoint`）；`.z` 是横向，`.y` 是纵向 */
  private readonly spinTip = { side: 0, vertical: 0 };

  /** 站立态：自由看的水平角 / 俯仰角（弧度） */
  private lookYaw = Math.PI * 1.25;
  private lookPitch = -0.35;
  /** 瞄准态：侧向转头角（弧度，原版 `_locLookAtOffset[0]`） */
  private sideLook = 0;
  /** 瞄准态：眼睛到注视点的距离（原版 `_locLookAtOffset[1]`） */
  private lookDist: number = 0.38;

  /** 上一帧算出的位姿（外部只读） */
  private readonly poseOut: { eye: Point3; lookAt: Point3 } = {
    eye: { x: 0, y: 0, z: 0 },
    lookAt: { x: 0, y: 0, z: 0 },
  };

  /** 台面中心（绕桌轨道与默认注视点都基于它） */
  private readonly tableCenter: Point3 = { x: 0, y: 0.88, z: 0 };

  constructor(tableCenter: Point3 = { x: 0, y: 0.88, z: 0 }) {
    this.tableCenter = { ...tableCenter };
  }

  // ------------------------------------------------------------ 维度查询

  get localState(): FpcStateValue {
    return this.state;
  }

  get decisionState(): DecisionStateValue {
    return this.decision;
  }

  /** 是否处于瞄准态 */
  get isAiming(): boolean {
    return this.state === FpcState.AIM;
  }

  /** STAND → AIM 的过渡比例（0..1），供 HUD 显示「正在蹲下…」 */
  get aimTransition(): number {
    return this.stateRatio;
  }

  /** 是否正按住蹲下键 */
  get isSquatting(): boolean {
    return this.squatHeld;
  }

  /** 当前眼高（米） */
  get eyeHeight(): number {
    return this.poseOut.eye.y;
  }

  get currentPower(): number {
    return this.power;
  }

  get currentElevation(): number {
    return this.elevation;
  }

  /** 左右塞 −1..1（正 = 右塞，与 `ShotParams.sideSpin` 同向） */
  get sideSpin(): number {
    return this.normalizedSpin().side;
  }

  /** 高杆/低杆 −1..1（正 = 高杆/跟进，与 `ShotParams.verticalSpin` 同向） */
  get verticalSpin(): number {
    return this.normalizedSpin().vertical;
  }

  get currentAimYaw(): number {
    return this.aimYaw;
  }

  /**
   * 是否可以提交出杆。
   *
   * 充要条件：维度 A 为 AIM **且** 轮到本人（docs/10 §6.2）。
   *
   * @param isMyTurn 维度 B，由服务端权威状态决定（M4a 的单机形态里由本地 FrameState 提供）
   */
  canSubmitShot(isMyTurn: boolean): boolean {
    return this.state === FpcState.AIM && isMyTurn && this.decision === DecisionState.NONE;
  }

  /**
   * 设置决策等待态（由服务端消息驱动，如 `AWAIT_CHOICE` / `AWAIT_NOMINATION`）。
   *
   * ⚠️ 决策等待期间**维度 A 依然可操作**——玩家仍能绕桌走动。
   */
  setDecisionState(s: DecisionStateValue): void {
    this.decision = s;
  }

  /**
   * 直接设定本地状态（`gotoState0` / `gotoState1` 的等价物）。
   *
   * @param s        目标状态
   * @param immediate 是否跳过过渡（原版 `gotoState0(true)` / `gotoState1(true)`）
   * @param cueBall  母球状态；给了就在切态时做**角度对齐**，避免镜头瞬移
   *                 （对应原版切轨时的 `ei` / `ti` 投影，@92500）
   */
  setLocalState(s: FpcStateValue, immediate = false, cueBall: CueBallState | null = null): void {
    const changed = this.state !== s;
    if (changed && cueBall) {
      if (s === FpcState.AIM) this.alignAimWithStance(cueBall);
      else this.alignStanceWithAim(cueBall);
    }
    if (changed && s === FpcState.STAND) this.alignLookWithAim();
    this.state = s;
    if (immediate) this.stateRatio = s === FpcState.AIM ? 1 : 0;
  }

  /** 切换瞄准/站立（本地操作，与服务端无关） */
  toggleAim(cueBall: CueBallState | null = null): void {
    this.setLocalState(this.state === FpcState.AIM ? FpcState.STAND : FpcState.AIM, false, cueBall);
  }

  // ------------------------------------------------------------ 输入：绕桌行走

  /**
   * 绕桌行走（原版 `orbit(t, e)` 的逐字对应）。
   *
   * @param left  A / ← 是否按下（原版第一个实参）
   * @param right D / → 是否按下（原版第二个实参）
   */
  orbit(left: boolean, right: boolean): void {
    this.orbitLeft = left;
    this.orbitRight = right;
  }

  // ------------------------------------------------------------ 输入：蹲下

  /** 蹲下（按住；原版 `X` 的 keydown） */
  squatDown(): void {
    this.squatHeld = true;
  }

  /** 站起（松开；原版 `X` 的 keyup） */
  standUp(): void {
    this.squatHeld = false;
  }

  // ------------------------------------------------------------ 输入：转头 / 加塞

  /**
   * 鼠标拖动转头（原版 drag 的**无 Alt** 分支：`moveLookAt(.0025*t, .0025*e)`）。
   *
   * - STAND：改自由看的水平角/俯仰角；
   * - AIM：改**侧向转头**（`_headCtl.moveSideLookAt`），**不改杆的方向**（见文件头 §4）。
   *
   * @param dx 鼠标横向位移（像素，向右为正）
   * @param dy 鼠标纵向位移（像素，向下为正）
   */
  moveLook(dx: number, dy: number): void {
    const sx = FPC_TUNING.lookSensitivity * dx;
    const sy = FPC_TUNING.lookSensitivity * dy;

    if (this.state === FpcState.AIM) {
      this.sideLook = clamp(
        this.sideLook + sx * FPC_TUNING.sideLookGain,
        -FPC_TUNING.sideLookClamp,
        FPC_TUNING.sideLookClamp,
      );
      this.lookDist = clamp(
        this.lookDist + sy * FPC_TUNING.sideLookGain,
        FPC_TUNING.lookDistMin,
        FPC_TUNING.lookDistMax,
      );
      return;
    }

    this.lookYaw -= sx;
    this.lookPitch = clamp(this.lookPitch - sy, -FPC_TUNING.lookPitchLimit, FPC_TUNING.lookPitchLimit);
  }

  /**
   * 加塞（原版 drag 的 **Alt** 分支：`moveStickTip(-t, -e)`）。
   *
   * 逐字复刻原版 `Ci.moveLocTip` 的**十字死区**：
   * ```js
   * moveLocTip(t, e) { let i = Math.abs(t / e);
   *   i > 1.5 ? e = 0 : i < 1 / 1.5 && (t = 0);
   *   this._state1.moveLocTip(8e-5 * t, 8e-5 * e) }
   * ```
   * 调用方传的是 `(-dx, -dy)`，所以**鼠标往上拖 = 高杆**、**往右拖 = 右塞**。
   *
   * @param dx 鼠标横向位移（像素，向右为正）
   * @param dy 鼠标纵向位移（像素，向下为正）
   */
  moveSpin(dx: number, dy: number): void {
    // 原版 `moveStickTip(-t, -e)`：先取反
    let side = -dx;
    let vertical = -dy;

    // 十字死区：一次只认一个方向（原版 moveLocTip 的第一段）
    const ratio = Math.abs(vertical) < 1e-9 ? Number.POSITIVE_INFINITY : Math.abs(side / vertical);
    if (ratio > FPC_TUNING.spinAxisRatio) vertical = 0;
    else if (ratio < 1 / FPC_TUNING.spinAxisRatio) side = 0;

    const k = FPC_TUNING.spinSensitivity;
    this.spinTip.side += k * side;
    this.spinTip.vertical += k * vertical;
    // 原版在 `_updateKissProps` 里对超出 `maxTipOffset` 的偏移做等比缩回圆内
    this.clampSpin();
  }

  /** 清塞（原版 `C`：`clearStickTip(state === STATE_AIM)`） */
  clearSpin(): void {
    this.spinTip.side = 0;
    this.spinTip.vertical = 0;
  }

  /**
   * 复位视角（原版 `R`）。
   *
   * `resetLookAt()`：STAND → `_lookAtCtl.resetLookAt()`；AIM → `_headCtl.resetSideLookAt()`。
   */
  resetLook(): void {
    if (this.state === FpcState.AIM) {
      this.sideLook = 0;
      this.lookDist = PERSON_CONTROLLER.innerTrackRadius;
      return;
    }
    // 站立态复位到「看着球桌中心」
    const dx = this.tableCenter.x - this.poseOut.eye.x;
    const dz = this.tableCenter.z - this.poseOut.eye.z;
    const dy = this.tableCenter.y - this.poseOut.eye.y;
    const flat = Math.sqrt(dx * dx + dz * dz) || 1;
    this.lookYaw = Math.atan2(dz, dx);
    this.lookPitch = Math.atan2(dy, flat);
  }

  // ------------------------------------------------------------ 输入：力度 / 仰角

  /**
   * 滚轮调力度（原版 `i.strokePower += 5e-4 * t`）。
   *
   * @param normalizedDelta 已按 `deltaY * (1 + 39 * deltaMode)` 归一化的滚轮量
   */
  addPower(normalizedDelta: number): void {
    this.power = clamp(this.power + FPC_TUNING.powerWheelStep * normalizedDelta, 0, 1);
  }

  /** 直接设力度（0..1） */
  setPower(p: number): void {
    this.power = clamp(p, 0, 1);
  }

  /**
   * Alt+滚轮调仰角（原版 `i.moveStickAngleV(2e-4 * -t)`）。
   *
   * @param normalizedDelta 已归一化的滚轮量
   */
  addElevation(normalizedDelta: number): void {
    this.elevation = clamp(
      this.elevation - FPC_TUNING.elevationWheelStep * normalizedDelta,
      0,
      FPC_TUNING.elevationMax,
    );
  }

  /** 直接设仰角（弧度，自动限幅到 `0..0.25π`） */
  setElevation(rad: number): void {
    this.elevation = clamp(rad, 0, FPC_TUNING.elevationMax);
  }

  /**
   * 直接设置塞杆（归一化 −1..1，与 `ShotParams` 同向：`side` 正 = 右塞、`vertical` 正 = 高杆）。
   *
   * 符号换算见 `normalizedSpin()` 的推导（`side` 与局部 `+Z` 反号）。
   * 供自动测试与自检探针使用——真人玩家走 `moveSpin()`（鼠标拖动）。
   */
  setSpinNormalized(side: number, vertical: number): void {
    const max = this.maxTipOffset();
    this.spinTip.side = -clamp(side, -1, 1) * max;
    this.spinTip.vertical = clamp(vertical, -1, 1) * max;
    this.clampSpin();
  }

  /** 直接设置水平瞄准角（弧度）。`0 = +X`、`π/2 = +Z`（与 `ShotParams.aimYaw` 同向） */
  setAimYaw(rad: number): void {
    this.aimYaw = rad;
  }

  // ------------------------------------------------------------ 每帧推进

  /**
   * 推进一帧。
   *
   * @param dt      帧间隔（秒）
   * @param cueBall 母球当前状态（`null` = 不在台面上，此时瞄准态退化为「看着桌面中心」）
   */
  update(dt: number, cueBall: CueBallState | null): void {
    const frames = clamp(dt * 60, 0, 8); // 归一化到 60fps 的「帧数」，并防大跳

    this.updateStateTween(frames);
    this.updateSquatTween(frames);
    this.updateOrbit(frames);
    this.updatePose(cueBall);
  }

  /** STAND ↔ AIM 过渡（原版 `_stateTransitionTween`，1.2 s easeInOut） */
  private updateStateTween(frames: number): void {
    const target = this.state === FpcState.AIM ? 1 : 0;
    if (this.stateRatio === target) return;
    const step = frames / (FPC_TUNING.stateTweenSeconds * 60);
    if (target > this.stateRatio) this.stateRatio = Math.min(target, this.stateRatio + step);
    else this.stateRatio = Math.max(target, this.stateRatio - step);
  }

  /** 蹲下/站起过渡（原版 `_standUpDownTween`，0.6 s easeInOut） */
  private updateSquatTween(frames: number): void {
    const target = this.squatHeld ? 1 : 0;
    if (this.squatRatio === target) return;
    const step = frames / (FPC_TUNING.squatTweenSeconds * 60);
    if (target > this.squatRatio) this.squatRatio = Math.min(target, this.squatRatio + step);
    else this.squatRatio = Math.max(target, this.squatRatio - step);
  }

  /**
   * 轨道推进（原版 `ni.update()` 的逐段对应）。
   *
   * ```js
   * this._angularSpd += r.crt;                                  // r = _orbitSpd（平滑目标）
   * if (0 !== this._angularSpd) {
   *   let t = 1 - Math.abs(Math.sin(n.angle)), i = .2 * e.renderedRatio + .8;
   *   Math.abs(this._angularSpd *= this._inertia) < 1e-4 ? this._angularSpd = 0 : 0;
   *   n.angle += (1 + n.scaleX * t - t) * this._angularSpd * i;
   * }
   * ```
   */
  private updateOrbit(frames: number): void {
    const dir = (this.orbitRight ? 1 : 0) - (this.orbitLeft ? 1 : 0);
    const targetSpeed = FPC_TUNING.orbitSpeed * dir;
    // `Ke(step = 15)`：每帧把误差的 1/15 补上（改用 frames 归一）
    const k = clamp(frames / FPC_TUNING.orbitSpeedStep, 0, 1);
    this.orbitSpeed += (targetSpeed - this.orbitSpeed) * k;

    this.angularSpeed += this.orbitSpeed * frames;
    if (this.angularSpeed !== 0) {
      this.angularSpeed *= Math.pow(FPC_TUNING.orbitInertia, frames);
      if (Math.abs(this.angularSpeed) < FPC_TUNING.orbitStopEps) this.angularSpeed = 0;
    }

    const scaleX = this.state === FpcState.AIM ? 1 : PERSON_CONTROLLER.trackScaleX;
    const t = 1 - Math.abs(Math.sin(this.trackAngle));
    const damp = 0.2 * easeInOut(this.stateRatio) + 0.8;
    const delta = (1 + scaleX * t - t) * this.angularSpeed * damp;
    if (delta === 0) return;

    if (this.state === FpcState.AIM) {
      // 瞄准态：绕**母球**转 → 直接改瞄准角（原版 track1 的 `center` 是母球）
      this.aimYaw += delta;
    } else {
      this.trackAngle += delta;
    }
  }

  /**
   * 站立态眼睛位置（椭圆轨道 + 眼高）。
   *
   * 原版 `ni.update()`：`x = center.x + cos(angle) * radius * scaleX`、
   * `z = center.y + sin(angle) * radius`；`ri.update()`：
   * `y = eyeStandHeight + (1 - stateRatio) * squatRatio * (eyeSquat - eyeStand)`。
   */
  private standEye(): Point3 {
    const r = easeInOut(this.stateRatio);
    const squat = easeInOut(this.squatRatio);
    return {
      x:
        this.tableCenter.x +
        Math.cos(this.trackAngle) * PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX,
      y:
        PERSON_CONTROLLER.eyeStandHeight +
        (1 - r) * squat * (PERSON_CONTROLLER.eyeSquatHeight - PERSON_CONTROLLER.eyeStandHeight),
      z: this.tableCenter.z + Math.sin(this.trackAngle) * PERSON_CONTROLLER.trackRadius,
    };
  }

  /** 瞄准态眼睛位置：母球后方 0.38 m、上方 0.12 m（原版 `Ui` 的 `(-innerTrackRadius, .12, 0)`） */
  private aimEye(cueBall: CueBallState | null): Point3 {
    const cueX = cueBall?.x ?? this.tableCenter.x;
    const cueY = cueBall?.y ?? this.tableCenter.y;
    const cueZ = cueBall?.z ?? this.tableCenter.z;
    return {
      x: cueX - PERSON_CONTROLLER.innerTrackRadius * Math.cos(this.aimYaw),
      y: cueY + FPC_TUNING.aimEyeUp,
      z: cueZ - PERSON_CONTROLLER.innerTrackRadius * Math.sin(this.aimYaw),
    };
  }

  /** 当前（可能正在过渡中的）眼睛位置 */
  private currentEye(cueBall: CueBallState | null): Point3 {
    const a = this.standEye();
    const b = this.aimEye(cueBall);
    const t = easeInOut(this.stateRatio);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
  }

  /** 由轨道角/瞄准角算出眼睛与注视点 */
  private updatePose(cueBall: CueBallState | null): void {
    this.rememberCueRadius(cueBall);

    const r = easeInOut(this.stateRatio);
    const stand = this.standEye();
    const aim = this.aimEye(cueBall);

    const eye = this.poseOut.eye;
    eye.x = lerp(stand.x, aim.x, r);
    eye.y = lerp(stand.y, aim.y, r);
    eye.z = lerp(stand.z, aim.z, r);

    // ---- 注视点 ----
    //
    // 站立态：自由看（把 yaw/pitch 变成注视点，距离取 10 m——够远，方向即视线）
    const cp = Math.cos(this.lookPitch);
    const freeX = eye.x + Math.cos(this.lookYaw) * cp * 10;
    const freeY = eye.y + Math.sin(this.lookPitch) * 10;
    const freeZ = eye.z + Math.sin(this.lookYaw) * cp * 10;

    /*
     * 瞄准态：看着母球 + 侧向偏移。
     *
     * 逐字对应原版 `Ui.update()` 的 LOOKAT 段：
     * ```js
     * let i = e[0].crt /* sideLook *\/, s = e[1].crt /* lookDist *\/
     *   , n = Math.cos(i) * s + this._locOrigX
     *   , r = Math.sin(i) * s;
     * this.lookAtOffset.x = n * t[0] + r * t[8];
     * this.lookAtOffset.z = n * t[2] + r * t[10];
     * ```
     * 其中 `t[0..2]` 是局部 +X（= 瞄准方向）在世界里的像，
     * `t[8..10]` 是局部 +Z（在 Babylon 左手系里 = 观察者的**左**方 = (−sinA, 0, cosA)）。
     * `this._locOrigX = -innerTrackRadius`，所以 `sideLook = 0` 时注视点正好是球心。
     */
    const cueX = cueBall?.x ?? this.tableCenter.x;
    const cueY = cueBall?.y ?? this.tableCenter.y;
    const cueZ = cueBall?.z ?? this.tableCenter.z;
    const cosA = Math.cos(this.aimYaw);
    const sinA = Math.sin(this.aimYaw);
    const nOff = Math.cos(this.sideLook) * this.lookDist + FPC_TUNING.aimEyeBack;
    const rOff = Math.sin(this.sideLook) * this.lookDist;
    const aimLookX = cueX + nOff * cosA + rOff * -sinA;
    const aimLookY = cueY;
    const aimLookZ = cueZ + nOff * sinA + rOff * cosA;

    const look = this.poseOut.lookAt;
    look.x = lerp(freeX, aimLookX, r);
    look.y = lerp(freeY, aimLookY, r);
    look.z = lerp(freeZ, aimLookZ, r);
  }

  // ------------------------------------------------------------ 输出

  /** 当前相机位姿（每帧 `update()` 后有效） */
  get pose(): FpcPose {
    return this.poseOut;
  }

  /**
   * 当前瞄准参数（**直接喂给 `sim-core` 的 `buildStrokeVars`**，不自己另造一套）。
   *
   * 塞杆映射的推导见文件头 §5 与 `sideSpin` / `verticalSpin` 的注释。
   */
  shotParams(): ShotParams {
    const spin = this.normalizedSpin();
    return {
      aimYaw: this.aimYaw,
      aimPitch: this.elevation,
      power: this.power,
      sideSpin: spin.side,
      verticalSpin: spin.vertical,
    };
  }

  /**
   * 进入/离开瞄准态时把 `aimYaw` 初始化成「当前站位 → 母球」的方向。
   *
   * 对应原版切轨时的角度投影（`ei`/`ti`，@92500）。不做这一步的话，
   * 进瞄准会瞬间把镜头甩到另一个方向。
   */
  alignAimWithStance(cueBall: CueBallState | null): void {
    if (!cueBall) return;
    const eye = this.currentEye(cueBall);
    const dx = cueBall.x - eye.x;
    const dz = cueBall.z - eye.z;
    if (dx * dx + dz * dz < 1e-6) return;
    this.aimYaw = Math.atan2(dz, dx);
  }

  /** 离开瞄准态时把自由看的角度对齐到当前瞄准方向 */
  alignLookWithAim(): void {
    this.lookYaw = this.aimYaw;
    this.lookPitch = -0.35;
  }

  /**
   * 离开瞄准态时把轨道角对齐到「人现在站的位置」。
   *
   * 原版切轨时用 `ei()`（把当前点投影到另一条椭圆上取角度）。这里把眼睛位置
   * 投影回站立椭圆求角，效果相同，且不会在站起来的一瞬间把镜头甩到桌子另一侧。
   */
  alignStanceWithAim(cueBall: CueBallState | null): void {
    const eye = this.currentEye(cueBall);
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    const cx = (eye.x - this.tableCenter.x) / rx;
    const cz = (eye.z - this.tableCenter.z) / rz;
    if (cx * cx + cz * cz < 1e-9) return;
    this.trackAngle = Math.atan2(cz, cx);
  }

  // ------------------------------------------------------------ 内部

  /**
   * 把塞杆偏移归一化成 −1..1。
   *
   * ## 两个方向的符号（已用两条独立路径交叉验证）
   *
   * 1. **纵向**：`locTip.y > 0` = 杆头打在球心**上方** = 高杆/跟进。
   *    `sim-core/shot.ts` 里 `verticalSpin > 0` 也把杆头速度往 `_up` 偏，
   *    `_up = dir × right` 对 `dir = +X`、`right = −Z` 得 `+Y`（世界向上）。
   *    两者同向 → `verticalSpin = +locTip.y / maxTipOffset`。
   *
   * 2. **横向**：原版球杆变换里局部 `+Z` 的世界像是 `(−sin, 0, cos)`
   *    （`Ci._updateKissProps` 的 `t[8..10]`）；`angleH = 0`（瞄 +X）时它是 `+Z`。
   *    Babylon 是左手系，`up = +Y`、`forward = +X` 时观察者的**右**方是 `−Z`
   *    （`Vector3.Cross(up, forward)`），所以局部 `+Z` 是观察者的**左**方。
   *    `locTip.z > 0` = 杆头偏向左侧 = **左塞**，而 `sim-core` 的
   *    `sideSpin > 0` 是**右塞** → `sideSpin = −locTip.z / maxTipOffset`。
   *
   * 鼠标方向因此是直觉的：**往上拖 = 高杆，往右拖 = 右塞**。
   */
  private normalizedSpin(): { side: number; vertical: number } {
    const max = this.maxTipOffset();
    if (max <= 0) return { side: 0, vertical: 0 };
    // ⚠️ `-0` 归一：`-this.spinTip.side / max` 在 side 为 0 时得到 `-0`，
    //    它会一路传到 `ShotParams` 与 HUD（显示成 "-0.0"）。这里统一成 `0`。
    const side = clamp(-this.spinTip.side / max, -1, 1);
    const vertical = clamp(this.spinTip.vertical / max, -1, 1);
    return { side: side === 0 ? 0 : side, vertical: vertical === 0 ? 0 : vertical };
  }

  /**
   * 杆头可偏离球心的最大距离。
   *
   * 原版（`1.chunk.js` @103746）：
   * ```js
   * maxTipOffset = Math.min(.6 * ballRadius, .99 * (ballRadius - midRadius))
   * midRadius = .5 * (tipRadius + buttRadius)
   * ```
   * 用 `STICK_SPECS.stickAlpha`（tip 0.005 / butt 0.015）算出：
   * `midRadius = 0.01` → `min(0.6R, 0.99 * (R − 0.01))`。
   * 球半径 0.02625 时两项分别是 0.015750 / 0.0160888 → 取 **0.6R**。
   * 为了不把 `sim-core` 的常量抄第二遍，这里直接按原版公式现算。
   */
  private maxTipOffset(): number {
    const ballRadius = this.lastCueRadius;
    const midRadius = 0.5 * (0.005 + 0.015);
    return Math.min(0.6 * ballRadius, 0.99 * (ballRadius - midRadius));
  }

  /** 最近一次读到的球半径（`update()` 里刷新；没读到就用物理内核默认值） */
  private lastCueRadius = 0.02625;

  /** 把塞杆偏移缩回半径 `maxTipOffset` 的圆内（原版 `_updateKissProps` 的 LOC_TIP 段） */
  private clampSpin(): void {
    const max = this.maxTipOffset();
    if (max <= 0) return;
    const z = this.spinTip.side;
    const y = this.spinTip.vertical;
    const d2 = z * z + y * y;
    if (d2 <= max * max) return;
    const a = Math.atan2(y, z);
    this.spinTip.side = max * Math.cos(a);
    this.spinTip.vertical = max * Math.sin(a);
  }

  /** 记下球半径（`clampSpin` 与归一化都要用） */
  private rememberCueRadius(cueBall: CueBallState | null): void {
    if (cueBall && cueBall.radius > 0) this.lastCueRadius = cueBall.radius;
  }

  /** 供外部（`gview`）在每帧 `update()` 之前把球半径灌进来 */
  setCueRadius(radius: number): void {
    if (radius > 0) this.lastCueRadius = radius;
  }
}

/**
 * 归一化滚轮量。
 *
 * 🔴 逐字来自 `1.chunk.js` @77623 的 `_onWheel`：
 * ```js
 * let i = t.deltaY * (1 + 39 * t.deltaMode);
 * e.fn(i, t.altKey || t.metaKey)
 * ```
 * `deltaMode = 1`（行模式）时把 deltaY 放大 40 倍，否则一次滚轮只走 1/2000 力度。
 */
export function normalizeWheelDelta(deltaY: number, deltaMode: number): number {
  return deltaY * (1 + 39 * deltaMode);
}

/** 缓入缓出（导出给测试与 HUD 用） */
export { easeInOut };
