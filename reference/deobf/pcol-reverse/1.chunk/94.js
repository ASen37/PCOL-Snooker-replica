const s = require("./38.js");
const n = require("./93.js");
const r = require("./12.js").EPSILON;
const a = [];
module.exports = class {
  get entry() {
    if (this.needsPure) {
      this.__pureIslands();
    }
    return this.__entry;
  }
  get tail() {
    if (this.needsPure) {
      this.__pureIslands();
    }
    return this.__tail;
  }
  constructor(t) {
    this.pool = new s("island", n, t);
    this.__entry = null;
    this.__tail = null;
    this.idMap = null;
    this.__pureMap = null;
    this.ssIdCounter = null;
    this.restingGrid = [];
    this.width = 0;
    this.height = 0;
    this.dataWidth = 0;
    this.dataHeight = 0;
    this.ssIdStart = 0;
    this.nIslands = 0;
    this.totalItems = 0;
    this.needsPure = false;
  }
  resize(t, e) {
    this.ssIdStart = e;
    let i = t;
    let s = t - e;
    let n = false;
    if (s > this.dataHeight) {
      n = true;
      this.dataHeight = s;
      this.idMap = new Int8Array(s);
      this.__pureMap = new Int8Array(s);
      this.ssIdCounter = new Uint8Array(s);
    }
    if (i > this.dataWidth) {
      n = true;
      this.dataWidth = i;
    }
    if (n) {
      let t = this.restingGrid;
      t.length = 0;
      for (let e = 0, n = s; e !== n; ++e) {
        t[e] = new Uint8Array(i);
      }
    }
    this.width = i;
    this.height = s;
    this.freeAll();
  }
  freeAll() {
    this.pool.freeAll();
    this.__entry = null;
    this.__tail = null;
    let t = this.width;
    let e = this.height;
    let i = this.idMap;
    for (let t = 0; t !== e; ++t) {
      i[t] = -1;
    }
    let s = this.ssIdCounter;
    for (let t = 0; t !== e; ++t) {
      s[t] = 0;
    }
    let n = this.restingGrid;
    for (let i = 0; i !== e; ++i) {
      let e = n[i];
      for (let i = 0; i !== t; ++i) {
        e[i] = 0;
      }
    }
    this.nIslands = 0;
    this.totalItems = 0;
    this.needsUpdate = false;
  }
  isResting(t, e) {
    {
      let i = this.restingGrid[t - this.ssIdStart][e];
      if (i !== 0 && i !== 1) {
        this.log();
        throw new Error("resting grid error: " + i + "idi,idj: " + t + "->" + e);
      }
      return i !== 0;
    }
  }
  markReupdate(t) {
    if (this.needsPure) {
      this.__pureIslands();
    }
    let e = this.pool.indexAt(this.idMap[t - this.ssIdStart]);
    if (e) {
      e.needsUpdate = true;
    }
  }
  getNContacts(t) {
    return this.ssIdCounter[t - this.ssIdStart];
  }
  getIslandByIdi(t) {
    let e = this.idMap[t - this.ssIdStart];
    if (e !== -1) {
      return this.pool.indexAt(e);
    } else {
      return null;
    }
  }
  add(t) {
    t.markedAsKilled = false;
    if (t.isSS) {
      this.__addSS(t);
    } else {
      this.__addSP(t);
    }
    this.totalItems++;
  }
  __addSP(t) {
    if (this.needsPure) {
      this.__pureIslands();
    }
    let e;
    let i = this.idMap;
    let s = t.idi - this.ssIdStart;
    let n = i[s];
    this.ssIdCounter[s]++;
    this.restingGrid[s][t.idj]++;
    if (n !== -1) {
      (e = this.pool.indexAt(n)).push(t);
    } else {
      (e = this.pool.acquire()).setEntry(t);
      i[s] = e.id;
      if (this.__tail) {
        this.__tail.next = e;
        e.prev = this.__tail;
        this.__tail = e;
      } else {
        this.__entry = e;
        this.__tail = e;
      }
      this.nIslands++;
    }
  }
  __addSS(t) {
    if (this.needsPure) {
      this.__pureIslands();
    }
    let e = this.idMap;
    let i = this.pool;
    let s = t.idi - this.ssIdStart;
    let n = t.idj - this.ssIdStart;
    let r = e[s];
    let a = e[n];
    this.ssIdCounter[s]++;
    this.ssIdCounter[n]++;
    this.restingGrid[s][t.idj]++;
    this.restingGrid[n][t.idi]++;
    if (r !== -1) {
      let s = i.indexAt(r);
      if (a !== -1 && r !== a) {
        let t = i.indexAt(a);
        s.merge(t);
        this.__removeIsland(t);
        for (let t = 0, i = this.height; t !== i; ++t) {
          if (e[t] === a) {
            e[t] = r;
          }
        }
      } else {
        e[n] = r;
      }
      s.push(t);
    } else if (a !== -1) {
      i.indexAt(a).push(t);
      e[s] = a;
    } else {
      let i = this.pool.acquire();
      i.setEntry(t);
      e[s] = i.id;
      e[n] = i.id;
      if (this.__tail) {
        this.__tail.next = i;
        i.prev = this.__tail;
        this.__tail = i;
      } else {
        this.__entry = i;
        this.__tail = i;
      }
      this.nIslands++;
    }
  }
  __removeIsland(t) {
    let e = t.prev;
    let i = t.next;
    if (e) {
      e.next = i;
    } else {
      this.__entry = i;
    }
    if (i) {
      i.prev = e;
    } else {
      this.__tail = e;
    }
    this.nIslands--;
    t.free();
  }
  __pureIslands() {
    this.needsPure = false;
    let t = this.__entry;
    while (t) {
      if (t.needsPure) {
        this.__pureIsland(t);
      }
      t = t.next;
    }
  }
  removeAllContactsWithId(t) {
    let e = this.idMap;
    let i = this.ssIdStart;
    let s = t - i;
    let n = this.ssIdCounter;
    if (e[s] === -1) {
      if (n[s] !== 0) {
        throw new Error("HERER>>>>");
      }
      return;
    }
    let r = this.pool.indexAt(e[s]);
    let a = this.restingGrid;
    let o = r.itemEntry;
    let l = null;
    let h = -1;
    while (o) {
      l = o.next;
      if (o.idi === t) {
        this.totalItems--;
        a[s][o.idj]--;
        r.remove(o);
        o.free();
        if (o.isSS) {
          a[h = o.idj - i][t]--;
          if (--n[h] == 0) {
            e[h] = -1;
          }
        }
      } else if (o.idj === t) {
        this.totalItems--;
        a[s][o.idi]--;
        r.remove(o);
        o.free();
        a[h = o.idi - i][t]--;
        if (--n[h] == 0) {
          e[h] = -1;
        }
      }
      o = l;
    }
    n[s] = 0;
    e[s] = -1;
    if (r.totalItems === 0) {
      this.__removeIsland(r);
    } else if (r.totalItems > 1) {
      r.needsPure = true;
      this.needsPure = true;
    }
  }
  remove(t, e) {
    this.totalItems--;
    let i = this.idMap;
    let s = t.idi - this.ssIdStart;
    let n = this.pool.indexAt(i[s]);
    let r = this.ssIdCounter;
    let a = this.restingGrid;
    n.remove(t);
    if (t.isSS) {
      let e = t.idj - this.ssIdStart;
      let o = true;
      a[s][t.idj]--;
      a[e][t.idi]--;
      if (--r[s] == 0) {
        i[s] = -1;
        o = false;
      }
      if (--r[e] == 0) {
        i[e] = -1;
        o = false;
      }
      if (n.totalItems === 0) {
        this.__removeIsland(n);
      } else if (o) {
        n.needsPure = true;
        this.needsPure = true;
      }
    } else {
      a[s][t.idj]--;
      if (--r[s] == 0) {
        i[s] = -1;
      }
      if (n.totalItems === 0) {
        this.__removeIsland(n);
      }
    }
    if (e) {
      t.free();
    }
  }
  __pureIsland(t) {
    let e;
    let i;
    let s = this.__pureMap;
    let n = this.idMap;
    let r = a;
    let o = t.itemEntry;
    let l = 0;
    let h = 0;
    let c = 0;
    let d = this.ssIdStart;
    let u = 0;
    let _ = 0;
    for (let t = 0, e = this.height; t !== e; ++t) {
      s[t] = -1;
    }
    for (r[h] = t; o;) {
      c = t.id;
      s[u = o.idi - d] = h;
      n[u] = c;
      if (o.isSS) {
        s[_ = o.idj - d] = h;
        n[_] = c;
      }
      e = o;
      i = o.next;
      l = 1;
      while (i) {
        u = i.idi - d;
        _ = i.idj - d;
        if (s[u] === h) {
          n[u] = c;
          if (i.isSS) {
            s[_] = h;
            n[_] = c;
          }
          e = i;
          l++;
        } else {
          if (s[_] !== h) {
            break;
          }
          s[u] = h;
          n[u] = c;
          n[_] = c;
          e = i;
          l++;
        }
        i = i.next;
      }
      for (i = e.next; i;) {
        u = i.idi - d;
        _ = i.idj - d;
        if (s[u] === h || s[_] === h) {
          s[u] = h;
          n[u] = c;
          if (i.isSS) {
            s[_] = h;
            n[_] = c;
          }
          i.prev.next = i.next;
          if (i.next) {
            i.next.prev = i.prev;
          }
          if (e.next) {
            e.next.prev = i;
          }
          i.next = e.next;
          e.next = i;
          i.prev = e;
          e = i;
          l++;
        }
        i = i.next;
      }
      i = e.next;
      o.prev = null;
      e.next = null;
      t.itemEntry = o;
      t.itemTail = e;
      t.totalItems = l;
      t.needsPure = false;
      if (o = i) {
        r[++h] = t = this.pool.acquire();
      }
    }
    for (let e = 1, i = r.length; e < i; ++e) {
      t = r[e];
      this.__tail.next = t;
      t.prev = this.__tail;
      this.__tail = t;
      t.dirty = true;
      this.nIslands++;
    }
    r.length = 0;
  }
  logIslandByIds(t) {
    let e = this.entry;
    let i = this.ssIdStart;
    let s = "";
    let n = 0;
    while (e) {
      let r = e.itemEntry;
      while (r) {
        if (t.indexOf(r.idi - i) !== -1 || t.indexOf(r.idj - i) !== -1) {
          s += e.toString() + "\n";
          n++;
          break;
        }
        r = r.next;
      }
      e = e.next;
    }
    console.log("--- Island List:(" + n + ") ----------------");
    console.log(s);
    console.log("/////////////////////////////////////");
  }
  logPenes() {
    let t = this.entry;
    let e = r;
    let i = 0;
    while (t) {
      let s = t.itemEntry;
      while (s) {
        if (s.penetration < -e) {
          console.log("pene: " + s.penetration + "," + s.label);
          i++;
        }
        s = s.next;
      }
      t = t.next;
    }
    console.log("pene in island: " + i);
  }
  log(t) {
    console.log("--- Island List:(" + this.nIslands + ") ----------------");
    let e = this.entry;
    let i = this.ssIdStart;
    while (e) {
      console.log("\t>" + e.toString());
      e = e.next;
    }
    let s = [];
    for (let t = 0, e = this.height; t !== e; ++t) {
      if (this.ssIdCounter[t] !== 0) {
        s.push(t + i + "(" + this.ssIdCounter[t] + ")");
      }
    }
    console.log("\tcounter: [" + s.join(",") + "]");
    if (t) {
      console.log("\n");
      this.pool.log();
    }
    console.log("/////////////////////////////////////");
  }
};