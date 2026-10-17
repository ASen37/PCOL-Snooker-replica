import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CollisionMeshJson } from '@pcol/sim-core';

/**
 * 碰撞网格的加载（服务端专用）。
 *
 * 为什么服务端也要这份 JSON：`World` 的库边/袋口几何全在里面，
 * 它是**物理的输入**，不是渲染资产（`docs/02` 把它归在 `assets/config/`）。
 *
 * ⚠️ 客户端用 Vite 的 `import mesh from '...json'`；服务端是 Node，
 *    走 `readFileSync` + `JSON.parse`（`tsc` 编译后 `import ... from '.json'`
 *    在 Node 里跑不了，需要 import attributes，不值得为此改模块形态）。
 *
 * ⚠️ 路径按 `docs/16 §0.4` 的口径：`assets/` 在**仓库根**，不进任何包。
 *    `src/sim/mesh.ts` 与 `dist/sim/mesh.js` 深度相同，所以四层 `../` 在
 *    两种形态下都指到仓库根。
 */
export const DEFAULT_MESH_PATH = fileURLToPath(
  new URL('../../../../assets/config/tiger-club-sno-rgb.json', import.meta.url),
);

const cache = new Map<string, CollisionMeshJson>();

/** 读入并缓存碰撞网格（同一个进程里只解析一次） */
export function loadCollisionMeshJson(path: string = DEFAULT_MESH_PATH): CollisionMeshJson {
  const hit = cache.get(path);
  if (hit) return hit;

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `读不到碰撞网格：${path}\n${detail}\n` +
        '（服务端需要 assets/config/tiger-club-sno-rgb.json；它随仓库分发，不需要构建）',
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`碰撞网格格式异常：${path} 不是一个 JSON 对象`);
  }

  const mesh = parsed as CollisionMeshJson;
  cache.set(path, mesh);
  return mesh;
}
