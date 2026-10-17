const s = require("./14.js");
const n = require("./28.js");
const r = require("./27.js");
const a = require("./26.js");
const o = require("./49.js");
const l = require("./29.js");
const h = require("./13.js").Vec3.EPSILON;
const c = require("./19.js");
module.exports = class extends s {
  get sceneId() {
    return this._sceneId;
  }
  get id() {
    return this._id;
  }
  get state() {
    return this._state;
  }
  get nAwakened() {
    return this._nPhxAwakened;
  }
  get ground() {
    return this._world.meshBody.ground;
  }
  get sidePolyGroups() {
    return this._world.meshBody.getGroupByName("side");
  }
  get ballRadius() {
    return this._syncList.ballRadius;
  }
  get spotY() {
    return this._spotY;
  }
  get evolution() {
    return this._world.evolution;
  }
  get stepSize() {
    return this._world.stepSize;
  }
  get result() {
    return this._result;
  }
  constructor(t, e, i) {
    super();
    this._id = t + "";
    this._world = e;
    this._sceneId = "";
    this._mbCache = i;
    this._spotY = NaN;
    this._syncList = Object.create(null);
    this._syncList.ballSet = [];
    this._syncList.ballRadius = 0;
    this._syncList.ballMass = 0;
    this._syncList.sceneId = "";
    this._nPhxAwakened = 0;
    this._state = NaN;
    this._setState(n.NO_SCENE);
    this._result = c.makeSimulatorResult();
    this._onTouch = t => {
      const e = this._result;
      if (t.isSS) {
        let i = null;
        if (t.bi.number === 0) {
          e.nKissed++;
          i = t.bj;
        } else if (t.bj.number === 0) {
          e.nKissed++;
          i = t.bi;
        }
        if (e.nKissed === 1 && i !== null) {
          e.firstKissIndex = i.index;
          this.emit(a.FIRST_KISS, e.firstKissIndex);
        }
      } else if (t.bj.end) {
        let i = t.bi;
        this._world.inactivateBall(i);
        e.pottedIndices.push(i.index);
        this.emit(a.POTTED, i.index);
      } else if (t.bj.tunnel) {
        this.emit(a.PREPOT, t.bi.index);
      }
    };
    this._onOutOfBounds = t => {
      this._result.outOfBoundsIndices.push(t.index);
      this.emit(a.OUT_OF_BOUNDS, t.index);
    };
    this._checkSyncTimerId = -1;
    this._onCheckSyncTimeout = () => {
      this._checkSyncTimerId = -1;
      this._checkSyncList();
    };
    this._world.onTouchPresolve(this._onTouch);
    this._world.onOutOfBounds(this._onOutOfBounds);
  }
  sync(t) {
    this._setState(n.LOADING);
    let e = this._syncList;
    if (t.sceneId !== undefined) {
      e.sceneId = t.sceneId;
    }
    if (t.ballSet !== undefined) {
      for (let i = 0, s = t.ballSet.length; i !== s; ++i) {
        e.ballSet[i] = t.ballSet[i];
      }
      e.ballSet.length = t.ballSet.length;
    }
    if (t.ballRadius !== undefined) {
      e.ballRadius = t.ballRadius;
    }
    if (t.ballMass !== undefined) {
      e.ballMass = t.ballMass;
    }
    if (this._checkSyncTimerId === -1) {
      this._checkSyncList();
    }
  }
  _checkSyncList() {
    const t = this._syncList;
    if (t.sceneId !== this._sceneId) {
      const e = l[t.sceneId];
      if (!e) {
        return this._err("env not found: \"" + t.sceneId + "\"");
      }
      const i = e.rgb;
      if (!i || i.length === 0) {
        return this._err("rgb not found in env: \"" + t.sceneId + "\"");
      }
      const s = this._mbCache.getCache(i);
      if (!s) {
        this._checkSyncTimerId = setTimeout(this._onCheckSyncTimeout, 100);
        return;
      }
      if (s.isError) {
        return this._err(s.message);
      }
      this._world.emptyMeshBody();
      this._world.setMeshBody(s);
      this._sceneId = t.sceneId;
    }
    const e = t.ballSet;
    let i = this._world.balls;
    if (i.length === 0 || i.length !== e.length / 3 || i[0].radius !== t.ballRadius || i[0].mass !== t.ballMass) {
      this._world.emptyBalls();
      if (t.ballRadius <= 0 || t.ballMass <= 0) {
        return this._err("invalid simulator sync opts: mass, radius: " + t.ballMass + ", " + t.ballRadius);
      }
      if (e.length === 0 || e.length % 3 != 0) {
        return this._err("invalid simulator sync opts: ballSet.length: " + e.length);
      }
      let i = this._world.meshBody.ground;
      this._spotY = i.centerPosition.y + t.ballRadius;
      for (let i = 0, s = e.length / 3; i !== s; ++i) {
        let s = new o(e[i * 3], t.ballRadius, t.ballMass, e[i * 3 + 1], this._spotY, e[i * 3 + 2], i);
        this._world.addBall(s);
      }
    }
    this._setState(n.SYNCHRONIZED);
    this.emit(r.SYNCHRONIZED);
  }
  reset(t, e) {
    if (t) {
      let t = this._world.balls;
      for (let e = 0, i = t.length; e !== i; ++e) {
        this.resetBallPosition(t[e], t[e].spot);
      }
    }
    if (e) {
      this.clearResult();
    }
    this._world.reset();
    return this;
  }
  getBalls() {
    return this._world.balls;
  }
  getBallAtIndex(t) {
    return this._world.balls[t];
  }
  getCueBallPosition() {
    return this._world.balls[0].position;
  }
  respotIndexDefault(t) {
    const e = this._world.balls;
    this.resetBallPosition(e[t], e[t].spot);
  }
  respotIndexXYZ(t, e, i, s) {
    const n = this._world.balls;
    this.resetBallXYZ(n[t], e, i, s);
  }
  resetBallPosition(t, e) {
    if (e) {
      this.resetBallXYZ(t, e.x, e.y, e.z);
    } else {
      this._world.inactivateBall(t);
      this._nPhxAwakened++;
    }
  }
  step(t) {
    let e = this._world.step(t);
    this._nPhxAwakened = this._world.nAwakened;
    return e;
  }
  save() {
    this._world.save();
  }
  predict(t, e) {
    return this._world.predict(this._world.balls[0], t, e);
  }
  getPredictionCtx() {
    return this._world.predictionCtx;
  }
  stroke(t) {
    this.clearResult();
    this._world.shoot(this._world.balls[0], t);
    this._nPhxAwakened++;
  }
  clearResult() {
    const t = this._result;
    t.nKissed = 0;
    t.firstKissIndex = 0;
    t.pottedIndices.length = 0;
    t.outOfBoundsIndices.length = 0;
  }
  touchBalls(t, e, i = this.ballRadius * 1.02) {
    const s = i + this.ballRadius;
    const n = s * s;
    const r = this._world.balls;
    const a = h;
    let o;
    for (let i = 0, s = r.length; i !== s; ++i) {
      o = r[i];
      if (i !== t && o.active && o.position.distanceToSq(e) < n - a) {
        return true;
      }
    }
    return false;
  }
  _setState(t) {
    if (this._state !== t) {
      this._state = t;
    }
  }
  _err(t) {
    this._setState(n.ERROR);
    this.emit(r.ERROR, new Error(t));
  }
  resetBallXYZ(t, e, i, s) {
    t.reset(e, i, s);
    t.active = true;
    this._nPhxAwakened++;
  }
};