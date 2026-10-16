#!/usr/bin/env python3
"""活靶探针：原版线上 PCOL 的 `Simulator.predict` 在「母球瞄袋口」时返回什么。

用途：定位复刻版「瞄袋口出现母球反射轨迹（V 形）」的差异来源。
对比量：impactOccured / hasImpactTarget / p1 / cue / cueVSq / impactV1，
以及**逐步路径**（球是否在预测期被停用、停在多深）。

方法沿用 tools/orig_phys_probe.py（CDP 抠 __webpack_require__ + queryObjects 拿活实例），
实验主体同样整段在单次同步 evaluate 内完成。

只读原版页面：不改写原版任何状态（实验后还原球位）。
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

from orig_phys_probe import (
    FIND_CLASSES,
    RESOLVE,
    acquire_require,
    build_patch,
    enter_game,
    place_cue_ball,
    wait_load,
)
from playwright.sync_api import sync_playwright

DEFAULT_URL = "http://www.heyzxz.me/pcol/"
DEFAULT_OUT = ".smoke-out/_orig-predict-pocket.json"

# 实验主体：母球 (0,0) 瞄 +Z 中袋 (0,1.005)；再瞄右下角袋。
# 第一次 predict 拿 ctx 身份，第二次（打了 onStepped 记录桩）跑正式数据采集。
EXPERIMENT = r"""
(spec) => {
  const P = globalThis.__PCOL;
  const W = P.world;
  const sim = P.sim;
  const balls = W.balls;
  const cue = balls[0];
  const R = cue.radius;
  const ySpot = cue.position.y;
  const out = { cases: [], errors: [] };

  const snap = balls.map(b => ({ p: [b.position.x, b.position.y, b.position.z], active: b.active }));
  const posOf = (b) => [b.position.x, b.position.y, b.position.z];

  const strokeSpdOf = (pw) => (0.5 + 11 * pw) * (3.2 + 6 * pw);
  const tipR = (P.realStrokeVars && P.realStrokeVars[7]) || 0.01;

  function clearOthers() {
    for (let i = 1; i < balls.length; i++) {
      try { W.inactivateBall(balls[i]); } catch (e) { /* noop */ }
    }
  }

  function varsFor(cuePos, dirRaw, pw) {
    const l = Math.hypot(dirRaw[0], dirRaw[2]) || 1;
    const d = [dirRaw[0] / l, 0, dirRaw[2] / l];
    const sp = strokeSpdOf(pw);
    return [
      cuePos[0] - d[0] * (R + tipR), ySpot, cuePos[2] - d[2] * (R + tipR),
      d[0], d[1], d[2], sp, tipR,
    ];
  }

  function runCase(cs) {
    clearOthers();
    cue.reset(0, ySpot, 0);
    cue.active = true;

    const vars = varsFor([0, ySpot, 0], cs.dir, cs.power);

    // 第一次：拿 ctx 对象身份 + 基线字段
    let ctx = null;
    try {
      W.accumulator = 0;
      ctx = sim.predict(vars, 1.6);
    } catch (e) {
      out.errors.push(cs.id + ' first predict: ' + String(e).slice(0, 200));
      return;
    }
    const base = {
      impactOccured: ctx.impactOccured, hasImpactTarget: ctx.hasImpactTarget,
      p0: [ctx.p0.x, ctx.p0.y, ctx.p0.z], p1: [ctx.p1.x, ctx.p1.y, ctx.p1.z],
      cue: [ctx.cue.x, ctx.cue.y, ctx.cue.z],
      impactV1: [ctx.impactV1.x, ctx.impactV1.y, ctx.impactV1.z],
      cueVSq: ctx.cueVSq, targetVSq: ctx.targetVSq, targetNumber: ctx.targetNumber,
    };

    // 第二次：给 ctx.onStepped / world.inactivateBall 打记录桩
    const path = [];
    const inacts = [];
    const origStep = ctx.onStepped.bind(ctx);
    ctx.onStepped = function () {
      const d = origStep();
      path.push({
        p: posOf(cue), active: !!cue.active,
        v: [cue.v.x, cue.v.y, cue.v.z],
        motion: (typeof cue.getMotion === 'function') ? cue.getMotion() : null,
      });
      return d;
    };
    const origInact = W.inactivateBall.bind(W);
    W.inactivateBall = function (b) {
      inacts.push({ n: b.number, p: posOf(b) });
      return origInact(b);
    };
    let second = null;
    try {
      clearOthers();
      cue.reset(0, ySpot, 0);
      cue.active = true;
      W.accumulator = 0;
      const ctx2 = sim.predict(vars, 1.6);
      second = {
        sameCtx: ctx2 === ctx,
        impactOccured: ctx2.impactOccured, hasImpactTarget: ctx2.hasImpactTarget,
        p0: [ctx2.p0.x, ctx2.p0.y, ctx2.p0.z], p1: [ctx2.p1.x, ctx2.p1.y, ctx2.p1.z],
        cue: [ctx2.cue.x, ctx2.cue.y, ctx2.cue.z],
        impactV1: [ctx2.impactV1.x, ctx2.impactV1.y, ctx2.impactV1.z],
        cueVSq: ctx2.cueVSq, targetVSq: ctx2.targetVSq, targetNumber: ctx2.targetNumber,
      };
    } catch (e) {
      out.errors.push(cs.id + ' second predict: ' + String(e).slice(0, 200));
    }
    W.inactivateBall = origInact;
    ctx.onStepped = origStep;

    out.cases.push({
      id: cs.id, dir: cs.dir, power: cs.power, strokeSpd: strokeSpdOf(cs.power),
      lowestBoundY: W.lowestBoundY,
      base, second, path, inacts,
    });
  }

  try {
    for (const cs of spec.cases) runCase(cs);
  } finally {
    try {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        b.reset(snap[i].p[0], snap[i].p[1], snap[i].p[2]);
        b.active = snap[i].active;
      }
      W.reset();
      out.restored = true;
    } catch (e) { out.errors.push('restore: ' + String(e).slice(0, 200)); }
  }
  return out;
}
"""


def mag(v):
    return math.sqrt(sum(float(x) ** 2 for x in v)) if v else None


import math


def summarize(c: dict) -> dict:
    def r3(v):
        return [round(float(x), 6) for x in v] if v else None

    s2 = c.get("second") or {}
    path = c.get("path") or []
    o: dict[str, Any] = {
        "id": c["id"], "dir": c["dir"], "power": c["power"],
        "strokeSpd": c["strokeSpd"], "lowestBoundY": c.get("lowestBoundY"),
        "sameCtx": s2.get("sameCtx"),
        "impactOccured": s2.get("impactOccured"),
        "hasImpactTarget": s2.get("hasImpactTarget"),
        "p0": r3(s2.get("p0")), "p1": r3(s2.get("p1")), "cue": r3(s2.get("cue")),
        "impactV1": r3(s2.get("impactV1")),
        "cueVSq": s2.get("cueVSq"), "targetVSq": s2.get("targetVSq"),
        "inactivateCalls": c.get("inacts"),
        "nSteps": len(path),
    }
    if path:
        o["yMin"] = round(min(p["p"][1] for p in path), 6)
        o["lastActiveStep"] = next(
            (i for i in range(len(path) - 1, -1, -1) if path[i]["active"]), -1
        )
        # 关键摘要：每步 x,z + active（y 单独标出低于台面/0.6033 的步）
        o["path"] = [
            {
                "i": i, "x": round(p["p"][0], 4), "y": round(p["p"][1], 4),
                "z": round(p["p"][2], 4), "a": 1 if p["active"] else 0,
                "v": [round(float(x), 3) for x in p["v"]],
            }
            for i, p in enumerate(path)
        ]
    # seg[2]（母球撞后路线）会画成什么样：从 p1 指向 cue−p1
    if s2.get("p1") and s2.get("cue"):
        n = [s2["cue"][0] - s2["p1"][0], s2["cue"][2] - s2["p1"][2]]
        ln = math.hypot(n[0], n[1])
        o["seg2_dir_xz"] = [round(n[0] / ln, 6), round(n[1] / ln, 6)] if ln > 1e-12 else None
        o["seg2_backTowardTable"] = bool(ln > 1e-12 and n[1] * c["dir"][2] < 0)
    return o


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    log: list[str] = []
    report: dict[str, Any] = {"url": args.url, "t0": time.strftime("%Y-%m-%d %H:%M:%S")}

    spec = {
        "cases": [
            {"id": "middle-dead-on-p0.5", "dir": [0, 0, 1], "power": 0.5},
            {"id": "middle-dead-on-p0.75", "dir": [0, 0, 1], "power": 0.75},
            {"id": "corner-dead-on-p0.5", "dir": [1.713, 0, 0.897], "power": 0.5},
            {"id": "middle-off-center-p0.5", "dir": [0.03, 0, 1], "power": 0.5},
        ],
    }

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(120_000)

        wait_load(page, args.url, log)
        cdp = page.context.new_cdp_session(page)
        how = acquire_require(page, cdp, log)
        report["require_how"] = how
        if page.evaluate("() => typeof globalThis.__REQ") != "function":
            report["fatal"] = "拿不到 __webpack_require__"
            print(json.dumps(report, ensure_ascii=False, indent=1))
            return 2

        classes = page.evaluate(FIND_CLASSES)
        if not classes.get("sim"):
            report["fatal"] = f"找不到 Simulator 类: {classes.get('sim')}"
            print(json.dumps(report, ensure_ascii=False, indent=1))
            return 3

        sim_entry = classes["sim"][0]
        sim_expr = f"__REQ({sim_entry[0]}){sim_entry[1]}"
        report["patch"] = page.evaluate(build_patch([
            [sim_expr, "getBalls", "sim.getBalls"],
            [sim_expr, "step", "sim.step"],
        ]))

        enter_game(page, log)
        pick = None
        for _ in range(90):
            pick = page.evaluate(RESOLVE)
            if pick.get("envReady") and pick.get("nBalls", 0) > 0 and pick.get("nAwakened") == 0:
                break
            page.wait_for_timeout(1000)
        report["instances"] = pick
        if not pick.get("envReady"):
            report["fatal"] = "World 未就绪"
            print(json.dumps(report, ensure_ascii=False, indent=1))
            return 4

        place_cue_ball(page, log)
        # 等台面彻底静止
        for _ in range(60):
            nw = page.evaluate("() => (__PCOL.world ? __PCOL.world.nAwakened : -1)")
            if nw == 0:
                break
            page.wait_for_timeout(500)

        exp = page.evaluate(EXPERIMENT, spec)
        report["errors"] = exp.get("errors")
        report["restored"] = exp.get("restored")
        report["cases"] = [summarize(c) for c in exp.get("cases", [])]
        browser.close()

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))
    print(f"\n-> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
