#!/usr/bin/env python3
# ⚠️ 本文件由一次性探针 tools/_tex_probe.py **转正**（2026-11）。
#
# 用途：**逐像素**检视一张贴图，不需要 pillow（本工程 uv 环境里没有 PIL）。
# 做法：用 Playwright 把图读进 canvas，再 getImageData 逐像素统计。
#
# 为什么值得留：开球线 / D 形区那桩悬案就是它破的 ——
#   carpet-overlay（1024x1024）实测 alpha>0 像素 = 2588，取值 {1..13, 51, 77, 204, 230}，
#   RGB 只有纯黑与纯白。**那些线是烘在 alpha 通道里的**（alpha 是着色器的混合系数）。
#   ⚠️ 教训：用「阈值」判断「不存在」之前，先把阈值本身的敏感性测一遍 ——
#   我们曾用 `alpha > 128` 判定这张图「整张透明」，而线的 alpha 恰好是 1~13，于是被误判成不存在。
"""一次性侦察：用浏览器 canvas 解码台呢相关贴图，查「开球线/D 形线」画在哪张贴图里。

临时脚本（下划线前缀）。不依赖 pillow——用 Playwright 的 canvas.getImageData 读像素。

用法：
    uv run python tools/_tex_probe.py
"""

from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

# 本工程 Vite dev 服务把 assets/texture 挂在 /textures/<md5>.<ext>
TEXTURES = {
    "carpet-overlay": "1d6ef5b7e6c568c14684b0458ea0f5f4.png",
    "mask-table": "0b8abbd09ae011d71d4558e0d30e0c85.png",
    "carpet-tiled": "154a31248c69da93379562cbf6763238.jpg",
    "carpet-light": "dbbde6970d29f635825a2403197b8699.jpg",
    "carpet-normal": "d9ffaafe595fd0df1c3eb7f32b7ece5a.jpg",
    "table-ui": "1a2152a3740bde223ab5523cc9458021.png",
    "ball-ao-new": "bccbcdf0859ab8fd3ba7f7adac09c284.png",
    "frame-light": "5401661d949732feeeb754ef7f93f5be.jpg",
}

JS_ANALYZE = r"""
async (url) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load fail ' + url)); img.src = url; });
  const w = img.naturalWidth, h = img.naturalHeight;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;

  const chMin = [255,255,255,255], chMax = [0,0,0,0];
  let nzAlpha = 0, bright = 0, alphaNon255 = 0;
  // alpha==255 的像素及其亮度
  let hist = new Array(16).fill(0);
  let brightBox = null, nonZeroAlphaBox = null;
  const bbox = (box, x, y) => box
    ? [Math.min(box[0],x), Math.min(box[1],y), Math.max(box[2],x), Math.max(box[3],y)]
    : [x,y,x,y];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const r = d[i], g = d[i+1], b = d[i+2], a = d[i+3];
      const vs = [r,g,b,a];
      for (let k = 0; k < 4; k++) { if (vs[k] < chMin[k]) chMin[k] = vs[k]; if (vs[k] > chMax[k]) chMax[k] = vs[k]; }
      if (a > 0) { nzAlpha++; nonZeroAlphaBox = bbox(nonZeroAlphaBox, x, y); }
      if (a !== 255 && a !== 0) alphaNon255++;
      const lum = (r + g + b) / 3;
      hist[Math.min(15, Math.floor(lum / 16))]++;
      if (Math.max(r,g,b) > 128) { bright++; brightBox = bbox(brightBox, x, y); }
    }
  }
  return { w, h, chMin, chMax, nzAlpha, alphaNon255, bright, hist, brightBox, nonZeroAlphaBox,
           png: cv.toDataURL('image/png') };
}
"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:5173")
    ap.add_argument("--out", default="tools/.smoke-out")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 800, "height": 600})
        page.goto(args.base, wait_until="domcontentloaded", timeout=60_000)
        for name, fn in TEXTURES.items():
            url = f"/textures/{fn}"
            try:
                r = page.evaluate(JS_ANALYZE, url)
            except Exception as exc:  # noqa: BLE001
                print(f"!! {name}: {exc}")
                continue
            total = r["w"] * r["h"]
            print("=" * 72)
            print(f"{name}  {fn}  {r['w']}x{r['h']}")
            print(f"  channel min = {r['chMin']}")
            print(f"  channel max = {r['chMax']}")
            print(f"  alpha>0 像素    = {r['nzAlpha']}/{total}  bbox={r['nonZeroAlphaBox']}")
            print(f"  0<alpha<255     = {r['alphaNon255']}")
            print(f"  RGB 亮像素(>128)= {r['bright']}/{total}  bbox={r['brightBox']}")
            print(f"  亮度直方图(16 桶)= {r['hist']}")
            png = r["png"].split(",", 1)[1]
            (out_dir / f"_tex_{name}.png").write_bytes(base64.b64decode(png))
        browser.close()

    print("=" * 72)
    print(f"可视化已存到 {out_dir}/_tex_*.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
