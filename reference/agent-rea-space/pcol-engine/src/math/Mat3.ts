import { Vec3 } from "./Vec3.js";

/**
 * 3x3 matrix stored row-major in `data` (as in the bundle's Mat3):
 * transform() and transformTranspose() multiply v * M (vector-on-left
 * convention), matching the original contact math.
 */
export class Mat3 {
  data: Float64Array;

  constructor() {
    this.data = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }

  identity(): this {
    const d = this.data;
    d.fill(0);
    d[0] = d[4] = d[8] = 1;
    return this;
  }

  copy(m: Mat3): this {
    this.data.set(m.data);
    return this;
  }

  add(m: Mat3): this {
    const a = this.data;
    const b = m.data;
    for (let i = 0; i < 9; i++) a[i] += b[i];
    return this;
  }

  /** out = v * M */
  transform(v: Vec3, out: Vec3): void {
    const d = this.data;
    out.set(
      v.x * d[0] + v.y * d[1] + v.z * d[2],
      v.x * d[3] + v.y * d[4] + v.z * d[5],
      v.x * d[6] + v.y * d[7] + v.z * d[8],
    );
  }

  /** out = v * M^T */
  transformTranspose(v: Vec3, out: Vec3): void {
    const d = this.data;
    out.set(
      v.x * d[0] + v.y * d[3] + v.z * d[6],
      v.x * d[1] + v.y * d[4] + v.z * d[7],
      v.x * d[2] + v.y * d[5] + v.z * d[8],
    );
  }

  set(
    m00: number,
    m01: number,
    m02: number,
    m10: number,
    m11: number,
    m12: number,
    m20: number,
    m21: number,
    m22: number,
  ): this {
    // bundle stores transposed here: set(a..i) writes column pairs
    const d = this.data;
    d[0] = m00;
    d[1] = m10;
    d[2] = m20;
    d[3] = m01;
    d[4] = m11;
    d[5] = m21;
    d[6] = m02;
    d[7] = m12;
    d[8] = m22;
    return this;
  }

  setComponents(xAxis: Vec3, yAxis: Vec3, zAxis: Vec3): this {
    const d = this.data;
    d[0] = xAxis.x;
    d[1] = yAxis.x;
    d[2] = zAxis.x;
    d[3] = xAxis.y;
    d[4] = yAxis.y;
    d[5] = zAxis.y;
    d[6] = xAxis.z;
    d[7] = yAxis.z;
    d[8] = zAxis.z;
    return this;
  }

  multiplyScalar(s: number): this {
    const d = this.data;
    for (let i = 0; i < 9; i++) d[i] *= s;
    return this;
  }

  multiply(m: Mat3): this {
    const a = this.data,
      b = m.data;
    const a00 = a[0],
      a01 = a[1],
      a02 = a[2],
      a10 = a[3],
      a11 = a[4],
      a12 = a[5],
      a20 = a[6],
      a21 = a[7],
      a22 = a[8];
    a[0] = a00 * b[0] + a01 * b[3] + a02 * b[6];
    a[1] = a00 * b[1] + a01 * b[4] + a02 * b[7];
    a[2] = a00 * b[2] + a01 * b[5] + a02 * b[8];
    a[3] = a10 * b[0] + a11 * b[3] + a12 * b[6];
    a[4] = a10 * b[1] + a11 * b[4] + a12 * b[7];
    a[5] = a10 * b[2] + a11 * b[5] + a12 * b[8];
    a[6] = a20 * b[0] + a21 * b[3] + a22 * b[6];
    a[7] = a20 * b[1] + a21 * b[4] + a22 * b[7];
    a[8] = a20 * b[2] + a21 * b[5] + a22 * b[8];
    return this;
  }

  addToDiagonal(v: number): this {
    const d = this.data;
    d[0] += v;
    d[4] += v;
    d[8] += v;
    return this;
  }

  setInverse(m: Mat3): this {
    const e = m.data,
      o = this.data;
    const a00 = e[0],
      a01 = e[1],
      a02 = e[2],
      a10 = e[3],
      a11 = e[4],
      a12 = e[5],
      a20 = e[6],
      a21 = e[7],
      a22 = e[8];
    const c00 = a22 * a11 - a12 * a21,
      c01 = a12 * a20 - a22 * a10,
      c02 = a21 * a10 - a11 * a20;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (det === 0) return this.identity();
    const inv = 1 / det;
    o[0] = c00 * inv;
    o[1] = (a02 * a21 - a22 * a01) * inv;
    o[2] = (a12 * a01 - a02 * a11) * inv;
    o[3] = c01 * inv;
    o[4] = (a22 * a00 - a02 * a20) * inv;
    o[5] = (a02 * a10 - a12 * a00) * inv;
    o[6] = c02 * inv;
    o[7] = (a01 * a20 - a21 * a00) * inv;
    o[8] = (a11 * a00 - a01 * a10) * inv;
    return this;
  }

  transpose(): this {
    const d = this.data;
    let t = d[1];
    d[1] = d[3];
    d[3] = t;
    t = d[2];
    d[2] = d[6];
    d[6] = t;
    t = d[5];
    d[5] = d[7];
    d[7] = t;
    return this;
  }

  /** this = transpose of m (args are stored column-major as in set) */
  setTranspose(m: Mat3): this {
    const e = m.data,
      o = this.data;
    o[0] = e[0];
    o[1] = e[3];
    o[2] = e[6];
    o[3] = e[1];
    o[4] = e[4];
    o[5] = e[7];
    o[6] = e[2];
    o[7] = e[5];
    o[8] = e[8];
    return this;
  }

  /** [0 -z  y; z 0 -x; -y x 0] — cross-product matrix of v (as v * this = v × ... ) */
  setSkewSymmetric(v: Vec3): this {
    const d = this.data;
    d[0] = d[4] = d[8] = 0;
    d[1] = -v.z;
    d[2] = v.y;
    d[3] = v.z;
    d[5] = -v.x;
    d[6] = -v.y;
    d[7] = v.x;
    return this;
  }
}
