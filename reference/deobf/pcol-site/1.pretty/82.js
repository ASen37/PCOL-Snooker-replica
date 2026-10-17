const s = require("./12.js");
module.exports = class {
  get label() {
    return this.uid + ": ground:" + !!this.ground + ", sidesoft:" + !!this.sidesoft + ", sidehard:" + !!this.sidehard + ", tunnel:" + !!this.tunnel + ", pocket:" + !!this.pocket;
  }
  get size() {
    if (!this._size) {
      let t = Number.MAX_VALUE;
      let e = 0;
      let i = Number.MAX_VALUE;
      let n = 0;
      let r = Number.MAX_VALUE;
      let a = 0;
      let o = this.edges;
      for (let s = 0, l = o.length; s !== l; ++s) {
        let l = o[s].va;
        if (t > l.x) {
          t = l.x;
        }
        if (e < l.x) {
          e = l.x;
        }
        if (i > l.y) {
          i = l.y;
        }
        if (n < l.y) {
          n = l.y;
        }
        if (r > l.z) {
          r = l.z;
        }
        if (a < l.z) {
          a = l.z;
        }
      }
      this._size = new s(e - t, n - i, a - r);
    }
    return this._size;
  }
  constructor(t, e) {
    this.ground = false;
    this.sidesoft = false;
    this.sidehard = false;
    this.pocket = false;
    this.tunnel = false;
    this.end = false;
    this.uid = -1;
    this.normal = t;
    this.edges = e;
    this.edgeXNormals = [];
    let i = 0;
    let n = 0;
    let r = 0;
    let a = this.edges.length;
    for (let t = 0, e = a; t !== e; ++t) {
      this.edgeXNormals[t] = new s();
      this.edgeXNormals[t].crossVectors(this.edges[t].vab, this.normal);
      i += this.edges[t].va.x;
      n += this.edges[t].va.y;
      r += this.edges[t].va.z;
    }
    this.centerPosition = new s(i / a, n / a, r / a);
    this.a = this.normal.x;
    this.b = this.normal.y;
    this.c = this.normal.z;
    this.d = -this.normal.dot(this.edges[0].va);
    this.bCenter = null;
    this.bR = 0;
    this.bRSq = 0;
    this.restitution = 0;
    this.friction = 0;
    this.collisionGroup = 1;
    this.uv = null;
    this._size = null;
  }
  toString() {
    return this.a + "x + " + this.b + "y + " + this.c + "z + " + this.d + " = 0,restitution:" + this.restitution + ",bCenter: " + this.bCenter + ",bR:" + this.bR;
  }
  toStringShort() {
    var t = "uid: " + this.uid;
    if (this.ground) {
      t = t.concat(", ground");
    }
    if (this.sidesoft) {
      t = t.concat(", sidesoft");
    }
    if (this.sidehard) {
      t = t.concat(", sidehard");
    }
    if (this.pocket) {
      t = t.concat(", pocket");
    }
    if (this.tunnel) {
      t = t.concat(", tunnel");
    }
    if (this.end) {
      t = t.concat(", end");
    }
    return t = t.concat(", restitution: " + this.restitution + ", friction: " + this.friction + ", cg: " + this.collisionGroup);
  }
  setBoundingSphere(t, e) {
    this.bCenter = t;
    this.bR = e;
    this.bRSq = e * e;
  }
  distanceFromPointToPlane(t) {
    return this.a * t.x + this.b * t.y + this.c * t.z + this.d;
  }
  dispose() {
    this.normal = null;
    this.edges = null;
    this.edgeXNormals = null;
    this.bCenter = null;
    this.bR = 0;
  }
};