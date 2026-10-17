function i(t, e, i, s) {
  this.x = t || 0;
  this.y = e || 0;
  this.z = i || 0;
  this.w = s !== undefined ? s : 1;
}
i.prototype.toArray = function (t, e) {
  t[e] = this.x;
  t[e + 1] = this.y;
  t[e + 2] = this.z;
  t[e + 3] = this.w;
};
i.prototype.fromArray = function (t, e) {
  e = e || 0;
  this.x = t[e];
  this.y = t[e + 1];
  this.z = t[e + 2];
  this.w = t[e + 3];
  return 4;
};
i.prototype.toString = function () {
  return "{x:" + this.x + ",y:" + this.y + ",z:" + this.z + ",w:" + this.w;
};
i.prototype.set = function (t, e, i, s) {
  this.x = t;
  this.y = e;
  this.z = i;
  this.w = s;
  return this;
};
i.prototype.setFromAngleAxis = function (t, e) {
  let i = Math.sin(e / 2);
  this.w = Math.cos(e / 2);
  this.x = t.x * i;
  this.y = t.y * i;
  this.z = t.z * i;
  return this;
};
i.prototype.setFromEuler = function (t, e, i, s) {
  let n = Math.cos(t / 2);
  let r = Math.cos(e / 2);
  let a = Math.cos(i / 2);
  let o = Math.sin(t / 2);
  let l = Math.sin(e / 2);
  let h = Math.sin(i / 2);
  if (s === undefined) {
    this.x = o * r * a + n * l * h;
    this.y = n * l * a - o * r * h;
    this.z = n * r * h + o * l * a;
    this.w = n * r * a - o * l * h;
    return this;
  }
  switch (s) {
    case "XYZ":
      this.x = o * r * a + n * l * h;
      this.y = n * l * a - o * r * h;
      this.z = n * r * h + o * l * a;
      this.w = n * r * a - o * l * h;
      return this;
    case "YXZ":
      this.x = o * r * a + n * l * h;
      this.y = n * l * a - o * r * h;
      this.z = n * r * h - o * l * a;
      this.w = n * r * a + o * l * h;
      return this;
    case "ZXY":
      this.x = o * r * a - n * l * h;
      this.y = n * l * a + o * r * h;
      this.z = n * r * h + o * l * a;
      this.w = n * r * a - o * l * h;
      return this;
    case "ZYX":
      this.x = o * r * a - n * l * h;
      this.y = n * l * a + o * r * h;
      this.z = n * r * h - o * l * a;
      this.w = n * r * a + o * l * h;
      return this;
    case "YZX":
      this.x = o * r * a + n * l * h;
      this.y = n * l * a + o * r * h;
      this.z = n * r * h - o * l * a;
      this.w = n * r * a - o * l * h;
      return this;
    case "XZY":
      this.x = o * r * a - n * l * h;
      this.y = n * l * a - o * r * h;
      this.z = n * r * h + o * l * a;
      this.w = n * r * a + o * l * h;
      return this;
    default:
      throw new Error("Unknown order");
  }
};
i.prototype.clone = function () {
  return new i(this.x, this.y, this.z, this.w);
};
i.prototype.copy = function (t) {
  this.x = t.x;
  this.y = t.y;
  this.z = t.z;
  this.w = t.w;
  return this;
};
i.prototype.normalize = function () {
  let t = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
  if (t === 0) {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.w = 1;
  } else {
    t = 1 / t;
    this.x = this.x * t;
    this.y = this.y * t;
    this.z = this.z * t;
    this.w = this.w * t;
  }
  return this;
};
i.prototype.integrate = function (t, e) {
  e *= 0.5;
  let i = t.x;
  let s = t.y;
  let n = t.z;
  let r = this.w;
  let a = this.x;
  let o = this.y;
  let l = this.z;
  let h = (-i * a - s * o - n * l) * e + r;
  let c = (i * r + s * l - n * o) * e + a;
  let d = (-i * l + s * r + n * a) * e + o;
  let u = (i * o - s * a + n * r) * e + l;
  let _ = 1 / Math.sqrt(h * h + c * c + d * d + u * u);
  this.w = h * _;
  this.x = c * _;
  this.y = d * _;
  this.z = u * _;
  return this;
};
i.prototype.integrateQuad = function (t, e, i) {
  i *= 0.5;
  let s = e.x;
  let n = e.y;
  let r = e.z;
  let a = t.w;
  let o = t.x;
  let l = t.y;
  let h = t.z;
  let c = (-s * o - n * l - r * h) * i + a;
  let d = (s * a + n * h - r * l) * i + o;
  let u = (-s * h + n * a + r * o) * i + l;
  let _ = (s * l - n * o + r * a) * i + h;
  let p = 1 / Math.sqrt(c * c + d * d + u * u + _ * _);
  this.w = c * p;
  this.x = d * p;
  this.y = u * p;
  this.z = _ * p;
  return this;
};
i.prototype.slerpQuaternions = function (t, e, i) {
  let s;
  let n;
  let r = i;
  let a = t.x * e.x + t.y * e.y + t.z * e.z + t.w * e.w;
  let o = false;
  if (a < 0) {
    o = true;
    a = -a;
  }
  if (a > 0.999999) {
    n = 1 - r;
    s = o ? -r : r;
  } else {
    let t = Math.acos(a);
    let e = 1 / Math.sin(t);
    n = Math.sin((1 - r) * t) * e;
    s = o ? -Math.sin(r * t) * e : Math.sin(r * t) * e;
  }
  this.x = n * t.x + s * e.x;
  this.y = n * t.y + s * e.y;
  this.z = n * t.z + s * e.z;
  this.w = n * t.w + s * e.w;
};
i.prototype.multiply = function (t) {
  let e = this.x;
  let i = this.y;
  let s = this.z;
  let n = this.w;
  let r = t.x;
  let a = t.y;
  let o = t.z;
  let l = t.w;
  this.x = e * l + n * r + i * o - s * a;
  this.y = i * l + n * a + s * r - e * o;
  this.z = s * l + n * o + e * a - i * r;
  this.w = n * l - e * r - i * a - s * o;
  return this;
};
module.exports = i;