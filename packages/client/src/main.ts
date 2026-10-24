/**
 * 客户端入口。
 *
 * 启动流程（对照 docs/04 §2 的原版启动流程，标出差异）：
 *
 * | 原版 | 复刻版 |
 * |---|---|
 * | bowser 检测 mobile/tablet → 拒绝 | ➖ 不需要（联机版只在桌面浏览器跑） |
 * | Modernizr 检测 WebGL | ✅ 保留（换成简易能力检测） |
 * | `Promise.all([o.e(0), o.e(1)])` 加载 chunk | ➖ 换成 Vite 打包 |
 * | `new Game().launch({ first_name: "PLAYER 1" })` | ✅ 换成连接服务端 + JOIN |
 * | 本地建物理世界 | ⚠️ **M4a 暂时仍在本地**（`view/localMatch.ts`），M4b 搬去服务端 |
 *
 * ## M4a 的启动顺序
 *
 * ```
 * 1. 建 GView → launch()（场景 / 材质 / 探针 / 22 球 / 球杆 / FPC 相机 / 本地物理世界）
 * 2. 装 HUD（DOM，不引入框架，见 docs/10 §10.1 的 O1）
 * 3. 装 FPC 输入层（**原版键表**，见 view/fpcInput.ts 的文件头）
 * 4.（可选）连服务端
 * ```
 *
 * ⚠️ 输入层必须在 `launch()` **之后**装：它要拿 `GView` 里的 FPC 实例与本地物理世界。
 */
import { GView } from './view/gview.js';
import { GameHud, type HudState } from './view/hud.js';
import { createDebugHud, type DebugCamera, type DebugHudHandle } from './view/debugHud.js';
import { installFpcInput, type FpcInputHandle } from './view/fpcInput.js';
import {
  createPlaceBallView,
  setOnlinePlaceBallSender,
  type PlaceBallHandle,
} from './view/placeBallView.js';
import { strokeLeadInSeconds } from './view/stickStroke.js';
import { createSettingsStore } from './view/settings.js';
import { createSettingsPanel, type SettingsPanelHandle } from './view/settingsPanel.js';
import { createAboutBox, createHomeMenu, type AboutBoxHandle, type HomeMenuHandle } from './view/homeMenu.js';
import { createPauseBox, type PauseBoxHandle } from './view/pauseBox.js';
import { createReplayBar, type ReplayBarHandle } from './view/replayBar.js';
import { NetClient } from './net/connection.js';
import { decodeTrace } from '@pcol/sim-core';
import { Op, type AimStatePayload } from '@pcol/protocol';
import type {
  BallInHandPayload,
  GameStatePayload,
  RoomStatePayload,
  ShotResultPayload,
} from '@pcol/protocol';

/** WebSocket 地址：同源（生产由服务端托管）或 Vite 代理（开发） */
function resolveWsUrl(): string {
  // https 页面必须用 wss，否则浏览器直接拦掉混合内容
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const base = import.meta.env.DEV
    ? `${scheme}://${location.hostname}:5173`
    : `${scheme}://${location.host}`;
  return `${base}/ws`;
}

/** 查询参数（`?room=` / `?name=`），局域网测试时用来区分两台机器 */
function queryParam(key: string): string | undefined {
  const value = new URLSearchParams(location.search).get(key)?.trim();
  return value ? value : undefined;
}

/**
 * 是否尝试连接服务端。
 *
 * 服务端的房间逻辑要到 **M4b** 才实现。此刻默认去连只会得到
 * 「WebSocket 握手失败」的控制台报错——而自检要看的恰恰是画面与手感，
 * 那条报错会一直污染输出（人看和脚本看都一样）。
 *
 * 所以保持**显式触发**：生产形态自动连，开发态加 `?connect=1` 才连。
 */
function shouldConnect(): boolean {
  if (!import.meta.env.DEV) return true;
  return new URLSearchParams(location.search).get('connect') === '1';
}

// ---------------------------------------------------------------- 页面状态

const bootStatus = document.querySelector<HTMLDivElement>('#boot-status');
const bootDetail = document.querySelector<HTMLDivElement>('#boot-detail');
const bootBar = document.querySelector<HTMLDivElement>('#boot-progress > i');

function setProgress(ratio: number): void {
  if (bootBar) bootBar.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
}

function hideBoot(): void {
  bootStatus?.classList.add('hidden');
}

/** 在页面上显示错误（而不是只在 console——否则用户只看到黑屏） */
function showError(title: string, detail: string): void {
  if (!bootStatus) return;
  bootStatus.classList.remove('hidden');
  bootStatus.classList.add('error');
  const titleEl = bootStatus.querySelector('.title');
  if (titleEl) {
    titleEl.textContent = title;
    if (bootDetail) bootDetail.textContent = detail;
  } else if (bootDetail) {
    // 加载页已换成原版"只有旋转图标"的形态（没有标题行）⇒ 标题并进正文
    bootDetail.textContent = `${title}\n${detail}`;
  }
  bootBar?.parentElement?.remove();
}

