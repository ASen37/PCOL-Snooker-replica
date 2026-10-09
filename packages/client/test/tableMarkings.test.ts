/**
 * 台面标记（`view/tableMarkings.ts`）的**纯逻辑**单元测试。
 *
 * ⚠️ 与 `test/ballShadows.test.ts` 同一口径：只测**不碰 GPU**的部分
 * （几何常数 + 顶点生成）。真的建网格/材质要 WebGL，由
 * `tools/_markings_probe.py` 在浏览器里验证。
 *
 * 这里的断言值全部是**具体数字**，来源写在各条注释里：
 * - 原版 config：`{tigerClubSno:{dArea:{cx:-1.04,cz:0,sx:-1.33,sz:0}}}`（`1.chunk.js` @201708）
 * - 原版贴图 `carpet-overlay` 反算（本次实测，见 `view/tableMarkings.ts` 文件头）
 * - `BALL_SET`（`sim-core`，黄/绿/咖啡球都摆在开球线上）
 */
import { describe, expect, it } from 'vitest';
import { BALL_SET, CUSHION_BOUNDS, D_AREA_RADIUS, parseBallSet, PLAY_AREA } from '@pcol/sim-core';
import {
  BAULK_LINE_HALF_LENGTH,
  BAULK_LINE_X,
  baulkLineQuad,
  buildMarkingGeometry,
  D_AREA_CENTRE,
  D_ARC_SEGMENTS,
  D_RADIUS,
  dArcStrip,
  MARKING_ALPHA,
  MARKING_COLOR,
  MARKING_LINE_WIDTH,
  MARKING_SPOT_RADIUS,
  MARKING_Y_OFFSET,
  markingSpots,
  mergeGeometry,
  SPOT_SEGMENTS,
  spotDisc,
} from '../src/view/tableMarkings.js';

/** 从平铺的 positions 里取第 i 个顶点 */
function v(positions: readonly number[], i: number): [number, number, number] {
  return [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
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
    // 交叉验证：确实是「直库」顶点里 |z| 的最大值
    const straight = [];
    for (let i = 1; i < CUSHION_BOUNDS.length; i += 2) {
      const z = Math.abs(CUSHION_BOUNDS[i]);
      if (z < 0.92) straight.push(z);
    }
    expect(Math.max(...straight)).toBeCloseTo(BAULK_LINE_HALF_LENGTH, 12);
    // 而袋口外角确实更大（证明上面的筛选不是白筛的）
    expect(Math.max(...CUSHION_BOUNDS.filter((_, i) => i % 2 === 1).map(Math.abs))).toBeGreaterThan(
      0.99,
    );
  });

  it('外观参数：线宽 12 mm、球位点半径 5.35 mm、抬高 0.8 mm、灰 0.592 / α 0.219', () => {
    expect(MARKING_LINE_WIDTH).toBe(0.012);
    expect(MARKING_SPOT_RADIUS).toBeCloseTo(0.00535, 12);
    expect(MARKING_Y_OFFSET).toBe(0.0008);
    expect(MARKING_COLOR).toEqual([0.592, 0.592, 0.592]);
    expect(MARKING_ALPHA).toBeCloseTo(0.219, 12);
    // 标记在台面之上一点点，且远低于球心（台面 + 半径 ≈ 0.906）
    const y = PLAY_AREA.position.y + MARKING_Y_OFFSET;
    expect(y).toBeGreaterThan(PLAY_AREA.position.y);
    expect(y).toBeLessThan(PLAY_AREA.position.y + 0.02625);
  });
});

