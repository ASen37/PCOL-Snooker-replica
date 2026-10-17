const s = require("./90.js");
const n = require("./89.js");
module.exports = new class {
  constructor() {
    this.data = s;
    for (let t = 0, e = this.data.length; t !== e; ++t) {
      this[this.data[t].name] = t;
    }
    this._viewer = null;
  }
  createViewer() {
    this._viewer ||= new n();
  }
  clear() {
    let t = this.data;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].value = 0;
    }
  }
  startTick(t) {
    const e = this[t];
    this.data[e].value = performance.now() - this.data[e].value;
  }
  stopTick(t) {
    const e = this[t];
    this.data[e].value = performance.now() - this.data[e].value;
  }
  count(t, e) {
    const i = this[t];
    this.data[i].value += e;
  }
  end() {
    if (this._viewer) {
      this._viewer.update(this);
    }
  }
}();