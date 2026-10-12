/**
 * 台面标记（`view/tableMarkings.ts`）的**纯逻辑**单元测试。
 *
 * ⚠️ 与 `test/ballShadows.test.ts` 同一口径：只测**不碰 GPU**的部分
 * （几何常数 + 顶点生成 + 软边 alpha 分布）。真的建网格/材质要 WebGL，
 * 由 `tools/marking_measure.py` 在浏览器里同机位验证。
 *
 * 这里的断言值来源写在各条注释里：
 * - 原版 config：`{tigerClubSno:{dArea:{cx:-1.04,cz:0,sx:-1.33,sz:0}}}`（`1.chunk.js` @201708）
 * - 原版贴图 `carpet-overlay` 逐 texel 实测（`tools/_ov_line.py`）：
 *   开球线 = 贴图第 y=802 行、alpha 恰 13、上下相邻 texel 全 0 ⇒ **硬边 1 texel**；
 *   该行横跨 512 texel ↔ 世界 1.794 m ⇒ **1 texel = 3.504 mm**
 * - 线上默认机位的屏幕剖面（`tools/mark_baulk.py`）
 * - `BALL_SET`（`sim-core`，黄/绿/咖啡球都摆在开球线上）
 */
import { describe, expect, it } from 'vitest';
import { BALL_SET, CUSHION_BOUNDS, D_AREA_RADIUS, parseBallSet, PLAY_AREA } from '@pcol/sim-core';
import {
  BAULK_LINE_HALF_LENGTH,
  BAULK_LINE_X,
  baulkLineStrip,
  buildMarkingGeometry,
  D_AREA_CENTRE,
  D_ARC_SEGMENTS,
  D_RADIUS,
  dArcStrip,
  gradientStripPixels,
  MARKING_ALPHA,
  MARKING_COLOR,
  MARKING_GRADIENT_TEXELS,
  MARKING_LINE_CORE_FRACTION,
  MARKING_LINE_SOFT_EXPONENT,
  MARKING_LINE_WIDTH,
  MARKING_SPOT_RADIUS,
  MARKING_Y_OFFSET,
  markingLineAlpha,
  markingSpots,
  mergeGeometry,
  softEdgeStrip,
  SPOT_SEGMENTS,
  spotDisc,
  tToU,
} from '../src/view/tableMarkings.js';

