#!/usr/bin/env python3
"""M4a 验收探针：验证「真的能打一杆」。

它做四件事：

1. 证明**球的渲染位置与物理位置同源**：比对 `__pcol.api.ballPositions()`
   与 `physicsBallPositions()` 的逐球坐标；
2. 用**真实的键盘/鼠标事件**走完整交互链：`W` 进瞄准 → `A` 绕母球转（改瞄准角）
   → 滚轮调力度 → `Alt`+拖动加塞 → `Space` 出杆；
3. 等球全部停稳，报告每颗球的位移、`ShotLog` 摘要、规则判罚与局面推进；
4. 存三张截图（站立 / 瞄准 / 打完）。

用法：
    uv run python tools/shoot_probe.py

## 本脚本的两条「取证纪律」

（一）**等状态，不等时间**：所有「等某个会随帧推进的状态」的地方都用
`page.wait_for_function(状态到位)`，不用固定 `page.wait_for_timeout(ms)`。
理由与本工程的真实案例见下面 `wait_state()` 的注释。

（二）**防「页面被整页重载」**：并行代理改 `packages/client/src/**` 会触发
Vite 的 HMR 整页 reload，它会清掉 `__pcol`、换掉 `performance.timeOrigin`，
并让 `page.evaluate` / 截图抛 `Execution context was destroyed` /
`Element is not attached to the DOM`。本脚本因此会**等页面稳定**、
采样后再**校验 `timeOrigin` 没变**，变了就把整轮丢掉重来。
"""

from __future__ import annotations

import argparse
import contextlib
import io
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

