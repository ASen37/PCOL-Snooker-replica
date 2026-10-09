#!/usr/bin/env python3
"""本工程 FPC 专项取证（M4b 相机 / 球杆 / 瞄准线）。

对照 **原版线上实测** 验四件事：

1. **出杆后相机不跟母球**：页面内 50 ms 自采样 `camera.position` / `lockedTarget` /
   球杆世界矩阵 / 母球位置，出杆后等球停再比对；
2. **拖动转视角 = 平移注视点**：拖 N 像素 → `lockedTarget` 平移多少米
   （原版 `moveLookAt`：1 px = 0.0025 m，纵向 ×1.5）；
3. **球杆与相机视线对齐**：算「球杆局部 +X」与「相机 forward」的三维夹角与水平夹角
   （原版实测：水平 **0.000°**、三维 **12.977°**，后者纯粹来自「眼睛比球高 0.12 m」）；
4. **瞄准线**：截图 + 读出幽灵球 / 路线端点。

用法：
    uv run python tools/verify_fpc.py                 # 全部
    uv run python tools/verify_fpc.py --no-shot       # 跳过出杆段（快）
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

SNAPSHOT = """
() => {
  const h = globalThis.__pcol;
  const pose = h.api.cameraPose();
  const stick = h.api.stickMatrix();
  const fpc = h.view.firstPersonController;
  return {
    pose, stick,
    cue: h.api.physicsBallPositions()[0],
    fpc: h.input ? h.input.snapshot() : null,
    phase: h.api.phase(),
    hud: h.api.hudState(),
    aimAnchor: fpc ? { ...fpc.aimAnchorPoint } : null,
    stateRatio: fpc ? fpc.aimTransition : null,
  };
}
"""

# 页面内 50 ms 自采样（evaluate 往返在跑物理时会慢到几百 ms，必须放到页面里）
RECORDER = """
() => {
  window.__fpcRec = [];
  const h = globalThis.__pcol;
  window.__fpcTimer = setInterval(() => {
    const p = h.api.cameraPose();
    const s = h.api.stickMatrix();
    const cue = h.api.physicsBallPositions()[0];
    window.__fpcRec.push({
      t: Math.round(performance.now()),
      pos: p ? p.position : null,
      lt: p ? p.lookAt : null,
      cue: cue ? { x: cue.x, y: cue.y, z: cue.z } : null,
      sv: s ? s.visible : null,
      sx: s ? s.xAxis.map(v => Math.round(v * 10000) / 10000) : null,
      so: s ? s.translation.map(v => Math.round(v * 100000) / 100000) : null,
      lead: h.api.strokeState().leadingSpace,
      phase: h.api.phase(),
    });
  }, 50);
}
"""


def dist(a, b) -> float:
    return math.sqrt(sum((a[k] - b[k]) ** 2 for k in ("x", "y", "z")))


def sub(a, b):
    return [a[k] - b[k] for k in ("x", "y", "z")]


def norm(v):
    return math.sqrt(sum(x * x for x in v))


def angle(u, v) -> float:
    nu, nv = norm(u), norm(v)
    if nu < 1e-12 or nv < 1e-12:
        return float("nan")
    c = max(-1.0, min(1.0, sum(u[i] * v[i] for i in range(3)) / (nu * nv)))
    return math.degrees(math.acos(c))


def fmt(v, n=5):
    """把 `{x,y,z}` 或 `[x,y,z]` 统一成取整后的三元列表。"""
    if isinstance(v, dict):
        v = [v["x"], v["y"], v["z"]]
    return [round(float(x), n) for x in v]


def wait_aim(page, target: int, timeout_ms: int = 60_000) -> None:
    """等 STAND↔AIM 补间**真的**走完（`aimTransition === target`）。

    ⚠️ 这里**不能**用固定的 `page.wait_for_timeout` 代替。
    `stateTweenSeconds = 1.2 s` 的补间是**按 `dt` 累积**推进的，而每帧最多推进
    `8/72 = 11%`（`frames = clamp(dt * 60, 0, 8)` 的防大跳钳位）。headless 软件渲染
    只有 ~5 fps 时，墙钟 2 s 内补间根本走不完（实测按 `s` 之后 2 s，
    `aimTransition` 还停在 0.333 或 0.222）。

    不修这一步的后果：② 的「相机位置位移」会把**补间残余的漂移**记进去——
    同一个脚本在同一个提交上曾随机给出 `0.00000`（补间已走完）到 `0.48323 m`
    （补间还剩 1/3）的读数，看起来像「拖动把相机挪了半米」。

    取证脚本 `tools/_cam_drag_probe.py` 做了四组对照（稳态+拖动、补间后+拖动、
    补间中+拖动、补间中+**完全不碰鼠标**）：最后那组在残留 1/3 时同样得到
    **0.48323 m**，而它的注视点位移是 `0.00000` —— 证明那半米与拖动无关。
    """
    page.wait_for_function(
        f"() => globalThis.__pcol.view.firstPersonController.aimTransition === {target}",
        timeout=timeout_ms,
    )


def main() -> int:
    ap = argparse.ArgumentParser(description="本工程 FPC 专项取证")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--no-shot", action="store_true")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    report: dict = {}

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        page.wait_for_timeout(1200)
        page.click("#render-canvas")

        # ---------------------------------------------------------- 3. 球杆 vs 相机
        print("=" * 74)
        print("③ 瞄准态：球杆朝向 vs 相机视线")
        print("=" * 74)
        page.keyboard.press("w")
        page.wait_for_timeout(1800)
        # ⚠️ 补间走完才测量：否则 ③ 的球杆夹角会读到「半蹲下」的中间态
        #    （实测见过 stateRatio = 0.444 ⇒ 三维夹角 30.9° 而不是 12.977°）。
        wait_aim(page, 1)
        snap = page.evaluate(SNAPSHOT)
        fwd = sub(snap["pose"]["lookAt"], snap["pose"]["position"])
        sx = snap["stick"]["xAxis"]
        h_fwd = [fwd[0], 0.0, fwd[2]]
        h_sx = [sx[0], 0.0, sx[2]]
        a3 = angle(fwd, sx)
        ah = angle(h_fwd, h_sx)
        report["aimAlign"] = {
            "cameraPosition": fmt(snap["pose"]["position"], 6),
            "lockedTarget": fmt(snap["pose"]["lookAt"], 6),
            "stickXAxis": fmt(sx, 6),
            "stickTranslation": fmt(snap["stick"]["translation"], 6),
            "stickVisible": snap["stick"]["visible"],
            "angle3Ddeg": round(a3, 3),
            "angleHorizontalDeg": round(ah, 3),
            "cueBall": fmt(snap["cue"], 6),
            "aimAnchor": fmt(snap["aimAnchor"], 6),
            "stateRatio": snap["stateRatio"],
        }
        for k, v in report["aimAlign"].items():
            print(f"  {k:22s} = {v}")
        print(f"  → 球杆 +X 与相机 forward 的水平夹角 = {ah:.3f}°（原版实测 0.000°）")
        page.locator("#render-canvas").screenshot(path=str(out / "m4b-3-aim-stick.png"))
        page.screenshot(path=str(out / "m4b-4-aim-fullpage.png"))

        # ---------------------------------------------------------- 2. 拖动
        print()
        print("=" * 74)
        print("② 拖动 N 像素 → 注视点平移多少米（原版 moveLookAt：1px = 0.0025 m）")
        print("=" * 74)

        def drag(dx: float, dy: float, steps: int = 10) -> dict:
            before = page.evaluate("() => globalThis.__pcol.api.cameraPose()")
            page.mouse.move(640, 360)
            page.wait_for_timeout(150)
            page.mouse.down()
            for i in range(1, steps + 1):
                page.mouse.move(640 + dx * i / steps, 360 + dy * i / steps)
                page.wait_for_timeout(30)
            page.mouse.up()
            page.wait_for_timeout(400)
            after = page.evaluate("() => globalThis.__pcol.api.cameraPose()")
            return {"before": before, "after": after}

        # ⚠️ 瞄准态下拖动 = 侧向转头（`moveSideLookAt`），所以先站起来量「平移注视点」
        page.keyboard.press("s")
        page.wait_for_timeout(2000)
        # ⚠️ 必须等 STAND 补间真的走完：否则这一段采样窗口里相机还在从
        #    「瞄准眼」退回「站立轨道」，那半米漂移会被算成 cameraMoved。
        wait_aim(page, 0)
        d1 = drag(100, 0)
        dl = sub(d1["after"]["lookAt"], d1["before"]["lookAt"])
        dpos = sub(d1["after"]["position"], d1["before"]["position"])
        report["dragRight100Stand"] = {
            "lookAtBefore": fmt(d1["before"]["lookAt"], 6),
            "lookAtAfter": fmt(d1["after"]["lookAt"], 6),
            "lookAtDelta": fmt(dl, 6),
            "lookAtMoved": round(norm(dl), 6),
            "cameraMoved": round(norm(dpos), 6),
        }
        print(f"  横向拖 100 px：注视点位移 = {norm(dl):.5f} m   相机位置位移 = {norm(dpos):.5f} m")
        print(f"    原版公式期望 0.0025 × 100 = 0.25000 m")

        page.keyboard.press("r")
        page.wait_for_timeout(400)
        d2 = drag(0, 100)
        dl2 = sub(d2["after"]["lookAt"], d2["before"]["lookAt"])
        report["dragDown100Stand"] = {
            "lookAtDelta": fmt(dl2, 6),
            "lookAtMoved": round(norm(dl2), 6),
        }
        print(f"  纵向拖 100 px：注视点位移 = {norm(dl2):.5f} m")
        print(f"    原版公式期望 0.0025 × 100 × 1.5 = 0.37500 m")

        # ---------------------------------------------------------- 1. 出杆后相机
        if not args.no_shot:
            print()
            print("=" * 74)
            print("① 出杆后相机是否跟母球（页面内 50 ms 自采样）")
            print("=" * 74)
            page.keyboard.press("r")
            page.wait_for_timeout(300)
            page.keyboard.press("w")
            page.wait_for_timeout(2000)
            wait_aim(page, 1)  # 同上：出杆前必须已经在瞄准稳态
            pre = page.evaluate(SNAPSHOT)
            print(f"  出杆前：pos={fmt(pre['pose']['position'], 5)} lookAt={fmt(pre['pose']['lookAt'], 5)}")
            page.evaluate(RECORDER)
            page.keyboard.press("Space")
            for i in range(4):
                page.wait_for_timeout(1200)
                page.locator("#render-canvas").screenshot(path=str(out / f"m4b-1-shot-{i}.png"))
            page.wait_for_timeout(3000)
            rec = page.evaluate("() => { clearInterval(window.__fpcTimer); return window.__fpcRec; }")

            t0 = rec[0]["t"]
            # 找出「相机最后一次变化」的时刻与「母球最后静止」的时刻
            last_cam_change = 0
            for i in range(1, len(rec)):
                if dist(rec[i]["pos"], rec[i - 1]["pos"]) > 1e-5 or dist(rec[i]["lt"], rec[i - 1]["lt"]) > 1e-5:
                    last_cam_change = rec[i]["t"] - t0
            last_cue_move = 0
            for i in range(1, len(rec)):
                if rec[i]["cue"] and rec[i - 1]["cue"] and dist(rec[i]["cue"], rec[i - 1]["cue"]) > 1e-4:
                    last_cue_move = rec[i]["t"] - t0
            stick_hide = next((r["t"] - t0 for r in rec if r["sv"] is False), None)
            report["afterShot"] = {
                "before": {"position": fmt(pre["pose"]["position"], 5), "lookAt": fmt(pre["pose"]["lookAt"], 5)},
                "samples": len(rec),
                "spanMs": rec[-1]["t"] - t0,
                "cameraLastChangeMs": last_cam_change,
                "cueBallLastMoveMs": last_cue_move,
                "stickHiddenAtMs": stick_hide,
                "final": {
                    "position": rec[-1]["pos"],
                    "lookAt": rec[-1]["lt"],
                    "cue": rec[-1]["cue"],
                    "stickVisible": rec[-1]["sv"],
                },
            }
            print(f"  采样 {len(rec)} 点 / {rec[-1]['t'] - t0} ms")
            print(f"  相机最后一次变化：第 {last_cam_change} ms；母球最后一次移动：第 {last_cue_move} ms")
            print(f"  球杆首次隐藏：第 {stick_hide} ms（原版实测 1750→2145 ms 之间）")
            print(f"  终态：pos={rec[-1]['pos']} lookAt={rec[-1]['lt']}")
            print(f"        cue={rec[-1]['cue']}")
            print("  每 ~0.4 s 抽样：")
            for r in rec[:: max(1, len(rec) // 18)]:
                print(
                    f"    +{r['t'] - t0:>6}ms pos={r['pos']} lt={r['lt']} "
                    f"cue={r['cue']} stickVisible={r['sv']} lead={r['lead']}"
                )
            (out / "m4b-shot-timeline.json").write_text(
                json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8"
            )

        # ---------------------------------------------------------- 4. 瞄准线
        print()
        print("=" * 74)
        print("④ 瞄准线：准星 / 母球路线 / 第一次碰撞点")
        print("=" * 74)
        cross = page.evaluate(
            "() => ({ crosshair: document.querySelectorAll('.pcol-crosshair').length,"
            "         hudChildren: [...document.querySelectorAll('.pcol-hud > *')].map(e => e.className) })"
        )
        print(f"  .pcol-crosshair 节点数 = {cross['crosshair']}（应为 0）")
        print(f"  HUD 顶层节点：{cross['hudChildren']}")
        overlay = page.evaluate(
            """() => {
              const names = ['aim-cue-line','aim-cue-after-line','aim-target-line','aim-ghost-cue','aim-ghost-target'];
              const s = globalThis.__pcol.view;
              const meshes = s.meshNames;
              const found = {};
              const sc = s.activeCamera ? s.activeCamera.getScene() : null;
              for (const n of names) {
                const m = sc ? sc.meshes.find(x => x.name === n) : null;
                found[n] = m ? { enabled: m.isEnabled(), pos: [m.position.x, m.position.y, m.position.z] } : null;
              }
              return { names: meshes.filter(n => n.startsWith('aim-')), found };
            }"""
        )
        print(f"  场景里的瞄准网格：{overlay['names']}")
        for n, v in overlay["found"].items():
            print(f"    {n:20s} {v}")
        report["aimOverlay"] = {"crosshairNodes": cross["crosshair"], "meshes": overlay["found"]}

        # 瞄准线要看得见，必须让预测**真的撞到球**，而且路线要够长。
        # 从 D 区正对红球堆是 1.96 m > 1.6 m 的预测预算（1.6 的单位是**米**，
        # 见 `aimOverlay.PREDICT_MAX_DISTANCE`）⇒ 会被截断、没有幽灵球。
        # 所以这里**新开一页**（母球回到 D 区初始点），瞄「1.6 m 内最远的那颗球」。
        page.close()
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        page.wait_for_timeout(1200)
        page.click("#render-canvas")
        page.keyboard.press("w")
        page.wait_for_timeout(1800)
        wait_aim(page, 1)  # 瞄准线要在瞄准稳态下量
        pick = page.evaluate(
            """() => {
              const m = globalThis.__pcol.view.localMatch;
              const f = globalThis.__pcol.view.firstPersonController;
              const cue = m.world.cueBall;
              const MAX = 1.6;
              let best = null, reds = null;
              for (const b of m.world.balls) {
                if (b === cue || !b.active) continue;
                const d = Math.hypot(b.position.x - cue.position.x, b.position.z - cue.position.z);
                if (b.number === 1 && (!reds || d < reds.d)) reds = { d, n: b.number, x: b.position.x, z: b.position.z };
                if (d < MAX - 0.05 && (!best || d > best.d)) best = { d, n: b.number, x: b.position.x, z: b.position.z };
              }
              const yaw = Math.atan2(best.z - cue.position.z, best.x - cue.position.x);
              const yawReds = Math.atan2(reds.z - cue.position.z, reds.x - cue.position.x);
              // 先量「正对红球堆」这一杆（应当被 1.6 m 截断）
              f.setAimYaw(yawReds);
              const pReds = m.predict(f.shotParams());
              f.setAimYaw(yaw);
              return {
                targetNumber: best.n, targetDist: +best.d.toFixed(4),
                yaw: +yaw.toFixed(4),
                nearestRed: { d: +reds.d.toFixed(4), n: reds.n },
                yawReds: +yawReds.toFixed(4),
                redsPrediction: pReds
                  ? {
                      impactOccured: pReds.impactOccured,
                      hasImpactTarget: pReds.hasImpactTarget,
                      cuePathLen: +Math.hypot(pReds.cue.x - pReds.p0.x, pReds.cue.z - pReds.p0.z).toFixed(4),
                    }
                  : null,
              };
            }"""
        )
        print(
            f"  从 D 区瞄最近的红球（#{pick['nearestRed']['n']}，{pick['nearestRed']['d']} m）："
            f"{json.dumps(pick['redsPrediction'], ensure_ascii=False)}"
        )
        print("    ⇒ distP0Cue 顶到 1.6 m 就停、impactOccured=false ⇒ **没有幽灵球**（与线上原版同限制）")
        print(
            f"  改为瞄 1.6 m 内最远的球：#{pick['targetNumber']}（{pick['targetDist']} m），"
            f"aimYaw = {pick['yaw']} rad"
        )
        page.wait_for_timeout(900)
        pred = page.evaluate(
            """() => {
              const m = globalThis.__pcol.view.localMatch;
              const f = globalThis.__pcol.view.firstPersonController;
              const p = m.predict(f.shotParams());
              if (!p) return null;
              const sc = globalThis.__pcol.view.activeCamera.getScene();
              const g = sc.meshes.find(x => x.name === 'aim-ghost-cue');
              const c = sc.meshes.find(x => x.name === 'aim-cue-line');
              const a = sc.meshes.find(x => x.name === 'aim-cue-after-line');
              const t = sc.meshes.find(x => x.name === 'aim-target-line');
              const gt = sc.meshes.find(x => x.name === 'aim-ghost-target');
              return {
                p0: [p.p0.x, p.p0.z], p1: [p.p1.x, p.p1.z], p2: [p.p2.x, p.p2.z],
                cue: [p.cue.x, p.cue.z], target: [p.target.x, p.target.z],
                impactOccured: p.impactOccured, hasImpactTarget: p.hasImpactTarget,
                targetNumber: p.targetNumber, cueVSq: p.cueVSq, targetVSq: p.targetVSq,
                distP0P1: Math.hypot(p.p1.x - p.p0.x, p.p1.z - p.p0.z),
                distP0Cue: Math.hypot(p.cue.x - p.p0.x, p.cue.z - p.p0.z),
                enabled: {
                  cueLine: c ? c.isEnabled() : null,
                  ghostCue: g ? g.isEnabled() : null,
                  cueAfter: a ? a.isEnabled() : null,
                  ghostTarget: gt ? gt.isEnabled() : null,
                  targetLine: t ? t.isEnabled() : null,
                },
                ghostCuePos: g ? [g.position.x, g.position.z] : null,
                ghostTargetPos: gt ? [gt.position.x, gt.position.z] : null,
              };
            }"""
        )
        print(f"  预测：{json.dumps(pred, ensure_ascii=False)}")
        if pred and pred["ghostCuePos"]:
            print(
                f"  → 第一次碰撞点（幽灵球）在 {fmt(pred['ghostCuePos'], 4)}，"
                f"距母球起点 {pred['distP0P1']:.4f} m；被撞的是 #{pred['targetNumber']}"
            )
            print(f"  → 各段网格是否可见：{pred['enabled']}")
        report["predictionNearest"] = pred
        page.screenshot(path=str(out / "m4b-5-aim-overlay-fullpage.png"))
        page.locator("#render-canvas").screenshot(path=str(out / "m4b-6-aim-overlay.png"))
        browser.close()

    (out / "m4b-fpc-verify.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print()
    print(f"完整 JSON -> {out / 'm4b-fpc-verify.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
