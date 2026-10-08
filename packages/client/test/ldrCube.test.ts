import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CUBE_FACE_ORDER } from '../src/engine/hdrCube.js';
import {
  LDR_GAMMA,
  decodeLdrCubeStrip,
  decodeLdrCubeStripFrame,
  type LdrCubeStrip,
} from '../src/engine/ldrCube.js';

/**
 * LDR 立方体条带切分的回归护栏。
 *
 * ## 为什么必须钉数值
 *
 * `ldrCube.ts` 只做容器级切分（像素解码由浏览器负责），所以**切错块、面上下颠倒、
 * 少做一次 sRGB→线性**都不会让任何东西报错——它只会安静地给出一张「看起来挺正常」的
 * 立方体贴图，然后把 6 条横向明暗带画到球上（这正是本次修复的那个 bug）。
 * 这里用合成数据 + 真实资产两条线把几何与数值都钉死。
 *
 * ⚠️ Node 里**没有** `createImageBitmap` / canvas，所以真实资产不能走浏览器的解码路径。
 *    本文件自带一个**最小 PNG 解码器**（`node:zlib` 的 `inflateSync` + 5 种行过滤器），
 *    只支持这张资产用到的格式（8 位真彩 RGB、非隔行），并且**先把 IHDR 断言一遍**：
 *    资产一旦被替换，失败信息会直接指出「格式不认识」，而不是给出一个看不懂的像素差异。
 */

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const BALL_AO_PNG = join(repoRoot, 'assets', 'texture', 'bccbcdf0859ab8fd3ba7f7adac09c284.png');

/** 与 `ldrCube.ts` 同一条公式（测试里独立写一遍，免得「用被测代码验被测代码」） */
function linear(byte: number): number {
  return Math.pow(byte / 255, LDR_GAMMA);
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

/** 造一张 RGBA 合成图：`pixel(x, y)` 返回该点的 RGB 字节 */
function buildStrip(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number],
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return data;
}

/** 6 个面各填一种「可辨认的纯色」（第 i 块 = `(10*i, 20*i, 30*i)`），用于验证面序 */
const FACE_COLORS: [number, number, number][] = [
  [10, 20, 30],
  [40, 50, 60],
  [70, 80, 90],
  [100, 110, 120],
  [130, 140, 150],
  [160, 170, 180],
];

function buildFaceColoredStrip(faceSize: number): Uint8Array {
  return buildStrip(faceSize, faceSize * 6, (_x, y) => {
    const face = Math.floor(y / faceSize);
    return FACE_COLORS[face];
  });
}

/** 块内**上下渐变**（第 0 行全 0、最后一行全 250），用于验证「不翻转」 */
function buildVerticalGradientStrip(faceSize: number): Uint8Array {
  return buildStrip(faceSize, faceSize * 6, (_x, y) => {
    const rowInFace = y % faceSize;
    const v = Math.round((rowInFace * 250) / (faceSize - 1));
    return [v, v, v];
  });
}

/** 单面 RGB 均值（线性空间） */
function meanLinear(face: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < face.length; i += 4) {
    sum += (face[i] + face[i + 1] + face[i + 2]) / 3;
  }
  return sum / (face.length / 4);
}

/**
 * 最小 PNG 解码器：8 位真彩（colortype 2）、非隔行、5 种行过滤器。
 *
 * 只因为「真实资产的几何/行序必须有数值证据」而存在。若不认识的格式出现，
 * 直接抛错并说明——比让断言给出误导性的像素差异好。
 */
