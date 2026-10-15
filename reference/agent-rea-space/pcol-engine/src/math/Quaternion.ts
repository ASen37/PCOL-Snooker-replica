import { Vec3 } from "./Vec3.js";

/**
 * Quaternion. Port of the bundle's Quaternion module, including the
 * angular-velocity integrator used by the physics step and the
 * extrapolated render-state integrator.
 */
export class Quaternion {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
    public w = 1,
  ) {}

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  copy(q: Quaternion): this {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    return this;
  }

  clone(): Quaternion {
    return new Quaternion(this.x, this.y, this.z, this.w);
  }

  toArray(arr: number[], offset: number): void {
    arr[offset] = this.x;
    arr[offset + 1] = this.y;
    arr[offset + 2] = this.z;
    arr[offset + 3] = this.w;
  }

  fromArray(arr: ArrayLike<number>, offset = 0): number {
    this.x = arr[offset];
    this.y = arr[offset + 1];
    this.z = arr[offset + 2];
    this.w = arr[offset + 3];
    return 4;
  }

  setFromAngleAxis(axis: Vec3, angle: number): this {
    const s = Math.sin(angle / 2);
    this.w = Math.cos(angle / 2);
    this.x = axis.x * s;
    this.y = axis.y * s;
    this.z = axis.z * s;
    return this;
  }

  setFromEuler(x: number, y: number, z: number, order?: string): this {
    const cX = Math.cos(x / 2),
      cY = Math.cos(y / 2),
      cZ = Math.cos(z / 2),
      sX = Math.sin(x / 2),
      sY = Math.sin(y / 2),
      sZ = Math.sin(z / 2);
    switch (order) {
      case "YXZ":
        return this.set(
          sX * cY * cZ + cX * sY * sZ,
          cX * sY * cZ - sX * cY * sZ,
          cX * cY * sZ - sX * sY * cZ,
          cX * cY * cZ + sX * sY * sZ,
        );
      case "ZXY":
        return this.set(
          sX * cY * cZ - cX * sY * sZ,
          cX * sY * cZ + sX * cY * sZ,
          cX * cY * sZ + sX * sY * cZ,
          cX * cY * cZ - sX * sY * sZ,
        );
      case "ZYX":
        return this.set(
          sX * cY * cZ - cX * sY * sZ,
          cX * sY * cZ + sX * cY * sZ,
          cX * cY * sZ - sX * sY * cZ,
          cX * cY * cZ + sX * sY * sZ,
        );
      case "YZX":
        return this.set(
          sX * cY * cZ + cX * sY * sZ,
          cX * sY * cZ + sX * cY * sZ,
          cX * cY * sZ - sX * sY * cZ,
          cX * cY * cZ - sX * sY * sZ,
        );
      case "XZY":
        return this.set(
          sX * cY * cZ - cX * sY * sZ,
          cX * sY * cZ - sX * cY * sZ,
          cX * cY * sZ + sX * sY * cZ,
          cX * cY * cZ + sX * sY * sZ,
        );
      default: // XYZ
        return this.set(
          sX * cY * cZ + cX * sY * sZ,
          cX * sY * cZ - sX * cY * sZ,
          cX * cY * sZ + sX * sY * cZ,
          cX * cY * cZ - sX * sY * sZ,
        );
    }
  }

  normalize(): this {
    let l = Math.sqrt(
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w,
    );
    if (l === 0) return this.set(0, 0, 0, 1);
    l = 1 / l;
    this.x *= l;
    this.y *= l;
    this.z *= l;
    this.w *= l;
    return this;
  }

  /** q += 0.5 * (ω ⊗ q) * dt, normalized. */
  integrate(w: Vec3, dt: number): this {
    const half = dt * 0.5;
    const wx = w.x,
      wy = w.y,
      wz = w.z;
    const qw = this.w,
      qx = this.x,
      qy = this.y,
      qz = this.z;
    const nw = (-wx * qx - wy * qy - wz * qz) * half + qw;
    const nx = (wx * qw + wy * qz - wz * qy) * half + qx;
    const ny = (-wx * qz + wy * qw + wz * qx) * half + qy;
    const nz = (wx * qy - wy * qx + wz * qw) * half + qz;
    const inv = 1 / Math.sqrt(nw * nw + nx * nx + ny * ny + nz * nz);
    this.w = nw * inv;
    this.x = nx * inv;
    this.y = ny * inv;
    this.z = nz * inv;
    return this;
  }

  /** integration targeting an extrapolated render state: this = integrate(from, ω, t) */
  integrateQuad(from: Quaternion, w: Vec3, t: number): this {
    const half = t * 0.5;
    const wx = w.x,
      wy = w.y,
      wz = w.z;
    const qw = from.w,
      qx = from.x,
      qy = from.y,
      qz = from.z;
    const nw = (-wx * qx - wy * qy - wz * qz) * half + qw;
    const nx = (wx * qw + wy * qz - wz * qy) * half + qx;
    const ny = (-wx * qz + wy * qw + wz * qx) * half + qy;
    const nz = (wx * qy - wy * qx + wz * qw) * half + qz;
    const inv = 1 / Math.sqrt(nw * nw + nx * nx + ny * ny + nz * nz);
    this.w = nw * inv;
    this.x = nx * inv;
    this.y = ny * inv;
    this.z = nz * inv;
    return this;
  }

  slerpQuaternions(a: Quaternion, b: Quaternion, t: number): void {
    let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    let negate = false;
    if (dot < 0) {
      negate = true;
      dot = -dot;
    }
    let w0: number, w1: number;
    if (dot > 0.999999) {
      w0 = 1 - t;
      w1 = negate ? -t : t;
    } else {
      const theta = Math.acos(dot);
      const sinInv = 1 / Math.sin(theta);
      w0 = Math.sin((1 - t) * theta) * sinInv;
      w1 = negate ? -Math.sin(t * theta) * sinInv : Math.sin(t * theta) * sinInv;
    }
    this.x = w0 * a.x + w1 * b.x;
    this.y = w0 * a.y + w1 * b.y;
    this.z = w0 * a.z + w1 * b.z;
    this.w = w0 * a.w + w1 * b.w;
  }

  multiply(q: Quaternion): this {
    const ax = this.x,
      ay = this.y,
      az = this.z,
      aw = this.w;
    const bx = q.x,
      by = q.y,
      bz = q.z,
      bw = q.w;
    this.x = ax * bw + aw * bx + ay * bz - az * by;
    this.y = ay * bw + aw * by + az * bx - ax * bz;
    this.z = az * bw + aw * bz + ax * by - ay * bx;
    this.w = aw * bw - ax * bx - ay * by - az * bz;
    return this;
  }
}