/** 简易 WebGL 能力检测（替代原版的 Modernizr，docs/04 §2 第 2 步） */
function hasWebGL(canvas: HTMLCanvasElement): boolean {
  try {
    return Boolean(
      canvas.getContext('webgl2') ??
      canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl'),
    );
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- 主流程

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#render-canvas');
  if (!canvas) {
    showError('页面结构异常', '找不到 #render-canvas —— index.html 可能被改动过。');
    return;
  }

  if (!hasWebGL(canvas)) {
    showError(
      '浏览器不支持 WebGL',
      '原版也要求 WebGL。请换用较新的 Chrome / Edge / Firefox，\n并确认没有禁用硬件加速。',
    );
    return;
  }

  const view = new GView({ canvas });
  const hud = new GameHud(document.querySelector<HTMLElement>('#hud'));

/** 是否已从主菜单进入对局（入场飞行与菜单期间 HUD 不显示） */
let gameStarted = false;
/** 主菜单句柄（装配在设置面板之后） */
let homeMenu: HomeMenuHandle | null = null;
/** QUIT 之后标记「下次开局要复位」（首次开局本身是新的，不需要） */
let pendingReset = false;

/** 菜单/提示注入的临时消息（覆盖 HUD 的常规消息） */
let menuTip: { title: string; body: string; kind: 'success' | 'info' | 'warn' } | null = null;
/** ABOUT 盒子（装配在菜单之后） */
let aboutBox: AboutBoxHandle | null = null;
/** 暂停盒子（原版 `.pause-box`） */
let pauseBox: PauseBoxHandle | null = null;
/** 回放控制条（原版 `.replay-control`） */
let replayBar: ReplayBarHandle | null = null;

/**
 * 现在是否处在**对局中**（可接受游戏输入）。
 *
 * 三个反例：入场停留/主菜单、暂停盒子、ABOUT 盒子 —— 期间一律不接游戏输入，
 * 原版这些界面打开时整层输入也是关的。
 */
const inGame = (): boolean =>
  gameStarted &&
  pauseBox?.isOpen !== true &&
  aboutBox?.isOpen !== true &&
  !view.replayActive;

  // ---- 第一步：渲染 + M4a 玩法装配 ----
  let input: FpcInputHandle | null = null;
  /** 母球摆位交互层（`P` / `Shift+P`；见 view/placeBallView.ts） */
  let placeBall: PlaceBallHandle | null = null;
  /**
   * 🔧 量化调试面板（**独立模块 / 独立挂载点**，见 `view/debugHud.ts` 文件头）。
   *
   * ⚠️ 它**默认关闭**：关闭时连容器都不建，`frame()` 第一行就返回 ⇒
   *    现有 UI 与渲染**一个像素、一次计算**都不受影响。
   *    开关：URL `?debug=1` / `#debug`，或热键 `` ` `` / `F9`。
   */
  let debugHud: DebugHudHandle | null = null;
  /** ⚙ 设置（O 打开；见 view/settings.ts 与 settingsPanel.ts） */
  let settingsPanel: SettingsPanelHandle | null = null;
  /**
   * 设置仓库。
   *
   * ⚠️ 必须在**这个作用域**（场景 `try {}` 之外）：场景装配里要用它订阅并应用设置，
   * 而下面的 `if (import.meta.env.DEV)` 调试口也要读它 —— 声明在 `try` 里的话
   * 调试口直接编译不过（TS: Cannot find name 'settings'）。
   */
  const settings = createSettingsStore();
  /** 最近一帧的 HUD 状态（调试面板采样时要读；只在采样点用，不是每帧重算） */
  let latestHudState: HudState | null = null;
  try {
    await view.launch({
      onProgress: setProgress,
      /*
       * 每帧：HUD → 摆位预览。
       *
       * ⚠️ 摆位预览必须**每帧**重算（相机一动，鼠标指着的台面点就变了），
       *    所以挂在这里而不是只在 `pointermove` 里算。`placeBall` 还没装配时
       *    这一行是空操作（闭包读的是外层 `let`）。
       */
      onFrame: (state) => {
        latestHudState = state;
        /*
         * 入场飞行与主菜单期间**不显示 HUD**（原版也是"飞完 → 菜单 → 进局后才有 HUD"）。
         * 摆位态用原版那条提示的文案与配色（绿字标题 + 说明）。
         */
        const placing = placeBall?.active ?? false;
        const tip = menuTip;
        // 回放期间同步回放条（进度 / 播放态 / 慢动作高亮）
        if (view.replayActive && replayBar) {
          replayBar.setProgress(view.replayProgress);
          replayBar.setPlaying(view.replayPlaying);
          replayBar.setSlowMotion(view.replaySlowMotion);
        }
        hud.update({
          ...state,
          placing,
          // 回放期间 HUD 隐藏（主人要求：HUD 隐藏、球杆保留）
          visible: state.visible && gameStarted && !view.replayActive,
          messageTitle: placing
            ? 'PLACE CUE BALL'
            : (tip?.title ?? state.messageTitle ?? null),
          message: placing
            ? 'CLICK IN THE "D" AREA ON THE TABLE TO PLACE THE CUE BALL. PRESS ESC TO CANCEL.'
            : (tip?.body ?? state.message),
          messageKind: placing ? 'success' : (tip?.kind ?? state.messageKind),
        });
        placeBall?.update();
        /*
         * 调试面板：**每帧只做一次开关判断**（关闭时立刻返回，不取值、不格式化）。
         * 真正的采样由它自己节流到 10 Hz，见 `view/debugHud.ts` 文件头 §四。
         */
        debugHud?.frame(performance.now());
      },
    });
    hideBoot();
    console.info('[pcol] 场景加载完成，网格数 =', view.meshNames.length, view.meshNames);

    // ---- 第二步：FPC 输入层（原版键表）+ 母球摆位交互 ----
    const fpc = view.firstPersonController;
    const match = view.localMatch;
    const scene = view.babylonScene;
    if (fpc && match && scene) {
      // 摆位层：鼠标射线 → 预览球 → 左键放下（原版 inHand 子控制组的等价物）
      placeBall = createPlaceBallView({
        scene,
        canvas,
        match,
        fpc,
        onMessage: (text, kind) => view.setMessage(text, kind),
        isFpcCamera: () => view.cameraMode === 'fpc',
        /*
         * 菜单 / 暂停盒子 / ABOUT 期间不许摆位交互：
         * 即使内部还停在摆位态，鼠标也不再画落点、点击也不会真的放下母球
         * （主人实测：退出对局后鼠标仍能预览、甚至真的把母球放下）。
         */
        enabled: () => inGame(),
      });
      // 让 HUD/探针能看到「是否在摆位态」（GView 自己不持有摆位层）
      const placeHandle = placeBall;
      view.setPlacingSource(() => placeHandle.active);
      /*
       * 手中球自动进摆位（原版 `1.pretty.js` @5430：轮到你且 `inHand === 2` ⇒ 进 inHand 组）。
       *
       * `GView` 在应用 `GAME_STATE` 时回调这里；只认等级 2，
       * 摆好一次降成 1 之后不再自动进 —— 要玩家自己按 `P`（主人记的那个行为）。
       */
      view.setCancelPlaceInHand(() => {
        if (placeHandle.active) placeHandle.toggleInHand();
      });

      view.setAutoPlaceInHand(() => {
        if (!placeHandle.active) placeHandle.toggleInHand();
      });

      input = installFpcInput({
        pointerTarget: canvas,
        host: {
          fpc,
          cueBall: () => match.cueBallState(),
          /*
     * 只有**进了对局**才允许瞄准/出杆。
     *
     * 🔴 主人实测：菜单还开着（入场停留）时按 `W` 能俯身、按空格能击球。
     *    原版菜单期间整层游戏输入都是关的 ⇒ 这里用 `inGame()` 一起门控。
     */
    isMyTurn: () => inGame() && match.isMyTurn,
          submitShot: () => {
            // 菜单/暂停/ABOUT 期间不接出杆，也不弹提示（否则会刷出"球还在滚"这类误导文案）
            if (!inGame()) return { accepted: false } as const;
            const res = view.submitShot();
            view.setMessage(
              res.accepted ? null : (res.reason ?? '出杆被拒绝'),
              res.accepted ? 'info' : 'warn',
            );
            return res;
          },
          onHelp: () => hud.toggleHelp(),
    /*
     * `H` = 左上状态面板开关（原版没有这块面板，默认隐藏）。
     * 放在输入层而不是 HUD 自己监听：HUD 只负责画，键盘入口统一在 `fpcInput`。
     */
    onToggleStatus: () => hud.toggleStatus(),
          // `P` = 手中球摆位（原版）；`Shift+P` = 摆球编辑器（本工程新增的调试入口）
          onPlaceBall: (shift) => {
            if (shift) {
              /*
               * 摆球编辑器（`Shift+P`）**联机时不给用**：它能把任意球摆到任意位置，
               * 而服务端权威只认自己的局面 —— 本地摆完既不广播、也会在下一帧
               * `GAME_STATE`/关键帧到达时被覆盖，等于「摆了白摆」。单机随便用。
               */
              if (view.onlineMode) {
                view.setMessage('联机模式不支持摆球编辑器（会被服务端局面覆盖）', 'warn');
                return;
              }
              placeHandle.toggleEditor();
              return;
            }
            /*
             * 手中球摆放：**联机也放开**（T7 已把校验与落地放到服务端权威）。
             *
             * 这里不再做本地前置判断 —— 因为「轮到你 / 是不是手中球 / 落点合法」
             * 三件事现在只有服务端说了算（`Room.handlePlaceBall` 的三道闸）。
             * 客户端只负责进摆位态、点台面、把 `(x, z)` 发出去；
             * 服务端拒绝时会回一条带中文原因的 `ERROR`，由下面的 `ERROR` 处理器显示。
             */
            placeHandle.toggleInHand();
          },
          onCancel: () => {
      // 暂停盒子开着时，ESC 等于 RESUME（原版盒子也是 ESC 关闭）
      if (pauseBox?.isOpen) {
        pauseBox.close();
        menuTip = null;
        gameStarted = true;
        homeMenu?.hide();
        return;
      }
      // 摆位态：ESC 取消摆位（原版）
      if (placeHandle.active) {
        placeHandle.cancel();
        return;
      }
      if (aboutBox?.isOpen) {
        aboutBox.close();
        return;
      }
      if (gameStarted) {
        gameStarted = false;
        pauseBox?.open();
      }
    },
          isPlacing: () => placeHandle.active,
          /*
           * 🔴 球还在动（单机 SIMULATING / 联机回放）时**不许俯身瞄准**。
           *
           * 2026-11 主人实测：球还在滚的时候按 W 能蹲下去，而瞄准用的是
           * `holdAimAt()` 冻住的**出杆瞬间**母球位置，于是「瞄的是母球运动的起点」。
           * 原版在 SIMULATING 期间根本不接受输入（回合状态机），这里照此把门关上。
           */
          canAim: () => inGame() && view.canStartAiming(),
          // 菜单/暂停期间不提示（那时"不能瞄准"是正常的，不是球在滚）
      onAimBlocked: () => {
        if (inGame()) view.setMessage('球还在滚，等停了再瞄准', 'info');
      },
        },
      });
      canvas.focus?.();
    } else {
      console.warn('[pcol] FPC 未就绪，输入层未安装');
    }

    /*
     * ---- 第三步：量化调试面板（**独立装配点**，见 `view/debugHud.ts`）----
     *
     * 三条纪律（主人要求的「解耦 + 可控」）：
     * 1. 它**只读** `view` / `fpc` / `match` 的公开只读接口，不写任何游戏状态；
     * 2. 取数逻辑包在 `sources` 回调里 —— **关闭时这个回调一次都不会被调**；
     * 3. 挂载点是自建的 `#debug-panel`（`document.body` 下），与 `#hud` 无关。
     *
     * 默认关闭：跑起来页面上什么都没有；`?debug=1` 或按 `` ` `` / `F9` 才出现。
     */
    const readDebugCamera = (): DebugCamera => {
      const cameraFpc = view.firstPersonController;
      if (view.cameraMode === 'fpc' && cameraFpc) {
        // FPC 模式下 `pose` 才是 ground truth（相机的注视点由我们每帧写进去）
        return { mode: 'fpc', eye: cameraFpc.pose.eye, lookAt: cameraFpc.pose.lookAt };
      }
      const cam = view.activeCamera;
      const target =
        (cam as unknown as { target?: { x: number; y: number; z: number } } | null)?.target ?? null;
      return { mode: view.cameraMode, eye: cam?.position ?? null, lookAt: target };
    };

    debugHud = createDebugHud({
      /*
       * 渲染环境：**为什么要报这个**——
       *
       * 「同一份代码，他的机器卡」最常见的原因是**每帧要着色的像素数**不同：
       * 高 dpr 屏（笔记本 200% 缩放 / 4K 外接）下 `canvas.width` 可能是 CSS 尺寸的 2×，
       * 像素数是 **4 倍**。这个数从 DOM 就能读到，不必问 Babylon 要。
       */
      envSource: () => {
        const canvas = document.getElementById('render-canvas');
        if (!(canvas instanceof HTMLCanvasElement)) return null;
        // GPU 名称与硬件缩放只能问创建上下文的那个引擎（见 `GView.renderInfo()`）
        const info = view.renderInfo();
        return {
          cssWidth: canvas.clientWidth,
          cssHeight: canvas.clientHeight,
          bufferWidth: canvas.width,
          bufferHeight: canvas.height,
          devicePixelRatio: window.devicePixelRatio || 1,
          gpu: info?.renderer ?? null,
          hardwareScaling: info?.hardwareScaling ?? null,
          renderWidth: info?.renderWidth ?? null,
          renderHeight: info?.renderHeight ?? null,
          fpsCap: view.fpsCap,
          skippedFrames: view.skippedFrames,
        };
      },
      sources: () => {
        const aim = view.aimDebug;
        return {
          hud: latestHudState,
          fpc: view.firstPersonController,
          match: view.localMatch,
          camera: readDebugCamera(),
          stickPosePitch: view.stickHandle?.posePitch ?? null,
          prediction: aim.prediction,
          aimTargetIsLegal: aim.targetIsLegal,
          aimSegments: aim.segments,
          crosshairAlpha: aim.globalAlpha,
          otherStick: (() => {
            const info = view.remoteAimInfo();
            if (!info) return null;
            const mesh = view.otherStickMeshPosition();
            const local = view.localMatch?.cueBallState() ?? null;
            const dist = mesh && local ? Math.hypot(mesh.x - local.x, mesh.z - local.z) : null;
            return {
              visible: info.visible,
              fromSeat: info.fromSeat,
              ageMs: info.ageMs,
              cueX: info.pose ? info.pose.cueX : 0,
              cueZ: info.pose ? info.pose.cueZ : 0,
              localCueX: local ? local.x : null,
              localCueZ: local ? local.z : null,
              meshX: mesh ? mesh.x : null,
              meshY: mesh ? mesh.y : null,
              meshZ: mesh ? mesh.z : null,
              distToCue: dist,
              stroking: info.stats.stroking,
              packets: info.stats.aimPackets,
              meshEnabled: view.otherStickMeshEnabled(),
              minGap: info.stats.minGap,
            };
          })(),
          localAim: view.localAimStats(),
          stickMeshes: view
            .stickMeshes()
            .map((s) => `${s.name}:${s.enabled ? 'on' : 'off'}@${s.x.toFixed(2)},${s.z.toFixed(2)}`)
            .join(' | '),
        };
      },
    });

    /*
     * ---- 第四步：⚙ 设置（`O` 打开；`?settings=1` 直接打开）----
     *
     * 职责划分（`docs/21` 有完整说明）：
     *   `view/settings.ts`      纯逻辑：schema + 校验 + localStorage + 订阅
     *   `view/settingsPanel.ts` 只画 DOM、把点击变成 `store.set()`
     *   **这里**               订阅 → 把值**应用**到渲染
     *
     * 以后加一项设置：schema 加一条 + 下面 apply 加一个分支，面板自己不用动。
     */
    const applySettings = (state: ReturnType<typeof settings.get>): void => {
      view.setFpsCap(state.fpsCap);
      view.setRenderScale(state.renderScale);
    };
    applySettings(settings.get());
    settings.subscribe(applySettings);
    settingsPanel = createSettingsPanel({ store: settings });

    /*
     * ---- 主菜单（原版 `.game-side-menu`）+ 入场飞入 ----
     *
     * 原版顺序：场景就绪 → 相机从远处飞入（`_enterAnimation`）→ 飞完才 `activate()` 主菜单
     * → 选模式后才进局、HUD 才出现。这里同样用 `setIntroDoneHandler()` 串起来。
     */
    homeMenu = createHomeMenu({
      /*
       * ⚠️ 挂到 `body` 而**不是** `#hud`：主菜单要在"进局前"显示，而那时 HUD 整体是
       * `display:none`（`pcol-hud-hidden`）——挂在里面会一起被隐藏（实测 rect 全 0）。
       */
      host: document.body,
      visible: false,
      onSelect: (id) => {
        if (id === 'settings') {
          settingsPanel?.setOpen(true);
          return;
        }
        if (id === 'online') {
          menuTip = {
            title: 'ONLINE',
            body: 'OPEN THIS PAGE WITH ?connect=1&room=<ROOM> ON BOTH DEVICES TO PLAY ON THE LAN.',
            kind: 'warn',
          };
          return;
        }
        if (id === 'about') {
          aboutBox?.open();
          return;
        }
        // SINGLE PLAY / PRACTICE：都是本地对局（练习只是不记分的说法）
        menuTip =
          id === 'practice'
            ? { title: 'PRACTICE', body: 'FREE PRACTICE · PRESS H FOR STATE, O FOR SETTINGS.', kind: 'success' }
            : null;
        gameStarted = true;
        view.setGameInputEnabled(true);
        homeMenu?.hide();
        /*
         * QUIT 之后重新开局 = **复位球**（QUIT 时球是保持原样的，只有这里才摆回去）。
         * 首次从菜单开局不用复位（构造时就是新的一局）。
         */
        if (pendingReset) {
          view.restartMatch();
          pendingReset = false;
        }
        /*
         * 原版：点了模式之后，相机才从**入场停留位**运动到开球位
         * （见 `gview.beginPlayTransition()`，同一套极坐标 + easeInOut）。
         */
        view.beginPlayTransition();
      },
    });

    aboutBox = createAboutBox(document.body);

    /*
     * 暂停入口：右上角按钮（原版 `.pause-button`）与 `ESC` 都回主菜单。
     * 回菜单时把 `gameStarted` 置回 false ⇒ HUD 隐藏、菜单显示（等价原版暂停盒子）。
     */
    /*
     * 暂停盒子（原版 `.game-box.stack-box.pause-box`）：
     * RESUME 继续 / RESTART **原地重开一局**（球复位、换人开球，留在对局）
     * / CONTROLS GUIDE 打开帮助 / QUIT 回主菜单（球保持不动，下次开局才复位）。
     */
    const resumeGame = (): void => {
      pauseBox?.close();
      menuTip = null;
      gameStarted = true;
      view.setGameInputEnabled(true);
      homeMenu?.hide();
    };

    pauseBox = createPauseBox({
      host: document.body,
      onSelect: (action) => {
        if (action === 'resume') {
          resumeGame();
          return;
        }
        if (action === 'controls') {
          // 帮助面板挂在 HUD 内部，必须先恢复 HUD 再打开
          resumeGame();
          hud.toggleHelp();
          return;
        }
        /*
         * RESTART 与 QUIT 是**两件不同的事**（主人 2026-10 明确）：
         *
         * | 动作 | 球 | 相机 | 界面 |
         * |---|---|---|---|
         * | RESTART | **全部复位**、换人开球 | 留在对局机位 | 留在对局，收起暂停盒子 |
         * | QUIT | **保持不动** | 退回菜单机位 | 回主菜单（下次开局才复位） |
         */
        if (action === 'restart') {
          pauseBox?.close();
          menuTip = null;
          gameStarted = true;
          view.setGameInputEnabled(true);
          homeMenu?.hide();
          view.restartMatch();
          return;
        }

        // QUIT：先起身（若还在俯身），再退相机 + 回菜单
        pauseBox?.close();
        menuTip = null;
        placeBall?.cancel();

        const finishQuit = (): void => {
          gameStarted = false;
          pendingReset = true;
          view.setGameInputEnabled(false);
          // 原版退出对局后**视角会自己退回菜单机位**
          view.returnToEntry();
          homeMenu?.show();
        };
        const aimNow = fpc;
        if (aimNow && aimNow.aimTransition > 0.01) {
          // 瞄准态：先站起来（原版即使 QUIT 也会把俯身补间走完）
          aimNow.standUp();
          const startedAt = performance.now();
          const step = (): void => {
            if (aimNow.aimTransition <= 0.01 || performance.now() - startedAt > 800) finishQuit();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        } else {
          finishQuit();
        }
      },
    });

    /*
     * ---- 回放（原版 `replay-control`）----
     *
     * 回放对象 = **最近一杆**（`LocalMatch.lastTrace`）；两人回放的是同一杆。
     * 回放期间：HUD 隐藏、球杆保留、物理停摆（`gview` 里只推进回放播放器）。
     */
    replayBar = createReplayBar(document.body, {
      onPlay: () => view.replayPlay(),
      onPause: () => view.replayPause(),
      onSeek: (ratio) => view.replaySeek(ratio),
      onClose: () => stopReplay(),
    });

    const startReplay = (): void => {
      if (view.replayActive) return;
      if (!view.startReplay()) {
        view.setMessage('还没有可回放的杆', 'warn');
        return;
      }
      replayBar?.open();
      replayBar?.setPlaying(view.replayPlaying);
      replayBar?.setProgress(0);
      menuTip = null;
    };

    const stopReplay = (): void => {
      if (!view.replayActive) return;
      view.exitReplay();
      replayBar?.close();
    };

    hud.setReplayHandler(startReplay);

    /*
     * 回放键位（原版口径）：`SPACE` 播放/暂停、按住 `S` 慢动作（0.25×）、`Esc` 关闭。
     */
    window.addEventListener('keydown', (ev) => {
      if (!view.replayActive) return;
      if (ev.key === ' ') {
        ev.preventDefault();
        if (view.replayPlaying) view.replayPause();
        else view.replayPlay();
        return;
      }
      if (ev.key === 's' || ev.key === 'S') {
        ev.preventDefault();
        view.replaySetSlowMotion(true);
        return;
      }
      // 原版 `C`：切换回放机位
      if (ev.key === 'c' || ev.key === 'C') {
        ev.preventDefault();
        view.replayCycleCamera();
      }
    });
    window.addEventListener('keyup', (ev) => {
      if (!view.replayActive) return;
      if (ev.key === 's' || ev.key === 'S') view.replaySetSlowMotion(false);
    });

    // 右上暂停按钮：打开暂停盒子（原版点 ❚❚ 就是这个）
    const openPause = (): void => {
      if (!gameStarted) return;
      gameStarted = false;
      // 暂停期间不接对局输入（也不再显示手中球标记/摆位预览）
      view.setGameInputEnabled(false);
      /*
       * 🔴 光关 `gview` 的手中球提示不够：`placeBallView` 自己收 pointermove/pointerdown，
       *    只要它还 active，鼠标就仍显示落点预览、点一下还真的会把母球放下。
       *    所以离开对局时必须显式 `cancel()` 退出摆位态。
       */
      placeBall?.cancel();
      pauseBox?.open();
    };
    hud.setPauseHandler(openPause);

    /*
     * `Esc` 的暂停入口要**单独挂 window 监听**：
     * 输入层里 `Esc` 只绑在"摆位子控制组"上（原版 gaming 组里 Esc 没有绑定，
     * 见 `view/fpcInput.ts` 的说明），所以游戏内按 Esc 不会走 `onCancel`。
     */
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      if (view.replayActive) {
        ev.preventDefault();
        stopReplay();
        return;
      }
      if (pauseBox?.isOpen) {
        ev.preventDefault();
        pauseBox.close();
        menuTip = null;
        gameStarted = true;
        view.setGameInputEnabled(true);
        homeMenu?.hide();
        return;
      }
      if (aboutBox?.isOpen) {
        ev.preventDefault();
        aboutBox.close();
        return;
      }
      // 摆位态交给输入层（Esc = 取消摆位）
      if (placeBall?.active) return;
      if (gameStarted) {
        ev.preventDefault();
        openPause();
      }
    });

    // 入场飞入：从"加载完成时的相机位"飞到原版机位（半径 3.1 m、-70°），飞完才出菜单
    view.setIntroDoneHandler(() => {
      homeMenu?.show();
    });
    view.startIntro();
    console.info(
      `[pcol] 设置：帧率上限 ${settings.get().fpsCap || '不限'} · 渲染倍率 ${settings.get().renderScale || '跟随屏幕'}`,
    );

    // ---- 一杆结束：把判罚结果写到 HUD ----
    view.setMessage(
      '按 W 蹲下瞄准，滚轮调力度，空格出杆；P 摆母球（Shift+P 摆任意球）；O 设置',
      'info',
    );
  } catch (err) {
    const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
    showError('球桌场景加载失败', detail);
    console.error('[pcol] 场景加载失败:', err);
    return;
  }

  // ---- 第三步：连服务端并入座；联机之后由服务端权威（T4）+ 关键帧回放（T5）驱动 ----
  if (!shouldConnect()) {
    console.info('[pcol] 已跳过服务端连接（加 ?connect=1 可强制尝试）');
  } else {
    const net = new NetClient(resolveWsUrl());

    net.on<RoomStatePayload>('ROOM_STATE', (data) => {
      console.info('[pcol] 房间状态:', data);
      const other = data?.seats?.find((s) => s.playerId !== net.myPlayerId);
      if (other)
        view.setMessage(`对手已就位：${other.displayName}（座位 ${other.index + 1}）`, 'info');
    });

    net.on<{ code: string; message: string }>('ERROR', (data) => {
      console.error('[pcol] 服务端错误:', data);
      view.onServerError(`${data?.code ?? 'ERROR'}：${data?.message ?? '服务端拒绝了这条消息'}`);
    });

    // ---- 关键帧：服务端发来的是「JSON 前缀 + 二进制尾巴」，NetClient 已把尾巴填进 payload ----
    net.on<ShotResultPayload>('SHOT_RESULT', (data) => {
      const bytes = data?.trace;
      const trace = bytes ? decodeTrace(bytes) : null;
      if (!trace) {
        view.onServerError('收到一杆结果，但关键帧解析失败');
        return;
      }
      // 早发的 SHOT 可能让关键帧在「杆还没碰到球」时就到 ⇒ 由 GView 决定缓存还是立刻播
      /*
       * 🔴 出杆提前量（`docs/19` §10）：只对**对手那一杆**非 0。
       *
       * 出杆方本地要等 `strokeLeadInSeconds(power)`（= 杆头碰到球的时刻）才起播；
       * 对手若收到就播，会比出杆方早 0.4–0.7 s 看到球动（2026-11 主人实测）。
       * 这个量只是 `power` 的纯函数，两端各算一次就得到同一个数。
       */
      const leadIn = data.playerIndex === net.mySeat ? 0 : strokeLeadInSeconds(data.shot.power);
      /*
       * ---- ① 对手那根杆的击球动画（2026-11）----
       *
       * 只对**别人那一杆**播：自己那一杆走本地 `beginStroke()`（`GView.shoot()` 里）。
       * 顺序很重要：先让杆动起来，再交关键帧给 `receiveTrace()` ——
       * 它在 `leadIn` 之后才起播球，而杆的"触球时刻"由 `beginStroke()` 的返回值决定，
       * 两者都是 `power` 的纯函数 ⇒ 画面与球同一次呼吸。
       */
      if (data.playerIndex !== net.mySeat) {
        view.playOtherStroke(data.shot, data.cue);
      }
      view.receiveTrace(trace, data.judge, leadIn);
    });

    // ---- 权威局面：播放期间会被 GView 暂存，播完再应用 ----
    net.on<GameStatePayload>('GAME_STATE', (data) => {
      if (data) view.applyGameState(data);
    });

    net.on<BallInHandPayload>('BALL_IN_HAND', (data) => {
      console.info('[pcol] 母球手中球:', data);
    });

    /*
     * ---- T2「双方看得见对方的球杆」 ----
     *
     * 下行：对手的姿态（服务端只转发、不回发自己）。
     * 上行：`GView` 每帧算出自己的姿态，按 15 Hz + 变化门节流后进这里
     *       （节流逻辑在 `net/aimThrottle.ts`，可单测）。
     *
     * ⚠️ 上行必须**忽略返回值**：没连上时 `sendAimState()` 静默返回 false ——
     *    这条是持续流，不该因为它弹错误提示。
     */
    /*
     * ---- ③ 切标签页回来不重播 ----
     *
     * 后台标签页的 `requestAnimationFrame` 被浏览器停掉 ⇒ 关键帧回放卡在第一帧，
     * 切回来就像"整杆重播"。这里在页面重新可见时**直接跳到本杆结果**。
     *
     * ⚠️ 用 `visibilitychange` 而不是 `blur/focus`：停 rAF 的判断标准就是可见性。
     */
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      view.fastForwardPlayback();
    });

    net.on<AimStatePayload>(Op.AIM_STATE, (data) => {
      if (data) view.applyRemoteAim(data);
    });

    try {
      await net.connect({
        roomId: queryParam('room') ?? 'default',
        displayName: queryParam('name') ?? 'PLAYER 1',
        stickName: 'stickAlpha',
      });
      console.info(`[pcol] 已入座：seat = ${net.mySeat}, playerId = ${net.myPlayerId}`);

      /*
       * 进入联机模式：关掉本地权威、锁定座位、把出杆改成发消息。
       *
       * ⚠️ 顺序：必须**先** `enterOnline()` 再接后续消息——否则第一杆的
       *    `SHOT_RESULT` 可能在本地权威还开着的时候到达，两套逻辑会各写一次球位。
       */
      // 上行：把本帧姿态交给网络层（节流在 gview 里做，见 `net/aimThrottle.ts`）
      view.setLocalAimSink((state) => {
        net.sendAimState({
          active: state.active,
          aimYaw: state.aimYaw,
          aimPitch: state.aimPitch,
          spinSide: state.spinSide,
          spinTop: state.spinTop,
          power: state.power,
          cue: { x: state.cueX, z: state.cueZ },
        });
      });

      view.enterOnline({
        seat: net.mySeat,
        submitShot: (params) => {
          net.submitShot({
            power: params.power,
            aimYaw: params.aimYaw,
            aimPitch: params.aimPitch,
            spinSide: params.sideSpin,
            spinTop: params.verticalSpin,
          });
        },
      });
      view.setMessage(`已加入房间，座位 ${net.mySeat + 1}`, 'info');

      /*
       * 手中球摆放（T7）：联机时把「点台面选好的落点」交给服务端裁决。
       *
       * 校验（轮次 / 是否手中球 / 落点在不在合法区）全在服务端，客户端只发意图；
       * 落地的母球位置由服务端 `World.placeBall` 决定，然后随 `GAME_STATE` 回来。
       *
       * ⚠️ 传 `y = 0`：协议里的 `y` 服务端**一律忽略**（只有 `x/z` 参与校验），
       *    否则改包就能把母球放到台面以下（见 `handover/_report-T7.md`）。
       */
      setOnlinePlaceBallSender((x, z) => net.placeBall(x, 0, z));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.warn('[pcol] 连接服务端失败:', detail);
      view.setMessage(`连接服务端失败：${detail}`, 'warn');
    }
  }

  /*
   * 调试句柄。
   *
   * `tools/smoke_render.py` 靠它把相机移到特写位置；
   * M4a 的「能打一杆」临时探针（`tools/_shoot_probe.py`）靠它读
   * FPC 状态、本地物理世界与 `ShotLog`。
   * 只在开发态挂出来，生产构建里不会污染全局。
   */
  if (import.meta.env.DEV) {
    (globalThis as { __pcol?: unknown }).__pcol = {
      view,
      hud,
      input,
      /** 🔧 量化调试面板句柄（`?debug=1` 或 `` ` `` / `F9` 开关；见 `view/debugHud.ts`） */
      debugHud,
      /** 探针用：等价于在页面上按键/滚轮，但不受事件时序影响 */
      api: {
        /** 探针：对手球杆状态（T2；`null` = 还没收到过对手姿态） */
        remoteAim: () => view.remoteAimInfo(),
        /** 直接设置力度（0..1） */
        setPower: (p: number) => view.firstPersonController?.setPower(p),
        /** 直接设置塞杆（−1..1；`side` 正 = 右塞） */
        setSpin: (side: number, vertical: number) =>
          view.firstPersonController?.setSpinNormalized(side, vertical),
        /** 直接设置仰角（弧度） */
        setElevation: (rad: number) => view.firstPersonController?.setElevation(rad),
        /** 直接设置瞄准角（弧度） */
        setAimYaw: (rad: number) => view.firstPersonController?.setAimYaw(rad),
        /** 进入 / 退出瞄准态 */
        setAiming: (on: boolean) => view.firstPersonController?.setLocalState(on ? 1 : 0),
        /** 切换相机模式（'fpc' | 'observer'） */
        setCamera: (mode: 'fpc' | 'observer') => view.setCameraMode(mode),
        /** 出杆 */
        shoot: () => view.submitShot(),
        /**
         * 出杆动画状态（探针用）。
         *
         * `pending` = 已经按下出杆、球杆正在做「回拉 → 送杆」，物理还没发杆；
         * `leadingSpace` = 杆头相对触球点的位移（静止时 −0.015）。
         * 原版同样把物理推迟 `_phxStrokeDelay` 秒（见 `view/gview.ts` 的 `pendingShot`）。
         */
        strokeState: () => ({
          pending: view.shotPending,
          stroking: view.stickStroking,
          leadingSpace: Number(view.stickLeadingSpace.toFixed(5)),
        }),
        /** 当前相机位姿（探针用：验证出杆后相机不跟母球） */
        cameraPose: () => {
          const cam = view.activeCamera;
          const fpc = view.firstPersonController;
          if (!cam) return null;
          /*
           * FPC 模式下 `position` / 注视点由 `FirstPersonController.pose` 每帧写进相机，
           * 直接读它才是**ground truth**（Babylon 3.2 的 `TargetCamera` 没有公开的
           * `target` 访问器，读相机对象拿不到注视点）。观察相机则读 `ArcRotateCamera.target`。
           */
          const orbitTarget = (cam as unknown as { target?: { x: number; y: number; z: number } })
            .target;
          const look = view.cameraMode === 'fpc' && fpc ? fpc.pose.lookAt : orbitTarget;
          return {
            position: {
              x: Number(cam.position.x.toFixed(6)),
              y: Number(cam.position.y.toFixed(6)),
              z: Number(cam.position.z.toFixed(6)),
            },
            lookAt:
              look && look.x !== undefined
                ? {
                    x: Number(look.x.toFixed(6)),
                    y: Number(look.y.toFixed(6)),
                    z: Number(look.z.toFixed(6)),
                  }
                : null,
            mode: view.cameraMode,
          };
        },
        /** 球杆网格的 12 元世界矩阵（探针用：验证球杆朝向与相机对齐） */
        stickMatrix: () => {
          const mesh = view.stickHandle?.mesh;
          if (!mesh) return null;
          mesh.computeWorldMatrix(true);
          const m = mesh.getWorldMatrix().m;
          return {
            visible: mesh.isVisible,
            xAxis: [m[0], m[1], m[2]],
            yAxis: [m[4], m[5], m[6]],
            zAxis: [m[8], m[9], m[10]],
            translation: [m[12], m[13], m[14]],
          };
        },
        /** 一杆的完整记录（球位变化 / ShotLog / 判罚） */
        lastShot: () => view.lastShot,
        /** 当前全部球位（渲染侧，读的是网格） */
        ballPositions: () =>
          view.ballMeshes.map((m) => ({
            x: Number(m.position.x.toFixed(6)),
            y: Number(m.position.y.toFixed(6)),
            z: Number(m.position.z.toFixed(6)),
            enabled: m.isEnabled(),
          })),
        /** 物理世界的球位（用于证明「渲染位 == 物理位」） */
        physicsBallPositions: () =>
          (view.localMatch?.world.balls ?? []).map((b) => ({
            x: Number(b.position.x.toFixed(6)),
            y: Number(b.position.y.toFixed(6)),
            z: Number(b.position.z.toFixed(6)),
            active: b.active,
          })),
        /** 母球当前线速度（验证瞄准方向 → 冲量方向这条链） */
        cueVelocity: () => {
          const cue = view.localMatch?.world.cueBall;
          if (!cue) return null;
          return {
            x: Number(cue.v.x.toFixed(6)),
            y: Number(cue.v.y.toFixed(6)),
            z: Number(cue.v.z.toFixed(6)),
          };
        },
        /** 渲染位与物理位的最大偏差 */
        meshPhysicsDelta: () => view.localMatch?.maxMeshPhysicsDelta() ?? null,
        /** 对局阶段（0 = READY，1 = SIMULATING，2 = 播放关键帧） */
        phase: () => view.localMatch?.phase ?? -1,
        /**
         * 联机状态（端到端探针用）。
         *
         * `playing` = 正在播服务端的关键帧；`waiting` = 已出杆、在等 `SHOT_RESULT`。
         */
        online: () => ({
          online: view.onlineMode,
          playing: view.isPlayingTrace,
          waiting: view.waitingForServer,
          progress: Number(view.playbackProgress.toFixed(4)),
          authority: view.localMatch?.authorityEnabled ?? true,
        }),
        /** 局面（比分 / 目标球 / 击球方） */
        frame: () => view.localMatch?.frame ?? null,
        /**
         * 维度 B 的完整状态（**「只能打一杆」那条链的探针入口**）。
         *
         * `hotseat` / `mySeat` / `playerIndex` / `isMyTurn` 四个字段一次给全，
         * 端到端脚本可以直接把它们贴进报告。
         */
        match: () => {
          const m = view.localMatch;
          if (!m) return null;
          return {
            hotseat: m.hotseat,
            mySeat: m.mySeat,
            playerIndex: m.playerIndex,
            isMyTurn: m.isMyTurn,
            inHand: m.inHand,
            inHandLevel: m.inHandLevel,
            phase: m.phase,
            shotCount: m.shotCount,
          };
        },
        /** 母球摆位态的完整快照（预览位置 / 合法性 / 被拒原因） */
        /** ⚙ 设置面板：读状态 / 开关（探针用） */
        settings: () => ({
          stored: settings.get(),
          fpsCap: view.fpsCap,
          renderScale: view.renderScale,
          skipped: view.skippedFrames,
          open: settingsPanel?.open ?? false,
          rendered: settingsPanel?.renderedValues() ?? null,
        }),
        openSettings: (on?: boolean) => {
          if (!settingsPanel) return false;
          if (on === undefined) settingsPanel.toggle();
          else settingsPanel.setOpen(on);
          return settingsPanel.open;
        },
        placeBallState: () => placeBall?.state() ?? null,
        /** D 区与台面几何（探针算目标点用；就是 placeBall.ts 推导出来的那一份） */
        placeBallRegion: () => placeBall?.validRegion ?? null,
        /** 世界坐标 → 画布 CSS 坐标（端到端脚本用真实鼠标点某个世界点） */
        worldToScreen: (x: number, y: number, z: number) =>
          placeBall?.worldToScreen(x, y, z) ?? null,
        /** 画布 CSS 坐标 → 台面落点（自检「投影 ↔ 反投影」是否一致） */
        pickTable: (screenX: number, screenY: number) =>
          placeBall?.pickTable(screenX, screenY) ?? null,
        /** 直接切换摆位态（探针用；正常玩法请用真实按键 P / Shift+P / Esc） */
        placeBallToggle: (mode: 'in-hand' | 'editor') => {
          if (!placeBall) return false;
          if (mode === 'editor') placeBall.toggleEditor();
          else placeBall.toggleInHand();
          return placeBall.active;
        },
        /** 直接退出摆位态 */
        placeBallCancel: () => placeBall?.cancel(),
        /** 直接设置母球手中球等级（0/1/2；造「已摆过一次」那一档用 —— 区域仍是 D 区） */
        setInHandLevel: (level: 0 | 1 | 2) => view.localMatch?.setInHandLevel(level),
        /** HUD 状态 */
        hudState: () => view.hudState(),
        /**
         * 🔧 调试面板状态（探针用；等价于按 `` ` `` / `F9` 或加 `?debug=1`）。
         *
         * `on` 省略 = 只读；给了就设成该状态。返回当前开关与最近一次报告文本。
         */
        debugPanel: (on?: boolean) => {
          if (!debugHud) return null;
          if (on !== undefined) debugHud.setEnabled(on);
          return {
            enabled: debugHud.enabled,
            panelId: '#debug-panel',
            text: debugHud.reportText(),
          };
        },
        /**
         * FPC 相机子系统的内部状态（只读）。
         *
         * 逐帧探针（`tools/_cam_probe.py`）用它把「相机位姿」拆成
         * 「轨道角 / 角速度 / 注视点目标」逐个观察，判断跳变来自哪一环。
         */
        fpcDebug: () => view.firstPersonController?.cameraDebug() ?? null,
      },
    };
  }

  console.info('[pcol] 客户端已启动。', {
    view,
    ballCount: view.ballMeshes.length,
    beautify: view.beautifyReport,
    table: view.tableMaterialReport,
    physicsBalls: view.localMatch?.world.balls.length ?? 0,
  });
}

void main();