/** 从平铺的 positions 里取第 i 个顶点 */
function v(positions: readonly number[], i: number): [number, number, number] {
  return [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
}

/** 从平铺的 uvs 里取第 i 个顶点的 u */
function uOf(uvs: readonly number[], i: number): number {
  return uvs[2 * i];
}

describe('规则几何（与原版 config / sim-core 一致）', () => {
  it('开球线 x = −1.04（原版 dArea.cx，也是咖啡球球位 / 母球开球位）', () => {
    expect(BAULK_LINE_X).toBeCloseTo(-1.04, 12);
    const cue = parseBallSet(BALL_SET)[0];
    expect(cue.number).toBe(0);
    expect(cue.x).toBeCloseTo(BAULK_LINE_X, 12);
  });

  it('D 圆心 = 开球线中点（−1.04, 0）', () => {
    expect(D_AREA_CENTRE.x).toBeCloseTo(-1.04, 12);
    expect(D_AREA_CENTRE.z).toBeCloseTo(0, 12);
    expect(D_AREA_CENTRE.x).toBeCloseTo(BAULK_LINE_X, 12);
  });

  it('D 半径 = sim-core 的 D_AREA_RADIUS = 0.29', () => {
    expect(D_AREA_RADIUS).toBe(0.29);
    expect(D_RADIUS).toBe(D_AREA_RADIUS);
  });

  it('半径同时等于「咖啡球到绿球 / 黄球」的距离（黄绿就摆在 D 的直径两端）', () => {
    const spots = parseBallSet(BALL_SET);
    const brown = spots.find((b) => b.number === 4)!;
    const yellow = spots.find((b) => b.number === 2)!;
    const green = spots.find((b) => b.number === 3)!;
    expect(Math.hypot(green.x - brown.x, green.z - brown.z)).toBeCloseTo(D_RADIUS, 12);
    expect(Math.hypot(yellow.x - brown.x, yellow.z - brown.z)).toBeCloseTo(D_RADIUS, 12);
    expect(Math.abs(green.z - brown.z)).toBeCloseTo(0.29, 12);
  });

  it('开球线半长 = 库边内沿 0.897（排除袋口外角的 0.925/0.978/1.005）', () => {
    expect(BAULK_LINE_HALF_LENGTH).toBeCloseTo(0.897, 12);
    const straight = [];
    for (let i = 1; i < CUSHION_BOUNDS.length; i += 2) {
      const z = Math.abs(CUSHION_BOUNDS[i]);
      if (z < 0.92) straight.push(z);
    }
    expect(Math.max(...straight)).toBeCloseTo(BAULK_LINE_HALF_LENGTH, 12);
    expect(Math.max(...CUSHION_BOUNDS.filter((_, i) => i % 2 === 1).map(Math.abs))).toBeGreaterThan(
      0.99,
    );
  });

  it('外观参数：线宽 9 mm（含软边）、球位点半径 5.35 mm、抬高 0.8 mm、灰 0.592 / α 0.26', () => {
    // 9 mm ≈ 3.9 px；原版是 1 texel = 3.504 mm（见文件头）
    expect(MARKING_LINE_WIDTH).toBe(0.009);
    // 不超过原版 3 倍宽（12 mm 是 3.4 倍，本轮就是要收掉这个）
    expect(MARKING_LINE_WIDTH / 0.003504).toBeLessThan(2.6);
    expect(MARKING_SPOT_RADIUS).toBeCloseTo(0.00535, 12);
    expect(MARKING_Y_OFFSET).toBe(0.0008);
    expect(MARKING_COLOR).toEqual([0.592, 0.592, 0.592]);
    // ⚠️ α 必须明显小于 1：等于 1 时 Babylon 3.2 会把它当不透明处理，
    //    而 diffuseColor 已被压成黑 ⇒ 整块标记消失（实测踩过）
    //
    // 0.26 是本轮按**同机位实测**标定的（原版基准截图 vs 本工程，
    // 两侧线性去趋势后的「峰值超额」对齐；见 tableMarkings.ts 的 MARKING_ALPHA 注释
    // 与 tools/marking_profile.py）。容差给得比较紧，因为它是标定值不是手感值。
    expect(MARKING_ALPHA).toBeCloseTo(0.26, 12);
    expect(MARKING_ALPHA).toBeLessThan(0.9);
    expect(MARKING_ALPHA).toBeGreaterThan(0.05);
    const y = PLAY_AREA.position.y + MARKING_Y_OFFSET;
    expect(y).toBeGreaterThan(PLAY_AREA.position.y);
    expect(y).toBeLessThan(PLAY_AREA.position.y + 0.02625);
  });
});

describe('软边 alpha 分布（纯函数）', () => {
  it('中心恒为 1、外沿恒为 0，且关于 0 对称', () => {
    expect(markingLineAlpha(0)).toBe(1);
    expect(markingLineAlpha(1)).toBe(0);
    expect(markingLineAlpha(-1)).toBe(0);
    expect(markingLineAlpha(1.5)).toBe(0);
    expect(markingLineAlpha(Number.NaN)).toBe(0);
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9, 0.99]) {
      expect(markingLineAlpha(t)).toBeCloseTo(markingLineAlpha(-t), 12);
    }
  });

  it('核心区内是 1（`coreFraction = 0.5` ⇒ |t| ≤ 0.5 全实心）', () => {
    for (const t of [0, 0.1, 0.25, 0.499, 0.5]) expect(markingLineAlpha(t)).toBe(1);
  });

  it('核心区外**单调递减**（软边的本质：越靠外越透明）', () => {
    let prev = 1;
    for (let t = 0.5; t <= 1.0001; t += 0.01) {
      const a = markingLineAlpha(Math.min(t, 1));
      expect(a).toBeLessThanOrEqual(prev + 1e-12);
      prev = a;
    }
    // 中点（核心与外沿正中）在指数 2 下是 (1 − 0.5)² = 0.25
    expect(markingLineAlpha(0.75)).toBeCloseTo(0.25, 12);
  });

  it('指数 = 1 时是线性斜坡（用来钉住「指数确实起作用」）', () => {
    expect(markingLineAlpha(0.75, 0.5, 1)).toBeCloseTo(0.5, 12);
    expect(markingLineAlpha(0.75, 0.5, 2)).toBeCloseTo(0.25, 12);
    expect(markingLineAlpha(0.9, 0.5, 1)).toBeCloseTo(0.2, 12);
  });

  it('`coreFraction = 0` ⇒ 整条都是渐变；`= 1` ⇒ 整条全实心', () => {
    expect(markingLineAlpha(0.0, 0, 2)).toBe(1);
    expect(markingLineAlpha(0.5, 0, 2)).toBeCloseTo(0.25, 12);
    for (const t of [0, 0.5, 0.99, 1]) expect(markingLineAlpha(t, 1, 2)).toBe(1);
  });

  it('默认参数与导出的常量一致', () => {
    expect(MARKING_LINE_CORE_FRACTION).toBe(0.5);
    expect(MARKING_LINE_SOFT_EXPONENT).toBe(2);
    for (const t of [0, 0.4, 0.75, 0.95, 1]) {
      expect(markingLineAlpha(t)).toBeCloseTo(
        markingLineAlpha(t, MARKING_LINE_CORE_FRACTION, MARKING_LINE_SOFT_EXPONENT),
        12,
      );
    }
  });

  it('非法参数直接抛错，不静默产出坏几何', () => {
    expect(() => markingLineAlpha(0.5, -0.1)).toThrow();
    expect(() => markingLineAlpha(0.5, 1.1)).toThrow();
    expect(() => markingLineAlpha(0.5, 0.5, 0.5)).toThrow();
  });

  it('t → u 映射：中心 0.5、两端 0/1，且超界被夹住', () => {
    expect(tToU(0)).toBe(0.5);
    expect(tToU(-1)).toBe(0);
    expect(tToU(1)).toBe(1);
    expect(tToU(-2)).toBe(0);
    expect(tToU(2)).toBe(1);
  });
});

