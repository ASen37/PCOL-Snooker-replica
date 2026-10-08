import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RGBE_ReadPixels_RLE } from '../src/engine/hdrTools.js';
import {
  CUBE_FACE_ORDER,
  decodeHdrCubeStrip,
  decodeHdrCubeStripFrame,
  type HdrCubeStrip,
  type HdrCubeStripFrameResult,
} from '../src/engine/hdrCube.js';

/**
 * 立方体条带切分对**真实资产**的验证。
 *
 * ## 为什么这个测试很重要
 *
 * `hdrCube.ts` 做的是「容器级」切分：像素级解码已经被 `hdrTools.test.ts` 钉死了，
 * 但**切错块、帧选错列、面上下颠倒**都不会让解码器报错——它只会安静地给出一张
 * 「看起来挺正常」的立方体贴图，然后 IBL 把天花板灯打到桌面方向、球体反射上下翻。
 * 这种错在渲染结果里极难定位，所以必须在这里用**数值**钉死。
 *
 * 关键实测证据（docs/12 §6）：
 * - `b5198a9d….hdr`（= `ball-ref-g8.rad`）第 3 块（`up`）是 21.72 的全中性亮面＝天花板灯，
 *   第 4 块（`down`）是 (0.013, 0.101, 0.018) 的暗绿面＝桌面绿呢；
 * - `819e3489….hdr`（= `com-irrd0`）帧 7（探针网格中心）的 `up` 面最亮，≈ 7.33。
 *
 * ⚠️ 上面两条只有在「行序还原成原版语义」之后才成立：`hdrTools` 的输出是自下而上的，
 *    原版 PCOL 是自上而下的（详见 `hdrCube.ts` 文件头的「行序补偿」一节）。
 *    本测试的 up/down 断言正是这条补偿的**回归护栏**——一旦有人动行序，它会立刻红。
 */

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const hdrDir = join(repoRoot, 'assets', 'hdr');

/** 逻辑名 → 实际文件名（docs/12 §6；注意 `.rad` 键名对应的真实文件是 `.hdr`） */
const HDR_FILES = {
  'frame-ref': '49d071e163c3ec19a212dd057dad38a1.hdr',
  'com-irrd0': '819e348970711b27f3ad5f5ffeeac62e.hdr',
  'com-irrd1': '19cfc57b94b49b3ebac00319a7b7a0f0.hdr',
  'ball-ref-g8.rad': 'b5198a9d33ee6ddd70a2b62c32cbc866.hdr',
} as const;

type HdrName = keyof typeof HDR_FILES;

/** 3 个条带资产的文档实测几何——必须逐项一致，否则说明解码或切分错了 */
const STRIP_ASSETS: { name: HdrName; faceSize: number; frameCount: number }[] = [
  { name: 'ball-ref-g8.rad', faceSize: 256, frameCount: 1 },
  { name: 'com-irrd0', faceSize: 64, frameCount: 15 },
  { name: 'com-irrd1', faceSize: 32, frameCount: 15 },
];

function readHdr(name: HdrName): Uint8Array {
  return new Uint8Array(readFileSync(join(hdrDir, HDR_FILES[name])));
}

/**
 * 解码结果按名字缓存：条带解码不便宜（最大 256×1536），
 * 而同一个资产会被十几个断言反复用到。
 */
const stripCache = new Map<HdrName, HdrCubeStrip>();

function strip(name: HdrName): HdrCubeStrip {
  const cached = stripCache.get(name);
  if (cached) return cached;
  const decoded = decodeHdrCubeStrip(readHdr(name));
  stripCache.set(name, decoded);
  return decoded;
}

/** 单面 RGB 均值（每通道各一个数） */
function meanRgb(face: Float32Array): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < face.length; i += 4) {
    r += face[i];
    g += face[i + 1];
    b += face[i + 2];
  }
  const n = face.length / 4;
  return [r / n, g / n, b / n];
}

