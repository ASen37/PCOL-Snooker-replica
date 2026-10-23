/**
 * 手中球摆位（以及「摆任意球」调试器）的**交互层**：鼠标射线 → 预览球 → 放下。
 *
 * 纯逻辑（几何 / 合法性 / 射线求交）在 `view/placeBall.ts`，本文件只做三件事：
 *
 * 1. **把鼠标位置变成台面上的候选落点**（`scene.createPickingRayToRef` + `rayTablePoint`）；
 * 2. **画一颗跟手的预览球**（合法=绿、非法=红；被拒时闪一下），对应原版的
 *    `GView.respotIcon`（贴花小方块，合法 `HOT`/非法 `RED`、`alpha=0.8`）；
 * 3. **左键放下**：写回物理（`LocalMatch.placeCueBall()` / `placeBallAtIndex()`）+ 同步网格。
 *
 * ## 原版依据（`reverse/bundles/1.chunk.js` 的 `je` = inHand 子控制组，@84838 起）
 *
 * ```js
 * activate()   { this._gView.showRespotIcons(t.getCueBallPosition()) }          // 标出母球当前位置
 * _onActvate() { this._fpc.gotoState0(); … Ge.CHANGE_CONTROL_GROUP(qe.PAUSE) }  // 站起 ⇒ 球杆/瞄准线隐藏
 * _defaultUpdateHandler(t) {
 *   if (0 !== e.stateRatio) return this.updateGameBase(t.dt);        // 只有完全站直才处理摆位
 *   if (!this._firstLookToSet) { … const t = this._model.getLocValidRegionGeoCenter();
 *     t && (Ye.subVectors(t,e.bodyPosition).normalize().dot(e.azimuth.forward) < .84) && e.lookTo(t.x, t.z) }
 *   if (this._needsUpdate) { … e = i.mouseCameraRay(this._mouseX, this._mouseY); s.alpha = .8;
 *     this._model.isValidInHandPositionUnderRay(e.origin, e.direction, this._simulator, n)
 *       ? (s.copyRGB(H.GREEN…), this._isValidSpot = !0)
 *       : (s.copyRGB(H.RED…),   this._isValidSpot = !1);
 *     s.copyPositionXYZ(n.x, 0, n.z) } }
 * press: { fn: (t,e) => { … !this._isValidSpot || this._needsUpdate || this._model.reqRespotCueball(this._spot, this._simulator) } }
 * move:  { fn: (t,e) => { this._mouseX=t; this._mouseY=e; this._needsUpdate=!0 } }
 * ```
 *
 * ⚠️ **逐字 vs 等价**：
 * - 「进入摆位 ⇒ `gotoState0()` 站起」「`inHand === 2` 时只允许 D 区」「合法/非法变色」
 *   「放好之后回 gaming（= 退出摆位）」「`Esc`/`P` 取消」「`W` 退出摆位并进瞄准」：**逐字**；
 * - 预览用**一颗真球大小的半透明球**而不是 0.08×0.08 的贴花方块：**等价替代**
 *   （本工程没有原版 `table2d` 那套批处理贴花层，用真球更直观）；
 * - 原版要求「先有一次 `move` 算出落点、且落点没失效」才允许点击放下
 *   （`!this._isValidSpot || this._needsUpdate` ⇒ 第一次点击只取点）。
 *   本实现**点哪算哪**（`pointerdown` 时用点击坐标重算一次落点），对主人更好用；
 * - 原版还会在「没面向 D 区」时把镜头转向 D 心（`lookTo`）。本实现只在
 *   **`inHand === 2`（必须放 D 区）**且当前朝向确实背对 D 区时做同样的转向，
 *   其余情况不动相机（避免动到已经验收过的站位/相机行为）。
 *
 * ## 摆球编辑器（`Shift + P`，**本工程新增**，原版没有）
 *
 * 原版只能摆母球。参考插件
 * （`reference/pcol-snooker-enhancements/extension.js` 的 `openPracticeEditor()` /
 * `placeSelectedBall()`，作者 `1034701377-web`）用「复用 inHand 子控制组 + 选中一颗球 +
 * 点台面放下」实现了自由摆球——本编辑器沿用它的思路，但**不动原版内部字段**：
 * 选中 = 射线打中的最近一颗球，放下 = 写回 `LocalMatch`。
 *
 * ## 🔴 T7：联机模式走**服务端权威**（本文件唯一的行为分叉点）
 *
 * 单机与联机在这里必须分开，因为「谁说了算」不一样：
 *
 * | 模式 | 判据 | 左键放下时发生什么 |
 * |---|---|---|
 * | 单机（本地权威） | `match.authorityEnabled === true` 且没有注入通道 | **照旧**写回本地物理（`match.placeBallAtIndex`） |
 * | 联机（服务端权威） | `authorityEnabled === false`（`GView.enterOnline()` 关掉本地权威）或注入了通道 | **只发 `PLACE_BALL` 意图**，然后等服务端的 `GAME_STATE` 把母球挪过去 |
 *
 * 为什么联机**绝不**写本地：本地写一份、服务端写一份，两边位置一旦不同
 * （哪怕差 1 mm）就会在下一杆的瞄准/预测里放大，而画面看上去「球莫名跳了一下」。
 * 这与 `docs/10 §5.2` 的权威模型、以及 T6 把出杆改成发 `SHOT` 是同一条理由。
 *
 * ⚠️ 通道由 `main.ts` 注入（`NetClient.placeBall(x, y, z)` 早就有了），本文件**不 import
 *    任何网络模块**：摆位层是渲染侧的交互壳，不该知道 WebSocket 长什么样。
 */
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';
import { FpcState, type FirstPersonController, type CueBallState } from './fpc.js';
import { MatchPhase, type LocalMatch } from './localMatch.js';
import { createRespotPreview } from './respotIcons.js';
import {
  D_AREA_CENTRE,
  CUSHION_RECT,
  D_RADIUS,
  TABLE_PLANE_Y,
  PlaceReject,
  ballCentreY,
  pickNearestBall,
  rayTablePoint,
  validatePlacement,
  type BallLike,
  type PlacementVerdict,
} from './placeBall.js';

