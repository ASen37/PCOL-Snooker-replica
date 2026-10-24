/**
 * 设置面板（**schema 驱动**）—— 与 `view/debugHud.ts` 同一套「懒挂载 + 独立挂载点」的做法。
 *
 * ## 为什么是 schema 驱动
 *
 * 主人明确要求：「这个面板后续可能还要添加一些设置选项」。
 * 所以面板**不认识任何具体设置项**：它只遍历 `SETTINGS`（`view/settings.ts`），
 * 按 `options` 画一排按钮。以后加一项 = schema 加一条 + `main.ts` 加一个 apply 分支，
 * **本文件一行都不用改**。
 *
 * ## 职责边界
 *
 * | 谁 | 做什么 |
 * | --- | --- |
 * | `view/settings.ts` | schema + 校验 + 持久化 + 订阅 |
 * | **本文件** | 只画 DOM、只把点击变成 `store.set()` |
 * | `main.ts` | 订阅 → 把值**应用**到渲染（帧率上限 / 渲染倍率） |
 *
 * ## 打开方式
 *
 * - 按键 **`O`**（面板打开时 `O` / `Esc` 都能关）；
 * - URL `?settings=1` 直接打开（联机排查时方便）；
 * - `__pcol.api.openSettings(true)`（探针用）。
 *
 * ## 成本
 *
 * 关闭时**容器与样式都不在 DOM 里**（`unmount()` 真的 `remove()`），也不留任何定时器。
 */
import { SETTINGS, type SettingSpec, type SettingsStore } from './settings.js';

/** 面板容器的 id（探针按它找节点） */
export const SETTINGS_PANEL_ID = 'pcol-settings';

/** 面板用到的最小 DOM 子集（测试可替换；默认用真 `document`） */
export interface SettingsDom {
  createElement(tag: 'div' | 'span' | 'button' | 'style'): HTMLElement;
  getPanelHost(): HTMLElement;
}

export interface SettingsPanelOptions {
  readonly store: SettingsStore;
  /** 关闭时回调（`main.ts` 用来把焦点还给画布 / 恢复输入） */
  readonly onClose?: () => void;
  /** 注入 DOM（测试用）；省略则用 `document` + `document.body` */
  readonly dom?: SettingsDom;
  /** 面板上要显示的解释文字（默认用 schema 里的 `hint`） */
  readonly subtitle?: string;
}

export interface SettingsPanelHandle {
  /** 当前是否打开 */
  readonly open: boolean;
  /** 开 / 关（幂等） */
  toggle(): boolean;
  setOpen(on: boolean): void;
  /** 容器（关闭时是 `null`——容器真的不在 DOM 里） */
  container(): HTMLElement | null;
  /** 面板里当前显示的值（探针/测试用；关闭时返回 `null`） */
  renderedValues(): Record<string, number> | null;
  dispose(): void;
}

/** 默认 DOM 实现 */
const defaultDom: SettingsDom = {
  createElement(tag) {
    return document.createElement(tag);
  },
  getPanelHost() {
    return document.body;
  },
};

/** 面板样式（只在打开时注入；id 用于去重） */
const STYLE_ID = `${SETTINGS_PANEL_ID}-style`;

