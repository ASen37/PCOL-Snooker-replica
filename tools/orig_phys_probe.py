#!/usr/bin/env python3
"""从**原版线上** PCOL 斯诺克 (<http://www.heyzxz.me/pcol/>) 取「球-球正碰」的物理真靶数字。

背景：复刻工程怀疑自己的球-球碰撞有效质量用了「对角近似」而不是完整 3x3，
在非轴向法向下会算错。本探针从**原版页面里真实运行的物理世界**取数，作为验收基准。

方法概要
--------
1. 进 PRACTICE（沿用 tools/measure_original_camera.py 验证过的点击序列）；
2. 原版 webpack 运行时（webpack 4，**没有 executeModules**，所以经典的
   `webpackJsonp.push([[],{},fn])` 取 `__webpack_require__` 的招数无效）：
   改用 **CDP Debugger** 在 `window.webpackJsonp.push`（即 `webpackJsonpCallback`）
   上下函数入口断点，再从**闭包作用域对象**里把 `__webpack_require__` 抠出来
   （扫作用域属性，绕开 `n` 内部 `var i` 的遮蔽）；
3. 用 `Runtime.queryObjects(<Class>.prototype)` 拿到**活着的 World / Simulator /
   游戏控制器实例**（原版这些实例全在闭包里，从 window 不可达）；
4. 把两球摆到台面中央的一条直线上，用原版自己的 `World.step(stepSize)` 逐步推进，
   **整段实验在单次同步 evaluate 内完成** ⇒ 渲染循环无法插入 ⇒ 完全确定、可复现；
5. 采样每个物理步的 position / v / w，输出 JSON 与可读摘要。

只读原版页面：不给原版站点发任何写请求，所有改动都只发生在本地无头浏览器的内存里，
且实验结束后尽力把球位还原。
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

DEFAULT_URL = "http://www.heyzxz.me/pcol/"
DEFAULT_OUT = "tools/.smoke-out/_orig-phys.json"
SHOT_PNG = "tools/.smoke-out/_orig-phys-practice.png"

# --------------------------------------------------------------------------- #
# 进游戏
# --------------------------------------------------------------------------- #

CLICK_TEXT = r"""
(t) => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    if ((el.textContent || '').trim() !== t) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) out.push([r.x, r.y, r.width, r.height]);
  }
  out.sort((a, b) => a[0] - b[0] || a[2] * a[3] - b[2] * b[3]);
  return out;
}
"""


STATE = r"""
() => {
  const txt = document.body ? (document.body.innerText || '') : '';
  const leaves = [];
  for (const el of document.querySelectorAll('div,span,a,button,li')) {
    if (el.children.length) continue;
    const t = (el.textContent || '').trim();
    if (!t || t.length > 32) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    leaves.push([t, Math.round(r.x), Math.round(r.y)]);
  }
  return { text: txt.slice(0, 400), leaves: leaves.slice(0, 60),
           nCanvas: document.querySelectorAll('canvas').length };
}
"""


def click_text(page, text: str, max_left: int = 320) -> bool:
    rects = page.evaluate(CLICK_TEXT, text)
    for x, y, w, h in rects:
        if x > max_left:
            continue
        page.mouse.click(x + w / 2, y + h / 2)
        return True
    return False


def wait_load(page, url: str, log: list[str]) -> None:
    page.goto(url, wait_until="load", timeout=90_000)
    page.wait_for_function(
        "() => !!(globalThis.BABYLON && BABYLON.Engine.Instances && BABYLON.Engine.Instances.length)",
        timeout=90_000,
    )
    log.append("BABYLON 就绪")


def enter_game(page, log: list[str], deadline_s: float = 150.0) -> dict:
    """轮询推进开场 → 点 PRACTICE → 处理 PLACE CUE BALL。返回最后一次状态快照。"""
    t0 = time.time()
    state: dict[str, Any] = {}
    saw_menu = False
    in_game = False
    while time.time() - t0 < deadline_s:
        state = page.evaluate(STATE)
        leaves = state.get("leaves") or []
        up = (state.get("text") or "").upper()
        if any(str(l[0]).strip().upper() == "PRACTICE" for l in leaves):
            saw_menu = True
            break
        if "PLACE CUE BALL" in up or "PLAYER 1" in up or "PLAYER 2" in up:
            in_game = True
            break
        page.mouse.click(640, 360)
        page.wait_for_timeout(2_500)

    log.append(
        f"菜单出现={saw_menu} 已在游戏内={in_game} 画布={state.get('nCanvas')} "
        f"可见文本={(state.get('text') or '')[:120]!r}"
    )
    if saw_menu:
        ok = click_text(page, "PRACTICE", max_left=320)
        log.append(f"点 PRACTICE: {ok}")
        page.wait_for_timeout(6_000)
    return page.evaluate(STATE)


def place_cue_ball(page, log: list[str]) -> dict:
    """原版进游戏后可能停在 “PLACE CUE BALL”：在 D 区点一下把母球摆上台。"""
    pts = [(690, 492), (660, 480), (720, 480), (690, 520), (645, 520), (735, 520),
           (600, 505), (780, 505), (690, 460), (660, 500), (720, 500)]
    last: dict[str, Any] = {}
    st = page.evaluate(STATE)
    if "PLACE CUE BALL" not in (st.get("text") or "").upper():
        log.append("无需摆母球（提示未出现）")
        return {"placed": True, "reason": "no-prompt"}
    for pt in pts:
        page.mouse.click(pt[0], pt[1])
        page.wait_for_timeout(1_200)
        st = page.evaluate(STATE)
        last = page.evaluate(
            "() => { const w = (globalThis.__PCOL||{}).world; return w ? "
            "{active: w.balls[0].active, p: [w.balls[0].position.x, w.balls[0].position.y, w.balls[0].position.z]} : null; }"
        )
        if "PLACE CUE BALL" not in (st.get("text") or "").upper():
            log.append(f"母球已摆放（点击 {pt}，balls[0].active={last}")
            return {"placed": True, "at": pt, "cue": last}
    log.append(f"⚠️ 摆母球失败：试过 {len(pts)} 个点仍显示 PLACE CUE BALL（最后一次 {last}）")
    return {"placed": False, "cue": last}


# --------------------------------------------------------------------------- #
# 抓 __webpack_require__（CDP Debugger + 闭包作用域）
# --------------------------------------------------------------------------- #

ARM = "setTimeout(function(){ window.webpackJsonp.push([[987654], {}]); }, 60); 1"


def _own_names(cdp, oid: str) -> set[str]:
    res = cdp.send("Runtime.getProperties", {"objectId": oid, "ownProperties": True})
    return {p.get("name") or "" for p in res.get("result", [])}


def acquire_require(page, cdp, log: list[str]) -> str | None:
    """把原版的 `__webpack_require__` 存进 `globalThis.__REQ`，返回结果说明。

    识别方式：**暂停期间纯内省**（`Runtime.getProperties`），不执行任何 JS ——
    `__webpack_require__` 的独有自属性是 {e, m, c, d, r, n, t, o, p, nc, oe}，
    其中 `m`(模块工厂表) / `c`(模块缓存) / `e`(chunk 加载) 足以唯一识别。
    """
    cdp.send("Debugger.enable")
    r = cdp.send("Runtime.evaluate", {"expression": "window.webpackJsonp.push"})
    fn_oid = (r.get("result") or {}).get("objectId")
    if not fn_oid:
        return None

    paused: dict[str, Any] = {}
    cdp.on("Debugger.paused", lambda p: paused.setdefault("p", p))

    bp = cdp.send("Debugger.setBreakpointOnFunctionCall", {"objectId": fn_oid})
    bp_id = bp.get("breakpointId")

    cdp.send("Runtime.evaluate", {"expression": ARM, "returnByValue": True})
    for _ in range(160):
        if "p" in paused:
            break
        page.wait_for_timeout(50)

    if "p" not in paused:
        if bp_id:
            try:
                cdp.send("Debugger.removeBreakpoint", {"breakpointId": bp_id})
            except Exception:  # noqa: BLE001
                pass
        try:
            cdp.send("Debugger.resume")
        except Exception:  # noqa: BLE001
            pass
        return None

    frames = paused["p"].get("callFrames") or []
    diag: list[dict[str, Any]] = []
    found: tuple[str, str, str] | None = None
    n_fn = 0

    for fi, fr in enumerate(frames[:2]):
        for scope in fr.get("scopeChain") or []:
            stype = scope.get("type") or "?"
            oid = (scope.get("object") or {}).get("objectId")
            if not oid:
                continue
            try:
                props = cdp.send("Runtime.getProperties", {"objectId": oid, "ownProperties": True})
            except Exception as exc:  # noqa: BLE001
                diag.append({"frame": fi, "scope": stype, "err": str(exc)[:120]})
                continue
            items = props.get("result", [])
            names = [p.get("name") for p in items]
            diag.append({"frame": fi, "scope": stype, "n": len(names),
                         "has_i": "i" in names, "names": names[:32]})
            if stype == "global":
                continue
            for p in items:
                val = p.get("value") or {}
                if val.get("type") != "function" or not val.get("objectId"):
                    continue
                n_fn += 1
                try:
                    own = _own_names(cdp, val["objectId"])
                except Exception:  # noqa: BLE001
                    continue
                if {"m", "c", "e"} <= own and found is None:
                    found = (stype, p.get("name") or "?", val["objectId"])

    log.append(f"断点命中；非全局作用域里的函数对象 {n_fn} 个；诊断 {json.dumps(diag, ensure_ascii=False)[:900]}")

    if bp_id:
        try:
            cdp.send("Debugger.removeBreakpoint", {"breakpointId": bp_id})
        except Exception:  # noqa: BLE001
            pass

    if not found:
        cdp.send("Debugger.resume")
        return None

    stype, name, oid = found
    assign = (
        "function(){ globalThis.__REQ = this; return Object.keys(this.c).length; }"
    )
    n_cached = None
    # 先试「暂停期间」赋全局
    try:
        t = cdp.send("Runtime.callFunctionOn",
                     {"objectId": oid, "functionDeclaration": assign, "returnByValue": True})
        n_cached = (t.get("result") or {}).get("value")
        log.append(f"暂停期间赋全局成功（模块缓存 {n_cached} 条）")
    except Exception as exc:  # noqa: BLE001
        log.append(f"暂停期间赋全局失败: {str(exc)[:200]}")
    cdp.send("Debugger.resume")
    if n_cached is None:
        try:
            t = cdp.send("Runtime.callFunctionOn",
                         {"objectId": oid, "functionDeclaration": assign, "returnByValue": True})
            n_cached = (t.get("result") or {}).get("value")
            log.append(f"恢复后赋全局成功（模块缓存 {n_cached} 条）")
        except Exception as exc:  # noqa: BLE001
            log.append(f"恢复后赋全局也失败: {str(exc)[:200]}")
            return None
    return f"作用域={stype} 变量名={name} 模块缓存={n_cached}"


# --------------------------------------------------------------------------- #
# 找 World / Simulator / 游戏控制器 的类与活实例
# --------------------------------------------------------------------------- #

FIND_CLASSES = r"""
() => {
  const R = globalThis.__REQ;
  if (!R) return { err: 'no __REQ' };
  const out = { nCache: Object.keys(R.c).length, world: [], sim: [], ctl: [], emitters: [],
                solver: [], body: [], contact: [] };
  const seen = new Set();
  const consider = (k, path, ex) => {
    if (typeof ex !== 'function' || !ex.prototype || seen.has(ex)) return;
    seen.add(ex);
    let names;
    try { names = Object.getOwnPropertyNames(ex.prototype); } catch (e) { return; }
    const has = (n) => names.includes(n);
    if (has('shoot') && has('setMeshBody') && has('addBall')) out.world.push([k, path, names.length]);
    if (has('stroke') && has('getBalls') && has('getCueBallPosition'))
      out.sim.push([k, path, names.length, has('predict')]);
    if (has('getStrokeVars') || has('strokePower'))
      out.ctl.push([k, path, ex.name || null, has('getStrokeVars'), has('strokePower'),
                    names.filter(n => /troke|Tip|aim|Aim|Power/.test(n)).slice(0, 24)]);
    if (has('emit') && has('on')) out.emitters.push([k, path, names.length]);
    if (has('solveContact') && has('solveIsland')) out.solver.push([k, path, names.length]);
    if (has('applyImpulseAtPoint') && has('predVelocities')) out.body.push([k, path, names.length]);
    if (has('bounceThreshold') && has('isSS')) out.contact.push([k, path, names.length]);
  };
  for (const k of Object.keys(R.c)) {
    let ex;
    try { ex = R.c[k].exports; } catch (e) { continue; }
    consider(k, '', ex);
    if (ex && (typeof ex === 'object' || typeof ex === 'function')) {
      for (const p of Object.keys(ex)) { try { consider(k, '.' + p, ex[p]); } catch (e) { /* noop */ } }
    }
  }
  return out;
}
"""

# 给原型方法打桩：游戏每帧都会调用 Simulator.getBalls / step，借此拿到活实例。
# 注意：类表达式在 Python 侧拼成字面量，避免页面 CSP 拦 `eval`。
PATCH_HEAD = """() => {
  const P = globalThis.__PCOL || (globalThis.__PCOL = {});
  P._orig = P._orig || {};
  P.captured = P.captured || {};
  globalThis.__PCOL_HOOKS = globalThis.__PCOL_HOOKS || [];
  const hook = (cls, key, label) => {
    if (typeof cls !== 'function' || !cls.prototype) return label + ':not-a-class';
    const f = cls.prototype[key];
    if (typeof f !== 'function') return label + ':no-such-method';
    if (P._orig[label]) return label + ':already';
    P._orig[label] = f;
    globalThis.__PCOL_HOOKS.push([cls, key, label]);
    cls.prototype[key] = function () {
      try {
        P.captured[label] = this;
        if (key === 'stroke') P.lastStrokeArgs = Array.prototype.slice.call(arguments);
        if (key === 'predict') P.lastPredictArgs = Array.prototype.slice.call(arguments);
      } catch (e) { /* noop */ }
      return P._orig[label].apply(this, arguments);
    };
    return label + ':ok';
  };
  const out = {};
"""

UNPATCH = """() => {
  const P = globalThis.__PCOL || {};
  const hs = globalThis.__PCOL_HOOKS || [];
  const back = [];
  for (const [cls, key, label] of hs) {
    if (P._orig && P._orig[label]) { cls.prototype[key] = P._orig[label]; back.push(label); }
  }
  return back;
}
"""


RESOLVE = r"""
() => {
  const P = globalThis.__PCOL || {};
  const c = P.captured || {};
  const simKey = ['sim.getBalls', 'sim.step', 'sim.sync'].find(k => c[k]);
  P.sim = simKey ? c[simKey] : null;
  P.world = P.sim ? P.sim._world : null;
  return {
    simKey: simKey || null,
    hasWorld: !!(P.world && P.world.balls),
    nBalls: P.world && P.world.balls ? P.world.balls.length : -1,
    envReady: !!(P.world && P.world._environmentReady),
    nAwakened: P.world ? P.world.nAwakened : -1,
    worldCtorName: P.world ? (P.world.constructor && P.world.constructor.name) : null,
    capturedKeys: Object.keys(c),
    lastPredictArgs: P.lastPredictArgs || null,
    lastStrokeArgs: P.lastStrokeArgs || null,
  };
}
"""

RESOLVE_CTL = r"""
() => {
  const P = globalThis.__PCOL || {};
  const c = P.captured || {};
  const ck = Object.keys(c).find(k => k.startsWith('ctl.getStrokeVars') && c[k] && c[k]._stickCtl);
  P.ctl = ck ? c[ck] : null;
  return { ctlKey: ck || null, ctlOk: !!P.ctl };
}
"""


def build_contact_hook(solver_expr: str) -> str:
    """给 `Solver.prototype.solveContact` 打桩：记录球-球(isSS)接触的冲量前后速度。

    这是最直接的「真靶」来源：原版求解器施加冲量**瞬间**的两球 v/w，
    不含同一物理步里球-布滑动摩擦的额外衰减。
    """
    return f"""() => {{
  const P = globalThis.__PCOL || (globalThis.__PCOL = {{}});
  P._orig = P._orig || {{}};
  P.contacts = P.contacts || [];
  globalThis.__PCOL_HOOKS = globalThis.__PCOL_HOOKS || [];
  const cls = {solver_expr};
  if (typeof cls !== 'function' || !cls.prototype) return 'not-a-class';
  const key = 'solveContact';
  const f = cls.prototype[key];
  if (typeof f !== 'function') return 'no-such-method';
  if (P._orig['solver.solveContact']) return 'already';
  P._orig['solver.solveContact'] = f;
  globalThis.__PCOL_HOOKS.push([cls, key, 'solver.solveContact']);
  const s3 = (v) => v ? [v.x, v.y, v.z] : null;
  cls.prototype[key] = function (ct) {{
    let rec = null;
    if (P.recording && ct && ct.isSS && ct.bi && ct.bj) {{
      let nrm = null, bt = null;
      try {{ const n = ct.normal; nrm = [n.x, n.y, n.z]; }} catch (e) {{ /* noop */ }}
      try {{ bt = ct.bounceThreshold; }} catch (e) {{ /* noop */ }}
      rec = {{
        bi: ct.bi.number, bj: ct.bj.number, biIdx: ct.bi.index, bjIdx: ct.bj.index,
        normal: nrm, bounceThreshold: bt,
        restitution: ct.restitution, friction: ct.friction, rollingFriction: ct.rollingFriction,
        toi: ct.toi, penetration: ct.penetration, armLenI: ct.armLenI, armLenJ: ct.armLenJ,
        vi: s3(ct.bi.v), wi: s3(ct.bi.w), vj: s3(ct.bj.v), wj: s3(ct.bj.w),
      }};
    }}
    const r = P._orig['solver.solveContact'].apply(this, arguments);
    if (rec) {{
      rec.viA = s3(ct.bi.v); rec.wiA = s3(ct.bi.w);
      rec.vjA = s3(ct.bj.v); rec.wjA = s3(ct.bj.w);
      P.contacts.push(rec);
    }}
    return r;
  }};
  return 'ok';
}}"""


def build_patch(hooks: list[list[str]]) -> str:
    src = [PATCH_HEAD]
    for expr, key, label in hooks:
        src.append(
            f"  out[{json.dumps(label)}] = hook({expr}, {json.dumps(key)}, {json.dumps(label)});"
        )
    src.append("  return out;")
    src.append("}")
    return "\n".join(src)

QUERY = r"""
(spec) => {
  const P = globalThis.__PCOL || (globalThis.__PCOL = {});
  P.arrs = P.arrs || {};
  // callFunctionOn 里 this 就是 queryObjects 返回的数组
  return 1;
}
"""


def query_into(cdp, expr: str, slot: str) -> int:
    """把 `Runtime.queryObjects(Object.getPrototypeOf(<expr>))` 的结果存进
    globalThis.__PCOL.<slot>，返回实例个数。"""
    r = cdp.send("Runtime.evaluate", {"expression": expr})
    oid = (r.get("result") or {}).get("objectId")
    if not oid:
        raise RuntimeError(f"求值失败: {expr} -> {str(r)[:200]}")
    arr = cdp.send("Runtime.queryObjects", {"prototypeObjectId": oid})
    aid = (arr.get("objects") or {}).get("objectId")
    if not aid:
        raise RuntimeError(f"queryObjects 无结果: {expr}")
    res = cdp.send(
        "Runtime.callFunctionOn",
        {
            "objectId": aid,
            "functionDeclaration": f"function(){{ globalThis.__PCOL.{slot} = this; return this.length; }}",
            "returnByValue": True,
        },
    )
    return int((res.get("result") or {}).get("value") or 0)


PICK = r"""
() => {
  const P = globalThis.__PCOL || {};
  const any = () => true;
  const pick = (a, p) => (a || []).find(p) || null;
  P.world = pick(P.worldArr, x => x && x.balls && x.balls.length > 0 && x._environmentReady)
            || pick(P.worldArr, x => x && x.balls) || pick(P.worldArr, any);
  P.sim = pick(P.simArr, x => x && x._world && x._world.balls) || pick(P.simArr, any);
  P.ctl = pick(P.ctlArr, x => x && x._gView && x._stickCtl) || pick(P.ctlArr, any);
  return {
    nWorld: (P.worldArr || []).length,
    nSim: (P.simArr || []).length,
    nCtl: (P.ctlArr || []).length,
    worldOk: !!(P.world && P.world.balls),
    simOk: !!(P.sim && P.sim._world),
    ctlOk: !!P.ctl,
    simWorldSame: !!(P.sim && P.world && P.sim._world === P.world),
    envReady: !!(P.world && P.world._environmentReady),
  };
}
"""

SURVEY = r"""
() => {
  const W = __PCOL.world;
  const b = W.balls;
  let groundBBox = null;
  try {
    const g = W.meshBody.ground;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9, mny = 1e9, mxy = -1e9;
    for (const e of g.edges) {
      const a = e.va;
      mnx = Math.min(mnx, a.x); mxx = Math.max(mxx, a.x);
      mny = Math.min(mny, a.y); mxy = Math.max(mxy, a.y);
      mnz = Math.min(mnz, a.z); mxz = Math.max(mxz, a.z);
    }
    groundBBox = { minX: mnx, maxX: mxx, minY: mny, maxY: mxy, minZ: mnz, maxZ: mxz };
  } catch (e) { groundBBox = { err: String(e).slice(0, 120) }; }
  return {
    nBalls: b.length,
    ballRadius: b[0].radius,
    ballMass: b[0].mass,
    stepSize: W.stepSize,
    envReady: W._environmentReady,
    nAwakened: W.nAwakened,
    nRechecks: W.nRechecks,
    accumulator: W.accumulator,
    meshBodyId: W.meshBody ? W.meshBody.id : null,
    nPolygons: W.meshBody ? W.meshBody.nPolygons : null,
    lowestBoundY: W.lowestBoundY,
    gravity: [b[0].acc.x, b[0].acc.y, b[0].acc.z],
    airAngularDamping: b[0].airAngularDamping,
    restitution: b[0].restitution,
    friction: b[0].friction,
    invMass: b[0].invMass,
    invInertia: b[0].invInertia ? (b[0].invInertia.data ? Array.from(b[0].invInertia.data) : null) : null,
    balls: b.map((x, i) => ({
      i, n: x.number, active: x.active, asleep: x.asleep, idx: x.index,
      p: [x.position.x, x.position.y, x.position.z],
      spot: x.spot ? [x.spot.x, x.spot.y, x.spot.z] : null,
    })),
    groundBBox,
  };
}
"""

STROKE_VARS = r"""
() => {
  const c = __PCOL.ctl;
  if (!c || typeof c.getStrokeVars !== 'function') return { err: 'no getStrokeVars' };
  try {
    const v = c.getStrokeVars();
    return {
      raw: Array.from(v),
      tipPos: [v[0], v[1], v[2]],
      tipDir: [v[3], v[4], v[5]],
      speed: v[6],
      tipRadius: v[7],
      strokePower: c.strokePower,
      keys: Object.getOwnPropertyNames(c).slice(0, 60),
    };
  } catch (e) { return { err: String(e).slice(0, 300) }; }
}
"""

# --------------------------------------------------------------------------- #
# 实验主体：整段在**一次同步 evaluate** 内完成
# --------------------------------------------------------------------------- #

EXPERIMENT = r"""
(spec) => {
  const P = globalThis.__PCOL;
  const W = P.world;
  const balls = W.balls;
  const cue = balls[0];
  const R = cue.radius;
  const dt = W.stepSize;
  const out = { cases: [], errors: [] };

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.sqrt(dot(a, a));
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const UP = [0, 1, 0];
  const posOf = (b) => [b.position.x, b.position.y, b.position.z];
  const velOf = (b) => [b.v.x, b.v.y, b.v.z];
  const spinOf = (b) => [b.w.x, b.w.y, b.w.z];

  // ---- 全场快照（实验后尽力还原）
  const snap = balls.map(b => ({ p: posOf(b), active: b.active }));

  // ---- 台面地面多边形包围盒 → 台面中心
  let bbox = null;
  try {
    const g = W.meshBody.ground;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (const e of g.edges) {
      const a = e.va;
      mnx = Math.min(mnx, a.x); mxx = Math.max(mxx, a.x);
      mnz = Math.min(mnz, a.z); mxz = Math.max(mxz, a.z);
    }
    bbox = { minX: mnx, maxX: mxx, minZ: mnz, maxZ: mxz };
  } catch (e) {
    let sx = 0, sz = 0;
    for (const b of balls) { sx += b.position.x; sz += b.position.z; }
    const cx = sx / balls.length, cz = sz / balls.length;
    bbox = { minX: cx - 1, maxX: cx + 1, minZ: cz - 0.5, maxZ: cz + 0.5, fallback: true };
  }
  out.bbox = bbox;
  out.tableCenter = [(bbox.minX + bbox.maxX) / 2, (bbox.minZ + bbox.maxZ) / 2];
  out.tableSize = [bbox.maxX - bbox.minX, bbox.maxZ - bbox.minZ];

  const ySpot = cue.position.y;

  function arm(b, v, w) {
    b.asleep = true;
    b.v.set(0, 0, 0); b.w.set(0, 0, 0);
    b.wakeUp();                                  // asleep=false, energy=wakeUpEnergy
    b.v.set(v[0], v[1], v[2]);
    b.w.set(w[0], w[1], w[2]);
    b.vProp_dirty = true; b.__vStateDirty = true; b.wProp_dirty = true;
    b.predictionDirty = true; b.vChangedCount++; b.canSleep = true;
    b.energy = 1e6;
  }

  function edgeDist(p) {
    return Math.min(p[0] - bbox.minX, bbox.maxX - p[0], p[2] - bbox.minZ, bbox.maxZ - p[2]);
  }

  function sample(t, i, extra) {
    const o = {
      i, t: +t.toFixed(6),
      cue: { p: posOf(cue), v: velOf(cue), w: spinOf(cue), asleep: cue.asleep, rf: cue.rfPower,
             edge: edgeDist(posOf(cue)) },
    };
    if (extra) o.obj = { p: posOf(extra), v: velOf(extra), w: spinOf(extra), asleep: extra.asleep,
                         edge: edgeDist(posOf(extra)) };
    return o;
  }

  function run(nSteps, extraBall, record) {
    W.accumulator = 0;
    const P0 = globalThis.__PCOL;
    if (record) { P0.contacts = []; P0.recording = true; }
    const s = [];
    let t = 0;
    for (let i = 0; i < nSteps; i++) {
      W.step(dt);
      t += dt;
      s.push(sample(t, i + 1, extraBall));
    }
    if (record) P0.recording = false;
    return s;
  }

  function setupPair(dirRaw, gapFactor) {
    const dir = norm([dirRaw[0], 0, dirRaw[2]]);
    // 目标球放在「台面中心 - 0.45*dir」处，母球在它后方 gap 处 ⇒ 撞后target还有 0.45m+ 前进空间
    const objPos = add([out.tableCenter[0], ySpot, out.tableCenter[1]], mul(dir, -0.45));
    const cuePos = add(objPos, mul(dir, -(2 * R + gapFactor * R)));
    return { dir, objPos, cuePos };
  }

  function clearOthers(keep) {
    for (let i = 0; i < balls.length; i++) {
      if (balls[i] === cue || balls[i] === keep) continue;
      try { W.inactivateBall(balls[i]); } catch (e) { /* noop */ }
    }
  }

  try {
    // ================= 0) 滚动校准：单球自由滚，测出 w 与 v 的取向关系
    {
      clearOthers(null);
      cue.reset(out.tableCenter[0], ySpot, out.tableCenter[1]);
      arm(cue, [spec.v0, 0, 0], [0, 0, 0]);
      const s = run(24, null);
      const last = s[s.length - 1];
      const v = last.cue.v, w = last.cue.w;
      const wCross = cross(v, UP);
      const sg = dot(w, wCross) >= 0 ? 1 : -1;
      out.calibration = {
        v0: spec.v0, after_steps: 24, v: v, w: w,
        wDotV: dot(w, v), vLen: len(v), wLen: len(w),
        rollingPrediction: mul(norm(wCross), 1), sign: sg,
        wLenTimesR: len(w) * R, vLenOverR: len(v) / R,
      };
      out.calibration.samples = s.slice(0, 12);
    }

    const rollSign = (out.calibration && out.calibration.sign) || 1;

    // ================= 1..N) 正碰各种子
    for (const cs of spec.cases) {
      clearOthers(null);
      const { dir, objPos, cuePos } = setupPair(cs.dir, spec.gapFactor);
      // 目标球：用 1 号红球（number=1）比较干净；找不到就取第 1 颗
      let obj = balls.find(b => b.number === 1 && b !== cue) || balls[1];
      if (!obj) { out.errors.push('no object ball'); break; }

      cue.reset(cuePos[0], cuePos[1], cuePos[2]);
      obj.reset(objPos[0], objPos[1], objPos[2]);
      obj.active = true;
      obj.v.set(0, 0, 0); obj.w.set(0, 0, 0);

      const v0 = mul(dir, cs.v0);
      let w0 = [0, 0, 0];
      if (cs.spin === 'rolling') {
        const wDir = norm(cross(dir, UP));
        w0 = mul(wDir, rollSign * cs.v0 / R);
      }
      arm(cue, v0, w0);

      // 初始几何
      const n = norm(sub(posOf(obj), posOf(cue)));
      const dist0 = len(sub(posOf(obj), posOf(cue)));

      const samples = run(spec.nSteps, obj, true);
      const contacts = (globalThis.__PCOL.contacts || []).slice();

      // 撞点检测：目标球速度首次显著非零
      let k = -1;
      for (let i = 0; i < samples.length; i++) {
        if (len(samples[i].obj.v) > 1e-6) { k = i; break; }
      }
      // 撞前一步 / 撞后若干步
      const idxPre = k > 0 ? k - 1 : 0;
      const pre = samples[idxPre];
      const post = k >= 0 ? samples[k] : null;
      // 0.5s 窗口（撞点后 30 步 ≈ 0.501 s）
      const win = spec.winSteps;
      const after = k >= 0 ? samples.slice(k, Math.min(samples.length, k + win + 1)) : [];

      // 库边接近度：全程离台边最小距离
      let minEdge = 1e9;
      for (const s of samples) {
        for (const b of [s.cue, s.obj]) {
          if (!b) continue;
          minEdge = Math.min(minEdge,
            b.p[0] - bbox.minX, bbox.maxX - b.p[0],
            b.p[2] - bbox.minZ, bbox.maxZ - b.p[2]);
        }
      }

      out.cases.push({
        id: cs.id, spin: cs.spin, v0: cs.v0, dir, dirRaw: cs.dir,
        geom: {
          cueStart: cuePos, objStart: objPos, dist0, normalMeasured: n,
          normalAligned: Math.abs(dot(n, dir)),
          gapOverR: (dist0 - 2 * R) / R,
        },
        pre: pre || null,
        post: post || null,
        contactStep: k,
        windowSteps: win,
        windowSeconds: win * dt,
        after: after,
        contacts: contacts.slice(0, 40),
        nContacts: contacts.length,
        minDistToCushion: minEdge,
        cushionSafe: minEdge > 2 * R * 1.02,
        lastSample: samples[samples.length - 1],
        nSamples: samples.length,
      });
    }

    // ============ 真实一杆：**原版 TipContact 求解器**（World.shoot + 原版杆速定律）
    // 原版 getStrokeSpdWithPower(p) = (0.5+11p) * (3.2+6p)，默认 strokePower = 0.5
    // ⇒ 皮头速度 = 6.0*6.2 = 37.2；tip 质量固定 0.15 kg（World.shoot 里 new p(.15)）
    out.tipStrokes = [];
    for (const pw of (spec.tipPowers || [])) {
      try {
        clearOthers(null);
        const { dir, objPos, cuePos } = setupPair([1, 0, 0], spec.gapFactor);
        cue.reset(cuePos[0], cuePos[1], cuePos[2]);
        let obj = balls.find(b => b.number === 1 && b !== cue) || balls[1];
        obj.reset(objPos[0], objPos[1], objPos[2]);
        obj.active = true; obj.v.set(0, 0, 0); obj.w.set(0, 0, 0);
        const strokeSpd = (0.5 + 11 * pw) * (3.2 + 6 * pw);
        const tipR = (P.realStrokeVars && P.realStrokeVars[7]) || 0.01;
        const tipPos = add(posOf(cue), mul(dir, -(R + tipR)));
        W.accumulator = 0;
        W.shoot(cue, [tipPos[0], tipPos[1], tipPos[2], dir[0], dir[1], dir[2], strokeSpd, tipR]);
        const vAfterTip = velOf(cue), wAfterTip = spinOf(cue);
        const samples = run(spec.nSteps, obj, true);
        const contacts = (globalThis.__PCOL.contacts || []).slice(0, 20);
        let k = -1;
        for (let i = 0; i < samples.length; i++) {
          if (len(samples[i].obj.v) > 1e-6) { k = i; break; }
        }
        out.tipStrokes.push({
          power: pw, strokeSpd, tipR, vAfterTip, wAfterTip,
          contactStep: k, contacts,
          pre: k > 0 ? samples[k - 1] : null,
          post: k >= 0 ? samples[k] : null,
          after: k >= 0 ? samples.slice(k, Math.min(samples.length, k + spec.winSteps + 1)) : [],
        });
      } catch (e) {
        out.errors.push('tipStroke p=' + pw + ': ' + String(e).slice(0, 200));
      }
    }

    // ---- 还原
    try {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        b.reset(snap[i].p[0], snap[i].p[1], snap[i].p[2]);
        b.active = snap[i].active;
      }
      W.reset();
      out.restored = true;
    } catch (e) { out.errors.push('restore: ' + String(e).slice(0, 200)); }
  } catch (e) {
    out.errors.push('experiment: ' + String(e).slice(0, 500));
    try {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        b.reset(snap[i].p[0], snap[i].p[1], snap[i].p[2]);
        b.active = snap[i].active;
      }
      W.reset();
    } catch (e2) { /* noop */ }
  }
  return out;
}
"""


# --------------------------------------------------------------------------- #
# 后处理
# --------------------------------------------------------------------------- #


def mag(v):
    return math.sqrt(sum(float(x) ** 2 for x in v))


def summarize_case(c: dict) -> dict:
    R_ = None
    pre, post = c.get("pre"), c.get("post")
    out: dict[str, Any] = {"id": c["id"], "spin": c["spin"], "v0_set": c["v0"]}

    def blk(s):
        if not s:
            return None
        return {
            "t": s["t"],
            "cue_p": [round(x, 6) for x in s["cue"]["p"]],
            "cue_v": [round(x, 6) for x in s["cue"]["v"]],
            "cue_w": [round(x, 6) for x in s["cue"]["w"]],
            "cue_|v|": round(mag(s["cue"]["v"]), 6),
            "cue_|w|": round(mag(s["cue"]["w"]), 6),
            "obj_v": None if "obj" not in s else [round(x, 6) for x in s["obj"]["v"]],
            "obj_|v|": None if "obj" not in s else round(mag(s["obj"]["v"]), 6),
        }

    if pre:
        out["pre"] = blk(pre)
    if post:
        out["post"] = blk(post)

    # 关键真靶
    if pre and post and pre.get("obj") is not None:
        vpre = mag(pre["cue"]["v"])
        vpost = mag(post["cue"]["v"])
        out["cue_speed_before"] = round(vpre, 6)
        out["cue_speed_after"] = round(vpost, 6)
        out["cue_speed_ratio"] = round(vpost / vpre, 6) if vpre else None
        out["obj_speed_after"] = round(mag(post["obj"]["v"]), 6)
        out["obj_speed_over_cue_before"] = round(mag(post["obj"]["v"]) / vpre, 6) if vpre else None
        out["cue_w_after_axis"] = [round(x, 6) for x in post["cue"]["w"]]
        out["cue_w_before_axis"] = [round(x, 6) for x in pre["cue"]["w"]]
        n = c["geom"]["normalMeasured"]
        out["normal_measured"] = [round(x, 6) for x in n]
        out["restitution_measured"] = (
            round(
                (
                    sum(float(n[i]) * (post["obj"]["v"][i] - post["cue"]["v"][i]) for i in range(3))
                    / -sum(float(n[i]) * pre["cue"]["v"][i] for i in range(3))
                ),
                6,
            )
            if sum(float(n[i]) * pre["cue"]["v"][i] for i in range(3)) != 0
            else None
        )
        # 0.5s 前进距离（沿初始 dir）
        d = c["dir"]
        after = c["after"]
        if after:
            p0 = after[0]["cue"]["p"]
            pN = after[-1]["cue"]["p"]
            out["cue_0.5s_displacement"] = round(mag([pN[i] - p0[i] for i in range(3)]), 6)
            out["cue_0.5s_forward_dot_dir"] = round(
                sum((pN[i] - p0[i]) * float(d[i]) for i in range(3)), 6
            )
            out["cue_0.5s_path_length"] = round(
                sum(
                    mag([after[j]["cue"]["p"][i] - after[j - 1]["cue"]["p"][i] for i in range(3)])
                    for j in range(1, len(after))
                ),
                6,
            )
            o0 = after[0]["obj"]["p"]
            oN = after[-1]["obj"]["p"]
            out["obj_0.5s_forward_dot_dir"] = round(
                sum((oN[i] - o0[i]) * float(d[i]) for i in range(3)), 6
            )
            out["window_seconds"] = c["windowSeconds"]
            out["after_samples"] = [
                {
                    "t": round(s["t"], 4),
                    "cue_|v|": round(mag(s["cue"]["v"]), 5),
                    "cue_|w|": round(mag(s["cue"]["w"]), 5),
                    "obj_|v|": round(mag(s["obj"]["v"]), 5),
                    "cue_p": [round(x, 6) for x in s["cue"]["p"]],
                }
                for s in after
            ]
    out["geom"] = {
        "dist0": round(c["geom"]["dist0"], 6),
        "gap_over_R": round(c["geom"]["gapOverR"], 4),
        "normal_aligned_with_intended": round(c["geom"]["normalAligned"], 6),
        "intended_dir": [round(x, 6) for x in c["dir"]],
    }
    out["contactStep"] = c["contactStep"]
    out["cushionSafe"] = c["cushionSafe"]
    out["minDistToCushion_over_R"] = round(c["minDistToCushion"] / 0.02625, 3)

    # ---- 撞后**瞬间**：原版 Solver.solveContact 施加冲量前后的球-球接触记录
    cs = c.get("contacts") or []
    cts = []
    for ct in cs:
        n = ct.get("normal") or [0, 0, 0]
        vi, vj, viA, vjA = ct.get("vi"), ct.get("vj"), ct.get("viA"), ct.get("vjA")
        if not (vi and vj and viA and vjA):
            continue
        rel_b = sum(n[i] * (vj[i] - vi[i]) for i in range(3))
        rel_a = sum(n[i] * (vjA[i] - viA[i]) for i in range(3))
        m = 1.5
        jn_i = sum(n[i] * (viA[i] - vi[i]) for i in range(3)) * m
        jn_j = sum(n[i] * (vjA[i] - vj[i]) for i in range(3)) * m
        r = lambda v: [round(x, 6) for x in (v or [])]  # noqa: E731
        cts.append({
            "bi": ct.get("bi"), "bj": ct.get("bj"),
            "normal": r(n),
            "bounceThreshold": ct.get("bounceThreshold"),
            "restitution_cfg": ct.get("restitution"),
            "friction_cfg": ct.get("friction"),
            "rollingFriction_cfg": ct.get("rollingFriction"),
            "toi": ct.get("toi"), "penetration": ct.get("penetration"),
            "armLenI": ct.get("armLenI"), "armLenJ": ct.get("armLenJ"),
            "v_cue_before": r(vi), "w_cue_before": r(ct.get("wi")),
            "v_obj_before": r(vj), "w_obj_before": r(ct.get("wj")),
            "v_cue_after": r(viA), "w_cue_after": r(ct.get("wiA")),
            "v_obj_after": r(vjA), "w_obj_after": r(ct.get("wjA")),
            "approach_normal_rel_vel": round(rel_b, 6),
            "separate_normal_rel_vel": round(rel_a, 6),
            "restitution_instant": round(-rel_a / rel_b, 6) if rel_b else None,
            "normal_impulse_from_dv_cue": round(jn_i, 6),
            "normal_impulse_from_dv_obj": round(jn_j, 6),
            "effective_mass_normal": (
                round(abs(jn_i) / ((1 + 0.985) * abs(rel_b)), 6) if rel_b else None
            ),
        })
    out["nContacts"] = c.get("nContacts")
    if cts:
        out["contacts"] = cts[:6]
        out["contact_main"] = max(cts, key=lambda x: abs(x["approach_normal_rel_vel"]))
    # 撞后 0.5s 窗口内两球各自离库边的最近距离（判断 0.5s 数据有没有被库边污染）
    after = c.get("after") or []
    if after:
        out["cue_min_edge_over_R"] = round(min(s["cue"]["edge"] for s in after) / 0.02625, 2)
        out["obj_min_edge_over_R"] = round(
            min((s["obj"]["edge"] for s in after if "obj" in s), default=0) / 0.02625, 2
        )
    return out


def summarize_tip(t: dict) -> dict:
    """真实一杆（原版 TipContact 求解器）汇总。"""
    o: dict[str, Any] = {
        "power": t.get("power"),
        "strokeSpd": round(t["strokeSpd"], 6) if t.get("strokeSpd") is not None else None,
        "tipR": t.get("tipR"),
        "cue_v_right_after_tip": [round(x, 6) for x in (t.get("vAfterTip") or [])],
        "cue_|v|_after_tip": round(mag(t["vAfterTip"]), 6) if t.get("vAfterTip") else None,
        "cue_w_right_after_tip": [round(x, 6) for x in (t.get("wAfterTip") or [])],
        "contactStep": t.get("contactStep"),
    }
    for key in ("pre", "post"):
        s = t.get(key)
        if not s:
            o[key] = None
            continue
        o[key] = {
            "t": s["t"],
            "cue_v": [round(x, 6) for x in s["cue"]["v"]],
            "cue_w": [round(x, 6) for x in s["cue"]["w"]],
            "cue_|v|": round(mag(s["cue"]["v"]), 6),
            "obj_v": None if "obj" not in s else [round(x, 6) for x in s["obj"]["v"]],
            "obj_|v|": None if "obj" not in s else round(mag(s["obj"]["v"]), 6),
        }
    cs = t.get("contacts") or []
    best = None
    for ct in cs:
        n = ct.get("normal") or [0, 0, 0]
        vi, vj, viA, vjA = ct.get("vi"), ct.get("vj"), ct.get("viA"), ct.get("vjA")
        if not (vi and vj and viA and vjA):
            continue
        rel_b = sum(n[i] * (vj[i] - vi[i]) for i in range(3))
        rel_a = sum(n[i] * (vjA[i] - viA[i]) for i in range(3))
        jn = sum(n[i] * (viA[i] - vi[i]) for i in range(3)) * 1.5
        cand = {
            "u_n": round(rel_b, 6),
            "e_instant": round(-rel_a / rel_b, 6) if rel_b else None,
            "m_eff": round(abs(jn) / ((1 + 0.985) * abs(rel_b)), 6) if rel_b else None,
            "v_cue_before": [round(x, 6) for x in vi],
            "w_cue_before": [round(x, 6) for x in (ct.get("wi") or [])],
            "v_cue_after": [round(x, 6) for x in viA],
            "w_cue_after": [round(x, 6) for x in (ct.get("wiA") or [])],
            "v_obj_after": [round(x, 6) for x in vjA],
            "w_obj_after": [round(x, 6) for x in (ct.get("wjA") or [])],
            "toi": ct.get("toi"),
        }
        if best is None or abs(rel_b) > abs(best["u_n"]):
            best = cand
    o["contact_main"] = best
    after = t.get("after") or []
    if after:
        p0, pN = after[0]["cue"]["p"], after[-1]["cue"]["p"]
        o["cue_0.5s_displacement"] = round(mag([pN[i] - p0[i] for i in range(3)]), 6)
        o["window_seconds"] = round((len(after) - 1) * 0.0167, 4)
        o["obj_forward_x"] = round(after[-1]["obj"]["p"][0] - after[0]["obj"]["p"][0], 6)
        o["after_samples"] = [
            {"t": round(s["t"], 4), "cue_|v|": round(mag(s["cue"]["v"]), 5),
             "cue_|w|": round(mag(s["cue"]["w"]), 5), "obj_|v|": round(mag(s["obj"]["v"]), 5),
             "cue_x": round(s["cue"]["p"][0], 6)}
            for s in after
        ]
    return o


def summarize_real(r: dict) -> dict:
    if not r:
        return {}
    o: dict[str, Any] = {}
    st = r.get("stroke") or {}
    o["strokeVars_raw"] = st.get("strokeVarsRaw")
    o["strokeSpeed"] = st.get("speed")
    o["tipRadius"] = st.get("tipR")
    o["strokePower"] = st.get("strokePower")
    o["cue_v_right_after_tip"] = [round(x, 6) for x in (st.get("v") or [])]
    o["cue_|v|_right_after_tip"] = round(mag(st["v"]), 6) if st.get("v") else None
    o["cue_w_right_after_tip"] = [round(x, 6) for x in (st.get("w") or [])]
    o["contactStep"] = r.get("contactStep")
    for key in ("pre", "post"):
        s = r.get(key)
        if not s:
            continue
        o[key] = {
            "t": s["t"],
            "cue_v": [round(x, 6) for x in s["cue"]["v"]],
            "cue_w": [round(x, 6) for x in s["cue"]["w"]],
            "cue_|v|": round(mag(s["cue"]["v"]), 6),
            "obj_v": None if "obj" not in s else [round(x, 6) for x in s["obj"]["v"]],
            "obj_|v|": None if "obj" not in s else round(mag(s["obj"]["v"]), 6),
        }
    return o


# --------------------------------------------------------------------------- #


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--wait-open", type=float, default=28.0)
    ap.add_argument("--v0", type=float, default=1.0, help="母球初速 m/s（手设 v 的算例）")
    ap.add_argument("--gap-factor", type=float, default=1.0, help="两球心距 = 2R + k*R")
    ap.add_argument("--n-steps", type=int, default=110)
    ap.add_argument("--win-steps", type=int, default=30, help="撞后窗口步数（30*0.0167≈0.5s）")
    ap.add_argument("--v0-sweep", type=float, nargs="*", default=[0.5, 0.75, 2.0, 3.0, 5.0],
                    help="额外的母球初速扫描（m/s）")
    ap.add_argument("--headful", action="store_true")
    args = ap.parse_args()

    log: list[str] = []
    report: dict[str, Any] = {"url": args.url, "log": log, "t0": time.strftime("%Y-%m-%d %H:%M:%S")}
    console: list[str] = []
    page_errors: list[str] = []

    spec = {
        "v0": args.v0,
        "gapFactor": args.gap_factor,
        "nSteps": args.n_steps,
        "winSteps": args.win_steps,
        "tipPowers": [0.25, 0.35, 0.5, 0.75, 1.0],
        "cases": [
            {"id": "axis-stun", "dir": [1, 0, 0], "v0": args.v0, "spin": "stun"},
            {"id": "diag45-stun", "dir": [1, 0, 1], "v0": args.v0, "spin": "stun"},
            {"id": "axis-rolling", "dir": [1, 0, 0], "v0": args.v0, "spin": "rolling"},
            {"id": "diag45-rolling", "dir": [1, 0, 1], "v0": args.v0, "spin": "rolling"},
        ]
        + [
            {"id": f"axis-stun-v{s:g}", "dir": [1, 0, 0], "v0": s, "spin": "stun"}
            for s in args.v0_sweep
        ],
    }

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=not args.headful)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("console", lambda m: console.append(f"[{m.type}] {m.text[:200]}"))
            page.on("pageerror", lambda e: page_errors.append(str(e)[:300]))
            page.set_default_timeout(120_000)

            # ---- 1) 加载 + 抓 __webpack_require__（webpack 运行时在 index.js 里，页面一加载就在）
            try:
                wait_load(page, args.url, log)
            except Exception as exc:  # noqa: BLE001
                report["fatal"] = f"页面加载失败: {type(exc).__name__}: {str(exc)[:400]}"
                print(json.dumps(report, ensure_ascii=False, indent=1))
                Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
                browser.close()
                return 1

            cdp = page.context.new_cdp_session(page)
            try:
                how = acquire_require(page, cdp, log)
            except Exception as exc:  # noqa: BLE001
                how = None
                log.append(f"acquire_require 异常: {type(exc).__name__}: {str(exc)[:300]}")
            report["require_how"] = how
            has_req = page.evaluate("() => typeof globalThis.__REQ")
            report["typeof__REQ"] = has_req
            if has_req != "function":
                report["fallback_bfs"] = page.evaluate(
                    """() => {
                      const seen = new WeakSet(); let n = 0; const hits = [];
                      const st = [[window, 'w', 0]];
                      const B = window.BABYLON;
                      if (B && B.Engine.Instances) for (const e of B.Engine.Instances) {
                        st.push([e, 'eng', 0]);
                        for (const s of (e.scenes || [])) st.push([s, 'scene', 0]);
                      }
                      while (st.length && n < 400000) {
                        const [o, p, d] = st.pop(); n++;
                        if (!o || (typeof o !== 'object' && typeof o !== 'function')) continue;
                        if (seen.has(o)) continue; seen.add(o);
                        try { if (Array.isArray(o.balls) && o.meshBody !== undefined) hits.push(p); } catch (e) {}
                        if (d >= 5) continue;
                        let ks = []; try { ks = Object.keys(o); } catch (e) { continue; }
                        for (const k of ks) { try { st.push([o[k], p + '.' + k, d + 1]); } catch (e) {} }
                      }
                      return { scanned: n, hits: hits.slice(0, 20) };
                    }"""
                )
                report["fatal"] = "拿不到 __webpack_require__，无法定位原版物理世界"
                print(json.dumps(report, ensure_ascii=False, indent=1))
                Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
                browser.close()
                return 2

            # ---- 2) 找类（含 ES module 导出 exports.a / exports.default）
            classes = page.evaluate(FIND_CLASSES)
            report["classes_before_game"] = classes
            log.append(
                f"进游戏前：模块缓存 {classes.get('nCache')} 个；World 候选 {classes.get('world')}；"
                f"Sim 候选 {classes.get('sim')}；Ctl 候选 {classes.get('ctl')}"
            )
            if not classes.get("sim"):
                report["fatal"] = "模块缓存里找不到 Simulator 类"
                print(json.dumps(report, ensure_ascii=False, indent=1))
                Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
                browser.close()
                return 3

            # ---- 3) **进游戏前**就把桩打好：游戏一创建 Simulator 就被抓到
            sim_entry = classes["sim"][0]
            sim_expr = f"__REQ({sim_entry[0]}){sim_entry[1]}"
            hooks = [
                [sim_expr, "getBalls", "sim.getBalls"],
                [sim_expr, "step", "sim.step"],
                [sim_expr, "sync", "sim.sync"],
                [sim_expr, "predict", "sim.predict"],
                [sim_expr, "stroke", "sim.stroke"],
            ]
            report["patch_result"] = page.evaluate(build_patch(hooks))
            log.append(f"进游戏前打桩: {report['patch_result']}")
            if classes.get("solver"):
                s_expr = f"__REQ({classes['solver'][0][0]}){classes['solver'][0][1]}"
                try:
                    report["patch_solver"] = page.evaluate(build_contact_hook(s_expr))
                except Exception as exc:  # noqa: BLE001
                    report["patch_solver"] = f"err:{str(exc)[:160]}"
                log.append(f"接触记录打桩: {report['patch_solver']} ({s_expr})")
            else:
                report["patch_solver"] = "no solver candidate"

            # ---- 4) queryObjects 对照实验（判定该 CDP 手段在此环境是否可用）
            ctl_probe: dict[str, Any] = {}
            try:
                cdp.send("Runtime.enable")
                for tag, expr in (("BABYLON.Mesh", "BABYLON.Mesh.prototype"),
                                  ("BABYLON.Vector3", "BABYLON.Vector3.prototype"),
                                  ("World(13.World)", "__REQ(13).World.prototype"),
                                  ("Sim(50)", "__REQ(50).prototype")):
                    try:
                        ctl_probe[tag] = query_into(cdp, expr, "probeArr")
                    except Exception as exc:  # noqa: BLE001
                        ctl_probe[tag] = f"err:{str(exc)[:100]}"
            except Exception as exc:  # noqa: BLE001
                ctl_probe["enable"] = f"err:{str(exc)[:160]}"
            report["queryobjects_control"] = ctl_probe
            log.append(f"queryObjects 对照: {json.dumps(ctl_probe, ensure_ascii=False)[:400]}")

            # ---- 5) 进游戏
            report["state_after_enter"] = enter_game(page, log)
            page.screenshot(path=SHOT_PNG)
            log.append(f"截图 {SHOT_PNG}")

            # ---- 6) 等 Simulator 实例 + 台面静止
            pick: dict[str, Any] = {}
            for _ in range(90):
                pick = page.evaluate(RESOLVE)
                if pick.get("envReady") and pick.get("nBalls", 0) > 0 and pick.get("nAwakened") == 0:
                    break
                page.wait_for_timeout(1000)
            report["instances"] = pick
            log.append(f"实例: {json.dumps(pick, ensure_ascii=False)[:500]}")

            # ---- 7) 游戏起来后再扫一次，找带 getStrokeVars 的控制器并打桩
            classes2 = page.evaluate(FIND_CLASSES)
            report["classes_after_game"] = classes2
            log.append(
                f"进游戏后：Ctl 候选 {classes2.get('ctl')}；Solver {classes2.get('solver')}；"
                f"Contact {classes2.get('contact')}"
            )
            if classes2.get("ctl") and not pick.get("ctlOk"):
                hooks2 = [
                    [f"__REQ({k}){path}", "getStrokeVars", f"ctl.getStrokeVars:{k}{path}"]
                    for k, path, *_ in classes2["ctl"][:8]
                ]
                report["patch_ctl"] = page.evaluate(build_patch(hooks2))
                page.wait_for_timeout(2000)
                report["ctl_resolve"] = page.evaluate(RESOLVE_CTL)
                log.append(f"控制器: {report['patch_ctl']} -> {report['ctl_resolve']}")

            # ---- 8) 摆母球 + 让原版自己打一杆，捕获它真实的 strokeVars（速度大小/tip 半径）
            report["place_cue"] = place_cue_ball(page, log)
            report["module13_keys"] = page.evaluate(
                "() => { try { return Object.keys(__REQ(13)); } catch (e) { return String(e); } }"
            )
            page.evaluate("() => { const P = globalThis.__PCOL || {}; P.lastStrokeArgs = null; }")
            sv_found = None
            for attempt in (" ", "Enter"):
                try:
                    page.keyboard.press(attempt)
                except Exception:  # noqa: BLE001
                    continue
                for _ in range(24):
                    page.wait_for_timeout(300)
                    sv_found = page.evaluate("() => (globalThis.__PCOL||{}).lastStrokeArgs")
                    if sv_found:
                        break
                if sv_found:
                    log.append(f"原版真实 strokeVars 已捕获（按键 {attempt!r}）")
                    break
            report["real_stroke_vars"] = sv_found
            if sv_found:
                page.evaluate("(v) => { globalThis.__PCOL.realStrokeVars = v; }", sv_found[0])
                log.append(f"  strokeVars = {sv_found[0]}")
                # 等这一杆打完、台面重新静止
                for _ in range(160):
                    nw2 = page.evaluate("() => (__PCOL.world ? __PCOL.world.nAwakened : -1)")
                    if nw2 == 0:
                        break
                    page.wait_for_timeout(500)
                log.append(f"真实一杆后台面静止 nAwakened={nw2}")

            # 把真实球速加进 v0 扫描
            real_speed = None
            if sv_found and sv_found[0] and isinstance(sv_found[0], list) and len(sv_found[0]) >= 8:
                real_speed = sv_found[0][6]
                if isinstance(real_speed, (int, float)) and real_speed > 0.1:
                    spec["cases"].append(
                        {"id": "axis-stun-realspeed", "dir": [1, 0, 0], "v0": float(real_speed), "spin": "stun"}
                    )
                    log.append(f"已把真实杆速 {real_speed} m/s 加入算例")

            pick = page.evaluate(RESOLVE)
            report["instances"] = pick
            if not pick.get("envReady"):
                report["fatal"] = f"World 实例不可用: {json.dumps(pick, ensure_ascii=False)[:400]}"
                print(json.dumps(report, ensure_ascii=False, indent=1))
                Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
                browser.close()
                return 4

            # ---- 5) 勘查
            survey = page.evaluate(SURVEY)
            report["survey"] = survey
            if pick.get("ctlOk"):
                report["strokeVars"] = page.evaluate(STROKE_VARS)

            # ---- 6) 实验
            t1 = time.time()
            exp = page.evaluate(EXPERIMENT, spec)
            report["experiment_seconds"] = round(time.time() - t1, 1)
            report["errors"] = exp.get("errors")
            report["bbox"] = exp.get("bbox")
            report["tableCenter"] = exp.get("tableCenter")
            report["tableSize"] = exp.get("tableSize")
            report["calibration"] = exp.get("calibration")
            report["restored"] = exp.get("restored")
            report["cases"] = [summarize_case(c) for c in exp.get("cases", [])]
            report["tipStrokes"] = [summarize_tip(t) for t in exp.get("tipStrokes", [])]
            report["realStroke"] = summarize_real(exp.get("realStroke") or {})

            # 实验做完再还原被替换的原型方法
            report["unpatch"] = page.evaluate(UNPATCH)

            # 把「头条真靶数字」单独整理出来，让 JSON 自解释
            sv0 = report.get("survey") or {}
            byid = {c["id"]: c for c in report.get("cases") or []}
            report["headline"] = {
                "constants": {
                    "ballRadius_m": sv0.get("ballRadius"),
                    "ballMass_kg": sv0.get("ballMass"),
                    "stepSize_s": sv0.get("stepSize"),
                    "restitution_ball": sv0.get("restitution"),
                    "friction_ball": sv0.get("friction"),
                    "gravity_acc": sv0.get("gravity"),
                    "table_bbox_xz": sv0.get("groundBBox"),
                    "note": "球-布摩擦 0.15 / 球-布恢复 0.3 / 空气角阻尼 0.99 见 1.chunk.js 常量表",
                },
                "rolling_relation": report.get("calibration"),
                "head_on_axis_stun_v1": byid.get("axis-stun"),
                "head_on_diag45_stun_v1": byid.get("diag45-stun"),
                "head_on_axis_rolling_v1": byid.get("axis-rolling"),
                "head_on_diag45_rolling_v1": byid.get("diag45-rolling"),
                "tip_strokes": report.get("tipStrokes"),
            }

            page.screenshot(path="tools/.smoke-out/_orig-phys-after.png")
            page.wait_for_timeout(1500)
            browser.close()
    except Exception as exc:  # noqa: BLE001
        report["fatal"] = f"{type(exc).__name__}: {str(exc)[:600]}"

    report["console"] = console[-40:]
    report["page_errors"] = page_errors[-20:]
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    # ---------------- 可读摘要 ----------------
    print("=" * 78)
    print("原版 PCOL 物理真靶探针")
    print("=" * 78)
    for line in log:
        print(" ·", line)
    if report.get("fatal"):
        print("\n!! FATAL:", report["fatal"])
    sv = report.get("survey")
    if sv:
        print(f"\n球半径 R = {sv['ballRadius']} m, 质量 = {sv['ballMass']} kg, stepSize = {sv['stepSize']} s")
        print(f"球球恢复系数 = {sv['restitution']}, 球球摩擦 = {sv['friction']}, 重力 acc = {sv['gravity']}")
        print(f"台面 bbox: {sv.get('groundBBox')}")
    rv = report.get("strokeVars")
    if rv and not rv.get("err"):
        print(f"\n原版 getStrokeVars(): speed={rv['speed']} tipRadius={rv['tipRadius']} power={rv['strokePower']}")
        print(f"  raw={rv['raw']}")
    cal = report.get("calibration")
    if cal:
        print(f"\n滚动校准: |v|={cal['vLen']:.5f} |w|={cal['wLen']:.3f} |w|*R={cal['wLenTimesR']:.5f} |v|/R={cal['vLenOverR']:.3f} v·w={cal['wDotV']:.3e}")
    for c in report.get("cases") or []:
        print(f"\n--- {c['id']}  (dir={c['geom']['intended_dir']}, {c['spin']}) ---")
        print(f"  法向实测 {c.get('normal_measured')} 与意图对齐度 {c['geom']['normal_aligned_with_intended']:.6f}")
        print(f"  步末读数：撞前 |v_cue|={c.get('cue_speed_before')} → 撞后 |v_cue|={c.get('cue_speed_after')}"
              f" (比 {c.get('cue_speed_ratio')})，|v_obj|={c.get('obj_speed_after')}"
              f" (比 {c.get('obj_speed_over_cue_before')})，w_cue={c.get('cue_w_after_axis')}")
        cm = c.get("contact_main")
        if cm:
            print(f"  ★冲量瞬间：撞前 v_cue={cm['v_cue_before']} v_obj={cm['v_obj_before']}")
            print(f"            撞后 v_cue={cm['v_cue_after']} v_obj={cm['v_obj_after']}")
            print(f"            w_cue 撞前={cm['w_cue_before']} 撞后={cm['w_cue_after']}")
            print(f"            法向接近速度={cm['approach_normal_rel_vel']} 分离速度={cm['separate_normal_rel_vel']}")
            print(f"            **瞬时恢复系数 e={cm['restitution_instant']}** (配置 {cm['restitution_cfg']},"
                  f" bounceThreshold={cm['bounceThreshold']})")
            print(f"            法向冲量 J_n={cm['normal_impulse_from_dv_cue']} 有效质量 m_eff={cm['effective_mass_normal']}")
            print(f"            contact: normal={cm['normal']} fric={cm['friction_cfg']} toi={cm['toi']} pene={cm['penetration']}")
        print(f"  撞后 {c.get('window_seconds'):.3f}s 母球位移 = {c.get('cue_0.5s_displacement')}"
              f"  沿法向 = {c.get('cue_0.5s_forward_dot_dir')}  路程 = {c.get('cue_0.5s_path_length')}")
        print(f"  目标球沿法向 = {c.get('obj_0.5s_forward_dot_dir')}")
        print(f"  0.5s 窗口离库边最近: 母球 {c.get('cue_min_edge_over_R')}R, 目标球 {c.get('obj_min_edge_over_R')}R")
        print(f"  全程离库边最近 {c.get('minDistToCushion_over_R')} R, 无碰库={c.get('cushionSafe')}"
              f", 撞点步={c.get('contactStep')}, 接触次数={c.get('nContacts')}")
    for t in report.get("tipStrokes") or []:
        print(f"\n=== 真实一杆（原版 TipContact）：力量 {t['power']} ===")
        print(f"  原版杆速定律 getStrokeSpdWithPower({t['power']}) = {t['strokeSpd']}（皮头速度，tip 质量 0.15kg）")
        print(f"  击球瞬间母球 v = {t['cue_v_right_after_tip']} (|v| = {t['cue_|v|_after_tip']} m/s)")
        print(f"  击球瞬间母球 w = {t['cue_w_right_after_tip']}")
        cm = t.get("contact_main")
        if cm:
            print(f"  ★球-球冲量瞬间：撞前 v_cue={cm['v_cue_before']} → 撞后 v_cue={cm['v_cue_after']}"
                  f"  v_obj={cm['v_obj_after']}")
            print(f"            w_cue 撞前={cm['w_cue_before']} 撞后={cm['w_cue_after']}")
            print(f"            u_n={cm['u_n']} e={cm['e_instant']} m_eff={cm['m_eff']} toi={cm['toi']}")
        print(f"  撞后 {t.get('window_seconds')}s 母球位移 = {t.get('cue_0.5s_displacement')}"
              f"，目标球 Δx = {t.get('obj_forward_x')}")
    rs = report.get("realStroke") or {}
    if rs.get("strokeSpeed"):
        print(f"\n=== UI 捕获的原版真实 strokeVars ===")
        print(f"  {rs['strokeVars_raw']}  speed={rs['strokeSpeed']} tipR={rs['tipRadius']}")
    if report.get("errors"):
        print("\n实验内异常:", report["errors"])
    print(f"\n-> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
