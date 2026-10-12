#!/usr/bin/env python3
"""决定性取证：从**原版线上页面**读出台呢材质上 overlay 贴图的真实参数。

为什么要它：`carpet-overlay` 里开球线的 alpha 只有 **13/255 ≈ 5%**，
按着色器 `mix(albedo, overlay.rgb, alpha × level)` 那是**看不见的**。
而原版截图里那条线很亮 ⇒ 原版一定把某个乘数设得远大于 1。
这个乘数（`Texture.level`）只有从原版页面读才可靠。

用法：
    uv run python tools/orig_material_probe.py
"""

from __future__ import annotations

import json
import sys

from playwright.sync_api import sync_playwright

DEFAULT_URL = "http://www.heyzxz.me/pcol/"

JS = r"""
() => {
  const B = globalThis.BABYLON;
  if (!B) return { err: 'no BABYLON' };
  const scenes = (B.Engine.Instances || []).map(e => e.scenes && e.scenes[0]).filter(Boolean);
  if (!scenes.length) return { err: 'no scene' };
  const scene = scenes[0];
  const names = scene.meshes.map(m => m.name);
  const tin = scene.meshes.find(m => /TableInner|tableinner|Carpet|carpet/i.test(m.name));
  if (!tin) return { err: 'no TableInner', names: names.slice(0, 60) };
  const mat = tin.material;
  const out = { mesh: tin.name, verts: tin.getTotalVertices(),
                mat: mat ? mat.getClassName() : null, matName: mat ? mat.name : null, names: names.slice(0, 60) };
  if (mat) {
    out.defines = mat.defines ? String(mat.defines) : null;
    const tex = (n) => {
      const t = mat[n];
      if (!t) return null;
      const keys = ['name','level','uScale','vScale','uOffset','vOffset','uAng','vAng','wAng',
                    'coordinatesIndex','wrapU','wrapV','invertY','samplingMode','hasAlpha','gammaSpace'];
      const o = {};
      for (const k of keys) { try { o[k] = t[k]; } catch (e) { o[k] = 'err'; } }
      try { const s = t.getSize(); o.size = [s.width, s.height]; } catch (e) { o.size = 'err'; }
      try { if (t.getTextureMatrix) { const m = t.getTextureMatrix(); o.matrix = m.m ? Array.from(m.m) : null; } } catch (e) { o.matrix = 'err'; }
      return o;
    };
    out.chaotic = tex('chaoticTexture');
    out.diffuseBase = tex('diffuseBaseTexture');
    out.diffuseOverlay = tex('diffuseOverlayTexture');
    out.lightmap = tex('lightmapTexture');
    out.diffuseColor = mat.diffuseColor ? [mat.diffuseColor.r, mat.diffuseColor.g, mat.diffuseColor.b] : null;
    out.reflectivityColor = mat.reflectivityColor
      ? [mat.reflectivityColor.r, mat.reflectivityColor.g, mat.reflectivityColor.b] : null;
    out.toneMappingMode = mat.toneMappingMode;
    // 把材质上所有看起来像贴图的属性名列出来（防漏）
    out.textureProps = Object.keys(mat).filter(k => /Texture/i.test(k));
  }
  const gl = scene.getEngine().getRenderingCanvas();
  out.canvas = gl ? [gl.width, gl.height] : null;
  return out;
}
"""


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_URL
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(120_000)
        page.goto(url, wait_until="load", timeout=90_000)
        # 原版要等 Babylon 起来
        try:
            page.wait_for_function("() => !!(globalThis.BABYLON && BABYLON.Engine.Instances && BABYLON.Engine.Instances.length)", timeout=90_000)
        except Exception as e:  # noqa: BLE001
            print("⚠️ Babylon 未就绪：", str(e)[:200])
        page.wait_for_timeout(4000)
        # 点一下进游戏（原版要过菜单）
        try:
            page.mouse.click(640, 360)
            page.wait_for_timeout(3000)
            page.keyboard.press("Enter")
            page.wait_for_timeout(3000)
        except Exception:  # noqa: BLE001
            pass
        r = page.evaluate(JS)
        page.screenshot(path="tools/.smoke-out/orig-probe-03.png")
        b.close()
    print(json.dumps(r, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