describe('开球线四边形', () => {
  const quad = baulkLineQuad();

  it('4 个顶点 / 2 个三角形', () => {
    expect(quad.positions.length).toBe(4 * 3);
    expect(quad.indices).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('x 落在 −1.04 ± 6 mm（线宽 12 mm 居中）', () => {
    const xs = [0, 1, 2, 3].map((i) => v(quad.positions, i)[0]);
    expect(Math.min(...xs)).toBeCloseTo(BAULK_LINE_X - 0.006, 12);
    expect(Math.max(...xs)).toBeCloseTo(BAULK_LINE_X + 0.006, 12);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(MARKING_LINE_WIDTH, 12);
  });

  it('z 从 −0.897 到 +0.897（顶到两侧库边内沿）', () => {
    const zs = [0, 1, 2, 3].map((i) => v(quad.positions, i)[2]);
    expect(Math.min(...zs)).toBeCloseTo(-0.897, 12);
    expect(Math.max(...zs)).toBeCloseTo(0.897, 12);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2 * BAULK_LINE_HALF_LENGTH, 12);
  });

  it('y 全为 0（抬高由网格的 position 承担，顶点不带 y）', () => {
    for (let i = 0; i < 4; i++) expect(v(quad.positions, i)[1]).toBe(0);
  });
});

describe('D 形弧', () => {
  const arc = dArcStrip();

  it(`默认 ${D_ARC_SEGMENTS} 段 → ${2 * (D_ARC_SEGMENTS + 1)} 个顶点 / ${2 * D_ARC_SEGMENTS} 个三角形`, () => {
    expect(arc.positions.length).toBe(2 * (D_ARC_SEGMENTS + 1) * 3);
    expect(arc.indices.length).toBe(2 * D_ARC_SEGMENTS * 3);
  });

  it('弧顶在 (cx − R, cz) = (−1.33, 0)（朝 −x，与原版 sx = −1.33 一致）', () => {
    // 参数化 θ = 0 落在第 segments/2 段
    const mid = D_ARC_SEGMENTS / 2;
    const inner = v(arc.positions, 2 * mid);
    const outer = v(arc.positions, 2 * mid + 1);
    expect(inner[0]).toBeCloseTo(-1.33 + 0.006, 12);
    expect(outer[0]).toBeCloseTo(-1.33 - 0.006, 12);
    expect(inner[2]).toBeCloseTo(0, 12);
    expect(outer[2]).toBeCloseTo(0, 12);
  });

  it('两端点（内外圈的**中线**）在 (cx, cz ± R) = (−1.04, ∓0.29)（黄/绿球球位）', () => {
    // 端点那一对顶点是「内圈 / 外圈」，中线才是圆环的中心线
    const firstIn = v(arc.positions, 0);
    const firstOut = v(arc.positions, 1);
    expect((firstIn[0] + firstOut[0]) / 2).toBeCloseTo(BAULK_LINE_X, 12);
    expect((firstIn[2] + firstOut[2]) / 2).toBeCloseTo(-D_RADIUS, 12);

    const lastIn = v(arc.positions, 2 * D_ARC_SEGMENTS);
    const lastOut = v(arc.positions, 2 * D_ARC_SEGMENTS + 1);
    expect((lastIn[0] + lastOut[0]) / 2).toBeCloseTo(BAULK_LINE_X, 12);
    expect((lastIn[2] + lastOut[2]) / 2).toBeCloseTo(D_RADIUS, 12);

    // 内外圈分别落在 R ∓ w/2 上
    expect(firstIn[2]).toBeCloseTo(-(D_RADIUS - MARKING_LINE_WIDTH / 2), 12);
    expect(firstOut[2]).toBeCloseTo(-(D_RADIUS + MARKING_LINE_WIDTH / 2), 12);
  });

  it('每个顶点到圆心的距离都在 [R − w/2, R + w/2] = [0.284, 0.296]', () => {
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
    // 具体数字钉一下（黄/绿/咖啡在开球线上，蓝/粉/黑在中轴线上）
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
});

describe('合并几何', () => {
  it('索引整体平移，顶点总数守恒', () => {
    const a = spotDisc(0, 0, 0.001, 4);
    const b = spotDisc(1, 0, 0.001, 4);
    const m = mergeGeometry([a, b]);
    expect(m.positions.length).toBe(a.positions.length + b.positions.length);
    expect(m.indices.length).toBe(a.indices.length + b.indices.length);
    // 第二块的索引应全部被 +5 平移
    expect(m.indices.slice(a.indices.length)).toEqual(b.indices.map((i) => i + 5));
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
    expect(() => baulkLineQuad(0)).toThrow();
    expect(() => baulkLineQuad(-1)).toThrow();
    expect(() => dArcStrip(1)).toThrow();
    expect(() => dArcStrip(8, 0)).toThrow();
    expect(() => spotDisc(0, 0, 0)).toThrow();
    expect(() => spotDisc(0, 0, 0.01, 2)).toThrow();
  });
});
