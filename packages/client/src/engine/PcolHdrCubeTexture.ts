/**
 * `PcolHdrCubeTexture` —— 从**预烘焙的立方体条带图**直接建 raw cube texture。
 *
 * ## ⚠️ 类名骗人：它统一处理 **两种**数据源（原版就是这么用的）
 *
 * 名字里的 `Hdr` 只说明它是为 HDR 写的；但原版的 `PcolHdrCubeTexture` **同样**被用来承载
 * **LDR 的 AO 贴图**（`1.chunk.js` 的 `addSharedTextures`）：
 *
 * ```js
 * t.ballAO = new U(scene, "ballAO", manifest["ball-ao-new"]);   // U = PcolHdrCubeTexture
 * ```
 *
 * 秘密在它背后的数据管理器 `PcolCubeMapDataManager.getData`——**按 URL 后缀分派**
 * （docs/12 §3.2、docs/13 §2）：
 *
 * | URL | 读取方式 | 像素级解码 | 送进同一条切分逻辑的参数 |
 * |---|---|---|---|
 * | `*.hdr` | `Tools.LoadFile`（ArrayBuffer） | RADIANCE RGBE（`hdrTools.ts` / `hdrCube.ts`） | `channels=3, divisor=1,   exponent=1` |
 * | 其它（`.png` / `.jpg` …） | `Tools.LoadImage` 或 `createImageBitmap` | 浏览器图片解码 → canvas `getImageData` | `channels=4, divisor=255, exponent=2.2`（sRGB→线性） |
 *
 * 两条路的**容器级切分完全相同**（6 个面竖直堆叠、多帧水平并排，见 `hdrCube.ts` / `ldrCube.ts`），
 * 而且都输出**线性 RGBA 浮点**，所以本类只需在「取字节」那一步分派，上传代码一条就够。
 *
 * ### 🔴 曾经的 bug（本次修复的对象）
 *
 * 复刻早期把 `ball-ao-new` 当**普通 2D 贴图**建（`new BABYLON.Texture(url, scene)`），
 * 于是着色器走了 2D 分支：
 *
 * ```glsl
 * #if AODIRECTUV == 10
 * float ao = textureCube(aoSampler, normalW).r;                 // 立方体：按法线方向采样
 * #else
 * float ao = toLinearSpace( texture2D(aoSampler, vAoUV).rgb ).r; // 2D：按球面 UV 采样
 * #endif
 * ```
 *
 * 用球面 UV 去采样一张「6 块竖叠」的 128×768 图 → `v ∈ [0,1]` 跨过全部 6 块 →
 * **球面上出现 6 条横向明暗条带**（母球最明显）。
 * 改成 `isCube = true` 的立方体贴图后，`PcolDyIBLMaterial` 会自动置 `AODIRECTUV = 10`
 * （它按 `this._aoTexture.isCube` 判定，见 `materials/PcolDyIBLMaterial.ts`），条带消失。
 *
 * ## 它和 Babylon 标准 `HDRCubeTexture` 的区别（别混用）
 *
 * | | 标准 `HDRCubeTexture` | 本类 |
 * |---|---|---|
 * | 输入 | **经纬全景图**（等距圆柱投影） | **立方体条带图**（6 个面竖直堆叠） |
 * | 内部处理 | 全景 → 立方体转换 | 直接切 6 个面，**零转换** |
 * | 典型资产 | `frame-ref`（256×256，木框用） | `ball-ref-g8.rad` / `com-irrd0` / `com-irrd1` / `ball-ao-new` |
 *
 * 把 `frame-ref` 交给本类会抛错（256 不能被 6 整除），这是**有意的**——
 * 两者互换了不会得到「看起来还行」的结果，而是直接失败，比默默出错好。
 *
 * ## 异步加载 + **惰性重试**
 *
 * 原版的模式（docs/12 §2.2）：文件异步读，没读完时内部纹理保持空，
 * `isReady()` **每次被调用都重试一次初始化**；材质侧轮询 `isReady()` 直到就绪。
 * 这里保持同样的模式——`isReady()` 是唯一的驱动点，不需要外部调度。
 *
 * ## 按 URL 缓存（很重要，且两种格式共用同一份缓存）
 *
 * 光照探针要从**同一个** `com-irrd0` 里取 **15 个帧**（每个探针一个立方体）。
 * 若每个 `PcolHdrCubeTexture` 各自解码一遍，就是 15 次全文件 RGBE 解码 + 15 份显存。
 * 所以解码结果按 **URL** 缓存（`CubeStrip` 是纯数据，可安全共享），
 * 每个实例只负责把**自己那一帧**上传成 GPU 纹理。
 *
 * 缓存键就是 URL，而「走 HDR 还是 LDR」也**只由 URL 决定**，所以一份缓存天然覆盖两种格式：
 * 不可能出现同一个 URL 既是 HDR 又是 LDR 的情况，也就不需要按格式分两张表。
 */