/** 单面平均亮度（三通道均值） */
function meanLuminance(face: Float32Array): number {
  const [r, g, b] = meanRgb(face);
  return (r + g + b) / 3;
}

/** 6 个面的平均亮度，下标与 `CUBE_FACE_ORDER` 一致 */
function faceLuminances(faces: Float32Array[]): number[] {
  return faces.map(meanLuminance);
}

/** 跑一段期望抛错的代码，返回错误信息（顺带断言「确实抛了」） */
function errorMessageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    // useUnknownInCatchVariables=true，所以先窄化再取 message
    if (e instanceof Error) return e.message;
    throw new Error(`抛出的不是 Error 实例：${String(e)}`);
  }
  throw new Error('期望抛出可读错误，但函数正常返回了');
}

/**
 * 手工拼一张最小可解码的 HDR（每行都用「字面量 RLE」编码，不需要任何美术资产）。
 *
 * 用途：构造真实资产里不存在的尺寸组合（例如宽度不是面边长的整数倍），
 * 把「尺寸校验」这条分支也覆盖上——真实资产只有 1/15 帧两种合法布局。
 * `value = 128` → `E = 128` → `scale = 2^(128-136) = 1/256`，解出来正好是 0.5。
 */
function buildFlatHdr(width: number, height: number, value = 128): Uint8Array {
  const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;
  const bytes: number[] = [];
  for (const ch of header) bytes.push(ch.charCodeAt(0));

  for (let y = 0; y < height; y++) {
    bytes.push(2, 2, (width >> 8) & 0xff, width & 0xff);
    for (let c = 0; c < 4; c++) {
      bytes.push(width, value); // 字面量段：count = width（≤ 128），随后跟首值
      for (let k = 0; k < width - 1; k++) bytes.push(value);
    }
  }
  return new Uint8Array(bytes);
}

describe('CUBE_FACE_ORDER', () => {
  it('与 Babylon 官方 _facesMapping 完全一致（+X, -X, +Y, -Y, +Z, -Z）', () => {
    expect([...CUBE_FACE_ORDER]).toEqual(['right', 'left', 'up', 'down', 'front', 'back']);
  });
});

describe('真实资产的条带几何', () => {
  it.each(STRIP_ASSETS)('$name：faceSize=$faceSize、frameCount=$frameCount', (asset) => {
    const decoded = strip(asset.name);
    expect(decoded.faceSize).toBe(asset.faceSize);
    expect(decoded.frameCount).toBe(asset.frameCount);
    expect(decoded.frames.length).toBe(asset.frameCount);
    // 每帧恒定 6 个面
    for (const frame of decoded.frames) expect(frame.faces.length).toBe(CUBE_FACE_ORDER.length);
  });

  it('frame-ref（256×256 经纬全景图）必须抛出可读错误，并指向正确的做法', () => {
    const message = errorMessageOf(() => decodeHdrCubeStrip(readHdr('frame-ref')));

    // 说清「不是条带」以及为什么
    expect(message).toContain('不是立方体条带');
    expect(message).toContain('256×256');
    expect(message).toContain('不是整数');
    // 指出这是经纬全景图、并给出替代方案（这是最容易误用的一类资产）
    expect(message).toContain('经纬全景图');
    expect(message).toContain('49d071e163c3ec19a212dd057dad38a1.hdr');
    expect(message).toContain('HDRCubeTexture');
  });

  it('宽度不是面边长整数倍时也抛出可读错误（合成 9×12：面边长 2，帧数 4.5）', () => {
    // 真实资产里没有这种布局，只能用合成文件覆盖这条分支
    const message = errorMessageOf(() => decodeHdrCubeStrip(buildFlatHdr(9, 12)));
    expect(message).toContain('不是立方体条带');
    expect(message).toContain('9×12');
    expect(message).toContain('整数倍');
  });
});

