/**
 * FPC 的键盘/指针绑定层（M4a）。
 *
 * ## 为什么要单独一层
 *
 * `view/fpc.ts` 是**纯状态机**（不碰 DOM、不碰 Babylon），
 * 这一层负责把「原始 DOM 事件」翻译成 FPC 的方法调用，
 * 再由 `gview.ts` 把每帧结果写进相机。
 *
 * ## 🔴 按键映射的来源：`1.chunk.js` @126066 附近的主控制组（逐字抄录）
 *
 * ```js
 * this._evtManager.initialize({
 *   "68|39": { down: () => { this._fpc.orbit(void 0, 1) }, up: () => { this._fpc.orbit(void 0, 0) },
 *              ss: READY|SIMULATING|JUDGING },                       // D | →  向右绕桌
 *   "65|37": { down: () => { this._fpc.orbit(1, void 0) }, up: () => { this._fpc.orbit(0, void 0) },
 *              ss: READY|SIMULATING|JUDGING },                       // A | ←  向左绕桌
 *   "87|38": { down: () => { const t = this._fpc; t.active && t.gotoState1() },
 *              ss: READY },                                          // W | ↑  进入瞄准（蹲下）
 *   "40|83": { down: () => { this._fpc.gotoState0() },
 *              ss: READY|SIMULATING },                               // ↓ | S  站起来
 *   "88":    { down: () => { this._fpc.squatDown() }, up: () => { this._fpc.standUp() },
 *              ss: READY|SIMULATING|JUDGING },                       // X      按住蹲下
 *   "82":    { down: () => { this._fpc.resetLookAt() },
 *              ss: READY|SIMULATING|JUDGING },                       // R      复位视角
 *   "67":    { down: () => { const t = this._fpc; t.clearStickTip(t.state === Ni.STATE_AIM) },
 *              ss: READY },                                          // C      清塞
 *   "80":    { down: () => { ... inHand > 0 && SWITCH "inHand" },
 *              ss: READY },                                          // P      手中球摆位
 *   "32":    { down: () => { this._launchShot(this._fpc) }, ss: READY },   // SPACE  出杆
 *   "191":   { down: () => { this._evtBus.emit(Ge.POP_BOX, "controlsGuideBox") },
 *              ss: READY|SIMULATING|JUDGING },                       // /      帮助
 * }, {
 *   drag: { fn: (t, e, i) => { const s = this._fpc;
 *             i ? s.state === Ni.STATE_AIM && s.moveStickTip(-t, -e)   // i = altKey || metaKey → 加塞
 *               : s.moveLookAt(.0025 * t, .0025 * e) },                // 否则 → 转头
 *           ss: READY|SIMULATING|JUDGING },
 *   wheel: { fn: (t, e) => { const i = this._fpc;
 *             i.state !== Ni.STATE_STAND && (e ? i.moveStickAngleV(2e-4 * -t)   // Alt → 仰角
 *                                              : i.strokePower += 5e-4 * t) },  // 否则 → 力度
 *            ss: READY }
 * });
 * ```
 *
 * ### 由此得到的**准确**按键表
 *
 * | 按键 | 行为 |
 * |---|---|
 * | `D` / `→` | 向右绕桌走（按住） |
 * | `A` / `←` | 向左绕桌走（按住） |
 * | `W` / `↑` | 进入瞄准（`gotoState1`） |
 * | `S` / `↓` | 站起来（`gotoState0`） |
 * | `X` | 按住蹲下（松开站起） |
 * | `R` | 复位视角 |
 * | `C` | 清塞（只在瞄准态有效） |
 * | `P` | 手中球摆位（`inHand > 0` 时进入摆位态；再按一次退出） |
 * | `Esc` | 退出摆位态（原版 inHand 子控制组里 `P` 与 `Esc` 是**同一个绑定** `"80|27"`） |
 * | `Space` | 出杆 |
 * | `/` | 帮助面板 |
 * | 鼠标拖动 | 转头（瞄准态下是**侧向转头**，不改杆的方向） |
 * | `Alt` + 鼠标拖动 | 加塞（只在瞄准态有效） |
 * | 鼠标滚轮 | 调力度（只在非站立态有效） |
 * | `Alt` + 鼠标滚轮 | 调仰角（只在非站立态有效） |
 *
 * ### ⚠️ 三条容易搞错的点（都已在 bundle 里核实）
 *
 * 1. **主人在原版截图里看到的提示条是图标不是方向键**。截图里 `ADD SPIN` 后面那个
 *    箭头的形状其实是**鼠标拖动图标**，`SET POWER` 后面的是**滚轮图标**：
 *    `1.chunk.js` @264493 的 HUD 模板里写的是
 *    `<span class="kb assi-key">Alt</span><span class="plus-icon sprite"></span><span class="m-d-i sprite"></span>ADD SPIN`
 *    与 `<span class="m-w-i sprite"></span>SET POWER`；
 *    而 `reverse/page/index.css` 里 `.m-d-i`（36×45）是鼠标拖动图、
 *    `.m-w-i`（17×26）是滚轮图。所以**不是** `Alt+←/→` / `Alt+↑/↓`。
 * 2. **没有自由 WASD 行走**，`W/S` 是「蹲下瞄准 / 站起来」，绕桌只有 `A/D`（一维轨道）。
 * 3. **加塞与仰角都要求 `Alt`（或 `Meta`）**，且 `Alt` 按下时
 *    `Fe._onKeyDown` 会直接 `t.preventDefault()` 并取消所有键盘处理
 *    （见 `1.chunk.js` @77580 的 `if (t.altKey || t.metaKey) return t.preventDefault(), this._cancelKeyboards(0)`）
 *    ——所以按住 Alt 时 A/D/W/S 这些键是不响应的，本实现如实保留。
 *
 * ## 与原版 `ss`（状态掩码）门控的差异
 *
 * 原版用 `ss: Te.a.READY` 把「进瞄准 / 出杆 / 滚轮 / 清塞」限制在**轮到自己**时才可用。
 * 本工程按 docs/10 §6.2 主人拍板的方案：**维度 A（STAND ↔ AIM）永远可动**，
 * 只有「提交出杆」受 `canSubmitShot(isMyTurn)` 管。
 * 出杆被拒时 HUD 会显示原因（而不是静默不响应）。
 *
 * ## 🔴 摆位态（`isPlacing()`）下的门控 —— 逐字对齐原版 inHand 子控制组
 *
 * 原版进摆位时**整组键表换掉**（`_subControl.inHand` 的 `_evtManager`，@84838）：
 *
 * | 键 | 摆位态下的行为 | 本实现 |
 * |---|---|---|
 * | `P` / `Esc`（`"80\|27"`） | 退出摆位回 gaming | ✅ `onPlaceBall` / `onCancel` |
 * | `A/D` 绕桌 | **保留**（`orbit` 仍在绑定表里） | ✅ 保留 |
 * | `W` | **退出摆位 + 进瞄准**（`SWITCH "gaming"` + `gotoState1()`） | ✅ 退出摆位后照常进瞄准 |
 * | 鼠标拖动 | **保留**（`moveLookAt(0.0025t, 0.0025e)`） | ✅ 保留 |
 * | `Space` 出杆 / 滚轮力度 / `C` 清塞 / `S` 站起 / `X` 蹲 / `R` 复位 | **没有绑定** ⇒ 一律无效 | ✅ 一律忽略 |
 * | 左键 | `press` 分支：合法落点则放下母球 | ✅ `view/placeBallView.ts` 自己收 `pointerdown` |
 */