import { BABYLON, type BabylonNS } from './babylon.js';
import { decodeHdrCubeStrip } from './hdrCube.js';
import { decodeLdrCubeStrip } from './ldrCube.js';

/**
 * 统一的立方体条带（两种源格式共用一种内存表示）。
 *
 * 每个面都是 `faceSize²×4` 的**线性** RGBA 浮点——HDR 源本来就是线性浮点，
 * LDR 源在 `ldrCube.ts` 里按原版的 `pow(v/255, 2.2)` 线性化，于是两者可以共用一个类型。
 * `HdrCubeStrip` / `LdrCubeStrip` 在结构上都满足它（TS 结构化类型）。
 */
interface CubeStrip {
  faceSize: number;
  frameCount: number;
  frames: { faces: Float32Array[] }[];
}

/** 已解码的条带图缓存：URL → 全部帧（解码一次，多个实例共享，两种格式共用） */
const stripCache = new Map<string, CubeStrip>();
/** 正在加载中的请求：URL → Promise（防止同一文件被并发加载多次） */
const inFlight = new Map<string, Promise<CubeStrip>>();

/**
 * 按 URL 后缀分派：`.hdr` → HDR 路径，其它 → LDR（普通图片）路径。
 *
 * ⚠️ 原版是**大小写敏感**的 `/\.hdr$/`；这里放宽成不区分大小写。当前 manifest 里的文件名
 *    全是小写哈希，行为与原版完全一致；放宽只是为了避免将来某个 `.HDR` 被误判成 LDR
 *    图片、然后拿去 `createImageBitmap` 解出乱码。
 *
 * ⚠️ 逻辑名带 `.rad` 的资产（`ball-ref-g8.rad`）**真实文件名是 `.hdr`**
 *    （docs/12 §4.3）：原版靠真实 URL 判成 HDR，复刻时别把资产改名成 `.rad`，
 *    否则会被判成 LDR 而解码失败。
 */
export function isHdrCubeUrl(url: string): boolean {
  return /\.hdr$/i.test(url);
}

/** 异步读一个 URL 为 ArrayBuffer（`Tools.LoadFile` 的 `useArrayBuffer` 是第 5 个参数） */
function loadArrayBuffer(url: string): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    BABYLON.Tools.LoadFile(
      url,
      (data) => resolve(data as ArrayBuffer),
      undefined,
      // ⚠️ 第 4 个是 `database`，不传也要占位，否则后面的 `useArrayBuffer` 会错位
      undefined,
      true,
      (_request, exception) => {
        // ⚠️ 这个前缀是**诊断约定**（`view/gview.ts` 的注释里点名了它）：
        //    控制台出现 `[pcol] PcolHdrCubeTexture 加载失败：…` 就说明贴图没读到。
        reject(new Error(`PcolHdrCubeTexture 加载失败：${url}（${String(exception)}）`));
      },
    );
  });
}

/** HDR 路径：RGBE 解码 + 立方体条带切分（`hdrCube.ts`） */
function loadHdrStrip(url: string): Promise<CubeStrip> {
  return loadArrayBuffer(url).then((buffer) => decodeHdrCubeStrip(new Uint8Array(buffer)));
}

/**
 * LDR 路径：普通图片解码 → RGBA 像素 → `ldrCube.ts` 切分 + sRGB→线性。
 *
 * 为什么走 `createImageBitmap(blob)` 而不是原版的 `Tools.LoadImage`：
 * 1. 原版 `LoadImage` 需要 DOM 里放一张 `HTMLImageElement` 再画到 canvas，还要处理 CORS；
 *    这里用 XHR 拿到的 `ArrayBuffer` 造 `Blob` 解码，**不产生跨域污染**（Blob 是同源的），
 *    `getImageData` 永远不会因 tainted canvas 抛 SecurityError。
 * 2. `createImageBitmap` 在 worker 之外的主线程是异步的、不阻塞首帧，语义与「异步加载 + 重试」吻合。
 */
async function loadLdrStrip(url: string): Promise<CubeStrip> {
  const buffer = await loadArrayBuffer(url);

  if (typeof createImageBitmap !== 'function') {
    throw new Error(
      `PcolHdrCubeTexture 加载失败：无法解码 LDR 图片 ${url}——` +
        `当前环境没有 createImageBitmap（需要 Chrome 50+ / Firefox 42+ / Safari 15+）。`,
    );
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([buffer]));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`PcolHdrCubeTexture 加载失败：无法把 LDR 资源解码成图片 ${url}（${detail}）`);
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error(
        `PcolHdrCubeTexture 加载失败：取不到 canvas 2D 上下文，无法读出 LDR 像素：${url}`,
      );
    }
    // getImageData 返回的 RGBA 是**自上而下**的扫描线，与 hdrTools / 原版 PCOL 的行序一致，
    // 所以 ldrCube.ts 里不需要任何翻转（见那边的「行序」小节）。
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return decodeLdrCubeStrip(image.data, image.width, image.height);
  } finally {
    // ImageBitmap 占的是原生内存，不显式关掉要等 GC，15 帧探针那种量级会很难看
    bitmap.close();
  }
}

