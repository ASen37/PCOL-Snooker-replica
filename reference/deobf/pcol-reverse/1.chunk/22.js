const s = require("./12.js");
const n = require("./17.js");
const r = s.EPSILON;
const a = new s();
const o = new s();
class l {
  get label() {
    return this.idi + "->" + this.idj;
  }
  get penetration() {
    return this._penetration;
  }
  get normal() {
    if (this.normalDirty) {
      this.normalUpdateHandler();
    }
    return this._normal;
  }
  get bounceThreshold() {
    if (this.bounceThresholdDirty) {
      this.bounceThresholdDirty = false;
      this._bounceThreshold = l.gt.dot(this.normal);
    }
    return this._bounceThreshold;
  }
  get armI() {
    if (this.armDirty) {
      this.updateForceArm();
    }
    return this._armI;
  }
  get armLenI() {
    if (this.armDirty) {
      this.updateForceArm();
    }
    return this._armLenI;
  }
  get spaceTransformL2W() {
    if (this.spaceTransformDirty) {
      this.updateSpaceTransform();
    }
    return this._m_loc2Wor;
  }
  get spaceTransformW2L() {
    if (this.spaceTransformDirty) {
      this.updateSpaceTransform();
    }
    return this._m_wor2Loc;
  }
  get transformImp2LocVel() {
    if (this.impulseTransformDirty) {
      this.updateImpulseTransform();
    }
    return this._m_imp2LocVel;
  }
  get transformLocVel2Imp() {
    if (this.impulseTransformDirty) {
      this.updateImpulseTransform();
    }
    return this._m_locVel2Imp;
  }
  constructor(t, e) {
    this.__weakParent = t;
    this.poolIndex = t ? e : -1;
    this.inUse = false;
    this.next = null;
    this.prev = null;
    this.isSS = false;
    this.markedAsKilled = false;
    this.bi = null;
    this.bj = null;
    this.idi = NaN;
    this.idj = NaN;
    this.cdRoundI = NaN;
    this.restitution = 0;
    this.friction = 0;
    this.toi = 0;
    this.life = 0;
    this._penetration = 0;
    this.restingCheckPosI = new s(0, 0, 0);
    this.normalUpdateHandler = null;
    this.armDirty = false;
    this._armI = new s(0, 0, 0);
    this._armLenI = 0;
    this.bounceThresholdDirty = false;
    this._bounceThreshold = 0;
    this.relVelDirty = false;
    this._closeSpeed = 0;
    this.relativeVelW = new s();
    this.vChangedCountI = -1;
    this.spaceTransformDirty = false;
    this._m_loc2Wor = new n();
    this._m_wor2Loc = new n();
    this.impulseTransformDirty = false;
    this._m_locVel2Imp = new n();
    this._m_imp2LocVel = new n();
    this.m_imp2WorVel = new n();
    this.skewSymmetric = new n();
    this.normalDirty = false;
    this._normal = new s(0, 0, 0);
    this.rollingFriction = 0.013;
  }
  toString() {
    return this.label + ": {toi:" + this.toi + ", life:" + this.life + ", outdated:" + this.isOutdated() + ", isSS:" + this.isSS + "}";
  }
  free() {
    this.bi = null;
    this.bj = null;
    this.inUse = false;
    this.__weakParent.freeIndex(this.poolIndex);
  }
  dispose() {
    this.bi = null;
    this.bj = null;
    this.inUse = false;
    this.__weakParent = null;
  }
  activate() {
    this.inUse = true;
    this.life = 0;
    this.toi = Number.MAX_VALUE;
    this._penetration = 0;
    return this;
  }
  isOutdated() {
    return this.cdRoundI !== this.bi.cdRound || this.markedAsKilled;
  }
  startResting() {
    let t = this.bi;
    let e = this.bj;
    this.restingCheckPosI.copy(t.position);
    this.restitution = t.restitution > e.restitution ? e.restitution : t.restitution;
    this.friction = t.friction > e.friction ? t.friction : e.friction;
  }
  needsUpdateResting() {
    return !this.restingCheckPosI.almostEquals(this.bi.position);
  }
  resetRestingWithPeneNormal(t, e) {
    this._penetration = t > -r ? 0 : t;
    this.restingCheckPosI.copy(this.bi.position);
    this.normalDirty = false;
    if (!this._normal.almostEquals(e)) {
      this._normal.copy(e);
      this.markNormalRelatedDirty();
    }
  }
  stopResting() {
    this.bi.wakeUp();
  }
  resetWithBiBj(t, e) {
    if (this.bi !== t || this.bj !== e) {
      this.bi = t;
      this.idi = t.uid;
      this.bj = e;
      this.idj = e.uid;
      this.markObjectChanged();
    }
  }
  getCloseSpeed() {
    if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
      this.updateRelVelocity();
    }
    return this._closeSpeed;
  }
  getRelativeVelocity() {
    if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
      this.updateRelVelocity();
    }
    return this.relativeVelW;
  }
  updateRelVelocity() {
    this.vChangedCountI = this.bi.vChangedCount;
    this.relVelDirty = false;
    this.relativeVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
    this._closeSpeed = this.relativeVelW.dot(this.normal);
  }
  markNormalRelatedDirty() {
    this.bounceThresholdDirty = true;
    this.spaceTransformDirty = true;
    this.armDirty = true;
    this.relVelDirty = true;
    this.impulseTransformDirty = true;
  }
  markNormalDirty() {
    this.normalDirty = true;
    this.markNormalRelatedDirty();
  }
  markObjectChanged() {
    this.armDirty = true;
    this.relVelDirty = true;
    this.impulseTransformDirty = true;
  }
  updateForceArm() {
    this.armDirty = false;
    console.log("BaseContact.updateForceArm: Overwrite me!!!");
  }
  updateSpaceTransform() {
    this.spaceTransformDirty = false;
    let t = this.normal;
    if (Math.abs(t.x) > Math.abs(t.y)) {
      let e = 1 / Math.sqrt(t.z * t.z + t.x * t.x);
      a.x = t.z * e;
      a.y = 0;
      a.z = -t.x * e;
      o.x = t.y * a.z;
      o.y = t.z * a.x - t.x * a.z;
      o.z = -t.y * a.x;
    } else {
      let e = 1 / Math.sqrt(t.z * t.z + t.y * t.y);
      a.x = 0;
      a.y = -t.z * e;
      a.z = t.y * e;
      o.x = t.y * a.z - t.z * a.y;
      o.y = -t.x * a.z;
      o.z = t.x * a.y;
    }
    this._m_loc2Wor.setComponents(t, a, o);
    this._m_wor2Loc.setTranspose(this._m_loc2Wor);
  }
  updateImpulseTransform() {
    this.impulseTransformDirty = false;
    let t = this._m_imp2LocVel;
    let e = this.skewSymmetric.setSkewSymmetric(this.armI);
    let i = this.m_imp2WorVel.copy(e);
    i.multiply(this.bi.invInertia);
    i.multiply(e);
    i.multiplyScalar(-1);
    t.copy(this.spaceTransformW2L);
    t.multiply(i);
    t.multiply(this.spaceTransformL2W);
    t.addToDiagonal(this.bi.invMass);
    this._m_locVel2Imp.setInverse(t);
  }
}
l.gt = new s();
module.exports = l;