const STYLE_TEXT = `
/*
 * 视觉语言与 HUD 同一套（原版 reverse/page/index.css 的口径）：
 * 近黑暖底 + 方角 + 橙色强调 + 窄体大写标题，**不用**圆角卡片与青绿配色
 * （主人 2026-11 的反馈：设置面板原先像另一个产品）。
 */
#${SETTINGS_PANEL_ID} {
  position: fixed; inset: 0; z-index: 9000;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.62);
  font-family: 'Open Sans', system-ui, 'Microsoft YaHei', sans-serif;
  font-size: 13px; line-height: 1.7;
  color: #d5d5d5;
  -webkit-font-smoothing: antialiased;
}
#${SETTINGS_PANEL_ID} .box {
  width: min(680px, 92vw); max-height: 86vh; overflow: auto;
  background: rgba(15, 13, 5, 0.96);
  border: 1px solid rgba(255, 174, 47, 0.22);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.6);
  padding: 14px 0 0;
}

#${SETTINGS_PANEL_ID} .h2 {
  display: flex;
  align-items: center;
}
/* 关闭按钮（原版 sprite 图集 .close-icon 30x31 @ -46px -41px） */
#${SETTINGS_PANEL_ID} .close-icon-button {
  display: flex; align-items: center; justify-content: center;
  width: 34px; height: 34px;
  margin-left: auto; padding: 0;
  border: 0; background: transparent; cursor: pointer;
}
#${SETTINGS_PANEL_ID} .sprite-close-icon {
  display: block; width: 30px; height: 31px;
  background-image: url('/page/ui-sprite.png');
  background-repeat: no-repeat;
  background-size: 114px 114px;
  background-position: -46px -41px;
  opacity: 0.6;
  transition: opacity 0.15s ease;
}
#${SETTINGS_PANEL_ID} .close-icon-button:hover .sprite-close-icon { opacity: 1; }
  margin: 0; padding: 0 2.5rem 6px;
  font-family: 'Saira ExtraCondensed', 'Open Sans', system-ui, sans-serif;
  font-size: 1.6rem; font-weight: 700; letter-spacing: 0.08em;
  color: #d5d5d5; text-transform: uppercase;
}
#${SETTINGS_PANEL_ID} .sub {
  margin: 0 0 10px; padding: 0 2.5rem;
  color: #8a8a8a; font-size: 12px;
}
/* 每行 = 原版帮助面板的 “标签 46% / 内容 54%” 布局 */
#${SETTINGS_PANEL_ID} .row {
  display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px 14px;
  padding: 10px 2.5rem;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
#${SETTINGS_PANEL_ID} .row:first-of-type { border-top: 0; }
#${SETTINGS_PANEL_ID} .label {
  flex: 0 0 46%;
  color: #b2b2b2; text-align: right;
  font-family: 'Saira ExtraCondensed', 'Open Sans', system-ui, sans-serif;
  font-size: 1.05rem; letter-spacing: 0.06em;
}
/* 标题旁的小备注（DOM 里是 span.tag） */
#${SETTINGS_PANEL_ID} .label .tag {
  display: block; color: #6f6f6f;
  font-family: 'Open Sans', system-ui, sans-serif;
  font-size: 0.72rem; letter-spacing: 0;
}
#${SETTINGS_PANEL_ID} .opts { display: flex; flex-wrap: wrap; gap: 6px; }
/* 选项 = 方角小块，选中态用橙色实底（与原版计分条的 .pts 同一口径） */
#${SETTINGS_PANEL_ID} .opt {
  cursor: pointer; user-select: none;
  padding: 3px 10px; border-radius: 2px; font-size: 12px;
  color: #d5d5d5; background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  letter-spacing: 0.04em;
}
#${SETTINGS_PANEL_ID} .opt:hover { background: rgba(255, 255, 255, 0.13); }
#${SETTINGS_PANEL_ID} .opt[data-on="1"] {
  color: #000; background: rgba(255, 174, 47, 0.9);
  border-color: rgba(255, 174, 47, 0.9); font-weight: 700;
}
/* 说明文字换到下一行，并与右侧选项块左缘对齐 */
#${SETTINGS_PANEL_ID} .hint {
  /* 换行后与右侧选项块左缘对齐，且**不能用 100% 宽度**（会加 margin 溢出面板） */
  flex: 0 0 calc(54% - 14px);
  margin: 2px 0 0 calc(46% + 14px);
  color: #8a8a8a; font-size: 11.5px; line-height: 1.5;
  box-sizing: border-box;
}
#${SETTINGS_PANEL_ID} .foot {
  display: flex; align-items: center; gap: 10px;
  margin-top: 12px; padding: 10px 2.5rem 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
#${SETTINGS_PANEL_ID} .foot .grow { flex: 1; }
#${SETTINGS_PANEL_ID} .btn {
  cursor: pointer; padding: 3px 12px; border-radius: 2px; font-size: 12px;
  color: #d5d5d5; background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
}
#${SETTINGS_PANEL_ID} .btn:hover { background: rgba(255, 255, 255, 0.16); }
/* 键帽：与原版 .kb 同口径 */
#${SETTINGS_PANEL_ID} .kbd {
  display: inline-block; padding: 0 0.6em; border-radius: 0.2em;
  background: #d5d5d5; color: #272727; font-size: 0.7em; font-weight: 600;
}
`;


