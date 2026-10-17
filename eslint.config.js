import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * ESLint 扁平配置。
 *
 * ⚠️ 这里最重要的一条是**内核依赖红线**（docs/10 §1.3、§12）：
 *    `@pcol/sim-core` 必须保持零渲染依赖，否则「物理内核可纯搬运」
 *    这一最大可行性优势会悄悄消失。
 *
 * tsconfig 的 `lib`（不含 DOM）只能挡住 `window`／`document` 这类**全局**用法，
 * 挡不住 `import ... from 'babylonjs'`。所以红线要用 lint 再兜一层。
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/*.d.ts',
      'assets/**',
      'reverse/**',
      // 第三方参考件（原样录入，见 reference/pcol-snooker-enhancements/NOTICE.md）。
      // ⚠️ 教训：它是**别人的代码**，既不属于我们的任何 tsconfig 工程、也不该被我们的规则约束。
      // 漏掉这一条会让 `pnpm lint` 因「文件不在任何 project 内」而整体报错——
      // 录入参考件时忘了同步这里，lint 红了整整一轮才被发现。
      'reference/**',
      'analysis/**',
      'docs/**',
      // 调参台的构建产物（`vite build --config vite.params.config.ts` 的输出）。
      // 它是被打包过的 JS，既不属于任何 tsconfig 工程，也没有检查价值；
      // 漏掉这一条会让 `pnpm lint` 因「文件不在任何 project 内」而整体解析失败。
      'tools/.params-editor-out/**',
      // 取证/逆向的**中间产物**（探针脚本写出的截图、JSON、以及从原版 bundle 里抠出来的
      // 大块 prettified JS）。`.gitignore` 里本来就有 `tools/.smoke-out*/`，但 eslint 的
      // ignores 是**独立的一份**，漏了就同样会「文件不在任何 project 内」而整体解析失败。
      // ⚠️ 教训（第三次同类）：`assets/**` / `reverse/**` / `reference/**` / 这一条
      //    都属于「新增一个不在 tsconfig 工程里的目录」时必须同步的地方。
      'tools/.smoke-out*/**',
      // 原版**本地镜像**（`tools/_orig_mirror.py` 生成）：里面的 `index.js` / chunk 文件 /
      // 资产全是**原版作者的代码与资源**，既不属于任何 tsconfig 工程、也不该被我们的规则约束。
      // ⚠️ 教训（第四次同类，见下面几条）：`tools/_*` 只忽略**单文件**探针，
      //    忽略不了**目录** ⇒ 新建一个装原版 JS 的目录时必须同步加这一条，
      //    否则 `pnpm lint` 会因「文件不在任何 project 内」整体报错。
      'tools/.reference/**',
      // 一次性取证/逆向探针（约定 `_` 前缀，语言不限：`_*.py` / `_*.mjs` …）。
      // 它们是**会话遗留物**，不进版本库、也没有检查价值；但 `tools/**/*.mjs` 有专门的
      // 配置块，所以 `.mjs` 探针会被当成受检文件 ⇒ 全仓 lint 报一百多个 `no-unsafe-*`。
      'tools/_*',
      // 同上，但落在**测试目录**里：`packages/*/test/_*.test.ts` 是排查问题时临时写的探针
      // （构造位形、打印数字、跑完即删）。约定同样是 `_` 前缀、同样不入库、同样没有检查价值。
      // ⚠️ 教训（第四次同类）：2026-11 排查球杆/物理问题时，两个并行子代理各写了几个
      //    `_probe_*.test.ts`，`specs` 里立刻冒出 7 个 `no-unused-vars` /
      //    `no-unnecessary-type-assertion` ⇒ `pnpm lint` 变红，而**红的是探针、不是产品代码**。
      'packages/*/test/_*',
      // Python 侧的 uv 虚拟环境。里面装着 Playwright 自带的 Node 驱动
      // （成千上万个打包过的 .js），既不该检查也解析不了。
      '.venv/**',
      'venv/**',
      '**/.venv/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        /*
         * 用一个专门的 tsconfig 提供类型信息：它同时覆盖 src、test 与根配置文件，
         * 避免 "file was not found by the project service" 这类解析错误。
         * 构建用的 tsconfig 不适合（composite 项目有 rootDir 约束，且不含测试）。
         */
        project: ['./tsconfig.eslint.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // 物理内核对数组下标访问很频繁，non-null 断言是可接受的约定
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-console': 'off',
    },
  },

  // ---------------------------------------------------------------- 构建脚本
  {
    /*
     * tools/ 下的 .mjs 是 Node 侧的一次性构建脚本（例如从逆向文档生成 GLSL 常量）。
     * 它们已被 tsconfig.eslint.json 收录，所以**类型层面**由 TS 兜底；
     * 关掉 ESLint 的 `no-undef` 是因为它不认识 Node 全局（console / process），
     * 而本项目没有引入 `globals` 包，不值得为两个脚本加一个依赖。
     */
    files: ['tools/**/*.mjs'],
    rules: {
      'no-undef': 'off',
    },
  },

  // ---------------------------------------------------------------- 内核红线
  {
    files: ['packages/sim-core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['babylonjs', 'babylonjs/*', '@babylonjs/*'],
              message:
                'sim-core 必须零渲染依赖（docs/10 §1.3）。渲染相关代码请放 packages/client。',
            },
            {
              group: ['@pcol/client', '@pcol/server', '@pcol/client/*', '@pcol/server/*'],
              message: 'sim-core 不得反向依赖上层包（docs/10 §1.2 的架构依赖方向）。',
            },
            {
              group: ['node:*', 'fs', 'path', 'http', 'ws'],
              message: 'sim-core 必须同构（服务端与浏览器都能跑），不得依赖 Node 专有模块。',
            },
          ],
        },
      ],
      // 🔴 确定性硬要求（docs/10 §5.3）：内核不得直接使用 Math.random。
      //    原版有 15 处，集中破坏可回放性。必须走 src/rng.ts 的种子化 RNG。
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message:
            '内核禁止直接使用 Math.random（docs/10 §5.3）：请用 src/rng.ts 的种子化 Rng，否则该杆不可回放。',
        },
      ],
    },
  },

  // ---------------------------------------------------------------- 测试文件放宽
  {
    files: ['**/*.test.ts', '**/*.spec.ts', 'packages/*/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },

  // ---------------------------------------------------------------- 构建脚本放宽
  {
    files: ['**/*.config.ts', '**/*.config.js'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      /*
       * node:url 的 fileURLToPath 在 typescript-eslint 的 project 服务下
       * 类型解析不稳定（报 "could not be resolved"），但它是 Vite 配置里
       * 推导路径的标准做法，且必须是绝对路径。这里对配置文件放行，
       * 业务代码（packages/**）不受影响。
       */
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },
);
