/**
 * 3×3 矩阵，用于惯性张量（球体的逆惯性张量是对角阵）。
 *
 * 来源：docs/06 §2.2
 *
 * 存储顺序为**行主序**（与原版 `Float32Array(9)` 一致）。
 */
export class Mat3 {
  readonly data: Float64Array;

  constructor() {
    this.data = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }

  /** 按行主序设置 9 个分量 */
  set(
    m00: number, m01: number, m02: number,
    m10: number, m11: number, m12: number,
    m20: number, m21: number, m22: number,
  ): this {
    const d = this.data;
    d[0] = m00; d[1] = m01; d[2] = m02;
    d[3] = m10; d[4] = m11; d[5] = m12;
    d[6] = m20; d[7] = m21; d[8] = m22;
    return this;
  }

  identity(): this {
    return this.set(1, 0, 0, 0, 1, 0, 0, 0, 1);
  }

  /** 全部置零（TiPContact 的虚拟尖头物体用零惯性张量：不可转动） */
  zero(): this {
    return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0);
  }

  clone(): Mat3 {
    const m = new Mat3();
    m.data.set(this.data);
    return m;
  }

  copy(m: Readonly<Mat3>): this {
    this.data.set(m.data);
    return this;
  }

  multiplyScalar(s: number): this {
    const d = this.data;
    for (let i = 0; i < 9; i++) d[i] *= s;
    return this;
  }

  /** out = this * v */
  transform(v: Readonly<{ x: number; y: number; z: number }>, out: { x: number; y: number; z: number }): void {
    const d = this.data;
    const x = v.x;
    const y = v.y;
    const z = v.z;
    out.x = d[0] * x + d[1] * y + d[2] * z;
    out.y = d[3] * x + d[4] * y + d[5] * z;
    out.z = d[6] * x + d[7] * y + d[8] * z;
  }

  /** out = this^T * v */
  transformTranspose(
    v: Readonly<{ x: number; y: number; z: number }>,
    out: { x: number; y: number; z: number },
  ): void {
    const d = this.data;
    const x = v.x;
    const y = v.y;
    const z = v.z;
    out.x = d[0] * x + d[3] * y + d[6] * z;
    out.y = d[1] * x + d[4] * y + d[7] * z;
    out.z = d[2] * x + d[5] * y + d[8] * z;
  }
}
