/**
 * HUD（DOM，**不引入前端框架**）。
 *
 * ## 决议依据（docs/10 §10.1 的 O1）
 *
 * > **UI 层先不引入前端框架**。原版 UI（菜单 / 难度选择 / 计分板 / 提示条）是
 * > 手写 DOM + `index.css`（15 KB），可原样复用，仅把点击事件改为发 WebSocket 消息。
 *
 * 所以这里全部用 `document.createElement`，样式放 `src/hud.css`。
 *
 * ## 文案来源：`1.chunk.js` 的 UI 模板（**逐字抄录，不自己编**）
 *
 * 底部提示条（@264493）：
 * ```html
 * <div class="shortcuts-bar">
 *   <div class="shortcut-group no-drag stand-group">
 *     <div class="shortcut-item aim-key"><span class="kb">W</span>AIM</div>
 *     <div class="shortcut-item"><span class="kb">X</span>CROUCH</div>
 *     <div class="shortcut-item pickup-key"><span class="kb">P</span>PLACE BALL</div>
 *   </div>
 *   <div class="shortcut-group no-drag aim-group">
 *     <div class="shortcut-item"><span class="kb">S</span>STAND</div>
 *     <div class="shortcut-item"><span class="kb">SPACE</span>SHOT</div>
 *     <div class="shortcut-item"><span class="kb assi-key">Alt</span><span class="plus-icon sprite"></span><span class="m-d-i sprite"></span>ADD SPIN</div>
 *     <div class="shortcut-item"><span class="kb">C</span>CLEAR SPIN</div>
 *     <div class="shortcut-item"><span class="m-w-i sprite"></span>SET POWER</div>
 *     <div class="shortcut-item"><span class="kb assi-key">Alt</span><span class="plus-icon sprite"></span><span class="m-w-i sprite"></span>ELEVATION</div>
 *   </div>
 *   <a class="more-button">...</a>
 * </div>
 * ```
 *
 * 帮助面板（@264430 起）：
 * ```html
 * <section><h3 class="subhead-section">GENERAL</h3>
 *   <section class="basic-controls-img"></section></section>
 * <section><h3 class="subhead-section">STANDING</h3>
 *   <label>AIM</label>        <span class="kb">W</span><span class="ps"> (WHEN YOUR TURN)</span>
 *   <label>CROUCH</label>     <span class="kb">X</span>
 *   <label>PLACE BALL</label> <span class="kb">P</span><span class="ps"> (WHEN BALL IN HAND)</span></section>
 * <section><h3 class="subhead-section">AIMING</h3>
 *   <label>SHOT</label>       <span class="kb">SPACE</span>
 *   <label>ADD SPIN</label>   <span class="kb assi-key">Alt</span>+&lt;mouse drag&gt;
 *   <label>CLEAR SPIN</label> <span class="kb">C</span>
 *   <label>SET POWER</label>  &lt;mouse wheel&gt;
 *   <label>ELEVATION</label>  <span class="kb assi-key">Alt</span>+&lt;mouse wheel&gt;
 *   <label>STAND</label>      <span class="kb">S</span></section>
 * ```
 *
 * ## 🔴 两处**如实标注**的资源缺口
 *
 * 1. 原版提示条里 `ADD SPIN` / `SET POWER` / `ELEVATION` 后面跟的是
 *    **精灵图图标**：`.m-d-i`（36×45，鼠标拖动）与 `.m-w-i`（17×26，鼠标滚轮），
 *    图源是 `d73140d10f68139d2e8571c275106f8d.png`（114×114 精灵图，
 *    见 `reverse/page/index.css` 的 `.sprite` 规则）。
 *    **那张图仓库里没有**（`assets/page/` 只有加载图标与海报），
 *    所以本实现改用等义文字 `MOUSE DRAG` / `MOUSE WHEEL`。
 * 2. 帮助面板的 `GENERAL` 段是一张图（`.basic-controls-img` →
 *    `55fb3a149e6ca62215283ef802a8e674.png`，455×143），同样**缺失**，
 *    这里用一张同义的文字表代替（内容取自同一份键表）。
 *
 * `assets/texture/rgbnt.png` 与 HUD **无关**：它在 `1.chunk.js`、`0.chunk.js`、
 * `reverse/page/*` 里**一次都没有被引用**（已用全串搜索确认），是未被使用的遗留资源。
 */

