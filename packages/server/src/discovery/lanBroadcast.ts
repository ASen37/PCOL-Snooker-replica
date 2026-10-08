/**
 * LAN 房间发现（UDP 广播）。
 *
 * 背景（docs/10 §7.6）：
 * **浏览器本身做不了 UDP 多播**，所以发现逻辑必须放在服务端进程里。
 * 这也正是「单机/联机都需要服务端进程」的一个额外好处。
 *
 * ⚠️ 优先级：手动输 IP 是保底方案（必做），UDP 广播是增强（可选，docs/10 §10.1 O4）。
 *    当前只留接口，不实现。
 */

/** 广播包内容 */
export interface DiscoveryBeacon {
  roomId: string;
  hostName: string;
  port: number;
  playerCount: number;
  protocolVersion: number;
}

/** UDP 广播端口（与游戏端口分开，避免与 WebSocket 混用） */
export const DISCOVERY_PORT = 7778;

/** 广播间隔（毫秒） */
export const DISCOVERY_INTERVAL_MS = 2000;

/**
 * 启动周期性广播。
 *
 * ⚠️ TODO(M4.5)：实现。注意 Windows 防火墙可能需要放行 UDP 7778。
 */
export function startBroadcast(_beacon: () => DiscoveryBeacon): void {
  throw new Error('startBroadcast 尚未实现（M4.5，可选增强）');
}

/** 监听局域网内的房间广播 */
export function scanForRooms(_timeoutMs = 3000): Promise<DiscoveryBeacon[]> {
  throw new Error('scanForRooms 尚未实现（M4.5，可选增强）');
}
