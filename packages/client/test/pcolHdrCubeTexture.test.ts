import { beforeEach, describe, expect, it } from 'vitest';
import { BABYLON } from '../src/engine/babylon.js';
import {
  clearCubeStripCache,
  isHdrCubeUrl,
  loadCubeStrip,
} from '../src/engine/PcolHdrCubeTexture.js';

/**
 * `PcolHdrCubeTexture` 的**加载分派与缓存**护栏。
 *
 * 这里只测「按 URL 后缀分派 + 按 URL 缓存」这两件**不碰 GPU** 的事：
 *
 * - 真正的解码/上传路径（RGBE 解码、canvas 取像素、`createRawCubeTexture`）
 *   在 Node 里没有对应能力，由 `tools/ball_zoom.py` / `tools/smoke_render.py` 的运行时探针验证
 *   （见 `test/setup/babylonStub.ts` 的说明）。
 * - 但「分派错 / 同一 URL 解码 15 次」这两个错误**不会**在运行时显式报错，
 *   只会表现为贴图不对或首帧卡顿，所以必须在这里钉住。
 *
 * `Tools.LoadFile` 是本文件唯一替换的东西（Babylon 桩里的那个是空的）。
 */

type LoadFileFn = (
  url: string,
  onSuccess: (data: string | ArrayBuffer, responseURL?: string) => void,
  onProgress?: unknown,
  database?: unknown,
  useArrayBuffer?: boolean,
  onError?: (request?: unknown, exception?: unknown) => void,
) => void;

interface RecordedCall {
  url: string;
  useArrayBuffer: boolean | undefined;
}

const calls: RecordedCall[] = [];
let defaultData: ArrayBuffer = new ArrayBuffer(0);

/** 让 `loadCubeStrip` 内部的微任务队列跑完 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * 手工拼一张最小可解码的 HDR（每行都用「字面量 RLE」编码）。
 *
 * `value = 128` → `E = 128` → `scale = 2^(128-136) = 1/256`，解出来正好是 0.5；
 * `12×12` → faceSize 2、frameCount 6。写法与 `hdrCube.test.ts` 里那份一致。
 */
function buildFlatHdr(width: number, height: number, value = 128): Uint8Array {
  const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;
  const bytes: number[] = [];
  for (const ch of header) bytes.push(ch.charCodeAt(0));

  for (let y = 0; y < height; y++) {
    bytes.push(2, 2, (width >> 8) & 0xff, width & 0xff);
    for (let c = 0; c < 4; c++) {
      bytes.push(width, value);
      for (let k = 0; k < width - 1; k++) bytes.push(value);
    }
  }
  return new Uint8Array(bytes);
}

/** 把 `Tools.LoadFile` 换成一个「立刻成功」的假实现（默认返回一张 12×12 的 HDR） */
function installFakeLoader(data: ArrayBuffer = defaultData): void {
  const fake: LoadFileFn = (url, onSuccess, _onProgress, _database, useArrayBuffer) => {
    calls.push({ url, useArrayBuffer });
    // 用微任务回调，模拟真实的异步（也让 inFlight 去重逻辑真的被走到）
    queueMicrotask(() => onSuccess(data));
  };
  // 用 Object.assign 而不是类型断言：Babylon 桩里的签名与真实 Babylon 不同，
  // 这里只关心「换掉运行时的那个函数」
  Object.assign(BABYLON.Tools, { LoadFile: fake });
}

beforeEach(() => {
  calls.length = 0;
  defaultData = buildFlatHdr(12, 12).buffer;
  clearCubeStripCache();
  installFakeLoader();
});

