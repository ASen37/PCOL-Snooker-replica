import { Vec3 } from "../math/Vec3.js";
import { Plane } from "./Plane.js";

/**
 * Half-disc valid region (the "D" zone) on the table plane.
 * `arcDir` points from center toward the arc; diameterA/B are the two ends
 * of the straight diameter line, diameterDir = normal × arcDir.
 */
export class CircleArea extends Plane {
  private _center = new Vec3();
  private _radius = 0;
  private _arcDir = new Vec3();
  private _diameterA = new Vec3();
  private _diameterB = new Vec3();
  private _diameterDir = new Vec3();
  private _geoCenter: Vec3 | null = null;

  get radius(): number {
    return this._radius;
  }
  get center(): Vec3 {
    return this._center;
  }
  get arcDir(): Vec3 {
    return this._arcDir;
  }
  override get geoCenter(): Vec3 {
    return (
      this._geoCenter ||
      (this._geoCenter = this._center.clone().addScaled(this._arcDir, 0.5 * this._radius))
    );
  }
  get diameterDir(): Vec3 {
    return this._diameterDir;
  }
  get diameterA(): Vec3 {
    return this._diameterA;
  }
  get diameterB(): Vec3 {
    return this._diameterB;
  }

  resetWithCenterTopNormal(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    topNormal: Vec3,
  ): void {
    this._center.set(cx, cy, cz);
    this.setWithPointNormal(this._center, topNormal);
    this._arcDir.set(sx, sy, sz).sub(this._center);
    this._radius = this._arcDir.length();
    this._arcDir.normalize();
    this._diameterDir.setCrossVectors(topNormal, this._arcDir).normalize();
    this._diameterA.interpolate(this._center, this._diameterDir, -this._radius);
    this._diameterB.interpolate(this._center, this._diameterDir, this._radius);
    this._geoCenter = null;
  }

  override projectionInside(x: number, y: number, z: number): boolean {
    if (Plane.TmpV.set(x, y, z).sub(this._center).dot(this._arcDir) < 0) return false;
    const p = Plane.TmpV.set(x, y, z);
    const sd = this.signedDistance(p);
    return p.addScaled(this.normal, -sd).distanceToSq(this._center) <= this._radius * this._radius;
  }

  toString(): string {
    return `{c: ${this._center.toString()}, n: ${this.normal.toString()}, radius: ${this._radius}}`;
  }
}

/**
 * Convex polygonal valid region (full table play area), copied from a
 * collision polygon's edges. `projectionInside` tests the point against all
 * edge half-planes; all signs must agree.
 */
export class PolygonArea extends Plane {
  private _ps: Vec3[] = [];
  private _edgeXNormals: Vec3[] = [];
  private _geoCenter: Vec3 | null = null;

  constructor() {
    super();
  }

  override get geoCenter(): Vec3 | null {
    if (!this._geoCenter) {
      const n = this._ps.length;
      if (n === 0) return null;
      const c = new Vec3();
      for (let i = 0; i < n; i++) c.add(this._ps[i]);
      this._geoCenter = c.scale(1 / n);
    }
    return this._geoCenter;
  }

  resetWithAtomPolygon(poly: { edges: { va: Vec3 }[]; normal: Vec3; edgeXNormals: Vec3[] }): void {
    const edges = poly.edges;
    for (let i = 0; i < edges.length; i++) {
      const p = this._ps[i];
      if (p) p.copy(edges[i].va);
      else this._ps[i] = edges[i].va.clone();
    }
    this._ps.length = edges.length;
    if (this._ps.length < 3) throw new Error(`err polygon3d, ps count < 3: "${this._ps.length}"`);
    this.setWithPointNormal(this._ps[0], poly.normal);
    const exn = poly.edgeXNormals;
    for (let i = 0; i < exn.length; i++) {
      if (this._edgeXNormals[i]) this._edgeXNormals[i].copy(exn[i]);
      else this._edgeXNormals[i] = exn[i].clone();
    }
    this._edgeXNormals.length = exn.length;
    this._geoCenter = null;
  }

  override projectionInside(x: number, y: number, z: number): boolean {
    const ps = this._ps;
    const exn = this._edgeXNormals;
    let sign: boolean | null = null;
    const v = Plane.TmpV;
    for (let i = 0; i < ps.length; i++) {
      v.set(x, y, z).sub(ps[i]);
      const d = exn[i].dot(v);
      if (!(sign === null || (d > 0 && sign === true) || (d <= 0 && sign === false))) return false;
      if (sign === null) sign = d > 0;
    }
    return true;
  }
}
