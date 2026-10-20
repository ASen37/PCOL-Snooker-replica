import { createReadStream, existsSync, statSync } from 'node:fs';
import { cp, readdir } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const clientRoot = fileURLToPath(new URL('.', import.meta.url));
const assetsRoot = join(repoRoot, 'assets');

/**
 * URL 前缀 → assets/ 下的候选目录（**按顺序回退**）。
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
 *
 * ## 🔴 `/babylon/` 为什么有两个候选目录
 *
 * 原版的 `.babylon` 场景文件与它的 7 张裸名贴图**在 CDN 上是同一个目录**
 * （都在 `pcol_1_0_0/` 根下），所以场景里写 `ground-com.jpg` 这样的相对路径能直接命中。
 *
 * 但本项目按**资产类别**归档，把裸名贴图放进了 `assets/texture/`——
 * 于是 `/babylon/ground-com.jpg` 会 404，**场景能加载但全是黑块**。
 *
 * 解决方式是**在 URL 层还原原版的目录布局**：先找 `assets/babylon/`，
 * 找不到再转 `assets/texture/`。这样 `manifest.ts` 里的 URL 约定、
 * 场景文件里的相对路径都**一个都不用改**。
 *
 * ⚠️ 生产环境（`pnpm build` 产物由 Node 服务端托管）必须实现**同一套回退**，
 *    否则打包后贴图全 404。这条已记在 `handover/handoff.md`。
 */
const URL_PREFIXES: Record<string, string[]> = {
  '/textures/': [join(assetsRoot, 'texture')],
  '/babylon/': [join(assetsRoot, 'babylon'), join(assetsRoot, 'texture')],
  '/shaders/': [join(assetsRoot, 'shader')],
  '/config/': [join(assetsRoot, 'config')],
  '/hdr/': [join(assetsRoot, 'hdr')],
  '/page/': [join(assetsRoot, 'page')],
  // 原版 UI 字体（Open Sans / Saira ExtraCondensed），见 src/hud.css 的 @font-face
  '/font/': [join(assetsRoot, 'font')],
  /**
   * 🔴 BabylonJS 3.2.0 **必须以经典 `<script>` 加载**，不能 `import`。
   *
   * 它的 UMD 包装器第一行就是：
   * ```js
   * !(function (e, t) { var r = e.CANNON || this.CANNON, ... })(this, factory)
   * ```
   * 顶层 `this` 在 **ES 模块里是 `undefined`**（严格模式），
   * 于是 `e.CANNON` 抛 `Cannot read properties of undefined (reading 'CANNON')`。
   *
   * Vite 会把这个 CJS 文件交给 esbuild 预打包，产物形如
   * `__commonJS({ "babylon.js"(exports, module) { !function(e,t){...}(this, factory) } })`
   * ——那个包装函数是严格模式下的普通函数调用，`this` 就是 `undefined`。
   *
   * 经典 `<script>` 里顶层 `this === window`，一切正常（这也是 3.2.0 设计的使用方式）。
   * 这条路同时**绕掉了整个 UMD/CJS 互操作风险**——而它正是 M1-1 要撞的两个假设之一。
   *
   * 将来升到 Babylon 7/8（有真正的 ESM 入口）时，把 index.html 里那行 script
   * 和这里的映射一起删掉，改回 `import` 即可——`engine/babylon.ts` 是唯一改动点。
   */
  '/vendor/': [join(clientRoot, 'node_modules', 'babylonjs')],
};

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.hdr': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.fx': 'text/plain; charset=utf-8',
  '.babylon': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

/**
 * 在候选目录里按顺序查找请求的文件。
 *
 * @returns 命中的绝对路径；都没命中返回 null
 */
function resolveAsset(prefix: string, url: string): string | null {
  const dirs = URL_PREFIXES[prefix];
  if (!dirs) return null;

  const rel = decodeURIComponent(url.slice(prefix.length));

  for (const dir of dirs) {
    // 目录穿越防护：解析后必须仍在 dir 之内
    const target = resolve(dir, normalize(rel));
    if (!target.startsWith(dir + sep) && target !== dir) continue;
    if (existsSync(target) && statSync(target).isFile()) return target;
  }
  return null;
}

/**
 * 开发态：把 `/textures/…` 等前缀映射到仓库根的 `assets/`。
 * 生产态：把 `assets/` 复制进构建产物，保证部署自包含。
 *
 * ⚠️ `/babylon/` 支持「先 assets/babylon 再 assets/texture」的回退，
 *    原因见 `URL_PREFIXES` 的注释。
 */
