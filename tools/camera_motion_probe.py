#!/usr/bin/env python3
"""第一人称相机的**逐帧运动**探针（正式工具，长期保留）。

它是「相机手感」这个子系统的**尺子**：把主人的主观描述（「自己会漂一小段」「瞬移没有过渡」）
变成可复算的数字。2026-11 用它钉死了两个真 bug：

| 用例 | 它量什么 | 修复前 → 修复后 |
|---|---|---|
| `stand-drift-repeat` | 反复「W 蹲下 → S 起身」时相机沿站立椭圆挪了多远 | 8 轮合计 **0.440093 m** → **0.000000 m** |
| `aim-enter` | 进瞄准那一刻的视角跳变，以及之后每帧的转动量 | 第 0 帧 **20.186°** → **3.540°**，前 5 帧由「一帧跳完」变成单调递减 |

用法：
    uv run python tools/camera_motion_probe.py --case stand-drift-repeat --cycles 8
    uv run python tools/camera_motion_probe.py --case aim-enter --drag 1500 --frames 120
    uv run python tools/camera_motion_probe.py --case stand-drift          # 单次往返

判据（修复后应长期成立）：
- `stand-drift-repeat`：**每一轮的「相机位移m」都是 0.000000**（含第 0 轮）；
- `aim-enter`：「前 5 帧」必须是**单调递减**的序列（一阶指数弹簧特征），
  不能出现 `[大, 0, 0, 0, 0]` 这种「一帧跳完」。

为什么用「页面内定步长 60 fps」而不是驱动真实事件：
    在意的量是「哪一帧动了多少」，而不是「真实事件什么时候来」。
    `fpc.update(1/60, cue)` 直接定步长推进，结果与渲染帧率**无关**、可重复，
    也不会因为并行改文件触发的 HMR 整页重载而读到半真半假的数据
    （`timeOrigin` 变了就整轮重试）。

⚠️ 本脚本只**读**页面上的 FPC 状态（`cameraDebug()` / `pose` / `currentAimYaw`），
   不写任何产品状态，所以可以安全地反复运行。
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

READY = "() => { const h = globalThis.__pcol; return Boolean(h && h.view && h.view.viewState === 4); }"

PAGE = r"""
(cfg) => {
  const h = globalThis.__pcol;
  if (!h || !h.view) return { error: 'no __pcol' };
  const fpc = h.view.firstPersonController;
  const cue = h.view.localMatch.cueBallState();
  if (!fpc || !cue) return { error: 'not ready' };

  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const snap = (f) => {
    const d = fpc.cameraDebug();
    const p = fpc.pose;
    return {
      f: f,
      eye: [r6(p.eye.x), r6(p.eye.y), r6(p.eye.z)],
      look: [r6(p.lookAt.x), r6(p.lookAt.y), r6(p.lookAt.z)],
      trackAngle: r6(d.trackAngle),
      lookTargetX: r6(d.lookTargetX), lookTargetZ: r6(d.lookTargetZ),
      lookCurrentX: r6(d.lookCurrentX), lookCurrentZ: r6(d.lookCurrentZ),
      stateRatio: r6(d.stateRatio),
      angularSpeed: r6(d.angularSpeed),
      orbitSpeed: r6(d.orbitSpeed),
      sideLook: r6(d.sideLook),
      lookDist: r6(d.lookDist),
      aiming: d.aiming,
      aimYaw: r6(fpc.currentAimYaw),
    };
  };
  const step = (n, out) => {
    for (let i = 0; i < n; i++) {
      fpc.update(1 / 60, cue);
      if (out) out.push(snap(out.length));
    }
  };

  // ---- 复位到进场姿态 ----
  fpc.setLocalState(0, true, cue);
  fpc.orbit(false, false);
  fpc.update(0, cue);
  fpc.resetLook();
  step(60);
  const enter = snap(-1);

  const out = { cue: { x: r6(cue.x), y: r6(cue.y), z: r6(cue.z) }, enter: enter };

  if (cfg.case === 'stand-drift') {
    // 转动视角（等价鼠标右拖 cfg.drag 像素），等弹簧走完
    fpc.moveLook(cfg.drag, 0);
    step(90);
    out.rotated = snap(-1);
    // 进瞄准，等姿态补间走完
    fpc.setLocalState(1, false, cue);
    step(120);
    out.aimed = snap(-1);
    // 起身，逐帧记录
    fpc.setLocalState(0, false, cue);
    out.rows = [];
    step(cfg.frames, out.rows);
  } else if (cfg.case === 'stand-drift-repeat') {
    // 转动视角
    fpc.moveLook(cfg.drag, 0);
    step(90);
    out.rotated = snap(-1);
    // 反复「进瞄准 → 起身」，看视角会不会一次一小段地漂
    out.cycles = [];
    out.rows = [];
    for (let c = 0; c < cfg.cycles; c++) {
      const before = snap(-1);
      fpc.setLocalState(1, false, cue);
      step(120);
      const aimed = snap(-1);
      fpc.setLocalState(0, false, cue);
      step(240);
      const after = snap(-1);
      out.cycles.push({ c: c, before: before, aimed: aimed, after: after });
    }
  } else {
    // 把母球移出视野（大幅度拖动）
    fpc.moveLook(cfg.drag, 0);
    step(150);
    out.rotated = snap(-1);
    // 进瞄准，逐帧记录
    fpc.setLocalState(1, false, cue);
    out.rows = [];
    step(cfg.frames, out.rows);
  }
  return out;
}
"""


def run_once(pw, url: str, case: str, drag: float, frames: int, cycles: int = 8):
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.goto(url, wait_until="domcontentloaded", timeout=30_000)
    page.wait_for_function(READY, timeout=60_000)
    # 等页面稳定（并行代理改文件会触发 HMR 整页重载）
    last, since = None, time.time()
    deadline = time.time() + 40
    while time.time() < deadline:
        cur = page.evaluate("() => performance.timeOrigin")
        now = time.time()
        if cur != last:
            last, since = cur, now
        elif now - since >= 2.0:
            break
        page.wait_for_timeout(200)
    res = page.evaluate(PAGE, {"case": case, "drag": drag, "frames": frames, "cycles": cycles})
    origin = page.evaluate("() => performance.timeOrigin")
    browser.close()
    return res, origin


def d3(a, b) -> float:
    return max(abs(a[i] - b[i]) for i in range(3))


def ang_between(a, b) -> float:
    va = [a[i] - b[i] for i in range(3)]
    return math.degrees(math.atan2(va[0], va[2]))


def show_stand_drift(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})")
    for label in ("enter", "rotated", "aimed"):
        s = res.get(label)
        if s:
            print(
                f"  {label:>8}: eye={fmt3(s['eye'])} look={fmt3(s['look'])} "
                f"trackAngle={s['trackAngle']:.6f} lookTgt=({s['lookTargetX']:.4f},{s['lookTargetZ']:.4f}) "
                f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f}) ratio={s['stateRatio']}"
            )
    rows = res["rows"]
    print(f"\n起身后逐帧（共 {len(rows)} 帧，只打印有变化的帧）：")
    print(f"  {'帧':>4} {'Δeye':>10} {'Δlook':>10} {'Δtrack':>10} {'stateRatio':>10} "
          f"{'lookCurX':>10} {'lookCurZ':>10} {'sideLook':>9}")
    prev = res["aimed"]
    still = 0
    for r in rows:
        de = d3(prev["eye"], r["eye"])
        dl = d3(prev["look"], r["look"])
        dt = abs(prev["trackAngle"] - r["trackAngle"])
        if de > 1e-6 or dl > 1e-6 or dt > 1e-6:
            print(
                f"  {r['f']:>4} {de:>10.6f} {dl:>10.6f} {dt:>10.6f} {r['stateRatio']:>10.4f} "
                f"{r['lookCurrentX']:>10.4f} {r['lookCurrentZ']:>10.4f} {r['sideLook']:>9.4f}"
            )
        else:
            still += 1
        prev = r
    tail = rows[100:]
    print(
        f"\n  第 100 帧之后：完全静止 {sum(1 for i, r in enumerate(tail) if i and d3(tail[i-1]['eye'], r['eye']) < 1e-9 and d3(tail[i-1]['look'], r['look']) < 1e-9)}/{len(tail)} 帧"
    )
    print(f"  全程完全静止帧数 = {still}/{len(rows)}")
    last = rows[-1]
    print(
        f"  最终 look = {fmt3(last['look'])}（台心 = (0, 0.93625, 0)）"
        f"  偏差 = {math.hypot(last['look'][0], last['look'][2]):.4f} m"
    )
    print(f"  最终 eye = {fmt3(last['eye'])}   trackAngle = {last['trackAngle']:.6f}")


def show_aim_enter(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})")
    for label in ("enter", "rotated"):
        s = res.get(label)
        print(
            f"  {label:>8}: eye={fmt3(s['eye'])} look={fmt3(s['look'])} "
            f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f}) ratio={s['stateRatio']}"
        )
    rows = res["rows"]
    print(f"\n进瞄准后逐帧（共 {len(rows)} 帧）：")
    print(f"  {'帧':>4} {'Δeye':>10} {'Δlook':>10} {'视角转动°':>10} {'stateRatio':>10} look")
    prev = res["rotated"]
    prevAng = None
    for r in rows:
        de = d3(prev["eye"], r["eye"])
        dl = d3(prev["look"], r["look"])
        # 视线方向的水平角变化（相机在动、注视点也在动，所以直接比视线方向）
        v = [r["look"][i] - r["eye"][i] for i in range(3)]
        a = math.degrees(math.atan2(v[0], v[2]))
        da = float("nan") if prevAng is None else abs((a - prevAng + 180) % 360 - 180)
        prevAng = a
        flag = ""
        if r["f"] < 12 or (da == da and da > 1.0):
            flag = " <<"
        print(
            f"  {r['f']:>4} {de:>10.6f} {dl:>10.6f} {da:>10.4f} {r['stateRatio']:>10.4f} "
            f"({r['look'][0]:.4f},{r['look'][2]:.4f}){flag}"
        )
        prev = r
    # 第一帧的视角跳变幅度 = 是否瞬移的判据
    first = rows[0]
    v = [first["look"][i] - first["eye"][i] for i in range(3)]
    a0 = math.degrees(math.atan2(v[0], v[2]))
    rv = [res["rotated"]["look"][i] - res["rotated"]["eye"][i] for i in range(3)]
    ar = math.degrees(math.atan2(rv[0], rv[2]))
    print(f"\n  进瞄准第 0 帧视角跳变 = {abs((a0 - ar + 180) % 360 - 180):.3f}°")
    steps = []
    prevAng = ar
    for r in rows:
        v = [r["look"][i] - r["eye"][i] for i in range(3)]
        a = math.degrees(math.atan2(v[0], v[2]))
        steps.append(abs((a - prevAng + 180) % 360 - 180))
        prevAng = a
    print(f"  单帧最大视角转动 = {max(steps):.3f}°   前 5 帧 = {[round(x, 3) for x in steps[:5]]}")


def fmt3(v):
    return "(" + ",".join(f"{x:.4f}" for x in v) + ")"


def show_repeat(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})  台心 = (0.0, 0.0)")
    s = res["rotated"]
    print(
        f"  转动视角后: eye={fmt3(s['eye'])} look={fmt3(s['look'])} track={s['trackAngle']:.6f} "
        f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f})"
    )
    print(
        f"\n  {'轮':>3} {'起身后track':>12} {'Δtrack':>10} {'相机位移m':>10} {'注视点':>24} "
        f"{'瞄准态eye':>26} {'瞄准yaw':>9}"
    )
    prev = res["rotated"]
    total = 0.0
    for cy in res["cycles"]:
        a = cy["after"]
        dtr = a["trackAngle"] - prev["trackAngle"]
        de = math.dist(prev["eye"], a["eye"])
        total += de
        print(
            f"  {cy['c']:>3} {a['trackAngle']:>12.6f} {dtr:>10.6f} {de:>10.6f} "
            f"({a['look'][0]:>8.4f},{a['look'][2]:>8.4f}) "
            f"({cy['aimed']['eye'][0]:>9.4f},{cy['aimed']['eye'][1]:>7.4f},{cy['aimed']['eye'][2]:>9.4f}) "
            f"{a['aimYaw']:>9.5f}"
        )
        prev = a
    print(f"\n  各轮相机位移合计 = {total:.6f} m")
    first = res["cycles"][0]["after"]
    last = res["cycles"][-1]["after"]
    print(f"  第 1 轮后 eye = {fmt3(first['eye'])}")
    print(f"  末  轮后 eye = {fmt3(last['eye'])}")
    print(
        f"  收敛判据：末轮 Δtrack = {last['trackAngle'] - res['cycles'][-2]['after']['trackAngle']:.6f} rad "
        f"（前一轮 {res['cycles'][1]['after']['trackAngle'] - res['cycles'][0]['after']['trackAngle']:.6f}）"
    )
    print(f"  注视点始终 = {fmt3(last['look'])}（是否 = 母球？）")


def main() -> int:
    ap = argparse.ArgumentParser(description="相机问题 1/2 逐帧探针")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--case", choices=["stand-drift", "stand-drift-repeat", "aim-enter"], required=True)
    ap.add_argument("--drag", type=float, default=None, help="拖动像素（默认 400 / 1500）")
    ap.add_argument("--frames", type=int, default=None)
    ap.add_argument("--cycles", type=int, default=8)
    ap.add_argument("--out", default="tools/.smoke-out")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    drag = args.drag if args.drag is not None else (400.0 if args.case != "aim-enter" else 1500.0)
    frames = args.frames if args.frames is not None else (360 if args.case == "stand-drift" else 150)

    res = None
    for attempt in range(1, 5):
        with sync_playwright() as pw:
            res, origin = run_once(pw, args.url, args.case, drag, frames, args.cycles)
        if res and (("rows" in res and len(res["rows"]) == frames) or ("cycles" in res and len(res["cycles"]) == args.cycles)):
            break
        print(f"⚠️ 第 {attempt} 次采样不完整（{res.get('error') if res else 'None'}），重试…")
    if not res or ("rows" not in res and "cycles" not in res):
        print(f"采样失败：{res}", file=sys.stderr)
        return 1

    path = out / f"drift-{args.case}.json"
    path.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")

    print("=" * 108)
    print(f"case = {args.case}   drag = {drag} px   frames = {frames}   cycles = {args.cycles}")
    print("=" * 108)
    if args.case == "stand-drift":
        show_stand_drift(res)
    elif args.case == "stand-drift-repeat":
        show_repeat(res)
    else:
        show_aim_enter(res)
    print(f"\n完整 JSON -> {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
