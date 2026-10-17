const s = require("./16.js").tPrecision;
class n {
  get length() {
    return this.stack.length;
  }
  constructor() {
    this.__stack1 = [];
    this.__stack2 = [];
    this.stack = this.__stack1;
    this.idleStack = this.__stack2;
    this.__stackOrderDirty = false;
  }
  freeAll() {
    let t = this.stack;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].free();
    }
    t.length = 0;
    this.__stackOrderDirty = false;
  }
  add(t) {
    t.markedAsKilled = false;
    this.__stackOrderDirty = true;
    this.stack.push(t);
  }
  removeAllSS() {
    let t;
    let e = this.stack;
    let i = this.idleStack;
    let s = -1;
    for (let n = 0, r = e.length; n !== r; ++n) {
      if ((t = e[n]).isSS) {
        t.free();
      } else {
        i[++s] = t;
      }
    }
    e.length = 0;
    this.stack = i;
    this.idleStack = e;
  }
  outdateAllSSWithId(t) {
    let e = this.stack;
    let i = null;
    for (let s = 0, n = e.length; s !== n; ++s) {
      if (!!(i = e[s]).isSS && (i.idi === t || i.idj === t)) {
        i.markedAsKilled = true;
      }
    }
  }
  resort() {
    this.__stackOrderDirty = false;
    let t;
    let e = this.stack;
    let i = this.idleStack;
    let s = -1;
    for (let n = 0, r = e.length; n !== r; ++n) {
      if ((t = e[n]).isOutdated()) {
        t.free();
      } else {
        i[++s] = t;
      }
    }
    e.length = 0;
    i.sort(n.TOISorter);
    this.stack = i;
    this.idleStack = e;
  }
  step2(t, e) {
    let i;
    let n;
    let r;
    let a;
    let o = s;
    let l = false;
    let h = t;
    if (this.__stackOrderDirty) {
      this.resort();
      a = n = (i = this.stack).length;
      while (a > 0 && (r = i[--a]).toi <= h) {
        e.push(r);
        n--;
        if (!l) {
          l = true;
          h = Math.min(t, r.toi + o);
        }
      }
    } else {
      for (a = n = (i = this.stack).length; a > 0;) {
        if ((r = i[--a]).isOutdated()) {
          r.free();
          n--;
        } else {
          if (!(r.toi <= h)) {
            break;
          }
          e.push(r);
          n--;
          if (!l) {
            l = true;
            h = Math.min(t, r.toi + o);
          }
        }
      }
    }
    i.length = n;
    if (e.length !== 0) {
      t = e[e.length - 1].toi;
    }
    if (t > 0) {
      for (let e = 0, s = i.length; e !== s; ++e) {
        (r = i[e]).toi -= t;
        r.life += t;
      }
    }
    return t;
  }
  log(t, e) {
    let i = "";
    let s = 0;
    if (e === undefined) {
      for (let e = 0, n = this.stack.length; e !== n; ++e) {
        let n = this.stack[e];
        if (!t || !n.isOutdated()) {
          i += n.toString() + "\n";
          s++;
        }
      }
    } else {
      for (let n = 0, r = this.stack.length; n !== r; ++n) {
        let r = this.stack[n];
        if (!t || !r.isOutdated()) {
          if (e.indexOf(r.idi) !== -1 || e.indexOf(r.idj) !== -1) {
            i += r.toString() + "\n";
            s++;
          }
        }
      }
    }
    if (s === 0) {
      console.log("Not found.");
    } else {
      console.log("--- LOG STACK:(" + s + "/" + this.stack.length + ") -------------------");
      console.log(i + "\n/////////////////////////////////////");
    }
  }
}
n.TOISorter = function (t, e) {
  let i = e.toi - t.toi;
  if (i !== 0) {
    return i;
  } else {
    return e.penetration - t.penetration;
  }
};
module.exports = n;