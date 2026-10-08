import { describe, expect, it } from 'vitest';
import { Mat3, Vec3 } from '../src/math/index.js';

describe('Vec3', () => {
  it('原地运算返回 this，不分配新对象', () => {
    const a = new Vec3(1, 2, 3);
    const b = new Vec3(1, 1, 1);
    const r = a.add(b);
    // 物理内核依赖「原地修改」风格，否则每步都会产生垃圾
    expect(r).toBe(a);
    expect(a.x).toBe(2);
    expect(a.y).toBe(3);
    expect(a.z).toBe(4);
  });

  it('addScaled 是脉冲求解器最常用的操作', () => {
    const v = new Vec3(0, 0, 0);
    v.addScaled(new Vec3(1, 0, 0), 2.5);
    expect(v.x).toBeCloseTo(2.5, 10);
  });

  it('叉积符合右手定则', () => {
    const x = new Vec3(1, 0, 0);
    const y = new Vec3(0, 1, 0);
    const z = new Vec3().crossVectors(x, y);
    expect(z.x).toBeCloseTo(0, 10);
    expect(z.y).toBeCloseTo(0, 10);
    expect(z.z).toBeCloseTo(1, 10);
  });

  it('normalize 后长度为 1；零向量保持为零', () => {
    const v = new Vec3(3, 4, 0).normalize();
    expect(v.length()).toBeCloseTo(1, 10);

    const zero = new Vec3(0, 0, 0).normalize();
    expect(zero.length()).toBe(0);
  });
});

describe('Mat3', () => {
  it('单位矩阵的 transform 是恒等变换', () => {
    const m = new Mat3();
    const out = { x: 0, y: 0, z: 0 };
    m.transform(new Vec3(1, 2, 3), out);
    expect(out).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('transformTranspose 用转置矩阵（球体逆惯性张量用得上）', () => {
    const m = new Mat3().set(1, 2, 3, 4, 5, 6, 7, 8, 9);
    const out = { x: 0, y: 0, z: 0 };
    m.transformTranspose(new Vec3(1, 0, 0), out);
    // 转置后第一列 = 原第一行
    expect(out).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('zero() 用于球杆尖头（不可转动）', () => {
    const m = new Mat3().zero();
    expect(Array.from(m.data)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
