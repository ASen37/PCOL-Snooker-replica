import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { BALL } from '../src/physics/constants.js';
import {
  featureTagOf,
  loadCollisionMesh,
  meshStats,
  validatePolyBody,
  type CollisionMeshJson,
} from '../src/physics/meshLoader.js';
import type { PolyBody } from '../src/physics/body/PolyBody.js';

/**
 * 碰撞网格加载器测试。
 *
 * ⚠️ 这些断言基于 docs/03 与 docs/07 §3.3 的实测数据，
 *    以及 2026-10 对 JSON 的直接探查（见 meshLoader.ts 顶部的规模表）。
 *    任何不匹配都说明数据或加载器出了问题。
 */
const mesh = meshJson as CollisionMeshJson;

describe('碰撞网格 JSON 的原始结构', () => {
  it('包含 side / tunnel / ground 三组', () => {
    expect(Object.keys(mesh).sort()).toEqual(['ground', 'side', 'tunnel']);
  });

  it('顶点池是 stride=3 的扁平 float 数组', () => {
    expect(mesh.ground!.p.length % 3).toBe(0);
    expect(mesh.side!.p.length % 3).toBe(0);
    expect(mesh.tunnel!.p.length % 3).toBe(0);

    // 实测规模：side 360 floats = 120 顶点
    expect(mesh.side!.p.length).toBe(360);
    expect(mesh.ground!.p.length).toBe(24);
    expect(mesh.tunnel!.p.length).toBe(24);
  });

  it('面数：side 60 / tunnel 5 / ground 1（合计 66）', () => {
    expect(mesh.side!.q.length).toBe(60);
    expect(mesh.tunnel!.q.length).toBe(5);
    expect(mesh.ground!.q.length).toBe(1);
  });

  it('每个面的顶点数在合法范围，索引指向合法顶点', () => {
    for (const [name, group] of Object.entries(mesh)) {
      if (!group) continue;
      const vertCount = group.p.length / 3;
      for (const poly of group.q) {
        // ⚠️ 多边形不都是四边形：ground 是八边形（实测）
        expect(poly.i.length, `${name} 的面顶点数异常`).toBeGreaterThanOrEqual(3);
        expect(poly.i.length, `${name} 的面顶点数异常`).toBeLessThanOrEqual(16);
        for (const idx of poly.i) {
          expect(idx, `${name} 的索引越界`).toBeGreaterThanOrEqual(0);
          expect(idx, `${name} 的索引越界`).toBeLessThan(vertCount);
        }
      }
    }
  });

  it('面的形状分布：side/tunnel 全是四边形，ground 是八边形', () => {
    expect(mesh.side!.q.every((p) => p.i.length === 4)).toBe(true);
    expect(mesh.tunnel!.q.every((p) => p.i.length === 4)).toBe(true);
    expect(mesh.ground!.q).toHaveLength(1);
    expect(mesh.ground!.q[0]!.i.length).toBe(8);
  });

  it('⚠️ 绕序实测为 CW：叉积与法线反向（66 面全部如此）', () => {
    // 这条断言把「不能靠叉积推导法线」这个事实固化下来
    let checked = 0;
    for (const group of Object.values(mesh)) {
      if (!group) continue;
      for (const poly of group.q) {
        const v = poly.i.map((i) => [
          group.p[i * 3]!,
          group.p[i * 3 + 1]!,
          group.p[i * 3 + 2]!,
        ]);
        const e1 = [v[1]![0]! - v[0]![0]!, v[1]![1]! - v[0]![1]!, v[1]![2]! - v[0]![2]!];
        const e2 = [v[2]![0]! - v[0]![0]!, v[2]![1]! - v[0]![1]!, v[2]![2]! - v[0]![2]!];
        const cr = [
          e1[1]! * e2[2]! - e1[2]! * e2[1]!,
          e1[2]! * e2[0]! - e1[0]! * e2[2]!,
          e1[0]! * e2[1]! - e1[1]! * e2[0]!,
        ];
        const len = Math.hypot(cr[0]!, cr[1]!, cr[2]!) || 1;
        const dot =
          (cr[0]! / len) * poly.n[0]! + (cr[1]! / len) * poly.n[1]! + (cr[2]! / len) * poly.n[2]!;
        expect(dot, '绕序应与法线反向（CW 约定）').toBeLessThan(0);
        checked++;
      }
    }
    expect(checked).toBe(66);
  });

  it('side 组的包围球：只有 54 个面有（6 个 sidehard 缺，实测）', () => {
    const withSphere = mesh.side!.q.filter((p) => p.s !== undefined);
    const withoutSphere = mesh.side!.q.filter((p) => p.s === undefined);
    expect(withSphere).toHaveLength(54);
    expect(withoutSphere).toHaveLength(6);
    // 缺包围球的都是 sidehard
    expect(withoutSphere.every((p) => p.f.includes('sidehard'))).toBe(true);
    for (const p of withSphere) {
      expect(p.s!.length).toBe(4);
      expect(p.s![3]!).toBeGreaterThan(0);
    }
  });

  it('tunnel 与 ground 组完全不提供包围球（实测）', () => {
    expect(mesh.tunnel!.q.every((p) => p.s === undefined)).toBe(true);
    expect(mesh.ground!.q.every((p) => p.s === undefined)).toBe(true);
  });
});

