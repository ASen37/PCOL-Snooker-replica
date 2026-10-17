const s = require("./30.js").FoulCode;
const n = require("./53.js");
const r = require("./29.js");
const a = require("./51.js");
const o = require("./32.js");
const l = require("./13.js").Vec3;
const h = Object.create(null);
h.RED = 2;
h.YELLOW = 4;
h.BLACK = 128;
h.COLOR_ALL = 252;
module.exports = class extends n {
  get validRegionGeoCenter() {
    return this._dArea.geoCenter;
  }
  constructor() {
    super();
    this._dArea = new a();
    this._tmpArray = [];
    this._tmpOccupiedSpots = [];
    this._tmpSections = [];
    this._tmpA = new l();
    this._tmpB = new l();
    this._respotColorBallsSortHandler = (t, e) => t.number - e.number;
  }
  syncAreaWithSimulator(t) {
    if (this._sceneId !== t.sceneId) {
      this._sceneId = t.sceneId;
      const e = r[this._sceneId].dArea;
      const i = t.ground;
      this._playArea.resetWithAtomPolygon(i);
      this._dArea.resetWithCenterTopNormal(e.cx, i.centerPosition.y, e.cz, e.sx, i.centerPosition.y, e.sz, i.normal);
    }
  }
  intersectionRayValidRegionPlane(t, e, i) {
    return this._dArea.intersectionWithRay(t, e, i, 10);
  }
  projectionInSideValidRegion(t, e, i) {
    return this._dArea.projectionInside(t, e, i);
  }
  resetGContext(t) {
    t.inHand = 2;
    t.ballOn = h.RED;
  }
  checkResult(t, e, i) {
    const n = e.result;
    i.score = 0;
    i.foulCode = 0;
    let r = 0;
    let a = e.getBallAtIndex(n.firstKissIndex).number;
    if (t.ballOn === this.sysReservedBallOn) {
      this._liveRespot(n.pottedIndices, n.outOfBoundsIndices, e);
      t.inHand = 1;
      return;
    }
    let o = 0;
    let l = 0;
    if (t.ballOn === h.COLOR_ALL) {
      if (a <= 1) {
        i.foulCode |= a === 0 ? s.MISS_TARGET : s.ILLEGAL_FIRST_HIT;
        o = -7;
      } else {
        l = a;
      }
    } else if (Math.pow(2, a) !== t.ballOn) {
      i.foulCode |= a === 0 ? s.MISS_TARGET : s.ILLEGAL_FIRST_HIT;
      o = Math.min(-a, -Math.log2(t.ballOn), -4);
    } else {
      l = a;
    }
    let c = n.outOfBoundsIndices;
    let d = 0;
    for (let t = 0, n = c.length; t !== n; ++t) {
      let n = e.getBallAtIndex(c[t]).number;
      d = Math.min(d, -n, -l, -4);
      i.foulCode |= s.OFF_TABLE;
    }
    let u = n.pottedIndices;
    let _ = 0;
    for (let t = 0, n = u.length; t !== n; ++t) {
      let n = e.getBallAtIndex(u[t]).number;
      if (n !== 0 && n === l) {
        r += n;
      } else {
        _ = Math.min(_, -n, -l, -4);
        i.foulCode |= n === 0 ? s.POTTING_CUE_BALL : s.ILLEGAL_POTTING;
      }
    }
    let p = Math.min(o, d, _);
    i.score = p === 0 ? r : p;
    t.inHand = 0;
    if (t.ballOn === h.BLACK && i.score !== 0) {
      t.ballOn = 0;
    } else {
      if (i.score <= 0 || t.ballOn === h.RED || t.ballOn === h.COLOR_ALL) {
        if (!e.getBallAtIndex(0).active) {
          t.inHand = 2;
        }
        this._liveRespot(n.pottedIndices, n.outOfBoundsIndices, e);
      }
      if (i.score > 0) {
        if (t.ballOn === h.RED) {
          t.ballOn = h.COLOR_ALL;
        } else if (t.ballOn === h.COLOR_ALL) {
          t.ballOn = this._nActiveReds(e) === 0 ? h.YELLOW : h.RED;
        } else {
          t.ballOn = t.ballOn << 1;
        }
      } else if (t.ballOn === h.RED || t.ballOn === h.COLOR_ALL) {
        t.ballOn = this._nActiveReds(e) === 0 ? h.YELLOW : h.RED;
      }
    }
  }
  _liveRespot(t, e, i) {
    const s = this._tmpArray;
    let n;
    let r = false;
    for (let e = 0, a = t.length; e !== a; ++e) {
      if ((n = i.getBallAtIndex(t[e])).number > 1) {
        s.push(n);
      } else if (n.number === 0) {
        r = true;
      }
    }
    for (let t = 0, a = e.length; t !== a; ++t) {
      if ((n = i.getBallAtIndex(e[t])).number > 1) {
        s.push(n);
      } else if (n.number === 0) {
        r = true;
      }
    }
    if (s.length !== 0) {
      this._liveRespotColorBalls(s, i);
      s.length = 0;
    }
    if (r) {
      this._liveRespotCueBall(i);
    }
  }
  _nActiveReds(t) {
    const e = t.getBalls();
    let i = 0;
    for (let t = 0, s = e.length; t !== s; ++t) {
      if (e[t].number === 1 && e[t].active) {
        i++;
      }
    }
    return i;
  }
  _liveRespotColorBalls(t, e) {
    const i = e.ballRadius * 1.05;
    const s = this._tmpOccupiedSpots;
    let n;
    s.length = 0;
    for (let r = t.length - 1; r >= 0; --r) {
      n = t[r];
      if (!e.touchBalls(n.index, n.spot, i)) {
        t.splice(r, 1);
        e.respotIndexDefault(n.index);
      }
      s[n.number] = 1;
    }
    if (t.length === 0) {
      return;
    }
    t.sort(this._respotColorBallsSortHandler);
    let r = e.getBalls();
    for (let a = r.length - 1; a >= 0 && !((n = r[a]).number < 2); --a) {
      let r = t[t.length - 1].index;
      if (!s[n.number] && !e.touchBalls(r, n.spot, i) && (e.resetBallPosition(t.pop(), n.spot), t.length === 0)) {
        return;
      }
    }
    let a = e.ground;
    let h = this._tmpA;
    let c = this._tmpB;
    let d = this._tmpSections;
    let u = l.UNIT_Z;
    for (let s = t.length - 1; s >= 0; --s) {
      let l = (n = t[s]).spot;
      h.set(a.centerPosition.x - a.size.x / 2 + i, l.y, l.z);
      c.set(a.centerPosition.x + a.size.x / 2 - i, l.y, l.z);
      let _ = 10;
      while (_ > 0 && !o.sectionsBallsAB(r, n, i, h, c, d, u)) {
        h.addScaled(u, d[0]);
        c.addScaled(u, d[0]);
        _--;
      }
      if (_ > 0) {
        let t = o.findClosestTInSections(l.x - h.x, d);
        e.resetBallXYZ(n, h.x + t, h.y, h.z);
      } else {
        e.resetBallPosition(n, n.spot);
      }
    }
  }
  _liveRespotCueBall(t) {
    const e = t.ballRadius * 1.05;
    const i = t.getBallAtIndex(0);
    if (!t.touchBalls(0, i.spot, e)) {
      return t.respotIndexDefault(0);
    }
    let s = t.getBalls();
    let n = this._dArea;
    let r = this._tmpA.copy(n.diameterA);
    let a = this._tmpB.copy(n.diameterB);
    let l = this._tmpSections;
    let h = 0;
    let c = n.radius;
    r.y = i.spot.y;
    a.y = i.spot.y;
    while (!o.sectionsBallsAB(s, i, e, r, a, l, n.arcDir)) {
      if ((h += l[0]) > c) {
        t.respotIndexDefault(0);
        return;
      }
      let e = c - Math.sqrt(c * c - h * h);
      r.addScaled(n.arcDir, l[0]).addScaled(n.diameterDir, e);
      a.addScaled(n.arcDir, l[0]).addScaled(n.diameterDir, -e);
    }
    let d = o.findCenterOfLongestInSections(l);
    t.resetBallPosition(i, r.addScaled(n.diameterDir, d));
  }
};