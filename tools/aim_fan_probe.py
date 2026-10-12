#!/usr/bin/env python3
"""**瞄准辅助「目标球轨迹范围（扇形）」的可见性与连续性探针**。

## 它守的是什么

主人 2026-11 报的现象：**有些角度目标球的轨迹范围不显示，而且范围跳变很明显**。

根因（已修，见 `PredictionCtx.onPredictionEnd`）：`Body.vSq` 是**缓存**，
只在 `updateDerived()`/`updateVProps()` 里刷新；而预测循环的退出条件是
`cueBall.getMotion() > 1`。**小切角**（切角 4.9°~17°）时母球把动能几乎全给目标球、
自己当场慢下来 ⇒ 循环在撞击那一步就跑完 ⇒ 目标球的速度只被求解器写进 `v`、
**缓存 `vSq` 还停在 0** ⇒ 第 [4] 段长度塌成 0 ≤ `spacing` ⇒ **扇形整段消失**。

## 怎么用

```bash
uv run python tools/aim_fan_probe.py            # 扫一圈（1440 个角度）
uv run python tools/aim_fan_probe.py --n 360    # 粗扫
```

需要 dev server 在跑（默认 <http://127.0.0.1:5173/>）。

## 两个判据

| 判据 | 阈值 |
|---|---|
| **可见性**：凡是撞到球的角度，第 [4] 段都必须可见 | `不可见 == 0` |
| **连续性**：相邻角度的远端半宽跳变 | 报告分位数（**已知残留**见下） |

⚠️ **已知残留（不是本探针能修的）**：在固定步长 + 高速母球下，CCD 决定的撞击落点
会有**真实的物理不连续** —— 实测在 `yaw ≈ 0.0935977764` 处宽度只有 **7.6e-10 rad**
（比鼠标能分辨的角步长小 5 个数量级），但跨过去 `targetVSq` 会从 1.51 跳到 2.88，
远端半宽随之跳约 200 mm。它在真实操作里表现为「扫过某个角度时扇形宽度突然变一下」。
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path("tools/.smoke-out")
READY = ("() => { const e = document.querySelector('#boot-status');"
         " return !e || e.classList.contains('hidden') || e.classList.contains('error'); }")

JS = r"""
(a) => {
  const h = globalThis.__pcol;
  const view = h.view, api = h.api;
  const match = view.match, fpc = view.firstPersonController;
  if (!match || !fpc) return { err: '页面还没进局（__pcol.view.match 不存在）' };
  const R = view.ballRadius ?? 0.02625;
  const out = [];
  for (const yaw of a.yaws) {
    api.setAimYaw(yaw);
    const pred = match.predict(fpc.shotParams());
    const rec = {
      yaw: Number(yaw.toFixed(9)),
      hasTarget: pred.hasImpactTarget,
      targetNumber: pred.targetNumber,
      targetVSq: Number(pred.targetVSq.toFixed(6)),
      cueVSq: Number(pred.cueVSq.toFixed(6)),
      stepAtImpact: pred.stepAtImpact, stepsRun: pred.stepsRun,
    };
    rec.trail = Math.min(0.5 * pred.targetVSq, 0.4);
    rec.visible = rec.hasTarget && rec.trail > R;
    if (pred.hasImpactTarget) {
      const n0 = pred.p1.x - pred.p0.x, r0 = pred.p1.z - pred.p0.z;
      const l0 = Math.hypot(n0, r0);
      const n1 = pred.target.x - pred.p2.x, r1 = pred.target.z - pred.p2.z;
      const l1 = Math.hypot(n1, r1);
      if (l0 > 1e-9 && l1 > 1e-9) {
        rec.open = 1 - ((n0 / l0) * (n1 / l1) + (r0 / l0) * (r1 / l1));
        const width = 2 * R, distance = rec.trail - R;
        rec.farHalf = width / 2 + Math.max((distance - width) * rec.open * 2.8, 0);
        rec.dir = [n1 / l1, r1 / l1];
      }
    }
    out.push(rec);
  }
  return { rows: out, R };
}
"""


def main() -> int:
    ap = argparse.ArgumentParser(description="瞄准辅助扇形探针")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--n", type=int, default=1440, help="扫描多少个瞄准角（等分 2π）")
    ap.add_argument("--out-json", default=str(OUT / "aim-fan.json"))
    args = ap.parse_args()

    n = args.n
    yaws = [(-math.pi + 2 * math.pi * i / n) for i in range(n)]
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(90_000)
        page.goto(args.url, wait_until="load", timeout=45_000)
        page.wait_for_function(READY, timeout=90_000)
        page.wait_for_timeout(2500)
        r = page.evaluate(JS, {"yaws": yaws})
        b.close()

    if r.get("err"):
        print("⚠️", r["err"])
        return 1
    rows, R = r["rows"], r["R"]
    Path(args.out_json).write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding="utf-8")

    hit = [x for x in rows if x["hasTarget"]]
    vis = [x for x in hit if x.get("visible")]
    print(f"扫描 {len(rows)} 个瞄准角（步长 {360 / n:.3f}°），球半径 R = {R}")
    print(f"  撞到球: {len(hit)}")
    print(f"  ★ 第[4]段不可见: {len(hit) - len(vis)}   （判据：必须为 0）")
    if hit:
        tv = sorted(x["targetVSq"] for x in hit)
        print(f"  targetVSq: min={tv[0]:.5f} 中位={tv[len(tv) // 2]:.5f} max={tv[-1]:.5f}"
              f"   0 值个数={sum(1 for v in tv if v == 0)}")
        edge = [x for x in hit if x["stepAtImpact"] == x["stepsRun"] and x["stepsRun"] > 0]
        print(f"  撞击落在最后一步（目标球会被积分 0 次）的角度: {len(edge)}")

    js = []
    for i in range(1, len(rows)):
        a, c = rows[i - 1], rows[i]
        if not (a["hasTarget"] and c["hasTarget"]):
            continue
        if a.get("farHalf") is None or c.get("farHalf") is None:
            continue
        dot = a["dir"][0] * c["dir"][0] + a["dir"][1] * c["dir"][1]
        ang = math.degrees(math.acos(max(-1.0, min(1.0, dot))))
        js.append((abs(c["farHalf"] - a["farHalf"]), ang, a["yaw"], a["targetNumber"]))
    if js:
        dw = sorted(j[0] for j in js)
        da = sorted(j[1] for j in js)
        print(f"\n相邻 {360 / n:.3f}° 的连续性（{len(js)} 对）：")
        print(f"  远端半宽 Δ: 中位={dw[len(dw) // 2] * 1000:.3f} mm  "
              f"P99={dw[int(len(dw) * 0.99)] * 1000:.3f} mm  最大={dw[-1] * 1000:.3f} mm")
        print(f"  方向夹角  : 中位={da[len(da) // 2]:.3f}°  "
              f"P99={da[int(len(da) * 0.99)]:.3f}°  最大={da[-1]:.3f}°")
        js.sort(reverse=True)
        print("  跳变最大的 5 对（**已知残留**：CCD 撞击落点的物理不连续）：")
        for d, ang, y, num in js[:5]:
            print(f"    yaw={y:+.6f}  球{num}  远端半宽 Δ={d * 1000:.2f} mm  方向转 {ang:.2f}°")
    print(f"\nJSON -> {args.out_json}")
    return 0 if len(hit) == len(vis) else 2


if __name__ == "__main__":
    raise SystemExit(main())
