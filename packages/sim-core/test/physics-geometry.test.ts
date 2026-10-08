import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { Vec3 } from '../src/math/Vec3.js';
import { closestPointOnPolygon, closestPointOnSegment, isPointInsidePolygon } from '../src/physics/geometry.js';
import { loadCollisionMesh, type CollisionMeshJson } from '../src/physics/meshLoader.js';

/**
 * 凸多边形最近点测试。
 *
 * 这些断言守的是 `docs/06` §9.2 伪码里**被省略的那一步**：
 * 只判「球心到平面的距离」会产生幽灵接触（球在多边形之外却被判碰撞）。
 * 见 `geometry.ts` 开头的说明。
 */
const mesh = meshJson as CollisionMeshJson;
const groups = loadCollisionMesh(mesh);
const ground = groups.find((g) => g.id === 'ground')!.polys[0];
const sidePolys = groups.find((g) => g.id === 'side')!.polys;
/** 取一个硬库边面作为「倾斜四边形」的代表 */
const hardPoly = sidePolys.find((p) => p.sidehard)!;

const out = new Vec3();

describe('closestPointOnSegment', () => {
  it('投影落在段内时返回垂足', () => {
    const p = new Vec3(0.5, 1, 0);
    closestPointOnSegment(p, new Vec3(0, 0, 0), new Vec3(1, 0, 0), out);
    expect(out.almostEquals(new Vec3(0.5, 0, 0))).toBe(true);
  });

  it('投影落在段外时夹到端点', () => {
    const p = new Vec3(3, 0, 0);
    closestPointOnSegment(p, new Vec3(0, 0, 0), new Vec3(1, 0, 0), out);
    expect(out.almostEquals(new Vec3(1, 0, 0))).toBe(true);
  });

  it('退化线段（两端点重合）返回该点', () => {
    const p = new Vec3(1, 1, 1);
    closestPointOnSegment(p, new Vec3(2, 2, 2), new Vec3(2, 2, 2), out);
    expect(out.almostEquals(new Vec3(2, 2, 2))).toBe(true);
  });
});

describe('isPointInsidePolygon', () => {
  it('台面八边形的中心在内部', () => {
    expect(isPointInsidePolygon(ground, new Vec3(0, 0.88, 0))).toBe(true);
  });

  it('八边形之外的点不在内部', () => {
    // 台面 x 上界约 1.7969，取 2.5 明确在外面
    expect(isPointInsidePolygon(ground, new Vec3(2.5, 0.88, 0))).toBe(false);
  });

  it('库边四边形的顶点均值（面中心）在内部', () => {
    expect(isPointInsidePolygon(hardPoly, hardPoly.centerPosition)).toBe(true);
  });
});

describe('closestPointOnPolygon', () => {
  it('台面正上方：最近点就是竖直投影，距离 = 平面距离', () => {
    const p = new Vec3(0, 0.9, 0);
    const d = closestPointOnPolygon(ground, p, out);
    expect(d).toBeCloseTo(0.02, 9);
    expect(out.almostEquals(new Vec3(0, 0.88, 0))).toBe(true);
  });

  it('点在台面内部时最近点是自身，距离为 0', () => {
    const p = new Vec3(1.0, 0.88, 0.3);
    const d = closestPointOnPolygon(ground, p, out);
    expect(d).toBe(0);
    expect(out.almostEquals(p)).toBe(true);
  });

  it('台面之外：最近点被夹到多边形边界上', () => {
    const p = new Vec3(2.5, 0.88, 0);
    const d = closestPointOnPolygon(ground, p, out);
    // 台面 x 上界实测 1.7969 左右，所以距离应当是「2.5 − 边界」，而不是 0
    expect(d).toBeGreaterThan(0.6);
    expect(d).toBeLessThan(0.8);
    expect(out.y).toBeCloseTo(0.88, 9);
  });

  it('🔴 幽灵接触回归：面外且贴着平面所在高度的点，距离必须按「最近点」算', () => {
    const n = hardPoly.normal;
    // 沿**面内**的边方向挪出去（这样平面距离不受影响），再沿法线抬 0.01
    const e = hardPoly.edges[0];
    const tangent = new Vec3().subVectors(e.v1, e.v0).normalize();
    const far = new Vec3()
      .copy(hardPoly.centerPosition)
      .addScaled(tangent, 0.4)
      .addScaled(n, 0.01);

    const planeDist = Math.abs(hardPoly.distanceFromPointToPlane(far));
    const realDist = closestPointOnPolygon(hardPoly, far, out);

    // 平面距离确实很小（这正是「只判平面距离」会误判的原因）；
    // 容差放到 1e-6：四边形的四个顶点并非严格共面，沿边方向平移会带一点法向分量
    expect(planeDist).toBeCloseTo(0.01, 6);
    // 而真实最近点距离应当大得多——球根本不在这个面上
    expect(realDist).toBeGreaterThan(0.1);
  });

  it('最近点始终落在平面上', () => {
    const samples = [
      new Vec3(0, 1.2, 0),
      new Vec3(1.7, 0.9, 0.8),
      new Vec3(-2.0, 0.86, -1.1),
    ];
    for (const p of samples) {
      closestPointOnPolygon(ground, p, out);
      expect(Math.abs(ground.distanceFromPointToPlane(out))).toBeLessThan(1e-9);
    }
  });

  it('库边面：法线方向上的最近点距离等于法向偏移', () => {
    const n = hardPoly.normal;
    const p = new Vec3().copy(hardPoly.centerPosition).addScaled(n, 0.1);
    const d = closestPointOnPolygon(hardPoly, p, out);
    expect(d).toBeCloseTo(0.1, 6);
  });
});

describe('PolyBody 的碰撞组（docs/06 §3.3）', () => {
  it('ground=2 / side=4 / tunnel=8', () => {
    for (const g of groups) {
      const expected = g.id === 'ground' ? 2 : g.id === 'side' ? 4 : 8;
      expect(g.collisionGroup, `${g.id} 组编号`).toBe(expected);
      for (const p of g.polys) {
        expect(p.collisionGroup, `${g.id} 内某个面的组编号`).toBe(expected);
      }
    }
  });

  it('预测期掩码 12 恰好排除台面、保留库边与袋道', () => {
    const mask = 12;
    expect(2 & mask).toBe(0); // ground 被排除
    expect(4 & mask).toBe(4); // side 保留
    expect(8 & mask).toBe(8); // tunnel 保留
  });
});
