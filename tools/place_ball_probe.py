#!/usr/bin/env python3
# ⚠️ 本文件由一次性探针 tools/_cue_editor_check.py **转正**（2026-11）。
#
# 用途：验证「`Shift+P` 摆球编辑器里选中**母球（0 号球）**后能不能放下」。
#
# 它守的这个 bug：主人实测「选中母球后再摆放，一直报『物理层拒绝了这次摆位（状态不符）』」——
# 根因是 `LocalMatch.placeBallAtIndex()` 对母球**无条件**要求 `_inHand > 0`，
# 而摆球编辑器正是在「母球不在手中」时用的。修法是给该方法加 `force` 参数
# （只有编辑器传 `true`；正常 `P` 手中球流程仍走 `false`，规则不被绕过）。
#
# 用法（需要 dev server 在 http://127.0.0.1:5173/）：
#     uv run python tools/place_ball_probe.py
# 判据：末行必须是 `结论：✅ 编辑器里能放下母球`（退出码 0）。
#
# ⚠️ 口径提醒：落点用的是**台呢平面**（`PLAY_AREA.position.y` = 0.88，即球的**接触点**），
#    不是球心高度 0.90625。按球心高度去投影会得到 ~0.125 m 的**假偏差**
#    （26 mm 高度差 / tan(≈12°) ≈ 0.125 m）—— 第一版探针就是这么被骗的。
"""一次性探针：`Shift+P` 摆球编辑器里**选中母球（0 号球）**后能不能放下。

主人实测报的 bug：编辑器里选中 0 号球再点台面，一直提示
「物理层拒绝了这次摆位（状态不符）」——原因是 `LocalMatch.placeBallAtIndex()`
对母球无条件要求 `_inHand > 0`，而编辑器正是在「不在手中」时用的。

本探针走**真实键鼠**：Shift+P → 点母球选中 → 点台面放下 → 读母球坐标与 HUD 文案。
"""

from __future__ import annotations

import sys

try:
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright：uv add --dev playwright", file=sys.stderr)
    raise SystemExit(2) from None

URL = "http://127.0.0.1:5173/"
READY = "() => { const h = globalThis.__pcol; return Boolean(h && h.view && h.view.viewState === 4); }"


def main() -> int:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto(URL, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        page.wait_for_timeout(700)

        # ---- 1. 进摆球编辑器 ----
        page.keyboard.down("Shift")
        page.keyboard.press("P")
        page.keyboard.up("Shift")
        page.wait_for_timeout(250)
        st = page.evaluate("() => __pcol.api.placeBallState()")
        print(f"[1] Shift+P 之后 state = {st}")

        # ---- 2. 点母球把它选中 ----
        # ⚠️ `api.match()` 返回的是**快照**（没有 `world`）；球位要从 view 上读。
        cue = page.evaluate(
            "() => { const b = __pcol.view.localMatch.world.balls[0];"
            " return { x: b.position.x, y: b.position.y, z: b.position.z }; }"
        )
        scr = page.evaluate(
            "(p) => __pcol.api.worldToScreen(p.x, p.y, p.z)", cue
        )
        print(f"[2] 母球世界 = ({cue['x']:.4f}, {cue['z']:.4f})  屏幕 = {scr}")
        page.mouse.click(float(scr["x"]), float(scr["y"]))
        page.wait_for_timeout(200)
        sel = page.evaluate("() => __pcol.api.placeBallState().selectedIndex")
        print(f"[3] 点母球之后 selectedIndex = {sel}（期望 0）")

        # ---- 3. 点台面一个合法位置放下 ----
        # ⚠️ 落点用的是**台呢平面**（`PLAY_AREA.position.y` = 0.88，即球的**接触点**），
        #    不是球心高度 0.90625。第一版探针按球心高度投影，于是 26 mm 的高度差
        #    在斜视角下被放大成 0.125 m 的「假偏差」（26mm / tan(≈12°) ≈ 0.125 m）。
        target = {"x": 0.6, "y": 0.88, "z": 0.35}
        tscr = page.evaluate(
            "(p) => __pcol.api.worldToScreen(p.x, p.y, p.z)", target
        )
        page.mouse.move(float(tscr["x"]), float(tscr["y"]))
        page.wait_for_timeout(150)
        page.mouse.click(float(tscr["x"]), float(tscr["y"]))
        page.wait_for_timeout(300)

        after = page.evaluate(
            "() => { const b = __pcol.view.localMatch.world.balls[0];"
            " return { x: b.position.x, z: b.position.z }; }"
        )
        msg = page.evaluate(
            "() => { const el = document.querySelector('.pcol-message');"
            " return el ? el.textContent : null; }"
        )
        state = page.evaluate("() => __pcol.api.placeBallState()")
        dx = abs(after["x"] - target["x"])
        dz = abs(after["z"] - target["z"])
        print(f"[4] 放下后母球 = ({after['x']:.4f}, {after['z']:.4f})  期望 ({target['x']}, {target['z']})")
        print(f"    偏差 = ({dx:.6f}, {dz:.6f}) m")
        print(f"[5] HUD 提示 = {msg}")
        print(f"[6] 最终 state = {state}")

        ok = sel == 0 and dx < 1e-3 and dz < 1e-3 and msg is not None and "拒绝了" not in str(msg)
        print("\n结论：" + ("✅ 编辑器里能放下母球" if ok else "❌ 仍然放不下（见上面读数）"))
        browser.close()
        return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
