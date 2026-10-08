import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 内核测试跑在 Node 上即可（sim-core 是同构的，不依赖 DOM）
    environment: 'node',
    /*
     * BabylonJS 3.2.0 只能由 index.html 的经典 <script> 挂到 window.BABYLON 上
     * （`engine/babylon.ts` 在模块顶层会强制校验），Node 里没有它，
     * 于是任何间接 import 到该模块的代码在测试里都会在求值阶段抛错。
     * 这个 setup 只补**够模块求值**的最小桩，不做任何渲染模拟；
     * GPU 路径一律靠 tools/smoke_render.py 的运行时探针验证。
     */
    setupFiles: ['packages/client/test/setup/babylonStub.ts'],
    include: ['packages/*/test/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    globals: false,
  },
});