describe('渐变贴图像素（纯函数，喂给 DynamicTexture）', () => {
  const px = gradientStripPixels();

  it(`默认 ${MARKING_GRADIENT_TEXELS} texel × 4 通道`, () => {
    expect(px.length).toBe(MARKING_GRADIENT_TEXELS * 4);
    expect(MARKING_GRADIENT_TEXELS).toBe(32);
  });

  it('RGB 恒为 1（颜色由材质给，贴图只管 alpha）', () => {
    for (let i = 0; i < MARKING_GRADIENT_TEXELS; i++) {
      expect(px[i * 4]).toBe(1);
      expect(px[i * 4 + 1]).toBe(1);
      expect(px[i * 4 + 2]).toBe(1);
    }
  });

  it('alpha 从两端向中心严格单调不减，中心为 1', () => {
    const a = Array.from({ length: MARKING_GRADIENT_TEXELS }, (_, i) => px[i * 4 + 3]);
    expect(a[MARKING_GRADIENT_TEXELS / 2 - 1]).toBe(1);
    expect(a[MARKING_GRADIENT_TEXELS / 2]).toBe(1);
    for (let i = 0; i < MARKING_GRADIENT_TEXELS / 2; i++) {
      expect(a[i]).toBeLessThanOrEqual(a[i + 1] + 1e-12);
      expect(a[MARKING_GRADIENT_TEXELS - 1 - i]).toBeCloseTo(a[i], 12);
    }
    // 最外侧 texel = alpha(t = −(1 − 1/N))，不是 0（两端 clamp，避免多一条硬台阶）
    const tEdge = -1 + 1 / MARKING_GRADIENT_TEXELS;
    expect(a[0]).toBeCloseTo(markingLineAlpha(tEdge), 12);
  });

  it('texel 数可配置，且非法值抛错', () => {
    expect(gradientStripPixels(8).length).toBe(32);
    expect(() => gradientStripPixels(2)).toThrow();
    expect(() => gradientStripPixels(3.5)).toThrow();
  });
});

