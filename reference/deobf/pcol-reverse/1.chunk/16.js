const s = require("./12.js");
module.exports = {
  gravity: new s(0, -19, 0),
  tPrecision: 0.0003,
  islandUpdMinDisSq: 0.1,
  airAngularDamping: 0.99,
  frictionS: 0.01,
  frictionP: 0.15,
  restitution: {
    ball: 0.985,
    ground: 0.3,
    sidehard: 0.92,
    sidesoft: 0.45,
    tunnel: 0,
    pocket: 0.002,
    default: 0.5
  },
  __gravityDir: null,
  getGravityDir: function () {
    this.__gravityDir ||= new s().normalizeVector(this.gravity);
    return this.__gravityDir;
  },
  setBallFrictionAndRestitution: function (t) {
    t.restitution = this.restitution.ball;
    t.friction = this.frictionS;
  },
  setPolyFrictionAndRestitution: function (t) {
    t.friction = this.frictionP;
    var e = this.restitution;
    for (var i in e) {
      if (t[i]) {
        t.restitution = e[i];
        return;
      }
    }
    t.restitution = e.default;
  }
};