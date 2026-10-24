/**
 * 进场主菜单（原版 `.game-side-menu` + `.side-button`）。
 *
 * ──────────────────────────────────────────────────────────── 原版是什么
 *
 * ```css
 * .game-side-menu { position:absolute; top:20%; left:0; width:0 }
 * .game-side-menu > :not(:last-child) { margin-bottom:1.5rem }
 * .side-button { text-align:left; cursor:pointer; padding:8px 16px 8px 48px }
 * ```
 *
 * 也就是**贴着左侧、垂直位置 20%** 的一列黑底按钮；点击后把选择抛给控制器
 * （原版 `hmMainMenu` 的 `clickedIndex` → `CHANGE_CONTROLLER`）。
 * 它**不会**开场就出现：入场飞行动效补间完成后才 `activate()`。
 *
 * ──────────────────────────────────────────────────────────── 我们怎么做
 *
 * 同样的结构（左侧 20%、黑底条、1.5rem 间距），条目按本工程的实际模式给出：
 * `SINGLE PLAY`（本地热座）、`ONLINE`（联机说明）、`PRACTICE`（练习/摆球）、
 * `ABOUT`（版权说明）、`SETTINGS`（`O` 同款设置面板）。
 *
 * 菜单是**纯 DOM 覆盖层**，只负责"被点了哪个"，具体行为由 `main.ts` 注入。
 */

export const HOME_MENU_ID = 'pcol-home-menu';

/** 菜单项 id（外部按这个分发行为） */
export type HomeMenuItemId = 'single' | 'online' | 'practice' | 'about' | 'settings';

export const HOME_MENU_ITEMS: readonly { id: HomeMenuItemId; label: string }[] = [
  { id: 'single', label: 'SINGLE PLAY' },
  { id: 'practice', label: 'PRACTICE' },
  { id: 'online', label: 'ONLINE' },
  { id: 'settings', label: 'SETTINGS' },
  { id: 'about', label: 'ABOUT' },
];

const STYLE_ID = `${HOME_MENU_ID}-style`;
const STYLE_TEXT = `
/*
 * 视觉语言与 HUD 同族（原版 reverse/page/index.css 的口径）：
 * 左侧、黑底条、阶梯宽度、右对齐文字。
 *
 * 入场动画：相机停稳后，五个选项**从上到下依次弹出**（每条间隔 80 ms）。
 */
#${HOME_MENU_ID} {
  position: absolute; top: 17%; left: 0; z-index: 40;
  display: flex; flex-direction: column;
  pointer-events: auto;
  font-family: 'Saira ExtraCondensed ExCond', 'Saira ExtraCondensed', 'Open Sans', system-ui, sans-serif;
  transition: opacity 0.45s ease-out;
}
#${HOME_MENU_ID}.is-hidden { opacity: 0; pointer-events: none; }
#${HOME_MENU_ID} .item {
  display: flex; align-items: center;
  text-align: left; cursor: pointer;
  /*
   * 尺寸口径（主人要求「更高、更长、更粗、大气」）：
   * 原版 .side-button{padding:8px 16px 8px 48px} + .ss-xl{height/line-height:56px;
   * font-size:1.8rem} = 72 px 高；这里放大到 **96 px 高 / 2.6rem 字号 / 最小 380 px 宽**，
   * 配合 Saira ExtraCondensed ExCond（Bold）与轻微描边，得到原版那种厚重的黑条观感。
   */
  /* 文字**右对齐**（贴着条子的右缘），左侧只留一点安全边距 */
  padding: 6px 44px 6px 16px;
  justify-content: flex-end;
  text-align: right;
  height: 72px;
  line-height: 72px;
  background: rgba(15, 13, 5, 0.9);
  color: #d5d5d5;
  /* 原版的字"快把选项卡顶满"：3.8rem（60.8 px）配 72 px 行高 */
  font-size: 3.8rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  /* 内置字体最粗只到 Bold，再用极细描边加厚，避免"发虚" */
  -webkit-text-stroke: 0.4px currentColor;
  paint-order: stroke fill;
  text-transform: uppercase;
  user-select: none;
  border: 0;
  font-family: inherit;
}
#${HOME_MENU_ID} .item:not(:last-child) { margin-bottom: 1.75rem; }

/* 逐条弹出：从左侧滑入 + 淡入，间隔 80 ms */
#${HOME_MENU_ID}.is-entering .item {
  opacity: 0;
  animation: pcol-item-in 0.42s cubic-bezier(0.2, 0.7, 0.2, 1) forwards;
}
#${HOME_MENU_ID}.is-entering .item:nth-child(1) { animation-delay: 0ms; }
#${HOME_MENU_ID}.is-entering .item:nth-child(2) { animation-delay: 80ms; }
#${HOME_MENU_ID}.is-entering .item:nth-child(3) { animation-delay: 160ms; }
#${HOME_MENU_ID}.is-entering .item:nth-child(4) { animation-delay: 240ms; }
#${HOME_MENU_ID}.is-entering .item:nth-child(5) { animation-delay: 320ms; }

@keyframes pcol-item-in {
  from {
    opacity: 0;
    transform: translateX(-18px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/*
 * 阶梯状（原版的观感）：**第 1 项最长，往下逐级缩短**。
 * 每级收 30 px，文字始终左对齐，所以右边形成一条斜边。
 */
#${HOME_MENU_ID} .item:nth-child(1) { width: 366px; }
#${HOME_MENU_ID} .item:nth-child(2) { width: 336px; }
#${HOME_MENU_ID} .item:nth-child(3) { width: 306px; }
#${HOME_MENU_ID} .item:nth-child(4) { width: 276px; }
#${HOME_MENU_ID} .item:nth-child(5) { width: 246px; }
#${HOME_MENU_ID} .item:hover,
#${HOME_MENU_ID} .item:focus-visible {
  background: rgba(255, 174, 47, 0.92);
  color: #000;
  -webkit-text-stroke-color: #000;
  outline: none;
}
`;