import { FPC_TUNING, FpcState, type FpcStateValue } from './fpc.js';
import type { MatchPhaseValue } from './localMatch.js';

/** HUD 每帧要显示的全部状态 */
export interface HudState {
  /**
   * HUD 整体是否可见。
   *
   * ⚠️ 观察相机（`CameraMode.OBSERVER`）下**隐藏** HUD，两个理由：
   * 1. 观察模式就是「检查画面」用的，不该被 UI 挡住；
   * 2. 🔴 **`tools/sample_colors.py` 的定量比对会失效**——
   *    `tools/smoke_render.py` 的 `#render-canvas` 截图是「页面按元素框裁剪」，
   *    叠在画布上的 HUD 会一起被拍进去；而计分条的橙色底
   *    `rgba(255,174,47,.9)` 正好落进 `sample_colors.py` 的 `wood` 分类
   *    （`r > g*1.15 && g >= b && r > 60`），会把「木框变亮了」这种**假退化**报出来。
   */
  readonly visible: boolean;
  /** 维度 A：站 / 蹲 */
  readonly fpcState: FpcStateValue;
  /** 是否按住蹲下键 */
  readonly squatted: boolean;
  /** 力度 0..1 */
  readonly power: number;
  /** 左右塞 −1..1 */
  readonly sideSpin: number;
  /** 高低杆 −1..1 */
  readonly verticalSpin: number;
  /** 仰角（度） */
  readonly elevationDeg: number;
  /** 维度 B：是否轮到本人 */
  readonly isMyTurn: boolean;
  /**
   * 维度 B 的**模式**：`true` = 本地热座（谁轮到现在，本地就操控谁）。
   *
   * `TURN` 那一行的文案由它决定：
   * - 热座：`轮到 P2（本地热座）`——绝不能显示 `WAITING`，那会让主人以为卡住了；
   * - 固定座位（联机）：`YOURS (P1)` / `WAITING (P2)`。
   */
  readonly hotseat: boolean;
  /** 是否正处在母球摆位态（`P`）或摆球编辑态（`Shift+P`） */
  readonly placing: boolean;
  /** 是否可以出杆（= AIM && MY_TURN && READY） */
  readonly canShoot: boolean;
  /** 对局阶段 */
  readonly phase: MatchPhaseValue;
  /** 当前目标球描述（中文，来自 `ballOnNumbers`） */
  readonly ballOnText: string;
  /** 双方比分 */
  readonly scores: readonly [number, number];
  /** 当前单杆得分 */
  readonly currentBreak: number;
  /** 当前击球方（0/1） */
  readonly playerIndex: number;
  /** 我的座位 */
  readonly mySeat: number;
  /** 母球是否手中球 */
  readonly inHand: boolean;
  /** 一行提示（最近一杆判罚 / 犯规 / 操作反馈） */
  readonly message: string | null;
  /** 提示条标题（原版 `.success-copy` 那行；为空表示只有正文） */
  readonly messageTitle?: string | null;
  /** 提示的语气 */
  readonly messageKind: 'info' | 'warn' | 'error' | 'success';
}

/**
 * `.spin-pad` **内容区**的内切圆半径（px）。
 *
 * `hud.css` 是 `.spin-pad { width: 24px; height: 24px; border: 1px solid … }`，
 * 而 `index.html` 有全局 `* { box-sizing: border-box }`（@21）
 * ⇒ 24px 是**含边框**的外框，内容区只有 24 − 2×1 = **22×22**；
 * 绝对定位的 `.spin-dot` 的包含块正是这个 22×22 的 padding box
 * ⇒ **圆心在 (11, 11)**、内切圆半径 11。
 *
 * ⚠️ 旧实现写死 `8 + spin*7`：圆心偏了 3px（**不加塞时点也不在圆心**），
 *    半径系数也把 0.6 的比例拍成了 7。
 */
export const SPIN_PAD_RADIUS = 11;

