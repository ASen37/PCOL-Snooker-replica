import { describe, expect, it } from 'vitest';
import {
  CELL_COUNT,
  DYNAMIC_RATIOS_LENGTH,
  PROBE_COUNT,
  TCS_GRID,
  UPPER_LAYER_SENTINEL,
} from '../src/engine/lightProbes.js';
import {
  ProbeGrid,
  type HasUniqueId,
  type ProbeCubeTexture,
  type ProbeCubeTextureFactory,
} from '../src/engine/probeGrid.js';

/**
 * `ProbeGrid`（探针网格 + 每 mesh 缓存）的测试——**纯逻辑，不需要 WebGL**。
 *
 * 这里要钉死的是「原版压缩代码里最容易被重构改坏、而且改坏了画面只是『不对』
 * 而不是报错」的那几件事：
 *
 * 1. **30 个探针的下标顺序**（`y*15 + z*5 + x`）与位置；
 * 2. 🔴 **`dataIndex` 每层从 0 重新计数**（两层各用一个 HDR 文件，各 15 帧）；
 * 3. **8 个 cell 的角顺序**（着色器 `iradSampler0..7` 的绑定顺序靠它）；
 * 4. **世界坐标 → 该用哪 8 张贴图**的实际映射（不是「公式对不对」而是「查表对不对」）；
 * 5. `groupId` 缓存命中 / 失效、`isDirty` 置脏与重算。
 *
 * 用假贴图工厂（`FakeTexture`）替代 `PcolHdrCubeTexture`，于是 vitest 在 Node 里
 * 也能跑完整条路径。
 */

// ----------------------------------------------------------------- 测试替身

/** 假立方体贴图：只记「我是哪一层的第几帧」与就绪状态 */
class FakeTexture implements ProbeCubeTexture {
  disposed = false;
  constructor(
    readonly name: string,
    readonly url: string,
    readonly layer: number,
    readonly dataIndex: number,
  ) {}

  ready = true;
  isReadyOrNotBlocking(): boolean {
    return this.ready;
  }
  dispose(): void {
    this.disposed = true;
  }

  /** 便于断言的短标识 */
  get label(): string {
    return `${this.url}#${this.dataIndex}`;
  }
}

/** 两个「文件」，模拟 `com-irrd0`（下层）与 `com-irrd1`（上层） */
const URLS = ['/hdr/irrd0.hdr', '/hdr/irrd1.hdr'] as const;

/** 收集所有创建出来的贴图，并把它挂到网格上供断言使用 */
function makeFactory(): { factory: ProbeCubeTextureFactory; created: FakeTexture[] } {
  const created: FakeTexture[] = [];
  const factory: ProbeCubeTextureFactory = (name, urls, layer, dataIndex) => {
    const tex = new FakeTexture(name, urls[layer] ?? '<none>', layer, dataIndex);
    created.push(tex);
    return tex;
  };
  return { factory, created };
}

/** 造一个网格（带假贴图） */
function makeGrid(): { grid: ProbeGrid; created: FakeTexture[] } {
  const { factory, created } = makeFactory();
  return { grid: new ProbeGrid(TCS_GRID, factory, URLS), created };
}

/** 只关心 `uniqueId` / `position` 的最小 mesh 替身 */
function fakeMesh(uniqueId: number, x: number, y: number, z: number): HasUniqueId & {
  position: { x: number; y: number; z: number };
} {
  return { uniqueId, position: { x, y, z } };
}

// ----------------------------------------------------------------- 1. 网格结构