/** 面板模型（纯数据 + 事件处理；DOM 部分只有 `render()` 一层，方便单测） */
export interface SettingRowModel {
  readonly spec: SettingSpec;
  /** 当前值 */
  readonly value: number;
  /** 每个选项是否处于选中态 */
  readonly options: readonly {
    readonly value: number;
    readonly label: string;
    readonly on: boolean;
  }[];
}

/**
 * 把「设置快照」投影成面板要画的行（**纯函数**，测试直接钉这个）。
 *
 * 它同时也是「面板显示的 = `store` 里的」这件事的机器判据：
 * `renderedValues()` 从不自己存值，每次都从 `store.get()` 重新投影。
 */
export function buildSettingRows(
  state: Record<string, number>,
  specs: readonly SettingSpec[] = SETTINGS,
): SettingRowModel[] {
  return specs.map((spec) => {
    const raw = state[spec.id];
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : spec.defaultValue;
    return {
      spec,
      value,
      options: spec.options.map((o) => ({
        value: o.value,
        label: o.label,
        on: Math.abs(o.value - value) < 1e-9,
      })),
    };
  });
}

/** `O` / `Esc` 是不是「开关设置面板」的键（`Esc` 只在面板开着时算） */
export function isSettingsToggleKey(ev: {
  code: string;
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): boolean {
  // `O`（注意别和 `Ctrl+O`＝打开文件冲突）
  if (ev.ctrlKey || ev.metaKey) return false;
  return ev.code === 'KeyO' || ev.key === 'o' || ev.key === 'O';
}

/**
 * 建面板。
 *
 * 生命周期与 `debugHud` 一致：
 * ```
 * createSettingsPanel()           ── 关闭：不建容器、不注样式
 *   setOpen(true)                 ── 建容器 + 注样式 + 渲染
 *   store.subscribe(...)          ── 值变了只重画选项态（不重建容器）
 *   setOpen(false) / dispose()    ── 容器与样式都摘掉
 * ```
 */
export function createSettingsPanel(options: SettingsPanelOptions): SettingsPanelHandle {
  const dom = options.dom ?? defaultDom;
  const store = options.store;

  let opened = false;
  let container: HTMLElement | null = null;
  let styleEl: HTMLElement | null = null;
  /** 每行的选项按钮：`id -> Map<value, button>`（重画时只改 `data-on`，不重建 DOM） */
  let optionButtons = new Map<string, Map<number, HTMLElement>>();
  let unsubscribe: (() => void) | null = null;

  const syncButtons = (): void => {
    const state = store.get() as unknown as Record<string, number>;
    const rows = buildSettingRows(state);
    for (const row of rows) {
      const map = optionButtons.get(row.spec.id);
      if (!map) continue;
      for (const opt of row.options) {
        const btn = map.get(opt.value);
        if (btn) btn.dataset.on = opt.on ? '1' : '0';
      }
    }
  };

  const mount = (): void => {
    if (container) return;
    const host = dom.getPanelHost();
    const panel = dom.createElement('div');
    panel.id = SETTINGS_PANEL_ID;
    // 面板本身吃掉指针事件：不要让它穿透到画布（否则点选项会顺手把球打出去）
    panel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    panel.addEventListener('pointermove', (ev) => ev.stopPropagation());

    const box = dom.createElement('div');
    box.className = 'box';

    const title = dom.createElement('div');
    title.className = 'h2';
    const h2 = dom.createElement('span');
    h2.textContent = 'SETTINGS';
    title.appendChild(h2);
    /*
     * 关闭按钮（原版 `.close-icon` 30×31 @ -46px -41px）：
     * 与底部"关闭"文字按钮等价，只是右上角更顺手。
     */
    const closeIcon = dom.createElement('button');
    closeIcon.setAttribute('type', 'button');
    closeIcon.className = 'close-icon-button';
    closeIcon.title = 'CLOSE (O / ESC)';
    const closeSprite = dom.createElement('span');
    closeSprite.className = 'sprite-close-icon';
    closeIcon.appendChild(closeSprite);
    closeIcon.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close();
    });
    title.appendChild(closeIcon);
    box.appendChild(title);

    const sub = dom.createElement('div');
    sub.className = 'sub';
    sub.textContent =
      options.subtitle ?? '改动即时生效并记在本机（localStorage）；按 O 或 Esc 关闭。';
    box.appendChild(sub);

    const rows = buildSettingRows(store.get() as unknown as Record<string, number>);
    optionButtons = new Map();
    for (const row of rows) {
      const rowEl = dom.createElement('div');
      rowEl.className = 'row';

      const label = dom.createElement('div');
      label.className = 'label';
      label.textContent = row.spec.label;
      if (row.spec.tag) {
        // 小备注（如「画面质量」）跟着标题，**不带括号**，用弱化的样式区分
        const tag = dom.createElement('span');
        tag.className = 'tag';
        tag.textContent = row.spec.tag;
        label.appendChild(tag);
      }
      rowEl.appendChild(label);

      const opts = dom.createElement('div');
      opts.className = 'opts';
      const map = new Map<number, HTMLElement>();
      for (const opt of row.options) {
        const btn = dom.createElement('button');
        btn.className = 'opt';
        btn.dataset.on = opt.on ? '1' : '0';
        btn.dataset.setting = row.spec.id;
        btn.dataset.value = String(opt.value);
        btn.textContent = opt.label;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          store.set(row.spec.id, opt.value);
        });
        map.set(opt.value, btn);
        opts.appendChild(btn);
      }
      optionButtons.set(row.spec.id, map);
      rowEl.appendChild(opts);

      const hint = dom.createElement('div');
      hint.className = 'hint';
      hint.textContent = row.spec.hint;
      rowEl.appendChild(hint);
      box.appendChild(rowEl);
    }

    const foot = dom.createElement('div');
    foot.className = 'foot';
    const resetBtn = dom.createElement('button');
    resetBtn.className = 'btn';
    resetBtn.textContent = '恢复默认';
    resetBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      store.reset();
    });
    foot.appendChild(resetBtn);
    const grow = dom.createElement('div');
    grow.className = 'grow';
    foot.appendChild(grow);
    const closeBtn = dom.createElement('button');
    closeBtn.className = 'btn';
    closeBtn.textContent = '关闭（O / Esc）';
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close();
    });
    foot.appendChild(closeBtn);
    box.appendChild(foot);

    panel.appendChild(box);
    host.appendChild(panel);
    container = panel;

    // 样式只注一次（按 id 去重）
    if (!document.getElementById(STYLE_ID)) {
      const style = dom.createElement('style');
      style.id = STYLE_ID;
      style.textContent = STYLE_TEXT;
      host.appendChild(style);
      styleEl = style;
    }

    unsubscribe = store.subscribe(() => syncButtons());
  };

  const unmount = (): void => {
    unsubscribe?.();
    unsubscribe = null;
    optionButtons = new Map();
    if (container) {
      container.remove();
      container = null;
    }
    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
  };

  const close = (): void => {
    if (!opened) return;
    setOpen(false);
  };

  const setOpen = (on: boolean): void => {
    if (on === opened) return;
    opened = on;
    if (on) mount();
    else {
      unmount();
      options.onClose?.();
    }
  };

  // 键盘：O 开关；面板开着时 Esc 关闭
  const onKeyDown = (ev: KeyboardEvent): void => {
    if (isSettingsToggleKey(ev)) {
      const target = ev.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      ev.preventDefault();
      setOpen(!opened);
      return;
    }
    if (opened && (ev.key === 'Escape' || ev.code === 'Escape')) {
      ev.preventDefault();
      setOpen(false);
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown);

  // `?settings=1` 直接打开
  if (typeof location !== 'undefined' && /(?:^|[?&])settings=1(?:&|$)/.test(location.search)) {
    setOpen(true);
  }

  return {
    get open(): boolean {
      return opened;
    },
    toggle(): boolean {
      setOpen(!opened);
      return opened;
    },
    setOpen,
    container(): HTMLElement | null {
      return container;
    },
    renderedValues(): Record<string, number> | null {
      if (!container) return null;
      const out: Record<string, number> = {};
      for (const row of buildSettingRows(store.get() as unknown as Record<string, number>)) {
        out[row.spec.id] = row.value;
      }
      return out;
    },
    dispose(): void {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown);
      unmount();
      opened = false;
    },
  };
}
