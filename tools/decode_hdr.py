"""按「作者魔改版 BabylonJS HDRTools」规则解码 PCOL 的 .hdr，输出统计并导出可视化 PNG。

解码规则（反自 chunk0.js 的 HDRTools.RGBE_ReadHeader / RGBE_ReadPixels_RLE）：
1. 扫描线头为紧凑 4 字节： 0x02, 0x02, 宽(高字节), 宽(低字节)
   —— 不是标准 RGBE 的 int32 line_length + int32 scanline_no
2. RLE 是「按通道独立」的：R / G / B / E 四个字节流各自做游程编码
   - 标志 > 128 ：下一个字节重复 (标志-128) 次
   - 标志 <=128 ：标志即计数 s，下一个字节为首值，再跟 s-1 个普通字节
3. 指数还原：scale = 2^(E-136)
"""
import math
import re
import sys

SIZE_RE = re.compile(rb"-\s*Y\s+(\d+)\s+\+\s*X\s+(\d+)")


def read_header(data):
    """逐行扫描头部，返回 (height, width, 数据起始偏移)。"""
    pos, height, width = 0, 0, 0
    while True:
        nxt = data.index(b"\n", pos) + 1
        line = data[pos:nxt - 1].rstrip(b"\r\n")
        pos = nxt
        if not line or line.startswith(b"FORMAT=32-bit_rle_rgbe"):
            continue
        m = SIZE_RE.fullmatch(line)
        if m:
            height, width = int(m.group(1)), int(m.group(2))
            break
    return height, width, pos


def read_scanline(buf, pos, width):
    """读一行：4 字节头 + 4 个通道各自的游程流，返回 (4*width 字节, 新偏移)。"""
    b0, b1, hi, lo = buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]
    assert b0 == 2 and b1 == 2 and not (hi & 128), f"行头异常: {b0:02x} {b1:02x} {hi:02x} {lo:02x}"
    assert (hi << 8) | lo == width, f"行宽不符: {(hi << 8) | lo} != {width}"
    pos += 4
    out = bytearray(width * 4)
    c = 0
    for _ch in range(4):
        u = c + width
        while c < u:
            flag, val = buf[pos], buf[pos + 1]
            pos += 2
            if flag > 128:
                run = flag - 128
                assert 0 < run <= u - c, "游程长度越界"
                out[c:c + run] = bytes([val]) * run
                c += run
            else:
                cnt = flag
                assert 0 < cnt <= u - c, "非游程计数越界"
                out[c] = val
                c += 1
                if cnt > 1:
                    out[c:c + cnt - 1] = buf[pos:pos + cnt - 1]
                    pos += cnt - 1
                    c += cnt - 1
    return bytes(out), pos


def decode(path):
    """返回 (width, height, [(r,g,b), ...])，行序为从上到下。"""
    data = open(path, "rb").read()
    h, w, pos = read_header(data)
    px = [(0.0, 0.0, 0.0)] * (w * h)
    for row in range(h):
        raw, pos = read_scanline(data, pos, w)
        base = (h - 1 - row) * w
        for x in range(w):
            r, g, b, e = raw[x], raw[x + w], raw[x + 2 * w], raw[x + 3 * w]
            if e == 0:
                continue
            sc = math.ldexp(1.0, e - 136)
            px[base + x] = (r * sc, g * sc, b * sc)
    assert pos == len(data), f"未消费完文件: pos={pos}, len={len(data)}"
    return w, h, px


def report(path):
    w, h, px = decode(path)
    n = len(px)
    lum = [max(p) for p in px]
    sl = sorted(lum)
    mean_r = sum(p[0] for p in px) / n
    mean_g = sum(p[1] for p in px) / n
    mean_b = sum(p[2] for p in px) / n
    print(f"\n=== {path}  ({w}x{h}, 宽/高={w / h:.3f}) ===")
    print(f"  平均亮度={sum(lum) / n:.4f}  中位数={sl[n // 2]:.4f}  "
          f"p99={sl[int(n * 0.99)]:.2f}  峰值={max(lum):.1f}")
    print(f"  全图平均 rgb=({mean_r:.4f}, {mean_g:.4f}, {mean_b:.4f})")
    for nm, sub in (("上1/4", px[:h // 4 * w]),
                    ("中间1/2", px[h // 4 * w:3 * h // 4 * w]),
                    ("下1/4", px[3 * h // 4 * w:])):
        m = len(sub)
        print(f"  {nm:6s} 平均rgb=({sum(p[0] for p in sub) / m:9.4f}, "
              f"{sum(p[1] for p in sub) / m:9.4f}, {sum(p[2] for p in sub) / m:9.4f})  "
              f"平均亮度={sum(max(p) for p in sub) / m:9.4f}")
    bands = {"极亮>100": 0, "很亮>10": 0, "亮>1": 0, "暗>0.001": 0, "黑": 0}
    for p in px:
        v = max(p)
        if v > 100:
            bands["极亮>100"] += 1
        elif v > 10:
            bands["很亮>10"] += 1
        elif v > 1:
            bands["亮>1"] += 1
        elif v > 0.001:
            bands["暗>0.001"] += 1
        else:
            bands["黑"] += 1
    print("  亮度分档: " + ", ".join(f"{k}={v * 100 // n}%" for k, v in bands.items()))
    step = max(1, w // 24)
    prof = [max(px[i]) for i in range(0, w, step)]
    print("  水平亮度轮廓: " + " ".join(f"{v:8.3f}" for v in prof))
    return w, h, px


def save_png(path, w, h, px, out):
    """Reinhard 色调映射后导出 PNG，便于肉眼辨认内容。"""
    from PIL import Image

    img = Image.new("RGB", (w, h))
    put = img.putpixel
    for y in range(h):
        row = y * w
        for x in range(w):
            r, g, b = px[row + x]
            put((x, y), (int(255 * r / (1 + r)), int(255 * g / (1 + g)), int(255 * b / (1 + b))))
    img.save(out)
    print(f"  -> 已导出 {out}")


if __name__ == "__main__":
    for i, path in enumerate(sys.argv[1:], 1):
        w, h, px = report(path)
        save_png(path, w, h, px, f"_hdr{i}.png")