/**
 * 联机模式的摆放发送通道（T7）。
 *
 * 实现方是 `main.ts` 里的一行适配：
 * ```ts
 * setOnlinePlaceBallSender((x, z) => net.placeBall(x, 0, z)); // y 由服务端算，传什么都会被忽略
 * ```
 * 单机不注入 ⇒ `commit()` 走原来的本地写回，行为一字未变。
 */
export type PlaceBallSubmit = (x: number, z: number) => void;

/**
 * 全局通道（`main.ts` 在入座之后注入，断线时注入 `null`）。
 *
 * 为什么用「模块级 + 可选构造参数」两套入口而不是只加构造参数：
 * `main.ts` 里 `createPlaceBallView()` 比 `new NetClient()` **早**执行
 * （摆位层在场景装配阶段就建好，而联机是后面的第三步），构造期还拿不到连接对象，
 * 只能等入座后回头注入。构造参数则是给单元测试/探针用的（不污染全局）。
 */
let remoteSender: PlaceBallSubmit | null = null;

/** 注入/清除联机摆放通道（`null` = 回到单机行为） */
export function setOnlinePlaceBallSender(sender: PlaceBallSubmit | null): void {
  remoteSender = sender;
}

/** 摆位态（`NONE` = 正常游戏） */
export const PlaceBallMode = {
  NONE: 'none',
  /** 手中球摆位（原版 `inHand > 0` + `P`） */
  IN_HAND: 'in-hand',
  /** 摆球编辑器（`Shift+P`，本工程新增的调试入口） */
  EDITOR: 'editor',
} as const;

export type PlaceBallModeValue = (typeof PlaceBallMode)[keyof typeof PlaceBallMode];

/** 预览球与选中球的颜色（合法绿 / 非法红，对应原版 `H.GREEN` / `H.RED`） */
export const PLACE_PREVIEW_COLOURS = {
  valid: [0.25, 1, 0.35] as const,
  invalid: [1, 0.28, 0.22] as const,
} as const;

/** 被拒时的闪烁时长（秒）与放大倍数——「不许静默接受」的视觉反馈 */
const REJECT_FLASH_SECONDS = 0.45;
const REJECT_FLASH_SCALE = 1.45;

