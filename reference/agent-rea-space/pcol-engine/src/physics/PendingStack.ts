import { PHYS } from "./constants.js";
import type { Contact } from "./Contact.js";

/**
 * TOI-ordered pending-contact queue. Port of the bundle's pending stack:
 * - contacts due within the current step budget are popped from the tail
 *   (most urgent first) into the process list
 * - the first pop narrows the horizon to toi + tPrecision, grouping
 *   effectively-simultaneous impacts
 * - remaining entries get their toi shifted by the consumed time
 */
export class PendingContactStack {
  static TOISorter = (a: Contact, b: Contact): number => {
    const byToi = b.toi - a.toi;
    return byToi !== 0 ? byToi : b.penetration - a.penetration;
  };

  private stack1: Contact[] = [];
  private stack2: Contact[] = [];
  stack: Contact[];
  idleStack: Contact[];
  private orderDirty = false;

  constructor() {
    this.stack = this.stack1;
    this.idleStack = this.stack2;
  }

  get length(): number {
    return this.stack.length;
  }

  freeAll(): void {
    const stack = this.stack;
    for (let i = 0, n = stack.length; i !== n; ++i) stack[i].free();
    stack.length = 0;
    this.orderDirty = false;
  }

  add(contact: Contact): void {
    contact.markedAsKilled = false;
    this.orderDirty = true;
    this.stack.push(contact);
  }

  removeAllSS(): void {
    const src = this.stack;
    const dst = this.idleStack;
    let k = -1;
    for (let i = 0, n = src.length; i !== n; ++i) {
      const c = src[i];
      if (c.isSS) c.free();
      else dst[++k] = c;
    }
    src.length = 0;
    this.stack = dst;
    this.idleStack = src;
  }

  outdateAllSSWithId(id: number): void {
    const stack = this.stack;
    for (let i = 0, n = stack.length; i !== n; ++i) {
      const c = stack[i];
      if (c.isSS && (c.idi === id || c.idj === id)) c.markedAsKilled = true;
    }
  }

  resort(): void {
    this.orderDirty = false;
    const src = this.stack;
    const dst = this.idleStack;
    let k = -1;
    for (let i = 0, n = src.length; i !== n; ++i) {
      const c = src[i];
      if (c.isOutdated()) c.free();
      else dst[++k] = c;
    }
    src.length = 0;
    dst.sort(PendingContactStack.TOISorter);
    this.stack = dst;
    this.idleStack = src;
  }

  /** pops due contacts into `processList`, returns the consumed time */
  step2(totalTime: number, processList: Contact[]): number {
    const tp = PHYS.tPrecision;
    let horizon = totalTime;
    let first = true;

    if (this.orderDirty) {
      this.resort();
      const stack = this.stack;
      let kept = stack.length;
      for (let i = stack.length; i > 0; ) {
        const c = stack[--i];
        if (!(c.toi <= horizon)) break;
        processList.push(c);
        kept--;
        if (first) {
          first = false;
          horizon = Math.min(totalTime, c.toi + tp);
        }
      }
      stack.length = kept;
    } else {
      const stack = this.stack;
      let kept = stack.length;
      for (let i = stack.length; i > 0; ) {
        const c = stack[--i];
        if (c.isOutdated()) {
          c.free();
          kept--;
          continue;
        }
        if (!(c.toi <= horizon)) break;
        processList.push(c);
        kept--;
        if (first) {
          first = false;
          horizon = Math.min(totalTime, c.toi + tp);
        }
      }
      stack.length = kept;
    }

    const stack = this.stack;
    let consumed = totalTime;
    if (processList.length !== 0) consumed = processList[processList.length - 1].toi;
    if (consumed > 0) {
      for (let i = 0, n = stack.length; i !== n; ++i) {
        const c = stack[i];
        c.toi -= consumed;
        c.life += consumed;
      }
    }
    return consumed;
  }
}