function decodePngRgba(file: string): { width: number; height: number; data: Uint8Array } {
  const png = readFileSync(file);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) {
    if (png[i] !== signature[i]) throw new Error(`不是 PNG 文件：${file}`);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];

  let pos = 8;
  while (pos + 8 <= png.length) {
    const length = png.readUInt32BE(pos);
    const type = png.toString('ascii', pos + 4, pos + 8);
    const body = png.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + length;
  }

  if (bitDepth !== 8 || colorType !== 2 || interlace !== 0) {
    throw new Error(
      `本测试的最小 PNG 解码器只支持「8 位真彩 RGB、非隔行」，` +
        `但 ${file} 是 bitDepth=${bitDepth}、colorType=${colorType}、interlace=${interlace}。\n` +
        `资产被换过了——请同步更新这个解码器（或改成别的校验方式）。`,
    );
  }

  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 3;
  const stride = width * bpp;
  if (raw.length !== height * (stride + 1)) {
    throw new Error(`PNG 解压后长度异常：${raw.length} ≠ ${height}×(${stride}+1)`);
  }

  const data = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  let cursor = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[cursor++];
    const line = raw.subarray(cursor, cursor + stride);
    cursor += stride;

    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0;
      const b = previous[x];
      const c = x >= bpp ? previous[x - bpp] : 0;
      switch (filter) {
        case 0:
          break;
        case 1:
          line[x] = (line[x] + a) & 0xff;
          break;
        case 2:
          line[x] = (line[x] + b) & 0xff;
          break;
        case 3:
          line[x] = (line[x] + ((a + b) >> 1)) & 0xff;
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          line[x] = (line[x] + pred) & 0xff;
          break;
        }
        default:
          throw new Error(`不认识的 PNG 行过滤器类型 ${filter}（第 ${y} 行）`);
      }
    }

    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      data[dst] = line[x * 3];
      data[dst + 1] = line[x * 3 + 1];
      data[dst + 2] = line[x * 3 + 2];
      // PNG 无 alpha 通道：浏览器的 getImageData 会给 255，这里保持一致
      data[dst + 3] = 255;
    }

    previous = Uint8Array.from(line);
  }

  return { width, height, data };
}

/** 真实资产解一次就够（解码要 inflate 32 KB，别在十几个断言里重复跑） */
let cachedPng: { width: number; height: number; data: Uint8Array } | null = null;

function ballAoPng(): { width: number; height: number; data: Uint8Array } {
  if (!cachedPng) cachedPng = decodePngRgba(BALL_AO_PNG);
  return cachedPng;
}

let cachedStrip: LdrCubeStrip | null = null;

function ballAoStrip(): LdrCubeStrip {
  if (!cachedStrip) {
    const png = ballAoPng();
    cachedStrip = decodeLdrCubeStrip(png.data, png.width, png.height);
  }
  return cachedStrip;
}

describe('几何推导', () => {
  it('128×768 → faceSize = 128、frameCount = 1（ball-ao-new 的真实尺寸）', () => {
    const strip = decodeLdrCubeStrip(buildFaceColoredStrip(128), 128, 768);

    expect(strip.faceSize).toBe(128);
    expect(strip.frameCount).toBe(1);
    expect(strip.frames.length).toBe(1);
    expect(strip.frames[0].faces.length).toBe(CUBE_FACE_ORDER.length);
  });

  it('多帧：宽度 = faceSize×3 → frameCount = 3，且帧之间内容不同', () => {
    const faceSize = 4;
    // 每帧内 6 个面都是纯色，帧号体现在数值上
    const data = buildStrip(faceSize * 3, faceSize * 6, (x) => {
      const frame = Math.floor(x / faceSize);
      return [frame * 10, 0, 0];
    });

    const strip = decodeLdrCubeStrip(data, faceSize * 3, faceSize * 6);
    expect(strip.faceSize).toBe(faceSize);
    expect(strip.frameCount).toBe(3);
    expect(strip.frames.length).toBe(3);
    expect(strip.frames[2].faces[0][0]).not.toBe(strip.frames[0].faces[0][0]);
  });

  it('每个面都是 faceSize²×4 的 RGBA，alpha 恒为 1', () => {
    const strip = decodeLdrCubeStrip(buildFaceColoredStrip(8), 8, 48);

    for (const frame of strip.frames) {
      for (const face of frame.faces) {
        expect(face).toBeInstanceOf(Float32Array);
        expect(face.length).toBe(8 * 8 * 4);
        for (let i = 3; i < face.length; i += 4) expect(face[i]).toBe(1);
      }
    }
  });
});

