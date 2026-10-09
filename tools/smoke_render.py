#!/usr/bin/env python3
"""渲染冒烟自检（M1 阶段的核心验证工具）。

## 它解决什么问题

M1（渲染）有两个**无法靠单元测试证明**的假设：

1. `babylonjs@3.2.0` 是 **UMD only**（`main = babylon.js`，没有 `module` 字段），
   Vite 的 CJS→ESM 预打包能否让它正常工作；
2. `.babylon` 场景里的**裸名贴图**（`ground-com.jpg`）能否解析到
   ——它们在仓库里放在 `assets/texture/`，而场景按同目录相对路径请求
   `/babylon/ground-com.jpg`，靠 dev server 的**回退查找**兜住。

这两件事只有「真的在浏览器里跑一遍」才能确认。本脚本用 Playwright 做三件事：

- 收集**失败请求**（404/500）与**控制台报错** —— 直接指出是贴图没找到还是 Babylon 挂了
- 读**画布像素统计**（均值/标准差/不同颜色数）—— 区分「渲染出画面」与「黑屏」
- 存一张**截图**，人眼复核

## 用法

```bash
# 先起 dev server（另开一个终端）
pnpm dev

# 再跑自检
uv run python tools/smoke_render.py
```

退出码：`0` = 全部通过；`1` = 有失败项（会打印原因）。
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

try:
    from playwright.sync_api import Error as PWError
    from playwright.sync_api import sync_playwright
except ModuleNotFoundError:  # pragma: no cover
    print("缺少 playwright。请用 uv 安装：uv add --dev playwright", file=sys.stderr)
    print("然后下载浏览器：uv run playwright install chromium", file=sys.stderr)
    raise SystemExit(2) from None


# ---------------------------------------------------------------- 页面内探针

#: 把**截图**（base64 PNG）送回页面，用 2D canvas 统计像素。
#:
#: ## ⚠️ 为什么不直接 `drawImage(webglCanvas)`
#:
#: 最初的做法是在页面里把 WebGL 画布 `drawImage` 到一个 2D 画布再读像素。
#: 实测**拿到的是全黑**（标准差 0.0），但同一时刻 Playwright 的
#: `element.screenshot()` 却拍到了完整场景 —— 也就是说：
#:
#: > WebGL 的绘图缓冲在合成之后就被清掉了，`drawImage` 读到的是空缓冲，
#: > 与「屏幕上有没有画面」根本不是一回事。
#:
#: 这类「探针本身有 bug，却报出被测对象有问题」的误报最浪费时间，
#: 所以判定一律以**真实的合成结果（截图）**为准：把 PNG 送回页面解码再统计。
#: 只依赖 Python 标准库与浏览器自带能力，不需要 Pillow。
PIXEL_STATS_FROM_PNG = """
async (b64) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();

  const W = 320, H = 180;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) return { error: 'no-2d-context' };
  ctx.drawImage(img, 0, 0, W, H);

  const d = ctx.getImageData(0, 0, W, H).data;
  let n = 0, sum = 0, sum2 = 0, min = 255, max = 0;
  const distinct = new Set();
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
    sum += v; sum2 += v * v; n++;
    if (v < min) min = v;
    if (v > max) max = v;
    // 每通道取高 5 位，忽略压缩噪声
    distinct.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    mean: Number(mean.toFixed(2)),
    sd: Number(sd.toFixed(2)),
    min, max,
    distinctColors: distinct.size,
  };
}
"""

#: 等待启动流程结束（成功 → 浮层加 hidden；失败 → 浮层加 error）
WAIT_BOOT = """
() => {
  const el = document.querySelector('#boot-status');
  if (!el) return true;               // 没有浮层就直接算结束
  return el.classList.contains('hidden') || el.classList.contains('error');
}
"""

#: 读取页面上显示的失败原因（如果有）
READ_FAILURE = """
() => {
  const el = document.querySelector('#boot-status');
  if (!el || !el.classList.contains('error')) return null;
  return {
    title: el.querySelector('.title')?.textContent ?? '',
    detail: el.querySelector('#boot-detail')?.textContent ?? '',
  };
}
"""

#: 通过调试句柄读取「渲染装配的事实」。
#:
#: 这几项光看截图判断不了（比如「材质 pass 有没有真的跑到木框上」），
#: 而它们恰恰是最容易在重构中静默失效的地方——所以做成自动断言。
READ_FACTS = """
() => {
  const h = globalThis.__pcol;
  if (!h || !h.view) return null;
  const v = h.view;
  return {
    meshCount: v.meshNames.length,
    ballCount: v.ballMeshes.length,
    hasStick: v.stickHandle ? v.stickHandle.mesh !== null : false,
    beautify: v.beautifyReport,
    table: v.tableMaterialReport,
  };
}
"""


# ---------------------------------------------------------------- 确定性等待
#
# ## 为什么这里不写 `page.wait_for_timeout(1500)`
#
# 本工程已经踩过一次「用固定等待等一个**会随帧推进**的状态」的坑
# （见 `tools/verify_fpc.py` 的 `wait_aim()`：固定等待吃到补间中间态，
# 读出过一个**根本不存在的**「拖动导致相机平移 0.48323 m」）。
# 结论：**等状态，不要等时间**——时间等待会随机器快慢、并行代理的负载而漂移，
# 让同一个脚本「时好时坏」，而坏掉的方向往往是**假失败**（尺子不准）。
#
# 这里要等的状态是「渲染循环已经画出了画面」，它只能靠**数合成帧**表达：
# 帧率越低，同样多的帧就花掉越多墙钟时间——这正是我们想要的（等的是画面，不是时间）。

#: 页面内「合成帧计数器」+ 等待条件（等渲染状态用；见上方说明）。
#:
#: ⚠️ 注册时机很关键：它是在**页面启动完成之后**才由 Python 装上的，所以
#: `requestAnimationFrame` 的注册顺序**晚于** Babylon 的 `engine.runRenderLoop()`——
#: 同一帧里 Babylon 先渲染、这个计数器后自增。因此「计数 ≥ N」⇒ 场景至少渲染了 N 帧。
#: （着色器编译发生在第一帧，所以 N 帧之后必然已经有成品画面。）
#:
#: ⚠️ 它还必须能**自愈**：Vite 的 HMR 整页重载会把 `window.*` 全部清空，
#: 固定写法的计数器在 reload 之后就再也不涨了，`wait_for_function` 会一路干等到超时。
#: 所以这里每次轮询都检查 `timeOrigin`：变了就重装计数器，并且**立刻抛错**，
#: 让外层把整轮丢掉重来（比干等超时快得多）。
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

#: 启动后至少等这么多**合成帧**（替代原来固定等 1.5 s）
RENDER_FRAMES = 10

#: 换上特写机位后至少等这么多帧（替代原来固定等 0.6 s；`setCameraPose` 是同步赋值，
#: 下一帧就生效，这里多等几帧只为让画面真的合成出来）
CLOSEUP_FRAMES = 4

#: 采集轮次上限：被 Vite HMR 整页重载打断时整轮重来（见 `collect()` 的 `origin0/origin1`）
MAX_ATTEMPTS = 4


def wait_frames(page: Any, frames: int, timeout_ms: int = 30_000) -> None:
    """等页面至少合成出 `frames` 帧（等渲染状态，不等墙钟时间）。

    页面被整页重载时会抛错（见 `WAIT_FRAMES` 的注释），由 `main()` 的整轮重试处理。
    """
    page.wait_for_function(WAIT_FRAMES, arg=frames, timeout=timeout_ms)


def wait_stable(page: Any, seconds: float = 2.5, timeout: float = 60.0) -> float:
    """等 `performance.timeOrigin` 连续 `seconds` 秒不变，返回它。

    ⚠️ 本工程是多代理并行开发：别的代理改 `packages/client/src/**` 会触发 Vite 的
    **整页 reload**，它会把 `__pcol`、注入的计数器一起清掉，并换掉 `timeOrigin`。
    所以采集前先等页面稳定，采集后再校验 `timeOrigin` 没变，变了就整轮重试。
    （写法照 `tools/_cam_probe.py` 的 `wait_stable()`。）

    这里的 `wait_for_timeout(200)` 是**轮询间隔**，不是「等状态推进」——
    它只是在两次读 `timeOrigin` 之间让出时间，不承载任何语义。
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