describe('软边长条生成器', () => {
  const strip = softEdgeStrip(
    [
      [0, -1],
      [0, 1],
    ],
    [
      [1, 0],
      [1, 0],
    ],
    0.01,
  );

  it('2 个横截面 → 4 顶点 / 2 三角形，索引与传统四边形一致', () => {
    expect(strip.positions.length).toBe(4 * 3);
    expect(strip.indices).toEqual([0, 1, 3, 0, 3, 2]);
  });

  it('横截面的两个顶点在中心线 ± w/2，UV 的 u 分别是 0 与 1', () => {
    expect(v(strip.positions, 0)).toEqual([-0.005, 0, -1]);
    expect(v(strip.positions, 1)).toEqual([0.005, 0, -1]);
    expect(uOf(strip.uvs, 0)).toBe(0);
    expect(uOf(strip.uvs, 1)).toBe(1);
    expect(uOf(strip.uvs, 2)).toBe(0);
    expect(uOf(strip.uvs, 3)).toBe(1);
  });

  it('v 沿长条 0 → 1', () => {
    expect(strip.uvs[1]).toBe(0);
    expect(strip.uvs[5]).toBe(1);
  });

  it('法向会被归一化（传非单位向量结果一样）', () => {
    const a = softEdgeStrip([[0, 0], [0, 1]], [[3, 0], [3, 0]], 0.01);
    expect(v(a.positions, 0)).toEqual([-0.005, 0, 0]);
    expect(v(a.positions, 1)).toEqual([0.005, 0, 0]);
  });

  it('站点数与法向数不一致 / 法向为零向量 / 只有一个截面 ⇒ 抛错', () => {
    expect(() => softEdgeStrip([[0, 0]], [[1, 0]], 0.01)).toThrow();
    expect(() => softEdgeStrip([[0, 0], [0, 1]], [[1, 0]], 0.01)).toThrow();
    expect(() => softEdgeStrip([[0, 0], [0, 1]], [[0, 0], [1, 0]], 0.01)).toThrow();
    expect(() => softEdgeStrip([[0, 0], [0, 1]], [[1, 0], [1, 0]], 0)).toThrow();
  });
});

describe('开球线条带', () => {
  const strip = baulkLineStrip();

  it('4 个顶点 / 2 个三角形', () => {
    expect(strip.positions.length).toBe(4 * 3);
    expect(strip.indices).toEqual([0, 1, 3, 0, 3, 2]);
  });

  it('x 落在 −1.04 ± w/2（w = 9 mm）', () => {
    const xs = [0, 1, 2, 3].map((i) => v(strip.positions, i)[0]);
    expect(Math.min(...xs)).toBeCloseTo(BAULK_LINE_X - 0.0045, 12);
    expect(Math.max(...xs)).toBeCloseTo(BAULK_LINE_X + 0.0045, 12);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(MARKING_LINE_WIDTH, 12);
  });

  it('z 从 −0.897 到 +0.897（顶到两侧库边内沿）', () => {
    const zs = [0, 1, 2, 3].map((i) => v(strip.positions, i)[2]);
    expect(Math.min(...zs)).toBeCloseTo(-0.897, 12);
    expect(Math.max(...zs)).toBeCloseTo(0.897, 12);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2 * BAULK_LINE_HALF_LENGTH, 12);
  });

  it('y 全为 0（抬高由网格的 position 承担，顶点不带 y）', () => {
    for (let i = 0; i < 4; i++) expect(v(strip.positions, i)[1]).toBe(0);
  });

  it('UV 的 u 覆盖 0 与 1（软边渐变靠它）', () => {
    expect([0, 1, 2, 3].map((i) => uOf(strip.uvs, i))).toEqual([0, 1, 0, 1]);
  });
});

