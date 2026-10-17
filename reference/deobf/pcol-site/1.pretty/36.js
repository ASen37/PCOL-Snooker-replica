const s = require("./35.js");
const n = require("./12.js");
const r = require("./23.js");
module.exports = class extends s {
  constructor(t, e, i, s, a, o, l, h) {
    super(e, i, s, a, o, l, h);
    this.radius = t;
    this.radiusSq = t * t;
    let c = 1 / (this.mass * 0.4 * this.radiusSq);
    this.invInertia.set(c, 0, 0, 0, c, 0, 0, 0, c);
    this.states = {
      position: new n(),
      orientation: new r()
    };
  }
  getMotion() {
    return this.vSq + this.wSq * this.radiusSq;
  }
  syncStates(t) {
    let e = this.states;
    e.position.interpolate(this.position, this.v, t);
    e.orientation.integrateQuad(this.orientation, this.w, t);
  }
};