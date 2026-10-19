"""回归工具：量「对手出杆瞬间」杆的网格位置跳变（含 stateRatio 诊断）。

判据：出杆期间的单帧位移应 < 5 mm。
"""

from playwright.sync_api import sync_playwright

JS = """() => {
  const h = window.__pcol.view.remoteStick;
  const i = window.__pcol.api.remoteAim();
  if (!h || !h.mesh || !i) return null;
  const p = h.mesh.position;
  return {
    x: +p.x.toFixed(4), y: +p.y.toFixed(4), z: +p.z.toFixed(4),
    lead: +h.leadingSpace.toFixed(4),
    stroking: i.stats.stroking,
    ratio: i.stats.stateRatio === undefined ? -1 : +i.stats.stateRatio.toFixed(3),
    vis: i.visible,
  };
}"""


def wait_ready(page, ms: int = 20000) -> bool:
    waited = 0
    while waited < ms:
        if page.evaluate("() => !!window.__pcol?.api?.remoteAim"):
            return True
        page.wait_for_timeout(300)
        waited += 300
    return False


def main() -> int:
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        a = br.new_page(viewport={"width": 900, "height": 560})
        b = br.new_page(viewport={"width": 900, "height": 560})
        a.goto("http://127.0.0.1:5173/?connect=1&room=jumptest&name=A", wait_until="domcontentloaded")
        wait_ready(a)
        b.goto("http://127.0.0.1:5173/?connect=1&room=jumptest&name=B", wait_until="domcontentloaded")
        wait_ready(b)
        # 开局是"手中球"：先在 D 区放一下母球，再瞄准（否则 ② 的轮次门会挡住）
        a.keyboard.press("Escape")
        a.wait_for_timeout(300)
        a.mouse.click(430, 330)
        a.wait_for_timeout(600)
        a.keyboard.press("Escape")
        a.wait_for_timeout(300)
        a.keyboard.press("w")
        a.wait_for_timeout(600)
        print("A fpcState(0=STAND,1=AIM):", a.evaluate("() => window.__pcol.api.hudState().fpcState"))
        a.keyboard.press("w")
        a.wait_for_timeout(600)
        print("A fpcState:", a.evaluate("() => window.__pcol.api.hudState().fpcState"))
        a.wait_for_timeout(1200)
        # 等 B 的"别人那根杆"懒加载完成（最多 8 s）
        for _ in range(40):
            ok = b.evaluate("() => !!(window.__pcol.view.remoteStick && window.__pcol.view.remoteStick.mesh)")
            if ok:
                break
            b.wait_for_timeout(200)
        print("B 第二根杆就绪:", b.evaluate("() => !!(window.__pcol.view.remoteStick && window.__pcol.view.remoteStick.mesh)"))
        print("B 计数:", b.evaluate("() => JSON.stringify(window.__pcol.api.remoteAim()?.stats ?? null)"))
        a.wait_for_timeout(600)
        prev = b.evaluate(JS)
        print("出杆前:", prev)
        a.keyboard.press(" ")
        last = prev
        worst = 0.0
        for k in range(14):
            a.wait_for_timeout(70)
            s = b.evaluate(JS)
            if not s:
                print(f"{k:2d} | null")
                continue
            d = None
            if last:
                d = (
                    ((s["x"] - last["x"]) ** 2 + (s["y"] - last["y"]) ** 2 + (s["z"] - last["z"]) ** 2)
                    ** 0.5
                ) * 1000
                if s["stroking"]:
                    worst = max(worst, d)
            dstr = "—" if d is None else f"{d:7.1f} mm"
            print(
                f"{k:2d} | ({s['x']:+.4f},{s['y']:+.4f},{s['z']:+.4f}) | lead={s['lead']:+.4f} | "
                f"{dstr} | stroking={int(s['stroking'])} ratio={s['ratio']} vis={int(bool(s['vis']))}"
            )
            last = s
        print(f"\n出杆期间最大单帧位移 = {worst:.1f} mm（应 < 5 mm）")
        br.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
