/**
 * LDR「立方体条带」切分 —— 普通图片（PNG/JPG）版的 `hdrCube.ts`。
 *
 * 分工与 `hdrCube.ts` 完全对称：
 * - **像素级解码**（PNG/JPG → RGBA 字节）不在这里，由浏览器负责（`createImageBitmap` +
 *   canvas `getImageData`，见 `PcolHdrCubeTexture.ts`）；
 * - 本文件只做**容器级切分**：把「已经解好的 RGBA 像素 + 尺寸」切成 6 个立方体面。
 *
 * ## 为什么 AO 贴图也需要这条通路（原版依据）
 *
 * 原版 `PcolCubeMapDataManager.getData` 是**按 URL 后缀分派**的（`1.chunk.js`，docs/12 §3.2）：
 *
 * ```js
 * /\.hdr$/.test(url)
 *   ? Tools.LoadFile(url, cb, undefined, database, useArrayBuffer = true, undefined)
 *   : Tools.LoadImage(url, cb, onError, database);
 * ```
 *
 * LDR 分支 `__parseAndCacheLdrData` 把图片画到 canvas 再 `getImageData`，然后走**同一个**
 * `__parseAndSaveCubeMapDatas(url, data, w, h, channels = 4, divisor = 255, exponent = 2.2)`，
 * 也就是：
 *
 * ```js
 * face[3*b + c] = Math.pow(src[channels * x + c] / divisor, exponent);   // LDR: pow(v/255, 2.2)
 * ```
 *
 * ⚠️ 这条 LDR 通路**不是**「原样搬运字节」：它做了一次 **sRGB → 线性**（指数写死 2.2，
 *    不是精确的分段 sRGB 曲线）并且输出**浮点**。这是必须照抄的一步，因为立方体 AO 在
 *    着色器里走的是**不带 `toLinearSpace`** 的分支（`shaders/pcolDyIBL.ts`）：
 *
 * ```glsl
 * #if AODIRECTUV == 10
 * float ao = textureCube(aoSampler, normalW).r;                 // ← 立方体：直接当线性值用
 * #else
 * float ao = toLinearSpace( texture2D(aoSampler, vAoUV).rgb ).r; // ← 2D：着色器里才转线性
 * #endif
 * ```
 *
 * 所以立方体贴图里的数据**必须已经是线性**：若把 PNG 的 sRGB 字节直接当线性值喂进去，
 * `ball-ao-new` 朝下的那一块（实测 sRGB 均值 81.7/255 = 0.320）会被当成 0.320 而不是
 * 线性化后的 0.082 —— 球的底部会亮 4 倍，与「贴近台面被遮蔽」的烘焙意图相反。
 *
 * ## 条带布局 / 面序 / 行序（三个坑，全部与 `hdrCube.ts` 一致）
 *
 * ```
 *              帧 0        帧 1            帧 d
 *         ┌───────────┬───────────┬───┬───────────┐
 * 面 0    │ right     │           │   │           │
 * 面 1    │ left      │           │   │           │   ← faceSize 行
 * 面 2    │ up        │           │   │           │
 * 面 3    │ down      │           │   │           │
 * 面 4    │ front     │           │   │           │
 * 面 5    │ back      │           │   │           │
 *         └───────────┴───────────┴───┴───────────┘
 *           faceSize 宽
 * ```
 *
 * - `height` 必须能被 6 整除 → `faceSize = height / 6`（6 个面**竖直**从上到下）；
 *   `width` 必须是 `faceSize` 的整数倍 → `frameCount = width / faceSize`（多帧水平并排）。
 * - **面序** = `CUBE_FACE_ORDER` = `right, left, up, down, front, back`（+X,−X,+Y,−Y,+Z,−Z）。
 *   `ball-ao-new` 的实测佐证（本文件对应测试里也钉了这条）：第 3 块（`up`，朝天花板）
 *   亮、第 4 块（`down`，朝台面）暗——AO 的语义就该如此。
 * - **行序：不翻转。** 与 `hdrCube.ts` 的最终约定一致（第一条扫描线 = 第 0 行）。
 *   这里比 HDR 那边更直观：`getImageData` 本来就返回**自上而下**的扫描线，而原版 PCOL 的
 *   `y = (g + fsize*p)*width + d*fsize` 也是自上而下，两边一致，**不需要任何补偿**。
 *   ⚠️ 谁要是在这里加一行 `faceSize - 1 - y`，6 个面会整体上下对调
 *      （up↔down、left↔front、right↔back）——`hdrCube.ts` 的「行序」小节记着同一个坑。
 *
 * ## 本模块是**纯函数**
 *
 * 不依赖 Babylon、不依赖 DOM、不做图片解码，可原样在 Node 里跑（测试直接用合成像素数组）。
 */
