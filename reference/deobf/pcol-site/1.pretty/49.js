const s = require("./13.js");
const n = s.Vec3;
const r = s.Sphere;
module.exports = class extends r {
  constructor(t, e, i, s, r, a, o) {
    super(e, i, 0, 0, 0, 0, 0, 0);
    this.number = t;
    this.spot = new n(s, r, a);
    this.index = o;
  }
};