/**
 * 取（必要时加载并解码）某个 URL 的立方体条带。
 *
 * **按 URL 缓存**：同一个 URL 只会真正解码一次（无论是 HDR 还是 LDR），后续调用直接命中缓存；
 * 并发的重复请求由 `inFlight` 合并成同一个 Promise。
 *
 * 失败时把该 URL 从 `inFlight` 里摘掉，这样下一次 `isReady()` 重试时会重新发起加载
 * （与「惰性重试」的语义一致）。
 *
 * ⚠️ 刻意**不收 `scene`**：两条路径都只用 `Tools.LoadFile` 读 URL，不需要 `scene.database`
 *    （原版把 `scene.database` 传给 LoadFile，但 Babylon 3.2 的 `scene.database` 默认为 null，
 *    传与不传等价）。少一个参数就少一处「以为它在用 scene」的误解。
 */
export function loadCubeStrip(url: string): Promise<CubeStrip> {
  const cached = stripCache.get(url);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(url);
  if (pending) return pending;

  // 🔴 分派点：URL 后缀决定「怎么拿到像素」，之后的切分与上传完全共用
  const raw = isHdrCubeUrl(url) ? loadHdrStrip(url) : loadLdrStrip(url);

  const task = raw.then(
    (strip) => {
      stripCache.set(url, strip);
      inFlight.delete(url);
      return strip;
    },
    (err: unknown) => {
      inFlight.delete(url);
      throw err instanceof Error ? err : new Error(String(err));
    },
  );

  inFlight.set(url, task);
  // 没人 await 时不产生 unhandled rejection（失败会体现在 isReady() 一直为 false）
  void task.catch(() => undefined);
  return task;
}

/** 仅供测试/热重载：清空解码缓存（两种格式一起清） */
export function clearCubeStripCache(): void {
  stripCache.clear();
  inFlight.clear();
}

export class PcolHdrCubeTexture extends BABYLON.BaseTexture {
  /** 文件 URL（同时充当缓存键）。`BaseTexture` 基类没有这个字段，所以自己声明。 */
  url: string;

  /**
   * 取文件里第几「帧」（水平方向第几个立方体，见 `hdrCube.ts` 的条带布局）。
   *
   * ⚠️ 与原版一致，越界**按帧数取模回绕**（不是抛错）——
   *    这条路径每帧都可能被渲染循环碰到，不适合抛异常。
   *    `hdrCube.ts` / `ldrCube.ts` 的纯函数版是抛错的，回绕只在**这一层**做。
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
  constructor(scene: BabylonNS.Scene, name: string, url: string, dataIndex = 0) {
    super(scene);

    this.coordinatesMode = BABYLON.Texture.CUBIC_MODE;
    this.hasAlpha = false;
    // 🔴 这一行是本次修复的关键：`isCube = true` 让材质走 textureCube 分支（AODIRECTUV = 10），
    //    否则球面 UV 会把「6 块竖叠」的条带图切成 6 条横向明暗带。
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
      // 未缓存：发起加载（内部会去重 + 按 URL 缓存），本次返回，等下一次 isReady() 重试
      void loadCubeStrip(this.url).catch((err: unknown) => {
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
     * `hdrCube.ts` / `ldrCube.ts` 都按 `faceSize²×4` 输出 RGBA，所以这里必须配 `TEXTUREFORMAT_RGBA`，
     * 否则每个面的缓冲长度与格式对不上（3 vs 4 分量）。
     *
     * ⚠️ **LDR 也走 FLOAT**，与 HDR 同一条上传路径。这不是偷懒，是原版语义：
     *    原版 LDR 分支是 `pow(v/255, 2.2)` → `Float32Array` → 同一个 `createRawCubeTexture`
     *    （`1.chunk.js`：`PcolCubeMapData._faceDatas = new Float32Array(t*t*3)`）。
     *    着色器的立方体 AO 分支 `textureCube(aoSampler, normalW).r` **不带 toLinearSpace**，
     *    所以贴图里必须已经是线性值；若改成「原样字节 + TEXTURETYPE_UNSIGNED_INT」，
     *    AO 会变成 sRGB 值（球朝下那块 0.320 而非 0.082），球底部亮 4 倍、与原版不符；
     *    若改成「CPU 线性化后再量化成 8 位字节」，又会在平滑渐变上引入 1/255 的量化等值线
     *    ——正是本次要消灭的那类条带。所以这里照原版用浮点。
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
