#!/usr/bin/env python3
"""第一人称相机的**逐帧运动**探针（正式工具，长期保留）。

它是「相机手感」这个子系统的**尺子**：把主人的主观描述（「自己会漂一小段」「瞬移没有过渡」）
变成可复算的数字。2026-11 用它钉死了两个真 bug：

| 用例 | 它量什么 | 修复前 → 修复后 |
|---|---|---|
| `stand-drift-repeat` | 反复「W 蹲下 → S 起身」时相机沿站立椭圆挪了多远 | 8 轮合计 **0.440093 m** → **0.000000 m** |
| `aim-enter` | 进瞄准那一刻的视角跳变，以及之后每帧的转动量 | 第 0 帧 **20.186°** → **3.540°**，前 5 帧由「一帧跳完」变成单调递减 |

2026-11 第四轮**新增** `look-settle` 与 `orbit-release`：
- `look-settle` 量「拖动转视角 → 松手」之后注视点弹簧的**阶跃响应**
  （三列对照：原版线上 / 本工程改前 / 本工程改后）；
- `orbit-release` 量**另一条「转动视角」的路**：按住 A/D 绕桌若干帧后松手，
  相机**还会自己转多远、多少帧才停住**。第四轮找到了这条路上的真 bug
  （原版 `Ke(15, .001)` 的 eps 吸附被整个漏掉）。

用法：
    uv run python tools/camera_motion_probe.py --case stand-drift-repeat --cycles 8
    uv run python tools/camera_motion_probe.py --case aim-enter --drag 1500 --frames 120
    uv run python tools/camera_motion_probe.py --case stand-drift          # 单次往返
    uv run python tools/camera_motion_probe.py --case look-settle --drag 200 --frames 120
    uv run python tools/camera_motion_probe.py --case look-settle --drag 200 --hz 144
    uv run python tools/camera_motion_probe.py --case orbit-release --hold 90 --frames 150

判据（修复后应长期成立）：
- `stand-drift-repeat`：**每一轮的「相机位移m」都是 0.000000**（含第 0 轮）；
- `aim-enter`：「前 5 帧」必须是**单调递减**的序列（一阶指数弹簧特征），
  不能出现 `[大, 0, 0, 0, 0]` 这种「一帧跳完」。

为什么用「页面内定步长 60 fps」而不是驱动真实事件：
    在意的量是「哪一帧动了多少」，而不是「真实事件什么时候来」。
    `fpc.update(1/60, cue)` 直接定步长推进，结果与渲染帧率**无关**、可重复，
    也不会因为并行改文件触发的 HMR 整页重载而读到半真半假的数据
    （`timeOrigin` 变了就整轮重试）。

⚠️ 本脚本只**读**页面上的 FPC 状态（`cameraDebug()` / `pose` / `currentAimYaw`），
   不写任何产品状态，所以可以安全地反复运行。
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

PAGE = r"""
(cfg) => {
  const h = globalThis.__pcol;
  if (!h || !h.view) return { error: 'no __pcol' };
  const fpc = h.view.firstPersonController;
  const cue = h.view.localMatch.cueBallState();
  if (!fpc || !cue) return { error: 'not ready' };

  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const snap = (f) => {
    const d = fpc.cameraDebug();
    const p = fpc.pose;
    return {
      f: f,
      eye: [r6(p.eye.x), r6(p.eye.y), r6(p.eye.z)],
      look: [r6(p.lookAt.x), r6(p.lookAt.y), r6(p.lookAt.z)],
      trackAngle: r6(d.trackAngle),
      lookTargetX: r6(d.lookTargetX), lookTargetZ: r6(d.lookTargetZ),
      lookCurrentX: r6(d.lookCurrentX), lookCurrentZ: r6(d.lookCurrentZ),
      stateRatio: r6(d.stateRatio),
      angularSpeed: r6(d.angularSpeed),
      orbitSpeed: r6(d.orbitSpeed),
      sideLook: r6(d.sideLook),
      lookDist: r6(d.lookDist),
      // 2026-11 第四轮新增的两个只读字段（供 look-settle / orbit-release 判「停机」用；
      // 原有三个 case 的打印与判据完全不读它们，读数不受影响）
      lookIdle: d.lookIdle,
      lookVelZ: r6(d.lookVelZ),
      // 2026-11 第四轮续：`_followSpd` 增益补间的两个只读字段（同上，原有 case 不读）
      lookGain: r6(d.lookGain),
      lookGainT: r6(d.lookGainT),
      aiming: d.aiming,
      aimYaw: r6(fpc.currentAimYaw),
    };
  };
  const step = (n, out) => {
    for (let i = 0; i < n; i++) {
      fpc.update(1 / 60, cue);
      if (out) out.push(snap(out.length));
    }
  };

  // ---- 复位到进场姿态 ----
  fpc.setLocalState(0, true, cue);
  fpc.orbit(false, false);
  fpc.update(0, cue);
  fpc.resetLook();
  step(60);
  const enter = snap(-1);

  const out = { cue: { x: r6(cue.x), y: r6(cue.y), z: r6(cue.z) }, enter: enter };

  if (cfg.case === 'stand-drift') {
    // 转动视角（等价鼠标右拖 cfg.drag 像素），等弹簧走完
    fpc.moveLook(cfg.drag, 0);
    step(90);
    out.rotated = snap(-1);
    // 进瞄准，等姿态补间走完
    fpc.setLocalState(1, false, cue);
    step(120);
    out.aimed = snap(-1);
    // 起身，逐帧记录
    fpc.setLocalState(0, false, cue);
    out.rows = [];
    step(cfg.frames, out.rows);
  } else if (cfg.case === 'stand-drift-repeat') {
    // 转动视角
    fpc.moveLook(cfg.drag, 0);
    step(90);
    out.rotated = snap(-1);
    // 反复「进瞄准 → 起身」，看视角会不会一次一小段地漂
    out.cycles = [];
    out.rows = [];
    for (let c = 0; c < cfg.cycles; c++) {
      const before = snap(-1);
      fpc.setLocalState(1, false, cue);
      step(120);
      const aimed = snap(-1);
      fpc.setLocalState(0, false, cue);
      step(240);
      const after = snap(-1);
      out.cycles.push({ c: c, before: before, aimed: aimed, after: after });
    }
  } else if (cfg.case === 'look-settle') {
    /*
     * 2026-11 第四轮新增：注视点弹簧的**阶跃响应**（「松手之后还飘多久」）。
     *
     * 做法：先把弹簧彻底走完（`lookCurrent == lookTarget ==` 台心），
     * 然后**一次** `moveLook(drag, 0)`——等价于原版一个 `pointermove` 事件里的
     * `moveLookAt(.0025*dx, …)`，即对注视点目标施加一个**阶跃**；
     * 之后按 `1/hz` 定步长推进，逐帧记录。这就是量「阻尼」的标准刺激。
     */
    step(180);
    out.before = snap(-1);
    fpc.moveLook(cfg.drag, 0);
    out.stepped = snap(-1);
    out.hz = cfg.hz || 60;
    out.rows = [];
    const dt = 1 / out.hz;
    for (let i = 0; i < cfg.frames; i++) {
      fpc.update(dt, cue);
      out.rows.push(snap(i));
    }
  } else if (cfg.case === 'orbit-release') {
    /*
     * 2026-11 第四轮新增：**另一条「转动视角」的路**——按住 A/D 绕桌后松手。
     *
     * 这条路上原版走的是 `Ke(15, .001)` 平滑 + `_inertia = .82` 惯性 + `1e-4` 归零，
     * 我们的实现曾经**整个漏掉 `Ke` 的 eps 吸附**，于是 `orbitSpeed` 永不归零、
     * 每帧继续给 `angularSpeed` 灌值 ⇒ 松手后多转近一倍、停住帧数是原版的 2.4 倍。
     */
    fpc.orbit(false, false);
    step(60);
    out.before = snap(-1);
    fpc.orbit(true, false); // A / ←
    step(cfg.hold || 90);
    out.held = snap(-1);
    fpc.orbit(false, false); // 松手
    out.rows = [];
    step(cfg.frames, out.rows);
  } else {
    // 把母球移出视野（大幅度拖动）
    fpc.moveLook(cfg.drag, 0);
    step(150);
    out.rotated = snap(-1);
    // 进瞄准，逐帧记录
    fpc.setLocalState(1, false, cue);
    out.rows = [];
    step(cfg.frames, out.rows);
  }
  return out;
}
"""


def run_once(
    pw,
    url: str,
    case: str,
    drag: float,
    frames: int,
    cycles: int = 8,
    hz: float = 60.0,
    hold: int = 90,
):
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.goto(url, wait_until="domcontentloaded", timeout=30_000)
    page.wait_for_function(READY, timeout=60_000)
    # 等页面稳定（并行代理改文件会触发 HMR 整页重载）
    last, since = None, time.time()
    deadline = time.time() + 40
    while time.time() < deadline:
        cur = page.evaluate("() => performance.timeOrigin")
        now = time.time()
        if cur != last:
            last, since = cur, now
        elif now - since >= 2.0:
            break
        page.wait_for_timeout(200)
    res = page.evaluate(
        PAGE,
        {
            "case": case,
            "drag": drag,
            "frames": frames,
            "cycles": cycles,
            "hz": hz,
            "hold": hold,
        },
    )
    origin = page.evaluate("() => performance.timeOrigin")
    browser.close()
    return res, origin


def d3(a, b) -> float:
    return max(abs(a[i] - b[i]) for i in range(3))


def ang_between(a, b) -> float:
    va = [a[i] - b[i] for i in range(3)]
    return math.degrees(math.atan2(va[0], va[2]))


def show_stand_drift(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})")
    for label in ("enter", "rotated", "aimed"):
        s = res.get(label)
        if s:
            print(
                f"  {label:>8}: eye={fmt3(s['eye'])} look={fmt3(s['look'])} "
                f"trackAngle={s['trackAngle']:.6f} lookTgt=({s['lookTargetX']:.4f},{s['lookTargetZ']:.4f}) "
                f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f}) ratio={s['stateRatio']}"
            )
    rows = res["rows"]
    print(f"\n起身后逐帧（共 {len(rows)} 帧，只打印有变化的帧）：")
    print(f"  {'帧':>4} {'Δeye':>10} {'Δlook':>10} {'Δtrack':>10} {'stateRatio':>10} "
          f"{'lookCurX':>10} {'lookCurZ':>10} {'sideLook':>9}")
    prev = res["aimed"]
    still = 0
    for r in rows:
        de = d3(prev["eye"], r["eye"])
        dl = d3(prev["look"], r["look"])
        dt = abs(prev["trackAngle"] - r["trackAngle"])
        if de > 1e-6 or dl > 1e-6 or dt > 1e-6:
            print(
                f"  {r['f']:>4} {de:>10.6f} {dl:>10.6f} {dt:>10.6f} {r['stateRatio']:>10.4f} "
                f"{r['lookCurrentX']:>10.4f} {r['lookCurrentZ']:>10.4f} {r['sideLook']:>9.4f}"
            )
        else:
            still += 1
        prev = r
    tail = rows[100:]
    print(
        f"\n  第 100 帧之后：完全静止 {sum(1 for i, r in enumerate(tail) if i and d3(tail[i-1]['eye'], r['eye']) < 1e-9 and d3(tail[i-1]['look'], r['look']) < 1e-9)}/{len(tail)} 帧"
    )
    print(f"  全程完全静止帧数 = {still}/{len(rows)}")
    last = rows[-1]
    print(
        f"  最终 look = {fmt3(last['look'])}（台心 = (0, 0.93625, 0)）"
        f"  偏差 = {math.hypot(last['look'][0], last['look'][2]):.4f} m"
    )
    print(f"  最终 eye = {fmt3(last['eye'])}   trackAngle = {last['trackAngle']:.6f}")


def show_aim_enter(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})")
    for label in ("enter", "rotated"):
        s = res.get(label)
        print(
            f"  {label:>8}: eye={fmt3(s['eye'])} look={fmt3(s['look'])} "
            f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f}) ratio={s['stateRatio']}"
        )
    rows = res["rows"]
    print(f"\n进瞄准后逐帧（共 {len(rows)} 帧）：")
    print(f"  {'帧':>4} {'Δeye':>10} {'Δlook':>10} {'视角转动°':>10} {'stateRatio':>10} look")
    prev = res["rotated"]
    prevAng = None
    for r in rows:
        de = d3(prev["eye"], r["eye"])
        dl = d3(prev["look"], r["look"])
        # 视线方向的水平角变化（相机在动、注视点也在动，所以直接比视线方向）
        v = [r["look"][i] - r["eye"][i] for i in range(3)]
        a = math.degrees(math.atan2(v[0], v[2]))
        da = float("nan") if prevAng is None else abs((a - prevAng + 180) % 360 - 180)
        prevAng = a
        flag = ""
        if r["f"] < 12 or (da == da and da > 1.0):
            flag = " <<"
        print(
            f"  {r['f']:>4} {de:>10.6f} {dl:>10.6f} {da:>10.4f} {r['stateRatio']:>10.4f} "
            f"({r['look'][0]:.4f},{r['look'][2]:.4f}){flag}"
        )
        prev = r
    # 第一帧的视角跳变幅度 = 是否瞬移的判据
    first = rows[0]
    v = [first["look"][i] - first["eye"][i] for i in range(3)]
    a0 = math.degrees(math.atan2(v[0], v[2]))
    rv = [res["rotated"]["look"][i] - res["rotated"]["eye"][i] for i in range(3)]
    ar = math.degrees(math.atan2(rv[0], rv[2]))
    print(f"\n  进瞄准第 0 帧视角跳变 = {abs((a0 - ar + 180) % 360 - 180):.3f}°")
    steps = []
    prevAng = ar
    for r in rows:
        v = [r["look"][i] - r["eye"][i] for i in range(3)]
        a = math.degrees(math.atan2(v[0], v[2]))
        steps.append(abs((a - prevAng + 180) % 360 - 180))
        prevAng = a
    print(f"  单帧最大视角转动 = {max(steps):.3f}°   前 5 帧 = {[round(x, 3) for x in steps[:5]]}")


def fmt3(v):
    return "(" + ",".join(f"{x:.4f}" for x in v) + ")"


def show_orbit_release(res) -> None:
    """`orbit-release` 的报告：按住 A/D 绕桌 → 松手 → 还会自己转多远、多少帧停住。

    判据（第四轮修复后应长期成立，与原版 `ni.update` + `Ke(15,.001)` 的解析复算一致）：

    | 量 | 原版解析/实测 | 本工程改前 |
    |---|---|---|
    | 松手后**额外转过**的轨道角 | ≈ 4.86° | ≈ 8.20°（多 69%） |
    | 从松手到**彻底停住** | 30 帧（0.50 s） | 69 帧（1.15 s） |
    | `orbitSpeed` 归零 | 第 9 帧（吸附） | 永不（浮点长尾） |
    """
    before, held, rows = res["before"], res["held"], res["rows"]
    print(f"母球 = ({res['cue']['x']:.4f}, {res['cue']['y']:.4f}, {res['cue']['z']:.4f})")
    print(
        f"  松手前：trackAngle={held['trackAngle']:.9f}  orbitSpeed={held['orbitSpeed']:.9f} "
        f"angularSpeed={held['angularSpeed']:.9f}  eye={fmt3(held['eye'])}"
    )
    print(
        f"  起步前：trackAngle={before['trackAngle']:.9f} "
        f"（按住 {len(rows)} 帧之外的 hold 段已略）"
    )

    # 每帧的轨道角增量（度）
    def deg(r):
        return r * 180.0 / math.pi

    last = rows[-1]["trackAngle"]
    extra = abs(deg(last - held["trackAngle"]))
    extra_pos = math.dist(rows[-1]["eye"], held["eye"])
    # 彻底停住的帧号：之后 trackAngle / eye 一 bit 都不动
    stop = None
    for i in range(1, len(rows)):
        if (
            rows[i]["trackAngle"] == last
            and rows[i]["eye"] == rows[-1]["eye"]
            and rows[i - 1]["trackAngle"] == last
        ):
            stop = i
            break
    r_snap = next((r["f"] for r in rows if r["orbitSpeed"] == 0.0), None)
    a_snap = next((r["f"] for r in rows if r["angularSpeed"] == 0.0), None)

    print(f"\n  {'帧':>4} {'Δtrack°':>10} {'trackAngle':>14} {'orbitSpeed':>13} {'angularSpeed':>14}")
    prev = held["trackAngle"]
    for r in rows[:40]:
        d = deg(r["trackAngle"] - prev)
        prev = r["trackAngle"]
        print(
            f"  {r['f']:>4} {d:>10.5f} {r['trackAngle']:>14.9f} "
            f"{r['orbitSpeed']:>13.9f} {r['angularSpeed']:>14.9f}"
        )
    print("\n  ---- 关键数字 ----")
    print(f"  松手后**额外转过** = {extra:.5f}°   （相机位置额外走了 {extra_pos:.6f} m）")
    print(f"  orbitSpeed 归零帧 = {r_snap}    angularSpeed 归零帧 = {a_snap}")
    print(
        f"  彻底停住帧 = {stop if stop is not None else '未在采样窗口内停住'}"
        f"（松手后第 {stop} 帧起 trackAngle/eye 一个 bit 都不变）"
    )
    print(f"  末帧 eye = {fmt3(rows[-1]['eye'])}  trackAngle = {rows[-1]['trackAngle']:.9f}")


def show_look_settle(res) -> None:
    """`look-settle` 的报告：注视点弹簧对「一次阶跃」的逐帧响应。

    输出的关键判据（可与原版线上实测直接对照，见 `docs` / 报告）：

    | 判据 | 含义 |
    |---|---|
    | `到 50/90/99/99.9% 的帧数` | 收敛速度（帧数 = 迭代次数；原版 `Ze.update()` 也是每帧一次） |
    | `Δ 首次为 0 的帧` | **吸附（停止）机制**是否生效：此后画面**一 bit 都不动** |
    | `最大过冲` | 越过目标多远（mm / 度）；单调阻尼应为 0 |
    | `单帧最大步长 / 第 0 帧占比` | 「起步有多急」——占比越大越像「阻尼小」 |
    """
    cue = res["cue"]
    before, stepped = res["before"], res["stepped"]
    rows = res["rows"]
    hz = res.get("hz", 60)
    start = (before["lookCurrentX"], before["lookCurrentZ"])
    tgt = (stepped["lookTargetX"], stepped["lookTargetZ"])
    total = math.dist(start, tgt)
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})   步长 = 1/{hz:g} s")
    print(
        f"  阶跃前 lookCurrent = ({start[0]:.6f}, {start[1]:.6f})  "
        f"lookTarget = ({start[0]:.6f}, {start[1]:.6f})"
    )
    print(
        f"  阶跃后 lookTarget  = ({tgt[0]:.6f}, {tgt[1]:.6f})   "
        f"目标位移 = {total:.6f} m（= drag {abs(tgt[1] - start[1]) / 0.0025:.1f} px × 0.0025）"
    )
    if total <= 0:
        print("  ⚠️ 目标位移为 0，无法分析")
        return

    # 视线方向的水平角（相机在 STAND 态位置不变，所以转角就是注视点的转角）
    def yaw(look):
        v = [look[i] - stepped["eye"][i] for i in range(3)]
        return math.degrees(math.atan2(v[0], v[2]))

    # 过冲：把 (lookCurrent - target) 投到「起始 → 目标」单位向量上，正 = 越过目标
    ux, uz = (tgt[0] - start[0]) / total, (tgt[1] - start[1]) / total

    print(
        f"\n  {'帧':>4} {'ΔlookCur(m)':>13} {'累计':>10} {'残差e(m)':>12} {'e/总':>9} "
        f"{'Δ视角°':>9} {'过冲mm':>9}"
    )
    prev = start
    prev_yaw = yaw(stepped["look"])
    cum = 0.0
    zero_at = None
    max_over = 0.0
    steps: list[float] = []
    d_yaw: list[float] = []
    for r in rows:
        cur = (r["lookCurrentX"], r["lookCurrentZ"])
        d = math.dist(cur, prev)
        cum += d
        e = math.dist(cur, tgt)
        over = (cur[0] - tgt[0]) * ux + (cur[1] - tgt[1]) * uz
        max_over = max(max_over, over)
        y = yaw(r["look"])
        dy = abs((y - prev_yaw + 180) % 360 - 180)
        prev_yaw = y
        steps.append(d)
        d_yaw.append(dy)
        if r["f"] < 12:
            print(
                f"  {r['f']:>4} {d:>13.8f} {cum:>10.6f} {e:>12.8f} {e / total:>9.5f} "
                f"{dy:>9.4f} {over * 1000:>9.4f}"
            )
        prev = cur
        if d == 0.0 and zero_at is None:
            zero_at = r["f"]

    def frames_to(frac: float):
        for r in rows:
            cur = (r["lookCurrentX"], r["lookCurrentZ"])
            if math.dist(cur, tgt) <= total * frac:
                return r["f"]
        return None

    print("\n  ---- 关键数字（与原版线上实测同一组量）----")
    print(
        f"  到 50% / 90% / 99% / 99.9% 的帧数 = "
        f"{frames_to(0.5)} / {frames_to(0.1)} / {frames_to(0.01)} / {frames_to(0.001)}"
    )
    print(f"  单帧最大步长 = {max(steps):.8f} m   第 0 帧占比 = {steps[0] / total:.5f}")
    print(f"  首 6 帧步长 = {[round(x, 8) for x in steps[:6]]}")
    # ⚠️ 「Δ 为 0」是**显示口径**（快照按 1e-6 取整），它会比真正的吸附早几帧；
    #    真正判「停机」要用下面的**精确相等**。
    print(
        f"  「Δ 首次为 0」（显示口径，早于真吸附）= "
        f"{'第 ' + str(zero_at) + ' 帧' if zero_at is not None else '未出现'}"
    )
    exact = next(
        (
            r["f"]
            for r in rows
            if r["lookCurrentX"] == r["lookTargetX"] and r["lookCurrentZ"] == r["lookTargetZ"]
        ),
        None,
    )
    idle = next((r["f"] for r in rows if r.get("lookIdle") == 1), None)
    print(
        f"  首次「lookCurrent 精确等于 lookTarget」= "
        f"{'第 ' + str(exact) + ' 帧' if exact is not None else '永不'}"
        f"（⚠️ 这条对 `exp` 也可能因浮点下溢偶然成立，不能单独当停机判据）"
    )
    print(
        f"  **真正停机**（`Ze` 的 `needsUpdate = false`）首次置位 = "
        f"{'第 ' + str(idle) + ' 帧（此后一 bit 都不动）' if idle is not None else '从不（没有吸附机制）'}"
    )
    print(f"  最大过冲 = {max_over * 1000:.6f} mm（>0 表示越过目标 = 过冲）")
    print(f"  末帧残差 = {math.dist((rows[-1]['lookCurrentX'], rows[-1]['lookCurrentZ']), tgt):.10f} m")
    print(
        f"  允许的容差：帧数区间与上面这些数字就是「手感」的判据，"
        f"改动 `fpc.ts` 的注视点弹簧后必须重跑本 case 对照。"
    )


def show_repeat(res) -> None:
    cue = res["cue"]
    print(f"母球 = ({cue['x']:.4f}, {cue['y']:.4f}, {cue['z']:.4f})  台心 = (0.0, 0.0)")
    s = res["rotated"]
    print(
        f"  转动视角后: eye={fmt3(s['eye'])} look={fmt3(s['look'])} track={s['trackAngle']:.6f} "
        f"lookCur=({s['lookCurrentX']:.4f},{s['lookCurrentZ']:.4f})"
    )
    print(
        f"\n  {'轮':>3} {'起身后track':>12} {'Δtrack':>10} {'相机位移m':>10} {'注视点':>24} "
        f"{'瞄准态eye':>26} {'瞄准yaw':>9}"
    )
    prev = res["rotated"]
    total = 0.0
    for cy in res["cycles"]:
        a = cy["after"]
        dtr = a["trackAngle"] - prev["trackAngle"]
        de = math.dist(prev["eye"], a["eye"])
        total += de
        print(
            f"  {cy['c']:>3} {a['trackAngle']:>12.6f} {dtr:>10.6f} {de:>10.6f} "
            f"({a['look'][0]:>8.4f},{a['look'][2]:>8.4f}) "
            f"({cy['aimed']['eye'][0]:>9.4f},{cy['aimed']['eye'][1]:>7.4f},{cy['aimed']['eye'][2]:>9.4f}) "
            f"{a['aimYaw']:>9.5f}"
        )
        prev = a
    print(f"\n  各轮相机位移合计 = {total:.6f} m")
    first = res["cycles"][0]["after"]
    last = res["cycles"][-1]["after"]
    print(f"  第 1 轮后 eye = {fmt3(first['eye'])}")
    print(f"  末  轮后 eye = {fmt3(last['eye'])}")
    print(
        f"  收敛判据：末轮 Δtrack = {last['trackAngle'] - res['cycles'][-2]['after']['trackAngle']:.6f} rad "
        f"（前一轮 {res['cycles'][1]['after']['trackAngle'] - res['cycles'][0]['after']['trackAngle']:.6f}）"
    )
    print(f"  注视点始终 = {fmt3(last['look'])}（是否 = 母球？）")


def main() -> int:
    ap = argparse.ArgumentParser(description="相机问题 1/2 逐帧探针")
    ap.add_argument("--url", default="http://127.0.0.1:5173/")
    ap.add_argument(
        "--case",
        choices=["stand-drift", "stand-drift-repeat", "aim-enter", "look-settle", "orbit-release"],
        required=True,
    )
    ap.add_argument("--drag", type=float, default=None, help="拖动像素（默认 400 / 1500 / 200）")
    ap.add_argument("--frames", type=int, default=None)
    ap.add_argument("--cycles", type=int, default=8)
    ap.add_argument("--hz", type=float, default=60.0, help="look-settle 的定步长帧率（默认 60）")
    ap.add_argument("--hold", type=int, default=90, help="orbit-release 按住 A/D 的帧数（默认 90）")
    ap.add_argument("--out", default="tools/.smoke-out")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    if args.drag is not None:
        drag = args.drag
    elif args.case == "aim-enter":
        drag = 1500.0
    elif args.case == "look-settle":
        # 200 px = 0.5 m 的注视点阶跃——与原版线上实测用的刺激**逐位相同**
        drag = 200.0
    else:
        drag = 400.0
    if args.frames is not None:
        frames = args.frames
    elif args.case == "stand-drift":
        frames = 360
    elif args.case in ("look-settle", "orbit-release"):
        frames = 120 if args.case == "look-settle" else 150
    else:
        frames = 150

    res = None
    for attempt in range(1, 5):
        with sync_playwright() as pw:
            res, origin = run_once(
                pw, args.url, args.case, drag, frames, args.cycles, args.hz, args.hold
            )
        if res and (("rows" in res and len(res["rows"]) == frames) or ("cycles" in res and len(res["cycles"]) == args.cycles)):
            break
        print(f"⚠️ 第 {attempt} 次采样不完整（{res.get('error') if res else 'None'}），重试…")
    if not res or ("rows" not in res and "cycles" not in res):
        print(f"采样失败：{res}", file=sys.stderr)
        return 1

    path = out / f"drift-{args.case}.json"
    path.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")

    print("=" * 108)
    print(f"case = {args.case}   drag = {drag} px   frames = {frames}   cycles = {args.cycles}")
    print("=" * 108)
    if args.case == "stand-drift":
        show_stand_drift(res)
    elif args.case == "stand-drift-repeat":
        show_repeat(res)
    elif args.case == "look-settle":
        show_look_settle(res)
    elif args.case == "orbit-release":
        show_orbit_release(res)
    else:
        show_aim_enter(res)
    print(f"\n完整 JSON -> {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
