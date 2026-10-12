#!/usr/bin/env python3
"""**开球线 / D 弧 亮度剖面测量**（原版基准截图 ↔ 本工程几何标记，同机位同口径）。

## 为什么要这个工具

「线太浅 / 太宽」这类主观描述，必须先变成同一把尺子上的两个数字。
原版基准截图的机位是拟合出来的（`tools/reference_camera_fit.py`，RMS 10.7 px），
本工程可以精确复现同一机位 ⇒ 两张图**同一把尺子**。

## 口径（两边完全一致）

- 沿**竖直方向**取一列的剖面（`y ∈ [425, 515]`）；
- 背景 = 列首 14 px 与列尾 14 px 各自中位的平均；
- `超额 = lum − 背景`；取该列超额的最大值当**峰值**；
- **等效宽度 = Σ(正向超额) / 峰值**（与线的形状无关，可跨实现比较）。

⚠️ 实测原版的标记**非常淡**（D 弧峰抬升约 15~25，台呢基准约 70），
   所以不要用「阈值找线」的办法 —— 会被噪声骗。这里是在**已知屏幕列**上取峰。

## 用法

```bash
uv run python tools/marking_profile.py            # 只量原版基准图
uv run python tools/marking_profile.py --render   # 再渲一张本工程同机位图并对比
```

⚠️ 图片解码不依赖 pillow（本工程 uv 环境没有）：借浏览器 canvas 取原始像素。
"""

from __future__ import annotations

import argparse
import base64
import json
import statistics
import sys
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

OUT = Path("tools/.smoke-out")
W, H = 1280, 720

#: 原版基准截图的机位（`tools/reference_camera_fit.py` 精修结果）
EYE = (-2.85875, 1.473828, 1.130966)
TARGET = (-0.125391, 0.978828, 0.0)
FOV_Y = 0.88

#: 采样列与竖直窗口（避开球；覆盖 D 弧两臂与开球线中段）
SAMPLE_XS = list(range(500, 800, 10))
Y0, Y1 = 425, 515
BG_SPAN = 14
MIN_EXCESS = 3.0

#: 读一张**图片文件** → 原始 RGBA
JS_DECODE_IMAGE = r"""
async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const b = new Uint8Array(d.length); b.set(d);
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return { w: c.width, h: c.height, b64: btoa(s) };
}
"""

#: 本工程页面：设机位 → 渲染 → **同一个 JS 任务内** readPixels（避免与渲染循环抢帧）
JS_RENDER = r"""
async (a) => {
  const B = globalThis.BABYLON;
  const h = globalThis.__pcol;
  if (!h || !h.view) return { err: 'no __pcol（页面还没起来）' };
  const scene = h.view.scene, cam = h.view.camera;
  if (!scene || !cam) return { err: 'no scene/camera' };
  const eye = a.eye, tgt = a.target;
  const dx = eye[0]-tgt[0], dy = eye[1]-tgt[1], dz = eye[2]-tgt[2];
  const radius = Math.sqrt(dx*dx+dy*dy+dz*dz);
  h.view.setCameraMode('observer');
  cam.setTarget(new B.Vector3(tgt[0], tgt[1], tgt[2]));
  cam.radius = radius; cam.alpha = Math.atan2(dz, dx); cam.beta = Math.acos(dy / radius);
  cam.fov = a.fov; scene.activeCamera = cam;
  for (const m of scene.meshes) { if (/Stick/i.test(m.name) && m.isVisible) m.isVisible = false; }
  const mark = scene.getMeshByName('table-markings');
  if (mark) mark.isVisible = a.markings;
  for (let i = 0; i < 6; i++) scene.render();
  const eng = scene.getEngine(), g = eng._gl;
  const RW = eng.getRenderWidth(), RH = eng.getRenderHeight();
  const buf = new Uint8Array(RW * RH * 4);
  g.readPixels(0, 0, RW, RH, g.RGBA, g.UNSIGNED_BYTE, buf);
  const flipped = new Uint8Array(RW * RH * 4);
  for (let y = 0; y < RH; y++) {
    flipped.set(buf.subarray((RH - 1 - y) * RW * 4, (RH - y) * RW * 4), y * RW * 4);
  }
  let s = '';
  for (let i = 0; i < flipped.length; i += 0x8000) s += String.fromCharCode.apply(null, flipped.subarray(i, i + 0x8000));
  return { W: RW, H: RH, b64: btoa(s), markings: mark ? mark.isVisible : null,
           mat: scene.getNodeByName('TableInner')?.material?.getClassName?.() ?? null };
}
"""


def lum(r: int, g: int, b: int) -> float:
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def decode_image(page, path: Path):
    r = page.evaluate(JS_DECODE_IMAGE, base64.b64encode(path.read_bytes()).decode())
    return r["w"], r["h"], base64.b64decode(r["b64"])


