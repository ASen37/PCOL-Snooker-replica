#!/usr/bin/env python3
"""A/B 探针：**「球杆手柄相对视线右向量的横向分量」逐帧值**（俯身 / 起身）。

## 量的是什么

把「球杆手柄（杆尾）」的世界坐标投到相机的**右向量**上：

```
e    = butt − eye
f    = normalize(target − eye)            相机视线单位向量
r    = normalize(cross((0,1,0), f))       相机右向量（Babylon LH 的 xAxis）
lat  = dot(e, r) / dot(e, f)             无量纲（屏幕横向偏移的正切）
px   = lat / tan(fov/2) · (H/2)          720p / fov=0.88 下的像素当量
```

- `lat > 0` ⇒ 手柄在视线**右侧**，`< 0` ⇒ 左侧，`= 0` ⇒ 屏幕中线。
- 除深度是必须的：两端视距不同，只有**角度**才对应屏幕上看到的偏移。

另两个**不会退化**的辅助量（杆尾贴到相机时 `lat` 会炸）：

| 量 | 定义 | 说明 |
|---|---|---|
| `yawErr` | 视线水平投影 与 球杆 +X 水平投影 的**带符号夹角**（度，+ = 杆偏右） | 就是主人说的「视角要求和球杆对齐」那个错位角 |
| `tipLat` | 杆尖的同口径 `lat` | 杆尖恒在球上，只在俯身段有效 |

`depth < 0.15 m` 的帧一律标记为 `invalid`（点在相机附近/背后，比值无意义）。

## 为什么横轴是**帧号**而不是墙钟

原版 `Ze` / `W` / `ni` 的动力学**全是每帧一次**（60 fps 硬假设，不吃 dt），
本工程把它归一成 `dt·60`。所以只有「帧号」是两版共用的时钟。

⚠️ headless 必须开硬加速（`--use-angle=d3d11`），否则 WebGL 只有 ~19 fps、
原版那套每帧动力学会被拉长 3 倍，而本工程（吃 dt）不会被拉长 —— 那就不叫 A/B 了。
实测：默认 19.4 fps / `--use-angle=d3d11` **58.4 fps**。

## 操作序列（两版完全一致）

```
1) 进局（原版 PRACTICE / 本工程 dev server 默认进 READY）
2) 【可选】按住 D 600 ms        ← 「持续转动视角」
3) 仍按住 D，按 W（俯身）→ 逐帧采 1800 ms
4) 仍按住 D，按 S（起身）→ 逐帧采 1800 ms
5) 松开 D
```

`--orbit` 与不带 `--orbit` 各跑一次：前者是主人报 bug 的场景，
后者是干净的对照（端点不动，可以把原版的补间比例从眼位反解出来）。

用法：
    uv run python tools/cue_lat_probe.py --mode orig --orbit
    uv run python tools/cue_lat_probe.py --mode ours --orbit
    uv run python tools/cue_lat_probe.py --mode orig          # 不绕桌对照
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

ORIG_URL = "http://127.0.0.1:8123/"
OURS_URL = "http://127.0.0.1:5173/"
FOV = 0.88          # 两版一致（原版 camera.fov = .88；本工程同）
VIEW_H = 720
SAMPLE_MS = 1800
BUTT_X = -1.4607    # 杆尾在球杆网格局部坐标里的 x（-1.4607 → +0.005）
MIN_DEPTH = 0.05    # 低于这个深度，投影比值无意义（点在相机上/背后）

GPU_ARGS = [
    "--use-gl=angle",
    "--use-angle=d3d11",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
]

# ---------------------------------------------------------------- 页面内取数

ORIG_SAMPLE = """
() => {
  const B = window.BABYLON;
  const s = B.Engine.Instances[0].scenes[0];
  const c = s.activeCamera;
  const lt = c.lockedTarget;
  const stick = s.meshes.find(m => /Stick/.test(m.name));
  const cue = s.meshes.find(m => m.name === 'b_0');
  if (stick) stick.computeWorldMatrix(true);
  const w = stick ? stick.getWorldMatrix().m : null;
  const r6 = v => Math.round(v * 1e6) / 1e6;
  return {
    t: performance.now(),
    eye: [r6(c.position.x), r6(c.position.y), r6(c.position.z)],
    tgt: lt && lt.x !== undefined ? [r6(lt.x), r6(lt.y), r6(lt.z)] : null,
    vis: stick ? stick.isVisible : null,
    org: w ? [r6(w[12]), r6(w[13]), r6(w[14])] : null,
    xa: w ? [r6(w[0]), r6(w[1]), r6(w[2])] : null,
    cue: cue ? [r6(cue.position.x), r6(cue.position.y), r6(cue.position.z)] : null,
    ratio: null,
  };
}
"""

OURS_SAMPLE = """
() => {
  const h = globalThis.__pcol;
  if (!h || !h.view) return null;
  const p = h.api.cameraPose();
  const st = h.api.stickMatrix();
  const cue = h.view.localMatch ? h.view.localMatch.world.cueBall.position : null;
  const fpc = h.view.firstPersonController;
  const r6 = v => Math.round(v * 1e6) / 1e6;
  return {
    t: performance.now(),
    eye: p ? [r6(p.position.x), r6(p.position.y), r6(p.position.z)] : null,
    tgt: p && p.lookAt ? [r6(p.lookAt.x), r6(p.lookAt.y), r6(p.lookAt.z)] : null,
    vis: st ? st.visible : null,
    org: st ? st.translation.map(r6) : null,
    xa: st ? st.xAxis.map(r6) : null,
    cue: cue ? [r6(cue.x), r6(cue.y), r6(cue.z)] : null,
    ratio: fpc ? fpc.aimTransition : null,
  };
}
"""

# 页面内逐帧采样器（rAF：一帧一行）
# ⚠️ 时长必须**写进字符串**：`page.evaluate` 传字符串表达式时，若表达式是个函数
#    它会拿 `arg`（此处 undefined）去调用，`x >= undefined` 恒真 ⇒ 只采一帧。
RECORDER = """
() => {
  window.__lat = { rows: [], done: false };
  const t0 = performance.now();
  const MS = %(ms)d;
  const step = () => {
    const r = (%(sample)s)();
    if (r) window.__lat.rows.push(r);
    if (performance.now() - t0 >= MS) { window.__lat.done = true; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return true;
}
"""

READY_ORIG = """
() => {
  const B = window.BABYLON;
  if (!B || !B.Engine || !B.Engine.Instances || !B.Engine.Instances[0]) return false;
  const s = B.Engine.Instances[0].scenes[0];
  if (!s || !s.activeCamera) return false;
  return s.meshes.some(m => /Stick/.test(m.name));
}
"""

READY_OURS = (
    "() => { const h = globalThis.__pcol; return Boolean(h && h.view && h.view.viewState === 4); }"
)


# ---------------------------------------------------------------- 几何


def sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def dot(a, b):
    return sum(a[i] * b[i] for i in range(3))


def norm(v):
    return math.sqrt(dot(v, v))


def unit(v):
    n = norm(v)
    return [x / n for x in v] if n > 1e-12 else [0.0, 0.0, 0.0]


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def derive(row: dict) -> dict:
    """把一帧原始读数换算成「球杆轴在屏幕上的横向位置」与视角错位角。

    ## 为什么不能直接量「杆尾点」

    杆尾在球杆局部 x = −1.4607 m 处，而瞄准相机在母球后方 0.38 m ——
    于是**杆尾永远在相机背后约 1.1 m**（实测 `buttDepth ≈ −1.06`）。
    对「深度为负」的点做投影没有屏幕含义（分母过零 ⇒ 数值炸到几千 px 是假象）。

    ## 改成量「球杆轴线上若干深度的横向位置」

    球杆轴 = 过杆尖、方向 `u`（= 世界矩阵的局部 +X，杆尾 → 杆尖）的直线：

    ```
    p(s) = tip + s·u                s < 0 表示往杆尾方向
    depth(s) = tipDepth + s·dot(u, f)
    在 depth = D 处：s = (D − tipDepth) / dot(u, f)
    屏幕 x(px) = (dot(p(s)−eye, r) / D) · (H/2) / tan(fov/2)
    ```

    于是给出四个**相机前方**的深度切片（0.30 / 0.15 / 0.08 / 0.04 m）上的屏幕横向位置：
    `> 0` = 屏幕右半、`< 0` = 左半、`≈ 0` = 中线。深度越小的切片越靠近相机、
    在画面上越「低」，也就是整根杆在手边那一端的位置 —— 主人看到的「跑到左半侧」正是它。

    另给 `yawErr`：视线水平投影 与 球杆 +X 水平投影的**带符号夹角**（度，+ = 杆偏右），
    它是有界的，永远可读，直接对应「视角要求和球杆对齐」那个错位。
    """
    out = {"t": row["t"], "ratio": row.get("ratio"), "vis": row.get("vis")}
    out["eye"] = row.get("eye")
    out["tgt"] = row.get("tgt")
    out["cue"] = row.get("cue")
    out["org"] = row.get("org")
    out["xa"] = row.get("xa")
    if not (row.get("eye") and row.get("tgt") and row.get("org") and row.get("xa")):
        out["valid"] = False
        return out
    eye, tgt = row["eye"], row["tgt"]
    f = unit(sub(tgt, eye))
    r = unit(cross([0.0, 1.0, 0.0], f))
    tip = row["org"]
    u = unit(row["xa"])
    k = dot(u, f)
    tipDepth = dot(sub(tip, eye), f)
    out["tipDepth"] = tipDepth
    out["k"] = k

    def px_at(D: float) -> float | None:
        if abs(k) < 1e-6:
            return None
        s = (D - tipDepth) / k
        if s > 0 or s < BUTT_X:  # 只取杆尖往杆尾方向、且在杆长范围内
            return None
        lat = dot(sub(tip, eye), r) + s * dot(u, r)
        return lat / D * (VIEW_H / 2) / math.tan(FOV / 2)

    for D in (0.30, 0.15, 0.08, 0.04):
        v = px_at(D)
        if v is not None:
            out[f"x{int(D * 100)}"] = v

    if tipDepth > MIN_DEPTH:
        out["tipPx"] = dot(sub(tip, eye), r) / tipDepth * (VIEW_H / 2) / math.tan(FOV / 2)
        out["tipLat"] = dot(sub(tip, eye), r) / tipDepth

    # ---- 轴向：视线水平投影 vs 球杆 +X 水平投影（带符号，+ = 杆偏右）----
    fh, xh = (f[0], f[2]), (u[0], u[2])
    if math.hypot(*fh) > 1e-6 and math.hypot(*xh) > 1e-6:
        d = math.degrees(math.atan2(xh[1], xh[0]) - math.atan2(fh[1], fh[0]))
        while d > 180:
            d -= 360
        while d < -180:
            d += 360
        out["yawErr"] = d
    out["valid"] = "yawErr" in out
    return out


def seg_metrics(seg: dict) -> dict:
    rows = [derive(r) for r in (seg["rows"] or []) if r]
    if not rows:
        return {"frames": 0, "rows": []}
    t0 = rows[0]["t"]
    for i, r in enumerate(rows):
        r["frame"] = i
        r["ms"] = round(r["t"] - t0, 1)
    return {"frames": len(rows), "rows": rows}


# ---------------------------------------------------------------- 跑一轮


def click_text(page, text: str, max_left: int = 320) -> bool:
    rects = page.evaluate(
        """(t) => {
        const out = [];
        for (const el of document.querySelectorAll('*')) {
          if ((el.textContent || '').trim() !== t) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) out.push([r.x, r.y, r.width, r.height]);
        }
        out.sort((a, b) => a[0] - b[0] || a[2] * a[3] - b[2] * b[3]);
        return out;
    }""",
        text,
    )
    for x, y, w, h in rects:
        if x > max_left:
            continue
        page.mouse.click(x + w / 2, y + h / 2)
        return True
    return False


def record(page, sample_js: str, ms: int) -> list[dict]:
    page.evaluate(RECORDER % {"sample": sample_js, "ms": int(ms)})
    page.wait_for_function("() => window.__lat && window.__lat.done", timeout=ms + 60_000)
    return page.evaluate("() => window.__lat.rows")


def one_mark(page, sample_js, state: str) -> dict:
    key = "w" if state == "lean" else "s"
    page.keyboard.press(key)
    rows = record(page, sample_js, SAMPLE_MS)
    return {"state": state, "rows": rows}


def run(pw, mode: str, url: str, orbit: bool, out: Path) -> dict:
    browser = pw.chromium.launch(headless=True, args=GPU_ARGS)
    page = browser.new_page(viewport={"width": 1280, "height": VIEW_H})
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sample_js = ORIG_SAMPLE if mode == "orig" else OURS_SAMPLE

    page.goto(url, wait_until="load", timeout=60_000)
    if mode == "orig":
        page.wait_for_function(
            "() => window.BABYLON && BABYLON.Engine.Instances[0]"
            " && document.body.innerText.includes('PRACTICE')",
            timeout=120_000,
        )
        page.mouse.click(640, 360)
        page.wait_for_timeout(2500)
        click_text(page, "PRACTICE", max_left=320)
        page.wait_for_function(READY_ORIG, timeout=120_000)
        page.wait_for_timeout(4000)
    else:
        page.wait_for_function(READY_OURS, timeout=90_000)
        page.wait_for_timeout(1500)
        page.click("#render-canvas")

    base = page.evaluate(f"() => ({sample_js})()")
    print(f"[{mode}] 起始 eye={base['eye']} tgt={base['tgt']} stick_vis={base['vis']}")

    if orbit:
        page.keyboard.down("d")
        page.wait_for_timeout(600)

    lean = one_mark(page, sample_js, "lean")
    print(f"[{mode}] 俯身 {len(lean['rows'])} 帧", end="  ")
    page.screenshot(path=str(out / f"lat-{mode}-{'orbit' if orbit else 'still'}-1lean.png"))

    # 等补间真的走完再起身（原版是每帧动力学，墙钟 1.8 s 在 58 fps 下刚好够）
    page.wait_for_timeout(800)
    stand = one_mark(page, sample_js, "stand")
    print(f"起身 {len(stand['rows'])} 帧")
    page.screenshot(path=str(out / f"lat-{mode}-{'orbit' if orbit else 'still'}-2stand.png"))

    if orbit:
        page.keyboard.up("d")
    page.wait_for_timeout(600)
    tail = page.evaluate(f"() => ({sample_js})()")

    browser.close()
    return {
        "mode": mode, "orbit": orbit, "base": base,
        "lean": lean, "stand": stand, "tail": tail, "errors": errors,
    }


def print_seg(name: str, seg: dict, step: int = 6) -> None:
    rows = seg["rows"]
    if not rows:
        print(f"  {name}：0 帧")
        return

    def g(r, key):
        return f"{r[key]:+7.1f}" if key in r else "    —  "

    def gf(r, key):
        return f"{r[key]:+7.2f}" if key in r else "   —  "

    print(f"  {name}：{len(rows)} 帧（每 {step} 帧一行；x* = 球杆轴在该深度处的屏幕横向像素）")
    print("     帧   ms     ratio vis   x30px   x15px    x8px    x4px   tipPx  yawErr°")
    for r in rows[::step] + ([rows[-1]] if rows[-1] not in rows[::step] else []):
        rt = "—" if r["ratio"] is None else f"{r['ratio']:.2f}"
        print(
            f"    {r['frame']:4d} {r['ms']:7.1f}  {rt:>5s} {str(r['vis']):5s} "
            f"{g(r,'x30')}  {g(r,'x15')}  {g(r,'x8')}  {g(r,'x4')}  {g(r,'tipPx')}  {gf(r,'yawErr')}"
        )


def main() -> int:
    ap = argparse.ArgumentParser(description="球杆手柄横向分量 A/B 探针")
    ap.add_argument("--mode", choices=["orig", "ours"], required=True)
    ap.add_argument("--url", default=None)
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--orbit", action="store_true", help="边绕桌（按住 D）边俯身/起身")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    url = args.url or (ORIG_URL if args.mode == "orig" else OURS_URL)
    with sync_playwright() as pw:
        raw = run(pw, args.mode, url, args.orbit, out)

    report = {"mode": args.mode, "url": url, "orbit": args.orbit}
    for key in ("lean", "stand"):
        report[key] = seg_metrics(raw[key])
    report["base"] = raw["base"]
    report["tail"] = raw["tail"]
    report["errors"] = raw["errors"]

    print()
    print("=" * 96)
    print(f"[{args.mode} / {'绕桌中' if args.orbit else '不绕桌'}] 球杆手柄相对视线右向量的横向分量")
    print("=" * 96)
    print_seg("俯身", report["lean"])
    print()
    print_seg("起身", report["stand"])
    print()
    print(f"错误：{report['errors']}")

    path = out / f"cue-lat-{args.mode}-{'orbit' if args.orbit else 'still'}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"逐帧原始数据 -> {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
