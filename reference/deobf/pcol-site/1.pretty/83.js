const s = require("./12.js");
function n(t, e, i) {
  this.va = t;
  this.vb = e;
  this.vab = new s();
  this.vab.subVectors(e, t);
  this.abDotAb = this.vab.dot(this.vab);
  this.sharedData = i || {
    count: 0
  };
  this.sharedData.count++;
}
n.prototype.cloneReversed = function () {
  return new n(this.vb, this.va, this.sharedData);
};
module.exports = n;