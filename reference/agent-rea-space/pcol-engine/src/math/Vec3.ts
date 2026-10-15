export const EPSILON = 1e-6;

/**
 * 3-component vector. Faithful port of the bundle's Vec3 (chunk-1 math module):
 * scratch-vector style API, mutate-in-place methods, `interpolate` used by
 * render-state extrapolation.
 */
export class Vec3 {
  static readonly ZERO = new Vec3(0, 0, 0);
  static readonly UNIT_X = new Vec3(1, 0, 0);
  static readonly UNIT_Y = new Vec3(0, 1, 0);
  static readonly UNIT_Z = new Vec3(0, 0, 1);

  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  copy(v: Vec3): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  clone(): Vec3 {
    return new Vec3(this.x, this.y, this.z);
  }

  copyFromFloats(x: number, y: number, z: number): this {
    return this.set(x, y, z);
  }

  toArray(arr: number[], offset: number): void {
    arr[offset] = this.x;
    arr[offset + 1] = this.y;
    arr[offset + 2] = this.z;
  }

  fromArray(arr: ArrayLike<number>, offset = 0): number {
    this.x = arr[offset];
    this.y = arr[offset + 1];
    this.z = arr[offset + 2];
    return 3;
  }

  add(v: Vec3): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }

  sub(v: Vec3): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }

  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }

  addScaled(v: Vec3, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }

  scaleVector(s: number, src: Vec3): this {
    this.x = src.x * s;
    this.y = src.y * s;
    this.z = src.z * s;
    return this;
  }

  /** this = a - b */
  subVectors(a: Vec3, b: Vec3): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }

  /** this = a + b */
  addVectors(a: Vec3, b: Vec3): this {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    this.z = a.z + b.z;
    return this;
  }

  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  copyNeg(v: Vec3): this {
    this.x = -v.x;
    this.y = -v.y;
    this.z = -v.z;
    return this;
  }

  dot(v: Vec3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  cross(v: Vec3): this {
    const x = this.y * v.z - this.z * v.y;
    const y = this.z * v.x - this.x * v.z;
    const z = this.x * v.y - this.y * v.x;
    return this.set(x, y, z);
  }

  /** this = a × b, then add this (used for ω × r + v relative velocity) */
  setCrossThenAdd(a: Vec3, b: Vec3, add: Vec3): this {
    this.x = a.y * b.z - a.z * b.y + add.x;
    this.y = a.z * b.x - a.x * b.z + add.y;
    this.z = a.x * b.y - a.y * b.x + add.z;
    return this;
  }

  /** this = a × b (allocation-free scratch form of the static helper) */
  setCrossVectors(a: Vec3, b: Vec3): this {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }

  static crossVectors(a: Vec3, b: Vec3): Vec3 {
    return new Vec3(
      a.y * b.z - a.z * b.y,
      a.z * b.x - a.x * b.z,
      a.x * b.y - a.y * b.x,
    );
  }

  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  length(): number {
    return Math.sqrt(this.lengthSq());
  }

  distanceTo(v: Vec3): number {
    const dx = this.x - v.x,
      dy = this.y - v.y,
      dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  distanceToSq(v: Vec3): number {
    const dx = this.x - v.x,
      dy = this.y - v.y,
      dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }

  normalize(): this {
    const l = this.length();
    if (l < EPSILON) return this.set(0, 0, 0);
    return this.scale(1 / l);
  }

  normalizeVector(v: Vec3): this {
    const l = v.length();
    if (l < EPSILON) return this.set(0, 0, 0);
    return this.scaleVector(1 / l, v);
  }

  almostEquals(v: Vec3, epsilon = EPSILON): boolean {
    return (
      Math.abs(this.x - v.x) <= epsilon &&
      Math.abs(this.y - v.y) <= epsilon &&
      Math.abs(this.z - v.z) <= epsilon
    );
  }

  equals(v: Vec3): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }

  /** pos + vel * t (linear extrapolation of the render state) */
  interpolate(pos: Vec3, vel: Vec3, t: number): this {
    this.x = pos.x + vel.x * t;
    this.y = pos.y + vel.y * t;
    this.z = pos.z + vel.z * t;
    return this;
  }

  copyPositionXYZ(x: number, y: number, z: number): this {
    return this.set(x, y, z);
  }
}