try:
    from playwright.sync_api import Error as PWError
    from playwright.sync_api import TimeoutError as PWTimeout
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
  /*
   * ⚠️ 这里**不能** `return null`：`null` 与「合法但没数据」在 Python 侧分不开，
   *    而 `__pcol` 缺失（页面被 HMR 整页重载）是**中断**，不是结论。
   *    抛出的 JS 异常会被 Playwright 包成 `Error`（PWError）⇒ 走整轮重试。
   */
  if (!h || !h.api) throw new Error('__pcol 缺失（页面被整页重载？）');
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
  /*
   * ⚠️ 同 `SNAPSHOT`：`__pcol` 缺失是**中断**（要重试），而 `lastShot()` 返回 null
   *    是**合法结果**（这一轮真的没拿到记录 ⇒ 结论该报 ❌）。两者必须分得开。
   */
  if (!h || !h.api) throw new Error('__pcol 缺失（页面被整页重载？）');
  return h.api.lastShot();
}
"""


class ProbeInterrupted(RuntimeError):
    """**可重试的中断**：页面被整页重载 / 执行上下文被销毁 / `__pcol` 消失。

    ⚠️ 为什么需要它：采集路径上原来写的是 `assert snap is not None`，
    抛的是 `AssertionError`——而 `main()` 只捕获 `PWError`（= `playwright.sync_api.Error`），
    于是**重试机制一次都没用上**，进程直接带 traceback 退出（真实的翻车现场）。

    现在规则是：**采集路径上不允许出现裸 `assert`**；所有「页面消失 / 执行上下文被销毁 /
    `__pcol` 不见 / 快照读不到」都必须是这种明确的、可重试的中断，
    由 `main()` 与 `PWError` 一起捕获并整轮重试；重试用尽则打印
    「❌ 取证失败：页面一直在被重载」并返回**确定的**退出码（不是 traceback）。
    """


def snapshot(page: Any, what: str) -> dict[str, Any]:
    """读一次页面状态快照；读不到（页面已消失）⇒ 抛**可重试**的中断。

    双保险：`SNAPSHOT` 的 JS 侧已经会对 `__pcol` 缺失抛错，这里再挡一次
    「evaluate 竟然返回了非 dict」（例如页面正在导航，Playwright 返回了意外值）。
    """
    snap = page.evaluate(SNAPSHOT)
    if not isinstance(snap, dict):
        raise ProbeInterrupted(f"{what}：页面状态快照读不到（__pcol 可能已被整页重载清掉）")
    return snap


#: 出杆动画 + 物理发杆的**逐帧**追踪记录器（页面内 rAF 轮询）。
#:
#: ⚠️ 为什么要放在页面内：`evaluate` 的往返在 headless 软件渲染下要几百毫秒。
#: 如果在 Python 侧「等到 `pending == true`，再 evaluate 读一次快照」，第二次读取时
#: 动画往往**已经结束**——实测就是如此：状态等到了，打印出来却是 `pending: False`，
#: 那句「球杆动画中」就成了假话。这里在同一帧里既判断状态、又取值，读数不带滞后。
#:
#: ⚠️ 而且必须先**装好记录器再按 Space**：出杆动画只有 ~0.5 s，等按完键再 evaluate
#: 安装，可能连动画开头都错过（所以这里不用「安装即等待」的 Promise 写法）。
#:
#: 记录到 `window.__strokeTrace`：
#: `startMs`/`startState` = 观察到出杆动画启动（`pending == true`）的那一帧；
#: `physicsMs` = `pending` 变回 false（= 物理真的发杆）的那一帧；
#: `v` = 那一刻的母球速度；`done` = 追踪结束（`startMs` 为 null 即「动画没启动」）。
STROKE_RECORDER = """
() => {
  const h = globalThis.__pcol;
  const t0 = performance.now();
  const out = { startMs: null, startState: null, physicsMs: null, v: null, done: false };
  window.__strokeTrace = out;
  const tick = () => {
    const st = h.api.strokeState();
    const now = Math.round(performance.now() - t0);
    if (out.startMs === null) {
      if (st.pending) { out.startMs = now; out.startState = st; }
    } else if (!st.pending) {
      out.physicsMs = now;
      out.v = h.api.cueVelocity();
      out.done = true;
      return;
    }
    if (now > 15000) { out.done = true; return; }
    requestAnimationFrame(tick);
  };
  tick();
}
"""


# ================================================================ 确定性等待
#
# ## 为什么不用固定 `wait_for_timeout`
#
# 本工程踩过一次坑：`tools/verify_fpc.py` 原来在 `press s` 之前做了两次全屏截图
# （headless 软件渲染下一张要数秒），把「站起补间」的等待时间吃掉大半，于是采样窗口
# 跨过了**未完成的补间**，读到一个**根本不存在的**「拖动导致相机平移 0.48323 m」。
# 用「完全不碰鼠标」的对照组才证明那个数字与拖动毫无因果关系。
# 修法就是下面这些函数：**等状态，不等时间**。
#
# ## 两条纪律
#
# 1. 等待条件必须表达**真实语义**（``aimTransition == 1`` / ``phase == 1`` /
#    ``pending == true`` …），而不是「大概等这么久应该好了」；
# 2. 确实等不到状态的地方（例如「等一个不改变任何状态的输入被处理」）退化为
#    「等若干帧 + 注释说明原因」，并在报告里如实列出。

#: 页面内「合成帧计数器」+ 等待条件。
#:
#: ⚠️ 注册时机：它在页面启动完成之后才由 Python 装上，所以 `requestAnimationFrame`
#: 的注册顺序**晚于** Babylon 的 `engine.runRenderLoop()`——同一帧里 Babylon 先渲染、
#: 计数器后自增。因此「计数 ≥ N」⇒ 场景至少渲染了 N 帧。
#:
#: ⚠️ 它还必须能**自愈**：HMR 整页重载会清空 `window.*`，固定写法的计数器在 reload
#: 之后就再也不涨，等待会一路干到超时。这里每次轮询都检查 `timeOrigin`：变了就重装，
#: 并且**立刻抛错**让外层整轮重试（比干等超时快得多）。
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

#: 页面启动后至少等这么多**合成帧**（替代原来固定等 1.2 s）
RENDER_FRAMES = 10

#: 被 HMR 整页重载打断时，整轮重试的上限
#: （并行代理密集改 `packages/client/src/**` 时，一轮下来可能连撞好几次）
MAX_ATTEMPTS = 5


def wait_state(
    page: Any, expr: str, what: str, timeout_ms: int = 5_000, arg: Any = None
) -> bool:
    """等一个**页面内的真实状态**到位，返回是否等到。

    - 等到 → `True`；
    - **超时** → 打印 `❌`（这是真实的功能失败，不重试）并返回 `False`；
    - 页面被 HMR 整页重载（`Execution context was destroyed` /
      `Element is not attached to the DOM` 等）→ 抛出去，由 `main()` 的整轮重试处理。
    """
    try:
        page.wait_for_function(expr, arg=arg, timeout=timeout_ms)
        return True
    except PWTimeout:
        print(f"  ❌ 等了 {timeout_ms} ms，「{what}」仍未到位")
        return False


def wait_frames(page: Any, frames: int, timeout_ms: int = 30_000) -> None:
    """等页面至少合成出 `frames` 帧（等渲染状态，不等墙钟时间）。

    页面被整页重载时会抛错（见 `WAIT_FRAMES` 的注释），由 `main()` 的整轮重试处理。
    """
    page.wait_for_function(WAIT_FRAMES, arg=frames, timeout=timeout_ms)


def wait_stable(page: Any, seconds: float = 2.5, timeout: float = 60.0) -> float:
    """等 `performance.timeOrigin` 连续 `seconds` 秒不变，返回它。

    并行代理改 `packages/client/src/**` 会触发 Vite 整页 reload。先确认页面稳定，
    再开始采样；采样完用返回的值与结束时的 `timeOrigin` 比对（见 `_run_once_inner`）。
    写法照 `tools/_cam_probe.py` 的 `wait_stable()`。

    这里的 `wait_for_timeout(200)` 是**轮询间隔**，不承载语义。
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