import { CUBE_FACE_COUNT } from './hdrCube.js';

/**
 * LDR 字节 → 线性值的指数。
 *
 * ⚠️ 原版这里写死 **2.2**（`__parseAndSaveCubeMapDatas(url, data, w, h, 4, 255, 2.2)`），
 *    不是精确的分段 sRGB 曲线（两者对 81/255 的差别是 0.0816 vs 0.0843，可忽略）。
 *    照抄原版，别「顺手改成标准 sRGB」——那会让数值与原版对不上、又没有任何视觉收益。
 */
export const LDR_GAMMA = 2.2;

/** 一帧 = 6 个面，顺序同 `CUBE_FACE_ORDER` */
export interface LdrCubeStripFrame {
  /** 6 个面，顺序同 `CUBE_FACE_ORDER`；每个面是 faceSize×faceSize 的**线性** RGBA 浮点（alpha 恒 1） */
  faces: Float32Array[];
}

/** 整张条带：`frameCount` 帧，每帧 6 个面 */
export interface LdrCubeStrip {
  /** 单面边长（像素）= `height / 6` */
  faceSize: number;
  /** 帧数 = `width / faceSize` */
  frameCount: number;
  frames: LdrCubeStripFrame[];
}

/** `decodeLdrCubeStripFrame` 的返回值：单帧 + 原图几何信息 */
export interface LdrCubeStripFrameResult extends LdrCubeStripFrame {
  faceSize: number;
  frameCount: number;
}

/**
 * 字节 → 线性值的 256 项查表（懒初始化，全模块共享）。
 *
 * 一张 128×768 的 AO 图有 29 万个通道值，逐个 `Math.pow` 是纯浪费；
 * 查表还把「只有一个 8 位输入」这件事表达清楚了。
 */
let byteToLinearLut: Float32Array | null = null;

function byteToLinear(): Float32Array {
  if (!byteToLinearLut) {
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) lut[i] = Math.pow(i / 255, LDR_GAMMA);
    byteToLinearLut = lut;
  }
  return byteToLinearLut;
}

/**
 * 校验「立方体条带」几何。
 *
 * 规则与 `hdrCube.ts` 的 `assertStripGeometry` 完全一致（高度 ÷ 6、宽度 ÷ 面边长都要整除），
 * 只是错误信息换成 LDR 的说法（提 PNG / 图片 / sRGB）。这里刻意不去 import 那边的私有函数：
 * 两个模块各自独立、报错各说各的格式，比抽一个「带格式名的通用校验」更好读。
 *
 * @throws 高度不能被 6 整除（很可能是经纬全景图）、宽度不是面边长的整数倍时
 */
function assertStripGeometry(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(
      `LDR 图片尺寸非法：${width}×${height}。宽高必须是正整数——` +
        `若来自 canvas，请检查 createImageBitmap 是否真的解出了图（宽高为 0 时 drawImage 是空操作）。`,
    );
  }

  if (height % CUBE_FACE_COUNT !== 0) {
    // 与 HDR 那边同一个典型误用：经纬全景图（等宽高）被丢进这条 PCOL 私有通路。
    // 报错要直接把「该换哪个类」说出来，否则调用方只会看到一句尺寸错误。
    throw new Error(
      `LDR 图片不是立方体条带：尺寸 ${width}×${height}，` +
        `但高度必须能被 ${CUBE_FACE_COUNT} 整除（6 个面竖直堆叠），而 ${height} ÷ ${CUBE_FACE_COUNT} = ` +
        `${height / CUBE_FACE_COUNT} 不是整数。\n` +
        `🔴 宽高相等的图片几乎肯定是**经纬全景图**（等距圆柱投影），例如 256×256、512×512。\n` +
        `   它不该走本函数（这条通路只认 PCOL 的立方体条带图），请改用 Babylon 标准的 ` +
        `CubeTexture / HDRCubeTexture——它们内部会把全景图转成立方体。`,
    );
  }

  const faceSize = height / CUBE_FACE_COUNT;
  if (width % faceSize !== 0) {
    throw new Error(
      `LDR 图片不是立方体条带：尺寸 ${width}×${height}，面边长 ${faceSize}（= 高度 ÷ ${CUBE_FACE_COUNT}），` +
        `但宽度不是面边长的整数倍（${width} ÷ ${faceSize} = ${width / faceSize}）——` +
        `多帧是水平并排的，帧数必须是整数。`,
    );
  }
}

