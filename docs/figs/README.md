# docs/figs —— 纯结构图（无材质/贴图）

| 文件 | 内容 |
| --- | --- |
| `table-topdown.svg / .png` | 整张球桌 + 球的**物理俯视图**：台呢碰撞面、54 段库边鼻面（含袋口斜切面）、6 个袋口捕获圆、真实大小的球、尺寸与比例尺 |
| `pocket-zoom.svg / .png` | **角袋 / 中袋放大**（各半窗 130 mm）：真实库边鼻面形状 + 真实大小的球 |

## 重新生成

```bash
uv run python tools/make_table_figure.py     # 生成两个 SVG（数据全部从仓库读）
```

转 PNG（可选，需要 playwright）：

```python
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as pw:
    br = pw.chromium.launch()
    p = br.new_page(viewport={"width": 1800, "height": 1000}, device_scale_factor=2)
    for name in ("table-topdown", "pocket-zoom"):
        p.goto(Path(f"docs/figs/{name}.svg").resolve().as_uri(), wait_until="load")
        p.wait_for_timeout(600)
        p.screenshot(path=f"docs/figs/{name}.png")
    br.close()
```

## 数据来源（不手抄，脚本里直接解析）

- `packages/sim-core/src/data/playArea.ts` → `CUSHION_NOSE_SEGMENTS`（54 段鼻面）、`POCKETS`（6 个袋口中心）
- `packages/sim-core/src/physics/pocketGeometry.ts` → `POCKET_CAPTURE_RADIUS = 0.22`
- `packages/sim-core/src/params.ts` → `ball.radius = 0.02625`
- `assets/config/tiger-club-sno-rgb.json` → `ground` 组（台呢碰撞面 3594 × 1794 mm）