import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CELL_COUNT,
  CELL_X_COUNT,
  CELL_Z_COUNT,
  DYNAMIC_RATIOS_LENGTH,
  LPX_COUNT,
  LPY_COUNT,
  LPZ_COUNT,
  PROBE_COUNT,
  TCS_GRID,
  UPPER_LAYER_SENTINEL,
  WEIGHT_EPSILON,
  Y_LAYER_STRIDE,
  aoRangeXZSq,
  assertValidGridConfig,
  cellCornerProbeIndices,
  cellCount,
  cellNeighbors,
  cellOrigin,
  cellSize,
  computeAabbArray,
  computeDyao,
  computeDynamicRatios,
  computeDynamicRatiosInto,
  locateCell,
  probeCount,
  probeIndex,
  probeIndexIn,
  probePosition,
  type LightProbeGridConfig,
} from '../src/engine/lightProbes.js';

/**
 * 光照探针插值（纯数学）的测试。
 *
 * 规格来源 `docs/13-光照探针逆向.md`。这里要钉死的不是「函数能跑」，而是**结构**：
 * 30 个探针 / 8 个 cell 的角顺序与邻接、三线性权重的凸性、`w[2] = -1` 的哨兵语义、
 * DYAO 的常数与单调性、越界 clamp。
 *
 * 这些量一旦错位（比如把 0→4 当成 y 方向、把 size 用成全网格跨度），渲染结果不会报错，
 * 只会「球在不同位置亮度不对 / 库边附近不变暗」——那种错极难定位，所以必须在这里用数值锁死。
 *
 * ⚠️ 文档 §2.4／§4.1 把 cell 的 size 写成 `(2.64, 0.74375, 1.4)`，与 TCS 配置**对不上**
 * （详见 `cellSize` 的注释与下面那条专门的测试）。本测试以文档给出的**公式**为准。
 */

// ----------------------------------------------------------------- 测试辅助

/** 8 项权重之和（含哨兵位；哨兵分支下它不等于 1，见 `expectConvex`） */
function sum8(w: number[]): number {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += w[i];
  return sum;
}

/** 下 4 项（角 0/1/4/5，即 y0 那一层）之和 —— 哨兵分支下它必须恒为 1 */
function sumLower(w: number[]): number {
  return w[0] + w[1] + w[4] + w[5];
}

/**
 * 「三线性权重必须是凸组合」，外加哨兵语义的断言。
 *
 * 🔴 `w[8]`（DYAO）**不参与**：它是 AO 强度系数（`aoCenter + aoOffset` 让它能到 1.1，docs/13 §4.3），
 * 与「和为 1 的权重」不是同一种量。
 */
function expectConvex(w: number[]): void {
  expect(w).toHaveLength(DYNAMIC_RATIOS_LENGTH);
  for (const value of w) expect(Number.isFinite(value)).toBe(true);

  const sentinel = w[2] === UPPER_LAYER_SENTINEL;
  if (sentinel) {
    // 哨兵分支（ty <= 1e-5）：上层 4 个采样器整组停用，凸性落在下 4 项上
    expect(w[3]).toBe(0);
    expect(w[6]).toBe(0);
    expect(w[7]).toBe(0);
    expect(sumLower(w)).toBeCloseTo(1, 12);
  } else {
    expect(sum8(w)).toBeCloseTo(1, 12);
  }

  for (let i = 0; i < 8; i++) {
    if (i === 2 && sentinel) continue;
    expect(w[i]).toBeGreaterThanOrEqual(0);
  }
}

/** cell 下标 → (x cell, z cell)，对应 docs/13 §2.4 的 `v = k % A`、`m = floor(k/A)` */
function cellXZ(k: number): { v: number; m: number } {
  const v = k % CELL_X_COUNT;
  return { v, m: (k - v) / CELL_X_COUNT };
}

/** 采样点集合：8 个 cell 的角/边/中心 + 网格外远近不同的点 + 各种 py */
function samplePoints(): { px: number; py: number; pz: number }[] {
  const points: { px: number; py: number; pz: number }[] = [];
  for (let k = 0; k < CELL_COUNT; k++) {
    const [ox, oy, oz] = cellOrigin(TCS_GRID, k);
    const [sx, sy, sz] = cellSize(TCS_GRID, k);
    for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      points.push({ px: ox + sx * t, py: oy + sy * t, pz: oz + sz * t });
      points.push({ px: ox + sx * t, py: oy + sy * (1 - t), pz: oz + sz * (1 - t) });
      points.push({ px: ox + sx * t, py: oy - 0.4, pz: oz + sz * t });
      points.push({ px: ox + sx * t, py: oy + sy + 0.4, pz: oz + sz * t });
      points.push({ px: ox + sx * (t - 0.5), py: oy + sy * 0.5, pz: oz + sz * (t - 0.5) });
    }
  }
  for (const offset of [-1000, -7.5, -3.21, -0.001, 0, 0.001, 3.21, 7.5, 1000]) {
    points.push({ px: offset, py: 0.90625, pz: offset });
    points.push({ px: -offset, py: 1.65, pz: offset / 2 });
  }
  return points;
}