describe('面序：第 i 个面就是第 i 块（right, left, up, down, front, back）', () => {
  it('6 个面各填一种颜色时，逐面数值恰好等于对应块的颜色', () => {
    const faceSize = 4;
    const strip = decodeLdrCubeStrip(buildFaceColoredStrip(faceSize), faceSize, faceSize * 6);

    FACE_COLORS.forEach((color, p) => {
      const face = strip.frames[0].faces[p];
      // 每面 4 个像素都要等于该块的线性值
      for (let i = 0; i < face.length; i += 4) {
        expect(face[i]).toBeCloseTo(linear(color[0]), 6);
        expect(face[i + 1]).toBeCloseTo(linear(color[1]), 6);
        expect(face[i + 2]).toBeCloseTo(linear(color[2]), 6);
      }
    });
  });

  it('面序常量与 Babylon 官方 _facesMapping 一致（+X, -X, +Y, -Y, +Z, -Z）', () => {
    expect([...CUBE_FACE_ORDER]).toEqual(['right', 'left', 'up', 'down', 'front', 'back']);
  });
});

describe('行序：不翻转（第一条扫描线 = 面内第 0 行）', () => {
  it('块内上下渐变切出来后方向不变', () => {
    const faceSize = 4;
    const strip = decodeLdrCubeStrip(buildVerticalGradientStrip(faceSize), faceSize, faceSize * 6);

    for (let p = 0; p < CUBE_FACE_ORDER.length; p++) {
      const face = strip.frames[0].faces[p];
      const rowValue = (row: number): number => face[row * faceSize * 4];
      const colValue = (row: number, col: number): number => face[(row * faceSize + col) * 4];

      // 上小下大 = 与源图同向
      expect(rowValue(0)).toBeLessThan(rowValue(faceSize - 1));
      // 逐行回对：第 y 行等于源图该块第 y 行的值（v = y*250/(faceSize-1)）
      for (let y = 0; y < faceSize; y++) {
        const expected = linear(Math.round((y * 250) / (faceSize - 1)));
        expect(colValue(y, 0)).toBeCloseTo(expected, 6);
        expect(colValue(y, faceSize - 1)).toBeCloseTo(expected, 6);
      }
    }
  });

  it('反向确认：若多做一次翻转，第 0 行会变成最后一行（当前实现不会）', () => {
    const faceSize = 4;
    const strip = decodeLdrCubeStrip(buildVerticalGradientStrip(faceSize), faceSize, faceSize * 6);
    const face = strip.frames[0].faces[0];

    expect(face[0]).toBeCloseTo(linear(0), 6);
    expect(face[0]).not.toBeCloseTo(linear(250), 6);
  });
});

describe('sRGB → 线性（原版 __parseAndSaveCubeMapDatas 的 pow(v/255, 2.2)）', () => {
  it('指数常量恒为 2.2', () => {
    expect(LDR_GAMMA).toBe(2.2);
  });

  it('字节 0 / 128 / 255 分别映射到 0 / (128/255)^2.2 / 1', () => {
    const faceSize = 2;
    // 第 0 块：左列 0，右列 255；第 1 块：整块 128
    const data = buildStrip(faceSize, faceSize * 6, (x, y) => {
      const face = Math.floor(y / faceSize);
      if (face === 1) return [128, 128, 128];
      const v = x === 0 ? 0 : 255;
      return [v, v, v];
    });

    const strip = decodeLdrCubeStrip(data, faceSize, faceSize * 6);
    const f0 = strip.frames[0].faces[0];
    const f1 = strip.frames[0].faces[1];

    expect(f0[0]).toBe(0);
    expect(f0[1 * 4]).toBeCloseTo(1, 6);
    expect(f1[0]).toBeCloseTo(Math.pow(128 / 255, 2.2), 6);
    // 线性化后一定比「原样字节」暗（若忘了这一步，这条会立刻红）
    expect(f1[0]).toBeLessThan(128 / 255);
  });
});