/** 校验「像素缓冲长度」与给定的宽高自洽（`getImageData().data` 恒为 `宽×高×4`） */
function assertPixelLength(length: number, width: number, height: number): void {
  const expected = width * height * 4;
  if (length !== expected) {
    throw new Error(
      `LDR 像素数据长度与尺寸不符：收到 ${length} 字节，但 ${width}×${height} 的 RGBA 数据应为 ` +
        `${expected} 字节（宽 × 高 × 4）。\n` +
        `   常见原因：宽高取自别处（例如按 CSS 尺寸而非 naturalWidth/naturalHeight 传），` +
        `或传进来的不是 ImageData.data。`,
    );
  }
}

/**
 * 从整图 RGBA 像素里切出「第 frameIndex 帧的第 faceIndex 个面」，输出**线性** RGBA 浮点。
 *
 * 源行号就是 `faceIndex*faceSize + y`——**没有额外的翻转**：
 * `getImageData` 与 `hdrTools` 的输出都是自上而下的行序（第一条扫描线 = 第 0 行），
 * 与原版 PCOL 的 `y = (g + fsize*p)*width + d*fsize` 一致。
 */
function sliceFace(
  src: Uint8ClampedArray | Uint8Array,
  width: number,
  faceSize: number,
  frameIndex: number,
  faceIndex: number,
): Float32Array {
  const lut = byteToLinear();
  const face = new Float32Array(faceSize * faceSize * 4);
  const srcX0 = frameIndex * faceSize;

  for (let y = 0; y < faceSize; y++) {
    const srcRow = faceIndex * faceSize + y;
    const srcBase = (srcRow * width + srcX0) * 4;
    const dstBase = y * faceSize;
    for (let x = 0; x < faceSize; x++) {
      const s = srcBase + x * 4;
      const d = (dstBase + x) * 4;
      face[d] = lut[src[s]];
      face[d + 1] = lut[src[s + 1]];
      face[d + 2] = lut[src[s + 2]];
      // alpha 恒 1：与 hdrCube.ts 同一理由——着色器只读 .rgb，填 1 让任何顺手读 .a 的路径不变透明
      face[d + 3] = 1;
    }
  }
  return face;
}

/**
 * 把「已解好的 RGBA 像素」切成 LDR 立方体条带（sRGB 字节 → 线性浮点，逐面切分）。
 *
 * @param pixels `ImageData.data` 之类的 RGBA 字节，**自上而下**、长度恒为 `width*height*4`
 * @throws 尺寸不构成合法条带、或像素缓冲长度与尺寸不符时
 */
export function decodeLdrCubeStrip(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): LdrCubeStrip {
  assertStripGeometry(width, height);
  assertPixelLength(pixels.length, width, height);

  const faceSize = height / CUBE_FACE_COUNT;
  const frameCount = width / faceSize;

  const frames: LdrCubeStripFrame[] = [];
  for (let d = 0; d < frameCount; d++) {
    const faces: Float32Array[] = [];
    for (let p = 0; p < CUBE_FACE_COUNT; p++) {
      faces.push(sliceFace(pixels, width, faceSize, d, p));
    }
    frames.push({ faces });
  }

  return { faceSize, frameCount, frames };
}

/**
 * 取单帧的便捷封装（多数资产只关心第 `dataIndex` 帧，例如 `ball-ao-new` 只有 1 帧）。
 *
 * ⚠️ 与 `hdrCube.ts` 的 `decodeHdrCubeStripFrame` 一样：内部先解整张（这里只是切分，成本很低），
 *    再按 `dataIndex` 选帧，返回值与 `decodeLdrCubeStrip(...).frames[dataIndex]` 内容一致。
 *
 * @throws `dataIndex` 不是整数或越界时
 */
export function decodeLdrCubeStripFrame(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  dataIndex = 0,
): LdrCubeStripFrameResult {
  const strip = decodeLdrCubeStrip(pixels, width, height);

  if (!Number.isInteger(dataIndex)) {
    throw new Error(
      `dataIndex 必须是整数，收到 ${dataIndex}。合法范围：[0, ${strip.frameCount - 1}]。`,
    );
  }
  if (dataIndex < 0 || dataIndex >= strip.frameCount) {
    throw new Error(
      `dataIndex 越界：${dataIndex} 不在合法范围 [0, ${strip.frameCount - 1}] 内` +
        `（该 LDR 图片共有 ${strip.frameCount} 帧）。`,
    );
  }

  return {
    faceSize: strip.faceSize,
    frameCount: strip.frameCount,
    faces: strip.frames[dataIndex].faces,
  };
}
