const s = require("./21.js");
const n = require("./12.js").EPSILON;
class r extends s {
  constructor() {
    super();
    this.callback = null;
    this.interrupt = false;
  }
  reset(t) {
    this.callback = t;
  }
  solveList(t, e) {
    if (this.interrupt) {
      return;
    }
    let i = t.entry;
    if (e) {
      while (i) {
        this.solveIsland(i);
        if (this.interrupt) {
          return;
        }
        i = i.next;
      }
    } else {
      while (i) {
        if (i.dirty && (this.solveIsland(i), this.interrupt)) {
          return;
        }
        i = i.next;
      }
    }
  }
  solveIsland(t) {
    t.dirty = false;
    for (let e = 0, i = this.maxIter; e !== i && !this._solveMostUrgentChildren(t); ++e);
    this._sloveChildrenPene(t);
  }
  _solveMostUrgentChildren(t) {
    const e = n;
    let i;
    let s;
    let r;
    let a;
    if (t.totalItems === 1) {
      return !((i = t.itemEntry).getCloseSpeed() < -e) || !(this.solveContact(i), this.callback(i)) || (this.interrupt = true, true);
    }
    for (let n = 0, o = t.totalItems; n !== o; ++n) {
      i = t.itemEntry;
      s = 0;
      a = null;
      while (i) {
        if ((r = i.getCloseSpeed()) < s) {
          s = r;
          a = i;
        }
        i = i.next;
      }
      if (!a || !(s < -e)) {
        return true;
      }
      this.solveContact(a);
      if (this.callback(a)) {
        this.interrupt = true;
        return true;
      }
    }
    return false;
  }
}
r.sharedInstance = new r();
module.exports = r;