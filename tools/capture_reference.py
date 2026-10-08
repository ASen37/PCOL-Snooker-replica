#!/usr/bin/env python3
"""抓取**原版在线游戏**的参考截图。

## 为什么需要它

复刻过程中反复出现同一类僵局：某个数值/贴图在文档里写得清清楚楚，
但**渲染出来对不对没人知道**——因为手上没有原版的画面。

例如 `PcolCarpetMaterial` 的 `GameLight.intensity = 60`：
在 stock Babylon 3.2.0 下台呢中央会过曝出一块白斑，
但无法判断「原版是不是也这样」。

这个脚本去原版线上页面截图，作为**唯一的视觉基准**。

## 用法

```bash
uv run python tools/capture_reference.py
# → tools/.reference/pcol-original-*.png
```

⚠️ 抓到的图只作**本机比对**用（版权归原作者，见 README 声明），
   输出目录已被 `.gitignore` 忽略。
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

try:
    from playwright.sync_api import Error as PWError
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright。请用 uv 安装：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

DEFAULT_URL = "http://www.heyzxz.me/pcol/"


def main() -> int:
    parser = argparse.ArgumentParser(description="抓取原版游戏参考截图")
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--out", default="tools/.reference")
    parser.add_argument("--timeout", type=float, default=60.0, help="等待启动的秒数")
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument(
        "--clicks",
        type=int,
        default=3,
        help="加载后连点几次画布中央（原版可能需要点击才开始）",
    )
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    console: list[str] = []
    errors: list[str] = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": args.width, "height": args.height})
        page.on("console", lambda m: console.append(f"[{m.type}] {m.text[:200]}"))
        page.on("pageerror", lambda e: errors.append(str(e)[:300]))

        try:
            page.goto(args.url, wait_until="load", timeout=45_000)
        except PWError as exc:
            print(f"❌ 打不开原版页面 {args.url}：{exc}", file=sys.stderr)
            browser.close()
            return 1

        # 原版是 WebGL 游戏，首屏要等资源；给足时间再看
        page.wait_for_timeout(int(args.timeout * 1000))

        shots: list[str] = []
        first = out_dir / "pcol-original-01-loading.png"
        page.screenshot(path=str(first))
        shots.append(str(first))

        # 点几下画布中央：原版通常需要一次点击才进游戏/解锁音频
        for i in range(args.clicks):
            try:
                page.mouse.click(args.width // 2, args.height // 2)
            except PWError:
                break
            page.wait_for_timeout(2500)
            shot = out_dir / f"pcol-original-{i + 2:02d}-click.png"
            page.screenshot(path=str(shot))
            shots.append(str(shot))

        browser.close()

    print("=" * 60)
    print(f"原版页面：{args.url}")
    print("=" * 60)
    for s in shots:
        print(f"  截图：{s}")

    if errors:
        print("⚠️ 页面异常：")
        for e in errors[:5]:
            print(f"   - {e}")
    interesting = [
        c for c in console if any(k in c for k in ("error", "Error", "WebGL", "warn"))
    ][:6]
    if interesting:
        print("⚠️ 控制台：")
        for c in interesting:
            print(f"   - {c}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
