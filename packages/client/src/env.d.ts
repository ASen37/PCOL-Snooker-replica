/// <reference types="vite/client" />

/**
 * 环境变量类型声明。
 *
 * Vite 提供 `import.meta.env.DEV` / `.PROD` / `.MODE` 等内置变量。
 */
interface ImportMetaEnv {
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