describe('ProbeGrid · 探针网格', () => {
  it('构造出 30 个探针与 8 个 cell（TCS 配置）', () => {
    const { grid, created } = makeGrid();
    expect(grid.probeCount).toBe(PROBE_COUNT);
    expect(grid.probeCount).toBe(30);
    expect(grid.cubeCount).toBe(CELL_COUNT);
    expect(grid.cubeCount).toBe(8);
    expect(grid.hasGroup()).toBe(true);
    expect(created).toHaveLength(30);
  });

  it('探针下标顺序是 y → z → x（原版 `y*15 + z*5 + x`）', () => {
    const { grid } = makeGrid();
    const { lpx, lpz, lpy } = TCS_GRID;

    for (let yLayer = 0; yLayer < lpy.length; yLayer++) {
      for (let zIdx = 0; zIdx < lpz.length; zIdx++) {
        for (let xIdx = 0; xIdx < lpx.length; xIdx++) {
          const index = yLayer * 15 + zIdx * 5 + xIdx;
          const probe = grid.probes[index];
          expect(probe, `探针 ${index} 应存在`).toBeDefined();
          expect({ index: probe.index, x: probe.x, y: probe.y, z: probe.z }).toEqual({
            index,
            x: lpx[xIdx],
            y: lpy[yLayer],
            z: lpz[zIdx],
          });
        }
      }
    }
  });

  it('🔴 dataIndex 在每一层内从 0 重新计数（两层各用自己那个文件）', () => {
    const { grid, created } = makeGrid();

    // 每层 15 个探针（5 x * 3 z），两层共 30 个
    expect(created).toHaveLength(30);

    for (let i = 0; i < 30; i++) {
      const expectedLayer = i < 15 ? 0 : 1;
      const expectedDataIndex = i % 15; // ← 关键的「每层重置」
      expect(created[i].layer).toBe(expectedLayer);
      expect(created[i].dataIndex).toBe(expectedDataIndex);
      expect(created[i].url).toBe(URLS[expectedLayer]);
    }

    // 若误写成全局自增，第 15 个探针会去要 irrd1#15（越界回绕到 0）：
    // 下面的断言会把那种错钉死
    expect(created[15].label).toBe('/hdr/irrd1.hdr#0');
    expect(created[29].label).toBe('/hdr/irrd1.hdr#14');
    expect(created[14].label).toBe('/hdr/irrd0.hdr#14');
    expect(grid.probes[15].texture).toBe(created[15]);
  });

  it('8 个 cell 的角顺序与 docs/13 §2.4 的表格一致', () => {
    const { grid } = makeGrid();

    // cell 0：`x = k + floor(k/A) = 0` → 角下标 = [x, x+1, x+1+15, x+15, x+5, x+6, x+6+15, x+5+15]
    expect([...grid.cubes[0].probes]).toEqual([0, 1, 16, 15, 5, 6, 21, 20]);
    // k = 3（m=0, v=3，x = 3）与 k = 7（m=1, v=3，x = 7 + 1 = 8）验证「跨行进位」
    expect([...grid.cubes[3].probes]).toEqual([3, 4, 19, 18, 8, 9, 24, 23]);
    expect([...grid.cubes[7].probes]).toEqual([8, 9, 24, 23, 13, 14, 29, 28]);
  });

  it('cell 的邻接链与命名（front/back 走 x，left/right 走 z）', () => {
    const { grid } = makeGrid();
    const c = (k: number) => grid.cubes[k];

    // cell 0 在 (x cell 0, z cell 0) 角上：back/right 越界，front = k+1，left = k+4
    expect({ front: c(0).front, back: c(0).back, left: c(0).left, right: c(0).right }).toEqual({
      front: 1,
      back: null,
      left: 4,
      right: null,
    });
    // cell 5 在 (x cell 1, z cell 1)：四个邻接都指着「差一个 x / 差一个 z」
    expect({ front: c(5).front, back: c(5).back, left: c(5).left, right: c(5).right }).toEqual({
      front: 6,
      back: 4,
      left: null,
      right: 1,
    });
  });

  it('cell 的 size 用自己的角现场算（x 方向各 cell 不等宽）', () => {
    const { grid } = makeGrid();
    // lpx = [-1.6, -1.04, 0, 1.04, 1.6] → 间距 0.56 / 1.04 / 1.04 / 0.56
    // ⚠️ 浮点：0.74375 实际是 0.7437499999999999，所以用 closeTo 而不是 toEqual
    const expectSize = (k: number, sx: number): void => {
      const [x, y, z] = grid.cubes[k].size;
      expect(x).toBeCloseTo(sx, 10);
      expect(y).toBeCloseTo(0.74375, 10);
      expect(z).toBeCloseTo(0.7, 10);
    };
    expectSize(0, 0.56);
    expectSize(1, 1.04);
    expectSize(2, 1.04);
    expectSize(3, 0.56);
    // x 方向**不是**全网格跨度 3.2，z 方向**不是**全跨度 1.4（docs/13 §2.4 的更正）
    expect(grid.cubes[0].size[0]).not.toBeCloseTo(3.2, 3);
    expect(grid.cubes[0].size[2]).not.toBeCloseTo(1.4, 3);
  });
});

// ----------------------------------------------------------------- 2. 坐标 → 贴图映射

