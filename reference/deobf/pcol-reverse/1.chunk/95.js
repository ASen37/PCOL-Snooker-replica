const s = require("./39.js");
require("./34.js");
const n = require("./21.js");
const r = require("./85.js");
const a = require("./12.js");
const o = () => {};
const l = function (t) {
  let e;
  let i;
  let s = this.predictionCtx;
  if (s.impactOccured || t.bj.ground) {
    return false;
  }
  if (t.idi === s._b1.uid) {
    e = t.bi;
    i = t.bj;
  } else {
    e = t.bj;
    i = t.bi;
  }
  this.meshBody = this.simplifiedMeshBody;
  s.onImpact(t.isSS ? i : null);
  let n = this.balls;
  for (let t = 0, s = n.length; t !== s; ++t) {
    if (n[t] != e && n[t] != i) {
      this.inactivateBall(n[t]);
    }
  }
  return true;
};
class h {
  constructor() {
    this.p0 = new a(0, 0, 0);
    this.p1 = new a(0, 0, 0);
    this.cue = new a(0, 0, 0);
    this.cueVSq = 0;
    this.impactV1 = new a(0, 0, 0);
    this.targetNumber = 0;
    this.p2 = new a(0, 0, 0);
    this.target = new a(0, 0, 0);
    this.targetVSq = 0;
    this._b1 = null;
    this._b2 = null;
    this.impactOccured = false;
    this.hasImpactTarget = false;
  }
  onPredictionStart(t) {
    this._b1 = t;
    this._b2 = null;
    this.impactOccured = false;
    this.hasImpactTarget = false;
    this.p0.copy(this._b1.position);
    this.cue.copy(this.p0);
  }
  onStepped() {
    let t = this.cue.distanceTo(this._b1.position);
    this.cue.copy(this._b1.position);
    return t;
  }
  onImpact(t) {
    this.impactOccured = true;
    this.p1.copy(this._b1.position);
    this._b1.collisionMask = 12;
    if (t) {
      this.hasImpactTarget = true;
      this._b2 = t;
      this.p2.copy(t.position);
      t.collisionMask = 12;
      this.targetNumber = t.number;
    }
  }
  onPredictionEnd() {
    this.cueVSq = this._b1.vSq;
    this._b1.collisionMask = 0;
    this._b1 = null;
    if (this._b2) {
      this.target.copy(this._b2.position);
      this.targetVSq = this._b2.vSq;
      this._b2.collisionMask = 0;
      this._b2 = null;
    }
  }
}
module.exports = class extends s {
  constructor() {
    super();
    this.predictionCtx = new h();
    this.predictorSolver = r.sharedInstance;
    this._serialData = s.makeSerialData();
    this.predictorCallback = l.bind(this);
    this.simplifiedMeshBody = null;
  }
  setMeshBody(t) {
    super.setMeshBody(t);
    this.originMeshBody = t;
    this.simplifiedMeshBody = t.slice("ground");
  }
  emptyMeshBody() {
    this.simplifiedMeshBody = null;
    this.originMeshBody = null;
    super.emptyMeshBody();
  }
  save() {
    this.serialize(this._serialData);
  }
  restore(t) {
    if (!this._environmentReady) {
      this._rebuildEnvironment();
    }
    if (t !== undefined) {
      s.copySerialDataAToB(t, this._serialData);
    }
    this.deserialize(this._serialData);
  }
  step(t) {
    let e = super.step(t);
    let i = this.balls;
    let s = this.accumulator;
    if (s > this._stepSize) {
      s = 0;
    }
    for (let t = 0, e = i.length; t !== e; ++t) {
      i[t].syncStates(s);
    }
    return e;
  }
  predict(t, e, i) {
    let s = this.touchPresolveHandler;
    let r = this.outOfBoundsHandler;
    let a = this.predictionCtx;
    let l = 0;
    let h = 0;
    this.solver = this.predictorSolver;
    this.touchPresolveHandler = o;
    this.outOfBoundsHandler = o;
    this.useStrictMode = false;
    this.predictorSolver.reset(this.predictorCallback);
    a.onPredictionStart(t);
    this.shoot(t, e);
    a.impactV1.copy(t.v);
    while (h < i && ++l < 70 && (this.predictorSolver.interrupt = false, this.internalStep(), h += a.onStepped(), a.impactOccured || a.impactV1.copy(t.v), !(t.getMotion() < 1)));
    this.meshBody = this.originMeshBody;
    this.touchPresolveHandler = s;
    this.outOfBoundsHandler = r;
    this.predictorSolver.reset(null);
    this.solver = n.sharedInstance;
    this.useStrictMode = true;
    a.onPredictionEnd();
    this.restore();
    return a;
  }
};