/**
 * 塞位图圆点的**唯一**映射：归一化塞位 → `.spin-dot` 的 `left` / `top`（px）。
 *
 * 输入口径与 `fpc.spinOffsetFromLocal()` / `ShotParams` **完全一致**：
 * `x > 0` = 右塞 = 画面右侧，`y > 0` = 高杆 = 画面**上**方
 * ⇒ 圆点与画面杆头**同源同向**，不可能再各偏一边。
 *
 * ## 为什么满塞落在半径的 0.6 处，而不是圆周上
 *
 * 这个圆盘画的是**整颗母球**（内切圆 = 球半径 `R`），而画面上杆头能偏离球心的
 * 上限是 `maxTipOffset = 0.6·R`（原版 `_cachedProps.maxTipOffset`，见
 * `fpc.ts` 的 `maxTipOffset()`）⇒ 满塞（`|spin| = 1`）对应圆盘半径的 `0.6`。
 * 比例直接取 `FPC_TUNING.spinMaxOffsetFactor`，不留第二处硬编码
 * —— 「两处各写一份」正是旧圆点跑偏的温床。
 *
 * `.spin-dot` 自带 `margin: -2.5px 0 0 -2.5px` ⇒ `left` / `top` 即点的**中心**。
 */
export function spinDotOffset(spin: { readonly x: number; readonly y: number }): {
  readonly left: number;
  readonly top: number;
} {
  const r = SPIN_PAD_RADIUS * FPC_TUNING.spinMaxOffsetFactor;
  return {
    left: SPIN_PAD_RADIUS + spin.x * r,
    top: SPIN_PAD_RADIUS - spin.y * r,
  };
}

/**
 * 锁存后的「塞位显示」。
 *
 * `rawSide` / `rawVertical` 是**玩家原始拖动值**（`fpc.sideSpin/verticalSpin`），
 * `side` / `vertical` 是**真正显示给玩家的值**（拖动那一刻按当时几何换算出来的）。
 */
export interface LatchedSpin {
  readonly rawSide: number;
  readonly rawVertical: number;
  readonly side: number;
  readonly vertical: number;
}

/**
 * 塞位图的**锁存器**：只有原始拖动值变了才重新取一次"实际塞位"，否则沿用旧值。
 *
 * 🔴 2026-11 主人两次反馈的折中：
 * 1. 「贴库时显示低杆、但实际打不出低杆」⇒ 显示值要取**物理真正打到的点**
 *    （`fpc.effectiveSpinFromKiss()`）；
 * 2. 「圆点会随母球移动一直动态改变」⇒ 不能每帧都按当前几何重算，
 *    否则瞄准/走位一动圆点就漂 —— 而玩家关心的只是**自己刚才施加的那一杆**。
 *
 * 于是：**边沿触发**。原始拖动值不变 ⇒ 返回上一次的锁存结果（圆点静止）；
 * 变了（拖塞 / 清塞 / 复位）⇒ 用这一帧的 `measured` 重新锁存。
 *
 * @param prev     上一次的锁存结果（`null` = 还没有）
 * @param rawSide  当前原始横向塞（−1..1，正 = 右塞）
 * @param rawVertical 当前原始纵向塞（−1..1，正 = 高杆）
 * @param measured 这一帧按几何换算出的"实际塞"；没有杆（站立态）时传 `null` ⇒ 用原始值
 */
export function latchSpin(
  prev: LatchedSpin | null,
  rawSide: number,
  rawVertical: number,
  measured: { readonly side: number; readonly vertical: number } | null,
): LatchedSpin {
  if (prev && prev.rawSide === rawSide && prev.rawVertical === rawVertical) return prev;
  return {
    rawSide,
    rawVertical,
    side: measured?.side ?? rawSide,
    vertical: measured?.vertical ?? rawVertical,
  };
}

/** 提示条的两种分组（对应原版 CSS 的 `.stand-group` / `.aim-group`） */
export type ShortcutGroup = 'stand' | 'aim';