import {
  FpcState,
  normalizeWheelDelta,
  type CueBallState,
  type FirstPersonController,
} from './fpc.js';

/** 输入意图（与 `1.chunk.js` 的 `_keyList` 一一对应） */
export const FpcIntent = {
  ORBIT_LEFT: 'orbit-left',
  ORBIT_RIGHT: 'orbit-right',
  AIM: 'aim',
  STAND: 'stand',
  SQUAT: 'squat',
  RESET_LOOK: 'reset-look',
  CLEAR_SPIN: 'clear-spin',
  PLACE_BALL: 'place-ball',
  CANCEL: 'cancel',
  SHOT: 'shot',
  HELP: 'help',
  /** `H`：左上状态面板开关（原版没有这块面板，默认隐藏） */
  STATUS: 'status',
} as const;

export type FpcIntentValue = (typeof FpcIntent)[keyof typeof FpcIntent];

/** 按键触发方式 */
export const KeyPhase = {
  /** 按下触发一次 */
  DOWN: 'down',
  /** 按住期间触发（按下 = true，松开 = false） */
  HOLD: 'hold',
} as const;

export interface FpcKeyBinding {
  /** `KeyboardEvent.keyCode`（原版用的就是这个，见 `_onKeyDown` 的 `t.keyCode + ""`） */
  readonly codes: readonly number[];
  readonly intent: FpcIntentValue;
  readonly phase: (typeof KeyPhase)[keyof typeof KeyPhase];
  /** 人类可读的键名（HUD 与测试用） */
  readonly label: string;
}

