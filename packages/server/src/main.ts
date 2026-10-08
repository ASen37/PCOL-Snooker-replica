/**
 * 服务端入口（骨架）。
 *
 * 来源：docs/10 §8 单机进程模型
 *
 * ```
 * Node 进程启动
 *   ├─ 监听 7777（HTTP + WebSocket 复用同一端口，避免两条防火墙规则）
 *   ├─ HTTP  ：托管客户端静态产物（packages/client/dist）
 *   ├─ WebSocket：房间 / 座位 / 权威模拟
 *   └─ 自动打开默认浏览器 → http://127.0.0.1:7777
 * ```
 *
 * ⚠️ 设计要点（docs/10 §8.2）：
 *    **单机与联机共用 100% 服务端代码路径**，区别只是连接来自
 *    `127.0.0.1` 还是 `192.168.x.x`。所以单机模式本身就是联机模式的最强回归测试。
 *
 * ⚠️ 技术选型（docs/10 §2.2）：用 `ws` 包而非 Node 内置全局 WebSocket
 *    （后者在 Node 22/24 上仍标记为 experimental）。
 */
import { createServer as createHttpServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { DEFAULT_PORT, PROTOCOL_VERSION, Op, encode } from '@pcol/protocol';
import { WebSocketServer } from 'ws';
import { RoomManager } from './room/RoomManager.js';

/**
 * ⚠️ 协议定义已抽为独立包 `@pcol/protocol`。
 *
 * 原因：服务端与客户端都需要同一套消息类型。若让 client 依赖 server，
 * 依赖方向就错了，还会把 `ws` 等 Node 专有依赖拖进浏览器构建。
 *
 * ```
 *   packages/server ──┬──> @pcol/protocol
 *   packages/client ──┘
 * ```
 */

export interface ServerOptions {
  port?: number;
  host?: string;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

/**
 * 启动服务端。
 *
 * ⚠️ TODO(M4b)：接上房间与权威模拟。
 *    当前只完成「端口监听 + 握手/心跳」这一层，足以验证工具链与协议编解码。
 */
export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host ?? '0.0.0.0';
  const rooms = new RoomManager();

  const http = createHttpServer((req, res) => {
    // TODO(M0+)：托管 packages/client/dist 的静态产物
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, protocolVersion: PROTOCOL_VERSION, rooms: rooms.size }));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('PCOL server skeleton：静态资源托管尚未实现');
  });

  // WebSocket 与 HTTP 复用同一端口
  const wss = new WebSocketServer({ server: http });

  wss.on('connection', (socket) => {
    // TODO(M4b): 处理 JOIN / SHOT / PLACE_BALL / PING
    socket.send(encode(Op.ROOM_STATE, { roomId: 'default', seats: [], rooms: rooms.size }));
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, host, () => {
      http.off('error', reject);
      resolve();
    });
  });

  const actualPort = (http.address() as { port: number } | null)?.port ?? port;

  return {
    port: actualPort,
    async close() {
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

/**
 * 直接运行时才启动监听（被 import 时不自动起服务，便于测试）。
 */
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const server = await startServer({ port: Number(process.env.PORT ?? DEFAULT_PORT) });
  console.log(`[pcol] server listening on http://127.0.0.1:${server.port}`);
  console.log('[pcol] 静态资源托管与房间逻辑尚未实现（M0/M4b）');
}
