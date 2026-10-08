/**
 * 场景加载器。
 *
 * ## 用法上的两个关键点
 *
 * ### 1. `rootUrl` 与 `sceneFilename` 必须拆开传
 *
 * Babylon 用 `rootUrl` 作为**场景内所有相对路径的基准**——包括材质里的
 * 裸名贴图（`ground-com.jpg` 之类）。所以要把
 *
 * ```
 * /babylon/413ac7b2bf52ce05e45f4f6d8497a651.babylon
 * ```
 * 拆成 `rootUrl = '/babylon/'` + `sceneFilename = '413ac7b2….babylon'`，
 * 这样贴图会去请求 `/babylon/ground-com.jpg`——而服务端在 `/babylon/` 前缀上
 * 做了「先 assets/babylon 再 assets/texture」的回退（见 vite.config.ts）。
 *
 * 如果把整条路径当成 `sceneFilename` 传，Babylon 会自行推断 rootUrl，
 * 行为随版本而变，不如显式拆开可控。
 *
 * ### 2. 场景文件里**没有相机**
 *
 * 实测主场景：15 mesh / 8 材质 / 2 灯光 / **0 相机**。
 * 原版是运行时代码建 FPC 相机的（docs/05 §4），所以这里也一样——
 * 加载完场景后由调用方建相机。
 */
import { BABYLON, type BabylonNS } from './babylon.js';

export interface SceneLoadTarget {
  /** 场景文件的 URL 前缀，如 `/babylon/` */
  rootUrl: string;
  /** 场景文件名，如 `413ac7b2….babylon` */
  filename: string;
}

/** 把完整 URL 拆成 `rootUrl` + `filename` */
export function splitSceneUrl(url: string): SceneLoadTarget {
  const idx = url.lastIndexOf('/');
  if (idx < 0) return { rootUrl: '', filename: url };
  return { rootUrl: url.slice(0, idx + 1), filename: url.slice(idx + 1) };
}

export interface LoadSceneOptions {
  /** 进度回调，参数是 0..1 的比例 */
  onProgress?: (ratio: number) => void;
}

/**
 * 加载 `.babylon` 场景。
 *
 * 失败时抛出**中文可读**的错误（把 Babylon 的原始报错也带上），
 * 因为最常见的失败是「HTTP 404 → 解析出一堆乱码」，直接抛原始信息根本看不懂。
 */
export function loadScene(
  engine: BabylonNS.Engine,
  target: SceneLoadTarget,
  options: LoadSceneOptions = {},
): Promise<BabylonNS.Scene> {
  return new Promise((resolve, reject) => {
    const url = target.rootUrl + target.filename;
    BABYLON.SceneLoader.Load(
      target.rootUrl,
      target.filename,
      engine,
      (scene: BabylonNS.Scene) => {
        // 场景自带的灯光用不上（原版材质是烘焙贴图 + disableLighting，
        // 真正要移植的是 Pcol* 材质，见 docs/05）。M1-1 先留着，
        // 等材质接上之后再决定怎么处理环境光。
        resolve(scene);
      },
      (evt: { loaded?: number; total?: number }) => {
        if (!options.onProgress) return;
        const total = evt.total ?? 0;
        const loaded = evt.loaded ?? 0;
        if (total > 0) options.onProgress(Math.min(1, loaded / total));
      },
      (_scene: BabylonNS.Scene, message: string) => {
        reject(
          new Error(
            `加载球桌场景失败：${url}\n` +
              `Babylon 报错：${message || '(无信息)'}\n` +
              `排查提示：确认 dev server 能返回 200（curl -I http://127.0.0.1:5173${url}），` +
              `以及 assets/babylon/ 下文件名是否与 manifest.ts 的 MANIFEST.model 一致。`,
          ),
        );
      },
    );
  });
}
