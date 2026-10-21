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
  { id: 'online', label: 'ONLINE' },
  { id: 'practice', label: 'PRACTICE' },
  { id: 'about', label: 'ABOUT' },
  { id: 'settings', label: 'SETTINGS' },
];

const STYLE_ID = `${HOME_MENU_ID}-style`;
const STYLE_TEXT = `
/*
 * 视觉语言与 HUD 同族（原版 reverse/page/index.css 的口径）：
 * 左侧 20%、黑底条、1.5rem 间距、48px 左内边距。
 */
#${HOME_MENU_ID} {
  position: absolute; top: 20%; left: 0; z-index: 40;
  display: flex; flex-direction: column;
  pointer-events: auto;
  font-family: 'Saira ExtraCondensed', 'Open Sans', system-ui, sans-serif;
  transition: opacity 0.45s ease-out;
}
#${HOME_MENU_ID}.is-hidden { opacity: 0; pointer-events: none; }
#${HOME_MENU_ID} .item {
  display: flex; align-items: center;
  text-align: left; cursor: pointer;
  padding: 8px 16px 8px 48px;
  background: rgba(15, 13, 5, 0.9);
  color: #d5d5d5;
  font-size: 2.4rem; line-height: 1.15;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  user-select: none;
  border: 0;
  font-family: inherit;
}
#${HOME_MENU_ID} .item:not(:last-child) { margin-bottom: 1.5rem; }
#${HOME_MENU_ID} .item:hover,
#${HOME_MENU_ID} .item:focus-visible {
  background: rgba(255, 174, 47, 0.92);
  color: #000;
  outline: none;
}
#${HOME_MENU_ID} .item .tag {
  margin-left: 0.6em;
  font-size: 0.45em;
  letter-spacing: 0.12em;
  color: #8a8a8a;
}
#${HOME_MENU_ID} .item:hover .tag { color: rgba(0, 0, 0, 0.6); }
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
    // 「本工程新增/差异」的项用小字标注，避免让人以为是原版条目
    const text = document.createElement('span');
    text.textContent = item.label;
    btn.appendChild(text);
    if (item.id === 'online') {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '(LAN)';
      btn.appendChild(tag);
    }
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onSelect(item.id);
    });
    root.appendChild(btn);
    labels.push(item.label);
  }

  host.appendChild(root);

  let visible = options.visible === true;
  const sync = (): void => {
    root.classList.toggle('is-hidden', !visible);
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
