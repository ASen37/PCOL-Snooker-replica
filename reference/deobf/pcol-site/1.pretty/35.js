const s = require("./12.js");
const n = require("./17.js");
const r = require("./23.js");
const a = require("./16.js");
const o = s.EPSILON;
const l = a.gravity;
const h = new s();
const c = ["uid", "active", "acc", "cdRound", "v", "vProp_dir", "vProp_sq", "vProp_dirty", "vChangedCount", "vProp0_dir", "vProp0_sq", "__vState", "__vStateDirty", "w", "wProp_sq", "wProp_dirty", "position", "orientation", "predictionDirty", "steppedLenSq", "canSleep", "asleep", "energy"];
class d {
  get wSq() {
    if (this.wProp_dirty) {
      this.wProp_dirty = false;
      this.wProp_sq = this.w.lengthSq();
    }
    return this.wProp_sq;
  }
  get vDir() {
    if (this.vProp_dirty) {
      this.updateVProps();
    }
    return this.vProp_dir;
  }
  get vSq() {
    if (this.vProp_dirty) {
      this.updateVProps();
    }
    return this.vProp_sq;
  }
  get vState() {
    if (this.__vStateDirty) {
      this.updateVState();
    }
    return this.__vState;
  }
  constructor(t, e, i, o, h, c, u) {
    this.uid = -1;
    this.active = true;
    this.mass = t;
    this.invMass = t > 0 ? 1 / t : 0;
    this.acc = l.clone();
    this.cdRound = 0;
    this.v = new s();
    this.vProp_dir = new s();
    this.vProp_sq = 0;
    this.vProp_dirty = false;
    this.vChangedCount = 0;
    this.vProp0_dir = new s();
    this.vProp0_sq = 0;
    this.__vState = 0;
    this.__vStateDirty = false;
    this.w = new s(0, 0, 0);
    this.wProp_sq = 0;
    this.wProp_dirty = false;
    this.invInertia = new n();
    this.airAngularDamping = a.airAngularDamping;
    this.rfPower = 0;
    this.rfDir = new s(0, 0, 0);
    this.position = new s(e || 0, i || 0, o || 0);
    this.orientation = new r().setFromEuler(h || 0, c || 0, u || 0);
    this.predictionDirty = false;
    this.steppedLenSq = 0;
    this.canSleep = true;
    this.asleep = false;
    this.energy = d.minEnergy;
    this.userData = null;
    this.restitution = 0;
    this.friction = 0;
    this.peneOffset = new s(0, 0, 0);
    this.penetration = 0;
    this.serializable = true;
    this.collisionGroup = 1;
    this.collisionMask = 0;
  }
  serialize(t) {
    if (!this.serializable) {
      t.push(-1 - Math.floor(Math.random() * 10));
      return;
    }
    t.push(this.uid);
    t.push(this.active ? 1 : 0);
    if (!this.active) {
      return;
    }
    let e = c;
    for (let i = 2, s = e.length; i !== s; ++i) {
      let s = this[e[i]];
      switch (typeof s) {
        case "number":
          t.push(s);
          break;
        case "boolean":
          t.push(s ? 1 : 0);
          break;
        case "object":
          s.toArray(t, t.length);
      }
    }
  }
  deserialize(t, e) {
    if (t[e] < 0) {
      return e + 1;
    }
    if (t[e + 1] === 0) {
      this.active = false;
      return e + 2;
    }
    this.active = true;
    e += 2;
    let i = c;
    for (let s = 2, n = i.length; s !== n; ++s) {
      let n = i[s];
      switch (typeof this[n]) {
        case "number":
          this[n] = t[e++];
          break;
        case "boolean":
          this[n] = !!t[e++];
          break;
        case "object":
          e += this[n].fromArray(t, e);
      }
    }
    return e;
  }
  dispose() {
    this.acc = null;
    this.v = null;
    this.vProp_dir = null;
    this.vProp0_dir = null;
    this.w = null;
    this.invInertia = null;
    this.position = null;
    this.orientation = null;
    this.userData = null;
  }
  setSleep() {
    if (!this.asleep) {
      this.asleep = true;
      this.energy = 0;
      this.vProp0_dir.set(0, 0, 0);
      this.vProp0_sq = 0;
      this.v.set(0, 0, 0);
      this.w.set(0, 0, 0);
      this.__vStateDirty = true;
      this.vProp_dirty = true;
      this.wProp_dirty = true;
    }
  }
  wakeUp() {
    if (this.asleep) {
      this.asleep = false;
      this.energy = d.wakeUpEnergy;
    }
  }
  applyForce(t) {
    this.acc.addScaled(t, this.invMass);
    this.wakeUp();
  }
  applyForce2(t, e) {
    this.acc.addScaled(e, this.invMass * t);
    this.wakeUp();
  }
  predVelocities(t) {
    this.predictionDirty = false;
    if (!this.asleep) {
      this.v.addScaled(this.acc, t);
      if (this.rfPower !== 0) {
        let t = this.rfDir.normalize().scale(this.rfPower);
        let e = t.x >= 0 ? t.x : -t.x;
        let i = t.y >= 0 ? t.y : -t.y;
        let s = t.z >= 0 ? t.z : -t.z;
        let n = this.w;
        if (n.x > e) {
          n.x -= e;
        } else if (n.x < -e) {
          n.x += e;
        } else {
          n.x = 0;
        }
        if (n.y > i) {
          n.y -= i;
        } else if (n.y < -i) {
          n.y += i;
        } else {
          n.y = 0;
        }
        if (n.z > s) {
          n.z -= s;
        } else if (n.z < -s) {
          n.z += s;
        } else {
          n.z = 0;
        }
        this.rfPower = 0;
        t.set(0, 0, 0);
      }
      this.w.scale(this.airAngularDamping);
      this.__vStateDirty = true;
      this.vProp_dirty = true;
      this.vChangedCount++;
    }
  }
  applyImpulseAtPoint(t, e, i) {
    this.v.addScaled(t, this.invMass);
    let s = h.crossVectors(e, t);
    this.invInertia.transform(s, s);
    this.w.add(s);
    if (i > this.rfPower) {
      this.rfPower = i;
    }
    this.rfDir.add(s);
    this.__vStateDirty = true;
    this.vProp_dirty = true;
    this.wProp_dirty = true;
    this.vChangedCount++;
    this.wakeUp();
    this.canSleep = true;
  }
  step(t) {
    if (this.asleep) {
      this.steppedLenSq = 0;
      this.penetration = 0;
      return true;
    }
    this.position.addScaled(this.v, t);
    if (this.penetration !== 0) {
      this.position.add(this.peneOffset);
      this.penetration = 0;
      this.canSleep = false;
    }
    this.orientation.integrate(this.w, t);
    this.acc.copy(l);
    this.steppedLenSq = this.vSq * t;
    let e = Math.pow(d.baseSleepBias, t);
    let i = e * this.energy + (1 - e) * this.getMotion();
    if (i > d.maxEnergy) {
      i = d.maxEnergy;
    } else if (i < d.minEnergy && this.canSleep) {
      this.setSleep();
      return true;
    }
    this.energy = i;
    this.vProp0_dir.copy(this.vDir);
    this.vProp0_sq = this.vSq;
    return false;
  }
  addPeneOffset(t, e) {
    if (t < this.penetration) {
      this.penetration = t;
      this.peneOffset.copy(e);
      if (t < -0.001) {
        this.wakeUp();
      }
    }
  }
  reset(t, e, i) {
    this.position.set(t, e, i);
    this.vProp0_dir.set(0, 0, 0);
    this.vProp0_sq = 0;
    this.acc.copy(l);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.__vStateDirty = true;
    this.vProp_dirty = true;
    this.wProp_dirty = true;
    this.wakeUp();
  }
  updateVProps() {
    this.vProp_dirty = false;
    this.vProp_sq = this.v.lengthSq();
    let t = this.vProp_dir;
    if (this.vProp_sq < o) {
      this.vProp_sq = 0;
      t.set(0, 0, 0);
      this.v.set(0, 0, 0);
    } else {
      t.scaleVector(1 / Math.sqrt(this.vProp_sq), this.v);
    }
  }
  updateVState() {
    this.__vStateDirty = false;
    const t = d.vStates;
    let e = this.vSq;
    if (e === 0) {
      this.__vState = t.ZERO;
      return;
    } else if (e > this.vProp0_sq) {
      this.__vState = t.FASTER;
      return;
    } else {
      this.__vState = 1 - o > this.vDir.dot(this.vProp0_dir) ? t.DIR_CHANGE : t.SLOWER;
      return;
    }
  }
  getMotion() {
    return this.vSq + this.wSq;
  }
}
d.baseSleepBias = 0.3;
d.minEnergy = NaN;
d.maxEnergy = NaN;
d.wakeUpEnergy = NaN;
d.vStates = {
  ZERO: 0,
  SLOWER: 1,
  FASTER: 2,
  DIR_CHANGE: 3
};
module.exports = d;