def collect(pw: Any, args: argparse.Namespace, out_dir: Path, shot: Path) -> dict[str, Any]:
    """跑**一轮**采集：打开页面 → 等启动结束 → 等渲染帧 → 截图 → 读渲染装配事实。

    ⚠️ 只采集、不判定：判定留在 `main()`。这样「页面被 HMR 整页重载」
    可以把整轮结果丢掉重来，而不是让检查结果半真半假。

    返回值里的 `origin0` / `origin1` 是这一轮开始/结束时的 `performance.timeOrigin`，
    两者不等 ⇒ 这一轮的数据作废。
    """
    console_msgs: list[dict[str, str]] = []
    page_errors: list[str] = []
    failed_requests: list[dict[str, str]] = []
    http_errors: list[dict[str, Any]] = []

    browser = pw.chromium.launch(headless=True)
    # 用固定视口，让截图可比对
    page = browser.new_page(viewport={"width": 1280, "height": 720})

    page.on(
        "console",
        lambda m: console_msgs.append({"type": m.type, "text": m.text[:400]}),
    )
    page.on("pageerror", lambda e: page_errors.append(str(e)[:400]))
    page.on(
        "requestfailed",
        lambda r: failed_requests.append({"url": r.url, "reason": (r.failure or "unknown")}),
    )
    page.on(
        "response",
        lambda r: (
            http_errors.append({"url": r.url, "status": r.status}) if r.status >= 400 else None
        ),
    )

    try:
        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
    except PWError as exc:
        browser.close()
        return {
            "gotoError": str(exc),
            "console_msgs": console_msgs,
            "page_errors": page_errors,
            "failed_requests": failed_requests,
            "http_errors": http_errors,
        }

    try:
        # ---- 等启动流程结束 ----
        started = time.time()
        booted = False
        try:
            page.wait_for_function(WAIT_BOOT, timeout=args.timeout * 1000)
            booted = True
        except PWError:
            booted = False
        elapsed = time.time() - started

        # ---- 等页面稳定（并行代理改文件会触发 HMR 整页重载）----
        origin0 = wait_stable(page)
        # ---- 等渲染循环真的画出了画面（**替代**原来固定等 1.5 s）----
        wait_frames(page, RENDER_FRAMES)

        failure_box = page.evaluate(READ_FAILURE)
        facts = page.evaluate(READ_FACTS)

        # ---- 截图（判定依据）----
        shot_bytes: bytes | None = None
        try:
            shot_bytes = page.locator("#render-canvas").screenshot(path=str(shot))
        except PWError as exc:
            print(f"⚠️ 截图失败：{exc}")

        if shot_bytes:
            import base64

            probe = page.evaluate(
                PIXEL_STATS_FROM_PNG, base64.b64encode(shot_bytes).decode("ascii")
            )
        else:
            probe = {"error": "screenshot-failed"}

        # ---- 特写截图：把相机移到球堆附近，便于人眼核对球的颜色与球杆姿态 ----
        closeup_path = out_dir / "render-smoke-closeup.png"
        closeup_ok = False
        if args.closeup:
            try:
                moved = page.evaluate(
                    "() => { const h = globalThis.__pcol;"
                    " if (!h || !h.view) return false;"
                    " h.view.focusOnBalls(); return true; }"
                )
                if moved:
                    # 等新机位真的合成出画面（**替代**原来固定等 0.6 s）
                    wait_frames(page, CLOSEUP_FRAMES)
                    page.locator("#render-canvas").screenshot(path=str(closeup_path))
                    closeup_ok = True
            except PWError as exc:
                print(f"⚠️ 特写截图失败：{exc}")

        origin1 = float(page.evaluate("() => performance.timeOrigin"))
    finally:
        browser.close()

    return {
        "console_msgs": console_msgs,
        "page_errors": page_errors,
        "failed_requests": failed_requests,
        "http_errors": http_errors,
        "booted": booted,
        "elapsed": elapsed,
        "failure_box": failure_box,
        "facts": facts,
        "probe": probe,
        "closeup_ok": closeup_ok,
        "origin0": origin0,
        "origin1": origin1,
    }