// ----------------------------------------------------------------- 一、网格结构

describe('探针网格结构（docs/13 §1／§2.3）', () => {
  it('网格是 5 × 3 × 2 = 30 个探针、8 个 cell', () => {
    expect(LPX_COUNT).toBe(5);
    expect(LPZ_COUNT).toBe(3);
    expect(LPY_COUNT).toBe(2);
    expect(PROBE_COUNT).toBe(30);
    expect(Y_LAYER_STRIDE).toBe(15);
    expect(CELL_X_COUNT).toBe(4);
    expect(CELL_Z_COUNT).toBe(2);
    expect(CELL_COUNT).toBe(8);
    expect(DYNAMIC_RATIOS_LENGTH).toBe(9);
    expect(WEIGHT_EPSILON).toBe(1e-5);
    expect(UPPER_LAYER_SENTINEL).toBe(-1);

    expect(probeCount(TCS_GRID)).toBe(PROBE_COUNT);
    expect(cellCount(TCS_GRID)).toBe(CELL_COUNT);
    expect(TCS_GRID.lpx).toHaveLength(LPX_COUNT);
    expect(TCS_GRID.lpz).toHaveLength(LPZ_COUNT);
    expect(TCS_GRID.lpy).toHaveLength(LPY_COUNT);
  });

  it('TCS_GRID 逐字段等于 docs/13 §1 的对象字面量', () => {
    expect(TCS_GRID.id).toBe('tcs');
    expect(TCS_GRID.lpx).toEqual([-1.6, -1.04, 0, 1.04, 1.6]);
    expect(TCS_GRID.lpz).toEqual([-0.7, 0, 0.7]);
    expect(TCS_GRID.lpy).toEqual([0.90625, 1.65]);
    expect(TCS_GRID.aabbPosition).toEqual([0, 0.90625, 0]);
    expect(TCS_GRID.aabbSizeMin).toEqual([-2.2, 0, -1.3]);
    expect(TCS_GRID.aabbSizeMax).toEqual([2.2, 1.74, 1.3]);
    expect(TCS_GRID.aabbAO).toEqual([0.4, 1.1, 0.1]);
  });

  it('探针下标 = yLayer*15 + zIdx*5 + xIdx，且 0..29 一一对应（docs/13 §2.3）', () => {
    const seen = new Set<number>();
    for (let yLayer = 0; yLayer < LPY_COUNT; yLayer++) {
      for (let zIdx = 0; zIdx < LPZ_COUNT; zIdx++) {
        for (let xIdx = 0; xIdx < LPX_COUNT; xIdx++) {
          const idx = probeIndex(xIdx, yLayer, zIdx);
          expect(idx).toBe(yLayer * Y_LAYER_STRIDE + zIdx * LPX_COUNT + xIdx);
          expect(idx).toBe(probeIndexIn(TCS_GRID, xIdx, yLayer, zIdx));
          seen.add(idx);
        }
      }
    }
    expect(seen.size).toBe(PROBE_COUNT);
    expect([...seen].sort((p, q) => p - q)).toEqual(
      Array.from({ length: PROBE_COUNT }, (_, i) => i),
    );
  });

  it('probePosition 是 probeIndex 的逆（回读坐标逐项一致）', () => {
    for (let yLayer = 0; yLayer < LPY_COUNT; yLayer++) {
      for (let zIdx = 0; zIdx < LPZ_COUNT; zIdx++) {
        for (let xIdx = 0; xIdx < LPX_COUNT; xIdx++) {
          const idx = probeIndex(xIdx, yLayer, zIdx);
          expect(probePosition(TCS_GRID, idx)).toEqual([
            TCS_GRID.lpx[xIdx],
            TCS_GRID.lpy[yLayer],
            TCS_GRID.lpz[zIdx],
          ]);
        }
      }
    }
  });

  it('probePosition 越界抛错（原版压缩代码里是静默 undefined，这里不复制）', () => {
    expect(() => probePosition(TCS_GRID, -1)).toThrow(RangeError);
    expect(() => probePosition(TCS_GRID, PROBE_COUNT)).toThrow(RangeError);
    expect(() => probePosition(TCS_GRID, 1.5)).toThrow(RangeError);
  });

  it('y 层数组不是 2 个就抛 "Invalid config: Length of py not 2"（docs/13 §2.3）', () => {
    const bad: LightProbeGridConfig = { ...TCS_GRID, lpy: [0.90625] };
    expect(() => assertValidGridConfig(bad)).toThrow('Invalid config: Length of py not 2');
    expect(() => assertValidGridConfig(TCS_GRID)).not.toThrow();
    expect(() => computeDynamicRatios(bad, 0, 0.9, 0)).toThrow(
      'Invalid config: Length of py not 2',
    );
    expect(() => computeDynamicRatiosInto(new Array<number>(9).fill(0), bad, 0, 0.9, 0)).toThrow(
      'Invalid config: Length of py not 2',
    );
  });
});