/**
 * 键表。**顺序与 `1.chunk.js` 的主控制组一致**，键码逐个核对过。
 *
 * ⚠️ 用 `keyCode` 而不是 `code`/`key`：原版就是 `t.keyCode + ""` 查表，
 *    而且 `keyCode` 对「`A` 还是 `a`、有没有开大写锁定」都不敏感。
 */
export const FPC_KEY_BINDINGS: readonly FpcKeyBinding[] = [
  { codes: [68, 39], intent: FpcIntent.ORBIT_RIGHT, phase: KeyPhase.HOLD, label: 'D / →' },
  { codes: [65, 37], intent: FpcIntent.ORBIT_LEFT, phase: KeyPhase.HOLD, label: 'A / ←' },
  { codes: [87, 38], intent: FpcIntent.AIM, phase: KeyPhase.DOWN, label: 'W / ↑' },
  { codes: [40, 83], intent: FpcIntent.STAND, phase: KeyPhase.DOWN, label: 'S / ↓' },
  { codes: [88], intent: FpcIntent.SQUAT, phase: KeyPhase.HOLD, label: 'X' },
  { codes: [82], intent: FpcIntent.RESET_LOOK, phase: KeyPhase.DOWN, label: 'R' },
  { codes: [67], intent: FpcIntent.CLEAR_SPIN, phase: KeyPhase.DOWN, label: 'C' },
  { codes: [80], intent: FpcIntent.PLACE_BALL, phase: KeyPhase.DOWN, label: 'P' },
  /*
   * ⚠️ `Esc`(27) 在原版里**只**出现在 inHand 子控制组的 `"80|27"` 绑定上（`P` 与 `Esc`
   * 同一个意图：退出摆位回 gaming）。主控制组（gaming）里 `Esc` 没有任何绑定，
   * 所以本工程把它单列成 `CANCEL`，由宿主自己决定「当前是不是摆位态」——
   * 不在摆位态时 `onCancel` 什么都不做，等价于原版「按了没反应」。
   */
  { codes: [27], intent: FpcIntent.CANCEL, phase: KeyPhase.DOWN, label: 'ESC' },
  { codes: [32], intent: FpcIntent.SHOT, phase: KeyPhase.DOWN, label: 'SPACE' },
  { codes: [191], intent: FpcIntent.HELP, phase: KeyPhase.DOWN, label: '/' },
  { codes: [72], intent: FpcIntent.STATUS, phase: KeyPhase.DOWN, label: 'H' },
];

/** `keyCode` → 绑定（原版 `_keyList[keyCode + ""]` 的等价物） */
export function buildKeyMap(
  bindings: readonly FpcKeyBinding[] = FPC_KEY_BINDINGS,
): Map<number, FpcKeyBinding> {
  const map = new Map<number, FpcKeyBinding>();
  for (const b of bindings) {
    for (const code of b.codes) map.set(code, b);
  }
  return map;
}

/** 一次出杆尝试的结果（用于 HUD 反馈） */
export interface ShotAttempt {
  readonly accepted: boolean;
  /** 被拒原因（中文，给 HUD 用） */
  readonly reason?: string;
}

