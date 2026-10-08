/**
 * LAN 房间发现（UDP 广播）—— 🔷 **扩展功能，本期不实现**。
 *
 * ## 状态与决议
 *
 * **决议（2026-10，主人确认）**：本期**只做手动输 IP 直连**。
 * 本文件**保留为代码骨架**，列为将来可能开发的扩展项。
 * 详见 docs/10 §7.6。
 *
 * ## 为什么广播不是「建立连接」的方式
 *
 * 两条路的**连接方式完全相同**，始终是直连：
 * ```
 * 有广播：服务端 ──UDP广播──→「我在 192.168.1.5:7777」→ 玩家点加入 ──直连──→ ws://IP:7777/ws
 * 无广播：玩家自己输 192.168.1.5:7777 ──────────────────────────────直连──→ ws://IP:7777/ws
 * ```
 * 广播只解决「我怎么知道 IP 是多少」，不参与连接建立。
 *
 * 📌 术语澄清：本项目**不是 P2P（端到端）**，而是「客户端直连服务端」——
 * 一位玩家顺便跑了服务端进程，另一位连上去。属 **C/S 直连**。
 *
 * ## 为什么必须由服务端进程代劳
 *
 * 浏览器沙箱做不了 UDP 多播（JS 里没有裸 UDP socket），
 * 所以「扫描」只能由本机的服务端进程执行。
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
 * ⚠️ TODO(扩展功能)：实现。注意 Windows 防火墙可能需要放行 UDP 7778；
 *    且部分路由器/AP 开启「客户端隔离」后广播根本不通——
 *    这也是本期不做它的原因之一。
 */
export function startBroadcast(_beacon: () => DiscoveryBeacon): void {
  throw new Error('startBroadcast 尚未实现（扩展功能，见 docs/10 §7.6）');
}

/** 监听局域网内的房间广播 */
export function scanForRooms(_timeoutMs = 3000): Promise<DiscoveryBeacon[]> {
  throw new Error('scanForRooms 尚未实现（扩展功能，见 docs/10 §7.6）');
}