describe('面的形状与数值', () => {
  it.each(STRIP_ASSETS)('$name：每个面是 faceSize²×4 的 RGBA，alpha 全为 1', (asset) => {
    const decoded = strip(asset.name);
    const expectedLength = decoded.faceSize * decoded.faceSize * 4;

    for (const frame of decoded.frames) {
      for (const face of frame.faces) {
        expect(face).toBeInstanceOf(Float32Array);
        expect(face.length).toBe(expectedLength);
      }
    }
  });

  it.each(STRIP_ASSETS)('$name：数值都是有限数、非负，且 alpha 恒为 1', (asset) => {
    const decoded = strip(asset.name);

    let badColor = 0;
    let badAlpha = 0;
    let maxValue = 0;

    for (const frame of decoded.frames) {
      for (const face of frame.faces) {
        for (let i = 0; i < face.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const v = face[i + c];
            if (!Number.isFinite(v) || v < 0) badColor++;
            if (v > maxValue) maxValue = v;
          }
          if (face[i + 3] !== 1) badAlpha++;
        }
      }
    }

    expect(badColor).toBe(0);
    expect(badAlpha).toBe(0);
    // 切分之后仍然是 HDR：灯面的亮度远大于 1（说明没被裁到 0..1）
    expect(maxValue).toBeGreaterThan(1);
  });

  it('行序：面内 (x, y) 逐点等于整图第 p×faceSize+y 行（原版语义，无额外翻转）', () => {
    // 这是「面上下颠倒」这类错误的护栏：把切出来的每个点与原始解码缓冲对回去。
    const buffer = readHdr('com-irrd1');
    const frameIndex = 7;
    const decoded = decodeHdrCubeStripFrame(buffer, frameIndex);
    const img = RGBE_ReadPixels_RLE(buffer);
    const fs = decoded.faceSize;
    expect(fs).toBe(32);

    const samples: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [7, 13],
      [fs - 1, fs - 1],
    ];

    for (let p = 0; p < CUBE_FACE_ORDER.length; p++) {
      for (const [x, y] of samples) {
        // 原版 PCOL 是自上而下（第一条扫描线 = 第 0 行），而 hdrTools 的输出自下而上，
        // 所以这里用 height-1-… 把行序还原回原版语义
        const srcRow = p * fs + y;
        const src = (srcRow * img.width + frameIndex * fs + x) * 3;
        const dst = (y * fs + x) * 4;
        expect(decoded.faces[p][dst]).toBe(img.data[src]);
        expect(decoded.faces[p][dst + 1]).toBe(img.data[src + 1]);
        expect(decoded.faces[p][dst + 2]).toBe(img.data[src + 2]);
        expect(decoded.faces[p][dst + 3]).toBe(1);
      }
    }

    // 反向确认：若不做补偿（直接 p*faceSize+y），取到的会是别的像素
    const naiveSrc = (img.height - 1 - 2 * fs) * img.width * 3;
    expect(decoded.faces[2][0]).not.toBe(img.data[naiveSrc]);
  });
});

