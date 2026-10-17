const s = require("./20.js");
const n = require("./12.js");
const r = n.EPSILON;
const a = new n();
const o = new n();
const l = new n();
const h = new n();
const c = new n();
class d {
  constructor() {
    this.maxIter = 4;
  }
  solveContact(t) {
    let e = t.transformLocVel2Imp;
    let i = t.spaceTransformL2W;
    let s = a;
    let n = -1 - t.restitution;
    i.transformTranspose(t.getRelativeVelocity(), s);
    let r = s.x >= t.bounceThreshold ? -s.x : n * s.x;
    let c = o.set(r, -s.y, -s.z);
    let d = l;
    let u = h;
    e.transform(c, d);
    let _ = Math.sqrt(d.y * d.y + d.z * d.z);
    let p = d.x * t.friction;
    if (_ > p) {
      let t = p / _;
      d.y *= t;
      d.z *= t;
    }
    p = d.x * t.rollingFriction;
    i.transform(d, u);
    t.bi.applyImpulseAtPoint(u, t.armI, p / t.armLenI);
    if (t.isSS) {
      u.scale(-1);
      t.bj.applyImpulseAtPoint(u, t.armJ, p / t.armLenJ);
    }
  }
  solveList(t, e) {
    s.startTick("solve");
    let i = t.entry;
    if (e) {
      while (i) {
        this.solveIsland(i);
        i = i.next;
      }
    } else {
      while (i) {
        if (i.dirty) {
          this.solveIsland(i);
        }
        i = i.next;
      }
    }
    s.stopTick("solve");
  }
  solveIsland(t) {
    t.dirty = false;
    for (let e = 0, i = this.maxIter; e !== i && !this._solveMostUrgentChildren(t); ++e);
    this._sloveChildrenPene(t);
  }
  _solveMostUrgentChildren(t) {
    const e = r;
    let i;
    let n;
    let a;
    let o;
    if (t.totalItems === 1) {
      if ((i = t.itemEntry).getCloseSpeed() < -e) {
        this.solveContact(i);
        s.count("nSolvedCts", 1);
      }
      return true;
    }
    for (let r = 0, l = t.totalItems; r !== l; ++r) {
      i = t.itemEntry;
      n = 0;
      o = null;
      while (i) {
        if ((a = i.getCloseSpeed()) < n) {
          n = a;
          o = i;
        }
        i = i.next;
      }
      if (!o || !(n < -e)) {
        return true;
      }
      this.solveContact(o);
      s.count("nSolvedCts", 1);
    }
    return false;
  }
  _sloveChildrenPene(t) {
    const e = r;
    let i = t.itemEntry;
    let s = c;
    while (i) {
      if (i.penetration < -e) {
        let t = i.penetration;
        s.scaleVector(-t * 0.5, i.normal);
        i.bi.addPeneOffset(t, s);
        if (i.isSS) {
          i.bj.addPeneOffset(t, s.scale(-1));
        }
      }
      i = i.next;
    }
  }
}
d.sharedInstance = new d();
module.exports = d;