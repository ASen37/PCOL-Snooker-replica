const s = require("./13.js").Vec3;
const n = s.EPSILON;
const r = new class {
  constructor() {
    this._tmpSP = new s();
    this._tmpAB = new s();
    this._tmpSectionsSubCopy = [];
    this._tmpSectionsSubResults = [];
    this._tmpResults = [];
    this._tmpIndices = [];
  }
  sectionSub(t, e, i, s, r) {
    const a = n;
    if (s <= t || i >= e) {
      r[0] = t;
      r[1] = e;
      return 2;
    }
    let o = 0;
    if (i > t + a) {
      r[o++] = t;
      r[o++] = i;
    }
    if (e > s + a) {
      r[o++] = s;
      r[o++] = e;
    }
    return o;
  }
  sectionsSub(t, e, i) {
    let s = this._tmpSectionsSubCopy;
    let n = this._tmpSectionsSubResults;
    let r = t.length;
    for (let e = 0, i = r; e !== i; ++e) {
      s[e] = t[e];
    }
    t.length = 0;
    for (let a = 0, o = r / 2; a !== o; ++a) {
      let r = this.sectionSub(s[a * 2], s[a * 2 + 1], e, i, n);
      for (let e = 0; e < r; ++e) {
        t.push(n[e]);
      }
    }
  }
  findClosestTInSections(t, e) {
    let i = e.length;
    if (i === 0) {
      return t;
    }
    let s = 0;
    let n = false;
    while (s < i && t - e[s] >= 0) {
      n = !n;
      s++;
    }
    if (n) {
      return t;
    }
    if (s === 0) {
      return e[s];
    }
    if (s === i) {
      return e[s - 1];
    }
    {
      let i = e[s - 1];
      let n = e[s];
      if (t - i > n - t) {
        return n;
      } else {
        return i;
      }
    }
  }
  findCenterOfLongestInSections(t, e = 0) {
    let i = NaN;
    let s = t.length / 2;
    if (s === 0) {
      return i;
    }
    let n = 0;
    for (let r = 0; r !== s; ++r) {
      let s = t[r * 2];
      let a = t[r * 2 + 1];
      let o = a - s;
      if (o - n > e) {
        n = o;
        i = (s + a) / 2;
      }
    }
    return i;
  }
  intersectSphereRay(t, e, i, s, r) {
    const a = n;
    let o = this._tmpSP.subVectors(i, t);
    let l = o.dot(s);
    let h = o.dot(o) - e * e;
    if (h > 0 && l > 0) {
      return 0;
    }
    let c = l * l - h;
    if (c < -a) {
      return 0;
    }
    if (c > a) {
      let t = Math.sqrt(c);
      let e = -l - t;
      let i = -l + t;
      r[0] = e < 0 ? 0 : e;
      r[1] = i < 0 ? 0 : i;
      return 2;
    }
    r[0] = -l < 0 ? 0 : -l;
    return 1;
  }
  nIntersectSphereRay(t, e, i, s) {
    return this.intersectSphereRay(t, e, i, s, this._tmpResults);
  }
  intersectSphereAB(t, e, i, s, n) {
    let r = this._tmpAB.subVectors(s, i);
    let a = r.length();
    return this.intersectSphereADirLen(t, e, i, r.normalize(), a, n);
  }
  intersectSphereADirLen(t, e, i, s, n, r) {
    let a = this.intersectSphereRay(t, e, i, s, r);
    if (a === 0) {
      return 0;
    } else if (a === 1) {
      if (r[0] > n) {
        return 0;
      } else {
        return 1;
      }
    } else if (r[0] > n) {
      return 0;
    } else {
      if (r[1] > n) {
        r[1] = n;
      }
      return 2;
    }
  }
  nIntersectSphereADirLen(t, e, i, s, n) {
    return this.intersectSphereADirLen(t, e, i, s, n, this._tmpResults);
  }
  sectionsBallsAB(t, e, i, s, r, a, o) {
    const l = n;
    let h;
    let c = this._tmpAB.subVectors(r, s);
    let d = c.length();
    let u = this._tmpResults;
    let _ = this._tmpIndices;
    let p = 0;
    c.normalize();
    a[0] = 0;
    a[1] = d;
    a.length = 2;
    for (let n = 0, r = t.length; n !== r; ++n) {
      if ((h = t[n]) !== e && h.active) {
        let t = i + h.radius;
        if (this.intersectSphereADirLen(h.position, t, s, c, d, u) === 2 && u[1] - u[0] > l) {
          this.sectionsSub(a, u[0], u[1]);
          _[p++] = h.index;
        }
      }
    }
    if (a.length > 0) {
      return true;
    }
    if (o) {
      let e = this._tmpSP;
      let n = Number.MAX_VALUE;
      for (let r = 0, a = p; r !== a; ++r) {
        h = t[_[r]];
        e.subVectors(s, h.position);
        let a = i + h.radius - e.dot(o);
        if (a < n) {
          n = a;
        }
      }
      a[0] = n;
    }
    return false;
  }
}();
module.exports = r;