describe('尺寸与参数校验（必须抛可读的中文错误）', () => {
  it('256×256（经纬全景图）→ 指出不是条带、并提示该用什么', () => {
    const data = new Uint8Array(256 * 256 * 4);
    const message = errorMessageOf(() => decodeLdrCubeStrip(data, 256, 256));

    expect(message).toContain('不是立方体条带');
    expect(message).toContain('256×256');
    expect(message).toContain('不是整数');
    expect(message).toContain('经纬全景图');
  });

  it('高度不是 6 的倍数（10×7）→ 可读错误', () => {
    const data = new Uint8Array(10 * 7 * 4);
    const message = errorMessageOf(() => decodeLdrCubeStrip(data, 10, 7));

    expect(message).toContain('不是立方体条带');
    expect(message).toContain('10×7');
    expect(message).toContain('6');
  });

  it('宽度不是面边长的整数倍（9×12：面边长 2、帧数 4.5）→ 可读错误', () => {
    const data = new Uint8Array(9 * 12 * 4);
    const message = errorMessageOf(() => decodeLdrCubeStrip(data, 9, 12));

    expect(message).toContain('不是立方体条带');
    expect(message).toContain('9×12');
    expect(message).toContain('整数倍');
  });

  it('宽高为 0 / 负数 → 可读错误（并提示 createImageBitmap 可能没解出图）', () => {
    const zero = errorMessageOf(() => decodeLdrCubeStrip(new Uint8Array(0), 0, 0));
    expect(zero).toContain('尺寸非法');

    const negative = errorMessageOf(() => decodeLdrCubeStrip(new Uint8Array(0), -8, -12));
    expect(negative).toContain('尺寸非法');
    expect(negative).toContain('createImageBitmap');
  });

  it('像素缓冲长度与尺寸不符 → 可读错误', () => {
    const message = errorMessageOf(() => decodeLdrCubeStrip(new Uint8Array(4 * 24 * 4 - 4), 4, 24));

    expect(message).toContain('像素数据长度与尺寸不符');
    expect(message).toContain(String(4 * 24 * 4));
  });
});

describe('decodeLdrCubeStripFrame（单帧便捷封装）', () => {
  it('默认参数与显式 0 都等于 decodeLdrCubeStrip().frames[0]', () => {
    const data = buildFaceColoredStrip(4);
    const byDefault = decodeLdrCubeStripFrame(data, 4, 24);
    const explicit = decodeLdrCubeStripFrame(data, 4, 24, 0);
    const full = decodeLdrCubeStrip(data, 4, 24);

    expect(byDefault.faceSize).toBe(4);
    expect(byDefault.frameCount).toBe(1);
    for (let p = 0; p < 6; p++) {
      expect(Array.from(explicit.faces[p])).toEqual(Array.from(full.frames[0].faces[p]));
      expect(Array.from(byDefault.faces[p])).toEqual(Array.from(explicit.faces[p]));
    }
  });

  it('dataIndex 越界 / 非整数 → 抛可读错误并报出合法范围', () => {
    const data = buildFaceColoredStrip(4);

    const tooBig = errorMessageOf(() => decodeLdrCubeStripFrame(data, 4, 24, 1));
    expect(tooBig).toContain('dataIndex 越界');
    expect(tooBig).toContain('[0, 0]');

    const negative = errorMessageOf(() => decodeLdrCubeStripFrame(data, 4, 24, -1));
    expect(negative).toContain('dataIndex 越界');
    expect(negative).toContain('[0, 0]');

    const fractional = errorMessageOf(() => decodeLdrCubeStripFrame(data, 4, 24, 0.5));
    expect(fractional).toContain('dataIndex 必须是整数');
    expect(fractional).toContain('[0, 0]');
  });
});