describe('ProbeGrid · 世界坐标 → 8 张贴图', () => {
  it('世界坐标 → cell → 8 张贴图（探针下标 → 层/帧号）', () => {
    const { grid } = makeGrid();
    // ⚠️ (0, y, 0) 是 x 与 z 的**双重边界**（lpx[2] = 0、lpz[1] = 0）。
    //    原版的走路规则用 `> size + 1e-5` 才前进，而 0 - (-0.7) 恰好等于 cell 宽 0.7，
    //    所以它**停在 z cell 0**；x 方向则走到 v = 1（-1.04 <= 0 < 0）。
    //    于是 cell = 0*4 + 1 = 1 —— 边界点落在哪个 cell 是「实现细节」，
    //    只要插值结果自洽（角点权重为 1）就正确，这里把实际行为钉死。
    const mesh = fakeMesh(1, 0, 0.90625, 0);
    const data = grid.getIBLData(1)!;
    expect(data.groupId).toBe(-1); // 还没算过

    const cell = grid.updateDynamicRatios(mesh, data);
    expect(cell).toBe(1);
    expect(data.groupId).toBe(1);

    // (0, 0.90625, 0) 正好是 cell 1 的角 5 (x1, y0, z1) = (0, 0.90625, 0)
    expect(data.dynamicRatios[5]).toBeCloseTo(1, 6);
    expect(data.dynamicRatios[2]).toBe(UPPER_LAYER_SENTINEL);
    // DYAO：(1 - 0/0.1) * (0.4 + 0.7 * min(1, (0² + 0²)/6.53)) = 0.4
    expect(data.dynamicRatios[8]).toBeCloseTo(0.4, 6);

    // cell 1 的 8 个角探针 = [1, 2, 17, 16, 6, 7, 22, 21]
    // → 探针 <15 用 irrd0，>=15 用 irrd1；dataIndex = index % 15
    const labels = grid.getCubeTextures(cell).map((t) => (t as FakeTexture).label);
    expect(labels).toEqual([
      '/hdr/irrd0.hdr#1', // 角 0 (x0,y0,z0)
      '/hdr/irrd0.hdr#2', // 角 1 (x1,y0,z0)
      '/hdr/irrd1.hdr#2', // 角 2 (x1,y1,z0)
      '/hdr/irrd1.hdr#1', // 角 3 (x0,y1,z0)
      '/hdr/irrd0.hdr#6', // 角 4 (x0,y0,z1)
      '/hdr/irrd0.hdr#7', // 角 5 (x1,y0,z1)
      '/hdr/irrd1.hdr#7', // 角 6 (x1,y1,z1)
      '/hdr/irrd1.hdr#6', // 角 7 (x0,y1,z1)
    ]);
  });

  it('cell 内部的点（0.5, 0.90625, 0.3）给出分数权重，且与贴图严格同序', () => {
    const { grid } = makeGrid();
    const data = grid.getIBLData(2)!;
    // x = 0.5 落在 v = 2（cell 的 x0 = lpx[2] = 0），z = 0.3 落在 m = 1（z0 = lpz[1] = 0）
    // → cell = 1*4 + 2 = 6
    const cell = grid.updateDynamicRatios(fakeMesh(2, 0.5, 0.90625, 0.3), data);
    expect(cell).toBe(6);

    // tx = 0.5/1.04 = 0.480769…、ty = 0、tz = 0.3/0.7 = 0.428571…
    const r = Array.from(data.dynamicRatios);
    expect(r[2]).toBe(UPPER_LAYER_SENTINEL);
    expect(r[0]).toBeCloseTo((1 - 0.5 / 1.04) * (1 - 0.3 / 0.7), 5);
    expect(r[1]).toBeCloseTo((0.5 / 1.04) * (1 - 0.3 / 0.7), 5);
    expect(r[4]).toBeCloseTo((1 - 0.5 / 1.04) * (0.3 / 0.7), 5);
    expect(r[5]).toBeCloseTo((0.5 / 1.04) * (0.3 / 0.7), 5);

    const { textures, ratios } = grid.getCubeBindings(cell, data.dynamicRatios);
    expect(ratios).toEqual(r.slice(0, 8));
    expect(textures).toEqual(grid.getCubeTextures(cell));
  });

  it('8 张贴图的 dataIndex 恰好是 cell 8 个角的探针下标', () => {
    const { grid } = makeGrid();
    for (let k = 0; k < grid.cubeCount; k++) {
      const corners = grid.cubes[k].probes;
      const textures = grid.getCubeTextures(k) as FakeTexture[];
      for (let i = 0; i < 8; i++) {
        // 探针 index → (layer, dataIndex) = (index >= 15 ? 1 : 0, index % 15)
        const index = corners[i];
        expect(textures[i].layer).toBe(index >= 15 ? 1 : 0);
        expect(textures[i].dataIndex).toBe(index % 15);
      }
    }
  });

  it('权重与贴图严格同序（`getCubeBindings`）', () => {
    const { grid } = makeGrid();
    const mesh = fakeMesh(1, 0, 0.90625, 0);
    const data = grid.getIBLData(1)!;
    grid.updateDynamicRatios(mesh, data);

    const { textures, ratios } = grid.getCubeBindings(data.groupId, data.dynamicRatios);
    expect(textures).toHaveLength(8);
    expect(ratios).toHaveLength(8);
    // 与 `grid.cubes[cell].probes` 一一对应
    expect(textures).toEqual(grid.getCubeTextures(data.groupId));
    for (let i = 0; i < 8; i++) expect(ratios[i]).toBe(data.dynamicRatios[i]);
  });

  it('桌面中心：下 4 项权重之和为 1（y 贴下层 → 走上层哨兵）', () => {
    const { grid } = makeGrid();
    // 用 cell 6 内部的点，避开「正好落在 cell 边界」的退化情形
    const mesh = fakeMesh(1, 0.5, 0.90625, 0.3);
    const data = grid.getIBLData(1)!;
    grid.updateDynamicRatios(mesh, data);

    expect(data.dynamicRatios).toHaveLength(DYNAMIC_RATIOS_LENGTH);
    expect(data.dynamicRatios[2]).toBe(UPPER_LAYER_SENTINEL);
    const lowerSum =
      data.dynamicRatios[0] +
      data.dynamicRatios[1] +
      data.dynamicRatios[4] +
      data.dynamicRatios[5];
    expect(lowerSum).toBeCloseTo(1, 6);
    // 上 4 项被显式清零（原版保留上一帧旧值，纯函数不能依赖上一帧）
    expect(data.dynamicRatios[3]).toBe(0);
    expect(data.dynamicRatios[6]).toBe(0);
    expect(data.dynamicRatios[7]).toBe(0);
  });

  it('DYAO（w[8]）在 AABB 顶面附近跳到 0，在远处饱和到 1.1', () => {
    const { grid } = makeGrid();
    const at = (x: number, y: number, z: number): number => {
      const id = x * 1000 + y * 10 + z;
      const data = grid.getIBLData(id)!;
      grid.updateDynamicRatios(fakeMesh(id, x, y, z), data);
      return data.dynamicRatios[8];
    };
    // y = AABB 原点 → 系数 1，水平项 0.4（桌面中心）
    expect(at(0, 0.90625, 0)).toBeCloseTo(0.4, 6);
    // y 接近顶面（0.90625 + 0.1）→ 系数趋 0
    expect(at(0, 0.906249 + 0.099, 0)).toBeCloseTo(0.004, 3);
    // y 超过顶面 → 直接 0（不是缓降）
    expect(at(0, 1.05, 0)).toBe(0);
    // 水平距离饱和（x² + z² >= 6.53）→ 0.4 + 0.7 = 1.1，**可以大于 1**
    expect(at(2.2, 0.90625, 1.3)).toBeCloseTo(1.1, 6);
  });

  it('越界坐标被夹在最边上的 cell（不会抛错、也不会拿到 undefined）', () => {
    const { grid } = makeGrid();
    const mesh = fakeMesh(9, 99, 5, -99);
    const data = grid.getIBLData(9)!;
    const cell = grid.updateDynamicRatios(mesh, data);
    expect(cell).toBeGreaterThanOrEqual(0);
    expect(cell).toBeLessThan(grid.cubeCount);
    for (let i = 0; i < 8; i++) expect(Number.isFinite(data.dynamicRatios[i])).toBe(true);
  });
});