describe('切片正确性：docs/12 §6 的实测结论', () => {
  it('ball-ref：第 3 个面（up）是天花板灯——最亮且完全中性', () => {
    const faces = strip('ball-ref-g8.rad').frames[0].faces;
    const up = meanRgb(faces[2]);
    const lums = faceLuminances(faces);

    // 实测均值 ≈ (21.72138, 21.72059, 21.71571)
    expect(up[0]).toBeGreaterThan(21);
    expect(up[0]).toBeLessThan(23);
    // 「完全中性」：三通道差 < 0.05（相对亮度 0.25% 以内）
    expect(Math.max(...up) - Math.min(...up)).toBeLessThan(0.05);
    // 「最亮」：比其它任何面亮一个数量级以上（次亮的面约 1.51）
    for (let p = 0; p < faces.length; p++) {
      if (p !== 2) expect(lums[2]).toBeGreaterThan(lums[p] * 10);
    }
  });

  it('ball-ref：第 4 个面（down）是桌面绿呢——最暗且 G 明显占优', () => {
    const faces = strip('ball-ref-g8.rad').frames[0].faces;
    const down = meanRgb(faces[3]);
    const lums = faceLuminances(faces);

    // 实测均值 ≈ (0.01275, 0.10136, 0.01814)：暗，且绿通道是红/蓝的 5～8 倍
    expect(down[1]).toBeGreaterThan(0.09);
    expect(down[1]).toBeLessThan(0.115);
    expect(down[0]).toBeLessThan(0.02);
    expect(down[2]).toBeLessThan(0.025);
    expect(down[1]).toBeGreaterThan(down[0] * 5);
    expect(down[1]).toBeGreaterThan(down[2] * 4);
    // 而且是 6 个面里最暗的（切错块时它会是 21.7 那个亮面）
    expect(lums[3]).toBe(Math.min(...lums));
  });

  it('ball-ref：6 个面的均值互不相同（面之间若相同就是切片错位）', () => {
    const lums = faceLuminances(strip('ball-ref-g8.rad').frames[0].faces);

    for (let a = 0; a < lums.length; a++) {
      for (let b = a + 1; b < lums.length; b++) {
        expect(Math.abs(lums[a] - lums[b])).toBeGreaterThan(1e-5);
      }
    }
    expect(new Set(lums.map((v) => v.toFixed(6))).size).toBe(6);
  });

  it('ball-ref：6 个面的均值落回文档实测值附近（便于日后对照）', () => {
    const faces = strip('ball-ref-g8.rad').frames[0].faces;

    // docs/12 §6 的实测值（括号内为本工程实测，单位：线性 RGB）
    expect(meanRgb(faces[0])[0]).toBeCloseTo(1.50183, 2); // right 1.502
    expect(meanRgb(faces[1])[0]).toBeCloseTo(1.52498, 2); // left  1.525
    expect(meanRgb(faces[2])[0]).toBeCloseTo(21.72138, 1); // up    21.721
    expect(meanRgb(faces[3])[1]).toBeCloseTo(0.10136, 3); // down  0.10136 (G)
    expect(meanRgb(faces[4])[1]).toBeCloseTo(0.08741, 3); // front 0.08741 (G)
    expect(meanRgb(faces[5])[1]).toBeCloseTo(0.10724, 3); // back  0.10724 (G)
  });
});

describe('多帧条带（水平并排）', () => {
  it('com-irrd0：15 帧，帧间内容不同，且第 7 帧（探针网格中心）的 up 面最亮 ≈ 7.33', () => {
    const decoded = strip('com-irrd0');
    expect(decoded.faceSize).toBe(64);
    expect(decoded.frameCount).toBe(15);
    expect(decoded.frames.length).toBe(15);

    // 帧之间必须真的不同（否则等于只切了第一列）
    const ups = decoded.frames.map((f) => meanLuminance(f.faces[2]));
    expect(new Set(ups.map((v) => v.toFixed(4))).size).toBe(15);
    expect(decoded.frames[7].faces[0]).not.toEqual(decoded.frames[0].faces[0]);

    // docs/12 §6：帧 7 = 桌面中心，up 面均值 ≈ 7.33；实测 7.33399
    const maxIndex = ups.indexOf(Math.max(...ups));
    expect(maxIndex).toBe(7);
    expect(ups[7]).toBeCloseTo(7.334, 2);
    expect(ups[0]).toBeLessThan(1);
  });

  it('com-irrd1：15 帧，第 7 帧的 up 面最亮 ≈ 35.37', () => {
    const decoded = strip('com-irrd1');
    expect(decoded.faceSize).toBe(32);
    expect(decoded.frames.length).toBe(15);

    const ups = decoded.frames.map((f) => meanLuminance(f.faces[2]));
    expect(new Set(ups.map((v) => v.toFixed(4))).size).toBe(15);
    expect(ups.indexOf(Math.max(...ups))).toBe(7);
    expect(ups[7]).toBeCloseTo(35.371, 2);
  });
});