describe('D 形弧', () => {
  const arc = dArcStrip();

  it(`默认 ${D_ARC_SEGMENTS} 段 → ${2 * (D_ARC_SEGMENTS + 1)} 个顶点 / ${2 * D_ARC_SEGMENTS} 个三角形`, () => {
    expect(arc.positions.length).toBe(2 * (D_ARC_SEGMENTS + 1) * 3);
    expect(arc.indices.length).toBe(2 * D_ARC_SEGMENTS * 3);
  });

  it('弧顶在 (cx − R, cz) = (−1.33, 0)（朝 −x，与原版 sx = −1.33 一致）', () => {
    const mid = D_ARC_SEGMENTS / 2;
    const a = v(arc.positions, 2 * mid);
    const b = v(arc.positions, 2 * mid + 1);
    expect((a[0] + b[0]) / 2).toBeCloseTo(-1.33, 12);
    expect(a[0]).toBeCloseTo(-1.33 + MARKING_LINE_WIDTH / 2, 12);
    expect(b[0]).toBeCloseTo(-1.33 - MARKING_LINE_WIDTH / 2, 12);
    expect(a[2]).toBeCloseTo(0, 12);
    expect(b[2]).toBeCloseTo(0, 12);
  });

  it('两端点（两个顶点的**中线**）在 (cx, cz ± R) = (−1.04, ∓0.29)（黄/绿球球位）', () => {
    const firstA = v(arc.positions, 0);
    const firstB = v(arc.positions, 1);
    expect((firstA[0] + firstB[0]) / 2).toBeCloseTo(BAULK_LINE_X, 12);
    expect((firstA[2] + firstB[2]) / 2).toBeCloseTo(-D_RADIUS, 12);

    const lastA = v(arc.positions, 2 * D_ARC_SEGMENTS);
    const lastB = v(arc.positions, 2 * D_ARC_SEGMENTS + 1);
    expect((lastA[0] + lastB[0]) / 2).toBeCloseTo(BAULK_LINE_X, 12);
    expect((lastA[2] + lastB[2]) / 2).toBeCloseTo(D_RADIUS, 12);
  });

  it('每个顶点到圆心的距离都在 [R − w/2, R + w/2]（w = 9 mm ⇒ [0.2855, 0.2945]）', () => {
    const n = arc.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, , z] = v(arc.positions, i);
      const d = Math.hypot(x - D_AREA_CENTRE.x, z - D_AREA_CENTRE.z);
      expect(d).toBeGreaterThanOrEqual(D_RADIUS - MARKING_LINE_WIDTH / 2 - 1e-12);
      expect(d).toBeLessThanOrEqual(D_RADIUS + MARKING_LINE_WIDTH / 2 + 1e-12);
    }
  });

  it('整段弧都朝 −x（顶点的 x 恒 ≤ −1.04）', () => {
    const n = arc.positions.length / 3;
    for (let i = 0; i < n; i++) {
      expect(v(arc.positions, i)[0]).toBeLessThanOrEqual(BAULK_LINE_X + 1e-12);
    }
  });

  it('「−侧」顶点在内圈（u = 0）、「+侧」在外圈（u = 1）', () => {
    const n = arc.positions.length / 3;
    for (let i = 0; i < n; i += 2) {
      const [xa, , za] = v(arc.positions, i);
      const [xb, , zb] = v(arc.positions, i + 1);
      const da = Math.hypot(xa - D_AREA_CENTRE.x, za - D_AREA_CENTRE.z);
      const db = Math.hypot(xb - D_AREA_CENTRE.x, zb - D_AREA_CENTRE.z);
      expect(da).toBeLessThan(db);
      expect(uOf(arc.uvs, i)).toBe(0);
      expect(uOf(arc.uvs, i + 1)).toBe(1);
    }
  });

  it('索引都落在顶点范围内', () => {
    const n = arc.positions.length / 3;
    for (const idx of arc.indices) {
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(n);
    }
  });

  it('段数可配置：8 段 → 18 顶点 / 16 三角形', () => {
    const small = dArcStrip(8);
    expect(small.positions.length).toBe(18 * 3);
    expect(small.indices.length).toBe(16 * 3);
  });
});

