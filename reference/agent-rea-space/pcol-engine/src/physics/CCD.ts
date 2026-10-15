import { Vec3, EPSILON } from "../math/Vec3.js";
import { PHYS } from "./constants.js";
import type { PhysicsSphere } from "./PhysicsSphere.js";
import type { PolyGroup } from "./PolyGroup.js";
import type { MeshBody } from "./MeshBody.js";
import type { Islands } from "./Islands.js";
import type { Island } from "./Island.js";
import { ObjectPool } from "./ObjectPool.js";
import type { PendingContactStack } from "./PendingStack.js";
import type { SphereSphereContact, SpherePolyContact } from "./Contact.js";

// scratch vectors (module-level, matching the bundle's allocation-free hot path)
const S0 = new Vec3();
const S1 = new Vec3();
const S2 = new Vec3();
const S3 = new Vec3();
const S4 = new Vec3();
const S5 = new Vec3();
const CLOSEST_A = new Vec3();
const CLOSEST_B = new Vec3();
const PIP_VEC = new Vec3();

const POLY_CONTACTS: SpherePolyContact[] = [];

/**
 * Discrete + continuous collision detection. Port of the bundle's CCD module:
 * - `dcd*` (discrete) detect overlap right now and seed resting contacts
 * - `ccd*` (continuous) sweep to the time of impact within a budget
 * - `updateIsland` re-validates resting contacts after bodies moved
 * - `updateSSToi` / `updateSPToi` build the pending-contact queue for a body
 */