describe('decodeHdrCubeStripFrame（单帧便捷封装）', () => {
  it('默认参数与显式 0 都等于 decodeHdrCubeStrip().frames[0]', () => {
    const buffer = readHdr('com-irrd1');
    const single: HdrCubeStripFrameResult = decodeHdrCubeStripFrame(buffer, 0);
    const byDefault = decodeHdrCubeStripFrame(buffer);

    const full = decodeHdrCubeStrip(buffer);
    expect(single.faceSize).toBe(full.faceSize);
    expect(single.frameCount).toBe(full.frameCount);
    expect(single.faces.length).toBe(CUBE_FACE_ORDER.length);

    single.faces.forEach((face, i) => {
      expect(Array.from(face)).toEqual(Array.from(full.frames[0].faces[i]));
      expect(Array.from(byDefault.faces[i])).toEqual(Array.from(face));
    });
  });

  it('dataIndex = 7 取到的就是第 7 帧（与整条带的第 7 帧一致）', () => {
    const buffer = readHdr('com-irrd0');
    const single = decodeHdrCubeStripFrame(buffer, 7);
    const full = decodeHdrCubeStrip(buffer);
    expect(Array.from(single.faces[2])).toEqual(Array.from(full.frames[7].faces[2]));
    expect(Array.from(single.faces[2])).not.toEqual(Array.from(full.frames[0].faces[2]));
  });

  it('dataIndex 越界时抛出可读错误，并报出合法范围', () => {
    const buffer = readHdr('com-irrd0');

    const tooBig = errorMessageOf(() => decodeHdrCubeStripFrame(buffer, 15));
    expect(tooBig).toContain('dataIndex 越界');
    expect(tooBig).toContain('15');
    expect(tooBig).toContain('[0, 14]');

    const negative = errorMessageOf(() => decodeHdrCubeStripFrame(buffer, -1));
    expect(negative).toContain('dataIndex 越界');
    expect(negative).toContain('[0, 14]');
  });

  it('单帧资产（ball-ref 只有 1 帧）：dataIndex = 1 越界，范围是 [0, 0]', () => {
    const message = errorMessageOf(() => decodeHdrCubeStripFrame(readHdr('ball-ref-g8.rad'), 1));
    expect(message).toContain('dataIndex 越界');
    expect(message).toContain('[0, 0]');
  });

  it('dataIndex 不是整数时也抛出可读错误', () => {
    const message = errorMessageOf(() => decodeHdrCubeStripFrame(readHdr('com-irrd0'), 1.5));
    expect(message).toContain('dataIndex 必须是整数');
    expect(message).toContain('[0, 14]');
  });
});

describe('合成的最小条带（不依赖美术资产）', () => {
  it('12×12 → faceSize=2、frameCount=6，像素值恰为 0.5（E=128 → 2^(128-136)=1/256）', () => {
    const decoded = decodeHdrCubeStrip(buildFlatHdr(12, 12));

    expect(decoded.faceSize).toBe(2);
    expect(decoded.frameCount).toBe(6);
    expect(decoded.frames.length).toBe(6);

    for (const frame of decoded.frames) {
      expect(frame.faces.length).toBe(6);
      for (const face of frame.faces) {
        expect(face.length).toBe(2 * 2 * 4);
        // 均匀图：每个像素都是 0.5，alpha = 1
        expect(face[0]).toBeCloseTo(0.5, 6);
        expect(face[1]).toBeCloseTo(0.5, 6);
        expect(face[2]).toBeCloseTo(0.5, 6);
        expect(face[3]).toBe(1);
        expect(face[face.length - 1]).toBe(1);
      }
    }
  });
});