def wait_aim(page: Any, target: int, timeout_ms: int = 30_000) -> bool:
    """等 STAND↔AIM 姿态补间**真的**走完（`aimTransition === target`）。

    ⚠️ 这里**不能**用固定等待代替：补间是按 `dt` 累积推进的，每帧最多推进
    `8/72 ≈ 11%`（防大跳钳位），headless 软件渲染只有几 fps 时，墙钟 2 s 内补间
    根本走不完（`tools/verify_fpc.py` 实测：按 `s` 之后 2 s，`aimTransition`
    还停在 0.333 或 0.222）。原来的 `wait_for_timeout(1600)` / `(2000)` / `(2200)`
    正是踩在这里——机器越慢、并行负载越重，读到的中间态越离谱。
    """
    return wait_state(
        page,
        f"() => globalThis.__pcol.view.firstPersonController.aimTransition === {target}",
        f"aimTransition == {target}（姿态补间走完）",
        timeout_ms=timeout_ms,
    )


def _run_once_inner(pw: Any, args: argparse.Namespace, out_dir: Path) -> dict[str, Any]:
    """跑**一轮**完整取证：打开页面 → 真实键鼠走一遍 → 出杆 → 等球停 → 收尾。

    ⚠️ 只采集/打印，不做最终判定（判定在 `main()`）——这样「页面被 HMR 整页重载」
    可以把整轮丢掉重来，而不是让结论半真半假。

    返回的 `origin0` / `origin1` 是这一轮开始/结束时的 `performance.timeOrigin`。
    """
    console: list[dict[str, str]] = []
    errors: list[str] = []
    bad: list[dict[str, Any]] = []
    checks: dict[str, bool] = {}

    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("console", lambda m: console.append({"type": m.type, "text": m.text[:400]}))
    page.on("pageerror", lambda e: errors.append(str(e)[:400]))
    page.on(
        "response",
        lambda r: bad.append({"url": r.url, "status": r.status}) if r.status >= 400 else None,
    )

    try:
        page.goto(args.url, wait_until="domcontentloaded", timeout=30_000)
        page.wait_for_function(READY, timeout=60_000)
        # ⚠️ 原来这里是固定等 1.2 s。它想等的是「渲染循环已经跑起来、页面稳定」——
        #    那就等状态：先等 `timeOrigin` 连续 1.5 s 不变（顺手把并行代理的 HMR
        #    整页 reload 挡在采样之前），再等至少 10 个合成帧。
        origin0 = wait_stable(page)
        wait_frames(page, RENDER_FRAMES)

        print("=" * 70)
        print("① 球的渲染位置 vs 物理位置（同源验证）")
        print("=" * 70)
        # ⚠️ 原来这里是 `snap = page.evaluate(SNAPSHOT); assert snap is not None`：
        #    `AssertionError` 不是 `PWError`，会**绕过整轮重试**直接带 traceback 崩掉进程。
        #    现在读不到快照就是 `ProbeInterrupted`（可重试中断）。
        snap = snapshot(page, "① 同源验证")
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
        # 原来这里只打印不一致颗数，不参与结论；现在它是结论的一部分（增强，不是放宽）
        checks["渲染位置与物理位置逐球一致（22 颗）"] = mismatches == 0

        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-1-stand.png"))
        before = [dict(b) for b in snap["physics"]]
        print(f"  HUD: {json.dumps(snap['hud'], ensure_ascii=False)}")

        print()
        print("=" * 70)
        print("② 真实键盘/鼠标事件：W 蹲下瞄准 → A 绕母球转 → 滚轮力度 → Alt+拖动加塞")
        print("=" * 70)
        page.click("#render-canvas")

        page.keyboard.press("w")
        # ⚠️ 原来是 `wait_for_timeout(1600)`（注释写「站立→瞄准过渡是 1.2 s」）。
        #    补间按 `dt` 累积推进，低帧率下 1.6 s 墙钟可能走不完 → 读到半蹲的中间态。
        #    这里等 `aimTransition === 1`（补间真的走完）。
        checks["W 之后瞄准补间走完（aimTransition == 1）"] = wait_aim(page, 1)
        s1 = snapshot(page, "页面状态快照")
        print(f"  按 W 之后： fpc={json.dumps(s1['fpc'], ensure_ascii=False)}")
        print(f"              eye 位置 = {s1['pose']['eye']}")
        print(f"              lookAt   = {s1['pose']['lookAt']}")

        # A = 绕**母球**转 → 改变瞄准角（原版就是这样瞄准的）。
        # ⚠️ 「按住多久」是**输入时长**，本质上无法变成状态；但「A 有没有改到瞄准角」
        #    是状态。所以：按住 A **直到瞄准角真的变了 ≥ 0.5°**（超时 3 s），再松开。
        #    松开后等 2 帧让 keyup 落定（替代原来的固定 400 ms —— 那 400 ms 的
        #    真实语义只是「让输入在下一帧生效」，没有任何东西需要等 400 毫秒）。
        yaw0 = page.evaluate("() => globalThis.__pcol.input.snapshot().aimYawDeg")
        page.keyboard.down("a")
        try:
            checks["A 键真的改了瞄准角（绕母球转）"] = wait_state(
                page,
                "(y0) => Math.abs(globalThis.__pcol.input.snapshot().aimYawDeg - y0) >= 0.5",
                "按住 A 后瞄准角变化 ≥ 0.5°",
                timeout_ms=3_000,
                arg=yaw0,
            )
        finally:
            page.keyboard.up("a")
        wait_frames(page, 2)
        s2 = snapshot(page, "页面状态快照")
        print(f"  按 A 之后： aimYaw={s2['fpc']['aimYawDeg']}°（绕母球转改瞄准角）")

        # 滚轮调力度（原版：strokePower += 5e-4 * deltaY）
        page.mouse.move(640, 360)
        page.mouse.wheel(0, 200)
        # 滚轮是同步派发的输入事件，力度会立刻更新 → 直接等**力度到位**（0.5 + 200×5e-4）
        checks["滚轮调力度到位（power == 0.6）"] = wait_state(
            page,
            "(v) => Math.abs(globalThis.__pcol.input.snapshot().power - v) < 1e-9",
            "滚轮 +200 之后 power == 0.6",
            timeout_ms=5_000,
            arg=0.6,
        )
        s3 = snapshot(page, "页面状态快照")
        print(f"  滚轮 +200 之后：power={s3['fpc']['power']}（0.5 → +200×5e-4 = 0.6）")

        # Alt + 滚轮调仰角（原版：moveStickAngleV(2e-4 * -deltaY)）
        #
        # ⚠️ 往下滚只是把仰角**夹到下限 0**（它本来就是 0）⇒ 这次输入**不改变任何
        #    可观测状态**，"等状态"在这里无从谈起。所以退化为「等它被下一帧处理掉」：
        #    等 2 帧，然后断言仰角确实还是 0（下限夹紧没被破坏）。
        page.keyboard.down("Alt")
        page.mouse.wheel(0, 300)
        page.keyboard.up("Alt")
        wait_frames(page, 2)
        s4 = snapshot(page, "页面状态快照")
        print(f"  Alt+滚轮 +300 之后：elevation={s4['fpc']['elevationDeg']}°（应为 0）")
        checks["Alt+滚轮 +300 之后仰角仍为 0（下限夹紧）"] = s4["fpc"]["elevationDeg"] == 0
        # 往上滚 → deltaY 负 → elevation 变大（这次**有**可观测状态可等）
        page.keyboard.down("Alt")
        page.mouse.wheel(0, -200)
        page.keyboard.up("Alt")
        checks["Alt+滚轮 −200 之后仰角真的变大"] = wait_state(
            page,
            "(v) => globalThis.__pcol.input.snapshot().elevationDeg > v",
            "Alt+上滚之后 elevationDeg > 0",
            timeout_ms=5_000,
            arg=0.0,
        )
        s4b = snapshot(page, "页面状态快照")
        print(f"  Alt+滚轮 −200 之后：elevation={s4b['fpc']['elevationDeg']}°（0.25π=45° 上限）")

        # Alt + 拖动加塞（原版：moveStickTip(-dx, -dy)，往上拖 = 高杆、往右拖 = 右塞）
        page.keyboard.down("Alt")
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(700, 320, steps=8)
        page.mouse.up()
        page.keyboard.up("Alt")
        checks["Alt+拖动真的加了塞（右塞 + 高杆）"] = wait_state(
            page,
            "() => { const s = globalThis.__pcol.input.snapshot();"
            " return s.sideSpin > 0 && s.verticalSpin > 0; }",
            "Alt+右拖 60px/上拖 40px 之后 sideSpin > 0 且 verticalSpin > 0",
            timeout_ms=5_000,
        )
        s5 = snapshot(page, "页面状态快照")
        print(f"  Alt+右拖 60px / 上拖 40px：sideSpin={s5['fpc']['sideSpin']} "
              f"verticalSpin={s5['fpc']['verticalSpin']}（正 = 右塞 / 高杆）")

        # C 清塞
        page.keyboard.press("c")
        checks["C 键清塞（两项都归零）"] = wait_state(
            page,
            "() => { const s = globalThis.__pcol.input.snapshot();"
            " return s.sideSpin === 0 && s.verticalSpin === 0; }",
            "按 C 之后 sideSpin == 0 且 verticalSpin == 0",
            timeout_ms=5_000,
        )
        s6 = snapshot(page, "页面状态快照")
        print(f"  按 C 清塞之后：sideSpin={s6['fpc']['sideSpin']} verticalSpin={s6['fpc']['verticalSpin']}")

        # R 复位视角（瞄准态 = 侧向转头归零）
        #
        # ⚠️ 同样没有可观测状态可等：本探针从头到尾没拖过鼠标，侧向偏移本来就是 0，
        #    `R` 只是把它再置 0（"等一个不改变状态的输入被处理"）。退化为等 2 帧。
        page.keyboard.press("r")
        wait_frames(page, 2)

        # V 切观察相机再切回来（证明相机模式切换可用）—— 这两步**有**明确状态可等
        page.keyboard.press("v")
        checks["V 键切到观察相机"] = wait_state(
            page,
            "() => globalThis.__pcol.view.cameraMode === 'observer'",
            "按 V 之后 cameraMode == observer",
            timeout_ms=10_000,
        )
        cam_obs = page.evaluate("() => globalThis.__pcol.view.cameraMode")
        page.keyboard.press("v")
        checks["V 键切回第一人称相机"] = wait_state(
            page,
            "() => globalThis.__pcol.view.cameraMode === 'fpc'",
            "再按 V 之后 cameraMode == fpc",
            timeout_ms=10_000,
        )
        cam_fpc = page.evaluate("() => globalThis.__pcol.view.cameraMode")
        print(f"  V 键切换相机：{cam_obs} → {cam_fpc}")

        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-2-aim.png"))
        print(f"  瞄准参数： {json.dumps(s6['fpc'], ensure_ascii=False)}")

        # 直接用 api 把瞄准角摆回 +X（正对红球堆），让这一杆是个「有意义的开球」。
        # ⚠️ 真人玩家是用 A/D 绕母球转来做到这一点的（上面已证明 A 确实改了 aimYaw），
        #    这里用 api 只为让取证的一次出杆落在红球堆上，省掉 6 秒绕行。
        page.evaluate("() => globalThis.__pcol.api.setAimYaw(0.0)")
        checks["api 把瞄准角摆到 +X（aimYawDeg == 0）"] = wait_state(
            page,
            "() => Math.abs(globalThis.__pcol.input.snapshot().aimYawDeg) < 1e-9",
            "setAimYaw(0) 之后 aimYawDeg == 0",
            timeout_ms=5_000,
        )
        s6b = snapshot(page, "页面状态快照")
        print(f"  （探针用 api 把瞄准角摆到 +X 正对红球堆）aimYaw={s6b['fpc']['aimYawDeg']}°")
        # 截图前等 3 帧（替代原来的固定 400 ms：它只是想「让新姿态合成进画面」）
        wait_frames(page, 3)
        page.locator("#render-canvas").screenshot(path=str(out_dir / "m4a-2b-aim-reds.png"))

        print()
        print("=" * 70)
        print("③ SPACE 出杆 → 等球停 → 判罚")
        print("=" * 70)
        # ⚠️ 先装逐帧记录器，**再**按 Space（见 `STROKE_RECORDER` 的注释：出杆动画只有
        #    ~0.5 s，装晚了会连开头都错过）。原来的固定 `wait_for_timeout(120)` 之后再读
        #    一次快照，机器慢时会读到「动画还没启动」或「动画早结束了」两个假象。
        #
        #    背景（2026-11 起）：出杆**有动画**，物理被推迟（原版 `_phxStrokeDelay`）。
        #    原版 `_launchShot` 把 `tipMotion.launch(ctl)` 的返回值当延迟，
        #    接触那一刻才 `simulator.stroke(...)`。所以这里分两步看。
        page.evaluate(STROKE_RECORDER)
        t0 = time.time()
        page.keyboard.press("Space")
        try:
            page.wait_for_function(
                "() => Boolean(window.__strokeTrace && window.__strokeTrace.done)",
                timeout=20_000,
            )
        except PWTimeout:
            print("  ⚠️ 出杆动画追踪等待超时（取回已完成的部分）")
        trace = page.evaluate("() => window.__strokeTrace") or {}
        checks["Space 之后出杆动画启动（pending == true）"] = trace.get("startMs") is not None
        if trace.get("startMs") is not None:
            print(f"  出杆后 +{trace['startMs']} ms：球杆动画中 {trace['startState']}")
        else:
            print("  ❌ 没有观察到出杆动画启动（pending 从未为 true）")
        print("    （S1 回拉 0.3+0.3·easeOut(power) s → S2 送杆到触球点；物理在这之后才发杆）")
        # ⚠️ 原来是固定等 400 ms 再读 `phase`。要等的状态是**物理真的开始跑**
        #    （`phase == 1`，`MatchPhase.SIMULATING`）。
        checks["物理真的发杆（phase == 1 SIMULATING）"] = wait_state(
            page,
            "() => globalThis.__pcol.api.phase() === 1",
            "发杆后 phase == 1（SIMULATING）",
            timeout_ms=8_000,
        )
        anim2 = page.evaluate("() => globalThis.__pcol.api.strokeState()")
        phase_after = page.evaluate("() => globalThis.__pcol.api.phase()")
        cuev = trace.get("v")
        print(
            f"  发杆那一帧（+{trace.get('physicsMs')} ms，即出杆动画结束）：{anim2}"
            f"  phase = {phase_after}（1 = SIMULATING）"
        )
        if cuev:
            speed = math.sqrt(cuev["x"] ** 2 + cuev["y"] ** 2 + cuev["z"] ** 2)
            yaw = math.degrees(math.atan2(cuev["z"], cuev["x"]))
            print(f"  母球初速度 v = {cuev}  |v| = {speed:.3f} m/s  方向 yaw = {yaw:.2f}°")
            print(f"  （瞄准角 aimYaw = {s6b['fpc']['aimYawDeg']}°，两者应当一致）")

        # 「等球停」本来就应该是等状态（这里原本就是 `wait_for_function`，保持不动）：
        # `phase` 回到 READY(0) 且这一杆的记录已经出来。
        settled = False
        try:
            page.wait_for_function(
                "() => { const h = globalThis.__pcol; return h && h.api.phase() === 0 && h.api.lastShot(); }",
                timeout=args.settle_timeout * 1000,
            )
            settled = True
        except PWTimeout:
            settled = False
        elapsed = time.time() - t0
        print(f"  球全部静止：{settled}（耗时 {elapsed:.1f}s）")

        shot = page.evaluate(SHOT)
        after_snap = snapshot(page, "页面状态快照")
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
        checks["出杆后真的有球动了"] = moved > 0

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
                # ⚠️ 真正落盘推迟到 `main()`：被重载作废的那一轮不该污染
                #    `m4a-shot-record.json`（这行「已写入」留在输出缓冲里，
                #    会在 `main()` 真的写完之后随整轮输出一起 flush）。
                print(f"  完整记录已写入 {out_dir / 'm4a-shot-record.json'}")
        else:
            print("  ❌ 没有拿到 ShotRecord")

        print()
        print("  打完之后的 HUD：")
        print("  " + json.dumps(after_snap["hud"], ensure_ascii=False))

        # 原版出杆后 0.5 s 自动起身（`_strokToStandUpDelay = .5`）+ 1.2 s 补间。
        # ⚠️ 原来是固定等 2.2 s 再读一次 `fpc`。补间按 `dt` 累积推进，低帧率下
        #    2.2 s 墙钟走不完 ⇒ 读到「还没站起来」的中间态。这里等**真的站起来**：
        #    `state == STAND` 且 `aimTransition == 0`。
        checks["出杆后自动起身（STAND 且补间走完）"] = wait_state(
            page,
            "() => { const s = globalThis.__pcol.input.snapshot();"
            " return s.state === 'STAND' && s.transition === 0; }",
            "出杆后自动起身（state == STAND 且 transition == 0）",
            timeout_ms=30_000,
        )
        auto = snapshot(page, "页面状态快照")
        print()
        print("  等「0.5 s 自动起身 + 1.2 s 过渡」走完：")
        print(f"    fpcState={auto['fpc']['state']}（STAND = 自动起身成功）"
              f" transition={auto['fpc']['transition']}")
        print(f"    eye={auto['pose']['eye']}（站立态应当是 1.7 m 眼高）")
        checks["站立态眼高 1.7 m"] = abs(float(auto["pose"]["eye"]["y"]) - 1.7) < 0.05

        origin1 = float(page.evaluate("() => performance.timeOrigin"))
    finally:
        browser.close()

    return {
        "console": console,
        "errors": errors,
        "bad": bad,
        "checks": checks,
        "settled": settled,
        "shot": shot,
        "moved": moved,
        "origin0": origin0,
        "origin1": origin1,
    }


