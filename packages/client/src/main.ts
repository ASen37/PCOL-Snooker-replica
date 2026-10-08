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
 * | 本地建物理世界 | ❌ **不再做**——物理只在服务端 |
 *
 * ## M1-1 的启动顺序（有意为之）
 *
 * **先渲染，后连网**。理由：渲染失败（Babylon UMD 不兼容 / 贴图 404）是
 * M1-1 要撞的假设，而服务端此刻还没有房间逻辑——如果先连网，
 * 连接失败的噪音会盖住真正要看的渲染结果。
 */
import { GView } from './view/gview.js';
import { NetClient } from './net/connection.js';
import { StrokeInputController } from './input/strokeInput.js';

/** WebSocket 地址：同源（生产由服务端托管）或 Vite 代理（开发） */
function resolveWsUrl(): string {
  const base = import.meta.env.DEV
    ? `ws://${location.hostname}:5173`
    : `ws://${location.host}`;
  return `${base}/ws`;
}

/**
 * 是否尝试连接服务端。
 *
 * ## 为什么 M1 阶段默认不连
 *
 * 服务端的房间逻辑要到 **M4b** 才实现。此刻默认去连只会得到
 * 「WebSocket 握手失败」的控制台报错——而 M1 要看的恰恰是渲染结果，
 * 那条报错会一直污染自检输出（人看和脚本看都一样）。
 *
 * 所以改成**显式触发**：
 * - 生产/单机形态（由我们自己的 Node 服务端托管，端口 7777）→ 自动连
 * - 开发态（Vite :5173）→ 只有加 `?connect=1` 才连
 *
 * ⚠️ 到 M4b 时这里应当恢复为「总是尝试连接 + 失败时在 HUD 上提示」。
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
  if (titleEl) titleEl.textContent = title;
  if (bootDetail) bootDetail.textContent = detail;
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

  // ---- 第一步：渲染（M1-1 的核心验证点）----
  try {
    await view.launch({ onProgress: setProgress });
    hideBoot();
    console.info('[pcol] 场景加载完成，网格数 =', view.meshNames.length, view.meshNames);
  } catch (err) {
    const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
    showError('球桌场景加载失败', detail);
    console.error('[pcol] 场景加载失败:', err);
    return;
  }

  // ---- 第二步：连服务端（M4b 才实现，M1 阶段默认不连，理由见 shouldConnect）----
  if (!shouldConnect()) {
    console.info('[pcol] 已跳过服务端连接（M1 阶段；加 ?connect=1 可强制尝试）');
  } else {
    const net = new NetClient(resolveWsUrl());

    net.on('ROOM_STATE', (data) => {
      console.info('[pcol] 房间状态:', data);
    });
    net.on('ERROR', (data) => {
      console.error('[pcol] 服务端错误:', data);
    });

    // TODO(M4a)：把 StrokeInputController 接上 FPC 相机 —— 它的构造需要一个把
    //           击球参数发出去的闭包，而现在还没有可交互的瞄准环节。
    void new StrokeInputController((shot) => net.submitShot(shot));

    try {
      await net.connect({ roomId: 'default', displayName: 'PLAYER 1', stickName: 'stickAlpha' });
      console.info('[pcol] 已连接服务端，seat =', net.mySeat);
    } catch (err) {
      console.warn('[pcol] 连接服务端失败（M1 阶段可忽略，服务端尚未实现房间逻辑）:', err);
    }
  }

  // TODO(M1-2)：Pcol* 材质 + 光照探针 + 22 个球体 + 球杆模型
  // TODO(M4a)：FPC 相机接管（view/fpc.ts 已留好接口）

  /*
   * 调试句柄。
   *
   * `tools/smoke_render.py` 靠它把相机移到特写位置——否则自检只能判断
   * 「画面有没有变黑」，看不清球的颜色、球杆姿态这类细节对不对。
   * 只在开发态挂出来，生产构建里不会污染全局。
   */
  if (import.meta.env.DEV) {
    (globalThis as { __pcol?: unknown }).__pcol = { view };
  }

  console.info('[pcol] 客户端已启动。', {
    view,
    ballCount: view.ballMeshes.length,
    // 材质处理的结果——自检时会打印出来，便于核对哪一步没生效
    beautify: view.beautifyReport,
    table: view.tableMaterialReport,
  });
}

void main();
