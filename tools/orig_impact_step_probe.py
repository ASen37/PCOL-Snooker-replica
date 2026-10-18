#!/usr/bin/env python3
"""原版「撞击那一步」的角速度账 —— 只回答一个问题，输出可直接粘贴。

# 为什么需要它

我们与原版在**正碰**上有一处可解析、可对拍的差距：

| 量 | 原版实测 | 我们 | 差额 |
|---|---|---|---|
| 母球 `w.z` | −8.787035 → −7.931774 | −8.787035 → −7.608195 | 0.323579 |

这 0.323579 恰好等于**「每步一次」的两项之和**：
`空气角阻尼 0.99`（+0.087870）+ `滚动阻力削顶`（+0.235709）。
参考 `docs/22-接触精度与TOI.md` §8.5。

问题的关键只有一个：

> **原版在「撞击发生的那一个物理步」里，是先施加这两项、还是先结算接触？**

- 若**先施加**（Δw 里含 0.3236）⇒ 和我们一样，差距在别处（大概率是球-布滑动摩擦，约 −4.53/步）；
- 若**不施加**（Δw 只有 0.855261）⇒ 我们要把这两项从「步首」挪走，顺序对齐原版。

# 怎么测（不需要任何钩子，只读 `w`）

同一个步长、同一个初始状态跑**两次单步**：

- **算例 F（自由步）**：只有母球、附近没有别的球，一步之后 `w.z` 掉了多少 ⇒ 原版每步的阻尼/削顶量；
- **算例 I（撞击步）**：目标球放在 `母球 + (2R + v·TOI)` 处，一步之内正好撞上，
  读母球与目标球的 `w.z` ⇒ 撞击那一步总共掉了多少。

判读：
```
Δw_I ≈ Δw_F + 0.855261   ⇒ 原版撞击步也先把阻尼/削顶算了（与我们相同）
Δw_I ≈ 0.855261          ⇒ 原版撞击步没有先算（我们要改顺序）
```

# 用法

```bash
# 1) 起本地镜像（另开一个终端，前台跑着）
uv run python tools/orig_mirror.py --serve 8123

# 2) 跑本探针（默认打镜像；加 --url 可打线上）
uv run python tools/orig_impact_step_probe.py

# 可选：--headful 看着浏览器跑；--out 改输出 JSON 路径
```

输出末尾有一段「粘贴区」，把那段贴回来即可。
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

# 复用已验证的注入管线（网页补丁、进游戏、抓活世界），避免重写一遍 webpack 那一层
from orig_phys_probe import (
    FIND_CLASSES,
    PICK,
    RESOLVE,
    acquire_require,
    build_patch,
    enter_game,
    place_cue_ball,
    query_into,
    wait_load,
)

DEFAULT_URL = "http://127.0.0.1:8123/"
DEFAULT_OUT = "tools/.smoke-out/_orig-impact-step.json"

#: 原版真靶文档里的撞前状态（`_orig-phys-targets.md` §2）
U_N = 0.904810
TOI = 0.011433159
W0 = -8.787035
#: 我们解析出来的「每步一次」两项之和（空气角阻尼 + 滚动削顶）
STEP_DW = 0.323579
#: 原版实测的「接触本身」那一份
BB_DW = 0.855261

EXPERIMENT = r"""
(spec) => {
  const P = globalThis.__PCOL;
  const W = P && P.world;
  if (!W) return { err: 'no __PCOL.world（先进游戏让 Simulator 创建出来）' };
  const balls = W.balls;
  if (!balls || balls.length < 2) return { err: 'balls=' + (balls ? balls.length : 'undefined') + '（抓到的世界实例还没摆球）' };
  const cue = balls[0];
  const R = cue.radius;
  const dt = W.stepSize;
  const out = { dt, R, cases: {} };

  // ---- 台面中心（撞后目标球要有前进空间，别贴着库边）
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
    return { err: '拿不到台面 bbox: ' + e };
  }
  const cx = (bbox.minX + bbox.maxX) / 2;
  const cz = (bbox.minZ + bbox.maxZ) / 2;
  const ySpot = cue.position.y;

  /** 按原版 `RigidBody` 的脏标记口径把一颗球「装填」好 */
  function arm(b, v, w) {
    // ⚠️ `inactivateBall` 会把 `active` 置 false；被停用的球**不参与接触检测**
    //    （实测：球心距 22 mm 已重叠却完全不动，就是这一条）
    b.active = true;
    b.asleep = true;
    b.v.set(0, 0, 0); b.w.set(0, 0, 0);
    b.wakeUp();
    b.v.set(v[0], v[1], v[2]);
    b.w.set(w[0], w[1], w[2]);
    b.vProp_dirty = true; b.__vStateDirty = true; b.wProp_dirty = true;
    b.predictionDirty = true; b.vChangedCount++; b.canSleep = true;
    b.energy = 1e6;
  }

  function clearOthers(keep) {
    for (let i = 0; i < balls.length; i++) {
      if (balls[i] === cue || balls[i] === keep) continue;
      try { W.inactivateBall(balls[i]); } catch (e) { /* noop */ }
      balls[i].active = false;
    }
  }

  function snapshot(b) {
    return {
      p: [+b.position.x.toFixed(6), +b.position.y.toFixed(6), +b.position.z.toFixed(6)],
      v: [+b.v.x.toFixed(6), +b.v.y.toFixed(6), +b.v.z.toFixed(6)],
      w: [+b.w.x.toFixed(6), +b.w.y.toFixed(6), +b.w.z.toFixed(6)],
      asleep: b.asleep,
      active: b.active,
    };
  }

  // ---- 算例 F：自由步（没有别的球可撞）⇒ 每步的阻尼/削顶量
  try {
    clearOthers(null);
    cue.reset(cx, ySpot, cz);
    arm(cue, [spec.uN, 0, 0], [0, 0, spec.w0]);
    W.accumulator = 0;
    const before = snapshot(cue);
    W.step(dt);
    const after = snapshot(cue);
    out.cases.free = { before, after, dwz: +(after.w[2] - before.w[2]).toFixed(6) };
  } catch (e) {
    out.cases.free = { err: String(e) };
  }

  // ---- 算例 I：撞击步（目标球放在「母球 + 2R + v·TOI」处，一步之内正好撞上）
  try {
    const target = balls.find((b) => b !== cue && b.number === 1) || balls[1];
    clearOthers(target);
    const gap = spec.uN * spec.toi;
    target.reset(cx, ySpot, cz);
    cue.reset(cx - (2 * R + gap), ySpot, cz);
    arm(target, [0, 0, 0], [0, 0, 0]);
    arm(cue, [spec.uN, 0, 0], [0, 0, spec.w0]);
    W.accumulator = 0;
    /*
     * ⚠️ 原版会把接触推迟到下一步才结算（实测第 1 步目标球完全不动），
     * 所以这里逐 3 步记录，由 Python 侧挑出「目标球开始动」的那一步。
     */
    const steps = [];
    let prevCue = snapshot(cue);
    let prevTgt = snapshot(target);
    for (let i = 0; i < 3; i++) {
      W.step(dt);
      const c = snapshot(cue);
      const g = snapshot(target);
      steps.push({
        i: i + 1,
        cueDwz: +(c.w[2] - prevCue.w[2]).toFixed(6),
        cueV: +Math.hypot(c.v[0], c.v[2]).toFixed(6),
        tgtDwz: +(g.w[2] - prevTgt.w[2]).toFixed(6),
        tgtV: +Math.hypot(g.v[0], g.v[2]).toFixed(6),
        cue: c, tgt: g,
      });
      prevCue = c;
      prevTgt = g;
    }
    const hitIdx = steps.findIndex((s) => s.tgtV > 0.01);
    const hitStep = hitIdx >= 0 ? steps[hitIdx] : null;
    out.cases.impact = {
      steps,
      hitStepIndex: hitIdx + 1,
      cueDwz: hitStep ? hitStep.cueDwz : null,
      tgtDwz: hitStep ? hitStep.tgtDwz : null,
      cueV: hitStep ? hitStep.cueV : null,
      tgtV: hitStep ? hitStep.tgtV : null,
      hit: !!hitStep,
    };
  } catch (e) {
    out.cases.impact = { err: String(e) };
  }

  return out;
}
"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--headful", action="store_true", help="显示浏览器窗口")
    args = ap.parse_args()

    log: list[str] = []
    report: dict[str, Any] = {"url": args.url, "t0": time.strftime("%Y-%m-%d %H:%M:%S"), "log": log}
    spec = {"uN": U_N, "toi": TOI, "w0": W0}

    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:  # noqa: BLE001
        print(f"❌ 需要 playwright：{exc}")
        return 1

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=not args.headful)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(120_000)
        try:
            wait_load(page, args.url, log)
            cdp = page.context.new_cdp_session(page)
            acquire_require(page, cdp, log)

            classes = page.evaluate(FIND_CLASSES)
            report["classes"] = {k: classes.get(k) for k in ("world", "sim", "solver")}
            sim = classes.get("sim") or []
            if not sim:
                print("❌ 找不到原版 Simulator 类，无法抓活世界")
                return 2
            sim_expr = f"__REQ({sim[0][0]}){sim[0][1]}"
            page.evaluate(
                build_patch(
                    [
                        [sim_expr, "getBalls", "sim.getBalls"],
                        [sim_expr, "step", "sim.step"],
                        [sim_expr, "sync", "sim.sync"],
                    ]
                )
            )
            # 等引擎真正起来再点菜单（镜像首次加载要拉 CDN 资源，偶发慢）
            try:
                page.wait_for_function(
                    "() => !!(window.BABYLON && BABYLON.Engine && BABYLON.Engine.Instances && BABYLON.Engine.Instances.length)",
                    timeout=90_000,
                )
            except Exception as exc:  # noqa: BLE001
                log.append(f"等引擎超时（继续试）：{str(exc)[:120]}")

            # 进游戏（偶发停在菜单 ⇒ 重试一次）
            for attempt in range(2):
                enter_game(page, log)
                place_cue_ball(page, log)
                n0 = page.evaluate(
                    "() => { const w = globalThis.__PCOL && globalThis.__PCOL.world; return w && w.balls ? w.balls.length : -1; }"
                )
                if isinstance(n0, int) and n0 >= 2:
                    break
                log.append(f"第 {attempt + 1} 次进游戏后还没摆球（{n0}），再点一次 PRACTICE")
                page.wait_for_timeout(4_000)

            # ---- 抓活世界：优先 CDP queryObjects（不依赖游戏回调），退回打桩捕获
            worlds = classes.get("world") or []
            n_inst = 0
            if worlds:
                cdp.send("Runtime.enable")
                world_expr = f"__REQ({worlds[0][0]}){worlds[0][1]}"
                report["world_expr"] = world_expr
                try:
                    n_inst = query_into(cdp, world_expr + ".prototype", "worldArr")
                except Exception as exc:  # noqa: BLE001
                    log.append(f"queryObjects 失败：{exc}")
                report["n_world_instances"] = n_inst
                report["pick"] = page.evaluate(PICK)
            if not n_inst:
                report["resolve"] = page.evaluate(RESOLVE)

            # 抓到的实例可能是「还没摆球」的那个 ⇒ 等一会儿重抓（原版进台面后才会摆 22 球）
            for attempt in range(8):
                n_balls = page.evaluate(
                    "() => { const w = globalThis.__PCOL && globalThis.__PCOL.world; return w && w.balls ? w.balls.length : -1; }"
                )
                report["n_balls"] = n_balls
                if isinstance(n_balls, int) and n_balls >= 2:
                    break
                log.append(f"第 {attempt + 1} 次抓到的世界只有 {n_balls} 颗球，等 5 s 重试")
                page.wait_for_timeout(5_000)
                if worlds:
                    try:
                        query_into(cdp, f"__REQ({worlds[0][0]}){worlds[0][1]}.prototype", "worldArr")
                    except Exception as exc:  # noqa: BLE001
                        log.append(f"重抓失败：{exc}")
                    page.evaluate(PICK)

            if page.evaluate("() => !!(globalThis.__PCOL && globalThis.__PCOL.world && globalThis.__PCOL.world.balls && globalThis.__PCOL.world.balls.length >= 2)") is not True:
                print("❌ 没抓到活的原版物理世界。可能原因：游戏还停在菜单/加载中；")
                print("   请重跑一次，或加 --headful 看着浏览器，等画面进到台面再按 Ctrl+C 重试。")
                print(f"   诊断：world 候选 {worlds}；实例数 {n_inst}；log {log[-4:]}")
                return 3

            result = page.evaluate(EXPERIMENT, spec)
            report["result"] = result
        finally:
            browser.close()

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    res = report.get("result") or {}
    free = (res.get("cases") or {}).get("free") or {}
    impact = (res.get("cases") or {}).get("impact") or {}

    print("\n================ 原版「一步」的角速度账 ================")
    if "err" in res:
        print(f"❌ {res['err']}")
    if "dwz" in free:
        print(f"算例 F（自由步，无球可撞）：Δw.z = {free['dwz']:+.6f}")
    else:
        print(f"算例 F 失败：{free.get('err')}")
    for row in (impact.get("steps") or []):
        print(
            f"  第 {row['i']} 步：母球 Δw.z = {row['cueDwz']:+.6f}（|v|={row['cueV']:.6f}） · "
            f"目标球 Δw.z = {row['tgtDwz']:+.6f}（|v|={row['tgtV']:.6f}）"
        )
    if impact.get("hit"):
        print(
            f"算例 I（撞击发生在第 {impact['hitStepIndex']} 步）：母球 Δw.z = {impact['cueDwz']:+.6f} · "
            f"目标球 Δw.z = {impact['tgtDwz']:+.6f}"
        )
    elif impact.get("err"):
        print(f"算例 I 失败：{impact.get('err')}")
    else:
        print("算例 I：3 步之内没撞上 ⚠️（把 JSON 贴回来我看 gap）")

    print("\n---- 判读（把这段贴回来） ----")
    if "dwz" in free and impact.get("hit"):
        if free["dwz"] > 0.02:
            verdict = (
                f"原版每步的阻尼/削顶 = {free['dwz']:+.6f}（我们解析值是 {STEP_DW:+.6f}）"
            )
        else:
            verdict = (
                f"⚠️ 原版自由步几乎不动自旋（Δw.z = {free['dwz']:+.6f}）⇒ 它的阻尼口径与我们的不同，"
                f"我们的 {STEP_DW:+.6f} 需要重新核对"
            )
        print(verdict)
        print(f"原版撞击步总拐点 = {impact['cueDwz']:+.6f}；接触本身应为 {BB_DW:+.6f}")
        delta = impact["cueDwz"] - BB_DW
        print(f"差值 = {delta:+.6f}  ⇒ " + (
            "≈ 每步阻尼/削顶 ⇒ **原版撞击步也先把它们算了**（与我们相同）"
            if abs(delta - STEP_DW) < 0.05
            else "≈ 0 ⇒ **原版撞击步没有先算它们**（我们需要改顺序）"
            if abs(delta) < 0.05
            else "两边都不像 ⇒ 还有一个未识别的来源，请把 JSON 一起贴回来"
        ))
        print(f"目标球 Δw.z = {impact['tgtDwz']:+.6f}（应与 {BB_DW:+.6f} 逐位接近）")
    print(f"\n（完整 JSON：{args.out}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
