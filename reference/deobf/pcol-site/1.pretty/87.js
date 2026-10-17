module.exports = class {
  get avg() {
    if (this.counter) {
      if (this.counter > this.length) {
        return this.sum / this.length;
      } else {
        return this.sum / this.counter;
      }
    } else {
      return 0;
    }
  }
  constructor(t) {
    this.a = new Float32Array(t);
    this.counter = 0;
    this.length = t;
    this.sum = 0;
    this.current = 0;
    this.peak = 0;
  }
  push(t) {
    this.sum += t;
    let e = this.counter++ % this.length;
    let i = this.a[e];
    this.sum -= i;
    this.a[e] = t;
    this.current = t;
    if (i >= this.peak - 0.00001) {
      this.peak = this.updatePeak();
    }
    if (t > this.peak) {
      this.peak = t;
    }
  }
  updatePeak() {
    let t = this.a;
    let e = Number.NEGATIVE_INFINITY;
    for (let i = 0, s = t.length; i !== s; ++i) {
      if (t[i] > e) {
        e = t[i];
      }
    }
    return e;
  }
};