// ----------------------------------------------------------------- 3. 缓存与置脏

describe('ProbeGrid · groupId 缓存与 isDirty', () => {
  it('getIBLData 默认创建，且初始就是脏的（原版连续赋两次）', () => {
    const { grid } = makeGrid();
    const data = grid.getIBLData(1);
    expect(data).toBeDefined();
    expect(data!.groupId).toBe(-1);
    expect(data!.isDirty).toBe(true);
    expect(data!.dynamicRatios).toBeInstanceOf(Float32Array);
    expect(data!.dynamicRatios).toHaveLength(9);
    expect(grid.iblDataCount).toBe(1);
  });

  it('onlyExisting = true 时只查不建', () => {
    const { grid } = makeGrid();
    expect(grid.getIBLData(42, true)).toBeUndefined();
    expect(grid.iblDataCount).toBe(0);
    grid.getIBLData(42);
    expect(grid.getIBLData(42, true)).toBe(grid.getIBLData(42));
    expect(grid.iblDataCount).toBe(1);
  });

  it('updateDynamicRatios 之后 isDirty 变 false，groupId 被缓存', () => {
    const { grid } = makeGrid();
    const data = grid.getIBLData(1)!;
    const cell = grid.updateDynamicRatios(fakeMesh(1, 0, 0.90625, 0), data);
    expect(data.isDirty).toBe(false);
    expect(data.groupId).toBe(cell);
  });

  it('markDirty 会**顺手创建**缓存条目（原版闭包语义）', () => {
    const { grid } = makeGrid();
    expect(grid.iblDataCount).toBe(0);
    grid.markDirty(7);
    expect(grid.iblDataCount).toBe(1);
    expect(grid.getIBLData(7)!.isDirty).toBe(true);
  });

  it('🔴 _onMeshTransformDirty 之后重算会拿到新的 cell / 权重', () => {
    const { grid } = makeGrid();
    const mesh = fakeMesh(1, -1.5, 0.90625, 0);
    const data = grid.getIBLData(1)!;

    const before = grid.updateDynamicRatios(mesh, data);
    const ratiosBefore = Array.from(data.dynamicRatios);
    expect(data.isDirty).toBe(false);
    expect(before).toBe(0);

    // 场景侧手工写 worldMatrix 之后必须显式置脏（第二条 dirty 路径）
    grid.markDirty(mesh.uniqueId);
    expect(data.isDirty).toBe(true);

    // 把 mesh 挪到另一角
    mesh.position.x = 1.5;
    mesh.position.z = -0.65;
    const after = grid.updateDynamicRatios(mesh, data);

    expect(after).not.toBe(before);
    expect(data.isDirty).toBe(false);
    expect(Array.from(data.dynamicRatios)).not.toEqual(ratiosBefore);
    expect(after).toBe(3); // x cell v=3, z cell m=0 → k = 0*4 + 3
  });

  it('手工写 worldMatrix 的那条路径：位置变了但**没置脏**就不会重算', () => {
    const { grid } = makeGrid();
    const mesh = fakeMesh(1, -1.5, 0.90625, 0);
    const data = grid.getIBLData(1)!;
    grid.updateDynamicRatios(mesh, data);
    const stale = Array.from(data.dynamicRatios);

    // 只改坐标、不调 `_onMeshTransformDirty`：材质侧看到 isDirty === false 就不会重算
    mesh.position.x = 1.5;
    expect(data.isDirty).toBe(false);
    expect(Array.from(data.dynamicRatios)).toEqual(stale);

    // 补一次置脏后才会更新（这正是第二条 dirty 路径必须存在的原因）
    grid.markDirty(mesh.uniqueId);
    const cell = grid.updateDynamicRatios(mesh, data);
    expect(cell).toBe(3);
    expect(Array.from(data.dynamicRatios)).not.toEqual(stale);
  });

  it('换 cell 时上下层权重都参与（ty > 0 时不再走哨兵）', () => {
    const { grid } = makeGrid();
    const mesh = fakeMesh(1, 0, 1.3, 0); // 介于 lpy[0]=0.90625 与 lpy[1]=1.65 之间
    const data = grid.getIBLData(1)!;
    grid.updateDynamicRatios(mesh, data);

    expect(data.dynamicRatios[2]).toBeGreaterThanOrEqual(0);
    let sum = 0;
    for (let i = 0; i < 8; i++) sum += data.dynamicRatios[i];
    expect(sum).toBeCloseTo(1, 5);
  });

  it('deleteIBLData 与 clearIBLDatas 都能清掉缓存', () => {
    const { grid } = makeGrid();
    grid.getIBLData(1);
    grid.getIBLData(2);
    expect(grid.iblDataCount).toBe(2);
    expect(grid.iblDataKeys.sort()).toEqual(['1', '2']);

    grid.deleteIBLData(1);
    expect(grid.iblDataCount).toBe(1);
    expect(grid.getIBLData(1, true)).toBeUndefined();

    grid.clearIBLDatas();
    expect(grid.iblDataCount).toBe(0);
  });

  it('disposeTextures 释放全部 30 张贴图并清空引用', () => {
    const { grid, created } = makeGrid();
    grid.disposeTextures();
    expect(created).toHaveLength(30);
    expect(created.every((t) => t.disposed)).toBe(true);
    expect(grid.irradianceTextures.every((t) => t === null)).toBe(true);
  });
});

