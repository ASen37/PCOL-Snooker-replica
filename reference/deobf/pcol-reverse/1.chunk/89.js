const s = require("./88.js");
const n = 600;
const r = function (t) {
  return t.toUpperCase();
};
module.exports = class {
  constructor() {
    this.startTime = 0;
    this.__viewInited = false;
    this.monitors = Object.create(null);
  }
  initView(t) {
    this.__viewInited = true;
    this.height = 0;
    this.container = document.createElement("div");
    this.container.id = "dev-tool";
    var e = t.data;
    for (var i = 0, s = e.length; i !== s; ++i) {
      var r = e[i];
      if (r.visible) {
        this.appendMonitor(r.name, r.color, r.ceiling, n, r.digits);
      }
    }
    var a = this.container.style;
    a.display = "block";
    a.position = "absolute";
    a.top = "1px";
    a.right = "1px";
    a.width = "245px";
    a.webkitUserSelect = "none";
    a.pointerEvents = "none";
    document.body.appendChild(this.container);
  }
  appendMonitor(t, e, i, n, a) {
    var o = new s(t.replace(/^(\w)/, r), e, i, n, a);
    o.setPosition(this.height, 0);
    this.container.appendChild(o.container);
    this.monitors[t] = o;
    this.height += o.height - 1;
  }
  update(t) {
    if (!this.__viewInited) {
      this.initView(t);
    }
    var e = this.monitors;
    var i = t.data;
    for (var s = 0, n = i.length; s !== n; ++s) {
      var r = i[s];
      var a = e[r.name];
      if (a) {
        a.push(r.value);
        a.update();
      }
    }
  }
};