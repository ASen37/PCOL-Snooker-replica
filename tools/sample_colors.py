#!/usr/bin/env python3
"""按**颜色聚类**统计截图里的关键区域颜色，用于与原版基准做定量比对。

## 为什么不逐像素比对

复刻版与原版的**相机机位不同**（原版是游戏内 FPC 视角，复刻版现在是轨道相机），
两张图的像素根本对不上，逐像素 diff 没有意义。

但**颜色聚类统计与机位无关**：
台呢是画面里最大的一片绿色，木框是一片棕色——按色相分类就能自动框出它们，
再比较均值/分位数即可。十几个数字就能说清"亮度差多少、饱和度差多少"。

## 用法

```bash
# 单张图
uv run python tools/sample_colors.py tools/.smoke-out/render-smoke-closeup.png

# 原版基准 vs 复刻版（并列对比）
uv run python tools/sample_colors.py --compare \
    tools/.reference/pcol-original-04-click.png \
    tools/.smoke-out/render-smoke-closeup.png

# 机器可读
uv run python tools/sample_colors.py --json <图>
```

## 分类规则（都在 sRGB 空间，0..255）

| 类别 | 判据 | 对应物体 |
|---|---|---|
| `cloth` | `g > r*1.18 且 g > b*1.18 且 g > 18` | 台呢（绿） |
| `wood` | `r > g*1.15 且 g >= b 且 r > 60` | 木框（棕） |
| `dark` | 三通道都 < 25 | 背景/阴影 |
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path
from typing import Any

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright。请用 uv 安装：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

#: 在页面里把图片画到 canvas，按色相分类做统计
CLASSIFY = """
async (b64) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();

  // 统一缩到固定宽度，让不同分辨率的图可比
  const W = 480;
  const H = Math.max(1, Math.round(img.naturalHeight * W / img.naturalWidth));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;

  const acc = {
    cloth: [], wood: [], dark: [], all: [],
  };
  const N = W * H;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    acc.all.push([r, g, b]);
    if (g > r * 1.18 && g > b * 1.18 && g > 18) acc.cloth.push([r, g, b]);
    else if (r > g * 1.15 && g >= b && r > 60) acc.wood.push([r, g, b]);
    else if (r < 25 && g < 25 && b < 25) acc.dark.push([r, g, b]);
  }

  const stat = (arr) => {
    if (arr.length === 0) return null;
    const n = arr.length;
    const sum = [0, 0, 0];
    for (const p of arr) { sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; }
    const mean = sum.map((v) => v / n);
    // 亮度分位数：反映"有没有一片过曝"
    const lum = arr.map((p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]).sort((a, b2) => a - b2);
    const q = (f) => lum[Math.min(n - 1, Math.floor(f * n))];
    return {
      pixels: n,
      sharePct: Number(((n / N) * 100).toFixed(2)),
      mean: mean.map((v) => Number(v.toFixed(1))),
      lumMean: Number((lum.reduce((a, b2) => a + b2, 0) / n).toFixed(1)),
      lumP50: Number(q(0.5).toFixed(1)),
      lumP95: Number(q(0.95).toFixed(1)),
      lumMax: Number(lum[n - 1].toFixed(1)),
    };
  };

  return {
    size: [W, H],
    total: N,
    cloth: stat(acc.cloth),
    wood: stat(acc.wood),
    dark: stat(acc.dark),
  };
}
"""


def analyse(page: Any, path: Path) -> dict[str, Any] | None:
    data = base64.b64encode(path.read_bytes()).decode("ascii")
    return page.evaluate(CLASSIFY, data)


def show(label: str, res: dict[str, Any] | None) -> None:
    if not res:
        print(f"{label}: （读不出）")
        return
    print(f"  {label}")
    for cls in ("cloth", "wood", "dark"):
        s = res.get(cls)
        if not s:
            print(f"    {cls:6} —— 画面里没有这类像素")
            continue
        print(
            f"    {cls:6} 占比 {s['sharePct']:5.1f}%  "
            f"均值 RGB({s['mean'][0]:6.1f},{s['mean'][1]:6.1f},{s['mean'][2]:6.1f})  "
            f"亮度 均{s['lumMean']:5.1f} 中位{s['lumP50']:5.1f} P95 {s['lumP95']:5.1f} 最大{s['lumMax']:5.1f}"
        )


def main() -> int:
    ap = argparse.ArgumentParser(description="截图关键区域颜色统计")
    ap.add_argument("images", nargs="+", help="PNG 路径")
    ap.add_argument("--compare", action="store_true", help="并列对比（第一张作基准）")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    args = ap.parse_args()

    paths = [Path(p) for p in args.images]
    for p in paths:
        if not p.exists():
            print(f"❌ 找不到文件：{p}", file=sys.stderr)
            return 1

    out: dict[str, Any] = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page()
        page.set_content("<html><body></body></html>")
        for p in paths:
            res = analyse(page, p)
            out[str(p)] = res
            if not args.json:
                show(p.name, res)
        browser.close()

    if args.json:
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0

    # 并列对比：把差值也算出来，省得肉眼减
    if args.compare and len(paths) >= 2:
        base = out[str(paths[0])] or {}
        print("-" * 68)
        print(f"以 {paths[0].name} 为基准的差值（目标 − 当前）：")
        for p in paths[1:]:
            cur = out[str(p)] or {}
            print(f"  {p.name}")
            for cls in ("cloth", "wood"):
                b, c = base.get(cls), cur.get(cls)
                if not b or not c:
                    continue
                d = [round(c["mean"][i] - b["mean"][i], 1) for i in range(3)]
                print(
                    f"    {cls:6} ΔRGB({d[0]:+7.1f},{d[1]:+7.1f},{d[2]:+7.1f})  "
                    f"Δ亮度均 {c['lumMean'] - b['lumMean']:+6.1f}  "
                    f"ΔP95 {c['lumP95'] - b['lumP95']:+6.1f}"
                )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
