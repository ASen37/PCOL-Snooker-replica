module.exports = class {
  constructor(t, e) {
    this.weakParent = t;
    this.id = e;
    this.inUse = false;
    this.itemEntry = null;
    this.itemTail = null;
    this.next = null;
    this.prev = null;
    this.totalItems = 0;
    this.dirty = false;
    this.needsUpdate = false;
    this.needsPure = false;
  }
  activate() {
    this.inUse = true;
    return this;
  }
  getGroundContact(t) {
    let e = this.itemEntry;
    while (e) {
      if (!e.isSS && e.idi === t && e.bj.ground) {
        return e;
      }
      e = e.next;
    }
    return null;
  }
  free() {
    this.next = null;
    this.prev = null;
    this.itemEntry = null;
    this.itemTail = null;
    this.totalItems = 0;
    this.inUse = false;
    this.dirty = false;
    this.needsUpdate = false;
    this.needsPure = false;
    this.weakParent.freeIndex(this.id);
  }
  dispose() {
    this.weakParent = null;
    this.next = null;
    this.prev = null;
    this.itemEntry = null;
    this.itemTail = null;
    console.warn("TODO: Island.dispose doesn't confirmed!!!");
  }
  setEntry(t) {
    t.next = null;
    t.prev = null;
    this.itemEntry = this.itemTail = t;
    this.totalItems = 1;
    this.dirty = true;
  }
  remove(t) {
    let e = t.prev;
    let i = t.next;
    if (e) {
      e.next = i;
    } else {
      this.itemEntry = i;
    }
    if (i) {
      i.prev = e;
    } else {
      this.itemTail = e;
    }
    this.dirty = true;
    this.totalItems--;
    t.prev = null;
    t.next = null;
  }
  push(t) {
    this.itemTail.next = t;
    t.prev = this.itemTail;
    t.next = null;
    this.itemTail = t;
    this.totalItems++;
    this.dirty = true;
  }
  merge(t) {
    this.itemTail.next = t.itemEntry;
    t.itemEntry.prev = this.itemTail;
    this.itemTail = t.itemTail;
    this.totalItems += t.totalItems;
    this.dirty = true;
  }
  toString() {
    let t = this.itemEntry;
    if (t) {
      let e = "Island " + this.id + ": {count:" + this.totalItems + ", items:[" + t.label;
      for (t = t.next; t;) {
        e += "," + t.label;
        t = t.next;
      }
      return e + "], tail: " + this.itemTail.label + "}";
    }
    return "Island " + this.id + ": {count:0, items:[]}";
  }
};