#!/usr/bin/env python3
"""一次性诊断：把相机怼到某颗球上截图，用于排查球面材质问题。

用法：
    uv run python tools/ball_zoom.py --ball 0 --radius 0.35

## 等待策略

原来是两次**固定等待**（`--wait` 秒、设完机位后再等 2.5 s），它们想等的其实都是
「会随帧推进的状态」，会随机器快慢漂移。现在：

- 等 `__pcol` 就绪（`viewState === 4`）这个**状态**，`--wait` 变成它的**超时上限**
  （参数照旧保留，默认 6 s）；
- 设完机位后等**至少 3 个合成帧**——真正要等的是「渲染循环按新机位画出一帧」，
  而不是墙钟；
- 采样前后校验 `performance.timeOrigin` 未变（并行代理改 `packages/client/src/**`
  会触发 Vite 的 HMR 整页 reload），变了就整轮重试。
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Any

try:
    from playwright.sync_api import Error as PWError
    from playwright.sync_api import TimeoutError as PWTimeout
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright", file=sys.stderr)
    raise SystemExit(2) from None


#: 页面就绪：调试句柄可用 + 22 颗球的网格已经建好（`viewState === 4` 是 READY）
READY = """
() => {
  const h = globalThis.__pcol;
  return Boolean(
    h && h.view && h.view.viewState === 4 && h.view.ballMeshes && h.view.ballMeshes.length
  );
}
"""

#: 合成帧计数器 + 等待条件（自愈版本，理由见 `tools/smoke_render.py` 的同名常量：
#: 计数器要在 Babylon 的 renderLoop 之后注册；HMR 整页重载会清空 `window.*`，
#: 所以每次轮询都检查 `timeOrigin`，变了就重装并立刻抛错让外层整轮重试）
WAIT_FRAMES = """
(n) => {
  const origin = performance.timeOrigin;
  if (window.__probeFrameOrigin === undefined) {
    window.__probeFrameOrigin = origin;
    window.__probeFrameCount = 0;
    const tick = () => { window.__probeFrameCount += 1; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  } else if (window.__probeFrameOrigin !== origin) {
    throw new Error('页面在等帧期间被整页重载（timeOrigin 变了）');
  }
  return window.__probeFrameCount >= n;
}
"""

#: 换机位后至少等这么多**合成帧**（替代原来固定等 2.5 s）
CAMERA_FRAMES = 3

#: 位置等待：机位真的落到相机对象上了（`setCameraPose` 是同步赋值，
#: 所以这一项通常**立即**成立；它真正的作用是「机位改完才截图」这个语义断言）
WAIT_POSE = """
(r) => {
  const h = globalThis.__pcol;
  const cam = h && h.view ? h.view.camera : null;
  return Boolean(cam) && Math.abs(cam.radius - r) < 1e-9;
}
"""

#: 整轮重试上限（被 HMR 整页重载打断时）
MAX_ATTEMPTS = 3

#: 改机位的页面内脚本（与原实现逐字一致，只是参数从 evaluate 传进来）
CAMERA_JS = """
(a) => {
  const h = globalThis.__pcol;
  if (!h || !h.view) return 'no view';
  const balls = h.view.ballMeshes;
  if (!balls || !balls.length) return 'no balls';
  const b = balls[a.ball];
  if (!b) return 'ball ' + a.ball + ' missing';
  // ⚠️ 相机有 lowerRadiusLimit = 0.8，会把我设的小半径夹回去，
  //    所以诊断时要先放开限制
  const cam = h.view.camera;
  if (cam) { cam.lowerRadiusLimit = 0.02; cam.upperRadiusLimit = 50; }
  // 直接看这颗球的包围盒中心
  const c = b.getBoundingInfo().boundingSphere.centerWorld;
  h.view.setCameraPose(c, a.radius, Math.PI * 0.5, Math.PI * 0.5);
  return 'ok ' + b.name;
}
"""


def wait_stable(page: Any, seconds: float = 1.5, timeout: float = 40.0) -> float:
    """等 `performance.timeOrigin` 连续 `seconds` 秒不变，返回它。

    并行代理改 `packages/client/src/**` 会触发 Vite 整页 reload。先确认页面稳定，
    再开始采样；采样完与结束时的 `timeOrigin` 比对（见 `run_once`）。
    （写法照 `tools/_cam_probe.py` 的 `wait_stable()`；里面的 200 ms 是**轮询间隔**，
    不承载语义。）
    """
    deadline = time.time() + timeout
    last: float | None = None
    stable_since = 0.0
    while time.time() < deadline:
        cur = float(page.evaluate("() => performance.timeOrigin"))
        now = time.time()
        if cur != last:
            last, stable_since = cur, now
        elif now - stable_since >= seconds:
            return float(last)
        page.wait_for_timeout(200)
    return float(last if last is not None else 0.0)


def run_once(pw: Any, args: argparse.Namespace, out: Path) -> dict[str, Any]:
    """跑**一轮**：开页面 → 等就绪 → 换机位 → 等帧 → 截图。"""
    console: list[str] = []
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("console", lambda m: console.append(f"[{m.type}] {m.text[:300]}"))
    try:
        page.goto(args.url + args.query, wait_until="load", timeout=60_000)
        # ⚠️ 原来是固定等 `--wait` 秒。它想等的是「页面就绪」——那就等这个状态：
        #    `__pcol` 在 + `viewState === 4`（READY）。`--wait` 保留为**超时上限**。
        try:
            page.wait_for_function(READY, timeout=max(1.0, args.wait) * 1000)
        except PWTimeout:
            print(f"⚠️ 等了 {args.wait:.1f}s 页面仍未就绪（继续尝试定位）")
        origin0 = wait_stable(page)

        ok = page.evaluate(CAMERA_JS, {"ball": args.ball, "radius": args.radius})
        print("相机定位:", ok)

        # ---- 等机位生效 + 至少 3 个合成帧（替代原来固定等 2.5 s）----
        try:
            page.wait_for_function(WAIT_POSE, arg=args.radius, timeout=10_000)
        except PWTimeout:
            print("⚠️ 机位未在 10 s 内落到相机上（继续截图）")
        page.wait_for_function(WAIT_FRAMES, arg=CAMERA_FRAMES, timeout=30_000)

        page.locator("#render-canvas").screenshot(path=str(out))
        origin1 = float(page.evaluate("() => performance.timeOrigin"))
    finally:
        browser.close()
    return {"console": console, "origin0": origin0, "origin1": origin1}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out/ball-zoom.png")
    ap.add_argument("--ball", type=int, default=0)
    ap.add_argument("--radius", type=float, default=0.35)
    ap.add_argument(
        "--wait",
        type=float,
        default=6.0,
        help="等「页面就绪（__pcol + viewState == 4）」的超时上限（秒）",
    )
    ap.add_argument("--query", default="")
    args = ap.parse_args()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    res: dict[str, Any] | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        with sync_playwright() as pw:
            try:
                res = run_once(pw, args, out)
            except PWError as exc:
                # Playwright 的异常消息里带多行 JS stack，压成一行再打印，免得日志被撕开
                msg = " ".join(str(exc).split())[:140]
                print(f"⚠️ 第 {attempt} 次被页面重载打断（{msg}），整轮作废，重试…")
                res = None
        if res is None:
            continue
        if res["origin1"] == res["origin0"]:
            break
        print(
            f"⚠️ 第 {attempt} 次截图期间页面被整页重载"
            f"（timeOrigin {res['origin0']} → {res['origin1']}），重试…"
        )

    if res is None:
        print("❌ 诊断失败：页面一直在被重载（很可能是并行代理正在改 packages/client/**）", file=sys.stderr)
        return 1

    print("截图:", out)
    for line in res["console"]:
        if any(k in line for k in ("error", "Error", "warn", "pcol")):
            print("  ", line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
