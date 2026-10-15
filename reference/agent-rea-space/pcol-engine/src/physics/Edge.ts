import { Vec3 } from "../math/Vec3.js";

/** Shared directed edge of a collision polygon. */
export class Edge {
  va: Vec3;
  vb: Vec3;
  vab: Vec3;
  abDotAb: number;

  constructor(va: Vec3, vb: Vec3) {
    this.va = va;
    this.vb = vb;
    this.vab = new Vec3().subVectors(vb, va);
    this.abDotAb = this.vab.dot(this.vab);
  }

  cloneReversed(): Edge {
    return new Edge(this.vb.clone(), this.va.clone());
  }
}
