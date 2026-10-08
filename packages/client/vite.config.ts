import { createReadStream, existsSync, statSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const assetsRoot = join(repoRoot, 'assets');

/**
 * URL 前缀 → assets/ 下的子目录。
 *
 * 为什么需要这一层映射：`assets/` 在**仓库根**，是逆向阶段抓取的原始资料。
 * docs/02 的三方映射（webpack 模块 ID ↔ MD5 文件名 ↔ 逻辑名）与
 * `tools/verify_assets.py` / `tools/reconcile_assets.py` 都基于这个目录结构，
 * 所以 **不能**把 assets 搬进 client/。
 *
 * 这套前缀如实对应原版的三套资源加载路径（docs/02 §1）：
 *
 * | 原版 | 本配置 | 类别 |
 * |---|---|---|
 * | webpack 资源模块 `i.p + "pcol_1_0_0/<MD5>.jpg"` | `/textures/<MD5>.jpg` | A 类（21 项） |
 * | babylon 场景内裸名纹理（同目录相对路径） | `/babylon/*.jpg` | B 类（8 项） |
 * | 运行时拼接 `*.fx` / `rgbnt.png` | `/shaders/`、`/textures/` | C 类（5 项） |
 */
const URL_PREFIXES: Record<string, string> = {
  '/textures/': join(assetsRoot, 'texture'),
  '/babylon/': join(assetsRoot, 'babylon'),
  '/shaders/': join(assetsRoot, 'shader'),
  '/config/': join(assetsRoot, 'config'),
  '/hdr/': join(assetsRoot, 'hdr'),
  '/page/': join(assetsRoot, 'page'),
};

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.hdr': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.fx': 'text/plain; charset=utf-8',
  '.babylon': 'application/json; charset=utf-8',
};

/**
 * 开发态：把 `/textures/…` 等前缀映射到仓库根的 `assets/`。
 * 生产态：把 `assets/` 复制进构建产物，保证部署自包含。
 */
function repoAssets(): Plugin {
  return {
    name: 'pcol-repo-assets',

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        for (const [prefix, dir] of Object.entries(URL_PREFIXES)) {
          if (!url.startsWith(prefix)) continue;

          const rel = decodeURIComponent(url.slice(prefix.length));
          // 目录穿越防护：解析后必须仍在 dir 之内
          const target = resolve(dir, normalize(rel));
          if (!target.startsWith(dir + sep) && target !== dir) {
            res.statusCode = 403;
            res.end('forbidden');
            return;
          }
          if (!existsSync(target) || !statSync(target).isFile()) {
            res.statusCode = 404;
            res.end('not found');
            return;
          }
          res.setHeader('content-type', MIME[extname(target).toLowerCase()] ?? 'application/octet-stream');
          createReadStream(target).pipe(res);
          return;
        }
        next();
      });
    },

    async closeBundle() {
      const outDir = join(repoRoot, 'packages', 'client', 'dist');
      await cp(assetsRoot, join(outDir, 'assets'), { recursive: true });
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,

  /*
   * ⚠️ 调参页面（tools/params-editor.html）刻意**不**放在这个 Vite 服务下：
   *    它是独立的本机调试工具，不进游戏 URI、不进游戏构建产物（docs/10 §10.1 O6）。
   *    它由 packages/client/vite.params.config.ts 单独启动（pnpm dev:params）。
   */

  server: {
    port: 5173,
    fs: {
      // 允许开发服务器读取仓库根（assets/ 就在那里）
      allow: [repoRoot],
    },
    proxy: {
      // 开发态把 WebSocket 代理到本地服务端，避免跨域
      '/ws': {
        target: 'ws://127.0.0.1:7777',
        ws: true,
      },
    },
  },

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
  },

  plugins: [repoAssets()],
});
