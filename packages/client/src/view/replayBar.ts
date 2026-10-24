/**
 * 回放控制条（原版 `.replay-control`，见 `reverse/page/index.css` 与 `1.chunk.js`）。
 *
 * ──────────────────────────────────────────────────────────── 原版结构
 *
 * ```html
 * <div class="replay-control">
 *   <h3 class="head bright-copy">REPLAY</h3>
 *   <div class="pause-button sprite-button-std"><div class="pause-icon sprite"></div></div>
 *   <div class="play-button  sprite-button-std"><div class="play-icon  sprite"></div></div>
 *   <div class="progress-bar"><div class="progress-len"></div></div>
 *   <div class="shortcut-group no-drag">
 *     <div class="shortcut-item"><span class="kb">SPACE</span>PLAY/PAUSE</div>
 *     <div class="shortcut-item"><span class="kb">C</span>CAMERA</div>
 *   </div>
 *   <div class="close-button sprite-button-std"><div class="close-icon sprite"></div></div>
 * </div>
 * ```
 *
 * ```css
 * .replay-control{flex-direction:row;align-items:center;flex-wrap:nowrap;
 *                 background-color:rgba(15,13,5,.9);position:absolute;bottom:0;left:0;
 *                 width:100%;padding:0 20px}
 * .replay-control .progress-bar{flex-grow:1}
 * .progress-bar{position:relative;height:8px;background:#4e4e4e;cursor:pointer}
 * .progress-len{pointer-events:none;background:#2eb4fc;position:absolute;top:0;left:0;height:100%}
 * .progress-len.slomo{background:#fca72e}
 * .sprite-button-std{width:40px;height:40px;display:flex;justify-content:center;align-items:center}
 * .sprite-button-std .sprite{transform:scale(.5);transform-origin:50%}
 * ```
 *
 * 原版控件行为（`_onControlItemClick`）：
 * - `pause` / `play`：两个按钮**同一时刻只显示一个**（`setPlaying`）
 * - 进度条：`setProgress(ratio)` 写宽度，**点击即 seek**（`ITEM_CLICK "seek"`）
 * - `SPACE`：`0 === state ? _play() : _pause()`
 * - `S` 按住：`timeScale = .25` + `.progress-len.slomo`（橙色慢动作），松手复原
 * - `C`：切换回放机位
 * - `Esc` / 关闭按钮：退出回放
 */

export const REPLAY_BAR_ID = 'pcol-replay-bar';

export interface ReplayBarHandlers {
  readonly onPlay: () => void;
  readonly onPause: () => void;
  readonly onSeek: (ratio: number) => void;
  readonly onClose: () => void;
}

const STYLE_ID = `${REPLAY_BAR_ID}-style`;
const STYLE_TEXT = `
#${REPLAY_BAR_ID} {
  position: absolute; left: 0; bottom: 0; width: 100%;
  display: flex; flex-direction: row; align-items: center; flex-wrap: nowrap;
  background-color: rgba(15, 13, 5, 0.9);
  padding: 0 20px; box-sizing: border-box;
  font-family: 'Saira ExtraCondensed ExCond', 'Open Sans', system-ui, sans-serif;
  z-index: 60;
}
#${REPLAY_BAR_ID}.is-hidden { display: none; }

/* 原版 .head.bright-copy */
#${REPLAY_BAR_ID} .head {
  margin: 0 16px 0 0;
  font-size: 1.6rem; font-weight: 700; letter-spacing: 0.08em;
  color: #d5d5d5; text-transform: uppercase;
}

/* 原版 .sprite-button-std：40x40，内部精灵 scale(.5) */
#${REPLAY_BAR_ID} .sprite-button-std {
  width: 40px; height: 40px; flex: 0 0 auto;
  display: flex; justify-content: center; align-items: center;
  cursor: pointer; border: 0; background: transparent; padding: 0;
}
#${REPLAY_BAR_ID} .sprite {
  display: block;
  background-image: url('/page/ui-sprite.png');
  background-repeat: no-repeat;
  background-size: 114px 114px;
  transform: scale(0.5);
  transform-origin: 50% 50%;
  opacity: 0.6;
  transition: opacity 0.15s ease;
}
#${REPLAY_BAR_ID} .sprite-button-std:hover .sprite { opacity: 1; }

#${REPLAY_BAR_ID} .pause-icon { width: 27px; height: 31px; background-position: -83px -41px; }
#${REPLAY_BAR_ID} .play-icon  { width: 31px; height: 31px; background-position: -42px -78px; }
#${REPLAY_BAR_ID} .close-icon { width: 31px; height: 31px; background-position: -46px -41px; }

/* 原版 .progress-bar：8px 高轨道 + 可点击 seek */
#${REPLAY_BAR_ID} .progress-bar {
  position: relative; flex-grow: 1;
  height: 8px; min-width: 50px;
  margin: 0 30px 0 10px;
  background-color: #4e4e4e;
  cursor: pointer;
}
#${REPLAY_BAR_ID} .progress-len {
  pointer-events: none;
  position: absolute; top: 0; left: 0; height: 100%;
  width: 0%;
  background-color: #2eb4fc;
}
/* 慢动作时变橙（原版 .progress-len.slomo） */
#${REPLAY_BAR_ID} .progress-len.slomo { background-color: #fca72e; }

/* 原版 .shortcut-group */
#${REPLAY_BAR_ID} .shortcut-group { display: flex; flex-direction: row; align-items: center; color: #8a8a8a; }
#${REPLAY_BAR_ID} .shortcut-item {
  display: flex; align-items: center; white-space: nowrap;
  margin-right: 1.2rem; font-size: 0.85rem; letter-spacing: 0.02em;
}
#${REPLAY_BAR_ID} .kb {
  display: inline-block; padding: 1px 4px; margin-right: 4px;
  background-color: #d5d5d5; color: #272727;
  font-size: 0.7em; line-height: 1.2;
}
`;
export interface ReplayBarHandle {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  /** 播放/暂停按钮二选一（原版 `setPlaying`） */
  setPlaying(playing: boolean): void;
  /** 进度条宽度 0..1（原版 `setProgress`） */
  setProgress(ratio: number): void;
  /** 慢动作高亮（原版 `slomo`） */
  setSlowMotion(on: boolean): void;
  dispose(): void;
}