// ----------------------------------------------------------------- 二、8 个 cell

describe('8 个 cell 的角顺序与邻接（docs/13 §2.4）', () => {
  it('角下标与文档公式逐字一致（S=x+1、C=S+A、I=C+1）', () => {
    const a = LPX_COUNT - 1;
    const w = LPX_COUNT * LPZ_COUNT;
    for (let k = 0; k < CELL_COUNT; k++) {
      const x = k + Math.floor(k / a);
      expect(cellCornerProbeIndices(TCS_GRID, k)).toEqual([
        x,
        x + 1,
        x + 1 + w,
        x + w,
        x + a + 1,
        x + a + 2,
        x + a + 2 + w,
        x + a + 1 + w,
      ]);
    }
  });

  it('k=0 / 3 / 4 / 7 的角探针下标（把上下层与两个 z 行都覆盖到）', () => {
    expect(cellCornerProbeIndices(TCS_GRID, 0)).toEqual([0, 1, 16, 15, 5, 6, 21, 20]);
    expect(cellCornerProbeIndices(TCS_GRID, 3)).toEqual([3, 4, 19, 18, 8, 9, 24, 23]);
    expect(cellCornerProbeIndices(TCS_GRID, 4)).toEqual([5, 6, 21, 20, 10, 11, 26, 25]);
    expect(cellCornerProbeIndices(TCS_GRID, 7)).toEqual([8, 9, 24, 23, 13, 14, 29, 28]);
  });

  it('🔴 角顺序：0→1 是 x+1、0→3 是 y+1、0→4 是 z+1（不是「底面绕一圈」）', () => {
    // [x 取上界?, y 取上界?, z 取上界?]
    const pattern: readonly [0 | 1, 0 | 1, 0 | 1][] = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ];
    for (let k = 0; k < CELL_COUNT; k++) {
      const { v, m } = cellXZ(k);
      const corners = cellCornerProbeIndices(TCS_GRID, k);
      for (let c = 0; c < 8; c++) {
        const [useX, useY, useZ] = pattern[c];
        expect(probePosition(TCS_GRID, corners[c])).toEqual([
          useX ? TCS_GRID.lpx[v + 1] : TCS_GRID.lpx[v],
          useY ? TCS_GRID.lpy[1] : TCS_GRID.lpy[0],
          useZ ? TCS_GRID.lpz[m + 1] : TCS_GRID.lpz[m],
        ]);
      }
    }
  });

  it('8 个 cell 恰好覆盖 4 × 2 的 (x cell, z cell) 组合，不重不漏', () => {
    const seen = new Set<string>();
    for (let k = 0; k < CELL_COUNT; k++) {
      const { v, m } = cellXZ(k);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(CELL_X_COUNT);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThan(CELL_Z_COUNT);
      seen.add(`${v},${m}`);
    }
    expect(seen.size).toBe(CELL_X_COUNT * CELL_Z_COUNT);
  });

  it('cellOrigin = (lpx[v], lpy[0], lpz[m])（= probes[0]，docs/13 §4.1）', () => {
    for (let k = 0; k < CELL_COUNT; k++) {
      const { v, m } = cellXZ(k);
      expect(cellOrigin(TCS_GRID, k)).toEqual([TCS_GRID.lpx[v], TCS_GRID.lpy[0], TCS_GRID.lpz[m]]);
      // 角 0 的探针位置必须与 cellOrigin 完全一致（同一份数据的两种读法）
      expect(probePosition(TCS_GRID, cellCornerProbeIndices(TCS_GRID, k)[0])).toEqual(
        cellOrigin(TCS_GRID, k),
      );
    }
  });

  it('cellSize：x 随 v 变化（0.56/1.04/1.04/0.56）、y 恒 0.74375、z 恒 0.7', () => {
    const expectedX = [0.56, 1.04, 1.04, 0.56];
    for (let k = 0; k < CELL_COUNT; k++) {
      const { v } = cellXZ(k);
      const [sx, sy, sz] = cellSize(TCS_GRID, k);
      expect(sx).toBeCloseTo(expectedX[v], 12);
      expect(sy).toBeCloseTo(0.74375, 12);
      expect(sz).toBeCloseTo(0.7, 12);
    }
  });

  it('cell 尺寸把整个网格铺满（x 合计 3.2、z 合计 1.4、y 合计 0.74375）', () => {
    let sumX = 0;
    let sumZ = 0;
    for (let k = 0; k < CELL_COUNT; k++) {
      const { v, m } = cellXZ(k);
      const [sx, , sz] = cellSize(TCS_GRID, k);
      if (m === 0) sumX += sx; // x 方向：取 z cell 0 这一行的 4 个 cell
      if (v === 0) sumZ += sz; // z 方向：取 x cell 0 这一列的 2 个 cell
    }
    expect(sumX).toBeCloseTo(TCS_GRID.lpx[LPX_COUNT - 1] - TCS_GRID.lpx[0], 12);
    expect(sumX).toBeCloseTo(3.2, 12);
    expect(sumZ).toBeCloseTo(TCS_GRID.lpz[LPZ_COUNT - 1] - TCS_GRID.lpz[0], 12);
    expect(sumZ).toBeCloseTo(1.4, 12);
    // y 方向只有一层 cell，所以 cell 高就是全网格高
    expect(cellSize(TCS_GRID, 0)[1]).toBeCloseTo(TCS_GRID.lpy[1] - TCS_GRID.lpy[0], 12);
    expect(cellSize(TCS_GRID, 0)[1]).toBeCloseTo(0.74375, 12);
  });

  it('⚠️ 文档 §2.4 的 size = (2.64, 0.74375, 1.4) 只有 y 分量与配置吻合', () => {
    // y 方向只有一层 cell，所以「cell 高」== 「全网格高」= 0.74375 ✓
    expect(cellSize(TCS_GRID, 0)[1]).toBeCloseTo(0.74375, 12);
    // 文档的 1.4 恰好等于 lpz 的**全跨度**，而不是 cell 的 z 尺寸（0.7）
    expect(TCS_GRID.lpz[2] - TCS_GRID.lpz[0]).toBeCloseTo(1.4, 12);
    expect(cellSize(TCS_GRID, 0)[2]).toBeCloseTo(0.7, 12);
    // 文档的 2.64 既不等于全跨度 3.2，也不等于任何 cell 的 x 尺寸
    expect(TCS_GRID.lpx[4] - TCS_GRID.lpx[0]).toBeCloseTo(3.2, 12);
    expect(cellSize(TCS_GRID, 0)[0]).toBeCloseTo(0.56, 12);
    expect(cellSize(TCS_GRID, 2)[0]).toBeCloseTo(1.04, 12);
  });

  it('邻接与文档字面公式一致（right=k-A、front=k+1、left=k+A、back=k-1，边界 null）', () => {
    const a = CELL_X_COUNT;
    const r = CELL_COUNT;
    for (let k = 0; k < CELL_COUNT; k++) {
      expect(cellNeighbors(TCS_GRID, k)).toEqual({
        right: k - a >= 0 ? k - a : null,
        front: k % a < a - 1 ? k + 1 : null,
        left: k + a < r ? k + a : null,
        back: k % a > 0 ? k - 1 : null,
      });
    }
    expect(cellNeighbors(TCS_GRID, 0)).toEqual({ right: null, front: 1, left: 4, back: null });
    expect(cellNeighbors(TCS_GRID, 3)).toEqual({ right: null, front: null, left: 7, back: 2 });
    expect(cellNeighbors(TCS_GRID, 4)).toEqual({ right: 0, front: 5, left: null, back: null });
  });

  it('⚠️ 邻接命名与坐标轴相反：front/back 走 x，left/right 走 z', () => {
    for (let k = 0; k < CELL_COUNT; k++) {
      const here = cellXZ(k);
      const { front, back, left, right } = cellNeighbors(TCS_GRID, k);
      if (front !== null) {
        expect(cellXZ(front)).toEqual({ v: here.v + 1, m: here.m }); // front = x cell + 1
      }
      if (back !== null) {
        expect(cellXZ(back)).toEqual({ v: here.v - 1, m: here.m }); // back = x cell - 1
      }
      if (left !== null) {
        expect(cellXZ(left)).toEqual({ v: here.v, m: here.m + 1 }); // left = z cell + 1
      }
      if (right !== null) {
        expect(cellXZ(right)).toEqual({ v: here.v, m: here.m - 1 }); // right = z cell - 1
      }
    }
  });

  it('locateCell：每个 cell 的中心点都能被定位到（含从别的起点出发）', () => {
    for (let k = 0; k < CELL_COUNT; k++) {
      const [ox, , oz] = cellOrigin(TCS_GRID, k);
      const [sx, , sz] = cellSize(TCS_GRID, k);
      const cx = ox + sx * 0.5;
      const cz = oz + sz * 0.5;
      for (const start of [0, 3, 5, 7]) {
        expect(locateCell(TCS_GRID, cx, cz, start)).toBe(k);
      }
    }
  });
});