// ----------------------------------------------------------------- 4. AABB / 降级

describe('ProbeGrid · AABB 与退化配置', () => {
  it('AABB 的 9 个 float 与 docs/13 §2.5 一致，DYAO 参数来自 aabbAO', () => {
    const { grid } = makeGrid();
    const aabb = grid.aabb!;
    // ⚠️ 底层是 Float32Array：-2.2 读出来是 -2.200000047683716，所以逐项 closeTo
    const expected = [0, 0.90625, 0, -2.2, -0.90625, -1.3, 2.2, 0.83375, 1.3];
    expect(aabb.array).toBeInstanceOf(Float32Array);
    expect(aabb.array).toHaveLength(9);
    expected.forEach((v, i) => expect(aabb.array[i]).toBeCloseTo(v, 6));

    expect(aabb.useDyao).toBe(true);
    expect(aabb.aoCenter).toBeCloseTo(0.4, 6);
    expect(aabb.aoOffset).toBeCloseTo(0.7, 6); // aabbAO[1] - aabbAO[0] = 1.1 - 0.4
    expect(aabb.aoRangeY).toBeCloseTo(0.1, 6);
    expect(aabb.aoRangeXZSq).toBeCloseTo(6.53, 6); // 2.2² + 1.3²
  });

  it('没有 aabbAO 时 useDyao = false（DYAO 宏关闭）', () => {
    const { factory } = makeFactory();
    const grid = new ProbeGrid(
      {
        id: 'no-ao',
        lpx: TCS_GRID.lpx,
        lpz: TCS_GRID.lpz,
        lpy: TCS_GRID.lpy,
        aabbPosition: TCS_GRID.aabbPosition,
        aabbSizeMin: TCS_GRID.aabbSizeMin,
        aabbSizeMax: TCS_GRID.aabbSizeMax,
      },
      factory,
      URLS,
    );
    expect(grid.aabb!.useDyao).toBe(false);
  });

  it('lpy 不是 2 层时构造即抛错（原版文案）', () => {
    const { factory } = makeFactory();
    expect(
      () =>
        new ProbeGrid(
          {
            id: 'bad',
            lpx: TCS_GRID.lpx,
            lpz: TCS_GRID.lpz,
            lpy: [1, 2, 3],
            aabbPosition: TCS_GRID.aabbPosition,
            aabbSizeMin: TCS_GRID.aabbSizeMin,
            aabbSizeMax: TCS_GRID.aabbSizeMax,
          },
          factory,
          URLS,
        ),
    ).toThrow(/Length of py not 2/);
  });

  it('不传工厂时可以只建网格（贴图全为 null，纯数学模式）', () => {
    const grid = new ProbeGrid(TCS_GRID, null, URLS);
    expect(grid.probeCount).toBe(30);
    expect(grid.irradianceTextures.every((t) => t === null)).toBe(true);
    // 依然能算权重（材质端 `IRRADIANCE` 关掉时就是这条路）
    const data = grid.getIBLData(1)!;
    grid.updateDynamicRatios(fakeMesh(1, 0.5, 0.90625, 0.3), data);
    expect(data.dynamicRatios[0] + data.dynamicRatios[1]).toBeCloseTo(1 - 0.3 / 0.7, 6);
    expect(data.dynamicRatios[4] + data.dynamicRatios[5]).toBeCloseTo(0.3 / 0.7, 6);
  });

  it('getCube 对越界 groupId 回退到 0（不复制原版的 undefined 崩溃）', () => {
    const { grid } = makeGrid();
    expect(grid.getCube(-1)).toBe(grid.cubes[0]);
    expect(grid.getCube(999)).toBe(grid.cubes[0]);
  });
});
