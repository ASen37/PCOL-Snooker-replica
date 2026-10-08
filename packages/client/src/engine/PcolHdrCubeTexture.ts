/**
 * `PcolHdrCubeTexture` —— 从**预烘焙立方体条带 HDR** 直接建 raw cube texture。
 *
 * 来源：`docs/12-PcolIBL与HDR逆向.md` §2（逐字实现），本文件是它的 TypeScript 版。
 *
 * ## 它和 Babylon 标准 `HDRCubeTexture` 的区别（别混用）
 *
 * | | 标准 `HDRCubeTexture` | 本类 |
 * |---|---|---|
 * | 输入 | **经纬全景图**（等距圆柱投影） | **立方体条带图**（6 个面竖直堆叠，见 `hdrCube.ts`） |
 * | 内部处理 | 全景 → 立方体转换 | 直接切 6 个面，**零转换** |
 * | 典型资产 | `frame-ref`（256×256，木框用） | `ball-ref-g8.rad` / `com-irrd0` / `com-irrd1` |
 *
 * 把 `frame-ref` 交给本类会抛错（256 不能被 6 整除），这是**有意的**——
 * 两者互换了不会得到「看起来还行」的结果，而是直接失败，比默默出错好。
 *
 * ## 异步加载 + **惰性重试**
 *
 * 原版的模式（`docs/12` §2.2）：HDR 文件异步读，没读完时内部纹理保持空，
 * `isReady()` **每次被调用都重试一次初始化**；材质侧轮询 `isReady()` 直到就绪。
 * 这里保持同样的模式——`isReady()` 是唯一的驱动点，不需要外部调度。
 *
 * ## 按 URL 缓存（很重要）
 *
 * 光照探针要从**同一个** `com-irrd0` 里取 **15 个帧**（每个探针一个立方体）。
 * 若每个 `PcolHdrCubeTexture` 各自解码一遍，就是 15 次全文件 RGBE 解码 + 15 份显存。
 * 所以解码结果按 URL 缓存（`HdrCubeStrip` 是纯数据，可安全共享），
 * 每个实例只负责把**自己那一帧**上传成 GPU 纹理。
 */
import { BABYLON, type BabylonNS } from './babylon.js';
import { decodeHdrCubeStrip, type HdrCubeStrip } from './hdrCube.js';

/** 已解码的条带图缓存：URL → 全部帧（解码一次，多个实例共享） */
const stripCache = new Map<string, HdrCubeStrip>();
/** 正在加载中的请求：URL → Promise（防止同一文件被并发加载多次） */
const inFlight = new Map<string, Promise<HdrCubeStrip>>();

/**
 * 取（必要时加载并解码）某个 HDR 立方体条带。
 *
 * 同一个 URL 只会真正解码一次；后续调用直接命中缓存。
 */