export interface PlaceBallViewOptions {
  readonly scene: BabylonNS.Scene;
  readonly canvas: HTMLCanvasElement;
  readonly match: LocalMatch;
  readonly fpc: FirstPersonController;
  /** HUD 提示（接 `GView.setMessage`） */
  readonly onMessage?: (text: string, kind: 'info' | 'warn' | 'error') => void;
  /** 当前是否 FPC 相机（观察相机下不做自动转头） */
  readonly isFpcCamera?: () => boolean;
  /**
   * 现在是否允许摆位交互（默认：永远允许）。
   *
   * 菜单 / 暂停盒子 / ABOUT 期间传 `false`：即便内部还停在摆位态，
   * 鼠标也不再画落点预览、点击也不会真的把母球放下。
   */
  readonly enabled?: () => boolean;
  /**
   * 联机摆放通道（T7，可选）。
   *
   * 给了它 = 「本地不是权威，放下只发意图」；不给则看全局通道
   * （`setOnlinePlaceBallSender`），两者都没有时退回单机的本地写回。
   */
  readonly submitPlaceBall?: PlaceBallSubmit;
}

/** 调试/探针快照（`main.ts` 的 `__pcol.api.placeBallState()` 读它） */
export interface PlaceBallSnapshot {
  readonly active: boolean;
  readonly mode: PlaceBallModeValue;
  readonly selectedIndex: number;
  readonly hover: { x: number; y: number } | null;
  readonly spot: { x: number; z: number } | null;
  /** 当前鼠标位置算出来的落点是否合法 */
  readonly valid: boolean;
  /** 当前落点不合法的原因（合法时为 null；每次移动鼠标都会重算） */
  readonly hoverReason: string | null;
  /** **最近一次点击被拒**的原因（合法放下或退出摆位时清空） */
  readonly reject: string | null;
  readonly previewVisible: boolean;
  readonly previewColour: { r: number; g: number; b: number } | null;
  readonly cueBall: { x: number; y: number; z: number } | null;
  /** 是否走「发意图给服务端」那条路（T7；单机为 false） */
  readonly online: boolean;
}

export interface PlaceBallHandle {
  readonly active: boolean;
  readonly mode: PlaceBallModeValue;
  /** D 区 / 台面几何（探针与文案用；来自 `view/placeBall.ts` 的推导） */
  readonly validRegion: { x: number; z: number; radius: number; halfX: number; halfZ: number };
  /** `P`：手中球摆位开关 */
  toggleInHand(): void;
  /** `Shift+P`：摆球编辑器开关 */
  toggleEditor(): void;
  /** `Esc`：退出（不在摆位态时什么都不做） */
  cancel(): void;
  /** 每帧刷新预览（由渲染循环的 `onFrame` 驱动） */
  update(dtSeconds?: number): void;
  /** 调试快照 */
  state(): PlaceBallSnapshot;
  /** 世界坐标 → 画布 CSS 坐标（端到端探针用真实鼠标点击时算屏幕位置） */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null;
  /** 画布 CSS 坐标 → 台面落点（探针自检「投影/反投影是否一致」用） */
  pickTable(screenX: number, screenY: number): { x: number; z: number } | null;
  dispose(): void;
}

/**
 * 建一个摆位交互控制器。
 *
 * ⚠️ 生命周期：**只建一次**（预览球与材质是常驻对象，靠 `isVisible` 开关，
 *    绝不每帧重建网格、也不 dispose 常驻对象——任务书硬要求）。
 */
export function createPlaceBallView(options: PlaceBallViewOptions): PlaceBallHandle {
  return new PlaceBallView(options);
}

class PlaceBallView implements PlaceBallHandle {
  private readonly scene: BabylonNS.Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly match: LocalMatch;
  private readonly fpc: FirstPersonController;
  private readonly onMessage: PlaceBallViewOptions['onMessage'];
  private readonly isFpcCamera: () => boolean;
  /** 构造期注入的联机通道（T7；`undefined` = 用全局通道） */
  private readonly submitPlaceBall: PlaceBallSubmit | undefined;

  /** 预览球（常驻；`isVisible` 控制显隐） */
  private readonly preview: BabylonNS.Mesh;
  private readonly previewMat: BabylonNS.StandardMaterial;
  /** 预览面片的释放函数（图集纹理也要回收） */
  private previewDispose: (() => void) | null = null;
  /** 预览球的基准半径（`CreateSphere` 建的时候用的直径的一半） */
  private readonly baseRadius: number;

  /** 复用的拾取射线（每帧调用 `createPickingRayToRef` 写入它，不新建对象） */
  private readonly ray: BabylonNS.Ray;

