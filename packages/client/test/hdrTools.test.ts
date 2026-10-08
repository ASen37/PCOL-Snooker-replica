import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Ldexp,
  RGBE_ReadHeader,
  RGBE_ReadPixels_RLE,
} from '../src/engine/hdrTools.js';

/**
 * 非标准 RGBE 解码器对**真实资产**的验证。
 *
 * ## 为什么这个测试很重要
 *
 * `hdrTools.ts` 从 M0 就写好了，但一直是「照着文档写的」——
 * **从没拿真正的 `.hdr` 文件跑过**。而它是整个渲染管线里唯一一个
 * 「纯函数 + 格式非标准」的环节：一旦解错，表现是 IBL 反射整体偏色，
 * 很难定位到解码器。所以必须先把它钉死。
 *
 * 4 张 HDR 的官方分辨率（docs/03 §1、`tools/verify_assets.py` 已实测）：
 *
 * | 逻辑名 | 文件 | 分辨率 | 扫描线头 |
 * |---|---|---|---|
 * | `frame-ref` | `49d071e1….hdr` | 256×256 | `02 02 01 00` |
 * | `com-irrd0` | `819e3489….hdr` | 960×384 | `02 02 03 c0` |
 * | `com-irrd1` | `19cfc57b….hdr` | 480×192 | `02 02 01 e0` |
 * | `ball-ref-g8.rad` | `b5198a9d….hdr` | 256×1536 | `02 02 01 00` |
 */
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const hdrDir = join(repoRoot, 'assets', 'hdr');

/** 逻辑名 → 实际文件名（docs/02 的三方映射） */
const HDR_FILES = {
  'frame-ref': '49d071e163c3ec19a212dd057dad38a1.hdr',
  'com-irrd0': '819e348970711b27f3ad5f5ffeeac62e.hdr',
  'com-irrd1': '19cfc57b94b49b3ebac00319a7b7a0f0.hdr',
  'ball-ref-g8.rad': 'b5198a9d33ee6ddd70a2b62c32cbc866.hdr',
} as const;

/** 文档声明的分辨率——用来交叉验证解码器 */
const EXPECTED_SIZE: Record<string, [number, number]> = {
  'frame-ref': [256, 256],
  'com-irrd0': [960, 384],
  'com-irrd1': [480, 192],
  'ball-ref-g8.rad': [256, 1536],
};

function readHdr(name: keyof typeof HDR_FILES): Uint8Array {
  return new Uint8Array(readFileSync(join(hdrDir, HDR_FILES[name])));
}

describe('HDR 文件头', () => {
  it.each(Object.keys(HDR_FILES))('%s 的文件头是标准 RADIANCE', (name) => {
    const buf = readHdr(name as keyof typeof HDR_FILES);
    const magic = String.fromCharCode(...buf.subarray(0, 10));
    expect(magic).toBe('#?RADIANCE');

    // 头部应当包含 FORMAT=32-bit_rle_rgbe
    const head = String.fromCharCode(...buf.subarray(0, 256));
    expect(head).toContain('32-bit_rle_rgbe');
  });

  it.each(Object.keys(HDR_FILES))('%s 的尺寸与文档一致', (name) => {
    const buf = readHdr(name as keyof typeof HDR_FILES);
    const header = RGBE_ReadHeader(buf);
    const [w, h] = EXPECTED_SIZE[name];
    expect([header.width, header.height]).toEqual([w, h]);
    expect(header.pointer).toBeGreaterThan(0);
    expect(header.pointer).toBeLessThan(buf.length);
  });

  it('尺寸行是 `-Y <高> +X <宽>`，不能把宽高弄反', () => {
    // com-irrd0 是 960×384（宽 > 高），若把 `-Y` 当宽就会得到 384×960
    const header = RGBE_ReadHeader(readHdr('com-irrd0'));
    expect(header.width).toBe(960);
    expect(header.height).toBe(384);
  });
});

