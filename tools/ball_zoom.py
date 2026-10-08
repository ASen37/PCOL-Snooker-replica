#!/usr/bin/env python3
"""一次性诊断：把相机怼到某颗球上截图，用于排查球面材质问题。

用法：
    uv run python tools/ball_zoom.py --ball 0 --radius 0.35
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright", file=sys.stderr)
    raise SystemExit(2) from None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out/ball-zoom.png")
    ap.add_argument("--ball", type=int, default=0)
    ap.add_argument("--radius", type=float, default=0.35)
    ap.add_argument("--wait", type=float, default=6.0)
    ap.add_argument("--query", default="")
    args = ap.parse_args()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    url = args.url + args.query

    console: list[str] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: console.append(f"[{m.type}] {m.text[:300]}"))
        page.goto(url, wait_until="load", timeout=60_000)
        page.wait_for_timeout(int(args.wait * 1000))

        ok = page.evaluate(
            """(a) => {
              const h = globalThis.__pcol;
              if (!h || !h.view) return 'no view';
              const balls = h.view.ballMeshes;
              if (!balls || !balls.length) return 'no balls';
              const b = balls[a.ball];
              if (!b) return 'ball ' + a.ball + ' missing';
              // ⚠️ 相机有 lowerRadiusLimit = 0.8，会把我设的小半径夹回去，
              //    所以诊断时要先放开限制
              const cam = h.view.camera;
              if (cam) { cam.lowerRadiusLimit = 0.02; cam.upperRadiusLimit = 50; }
              // 直接看这颗球的包围盒中心
              const c = b.getBoundingInfo().boundingSphere.centerWorld;
              h.view.setCameraPose(c, a.radius, Math.PI * 0.5, Math.PI * 0.5);
              return 'ok ' + b.name;
            }""",
            {"ball": args.ball, "radius": args.radius},
        )
        print("相机定位:", ok)
        page.wait_for_timeout(2500)
        page.locator("#render-canvas").screenshot(path=str(out))
        browser.close()

    print("截图:", out)
    for line in console:
        if any(k in line for k in ("error", "Error", "warn", "pcol")):
            print("  ", line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