  private _mode: PlaceBallModeValue = PlaceBallMode.NONE;
  /** 摆球编辑器里当前选中的球（母球 = 0） */
  private selectedIndex = 0;
  /** 最近的鼠标位置（画布 CSS 坐标） */
  private hover: { x: number; y: number } | null = null;
  /** 最近一次算出的落点与判定 */
  private spot: { x: number; z: number } | null = null;
  private verdict: PlacementVerdict | null = null;
  /** 被拒闪烁的剩余时间（秒） */
  private rejectFlash = 0;
  /** 最近一次被拒的原因（快照/提示用） */
  private lastReject: string | null = null;
  /** 进入摆位时的原 FPC 状态（退出时不要擅自改变玩家的姿态） */
  private disposed = false;

  /** 宿主给的"是否允许摆位"判定（见 `PlaceBallViewOptions.enabled`） */
  private readonly optionsEnabled: (() => boolean) | undefined;

  constructor(options: PlaceBallViewOptions) {
    this.optionsEnabled = options.enabled;
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.match = options.match;
    this.fpc = options.fpc;
    this.onMessage = options.onMessage;
    this.isFpcCamera = options.isFpcCamera ?? ((): boolean => true);
    this.submitPlaceBall = options.submitPlaceBall;

    // 半径取物理世界里的真值（母球优先；它不在台面上时退回参数里的半径）
    const radius =
      this.match.world.cueBall?.radius ??
      this.match.world.balls[0]?.radius ??
      Math.max(0.001, CUSHION_RECT.halfZ / 100);
    this.baseRadius = radius;

    /*
     * 鼠标落点预览 = 原版 `respotIcon1`（`table-ui` 图集的 `respot1` 帧）：
     * 一圈带柔和外发光的圆环，0.08 m、alpha 0.8、合法绿 / 非法红。
     *
     * 2026-11 主人实测：「手中球时，鼠标在 D 形区的显示状态应该也是有对应的贴图的，
     * 一个绿色的圆」。原来这里是个**实心半透明球体**（占位实现），现在换成原版贴图。
     */
    const preview = createRespotPreview(this.scene);
    this.preview = preview.mesh;
    this.previewMat = preview.material;
    this.previewDispose = () => preview.dispose();
    this.previewMat.emissiveColor = color3(...PLACE_PREVIEW_COLOURS.valid);

    this.ray = new BABYLON.Ray(vec3(0, 0, 0), vec3(0, -1, 0));

    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
  }

  // ------------------------------------------------------------ 对外查询

  get active(): boolean {
    return this._mode !== PlaceBallMode.NONE;
  }

  /** 宿主是否允许摆位交互（菜单/暂停期间为 false，见 `PlaceBallViewOptions.enabled`） */
  private enabled(): boolean {
    return this.optionsEnabled?.() ?? true;
  }

  get mode(): PlaceBallModeValue {
    return this._mode;
  }

  /** 联机摆放通道（构造参数优先；否则读模块级注入） */
  private get submitter(): PlaceBallSubmit | null {
    return this.submitPlaceBall ?? remoteSender;
  }

  /**
   * 当前是否「本地不是权威」（T7）。
   *
   * 两个信号任一成立即算联机：
   * 1. 注入了摆放通道 —— 调用方明确说了「请发消息」；
   * 2. `match.authorityEnabled === false` —— `GView.enterOnline()` 关掉了本地权威。
   *
   * ⚠️ 第 2 条不能省：入座之后、`main.ts` 还没注入通道的那一小段时间里，
   *    如果按「没通道 = 单机」处理，就会在服务端权威的局面下**本地**挪球，
   *    于是两边的母球位置从这一刻开始分叉。宁可回一句「通道未接线」。
   */
  private get remote(): boolean {
    return this.submitter !== null || !this.match.authorityEnabled;
  }

  // ------------------------------------------------------------ 进入 / 退出

  /** `P`：手中球摆位开关（进入条件逐字对齐原版 `_fpc.active && inHand > 0 && ss:READY`） */
  toggleInHand(): void {
    if (this.mode === PlaceBallMode.IN_HAND) {
      this.exit('已取消摆位');
      return;
    }
    if (this.mode === PlaceBallMode.EDITOR) {
      this.exit('已退出摆球编辑');
      return;
    }
    if (!this.match.isMyTurn) {
      this.message('还不能摆位：现在不是你的回合', 'warn');
      return;
    }
    if (this.match.phase !== MatchPhase.READY) {
      this.message('还不能摆位：球还在滚动', 'warn');
      return;
    }
    if (!this.match.inHand) {
      this.message(
        '母球不在手中：只有开球或母球落袋后才能摆放（提示条里的 PLACE BALL 会亮起）',
        'warn',
      );
      return;
    }
    this.enter(PlaceBallMode.IN_HAND);
  }

