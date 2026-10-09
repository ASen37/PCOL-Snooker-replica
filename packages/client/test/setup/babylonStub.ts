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
 * - `Effect.ShadersStore` / `IncludesShadersStore`：`registerPcolDyIBLShaders()` 会往这两个
 *   全局表写 GLSL（在 `engine/index.ts` 求值时执行）；
 * - `MaterialDefines` / `PushMaterial`：`PcolDyIBLMaterial` 的 `extends` 目标；
 * - `Mesh` / `Vector3` / `Color3` / `Texture` / `StandardMaterial` / `SceneLoader`：
 *   `view/stick.ts` 的**摆姿算术**要能被测（`test/stick.test.ts` 读
 *   `mesh.position` 断言「出杆后球杆不被母球拖走」）。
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

/**
 * `Vector3` / `Color3` 的最小实现（只需要 `x/y/z` 与 `set()`）。
 *
 * `view/stick.ts` 会写 `mesh.position.set(...)` / `mesh.rotation.set(...)`，
 * 单元测试靠读这几个分量断言「球杆摆到哪了」。
 */
class StubVector3 {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  clone(): StubVector3 {
    return new StubVector3(this.x, this.y, this.z);
  }
}

/**
 * `Mesh` 的最小实现。
 *
 * ⚠️ `view/stick.ts` 用 `m instanceof BABYLON.Mesh` 挑网格，
 *    所以它必须是**可继承的类**，不能是普通对象。
 */
class StubMesh {
  position = new StubVector3();
  rotation = new StubVector3();
  scaling = new StubVector3(1, 1, 1);
  isVisible = true;
  isPickable = true;
  material: unknown = null;
  name: string;

  constructor(name = 'stub-mesh') {
    this.name = name;
  }
  dispose(): void {
    /* noop */
  }
}

/** `Texture` 的最小实现（能 `new`、能 `dispose`，并带三个被读到的静态常量） */
class StubTexture {
  static CUBIC_MODE = 3;
  static TRILINEAR_SAMPLINGMODE = 3;
  static BILINEAR_SAMPLINGMODE = 2;

  name = '';
  url = '';
  constructor(
    url = '',
    public scene: unknown,
  ) {
    this.url = url;
  }
  dispose(): void {
    /* noop */
  }
}

/** `StandardMaterial` 的最小实现（球杆的降级材质路径会写这几个字段） */
class StubStandardMaterial {
  diffuseTexture: unknown = null;
  specularTexture: unknown = null;
  specularColor: unknown = null;
  specularPower = 64;
  ambientColor: unknown = null;
  constructor(
    public name = '',
    public scene: unknown,
  ) {}
  dispose(): void {
    /* noop */
  }
}

/**
 * `MaterialDefines` / `PushMaterial` 的空壳。
 *
 * `engine/materials/PcolDyIBLMaterial.ts` 在**模块求值阶段**只会 `extends` 它们
 * （类体里的字段初始化与方法体要到 `new` 时才跑），所以空类就够让
 * `import { PcolDyIBLMaterial } from '../engine/index.js'` 这条链通过。
 */
class StubMaterialDefines {
  constructor(_?: unknown) {}
}
class StubPushMaterial {
  constructor(
    public name = '',
    public scene: unknown,
  ) {}
  freeze(): void {
    /* noop */
  }
  dispose(): void {
    /* noop */
  }
}

const stub = {
  BaseTexture: StubBaseTexture,
  Vector3: StubVector3,
  Color3: StubVector3,
  Mesh: StubMesh,
  Texture: StubTexture,
  StandardMaterial: StubStandardMaterial,
  MaterialDefines: StubMaterialDefines,
  PushMaterial: StubPushMaterial,
  SceneLoader: {
    /**
     * `view/stick.ts` 的 `loadStick()` 会等这个回调。
     *
     * 同步回调一个假网格即可——它只用来验证「出杆后球杆锚点锁存」这段**摆姿逻辑**，
     * 真实的 `.babylon` 解析交给 `tools/smoke_render.py`。
     */
    ImportMesh: (
      _name: string,
      _rootUrl: string,
      _filename: string,
      _scene: unknown,
      onSuccess: (meshes: unknown[]) => void,
    ): void => {
      onSuccess([new StubMesh('stickAlpha')]);
    },
  },
  Engine: {
    TEXTUREFORMAT_RGBA: 5,
    TEXTUREFORMAT_RGB: 4,
    TEXTURETYPE_FLOAT: 1,
    TEXTURETYPE_UNSIGNED_INT: 0,
  },
  /*
   * `engine/shaders/pcolDyIBL.ts` 的 `registerPcolDyIBLShaders()` 会在
   * `engine/index.ts` 求值时往这两个全局表里写 GLSL（键名与原版一字不差）。
   * 只要有两个可写对象即可——真编译着色器是 GPU 路径，不在单测范围内。
   */
  Effect: {
    ShadersStore: Object.create(null) as Record<string, string>,
    IncludesShadersStore: Object.create(null) as Record<string, string>,
  },
  Tools: {
    LoadFile: (): void => {
      /* 测试里不会真的加载 HDR 文件 */
    },
  },
};

(globalThis as Record<string, unknown>).BABYLON = stub;
