const i = Object.create(null);
i.isPending = true;
module.exports = class {
  constructor(t = 5) {
    this._concurrency = t || 5;
    this._currentTaskCount = 0;
    this._caches = Object.create(null);
    this._pendingRequests = [];
  }
  static errObj(t) {
    let e = Object.create(null);
    e.message = t || "undefined message";
    e.isError = true;
    return e;
  }
  getCache(t, e) {
    let i = this._caches[t];
    if (i) {
      if (i.isPending) {
        return null;
      } else {
        return i;
      }
    } else {
      if (!e) {
        this.reload(t);
      }
      return null;
    }
  }
  reload(t) {
    this._caches[t] = i;
    if (this._currentTaskCount < this._concurrency) {
      this._startLoadAndCache(t);
    } else {
      this._pendingRequests.push(t);
    }
  }
  _startLoadAndCache(t) {
    this._currentTaskCount++;
    this._loadHandler(t);
  }
  _loadHandler(t) {
    throw new Error("AbstractMBCache.loadHandler: should override me, let me know how to load \"" + t + "\"? ");
  }
  _onTaskComplete(t, e) {
    let i = this._pendingRequests;
    this._caches[t] = e;
    e.id = t;
    this._currentTaskCount--;
    while (this._currentTaskCount < this._concurrency && i.length > 0) {
      this._startLoadAndCache(this._pendingRequests.shift());
    }
  }
};