  /** `Shift+P`：摆球编辑器开关（**本工程新增**，原版没有；只要求这一杆已结束） */
  toggleEditor(): void {
    if (this.mode === PlaceBallMode.EDITOR) {
      this.exit('已退出摆球编辑');
      return;
    }
    if (this.match.phase !== MatchPhase.READY) {
      this.message('还不能摆球：球还在滚动', 'warn');
      return;
    }
    this.enter(PlaceBallMode.EDITOR);
  }

  /** `Esc`（或再按一次 `P`）：退出摆位态 */
  cancel(): void {
    if (!this.active) return;
    this.exit(this.mode === PlaceBallMode.EDITOR ? '已退出摆球编辑' : '已取消摆位');
  }

  private enter(mode: PlaceBallModeValue): void {
    this._mode = mode;
    this.hover = null;
    this.spot = null;
    this.verdict = null;
    this.lastReject = null;
    this.rejectFlash = 0;
    this.selectedIndex = 0;

    /*
     * 逐字对齐原版 `je._onActvate()` 的 `this._fpc.gotoState0()`：
     * 站直之后 `stick.render()` 的 `stateRatio === 0` 会让球杆**隐藏**
     * （见 `view/stick.ts` 的 `const visible = pose.stateRatio !== 0 || forceVisible`），
     * 而 `tickAim()` 的 `showAim` 也要求 `fpc.isAiming` ⇒ 瞄准线一并消失。
     * 这里不需要动 `gview.ts`。
     */
    this.fpc.setLocalState(FpcState.STAND, false, this.match.cueBallState());

    if (mode === PlaceBallMode.IN_HAND) {
      this.faceValidRegionIfBackTurned();
      // 原版 snooker 的 `projectionInSideValidRegion` 无条件走 `_dArea` ⇒ 任何手中球都只准 D 区
    const where = 'D 区内';
      this.message(
        this.remote
          ? `摆位模式（联机）：把鼠标移到目标位置（${where}），左键提交给服务端校验；Esc / 再按 P 取消`
          : `摆位模式：把鼠标移到目标位置（${where}），左键放下母球；Esc / 再按 P 取消`,
        'info',
      );
    } else {
      this.message(
        '摆球编辑：点一颗球选中它，再点台面把它放下；Esc / Shift+P 退出（调试入口）',
        'info',
      );
    }
  }

  private exit(reason: string): void {
    if (!this.active) return;
    this._mode = PlaceBallMode.NONE;
    this.hover = null;
    this.spot = null;
    this.verdict = null;
    this.rejectFlash = 0;
    this.preview.isVisible = false;
    if (reason) this.message(reason, 'info');
  }