export interface HomeMenuOptions {
  /** 宿主元素（一般是 HUD 的根或 `body`） */
  readonly host: HTMLElement;
  /** 点击某一项 */
  readonly onSelect: (id: HomeMenuItemId) => void;
  /** 初始是否可见（默认隐藏，等入场动效完成再显示） */
  readonly visible?: boolean;
}

export interface HomeMenuHandle {
  show(): void;
  hide(): void;
  readonly visible: boolean;
  /** 探针：当前菜单项文字（E2E 用） */
  readonly labels: readonly string[];
  dispose(): void;
}

export function createHomeMenu(options: HomeMenuOptions): HomeMenuHandle {
  const { host, onSelect } = options;

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    document.head.appendChild(style);
  }

  const root = document.createElement('div');
  root.id = HOME_MENU_ID;
  root.classList.toggle('is-hidden', options.visible !== true);

  const labels: string[] = [];
  for (const item of HOME_MENU_ITEMS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'item';
    btn.dataset.item = item.id;
    const text = document.createElement('span');
    text.textContent = item.label;
    btn.appendChild(text);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onSelect(item.id);
    });
    root.appendChild(btn);
    labels.push(item.label);
  }

  host.appendChild(root);

  let visible = options.visible === true;

  /** 重新播放"逐条弹出"（先摘类 + 强制重排，否则同一元素不会重启动画） */
  const replayEnterAnimation = (): void => {
    root.classList.remove('is-entering');
    void root.offsetWidth;
    root.classList.add('is-entering');
  };

  const sync = (): void => {
    root.classList.toggle('is-hidden', !visible);
    if (visible) replayEnterAnimation();
  };
  sync();

  return {
    get visible() {
      return visible;
    },
    get labels() {
      return labels;
    },
    show(): void {
      visible = true;
      sync();
    },
    hide(): void {
      visible = false;
      sync();
    },
    dispose(): void {
      root.remove();
    },
  };
}

/**
 * ABOUT 盒子（原版 `.about-box`：标题 + 正文 + 关闭按钮）。
 *
 * 复用设置面板的视觉语言（近黑暖底 / 方角 / 橙色强调 / 窄体大写标题），
 * 内容是本工程的来源与使用限制。
 */
