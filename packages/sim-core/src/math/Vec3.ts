/**
 * 轻量级三维向量。
 *
 * 来源：docs/06 §2.1
 *
 * 设计决议（与文档的差异，已记录在 docs/10 §4）：
 * - 原版用 `Float32Array(3)`；内核**统一改用 `number`（即 Float64）**，
 *   以提高 CCD 的 TOI 精度。传输层再降为 Float32（docs/10 §7.5）。
 * - 原版是**原地修改**风格（方法返回 `this`），本文件保持一致——
 *   物理内核的性能与确定性都依赖「不分配临时对象」。
 * - ⚠️ 因为是引用语义，`clone()` 之外的一切操作都会改变自身。
 */
export class Vec3 {
  x = 0;
  y = 0;
  z = 0;

  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  copy(v: Readonly<Vec3>): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  clone(): Vec3 {
    return new Vec3(this.x, this.y, this.z);
  }

  add(v: Readonly<Vec3>): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }

  sub(v: Readonly<Vec3>): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }

  /** this += v * s —— 脉冲求解器最常用的操作 */
  addScaled(v: Readonly<Vec3>, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }

  /** this = a - b */
  subVectors(a: Readonly<Vec3>, b: Readonly<Vec3>): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }

  /** this = a × b */
  crossVectors(a: Readonly<Vec3>, b: Readonly<Vec3>): this {
    const ax = a.x;
    const ay = a.y;
    const az = a.z;
    const bx = b.x;
    const by = b.y;
    const bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }

  dot(v: Readonly<Vec3>): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  length(): number {
    return Math.sqrt(this.lengthSq());
  }

  /** 原地归一化；零向量保持为零 */
  normalize(): this {
    const len = this.length();
    if (len > 0) {
      const inv = 1 / len;
      this.x *= inv;
      this.y *= inv;
      this.z *= inv;
    }
    return this;
  }

  /** this = normalize(v) */
  normalizeVector(v: Readonly<Vec3>): this {
    return this.copy(v).normalize();
  }

  /** this *= s */
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }

  /** this = v * s */
  scaleVector(s: number, v: Readonly<Vec3>): this {
    this.x = v.x * s;
    this.y = v.y * s;
    this.z = v.z * s;
    return this;
  }

  distanceToSquared(v: Readonly<Vec3>): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }

  distanceTo(v: Readonly<Vec3>): number {
    return Math.sqrt(this.distanceToSquared(v));
  }

  /** 近似相等判断（阈值 EPSILON，见 docs/06 §2.1） */
  almostEquals(v: Readonly<Vec3>): boolean {
    return (
      Math.abs(this.x - v.x) < 1e-5 &&
      Math.abs(this.y - v.y) < 1e-5 &&
      Math.abs(this.z - v.z) < 1e-5
    );
  }

  /** 返回普通对象，便于序列化 / 调试 */
  toJSON(): { x: number; y: number; z: number } {
    return { x: this.x, y: this.y, z: this.z };
  }
}