// ----------------------------------------------------------------- 三、三线性权重

describe('三线性权重（docs/13 §4.1／§4.2）', () => {
  it('在 cell 的 8 个角上取样：该角为 1、其余为 0', () => {
    // 用 cell 0（网格最左下角，走路只能停在它自己）直接验证「角 c ↔ w[c]」
    for (let c = 0; c < 8; c++) {
      const corners = cellCornerProbeIndices(TCS_GRID, 0);
      const [px, py, pz] = probePosition(TCS_GRID, corners[c]);
      const w = computeDynamicRatios(TCS_GRID, px, py, pz);
      expect(locateCell(TCS_GRID, px, pz)).toBe(0);
      expect(w[c]).toBe(1);
      // 下层 4 个角（0/1/4/5）ty = 0 → w[2] 是哨兵；上层角的 w[2] 是正常写出的 0
      const lowerCorner = c === 0 || c === 1 || c === 4 || c === 5;
      for (let i = 0; i < 8; i++) {
        if (i === c) continue;
        if (i === 2 && lowerCorner) expect(w[i]).toBe(UPPER_LAYER_SENTINEL);
        else expect(w[i]).toBe(0);
      }
      expectConvex(w);
    }
  });

  it('全部 8 个 cell × 8 个角：权重 1 落在「同一个世界位置」的那个探针上', () => {
    for (let k = 0; k < CELL_COUNT; k++) {
      const corners = cellCornerProbeIndices(TCS_GRID, k);
      for (let c = 0; c < 8; c++) {
        const probe = corners[c];
        const [px, py, pz] = probePosition(TCS_GRID, probe);
        const w = computeDynamicRatios(TCS_GRID, px, py, pz);
        // 角点落在 cell 边界上，定位器可能选到相邻 cell；但「权重为 1 的那个探针」
        // 必须是同一个（网格共享角 = 同一个探针），这正是角顺序自洽的判据。
        const located = locateCell(TCS_GRID, px, pz);
        const locatedCorners = cellCornerProbeIndices(TCS_GRID, located);
        const sameProbeCorner = locatedCorners.findIndex((idx) => idx === probe);
        expect(sameProbeCorner).toBeGreaterThanOrEqual(0);
        expect(w[sameProbeCorner]).toBe(1);
        expectConvex(w);
      }
    }
  });

  it('cell 中心 → 8 个权重各 0.125（ty 在范围内）', () => {
    for (let k = 0; k < CELL_COUNT; k++) {
      const [ox, oy, oz] = cellOrigin(TCS_GRID, k);
      const [sx, sy, sz] = cellSize(TCS_GRID, k);
      const w = computeDynamicRatios(TCS_GRID, ox + sx / 2, oy + sy / 2, oz + sz / 2);
      expect(w[2]).toBeGreaterThanOrEqual(0); // 中心点 ty = 0.5，不是哨兵分支
      for (let i = 0; i < 8; i++) expect(w[i]).toBeCloseTo(0.125, 12);
      expectConvex(w);
    }
  });

  it('🔴 ty <= 1e-5 时 w[2] === -1（哨兵），ty 稍大就恢复成正常 4 项', () => {
    const [ox, oy, oz] = cellOrigin(TCS_GRID, 0);
    const [sx, sy, sz] = cellSize(TCS_GRID, 0);
    const cx = ox + sx / 2;
    const cz = oz + sz / 2;

    // ty 恰好 0（正好贴在 lpy[0] 平面上）
    const atLower = computeDynamicRatios(TCS_GRID, cx, oy, cz);
    expect(atLower[2]).toBe(UPPER_LAYER_SENTINEL);
    expect(atLower[0]).toBeCloseTo(0.25, 12);
    expect(atLower[1]).toBeCloseTo(0.25, 12);
    expect(atLower[4]).toBeCloseTo(0.25, 12);
    expect(atLower[5]).toBeCloseTo(0.25, 12);
    expectConvex(atLower);

    // ty = 1e-6（在容差以内）→ 仍是哨兵
    expect(computeDynamicRatios(TCS_GRID, cx, oy + sy * 1e-6, cz)[2]).toBe(UPPER_LAYER_SENTINEL);

    // ty = 1e-4（容差以外）→ 正常写入上 4 项
    const above = computeDynamicRatios(TCS_GRID, cx, oy + sy * 1e-4, cz);
    expect(above[2]).toBeGreaterThanOrEqual(0);
    expect(sum8(above)).toBeCloseTo(1, 12);
    expectConvex(above);

    // ty = 1（上层平面）→ 上 4 项各 0.25
    const atUpper = computeDynamicRatios(TCS_GRID, cx, TCS_GRID.lpy[1], cz);
    for (const i of [2, 3, 6, 7]) expect(atUpper[i]).toBeCloseTo(0.25, 12);
    for (const i of [0, 1, 4, 5]) expect(atUpper[i]).toBe(0);
    expectConvex(atUpper);
  });

  it('权重恒为凸组合（8 个 cell 的角/边/中心 + 网格内外远近共 298 个采样点）', () => {
    const points = samplePoints();
    expect(points.length).toBeGreaterThan(250);
    for (const { px, py, pz } of points) {
      expectConvex(computeDynamicRatios(TCS_GRID, px, py, pz));
    }
  });

  it('clamp：坐标略微超出 cell → t 被夹到 0/1，不产生负权重', () => {
    const originZ = TCS_GRID.lpz[0];
    // ① 略微越过网格左边界（越过量 < 容差）：t 归一化后是极小负数，必须被夹成 0
    const justLeft = computeDynamicRatios(
      TCS_GRID,
      TCS_GRID.lpx[0] - 1e-7,
      TCS_GRID.lpy[0],
      originZ,
    );
    expect(justLeft[0]).toBe(1);
    expect(justLeft[1]).toBe(0);
    expectConvex(justLeft);

    // ② 越过右边界：t > 1 → 夹成 1，权重全落在 x1 那一侧
    const justRight = computeDynamicRatios(
      TCS_GRID,
      TCS_GRID.lpx[4] + 1e-7,
      TCS_GRID.lpy[0],
      originZ,
    );
    expect(justRight[1]).toBe(1);
    expect(justRight[0]).toBe(0);
    expectConvex(justRight);

    // ③ 明显在网格外：仍然不抛异常、无负权重、凸性成立
    for (const px of [-99, -3.21, 3.21, 99]) {
      const w = computeDynamicRatios(TCS_GRID, px, TCS_GRID.lpy[0], -99);
      expectConvex(w);
      expect(w[2]).toBe(UPPER_LAYER_SENTINEL);
    }
  });

  it('网格外/极端坐标：不抛异常、结果全是有限数', () => {
    for (const bad of [-1e9, -1e3, 1e3, 1e9, Number.MAX_VALUE]) {
      const w = computeDynamicRatios(TCS_GRID, bad, bad, bad);
      expectConvex(w);
    }
    // 非有限输入（推断的兜底）：不能把 NaN 写进 uniform
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const w = computeDynamicRatios(TCS_GRID, nonFinite, nonFinite, nonFinite);
      expectConvex(w);
    }
  });

  it('上层以下的 py（ty < 0）：与 ty = 0 等价（y 方向只钳制、不换层，docs/13 §9）', () => {
    const [ox, oy, oz] = cellOrigin(TCS_GRID, 0);
    const [sx, , sz] = cellSize(TCS_GRID, 0);
    const atPlane = computeDynamicRatios(TCS_GRID, ox + sx / 2, oy, oz + sz / 2);
    const below = computeDynamicRatios(TCS_GRID, ox + sx / 2, oy - 5, oz + sz / 2);
    expect(below).toEqual(atPlane);
  });
});

