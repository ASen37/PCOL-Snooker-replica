import { Vec3 } from "../math/Vec3.js";
import { Edge } from "./Edge.js";
import { Polygon } from "./Polygon.js";
import { PolyGroup } from "./PolyGroup.js";

/** uv4pg polygon descriptor: vertex indices, plane normal, optional bounding sphere, flags */
export interface PolyData {
  i: number[];
  n: number[];
  s?: number[];
  f?: string[];
}

export interface UV4PGGroup {
  p: number[];
  q: PolyData[];
}

export type UV4PGData = Record<string, UV4PGGroup>;

const GROUP_ORDER: Record<string, number> = { ground: 0, side: 1, tunnel: 2 };
const GROUP_COLLISION: Record<string, number> = { ground: 2, side: 4, tunnel: 8 };

/**
 * Static collision world of the table. Port of the bundle's MeshBody:
 * groups sorted ground -> side -> tunnel, shared edges deduplicated per group,
 * `ground` flag selects the play-area polygon, lowestPosition gives the
 * out-of-bounds threshold for falling balls.
 */
export class MeshBody {
  groups: PolyGroup[] = [];
  nPolygons = 0;
  nEdges = 0;
  lowestPosition = new Vec3(0, Number.MAX_VALUE, 0);
  private groundPolygon: Polygon | null = null;
  readonly id: string;

  constructor(data: UV4PGData, id = "mb") {
    this.id = id;
    this.initData(data);
  }

  get ground(): Polygon {
    return this.groundPolygon!;
  }

  getGroupByName(name: string): PolyGroup | null {
    for (const g of this.groups) if (g.name === name) return g;
    return null;
  }

  /** shallow copy keeping only the named groups (used by the prediction world) */
  slice(name: string): MeshBody {
    const sliced = new MeshBody({}, `${this.id}:${name}`);
    sliced.groups = this.groups.filter((g) => g.name === name);
    for (const g of sliced.groups) {
      for (const p of g.polys) {
        if (p.ground) sliced.groundPolygon = p;
        sliced.nPolygons++;
      }
    }
    return sliced;
  }

  private initData(data: UV4PGData): void {
    const groups = this.groups;
    for (const name in data) {
      const group = new PolyGroup(name, this.dataToPolys(data[name]));
      group.setCollisionGroup(GROUP_COLLISION[name] || 1);
      for (const p of group.polys) p.applySurfaceProps();
      groups.push(group);
    }
    groups.sort((a, b) => (GROUP_ORDER[a.name] ?? 9) - (GROUP_ORDER[b.name] ?? 9));
  }

  private dataToPolys(groupData: UV4PGGroup): Polygon[] {
    const flat = groupData.p;
    const vertices: Vec3[] = [];
    for (let i = 0; i < flat.length / 3; i++) {
      vertices.push(new Vec3(flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]));
    }
    const out: Polygon[] = [];
    const edgeCache: Record<string, Edge> = {};
    for (const q of groupData.q) {
      if (q.i.length < 3) throw new Error("PolyGroup Error: invalid indices length");
      const polyEdges: Edge[] = [];
      for (let t = 0; t < q.i.length; t++) {
        const a = q.i[t];
        const b = q.i[(t + 1) % q.i.length];
        const key = `${a}-${b}`;
        const keyRev = `${b}-${a}`;
        if (edgeCache[key]) {
          polyEdges.push(edgeCache[key]);
        } else if (edgeCache[keyRev]) {
          polyEdges.push(edgeCache[keyRev].cloneReversed());
        } else {
          edgeCache[key] = new Edge(vertices[a], vertices[b]);
          this.nEdges++;
          polyEdges.push(edgeCache[key]);
        }
      }
      const poly = new Polygon(
        new Vec3(q.n[0], q.n[1], q.n[2]),
        polyEdges,
      );
      poly.uid = this.nPolygons++;
      if (q.s) {
        poly.setBoundingSphere(
          new Vec3(q.s[0], q.s[1], q.s[2]),
          q.s[3],
        );
      } else {
        poly.computeBoundingSphere();
      }
      if (q.f) for (const flag of q.f) (poly as unknown as Record<string, boolean>)[flag] = true;
      if (poly.ground) this.groundPolygon = poly;
      if (poly.centerPosition.y < this.lowestPosition.y) {
        this.lowestPosition.copy(poly.centerPosition);
      }
      out.push(poly);
    }
    return out;
  }
}
