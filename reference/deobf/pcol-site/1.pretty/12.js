function i(t, e, i) {
  this.x = t || 0;
  this.y = e || 0;
  this.z = i || 0;
}
i.ZERO = new i(0, 0, 0);
i.UNIT_X = new i(1, 0, 0);
i.UNIT_Y = new i(0, 1, 0);
i.UNIT_Z = new i(0, 0, 1);
i.EPSILON = 0.000001;
i.prototype.toArray = function (t, e) {
  t[e] = this.x;
  t[e + 1] = this.y;
  t[e + 2] = this.z;
};
i.prototype.fromArray = function (t, e) {
  e = e || 0;
  this.x = t[e];
  this.y = t[e + 1];
  this.z = t[e + 2];
  return 3;
};
i.prototype.set = function (t, e, i) {
  this.x = t;
  this.y = e;
  this.z = i;
  return this;
};
i.prototype.setZero = function () {
  this.x = this.y = this.z = 0;
  return this;
};
i.prototype.copy = function (t) {
  this.x = t.x;
  this.y = t.y;
  this.z = t.z;
  return this;
};
i.prototype.copyNeg = function (t) {
  this.x = -t.x;
  this.y = -t.y;
  this.z = -t.z;
  return this;
};
i.prototype.clone = function () {
  return new i(this.x, this.y, this.z);
};
i.prototype.lengthSq = function () {
  return this.x * this.x + this.y * this.y + this.z * this.z;
};
i.prototype.length = function () {
  return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
};
i.prototype.normalize = function () {
  const t = this.length();
  if (t > 0) {
    const e = 1 / t;
    this.x *= e;
    this.y *= e;
    this.z *= e;
  } else {
    this.x = 0;
    this.y = 0;
    this.z = 0;
  }
  return this;
};
i.prototype.normalizeVector = function (t) {
  const e = t.length();
  if (e > 0) {
    const i = 1 / e;
    this.x = t.x * i;
    this.y = t.y * i;
    this.z = t.z * i;
  } else {
    this.x = 0;
    this.y = 0;
    this.z = 0;
  }
  return this;
};
i.prototype.add = function (t) {
  this.x += t.x;
  this.y += t.y;
  this.z += t.z;
  return this;
};
i.prototype.addScaled = function (t, e) {
  this.x += t.x * e;
  this.y += t.y * e;
  this.z += t.z * e;
  return this;
};
i.prototype.interpolate = function (t, e, i) {
  this.x = t.x + e.x * i;
  this.y = t.y + e.y * i;
  this.z = t.z + e.z * i;
  return this;
};
i.prototype.addVectors = function (t, e) {
  this.x = t.x + e.x;
  this.y = t.y + e.y;
  this.z = t.z + e.z;
  return this;
};
i.prototype.sub = function (t) {
  this.x -= t.x;
  this.y -= t.y;
  this.z -= t.z;
  return this;
};
i.prototype.subVectors = function (t, e) {
  this.x = t.x - e.x;
  this.y = t.y - e.y;
  this.z = t.z - e.z;
  return this;
};
i.prototype.cross = function (t) {
  let e = this.x;
  let i = this.y;
  let s = this.z;
  this.x = i * t.z - s * t.y;
  this.y = s * t.x - e * t.z;
  this.z = e * t.y - i * t.x;
  return this;
};
i.prototype.crossVectors = function (t, e) {
  let i = t.x;
  let s = t.y;
  let n = t.z;
  let r = e.x;
  let a = e.y;
  let o = e.z;
  this.x = s * o - n * a;
  this.y = n * r - i * o;
  this.z = i * a - s * r;
  return this;
};
i.prototype.setCrossThenAdd = function (t, e, i) {
  let s = t.x;
  let n = t.y;
  let r = t.z;
  let a = e.x;
  let o = e.y;
  let l = e.z;
  this.x = n * l - r * o + i.x;
  this.y = r * a - s * l + i.y;
  this.z = s * o - n * a + i.z;
  return this;
};
i.prototype.distanceToSq = function (t) {
  let e = this.x - t.x;
  let i = this.y - t.y;
  let s = this.z - t.z;
  return e * e + i * i + s * s;
};
i.prototype.distanceTo = function (t) {
  let e = this.x - t.x;
  let i = this.y - t.y;
  let s = this.z - t.z;
  return Math.sqrt(e * e + i * i + s * s);
};
i.prototype.scale = function (t) {
  this.x *= t;
  this.y *= t;
  this.z *= t;
  return this;
};
i.prototype.scaleVector = function (t, e) {
  this.x = t * e.x;
  this.y = t * e.y;
  this.z = t * e.z;
  return this;
};
i.prototype.multiply = function (t) {
  this.x *= t.x;
  this.y *= t.y;
  this.z *= t.z;
  return this;
};
i.prototype.negate = function () {
  this.x = -this.x;
  this.y = -this.y;
  this.z = -this.z;
  return this;
};
i.prototype.dot = function (t) {
  return this.x * t.x + this.y * t.y + this.z * t.z;
};
i.prototype.isZero = function () {
  return this.x === 0 && this.y === 0 && this.z === 0;
};
i.prototype.almostZero = function (t = i.EPSILON) {
  return !(Math.abs(this.x) > t) && !(Math.abs(this.y) > t) && !(Math.abs(this.z) > t);
};
i.prototype.almostEquals = function (t) {
  const e = i.EPSILON;
  const s = Math.abs;
  return !(s(this.x - t.x) > e) && !(s(this.y - t.y) > e) && !(s(this.z - t.z) > e);
};
i.prototype.toString = function () {
  return "{" + this.x + ", " + this.y + ", " + this.z + "}";
};
i.prototype.lerp = function (t, e) {
  this.x += (t.x - this.x) * e;
  this.y += (t.y - this.y) * e;
  this.z += (t.z - this.z) * e;
  return this;
};
i.prototype.applyQuaternion = function (t) {
  let e = this.x;
  let i = this.y;
  let s = this.z;
  let n = t.x;
  let r = t.y;
  let a = t.z;
  let o = t.w;
  let l = o * e + r * s - a * i;
  let h = o * i + a * e - n * s;
  let c = o * s + n * i - r * e;
  let d = -n * e - r * i - a * s;
  this.x = l * o + d * -n + h * -a - c * -r;
  this.y = h * o + d * -r + c * -n - l * -a;
  this.z = c * o + d * -a + l * -r - h * -n;
  return this;
};
i.prototype.vectorApplyQuaternion = function (t, e) {
  let i = e.x;
  let s = e.y;
  let n = e.z;
  let r = t.x;
  let a = t.y;
  let o = t.z;
  let l = t.w;
  let h = l * i + a * n - o * s;
  let c = l * s + o * i - r * n;
  let d = l * n + r * s - a * i;
  let u = -r * i - a * s - o * n;
  this.x = h * l + u * -r + c * -o - d * -a;
  this.y = c * l + u * -a + d * -r - h * -o;
  this.z = d * l + u * -o + h * -a - c * -r;
  return this;
};
module.exports = i;