/**
 * HDR「立方体条带」切分（PCOL 私有容器格式）。
 *
 * 分工：`hdrTools.ts` 负责**像素级** RGBE 解码（那部分是标准 Radiance），
 * 本文件只负责**容器级**切分——原版把 HDR 文件当成立方体条带图，而不是经纬全景图。
 * 所以这里**绝不要**重新实现 RLE/指数还原，直接复用 `RGBE_ReadPixels_RLE`。
 *
 * ## 条带布局（docs/12 §3.2、§6 实测）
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
 * - `height` 必须能被 6 整除 → `faceSize = height / 6`：6 个面**竖直**从上到下堆叠。
 * - `width` 必须是 `faceSize` 的整数倍 → `frameCount = width / faceSize`：
 *   多帧**水平**并排（同一个文件里塞了多张立方体贴图，`dataIndex` 选第几帧）。
 *   irradiance 资产就是 15 帧（探针网格 5×3）。
 * - 面序 = Babylon 官方 `_facesMapping` = `right, left, up, down, front, back`
 *   （即 +X, −X, +Y, −Y, +Z, −Z）。
 *   实测证据（docs/12 §6）：`b5198a9d….hdr` 第 3 块是 21.72 的全中性均匀亮面＝天花板灯（up），
 *   第 4 块是 (0.013, 0.101, 0.018) 的暗绿面＝桌面绿呢（down）。
 *
 * 实测尺寸（`hdrCube.test.ts` 里逐项钉死）：
 *
 * | 逻辑名 | 文件 | 尺寸 | faceSize | frameCount |
 * | --- | --- | --- | --- | --- |
 * | `ball-ref-g8.rad` | `b5198a9d….hdr` | 256×1536 | 256 | 1 |
 * | `com-irrd0` | `819e3489….hdr` | 960×384 | 64 | 15 |
 * | `com-irrd1` | `19cfc57b….hdr` | 480×192 | 32 | 15 |
 * | `frame-ref` | `49d071e1….hdr` | 256×256 | — | **不是条带**（经纬全景图） |
 *
 * 注意 `ball-ref-g8.rad` 的 manifest 键名带 `.rad` 后缀，但真实文件是 `.hdr`
 * （docs/12 §4.3：原版按 URL 后缀分派，`.rad` 会被误判成 LDR，复刻时别改文件名）。
 *
 * ## 🔴 行序：本文件最容易踩的坑（已定案：**不翻转**）
 *
 * RADIANCE 的尺寸行 `-Y H +X W` 表示扫描线从**上**往下存，所以**第一条扫描线就是第 0 行**；
 * 原版 PCOL 的 `__parseAndSaveCubeMapDatas`（`y = (g + fsize*p)*width + d*fsize`）
 * 也正是**未翻转**的行序。两者一致，所以这里**不需要任何翻转**。
 *
 * ⚠️ 这个坑踩过一次，值得记下来：`hdrTools` 早期版本多做了一次
 *    `height - 1 - row`（起因是 docs/03 里一句自相矛盾的描述），于是整图上下颠倒。
 *    对立方体条带图尤其致命——**6 个面会整体对调**（up↔down、left↔front、right↔back），
 *    表现为天花板的灯被打到桌面方向、球的反射上下颠倒：
 *
 * | 面 | 多翻一次时 | 正确（= 原版 PCOL） |
 * | --- | --- | --- |
 * | 2 = up | (0.013, 0.101, 0.018) 暗绿桌呢 | **(21.72, 21.72, 21.72) 天花板灯** |
 * | 3 = down | (21.72, 21.72, 21.72) 灯 | **(0.013, 0.101, 0.018) 绿呢** |
 *
 * 独立佐证：docs/12 §6 记录「`com-irrd0` 帧 7 的 up 面均值 ≈ 7.33」，
 * 正确行序下恰好得到 **7.33436**（`com-irrd1` 为 35.37142，且帧 7 是 15 帧里的最大值，
 * 与「探针网格中心」吻合）。
 *
 * 现已在**源头**修正：`hdrTools` 不再翻转，本文件也不再补偿——
 * **两层翻转已一起去掉，只剩零层**。
 * `hdrCube.test.ts` 里的 up/down 语义断言就是这个方向的护栏，
 * 后人若只加回其中一边，那几条会立刻失败。
 *
 * ## 为什么每个面是 RGBA（4 分量），而不是原版的 RGB（3 分量）
 *
 * 原版直接喂 `createRawCubeTexture(..., TEXTUREFORMAT_RGB, TEXTURETYPE_FLOAT, ...)`，
 * 但那套组合在 WebGL 上并不稳：3 通道浮点纹理（RGB32F）在很多驱动上支持不完整，
 * WebGL2 的 `EXT_color_buffer_float` 也只保证 RGBA32F，驱动常常在内部把 RGB 补齐成 RGBA，
 * 于是「我们以为传了 RGB、实际对齐由驱动决定」。与其踩这个坑，不如自己补齐成 RGBA：
 * `createRawCubeTexture(..., TEXTUREFORMAT_RGBA, TEXTURETYPE_FLOAT, ...)` 时
 * 每个面的缓冲长度恰好等于 `faceSize*faceSize*4`，格式与长度一一对应、没有隐含对齐。
 *
 * alpha 一律填 **1.0**：IBL 着色器只读 `.rgb`（docs/12 §1.7.2 里全部是 `sampleCube(...).rgb`），
 * alpha 永远不参与计算；填 1 而不是 0，是为了让任何顺手读 `.a` 的后处理/调试路径不至于把画面变透明。
 *
 * 本模块是**纯函数**：不依赖 Babylon、不依赖 DOM，可原样在 Node 里跑。
 */