describe('HDR 像素解码（整文件）', () => {
  it.each(Object.keys(HDR_FILES))('%s 能完整解码且恰好消费完文件', (name) => {
    const key = name as keyof typeof HDR_FILES;
    const buf = readHdr(key);
    // ⚠️ 解码器内部会检查「是否恰好消费完」——长度不符会抛错，
    //    所以这一条同时验证了扫描线头与 RLE 规则的正确性
    const img = RGBE_ReadPixels_RLE(buf);
    const [w, h] = EXPECTED_SIZE[key];

    expect(img.width).toBe(w);
    expect(img.height).toBe(h);
    expect(img.data.length).toBe(w * h * 3);
  });

  it('解出的像素是有限数、非负（HDR 可以有 >1 的亮度）', () => {
    const img = RGBE_ReadPixels_RLE(readHdr('frame-ref'));
    let maxV = 0;
    let sum = 0;
    let nonZero = 0;
    for (let i = 0; i < img.data.length; i++) {
      const v = img.data[i];
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      if (v > 0) nonZero++;
      if (v > maxV) maxV = v;
      sum += v;
    }
    // 不能是「全 0 的空图」（那说明指数位读错了）
    expect(nonZero).toBeGreaterThan(img.data.length * 0.5);
    // HDR 的意义就是亮度可以超过 1
    expect(maxV).toBeGreaterThan(1);
    expect(sum).toBeGreaterThan(0);
  });

  it('环境贴图不是噪点：相邻像素的差异应当有限', () => {
    // 若行序或通道顺序搞错，图会像噪点一样高频跳变
    const img = RGBE_ReadPixels_RLE(readHdr('com-irrd1'));
    let bigJumps = 0;
    let comparisons = 0;
    for (let y = 0; y < img.height; y += 7) {
      for (let x = 1; x < img.width; x += 7) {
        const o = (y * img.width + x) * 3;
        const p = (y * img.width + x - 1) * 3;
        const d =
          Math.abs(img.data[o] - img.data[p]) +
          Math.abs(img.data[o + 1] - img.data[p + 1]) +
          Math.abs(img.data[o + 2] - img.data[p + 2]);
        if (d > 4) bigJumps++;
        comparisons++;
      }
    }
    expect(comparisons).toBeGreaterThan(100);
    // 允许少量高对比边缘（光照亮斑），但绝大多数相邻像素应当接近
    expect(bigJumps / comparisons).toBeLessThan(0.15);
  });
});

describe('Ldexp（指数还原）', () => {
  it('Ldexp(m, e) = m × 2^e', () => {
    expect(Ldexp(1, 0)).toBe(1);
    expect(Ldexp(1, 1)).toBe(2);
    expect(Ldexp(1, -1)).toBe(0.5);
    expect(Ldexp(3, 4)).toBe(48);
  });

  it('解码器用的组合是 Ldexp(1, E − 136)：E = 136 时 scale 恰为 1', () => {
    // 这就是 RGBE 的指数偏置：E=136 表示「1 倍」
    expect(Ldexp(1, 136 - 136)).toBe(1);
    expect(Ldexp(1, 137 - 136)).toBe(2);
    expect(Ldexp(1, 135 - 136)).toBe(0.5);
  });

  it('E = 0 时 scale 小到可以视作 0（RGBE 的「黑」约定）', () => {
    // 解码器里对 e === 0 直接 continue 跳过，正是这个原因
    expect(Ldexp(1, 0 - 136)).toBeLessThan(1e-40);
    expect(Ldexp(255, 0 - 136)).toBeLessThan(1e-38);
  });
});

describe('解码器的防御性', () => {
  it('扫描线头不是 02 02 时给出可读报错', () => {
    const buf = readHdr('frame-ref');
    const { pointer } = RGBE_ReadHeader(buf);
    const broken = buf.slice();
    broken[pointer] = 0x03; // 破坏扫描线头
    expect(() => RGBE_ReadPixels_RLE(broken)).toThrow(/扫描线头异常/);
  });

  it('文件被截断时给出可读报错（而不是静默产出半张图）', () => {
    const buf = readHdr('frame-ref');
    const truncated = buf.slice(0, Math.floor(buf.length * 0.6));
    expect(() => RGBE_ReadPixels_RLE(truncated)).toThrow();
  });
});