def run_once_buffered(
    pw: Any, args: argparse.Namespace, out_dir: Path, buffer: io.StringIO
) -> dict[str, Any]:
    """跑一轮取证，把这一轮的 stdout 收进 `buffer`。

    ⚠️ 为什么要缓冲：这一轮可能中途被 HMR 整页重载污染、随后被判定作废并整轮重试。
    如果那些行**已经打印出去**，扫一眼输出的人会把「球全部静止：False」
    「共 0 颗球发生位移」「❌ 没有拿到 ShotRecord」当成结论——那正是本工程最怕的
    「尺子量出错数」（比「量不准」糟得多）。所以：

    - 整轮 stdout 先收进内存（`contextlib.redirect_stdout` 到 `StringIO`，
      等价于「list of str」，但不必把 `_run_once_inner` 里几十处 `print` 全改成 `append`）；
    - **只有被判定有效的那一轮**（`origin1 == origin0` 且没被中断）才在 `main()`
      里整体 flush；被中断的轮连 buffer 都不会留下。
    """
    with contextlib.redirect_stdout(buffer):
        return _run_once_inner(pw, args, out_dir)


def main() -> int:
    ap = argparse.ArgumentParser(description="M4a 打通「能打一杆」的探针")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument("--out", default="tools/.smoke-out")
    ap.add_argument("--settle-timeout", type=float, default=60.0, help="等球停稳的超时（秒）")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 整轮重试：并行代理改 `packages/client/src/**` 会触发 Vite 整页 reload，
    # 中途 reload 会让 `__pcol` 消失、`evaluate`/截图抛「执行上下文被销毁」。
    #
    # ⚠️ 捕获 `(PWError, ProbeInterrupted)`：
    #    - `PWError` = `playwright.sync_api.Error`（评估/截图/等待被打断）；
    #    - `ProbeInterrupted` = 我们自己的**可重试中断**（快照读不到、`__pcol` 缺失）。
    #    绝不能只捕获前者——采集路径上的裸 `assert` 就是那样崩掉整个进程的。
    res: dict[str, Any] | None = None
    report: str | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt > 1:
            # 给并行代理触发的 HMR 更新一点落地时间：否则刚重试就立刻又撞上下一次整页 reload。
            # （这是**重试间隔**，不是「等状态推进」，不承载被测语义。）
            time.sleep(2.0)
        buffer = io.StringIO()
        with sync_playwright() as pw:
            try:
                res = run_once_buffered(pw, args, out_dir, buffer)
            except (PWError, ProbeInterrupted) as exc:
                # Playwright 的异常消息里带多行 JS stack，压成一行再打印，免得日志被撕开
                msg = " ".join(str(exc).split())[:140]
                print(
                    f"⚠️ 第 {attempt} 次取证被页面重载打断"
                    f"（{type(exc).__name__}: {msg}），整轮作废，重试…"
                )
                res = None
                continue
        if res["origin1"] == res["origin0"]:
            report = buffer.getvalue()
            break
        # 这一轮的数据横跨两个页面实例 ⇒ 整轮作废：**它的输出一个字都不许出现**
        # （否则「球全部静止：False」「共 0 颗球发生位移」会被读成结论）
        print(
            f"⚠️ 第 {attempt} 次取证期间页面被整页重载"
            f"（timeOrigin {res['origin0']} → {res['origin1']}），整轮作废，重试…"
        )
        res = None

    if res is None or report is None:
        print(
            "❌ 取证失败：页面一直在被重载（很可能是并行代理正在改 packages/client/**）",
            file=sys.stderr,
        )
        return 1

    # ---- 有效轮：先落盘，再整体输出这一轮的缓冲 ----
    shot = res["shot"]
    if shot and shot.get("rawLog"):
        (out_dir / "m4a-shot-record.json").write_text(
            json.dumps(shot, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
        )
    print(report, end="")

    console: list[dict[str, str]] = res["console"]
    errors: list[str] = res["errors"]
    bad: list[dict[str, Any]] = res["bad"]
    checks: dict[str, bool] = res["checks"]
    settled: bool = res["settled"]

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

    ok = (
        settled
        and shot is not None
        and len(bad_assets) == 0
        and not errors
        and not errs
        and all(checks.values())
    )
    print()
    print("=" * 70)
    print("结论：" + ("✅ 真的能打一杆（球动了、ShotLog 有记录、判罚已出）" if ok else "❌ 有失败项"))
    failed_checks = [k for k, v in checks.items() if not v]
    if failed_checks:
        print("  未通过的确定性检查：")
        for k in failed_checks:
            print(f"    ❌ {k}")
    print("=" * 70)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
