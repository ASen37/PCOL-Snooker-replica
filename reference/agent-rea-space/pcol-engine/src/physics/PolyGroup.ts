import { Polygon } from "./Polygon.js";

/** Named group of collision polygons: "ground" | "side" | "tunnel". */
export class PolyGroup {
  polys: Polygon[];

  constructor(
    readonly name: string,
    polys: Polygon[],
  ) {
    this.polys = polys;
  }

  setCollisionGroup(group: number): void {
    for (const p of this.polys) p.collisionGroup = group;
  }

  getPolygonByID(id: number): Polygon | null {
    for (const p of this.polys) if (p.uid === id) return p;
    return null;
  }
}