export function loadHdrCubeStrip(
  scene: BabylonNS.Scene,
  url: string,
): Promise<HdrCubeStrip> {
  const cached = stripCache.get(url);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(url);
  if (pending) return pending;

  const task = new Promise<HdrCubeStrip>((resolve, reject) => {
    // ⚠️ `Tools.LoadFile` 的 `useArrayBuffer` 是**第 5 个**参数；
    //    第 4 个是 `database`，不传也要占位，否则二进制读不出来。
    BABYLON.Tools.LoadFile(
      url,
      (data) => {
        try {
          const buffer = new Uint8Array(data as ArrayBuffer);
          const strip = decodeHdrCubeStrip(buffer);
          stripCache.set(url, strip);
          inFlight.delete(url);
          resolve(strip);
        } catch (err) {
          inFlight.delete(url);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      },
      undefined,
      undefined,
      true,
      (_request, exception) => {
        inFlight.delete(url);
        reject(new Error(`PcolHdrCubeTexture 加载失败：${url}（${String(exception)}）`));
      },
    );
  });

  inFlight.set(url, task);
  // 没人 await 时不产生 unhandled rejection（失败会体现在 isReady() 一直为 false）
  void task.catch(() => undefined);
  return task;
}

/** 仅供测试/热重载：清空解码缓存 */
export function clearHdrCubeStripCache(): void {
  stripCache.clear();
  inFlight.clear();
}

export class PcolHdrCubeTexture extends BABYLON.BaseTexture {
  /** HDR 文件 URL（同时充当缓存键）。`BaseTexture` 基类没有这个字段，所以自己声明。 */
  url: string;

  /**
   * 取文件里第几「帧」（水平方向第几个立方体，见 `hdrCube.ts` 的条带布局）。
   *
   * ⚠️ 与原版一致，越界**按帧数取模回绕**（不是抛错）——
   *    这条路径每帧都可能被渲染循环碰到，不适合抛异常。
   *    `hdrCube.ts` 的纯函数版是抛错的，回绕只在**这一层**做。
   */
  dataIndex: number;

  /** 原版用 `isGC` 兼作「已 dispose」标志；这里用语义更直白的私有字段 */
  private _disposed = false;

  /** 解码失败的记录（只用于日志，避免每帧重复报错刷屏） */
  private _loadError: string | null = null;

  /**
   * 注意参数顺序与原版一致但容易误读：`(scene, name, url, dataIndex)`。
   * （原版第一个形参是 scene，真正的 URL 是第三个。）
   */
  constructor(
    scene: BabylonNS.Scene,
    name: string,
    url: string,
    dataIndex = 0,
  ) {
    super(scene);

    this.coordinatesMode = BABYLON.Texture.CUBIC_MODE;
    this.hasAlpha = false;
    this.isCube = true;
    this.gammaSpace = false; // 数据已是线性浮点，不要再做 sRGB 转换
    this.lodGenerationScale = 1;

    this.name = name;
    this.url = url;
    this.dataIndex = dataIndex;

    this._initInternalTexture();
  }

  /**
   * 创建内部 raw cube texture。
   *
   * 数据没到就静默返回（`_texture` 保持空），下次 `isReady()` 再试——
   * 这就是原版的「惰性重试」。
   */
  private _initInternalTexture(): void {
    if (this._disposed || this._texture) return;

    const scene = this.getScene();
    if (!scene) return;

    const strip = stripCache.get(this.url);
    if (!strip) {
      // 未缓存：发起加载（内部会去重），本次返回，等下一次 isReady() 重试
      void loadHdrCubeStrip(scene, this.url).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        if (this._loadError !== message) {
          this._loadError = message;
          // 加载失败必须可见，否则表现只是「贴图永远不亮」，很难定位
          console.error(`[pcol] ${message}`);
        }
      });
      return;
    }

    // 越界按帧数取模（见 dataIndex 的说明）
    const index = ((this.dataIndex % strip.frameCount) + strip.frameCount) % strip.frameCount;
    const frame = strip.frames[index];
    if (!frame) return;

    const engine = scene.getEngine();
    const caps = engine.getCaps();

    /*
     * ⚠️ 格式用 RGBA 而**不是**原版的 RGB。
     *
     * 原版传 `TEXTUREFORMAT_RGB`，但 3 通道浮点纹理（RGB32F）在不少驱动上支持不完整，
     * WebGL2 的 `EXT_color_buffer_float` 也只保证 RGBA32F，驱动常在内部分补齐成 RGBA——
     * 「以为传了 RGB、实际对齐由驱动决定」。
     * `hdrCube.ts` 已经按 `faceSize²×4` 输出 RGBA，所以这里必须配 `TEXTUREFORMAT_RGBA`，
     * 否则每个面的缓冲长度与格式对不上（3 vs 4 分量）。
     */
    this._texture = engine.createRawCubeTexture(
      frame.faces,
      strip.faceSize,
      BABYLON.Engine.TEXTUREFORMAT_RGBA,
      caps.textureFloat
        ? BABYLON.Engine.TEXTURETYPE_FLOAT
        : BABYLON.Engine.TEXTURETYPE_UNSIGNED_INT,
      /* generateMipMaps */ true, // 由 GPU 生成：LOD 粗糙度选级（USERADIANCELODROUGHNESS）的前提
      /* invertY */ false,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );

    if (this._texture) {
      this._texture.isReady = true;
    }
  }

  /** 每次调用都重试一次初始化——这是唯一的驱动点（原版语义） */
  override isReady(): boolean {
    if (!this._texture) this._initInternalTexture();
    return super.isReady();
  }

  override dispose(): void {
    // 原版用 `isGC` 兼作 disposed 标志来防止重复 dispose，这里等价但语义直白。
    // ⚠️ `BaseTexture.dispose()` 在 3.2 里**不接受参数**（带 forceDispose 的是 Material）。
    if (this._disposed) return;
    this._disposed = true;
    super.dispose();
  }

  /** 原版显式不实现 clone（抛错），保持一致——避免悄悄共享一张 raw cube texture */
  override clone(): never {
    throw new Error('PcolHdrCubeTexture no clone implemented');
  }
}
