/**
 * BabylonJS 的**唯一引入点**。
 *
 * ## 🔴 为什么走经典 `<script>` 而不是 `import`
 *
 * `babylonjs@3.2.0` 只有 UMD 产物（`main = babylon.js`，**没有 `module` 字段**），
 * 而它的 UMD 包装器第一行是：
 *
 * ```js
 * !(function (e, t) { var r = e.CANNON || this.CANNON, n = e.OIMO || this.OIMO, ... })(this, factory)
 * ```
 *
 * 注意那个 `this`。**在 ES 模块里顶层 `this` 是 `undefined`**（严格模式），
 * 所以 `e.CANNON` 会抛：
 *
 * ```
 * Cannot read properties of undefined (reading 'CANNON')
 * ```
 *
 * Vite 会把这个 CJS 文件交给 esbuild 预打包，产物形如
 * `__commonJS({ "babylon.js"(exports, module) { !function(e,t){…}(this, factory) } })`
 * —— 那个包装函数在严格模式下被普通调用，`this` 就是 `undefined`。
 * **这不是配置问题，是 3.2.0 与 ESM 的根本不兼容**（实测已确认）。
 *
 * 所以本工程改用 3.2.0 本来设计的使用方式：**index.html 里一行经典 `<script>`**，
 * 顶层 `this === window`，一切正常。代价是放弃 tree-shaking（1.8 MB），
 * 但这对 3D 游戏毫无影响——原版也是整包加载。
 *
 * 附带好处：**彻底绕掉了 UMD/CJS 互操作风险**，而那正是 M1-1 要撞的两个假设之一。
 *
 * ## 将来升级到 Babylon 7/8 时怎么改
 *
 * 7/8 有真正的 ESM 入口，所以：
 * 1. 删掉 `index.html` 里的 `<script src="/vendor/babylon.js">`
 * 2. 删掉 `vite.config.ts` 里的 `/vendor/` 映射与构建拷贝
 * 3. **只改本文件**：把下面的全局读取换回 `import * as BABYLON from '@babylonjs/core'`
 *
 * `BabylonNamespace`（类型命名空间）与 `BABYLON`（运行时值）的分离正是为此准备的：
 * 上层代码一律写 `BABYLON.Engine`（运行时）+ `BabylonNamespace.Engine`（类型）。
 */
import type * as BabylonNamespace from 'babylonjs';

/**
 * Babylon 的类型命名空间（**仅类型**，编译后完全消失，不产生任何运行时 import）。
 *
 * 上层用它标注类型：`BabylonNamespace.Engine` / `BabylonNamespace.Scene` / `BabylonNamespace.Vector3`。
 *
 * ⚠️ 这里刻意用 `export type { … }` 而不是 `export type X = typeof …`：
 *    前者保持**命名空间**语义（`BabylonNamespace.Engine` 可用作类型），
 *    后者会退化成普通类型，只能写 `BabylonNamespace['Engine']`。
 */
export type { BabylonNamespace as BabylonNS };

/**
 * Babylon 根对象的类型。
 *
 * 注意 BabylonNamespace（命名空间）与 	ypeof BabylonNamespace（对象类型）
 * 是两回事：前者能写 BabylonNS.Engine 当类型用，后者才是「BABYLON 这个值」的类型。
 */
type BabylonRoot = typeof BabylonNamespace;

declare global {
  interface Window {
    /** 由 `index.html` 里的经典 `<script src="/vendor/babylon.js">` 挂上 */
    BABYLON?: BabylonRoot;
  }
}

/**
 * 取全局 `BABYLON`。
 *
 * ⚠️ 若报这个错，说明 `index.html` 里的 `<script src="/vendor/babylon.js">`
 *    被删掉或挪到了 module 脚本之后（经典脚本必须先执行）。
 */
function requireGlobalBabylon(): BabylonRoot {
  const g = (globalThis as { BABYLON?: BabylonRoot }).BABYLON;
  if (!g) {
    throw new Error(
      'BabylonJS 未加载。请确认 packages/client/index.html 里有\n' +
        '  <script src="/vendor/babylon.js"></script>\n' +
        '且它排在 <script type="module" src="/src/main.ts"> 之前。\n' +
        '（BabylonJS 3.2.0 只能以经典脚本加载，原因见 engine/babylon.ts 顶部说明）',
    );
  }
  return g;
}

/** 运行时命名空间：**唯一**可以 new 出 Babylon 对象的地方 */
export const BABYLON: BabylonRoot = requireGlobalBabylon();

