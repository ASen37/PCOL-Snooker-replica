import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 内核测试跑在 Node 上即可（sim-core 是同构的，不依赖 DOM）
    environment: 'node',
    include: ['packages/*/test/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    globals: false,
  },
});