function repoAssets(): Plugin {
  const middleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: Connect.NextFunction,
  ): void => {
    const url = (req.url ?? '').split('?')[0] ?? '';

    /*
     * Babylon 加载 .babylon 场景时会顺带请求同名的 `*.manifest`
     * （用于「增量场景加载」，原版 CDN 上也没有这个文件）。
     * 直接回 204，避免它在控制台刷一条 404 —— 那会掩盖真正的资源问题。
     */
    if (url.endsWith('.manifest')) {
      res.statusCode = 204;
      res.end();
      return;
    }

    for (const prefix of Object.keys(URL_PREFIXES)) {
      if (!url.startsWith(prefix)) continue;

      const target = resolveAsset(prefix, url);
      if (!target) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.setHeader('content-type', MIME[extname(target).toLowerCase()] ?? 'application/octet-stream');
      createReadStream(target).pipe(res);
      return;
    }
    next();
  };

  return {
    name: 'pcol-repo-assets',

    configureServer(server) {
      server.middlewares.use(middleware);
    },

    /*
     * ⚠️ `vite preview` **故意不挂**这套中间件。
     *
     * 预览要验证的是**构建产物本身**：产物按运行时 URL 布局输出（见 closeBundle），
     * 所以一个哑静态服务器就够了。若这里也挂上回退中间件，
     * 预览会从仓库的 assets/ 直接取文件，把「产物里缺文件」这类问题掩盖掉
     * ——那就失去了预览的意义。
     */

    /**
     * 构建产物**按运行时 URL 布局**输出，而不是把 `assets/` 原样拷进 `dist/assets/`。
     *
     * ## 为什么
     *
     * 运行时请求的路径是根绝对的 `/babylon/…`、`/textures/…`（见 `manifest.ts`），
     * 而仓库里这些文件按**资产类别**放在 `assets/babylon`、`assets/texture`……
     * 如果照原样拷进 `dist/assets/`，部署后就必须让服务端再实现一遍
     * 「`/babylon/` 回退到 `texture/`」的逻辑——多一处会忘、会写错的地方。
     *
     * 现在直接把产物铺成运行时的样子：
     *
     * ```
     * dist/
     * ├── index.html
     * ├── vendor/babylon.js      ← 经典脚本（见 URL_PREFIXES 的说明）
     * ├── babylon/               ← .babylon 场景 + B 类裸名贴图（原版 CDN 上本就同目录）
     * ├── textures/              ← A/C 类 MD5 名资源
     * ├── shaders/  config/  hdr/  page/
     * └── assets/                ← Vite 打包出的 JS/CSS
     * ```
     *
     * 于是服务端只需要**一个静态目录**，不需要知道任何资产分类规则。
     *
     * ⚠️ 代价是 B 类裸名贴图会在 `dist/` 里存在两份（`textures/` 与 `babylon/`）。
     *    这是原版 CDN 布局与「按类别归档」之间无法两全的地方，
     *    换来的「服务端零逻辑」值得这几 MB。
     */
    async closeBundle() {
      const outDir = join(repoRoot, 'packages', 'client', 'dist');

      // 目录名 → URL 前缀，一一对应
      const dirMap: Array<[string, string]> = [
        ['texture', 'textures'],
        ['shader', 'shaders'],
        ['config', 'config'],
        ['hdr', 'hdr'],
        ['page', 'page'],
        ['font', 'font'],
      ];
      for (const [src, dest] of dirMap) {
        await cp(join(assetsRoot, src), join(outDir, dest), { recursive: true });
      }

      // `/babylon/` = 场景文件 + B 类裸名贴图
      const babylonOut = join(outDir, 'babylon');
      await cp(join(assetsRoot, 'babylon'), babylonOut, { recursive: true });

      // B 类的判定规则与 docs/02 §3 一致：**文件名不是 32 位十六进制 MD5** 的那些。
      // 这样不必在这里硬编码一份清单——清单改了会自动跟上。
      const MD5_NAME = /^[0-9a-f]{32}$/i;
      const textureDir = join(assetsRoot, 'texture');
      for (const name of await readdir(textureDir)) {
        const base = name.replace(/\.[^.]+$/, '');
        if (MD5_NAME.test(base)) continue;
        await cp(join(textureDir, name), join(babylonOut, name));
      }

      // BabylonJS 经典脚本（见 URL_PREFIXES 的说明）
      await cp(
        join(clientRoot, 'node_modules', 'babylonjs', 'babylon.js'),
        join(outDir, 'vendor', 'babylon.js'),
      );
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