def measure(w: int, h: int, d: bytes, label: str) -> dict:
    rows = []
    for x in SAMPLE_XS:
        vals = []
        for y in range(Y0, Y1 + 1):
            i = (y * w + x) * 4
            vals.append((y, d[i], d[i + 1], d[i + 2], lum(d[i], d[i + 1], d[i + 2])))
        head = sorted(v[4] for v in vals[:BG_SPAN])
        tail = sorted(v[4] for v in vals[-BG_SPAN:])
        base = (head[len(head) // 2] + tail[len(tail) // 2]) / 2
        prof = [(y, r, g, b, l - base) for y, r, g, b, l in vals]
        pk = max(prof, key=lambda t: t[4])
        if pk[4] < MIN_EXCESS:
            continue
        tot = sum(max(0.0, p[4]) for p in prof)
        rows.append({"x": x, "base": round(base, 1), "peakY": pk[0],
                     "peakExc": round(pk[4], 2), "peakRGB": [pk[1], pk[2], pk[3]],
                     "eqWidth": round(tot / pk[4], 2),
                     "fwhm": sum(1 for p in prof if p[4] >= pk[4] / 2)})
    if not rows:
        return {"label": label, "samples": 0}
    med = lambda k: statistics.median(r[k] for r in rows)  # noqa: E731
    return {
        "label": label, "samples": len(rows),
        "peakExcMedian": round(med("peakExc"), 2),
        "eqWidthMedian": round(med("eqWidth"), 2),
        "fwhmMedian": med("fwhm"),
        "baseMedian": round(med("base"), 1),
        "peakRGBMedian": [round(statistics.median(r["peakRGB"][i] for r in rows), 1) for i in range(3)],
        "peakY": sorted(r["peakY"] for r in rows)[len(rows) // 2],
        "perCol": rows,
    }


def show(r: dict) -> None:
    if not r.get("samples"):
        print(f"  {r['label']}：（无有效剖面 —— 该位置没有可测的抬升）")
        return
    print(f"  {r['label']}  样本 {r['samples']} 列")
    print(f"    峰值超额（中位） {r['peakExcMedian']}    峰值 RGB（中位） {tuple(r['peakRGBMedian'])}"
          f"    台呢基准 {r['baseMedian']}")
    print(f"    等效宽度 {r['eqWidthMedian']} px    FWHM {r['fwhmMedian']} px    峰值行 y≈{r['peakY']}")
    step = max(1, len(r["perCol"]) // 6)
    for c in r["perCol"][::step]:
        print(f"      x={c['x']:4d}  峰 y={c['peakY']:3d}  超额 {c['peakExc']:6.2f}"
              f"  RGB={tuple(c['peakRGB'])}  等效宽 {c['eqWidth']:5.2f}")


def main() -> int:
    ap = argparse.ArgumentParser(description="开球线 / D 弧 亮度剖面测量")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--ref", default=str(OUT / "orig-50-ingame-clean.png"))
    ap.add_argument("--render", action="store_true", help="再渲一张本工程同机位图并对比")
    ap.add_argument("--out-json", default=str(OUT / "marking-profile.json"))
    args = ap.parse_args()

    js: dict = {"camera": {"eye": list(EYE), "target": list(TARGET), "fovY": FOV_Y,
                           "note": "原版基准截图的拟合机位（tools/reference_camera_fit.py）"},
                "window": {"xs": SAMPLE_XS, "y": [Y0, Y1], "bgSpan": BG_SPAN}}

    ours = None
    if args.render:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            page = b.new_page(viewport={"width": W, "height": H})
            page.set_default_timeout(90_000)
            page.goto(args.url, wait_until="load", timeout=45_000)
            page.wait_for_function(
                "() => { const e = document.querySelector('#boot-status');"
                " return !e || e.classList.contains('hidden') || e.classList.contains('error'); }",
                timeout=90_000)
            page.wait_for_timeout(2500)
            r = page.evaluate(JS_RENDER, {"eye": list(EYE), "target": list(TARGET),
                                          "fov": FOV_Y, "markings": True})
            # 顺手存一张同机位截图（仅供**人工目视**核对；量数据一律用 readPixels 那份）
            shot = Path(str(args.out_json)).with_name("marking-profile-ours.png")
            try:
                page.screenshot(path=str(shot))
            except Exception as e:  # noqa: BLE001
                print("⚠️ 截图失败（不影响测量）：", str(e)[:120])
            b.close()
        if r.get("err"):
            print("⚠️ 渲染失败：", r["err"])
        else:
            ours = (r["W"], r["H"], base64.b64decode(r["b64"]))
            print(f"本工程同机位：{r['W']}x{r['H']}  材质={r['mat']}  标记可见={r['markings']}")

    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": W, "height": H})
        page.set_content("<html><body></body></html>")
        ref = Path(args.ref)
        if ref.exists():
            print("=" * 78)
            print(f"原版基准：{ref.name}")
            w, h, d = decode_image(page, ref)
            js["ref"] = measure(w, h, d, ref.name)
            show(js["ref"])
        else:
            print(f"⚠️ 缺基准图 {ref}（先用 tools/capture_reference.py 抓）")
        if ours:
            print("=" * 78)
            print("本工程（同机位）")
            js["ours"] = measure(ours[0], ours[1], ours[2], "本工程")
            show(js["ours"])
        b.close()

    if js.get("ref", {}).get("samples") and js.get("ours", {}).get("samples"):
        print("=" * 78)
        print("差值（本工程 − 原版）：")
        print(f"  峰值超额 {js['ours']['peakExcMedian'] - js['ref']['peakExcMedian']:+.2f}"
              f"   等效宽度 {js['ours']['eqWidthMedian'] - js['ref']['eqWidthMedian']:+.2f} px")

    Path(args.out_json).write_text(json.dumps(js, ensure_ascii=False, indent=2), encoding="utf-8")
    print("=" * 78)
    print(f"JSON -> {args.out_json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
