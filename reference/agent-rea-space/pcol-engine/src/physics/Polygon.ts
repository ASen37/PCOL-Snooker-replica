import { Vec3, EPSILON } from "../math/Vec3.js";
import { Edge } from "./Edge.js";
import { setPolyFrictionAndRestitution } from "./constants.js";

/**
 * Convex planar collision polygon. Port of the bundle's polygon:
 * - `end` flag marks the bottom of a pocket tunnel (ball contact => potted)
 * - `tunnel` flag marks a pocket throat (PREPOT event)
 * - restitution flags: sidehard / sidesoft / pocket / ground
 * - optional bounding sphere used to early-out CCD ray tests
 */
export class Polygon {
  uid = -1;
  normal: Vec3;
  edges: Edge[];
  edgeXNormals: Vec3[] = [];

  centerPosition = new Vec3();
  ground = false;
  sidehard = false;
  sidesoft = false;
  pocket = false;
  end = false;
  tunnel = false;
  hasCustomNormalHandler = false;
  /** installed by table-cloth normal-map systems (rendering aid); core port leaves it unset */
  customNormalHandler: ((contactPoint: Vec3, out: Vec3) => void) | null = null;

  collisionGroup = 1;
  restitution = 0.5;
  friction = 0.15;

  bCenter = new Vec3();
  bR = 0;
  bRSq = 0;

  private _size: Vec3 | null = null;

  /** AABB extents of the edge vertices (lazy; geometry never mutates) */
  get size(): Vec3 {
    if (!this._size) {
      let minX = Number.MAX_VALUE,
        minY = Number.MAX_VALUE,
        minZ = Number.MAX_VALUE,
        maxX = -Number.MAX_VALUE,
        maxY = -Number.MAX_VALUE,
        maxZ = -Number.MAX_VALUE;
      for (const e of this.edges) {
        const v = e.va;
        if (minX > v.x) minX = v.x;
        if (maxX < v.x) maxX = v.x;
        if (minY > v.y) minY = v.y;
        if (maxY < v.y) maxY = v.y;
        if (minZ > v.z) minZ = v.z;
        if (maxZ < v.z) maxZ = v.z;
      }
      this._size = new Vec3(maxX - minX, maxY - minY, maxZ - minZ);
    }
    return this._size;
  }

  constructor(normal: Vec3, edges: Edge[]) {
    this.normal = normal;
    this.edges = edges;
    this.build();
  }

  static fromVertices(normal: Vec3, vertices: Vec3[]): Polygon {
    const edges: Edge[] = [];
    const n = vertices.length;
    for (let i = 0; i < n; i++) {
      edges.push(new Edge(vertices[i], vertices[(i + 1) % n]));
    }
    return new Polygon(normal, edges);
  }

  private build(): void {
    const edges = this.edges;
    let cx = 0,
      cy = 0,
      cz = 0;
    for (const e of edges) {
      this.edgeXNormals.push(Vec3.crossVectors(e.vab, this.normal).normalize());
      cx += e.va.x;
      cy += e.va.y;
      cz += e.va.z;
    }
    const n = edges.length;
    this.centerPosition.set(cx / n, cy / n, cz / n);
  }

  /** applies restitution flags + friction, called once by MeshBody.initData */
  applySurfaceProps(): void {
    setPolyFrictionAndRestitution(this);
  }

  setBoundingSphere(center: Vec3, radius: number): void {
    this.bCenter.copy(center);
    this.bR = radius;
    this.bRSq = radius * radius;
  }

  computeBoundingSphere(): void {
    let maxR = 0;
    for (const e of this.edges) {
      const r = e.va.distanceTo(this.centerPosition);
      if (r > maxR) maxR = r;
    }
    this.setBoundingSphere(this.centerPosition.clone(), maxR);
  }

  /** signed distance from point to the polygon plane (along +normal) */
  distanceFromPointToPlane(p: Vec3): number {
    const d = new Vec3().subVectors(p, this.edges[0].va);
    return d.dot(this.normal);
  }

  toStringShort(): string {
    return `poly#${this.uid} n(${this.normal.x.toFixed(2)},${this.normal.y.toFixed(2)},${this.normal.z.toFixed(2)}) v(${this.edges.length})`;
  }
}

export { EPSILON };
