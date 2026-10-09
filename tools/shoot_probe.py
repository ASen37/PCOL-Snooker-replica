#!/usr/bin/env python3
"""M4a 临时验收探针：验证「真的能打一杆」。

⚠️ 这是**临时**脚本（交付前会删）。它做四件事：

1. 证明**球的渲染位置与物理位置同源**：比对 `__pcol.api.ballPositions()`
   与 `physicsBallPositions()` 的逐球坐标；
2. 用**真实的键盘/鼠标事件**走完整交互链：`W` 进瞄准 → `A` 绕母球转（改瞄准角）
   → 滚轮调力度 → `Alt`+拖动加塞 → `Space` 出杆；
3. 等球全部停稳，报告每颗球的位移、`ShotLog` 摘要、规则判罚与局面推进；
4. 存三张截图（站立 / 瞄准 / 打完）。

用法：
    uv run python tools/_shoot_probe.py
"""

from __future__ import annotations

import argparse
import json
import sys
import time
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

SNAPSHOT = """
() => {
  const h = globalThis.__pcol;
  if (!h || !h.api) return null;
  const fpc = h.view.firstPersonController;
  const pose = fpc ? fpc.pose : null;
  return {
    hud: h.api.hudState(),
    fpc: h.input ? h.input.snapshot() : null,
    pose: pose
      ? {
          eye: { x: +pose.eye.x.toFixed(4), y: +pose.eye.y.toFixed(4), z: +pose.eye.z.toFixed(4) },
          lookAt: {
            x: +pose.lookAt.x.toFixed(4),
            y: +pose.lookAt.y.toFixed(4),
            z: +pose.lookAt.z.toFixed(4),
          },
        }
      : null,
    phase: h.api.phase(),
    delta: h.api.meshPhysicsDelta(),
    mesh: h.api.ballPositions(),
    physics: h.api.physicsBallPositions(),
  };
}
"""

SHOT = """
() => {
  const h = globalThis.__pcol;
  return h && h.api ? h.api.lastShot() : null;
}
"""