describe('isHdrCubeUrl：按 URL 后缀分派（原版 PcolCubeMapDataManager.getData 的判定）', () => {
  it('只把 .hdr 当 HDR，其它后缀一律走 LDR 图片路径', () => {
    // HDR：原版 `/\.hdr$/`
    expect(isHdrCubeUrl('/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr')).toBe(true);
    // ⚠️ 逻辑名带 `.rad` 的资产真实文件名是 `.hdr`（docs/12 §4.3）：判成 HDR 才对
    expect(isHdrCubeUrl('/hdr/b5198a9d33ee6ddd70a2b62c32cbc866.hdr')).toBe(true);
    // 大小写放宽（当前资产全是小写，行为与原版一致）
    expect(isHdrCubeUrl('/x/y.HDR')).toBe(true);

    // LDR：AO 贴图就是这一条（本次修复的对象）
    expect(isHdrCubeUrl('/textures/bccbcdf0859ab8fd3ba7f7adac09c284.png')).toBe(false);
    expect(isHdrCubeUrl('/textures/50bfb6586540c6eca915efab8949b3fc.jpg')).toBe(false);
    // 后缀必须真的是结尾：`.hdr.bak` / 名字里出现 hdr 都不算
    expect(isHdrCubeUrl('/textures/a.hdr.bak')).toBe(false);
    expect(isHdrCubeUrl('/hdr/hdr-test.png')).toBe(false);
  });
});

describe('按 URL 缓存（同一个文件只解码一次）', () => {
  it('同一 URL 连续两次：只读一次文件，且拿到同一个对象', async () => {
    const url = '/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr';

    const first = await loadCubeStrip(url);
    const second = await loadCubeStrip(url);

    expect(calls.length).toBe(1);
    expect(second).toBe(first);
    expect(first.faceSize).toBe(2);
    expect(first.frameCount).toBe(6);
  });

  it('同一 URL 并发两次：合并成一次读取（inFlight 去重）', async () => {
    const url = '/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr';

    const [a, b] = await Promise.all([loadCubeStrip(url), loadCubeStrip(url)]);

    expect(calls.length).toBe(1);
    expect(a).toBe(b);
  });

  it('不同 URL 各自解码，互不串味', async () => {
    const first = await loadCubeStrip('/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr');
    // 换一张不同几何的（18×12 → faceSize 2、frameCount 9）
    installFakeLoader(buildFlatHdr(18, 12).buffer);
    const second = await loadCubeStrip('/hdr/19cfc57b94b49b3ebac00319a7b7a0f0.hdr');

    expect(calls.length).toBe(2);
    expect(first).not.toBe(second);
    expect(second.frameCount).toBe(9);
  });

  it('失败不进缓存：下一次调用会重新读取（惰性重试的前提）', async () => {
    const url = '/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr';
    // 空 buffer 不是合法 HDR → 解码抛错
    installFakeLoader(new ArrayBuffer(8));

    await expect(loadCubeStrip(url)).rejects.toThrow();
    await expect(loadCubeStrip(url)).rejects.toThrow();

    expect(calls.length).toBe(2);
  });

  it('clearCubeStripCache() 之后会重新读取', async () => {
    const url = '/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr';

    const first = await loadCubeStrip(url);
    clearCubeStripCache();
    const second = await loadCubeStrip(url);

    expect(calls.length).toBe(2);
    expect(second).not.toBe(first);
  });
});

describe('两种格式共用同一条加载入口', () => {
  it('HDR 走二进制读取（useArrayBuffer = true，即第 5 个参数位置正确）', async () => {
    await loadCubeStrip('/hdr/819e348970711b27f3ad5f5ffeeac62e.hdr');
    expect(calls[0].useArrayBuffer).toBe(true);
  });

  it('PNG（LDR）也走二进制读取，然后交给图片解码——Node 里没有 createImageBitmap，报可读错误', async () => {
    const url = '/textures/bccbcdf0859ab8fd3ba7f7adac09c284.png';

    const error = await loadCubeStrip(url).then(
      () => {
        throw new Error('Node 里不该解码成功');
      },
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );

    // 关键：它**没有**被丢进 RGBE 解码器（那会报「不是立方体条带 / RGBE」之类的错），
    // 而是走到了 LDR 分支的图片解码那一步
    expect(error).not.toContain('立方体条带');
    expect(error).toMatch(/无法(解码 LDR 图片|把 LDR 资源解码成图片)/);
    expect(error).toContain(url);
    // 而且仍然是「二进制读取」
    expect(calls[0].useArrayBuffer).toBe(true);
  });

  it('LDR 加载失败后同样不进缓存（不会把失败锁死）', async () => {
    const url = '/textures/bccbcdf0859ab8fd3ba7f7adac09c284.png';

    await loadCubeStrip(url).catch(() => undefined);
    await flush();
    await loadCubeStrip(url).catch(() => undefined);

    expect(calls.length).toBe(2);
  });
});