/** 直接抄自 `1.chunk.js` 提示条的条目 */
export interface ShortcutSpec {
  /** 键帽文字（`<span class="kb">` 里的内容） */
  readonly key: string;
  /** 说明文字 */
  readonly label: string;
  /** 是否 `Alt` + 鼠标的组合键（原版是 `kb assi-key` + 加号 + 图标） */
  readonly plus?: boolean;
  /** 组合键里鼠标部分的文字（替代缺失的精灵图图标） */
  readonly mouse?: string;
  /** 原版 `.ps` 小字补充说明（如 `WHEN YOUR TURN`） */
  readonly hint?: string;
}

/** 站立分组（原版 `shortcuts-bar` 的 `stand-group`，逐字） */
export const STAND_SHORTCUTS: readonly ShortcutSpec[] = [
  { key: 'W', label: 'AIM' },
  { key: 'X', label: 'CROUCH' },
  { key: 'P', label: 'PLACE BALL' },
];

/** 瞄准分组（原版 `shortcuts-bar` 的 `aim-group`，逐字） */
export const AIM_SHORTCUTS: readonly ShortcutSpec[] = [
  { key: 'S', label: 'STAND' },
  { key: 'SPACE', label: 'SHOT' },
  { key: 'Alt', label: 'ADD SPIN', plus: true, mouse: 'MOUSE DRAG' },
  { key: 'C', label: 'CLEAR SPIN' },
  { key: '', label: 'SET POWER', mouse: 'MOUSE WHEEL' },
  { key: 'Alt', label: 'ELEVATION', plus: true, mouse: 'MOUSE WHEEL' },
];

