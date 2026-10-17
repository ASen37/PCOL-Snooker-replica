const s = require("./18.js");
const n = require("./13.js").Vec3;
module.exports = class extends s {
  get geoCenter() {
    if (!this._geoCenter) {
      const t = this._ps.length;
      if (t === 0) {
        return null;
      }
      let e = new n();
      for (let i = 0, s = t; i !== s; ++i) {
        e.add(this._ps[i]);
      }
      this._geoCenter = e.scale(1 / t);
    }
    return this._geoCenter;
  }
  constructor() {
    super();
    this._ps = [];
    this._edgeXNormals = [];
    this._geoCenter = null;
  }
  resetWithAtomPolygon(t) {
    const e = t.edges;
    for (let t = 0, i = e.length; t !== i; ++t) {
      let i = this._ps[t];
      if (i) {
        i.copy(e[t].va);
      } else {
        this._ps[t] = e[t].va.clone();
      }
    }
    this._ps.length = e.length;
    if (this._ps.length < 3) {
      throw new Error("err polygon3d, ps count < 3: \"" + this._ps.length + "\"");
    }
    this.setWithPointNormal(this._ps[0], t.normal);
    for (let e = 0, i = t.edgeXNormals.length; e !== i; ++e) {
      if (this._edgeXNormals[e]) {
        this._edgeXNormals[e].copy(t.edgeXNormals[e]);
      } else {
        this._edgeXNormals[e] = t.edgeXNormals[e].clone();
      }
    }
    this._edgeXNormals.length = t.edgeXNormals.length;
    this._geoCenter = null;
  }
  projectionInside(t, e, i) {
    const n = this._ps;
    const r = this._edgeXNormals;
    let a;
    let o = null;
    let l = s.TmpV;
    for (var h = 0, c = n.length; h !== c; ++h) {
      l.set(t, e, i).sub(n[h]);
      a = r[h].dot(l);
      if (o !== null && (!(a > 0) || o !== true) && (!(a <= 0) || o !== false)) {
        return false;
      }
      if (o === null) {
        o = a > 0;
      }
    }
    return true;
  }
};