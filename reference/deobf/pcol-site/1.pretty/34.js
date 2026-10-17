const s = require("./20.js");
const n = require("./12.js");
const r = require("./16.js").tPrecision;
const a = n.EPSILON;
const o = new n();
const l = new n();
const h = new n();
const c = new n();
const d = new n();
const u = new n();
const _ = new n();
const p = new n();
var f;
var g;
var m = [];
module.exports = {
  initIslands: function (t, e, i, s, n) {
    var r;
    var a;
    var o;
    var l = e.groups;
    for (var h = 0, c = t.length; h !== c; ++h) {
      if ((r = t[h]).active) {
        o = s.acquire();
        for (var d = h + 1, u = c; d < u; ++d) {
          if ((a = t[d]).active) {
            o.resetWithBiBj(r, a);
            if (this.dcdSS(o)) {
              i.add(o);
              o.startResting();
              if (o.impulseTransformDirty) {
                o.updateImpulseTransform();
              }
              o = s.acquire();
            }
          }
        }
        o.free();
        o = n.acquire();
        d = 0;
        u = l.length;
        for (; d !== u; ++d) {
          var _ = l[d].polys;
          for (var p = 0, f = _.length; p !== f; ++p) {
            o.resetWithBiBj(r, _[p]);
            if (this.dcdSP(o)) {
              i.add(o);
              o.startResting();
              if (o.impulseTransformDirty) {
                o.updateImpulseTransform();
              }
              o = n.acquire();
            }
          }
        }
        o.free();
      }
    }
  },
  updateIslands: function (t, e) {
    var i;
    var n = t.entry;
    s.startTick("island_update");
    if (e) {
      while (n) {
        i = n.next;
        this.updateIsland(n, t);
        n = i;
      }
    } else {
      while (n) {
        i = n.next;
        if (n.needsUpdate) {
          this.updateIsland(n, t);
        }
        n = i;
      }
    }
    s.stopTick("island_update");
  },
  updateIsland: function (t, e) {
    var i = t.itemEntry;
    var s = m;
    for (t.needsUpdate = false; i;) {
      if (i.markedAsKilled) {
        s.push(i);
      } else if (i.needsUpdateResting()) {
        if (i.isSS) {
          if (!this.dcdSS(i)) {
            i.bi.predictionDirty = true;
            i.bj.predictionDirty = true;
            s.push(i);
          }
        } else if (!this.dcdSP(i)) {
          i.bi.predictionDirty = true;
          s.push(i);
        }
      }
      i = i.next;
    }
    if (s.length !== 0) {
      for (var n = 0, r = s.length; n !== r; ++n) {
        (i = s[n]).stopResting();
        e.remove(i, true);
      }
      s.length = 0;
    }
  },
  updateSSToi: function (t, e, i, s, n, r, a) {
    var o;
    var l = i.acquire();
    var h = t.uid;
    for (var c = 0, d = e.length; c !== d; ++c) {
      if (!!(o = e[c]).active && o != t && !(t.collisionGroup & o.collisionMask) && !(o.collisionGroup & t.collisionMask) && n.indexOf(o.uid) === -1 && !s.isResting(h, o.uid)) {
        if (this.ccdSS(t, o, r, l)) {
          a.add(l);
          l = i.acquire();
        }
      }
    }
    l.free();
  },
  updateSPToi: function (t, e, i, s, n) {
    var a = e.groups;
    var o = m;
    var l = Number.MAX_VALUE;
    var h = 0;
    var c = null;
    for (var d = 0, u = a.length; d !== u; ++d) {
      if ((h = this.dSPB(t, a[d], i, s, l, o)) < l) {
        l = h;
      }
    }
    var _ = o.length;
    if (_ !== 0) {
      if (l !== Number.MAX_VALUE) {
        l += r;
        for (var p = 0; p != _; ++p) {
          if ((c = o[p]).toi <= l) {
            n.add(c);
          } else {
            c.free();
          }
        }
      } else {
        p = 0;
        for (var f = o.length; p != f; ++p) {
          o[p].free();
        }
      }
      o.length = 0;
    }
  },
  dSPB: function (t, e, i, n, a, o) {
    s.startTick("dSPB");
    var l;
    var h = e.polys;
    var c = i.acquire();
    var d = r;
    var u = a + d;
    var _ = t.uid;
    for (var p = 0, f = h.length; p !== f; ++p) {
      l = h[p];
      if (!n.isResting(_, l.uid)) {
        if (this.ccdSP(t, l, u, c)) {
          o.push(c);
          if (c.toi < a) {
            u = (a = c.toi) + d;
          }
          c = i.acquire();
        }
      }
    }
    c.free();
    s.stopTick("dSPB");
    return a;
  },
  dcdSS: function (t) {
    var e = t.bi;
    var i = t.bj;
    var s = e.radius;
    var n = i.radius;
    var r = a;
    var o = e.position.distanceToSq(i.position);
    if (o - e.radiusSq - i.radiusSq - s * 2 * n > r) {
      return false;
    }
    var l = Math.sqrt(o);
    var h = u;
    if (l < a) {
      h.set(0, 1, 0);
    } else {
      h.subVectors(e.position, i.position).scale(1 / l);
    }
    t.resetRestingWithPeneNormal((l - s - n) * 0.5, h);
    return true;
  },
  dcdSP: function (t) {
    var e = t.bi;
    var i = t.bj;
    var s = e.position;
    var n = e.radius;
    var r = i.edges;
    var o = i.distanceFromPointToPlane(s);
    var l = a;
    var h = o - n;
    if (h > l || h < l - n * 2) {
      return false;
    }
    if (this.pointInPolygon(r, i.edgeXNormals, s)) {
      if (i.hasCustomNormalHandler) {
        t.resetRestingWithPeneCP(h, s);
      } else {
        t.resetRestingWithPeneNormal(h, i.normal);
      }
      return true;
    }
    var c = _;
    var d = this.closestPointOnEdges(r, s, c);
    return !(d - e.radiusSq > l) && (t.resetRestingWithPeneCP(Math.sqrt(d) - n, c), true);
  },
  ccdSS: function (t, e, i, n) {
    s.startTick("ccdSS");
    var r = d.subVectors(t.position, e.position);
    var a = o.subVectors(t.v, e.v);
    if (a.dot(r) > 0) {
      s.stopTick("ccdSS");
      return false;
    }
    s.count("nCcdSS", 1);
    var l = t.radius;
    var h = e.radius;
    var c = t.radiusSq;
    var u = e.radiusSq;
    var _ = r.lengthSq();
    var p = c + u + l * 2 * h;
    if (_ < p) {
      n.resetPendingWithToiPene(t, e, 0, (Math.sqrt(_) - l - h) * 0.5);
      s.stopTick("ccdSS");
      return true;
    }
    var f = this.pRaySphereToi(a, a.dot(a), r, _, p);
    if (f < i) {
      n.resetPendingWithToiPene(t, e, f, 0);
      s.stopTick("ccdSS");
      return true;
    } else {
      s.stopTick("ccdSS");
      return false;
    }
  },
  ccdSP: function (t, e, i, s) {
    if (t.collisionMask & e.collisionGroup) {
      return false;
    }
    if (e.bR !== 0 && !this.rayIntersect(t.position, t.v, t.vSq, e.bCenter, t.radiusSq + e.bRSq + t.radius * 2 * e.bR)) {
      return false;
    }
    var n = e.distanceFromPointToPlane(t.position);
    var r = t.radius;
    var o = a;
    if (n - r >= -o) {
      var l = t.v.dot(e.normal);
      return !(l >= 0) && this.__ccdspFar(n, t, e, l, i, s);
    }
    return n > o - r && this.__ccdspNear(n, t, e, i, s);
  },
  __ccdspFar: function (t, e, i, n, r, o) {
    s.count("nCcdSP_Far", 1);
    s.startTick("ccdSP_Far");
    var u = i.normal;
    var p = e.v;
    var f = e.position;
    var g = e.radius;
    var m = i.edges;
    var y = l.scaleVector(g, u);
    var v = (g - t) / n;
    if (v < a) {
      v = 0;
    }
    if (v > r) {
      s.stopTick("ccdSP_Far");
      return false;
    }
    var b = h.interpolate(f, p, v).sub(y);
    if (this.pointInPolygon(m, i.edgeXNormals, b)) {
      if (i.hasCustomNormalHandler) {
        o.resetPendingWithToiPeneCP(e, i, v, 0, b);
      } else {
        o.resetPendingWithToiPeneNormal(e, i, v, 0, u);
      }
      s.stopTick("ccdSP_Far");
      return true;
    }
    var x = _;
    this.closestPointOnEdges(m, b, x);
    var S = c.copyNeg(p);
    var C = d.subVectors(x, f);
    if ((v = this.pRaySphereToi(S, e.vSq, C, C.lengthSq(), e.radiusSq)) <= r && v !== Number.MAX_VALUE) {
      o.resetPendingWithToiPeneCP(e, i, v, 0, x);
      s.stopTick("ccdSP_Far");
      return true;
    } else {
      s.stopTick("ccdSP_Far");
      return false;
    }
  },
  __ccdspNear: function (t, e, i, n, r) {
    s.count("nCcdSP_Near", 1);
    s.startTick("ccdSP_Near");
    var a = e.position;
    var o = e.radius;
    var u = i.normal;
    var p = i.edges;
    var f = l.scaleVector(o, u);
    var g = h.subVectors(a, f);
    if (this.pointInPolygon(p, i.edgeXNormals, g)) {
      if (i.hasCustomNormalHandler) {
        r.resetPendingWithToiPeneCP(e, i, 0, t - o, g);
      } else {
        r.resetPendingWithToiPeneNormal(e, i, 0, t - o, u);
      }
      s.stopTick("ccdSP_Near");
      return true;
    }
    var m = _;
    this.closestPointOnEdges(p, g, m);
    var y = d.subVectors(m, a);
    var v = y.lengthSq();
    var b = e.radiusSq;
    if (v <= b) {
      r.resetPendingWithToiPeneCP(e, i, 0, Math.sqrt(v) - o, m);
      s.stopTick("ccdSP_Near");
      return true;
    }
    var x = c.copyNeg(e.v);
    var S = this.pRaySphereToi(x, e.vSq, y, v, b);
    if (S <= n && S !== Number.MAX_VALUE) {
      r.resetPendingWithToiPeneCP(e, i, S, 0, m);
      s.stopTick("ccdSP_Near");
      return true;
    } else {
      s.stopTick("ccdSP_Near");
      return false;
    }
  },
  pointInPolygon: function (t, e, i) {
    var s;
    var n;
    var r = null;
    var a = p;
    for (var o = 0, l = t.length; o !== l; ++o) {
      s = t[o];
      a.subVectors(i, s.va);
      n = e[o].dot(a);
      if (r !== null && (!(n > 0) || r !== true) && (!(n <= 0) || r !== false)) {
        return false;
      }
      if (r === null) {
        r = n > 0;
      }
    }
    return true;
  },
  rayIntersect: function (t, e, i, s, n) {
    var r = d.subVectors(t, s);
    var a = r.lengthSq() - n;
    var o = r.dot(e);
    return (!(a > 0) || !(o > 0)) && o * o - a * i >= 0;
  },
  pRaySphereToi: function (t, e, i, s, n) {
    var r = i.dot(t);
    var o = s - n;
    if (o > 0 && r > 0) {
      return Number.MAX_VALUE;
    }
    var l = e;
    var h = r * r - l * o;
    if (h <= 0) {
      return Number.MAX_VALUE;
    }
    var c = (-r - Math.sqrt(h)) / l;
    if (c < a) {
      c = 0;
    }
    return c;
  },
  closestPointOnEdges: (f = new n(), g = new n(), function (t, e, i) {
    var s = null;
    var n = f;
    var r = g;
    var a = null;
    var o = 0;
    var l = Number.MAX_VALUE;
    var h = 0;
    for (var c = 0, d = t.length; c !== d; ++c) {
      s = t[c];
      n.subVectors(e, s.va);
      if (l > (h = (a = (o = n.dot(s.vab) / s.abDotAb) <= 0 ? s.va : o >= 1 ? s.vb : r.scaleVector(o, s.vab).add(s.va)).distanceToSq(e))) {
        l = h;
        i.copy(a);
      }
    }
    return l;
  })
};