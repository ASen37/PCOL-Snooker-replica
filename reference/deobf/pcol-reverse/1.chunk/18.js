const s = require("./13.js").Vec3;
const n = s.EPSILON;
class r {
  get geoCenter() {
    return null;
  }
  constructor() {
    this.normal = new s(0, 0, 0);
    this.d = 0;
  }
  isZeroNormal() {
    const t = n;
    const e = this.normal;
    return !(Math.abs(e.x) > t) && !(Math.abs(e.y) > t) && !(Math.abs(e.z) > t);
  }
  setWithPointNormal(t, e) {
    this.normal.copy(e);
    this.d = -e.x * t.x - e.y * t.y - e.z * t.z;
    return this;
  }
  setWithPointAnd2Dirs(t, e, i) {
    let s = this.normal;
    s.crossVectors(e, i).normalize();
    this.d = -s.x * t.x - s.y * t.y - s.z * t.z;
    return this;
  }
  setWithPoint(t, e, i) {
    let s = e.x - t.x;
    let n = e.y - t.y;
    let r = e.z - t.z;
    let a = i.x - t.x;
    let o = i.y - t.y;
    let l = i.z - t.z;
    let h = n * l - r * o;
    let c = r * a - s * l;
    let d = s * o - n * a;
    let u = Math.sqrt(h * h + c * c + d * d);
    let _ = u !== 0 ? 1 / u : 0;
    let p = this.normal;
    p.x = h * _;
    p.y = c * _;
    p.z = d * _;
    this.d = -(p.x * t.x + p.y * t.y + p.z * t.z);
    return this;
  }
  signedDistance(t) {
    let e = this.normal;
    return e.x * t.x + e.y * t.y + e.z * t.z + this.d;
  }
  intersectionWithRay(t, e, i, s = 9999) {
    const r = t;
    const a = e;
    const o = this.signedDistance(r);
    const l = n;
    let h = o / -this.normal.dot(a);
    return !(h < -l) && !(h > s) && (h < 0 && (h = 0), i.copy(r).addScaled(a, h), true);
  }
  projectionInside() {
    return true;
  }
}
r.TmpV = new s();
module.exports = r;