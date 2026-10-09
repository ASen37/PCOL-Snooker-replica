#!/usr/bin/env python3
"""**原版线上游戏的相机 / 球杆行为实测**（本轮取证主力，自包含）。

打开 <http://www.heyzxz.me/pcol/>（Playwright），走完菜单进 PRACTICE，
然后按下面顺序量：

1. STAND 基准：`defCam`（`TargetCamera`）的 `position` / `lockedTarget`；
2. **A / D 绕桌 1.5 s**：相机沿椭圆走、`lockedTarget` 是否跟着变；
3. **W 进瞄准**：相机位置与注视点相对母球的偏移；
4. **鼠标拖动 100 px**：注视点位移多少米（原版 `moveLookAt` 的灵敏度）；
5. **Space 出杆**：页面内 50 ms 自采样
   `camera.position` / `lockedTarget` / 球杆世界矩阵与 `isVisible` / 母球位置。

⚠️ 为什么要页面内自采样：出杆后页面在跑物理，`page.evaluate` 往返要几百毫秒到几秒，
   在外面轮询会漏掉关键帧。

⚠️ 为什么用 PRACTICE 而不是 SINGLE PLAY：SINGLE PLAY 开局要先在 D 区摆母球，
   而那个控制组的 `press` 判据里 `_needsUpdate` 必须已被渲染帧消费
   （`page.mouse.click` 内部先 move 再 down，永远满足不了）；PRACTICE 可以直接瞄准出杆。

已核实的关键量（写进 `view/fpc.ts` / `view/stick.ts` 的注释）：

| 项 | 实测 |
|---|---|
| STAND 相机 | `(−3.1775, 1.7, 0)` = 椭圆轨道（radius 2.05 × scaleX 1.55、angle = π） |
| STAND `lockedTarget` | `(0, 0.93625, 0)`；`0.93625 = 0.88 + 0.02625 + 0.03` |
| AIM 相机 | `eye − cue = (−0.38723, 0.13364, −0.0016)` |
| AIM `lockedTarget` | 母球 `(x, z)` + `0.93625` |
| 球杆 +X vs 相机 forward | 水平夹角 **0.000°**（三维 12.977°，差在「眼睛比球高 0.12 m」） |
| 出杆后相机 | **约 2.1 s 后彻底静止**，母球再滚 7 s 也不跟 |
| 球杆消失 | `isVisible` 在 1750 ms 仍 true（已经立起来），2145 ms 已 false |

用法：
    uv run python tools/measure_original_camera.py
    # → tools/.smoke-out/orig-camera-probe.json / orig-shot-timeline.json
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

DEFAULT_URL = "http://www.heyzxz.me/pcol/"

# ---------------------------------------------------------------- 页面内探针

READ_CAM = """
() => {
  const B = window.BABYLON;
  const eng = B.Engine.Instances[0];
  const s = eng.scenes[0];
  const c = s.activeCamera;
  const lt = c.lockedTarget;
  return {
    t: performance.now(),
    cam: c.name, cls: c.getClassName(), fov: c.fov, minZ: c.minZ,
    pos: [c.position.x, c.position.y, c.position.z],
    lt: lt && lt.x !== undefined ? [lt.x, lt.y, lt.z] : null,
    meshes: s.meshes.map(m => {
      const w = m._worldMatrix ? m._worldMatrix.m : null;
      return {
        n: m.name.length > 40 ? m.name.slice(-24) : m.name,
        en: m.isEnabled(), vis: m.isVisible,
        p: [m.position.x, m.position.y, m.position.z],
        wm: w ? [w[0], w[1], w[2], w[4], w[5], w[6], w[8], w[9], w[10], w[12], w[13], w[14]] : null,
      };
    }),
  };
}
"""

# 出杆后的 50 ms 自采样（放在页面里，避免 evaluate 往返漏帧）
RECORDER = """
() => {
  window.__rec = [];
  const B = window.BABYLON;
  const s = B.Engine.Instances[0].scenes[0];
  const cam = s.activeCamera;
  const stick = s.meshes.find(m => /Stick/.test(m.name));
  const cue = s.meshes.find(m => m.name === 'b_0');
  const r5 = v => Math.round(v * 100000) / 100000;
  window.__recTimer = setInterval(() => {
    const w = stick ? stick._worldMatrix.m : null;
    window.__rec.push({
      t: Math.round(performance.now()),
      pos: [r5(cam.position.x), r5(cam.position.y), r5(cam.position.z)],
      lt: cam.lockedTarget && cam.lockedTarget.x !== undefined
            ? [r5(cam.lockedTarget.x), r5(cam.lockedTarget.y), r5(cam.lockedTarget.z)] : null,
      cue: [r5(cue.position.x), r5(cue.position.y), r5(cue.position.z)],
      sv: stick ? stick.isVisible : null,
      sx: w ? [Math.round(w[0]*10000)/10000, Math.round(w[1]*10000)/10000, Math.round(w[2]*10000)/10000] : null,
      so: w ? [r5(w[12]), r5(w[13]), r5(w[14])] : null,
    });
  }, 50);
}
"""


# ---------------------------------------------------------------- 小工具


def r5(v, n=5):
    return [round(float(x), n) for x in v]


def sub(a, b):
    return [float(a[i]) - float(b[i]) for i in range(3)]


def norm(v):
    return math.sqrt(sum(float(x) ** 2 for x in v))


def dist(a, b):
    return norm(sub(a, b))


def click_text(page, text: str, max_left: int = 320) -> bool:
    """点文本恰好等于 `text`、且最靠左的那个元素（原版菜单/对话框都是 div）。"""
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


def start_practice(page, url: str, verbose: bool = True) -> list[str]:
    """等加载 → 点画布 → PRACTICE。"""
    page.goto(url, wait_until="load", timeout=45_000)
    page.wait_for_timeout(28_000)
    page.mouse.click(640, 360)
    page.wait_for_timeout(4_000)
    steps = []
    if click_text(page, "PRACTICE", max_left=320):
        steps.append("PRACTICE")
    page.wait_for_timeout(8_500)
    if verbose:
        print("开场点击序列：", " -> ".join(steps))
    return steps


def extract(cam):
    stick = next((m for m in cam["meshes"] if "Stick" in m["n"]), None)
    cue = next((m for m in cam["meshes"] if m["n"] == "b_0"), None)
    return {
        "pos": cam["pos"],
        "lt": cam["lt"],
        "stickVisible": None if stick is None else stick["vis"],
        "stickX": None if stick is None or stick["wm"] is None else stick["wm"][0:3],
        "stickOrigin": None if stick is None or stick["wm"] is None else stick["wm"][9:12],
        "cue": None if cue is None else cue["p"],
    }


def geom(s):
    """相机 forward 与球杆 +X 的夹角（三维 / 水平投影）。"""
    if s["stickX"] is None or s["lt"] is None:
        return None
    fwd = sub(s["lt"], s["pos"])
    f3 = [v / norm(fwd) for v in fwd]
    x3 = [v / norm(s["stickX"]) for v in s["stickX"]]
    dot = max(-1.0, min(1.0, sum(f3[i] * x3[i] for i in range(3))))
    fh, xh = [f3[0], f3[2]], [x3[0], x3[2]]
    nh = math.hypot(*fh) * math.hypot(*xh)
    cosh = (fh[0] * xh[0] + fh[1] * xh[1]) / nh if nh > 1e-9 else float("nan")
    return {
        "angle3Ddeg": round(math.degrees(math.acos(dot)), 3),
        "angleHorizdeg": round(math.degrees(math.acos(max(-1.0, min(1.0, cosh)))), 3),
        "camForward": r5(f3),
        "stickX": r5(x3),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="原版线上相机/球杆行为实测")
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--shot-seconds", type=float, default=20.0)
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    log: dict = {}
    rec: list = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        start_practice(page, args.url)

        # 摆球控制组里 W = 切回 gaming + gotoState1；再按 S = gotoState0
        page.keyboard.press("w")
        page.wait_for_timeout(2500)
        page.keyboard.press("s")
        page.wait_for_timeout(2500)

        base = extract(page.evaluate(READ_CAM))
        log["standBase"] = {
            "cameraName": "defCam",
            "pos": r5(base["pos"]),
            "lockedTarget": r5(base["lt"]),
            "stickVisible": base["stickVisible"],
        }
        page.screenshot(path=str(out / "orig-20-stand.png"))

        # ---- 2. A / D 绕桌 ----
        def orbit(key, ms=1500):
            s0 = extract(page.evaluate(READ_CAM))
            page.keyboard.down(key)
            samples = []
            t0 = time.time()
            while (time.time() - t0) * 1000 < ms:
                page.wait_for_timeout(100)
                s = extract(page.evaluate(READ_CAM))
                samples.append({"pos": r5(s["pos"]), "lt": r5(s["lt"])})

            def ang(p):
                return round(math.degrees(math.atan2(p[2] / 2.05, p[0] / (2.05 * 1.55))), 3)

            page.keyboard.up(key)
            page.wait_for_timeout(1800)
            s1 = extract(page.evaluate(READ_CAM))
            return {
                "posBefore": r5(s0["pos"]),
                "posAfterHeld": samples[-1]["pos"],
                "posAfterRelease": r5(s1["pos"]),
                "ltBefore": r5(s0["lt"]),
                "ltAfterRelease": r5(s1["lt"]),
                "ltDeltaTotal": r5(sub(s1["lt"], s0["lt"])),
                "ellipseAngleBeforeDeg": ang(s0["pos"]),
                "ellipseAngleReleaseDeg": ang(s1["pos"]),
                "radialBefore": round(math.hypot(s0["pos"][0] / 1.55, s0["pos"][2]), 5),
                "radialAfter": round(math.hypot(s1["pos"][0] / 1.55, s1["pos"][2]), 5),
            }

        log["orbitD1_5s"] = orbit("d")
        page.screenshot(path=str(out / "orig-24-orbit-d.png"))
        log["orbitA1_5s"] = orbit("a")
        page.screenshot(path=str(out / "orig-25-orbit-a.png"))

        # ---- 3. W 进 AIM ----
        before = extract(page.evaluate(READ_CAM))
        page.keyboard.press("w")
        page.wait_for_timeout(3500)
        after = extract(page.evaluate(READ_CAM))
        log["aimEnter"] = {
            "posBefore": r5(before["pos"]),
            "ltBefore": r5(before["lt"]),
            "posAfter": r5(after["pos"]),
            "ltAfter": r5(after["lt"]),
            "cue": r5(after["cue"]) if after["cue"] else None,
            "posMinusCue": r5(sub(after["pos"], after["cue"])) if after["cue"] else None,
            "ltMinusCue": r5(sub(after["lt"], after["cue"])) if after["cue"] else None,
            "geom": geom(after),
        }
        page.screenshot(path=str(out / "orig-26-aim.png"))

        # ---- 4. 拖动（原版 drag 用 `movementX/Y`，Playwright 会正确给出）----
        def drag(dx, dy, steps=10, settle=2000):
            s0 = extract(page.evaluate(READ_CAM))
            page.mouse.move(640, 360)
            page.wait_for_timeout(200)
            page.mouse.down()
            for i in range(1, steps + 1):
                page.mouse.move(640 + dx * i / steps, 360 + dy * i / steps)
                page.wait_for_timeout(40)
            page.mouse.up()
            page.wait_for_timeout(settle)
            s1 = extract(page.evaluate(READ_CAM))
            return {
                "ltBefore": r5(s0["lt"]),
                "ltAfter": r5(s1["lt"]),
                "ltDelta": r5(sub(s1["lt"], s0["lt"])),
                "ltMoved": round(dist(s1["lt"], s0["lt"]), 5),
                "camMoved": round(dist(s1["pos"], s0["pos"]), 5),
            }

        log["standDragRight100"] = drag(100, 0)
        log["standDragDown100"] = drag(0, 100)
        page.keyboard.press("r")
        page.wait_for_timeout(3000)
        rr = extract(page.evaluate(READ_CAM))
        log["afterResetR"] = {"pos": r5(rr["pos"]), "lt": r5(rr["lt"])}

        # ---- 5. 回瞄准 + 出杆，50 ms 自采样 ----
        page.keyboard.press("w")
        page.wait_for_timeout(3000)
        pre = extract(page.evaluate(READ_CAM))
        log["shotBefore"] = {
            "pos": r5(pre["pos"]),
            "lt": r5(pre["lt"]),
            "cue": r5(pre["cue"]) if pre["cue"] else None,
            "stickVisible": pre["stickVisible"],
            "geom": geom(pre),
        }
        page.evaluate(RECORDER)
        page.keyboard.press(" ")
        for i in range(4):
            page.wait_for_timeout(1500)
            page.screenshot(path=str(out / f"orig-28-shot-{i}.png"))
        page.wait_for_timeout(max(0.0, args.shot_seconds - 6.0) * 1000)
        rec = page.evaluate("() => { clearInterval(window.__recTimer); return window.__rec; }")
        browser.close()

    t0 = rec[0]["t"] if rec else 0
    if rec:
        last_cam = 0
        for i in range(1, len(rec)):
            if dist(rec[i]["pos"], rec[i - 1]["pos"]) > 1e-5 or (
                rec[i]["lt"] and rec[i - 1]["lt"] and dist(rec[i]["lt"], rec[i - 1]["lt"]) > 1e-5
            ):
                last_cam = rec[i]["t"] - t0
        last_cue = 0
        for i in range(1, len(rec)):
            if rec[i]["cue"] and rec[i - 1]["cue"] and dist(rec[i]["cue"], rec[i - 1]["cue"]) > 1e-4:
                last_cue = rec[i]["t"] - t0
        hide = next((r["t"] - t0 for r in rec if r["sv"] is False), None)
        log["afterShot"] = {
            "samples": len(rec),
            "spanMs": rec[-1]["t"] - t0,
            "cameraLastChangeMs": last_cam,
            "cueBallLastMoveMs": last_cue,
            "stickHiddenAtMs": hide,
            "final": {"pos": rec[-1]["pos"], "lt": rec[-1]["lt"], "cue": rec[-1]["cue"]},
        }
    (out / "orig-camera-probe.json").write_text(
        json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    if rec:
        (out / "orig-shot-timeline.json").write_text(
            json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8"
        )

    print("=" * 70)
    for k in (
        "standBase",
        "orbitD1_5s",
        "orbitA1_5s",
        "aimEnter",
        "standDragRight100",
        "standDragDown100",
        "afterResetR",
        "shotBefore",
        "afterShot",
    ):
        print(f"--- {k} ---")
        print(json.dumps(log.get(k), ensure_ascii=False, indent=1))
    print("=" * 70)
    print("出杆时间线（每 ~0.6 s 抽样；完整 50 ms 数据见 orig-shot-timeline.json）：")
    step = max(1, len(rec) // 24) if rec else 1
    for r in rec[::step]:
        print(
            f"  +{r['t'] - t0:>6}ms pos={r['pos']} lt={r['lt']} cue={r['cue']} "
            f"stickVisible={r['sv']}"
        )
    print(f"完整 JSON -> {out / 'orig-camera-probe.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
