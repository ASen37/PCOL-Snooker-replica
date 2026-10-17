const s = require("./94.js");
const n = require("./38.js");
const r = require("./92.js");
const a = require("./37.js");
require("./36.js");
const o = require("./35.js");
const l = require("./22.js");
const h = require("./91.js");
const c = require("./16.js");
const d = require("./21.js");
const u = require("./34.js");
const _ = require("./20.js");
const p = require("./86.js");
const f = t => {};
const g = t => {};
module.exports = class {
  get stepSize() {
    return this._stepSize;
  }
  set stepSize(t) {
    if (this._stepSize !== t) {
      this._stepSize = t;
      o.minEnergy = Math.round(c.gravity.length() * t * (1 - Math.pow(o.baseSleepBias, t)) * 0.5 * 1000) / 1000;
      o.maxEnergy = o.minEnergy * 4.5;
      o.wakeUpEnergy = o.minEnergy * 1.4;
      l.gt.scaleVector(t * 2.3, c.gravity);
    }
  }
  get environmentReady() {
    return this._environmentReady;
  }
  get timestamp() {
    throw new Error("No more timestamp, use evolution");
  }
  get evolution() {
    return this._evolution;
  }
  constructor() {
    this.accumulator = 0;
    this.meshBody = null;
    this.balls = [];
    this.qCDSP = [];
    this.qCDSS = [];
    this.ssSkips = [];
    this.p2a = [];
    this.rechecks = [];
    this.nRechecks = 0;
    this.cActings = new s(44);
    this.cPendings = new h();
    this.spPool = new n("sp", r, 70);
    this.ssPool = new n("ss", a, 70);
    this._environmentReady = false;
    this.internalStep = this.__internalStep_error;
    this.nAwakened = 0;
    this.touchPresolveHandler = f;
    this.outOfBoundsHandler = g;
    this.useStrictMode = true;
    this.solver = d.sharedInstance;
    this.lowestBoundY = -Number.MAX_VALUE;
    this._maxSteps = 10;
    this.stepSize = 0.0167;
    this._evolution = 0;
  }
  static makeSerialData() {
    let t = Object.create(null);
    t.balls = [];
    t.mbid = "";
    t.evolution = 0;
    return t;
  }
  static copySerialDataAToB(t, e) {
    e.evolution = t.evolution;
    e.mbid = t.mbid;
    for (let i = 0, s = t.balls.length; i !== s; ++i) {
      e.balls[i] = t.balls[i];
    }
    e.balls.length = t.balls.length;
  }
  onTouchPresolve(t) {
    if (t !== undefined) {
      this.touchPresolveHandler = t;
    }
  }
  onOutOfBounds(t) {
    if (t !== undefined) {
      this.outOfBoundsHandler = t;
    }
  }
  clearCallbacks() {
    this.touchPresolveHandler = f;
    this.outOfBoundsHandler = g;
  }
  shoot(t, e) {
    this.tipContact ||= new p(0.15);
    this.tipContact.resetTip(t, e);
    this.solver.solveContact(this.tipContact);
    this.tipContact.free();
    t.wakeUp();
  }
  _breakEnvironment() {
    this._environmentReady = false;
    this.internalStep = this.__internalStep_error;
    this.cPendings.freeAll();
    this.cActings.freeAll();
    this.spPool.freeAll();
    this.ssPool.freeAll();
    this.qCDSP.length = 0;
    this.qCDSS.length = 0;
    this.ssSkips.length = 0;
    this.p2a.length = 0;
  }
  _rebuildEnvironment() {
    this._environmentReady = true;
    let t = this.balls;
    let e = this.meshBody.nPolygons;
    let i = e;
    for (let i = 0, s = t.length; i !== s; ++i) {
      t[i].uid = e++;
      c.setBallFrictionAndRestitution(t[i]);
    }
    this.cActings.resize(e, i);
    this.internalStep = this.__internalStep__;
  }
  emptyMeshBody() {
    if (this._environmentReady) {
      this._breakEnvironment();
    }
    this.meshBody = null;
  }
  emptyBalls() {
    if (this._environmentReady) {
      this._breakEnvironment();
    }
    for (let t = 0, e = this.balls.length; t !== e; ++t) {
      this.balls[t].dispose();
    }
    this.balls.length = 0;
  }
  reset() {
    let t = this.balls;
    let e = this.meshBody;
    if (this._environmentReady) {
      this.cPendings.freeAll();
      this.cActings.freeAll();
      this.spPool.freeAll();
      this.ssPool.freeAll();
      if (this.nRechecks !== 0) {
        throw new Error("logic error: nRechecks not zero when reset");
      }
    } else {
      this._rebuildEnvironment();
    }
    u.initIslands(t, e, this.cActings, this.ssPool, this.spPool);
    this._evolution++;
  }
  serialize(t) {
    if (!this._environmentReady) {
      throw new Error("serialize should be called after environmentReady");
    }
    t.balls.length = 0;
    const e = this.balls;
    for (let i = 0, s = e.length; i !== s; ++i) {
      e[i].serialize(t.balls);
    }
    t.evolution = this._evolution;
    t.mbid = this.meshBody.id;
    return t;
  }
  deserialize(t) {
    if (!this._environmentReady) {
      throw new Error("deserialize should be called after environmentReady");
    }
    if (t.mbid !== this.meshBody.id) {
      throw new Error("deserialize data error: mbid not match: " + t.mbid + ", " + this.meshBody.id);
    }
    const e = this.balls;
    this.nAwakened = 0;
    let i = 0;
    for (let s = 0, n = e.length; s !== n; ++s) {
      i = e[s].deserialize(t.balls, i);
      if (e[s].active && !e[s].asleep) {
        this.nAwakened++;
      }
    }
    this.reset();
    this._evolution = t.evolution;
  }
  addBall(t) {
    if (this._environmentReady) {
      throw new Error("addBall after environmentReady");
    }
    this.balls.push(t);
  }
  setMeshBody(t) {
    if (this._environmentReady) {
      throw new Error("setMeshBody after environmentReady");
    }
    this.meshBody = t;
    this.lowestBoundY = t.lowestPosition.y;
  }
  inactivateBall(t) {
    if (!t.active) {
      return;
    }
    let e = t.uid;
    t.active = false;
    this.cActings.removeAllContactsWithId(e);
    let i;
    let s = this.cPendings.stack;
    for (let t = 0, n = s.length; t !== n; ++t) {
      if ((i = s[t]).idi === e || i.idj === e) {
        i.markedAsKilled = true;
      }
    }
  }
  step(t) {
    _.clear();
    _.startTick("step");
    let e = this._stepSize;
    let i = this._maxSteps;
    let s = 0;
    for (this.accumulator += t; this.accumulator >= e && s < i;) {
      this.accumulator -= e;
      s++;
      this.internalStep();
    }
    if (s === 0) {
      this.nAwakened = 0;
      let t = this.balls;
      for (let e = 0, i = t.length; e !== i; ++e) {
        if (t[e].active && !t[e].asleep) {
          this.nAwakened++;
        }
      }
    }
    _.count("nSteps", s);
    _.count("nIslands", this.cActings.nIslands);
    _.count("nPendings", this.cPendings.length);
    _.count("nAwakened", this.nAwakened);
    _.stopTick("step");
    _.end();
    return s * e;
  }
  markRecheck(t) {
    this.nRechecks++;
    this.rechecks.push(t);
  }
  flushRechecks(t, e) {
    let i;
    let s = this.rechecks;
    let n = this.cPendings;
    let r = u;
    for (let a = 0, o = s.length; a !== o; ++a) {
      if ((i = s[a]).isOutdated()) {
        i.free();
      } else if (i.isSS) {
        if (!i.bi.active || !i.bj.active || t.indexOf(i.bi) !== -1 || t.indexOf(i.bj) !== -1 || i.bi.vState === 0 && i.bj.vState === 0 || !r.ccdSS(i.bi, i.bj, e, i)) {
          i.free();
          continue;
        }
        n.add(i);
      } else if (i.bi.active && i.bi.vState !== 0 && r.ccdSP(i.bi, i.bj, Number.MAX_VALUE, i)) {
        n.add(i);
      } else {
        i.free();
      }
    }
    s.length = 0;
    this.nRechecks = 0;
  }
  __internalStep_error() {
    throw new Error("Reset should be called explicitly before any simulation start");
  }
  __internalStep__() {
    let t = this.balls;
    let e = this.cActings;
    let i = this.cPendings;
    let s = u;
    let n = this.solver;
    let r = this.ssPool;
    let a = this.spPool;
    let l = this.p2a;
    let h = this.qCDSP;
    let d = this.qCDSS;
    let p = this.ssSkips;
    let f = c.islandUpdMinDisSq;
    let g = o.vStates.ZERO;
    let m = o.vStates.SLOWER;
    let y = null;
    let v = null;
    let b = this.useStrictMode;
    let x = 0;
    let S = 0;
    let C = 0;
    let I = 0;
    let T = this._stepSize;
    _.count("internalStep", 1);
    this._evolution++;
    if (b) {
      i.removeAllSS();
    } else {
      g = m;
    }
    s.updateIslands(e, true);
    for (let e = 0, i = t.length; e !== i; ++e) {
      if (t[e].active) {
        t[e].predVelocities(T);
      }
    }
    n.solveList(e, true);
    for (let e = 0, i = t.length; e !== i; ++e) {
      if ((y = t[e]).active) {
        if (y.vState > m) {
          y.cdRound++;
          h.push(y);
          d.push(y);
        } else if (y.vState > g) {
          d.push(y);
        }
      }
    }
    while (x < T || h.length) {
      S = T - x;
      C = b ? S : Number.MAX_VALUE;
      if (++I > 100) {
        throw new Error("Loop overflow: " + I);
      }
      _.count("iteration", 1);
      if (h.length !== 0) {
        for (let t = 0, n = h.length; t < n; ++t) {
          s.updateSPToi(h[t], this.meshBody, a, e, i);
        }
        h.length = 0;
      }
      if (this.nRechecks) {
        this.flushRechecks(d, C);
      }
      if (d.length !== 0) {
        for (let n = 0, a = d.length; n < a; ++n) {
          s.updateSSToi(d[n], t, r, e, p, C, i);
          p.push(d[n].uid);
        }
        d.length = 0;
        p.length = 0;
      }
      _.startTick("pending_step");
      S = i.step2(S, l);
      _.stopTick("pending_step");
      if (l.length === 0) {
        this.nAwakened = 0;
        let e = this.lowestBoundY;
        for (let i = 0, s = t.length; i !== s; ++i) {
          if (t[i].active) {
            if (!t[i].step(S)) {
              this.nAwakened++;
            }
            if (t[i].position.y < e) {
              this.inactivateBall(t[i]);
              this.outOfBoundsHandler(t[i]);
            }
          }
        }
        if (this.nAwakened === 0) {
          i.freeAll();
          this.accumulator = 0;
        }
        break;
      }
      if (S > 0) {
        x += S;
        this.nAwakened = 0;
        for (let e = 0, i = t.length; e !== i; ++e) {
          if (t[e].active && !t[e].step(S)) {
            this.nAwakened++;
          }
        }
        for (let t = 0, i = l.length; t !== i; ++t) {
          if ((v = l[t]).bi.steppedLenSq > f) {
            e.markReupdate(v.idi);
          }
          if (v.isSS && v.bj.steppedLenSq > f) {
            e.markReupdate(v.idj);
          }
        }
        s.updateIslands(e, false);
        for (let e = 0, i = t.length; e !== i; ++e) {
          if ((y = t[e]).active && y.predictionDirty) {
            t[e].predVelocities(T - x);
          }
        }
      }
      for (let t = 0, i = l.length; t !== i; ++t) {
        if (!(v = l[t]).bi.active || v.isSS && !v.bj.active) {
          v.free();
        } else if (v.life === 0) {
          e.add(v);
          v.startResting();
          this.touchPresolveHandler(v);
        } else {
          this.markRecheck(v);
        }
      }
      l.length = 0;
      n.solveList(e, false);
      for (let e = 0, s = t.length; e !== s; ++e) {
        if ((y = t[e]).active) {
          if (y.vState > m) {
            y.cdRound++;
            h.push(y);
            d.push(y);
          } else if (y.vState > g) {
            i.outdateAllSSWithId(y.uid);
            d.push(y);
          }
        }
      }
    }
  }
};