/** 帮助面板（原版 `controlsGuideBox` 的结构与文案） */
export const HELP_SECTIONS: readonly {
  readonly title: string;
  readonly rows: readonly ShortcutSpec[];
  /** 该段是否插入原版的控件示意图（`basic-controls-img`） */
  readonly image?: boolean;
}[] = [
  // 原版顺序：GENERAL（含示意图）在前
  {
    title: 'GENERAL',
    image: true,
    rows: [
      { key: '/', label: 'SHOW / HIDE THIS GUIDE' },
      { key: 'O', label: 'SETTINGS' },
      { key: 'ESC', label: 'PAUSE MENU', hint: ' (THIS BUILD)' },
      { key: 'H', label: 'STATE PANEL', hint: ' (THIS BUILD)' },
      { key: 'V', label: 'OBSERVER CAMERA', hint: ' (THIS BUILD)' },
      { key: '', label: 'REPLAY LAST SHOT', hint: ' (◀ BUTTON, TOP-RIGHT)' },
    ],
  },
  {
    title: 'STANDING',
    rows: [
      { key: 'W', label: 'AIM', hint: ' (WHEN YOUR TURN)' },
      { key: 'X', label: 'CROUCH', hint: ' (HOLD)' },
      { key: 'P', label: 'PLACE BALL', hint: ' (WHEN BALL IN HAND)' },
      { key: 'A / D', label: 'WALK AROUND THE TABLE' },
      { key: 'Shift + P', label: 'BALL EDITOR', hint: ' (THIS BUILD)' },
    ],
  },
  {
    title: 'AIMING',
    rows: [
      { key: 'S', label: 'STAND' },
      { key: 'SPACE', label: 'SHOT' },
      { key: 'Alt', label: 'ADD SPIN', plus: true, mouse: 'MOUSE DRAG' },
      { key: 'C', label: 'CLEAR SPIN' },
      { key: '', label: 'SET POWER', mouse: 'MOUSE WHEEL' },
      { key: 'Alt', label: 'ELEVATION', plus: true, mouse: 'MOUSE WHEEL' },
      { key: 'R', label: 'RESET LOOK' },
      { key: 'C', label: 'REPLAY CAMERA', hint: ' (IN REPLAY)' },
    ],
  },
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 渲染一个键位组合（键帽 + 加号 + 鼠标图标文字） */
function shortcutItem(spec: ShortcutSpec): HTMLElement {
  const item = el('div', 'shortcut-item');
  if (spec.key) {
    const kb = el('span', spec.plus ? 'kb assi-key' : 'kb', spec.key);
    item.appendChild(kb);
  }
  // `+` 与鼠标图标都用原版那张精灵图（`ui-sprite.png`）的切片
  if (spec.plus) item.appendChild(el('span', 'plus-icon sprite-icon'));
  if (spec.mouse) {
    item.appendChild(el('span', 'mouse-icon sprite-icon'));
    item.appendChild(document.createTextNode(spec.mouse));
  }
  item.appendChild(document.createTextNode(spec.label));
  // 原版 `.ps`：键位后面的小字说明（`.75em / #4e4e4e`）
  if (spec.hint) item.appendChild(el('span', 'ps', spec.hint));
  return item;
}

/**
 * 游戏 HUD。
 *
 * ⚠️ 它**只读**状态、只写 DOM；不认识 `World`、也不认识 Babylon。
 *    状态由 `gview.ts` 每帧灌进来（`update(state)`）。
 */
/**
 * `ballOn` 文案 → 原版球色图集帧号（`ball-on-snooker.png` 每帧 20 px）。
 *
 * ⚠️ 帧顺序是按原版 CSS 里 `.b-2 / .b-4 …` 的位移推出来的（20 px 一帧），
 *    若换图集需同步这里与 `hud.css` 的 `background-size`。
 */
const BALL_ON_FRAME: Record<string, number> = {
  红球: 0,
  黄球: 1,
  绿球: 2,
  棕球: 3,
  蓝球: 4,
  粉球: 5,
  黑球: 6,
};

export class GameHud {
  private readonly root: HTMLElement;
  private readonly shortcutsBar: HTMLElement;
  private readonly standGroup: HTMLElement;
  private readonly aimGroup: HTMLElement;
  private readonly statusBox: HTMLElement;

  /** 状态面板是否可见（默认 false，见 `toggleStatus()`） */
  private statusVisible = false;
  private readonly scoreBar: HTMLElement;
  private readonly powerFill: HTMLElement;
  private readonly powerText: HTMLElement;
  private readonly spinDot: HTMLElement;
  private readonly spinPad: HTMLElement;
  private readonly stateText: HTMLElement;
  private readonly turnText: HTMLElement;
  private readonly ballOnText: HTMLElement;
  private readonly elevationText: HTMLElement;
  private readonly messageBox: HTMLElement;
  private readonly shade: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly replayButton: HTMLButtonElement;

  /** 点击暂停按钮的回调（`main.ts` 注入：回主菜单） */
  private onPause: (() => void) | null = null;

  /** 点击回放按钮的回调（`main.ts` 注入：回放最近一杆） */
  private onReplay: (() => void) | null = null;
  private readonly messageTitleEl: HTMLElement;
  private readonly messageBodyEl: HTMLElement;
  private readonly helpBox: HTMLElement;

  private helpVisible = false;
  /** 上一次提示的语气，避免每帧重设 class */
  private lastMessageKind: HudState['messageKind'] | null = null;
  private lastMessage: string | null = null;
  private lastMessageTitle: string | null = null;

  constructor(root?: HTMLElement | null) {
    this.root = root ?? document.querySelector<HTMLElement>('#hud') ?? document.body;
    this.root.classList.add('pcol-hud');

    /*
     * ⚠️ 屏幕中心的准星（`+`）**已移除**（主人 2026-11 的要求）。
     *
     * 原版也没有中心准星：`gunsight` 是 `table2d` 批处理里贴在**台面**上的
     * 几段平面（母球路线 / 幽灵球 / 目标球路线），瞄准信息全部画在台面上，
     * 屏幕上没有任何十字标记。见 `view/aimOverlay.ts` 文件头。
     */

    // ---- 计分条（原版 `.score-container`：左右对称两块） ----
    this.scoreBar = el('div', 'pcol-scorebar score-container');
    this.root.appendChild(this.scoreBar);

    // ---- 状态面板（左下） ----
    this.statusBox = el('div', 'pcol-status');
    const mkRow = (label: string): HTMLElement => {
      const row = el('div', 'row');
      row.appendChild(el('span', 'label', label));
      const value = el('span', 'value');
      row.appendChild(value);
      this.statusBox.appendChild(row);
      return value;
    };
    this.stateText = mkRow('STATE');
    this.turnText = mkRow('TURN');
    this.ballOnText = mkRow('BALL ON');
    this.elevationText = mkRow('ELEVATION');

    // 力度条
    const pwRow = el('div', 'row bar-row');
    pwRow.appendChild(el('span', 'label', 'POWER'));
    const track = el('div', 'power-track');
    this.powerFill = el('i', 'power-fill');
    track.appendChild(this.powerFill);
    pwRow.appendChild(track);
    this.powerText = el('span', 'value', '0%');
    pwRow.appendChild(this.powerText);
    this.statusBox.appendChild(pwRow);

    // 杆法盘（一个小圆 + 一个点）
    const spinRow = el('div', 'row bar-row');
    spinRow.appendChild(el('span', 'label', 'SPIN'));
    this.spinPad = el('div', 'spin-pad');
    this.spinDot = el('i', 'spin-dot');
    this.spinPad.appendChild(this.spinDot);
    spinRow.appendChild(this.spinPad);
    spinRow.appendChild(el('span', 'value spin-hint', 'Alt+DRAG · C=CLEAR'));
    this.statusBox.appendChild(spinRow);

    /*
     * 原版没有这块面板（只有计分条 + 快捷键条 + 消息），常驻会明显"不像原版"。
     * 默认隐藏，按 `H` 调出（`toggleStatus()`；键位在 `main.ts` 装配）。
     */
    this.statusBox.classList.add('is-hidden');
    this.root.appendChild(this.statusBox);

    // ---- 提示条（右下） ----
    this.shortcutsBar = el('div', 'shortcuts-bar');
    this.standGroup = el('div', 'shortcut-group no-drag stand-group');
    for (const s of STAND_SHORTCUTS) this.standGroup.appendChild(shortcutItem(s));
    this.aimGroup = el('div', 'shortcut-group no-drag aim-group');
    for (const s of AIM_SHORTCUTS) this.aimGroup.appendChild(shortcutItem(s));
    this.shortcutsBar.appendChild(this.standGroup);
    this.shortcutsBar.appendChild(this.aimGroup);
    const more = el('a', 'more-button', '...');
    more.addEventListener('click', () => this.toggleHelp());
    this.shortcutsBar.appendChild(more);
    this.root.appendChild(this.shortcutsBar);

    /*
     * ---- 提示条（原版 `.message-box`：绿色/橙色**标题** + 说明正文）----
     *
     * 原版是 `MESSAGE(id, title, body, kind)`，标题用 `.success-copy`（#093）等配色，
     * 正文里还夹 `<span class="kb">ESC</span>` 键帽。我们拆成两行，正文保持纯文本。
     */
    /*
     * ---- 底部渐隐条（原版 `#game-shade`）----
     * 底部 80px 的渐变图，横向拉伸；挡住台面与 HUD 的交界。
     */
    this.shade = el('div', 'pcol-shade');
    this.root.appendChild(this.shade);

    /*
     * ---- 暂停按钮（原版 `.pause-button`：40x40 底 + 图集 `.pause-icon`）----
     * 原版点它进暂停盒子；我们点它回主菜单（等价入口），并支持 `ESC`。
     */
    this.pauseButton = el('button', 'pause-button');
    this.pauseButton.type = 'button';
    this.pauseButton.appendChild(el('i', 'pause-icon sprite'));
    this.pauseButton.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.onPause?.();
    });
    this.root.appendChild(this.pauseButton);

    /*
     * ---- 回放按钮（原版同样放在暂停按钮旁边，图标取图集 `.replay-icon`）----
     * 位置由 CSS 放在暂停按钮正下方（`top: 118px`）。
     */
    this.replayButton = el('button', 'replay-button');
    this.replayButton.type = 'button';
    this.replayButton.title = 'REPLAY LAST SHOT';
    this.replayButton.appendChild(el('i', 'replay-icon sprite-icon'));
    this.replayButton.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.onReplay?.();
    });
    this.root.appendChild(this.replayButton);

    this.messageBox = el('div', 'pcol-message message-box');
    this.messageTitleEl = el('h3', 'msg-title');
    this.messageBodyEl = el('div', 'msg-body');
    this.messageBox.appendChild(this.messageTitleEl);
    this.messageBox.appendChild(this.messageBodyEl);
    this.root.appendChild(this.messageBox);

    // ---- 帮助面板 ----
    this.helpBox = el('div', 'pcol-help hidden');
    const head = el('h3', 'head', 'CONTROLS');
    this.helpBox.appendChild(head);
    for (const section of HELP_SECTIONS) {
      this.helpBox.appendChild(el('h4', 'subhead-section', section.title));
      // GENERAL 段在原版是一张 455×143 的控件示意图（`basic-controls-img`）
      if (section.image) this.helpBox.appendChild(el('div', 'basic-controls-img'));
      for (const row of section.rows) {
        // 原版 `ali-ms46`：标签 40%（右对齐）、内容 60%（左内边距 15%）
        const line = el('div', 'flex-section ss-s ali-ms46');
        line.appendChild(el('label', '', row.label));
        line.appendChild(shortcutItem({ ...row, label: '' }));
        this.helpBox.appendChild(line);
      }
    }
    this.helpBox.appendChild(
      el(
        'p',
        'footnote',
        '鼠标拖动图标与 GENERAL 示意图在原版是两张 PNG 精灵图，本仓库未抓到（assets/page/ 只有加载图标与海报），此处用等义文字代替。',
      ),
    );
    this.root.appendChild(this.helpBox);
  }

  /** 注入暂停按钮的行为（`main.ts` 里回主菜单） */
  setPauseHandler(handler: (() => void) | null): void {
    this.onPause = handler;
  }

  /** 注入回放按钮的行为（`main.ts` 里回放最近一杆） */
  setReplayHandler(handler: (() => void) | null): void {
    this.onReplay = handler;
  }

  /** 状态面板开关（`H`）。原版没有这块，所以默认关闭。 */
  toggleStatus(): void {
    this.statusVisible = !this.statusVisible;
    this.statusBox.classList.toggle('is-hidden', !this.statusVisible);
  }

  /** 帮助面板开关（`/` 键与提示条右端的 `...`） */
  toggleHelp(): void {
    this.helpVisible = !this.helpVisible;
    this.helpBox.classList.toggle('hidden', !this.helpVisible);
  }

  /** 每帧刷新。**只在值真的变了才写 DOM**，避免无谓的重排。 */
  update(state: HudState): void {
    // ---- 整体显隐（观察相机下隐藏，理由见 HudState.visible）----
    this.root.classList.toggle('pcol-hud-hidden', !state.visible);

    // ---- 提示条分组（原版 `allowAim()` 切换的就是这两组的可见性） ----
    const aiming = state.fpcState === FpcState.AIM;
    this.standGroup.classList.toggle('hidden', aiming);
    this.aimGroup.classList.toggle('hidden', !aiming);

    // ---- 状态 ----
    //
    // ⚠️ `PLACING` 必须在最前面：摆位态下 FPC 已经被强制站直（原版 `gotoState0()`），
    //    继续显示 `STAND` 会让人以为「按 P 没反应」。
    this.stateText.textContent = state.placing
      ? 'PLACING BALL'
      : aiming
        ? state.squatted
          ? 'AIM (CROUCHING)'
          : 'AIM'
        : state.squatted
          ? 'STAND (CROUCHING)'
          : 'STAND';
    this.stateText.classList.toggle('ok', state.canShoot);

    /*
     * ---- TURN：说清「现在轮到谁」 ----
     *
     * 🔴 热座模式下**绝不显示 WAITING**：单机就是「谁在台上，本地就操控谁」，
     *    显示 WAITING 会让主人以为卡住了（这就是问题 1 的表象）。
     */
    if (state.hotseat) {
      this.turnText.textContent =
        state.phase === 0
          ? `轮到 P${state.playerIndex + 1}（本地热座）`
          : `P${state.playerIndex + 1} 击球中（本地热座）`;
    } else {
      this.turnText.textContent = state.isMyTurn
        ? state.phase === 0
          ? `YOURS (P${state.playerIndex + 1})`
          : 'YOURS — BALLS ROLLING'
        : `WAITING (P${state.playerIndex + 1})`;
    }
    this.turnText.classList.toggle('ok', state.isMyTurn);
    this.ballOnText.textContent = `${state.ballOnText}${state.inHand ? ' · IN HAND' : ''}`;
    this.elevationText.textContent = `${state.elevationDeg.toFixed(1)}°`;

    // ---- 力度 ----
    const pct = Math.round(state.power * 100);
    this.powerFill.style.width = `${pct}%`;
    this.powerText.textContent = `${pct}%`;

    /*
     * ---- 杆法（塞位图）----
     *
     * 🔴 圆点位置由 `spinDotOffset()` 统一算：它的输入口径与 `fpc.sideSpin` /
     *    `fpc.spinTipLocal` / `ShotParams` 同源（右 = +x、上 = +y），
     *    几何常量也在那里说明（圆心 12、半径比例 0.6）。
     */
    const dot = spinDotOffset({ x: state.sideSpin, y: state.verticalSpin });
    this.spinDot.style.left = `${dot.left}px`;
    this.spinDot.style.top = `${dot.top}px`;
    this.spinPad.classList.toggle('active', state.sideSpin !== 0 || state.verticalSpin !== 0);

    // ---- 计分 ----
    this.scoreBar.replaceChildren(
      this.playerPlate('left', 0, state),
      this.playerPlate('right', 1, state),
    );

    // ---- 消息 ----
    if (
      state.message !== this.lastMessage ||
      state.messageKind !== this.lastMessageKind ||
      (state.messageTitle ?? null) !== this.lastMessageTitle
    ) {
      this.lastMessage = state.message;
      this.lastMessageKind = state.messageKind;
      this.lastMessageTitle = state.messageTitle ?? null;
      const title = state.messageTitle ?? '';
      this.messageTitleEl.textContent = title;
      this.messageTitleEl.classList.toggle('hidden', title === '');
      this.messageBodyEl.textContent = state.message ?? '';
      this.messageBox.className = `pcol-message message-box ${state.messageKind}`;
      this.messageBox.classList.toggle('hidden', !state.message && title === '');
    }
  }

  /**
   * 一侧记分牌（原版 `.score-container > .left / .right`）：
   * `head`（玩家名）→ `ball-on-icon`（球色圆点）→ `brk-label`/`brk`（单杆分）→ `pts`（总分红块）。
   */
  private playerPlate(side: 'left' | 'right', index: number, state: HudState): HTMLElement {
    const plate = el('div', side);
    plate.classList.toggle('active', index === state.playerIndex);

    const isMe = state.hotseat ? index === state.playerIndex : index === state.mySeat;
    const name = el('h2', 'head');
    name.appendChild(el('span', 'name', `P${index + 1}`));
    if (isMe) name.appendChild(el('i', 'ps', ' (YOU)'));
    plate.appendChild(name);

    /*
     * 球色圆点：**只画在当前该击球那一侧**（原版 `.ball-on-icon` 是"谁在打谁显示"）。
     * 图集帧号见 `BALL_ON_FRAME`（每帧 20 px）。
     */
    const icon = el('div', 'ball-on-icon snooker');
    const frame = BALL_ON_FRAME[state.ballOnText] ?? 0;
    icon.style.backgroundPositionY = `${-20 * frame}px`;
    const showIcon = Boolean(state.ballOnText) && index === state.playerIndex;
    icon.classList.toggle('is-hidden', !showIcon);
    plate.appendChild(icon);

    plate.appendChild(el('div', 'brk-label', 'BRK'));
    plate.appendChild(el('div', 'brk', String(state.currentBreak)));
    plate.appendChild(el('div', 'pts', String(state.scores[index] ?? 0)));

    // 手中球徽标只在"轮到的人有手中球"时出现（`inHand` 已按轮次过滤）
    if (state.inHand && index === state.playerIndex) {
      plate.appendChild(el('div', 'in-hand', 'BALL IN HAND'));
    }
    return plate;
  }

  dispose(): void {
    this.root.replaceChildren();
    this.root.classList.remove('pcol-hud');
  }
}
