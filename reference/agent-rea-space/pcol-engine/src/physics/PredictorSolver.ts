import { Vec3, EPSILON } from "../math/Vec3.js";
import { Solver } from "./Solver.js";
import type { Islands } from "./Islands.js";
import type { Island } from "./Island.js";
import type { Contact } from "./Contact.js";

/**
 * Solver used during guideline prediction: solving stops as soon as the
 * callback (first ball impact) reports true, so the prediction only
 * simulates up to the interesting moment.
 */
export class PredictorSolver extends Solver {
  static sharedInstance = new PredictorSolver();

  callback: ((c: Contact) => boolean) | null = null;
  interrupt = false;

  reset(callback: ((c: Contact) => boolean) | null): void {
    this.callback = callback;
    this.interrupt = false;
  }

  override solveList(islands: Islands, force: boolean): void {
    if (this.interrupt) return;
    let island = islands.entry;
    if (force) {
      while (island) {
        this.solveIsland(island);
        if (this.interrupt) return;
        island = island.next;
      }
    } else {
      while (island) {
        if (island.dirty) {
          this.solveIsland(island);
          if (this.interrupt) return;
        }
        island = island.next;
      }
    }
  }

  protected override solveMostUrgentChildren(island: Island): boolean {
    if (island.totalItems === 1) {
      const only = island.itemEntry!;
      if (only.getCloseSpeed() < -EPSILON) {
        this.solveContact(only);
        if (this.callback?.(only)) {
          this.interrupt = true;
          return true;
        }
      }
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
      if (this.callback?.(best)) {
        this.interrupt = true;
        return true;
      }
    }
    return false;
  }
}