export function createReplayBar(host: HTMLElement, handlers: ReplayBarHandlers): ReplayBarHandle {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    document.head.appendChild(style);
  }

  const root = document.createElement('div');
  root.id = REPLAY_BAR_ID;
  root.classList.add('is-hidden');

  const head = document.createElement('h3');
  head.className = 'head';
  head.textContent = 'REPLAY';
  root.appendChild(head);

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'sprite-button-std pause-button';
  pauseBtn.title = 'PAUSE (SPACE)';
  const pauseIcon = document.createElement('i');
  pauseIcon.className = 'sprite pause-icon';
  pauseBtn.appendChild(pauseIcon);
  pauseBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    handlers.onPause();
  });
  root.appendChild(pauseBtn);

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'sprite-button-std play-button';
  playBtn.title = 'PLAY (SPACE)';
  const playIcon = document.createElement('i');
  playIcon.className = 'sprite play-icon';
  playBtn.appendChild(playIcon);
  playBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    handlers.onPlay();
  });
  root.appendChild(playBtn);

  const track = document.createElement('div');
  track.className = 'progress-bar';
  const fill = document.createElement('div');
  fill.className = 'progress-len';
  track.appendChild(fill);
  root.appendChild(track);

  const seekTo = (clientX: number): void => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    handlers.onSeek(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)));
  };
  // 原版：点进度条 = seek（这里同时支持拖动）
  let dragging = false;
  track.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    dragging = true;
    track.setPointerCapture(ev.pointerId);
    seekTo(ev.clientX);
  });
  track.addEventListener('pointermove', (ev) => {
    if (dragging) seekTo(ev.clientX);
  });
  track.addEventListener('pointerup', (ev) => {
    if (!dragging) return;
    dragging = false;
    try {
      track.releasePointerCapture(ev.pointerId);
    } catch {
      /* 无头环境不支持捕获，忽略 */
    }
  });

  const shortcuts = document.createElement('div');
  shortcuts.className = 'shortcut-group';
  for (const [key, label] of [
    ['SPACE', 'PLAY/PAUSE'],
    ['S', 'SLOW-MO'],
    ['C', 'CAMERA'],
    ['ESC', 'CLOSE'],
  ] as const) {
    const item = document.createElement('div');
    item.className = 'shortcut-item';
    const kb = document.createElement('span');
    kb.className = 'kb';
    kb.textContent = key;
    item.appendChild(kb);
    item.appendChild(document.createTextNode(label));
    shortcuts.appendChild(item);
  }
  root.appendChild(shortcuts);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sprite-button-std close-button';
  closeBtn.title = 'CLOSE (ESC)';
  const closeIcon = document.createElement('i');
  closeIcon.className = 'sprite close-icon';
  closeBtn.appendChild(closeIcon);
  closeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    handlers.onClose();
  });
  root.appendChild(closeBtn);

  // 条内点击不应该穿透到画布（否则会触发拖动视角）
  root.addEventListener('pointerdown', (ev) => ev.stopPropagation());

  host.appendChild(root);

  let open = false;
  const syncOpen = (): void => {
    root.classList.toggle('is-hidden', !open);
  };
  syncOpen();

  return {
    get isOpen() {
      return open;
    },
    open(): void {
      open = true;
      syncOpen();
    },
    close(): void {
      open = false;
      syncOpen();
    },
    setPlaying(playing: boolean): void {
      // 原版：播放中显示暂停按钮，暂停中显示播放按钮
      pauseBtn.style.display = playing ? 'flex' : 'none';
      playBtn.style.display = playing ? 'none' : 'flex';
    },
    setProgress(ratio: number): void {
      fill.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 10000) / 100}%`;
    },
    setSlowMotion(on: boolean): void {
      fill.classList.toggle('slomo', on);
    },
    dispose(): void {
      root.remove();
    },
  };
}
