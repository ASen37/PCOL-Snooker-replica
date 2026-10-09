#!/usr/bin/env python3
"""逐帧取证探针：「出杆后球杆是否被母球拖着走」。

## 要证明什么

主人实测：*「出杆后球杆还会向前跟随母球移动一段距离，然后会在一段时间后球杆会起来」*。
后半句（0.5 s 自动起身 + 球杆抬起）是**预期行为**；前半句是 bug。

本探针在**页面内用 `requestAnimationFrame`（逐帧，不是粗采样）**同时记录：

| 列 | 含义 | 来源 |
|---|---|---|
| `sx/sy/sz` | **球杆网格的世界位置**（= 原版手写世界矩阵的平移） | `mesh.getWorldMatrix().m[12..14]` |
| `cx/cy/cz` | **母球球心世界位置** | `localMatch.world.cueBall.position` |
| `lead` | 出杆动画的 `leadingSpace`（杆头相对触球点） | `view.stickLeadingSpace` |
| `strk` | 出杆动画是否还在播 | `view.stickStroking` |
| `pend` | 已按出杆、物理还没发杆 | `view.shotPending` |
| `phase` | 0 = READY，1 = SIMULATING | `localMatch.phase` |
| `ratio` | STAND ↔ AIM 过渡比例（0 = 杆已收起） | `fpc.aimTransition` |

## 判据

- **物理发杆那一帧** = 第一帧 `phase == 1`（或母球首次离开初始位置）。
- **球杆不再跟球** = 从物理发杆到母球停稳，`sx` 的**总位移**远小于 `cx` 的总位移
  （修复前两者应当近似 1:1 —— `render()` 里 `aimX = pose.cue.x + fx * back`）。
- 另外报告 `Δsx` 与 `Δcx` 的**皮尔逊相关系数**：≈1 表示「被拖着走」，≈0 表示无关。

用法：
    uv run python tools/stick_follow_probe.py --label before
    uv run python tools/stick_follow_probe.py --label after
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

try:
    from playwright.sync_api import Error as PWError
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None


READY = """
() => {
  const h = globalThis.__pcol;
  return Boolean(h && h.view && h.api && h.view.viewState === 4);
}
"""

# 页面内采样器：每帧记一行，直到「球停稳且球杆动画结束」或超时。
START_SAMPLER = """
() => {
  const h = globalThis.__pcol;
  const view = h.view;
  const rows = [];
  const state = { done: false, timedOut: false };
  globalThis.__stickProbe = { rows, state };
  const t0 = performance.now();
  const deadlineMs = %(deadline)d;
  const settleAfterMs = %(settle)d;
  const sample = () => {
    const mesh = view.stickHandle ? view.stickHandle.mesh : null;
    const cue = view.localMatch && view.localMatch.world ? view.localMatch.world.cueBall : null;
    const fpc = view.firstPersonController;
    if (mesh) mesh.computeWorldMatrix(true);
    const m = mesh ? mesh.getWorldMatrix().m : null;
    const el = performance.now() - t0;
    rows.push({
      t: Math.round(el * 100) / 100,
      vis: mesh ? mesh.isVisible : null,
      sx: m ? Math.round(m[12] * 1e6) / 1e6 : null,
      sy: m ? Math.round(m[13] * 1e6) / 1e6 : null,
      sz: m ? Math.round(m[14] * 1e6) / 1e6 : null,
      cx: cue ? Math.round(cue.position.x * 1e6) / 1e6 : null,
      cy: cue ? Math.round(cue.position.y * 1e6) / 1e6 : null,
      cz: cue ? Math.round(cue.position.z * 1e6) / 1e6 : null,
      // dx = 球杆世界 x − 母球 x。修复前它恒为 restLead − (R+tipR) = −0.04625
      // （`render()` 的 `aimX = cue.x + fx * back` 在水平瞄准时 fx = 1），
      // 也就是「球杆位置 = 母球位置 + 常数」——被拖着的代数指纹。
      dx: m && cue ? Math.round((m[12] - cue.position.x) * 1e6) / 1e6 : null,
      lead: Math.round(view.stickLeadingSpace * 1e5) / 1e5,
      strk: view.stickStroking,
      pend: view.shotPending,
      phase: view.localMatch ? view.localMatch.phase : -1,
      ratio: fpc && fpc.aimTransition !== undefined
        ? Math.round(fpc.aimTransition * 1e4) / 1e4 : null,
    });
    const settled = view.localMatch && view.localMatch.phase === 0 && !view.stickStroking;
    if (el >= deadlineMs || (el >= settleAfterMs && settled)) {
      state.timedOut = el >= deadlineMs;
      state.done = true;
      return;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  return true;
}
"""


def pearson(xs: list[float], ys: list[float]) -> float | None:
    """皮尔逊相关系数（样本太少或零方差时返回 None）"""
    n = len(xs)
    if n < 3:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    sxx = sum((a - mx) ** 2 for a in xs)
    syy = sum((b - my) ** 2 for b in ys)
    if sxx <= 0 or syy <= 0:
        return None
    return sxy / math.sqrt(sxx * syy)


def main() -> int:
    ap = argparse.ArgumentParser(description="逐帧取证：出杆后球杆是否跟着母球走")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--label", default="run", help="输出文件名后缀（before / after）")
    ap.add_argument("--power", type=float, default=0.5, help="力度 0..1")
    ap.add_argument("--deadline", type=float, default=40.0, help="采样硬超时（秒）")
    ap.add_argument("--settle", type=float, default=3.0, help="最早可判定停稳的时间（秒）")
    ap.add_argument("--aim-yaw", type=float, default=0.0, help="瞄准角（弧度；0 = +X 正对红球堆）")
    ap.add_argument("--width", type=int, default=640, help="视口宽（越小渲染越快、rAF 帧率越高）")
    ap.add_argument("--height", type=int, default=360, help="视口高")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, Any]] = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=True,
            # headless 下 rAF 由合成器驱动；关掉后台节流，尽量贴近真机帧率
            args=[
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
                "--disable-backgrounding-occluded-windows",
            ],
        )
        page = browser.new_page(viewport={"width": args.width, "height": args.height})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)[:300]))

        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        page.wait_for_timeout(1500)

        page.click("#render-canvas")
        page.keyboard.press("w")  # 站立 → 瞄准
        page.wait_for_timeout(1700)  # 过渡 1.2 s
        page.evaluate(f"() => globalThis.__pcol.api.setAimYaw({args.aim_yaw})")
        page.evaluate(f"() => globalThis.__pcol.api.setPower({args.power})")
        page.wait_for_timeout(300)

        pre = page.evaluate(
            "() => { const h = globalThis.__pcol; return {"
            "  lead: h.api.strokeState(),"
            "  aiming: h.view.firstPersonController.isAiming,"
            "  cue: h.view.localMatch.world.cueBall.position }; }"
        )
        print("=" * 78)
        print(f"出杆前：leadingSpace = {pre['lead']['leadingSpace']}  aiming = {pre['aiming']}")
        print(f"        母球 = ({pre['cue']['x']:.6f}, {pre['cue']['y']:.6f}, {pre['cue']['z']:.6f})")

        sampler = START_SAMPLER % {
            "deadline": int(args.deadline * 1000),
            "settle": int(args.settle * 1000),
        }
        page.evaluate(sampler)
        t0 = time.time()
        page.keyboard.press("Space")
        print("已按 Space，开始逐帧采样（requestAnimationFrame）…")
        try:
            page.wait_for_function("() => globalThis.__stickProbe.state.done", timeout=(args.deadline + 20) * 1000)
        except PWError:
            print("⚠️ 采样等待超时（仍在取回已完成的行）")
        rows = page.evaluate("() => globalThis.__stickProbe.rows")
        timed_out = page.evaluate("() => globalThis.__stickProbe.state.timedOut")
        print(f"采样结束：{len(rows)} 帧，耗时 {time.time() - t0:.1f}s，硬超时={timed_out}")
        browser.close()

    if not rows:
        print("❌ 没有采到任何帧")
        return 2

    # ---- 落盘 CSV（原始逐帧数据）----
    csv_path = out_dir / f"stick-follow-{args.label}.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    # ---- 关键帧定位 ----
    cue0 = (rows[0]["cx"], rows[0]["cy"], rows[0]["cz"])
    fire = next((i for i, r in enumerate(rows) if r["phase"] == 1), None)
    if fire is None:
        fire = next(
            (i for i, r in enumerate(rows) if r["cx"] is not None and abs(r["cx"] - cue0[0]) > 1e-4),
            None,
        )
    stop = next((i for i, r in enumerate(rows) if fire is not None and i > fire and r["phase"] == 0), len(rows) - 1)
    anim_end = next((i for i, r in enumerate(rows) if fire is not None and i > fire and not r["strk"]), None)
    hide = next((i for i, r in enumerate(rows) if r["vis"] is False), None)

    print()
    print("=" * 78)
    print("① 关键帧（帧号 = 采样序号，rAF 一帧一行）")
    print("=" * 78)
    print(f"  出杆前母球 = ({cue0[0]:.6f}, {cue0[1]:.6f}, {cue0[2]:.6f})")
    if fire is not None:
        print(f"  物理发杆帧            #{fire:4d}  t={rows[fire]['t']:.2f} ms  "
              f"（此帧 phase 首次 = 1，杆 sx={rows[fire]['sx']:.6f}）")
    if anim_end is not None:
        print(f"  出杆动画结束帧        #{anim_end:4d}  t={rows[anim_end]['t']:.2f} ms  "
              f"（stroking 首次 = false，杆 sx={rows[anim_end]['sx']:.6f}）")
    if hide is not None:
        print(f"  球杆首次不可见帧      #{hide:4d}  t={rows[hide]['t']:.2f} ms  "
              f"（stateRatio 归零 → 原版 `isVisible=false`）")
    print(f"  母球停稳（phase=0）帧 #{stop:4d}  t={rows[stop]['t']:.2f} ms  "
          f"（杆 sx={rows[stop]['sx']:.6f}）")

    # ---- 逐帧对照表（发杆 → 停稳，每 N 帧一行 + 事件帧）----
    if fire is not None:
        span = max(1, stop - fire)
        step = max(1, span // 24)
        print()
        print("=" * 78)
        print(f"② 逐帧对照（发杆 #{fire} → 停稳 #{stop}，共 {span} 帧；下表每 {step} 帧一行）")
        print("=" * 78)
        print("   帧号    t(ms)  vis  ratio   lead     杆sx        杆sy        杆sz      "
              "  母球cx      母球cz     dx=sx-cx   phase strk")
        for i in range(fire, stop + 1):
            if (i - fire) % step != 0 and i not in (stop, anim_end, hide):
                continue
            r = rows[i]
            print(
                f"  {i:5d} {r['t']:8.2f}  {str(r['vis']):5s} {r['ratio'] if r['ratio'] is not None else -1:6.3f} "
                f"{r['lead']:+.5f}  {r['sx']:+.6f}  {r['sy']:+.6f}  {r['sz']:+.6f}  "
                f"{r['cx']:+.6f}  {r['cz']:+.6f}  {r['dx']:+.6f}   {r['phase']:4d} {str(r['strk']):5s}"
            )
    else:
        print("⚠️ 没找到物理发杆帧")

    # ---- 判据统计 ----
    print()
    print("=" * 78)
    print("③ 判据：球杆位移 vs 母球位移（物理发杆 → 母球停稳）")
    print("=" * 78)
    if fire is None:
        print("  无法统计（没有发杆帧）")
    else:
        seg = rows[fire : stop + 1]
        sx0, sx1 = seg[0]["sx"], seg[-1]["sx"]
        cx0, cx1 = seg[0]["cx"], seg[-1]["cx"]
        print(f"  球杆 sx：{sx0:+.6f} → {sx1:+.6f}   Δ = {sx1 - sx0:+.6f} m")
        print(f"  母球 cx：{cx0:+.6f} → {cx1:+.6f}   Δ = {cx1 - cx0:+.6f} m")
        print(f"  母球 cz：{seg[0]['cz']:+.6f} → {seg[-1]['cz']:+.6f}   "
              f"Δ = {seg[-1]['cz'] - seg[0]['cz']:+.6f} m")

        d_sx = [seg[i]["sx"] - seg[i - 1]["sx"] for i in range(1, len(seg))]
        d_cx = [seg[i]["cx"] - seg[i - 1]["cx"] for i in range(1, len(seg))]
        r_x = pearson(d_sx, d_cx)
        print(f"  相关系数 corr(Δ杆sx, Δ母球cx) = "
              f"{'n/a' if r_x is None else f'{r_x:+.4f}'}"
              f"   （≈ +1 = 球杆被母球拖着走；≈ 0 = 无关）")

        # 动画结束之后（杆不再做送杆动画）这一段最有说服力：
        tail_start = anim_end if anim_end is not None else fire
        tail = rows[tail_start : stop + 1]
        if len(tail) > 2:
            t_sx = [tail[i]["sx"] - tail[i - 1]["sx"] for i in range(1, len(tail))]
            t_cx = [tail[i]["cx"] - tail[i - 1]["cx"] for i in range(1, len(tail))]
            r_tail = pearson(t_sx, t_cx)
            moved_frames = sum(1 for d in t_sx if abs(d) > 1e-6)
            print()
            print(f"  动画结束帧 #{tail_start} → 停稳帧 #{stop}（共 {len(tail)} 帧，"
                  f"母球总位移 {tail[-1]['cx'] - tail[0]['cx']:+.4f} m）")
            print(f"    球杆 sx 总位移 = {tail[-1]['sx'] - tail[0]['sx']:+.6f} m")
            print(f"    球杆位置发生变化的帧数 = {moved_frames} / {len(tail)}")
            print(f"    相关系数 corr(Δ杆sx, Δ母球cx) = "
                  f"{'n/a' if r_tail is None else f'{r_tail:+.4f}'}")

        # 母球静止而球杆仍在动的帧数（反向检查：动画期间球杆该动就动）
        still_jitter = 0
        for i in range(1, len(seg)):
            if abs(seg[i]["cx"] - seg[i - 1]["cx"]) < 1e-9 and abs(seg[i]["sx"] - seg[i - 1]["sx"]) > 1e-6:
                still_jitter += 1
        print(f"  母球静止但球杆仍在动的帧数 = {still_jitter}（这些是动画/抬杆造成的，属预期）")

        # ---- 铁证：Δ杆sx 与 Δ母球cx 逐位相同的连续帧对 ----
        #
        # 「球杆被母球拖着走」的代数指纹是 `sx − cx = 常数`
        # （`render()` 里 `aimX = cue.x + fx * back`，水平瞄准时 fx = 1）。
        # 于是相邻两帧的位移会**逐位相同**；而球杆自己的送杆动画
        # 总位移只有 `distance_s3 ≤ 0.24 m`，不可能凑出同样的数。
        twins: list[tuple[int, int, float, float]] = []
        for i in range(1, len(seg)):
            d_s = seg[i]["sx"] - seg[i - 1]["sx"]
            d_c = seg[i]["cx"] - seg[i - 1]["cx"]
            if abs(d_s) > 1e-6 and abs(d_s - d_c) < 1e-9:
                twins.append((fire + i - 1, fire + i, d_s, d_c))
        print()
        print(f"  ❗ Δ杆sx 与 Δ母球cx **逐位相同**（|差| < 1e-9）的帧对：{len(twins)} 个")
        for a, b, d_s, d_c in twins:
            print(f"     帧 #{a} → #{b}：Δ杆sx = {d_s:+.6f}，Δ母球cx = {d_c:+.6f}"
                  f"（完全相同 → 这一帧里球杆纯粹是母球的平移副本）")

    # ---- 末段原始帧（球停前后各 5 帧）----
    print()
    print("=" * 78)
    print("④ 原始尾部帧（停稳前后各 5 帧，逐帧原文）")
    print("=" * 78)
    for r in rows[max(0, stop - 5) : stop + 6]:
        print("  " + json.dumps(r, ensure_ascii=False))

    if errors:
        print()
        print(f"⚠️ 页面异常：{errors}")

    print()
    print(f"逐帧原始数据已写入 {csv_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
