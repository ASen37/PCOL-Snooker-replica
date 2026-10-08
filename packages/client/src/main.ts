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

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#render-canvas');
  if (!canvas) throw new Error('找不到 #render-canvas');

  const view = new GView({ canvas });

  const net = new NetClient(resolveWsUrl());
  const strokeInput = new StrokeInputController((shot) => net.submitShot(shot));

  // 仅作连通性验证的占位：M0 阶段先确认协议编解码与握手能跑通
  net.on('ROOM_STATE', (data) => {
    console.info('[pcol] 房间状态:', data);
  });
  net.on('ERROR', (data) => {
    console.error('[pcol] 服务端错误:', data);
  });

  try {
    await net.connect({ roomId: 'default', displayName: 'PLAYER 1', stickName: 'stickAlpha' });
    console.info('[pcol] 已连接服务端，seat =', net.mySeat);
  } catch (err) {
    console.warn('[pcol] 连接服务端失败（M0 阶段可忽略，服务端尚未实现房间逻辑）:', err);
  }

  // TODO(M1)：view.launch() 实现后替换掉下面这行
  console.info('[pcol] 客户端骨架已启动。渲染与权威模拟均未实现。', { view, strokeInput });
}

void main();