/** 输入层与宿主的接口 */
export interface FpcInputHost {
  readonly fpc: FirstPersonController;
  /** 读母球当前状态（瞄准态的位置/注视点都要它） */
  cueBall(): CueBallState | null;
  /** 维度 B：是否轮到本人 */
  isMyTurn(): boolean;
  /** 提交出杆；返回是否被接受 */
  submitShot(): ShotAttempt;
  /** 按了 `/`（弹出帮助） */
  onHelp?(): void;
  /** 按了 `H`（左上状态面板开关） */
  onToggleStatus?(): void;
  /**
   * `P`：手中球摆位开关。
   *
   * @param shift 是否按住 `Shift`（本工程新增的**摆球编辑器**入口 `Shift+P`，原版没有）
   */
  onPlaceBall?(shift: boolean): void;
  /** `Esc`：取消摆位（只有摆位态下宿主才该有反应，理由见键表注释） */
  onCancel?(): void;
  /**
   * 是否正处在**摆位态**。
   *
   * 为 true 时本层按原版 inHand 子控制组的键表门控（见文件头那张表）：
   * 只放行绕桌 / 瞄准（退出摆位）/ 摆位 / 取消 / 帮助，其余一律无效。
   */
  isPlacing?(): boolean;
  /**
   * 现在能不能**开始俯身瞄准**。
   *
   * 原版在 `SIMULATING`（球在滚）期间整层输入是关掉的（回合状态机 `ss: READY|…`）。
   * 本工程由 `GView.canStartAiming()` 回答：球没停 / 还在播服务端录像 / 还在等结果
   * 就返回 false —— 否则会「蹲下去瞄母球**运动的起点**」（2026-11 主人实测）。
   */
  canAim?(): boolean;
  /** 俯身被拒时的提示（可选） */
  onAimBlocked?(): void;
}

export interface FpcInputOptions {
  /** 键盘事件的宿主，默认 `window` */
  keyTarget?: Window | HTMLElement;
  /** 指针事件的宿主，默认 canvas */
  pointerTarget: HTMLElement;
  host: FpcInputHost;
  bindings?: readonly FpcKeyBinding[];
}

export interface FpcInputHandle {
  /** 已按下的键码（调试/自检用） */
  readonly pressedKeys: readonly number[];
  /** 最后一条反馈（中文），供 HUD 读取 */
  readonly lastFeedback: string | null;
  /** 打印一次当前瞄准参数（自检探针用） */
  snapshot(): Record<string, number | string | boolean>;
  dispose(): void;
}

/**
 * 装好输入绑定。
 *
 * ## Alt 的处理（**逐字对应原版**）
 *
 * 原版在 `_onKeyDown` 开头就是：
 * ```js
 * if (t.altKey || t.metaKey) return t.preventDefault(), this._cancelKeyboards(0);
 * ```
 * 也就是**按住 Alt 时所有键盘按键都不触发**，Alt 只用于给指针事件加修饰。
 * 这里如实保留：按住 Alt 时键盘分支直接返回。
 */
