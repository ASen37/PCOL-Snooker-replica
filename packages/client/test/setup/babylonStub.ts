/**
 * vitest 全局前置：给 Node 环境补一个 **BabylonJS 的最小桩**。
 *
 * ## 为什么需要它
 *
 * `packages/client/src/engine/babylon.ts` 在**模块顶层**就调用 `requireGlobalBabylon()`
 * ——找不到全局 `BABYLON` 直接抛错。这是刻意的设计：BabylonJS 3.2.0 只有 UMD 产物，
 * 在浏览器里必须由 `index.html` 的经典 `<script>` 先挂上 `window.BABYLON`
 * （原因见该文件顶部的大段说明）。
 *
 * 但 vitest 跑在 **Node + jsdom 都不是的纯 node 环境**（见 `vitest.config.ts`），
 * 没有 `window.BABYLON`。于是任何**间接** import 到 `engine/babylon.js` 的模块
 * （例如 `engine/PcolHdrCubeTexture.ts`）在测试里都会在求值阶段就炸掉，
 * 哪怕测试本身完全不碰 Babylon 对象。
 *
 * ## 这个桩负责什么、不负责什么
 *
 * **只负责让模块求值通过**：
 *
 * - `BaseTexture`：`PcolHdrCubeTexture extends BABYLON.BaseTexture` 需要一个可继承的类；
 * - `Texture.CUBIC_MODE` / `Engine.TEXTUREFORMAT_*` / `Tools.LoadFile`：
 *   模块级或构造函数里会读到的常量/函数。
 *
 * **不负责提供任何真实渲染能力**：本工程的 GPU 相关路径（真的创建纹理、
 * 编译着色器、上传 uniform）一律**不写单元测试**，而是靠
 * `tools/smoke_render.py` 的运行时探针验证。
 *
 * ⚠️ 若将来某个被测模块在**构造时**就需要更多 Babylon 成员，
 * 请在这里补桩，而不要在测试里 `vi.mock('babylonjs')`——后者会让
 * 「代码到底用了 Babylon 的哪些部分」变得看不出来。
 */

/** 够 `extends` + 够 `BaseTexture` 字段读写的空实现 */
class StubBaseTexture {
  isCube = false;
  gammaSpace = true;
  lodGenerationScale = 1;
  hasAlpha = true;
  coordinatesMode = 0;
  name = '';
  url = '';
  animations: unknown[] = [];
  _texture: unknown = null;

  constructor(public scene: unknown) {}

  getScene(): unknown {
    return this.scene;
  }
  getSize(): { width: number; height: number } {
    return { width: 0, height: 0 };
  }
  isReady(): boolean {
    return false;
  }
  isReadyOrNotBlocking(): boolean {
    return false;
  }
  dispose(): void {
    /* noop */
  }
}

const stub = {
  BaseTexture: StubBaseTexture,
  Texture: {
    CUBIC_MODE: 3,
    TRILINEAR_SAMPLINGMODE: 3,
    BILINEAR_SAMPLINGMODE: 2,
  },
  Engine: {
    TEXTUREFORMAT_RGBA: 5,
    TEXTUREFORMAT_RGB: 4,
    TEXTURETYPE_FLOAT: 1,
    TEXTURETYPE_UNSIGNED_INT: 0,
  },
  Tools: {
    LoadFile: (): void => {
      /* 测试里不会真的加载 HDR 文件 */
    },
  },
};

(globalThis as Record<string, unknown>).BABYLON = stub;
