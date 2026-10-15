import { Vec3, EPSILON } from "../math/Vec3.js";
import type { Contact, SphereSphereContact } from "./Contact.js";
import type { Islands } from "./Islands.js";
import type { Island } from "./Island.js";

const REL_VEL = new Vec3();
const TARGET = new Vec3();
const IMPULSE = new Vec3();
const WORLD_IMPULSE = new Vec3();
const PENE_OFFSET = new Vec3();

/**
 * Sequential-impulse contact solver. Port of the bundle's solver singleton:
 * - per contact, solve in the local orthonormal frame (x = normal, y/z tangents)
 * - bounce target: if the close speed already satisfies the bounce threshold
 *   (gravity slop), just cancel it; otherwise apply restitution
 * - tangential impulses clamped to the Coulomb cone |ft| <= fn * friction
 * - rolling friction applied as a proportional angular impulse via rfPower
 * - island solved most-urgent-first up to maxIter, then penetration offsets
 */
export class Solver {
  static sharedInstance = new Solver();

  maxIter = 4;

  solveContact(contact: Contact): void {
    const invK = contact.transformLocVel2Imp;
    const l2w = contact.spaceTransformL2W;
    const relVel = REL_VEL;
    const bounceTarget = -1 - contact.restitution;
    l2w.transformTranspose(contact.getRelativeVelocity(), relVel);

    const normalTarget =
      relVel.x >= contact.bounceThreshold ? -relVel.x : bounceTarget * relVel.x;
    const target = TARGET.set(normalTarget, -relVel.y, -relVel.z);

    const impulse = IMPULSE;
    invK.transform(target, impulse);

    const tangentLen = Math.sqrt(impulse.y * impulse.y + impulse.z * impulse.z);
    let frictionLimit = impulse.x * contact.friction;
    if (tangentLen > frictionLimit) {
      const scale = frictionLimit / tangentLen;
      impulse.y *= scale;
      impulse.z *= scale;
    }

    const rfPower = impulse.x * contact.rollingFriction;
    const worldImpulse = WORLD_IMPULSE;
    l2w.transform(impulse, worldImpulse);
    contact.bi.applyImpulseAtPoint(worldImpulse, contact.armI, rfPower / contact.armLenI);
    if (contact.isSS) {
      const ss = contact as SphereSphereContact;
      worldImpulse.scale(-1);
      ss.bj.applyImpulseAtPoint(worldImpulse, ss.armJ, rfPower / ss.armLenJ);
    }
  }

  solveList(islands: Islands, force: boolean): void {
    let island = islands.entry;
    if (force) {
      while (island) {
        this.solveIsland(island);
        island = island.next;
      }
    } else {
      while (island) {
        if (island.dirty) this.solveIsland(island);
        island = island.next;
      }
    }
  }

  solveIsland(island: Island): void {
    island.dirty = false;
    for (let i = 0; i !== this.maxIter && !this.solveMostUrgentChildren(island); ++i);
    this.solveChildrenPene(island);
  }

  /** returns true when no contact below the close-speed threshold remains */
  protected solveMostUrgentChildren(island: Island): boolean {
    if (island.totalItems === 1) {
      const only = island.itemEntry!;
      if (only.getCloseSpeed() < -EPSILON) this.solveContact(only);
      return true;
    }
    for (let n = 0, total = island.totalItems; n !== total; ++n) {
      let best: Contact | null = null;
      let bestSpeed = 0;
      for (let c = island.itemEntry; c; c = c.next) {
        const speed = c.getCloseSpeed();
        if (speed < bestSpeed) {
          bestSpeed = speed;
          best = c;
        }
      }
      if (!(best && bestSpeed < -EPSILON)) return true;
      this.solveContact(best);
    }
    return false;
  }

  protected solveChildrenPene(island: Island): void {
    let contact = island.itemEntry;
    while (contact) {
      if (contact.penetration < -EPSILON) {
        const pene = contact.penetration;
        PENE_OFFSET.scaleVector(0.5 * -pene, contact.normal);
        contact.bi.addPeneOffset(pene, PENE_OFFSET);
        if (contact.isSS && contact.bj) {
          contact.bj.addPeneOffset(pene, PENE_OFFSET.scale(-1));
        }
      }
      contact = contact.next;
    }
  }
}