import { RGBE_ReadPixels_RLE } from './hdrTools.js';

/** 立方体面序（与 Babylon 官方 `_facesMapping` / `createRawCubeTexture` 一致） */
export const CUBE_FACE_ORDER = ['right', 'left', 'up', 'down', 'front', 'back'] as const;

/** 面序里的面名（`+X, -X, +Y, -Y, +Z, -Z`） */
export type CubeFaceName = (typeof CUBE_FACE_ORDER)[number];

/** 立方体条带里的面数：恒为 6（`height` 必须能被它整除） */
export const CUBE_FACE_COUNT = CUBE_FACE_ORDER.length;

/** 一帧 = 6 个面，顺序同 `CUBE_FACE_ORDER` */
export interface HdrCubeStripFrame {
  /** 6 个面，顺序同 `CUBE_FACE_ORDER`；每个面是 faceSize×faceSize 的 RGBA 浮点（alpha 恒 1） */
  faces: Float32Array[];
}

/** 整张条带：`frameCount` 帧，每帧 6 个面 */
export interface HdrCubeStrip {
  /** 单面边长（像素）= `height / 6` */
  faceSize: number;
  /** 帧数 = `width / faceSize` */
  frameCount: number;
  frames: HdrCubeStripFrame[];
}

/** `decodeHdrCubeStripFrame` 的返回值：单帧 + 原图几何信息 */
export interface HdrCubeStripFrameResult extends HdrCubeStripFrame {
  faceSize: number;
  frameCount: number;
}

/**
 * 校验「立方体条带」几何。
 *
 * @throws 高度不能被 6 整除（很可能是经纬全景图）、宽度不是面边长的整数倍时
 */
function assertStripGeometry(width: number, height: number): void {
  if (height % CUBE_FACE_COUNT !== 0) {
    // 🔴 最典型的误用：把经纬全景图（等距圆柱投影）丢进这条 PCOL 私有通路。
    //    这类图宽高相等，`height / 6` 直接不是整数——报错要指名道姓地提示正确做法，
    //    否则调用方只会看到一句「尺寸错误」，然后去乱改解码器。
    throw new Error(
      `HDR 不是立方体条带：尺寸 ${width}×${height}，` +
        `但高度必须能被 ${CUBE_FACE_COUNT} 整除（6 个面竖直堆叠），而 ${height} ÷ ${CUBE_FACE_COUNT} = ` +
        `${height / CUBE_FACE_COUNT} 不是整数。\n` +
        `🔴 宽高相等的 HDR 几乎肯定是**经纬全景图**，例如 frame-ref = ` +
        `assets/hdr/49d071e163c3ec19a212dd057dad38a1.hdr（256×256）。\n` +
        `   它不该走本函数（这条通路只认 PCOL 的立方体条带图），请改用 Babylon 标准的 ` +
        `HDRCubeTexture——它内部会用 PanoramaToCubeMapTools 把全景图转成立方体。`,
    );
  }

  const faceSize = height / CUBE_FACE_COUNT;
  if (width % faceSize !== 0) {
    throw new Error(
      `HDR 不是立方体条带：尺寸 ${width}×${height}，面边长 ${faceSize}（= 高度 ÷ ${CUBE_FACE_COUNT}），` +
        `但宽度不是面边长的整数倍（${width} ÷ ${faceSize} = ${width / faceSize}）——` +
        `多帧是水平并排的，帧数必须是整数。`,
    );
  }
}

