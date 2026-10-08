/**
 * 非标准 RGBE HDR 解码工具。
 *
 * 来源：docs/03 §1、docs/05 §1.4，以及 `tools/decode_hdr.py`（已实测通过的 Python 实现）
 *
 * ⚠️ 这是**纯函数模块**——不依赖 BabylonJS，可原样搬运。
 *    没有它，Pillow / imageio / ffmpeg 全部打不开那 4 张 `.hdr`（docs/09 §1.1 的已知坑）。
 *
 * ## 格式规则
 *
 * **文件头是标准的**（这是 docs/03 早期表述容易误导之处）：
 * ```
 * #?RADIANCE                ← 魔数行（实测 4 个文件均为此值）
 * #<comment>                ← 多行注释，可忽略
 * FORMAT=32-bit_rle_rgbe    ← 格式标识行
 * -Y <H> +X <W>             ← 尺寸行：H=高，W=宽（注意 -Y 在前！）
 * ```
 *
 * **非标准之处只在扫描线头与 RLE**：
 * - 扫描线头是紧凑 4 字节：`02 02 <宽高字节> <宽低字节>`（宽为 16 位大端）
 *   —— 不是标准 RGBE 的 `int32 line_length + int32 scanline_no`（8 字节）
 * - RLE 是**按通道独立**的：R / G / B / E 四个字节流各自做游程编码
 *
 * **游程规则**（每通道解码出 width 个字节）：
 * ```
 * 读 2 字节: flag, val
 * if flag > 128:  run = flag - 128;  输出 run 个 val
 * else:           count = flag;      输出 val，再跟 count-1 个原始字节
 * ```
 *
 * **指数还原**：`scale = 2^(E - 136)`，即 `Ldexp(1.0, E - 136)`
 */

/** HDR 文件头解析结果 */
export interface HdrHeader {
  width: number;
  height: number;
  /** 数据区起始偏移 */
  pointer: number;
}

/** 尺寸行正则：`-Y <高> +X <宽>` */
const SIZE_RE = /-\s*Y\s+(\d+)\s*\+\s*X\s+(\d+)/;

/**
 * 解析文件头，返回尺寸与数据起始偏移。
 * 对应原版 `HDRTools.RGBE_ReadHeader`。
 */
export function RGBE_ReadHeader(buffer: Uint8Array): HdrHeader {
  let pos = 0;
  const len = buffer.length;
  while (pos < len) {
    const nl = buffer.indexOf(0x0a, pos);
    if (nl < 0) break;
    const line = latin1(buffer, pos, nl).replace(/\r$/, '');
    pos = nl + 1;

    if (line.length === 0 || line.startsWith('FORMAT=')) continue;

    const m = SIZE_RE.exec(line);
    if (m) {
      return {
        height: Number(m[1]),
        width: Number(m[2]),
        pointer: pos,
      };
    }
  }
  throw new Error('HDR 头部解析失败：未找到尺寸行（期望 `-Y <高> +X <宽>`）');
}

/** 读取一条扫描线，返回交错排列的 4×width 字节与新的偏移 */
function readScanline(
  buf: Uint8Array,
  pos: number,
  width: number,
): { out: Uint8Array; next: number } {
  if (buf[pos] !== 2 || buf[pos + 1] !== 2) {
    const b0 = buf[pos]?.toString(16) ?? '??';
    const b1 = buf[pos + 1]?.toString(16) ?? '??';
    throw new Error(`HDR 扫描线头异常: ${b0} ${b1}（期望 02 02）`);
  }
  const lineWidth = ((buf[pos + 2] << 8) | buf[pos + 3]) >>> 0;
  if (lineWidth !== width) {
    throw new Error(`HDR 行宽不符: ${lineWidth} != ${width}`);
  }
  pos += 4;

  const out = new Uint8Array(width * 4);
  let c = 0;
  for (let ch = 0; ch < 4; ch++) {
    const chanEnd = c + width;
    while (c < chanEnd) {
      const flag = buf[pos];
      const val = buf[pos + 1];
      pos += 2;
      if (flag > 128) {
        const run = flag - 128;
        if (run <= 0 || run > chanEnd - c) throw new Error('HDR 游程长度越界');
        out.fill(val, c, c + run);
        c += run;
      } else {
        const count = flag;
        if (count <= 0 || count > chanEnd - c) throw new Error('HDR 非游程计数越界');
        out[c++] = val;
        if (count > 1) {
          out.set(buf.subarray(pos, pos + count - 1), c);
          pos += count - 1;
          c += count - 1;
        }
      }
    }
  }
  return { out, next: pos };
}

/**
 * 解码整张 HDR。
 *
 * ⚠️ 返回的像素是 **float**（线性空间、可大于 1），不是 8 位整型。
 *    这是 HDR 的意义所在——色调映射在渲染时做（docs/05 §1.1 的材质内色调映射）。
 *
 * @returns RGB 浮点数组，长度 = width × height × 3
 */
export function RGBE_ReadPixels_RLE(buffer: Uint8Array): {
  width: number;
  height: number;
  data: Float32Array;
} {
  const { width, height, pointer } = RGBE_ReadHeader(buffer);
  const data = new Float32Array(width * height * 3);
  let pos = pointer;

  for (let row = 0; row < height; row++) {
    const { out, next } = readScanline(buffer, pos, width);
    pos = next;
    /*
     * 🔴 行序：**不翻转**。
     *
     * RADIANCE 的 `-Y H +X W` 表示扫描线从**上**往下存，所以**第一条扫描线就是第 0 行**，
     * 输出行号直接等于扫描线序号。
     *
     * ⚠️ 早期版本这里做了 `height - 1 - row`，会让整图上下颠倒。
     *    对立方体条带图尤其致命：会把 6 个面**整体对调**（up↔down、left↔front、right↔back），
     *    表现为天花板的灯被打到桌面方向、球体反射上下颠倒。
     *    证据见 `hdrCube.ts` 文件头的「行序」一节与 `docs/12` §6 的面均值实测。
     */
    const baseRow = row;
    for (let x = 0; x < width; x++) {
      const r = out[x];
      const g = out[x + width];
      const b = out[x + 2 * width];
      const e = out[x + 3 * width];
      const o = (baseRow * width + x) * 3;
      if (e === 0) continue;
      const scale = Ldexp(1.0, e - 136);
      data[o] = r * scale;
      data[o + 1] = g * scale;
      data[o + 2] = b * scale;
    }
  }

  if (pos !== buffer.length) {
    throw new Error(`HDR 未消费完文件: pos=${pos}, len=${buffer.length}`);
  }
  return { width, height, data };
}

/**
 * `2^(exponent - 136) * mantissa`
 *
 * 对应原版 `HDRTools.Ldexp`。
 */
export function Ldexp(mantissa: number, exponent: number): number {
  return mantissa * Math.pow(2, exponent);
}

/** 从 Uint8Array 取 latin1 子串（避免依赖 TextDecoder 的编码假设） */
function latin1(buf: Uint8Array, start: number, end: number): string {
  let s = '';
  for (let i = start; i < end; i++) s += String.fromCharCode(buf[i]);
  return s;
}
