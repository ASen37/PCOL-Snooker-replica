const s = require("./12.js");
const n = require("./83.js");
const r = require("./82.js");
const a = require("./81.js");
const o = {
  ground: 0,
  side: 1,
  tunnel: 2
};
const l = {
  ground: 2,
  side: 4,
  tunnel: 8
};
module.exports = class {
  get ground() {
    return this._groundPolygon;
  }
  constructor(t) {
    this.groups = [];
    this._groundPolygon = null;
    this.lowestPosition = new s(0, Number.MAX_VALUE, 0);
    this.initData(t);
  }
  getGroupByName(t) {
    let e = this.groups;
    for (let i = 0, s = e.length; i !== s; ++i) {
      if (e[i].name === t) {
        return e[i];
      }
    }
    return null;
  }
  getPolygonByID(t) {
    let e = this.groups;
    for (let i = 0, s = e.length; i !== s; ++i) {
      let s = e[i].getPolygonByID(t);
      if (s) {
        return s;
      }
    }
    return null;
  }
  slice(t) {
    let e = [];
    let i = this.groups;
    for (let s = 0, n = i.length; s !== n; ++s) {
      if (i[s].name === t) {
        e.push(i[s]);
      }
    }
    let s = Object.create(null);
    s.groups = e;
    return s;
  }
  initData(t) {
    let e = this.groups;
    this.nPolygons = 0;
    this.nEdges = 0;
    for (let i in t) {
      let s = new a(i, this.dataToPolys(t[i]));
      s.setCollisionGroup(l[i] || 1);
      s.setPolyFrictionAndRestitution();
      e.push(s);
    }
    e.sort(function (t, e) {
      return o[t.name] - o[e.name];
    });
  }
  dataToPolys(t) {
    let e = t.p;
    let i = [];
    for (let t = 0, n = e.length / 3; t !== n; ++t) {
      i.push(new s(e[t * 3], e[t * 3 + 1], e[t * 3 + 2]));
    }
    let a;
    let o;
    let l = t.q;
    let h = [];
    let c = {};
    for (let t = 0, e = l.length; t !== e; ++t) {
      let e = l[t];
      let d = e.i;
      if (d.length < 3) {
        throw new Error("PolyGroup Error: invalid indices length" + d.length);
      }
      let u;
      let _;
      let p = [];
      for (let t = 0, e = d.length; t !== e; ++t) {
        if (c[u = (a = d[t]) + "-" + (o = d[(t + 1) % e])]) {
          p.push(c[u]);
        } else if (c[_ = o + "-" + a]) {
          p.push(c[_].cloneReversed());
        } else {
          c[u] = new n(i[a], i[o]);
          this.nEdges++;
          p.push(c[u]);
        }
      }
      let f = new r(new s(e.n[0], e.n[1], e.n[2]), p);
      if (e.uv) {
        f.uv = e.uv;
      }
      f.uid = this.nPolygons++;
      if (e.s) {
        f.setBoundingSphere(new s(e.s[0], e.s[1], e.s[2]), e.s[3]);
      }
      let g = e.f;
      if (g) {
        for (let t = 0, e = g.length; t !== e; ++t) {
          f[g[t]] = true;
        }
      }
      if (f.ground) {
        this._groundPolygon = f;
      }
      if (f.centerPosition.y < this.lowestPosition.y) {
        this.lowestPosition.copy(f.centerPosition);
      }
      h.push(f);
    }
    i.length = 0;
    i = null;
    return h;
  }
  log() {
    let t = this.groups;
    let e = "";
    for (let i = 0, s = t.length; i !== s; ++i) {
      e = e.concat(t[i].name + "\n");
      for (let s = 0, n = t[i].polys.length; s !== n; ++s) {
        e = e.concat("\t" + s + ": " + t[i].polys[s].toStringShort() + "\n");
      }
    }
    console.log(e);
  }
};