/**
 * 从整图 RGB 浮点数据里切出「第 frameIndex 帧的第 faceIndex 个面」，输出 RGBA。
 *
 * 源行号就是 `faceIndex*faceSize + y`——**没有额外的翻转**：
 * `hdrTools` 已按 RADIANCE 语义输出自上而下的行序（第一条扫描线 = 第 0 行），
 * 与原版 PCOL 的 `y = (g + fsize*p)*width + d*fsize` 一致。
 *
 * ⚠️ 这里**曾经**有一行 `height - 1 - (…)` 的补偿（因为当时 `hdrTools` 多翻了一次）。
 *    两个翻转已**一起**去掉；**不要再单独加回来**，否则 6 个面会整体上下对调。
 */
function sliceFace(
  src: Float32Array,
  width: number,
  height: number,
  faceSize: number,
  frameIndex: number,
  faceIndex: number,
): Float32Array {
  const face = new Float32Array(faceSize * faceSize * 4);
  const srcX0 = frameIndex * faceSize;

  for (let y = 0; y < faceSize; y++) {
    const srcRow = faceIndex * faceSize + y;
    const srcBase = srcRow * width + srcX0;
    const dstBase = y * faceSize;
    for (let x = 0; x < faceSize; x++) {
      const s = (srcBase + x) * 3;
      const d = (dstBase + x) * 4;
      face[d] = src[s];
      face[d + 1] = src[s + 1];
      face[d + 2] = src[s + 2];
      // alpha 恒 1：IBL 着色器只采样 .rgb，见文件头「为什么是 4 分量」
      face[d + 3] = 1;
    }
  }
  return face;
}

/**
 * 把一个 HDR 文件解码成立方体条带（复用 `hdrTools` 的像素级解码，只做容器级切分）。
 *
 * @throws 尺寸不构成合法条带时（高度不能被 6 整除 / 宽度不是面边长的整数倍）
 */
export function decodeHdrCubeStrip(buffer: Uint8Array): HdrCubeStrip {
  // 一次解码整图，再按条带几何切片：比「每帧每面各解一次」少解码 frameCount×6 遍
  const { width, height, data } = RGBE_ReadPixels_RLE(buffer);
  assertStripGeometry(width, height);

  const faceSize = height / CUBE_FACE_COUNT;
  const frameCount = width / faceSize;

  const frames: HdrCubeStripFrame[] = [];
  for (let d = 0; d < frameCount; d++) {
    const faces: Float32Array[] = [];
    for (let p = 0; p < CUBE_FACE_COUNT; p++) {
      faces.push(sliceFace(data, width, height, faceSize, d, p));
    }
    frames.push({ faces });
  }

  return { faceSize, frameCount, frames };
}

/**
 * 取单帧的便捷封装（多数资产只关心第 `dataIndex` 帧）。
 *
 * ⚠️ 内部走的还是 `decodeHdrCubeStrip`（整图只解一次），所以
 *    `decodeHdrCubeStripFrame(buf, 0)` 与 `decodeHdrCubeStrip(buf).frames[0]` 内容完全一致；
 *    解码成本与帧数无关，资产都很小（最大 960×384），不值得为省内存再加一条分支。
 *
 * @throws `dataIndex` 不是整数或越界时
 */
export function decodeHdrCubeStripFrame(
  buffer: Uint8Array,
  dataIndex = 0,
): HdrCubeStripFrameResult {
  const strip = decodeHdrCubeStrip(buffer);
  return {
    faceSize: strip.faceSize,
    frameCount: strip.frameCount,
    faces: selectFrame(strip, dataIndex),
  };
}

/**
 * 按 `dataIndex` 选帧。
 *
 * ⚠️ 原版 `PcolCubeMapDataManager.getData` 对越界是**静默回绕到 0** 的
 *    （docs/12 §3.2、docs/13 §2：`(i>=n.length||i<0)&&(i=0)`）。那种「错帧不报错」的行为会让人
 *    拿到一张看起来正常的贴图却怎么都对不上，所以这里改成抛错并报出合法范围。
 */
function selectFrame(strip: HdrCubeStrip, dataIndex: number): Float32Array[] {
  if (!Number.isInteger(dataIndex)) {
    throw new Error(
      `dataIndex 必须是整数，收到 ${dataIndex}。合法范围：[0, ${strip.frameCount - 1}]。`,
    );
  }
  if (dataIndex < 0 || dataIndex >= strip.frameCount) {
    throw new Error(
      `dataIndex 越界：${dataIndex} 不在合法范围 [0, ${strip.frameCount - 1}] 内` +
        `（该 HDR 共有 ${strip.frameCount} 帧）。`,
    );
  }
  return strip.frames[dataIndex].faces;
}
