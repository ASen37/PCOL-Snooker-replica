import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

/**
 * 静态资源托管（T1）。
 *
 * 来源：docs/10 §8.1 的进程模型——`HTTP` 与 `WebSocket` **复用 7777 一个端口**，
 * HTTP 这一半负责把 `packages/client/dist` 发出去。这样第二台机器的人
 * **只要输一个 URL 就能进游戏**，不需要另起 Vite dev。
 *
 * ## 为什么不做成通用静态服务器
 *
 * 只服务**一个已知目录**、只需要这几条行为：
 *
 * | 行为 | 为什么必须 |
 * |---|---|
 * | SPA 回退（未知路径 → `index.html`） | 将来加路由（`/room/:id`）不会 404 |
 * | `*.manifest` → 204 | Babylon 加载 `.babylon` 场景时会顺带请求 `.manifest`，原版 CDN 也没有这个文件（见 `client/vite.config.ts` 同名处理） |
 * | `index.html` 不缓存 | 否则改了产物、玩家刷新还是旧页面 |
 * | 目录穿越防护 | 静态服务器的经典漏洞，`../` 必须打不出去 |
 *
 * ⚠️ 构建产物**不在版本库里**（`.gitignore` 排除 `dist/`）：
 *    新克隆必须先 `pnpm build`，否则这里只能回 503 并提示。
 */
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.babylon': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.hdr': 'application/octet-stream',
  '.fx': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
};

/** 形如 `/a/b.png` 的「带扩展名的路径」——这类请求 404 才是真的 404，不能回退成 index.html */
const HAS_EXTENSION = /\/[^/]+\.[^/]+$/;

export interface StaticSite {
  /** 产物根目录（绝对路径） */
  readonly root: string;
  /** `index.html` 是否存在（产物是否已构建） */
  readonly ready: boolean;
  /** 请求处理入口；返回 `false` 表示这个请求不该由静态层管 */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
}

/** 给浏览器一个能直接看懂的中文提示，而不是一个空 404 */
function sendNotBuilt(res: ServerResponse, root: string): void {
  res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(
    [
      'PCOL 服务端已启动，但没有找到客户端构建产物。',
      '',
      `期望目录：${root}`,
      '',
      '请先构建一次（在仓库根目录）：',
      '  pnpm build',
      '',
      '或者只构建客户端：',
      '  pnpm --filter @pcol/client build',
    ].join('\n'),
  );
}

function sendText(res: ServerResponse, code: number, text: string): void {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

/**
 * 解析请求路径为产物里的**绝对文件路径**。
 *
 * @returns 命中的文件路径；路径非法或越界返回 `null`
 */
function resolveInRoot(root: string, urlPath: string): string | null {
  // `NUL` 与百分号解码失败都按非法请求处理
  if (urlPath.includes('\0')) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  // 以 root 为基准解析，`..` 一旦越界就丢弃
  const target = resolve(root, normalize('.' + decoded));
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function pipeFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  const ext = extname(file).toLowerCase();
  const isHtml = ext === '.html';

  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    // 产物文件名带 hash 的走长缓存；index.html 必须每次回源
    'cache-control': isHtml ? 'no-store' : 'public, max-age=3600',
    'x-content-type-options': 'nosniff',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = createReadStream(file);
  stream.on('error', () => {
    // 头已经发出去了，只能断连接（比发出半截内容再报错更诚实）
    res.destroy();
  });
  stream.pipe(res);
}

/**
 * 创建一个托管 `root` 目录的静态站点。
 *
 * @param root 产物根目录的绝对路径（`packages/client/dist`）
 */
export function createStaticSite(root: string): StaticSite {
  const indexFile = join(root, 'index.html');
  const ready = existsSync(indexFile);

  return {
    root,
    ready,

    handle(req, res) {
      const method = req.method ?? 'GET';
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'method not allowed');
        return true;
      }

      if (!ready) {
        sendNotBuilt(res, root);
        return true;
      }

      const urlPath = ((req.url ?? '/').split('?')[0] ?? '/') || '/';

      /*
       * Babylon 的 `.manifest` 探测：原版 CDN 上也没有这些文件，
       * 回 204 而不是 404，否则控制台会刷一片红、掩掉真正的资源问题。
       */
      if (urlPath.endsWith('.manifest')) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        res.end();
        return true;
      }

      const target = resolveInRoot(root, urlPath);
      if (target === null) {
        sendText(res, 400, 'bad request');
        return true;
      }

      if (isFile(target)) {
        pipeFile(req, res, target);
        return true;
      }

      // 目录请求（`/`、`/babylon`）补 index.html
      const asIndex = isDirectory(target) ? join(target, 'index.html') : null;
      if (asIndex && isFile(asIndex)) {
        pipeFile(req, res, asIndex);
        return true;
      }

      /*
       * 带扩展名的找不到就是真 404（贴图缺了要让它现形），
       * 不带扩展名的交给 SPA 回退。
       */
      if (HAS_EXTENSION.test(urlPath)) {
        sendText(res, 404, 'not found');
        return true;
      }

      pipeFile(req, res, indexFile);
      return true;
    },
  };
}