export function installFpcInput(options: FpcInputOptions): FpcInputHandle {
  const { host, pointerTarget } = options;
  const keyTarget: Window | HTMLElement = options.keyTarget ?? window;
  const keyMap = buildKeyMap(options.bindings ?? FPC_KEY_BINDINGS);

  /** 已按下的键码（调试/自检用） */
  const pressed = new Set<number>();
  let feedback: string | null = null;

  /** 鼠标拖动状态（原版 `_pointerList.drag` 的 `_isDragging`） */
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  /** 方向键按住状态（原版 `ni._orbitDirs`） */
  const held = { left: false, right: false };

  /**
   * 进入瞄准（两处 `FpcIntent.AIM` 共用）。
   *
   * ⚠️ 必须问一句 `host.canAim()`：球还在滚的时候蹲下去，瞄准锚点用的是
   *    出杆瞬间冻住的母球位置 ⇒ 「瞄的是母球运动的起点」（2026-11 主人实测）。
   *    原版在 SIMULATING 期间整层输入是关掉的，这里等价地把门关上。
   */
  const beginAim = (): void => {
    if (host.canAim && !host.canAim()) {
      host.onAimBlocked?.();
      return;
    }
    host.fpc.setLocalState(FpcState.AIM, false, host.cueBall());
  };

  const syncOrbit = (): void => {
    host.fpc.orbit(held.left, held.right);
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    // 原版：Alt / Meta 按下时取消一切键盘处理（`_onKeyDown` 第一句）
    if (ev.altKey || ev.metaKey) {
      ev.preventDefault();
      return;
    }
    const binding = keyMap.get(ev.keyCode);
    if (!binding) return;
    ev.preventDefault();
    if (ev.repeat) return;
    pressed.add(ev.keyCode);

    /*
     * ---- 摆位态的门控（逐字对齐原版 inHand 子控制组的键表，见文件头）----
     *
     * 只有四类键有意义：绕桌（按住）/ `P` 退出 / `Esc` 取消 / `W` 退出并进瞄准。
     * 其余（出杆、站起、蹲下、复位、清塞、帮助以外的任何东西）原版根本没有绑定，
     * 这里一律**忽略**——尤其不能放行 `Space`，否则摆位时会误发杆。
     */
    if (host.isPlacing?.() === true) {
      switch (binding.intent) {
        case FpcIntent.ORBIT_LEFT:
          held.left = true;
          syncOrbit();
          return;
        case FpcIntent.ORBIT_RIGHT:
          held.right = true;
          syncOrbit();
          return;
        case FpcIntent.PLACE_BALL:
          host.onPlaceBall?.(ev.shiftKey);
          return;
        case FpcIntent.CANCEL:
          host.onCancel?.();
          return;
        case FpcIntent.AIM:
          // 原版 `"87|38"`：`SWITCH "gaming"` + `gotoState1()`
          host.onCancel?.();
          if (!host.fpc.isAiming) beginAim();
          return;
        default:
          return;
      }
    }

    switch (binding.intent) {
      case FpcIntent.ORBIT_LEFT:
        held.left = true;
        syncOrbit();
        return;
      case FpcIntent.ORBIT_RIGHT:
        held.right = true;
        syncOrbit();
        return;
      case FpcIntent.SQUAT:
        host.fpc.squatDown();
        return;
      case FpcIntent.AIM:
        // 原版 `87|38`：`t.active && t.gotoState1()`
        if (!host.fpc.isAiming) beginAim();
        return;
      case FpcIntent.STAND:
        if (host.fpc.isAiming) host.fpc.setLocalState(FpcState.STAND, false, host.cueBall());
        return;
      case FpcIntent.RESET_LOOK:
        host.fpc.resetLook();
        return;
      case FpcIntent.CLEAR_SPIN:
        // 原版 `67`：`clearStickTip(state === STATE_AIM)`
        host.fpc.clearSpin();
        feedback = '已清除杆法（Clear Spin）';
        return;
      case FpcIntent.PLACE_BALL:
        // `Shift+P` = 摆球编辑器（本工程新增；裸 `P` = 原版的手中球摆位）
        host.onPlaceBall?.(ev.shiftKey);
        return;
      case FpcIntent.CANCEL:
        // 非摆位态下原版没有这个绑定 ⇒ 什么也不做
        host.onCancel?.();
        return;
      case FpcIntent.HELP:
        host.onHelp?.();
        return;
      case FpcIntent.STATUS:
        host.onToggleStatus?.();
        return;
      case FpcIntent.SHOT: {
        if (!host.fpc.canSubmitShot(host.isMyTurn())) {
          feedback = host.fpc.isAiming
            ? host.isMyTurn()
              ? '还不能出杆（正在等待上一杆结束）'
              : '还不能出杆：现在不是你的回合'
            : '还不能出杆：先按 W 蹲下瞄准';
          return;
        }
        const res = host.submitShot();
        feedback = res.accepted ? '出杆！' : (res.reason ?? '出杆被拒绝');
        return;
      }
      default:
        return;
    }
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    pressed.delete(ev.keyCode);
    const binding = keyMap.get(ev.keyCode);
    if (!binding) return;
    switch (binding.intent) {
      case FpcIntent.ORBIT_LEFT:
        held.left = false;
        syncOrbit();
        return;
      case FpcIntent.ORBIT_RIGHT:
        held.right = false;
        syncOrbit();
        return;
      case FpcIntent.SQUAT:
        host.fpc.standUp();
        return;
      default:
        return;
    }
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    try {
      pointerTarget.setPointerCapture(ev.pointerId);
    } catch {
      /* 某些环境（如无头浏览器）不支持捕获，忽略即可 */
    }
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!dragging) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    if (dx === 0 && dy === 0) return;

    ev.preventDefault();
    // 原版 drag 分支：`i ? moveStickTip(-t, -e) : moveLookAt(.0025*t, .0025*e)`
    const alt = ev.altKey || ev.metaKey;
    if (alt) {
      if (host.fpc.isAiming) host.fpc.moveSpin(dx, dy);
      return;
    }
    host.fpc.moveLook(dx, dy);
  };

  const endDrag = (ev: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    try {
      pointerTarget.releasePointerCapture(ev.pointerId);
    } catch {
      /* 同上 */
    }
  };

  const onWheel = (ev: WheelEvent): void => {
    // 原版 wheel 分支：`i.state !== Ni.STATE_STAND && (...)` + `ss: READY`
    if (!host.fpc.isAiming) return;
    // 摆位态下原版 inHand 子控制组**没有** wheel 绑定 ⇒ 力度/仰角都不该动
    if (host.isPlacing?.() === true) {
      ev.preventDefault();
      return;
    }
    ev.preventDefault();
    const delta = normalizeWheelDelta(ev.deltaY, ev.deltaMode);
    if (ev.altKey || ev.metaKey) {
      host.fpc.addElevation(delta);
      feedback = `仰角 ${(host.fpc.currentElevation * (180 / Math.PI)).toFixed(1)}°`;
      return;
    }
    host.fpc.addPower(delta);
    feedback = `力度 ${(host.fpc.currentPower * 100).toFixed(0)}%`;
  };

  /**
   * 失焦时清掉所有按住状态。
   *
   * 原版 `Fe._onBlur` 就是 `this._cancelKeyboards(0), this._onPointerUp()`——
   * 不做这一步的话，切走标签页再回来会「一直往前走路」。
   */
  const onBlur = (): void => {
    pressed.clear();
    held.left = false;
    held.right = false;
    syncOrbit();
    host.fpc.standUp();
    dragging = false;
  };

  keyTarget.addEventListener('keydown', onKeyDown as EventListener, { passive: false });
  keyTarget.addEventListener('keyup', onKeyUp as EventListener);
  keyTarget.addEventListener('blur', onBlur);
  pointerTarget.addEventListener('pointerdown', onPointerDown);
  pointerTarget.addEventListener('pointermove', onPointerMove, { passive: false });
  pointerTarget.addEventListener('pointerup', endDrag);
  pointerTarget.addEventListener('pointercancel', endDrag);
  pointerTarget.addEventListener('wheel', onWheel, { passive: false });
  // 拖出画布再松开也要结束拖动
  keyTarget.addEventListener('pointerup', endDrag as EventListener);

  return {
    get pressedKeys(): readonly number[] {
      return [...pressed];
    },
    get lastFeedback(): string | null {
      return feedback;
    },
    snapshot(): Record<string, number | string | boolean> {
      const f = host.fpc;
      return {
        state: f.isAiming ? 'AIM' : 'STAND',
        transition: Number(f.aimTransition.toFixed(3)),
        squatting: f.isSquatting,
        eyeHeight: Number(f.eyeHeight.toFixed(4)),
        aimYawDeg: Number(((f.currentAimYaw * 180) / Math.PI).toFixed(2)),
        elevationDeg: Number(((f.currentElevation * 180) / Math.PI).toFixed(2)),
        power: Number(f.currentPower.toFixed(4)),
        sideSpin: Number(f.sideSpin.toFixed(4)),
        verticalSpin: Number(f.verticalSpin.toFixed(4)),
        isMyTurn: host.isMyTurn(),
        canShoot: f.canSubmitShot(host.isMyTurn()),
        placing: host.isPlacing?.() === true,
      };
    },
    dispose(): void {
      keyTarget.removeEventListener('keydown', onKeyDown as EventListener);
      keyTarget.removeEventListener('keyup', onKeyUp as EventListener);
      keyTarget.removeEventListener('blur', onBlur);
      pointerTarget.removeEventListener('pointerdown', onPointerDown);
      pointerTarget.removeEventListener('pointermove', onPointerMove);
      pointerTarget.removeEventListener('pointerup', endDrag);
      pointerTarget.removeEventListener('pointercancel', endDrag);
      pointerTarget.removeEventListener('wheel', onWheel);
      keyTarget.removeEventListener('pointerup', endDrag as EventListener);
    },
  };
}
