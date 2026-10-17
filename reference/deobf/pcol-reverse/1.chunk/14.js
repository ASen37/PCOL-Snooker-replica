const s = (t, e, i) => {
  let s;
  let n;
  if (typeof i != "function") {
    throw new TypeError("\"listener\" argument must be a function");
  }
  if (s = t._events) {
    n = s[e];
  } else {
    s = t._events = Object.create(null);
    t._eventsCount = 0;
  }
  if (n) {
    if (typeof n == "function") {
      n = s[e] = [n, i];
    } else {
      n.push(i);
    }
  } else {
    n = s[e] = i;
    ++t._eventsCount;
  }
  return t;
};
const n = (t, e) => {
  for (var i = e, s = i + 1, n = t.length; s < n; i += 1, s += 1) {
    t[i] = t[s];
  }
  t.pop();
};
let r = [];
const a = (t, e, i) => {
  for (let s = 0; s < i; ++s) {
    e[s] = t[s];
  }
  return e;
};
const o = t => {
  let e = t.length;
  let i = a(t, r, e);
  for (let t = 0; t < e; ++t) {
    i[t]();
  }
  i.length = 0;
};
const l = (t, e) => {
  let i = t.length;
  let s = a(t, r, i);
  for (let t = 0; t < i; ++t) {
    s[t](e);
  }
  s.length = 0;
};
const h = (t, e, i) => {
  let s = t.length;
  let n = a(t, r, s);
  for (let t = 0; t < s; ++t) {
    n[t](e, i);
  }
  n.length = 0;
};
const c = (t, e) => {
  let i = t.length;
  let s = a(t, r, i);
  for (let t = 0; t < i; ++t) {
    s[t](...e);
  }
  s.length = 0;
};
module.exports = class {
  constructor() {
    this._events = Object.create(null);
    this._eventsCount = 0;
    this.emit = this._emit;
    this.on = this._on;
  }
  _on(t, e) {
    return s(this, t, e);
  }
  _emit(t, ...e) {
    const i = this._events;
    let s;
    let n;
    let r = t === "error";
    if (i) {
      r = r && i.error == null;
    } else if (!r) {
      return false;
    }
    if (r) {
      if (e.length > 0) {
        s = e[0];
      }
      if (s instanceof Error) {
        throw s;
      }
      {
        let t = new Error("Unhandled \"error\" emitted. (" + s + ")");
        t.message = s;
        throw t;
      }
    }
    if (!(n = i[t])) {
      return false;
    }
    switch (e.length) {
      case 0:
        if (typeof n == "function") {
          n();
        } else {
          o(n);
        }
        break;
      case 1:
        if (typeof n == "function") {
          n(e[0]);
        } else {
          l(n, e[0]);
        }
        break;
      case 2:
        if (typeof n == "function") {
          n(e[0], e[1]);
        } else {
          h(n, e[0], e[1]);
        }
        break;
      default:
        if (typeof n == "function") {
          n(...e);
        } else {
          c(n, e);
        }
    }
    return true;
  }
  removeAllListeners(t) {
    let e = this._events;
    if (e) {
      if (t === undefined) {
        this._events = Object.create(null);
        this._eventsCount = 0;
      } else if (e[t]) {
        if (--this._eventsCount == 0) {
          this._events = Object.create(null);
        } else {
          delete e[t];
        }
      }
      return this;
    } else {
      return this;
    }
  }
  removeListener(t, e) {
    let i;
    let s;
    let r;
    let a;
    if (typeof e != "function") {
      throw new TypeError("\"listener\" argument must be a function");
    }
    if (!(s = this._events)) {
      return this;
    }
    if (!(i = s[t])) {
      return this;
    }
    if (i === e || i.listener === e) {
      if (--this._eventsCount == 0) {
        this._events = Object.create(null);
      } else {
        delete s[t];
      }
    } else if (typeof i != "function") {
      r = -1;
      a = i.length - 1;
      for (; a >= 0; a--) {
        if (i[a] === e || i[a].listener === e) {
          r = a;
          break;
        }
      }
      if (r < 0) {
        return this;
      }
      if (r === 0) {
        i.shift();
      } else {
        n(i, r);
      }
      if (i.length === 1) {
        s[t] = i[0];
      }
    }
    return this;
  }
};