const ABOUT_ID = 'pcol-about';
const ABOUT_STYLE_ID = `${ABOUT_ID}-style`;
const ABOUT_STYLE = `
#${ABOUT_ID} {
  position: fixed; inset: 0; z-index: 9100;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.62);
  font-family: 'Open Sans', system-ui, 'Microsoft YaHei', sans-serif;
  color: #d5d5d5; font-size: 13px; line-height: 1.7;
  -webkit-font-smoothing: antialiased;
}
#${ABOUT_ID}.is-hidden { display: none; }
#${ABOUT_ID} .box {
  width: min(620px, 92vw); max-height: 80vh; overflow: auto;
  background: rgba(15, 13, 5, 0.96);
  border: 1px solid rgba(255, 174, 47, 0.22);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.6);
  padding: 14px 2.5rem 16px;
}
#${ABOUT_ID} h2 {
  margin: 0 0 8px;
  font-family: 'Saira ExtraCondensed', 'Open Sans', system-ui, sans-serif;
  font-size: 1.6rem; font-weight: 700; letter-spacing: 0.08em;
  text-transform: uppercase;
}
#${ABOUT_ID} p { margin: 0 0 8px; color: #b2b2b2; }
#${ABOUT_ID} .dim { color: #8a8a8a; font-size: 12px; }
#${ABOUT_ID} .foot {
  display: flex; justify-content: flex-end;
  margin-top: 12px; padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
#${ABOUT_ID} .close-icon-button {
  position: absolute; top: 8px; right: 10px;
  width: 34px; height: 34px;
  display: flex; align-items: center; justify-content: center;
  padding: 0; border: 0; background: transparent; cursor: pointer;
}
#${ABOUT_ID} .sprite-close-icon {
  display: block; width: 30px; height: 31px;
  background-image: url('/page/ui-sprite.png');
  background-repeat: no-repeat;
  background-size: 114px 114px;
  background-position: -46px -41px;
  opacity: 0.6;
  transition: opacity 0.15s ease;
}
#${ABOUT_ID} .close-icon-button:hover .sprite-close-icon { opacity: 1; }
#${ABOUT_ID} .box { position: relative; }
#${ABOUT_ID} .btn {
  cursor: pointer; padding: 3px 12px; border-radius: 2px; font-size: 12px;
  color: #d5d5d5; background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  font-family: inherit;
}
#${ABOUT_ID} .btn:hover { background: rgba(255, 255, 255, 0.16); }
`;

export interface AboutBoxHandle {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createAboutBox(host: HTMLElement): AboutBoxHandle {
  if (!document.getElementById(ABOUT_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = ABOUT_STYLE_ID;
    style.textContent = ABOUT_STYLE;
    document.head.appendChild(style);
  }

  const root = document.createElement('div');
  root.id = ABOUT_ID;
  root.classList.add('is-hidden');

  const box = document.createElement('div');
  box.className = 'box';

  const title = document.createElement('h2');
  title.textContent = 'ABOUT';
  box.appendChild(title);

  // 右上角关闭图标（原版 `.close-icon`）
  const closeIconBtn = document.createElement('button');
  closeIconBtn.type = 'button';
  closeIconBtn.className = 'close-icon-button';
  closeIconBtn.title = 'CLOSE (ESC)';
  const closeSprite = document.createElement('span');
  closeSprite.className = 'sprite-close-icon';
  closeIconBtn.appendChild(closeSprite);
  closeIconBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    root.classList.add('is-hidden');
    opened = false;
  });
  box.appendChild(closeIconBtn);

  const lines: readonly string[] = [
    'PCOL - SNOOKER REPLICA · REVERSE-ENGINEERED FOR STUDY.',
    'ORIGINAL GAME & ART © ZHENGXI ZHANG (@heyzxz) — https://github.com/heyzxz/all-about-pcol',
    'NO LICENSE GRANTED BY THE ORIGINAL AUTHOR. DO NOT REDISTRIBUTE ASSETS OR CODE.',
    '',
    'THIS BUILD ADDS: LAN PLAY, AUTHORITATIVE SERVER, KEYFRAME REPLAY, OPPONENT CUE, UI THEME.',
  ];
  for (const [i, text] of lines.entries()) {
    const p = document.createElement('p');
    p.textContent = text;
    if (i === lines.length - 1) p.className = 'dim';
    box.appendChild(p);
  }

  const foot = document.createElement('div');
  foot.className = 'foot';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn';
  close.textContent = 'CLOSE (ESC)';
  close.addEventListener('click', () => {
    root.classList.add('is-hidden');
    opened = false;
  });
  foot.appendChild(close);
  box.appendChild(foot);
  root.appendChild(box);
  root.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  host.appendChild(root);

  let opened = false;
  return {
    get isOpen() {
      return opened;
    },
    open(): void {
      opened = true;
      root.classList.remove('is-hidden');
    },
    close(): void {
      opened = false;
      root.classList.add('is-hidden');
    },
  };
}
