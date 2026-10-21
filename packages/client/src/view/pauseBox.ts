/**
 * 暂停盒子（原版 `.game-box.stack-box.pause-box`，见 `reverse/page/index.css`）。
 *
 * ──────────────────────────────────────────────────────────── 原版结构
 *
 * ```html
 * <div class="game-box stack-box pause-box">
 *   <h2 class="box-head">PAUSED</h2>
 *   <div class="box-body">
 *     <div class="line-section ss-l">RESUME</div>
 *     <div class="line-section ss-l">RESTART</div>
 *     <div class="line-section ss-l">CONTROLS GUIDE</div>
 *     <div class="line-section ss-l">QUIT</div>
 *   </div>
 *   <div class="box-foot"><button class="default-button">RESUME</button></div>
 * </div>
 * ```
 *
 * ```css
 * .game-box  { position:absolute; min-width:280px; background:rgba(15,13,5,.9);
 *              color:#b2b2b2; left:50% }
 * .stack-box { top:50%; transform:translate(-50%,-50%) }
 * .pause-box { width:40% }
 * .box-head  { padding:0 2rem }   .stack-box .box-head:not(:empty){ border-bottom:1px solid #4e4e4e }
 * .box-foot:not(:empty){ padding:1rem 2rem; border-top:1px solid #4e4e4e }
 * .line-section { padding:0 2.5rem }   .ss-l { height:48px; line-height:48px; font-size:1.5rem }
 * .default-button { padding:6px 24px; min-width:72px; background:#d5d5d5; color:#000;
 *                   font-size:1.5rem; line-height:1.5rem; text-transform:uppercase }
 * ```
 *
 * ⚠️ 本工程**没有真暂停**（物理与对局没有暂停 API）：打开盒子时只把 HUD 收起来、
 *    交出操作权（`gameStarted=false`），模拟仍在跑。RESTART 也按"回主菜单重开"实现。
 */

export const PAUSE_BOX_ID = 'pcol-pause-box';

export type PauseAction = 'resume' | 'restart' | 'controls' | 'quit';

export const PAUSE_ITEMS: readonly { id: PauseAction; label: string }[] = [
  { id: 'resume', label: 'RESUME' },
  { id: 'restart', label: 'RESTART' },
  { id: 'controls', label: 'CONTROLS GUIDE' },
  { id: 'quit', label: 'QUIT' },
];

const STYLE_ID = `${PAUSE_BOX_ID}-style`;
const STYLE_TEXT = `
/* 遮罩层：原版盒子本身是绝对定位，这里用 flex 居中同一效果 */
#${PAUSE_BOX_ID} {
  position: fixed; inset: 0; z-index: 9200;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.5);
  font-family: 'Saira ExtraCondensed ExCond', 'Open Sans', system-ui, sans-serif;
}
#${PAUSE_BOX_ID}.is-hidden { display: none; }

/* 原版 .game-box + .pause-box */
#${PAUSE_BOX_ID} .box {
  width: 40%; min-width: 320px; max-width: 640px;
  background: rgba(15, 13, 5, 0.9);
  color: #b2b2b2;
  border: 1px solid #272727;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.6);
}

/* 原版 .box-head：左右 2rem，非空时下边框 1px #4e4e4e */
#${PAUSE_BOX_ID} .box-head {
  margin: 0;
  padding: 0.2rem 2rem 0.1rem;
  font-size: 2rem; font-weight: 700; letter-spacing: 0.08em;
  text-transform: uppercase; color: #d5d5d5;
  border-bottom: 1px solid #4e4e4e;
}

#${PAUSE_BOX_ID} .box-body { display: flex; flex-direction: column; }

/* 原版 .line-section + .ss-l：48px 行高、1.5rem、左内边距 2.5rem */
#${PAUSE_BOX_ID} .row {
  display: flex; align-items: center;
  height: 48px; line-height: 48px;
  padding: 0 2.5rem;
  font-size: 1.5rem; letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #b2b2b2;
  background: transparent;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  text-align: left;
  cursor: pointer;
  font-family: inherit;
}
#${PAUSE_BOX_ID} .row:last-child { border-bottom: 0; }
#${PAUSE_BOX_ID} .row:hover,
#${PAUSE_BOX_ID} .row:focus-visible {
  background: rgba(255, 255, 255, 0.08);
  color: #d5d5d5;
  outline: none;
}

/* 原版 .box-foot：上边框 + 上下 1rem、左右 2rem，按钮居中排开 */
#${PAUSE_BOX_ID} .box-foot {
  display: flex; flex-direction: row; justify-content: space-around;
  padding: 1rem 2rem;
  border-top: 1px solid #4e4e4e;
}

/* 原版 .default-button：浅灰底黑字，hover 反色 */
#${PAUSE_BOX_ID} .default-button {
  padding: 6px 24px; min-width: 72px;
  background: #d5d5d5; color: #000;
  font-size: 1.5rem; line-height: 1.5rem;
  text-transform: uppercase; letter-spacing: 0.06em;
  border: 0; border-radius: 0; cursor: pointer;
  font-family: inherit;
}
#${PAUSE_BOX_ID} .default-button:hover,
#${PAUSE_BOX_ID} .default-button:active {
  background: #000; color: #d5d5d5;
}
`;

export interface PauseBoxOptions {
  readonly host: HTMLElement;
  /** 点某一行/底部按钮 */
  readonly onSelect: (action: PauseAction) => void;
}

export interface PauseBoxHandle {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  dispose(): void;
}

export function createPauseBox(options: PauseBoxOptions): PauseBoxHandle {
  const { host, onSelect } = options;

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    document.head.appendChild(style);
  }

  const root = document.createElement('div');
  root.id = PAUSE_BOX_ID;
  root.classList.add('is-hidden');

  const box = document.createElement('div');
  box.className = 'box';

  const head = document.createElement('h2');
  head.className = 'box-head';
  head.textContent = 'PAUSED';
  box.appendChild(head);

  const body = document.createElement('div');
  body.className = 'box-body';
  for (const item of PAUSE_ITEMS) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row';
    row.dataset.item = item.id;
    row.textContent = item.label;
    row.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onSelect(item.id);
    });
    body.appendChild(row);
  }
  box.appendChild(body);

  const foot = document.createElement('div');
  foot.className = 'box-foot';
  const primary = document.createElement('button');
  primary.type = 'button';
  primary.className = 'default-button';
  primary.dataset.item = 'resume';
  primary.textContent = 'RESUME';
  primary.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onSelect('resume');
  });
  foot.appendChild(primary);
  box.appendChild(foot);

  root.appendChild(box);
  // 点遮罩空白处也当作继续（原版点外部关闭盒子）
  root.addEventListener('pointerdown', (ev) => {
    if (ev.target === root) onSelect('resume');
  });
  host.appendChild(root);

  let isOpen = false;
  const sync = (): void => {
    root.classList.toggle('is-hidden', !isOpen);
  };
  sync();

  return {
    get isOpen() {
      return isOpen;
    },
    open(): void {
      isOpen = true;
      sync();
    },
    close(): void {
      isOpen = false;
      sync();
    },
    dispose(): void {
      root.remove();
    },
  };
}
