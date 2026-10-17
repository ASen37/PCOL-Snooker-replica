#!/usr/bin/env python3
"""把**原版线上游戏**搭成本地镜像（离线可跑，供 A/B 逐帧测量用）。

## 为什么要本地镜像

线上版 <http://www.heyzxz.me/pcol/> 能用（前几轮探针一直在用），但 A/B 测量有两个硬伤：

1. **加载 ~40 s、每次可能变**（CDN 缓存/网络抖动），一轮 A/B 要跑好几次；
2. 线上 serve 的 chunk 可能随时被作者更新 ⇒ 昨天的数字与今天的不可比。

本地镜像把「原版代码 + 原版资产」钉死在本机，`python -m http.server` 秒开。

## 镜像怎么搭（原版 URL 布局，逐字复刻）

| 原版 URL | 本地文件 |
|---|---|
| `http://cdn.heyzxz.me/pcol_1_0_0/index.js` | `pcol_1_0_0/index.js` |
| `http://cdn.heyzxz.me/pcol_1_0_0/<id>.chunk.js` | 同路径（webpack `i.p + "pcol_1_0_0/" + id + ".chunk.js"`） |
| `http://cdn.heyzxz.me/pcol_1_0_0/<md5>.<ext>` | 同路径（资产，全部来自本仓库 `assets/`） |

需要改的**只有两处串**：

1. `index.js` 里 `i.p="http://cdn.heyzxz.me/"` → `i.p="http://127.0.0.1:8123/"`；
2. `1.chunk.js` 里 `s.rgb` / `s.shaders` 两个基址 `http://cdn.heyzxz.me/pcol_1_0_0/`
   → 本地基址。

（`0.chunk.js` 是魔改 BabylonJS，不含任何绝对 URL，原样拷贝。）

用法：
    uv run python tools/orig_mirror.py --build          # 只搭镜像
    uv run python tools/orig_mirror.py --serve 8123     # 搭好并起静态服务器（前台）
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "reference" / "agent-rea-space" / "work" / "site"
ASSETS = ROOT / "assets"
MIRROR = ROOT / "tools" / ".reference" / "orig-mirror"
PORT = 8123
ORIG_BASE = "http://cdn.heyzxz.me/"
ORIG_RGB = "http://cdn.heyzxz.me/pcol_1_0_0/"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "pcol-replica-mirror/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def build() -> Path:
    pkg = MIRROR / "pcol_1_0_0"
    pkg.mkdir(parents=True, exist_ok=True)

    # ---- 1. 三个 JS（index.js / 1.chunk.js 要改写基址）----
    local_base = f"http://127.0.0.1:{PORT}/"
    local_rgb = f"{local_base}pcol_1_0_0/"

    idx = (SITE / "index.js").read_text(encoding="utf-8")
    needle = f'i.p="{ORIG_BASE}"'
    if needle not in idx:
        raise SystemExit(f"index.js 里找不到 {needle}，原版布局变了？")
    (pkg / "index.js").write_text(idx.replace(needle, f'i.p="{local_base}"'), encoding="utf-8")

    c1 = (SITE / "1.chunk.js").read_text(encoding="utf-8")
    n = c1.count(ORIG_RGB)
    if n != 2:
        raise SystemExit(f"1.chunk.js 里 rgb/shaders 基址出现 {n} 次（期望 2），原版布局变了？")
    (pkg / "1.chunk.js").write_text(c1.replace(ORIG_RGB, local_rgb), encoding="utf-8")

    shutil.copyfile(SITE / "0.chunk.js", pkg / "0.chunk.js")

    # ---- 2. 资产：全部摊平到 pcol_1_0_0/（原版 CDN 就是平的）----
    copied = 0
    for sub in ("texture", "babylon", "hdr", "shader", "page"):
        src = ASSETS / sub
        if not src.is_dir():
            continue
        for f in src.iterdir():
            if f.is_file():
                shutil.copyfile(f, pkg / f.name)
                copied += 1
    shutil.copyfile(ASSETS / "config" / "tiger-club-sno-rgb.json", pkg / "tiger-club-sno-rgb.json")
    copied += 1

    # ---- 3. index.html / index.css（只把 CDN 基址换成本地；缺的文件补抓）----
    html = (SITE / "index.html").read_text(encoding="utf-8")
    # index.css 仓库里没有（原版是 CDN 上的独立样式表），首次运行时抓取并落盘缓存
    css_path = SITE / "index.css"
    if not css_path.is_file():
        css_path.write_bytes(fetch(f"{ORIG_RGB}index.css"))
        print(f"已抓取 index.css（{css_path.stat().st_size} B）")
    css = css_path.read_text(encoding="utf-8", errors="replace")
    (pkg / "index.css").write_text(css.replace(ORIG_RGB, local_rgb), encoding="utf-8")

    # index.html + index.css 里剩下的绝对 URL（字体 / UI 小图 / 加载图标）逐个补齐
    needed: set[str] = set()
    for text in (html, css):
        for mt in re.finditer(r"http://cdn\.heyzxz\.me/pcol_1_0_0/([A-Za-z0-9._\-]+)", text):
            needed.add(mt.group(1))
    fetched = 0
    for name in sorted(needed):
        dest = pkg / name
        if dest.exists():
            continue
        try:
            dest.write_bytes(fetch(f"{ORIG_RGB}{name}"))
            fetched += 1
        except Exception as exc:  # noqa: BLE001 - 字体缺了只是回退系统字体
            print(f"  ⚠️ 补抓失败 {name}: {exc}")
    (MIRROR / "index.html").write_text(html.replace(ORIG_RGB, local_rgb), encoding="utf-8")

    print(f"镜像已就绪：{MIRROR}")
    print(f"  资产 {copied} 个 + 补抓 {fetched} 个（字体/UI） + 3 个 JS + index.html + index.css")
    return MIRROR


def serve(port: int) -> None:
    import functools
    import http.server
    import socketserver

    handler = functools.partial(
        http.server.SimpleHTTPRequestHandler, directory=str(MIRROR)
    )
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", port), handler) as httpd:
        print(f"serving {MIRROR} on http://127.0.0.1:{port}/", flush=True)
        httpd.serve_forever()


def main() -> int:
    ap = argparse.ArgumentParser(description="原版本地镜像")
    ap.add_argument("--build", action="store_true", help="只搭镜像")
    ap.add_argument("--serve", type=int, default=None, help="搭好后起静态服务器（端口）")
    args = ap.parse_args()
    m = build()
    if not m:
        return 1
    if args.serve:
        serve(args.serve)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
