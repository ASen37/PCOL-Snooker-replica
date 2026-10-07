# -*- coding: utf-8 -*-
"""校验 assets/ 下的图片资源：magic bytes + 实际像素尺寸。

与 docs/02 中「frame-normal-1024」「com-irrd0 960x384」等尺寸声明交叉核对。
"""
import os
import re
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")

PNG_SIG = b"\x89PNG\r\n\x1a\n"
JPG_SIG = b"\xff\xd8\xff"
SIZE_RE = re.compile(rb"-\s*Y\s+(\d+)\s+\+\s*X\s+(\d+)")


def png_size(data):
    if len(data) < 24 or data[:8] != PNG_SIG:
        return None
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def jpg_size(data):
    if len(data) < 4 or data[:3] != JPG_SIG:
        return None
    i = 2
    n = len(data)
    while i < n - 9:
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        seglen = struct.unpack(">H", data[i + 2:i + 4])[0]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + seglen
    return None


def hdr_info(data):
    """非标准 RGBE（见 tools/decode_hdr.py 与 docs/03）。

    文件头是**标准 RADIANCE 文本头**（`#?RADIANCE` / `FORMAT=32-bit_rle_rgbe`），
    分辨率写在 `-Y <h> +X <w>` 行。随后的数据区里，**每条扫描线**以 4 字节
    `02 02 <宽高字节> <宽低字节>` 开头（宽 = 16 位大端），再跟 R/G/B/E 四通道
    各自独立的游程流。

    返回 (width, height, scanline_header_hex)。
    """
    m = SIZE_RE.search(data)
    if not m:
        return None
    h, w = int(m.group(1)), int(m.group(2))
    pos = m.end() + 1  # 跳过该行换行
    sl = data[pos:pos + 4]
    return w, h, sl.hex(" ")


def main():
    rows = []
    for dirpath, _dirs, files in os.walk(ASSETS):
        for name in sorted(files):
            p = os.path.join(dirpath, name)
            rel = os.path.relpath(p, ROOT)
            size = os.path.getsize(p)
            with open(p, "rb") as f:
                head = f.read(64)
                f.seek(0)
                full = f.read() if size < 4 * 1024 * 1024 else head

            ext = os.path.splitext(name)[1].lower()
            kind = "?"
            dims = None
            note = ""
            if ext == ".png":
                kind = "PNG" if head[:8] == PNG_SIG else "NOT-PNG"
                dims = png_size(full)
            elif ext in (".jpg", ".jpeg"):
                kind = "JPEG" if head[:3] == JPG_SIG else "NOT-JPEG"
                dims = jpg_size(full)
            elif ext == ".hdr":
                info = hdr_info(full)
                if info:
                    w, h, sl = info
                    kind = "RGBE"
                    dims = (w, h)
                    note = "扫描线头 " + sl
                else:
                    kind = "NOT-RGBE"
            elif ext == ".babylon":
                kind = "JSON" if head.lstrip()[:1] == b"{" else "?"
            elif ext == ".fx":
                kind = "GLSL" if b"void" in head or b"#ifdef" in head or b"//" in head else "?"
            elif ext == ".json":
                kind = "JSON" if head.lstrip()[:1] in (b"{", b"[") else "?"
            else:
                kind = "bin"

            flag = "" if not kind.startswith("NOT") else "  <== 可疑！"
            dim = ("%dx%d" % dims) if dims else "-"
            rows.append((rel, size, kind, dim, note, flag))

    print("%-62s %10s  %-8s %-12s %s" % ("文件", "字节", "格式", "尺寸", "备注"))
    print("-" * 108)
    for rel, size, kind, dim, note, flag in rows:
        print("%-62s %10d  %-8s %-12s %s%s" % (rel, size, kind, dim, note, flag))
    print("-" * 108)
    print("共 %d 个文件" % len(rows))
    bad = [r for r in rows if r[5]]
    print("可疑文件: %d" % len(bad))
    for r in bad:
        print("  " + r[0])


if __name__ == "__main__":
    main()