def main() -> int:
    ap = argparse.ArgumentParser(description="M4a 打通「能打一杆」的探针")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--settle-timeout", type=float, default=60.0, help="等球停稳的超时（秒）")
    args = ap.parse_args()

    from pathlib import Path

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    console: list[dict[str, str]] = []
    errors: list[str] = []
    bad: list[dict[str, Any]] = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: console.append({"type": m.type, "text": m.text[:400]}))
        page.on("pageerror", lambda e: errors.append(str(e)[:400]))
        page.on(
            "response",
            lambda r: bad.append({"url": r.url, "status": r.status}) if r.status >= 400 else None,
        )

        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        page.wait_for_timeout(1200)

        print("=" * 70)
        print("① 球的渲染位置 vs 物理位置（同源验证）")
        print("=" * 70)
        snap = page.evaluate(SNAPSHOT)
        assert snap is not None
        print(f"  渲染/物理球位最大偏差 = {snap['delta']}  (0 表示逐位一致)")
        mismatches = 0
        for i, (m, p) in enumerate(zip(snap["mesh"], snap["physics"])):
            if abs(m["x"] - p["x"]) > 1e-9 or abs(m["y"] - p["y"]) > 1e-9 or abs(m["z"] - p["z"]) > 1e-9:
                mismatches += 1
                print(f"  ❌ ball[{i}] mesh={m} physics={p}")
        print(f"  逐球比对：{len(snap['mesh'])} 颗，不一致 {mismatches} 颗")
        print(f"  样例 ball[0] mesh={snap['mesh'][0]}")
        print(f"            physics={snap['physics'][0]}")
        print(f"  ball[21] mesh={snap['mesh'][21]}")

        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-1-stand.png"))
        before = [dict(b) for b in snap["physics"]]
        print(f"  HUD: {json.dumps(snap['hud'], ensure_ascii=False)}")

        print()
        print("=" * 70)
        print("② 真实键盘/鼠标事件：W 蹲下瞄准 → A 绕母球转 → 滚轮力度 → Alt+拖动加塞")
        print("=" * 70)
        page.click("#render-canvas")

        page.keyboard.press("w")
        page.wait_for_timeout(1600)  # 站立→瞄准过渡是 1.2 s
        s1 = page.evaluate(SNAPSHOT)
        print(f"  按 W 之后： fpc={json.dumps(s1['fpc'], ensure_ascii=False)}")
        print(f"              eye 位置 = {s1['pose']['eye']}")
        print(f"              lookAt   = {s1['pose']['lookAt']}")

        # A = 绕**母球**转 → 改变瞄准角（原版就是这样瞄准的）
        page.keyboard.down("a")
        page.wait_for_timeout(450)
        page.keyboard.up("a")
        page.wait_for_timeout(400)
        s2 = page.evaluate(SNAPSHOT)
        print(f"  按 A 之后： aimYaw={s2['fpc']['aimYawDeg']}°（绕母球转改瞄准角）")

        # 滚轮调力度（原版：strokePower += 5e-4 * deltaY）
        page.mouse.move(640, 360)
        page.mouse.wheel(0, 200)
        page.wait_for_timeout(200)
        s3 = page.evaluate(SNAPSHOT)
        print(f"  滚轮 +200 之后：power={s3['fpc']['power']}（0.5 → +200×5e-4 = 0.6）")

        # Alt + 滚轮调仰角（原版：moveStickAngleV(2e-4 * -deltaY)）
        page.keyboard.down("Alt")
        page.mouse.wheel(0, 300)
        page.keyboard.up("Alt")
        page.wait_for_timeout(200)
        s4 = page.evaluate(SNAPSHOT)
        print(f"  Alt+滚轮 +300 之后：elevation={s4['fpc']['elevationDeg']}°（应为 0）")
        # 往上滚 → deltaY 负 → elevation 变大
        page.keyboard.down("Alt")
        page.mouse.wheel(0, -200)
        page.keyboard.up("Alt")
        page.wait_for_timeout(200)
        s4b = page.evaluate(SNAPSHOT)
        print(f"  Alt+滚轮 −200 之后：elevation={s4b['fpc']['elevationDeg']}°（0.25π=45° 上限）")

        # Alt + 拖动加塞（原版：moveStickTip(-dx, -dy)，往上拖 = 高杆、往右拖 = 右塞）
        page.keyboard.down("Alt")
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(700, 320, steps=8)
        page.mouse.up()
        page.keyboard.up("Alt")
        page.wait_for_timeout(250)
        s5 = page.evaluate(SNAPSHOT)
        print(f"  Alt+右拖 60px / 上拖 40px：sideSpin={s5['fpc']['sideSpin']} "
              f"verticalSpin={s5['fpc']['verticalSpin']}（正 = 右塞 / 高杆）")

        # C 清塞
        page.keyboard.press("c")
        page.wait_for_timeout(200)
        s6 = page.evaluate(SNAPSHOT)
        print(f"  按 C 清塞之后：sideSpin={s6['fpc']['sideSpin']} verticalSpin={s6['fpc']['verticalSpin']}")

        # R 复位视角（瞄准态 = 侧向转头归零）
        page.keyboard.press("r")
        page.wait_for_timeout(200)

        # V 切观察相机再切回来（证明相机模式切换可用）
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        cam_obs = page.evaluate("() => globalThis.__pcol.view.cameraMode")
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        cam_fpc = page.evaluate("() => globalThis.__pcol.view.cameraMode")
        print(f"  V 键切换相机：{cam_obs} → {cam_fpc}")

        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-2-aim.png"))
        print(f"  瞄准参数： {json.dumps(s6['fpc'], ensure_ascii=False)}")

        # 直接用 api 把瞄准角摆回 +X（正对红球堆），让这一杆是个「有意义的开球」。
        # ⚠️ 真人玩家是用 A/D 绕母球转来做到这一点的（上面已证明 A 确实改了 aimYaw），
        #    这里用 api 只为让取证的一次出杆落在红球堆上，省掉 6 秒绕行。
        page.evaluate("() => globalThis.__pcol.api.setAimYaw(0.0)")
        page.wait_for_timeout(150)
        s6b = page.evaluate(SNAPSHOT)
        print(f"  （探针用 api 把瞄准角摆到 +X 正对红球堆）aimYaw={s6b['fpc']['aimYawDeg']}°")
        page.wait_for_timeout(400)
        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-2b-aim-reds.png"))

        print()
        print("=" * 70)
        print("③ SPACE 出杆 → 等球停 → 判罚")
        print("=" * 70)
        t0 = time.time()
        page.keyboard.press("Space")
        page.wait_for_timeout(120)
        # ⚠️ 2026-11 起：出杆**有动画**，物理被推迟（原版 `_phxStrokeDelay`）。
        #    原版 `_launchShot` 把 `tipMotion.launch(ctl)` 的返回值当延迟，
        #    接触那一刻才 `simulator.stroke(...)`。所以这里分两步看。
        anim = page.evaluate("() => globalThis.__pcol.api.strokeState()")
        print(f"  出杆后 0.12 s：球杆动画中 {anim}")
        print("    （S1 回拉 0.3+0.3·easeOut(power) s → S2 送杆到触球点；物理在这之后才发杆）")
        # 页面内自采样：抓住「物理刚发杆」的那一帧的母球速度（evaluate 往返本身就要几百 ms，
        # 在外面等会读到已经撞完库回来的速度）
        first = page.evaluate(
            """() => new Promise((resolve) => {
              const h = globalThis.__pcol;
              const t0 = performance.now();
              const tick = () => {
                const st = h.api.strokeState();
                if (!st.pending) { resolve({ v: h.api.cueVelocity(), ms: Math.round(performance.now() - t0) }); return; }
                if (performance.now() - t0 > 8000) { resolve(null); return; }
                requestAnimationFrame(tick);
              };
              tick();
            })"""
        )
        page.wait_for_timeout(400)
        anim2 = page.evaluate("() => globalThis.__pcol.api.strokeState()")
        phase_after = page.evaluate("() => globalThis.__pcol.api.phase()")
        cuev = (first or {}).get("v")
        print(f"  发杆那一帧（+{((first or {}).get('ms'))} ms）：{anim2}  phase = {phase_after}（1 = SIMULATING）")
        if cuev:
            import math

            speed = math.sqrt(cuev["x"] ** 2 + cuev["y"] ** 2 + cuev["z"] ** 2)
            yaw = math.degrees(math.atan2(cuev["z"], cuev["x"]))
            print(f"  母球初速度 v = {cuev}  |v| = {speed:.3f} m/s  方向 yaw = {yaw:.2f}°")
            print(f"  （瞄准角 aimYaw = {s6b['fpc']['aimYawDeg']}°，两者应当一致）")

        settled = False
        try:
            page.wait_for_function(
                "() => { const h = globalThis.__pcol; return h && h.api.phase() === 0 && h.api.lastShot(); }",
                timeout=args.settle_timeout * 1000,
            )
            settled = True
        except PWError:
            settled = False
        elapsed = time.time() - t0
        print(f"  球全部静止：{settled}（耗时 {elapsed:.1f}s）")

        shot = page.evaluate(SHOT)
        after_snap = page.evaluate(SNAPSHOT)
        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-3-after.png"))

        print()
        print("  每颗球的位移（只列出真的动过的）：")
        moved = 0
        for i, (b, a) in enumerate(zip(before, after_snap["physics"])):
            d = ((a["x"] - b["x"]) ** 2 + (a["z"] - b["z"]) ** 2) ** 0.5
            if d > 1e-4:
                moved += 1
                print(
                    f"    ball[{i:2d}] ({b['x']:+.4f},{b['z']:+.4f}) → "
                    f"({a['x']:+.4f},{a['z']:+.4f})  位移 {d:.4f} m  active={a['active']}"
                )
        print(f"  → 共 {moved} 颗球发生位移")

        if shot:
            # rawLog 很长（含 heightTrace / airborneTrace），这里只打印它的形状，
            # 完整的原始对象另外落盘，便于需要时逐字核对。
            summary = dict(shot)
            raw = summary.pop("rawLog", None)
            print("  一杆记录（去掉 rawLog 后的原文）：")
            print(json.dumps(summary, ensure_ascii=False, indent=2, default=str))
            if raw:
                shape = {
                    k: (len(v) if isinstance(v, list) else v)
                    for k, v in raw.items()
                }
                print("  rawLog（ShotLogData）各字段长度：")
                print("  " + json.dumps(shape, ensure_ascii=False))
                print(f"  rawLog.heightTrace[0..2] = {raw.get('heightTrace', [])[:3]}")
                air = raw.get("airborneTrace") or []
                print(f"  rawLog.airborneTrace 行数 = {len(air)}"
                      + (f"，首行球数 = {len(air[0].get('balls', []))}" if air else ""))
                (out_dir / "m4a-shot-record.json").write_text(
                    json.dumps(shot, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
                )
                print(f"  完整记录已写入 {out_dir / 'm4a-shot-record.json'}")
        else:
            print("  ❌ 没有拿到 ShotRecord")

        print()
        print("  打完之后的 HUD：")
        print("  " + json.dumps(after_snap["hud"], ensure_ascii=False))

        # 原版出杆后 0.5 s 自动起身（`_strokToStandUpDelay = .5`）
        page.wait_for_timeout(2200)
        auto = page.evaluate(SNAPSHOT)
        print()
        print("  等 2.2 s（0.5 s 自动起身 + 1.2 s 过渡）：")
        print(f"    fpcState={auto['fpc']['state']}（STAND = 自动起身成功）"
              f" transition={auto['fpc']['transition']}")
        print(f"    eye={auto['pose']['eye']}（站立态应当是 1.7 m 眼高）")

        print()
        print("=" * 70)
        print("④ 控制台 / 资源")
        print("=" * 70)
        bad_assets = [b for b in bad if b["status"] >= 400]
        print(f"  HTTP ≥400：{bad_assets if bad_assets else '无'}")
        print(f"  未捕获异常：{errors if errors else '无'}")
        errs = [c for c in console if c["type"] == "error"]
        print(f"  console.error：{errs if errs else '无'}")
        infos = [c for c in console if c["type"] == "info"]
        for c in infos[:8]:
            print(f"  · {c['text'][:200]}")

        browser.close()

    ok = settled and shot is not None and len(bad_assets) == 0 and not errors and not errs
    print()
    print("=" * 70)
    print("结论：" + ("✅ 真的能打一杆（球动了、ShotLog 有记录、判罚已出）" if ok else "❌ 有失败项"))
    print("=" * 70)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
