/**
 * 服务端入口。
 *
 * 来源：docs/10 §8 单机进程模型
 *
 * ```
 * Node 进程启动
 *   ├─ 监听 7777（HTTP + WebSocket 复用同一端口，避免两条防火墙规则）
 *   ├─ HTTP  ：托管客户端静态产物（packages/client/dist）      ← T1
 *   ├─ WebSocket：房间 / 座位 / 心跳                           ← T2
 *   └─ 启动时打印局域网地址（docs/10 §7.6：手动输 IP 直连）
 * ```
 *
 * ⚠️ 设计要点（docs/10 §8.2）：
 *    **单机与联机共用 100% 服务端代码路径**，区别只是连接来自
 *    `127.0.0.1` 还是 `192.168.x.x`。所以单机模式本身就是联机模式的最强回归测试。
 *    （当前单机仍走客户端内直连 `sim-core`，把单机切到本进程是 T9，见 docs/16 §4。）
 *
 * ⚠️ 技术选型（docs/10 §2.2）：用 `ws` 包而非 Node 内置全局 WebSocket
 *    （后者在 Node 22/24 上仍标记为 experimental）。
 *
 * ## 未完成的部分（诚实标注）
 *
 * - `SHOT` / `PLACE_BALL` 会收到，但回 `NOT_IMPLEMENTED`：权威模拟是 T4、手中球是 T7
 * - 没有断线重连（docs/16 §5 D5）；断线即让座
 */
import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_PORT, PROTOCOL_VERSION } from '@pcol/protocol';
import { WebSocketServer } from 'ws';
import { createStaticSite } from './http/static.js';
import { Hub } from './net/Hub.js';
import { isPrivateIPv4, listLanAddresses } from './net/lanAddress.js';
import { loadCollisionMeshJson } from './sim/mesh.js';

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

/**
 * 客户端产物目录的默认位置。
 *
 * `src/main.ts`（tsx 直跑）与 `dist/main.js`（编译产物）**深度相同**，
 * 所以 `../../client/dist` 在两种形态下都指到 `packages/client/dist`。
 */
const DEFAULT_CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url));

export interface ServerOptions {
  port?: number;
  host?: string;
  /** 客户端产物目录（默认 `packages/client/dist`，可用 `PCOL_CLIENT_DIST` 覆盖） */
  clientDist?: string;
  /** 心跳间隔（毫秒）；测试里调小以快速验证踢人 */
  heartbeatMs?: number;
}

export interface RunningServer {
  port: number;
  /** 实际使用的产物目录 */
  clientDist: string;
  /** 产物是否存在（false ⇒ `GET /` 会回 503 并提示先构建） */
  staticReady: boolean;
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host ?? '0.0.0.0';
  const clientDist = options.clientDist ?? process.env.PCOL_CLIENT_DIST ?? DEFAULT_CLIENT_DIST;

  const site = createStaticSite(clientDist);
  /*
   * 碰撞网格在**启动时**就加载（fail fast）：
   * 没有它 `World` 建不出来，房间一开就会炸；与其等到玩家 JOIN 才报错，
   * 不如启动横幅里就直接说明。这份 JSON 只有 12 KB，且随仓库分发。
   */
  const mesh = loadCollisionMeshJson();
  const hub = new Hub({ heartbeatMs: options.heartbeatMs, room: { mesh } });

  const http = createHttpServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          protocolVersion: PROTOCOL_VERSION,
          rooms: hub.rooms.size,
          sessions: hub.sessionCount,
          client: { dist: clientDist, ready: site.ready },
        }),
      );
      return;
    }
    site.handle(req, res);
  });

  /*
   * WebSocket 与 HTTP 复用同一端口（docs/10 §8.1）。
   *
   * - `perMessageDeflate`：关键帧一杆 143–234 KiB 原始 / 3–81 KiB 压缩
   *   （docs/16 §6.3 实测）；`threshold` 让小的控制消息不付压缩开销。
   * - `maxPayload`：客户端**只会**发几十字节的语义参数。给 64 KiB 足够宽松，
   *   同时挡掉「误把整个场景塞进 SHOT」这类事故。
   */
  const wss = new WebSocketServer({
    server: http,
    perMessageDeflate: { threshold: 1024 },
    maxPayload: 64 * 1024,
  });

  wss.on('connection', (socket) => {
    hub.attach(socket);
  });

  hub.start();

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
    clientDist,
    staticReady: site.ready,
    async close() {
      hub.dispose();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => {
        // 已升级的连接由 `hub.dispose()` 断开；这里再把残留的 HTTP keep-alive 关掉，
        // 否则测试里 `close()` 会一直等下去
        http.closeAllConnections?.();
        http.close(() => resolve());
      });
    },
  };
}

/** 启动后的控制台提示（局域网地址就是本期的「发现机制」，docs/10 §7.6） */
function printBanner(server: RunningServer): void {
  const lan = listLanAddresses();
  const privateLan = lan.filter(isPrivateIPv4);

  console.log('');
  console.log('  PCOL 服务端已启动');
  console.log('  ─────────────────────────────────────────────');
  console.log(`  本机      http://127.0.0.1:${server.port}`);
  if (lan.length > 0) {
    console.log('  局域网    （另一台电脑用这几个地址之一）');
    for (const address of privateLan.length > 0 ? privateLan : lan) {
      console.log(`            http://${address}:${server.port}`);
    }
    const others = lan.filter((a) => !privateLan.includes(a));
    if (others.length > 0) {
      // 虚拟网卡（VMware/WSL/Hyper-V）也会出现在这里，不猜，全打出来
      console.log(`  其它网卡  ${others.join('  ')}`);
    }
  } else {
    console.log('  局域网    未检测到局域网 IPv4 地址（只有本机可访问）');
  }
  if (server.staticReady) {
    console.log(`  页面      ${server.clientDist}`);
  } else {
    console.log(`  ⚠️ 页面      ${server.clientDist} 不存在`);
    console.log('            先构建一次：pnpm build（或 pnpm --filter @pcol/client build）');
  }
  console.log('  协议版本  ' + PROTOCOL_VERSION);
  console.log('  ─────────────────────────────────────────────');
  console.log('  停止：Ctrl+C');
  console.log('');
}

/**
 * 直接运行时才启动监听（被 import 时不自动起服务，便于测试）。
 */
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const server = await startServer({ port: Number(process.env.PORT ?? DEFAULT_PORT) });
  printBanner(server);
}