/**
 * 创建渲染引擎。
 *
 * ## ⚠️ 3.2.0 的构造签名（已核对 `babylon.d.ts`）
 *
 * ```ts
 * constructor(canvasOrContext, antialias?, options?: EngineOptions, adaptToDeviceRatio?: boolean)
 * ```
 *
 * `adaptToDeviceRatio` 是**第 4 个位置参数**，不是 `EngineOptions` 的字段——
 * 写成 `{ adaptToDeviceRatio: true }` 会直接编译失败。
 * Babylon 7/8 把它改成了 `EngineOptions.adaptToDeviceRatio`，
 * 所以这个包装函数必须存在，否则升级时要改每一处 `new Engine`。
 *
 * - `antialias = true`：台球桌有大量细长库边与球体轮廓，不开抗锯齿会很难看
 * - `limitDeviceRatio = 2`：高分屏下 3x 会让填充率成为瓶颈
 * - `preserveDrawingBuffer = true`：让画布内容可被稳定截图捕获（供
 *   `tools/smoke_render.py` 做像素判定）。**这是为调试付的小代价**，
 *   M5 性能打磨时可以按环境关掉。
 */
/**
 * 渲染级的 A/B 开关（**只用于排查**，默认保持既有行为）。
 *
 * | URL 参数 | 效果 | 为什么要它 |
 * | --- | --- | --- |
 * | `?msaa=0` | 关掉 `antialias`（MSAA） | MSAA + `preserveDrawingBuffer` 在部分 Intel/Chromium 组合上会出现画面残留 |
 * | `?pb=0` | 关掉 `preserveDrawingBuffer` | 它要求浏览器每帧保留并拷贝绘制缓冲；**是"残留/迟滞"类现象的常见嫌疑**，且本来就是为截图付的代价 |
 *
 * 2026-11 主人报「母球运动/拧俯仰角时像有残影」。已排除：丢帧（四种场景 avg 16.66 ms、**0 帧 > 33 ms**）、
 * 双渲染（全库只有一处 `scene.render()`）、覆盖层落后一帧（`tick()` 里 `fpc.update → tickAim → applyFpcPose`
 * → `stick.render` → `scene.render`，同一帧数据）。
 * 剩下只能靠 A/B 判定的就是这两个开关 —— 它们是唯一"每个像素都要过一遍"的额外代价。
 */
function flag(name: string): boolean | null {
  if (typeof location === 'undefined') return null;
  const m = new RegExp(`[?&]${name}=([01])`).exec(location.search);
  return m ? m[1] === '1' : null;
}

export function createEngine(canvas: HTMLCanvasElement): BabylonNamespace.Engine {
  /*
   * `antialias = true`：台球桌有大量细长库边与球体轮廓，不开抗锯齿会很难看。
   * `preserveDrawingBuffer = true`：让画布内容可被稳定截图捕获（供 `tools/smoke_render.py` 做像素判定）。
   *   两者都可以用 `?msaa=0` / `?pb=0` 单独关掉做 A/B（见上面的说明）。
   */
  const antialias = flag('msaa') !== false;
  const preserveDrawingBuffer = flag('pb') !== false;
  if (!antialias || !preserveDrawingBuffer) {
    console.info(
      `[pcol] 渲染 A/B：antialias=${antialias} preserveDrawingBuffer=${preserveDrawingBuffer}（URL 显式指定）`,
    );
  }
  const engine = new BABYLON.Engine(
    canvas,
    antialias,
    { limitDeviceRatio: 2, preserveDrawingBuffer },
    true,
  );

  /*
   * 关掉 Babylon **自带的加载动画**（那个旋转的方块 logo）。
   *
   * 我们自己的加载页是原版那张球桌特写 + 细圆环（`#boot-status`），
   * 但资源加载过程中 Babylon 会自己 `displayLoadingUI()` 插一个 `#babylonjsLoadingDiv`
   * （实测 ~1.9 s 时出现），它层级更高 ⇒ 屏幕上同时出现两个加载动画，
   * 主人看到的就是「入场时那个魔方一样的方块」。
   *
   * 直接把它两个方法置空：本工程不需要 Babylon 的默认 loading UI。
   */
  engine.displayLoadingUI = (): void => {
    /* 故意留空：加载页由 `#boot-status` 负责 */
  };
  engine.hideLoadingUI = (): void => {
    document.getElementById('babylonjsLoadingDiv')?.remove();
  };
  // 万一它在引擎构造期间就已经插过（例如 UMD 初始化），这里顺手清一次
  document.getElementById('babylonjsLoadingDiv')?.remove();

  return engine;
}

/** 构造 `Vector3`（避免业务代码里到处 `new BABYLON.Vector3`） */
export function vec3(x: number, y: number, z: number): BabylonNamespace.Vector3 {
  return new BABYLON.Vector3(x, y, z);
}

/**
 * 构造 `Color3`。
 *
 * ⚠️ `Color3` 与 `Vector3` 数值上长得一样但**类型不通用**：
 *    `material.diffuseColor` / `specularColor` / `ambientColor` 只接受 `Color3`，
 *    而 `mesh.position` / `rotation` / `scaling` 只接受 `Vector3`。
 *    分开两个 helper，免得混用后编译期才发现。
 */
export function color3(r: number, g: number, b: number): BabylonNamespace.Color3 {
  return new BABYLON.Color3(r, g, b);
}