describe('真实资产 ball-ao-new（128×768 立方体条带 PNG）', () => {
  it('尺寸与几何：128×768 → faceSize 128、frameCount 1', () => {
    const png = ballAoPng();
    expect(png.width).toBe(128);
    expect(png.height).toBe(768);

    const strip = ballAoStrip();
    expect(strip.faceSize).toBe(128);
    expect(strip.frameCount).toBe(1);
    expect(strip.frames.length).toBe(1);

    for (const face of strip.frames[0].faces) {
      expect(face.length).toBe(128 * 128 * 4);
    }
  });

  it('切出来的每个点都等于 PNG 对应像素的线性值（证明没有错位/翻转）', () => {
    const png = ballAoPng();
    const strip = ballAoStrip();
    const fs = strip.faceSize;

    const samples: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [fs - 1, fs - 1],
      [64, 64],
      [17, 96],
    ];

    for (let p = 0; p < CUBE_FACE_ORDER.length; p++) {
      for (const [x, y] of samples) {
        // 源行号 = p×faceSize + y（自上而下，无翻转），列 = x（只有 1 帧）
        const src = ((p * fs + y) * png.width + x) * 4;
        const dst = (y * fs + x) * 4;
        for (let c = 0; c < 3; c++) {
          expect(strip.frames[0].faces[p][dst + c]).toBeCloseTo(linear(png.data[src + c]), 5);
        }
        expect(strip.frames[0].faces[p][dst + 3]).toBe(1);
      }
    }
  });

  it('完全没有翻转：面内第 0 行取自 PNG 该块的第 0 行，而不是最后一行', () => {
    const png = ballAoPng();
    const strip = ballAoStrip();
    const fs = strip.faceSize;

    // 实测：面 0 的第 0 行是 sRGB 226（线性 0.767），最后一行是 sRGB 120（线性 0.190）
    const topRow = (0 * fs + 0) * png.width * 4;
    const bottomRow = (0 * fs + (fs - 1)) * png.width * 4;
    expect(png.data[topRow]).toBe(226);
    expect(png.data[bottomRow]).toBe(120);

    expect(strip.frames[0].faces[0][0]).toBeCloseTo(linear(226), 5);
    expect(strip.frames[0].faces[0][0]).not.toBeCloseTo(linear(120), 5);
  });

  it('语义正确：第 3 块（up，朝天花板）最亮、第 4 块（down，朝台面）最暗', () => {
    const faces = ballAoStrip().frames[0].faces;
    const means = faces.map(meanLinear);

    // AO 的物理含义：朝上敞亮、朝下被台面遮挡
    expect(means.indexOf(Math.max(...means))).toBe(2);
    expect(means.indexOf(Math.min(...means))).toBe(3);
    // 面之间互不相同（若相同就说明切片错位到同一块了）
    expect(new Set(means.map((v) => v.toFixed(5))).size).toBe(6);
  });

  it('6 个面的线性均值落回实测值附近（便于日后对照）', () => {
    const faces = ballAoStrip().frames[0].faces;
    const means = faces.map(meanLinear);

    expect(means[0]).toBeCloseTo(0.4837, 3); // right
    expect(means[1]).toBeCloseTo(0.4938, 3); // left
    expect(means[2]).toBeCloseTo(0.889, 3); // up（天花板方向，最亮）
    expect(means[3]).toBeCloseTo(0.092, 3); // down（台面方向，最暗）
    expect(means[4]).toBeCloseTo(0.4847, 3); // front
    expect(means[5]).toBeCloseTo(0.4944, 3); // back
  });
});