describe('球位点', () => {
  it('6 个彩球球位点，坐标与 BALL_SET 的 2..7 号逐一对齐', () => {
    const spots = markingSpots();
    expect(spots.length).toBe(6);
    const colour = parseBallSet(BALL_SET).filter((b) => b.number >= 2 && b.number <= 7);
    expect(spots.map((s) => s.x)).toEqual(colour.map((b) => b.x));
    expect(spots.map((s) => s.z)).toEqual(colour.map((b) => b.z));
    expect(spots).toContainEqual({ x: -1.04, z: -0.29 });
    expect(spots).toContainEqual({ x: -1.04, z: 0.29 });
    expect(spots).toContainEqual({ x: -1.04, z: 0 });
    expect(spots).toContainEqual({ x: 0, z: 0 });
    expect(spots).toContainEqual({ x: 0.86, z: 0 });
    expect(spots).toContainEqual({ x: 1.42, z: 0 });
  });

  it('单个圆盘 = 1 + N 个顶点 / N 个三角形，半径 5.35 mm', () => {
    const d = spotDisc(1.42, 0);
    expect(d.positions.length).toBe((1 + SPOT_SEGMENTS) * 3);
    expect(d.indices.length).toBe(SPOT_SEGMENTS * 3);
    expect(v(d.positions, 0)).toEqual([1.42, 0, 0]);
    for (let i = 1; i <= SPOT_SEGMENTS; i++) {
      const [x, , z] = v(d.positions, i);
      expect(Math.hypot(x - 1.42, z)).toBeCloseTo(MARKING_SPOT_RADIUS, 12);
    }
  });

  it('圆心 u = 0.5（贴图最不透明处）、外圈 u = 1（完全透明）', () => {
    const d = spotDisc(0.86, 0);
    expect(uOf(d.uvs, 0)).toBe(0.5);
    for (let i = 1; i <= SPOT_SEGMENTS; i++) expect(uOf(d.uvs, i)).toBe(1);
  });
});

describe('合并几何', () => {
  it('索引整体平移，顶点总数守恒', () => {
    const a = spotDisc(0, 0, 0.001, 4);
    const b = spotDisc(1, 0, 0.001, 4);
    const m = mergeGeometry([a, b]);
    expect(m.positions.length).toBe(a.positions.length + b.positions.length);
    expect(m.indices.length).toBe(a.indices.length + b.indices.length);
    expect(m.indices.slice(a.indices.length)).toEqual(b.indices.map((i) => i + 5));
  });

  it('UV 与顶点一一对应（缺了会在材质里采到 0,0，线会整条最不透明）', () => {
    const g = buildMarkingGeometry();
    expect(g.uvs.length).toBe((g.positions.length / 3) * 2);
  });

  it('UV 的 u 全落在 [0, 1]（否则贴图采样会越界）', () => {
    const g = buildMarkingGeometry();
    for (let i = 0; i < g.uvs.length; i += 2) {
      expect(g.uvs[i]).toBeGreaterThanOrEqual(0);
      expect(g.uvs[i]).toBeLessThanOrEqual(1);
    }
  });

  it('默认拼出「开球线 + D 弧 + 6 个球位点」= 236 顶点 / 226 三角形', () => {
    const g = buildMarkingGeometry();
    const verts = 4 + 2 * (D_ARC_SEGMENTS + 1) + 6 * (1 + SPOT_SEGMENTS);
    const tris = 2 + 2 * D_ARC_SEGMENTS + 6 * SPOT_SEGMENTS;
    expect(verts).toBe(236);
    expect(tris).toBe(226);
    expect(g.positions.length).toBe(verts * 3);
    expect(g.indices.length).toBe(tris * 3);
  });

  it('可以只画两条线（spots: false）→ 134 顶点 / 130 三角形', () => {
    const g = buildMarkingGeometry({ spots: false });
    expect(g.positions.length).toBe((4 + 2 * (D_ARC_SEGMENTS + 1)) * 3);
    expect(g.indices.length).toBe((2 + 2 * D_ARC_SEGMENTS) * 3);
  });

  it('所有索引都指向存在的顶点（合并后不越界）', () => {
    const g = buildMarkingGeometry();
    const n = g.positions.length / 3;
    expect(Math.min(...g.indices)).toBe(0);
    expect(Math.max(...g.indices)).toBe(n - 1);
  });
});

describe('参数校验', () => {
  it('非法的线宽 / 段数直接抛错，不静默产出坏几何', () => {
    expect(() => baulkLineStrip(0)).toThrow();
    expect(() => baulkLineStrip(-1)).toThrow();
    expect(() => dArcStrip(1)).toThrow();
    expect(() => dArcStrip(8, 0)).toThrow();
    expect(() => spotDisc(0, 0, 0)).toThrow();
    expect(() => spotDisc(0, 0, 0.01, 2)).toThrow();
  });

  it('mergeGeometry 在 UV 数不匹配时抛错（防止悄悄漏 UV）', () => {
    const bad = { positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], uvs: [0, 0], indices: [0, 1, 2] };
    expect(() => mergeGeometry([bad])).toThrow();
  });
});