def _check(ok: bool, label: str, detail: str = "") -> bool:
    mark = "✅" if ok else "❌"
    line = f"{mark} {label}"
    if detail:
        line += f" —— {detail}"
    print(line)
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description="渲染冒烟自检")
    parser.add_argument("--url", default="http://127.0.0.1:5173/", help="开发服务器地址")
    parser.add_argument("--out", default="tools/.smoke-out", help="截图输出目录")
    parser.add_argument("--timeout", type=float, default=45.0, help="等待启动的超时（秒）")
    parser.add_argument(
        "--allow-ws-failure",
        action=argparse.BooleanOptionalAction,
        default=True,
        help=(
            "忽略 /ws 连接失败。M4b 之前没有房间服务，默认忽略；"
            "服务端就位后用 --no-allow-ws-failure 打开严格模式"
        ),
    )
    parser.add_argument("--json", action="store_true", help="只输出 JSON（供脚本消费）")
    parser.add_argument(
        "--closeup",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="额外拍一张球堆特写（需要页面暴露 __pcol 调试句柄，仅开发态有）",
    )
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    shot = out_dir / "render-smoke.png"

    results: list[dict[str, Any]] = []
    failures: list[str] = []

    def record(ok: bool, label: str, detail: str = "") -> None:
        results.append({"ok": ok, "label": label, "detail": detail})
        if not ok:
            failures.append(label if not detail else f"{label} —— {detail}")
        if not args.json:
            _check(ok, label, detail)

    # ---- 采集（带「页面被 HMR 整页重载」防护的整轮重试）----
    collected: dict[str, Any] | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt > 1:
            # 给并行代理触发的 HMR 更新一点落地时间：否则刚重试就立刻又撞上下一次整页 reload。
            # （这是**重试间隔**，不是「等状态推进」，不承载被测语义。）
            time.sleep(2.0)
        with sync_playwright() as pw:
            try:
                collected = collect(pw, args, out_dir, shot)
            except PWError as exc:
                # 页面在采集途中被 reload / 关掉（并行代理改 client 会触发 HMR 整页重载）：
                # 这一轮的数据全部作废，重来。
                # Playwright 的异常消息里带多行 JS stack，压成一行再打印，免得日志被撕开。
                msg = " ".join(str(exc).split())[:140]
                print(f"⚠️ 第 {attempt} 次采集被页面重载打断（{msg}），整轮作废，重试…")
                collected = None
        if collected is None:
            continue
        if "gotoError" in collected:
            break  # 打不开页面：重试没有意义，交给下面原样报错
        if collected["origin1"] == collected["origin0"]:
            break
        print(
            f"⚠️ 第 {attempt} 次采集期间页面被整页重载"
            f"（timeOrigin {collected['origin0']} → {collected['origin1']}），重试…"
        )

    if collected is None:
        print(
            "❌ 采集失败：页面一直在被重载（很可能是并行代理正在改 packages/client/**）",
            file=sys.stderr,
        )
        return 1
    if "gotoError" in collected:
        print(f"❌ 打不开 {args.url}：{collected['gotoError']}", file=sys.stderr)
        print("   请先另开一个终端跑 `pnpm dev`。", file=sys.stderr)
        return 1

    console_msgs: list[dict[str, str]] = collected["console_msgs"]
    page_errors: list[str] = collected["page_errors"]
    http_errors: list[dict[str, Any]] = collected["http_errors"]
    booted: bool = collected["booted"]
    elapsed: float = collected["elapsed"]
    failure_box = collected["failure_box"]
    facts = collected["facts"]
    probe = collected["probe"]
    closeup_ok: bool = collected["closeup_ok"]
    closeup_path = out_dir / "render-smoke-closeup.png"
    # 重试用尽仍不一致 ⇒ 这一轮的截图/像素统计可能横跨两个页面实例，判定要报出来
    reloaded: bool = collected["origin1"] != collected["origin0"]

    # ---------------------------------------------------------- 判定
    if not args.json:
        print("=" * 68)
        print(f"渲染冒烟自检 · {args.url}")
        print("=" * 68)

    record(booted, "启动流程结束（未超时）", f"{elapsed:.1f}s")

    if isinstance(probe, dict) and "error" in probe:
        record(False, "截图可采样", str(probe.get("error")))
    else:
        sd = float(probe.get("sd", 0))
        colors = int(probe.get("distinctColors", 0))
        record(
            int(probe.get("width", 0)) > 0 and int(probe.get("height", 0)) > 0,
            "画布尺寸非零",
            f"{probe.get('width')}×{probe.get('height')}",
        )
        # 纯色（黑屏 / 单色）的标准差接近 0；真实场景有明暗层次
        record(sd > 2.0, "画面非纯色（真的渲染出了东西）", f"标准差={sd}")
        record(colors > 5, "画面有层次", f"不同颜色数={colors}")

    bad_assets = [e for e in http_errors if e["status"] >= 400]
    record(
        not bad_assets,
        "没有资源请求失败（404/500）",
        "; ".join(f"{e['status']} {e['url']}" for e in bad_assets[:5]),
    )
    record(
        not page_errors,
        "没有未捕获的页面异常",
        "; ".join(page_errors[:3]),
    )

    if failure_box:
        record(False, "页面显示的启动错误", f"{failure_box.get('title')}")

    # ---- 渲染装配的事实（只有开发态能读到）----
    if facts is None:
        record(True, "渲染装配事实检查（跳过：生产构建不暴露调试句柄）")
    else:
        record(
            int(facts.get("ballCount", 0)) == 22,
            "22 个球全部创建",
            f"实际 {facts.get('ballCount')}",
        )
        record(bool(facts.get("hasStick")), "球杆模型已加载")
        table = facts.get("table") or {}
        record(
            bool(table.get("tableInner")) and bool(table.get("frame")) and bool(table.get("gameLightScoped")),
            "台面 / 木框材质与 GameLight 改造均已生效",
            f"table={table}",
        )
        beautify = facts.get("beautify") or {}
        record(
            int(beautify.get("materialsDisabled", 0)) > 0,
            "场景美化 pass 已关闭烘焙材质的运行时光照",
            f"处理了 {beautify.get('materialsDisabled')} 个材质",
        )

    # `/ws` 连接失败在 M4b 之前是**预期结果**（没有房间服务）——
    # 它既不是渲染问题也不是资源问题，不该掩盖真正的错误。
    WEBSOCKET_NOISE = ("/ws", "WebSocket connection")
    console_errors = [m for m in console_msgs if m["type"] == "error"]
    ignored_ws: list[dict[str, str]] = []
    blocking = []
    for m in console_errors:
        if args.allow_ws_failure and any(k in m["text"] for k in WEBSOCKET_NOISE):
            ignored_ws.append(m)
        else:
            blocking.append(m)

    record(
        not blocking,
        "控制台没有 error",
        "; ".join(m["text"][:160] for m in blocking[:3]),
    )

    # ⚠️ 页面在采集期间被 Vite HMR **整页重载** ⇒ 这一轮的截图与像素统计可能横跨两个
    #    页面实例，结论不可信。正常路径下这一项**不出现**（重试循环已经换了一轮干净的），
    #    只有 4 轮全部撞上重载才会在这里报出来。
    if reloaded:
        record(
            False,
            "页面在采集期间未被整页重载（timeOrigin 稳定）",
            f"{collected['origin0']} → {collected['origin1']}",
        )

    if ignored_ws and not args.json:
        print(f"ℹ️  已忽略 {len(ignored_ws)} 条 /ws 连接失败（M4b 之前没有房间服务）")

    # ---------------------------------------------------------- 输出
    if args.json:
        print(
            json.dumps(
                {
                    "url": args.url,
                    "screenshot": str(shot),
                    "closeupScreenshot": str(closeup_path) if closeup_ok else None,
                    "probe": probe,
                    "facts": facts,
                    "pageFailure": failure_box,
                    "httpErrors": http_errors,
                    "pageErrors": page_errors,
                    "consoleErrors": blocking,
                    "ignoredWsErrors": len(ignored_ws),
                    "pageReloaded": reloaded,
                    "passed": not failures,
                    "results": results,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        print("-" * 68)
        print(f"截图：{shot}")
        if args.closeup:
            if closeup_ok:
                print(f"特写：{closeup_path}")
            else:
                print("特写：未生成（页面没有暴露 __pcol 调试句柄，属正常——只有开发态才有）")
        info = [m for m in console_msgs if m["type"] == "info"]
        for m in info[:6]:
            print(f"  · {m['text'][:200]}")
        print("-" * 68)
        if failures:
            print(f"❌ 未通过 {len(failures)} 项：")
            for f in failures:
                print(f"   - {f}")
        else:
            print("✅ 全部通过：Babylon 3.2 (UMD) 在 Vite 下可用，贴图解析正常，画面已渲染。")

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