export const CCD = {
  initIslands(
    balls: PhysicsSphere[],
    meshBody: MeshBody,
    actings: Islands,
    ssPool: ObjectPool<SphereSphereContact>,
    spPool: ObjectPool<SpherePolyContact>,
  ): void {
    const groups = meshBody.groups;
    for (let h = 0, nBalls = balls.length; h !== nBalls; ++h) {
      const ballA = balls[h];
      if (!ballA.active) continue;
      let ss = ssPool.acquire();
      for (let d = h + 1; d < nBalls; ++d) {
        const ballB = balls[d];
        if (!ballB.active) continue;
        ss.resetWithBiBj(ballA, ballB);
        if (CCD.dcdSS(ss)) {
          actings.add(ss);
          ss.startResting();
          if (ss.impulseTransformDirty) ss.updateImpulseTransform();
          ss = ssPool.acquire();
        }
      }
      ss.free();
      let sp = spPool.acquire();
      for (let g = 0, nGroups = groups.length; g !== nGroups; ++g) {
        const polys = groups[g].polys;
        for (let p = 0, nPolys = polys.length; p !== nPolys; ++p) {
          sp.resetWithBiBj(ballA, polys[p] as never);
          if (CCD.dcdSP(sp)) {
            actings.add(sp);
            sp.startResting();
            if (sp.impulseTransformDirty) sp.updateImpulseTransform();
            sp = spPool.acquire();
          }
        }
      }
      sp.free();
    }
  },

  updateIslands(actings: Islands, force: boolean): void {
    let island = actings.entry;
    while (island) {
      const next = island.next;
      if (force || island.needsUpdate) CCD.updateIsland(island, actings);
      island = next;
    }
  },

  updateIsland(island: Island, actings: Islands): void {
    let contact = island.itemEntry;
    const dead: (SphereSphereContact | SpherePolyContact)[] = [];
    island.needsUpdate = false;
    while (contact) {
      if (contact.markedAsKilled) {
        dead.push(contact as SphereSphereContact | SpherePolyContact);
      } else if (contact.needsUpdateResting()) {
        if (contact.isSS) {
          const ss = contact as SphereSphereContact;
          if (!CCD.dcdSS(ss)) {
            ss.bi.predictionDirty = true;
            ss.bj!.predictionDirty = true;
            dead.push(ss);
          }
        } else {
          const sp = contact as SpherePolyContact;
          if (!CCD.dcdSP(sp)) {
            sp.bi.predictionDirty = true;
            dead.push(sp);
          }
        }
      }
      contact = contact.next;
    }
    if (dead.length !== 0) {
      for (let i = 0, n = dead.length; i !== n; ++i) {
        dead[i].stopResting();
        actings.remove(dead[i], true);
      }
      dead.length = 0;
    }
  },

  updateSSToi(
    ball: PhysicsSphere,
    balls: PhysicsSphere[],
    ssPool: ObjectPool<SphereSphereContact>,
    actings: Islands,
    skips: number[],
    toiBudget: number,
    pendings: PendingContactStack,
  ): void {
    let contact = ssPool.acquire();
    const uid = ball.uid;
    for (let i = 0, n = balls.length; i !== n; ++i) {
      const other = balls[i];
      if (
        !other.active ||
        other === ball ||
        (ball.collisionGroup & other.collisionMask) !== 0 ||
        (other.collisionGroup & ball.collisionMask) !== 0 ||
        skips.indexOf(other.uid) !== -1 ||
        actings.isResting(uid, other.uid)
      ) {
        continue;
      }
      if (CCD.ccdSS(ball, other, toiBudget, contact)) {
        pendings.add(contact);
        contact = ssPool.acquire();
      }
    }
    contact.free();
  },

  updateSPToi(
    ball: PhysicsSphere,
    meshBody: MeshBody,
    spPool: ObjectPool<SpherePolyContact>,
    actings: Islands,
    pendings: PendingContactStack,
  ): void {
    const groups: PolyGroup[] = meshBody.groups;
    const found = POLY_CONTACTS;
    let closest = Number.MAX_VALUE;
    for (let g = 0, nGroups = groups.length; g !== nGroups; ++g) {
      const t = CCD.dSPB(ball, groups[g], spPool, actings, closest, found);
      if (t < closest) closest = t;
    }
    const nFound = found.length;
    if (nFound === 0) return;
    if (closest !== Number.MAX_VALUE) {
      const limit = closest + PHYS.tPrecision;
      for (let i = 0; i !== nFound; ++i) {
        const c = found[i];
        if (c.toi <= limit) pendings.add(c);
        else c.free();
      }
    } else {
      for (let i = 0; i !== nFound; ++i) found[i].free();
    }
    found.length = 0;
  },

  /** sweeps one poly group; returns the closest TOI found (mutates `closestSoFar`) */
  dSPB(
    ball: PhysicsSphere,
    group: PolyGroup,
    spPool: ObjectPool<SpherePolyContact>,
    actings: Islands,
    closestSoFar: number,
    out: SpherePolyContact[],
  ): number {
    let contact = spPool.acquire();
    const tp = PHYS.tPrecision;
    let closest = closestSoFar;
    let budget = closest + tp;
    const uid = ball.uid;
    const polys = group.polys;
    for (let p = 0, n = polys.length; p !== n; ++p) {
      const poly = polys[p];
      if (actings.isResting(uid, poly.uid)) continue;
      if (CCD.ccdSP(ball, poly as never, budget, contact)) {
        out.push(contact);
        if (contact.toi < closest) {
          closest = contact.toi;
          budget = closest + tp;
        }
        contact = spPool.acquire();
      }
    }
    contact.free();
    return closest;
  },

  /** discrete sphere-sphere overlap; seeds a resting contact */
  dcdSS(contact: SphereSphereContact): boolean {
    const bi = contact.bi;
    const bj = contact.bj;
    const rI = bi.radius;
    const rJ = bj.radius;
    const distSq = bi.position.distanceToSq(bj.position);
    if (distSq - bi.radiusSq - bj.radiusSq - 2 * rI * rJ > EPSILON) return false;
    const dist = Math.sqrt(distSq);
    const n = S0;
    if (dist < EPSILON) n.set(0, 1, 0);
    else n.subVectors(bi.position, bj.position).scale(1 / dist);
    contact.resetRestingWithPeneNormal(0.5 * (dist - rI - rJ), n);
    return true;
  },

  /** discrete sphere-polygon overlap; seeds a resting contact */
  dcdSP(contact: SpherePolyContact): boolean {
    const bi = contact.bi;
    const poly = contact.bj;
    const pos = bi.position;
    const radius = bi.radius;
    const distFromPlane = poly.distanceFromPointToPlane(pos);
    const gap = distFromPlane - radius;
    if (gap > EPSILON || gap < EPSILON - 2 * radius) return false;
    if (CCD.pointInPolygon(poly.edges, poly.edgeXNormals, pos)) {
      if (poly.hasCustomNormalHandler) contact.resetRestingWithPeneCP(gap, pos);
      else contact.resetRestingWithPeneNormal(gap, poly.normal);
      return true;
    }
    const cp = S4;
    const distSq = CCD.closestPointOnEdges(poly.edges, pos, cp);
    if (distSq - bi.radiusSq > EPSILON) return false;
    contact.resetRestingWithPeneCP(Math.sqrt(distSq) - radius, cp);
    return true;
  },

  /** continuous sphere-sphere sweep; seeds a pending contact on impact */
  ccdSS(
    ballA: PhysicsSphere,
    ballB: PhysicsSphere,
    toiBudget: number,
    contact: SphereSphereContact,
  ): boolean {
    const offset = S3.subVectors(ballA.position, ballB.position);
    const relVel = S0.subVectors(ballA.v, ballB.v);
    if (relVel.dot(offset) > 0) return false;
    const rI = ballA.radius;
    const rJ = ballB.radius;
    const distSq = offset.lengthSq();
    const sumSq = ballA.radiusSq + ballB.radiusSq + 2 * rI * rJ;
    if (distSq < sumSq) {
      contact.resetPendingWithToiPene(ballA, ballB, 0, 0.5 * (Math.sqrt(distSq) - rI - rJ));
      return true;
    }
    const toi = CCD.pRaySphereToi(relVel, relVel.dot(relVel), offset, distSq, sumSq);
    if (toi < toiBudget) {
      contact.resetPendingWithToiPene(ballA, ballB, toi, 0);
      return true;
    }
    return false;
  },

  /** continuous sphere-polygon sweep; seeds a pending contact on impact */
  ccdSP(
    ball: PhysicsSphere,
    poly: SpherePolyContact["bj"],
    toiBudget: number,
    contact: SpherePolyContact,
  ): boolean {
    if ((ball.collisionMask & poly.collisionGroup) !== 0) return false;
    if (
      poly.bR !== 0 &&
      !CCD.rayIntersect(
        ball.position,
        ball.v,
        ball.vSq,
        poly.bCenter,
        ball.radiusSq + poly.bRSq + 2 * ball.radius * poly.bR,
      )
    ) {
      return false;
    }
    const distFromPlane = poly.distanceFromPointToPlane(ball.position);
    const radius = ball.radius;
    if (distFromPlane - radius >= -EPSILON) {
      const vn = ball.v.dot(poly.normal);
      if (vn >= 0) return false;
      return CCD.ccdSPFar(distFromPlane, ball, poly, vn, toiBudget, contact);
    }
    return distFromPlane > EPSILON - radius && CCD.ccdSPNear(distFromPlane, ball, poly, toiBudget, contact);
  },

  /** ball approaching the front face from outside the contact offset */
  ccdSPFar(
    distFromPlane: number,
    ball: PhysicsSphere,
    poly: SpherePolyContact["bj"],
    vn: number,
    toiBudget: number,
    contact: SpherePolyContact,
  ): boolean {
    const n = poly.normal;
    const v = ball.v;
    const pos = ball.position;
    const radius = ball.radius;
    const offset = S1.scaleVector(radius, n);
    let toi = (radius - distFromPlane) / vn;
    if (toi < EPSILON) toi = 0;
    if (toi > toiBudget) return false;
    const centerAtToi = S2.interpolate(pos, v, toi).sub(offset);
    if (CCD.pointInPolygon(poly.edges, poly.edgeXNormals, centerAtToi)) {
      if (poly.hasCustomNormalHandler) contact.resetPendingWithToiPeneCP(ball, poly, toi, 0, centerAtToi);
      else contact.resetPendingWithToiPeneNormal(ball, poly, toi, 0, n);
      return true;
    }
    const cp = S4;
    CCD.closestPointOnEdges(poly.edges, centerAtToi, cp);
    const backVel = S5.copyNeg(v);
    const toClosest = S3.subVectors(cp, pos);
    const toi2 = CCD.pRaySphereToi(backVel, ball.vSq, toClosest, toClosest.lengthSq(), ball.radiusSq);
    if (toi2 <= toiBudget && toi2 !== Number.MAX_VALUE) {
      contact.resetPendingWithToiPeneCP(ball, poly, toi2, 0, cp);
      return true;
    }
    return false;
  },

  /** ball center already within `radius` of the plane (or behind it) */
  ccdSPNear(
    distFromPlane: number,
    ball: PhysicsSphere,
    poly: SpherePolyContact["bj"],
    toiBudget: number,
    contact: SpherePolyContact,
  ): boolean {
    const pos = ball.position;
    const radius = ball.radius;
    const n = poly.normal;
    const edges = poly.edges;
    const offset = S1.scaleVector(radius, n);
    const centerOnPlane = S2.subVectors(pos, offset);
    if (CCD.pointInPolygon(edges, poly.edgeXNormals, centerOnPlane)) {
      if (poly.hasCustomNormalHandler) {
        contact.resetPendingWithToiPeneCP(ball, poly, 0, distFromPlane - radius, centerOnPlane);
      } else {
        contact.resetPendingWithToiPeneNormal(ball, poly, 0, distFromPlane - radius, n);
      }
      return true;
    }
    const cp = S4;
    CCD.closestPointOnEdges(edges, centerOnPlane, cp);
    const toClosest = S3.subVectors(cp, pos);
    const distSq = toClosest.lengthSq();
    const radiusSq = ball.radiusSq;
    if (distSq <= radiusSq) {
      contact.resetPendingWithToiPeneCP(ball, poly, 0, Math.sqrt(distSq) - radius, cp);
      return true;
    }
    const backVel = S5.copyNeg(ball.v);
    const toi = CCD.pRaySphereToi(backVel, ball.vSq, toClosest, distSq, radiusSq);
    if (toi <= toiBudget && toi !== Number.MAX_VALUE) {
      contact.resetPendingWithToiPeneCP(ball, poly, toi, 0, cp);
      return true;
    }
    return false;
  },

  pointInPolygon(edges: { va: Vec3 }[], edgeXNormals: Vec3[], point: Vec3): boolean {
    let side: boolean | null = null;
    const delta = PIP_VEC;
    for (let i = 0, n = edges.length; i !== n; ++i) {
      const edge = edges[i];
      delta.subVectors(point, edge.va);
      const d = edgeXNormals[i].dot(delta);
      if (!(side === null || (d > 0 && side === true) || (d <= 0 && side === false))) {
        return false;
      }
      if (side === null) side = d > 0;
    }
    return true;
  },

  rayIntersect(from: Vec3, dir: Vec3, dirSq: number, center: Vec3, sumSq: number): boolean {
    const offset = S3.subVectors(from, center);
    const b = offset.lengthSq() - sumSq;
    const proj = offset.dot(dir);
    if (b > 0 && proj > 0) return false;
    return proj * proj - b * dirSq >= 0;
  },

  /**
   * earliest-time ray/sphere intersection: |offset + dir*t|^2 = sumSq
   * returns Number.MAX_VALUE when the ray misses
   */
  pRaySphereToi(dir: Vec3, dirSq: number, offset: Vec3, offsetSq: number, sumSq: number): number {
    const proj = offset.dot(dir);
    const c = offsetSq - sumSq;
    if (c > 0 && proj > 0) return Number.MAX_VALUE;
    const disc = proj * proj - dirSq * c;
    if (disc <= 0) return Number.MAX_VALUE;
    let t = (-proj - Math.sqrt(disc)) / dirSq;
    if (t < EPSILON) t = 0;
    return t;
  },

  /** closest point on the edge loop to `point`; returns the squared distance */
  closestPointOnEdges(edges: { va: Vec3; vb: Vec3; vab: Vec3; abDotAb: number }[], point: Vec3, out: Vec3): number {
    let bestSq = Number.MAX_VALUE;
    const delta = CLOSEST_A;
    const proj = CLOSEST_B;
    for (let i = 0, n = edges.length; i !== n; ++i) {
      const edge = edges[i];
      delta.subVectors(point, edge.va);
      const t = delta.dot(edge.vab) / edge.abDotAb;
      const cand =
        t <= 0 ? edge.va : t >= 1 ? edge.vb : proj.scaleVector(t, edge.vab).add(edge.va);
      const dSq = cand.distanceToSq(point);
      if (bestSq > dSq) {
        bestSq = dSq;
        out.copy(cand);
      }
    }
    return bestSq;
  },
};
