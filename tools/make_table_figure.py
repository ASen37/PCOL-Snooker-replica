"""生成两张纯结构图（无材质）：

1. `docs/figs/table-topdown.svg` —— 整张球的俯视图（含 6 个袋口、捕获圆、真实球、尺寸）
2. `docs/figs/pocket-zoom.svg`  —— 角袋 / 中袋放大（各自独立坐标映射，不用 transform）

数据全部从仓库里读（不手抄）：
- `packages/sim-core/src/data/playArea.ts`          → CUSHION_NOSE_SEGMENTS / POCKETS
- `packages/sim-core/src/physics/pocketGeometry.ts` → POCKET_CAPTURE_RADIUS
- `packages/sim-core/src/params.ts`                 → ball.radius
- `assets/config/tiger-club-sno-rgb.json`           → ground 组（台呢范围）
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(".")
PLAY = ROOT / "packages/sim-core/src/data/playArea.ts"
POCKET = ROOT / "packages/sim-core/src/physics/pocketGeometry.ts"
PARAMS = ROOT / "packages/sim-core/src/params.ts"
MESH = ROOT / "assets/config/tiger-club-sno-rgb.json"

MM = 1000.0


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def load_data() -> dict:
    src = read(PLAY)
    m = re.search(r"CUSHION_NOSE_SEGMENTS[^=]*=\s*\[(.*?)\];", src, re.S)
    assert m, "找不到 CUSHION_NOSE_SEGMENTS"
    nums = [float(x) for x in re.findall(r"-?\d+\.?\d*", m.group(1))]
    segs = [(nums[i], nums[i + 1], nums[i + 2], nums[i + 3]) for i in range(0, len(nums), 4)]

    pockets = [
        {"i": int(m.group(1)), "x": float(m.group(2)), "z": float(m.group(3)), "type": m.group(4)}
        for m in re.finditer(r"\{ index: (\d+), x: (-?[\d.]+), z: (-?[\d.]+), type: '(\w+)' \}", src)
    ]
    capture = float(re.search(r"POCKET_CAPTURE_RADIUS\s*=\s*([\d.]+)", read(POCKET)).group(1))  # type: ignore[union-attr]
    ball_r = float(re.search(r"radius:\s*([\d.]+),", read(PARAMS)).group(1))  # type: ignore[union-attr]

    mesh = json.loads(MESH.read_text(encoding="utf-8"))
    gv = mesh["ground"]["p"]
    hx = max(gv[i] for i in range(0, len(gv), 3))
    hz = max(gv[i + 2] for i in range(0, len(gv), 3))
    return {"segs": segs, "pockets": pockets, "capture": capture, "ball_r": ball_r, "hx": hx, "hz": hz}


def svg_wrap(w: float, h: float, body: list[str]) -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w * 0.4:.0f}" height="{h * 0.4:.0f}">
<defs>
  <marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0,0 L10,5 L0,10 z" fill="#444"/>
  </marker>
</defs>
<rect width="100%" height="100%" fill="#ffffff"/>
{chr(10).join(body)}
</svg>
'''


def draw_table(
    d: dict,
    mapf,
    *,
    seg_w: float,
    cap_w: float,
    dot_r: float,
    with_balls: bool,
    ball_xy: tuple[float, float] | None = None,
) -> list[str]:
    """把台面画到给定坐标映射里（`mapf(x, z) -> (px, py)`，x/z 单位米）。"""
    out: list[str] = []
    hx, hz = d["hx"], d["hz"]
    x0, y0 = mapf(-hx, -hz)
    x1, y1 = mapf(hx, hz)
    out.append(f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{x1 - x0:.1f}" height="{y1 - y0:.1f}" fill="#eef7ee"/>')
    for ax, az, bx, bz in d["segs"]:
        pa, pb = mapf(ax, az), mapf(bx, bz)
        out.append(
            f'<line x1="{pa[0]:.2f}" y1="{pa[1]:.2f}" x2="{pb[0]:.2f}" y2="{pb[1]:.2f}" '
            f'stroke="#2f7d32" stroke-width="{seg_w:.1f}" stroke-linecap="round"/>'
        )
    for p in d["pockets"]:
        pc = mapf(p["x"], p["z"])
        r_mm = d["capture"] * MM
        # 捕获圆按「米 → 画布」的比例换算半径
        r_px = abs(mapf(d["capture"], 0)[0] - mapf(0, 0)[0])
        out.append(
            f'<circle cx="{pc[0]:.1f}" cy="{pc[1]:.1f}" r="{r_px:.1f}" fill="none" stroke="#d98a00" '
            f'stroke-width="{cap_w:.1f}" stroke-dasharray="{cap_w * 5:.0f} {cap_w * 3.5:.0f}"/>'
        )
        out.append(f'<circle cx="{pc[0]:.1f}" cy="{pc[1]:.1f}" r="{dot_r:.1f}" fill="#d98a00"/>')
    if with_balls and ball_xy:
        bx, bz = ball_xy
        for off, fill in [(0.0, "#fbfbf6"), (0.075, "#c62828")]:
            pc = mapf(bx + off, bz)
            r_px = abs(mapf(d["ball_r"], 0)[0] - mapf(0, 0)[0])
            out.append(f'<circle cx="{pc[0]:.1f}" cy="{pc[1]:.1f}" r="{r_px:.1f}" fill="{fill}" stroke="#222" stroke-width="{seg_w * 0.3:.1f}"/>')
    return out


def main() -> int:
    d = load_data()
    hx, hz, ball_r, capture = d["hx"], d["hz"], d["ball_r"], d["capture"]
    long_mm, short_mm, ball_mm = 2 * hx * MM, 2 * hz * MM, 2 * ball_r * MM

    # ================= 图 1：整张台 =================
    W, H = 4300.0, 2400.0
    tcx, tcy = 2150.0, 1250.0
    s = 0.62  # 1 m = 620 画布单位

    def T(x: float, z: float) -> tuple[float, float]:
        return (tcx + x * MM * s / 1000 * 1000 / MM * 1.0, tcy + z * MM * s / 1000 * 1000 / MM * 1.0)

    # 上面那行等价于 (tcx + x*1000*s, tcy + z*1000*s)，写清楚避免误解：
    def T(x: float, z: float) -> tuple[float, float]:  # type: ignore[misc]
        return (tcx + x * 1000.0 * s, tcy + z * 1000.0 * s)

    body: list[str] = []
    body += draw_table(d, T, seg_w=11, cap_w=4, dot_r=7, with_balls=True, ball_xy=(-hx * 0.5, -hz * 0.42))

    x0, y0 = T(-hx, -hz)
    x1, y1 = T(hx, hz)
    dim_y = y1 + 110
    body.append(f'<line x1="{x0:.1f}" y1="{dim_y:.1f}" x2="{x1:.1f}" y2="{dim_y:.1f}" stroke="#444" stroke-width="3" marker-start="url(#a)" marker-end="url(#a)"/>')
    body.append(f'<text x="{tcx:.1f}" y="{dim_y + 58:.1f}" font-size="58" text-anchor="middle" fill="#222">长边 {long_mm:.0f} mm（台呢碰撞面）</text>')
    dim_x = x0 - 100
    body.append(f'<line x1="{dim_x:.1f}" y1="{y0:.1f}" x2="{dim_x:.1f}" y2="{y1:.1f}" stroke="#444" stroke-width="3" marker-start="url(#a)" marker-end="url(#a)"/>')
    body.append(f'<text x="{dim_x - 24:.1f}" y="{tcy:.1f}" font-size="58" text-anchor="middle" fill="#222" transform="rotate(-90 {dim_x - 24:.1f} {tcy:.1f})">短边 {short_mm:.0f} mm</text>')
    body.append(f'<text x="{tcx:.1f}" y="{y0 - 140:.1f}" font-size="50" text-anchor="middle" fill="#222">球 Ø{ball_mm:.1f} mm（真实比例，两个圆即两颗球）</text>')

    sby = y1 + 230
    body.append(f'<line x1="{x0:.1f}" y1="{sby:.1f}" x2="{x0 + 500 * s:.1f}" y2="{sby:.1f}" stroke="#222" stroke-width="8"/>')
    body.append(f'<text x="{x0 + 500 * s + 18:.1f}" y="{sby + 18:.1f}" font-size="48" fill="#222">500 mm</text>')

    body.append(f'<text x="{tcx:.1f}" y="90" font-size="74" text-anchor="middle" fill="#111">PCOL 复刻 · 球桌与球的物理俯视图（纯结构，无材质）</text>')

    legend = [
        ("#eef7ee", "台呢碰撞面（ground 组：一整个矩形，没有袋口开孔）"),
        ("#2f7d32", "库边鼻面：54 段折线（含袋口斜切面）"),
        ("#d98a00", f"袋口捕获半径 {capture * MM:.0f} mm（落袋判定用，不是几何开孔）"),
        ("#222", f"球 Ø {ball_mm:.1f} mm（与真实斯诺克球同尺寸）"),
    ]
    for i, (color, text) in enumerate(legend):
        yy = 170 + i * 58
        body.append(f'<rect x="56" y="{yy - 24:.1f}" width="38" height="20" fill="{color}" stroke="#555" stroke-width="2"/>')
        body.append(f'<text x="108" y="{yy:.1f}" font-size="46" fill="#222">{text}</text>')

    facts = [
        ("台呢（碰撞面）", f"{long_mm:.0f} × {short_mm:.0f} mm"),
        ("球", f"Ø {ball_mm:.1f} mm（R {ball_r * MM:.2f} mm）"),
        ("袋口捕获半径", f"{capture * MM:.0f} mm"),
        ("球径 / 捕获半径", f"{ball_mm / (capture * MM):.2f}"),
        ("真实参考嘴宽", "角袋 ≈86 · 中袋 ≈104 mm"),
        ("球径 / 角袋嘴", f"{ball_mm / 86:.2f}"),
        ("球径 / 中袋嘴", f"{ball_mm / 104:.2f}"),
    ]
    fx, fy = 56.0, 730.0
    body.append(f'<rect x="{fx - 18:.1f}" y="{fy - 48:.1f}" width="940" height="{len(facts) * 50 + 34}" fill="#fafafa" stroke="#888" stroke-width="3"/>')
    for i, (k, v) in enumerate(facts):
        yy = fy + i * 50
        body.append(f'<text x="{fx:.1f}" y="{yy:.1f}" font-size="40" fill="#555">{k}</text>')
        body.append(f'<text x="{fx + 390:.1f}" y="{yy:.1f}" font-size="40" fill="#111">{v}</text>')

    out1 = ROOT / "docs/figs/table-topdown.svg"
    out1.parent.mkdir(parents=True, exist_ok=True)
    out1.write_text(svg_wrap(W, H, body), encoding="utf-8")
    print(f"[ok] {out1}")

    # ================= 图 2：袋口放大（两个独立面板）=================
    PW, PH = 3600.0, 1500.0
    zbody: list[str] = []
    zbody.append(f'<text x="{PW / 2:.1f}" y="90" font-size="70" text-anchor="middle" fill="#111">袋口放大（真实库边鼻面 + 真实大小球）</text>')

    panels = [
        ("角袋（右上，中心 x=1.713 / z=0.897）", (1.713, 0.897), 0.13, 900.0),
        ("中袋（上，中心 x=0 / z=1.005）", (0.0, 1.005), 0.13, 2450.0),
    ]
    for label, (px, pz), half, ox in panels:
        s2 = 480.0 / (half * 1000.0)  # 半窗 half 米 ⇒ 480 单位

        def Z(x: float, z: float, px=px, pz=pz, ox=ox, s2=s2) -> tuple[float, float]:
            return (ox + (x - px) * 1000.0 * s2, 800.0 + (z - pz) * 1000.0 * s2)

        clip_id = f"zc{int(ox)}"
        zbody.append(f'<clipPath id="{clip_id}"><rect x="{ox - 480:.1f}" y="320" width="960" height="960"/></clipPath>')
        zbody.append(f'<g clip-path="url(#{clip_id})">')
        zbody += draw_table(d, Z, seg_w=14, cap_w=5, dot_r=9, with_balls=False)
        # 一颗紧贴库边的球（真实大小）：放在角袋左下方 / 中袋左侧
        bx = px - 0.075
        bz = pz - 0.075
        pc = Z(bx, bz)
        r_px = abs(Z(px + ball_r, pz)[0] - Z(px, pz)[0])
        zbody.append(f'<circle cx="{pc[0]:.1f}" cy="{pc[1]:.1f}" r="{r_px:.1f}" fill="#fbfbf6" stroke="#222" stroke-width="4"/>')
        zbody.append("</g>")
        zbody.append(f'<rect x="{ox - 480:.1f}" y="320" width="960" height="960" fill="none" stroke="#777" stroke-width="4"/>')
        zbody.append(f'<text x="{ox:.1f}" y="280" font-size="52" text-anchor="middle" fill="#222">{label}</text>')
        zbody.append(f'<text x="{ox:.1f}" y="1340" font-size="42" text-anchor="middle" fill="#555">半窗 {half * 1000:.0f} mm · 球 Ø{2 * ball_r * 1000:.1f} mm</text>')

    out2 = ROOT / "docs/figs/pocket-zoom.svg"
    out2.write_text(svg_wrap(PW, PH, zbody), encoding="utf-8")
    print(f"[ok] {out2}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
