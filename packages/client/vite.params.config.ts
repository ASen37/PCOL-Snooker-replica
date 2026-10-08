// 调参页面的独立 Vite 配置（pnpm dev:params）。
//
// ## 为什么这份配置放在 packages/client/ 而不是 tools/
//
// 调参页面的**文件**在 `tools/`（独立于游戏，见 docs/10 §10.1 O6），
// 但 Vite 的**配置文件**必须放在能解析 `vite` 包的位置——
// pnpm 的严格依赖布局下 `vite` 只装在 `packages/client/node_modules`，
// 放在 `tools/` 会因为 `Cannot find package 'vite'` 而启动失败。
//
// 所以：文件在 tools/，配置在这里，用 root 指向 tools/。
//
// 启动：pnpm dev:params
// 打开：http://127.0.0.1:5174/params-editor.html

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const toolsRoot = fileURLToPath(new URL('../../tools', import.meta.url));

export default defineConfig({
  root: toolsRoot,
  publicDir: false,

  resolve: {
    alias: {
      /*
       * 直接指向 sim-core 的**源码**而不是 dist：
       * 调参时要改的是参数定义本身，走源码能保证页面看到的永远是当前值，
       * 也不必先 `pnpm build` 一遍。
       */
      '@pcol/sim-core': fileURLToPath(new URL('../sim-core/src/index.ts', import.meta.url)),
    },
  },

  server: {
    // 与游戏客户端（5173）错开端口，避免混淆
    port: 5174,
    open: '/params-editor.html',
    fs: {
      // 需要读 tools/ 与 packages/sim-core/src/
      allow: [repoRoot],
    },
  },

  // 这是本机开发工具，不产出正式构建产物；
  // 但显式声明入口，便于用 `vite build` 做一次「能否解析」的自检。
  build: {
    outDir: '.params-editor-out',
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('../../tools/params-editor.html', import.meta.url)),
    },
  },
});