// ----------------------------------------------------------------- 四、DYAO

describe('DYAO 第 9 分量（docs/13 §4.3）', () => {
  it('aoRangeXZSq = 2.2² + 1.3² = 6.53（docs/13 §2.5）', () => {
    expect(aoRangeXZSq(TCS_GRID)).toBeCloseTo(6.53, 12);
  });

  it('computeAabbArray = [pos, min-pos, max-pos]（docs/13 §2.5 逐字给出的 9 个数）', () => {
    const array = computeAabbArray(TCS_GRID);
    const expected = [0, 0.90625, 0, -2.2, -0.90625, -1.3, 2.2, 0.83375, 1.3];
    expect(array).toHaveLength(9);
    for (let i = 0; i < 9; i++) expect(array[i]).toBeCloseTo(expected[i], 12);
  });

  it('py = 0.90625（AABB 原点高度）时取最大值：0.4 + 0.7·min(1, d²/6.53)', () => {
    expect(computeDyao(TCS_GRID, 0, 0.90625, 0)).toBeCloseTo(0.4, 12);
    expect(computeDyao(TCS_GRID, 2.2, 0.90625, 0)).toBeCloseTo(0.9188361, 6);
    // 水平项在 d² >= 6.53 处饱和到 0.4 + 0.7 = 1.1（🔴 可以大于 1，所以它不是「权重」）
    expect(computeDyao(TCS_GRID, 3, 0.90625, 0)).toBeCloseTo(1.1, 12);
    expect(computeDyao(TCS_GRID, 9, 0.90625, 9)).toBeCloseTo(1.1, 12);
    // py 低于原点高度时没有补偿（Math.max(0, ·)）：系数仍是 1
    expect(computeDyao(TCS_GRID, 0, 0, 0)).toBeCloseTo(0.4, 12);
    expect(computeDyao(TCS_GRID, 0, -3, 0)).toBeCloseTo(0.4, 12);
  });

  it('水平项随 px²+pz² 单调增、在 6.53 处饱和', () => {
    let previous = -1;
    for (const r of [0, 0.5, 1, 1.5, 2, 2.5, Math.sqrt(6.53), 3, 10]) {
      const value = computeDyao(TCS_GRID, r, 0.90625, 0);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
    expect(computeDyao(TCS_GRID, Math.sqrt(6.53), 0.90625, 0)).toBeCloseTo(1.1, 6);
    // 轴对称：只看 px² + pz²
    expect(computeDyao(TCS_GRID, 1, 0.90625, 0)).toBeCloseTo(
      computeDyao(TCS_GRID, 0, 0.90625, 1),
      12,
    );
  });

  it('随 py 线性衰减到 0：0.90625 → 1.0 倍，+0.05 → 0.5 倍，+0.1 及以上 → 0', () => {
    const base = computeDyao(TCS_GRID, 0, 0.90625, 0); // 0.4
    expect(base).toBeCloseTo(0.4, 12);
    expect(computeDyao(TCS_GRID, 0, 0.90625 + 0.05, 0)).toBeCloseTo(base * 0.5, 12);
    expect(computeDyao(TCS_GRID, 0, 0.90625 + 0.09, 0)).toBeCloseTo(base * 0.1, 12);
    // 边界：relY 到达 aoRangeY(0.1) 时直接跳成 0（不是缓降）
    expect(computeDyao(TCS_GRID, 0, 0.90625 + 0.1, 0)).toBe(0);
    expect(computeDyao(TCS_GRID, 0, TCS_GRID.lpy[1], 0)).toBe(0);
    expect(computeDyao(TCS_GRID, 0, 100, 0)).toBe(0);

    let previous = Number.POSITIVE_INFINITY;
    for (let relY = 0; relY < 0.1; relY += 0.005) {
      const value = computeDyao(TCS_GRID, 0, 0.90625 + relY, 0);
      expect(value).toBeLessThan(previous);
      previous = value;
    }
  });

  it('没有 aabbAO（= 原版 useDyao=false）→ w[8] = 1，完全不压暗', () => {
    const noDyao: LightProbeGridConfig = { ...TCS_GRID, aabbAO: undefined };
    expect(computeDyao(noDyao, 0, 0.90625, 0)).toBe(1);
    expect(computeDyao(noDyao, 5, 0.90625, 5)).toBe(1);
    expect(computeDynamicRatios(noDyao, 0, 0.90625, 0)[8]).toBe(1);
    // 关了 DYAO 之后，三线性权重不受影响
    expect(computeDynamicRatios(noDyao, 0, 0.90625, 0).slice(0, 8)).toEqual(
      computeDynamicRatios(TCS_GRID, 0, 0.90625, 0).slice(0, 8),
    );
  });

  it('🔴 w[8] 不参与「权重和为 1」：它随位置变化，而 w[0..7] 始终是凸组合', () => {
    const center = computeDynamicRatios(TCS_GRID, 0, 0.90625, 0);
    const corner = computeDynamicRatios(TCS_GRID, 3.5, 0.90625, 1.2);
    expect(center[8]).toBeCloseTo(0.4, 12);
    expect(corner[8]).toBeCloseTo(1.1, 12);
    expectConvex(center);
    expectConvex(corner);
  });
});

// ----------------------------------------------------------------- 五、免分配版本

describe('computeDynamicRatiosInto（每帧路径）', () => {
  it('与 computeDynamicRatios 结果逐位一致（含网格外坐标与不同 startCell）', () => {
    const out = new Array<number>(DYNAMIC_RATIOS_LENGTH).fill(0);
    for (const { px, py, pz } of samplePoints()) {
      for (const startCell of [0, 3, 7]) {
        computeDynamicRatiosInto(out, TCS_GRID, px, py, pz, startCell);
        expect(out).toEqual(computeDynamicRatios(TCS_GRID, px, py, pz, startCell));
      }
    }
  });

  it('复用容器时会把 9 个分量全部覆写（没有上一帧残留）', () => {
    const out = new Array<number>(DYNAMIC_RATIOS_LENGTH).fill(-999);
    const [ox, oy, oz] = cellOrigin(TCS_GRID, 0);
    const [sx, sy, sz] = cellSize(TCS_GRID, 0);
    computeDynamicRatiosInto(out, TCS_GRID, ox + sx / 2, oy + sy / 2, oz + sz / 2);
    expect(out).toEqual(computeDynamicRatios(TCS_GRID, ox + sx / 2, oy + sy / 2, oz + sz / 2));
    expect(out.every((value) => value !== -999)).toBe(true);

    // 哨兵分支也必须把 w[3]/w[6]/w[7] 清掉（docs/13 §4.2 实现细节第 1 条：原版靠旧值 + 着色器门控，
    // 我们的纯函数没有「上一帧」，所以按文档建议显式清零）
    const stale = new Array<number>(DYNAMIC_RATIOS_LENGTH).fill(7);
    computeDynamicRatiosInto(stale, TCS_GRID, ox, oy, oz);
    expect(stale[3]).toBe(0);
    expect(stale[6]).toBe(0);
    expect(stale[7]).toBe(0);
    expect(stale[2]).toBe(UPPER_LAYER_SENTINEL);
  });

  it('目标容器可以是引擎里的 Float32Array(9)（PcolIBLMeshData.dynamicRatios）', () => {
    const ratios = new Float32Array(DYNAMIC_RATIOS_LENGTH);
    const [ox, oy, oz] = cellOrigin(TCS_GRID, 0);
    const [sx, sy, sz] = cellSize(TCS_GRID, 0);
    computeDynamicRatiosInto(ratios, TCS_GRID, ox + sx / 2, oy + sy / 2, oz + sz / 2);
    for (let i = 0; i < 8; i++) expect(ratios[i]).toBeCloseTo(0.125, 6);
    expect(ratios[8]).toBeCloseTo(computeDyao(TCS_GRID, ox + sx / 2, oy + sy / 2, oz + sz / 2), 6);
  });

  it('返回值长度恒为 9，DYAO 在最后一位', () => {
    const w = computeDynamicRatios(TCS_GRID, 0.3, 1.2, -0.2);
    expect(w).toHaveLength(DYNAMIC_RATIOS_LENGTH);
    expect(w[8]).toBe(computeDyao(TCS_GRID, 0.3, 1.2, -0.2));
  });
});

// ----------------------------------------------------------------- 六、退化与纯度

describe('退化配置与模块纯度', () => {
  it('退化网格（x 方向只有 1 个探针 → 没有 cell）：8 个权重全 0，DYAO 照算', () => {
    const degenerate: LightProbeGridConfig = { ...TCS_GRID, lpx: [0] };
    expect(cellCount(degenerate)).toBe(0);
    expect(locateCell(degenerate, 0, 0)).toBe(-1);

    const w = computeDynamicRatios(degenerate, 0, 0.90625, 0);
    for (let i = 0; i < 8; i++) expect(w[i]).toBe(0); // 与原版「初始 Float32Array 全 0」一致
    expect(w[8]).toBeCloseTo(0.4, 12); // DYAO 只依赖 AABB，与网格无关（docs/13 §4.3）
    expect(w).toHaveLength(DYNAMIC_RATIOS_LENGTH);

    expect(computeDynamicRatios({ ...TCS_GRID, lpz: [] }, 0, 0.9, 0)[8]).toBeCloseTo(0.4, 12);
  });

  it('模块是纯的：不 import Babylon、不碰 DOM（可回归测试的前提）', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../src/engine/lightProbes.ts', import.meta.url)),
      'utf8',
    );
    expect(source).not.toMatch(/from\s+['"](babylonjs|@babylonjs)/);
    expect(source).not.toMatch(/\bdocument\./);
    expect(source).not.toMatch(/\bwindow\./);
    expect(source).not.toMatch(/^\s*import\s/m); // 整个模块零 import
  });

  it('常量可追溯：docs/13 §1 的 TCS 网格内外边界值都在配置里', () => {
    expect(TCS_GRID.lpx[0]).toBe(-1.6);
    expect(TCS_GRID.lpx[LPX_COUNT - 1]).toBe(1.6);
    expect(TCS_GRID.lpz[0]).toBe(-0.7);
    expect(TCS_GRID.lpz[LPZ_COUNT - 1]).toBe(0.7);
    expect(TCS_GRID.lpy[0]).toBe(0.90625);
    expect(TCS_GRID.lpy[1]).toBe(1.65);
    expect(TCS_GRID.aabbAO).toEqual([0.4, 1.1, 0.1]); // aoCenter / aoMax / aoRangeY
  });
});
