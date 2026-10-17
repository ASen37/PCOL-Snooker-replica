const s = require("./12.js");
const n = s.EPSILON;
function r(t) {
  const e = t.width;
  const i = t.height;
  let s = [];
  for (let n = i - 1; n >= 0; --n) {
    let i = n * e;
    let r = new Float32Array(e * 3);
    for (let s = 0; s < e; ++s) {
      let e = (i + s) * 4;
      let n = t.data[e];
      let a = t.data[e + 1];
      let o = t.data[e + 2];
      r[s * 3] = (n / 255 - 0.5) * 2;
      r[s * 3 + 1] = (o / 255 - 0.5) * 2;
      r[s * 3 + 2] = -(a / 255 - 0.5) * 2;
    }
    s.push(r);
  }
  this.array2D = s;
  this.maxRow = e - 1;
  this.maxLine = i - 1;
}
r.prototype.getNormalByUV = function (t, e, i) {
  let s = Math.floor(e * this.maxLine);
  let n = Math.floor(t * this.maxRow) * 3;
  let r = this.array2D;
  i.set(r[s][n], r[s][n + 1], r[s][n + 2]);
};
const a = function (t) {
  if (t.edges.length !== 4) {
    throw new Error("validateUV4Poly Error: error edge count: " + t.edges.length);
  }
  if (!t.uv) {
    throw new Error("validateUV4Poly Error: uv not found for poly: " + t.uid);
  }
  if (t.uv.length !== 8) {
    throw new Error("validateUV4Poly Error: error uv count: " + t.uv.length);
  }
  return true;
};
const o = function (t) {
  const e = n;
  let i = t.edges;
  let r = null;
  let a = null;
  let o = 0;
  for (let s = 0, n = i.length; s !== n; ++s) {
    let l = i[s].vab;
    if (Math.abs(l.y) <= e && t.edgeXNormals[s].y > e) {
      o = s;
      r = i[s];
      a = s === n - 1 ? i[0] : i[s + 1];
      break;
    }
  }
  if (!r) {
    throw new Error("setUVLonLat Error: No right edge found for poly: " + t.uid);
  }
  let l = r.va.distanceTo(r.vb);
  let h = a.va.distanceTo(a.vb);
  t.lonLatOrigin = r.va;
  t.lonDir = new s().normalizeVector(r.vab);
  t.lon = l;
  t.lat = h;
  t.u0 = t.uv[o * 2];
  t.v0 = t.uv[o * 2 + 1];
  o = o === 3 ? 0 : o + 1;
  t.uChange = t.uv[o * 2] - t.u0;
  o = o === 3 ? 0 : o + 1;
  t.vChange = t.uv[o * 2 + 1] - t.v0;
};
const l = function () {
  let t = new s();
  return function (e, i) {
    let s = this.lonLatOrigin;
    t.subVectors(e, s);
    let n = t.dot(this.lonDir);
    let r = this.u0 + n / this.lon * this.uChange;
    let a = this.v0 + (e.y - s.y) / this.lat * this.vChange;
    if (r > 1) {
      r = 1;
    } else if (r < 0) {
      r = 0;
    }
    if (a > 1) {
      a = 1;
    } else if (a < 0) {
      a = 0;
    }
    this.nTable.getNormalByUV(r, a, i);
  };
}();
module.exports = {
  createNTableWithImgData: function (t) {
    return new r(t);
  },
  extendPolyGroup: function (t, e) {
    let i = t.polys;
    for (let t = 0, s = i.length; t !== s; ++t) {
      let s = i[t];
      a(s);
      o(s);
      s.nTable = e;
      s.hasCustomNormalHandler = true;
      s.customNormalHandler = l.bind(s);
    }
  }
};