import { Vec3, EPSILON } from "../math/Vec3.js";

/**
 * Infinite plane `normal·p + d = 0`. Base of the rule-valid-region area
 * shapes (bundle module at 6078: the rules layer's Plane, distinct from the
 * physics Polygon).
 */
export class Plane {
  static TmpV = new Vec3();

  normal = new Vec3(0, 0, 0);
  d = 0;

  get geoCenter(): Vec3 | null {
    return null;
  }

  isZeroNormal(): boolean {
    const n = this.normal;
    return !(Math.abs(n.x) > EPSILON || Math.abs(n.y) > EPSILON || Math.abs(n.z) > EPSILON);
  }

  setWithPointNormal(p: Vec3, n: Vec3): this {
    this.normal.copy(n);
    this.d = -n.x * p.x - n.y * p.y - n.z * p.z;
    return this;
  }

  setWithPointAnd2Dirs(p: Vec3, dirA: Vec3, dirB: Vec3): this {
    const n = this.normal;
    n.copy(dirA).cross(dirB).normalize();
    this.d = -n.x * p.x - n.y * p.y - n.z * p.z;
    return this;
  }

  signedDistance(p: Vec3): number {
    const n = this.normal;
    return n.x * p.x + n.y * p.y + n.z * p.z + this.d;
  }

  /** nearest hit of ray (from, dir) with the plane, clamped to [0, maxDist] */
  intersectionWithRay(from: Vec3, dir: Vec3, out: Vec3, maxDist = 9999): boolean {
    const sd = this.signedDistance(from);
    let t = sd / -this.normal.dot(dir);
    if (t < -EPSILON || t > maxDist) return false;
    if (t < 0) t = 0;
    out.copy(from).addScaled(dir, t);
    return true;
  }

  projectionInside(_x?: number, _y?: number, _z?: number): boolean {
    return true;
  }
}