  /**
   * 进入 `inHand === 2`（必须放 D 区）时，若玩家**背对** D 区就把镜头转过去。
   *
   * 逐字对应原版 `je._defaultUpdateHandler` 的那一段：
   * ```js
   * const t = this._model.getLocValidRegionGeoCenter();
   * t && Ye.subVectors(t, e.bodyPosition).normalize().dot(e.azimuth.forward) < .84 && e.lookTo(t.x, t.z)
   * ```
   * 阈值同样取 0.84；只在 FPC 相机下做（观察相机是调试机位，不该被抢）。
   */
  private faceValidRegionIfBackTurned(): void {
    if (!this.isFpcCamera()) return;
    if (this.match.inHandLevel < 2) return;
    const body = this.fpc.standBodyPoint();
    const dx = D_AREA_CENTRE.x - body.x;
    const dz = D_AREA_CENTRE.z - body.z;
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-6)) return;
    const forward = this.fpc.stanceAxes().forward;
    const dot = (dx / len) * forward.x + (dz / len) * forward.z;
    if (dot >= 0.84) return; // 已经面向 D 区，别动镜头
    const radius = this.baseRadius;
    const target: CueBallState = {
      x: D_AREA_CENTRE.x,
      y: ballCentreY(radius),
      z: D_AREA_CENTRE.z,
      radius,
    };
    // 非 immediate：与原版 `lookTo(t.x, t.z)`（第三个参数 undefined）一样是**渐变**转过去
    this.fpc.lookToAimPoint(target, false);
  }

  // ------------------------------------------------------------ 指针事件

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (!this.enabled()) return;
    if (!this.active) return;
    this.hover = this.screenOf(ev);
    this.refresh();
  };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (!this.enabled()) return;
    if (!this.active) return;
    if (ev.button !== 0) return;
    // 点击位置就是落点来源（原版要求先 move 一次；本实现更直接，见文件头）
    this.hover = this.screenOf(ev);
    this.refresh();

    // 摆球编辑器：点到球 = 选中它（原版没有这个功能，见文件头）
    if (this.mode === PlaceBallMode.EDITOR) {
      const hit = this.pickBallUnderCursor();
      if (hit >= 0) {
        this.selectedIndex = hit;
        const number = this.match.world.balls[hit]?.number ?? hit;
        this.message(`已选中 ${number} 号球，点台面把它放下`, 'info');
        return;
      }
    }

    this.commit();
  };

  private screenOf(ev: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  // ------------------------------------------------------------ 每帧预览

  /** 每帧刷新（`main.ts` 把它挂在渲染循环的 `onFrame` 上） */
  update(dtSeconds = 1 / 60): void {
    if (!this.active) return;
    /*
     * 安全网：任何原因让 FPC 进了瞄准态（例如别处的键），立刻退出摆位。
     * 原版是靠子控制组切换 + `if (0 !== stateRatio) return` 达到同样效果。
     */
    if (this.fpc.isAiming) {
      this.exit('进入瞄准态，已退出摆位');
      return;
    }
    if (this.rejectFlash > 0) this.rejectFlash = Math.max(0, this.rejectFlash - dtSeconds);
    if (this.hover) this.refresh();
  }

  /** 用最近的鼠标位置重算候选落点、刷新预览球 */
  private refresh(): void {
    this.verdict = null;
    this.spot = null;
    if (!this.active || !this.hover) {
      this.preview.isVisible = false;
      return;
    }
    const cam = this.scene.activeCamera;
    if (!cam) {
      this.preview.isVisible = false;
      return;
    }
    this.scene.createPickingRayToRef(
      this.hover.x,
      this.hover.y,
      BABYLON.Matrix.Identity(),
      this.ray,
      cam,
    );
    const origin = this.ray.origin;
    const dir = this.ray.direction;
    const hit = rayTablePoint(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z },
      TABLE_PLANE_Y,
    );
    if (!hit) {
      // 鼠标没指向台面（看着天花板）：不画预览，也不给「合法」的假象
      this.preview.isVisible = false;
      this.verdict = {
        ok: false,
        code: PlaceReject.NO_TABLE_HIT,
        reason: '鼠标没有指向台面',
        overlapIndex: -1,
      };
      return;
    }

    this.spot = { x: hit.x, z: hit.z };
    this.verdict = validatePlacement({
      x: hit.x,
      z: hit.z,
      radius: this.radiusOf(this.selectedIndex),
      inHand: this.match.inHandLevel,
      requireInHand: this.mode === PlaceBallMode.IN_HAND,
      balls: this.ballLikes(),
      ignoreIndex: this.selectedIndex,
    });

    // 圆环**平躺在台呢上**（原版 `copyPositionXYZ(n.x, 0, n.z)`），不是悬浮在球心
    this.preview.position.set(hit.x, TABLE_PLANE_Y + 0.0006, hit.z);
    this.preview.isVisible = true;
    const colour = this.verdict.ok ? PLACE_PREVIEW_COLOURS.valid : PLACE_PREVIEW_COLOURS.invalid;
    this.previewMat.emissiveColor = color3(colour[0], colour[1], colour[2]);
    /*
     * 从「被拒」挪到「合法」时，把那条「不能放在这里：…」的提示清掉——
     * 否则画面上会出现「绿预览球 + 红提示文字」这种自相矛盾的状态
     * （截图取证时最容易被误读）。
     */
    if (this.verdict.ok && this.lastReject !== null) {
      this.lastReject = null;
      this.message('', 'info');
    }
    // 被拒闪烁：短暂放大，肉眼立刻看得到「刚才那一下没被接受」
    const flash =
      this.rejectFlash > 0
        ? 1 + (REJECT_FLASH_SCALE - 1) * (this.rejectFlash / REJECT_FLASH_SECONDS)
        : 1;
    // 原版圆环是**固定 0.08 m**，不随球半径缩放；只在「被拒」时闪一下
    this.preview.scaling.set(flash, flash, flash);
  }

  /**
   * 左键放下：合法才继续，非法就给反馈（**绝不静默接受**）。
   *
   * ## 两条路（T7）
   *
   * - **联机**：把 `(x, z)` 发给服务端，然后立刻退出摆位态。服务端会再校验一遍
   *   （同一个 `validatePlacement()`），通过就广播 `GAME_STATE`——母球由那份快照挪过去，
   *   本地**一个字节都不写**。被拒的话服务端回 `ERROR`（`main.ts` 会把它显示在 HUD 上）。
   * - **单机**：保持原行为，写回本地物理（`match.placeBallAtIndex`）。
   *
   * ⚠️ 联机这条路上我们**仍然先跑一遍本地校验**（`this.verdict`，来自每帧 `refresh()`）：
   *    它只是为了让玩家在点击之前就看到红/绿预览，不是权威。
   *    两边用的是同一个函数，所以正常情况下结论一致；不一致时以服务端为准。
   */
  private commit(): void {
    const verdict = this.verdict;
    const spot = this.spot;
    if (!spot || !verdict) {
      this.reject('鼠标没有指向台面');
      return;
    }
    if (!verdict.ok) {
      this.reject(this.describeReject(verdict));
      return;
    }

    // ---- 联机：只发意图，写完等 GAME_STATE ----
    if (this.remote) {
      const submit = this.submitter;
      if (!submit) {
        // 入座了但通道没接线：**不要**退回本地写回（那会让两边分叉）
        this.reject('联机模式的摆放通道还没接线（main.ts 尚未注入）');
        return;
      }
      submit(spot.x, spot.z);
      this.rejectFlash = 0;
      this.lastReject = null;
      const where = `(${spot.x.toFixed(3)}, ${spot.z.toFixed(3)})`;
      this.message(`已提交摆放 ${where}，等待服务端确认…`, 'info');
      // 提交完就退出摆位态：位置由服务端的 GAME_STATE 决定，本地预览已经没有意义了
      this.exit('');
      return;
    }

    const index = this.selectedIndex;
    const ball = this.match.world.balls[index];
    const number = ball?.number ?? index;
    /*
     * 🔴 `force` 只给**摆球编辑器**（`Shift+P`）：它允许在「母球不在手中」时挪母球。
     *
     * 不加这一项的话，选中 0 号球（母球）后点台面会被**物理层**拒掉，
     * 提示「物理层拒绝了这次摆位（状态不符）」—— 主人实测报的就是这个。
     * 正常的 `P` 手中球流程走 `force = false`，规则不被绕过。
     */
    const ok = this.match.placeBallAtIndex(
      index,
      spot.x,
      spot.z,
      this.mode === PlaceBallMode.EDITOR,
    );
    if (!ok) {
      this.reject('物理层拒绝了这次摆位（状态不符）');
      return;
    }

    this.rejectFlash = 0;
    this.lastReject = null;
    const where = `(${spot.x.toFixed(3)}, ${spot.z.toFixed(3)})`;
    if (this.mode === PlaceBallMode.EDITOR) {
      this.message(`${number} 号球已放到 ${where}`, 'info');
      this.refresh(); // 放下之后那颗球就在指针下，重新算一次（通常立刻变成「重叠」红）
      return;
    }

    // 手中球：放好就回正常瞄准态（原版 `reqRespotCueball` → `_response` → 切回 gaming）
    this.message(`母球已放到 ${where}，按 W 蹲下瞄准`, 'info');
    this.exit('');
  }

  private reject(reason: string): void {
    this.rejectFlash = REJECT_FLASH_SECONDS;
    this.lastReject = reason;
    this.message(`不能放在这里：${reason}`, 'warn');
    // 让预览立刻变红（即使这一帧没重算）
    this.previewMat.emissiveColor = color3(...PLACE_PREVIEW_COLOURS.invalid);
    if (this.spot) this.preview.isVisible = true;
  }

  /** 把判定翻成人话（重叠时补上「哪颗球」） */
  private describeReject(verdict: PlacementVerdict): string {
    if (verdict.code === PlaceReject.OVERLAP && verdict.overlapIndex >= 0) {
      const n = this.match.world.balls[verdict.overlapIndex]?.number ?? verdict.overlapIndex;
      return `与 ${n} 号球重叠`;
    }
    return verdict.reason;
  }

  // ------------------------------------------------------------ 工具

  private ballLikes(): BallLike[] {
    const out: BallLike[] = [];
    for (const b of this.match.world.balls) {
      out.push({
        x: b.position.x,
        z: b.position.z,
        radius: b.radius,
        active: b.active,
      });
    }
    return out;
  }

  private radiusOf(index: number): number {
    return this.match.world.balls[index]?.radius ?? this.baseRadius;
  }

  private pickBallUnderCursor(): number {
    if (!this.hover) return -1;
    const cam = this.scene.activeCamera;
    if (!cam) return -1;
    this.scene.createPickingRayToRef(
      this.hover.x,
      this.hover.y,
      BABYLON.Matrix.Identity(),
      this.ray,
      cam,
    );
    const o = this.ray.origin;
    const d = this.ray.direction;
    const balls = this.match.world.balls.map((b) => ({
      x: b.position.x,
      y: b.position.y,
      z: b.position.z,
      radius: b.radius,
      active: b.active,
    }));
    return pickNearestBall({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z }, balls);
  }

  /** HUD 提示（`GView.setMessage`） */
  private message(text: string, kind: 'info' | 'warn' | 'error'): void {
    this.onMessage?.(text, kind);
  }

  // ------------------------------------------------------------ 探针接口

  /**
   * 世界坐标 → 画布 CSS 坐标。
   *
   * ⚠️ 端到端探针要「用真实鼠标点某个世界点」，必须先把世界点投到屏幕上。
   *    投影在**渲染像素**空间完成，所以要再乘回 `hardwareScalingLevel`
   *    （Babylon 的拾取射线做的是反向的那一步：`css / hwScaling = render`）。
   */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const cam = this.scene.activeCamera;
    if (!cam) return null;
    const engine = this.scene.getEngine();
    const viewport = cam.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const p = BABYLON.Vector3.Project(
      vec3(x, y, z),
      BABYLON.Matrix.Identity(),
      this.scene.getTransformMatrix(),
      viewport,
    );
    const scale = engine.getHardwareScalingLevel();
    return { x: p.x * scale, y: p.y * scale };
  }

  /** 画布 CSS 坐标 → 台面落点（探针自检「投影 ↔ 反投影」是否一致） */
  pickTable(screenX: number, screenY: number): { x: number; z: number } | null {
    const cam = this.scene.activeCamera;
    if (!cam) return null;
    this.scene.createPickingRayToRef(screenX, screenY, BABYLON.Matrix.Identity(), this.ray, cam);
    const o = this.ray.origin;
    const d = this.ray.direction;
    const hit = rayTablePoint(
      { x: o.x, y: o.y, z: o.z },
      { x: d.x, y: d.y, z: d.z },
      TABLE_PLANE_Y,
    );
    return hit ? { x: hit.x, z: hit.z } : null;
  }

  /** 调试快照 */
  state(): PlaceBallSnapshot {
    const cue = this.match.world.cueBall;
    const verdict = this.verdict;
    return {
      active: this.active,
      mode: this._mode,
      selectedIndex: this.selectedIndex,
      hover: this.hover ? { x: this.hover.x, y: this.hover.y } : null,
      spot: this.spot ? { x: this.spot.x, z: this.spot.z } : null,
      valid: verdict?.ok ?? false,
      hoverReason: verdict && !verdict.ok ? this.describeReject(verdict) : null,
      reject: this.lastReject,
      previewVisible: this.preview.isVisible,
      previewColour: {
        r: this.previewMat.emissiveColor.r,
        g: this.previewMat.emissiveColor.g,
        b: this.previewMat.emissiveColor.b,
      },
      cueBall: cue ? { x: cue.position.x, y: cue.position.y, z: cue.position.z } : null,
      online: this.remote,
    };
  }

  /** D 区参数（探针/提示文案用；就是 `placeBall.ts` 推导出来的那一份） */
  get validRegion(): { x: number; z: number; radius: number; halfX: number; halfZ: number } {
    return {
      x: D_AREA_CENTRE.x,
      z: D_AREA_CENTRE.z,
      radius: D_RADIUS,
      halfX: CUSHION_RECT.halfX,
      halfZ: CUSHION_RECT.halfZ,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    if (this.previewDispose) this.previewDispose();
    else {
      this.previewMat.dispose();
      this.preview.dispose();
    }
  }
}