describe('loadCollisionMesh', () => {
  const groups = loadCollisionMesh(mesh);

  it('产出 3 个组，共 66 个面 / 268 个顶点', () => {
    expect(groups).toHaveLength(3);
    const stats = meshStats(groups);
    expect(stats.polys).toBe(66);
    // ⚠️ 不是 66×4：ground 是八边形，所以是 60×4 + 5×4 + 1×8 = 268
    expect(stats.vertices).toBe(60 * 4 + 5 * 4 + 8);
    expect(stats.vertices).toBe(268);
  });

  it('特征分布与实测一致', () => {
    const stats = meshStats(groups);
    expect(stats.byTag).toEqual({
      sidehard: 22,
      sidesoft: 20,
      pocket: 18,
      tunnel: 4,
      'tunnel+end': 1,
      ground: 1,
    });
  });

  it('ground 组只有 1 个面且 y = 0.88（台面高度，docs/07 §1.4）', () => {
    const ground = groups.find((g) => g.id === 'ground');
    expect(ground).toBeDefined();
    expect(ground!.polys).toHaveLength(1);

    const plane = ground!.polys[0]!;
    expect(plane.ground).toBe(true);
    // 法线朝上
    expect(plane.normal.y).toBeCloseTo(1, 6);
    // 平面上任一点满足 a·x + b·y + c·z + d = 0，且 y 恒为 0.88
    expect(plane.b).toBeCloseTo(1, 6);
    expect(-plane.d).toBeCloseTo(0.88, 6);
  });

  it('台面是 8 顶点八边形，范围与实测一致（略小于 playArea，角部有凹口）', () => {
    const ground = groups.find((g) => g.id === 'ground')!.polys[0]!;
    expect(ground.edges).toHaveLength(8);

    const xs = ground.edges.map((e) => e.v0.x);
    const zs = ground.edges.map((e) => e.v0.z);
    const ys = ground.edges.map((e) => e.v0.y);

    // 全部顶点都在台面高度
    for (const y of ys) expect(y).toBeCloseTo(0.88, 6);

    // 实测范围
    expect(Math.min(...xs)).toBeCloseTo(-1.7969, 3);
    expect(Math.max(...xs)).toBeCloseTo(1.7969, 3);
    expect(Math.min(...zs)).toBeCloseTo(-0.8971, 3);
    expect(Math.max(...zs)).toBeCloseTo(0.8971, 3);

    // ⚠️ 台面轮廓比 playArea 略小：因为它在角部有 8 个顶点（不是矩形）
    expect(Math.max(...xs)).toBeLessThan(3.66 / 2);
    expect(Math.max(...zs)).toBeLessThan(1.859 / 2);
  });

  it('tunnel 组有 5 个面，其中 1 个是末端（docs/06 §3.2 的 end 标记）', () => {
    const tunnel = groups.find((g) => g.id === 'tunnel')!;
    expect(tunnel.polys).toHaveLength(5);
    expect(tunnel.polys.filter((p) => p.end)).toHaveLength(1);
    expect(tunnel.polys.every((p) => p.tunnel)).toBe(true);
  });

  it('每个面都分配了弹性与摩擦（docs/06 §3.2）', () => {
    for (const g of groups) {
      for (const p of g.polys) {
        expect(p.friction).toBeGreaterThan(0);
        // tunnel 的弹性刻意是 0，所以只要求非负
        expect(p.restitution).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('弹性按特征正确分配：台面 0.3 / 硬库 0.92 / 软库 0.45 / 袋口 0.002 / 袋道 0', () => {
    const all = groups.flatMap((g) => g.polys);
    const pick = (tag: string): PolyBody => all.find((p) => featureTagOf(p) === tag)!;
    expect(pick('ground').restitution).toBe(0.3);
    expect(pick('sidehard').restitution).toBe(0.92);
    expect(pick('sidesoft').restitution).toBe(0.45);
    expect(pick('pocket').restitution).toBe(0.002);
    expect(pick('tunnel').restitution).toBe(0);
  });

  it('uid 唯一，且不与球体 uid 冲突（从 1000 起）', () => {
    const uids = groups.flatMap((g) => g.polys).map((p) => p.uid);
    expect(new Set(uids).size).toBe(66);
    expect(Math.min(...uids)).toBeGreaterThanOrEqual(1000);
  });
});

describe('几何自洽性校验（validatePolyBody）', () => {
  it('全部 66 个面都通过（绕序、平面方程、包围球一致）', () => {
    const groups = loadCollisionMesh(mesh);
    const problems: string[] = [];
    for (const g of groups) {
      for (const p of g.polys) {
        problems.push(...validatePolyBody(p));
      }
    }
    expect(problems, `发现 ${problems.length} 个几何问题:\n${problems.slice(0, 10).join('\n')}`).toEqual([]);
  });

  it('有包围球的面，球确实包住所有顶点；无包围球的置 null', () => {
    const groups = loadCollisionMesh(mesh);
    let withSphere = 0;
    let withoutSphere = 0;
    for (const g of groups) {
      for (const p of g.polys) {
        if (!p.bCenter) {
          withoutSphere++;
          expect(p.bR).toBe(0);
          continue;
        }
        withSphere++;
        for (const e of p.edges) {
          const d = e.v0.distanceTo(p.bCenter);
          expect(d, `uid=${p.uid} 的顶点超出包围球`).toBeLessThanOrEqual(p.bR + 1e-6);
        }
      }
    }
    // 实测：54 个有、12 个没有（6 sidehard + 5 tunnel + 1 ground）
    expect(withSphere).toBe(54);
    expect(withoutSphere).toBe(12);
  });

  it('distanceFromPointToPlane 的符号正确：球心在法线一侧为正', () => {
    const groups = loadCollisionMesh(mesh);
    const ground = groups.find((g) => g.id === 'ground')!.polys[0]!;
    // 台面上方（球所在的一侧）
    expect(ground.distanceFromPointToPlane({ x: 0, y: 0.88 + BALL.radius, z: 0 })).toBeCloseTo(
      BALL.radius,
      6,
    );
    // 台面下方为负
    expect(ground.distanceFromPointToPlane({ x: 0, y: 0.88 - 1, z: 0 })).toBeLessThan(0);
  });
});
