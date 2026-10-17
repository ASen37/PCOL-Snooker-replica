import * as s from /*webcrack:missing*/"./11.js";
import * as n from "./14.js";
var r = n;
import * as a from "./19.js";
var o = a;
class l {
  constructor(t) {
    this.userInfo = o.makeUserInfo(t.userId, t.displayName, t.level, t.stickName);
    this.money = t.money || 0;
  }
}
import * as h from "./96.js";
var c = h;
import * as d from "./24.js";
var u = d;
const _ = {
  camera: {
    fov: 0.88,
    minZ: 0.01
  },
  personController: {
    eyeStandHeight: 1.7,
    eyeSquatHeight: 1,
    innerTrackRadius: 0.38
  }
};
var p = new class {
  constructor() {
    this._localUser = null;
    this._gameSettings = null;
    this._gameDefineId = null;
  }
  getGameDefineData(t) {
    return u.deepClone(c[this._gameDefineId][t]);
  }
  getGameSettings(t) {
    return this._gameSettings[t];
  }
  getLocalUserInfoData(t) {
    return this._localUser.userInfo[t];
  }
  getLocalUserInfo() {
    return this._localUser.userInfo;
  }
  restore(t) {
    this._localUser = new l(t);
    this._gameDefineId = t.gameDefineId;
    this._gameSettings = u.deepClone(_);
    if (t.settings) {
      for (let e in t.settings) {
        u.politeMerge(this._gameSettings, e, t.settings[e]);
      }
    }
    return this._validate();
  }
  _validate() {
    return true;
  }
}();
class f extends r {
  constructor() {
    super();
  }
  asyncLaunch(t) {
    t();
  }
  getControllerSetting() {
    return p.getGameSettings("personController");
  }
  getUserInfoData(t, e) {
    if (e === undefined) {
      return p.getLocalUserInfoData(t);
    }
    throw new Error("TODO: get userInfoData for someone else");
  }
}
class g extends f {
  constructor() {
    super();
  }
  get cameraSettings() {
    return p.getGameSettings("camera");
  }
  asyncLaunch(t, e) {
    let i = this._gameLaunchResponseWithFBLoginData(t);
    setTimeout(() => {
      if (p.restore(i)) {
        e(null, "home");
      } else {
        e(new Error("DataCenter restore failed"));
      }
    }, 1);
  }
  _gameLaunchResponseWithFBLoginData(t) {
    let e = Object.create(null);
    e.userId = t.id;
    e.displayName = t.first_name;
    e.stickName = "stickAlpha";
    e.level = 1;
    e.money = 1000;
    e.gameDefineId = "default";
    e.settings = undefined;
    return e;
  }
}
const m = {
  READY: "ready",
  ENTERED: "entered",
  EXITED: "exited"
};
const y = Object.create(null);
y.CHANGE_CONTROLLER = "change_ctlr";
var v = {
  IDLE: 0,
  PENDING: 1,
  ENTERING: 2,
  ACTING: 3,
  EXITING: 4
};
class b {
  constructor() {
    this._controllers = Object.create(null);
    this._pendingNextControllerName = "";
    this._currentController = null;
    this._controllerLaunchOptions = Object.create(null);
    this._onCurrentControllerReady = () => {
      let t = this._currentController;
      t.removeAllListeners(m.READY);
      if (this._pendingNextControllerName && this._pendingNextControllerName.length) {
        t.on(m.EXITED, this._onCurrentControllerExited).exit();
        this.onCurrentControllerStateChanged();
      } else {
        t.on(m.ENTERED, this._onCurrentControllerEntered).enter();
        this.onCurrentControllerStateChanged();
      }
    };
    this._onCurrentControllerEntered = () => {
      let t = this._currentController;
      t.removeAllListeners(m.ENTERED);
      if (this._pendingNextControllerName && this._pendingNextControllerName.length) {
        t.on(m.EXITED, this._onCurrentControllerExited).exit();
        this.onCurrentControllerStateChanged();
      } else {
        t.action();
        this.onCurrentControllerStateChanged();
      }
    };
    this._onCurrentControllerExited = () => {
      this._currentController.free();
      this._currentController = null;
      this._launchPendingController();
    };
  }
  changeController(t) {
    let e = this._currentController;
    if (!e) {
      this._pendingNextControllerName = t;
      return this._launchPendingController();
    }
    switch (e.state) {
      case v.PENDING:
      case v.ENTERING:
        if (e.name === t) {
          this._pendingNextControllerName = "";
          return false;
        } else {
          this._pendingNextControllerName = t;
          return true;
        }
      case v.ACTING:
        this._pendingNextControllerName = t;
        e.on(m.EXITED, this._onCurrentControllerExited).exit();
        this.onCurrentControllerStateChanged();
        return true;
      case v.EXITING:
        this._pendingNextControllerName = t;
        return true;
      default:
        return false;
    }
  }
  onCurrentControllerStateChanged() {}
  _launchPendingController() {
    let t = this._pendingNextControllerName;
    let e = this._controllers[t];
    this._pendingNextControllerName = "";
    return !!e && (this._currentController = e, e.on(m.READY, this._onCurrentControllerReady).launch(this._controllerLaunchOptions), this.onCurrentControllerStateChanged(), true);
  }
}
let x = 0;
class S extends r {
  get id() {
    return this._id;
  }
  get name() {
    return this._name;
  }
  get state() {
    return this._state;
  }
  constructor(t) {
    super();
    this._name = t;
    this._id = ++x;
    this._state = v.IDLE;
  }
  launch() {
    this._state = v.PENDING;
  }
  enter() {
    this._state = v.ENTERING;
  }
  action() {
    this._state = v.ACTING;
  }
  exit() {
    this._state = v.EXITING;
  }
  free() {
    this._state = v.IDLE;
    this.removeAllListeners();
  }
}
import * as C from "./18.js";
var I = C;
import * as T from "./13.js";
var A = T;
const E = function (t, e) {
  this.id = t;
  this.boundsY = e.y;
  this.createCushionData(e.bounds);
  this.crtCushion = null;
  this.actives = [];
};
E.prototype = {
  constructor: E,
  createCushionData: function (t) {
    let e = 0;
    this.head = this.createCushionWithPts(e++, t[0], t[1], t[2], t[3]);
    this.tail = this.head;
    this.totalCushions = 1;
    for (let i = 1, s = t.length / 2; i !== s; ++i) {
      let n = (i + 1) % s;
      this.tail = this.createCushionWithPts(e++, t[i * 2], t[i * 2 + 1], t[n * 2], t[n * 2 + 1], this.tail);
      this.totalCushions++;
    }
  },
  createCushionWithPts: function () {
    let t = new A.Vec3(0, 1, 0);
    return function (e, i, s, n, r, a) {
      let o = new A.Vec3(i, 0, s);
      let l = new A.Vec3(n, 0, r);
      let h = new A.Vec3(0, 0, 0).subVectors(l, o);
      let c = {
        index: e,
        prev: a,
        next: null,
        plane: new I().setWithPointAnd2Dirs(o, h, t),
        a: o,
        b: l,
        ab: h,
        tp: new A.Vec3(),
        toi: 0
      };
      if (a) {
        a.next = c;
      }
      return c;
    };
  }(),
  filter: function (t, e) {
    let i;
    let s;
    let n = this.head;
    let r = e * e;
    let a = this.actives;
    a.length = 0;
    this.crtCushion = null;
    while (n) {
      if (Math.abs(n.plane.signedDistance(t)) < e) {
        let e = this.pointOnside(t, n);
        if (e === 0) {
          a.push(n);
        } else if (e === -1) {
          if ((i = t.x - n.a.x) * i + (s = t.z - n.a.z) * s < r) {
            a.push(n);
          }
        } else if ((i = t.x - n.b.x) * i + (s = t.z - n.b.z) * s < r) {
          a.push(n);
        }
      }
      n = n.next;
    }
  },
  pointOnside: function () {
    let t = new A.Vec3(0, 0, 0);
    return function (e, i) {
      t.subVectors(e, i.a);
      if (t.dot(i.ab) < 0) {
        return -1;
      } else {
        t.subVectors(e, i.b);
        if (t.dot(i.ab) >= 0) {
          return 1;
        } else {
          return 0;
        }
      }
    };
  }(),
  detect: function (t, e, i, s) {
    let n = this.crtCushion;
    if (!n || !this.__detectCushion(t, e, n)) {
      n = this.__crtCushionFromScratch(t, e);
    }
    if (!n) {
      return;
    }
    let r = n.tp;
    let a = this.boundsY + i;
    if (r.y < a) {
      let t = s.next();
      t.reset(r.x, a, r.z, 0);
      t.escape = a - r.y;
    }
  },
  __crtCushionFromScratch: function (t, e) {
    let i = this.actives;
    let s = this.crtCushion;
    this.crtCushion = null;
    for (let n = 0, r = i.length; n !== r; ++n) {
      let r = i[n];
      if (r != s && this.__detectCushion(t, e, r) && (!this.crtCushion || r.toi < this.crtCushion.toi)) {
        this.crtCushion = r;
      }
    }
    return this.crtCushion;
  },
  __detectCushion: function (t, e, i) {
    let s = i.plane;
    let n = i.tp;
    let r = s.signedDistance(t);
    if (Math.abs(r) < 0.00001) {
      i.toi = 0;
      n.copyFrom(t);
      return this.pointOnside(n, i) === 0;
    }
    let a = e.dot(s.normal);
    return !(Math.abs(a) < 0.00001) && (i.toi = -r / a, !(i.toi < 0) && (n.scaleVector(i.toi, e).add(t), this.pointOnside(n, i) === 0));
  }
};
var w = E;
require("./79.js");
require("./33.js");
const R = s.Texture;
const k = s.Color3;
const P = s.HDRCubeTexture;
const D = s.PBRMetallicRoughnessMaterial;
const L = s.PcolCarpetMaterial;
const O = s.PcolLightProbeManager;
const M = s.PcolDyIBLMaterial;
const U = s.PcolHdrCubeTexture;
var B = {
  manifest: {
    "ball-ao-new": require("./78.js"),
    "ball-ref-g8.rad": require("./77.js"),
    "carpet-light": require("./76.js"),
    "carpet-normal": require("./75.js"),
    "carpet-overlay": require("./74.js"),
    "carpet-tiled": require("./73.js"),
    "com-irrd0": require("./72.js"),
    "com-irrd1": require("./71.js"),
    "frame-diffuse": require("./70.js"),
    "frame-light": require("./69.js"),
    "frame-normal-1024": require("./68.js"),
    "frame-ref": require("./67.js"),
    "frame-roughness": require("./66.js"),
    "ground-tiled": require("./65.js"),
    "mask-table": require("./64.js"),
    model: require("./63.js"),
    "pocket-glossy": require("./62.js")
  },
  camInitialPosition: {
    x: -4.5,
    y: 1.7,
    z: 5
  },
  playArea: {
    x: 0,
    y: 0.88,
    z: 0,
    w: 3.66,
    h: 1.859
  },
  trackInfo: {
    radius: 2.05,
    scaleX: 1.55
  },
  cushionData: {
    y: 0.92,
    bounds: [1.713, 0.897, 0.074, 0.897, 0.028, 1.005, -0.028, 1.005, -0.074, 0.897, -1.713, 0.897, -1.824, 0.978, -1.876, 0.925, -1.797, 0.808, -1.797, -0.808, -1.876, -0.925, -1.824, -0.978, -1.713, -0.897, -0.074, -0.897, -0.028, -1.005, 0.028, -1.005, 0.074, -0.897, 1.713, -0.897, 1.824, -0.978, 1.876, -0.925, 1.797, -0.808, 1.797, 0.808, 1.876, 0.925, 1.824, 0.978]
  },
  ballColors: {
    0: [0.8, 0.6, 0.4],
    1: [0.2, 0, 0.001],
    2: [0.5, 0.2, 0],
    3: [0, 0.058546, 0.015527],
    4: [0.1, 0.017188, 0],
    5: [0.005218, 0.048421, 0.23805],
    6: [0.535055, 0.077231, 0.102762],
    7: [0, 0, 0]
  },
  addSharedTextures: function (t, e) {
    t.ballAO = new U(e, "ballAO", this.manifest["ball-ao-new"]);
    t.tableUI = new R(this.commons["table-ui"], e);
    t.tableMask = new R(this.manifest["mask-table"], e);
  },
  beautify: function (t) {
    var e = t.materials;
    for (var i = 0, s = e.length; i !== s; ++i) {
      e[i].disableLighting = true;
    }
    var n = t.getNodeByName("Ground").material;
    var r = new R(this.manifest["ground-tiled"], t);
    r.uScale = r.vScale = 30;
    n.lightmapTexture = r;
    n.useLightmapAsShadowmap = true;
    var a = t.getNodeByName("PocketLight");
    var o = t.getNodeByName("Pocket");
    a.includedOnlyMeshes = [o];
    var l = o.material;
    l.invertNormalMapX = true;
    l.invertNormalMapY = true;
    l.specularTexture = new R(this.manifest["pocket-glossy"], t);
    l.diffuseColor = new k(0.002, 0.002, 0.002).toGammaSpace();
    l.ambientColor = l.diffuseColor;
    l.disableLighting = false;
    var h = t.getNodeByName("TableInner");
    var c = new R(this.manifest["carpet-normal"], t);
    c.uScale = c.vScale = 30;
    c.level = 0.6;
    var d = new R(this.manifest["carpet-tiled"], t);
    d.uScale = d.vScale = 30;
    d.level = 0.8;
    var u = new L("TableInnerMat", t);
    u.diffuseColor = new k(0.008, 0.07, 0.015);
    u.reflectivityColor = new k(0.012, 0.012, 0.012);
    u.chaoticTexture = c;
    u.diffuseBaseTexture = d;
    u.toneMappingMode = 3;
    u.diffuseOverlayTexture = new R(this.manifest["carpet-overlay"], t);
    u.lightmapTexture = new R(this.manifest["carpet-light"], t);
    var _ = t.getNodeByName("GameLight");
    _.includedOnlyMeshes = [h];
    _.diffuse = new k(1, 1, 1);
    _.intensity = 60;
    _.angle = 175 / 180 * Math.PI;
    h.material = u;
    _.position.y = 3.6;
    var p = new D("FrameMat", t);
    p.baseTexture = new R(this.manifest["frame-diffuse"], t);
    p.metallic = 1;
    p.roughness = 0.8;
    p.metallicRoughnessTexture = new R(this.manifest["frame-roughness"], t);
    p.baseTexture.uScale = p.baseTexture.vScale = 4;
    p.metallicRoughnessTexture.uScale = p.metallicRoughnessTexture.vScale = 4;
    p.disableLighting = true;
    p.environmentTexture = new P(this.manifest["frame-ref"], t, 256, false, false, false);
    p.occlusionTexture = new R(this.manifest["frame-light"], t);
    p.normalTexture = new R(this.manifest["frame-normal-1024"], t);
    p.invertNormalMapX = true;
    p.invertNormalMapY = true;
    t.getNodeByName("Frame").material = p;
  },
  createLightProbeManager: function (t) {
    return new O(t, this.manifest["ball-ref-g8.rad"], [this.manifest["com-irrd0"], this.manifest["com-irrd1"]], {
      id: "tcs",
      lpx: [-1.6, -1.04, 0, 1.04, 1.6],
      lpz: [-0.7, 0, 0.7],
      lpy: [0.90625, 1.65],
      aabbPosition: [0, 0.90625, 0],
      aabbSizeMin: [-2.2, 0, -1.3],
      aabbSizeMax: [2.2, 1.74, 1.3],
      aabbAO: [0.4, 1.1, 0.1]
    });
  },
  createBallMaterial: function (t, e, i, s) {
    let n = new M("ballMat" + t, e, s);
    n.reflectivityColor = new k(0.04, 0.04, 0.04);
    n.roughness = 0.1;
    n.aoTexture = i.ballAO;
    n.toneMappingMode = 2;
    n.setLodFallOff(1.5, 3, 5, 2);
    var r = this.ballColors[t];
    n.diffuseColor = new k(r[0], r[1], r[2]);
    n.freeze();
    return n;
  },
  customizeShadow: function (t) {
    t.alpha = t.displayAlpha = 0.8;
  }
};
const N = Object.create(null);
N.tigerClubSno = B;
const V = {
  "table-ui": require("./61.js")
};
const F = {
  getCushionBody: function () {
    if (!this.__cushionBody && this.cushionData) {
      this.__cushionBody = new w(this.id, this.cushionData);
    }
    return this.__cushionBody;
  }
};
for (let t in N) {
  let e = N[t];
  e.id = t;
  e.commons = V;
  for (let t in F) {
    e[t] = F[t];
  }
}
var z = N;
const H = Object.create(null);
H.RED = [1, 80 / 255, 15 / 255];
H.BLUE = [32 / 255, 179 / 255, 1];
H.YELLOW = [237 / 255, 181 / 255, 30 / 255];
H.GREEN = [25 / 255, 205 / 255, 84 / 255];
H.WHITE = [218 / 255, 218 / 255, 218 / 255];
const G = 0.000001;
const q = {
  defaultEase: function (t) {
    return t;
  },
  Power1: {
    easeIn: function (t) {
      return t * t;
    },
    easeOut: function (t) {
      return t * 2 - t * t;
    },
    easeInOut: function (t) {
      if (t < 0.5) {
        return t * 2 * t;
      } else {
        return t * 4 - t * 2 * t - 1;
      }
    }
  },
  Power2: {
    easeIn: function (t) {
      return t * t * t;
    },
    easeOut: function (t) {
      return 1 - (t = 1 - t) * t * t;
    },
    easeInOut: function (t) {
      if (t < 0.5) {
        return t * 4 * t * t;
      } else {
        return 1 - (t = 1 - t) * t * t * 4;
      }
    }
  },
  Power3: {
    easeIn: function (t) {
      return t * t * t * t;
    },
    easeOut: function (t) {
      return 1 - (t = 1 - t) * t * t * t;
    },
    easeInOut: function (t) {
      if (t < 0.5) {
        return t * 8 * t * t * t;
      } else {
        return 1 - (t = 1 - t) * t * t * t * 8;
      }
    }
  },
  Power4: {
    easeIn: function (t) {
      return t * t * t * t * t;
    },
    easeOut: function (t) {
      return 1 - (t = 1 - t) * t * t * t * t;
    },
    easeInOut: function (t) {
      if (t < 0.5) {
        return t * 16 * t * t * t * t;
      } else {
        return 1 - (t = 1 - t) * t * t * t * t * 16;
      }
    }
  },
  Back: {
    _p1: 1.70158,
    _p2: 2.5949095,
    easeIn: function (t) {
      return t * t * ((this._p1 + 1) * t - this._p1);
    },
    easeOut: function (t) {
      return (t -= 1) * t * ((this._p1 + 1) * t + this._p1) + 1;
    },
    easeInOut: function (t) {
      if ((t *= 2) < 1) {
        return t * 0.5 * t * ((this._p2 + 1) * t - this._p2);
      } else {
        return ((t -= 2) * t * ((this._p2 + 1) * t + this._p2) + 2) * 0.5;
      }
    }
  }
};
class W extends r {
  constructor() {
    super();
    this.needsUpdate = false;
    this.timeScale = 1;
    this.time = -1;
    this.state = 0;
    this.ease = q.defaultEase;
    this.duration = 0;
    this.delay = 0;
    this.totalLifeTime = 0;
    this.renderedTime = -1;
    this.renderedRatio = 0;
    this.uneaseRenderedRatio = 0;
    this.onComplete = null;
    this.onReverseComplete = null;
    this.callCbWhenComplete = 0;
    this.render = this.render;
    this.update = this.update;
    this.tickTime = this.tickTime;
    this.requireUpdate = this.requireUpdate;
  }
  resetBase(t, e, i) {
    if (t !== undefined) {
      this.ease = t;
    }
    this.duration = e < 0 ? 0 : e;
    this.delay = i === undefined || i < 0 ? 0 : i;
    this.totalLifeTime = this.duration + this.delay;
    this.renderedTime = -1;
    return this.pause(0, true);
  }
  clear() {
    this.time = 0;
    this.state = 0;
    this.duration = 0;
    this.delay = 0;
    this.totalLifeTime = 0;
    this.callCbWhenComplete = 0;
    return this;
  }
  dispose() {
    this.clear();
    this.ease = q.defaultEase;
    this.onComplete = null;
    this.onReverseComplete = null;
    this.render = null;
    this.update = null;
    this.tickTime = null;
    this.requireUpdate = null;
    this.removeAllListeners();
  }
  requireUpdate() {
    if (!this.needsUpdate) {
      this.needsUpdate = true;
      this.emit(W.updEvtType);
    }
    return this;
  }
  onUpdateRequired(t) {
    this.on(W.updEvtType, t);
    return this;
  }
  isComplete(t) {
    if (t) {
      return this.state === 0 && this.time === 0;
    } else {
      return this.state === 0 && this.time === this.totalLifeTime;
    }
  }
  cancelCallbacks() {
    this.callCbWhenComplete = 0;
  }
  play(t) {
    let e = false;
    if (t !== undefined) {
      t = Math.max(Math.min(t, this.totalLifeTime), 0);
      if (this.time !== t) {
        this.time = t;
        e = true;
      }
    }
    if (e || this.time < this.totalLifeTime) {
      this.state = 1;
      this.callCbWhenComplete = 1;
      this.requireUpdate();
    } else {
      this.state = 0;
    }
    return this;
  }
  reverse() {
    if (this.time > 0) {
      this.state = -1;
      this.callCbWhenComplete = -1;
      this.requireUpdate();
    } else {
      this.state = 0;
    }
    return this;
  }
  end() {
    return this.pause(this.totalLifeTime);
  }
  pause(t, e) {
    this.callCbWhenComplete = 0;
    if (this.state === 0) {
      if (t !== undefined && t !== this.time) {
        this.time = t;
        this.requireUpdate();
      }
    } else {
      this.state = 0;
      if (t !== undefined) {
        this.time = t;
      }
    }
    if (e) {
      this.requireUpdate();
      this.update(0);
    }
    return this;
  }
  tickTime(t) {
    let e = this.state * this.timeScale;
    let i = this.time + t * e;
    let s = G;
    if (e > 0) {
      if (i >= this.totalLifeTime - s) {
        this.time = this.totalLifeTime;
        this.state = 0;
        return this.duration;
      }
      this.needsUpdate = true;
    } else if (e < 0) {
      if (i <= s) {
        this.time = 0;
        this.state = 0;
        return 0;
      }
      this.needsUpdate = true;
    }
    this.time = i;
    if ((i -= this.delay) < s) {
      return 0;
    } else {
      return i;
    }
  }
  update(t) {
    this.needsUpdate = false;
    let e = this.tickTime(t);
    if (this.renderedTime !== e) {
      this.renderedTime = e;
      this.uneaseRenderedRatio = e / this.duration;
      this.render(this.ease(this.uneaseRenderedRatio));
      if (!this.needsUpdate) {
        if (this.callCbWhenComplete === 1 && this.onComplete) {
          this.onComplete();
        }
        if (this.callCbWhenComplete === -1 && this.onReverseComplete) {
          this.onReverseComplete();
        }
        this.callCbWhenComplete = 0;
      }
    }
    return this.needsUpdate;
  }
  render(t) {
    this.renderedRatio = t;
  }
}
W.updEvtType = "require_update";
class Y extends W {
  constructor(t) {
    super();
    this.target = t;
    this.from = null;
    this.change = null;
  }
  reset(t, e, i, s, n = 0) {
    if (t && this.target) {
      this.from = t;
      this.change = {};
      for (var r in t) {
        this.change[r] = r in e ? e[r] - t[r] : 0;
      }
      return this.resetBase(i, s, n);
    }
    return this.clear();
  }
  clear() {
    this.from = null;
    this.change = null;
    return super.clear();
  }
  dispose() {
    this.target = null;
    super.dispose();
  }
  render(t) {
    this.renderedRatio = t;
    let e = this.from;
    let i = this.change;
    let s = this.target;
    for (let n in e) {
      s[n] = e[n] + i[n] * t;
    }
  }
}
class j extends Y {
  constructor(t, e = {}) {
    super(e);
    this.callback = t;
  }
  dispose() {
    this.callback = null;
    super.dispose();
  }
  render(t) {
    super.render(t);
    this.callback(this.target);
  }
}
class X extends W {
  constructor() {
    super();
    this.tweens = null;
    this.onChildRequireUpdate = () => {
      this.requireUpdate();
    };
  }
  reset(t, e, i = 0) {
    if (t) {
      this._removeAllTweens();
      this.tweens = t;
      var s = 0;
      for (var n = 0, r = t.length; n !== r; ++n) {
        if (t[n].totalLifeTime > s) {
          s = t[n].totalLifeTime;
        }
        t[n].on(W.updEvtType, this.onChildRequireUpdate);
      }
      return this.resetBase(e, s, i);
    }
    return this.clear();
  }
  clear() {
    this._removeAllTweens();
    return super.clear();
  }
  _removeAllTweens() {
    if (this.tweens) {
      let t = this.tweens;
      for (let e = t.length - 1; e > -1; --e) {
        t[e].dispose();
      }
      this.tweens = null;
    }
  }
  dispose() {
    this.onChildRequireUpdate = null;
    super.dispose();
  }
  render(t) {
    this.renderedRatio = t;
    let e;
    let i;
    let s = t * this.duration;
    let n = this.tweens;
    for (let t = 0, r = n.length; t !== r; ++t) {
      (e = n[t]).time = s;
      if ((i = s - e.delay) < 0) {
        i = 0;
      } else if (i > e.duration) {
        i = e.duration;
      }
      if (e.renderedTime !== i) {
        e.renderedTime = i;
        e.render(e.ease(i / e.duration));
      }
    }
  }
}
class K extends s.ShaderMaterial {
  constructor(t, e, i, s) {
    super(t, e, i, s);
    this._usedUniformTypes = Object.create(null);
  }
  isReady(t, e) {
    return !!this.checkReadyOnlyOnce && !!this._wasPreviouslyReady || !!super.isReady(t, e) && (this._wasPreviouslyReady = true, true);
  }
}
const Z = {
  DF_TRANSFORM: 1,
  DF_RGB: 2,
  DF_ALPHA: 4,
  DF_ALL: 7
};
class J {
  get x() {
    return this._x;
  }
  get y() {
    return this._y;
  }
  get z() {
    return this._z;
  }
  get scaling() {
    return this._scaling;
  }
  set scaling(t) {
    if (this._scaling !== t) {
      this._scaling = t;
      this.needsUpdate |= Z.DF_TRANSFORM;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  get r() {
    return this._r;
  }
  get g() {
    return this._g;
  }
  get b() {
    return this._b;
  }
  get alpha() {
    return this._a;
  }
  set alpha(t) {
    if (this._a !== t) {
      this._a = t;
      this.needsUpdate |= Z.DF_ALPHA;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  constructor(t, e, i = 1, n = 1, r = 1) {
    this._transform = s.Matrix.Identity();
    this._x = 0;
    this._y = 0;
    this._z = 0;
    this._scaling = 1;
    this._r = i;
    this._g = n;
    this._b = r;
    this._a = 1;
    this.v32 = t;
    this.i16 = e;
    this.nVertices = t.length / 6;
    this._weakParent = null;
    this._vOffset = -1;
    this.needsUpdate = 0;
    this.zIndex = 0;
  }
  dispose() {
    this._transform = null;
    this.v32 = null;
    this.i16 = null;
    if (this._weakParent) {
      this._weakParent.removeChildb(this);
    }
  }
  copyPosition(t) {
    if (this._x !== t.x || this._y !== t.y || this._z !== t.z) {
      this._x = t.x;
      this._y = t.y;
      this._z = t.z;
      this.needsUpdate |= Z.DF_TRANSFORM;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  copyPositionXYZ(t, e, i) {
    if (this._x !== t || this._y !== e || this._z !== i) {
      this._x = t;
      this._y = e;
      this._z = i;
      this.needsUpdate |= Z.DF_TRANSFORM;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  copyRGB(t, e, i) {
    if (this._r !== t || this._g !== e || this._b !== i) {
      this._r = t;
      this._g = e;
      this._b = i;
      this.needsUpdate |= Z.DF_RGB;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  markTransformDirty() {
    this.needsUpdate |= Z.DF_TRANSFORM;
    if (this._weakParent) {
      this._weakParent.needsUpdate |= 1;
    }
  }
  setVertexAlpha(t, e) {
    const i = this.v32;
    if (i[t = t * 6 + 5] !== e) {
      i[t] = e;
      this.needsUpdate |= Z.DF_ALPHA;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  setVerticesAlphas(t, e) {
    const i = this.v32;
    const s = i.length;
    let n = -1;
    let r = false;
    for (let a = 0, o = t.length; a !== o; ++a) {
      if ((n = t[a] * 6 + 5) < s && i[n] !== e) {
        i[n] = e;
        r = true;
      }
    }
    if (r) {
      this.needsUpdate |= Z.DF_ALPHA;
      if (this._weakParent) {
        this._weakParent.needsUpdate |= 1;
      }
    }
  }
  setUI(t, e, i) {
    const s = this.v32;
    const n = this.i16;
    const r = this._vOffset;
    let a;
    let o;
    let l;
    o = 0;
    l = this.nVertices;
    for (; o !== l; ++o) {
      t[(a = o + r) * 2] = s[o * 6 + 3];
      t[a * 2 + 1] = s[o * 6 + 4];
    }
    o = 0;
    l = n.length;
    for (; o !== l; ++o) {
      e[i + o] = n[o] + r;
    }
    return i + n.length;
  }
  updateAlpha(t) {
    this.needsUpdate &= ~Z.DF_ALPHA;
    const e = this._a;
    const i = this.v32;
    const s = this._vOffset;
    for (let n = 0, r = this.nVertices; n !== r; ++n) {
      t[s + n] = e * i[n * 6 + 5];
    }
  }
  updateRGB(t) {
    this.needsUpdate &= ~Z.DF_RGB;
    const e = this._r;
    const i = this._g;
    const s = this._b;
    const n = this._vOffset;
    let r;
    for (let a = 0, o = this.nVertices; a !== o; ++a) {
      t[r = (n + a) * 3] = e;
      t[r + 1] = i;
      t[r + 2] = s;
    }
  }
  updateTransform(t) {
    this.needsUpdate &= ~Z.DF_TRANSFORM;
    const e = this.v32;
    const i = this._vOffset;
    let s;
    let n;
    let r;
    let a;
    let o;
    let l;
    let h = this._transform.m;
    h[0] = h[5] = h[10] = this._scaling;
    h[12] = this._x;
    h[13] = this._y;
    h[14] = this._z;
    for (let c = 0, d = this.nVertices; c !== d; ++c) {
      l = (i + c) * 3;
      s = e[o = c * 6];
      n = e[o + 1];
      r = e[o + 2];
      a = s * h[3] + n * h[7] + r * h[11] + h[15];
      t[l] = (s * h[0] + n * h[4] + r * h[8] + h[12]) / a;
      t[l + 1] = (s * h[1] + n * h[5] + r * h[9] + h[13]) / a;
      t[l + 2] = (s * h[2] + n * h[6] + r * h[10] + h[14]) / a;
    }
  }
}
var Q = {
  w: 512,
  h: 512,
  cache: {},
  frames: {
    shadow: {
      x: 43,
      y: 307,
      w: 162,
      h: 162
    },
    gs1: {
      x: 286,
      y: 14,
      w: 208,
      h: 208
    },
    gs2: {
      x: 148,
      y: 12,
      w: 125,
      h: 176,
      headH: 30
    },
    gs3: {
      x: 12,
      y: 12,
      w: 125,
      h: 176,
      headH: 30
    },
    powerTrack: {
      x: 12,
      y: 200,
      w: 16,
      h: 40
    },
    respot0: {
      x: 221,
      y: 244,
      w: 166,
      h: 166
    },
    respot1: {
      x: 383,
      y: 383,
      w: 120,
      h: 120
    }
  },
  getFrame: function (t) {
    return this.frames[t];
  },
  getUVs: function (t) {
    let e = this.cache[t];
    if (!e) {
      const i = this.frames[t];
      if (!i) {
        throw new Error("Frame [" + t + "] not found...");
      }
      const s = this.w;
      const n = this.h;
      const r = i.x;
      const a = i.y;
      const o = i.w;
      const l = i.h;
      e = [r / s, (n - (a + l)) / n, (r + o) / s, (n - (a + l)) / n, (r + o) / s, (n - a) / n, r / s, (n - a) / n];
      this.cache[t] = e;
    }
    return e;
  }
};
class $ extends J {
  constructor(t, e, i, n, r) {
    super(t, e, i, n, r);
    this._orientationDirty = false;
    this._orientation2D = new s.Vector2(0, 0);
    this._rotationMat = s.Matrix.Identity();
    this._mOutput = new Float32Array(16);
  }
  dispose() {
    this._orientation2D = null;
    this._rotationMat = null;
    this._mOutput = null;
    super.dispose();
  }
  setOrientation2D(t, e, i) {
    this._orientation2D.copyFromFloats(t, e);
    if (i) {
      let i = this._rotationMat.m;
      i[0] = e;
      i[2] = -t;
      i[8] = t;
      i[10] = e;
      this._orientationDirty = false;
    } else {
      this._orientationDirty = true;
    }
    this.needsUpdate |= Z.DF_TRANSFORM;
    if (this._weakParent) {
      this._weakParent.needsUpdate |= 1;
    }
  }
  getOrientation2D() {
    if (this._orientationDirty) {
      this._updateOrientation();
    }
    return this._orientation2D;
  }
  _updateOrientation() {
    this._orientationDirty = false;
    let t = this._orientation2D.normalize();
    let e = t.x;
    let i = t.y;
    let s = this._rotationMat.m;
    s[0] = i;
    s[2] = -e;
    s[8] = e;
    s[10] = i;
  }
  updateTransform(t) {
    this.needsUpdate &= ~Z.DF_TRANSFORM;
    const e = this.v32;
    const i = this._vOffset;
    const s = this._transform;
    let n;
    let r;
    let a;
    let o;
    let l;
    let h;
    let c = s.m;
    let d = this._mOutput;
    let u = this._rotationMat;
    if (this._orientationDirty) {
      this._updateOrientation();
    }
    c[0] = c[5] = c[10] = this._scaling;
    c[12] = this._x;
    c[13] = this._y;
    c[14] = this._z;
    u.multiplyToArray(s, d, 0);
    for (let s = 0, c = this.nVertices; s !== c; ++s) {
      h = (i + s) * 3;
      n = e[l = s * 6];
      r = e[l + 1];
      a = e[l + 2];
      o = n * d[3] + r * d[7] + a * d[11] + d[15];
      t[h] = (n * d[0] + r * d[4] + a * d[8] + d[12]) / o;
      t[h + 1] = (n * d[1] + r * d[5] + a * d[9] + d[13]) / o;
      t[h + 2] = (n * d[2] + r * d[6] + a * d[10] + d[14]) / o;
    }
  }
}
const tt = {
  UPDATE_CHILD_UPDATE: 1,
  UPDATE_CHILD_ADD_REMOVE: 2
};
const et = (t, e) => t.zIndex - e.zIndex;
class it extends s.Mesh {
  get needsRearrange() {
    return this.needsUpdate & tt.UPDATE_CHILD_ADD_REMOVE;
  }
  constructor(t, e, i, n, r) {
    super(t, e);
    this._batchChildren = [];
    this.needsUpdate = 0;
    this.position.copyFromFloats(r.position.x, r.position.y + 0.001, r.position.z);
    let a = new K("MeshBatchMat", e, "planebatch", {
      attributes: ["position", "uv", "alpha", "color"],
      uniforms: ["world", "viewProjection", "border", "textureSampler", "maskSampler"],
      needAlphaBlending: true
    });
    n.wrapU = s.Texture.CLAMP_ADDRESSMODE;
    n.wrapV = s.Texture.CLAMP_ADDRESSMODE;
    a.setTexture("sourceSampler", i);
    a.setTexture("maskSampler", n);
    a.setVector4("border", new s.Vector4(r.position.x, r.position.z, r.size.w, r.size.h));
    a.freeze();
    this.material = a;
    this.freezeWorldMatrix();
    this.alwaysSelectAsActiveMesh = true;
  }
  dispose(t, e) {
    let i = this._batchChildren;
    for (let t = 0, e = i.length; t !== e; ++t) {
      i[t]._weakParent = null;
    }
    i.length = 0;
    super.dispose(t, e);
  }
  addChildb(t, e = false) {
    if (e) {
      this._batchChildren.unshift(t);
    } else {
      this._batchChildren.push(t);
    }
    t._weakParent = this;
    this.needsUpdate |= tt.UPDATE_CHILD_ADD_REMOVE;
  }
  removeChildb(t) {
    let e = this._batchChildren.indexOf(t);
    if (e !== -1) {
      this._batchChildren.splice(e, 1);
      t._weakParent = null;
      this.needsUpdate |= tt.UPDATE_CHILD_ADD_REMOVE;
    }
  }
  empty() {
    let t;
    let e = this._batchChildren;
    for (let i = 0, s = e.length; i !== s; ++i) {
      (t = e[i])._weakParent = null;
    }
    e.length = 0;
    this.needsUpdate |= tt.UPDATE_CHILD_ADD_REMOVE;
  }
  arrange() {
    const t = this._batchChildren;
    let e;
    let i;
    let n;
    let r;
    let a;
    let o;
    let l;
    let h = 0;
    let c = 0;
    let d = 0;
    let u = 0;
    this.needsUpdate = 0;
    t.sort(et);
    o = 0;
    l = t.length;
    for (; o !== l; ++o) {
      h += t[o].nVertices;
      c += t[o].i16.length;
    }
    e = new Float32Array(h * 3);
    r = new Float32Array(h * 3);
    i = new Float32Array(h * 2);
    n = new Float32Array(h);
    a = new Uint16Array(c);
    o = 0;
    l = t.length;
    for (; o !== l; ++o) {
      t[o]._vOffset = d;
      d += t[o].nVertices;
      u = t[o].setUI(i, a, u);
      t[o].updateAlpha(n);
      t[o].updateRGB(r);
      t[o].updateTransform(e);
    }
    this.setVerticesData(s.VertexBuffer.PositionKind, e, true, 3);
    this.setVerticesData(s.VertexBuffer.ColorKind, r, true, 3);
    this.setVerticesData("alpha", n, true, 1);
    this.setVerticesData(s.VertexBuffer.UVKind, i, false, 2);
    this.setIndices(a);
    e = null;
    i = null;
    n = null;
    r = null;
    a = null;
  }
  updateChildren() {
    if (this.needsUpdate & tt.UPDATE_CHILD_ADD_REMOVE) {
      return this.arrange();
    }
    const t = this._batchChildren;
    const e = s.VertexBuffer.PositionKind;
    const i = s.VertexBuffer.ColorKind;
    let n;
    let r = false;
    let a = false;
    let o = false;
    let l = this.getVerticesData(e, false);
    let h = this.getVerticesData(i, false);
    let c = this.getVerticesData("alpha", false);
    this.needsUpdate = 0;
    for (let e = 0, i = t.length; e !== i; ++e) {
      let i = (n = t[e]).needsUpdate;
      if (i) {
        if (i & Z.DF_ALPHA) {
          n.updateAlpha(c);
          a = true;
        }
        if (n.alpha <= 0) {
          continue;
        }
        if (i & Z.DF_TRANSFORM) {
          n.updateTransform(l);
          r = true;
        }
        if (i & Z.DF_RGB) {
          n.updateRGB(h);
          o = true;
        }
      }
    }
    if (r) {
      this.updateVerticesData(e, l);
    }
    if (o) {
      this.updateVerticesData(i, h);
    }
    if (a) {
      this.updateVerticesData("alpha", c);
    }
  }
  static createPlane(t, e, i, s, n, r, a, o = 0, l = 0, h = 0) {
    const c = i / 2;
    const d = s / 2;
    const u = Q.getUVs(t);
    const _ = new Float32Array([-c + o, l, -d + h, u[0], u[1], 1, c + o, l, -d + h, u[2], u[3], 1, c + o, l, d + h, u[4], u[5], 1, -c + o, l, d + h, u[6], u[7], 1]);
    const p = new Uint16Array([0, 1, 2, 0, 2, 3]);
    if (e) {
      return new $(_, p, n, r, a);
    } else {
      return new J(_, p, n, r, a);
    }
  }
}
require("./33.js");
const st = s.PcolDyIBLMaterial;
const nt = s.Texture;
const rt = {
  stickAlpha: {
    meshName: "StickAlpha",
    specs: {
      len: 1.45,
      tipRadius: 0.005,
      buttRadius: 0.015
    },
    manifest: {
      model: require("./60.js"),
      glossy: require("./59.js"),
      color: require("./58.js")
    },
    createMaterial: function (t, e, i) {
      const s = new st(t, e, i);
      s.radianceLevel = 0.12;
      s.irradianceLevel = 1;
      s.roughness = 1;
      s.useRadianceLodRoughness = true;
      s.reflectivityRoughnessTexture = new nt(this.manifest.glossy, e);
      s.toneMappingMode = 2;
      s.diffuseTexture = new nt(this.manifest.color, e);
      s.setLodFallOff(1.5, 10, 2, 1.5);
      s.freeze();
      return s;
    }
  }
};
const at = {
  isPending: true
};
const ot = (t, e, i, n = 0) => {
  let r = t._cachedFiles;
  r[e] = at;
  s.Tools.LoadFile(e, s => {
    let n = ((t, e, i) => {
      let s;
      let n = Object.create(null);
      try {
        let r = JSON.parse(i);
        for (let t = 0, i = r.meshes.length; t !== i; ++t) {
          n[(s = r.meshes[t]).name] = s;
          s.name = e + "/" + s.name;
          s.id = e + "/" + s.id;
        }
      } catch (t) {
        n.isError = true;
        n.message = t.message;
      } finally {
        t[e] = n;
      }
      return n;
    })(r, e, s);
    t.__nCachedFiles++;
    if (i !== undefined) {
      i(n);
    }
  }, null, null, false, () => {
    if (n >= 3) {
      r[e] = {
        isError: true,
        message: "bbl file load error..."
      };
      if (i !== undefined) {
        i(r[e]);
      }
    } else {
      ot(t, e, i, ++n);
    }
  });
};
var lt = new class {
  get nCachedFiles() {
    return this._nCachedFiles;
  }
  get defaultStickName() {
    return this._defaultStickName;
  }
  get stickRootFolder() {
    throw new Error("no more stickRootFolder...");
  }
  constructor() {
    this._cachedFiles = Object.create(null);
    this._nCachedFiles = 0;
    this._defaultStickName = "stickAlpha";
    this._defs = rt;
  }
  getStickSpecs(t) {
    return this._defs[t].specs;
  }
  getStickMaterialName(t) {
    return t + "Mat";
  }
  getStickSourceMeshName(t) {
    const e = this._defs[t];
    return e.bbl + "/" + e.meshName;
  }
  getStickMeshName(t) {
    return this._defs[t].meshName;
  }
  createSourceMaterial(t, e, i, s) {
    return this._defs[t].createMaterial(e, i, s);
  }
  getParsedMesh(t, e = false) {
    const i = this._defs[t];
    if (!i) {
      return {
        isError: true,
        message: "stick def not found: \"" + t + "\""
      };
    }
    const s = i.manifest.model;
    let n;
    let r;
    let a = this._cachedFiles[s];
    if (a) {
      if (a.isPending) {
        return null;
      } else if (a.isError) {
        return a;
      } else {
        return (r = a[n = this.getStickMeshName(t)]) || {
          isError: true,
          message: "Data error \"" + t + "\": ParsedMesh \"" + n + "\" not found in the file \"" + s + "\""
        };
      }
    } else {
      if (!e) {
        ot(this, s);
      }
      return null;
    }
  }
  cacheDefaultFile() {
    return this.getParsedMesh(this._defaultStickName);
  }
}();
const ht = Object.create(null);
ht.READY = "ready";
let ct = 0;
let dt = false;
class ut extends r {
  get pendingCount() {
    return this._pendingList.length;
  }
  constructor() {
    super();
    this._meshInstances = [];
    this._materials = Object.create(null);
    this._pendingList = [];
    this._scene = null;
    this._lightProbeManager = null;
    this._pendingCheckTimerId = -1;
    this._onPendingCheckTimeout = () => {
      this._pendingCheckTimerId = -1;
      let t = [];
      for (let e = 0, i = this._pendingList.length; e !== i; ++e) {
        t[e] = this._pendingList[e];
      }
      this._pendingList.length = 0;
      for (let e = 0, i = t.length; e !== i; ++e) {
        this.requireStick(t[e]);
      }
      if (this._pendingList.length === 0) {
        this.emit(ht.READY);
      }
    };
  }
  resetScene(t, e) {
    this._scene = t;
    this._lightProbeManager = e;
  }
  unload() {
    this.cancelPendingCheck();
    this._scene = null;
    this._lightProbeManager = null;
    this._meshInstances.length = 0;
    this._materials = Object.create(null);
  }
  cancelPendingCheck() {
    if (this._pendingCheckTimerId !== -1) {
      window.clearTimeout(this._pendingCheckTimerId);
      this._pendingCheckTimerId = -1;
    }
    this._pendingList.length = 0;
  }
  _pushPending(t) {
    if (this._pendingList.indexOf(t) === -1) {
      this._pendingList.push(t);
    }
    if (this._pendingCheckTimerId === -1) {
      this._pendingCheckTimerId = window.setTimeout(this._onPendingCheckTimeout, 120);
    }
  }
  _searchUnusedInstance(t, e) {
    const i = this._meshInstances;
    let s;
    for (let n = 0, r = i.length; n !== r; ++n) {
      if (!(s = i[n]).inUse && s[t] === e) {
        return s;
      }
    }
    return null;
  }
  _searchInstance(t, e) {
    const i = this._meshInstances;
    let s;
    for (let n = 0, r = i.length; n !== r; ++n) {
      if ((s = i[n])[t] === e) {
        return s;
      }
    }
    return null;
  }
  getStickMaterial(t, e = false) {
    const i = lt.getStickMaterialName(t);
    let s = this._materials[i];
    if (!s && !e) {
      (s = lt.createSourceMaterial(t, i, this._scene, this._lightProbeManager)).freeze();
      this._materials[i] = s;
    }
    return s;
  }
  markAllStickAsUnused() {
    const t = this._meshInstances;
    for (let e = 0, i = t.length; e !== i; ++e) {
      this.markStickMeshAsUnused(t[e]);
    }
  }
  markStickMeshAsUnused(t) {
    t.isVisible = false;
    t.inUse = false;
  }
  requireStick(t) {
    if (!dt) {
      dt = true;
      lt.cacheDefaultFile();
    }
    let e = this._searchUnusedInstance("stickName", t);
    if (e) {
      return e;
    }
    let i = lt.getStickSourceMeshName(t);
    if (e = this._searchUnusedInstance("sourceMeshName", i)) {
      let i = this.getStickMaterial(t);
      if (i !== e.material) {
        e.material = i;
      }
      e.stickName = t;
      e.specs = lt.getStickSpecs(t);
      return e;
    }
    let n = this._searchInstance("sourceMeshName", i);
    if (n) {
      (e = n.clone(n.name + ++ct, null, true, false)).sourceMeshName = i;
      this.markStickMeshAsUnused(e);
      this._meshInstances.push(e);
      e.material = this.getStickMaterial(t);
      e.stickName = t;
      e.specs = lt.getStickSpecs(t);
      return e;
    }
    let r = lt.getParsedMesh(t);
    if (r) {
      if (r.isError) {
        throw new Error("ParsedMesh error(4.2): " + r.message);
      }
      (e = s.Mesh.Parse(r, this._scene, "")).sourceMeshName = i;
      this.markStickMeshAsUnused(e);
      this._meshInstances.push(e);
      e.material = this.getStickMaterial(t);
      e.stickName = t;
      e.specs = lt.getStickSpecs(t);
      return e;
    }
    this._pushPending(t);
    return null;
  }
}
const _t = Object.create(null);
_t.DF_ALPHA = 1;
_t.DF_LEN = 2;
class pt extends s.Mesh {
  constructor(t, e, i) {
    super(t, e);
    let n = [-0.19, 0.01, -0.01475, -0.19, 0.01, -0.01525, -0.1895, 0.01, -0.01475, -0.1895, 0.01, -0.01525, -0.0405, 0.01, -0.01475, -0.0405, 0.01, -0.01525, -0.04, 0.01, -0.01475, -0.04, 0.01, -0.01525];
    let r = Q.getUVs("powerTrack");
    let a = (r[7] - r[1]) / 3;
    let o = [r[0], r[1], r[2], r[3], r[0], r[1] + a, r[2], r[3] + a, r[0], r[1] + a * 2, r[2], r[3] + a * 2, r[6], r[7], r[4], r[5]];
    this.offsetX = -0.04;
    let l = s.VertexBuffer;
    this.setVerticesData(l.PositionKind, n, true, 3);
    this.setVerticesData(l.UVKind, o, false, 2);
    this.setVerticesData(l.NormalKind, [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], false);
    this.setIndices([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 7, 4, 7, 6]);
    let h = new K(t + "Mat", e, "powerview", {
      attributes: ["position", "uv"],
      uniforms: ["world", "viewProjection", "textureSampler", "highlightColor", "alpha", "bgAlpha", "highlightLen"],
      needAlphaBlending: true
    });
    h.setTexture("textureSampler", i);
    h.setColor3("highlightColor", new s.Color3(H.BLUE[0], H.BLUE[1], H.BLUE[2]));
    h.setFloat("bgAlpha", 0.25);
    this.material = h;
    this._trackLen = NaN;
    this._autoAlpha = NaN;
    this._percent = NaN;
    this.needsUpdate = 0;
    this.trackLen = 0.15;
    this.autoAlpha = 0;
    this.percent = 0;
    this.renderingGroupId = 1;
  }
  get trackLen() {
    return this._trackLen;
  }
  set trackLen(t) {
    if (this._trackLen !== t) {
      this._trackLen = t;
      this.needsUpdate |= _t.DF_LEN;
    }
  }
  get autoAlpha() {
    return this._autoAlpha;
  }
  set autoAlpha(t) {
    if (this._autoAlpha !== t) {
      this._autoAlpha = t;
      this.needsUpdate |= _t.DF_ALPHA;
    }
  }
  get percent() {
    return this._percent;
  }
  set percent(t) {
    if (this._percent !== t) {
      this._percent = t;
      this.needsUpdate |= _t.DF_LEN;
    }
  }
  updateUI() {
    let t = this.needsUpdate;
    this.needsUpdate = 0;
    this.isVisible = !!this._autoAlpha;
    if (t & _t.DF_LEN) {
      this.material.setFloat("highlightLen", this._trackLen * this._percent - this.offsetX);
    }
    if (this.isVisible && t & _t.DF_ALPHA) {
      this.material.setFloat("alpha", this._autoAlpha);
    }
  }
}
class ft extends $ {
  constructor(t, e, i, s, n, r) {
    super(t, e, i, s, n);
    this.distance = r;
    this.ow = 0;
    this.spacing = 0;
  }
}
const gt = Object.create(null);
gt.SOLID = 0;
gt.GRADIENT = 1;
const mt = [1, 0];
const yt = [4, 5, 6, 7];
class vt {
  get alpha() {
    return this._globalAlpha;
  }
  set alpha(t) {
    if (this._globalAlpha !== t) {
      this._globalAlpha = t;
      this.needsUpdate = true;
    }
  }
  constructor(t, e = 0.0001) {
    this.radius = 0;
    const i = H.WHITE;
    const s = H.YELLOW;
    let n = this.createLineSeg(e, "gs2", true);
    let r = it.createPlane("gs1", false, 1, 1, i[0], i[1], i[2], 0, e, 0);
    let a = this.createLineSeg(e, "gs2", false);
    let o = it.createPlane("gs1", false, 1, 1, i[0], i[1], i[2], 0, e, 0);
    let l = this.createLineSeg(e, "gs3", false);
    n.zIndex = -10;
    a.zIndex = -10;
    l.zIndex = -10;
    r.zIndex = -10;
    o.zIndex = 10;
    vt.setAlphaMode(n, gt.GRADIENT);
    vt.setAlphaMode(a, gt.GRADIENT);
    vt.setAlphaMode(l, gt.GRADIENT);
    l.copyRGB(s[0], s[1], s[2]);
    this.segments = [n, r, a, o, l];
    this.needsUpdate = false;
    this._globalAlpha = 1;
    this.segAlphas = [1, 0, 0, 0, 0];
    for (let e = 0, i = this.segments.length; e !== i; ++e) {
      t.addChildb(this.segments[e]);
    }
    this.needsSync = false;
    this._isValidColor = true;
  }
  static setAlphaMode(t, e) {
    if (t.alphaMode !== e) {
      t.alphaMode = e;
      t.setVerticesAlphas(yt, mt[e]);
    }
  }
  static setPlaneSize(t, e) {
    let i = t.v32;
    let s = e / 2;
    i[0] = -s;
    i[2] = -s;
    i[6] = s;
    i[8] = -s;
    i[12] = s;
    i[14] = s;
    i[18] = -s;
    i[20] = s;
    t.markTransformDirty();
  }
  static setSegmentSize(t, e, i) {
    let s = Q.getFrame("gs2");
    let n = e / 2;
    let r = s.headH * e / s.w;
    let a = t.v32;
    t.spacing = i;
    t.ow = e;
    a[2] = t.spacing;
    a[8] = t.spacing;
    a[14] = t.spacing + r;
    a[20] = t.spacing + r;
    for (let t = 0, e = a.length / 6; t !== e; t += 2) {
      a[t * 6] = -n;
      a[(t + 1) * 6] = n;
    }
  }
  static setSegmentDistance(t, e) {
    if (t.distance !== e) {
      t.distance = e;
      let i;
      let s = t.v32;
      let n = s[14] - s[2];
      switch (s.length / 6) {
        case 8:
          if ((i = e - n * 2) < 0) {
            i = 0;
          }
          s[26] = s[14] + i;
          s[32] = s[26];
          s[38] = s[26] + n;
          s[44] = s[38];
          break;
        case 6:
          if ((i = e - n) < 0) {
            i = 0;
          }
          s[26] = s[14] + i;
          s[32] = s[26];
          break;
        default:
          throw new Error("Unknown batchData");
      }
      t.markTransformDirty();
    }
  }
  static setSegmentOpen(t, e) {
    let i = t.distance;
    let s = t.ow;
    let n = s * 0.5;
    let r = (i - s) * e * 2.8;
    let a = t.v32;
    let o = a[2];
    let l = 0;
    if (r < 0) {
      r = 0;
    }
    for (let t = 1, e = a.length / 12; t < e; ++t) {
      l = (a[t * 12 + 2] - o) / i * r;
      a[t * 12] = -n - l;
      a[t * 12 + 6] = n + l;
    }
    t.markTransformDirty();
  }
  dispose() {
    const t = this.segments;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].dispose();
    }
    t.length = 0;
  }
  setSegAlpha(t, e) {
    if (this.segAlphas[t] !== e) {
      this.segAlphas[t] = e;
      this.needsUpdate = true;
    }
  }
  setColorValid(t) {
    if (t !== this._isValidColor) {
      this._isValidColor = t;
      let e = t ? H.WHITE : H.RED;
      this.segments[3].copyRGB(e[0], e[1], e[2]);
    }
  }
  createLineSeg(t, e = "gs2", i) {
    const s = Q.getFrame(e);
    let n = s.h;
    let r = Q.getUVs(e);
    let a = r[0];
    let o = r[1];
    let l = r[2];
    let h = r[3];
    let c = r[6];
    let d = r[7];
    let u = r[4];
    let _ = r[5];
    let p = s.headH / n;
    let f = 1 - p;
    let g = [0, t, 0, a, o, 1, 0, t, 0, l, h, 1, 0, t, 0, a + (c - a) * p, o + (d - o) * p, 1, 0, t, 0, l + (u - l) * p, h + (_ - h) * p, 1, 0, t, 0, a + (c - a) * f, o + (d - o) * f, 1, 0, t, 0, l + (u - l) * f, h + (_ - h) * f, 1];
    let m = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4];
    if (i) {
      g.push(0, t, 0, c, d, 1, 0, t, 0, u, _, 1);
      m.push(4, 5, 7, 4, 7, 6);
    }
    return new ft(new Float32Array(g), new Uint16Array(m), 1, 1, 1, n);
  }
  setRadius(t) {
    if (this.radius !== t) {
      this.radius = t;
      vt.setPlaneSize(this.segments[1], t * 2);
      vt.setPlaneSize(this.segments[3], t * 2);
      vt.setSegmentSize(this.segments[0], t, t);
      vt.setSegmentSize(this.segments[2], t, t);
      vt.setSegmentSize(this.segments[4], t * 0.5, t);
    }
  }
  update() {
    this.needsUpdate = false;
    let t = this.segments;
    let e = this.segAlphas;
    let i = this._globalAlpha;
    for (var s = 0, n = t.length; s !== n; ++s) {
      t[s].alpha = i * e[s];
    }
  }
  syncPrediction(t, e, i) {
    let n;
    let r;
    let a;
    let o;
    let l = this.segments[0];
    let h = this.segments[1];
    let c = this.segments[2];
    let d = this.segments[3];
    let u = this.segments[4];
    let _ = t.p0;
    this.needsSync = false;
    l.copyPositionXYZ(_.x, 0, _.z);
    if (!t.impactOccured) {
      this.setSegAlpha(1, 0);
      this.setSegAlpha(2, 0);
      this.setSegAlpha(3, 0);
      this.setSegAlpha(4, 0);
      n = t.cue.x - _.x;
      r = t.cue.z - _.z;
      if ((a = Math.sqrt(n * n + r * r)) <= (o = l.spacing)) {
        this.setSegAlpha(0, 0);
      } else {
        this.setSegAlpha(0, 1);
        l.setOrientation2D(n / a, r / a, true);
        vt.setSegmentDistance(l, a - o);
      }
      this.setColorValid(true);
      return;
    }
    n = t.p1.x - _.x;
    r = t.p1.z - _.z;
    if ((a = Math.sqrt(n * n + r * r)) <= (o = l.spacing * 2)) {
      this.setSegAlpha(0, 0);
      l.setOrientation2D(t.impactV1.x, t.impactV1.z);
    } else {
      this.setSegAlpha(0, 1);
      l.setOrientation2D(n / a, r / a, true);
      vt.setSegmentDistance(l, a - o);
    }
    this.setSegAlpha(1, 1);
    h.copyPositionXYZ(t.p1.x, 0, t.p1.z);
    var p = ((n = t.cue.x - t.p1.x) * n + (r = t.cue.z - t.p1.z) * r) * 0.5;
    var f = t.cueVSq * 0.5;
    if ((a = Math.min(p + f, i - a)) <= (o = c.spacing)) {
      this.setSegAlpha(2, 0);
    } else {
      c.copyPositionXYZ(t.p1.x, 0, t.p1.z);
      this.setSegAlpha(2, 1);
      c.setOrientation2D(n, r);
      vt.setSegmentDistance(c, a - o);
    }
    if (!t.hasImpactTarget) {
      this.setSegAlpha(3, 0);
      this.setSegAlpha(4, 0);
      this.setColorValid(true);
      return;
    }
    this.setSegAlpha(3, 1);
    d.copyPositionXYZ(t.p2.x, 0, t.p2.z);
    this.setColorValid(Math.pow(2, t.targetNumber) & e);
    if ((a = Math.min(t.targetVSq * 0.5, 0.4)) <= (o = u.spacing)) {
      this.setSegAlpha(4, 0);
    } else {
      u.copyPositionXYZ(t.p2.x, 0, t.p2.z);
      this.setSegAlpha(4, 1);
      u.setOrientation2D(t.target.x - t.p2.x, t.target.z - t.p2.z);
      vt.setSegmentDistance(u, a - o);
      vt.setSegmentOpen(u, 1 - s.Vector2.Dot(l.getOrientation2D(), u.getOrientation2D()));
    }
  }
}
const bt = A.Vec3;
class xt {
  get diagonal() {
    return this._diagonal;
  }
  constructor() {
    this.position = new bt();
    this.size = Object.create(null);
    this.size.w = 0;
    this.size.h = 0;
    this._diagonal = 0;
    this.pockets = [xt.makePocket(), xt.makePocket(), xt.makePocket(), xt.makePocket(), xt.makePocket(), xt.makePocket()];
  }
  reset(t, e, i, s, n) {
    this.position.set(t, e, i);
    this.size.w = s;
    this.size.h = n;
    let r = this.pockets;
    let a = s * 0.5 - 0.05;
    let o = n * 0.5 - 0.05;
    let l = n * 0.5 - 0.020000000000000004;
    let h = -Math.cos(Math.PI * 65 / 180);
    xt.setPocket(r[0], t - a, e, i - o, 1, 0, 1, 0.05, 0);
    xt.setPocket(r[1], t - a, e, i + o, 1, 0, -1, 0.05, 0);
    xt.setPocket(r[2], t, e, i - l, 0, 0, 1, 0.05, h);
    xt.setPocket(r[3], t, e, i + l, 0, 0, -1, 0.05, h);
    xt.setPocket(r[4], t + a, e, i - o, -1, 0, 1, 0.05, 0);
    xt.setPocket(r[5], t + a, e, i + o, -1, 0, -1, 0.05, 0);
    this._diagonal = Math.sqrt(s * s + n * n);
  }
  static makePocket() {
    let t = Object.create(null);
    t.position = new bt();
    t.normal = new bt();
    t.radius = 0;
    t.maxHalfOpen = 0;
    return t;
  }
  static setPocket(t, e, i, s, n, r, a, o, l) {
    t.position.set(e, i, s);
    t.normal.set(n, r, a).normalize();
    t.radius = o;
    t.maxHalfOpen = l;
  }
}
const St = {
  LOADED: "loaded",
  READY: "ready"
};
const Ct = {
  ERROR: -1,
  NO_SCENE: 0,
  LOADING: 1,
  READY_TO_BUILD: 2,
  SYNCHRONIZED: 3,
  READY: 4
};
const It = {
  high: 32,
  low: 20
};
class Tt extends r {
  get camera() {
    return this._defCamera;
  }
  get playArea() {
    return this._playArea;
  }
  get state() {
    return this._state;
  }
  get canvas() {
    return this._canvas;
  }
  get trackInfo() {
    return this._trackInfo;
  }
  get respotIcon() {
    return this._respotIcon1;
  }
  get ballMeshes() {
    return this._ballMeshes;
  }
  get ballRadius() {
    return this._syncList.ballRadius;
  }
  get cushionBody() {
    return this._cushionBody;
  }
  get powerUI() {
    return this._powerUI;
  }
  get gunsight() {
    return this._gunsight;
  }
  get sceneId() {
    return this._sceneId;
  }
  constructor(t, e) {
    super();
    this._engine = t;
    this._canvas = e;
    this._syncList = Object.create(null);
    this._syncList.sceneId = "";
    this._syncList.ballSet = [];
    this._syncList.ballRadius = 0;
    this._state = Ct.NO_SCENE;
    this._nRenderRequired = 0;
    this._isHidding = true;
    this._showHideTween = new Y(e.style).reset({
      opacity: 0
    }, {
      opacity: 1
    }, q.Power1.easeIn, 0.45).requireUpdate();
    this._sceneId = "";
    this._scene = null;
    this._defCamera = null;
    this._playArea = new xt();
    this._trackInfo = Object.create(null);
    this._sharedTextures = Object.create(null);
    this._lightProbeManager = null;
    this._cushionBody = null;
    this._tableView = null;
    this._powerUI = null;
    this._gunsight = null;
    this._respotIcon0 = it.createPlane("respot0", true, 0.11, 0.11, H.WHITE[0], H.WHITE[1], H.WHITE[2]);
    this._respotIcon1 = it.createPlane("respot1", false, 0.08, 0.08);
    this._respotIcon0.alpha = 0;
    this._respotIcon1.alpha = 0;
    this._respotIcon0.zIndex = -10;
    this._respotIcon1.zIndex = -10;
    this._icon0Angle = 0;
    this._ballMeshes = [];
    this._ballMaterials = Object.create(null);
    this.ballSyncEvolution = -1;
    this._stickManager = new ut();
    this._mouseCameraRay = s.Ray.Zero();
  }
  sync(t) {
    let e = false;
    if (t.sceneId !== undefined) {
      this._syncList.sceneId = t.sceneId;
      e = true;
    }
    if (t.ballSet !== undefined) {
      for (let e = 0, i = t.ballSet.length; e !== i; ++e) {
        this._syncList.ballSet[e] = t.ballSet[e];
      }
      this._syncList.ballSet.length = t.ballSet.length;
      e = true;
    }
    if (t.ballRadius !== undefined) {
      this._syncList.ballRadius = t.ballRadius;
      e = true;
    }
    this._syncList.stickName = t.stickName;
    if (this._syncList.stickName !== undefined) {
      e = true;
    }
    if (e) {
      if (this._state !== Ct.LOADING) {
        this._checkSyncList();
      }
    } else if (this._state === Ct.READY) {
      this.emit(St.READY);
    }
  }
  requireRender(t = 1) {
    if (this._nRenderRequired < t) {
      this._nRenderRequired = t;
    }
  }
  syncBalls(t, e) {
    this.ballSyncEvolution = e;
    const i = this._playArea.position.y;
    const s = this._ballMeshes;
    let n;
    let r;
    for (let e = 0, a = t.length; e !== a; ++e) {
      n = s[e];
      if ((r = t[e]).active) {
        n.isVisible = true;
        n.position.copyFrom(r.states.position);
        n.rotationQuaternion.copyFrom(r.states.orientation);
        if (r.position.y < i) {
          n.shadow.alpha = 0;
        } else {
          n.shadow.alpha = n.shadow.displayAlpha;
          n.shadow.copyPositionXYZ(n.position.x, 0, n.position.z);
        }
      } else if (n.isVisible) {
        n.isVisible = false;
        n.shadow.alpha = 0;
      }
    }
    this.requireRender();
  }
  requireStick(t) {
    return this._stickManager.requireStick(t);
  }
  markStickAsUnused(t) {
    return this._stickManager.markStickMeshAsUnused(t);
  }
  cancelStickPendingCheck() {
    return this._stickManager.cancelPendingCheck();
  }
  update(t) {
    const e = this._showHideTween;
    const i = this._tableView;
    if (this._nRenderRequired > 0) {
      t = true;
      this._nRenderRequired--;
    }
    if (this._state >= Ct.SYNCHRONIZED) {
      const e = this._gunsight;
      if (this._respotIcon0.alpha > 0) {
        this._icon0Angle += 0.06;
        this._respotIcon0.setOrientation2D(Math.sin(this._icon0Angle), Math.cos(this._icon0Angle), true);
      }
      if (e.needsUpdate) {
        e.update();
      }
      if (i.needsUpdate) {
        i.updateChildren();
        t = true;
      }
      if (this._powerUI.needsUpdate) {
        this._powerUI.updateUI();
        t = true;
      }
      if (t) {
        this._scene.render();
      }
    }
    if (e.needsUpdate) {
      e.update(0.016);
      let t = e.target;
      t.visibility = t.opacity > 0 ? "inherit" : "hidden";
    }
  }
  freezeMaterials() {
    let t;
    let e;
    let i;
    let s = this._scene.materials;
    t = 0;
    e = s.length;
    for (; t !== e; ++t) {
      if (!(i = s[t]).doNotFreeze) {
        i.freeze();
      }
    }
  }
  showRespotIcons(t) {
    this._respotIcon0.copyPositionXYZ(t.x, 0, t.z);
    this._respotIcon0.alpha = 0.75;
  }
  hideRespotIcons() {
    this._respotIcon0.alpha = 0;
    this._respotIcon1.alpha = 0;
  }
  mouseCameraRay(t, e) {
    this._scene.createPickingRayToRef(t, e, null, this._mouseCameraRay, null);
    return this._mouseCameraRay;
  }
  show(t) {
    if (this._isHidding) {
      this._isHidding = false;
      if (t) {
        this._showHideTween.end();
      } else {
        this._showHideTween.play();
      }
    }
  }
  hide(t) {
    if (!this._isHidding) {
      this._isHidding = true;
      if (t) {
        this._showHideTween.pause(0);
      } else {
        this._showHideTween.reverse();
      }
    }
  }
  _checkSyncList() {
    const t = this._syncList;
    if (t.sceneId !== this._sceneId) {
      this._unload();
      this.hide();
      const e = z[t.sceneId];
      if (!e) {
        this._state = Ct.ERROR;
        return;
      }
      this._sceneId = t.sceneId;
      this._state = Ct.LOADING;
      let i = e.manifest.model.split("/");
      let n = i.pop();
      s.SceneLoader.Load(i.join("/") + "/", n, this._engine, t => {
        this._scene = t;
        this._state = Ct.READY_TO_BUILD;
        this._checkSyncList();
      }, undefined, (t, e, i) => {
        this._state = Ct.ERROR;
        if (e) {
          console.error(e);
        }
        if (i) {
          throw i;
        }
      });
      return;
    }
    if (this._state === Ct.READY_TO_BUILD) {
      this._buildScene();
      this.emit(St.LOADED);
    }
    this._state = Ct.ERROR;
    let e;
    let i;
    let n = this._ballMeshes;
    let r = t.ballSet;
    let a = false;
    let o = 0;
    if (n.length > 0 && t.ballRadius !== n[0].radius) {
      this._unloadAllBallMeshes();
    }
    for (let t = 0, s = r.length / 3; t !== s; ++t) {
      e = r[t * 3];
      if (!(i = n[t])) {
        if (!(i = this._smartCreateBallMesh("b_" + t, e))) {
          return;
        }
        n[t] = i;
        a = true;
      }
      if (i.number !== e) {
        i.number = e;
        i.material = this._getBallMaterial(e);
        a = true;
      }
      o++;
    }
    for (let t = n.length - 1; t >= o; --t) {
      this._disposeBallMesh(n[t]);
      n.splice(t, 1);
      a = true;
      console.error("\t\t- remove balls: YES index[" + t + "]");
    }
    if (a) {
      this._gunsight.setRadius(t.ballRadius);
      for (let t = 0, e = n.length; t !== e; ++t) {
        n[t].position.copyFromFloats(r[t * 3 + 1], this._playArea.position.y + n[t].radius, r[t * 3 + 2]);
        n[t].shadow.copyPositionXYZ(r[t * 3 + 1], 0, r[t * 3 + 2]);
        n[t].shadow.alpha = n[t].shadow.displayAlpha;
      }
    }
    for (let t = 0, e = n.length; t !== e; ++t) {
      if (!n[t]._fp_) {
        console.error("logic error: no fingerprint found in ball [" + t + "]:", n);
        throw new Error("logic error: no fingerprint found in ball");
      }
    }
    this._state = Ct.SYNCHRONIZED;
    if (this._syncList.stickName) {
      if (Array.isArray(this._syncList.stickName)) {
        let t = this._syncList.stickName;
        for (let e = 0, i = t.length; e !== i; ++e) {
          this._stickManager.requireStick(t[e]);
        }
      } else {
        this._stickManager.requireStick(this._syncList.stickName);
      }
      if (this._stickManager.pendingCount > 0) {
        this._stickManager.on(ht.READY, () => {
          this._stickManager.removeAllListeners(ht.READY);
          this._scene.executeWhenReady(() => {
            this._state = Ct.READY;
            this.emit(St.READY);
          });
        });
        return;
      }
    }
    this._scene.executeWhenReady(() => {
      this._state = Ct.READY;
      this.emit(St.READY);
    });
  }
  _smartCreateBallMesh(t, e) {
    const i = this._scene.meshes;
    const n = e === 0 ? "high" : "low";
    let r;
    let a;
    let o;
    for (let e = 0, s = i.length; e !== s; ++e) {
      if ((r = i[e])._fp_ === n) {
        o = r.clone(t, undefined, true);
        break;
      }
    }
    if (!o) {
      if ((a = this._syncList.ballRadius * 2) <= 0.000001) {
        console.error("failed to create ball, error ballRadius: \"" + this._syncList.ballRadius + "\"");
        throw new Error("failed to create ball, error ballRadius: \"" + this._syncList.ballRadius + "\"");
      }
      o = s.MeshBuilder.CreateSphere(t, {
        segments: It[n],
        diameter: a
      }, this._scene);
    }
    o.radius = this._syncList.ballRadius;
    o._fp_ = n;
    o.rotationQuaternion ||= new s.Quaternion(0, 0, 0, 1);
    if (!o.shadow) {
      const t = z[this._sceneId];
      let e = it.createPlane("shadow", false, o.radius * 2.6, o.radius * 2.6, 0, 0, 0);
      t.customizeShadow(e);
      this._tableView.addChildb(e, false);
      o.shadow = e;
    }
    return o;
  }
  _getBallMaterial(t) {
    let e = t + "";
    let i = this._ballMaterials[e];
    if (!i) {
      if (i = z[this._sceneId].createBallMaterial(t, this._scene, this._sharedTextures, this._lightProbeManager)) {
        this._ballMaterials[e] = i;
      }
    }
    return i;
  }
  _buildScene() {
    const t = this._scene;
    const e = this._sceneId;
    const i = z[e];
    const n = i.playArea;
    const r = i.camInitialPosition;
    let a;
    while (t.cameras.length) {
      (a = t.cameras[0]).dispose();
    }
    t.detachControl();
    if (i.trackInfo) {
      this._trackInfo.radius = i.trackInfo.radius;
      this._trackInfo.scaleX = i.trackInfo.scaleX;
    } else {
      this._trackInfo.radius = 2;
      this._trackInfo.scaleX = 1.5;
    }
    this._playArea.reset(n.x, n.y, n.z, n.w, n.h);
    i.addSharedTextures(this._sharedTextures, t);
    i.beautify(t);
    this._defCamera = new s.TargetCamera("defCam", new s.Vector3(r.x, r.y, r.z), t);
    this._defCamera.lockedTarget = new s.Vector3(n.x, n.y, n.z);
    this._lightProbeManager = i.createLightProbeManager(t);
    this._cushionBody = i.getCushionBody();
    this._tableView = new it("table2d", t, this._sharedTextures.tableUI, this._sharedTextures.tableMask, this._playArea);
    this._tableView.addChildb(this._respotIcon0);
    this._tableView.addChildb(this._respotIcon1);
    this._stickManager.resetScene(this._scene, this._lightProbeManager);
    this._powerUI = new pt("powerui", t, this._sharedTextures.tableUI);
    this._gunsight = new vt(this._tableView);
    this._gunsight.alpha = 0;
  }
  _unload() {
    let t;
    this._state = Ct.NO_SCENE;
    this._sceneId = "";
    this._stickManager.unload();
    if (this._tableView) {
      this._tableView.dispose();
      this._tableView = null;
    }
    if (this._gunsight) {
      this._gunsight.dispose();
      this._gunsight = null;
    }
    this._powerUI = null;
    this._unloadAllBallMeshes();
    for (t in this._ballMaterials) {
      delete this._ballMaterials[t];
    }
    for (t in this._sharedTextures) {
      delete this._sharedTextures[t];
    }
    this._defCamera = null;
    if (this._lightProbeManager) {
      this._lightProbeManager.dispose();
      this._lightProbeManager = null;
    }
    this._cushionBody = null;
    if (this._scene) {
      this._scene.dispose();
      this._scene = null;
    }
  }
  _unloadAllBallMeshes() {
    let t = this._ballMeshes;
    for (let e = 0, i = t.length; e !== i; ++e) {
      this._disposeBallMesh(t[e]);
    }
    t.length = 0;
  }
  _disposeBallMesh(t) {
    if (t.shadow) {
      t.shadow.dispose();
      t.shadow = null;
    }
    t.dispose();
  }
}
class At extends S {
  _logSelfAPI(t, e, i = "") {
    throw new Error("debug function called: logSelfAPI");
  }
  _logMV(t, e, i) {
    throw new Error("debug function called: logMV");
  }
  constructor(t) {
    super(t);
    this._gView = null;
    this._uiLayer = null;
    this._uiRegistered = false;
    this._model = null;
  }
  launch(t) {
    super.launch();
    this._gView = t.gView;
    this._uiLayer = t.uiLayer;
    if (!this._uiRegistered) {
      this._registerUI();
      this._uiRegistered = true;
    }
    this._bindUI();
    this._model.asyncLaunch(t => {
      this._onModelLaunched(t);
    });
  }
  _registerUI() {
    0;
  }
  _bindUI() {}
  _unbindUI() {}
  _onModelLaunched(t) {
    this._gView.on(St.READY, () => {
      this._onItemsReady();
    }).sync(t);
  }
  _onItemsReady() {
    this._gView.removeAllListeners(St.READY);
    this.emit(m.READY);
  }
  enter() {
    this._gView.requireRender();
    super.enter();
  }
  updateEntering(t) {
    if (t.duration > 0) {
      this.emit(m.ENTERED);
    }
  }
  action() {
    super.action();
    this._bindEvents();
    this._gView.freezeMaterials();
  }
  updateActing() {}
  _bindEvents() {
    0;
  }
  _unbindEvents() {
    0;
  }
  block() {}
  unblock() {}
  exit() {
    super.exit();
    this._unbindEvents();
  }
  updateExiting(t) {
    if (t.duration > 0) {
      this.emit(m.EXITED);
    }
  }
  free() {
    this._unbindUI();
    this._gView = null;
    this._uiLayer = null;
    super.free();
  }
}
import * as Et from "./32.js";
var wt = Et;
const Rt = 0.000001;
class kt {
  constructor(t = 0, e = 0) {
    this.x = t;
    this.y = e;
  }
  set(t, e) {
    this.x = t;
    this.y = e;
    return this;
  }
  copy(t) {
    this.x = t.x;
    this.y = t.y;
    return this;
  }
  clone() {
    return new kt(this.x, this.y);
  }
  toString() {
    return "{" + this.x + ", " + this.y + "}";
  }
  lengthSq() {
    return this.x * this.x + this.y * this.y;
  }
  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }
  normalize() {
    const t = this.length();
    if (t > 0) {
      const e = 1 / t;
      this.x *= e;
      this.y *= e;
    } else {
      this.x = 0;
      this.y = 0;
    }
    return this;
  }
  normalizeVector(t) {
    const e = t.length();
    if (e > 0) {
      const i = 1 / e;
      this.x = t.x * i;
      this.y = t.y * i;
    } else {
      this.x = 0;
      this.y = 0;
    }
    return this;
  }
  add(t) {
    this.x += t.x;
    this.y += t.y;
    return this;
  }
  addVectors(t, e) {
    this.x = t.x + e.x;
    this.y = t.y + e.y;
    return this;
  }
  addScaled(t, e) {
    this.x += t.x * e;
    this.y += t.y * e;
  }
  interpolate(t, e, i) {
    this.x = t.x + e.x * i;
    this.y = t.y + e.y * i;
    return this;
  }
  sub(t) {
    this.x -= t.x;
    this.y -= t.y;
    return this;
  }
  subVectors(t, e) {
    this.x = t.x - e.x;
    this.y = t.y - e.y;
    return this;
  }
  dot(t) {
    return this.x * t.x + this.y * t.y;
  }
  distanceToSq(t) {
    let e = this.x - t.x;
    let i = this.y - t.y;
    return e * e + i * i;
  }
  distanceTo(t) {
    let e = this.x - t.x;
    let i = this.y - t.y;
    return Math.sqrt(e * e + i * i);
  }
  scale(t) {
    this.x *= t;
    this.y *= t;
    return this;
  }
  scaleVector(t, e) {
    this.x = t * e.x;
    this.y = t * e.y;
    return this;
  }
  isZero() {
    return this.x === 0 && this.y === 0;
  }
  almostZero() {
    const t = Rt;
    return !(Math.abs(this.x) > t) && !(Math.abs(this.y) > t);
  }
  almostEquals(t) {
    const e = Rt;
    return !(Math.abs(this.x - t.x) > e) && !(Math.abs(this.y - t.y) > e);
  }
  lerp(t, e) {
    this.x += (t.x - this.x) * e;
    this.y += (t.y - this.y) * e;
    return this;
  }
}
class Pt {
  constructor(t = 0, e = 0) {
    this.k = t;
    this.b = e;
  }
  static createWithXYXY(t, e, i, s) {
    return new Pt().resetWithXYXY(t, e, i, s);
  }
  static createWithKXY(t, e, i) {
    if (t === Infinity || t === -Infinity) {
      return new Pt(Infinity, e);
    } else {
      return new Pt(t, i - t * e);
    }
  }
  static createWithX(t) {
    return new Pt(Infinity, t);
  }
  static createWithY(t) {
    return new Pt(0, t);
  }
  resetWithXYXY(t, e, i, s) {
    if (t === i) {
      if (e === s) {
        throw new Error("GEO2D.Line.resetWithXYXY: same points");
      }
      this.k = Infinity;
      this.b = t;
    } else {
      this.k = (e - s) / (t - i);
      this.b = e - this.k * t;
    }
    return this;
  }
  toString() {
    if (isFinite(this.k)) {
      if (this.k == 0) {
        return "y = " + this.b;
      } else {
        return "y = " + this.k + " * x + (" + this.b + ")";
      }
    } else {
      return "x = " + this.b;
    }
  }
  hasXY(t, e, i = Rt) {
    if (isFinite(this.k)) {
      return Math.abs(e - (this.k * t + this.b)) <= i;
    } else {
      return Math.abs(t - this.b) <= i;
    }
  }
  getX(t) {
    if (isFinite(this.k)) {
      if (this.k === 0) {
        return NaN;
      } else {
        return (t - this.b) / this.k;
      }
    } else {
      return this.b;
    }
  }
  getY(t) {
    if (isFinite(this.k)) {
      return this.k * t + this.b;
    } else {
      return NaN;
    }
  }
  intersectWithLine(t, e) {
    e.clear();
    if (isFinite(this.k) || isFinite(t.k)) {
      if (isFinite(this.k)) {
        if (isFinite(t.k)) {
          let i = (t.b - this.b) / (this.k - t.k);
          if (isNaN(i)) {
            return e.setInfinity();
          } else if (isFinite(i)) {
            return e.add(i, this.getY(i));
          } else {
            return e;
          }
        }
        return e.add(t.b, this.getY(t.b));
      }
      return e.add(this.b, t.getY(this.b));
    }
    if (this.b === t.b) {
      return e.setInfinity();
    } else {
      return e;
    }
  }
}
const Dt = [];
class Lt {
  constructor(t = 1, e = 1, i = 0, s = 0) {
    this.cx = i;
    this.cy = s;
    this.a = t;
    this.b = e;
    this.aa = t * t;
    this.bb = e * e;
    this.aabb = this.aa * this.bb;
  }
  static createWithScaledCircle(t, e, i, s, n) {
    return new Lt(t * i, e * i, s, n);
  }
  resetWithScaledCircle(t, e, i, s = 0, n = 0) {
    this.cx = s;
    this.cy = n;
    this.a = t * i;
    this.b = e * i;
    this.aa = this.a * this.a;
    this.bb = this.b * this.b;
    this.aabb = this.aa * this.bb;
  }
  hasXY(t, e, i = Rt) {
    let s = t - this.cx;
    let n = e - this.cy;
    return Math.abs(s * s / this.aa + n * n / this.bb - 1) <= i;
  }
  angleToCenter(t, e) {
    return Math.atan2((e - this.cy) * this.a, (t - this.cx) * this.b);
  }
  intersectWithLine(t, e) {
    e.clear();
    const i = Rt;
    let s;
    let n;
    let r;
    let a;
    let o;
    let l;
    if (Math.abs(t.k) < i) {
      n = t.b;
      (r = Dt).length = 0;
      this.getXs(n, r);
      if (r.length === 0) {
        return e;
      }
      o = 0;
      l = r.length;
      for (; o < l; ++o) {
        e.add(r[o], n);
      }
      return e;
    }
    if (isFinite(t.k)) {
      let n = this.aa * t.b;
      let r = this.cx * this.bb;
      let a = this.cy * this.aa;
      let o = this.bb + this.aa * t.k * t.k;
      let l = t.k * n - r - t.k * a;
      let h = l * l - o * (this.cx * r + this.aa * t.b * t.b + this.cy * a - this.aabb - this.cy * 2 * n);
      if (h > i) {
        h = Math.sqrt(h);
        s = (-l + h) / o;
        e.add(s, t.getY(s));
        s = (-l - h) / o;
        e.add(s, t.getY(s));
      } else if (h > -i) {
        s = -l / o;
        e.add(s, t.getY(s));
      }
      return e;
    }
    s = t.b;
    (a = Dt).length = 0;
    this.getYs(s, a);
    if (a.length === 0) {
      return e;
    }
    o = 0;
    l = a.length;
    for (; o < l; ++o) {
      e.add(s, a[o]);
    }
    return e;
  }
  getXs(t, e) {
    const i = Rt;
    let s;
    let n = (t - this.cy) * (t - this.cy);
    if (!(n > this.bb + i)) {
      if (n > this.bb - i) {
        e.push(this.cx);
      } else {
        s = Math.sqrt(1 - n / this.bb);
        e.push(this.a * s + this.cx, -this.a * s + this.cx);
      }
    }
  }
  getYs(t, e) {
    const i = Rt;
    let s;
    let n = (t - this.cx) * (t - this.cx);
    if (!(n > this.aa + i)) {
      if (n >= this.aa - i) {
        e.push(this.cy);
      } else {
        s = Math.sqrt(1 - n / this.aa);
        e.push(this.b * s + this.cy, -this.b * s + this.cy);
      }
    }
  }
  toString() {
    return "(x - " + this.cx + ")^2 / " + this.a + "^2 + (y-" + this.cy + ")^2 / " + this.b + "^2 = 1";
  }
}
const Ot = A.Vec3;
const Mt = Ot.EPSILON;
const Ut = new Ot();
const Bt = new Ot();
const Nt = new Ot();
const Vt = new Ot();
const Ft = new Ot();
const zt = new Ot();
const Ht = new Ot();
const Gt = new Ot();
const qt = new kt();
const Wt = new kt();
const Yt = new kt();
const jt = new kt();
const Xt = new kt();
const Kt = new kt();
const Zt = new kt();
class Jt {
  get length() {
    return this._length;
  }
  constructor() {
    this.routes = [];
    for (let t = 0, e = 20; t !== e; ++t) {
      this.routes[t] = Jt.makeRoute();
    }
    this._length = 0;
  }
  getAtIndex(t) {
    return this.routes[t];
  }
  next(t, e, i, s, n, r) {
    let a = this.routes[this._length++];
    if (!a) {
      a = Jt.makeRoute();
      this.routes.push(a);
    }
    a.pkIndex = -1;
    a.ballBIndex = -1;
    a.dx = t;
    a.dy = e;
    a.dz = i;
    a.fbSpin = s;
    a.powerFactor = n;
    a.priority = r;
    return a;
  }
  clear() {
    this._length = 0;
  }
  static makeRoute() {
    return Object.create(null);
  }
}
const Qt = new Jt();
class $t {
  get taskRunning() {
    return this._currentTaskIndex !== -1;
  }
  constructor() {
    this._simEvolution = -1;
    this._ballOnindices = [];
    this._ballCheckIndex = 0;
    this._pkIndex = 0;
    this._routeCache = Qt;
    this._isBreakDirty = false;
    this._isBreak = false;
    this._props = Object.create(null);
    this._props.range = 0;
    this._props.abf = 0;
    this._props.bcf = 0;
    this._props.chaoticSeed = 1;
    this._props.bpm = 1;
    this._props.mpm = 1;
    this._currentTaskIndex = -1;
    this._tasks = [(t, e, i) => {
      let s;
      let n = performance.now();
      let r = t.playArea;
      let a = r.pockets;
      let o = e.getBallAtIndex(0);
      while (this._ballCheckIndex < this._ballOnindices.length) {
        for (s = e.getBallAtIndex(this._ballOnindices[this._ballCheckIndex]); this._pkIndex < a.length;) {
          $t._checkSinglePK(o, s, this._pkIndex++, r, e, i, this._routeCache);
          if (performance.now() - n > 0.02) {
            return false;
          }
        }
        this._ballCheckIndex++;
        this._pkIndex = 0;
      }
      return true;
    }, (t, e, i) => {
      let s;
      let n;
      let r;
      let a;
      let o;
      let l = performance.now();
      let h = t.playArea;
      let c = e.getBallAtIndex(0);
      for (this.getIsBreak(e) ? (n = c.radius * 2, r = 0.85 + Math.random() * 0.14, a = 0.4, o = 1) : (n = -c.radius * 0.5, r = 0.99 + Math.random() * 0.009, a = 0.6, o = 5); this._ballCheckIndex < this._ballOnindices.length;) {
        s = e.getBallAtIndex(this._ballOnindices[this._ballCheckIndex]);
        if ($t._checkPassAbility(c, s, h, e, i, this._routeCache, n, r, a, o)) {
          return true;
        }
        this._ballCheckIndex++;
        if (performance.now() - l > 0.02) {
          return false;
        }
      }
      return true;
    }, (t, e) => {
      if (this._ballCheckIndex >= this._ballOnindices.length) {
        return true;
      }
      let i;
      let s;
      let n;
      let r;
      let a;
      let o;
      let l;
      let h;
      let c;
      let d = Mt;
      let u = e.sidePolyGroups.polys;
      let _ = e.getBallAtIndex(0);
      let p = e.getBallAtIndex(this._ballOnindices[this._ballCheckIndex++]);
      let f = e.getBalls();
      let g = qt.set(_.position.x, _.position.z);
      let m = Wt.set(p.position.x, p.position.z);
      let y = Yt.subVectors(m, g);
      let v = Xt;
      let b = Kt;
      let x = Zt;
      let S = jt;
      let C = Nt;
      let I = Vt;
      let T = Ut;
      let A = _.radius;
      for (let t = 0, e = u.length; t !== e; ++t) {
        if (!(i = u[t]).sidehard || i.bCenter) {
          continue;
        }
        if (!(s = $t._getPolyHorizEdge(i))) {
          0;
          continue;
        }
        S.set(i.normal.x, i.normal.z).normalize();
        v.set(s.va.x, s.va.z);
        b.set(s.vab.x, s.vab.z);
        o = b.length();
        b.scale(1 / o);
        if ((r = x.subVectors(g, v).dot(S) - A) * (a = x.subVectors(m, v).dot(S) - A) < 0) {
          continue;
        }
        h = r / (l = r + a);
        c = A + r * 2 * a / l;
        if ((n = Math.abs(b.x) > Math.abs(b.y) ? (y.x * h - S.x * c + g.x - v.x) / b.x : (y.y * h - S.y * c + g.y - v.y) / b.y) < d || n > o - d) {
          continue;
        }
        C.set(v.x + b.x * n + S.x * A, _.position.y, v.y + b.y * n + S.y * A);
        I.subVectors(C, _.position);
        r = I.length();
        I.scale(1 / r);
        if (!$t._isSegmentSafe(_.position, I, r, A, f, _, p)) {
          continue;
        }
        T.subVectors(p.position, C);
        a = T.length();
        T.scale(1 / a);
        if (!$t._isSegmentSafe(C, T, a, A, f, p)) {
          continue;
        }
        let e = 0.2 + (r + a) * 0.02;
        let E = T.dot(I) + 1;
        let w = -e * (E *= E);
        let R = 1 - a / 10;
        this._routeCache.next(I.x, I.y, I.z, w, e, R);
      }
      return false;
    }];
  }
  setFactors(t) {
    this._props.range = t.range;
    this._props.abf = t.abf;
    this._props.bcf = t.bcf;
    this._props.chaoticSeed = t.chaoticSeed;
    this._props.mpm = t.mpm;
    this._props.bpm = t.bpm;
  }
  erase() {
    this._ballOnindices.length = 0;
    this._routeCache.clear();
    this._currentTaskIndex = -1;
  }
  getIsBreak(t) {
    if (this._isBreakDirty) {
      this._isBreakDirty = false;
      this._isBreak = true;
      for (let e = 0, i = this._ballOnindices.length; e !== i; ++e) {
        let i = t.getBallAtIndex(this._ballOnindices[e]);
        if (i.position.distanceToSq(i.spot) > 0.0025) {
          this._isBreak = false;
          break;
        }
      }
    }
    return this._isBreak;
  }
  checkRestart(t, e) {
    let i = t.evolution;
    if (this._simEvolution !== i) {
      this._simEvolution = i;
      this.erase();
      let s = t.getBalls();
      let n = e.getContext("ballOn");
      for (let t = 1, e = s.length; t !== e; ++t) {
        if (s[t].active && Math.pow(2, s[t].number) & n) {
          this._ballOnindices.push(t);
        }
      }
      this._ballCheckIndex = 0;
      this._pkIndex = 0;
      this._currentTaskIndex = 0;
      this._isBreakDirty = true;
      return true;
    }
    return false;
  }
  step(t, e, i) {
    if ((0, this._tasks[this._currentTaskIndex])(t, e, i)) {
      let i = this._routeCache;
      if (i.length === 0) {
        if (++this._currentTaskIndex >= this._tasks.length) {
          this._currentTaskIndex = -1;
          $t._randomRoute(i);
          return i.getAtIndex(0);
        } else {
          this._ballCheckIndex = 0;
          this._pkIndex = 0;
          return null;
        }
      }
      {
        this._currentTaskIndex = -1;
        let s = -1;
        let n = null;
        for (let t = 0, e = i.length; t !== e; ++t) {
          let e = i.getAtIndex(t);
          if (e.priority > s) {
            s = e.priority;
            n = e;
          }
        }
        if (n.pkIndex !== -1 && n.ballBIndex !== -1) {
          $t._chaos(n, t, e, this._props);
        }
        return n;
      }
    }
    return null;
  }
  static _randomRoute(t) {
    let e = Vt.set(Math.random(), 0, Math.random()).normalize();
    t.next(e.x, e.y, e.z, 0, Math.random() * 0.6, Math.random() * 0.05);
  }
  static _getPolyHorizEdge(t) {
    let e = t.edges;
    let i = Mt;
    for (let t = 0, s = e.length; t !== s; ++t) {
      if (Math.abs(e[t].vab.y) <= i) {
        return e[t];
      }
    }
    return null;
  }
  static _chaos(t, e, i, s) {
    if (Math.random() < 0.05) {
      return;
    }
    let n = i.getBallAtIndex(0);
    let r = i.getBallAtIndex(t.ballBIndex);
    let a = e.playArea.pockets[t.pkIndex];
    let o = n.position.distanceTo(r.position);
    let l = Vt.set(t.dx, t.dy, t.dz);
    let h = Ut.subVectors(a.position, r.position);
    h.y = 0;
    let c = h.length();
    let d = Bt.scaleVector(1 / c, h);
    let u = l.dot(d);
    let _ = this._sigmoid01(c - u * 1.8 * u, 0.5) * s.bcf;
    let p = Math.min(1, o / s.range) * s.abf;
    let f = (p *= p) + _;
    let g = (1 - Math.pow(Math.random(), s.chaoticSeed)) * f;
    let m = Ht.crossVectors(h, Ot.UNIT_Y).normalize();
    if (Math.random() > 0.5) {
      g *= -1;
    }
    m.scale((a.radius + r.radius) * g);
    if (t.pkIndex === 2 || t.pkIndex === 3) {
      g *= s.mpm;
    } else if (g < 1) {
      g *= s.bpm;
    }
    h.add(m);
    d.normalizeVector(h);
    let y = Nt.scaleVector(-r.radius - n.radius, d).add(r.position);
    let v = Gt.subVectors(y, n.position).normalize();
    t.dx = v.x;
    t.dy = v.y;
    t.dz = v.z;
  }
  static _sigmoid01(t, e) {
    return 1 / (1 + Math.pow(Math.E, -t / e));
  }
  static _checkSinglePK(t, e, i, s, n, r, a) {
    let o = Mt;
    let l = Ut;
    let h = Bt;
    let c = Nt;
    let d = Ft;
    let u = zt;
    let _ = Vt;
    let p = n.getBalls();
    let f = s.pockets;
    let g = f[i];
    l.subVectors(g.position, e.position);
    l.y = 0;
    h.normalizeVector(l);
    if (h.dot(g.normal) > g.maxHalfOpen) {
      return;
    }
    let m = l.length();
    if (!$t._isSegmentSafe(e.position, h, m, e.radius, p, t, e)) {
      return;
    }
    c.scaleVector(-e.radius - t.radius, h).add(e.position);
    if (!r.pointProjectionOnTable(c.x, c.y, c.z)) {
      return;
    }
    _.subVectors(c, t.position);
    let y = _.length();
    _.scale(1 / y);
    let v = _.dot(h);
    if (v < -o) {
      return;
    }
    if (!$t._isSegmentSafe(t.position, _, y - 0.002, t.radius + o, p, t, e)) {
      return;
    }
    let b = 0;
    let x = 0.97 - Math.min(1, y / 2) * 0.31;
    $t._vRef(_, h, x, d);
    for (let e = 0, s = f.length; e !== s; ++e) {
      let s = f[e].position;
      if (s.distanceToSq(c) < 0.34) {
        u.subVectors(s, c);
        u.y = 0;
        let n = u.dot(d);
        let r = wt.nIntersectSphereRay(s, t.radius + g.radius, c, d);
        if (n > 0 && r > 0) {
          b = i === e ? 1 : 2;
          break;
        }
      }
    }
    if (b === 2) {
      return;
    }
    let S = m / s.diagonal;
    let C = y / s.diagonal;
    let I = 0;
    let T = (C + S) * 0.2 * 0.5 + (1 - v) * S * 0.7;
    if (b === 1) {
      I = -0.99;
      T = Math.max(T, C * 0.7);
    }
    let A = ((1 - C) * 0.5 + (1 - S) * 0.45) * v + e.number * 0.05;
    let E = a.next(_.x, _.y, _.z, I, T, A);
    E.ballBIndex = e.index;
    E.pkIndex = i;
  }
  static _checkPassAbility(t, e, i, s, n, r, a, o, l, h) {
    let c = Mt;
    let d = s.getBalls();
    let u = Vt.subVectors(e.position, t.position);
    let _ = Ut.crossVectors(u, Ot.UNIT_Y).normalize();
    let p = Nt;
    let f = (-e.radius - t.radius) * o;
    let g = -f;
    let m = (g - f) * 0.2;
    while (f <= g) {
      p.scaleVector(f, _).add(e.position);
      u.subVectors(p, t.position);
      let s = u.length();
      u.scale(1 / s);
      if ($t._isSegmentSafe(t.position, u, s + a, t.radius + c, d, t, e)) {
        r.next(u.x, u.y, u.z, 0, Math.random() * 0.1 + s / i.diagonal * l, Math.random() * 0.1);
        return r.length >= h;
      }
      f += m;
    }
    return false;
  }
  static _vRef(t, e, i, s) {
    s.scaleVector(t.dot(e) * i, e);
    s.subVectors(t, s).normalize();
  }
  static _isSegmentSafe(t, e, i, s, n, ...r) {
    if (i < s) {
      return true;
    }
    for (let a = 0, o = n.length; a !== o; ++a) {
      let o = n[a];
      if (o.active && r.indexOf(o) === -1 && wt.nIntersectSphereADirLen(o.position, o.radius + s, t, e, i) !== 0) {
        return false;
      }
    }
    return true;
  }
  static _logRoute(t) {
    console.log("\tbackSpin: " + t.fbSpin);
    console.log("\tpriority: " + t.priority);
    console.log("\tdir: " + t.dx + ", " + t.dy + ", " + t.dz);
  }
}
var te = new class {
  constructor() {
    let t = new $t();
    this._selectedIndex = -1;
    this._list = [{
      instance: t,
      userInfo: o.makeUserInfo("ai1", "AI-1", 2.5, "stickAlpha"),
      range: 1.9,
      abf: 1.2,
      bcf: 1.6,
      chaoticSeed: 3,
      mpm: 0.8,
      bpm: 1.2
    }, {
      instance: t,
      userInfo: o.makeUserInfo("ai2", "AI-2", 4, "stickAlpha"),
      range: 2.5,
      abf: 1,
      bcf: 1,
      chaoticSeed: 3,
      mpm: 0.7,
      bpm: 1
    }, {
      instance: t,
      userInfo: o.makeUserInfo("ai3", "AI-3", 5, "stickAlpha"),
      range: 3.3,
      abf: 0.72,
      bcf: 0.82,
      chaoticSeed: 2,
      mpm: 0.45,
      bpm: 0.8
    }];
  }
  setSelectedIndex(t) {
    this._selectedIndex = t;
  }
  getSelectedAIInfo() {
    if (this._selectedIndex < 0 || this._selectedIndex >= this._list.length) {
      return null;
    } else {
      return this._list[this._selectedIndex].userInfo;
    }
  }
  getSelectedAIInstance() {
    if (this._selectedIndex < 0 || this._selectedIndex >= this._list.length) {
      return null;
    }
    {
      let t = this._list[this._selectedIndex];
      let e = t.instance;
      e.setFactors(t);
      return e;
    }
  }
  getInfoList() {
    let t = [];
    let e = this._list;
    for (let i = 0, s = e.length; i !== s; ++i) {
      t[i] = e[i].userInfo;
    }
    return t;
  }
}();
class ee extends f {
  constructor() {
    super();
  }
  asyncLaunch(t) {
    let e = Object.create(null);
    e.sceneId = p.getGameDefineData("sceneId");
    e.ballSet = p.getGameDefineData("ballSet");
    e.ballRadius = p.getGameDefineData("ballRadius");
    t(e);
  }
  setSelectedAIIndex(t) {
    te.setSelectedIndex(t);
  }
}
const ie = document.createElement("div");
class se extends r {
  static parseUI(t) {
    ie.innerHTML = t;
    return ie.firstChild;
  }
  get needsUpdate() {
    return this._needsUpdate;
  }
  get active() {
    throw new Error("Naming change: use isActing instead");
  }
  get isActive() {
    return this._isActive;
  }
  get element() {
    return this._element;
  }
  get id() {
    return this._id;
  }
  constructor(t, e) {
    super();
    this._id = t;
    this.group = 0;
    this._styleOpts = Object.create(null);
    if (e) {
      this._styleOpts.propName = e.propName || "display";
      this._styleOpts.on = e.on || "block";
      this._styleOpts.off = e.off || "none";
    } else {
      this._styleOpts.propName = "display";
      this._styleOpts.on = "block";
      this._styleOpts.off = "none";
    }
    this._element = this._createElement();
    this._tween = this._createTween();
    if (this._tween) {
      this._tween.onUpdateRequired(() => {
        this.requireUpdate();
      });
    }
    this._needsUpdate = false;
    this._isActive = true;
    this.deactivate(true);
  }
  _createElement() {
    throw new Error("BaseUIComponent._createElement: override me, and DO NOT call super!");
  }
  _createTween() {
    return null;
  }
  requireUpdate() {
    this._needsUpdate = true;
  }
  activate(t) {
    if (!this._isActive) {
      this._isActive = true;
      this._onActivate();
      if (this._tween) {
        if (t) {
          this._tween.end();
        } else {
          this._tween.play();
        }
      } else {
        this._element.style[this._styleOpts.propName] = this._styleOpts.on;
      }
    }
    return this;
  }
  _onActivate() {
    this._bindEvents();
  }
  _bindEvents() {}
  deactivate(t) {
    if (this._isActive) {
      this._isActive = false;
      this._onDeactivate();
      if (this._tween) {
        if (t) {
          this._tween.pause(0);
        } else {
          this._tween.reverse();
        }
      } else {
        this._element.style[this._styleOpts.propName] = this._styleOpts.off;
      }
    }
    return this;
  }
  _onDeactivate() {
    this._unbindEvents();
  }
  _unbindEvents() {}
  update(t) {
    this._needsUpdate = false;
    if (this._tween && this._tween.needsUpdate && this._tween.update(t)) {
      this._needsUpdate = true;
    }
    return this._needsUpdate;
  }
}
class ne {
  get needsUpdate() {
    return this._needsUpdate;
  }
  get element() {
    return this._element;
  }
  get display() {
    return this._display;
  }
  set display(t) {
    if (this._display !== t) {
      this._display = t;
      this._needsUpdate = true;
      if (this._weakParent) {
        this._weakParent.requireUpdate();
      }
    }
  }
  get selected() {
    return this._selected;
  }
  set selected(t) {
    t *= this._enabled;
    if (this._selected !== t) {
      this._selected = t;
      this._needsUpdate = true;
      if (this._weakParent) {
        this._weakParent.requireUpdate();
      }
    }
  }
  get hovered() {
    return this._hovered;
  }
  set hovered(t) {
    t *= this._enabled;
    if (this._hovered !== t) {
      this._hovered = t;
      this._needsUpdate = true;
      if (this._weakParent) {
        this._weakParent.requireUpdate();
      }
    }
  }
  get enabled() {
    return this._enabled;
  }
  get index() {
    return this._index;
  }
  constructor(t, e, i, s) {
    this._element = document.createElement("div");
    this._element.className = "side-button";
    this._inner = document.createElement("div");
    this._inner.className = "inner label-div-420";
    this._inner.innerHTML = e.toUpperCase();
    this._element.appendChild(this._inner);
    this._element.style.display = "none";
    this._isHidding = true;
    this._needsUpdate = false;
    this._weakParent = t;
    this._index = i;
    if (s) {
      this._element.className += " disabled";
      this._enabled = 0;
    } else {
      this._enabled = 1;
    }
    this._display = 0;
    this._selected = 0;
    this._hovered = 0;
    this._width = 0;
    this._height = 0;
    this._renderedDisplay = -1;
    this._renderedOutterColor = -1;
    this._renderedInnerColor = -1;
  }
  update() {
    this._needsUpdate = false;
    const t = this._element;
    if (this._display < 0.000001) {
      if (!this._isHidding) {
        this._isHidding = true;
        t.style.display = "none";
      }
      return false;
    }
    {
      if (this._isHidding) {
        this._isHidding = false;
        t.style.display = "inline-block";
      }
      let e = t.style;
      let i = this._inner.style;
      if (this._width <= 0) {
        let i = t.getBoundingClientRect();
        if (i.width === 0) {
          e.visibility = "hidden";
          this._needsUpdate = true;
          return true;
        }
        e.visibility = "inherit";
        this._width = i.width;
        this._height = i.height;
      }
      let s = this._display;
      if (s !== this._renderedDisplay) {
        this._renderedDisplay = s;
        let t = q.Power1.easeOut(s > 0.15 ? 1 : s / 0.15) - 1;
        let n = q.Power1.easeInOut(s) - 1;
        e.transform = "translate3d(" + this._width * t + "px,0,0)";
        i.transform = "translate3d(" + this._width * 2 * n + "px,0,0)";
      }
      if (this._enabled) {
        let t;
        let n = this._hovered || this._selected;
        let r = 1 - s + n * s;
        let a = 1 - n;
        if (r !== this._renderedOutterColor) {
          this._renderedOutterColor = r;
          t = Math.round(r * 255);
          e.backgroundColor = "rgba(" + t + "," + t + "," + t + ", 0.9)";
        }
        if (a !== this._renderedInnerColor) {
          this._renderedInnerColor = a;
          t = Math.round(a * 213);
          i.color = "rgb(" + t + "," + t + "," + t + ")";
        }
      }
      return this._needsUpdate;
    }
  }
}
class re extends se {
  get clickedIndex() {
    return this._clickedIndex;
  }
  constructor(t, e) {
    super(t, e);
    this._clickedIndex = -1;
    this._onItemHover = t => {
      let e = this._getButtonByElement(t.target);
      if (e) {
        e.hovered = 1;
      }
    };
    this._onItemHoverOut = t => {
      let e = this._getButtonByElement(t.target);
      if (e) {
        e.hovered = 0;
      }
    };
    this._onItemClick = t => {
      if (!this._isActive) {
        return;
      }
      let e = this._getButtonByElement(t.target);
      if (e && e.enabled && !e.selected) {
        e.selected = 1;
        this._clickedIndex = e.index;
        this.deactivate();
      }
    };
  }
  _onActivate() {
    this.unselectAll();
    this.unhoverAll();
    this._clickedIndex = -1;
    this._tween.timeScale = 1;
    super._onActivate();
  }
  _onDeactivate() {
    this._tween.timeScale = 1.3;
    super._onDeactivate();
  }
  _bindEvents() {
    this.element.addEventListener("mouseover", this._onItemHover, false);
    this.element.addEventListener("mouseout", this._onItemHoverOut, false);
    this.element.addEventListener("click", this._onItemClick, false);
  }
  _unbindEvents() {
    this.element.removeEventListener("mouseover", this._onItemHover, false);
    this.element.removeEventListener("mouseout", this._onItemHoverOut, false);
    this.element.removeEventListener("click", this._onItemClick, false);
  }
  unselectAll() {
    var t = this._bns;
    for (var e = 0, i = t.length; e !== i; ++e) {
      t[e].selected = 0;
    }
  }
  unhoverAll() {
    var t = this._bns;
    for (var e = 0, i = t.length; e !== i; ++e) {
      t[e].hovered = 0;
    }
  }
  update(t) {
    this._needsUpdate = false;
    if (this._tween.needsUpdate && this._tween.update(t)) {
      this._needsUpdate = true;
    }
    var e = this._bns;
    for (var i = 0, s = e.length; i !== s; ++i) {
      if (e[i].needsUpdate && e[i].update()) {
        this._needsUpdate = true;
      }
    }
    return this._needsUpdate;
  }
  _getButtonByElement(t) {
    var e = this._bns;
    for (var i = 0, s = e.length; i !== s; ++i) {
      if (e[i].element === t) {
        return e[i];
      }
    }
    return null;
  }
  _createElement() {
    let t;
    let e;
    let i = [{
      label: "single play"
    }, {
      label: "practice"
    }, {
      label: "about"
    }];
    let s = document.createElement("div");
    s.className = "game-side-menu";
    let n = [];
    for (let r = 0, a = i.length; r !== a; ++r) {
      if (typeof i[r] == "string") {
        t = i[r];
        e = false;
      } else {
        t = i[r].label;
        e = i[r].disabled;
      }
      let a = new ne(this, t, r, e);
      n.push(a);
      s.appendChild(a.element);
    }
    this._bns = n;
    return s;
  }
  _createTween() {
    let t = new X();
    const e = this._bns;
    let i = [];
    i.push(new j(t => {
      if (t.r === 0) {
        if (t.displayed) {
          t.displayed = false;
          this._element.style.display = this._styleOpts.off;
        }
      } else if (!t.displayed) {
        t.displayed = true;
        this._element.style.display = this._styleOpts.on;
      }
    }).reset({
      r: 0
    }, {
      r: 1
    }, q.defaultEase, 0.016));
    for (let t = 0, s = e.length; t !== s; ++t) {
      i.push(new Y(e[t]).reset({
        display: 0
      }, {
        display: 1
      }, q.defaultEase, 0.25, t * 0.05));
    }
    return t.reset(i);
  }
}
const ae = Object.create(null);
ae.EMPTY = 0;
ae.LOADING = 1;
ae.MESSAGE = 2;
ae.CONTENT = 3;
const oe = Object.create(null);
oe.INFO = 0;
oe.SUCCESS = 1;
oe.WARNING = 2;
oe.ERROR = 3;
const le = ["", "success-copy", "warning-copy", "error-copy"];
class he {
  static _createBodyCopy() {
    let t = document.createElement("p");
    t.className = "box-body-copy";
    return t;
  }
  static _createLoadingIcon() {
    let t = document.createElement("div");
    t.className = "loading-32 sprite endless-r";
    return t;
  }
  static getMessageTypeClass(t) {
    return le[t];
  }
  get container() {
    return this._container;
  }
  get state() {
    return this._state;
  }
  constructor(t) {
    this._container = document.createElement("div");
    this._container.className = "box-body";
    this._state = 0;
    this._loadingIcon = null;
    this._copy = null;
    this._messageType = 0;
    if (t) {
      t.appendChild(this._container);
    }
  }
  empty() {
    let t = this._container;
    while (t.firstChild) {
      t.removeChild(t.firstChild);
    }
    this._state;
    ae.EMPTY;
    return this;
  }
  message(t, e = 0) {
    if (this._state !== ae.MESSAGE) {
      if (this._state !== ae.EMPTY) {
        this.empty();
      }
      this._copy ||= he._createBodyCopy();
      this._container.appendChild(this._copy);
      this._state = ae.MESSAGE;
    }
    this._copy.innerHTML = t || "";
    if (this._messageType !== e) {
      let t = this._messageType;
      if (t !== 0) {
        this._copy.classList.remove(le[t]);
      }
      this._messageType = e;
      if (e !== 0) {
        this._copy.classList.add(le[e]);
      }
    }
    return this;
  }
  loading() {
    if (this._state !== ae.LOADING) {
      if (this._state !== ae.EMPTY) {
        this.empty();
      }
      this._loadingIcon ||= he._createLoadingIcon();
      this._container.appendChild(this._loadingIcon);
      this._state = ae.LOADING;
    }
    return this;
  }
  pushContent(t) {
    this._container.appendChild(t);
    this._state = ae.CONTENT;
    return this;
  }
  replaceContent(t) {
    this._container.innerHTML = t;
    this._state = ae.CONTENT;
    return this;
  }
}
const ce = Object.create(null);
ce.USER_CLOSE = "u_close";
ce.CLOSE = "close";
ce.ITEM_CLICK = "i_click";
ce.CONFIRM = "confirm";
var de = ce;
class ue extends se {
  constructor(t, e) {
    super(t, e);
    this._isPinning = false;
    this._onCloseClick = () => {
      this.emit(de.USER_CLOSE, this);
    };
  }
  _createElement() {
    let t = document.createElement("div");
    t.className = "game-box";
    this._element = t;
    this._head = this._createBoxHead(t);
    this._closeBn = null;
    return t;
  }
  _createBoxHead(t) {
    let e = document.createElement("h1");
    e.className = "box-head bright-copy";
    if (t) {
      t.appendChild(e);
    }
    return e;
  }
  _createCloseIcon(t) {
    let e = document.createElement("div");
    e.className = "close-icon-s sprite close-button";
    if (t) {
      t.appendChild(e);
    }
    return e;
  }
  _bindEvents() {
    if (this._closeBn) {
      this._closeBn.addEventListener("click", this._onCloseClick, false);
    }
  }
  _unbindEvents() {
    if (this._closeBn) {
      this._closeBn.removeEventListener("click", this._onCloseClick, false);
    }
  }
  _addBoxClass(...t) {
    let e = this._element.classList;
    for (let i = 0, s = t.length; i !== s; ++i) {
      e.add(t[i]);
    }
    return this;
  }
  head(t) {
    this._head.innerHTML = t || "";
    return this;
  }
  data(t, e) {
    throw new Error("BaseGameBox.data needs to be overridden");
  }
  pin(t) {
    if (this._isPinning !== t) {
      this._isPinning = t;
      if (this._closeBn) {
        this._closeBn.style.display = t ? "none" : "block";
      }
    }
    return this;
  }
}
class _e extends ue {
  get enabled() {
    return this._enabled;
  }
  get blocked() {
    return this._blocked;
  }
  set blocked(t) {
    if (this._blocked !== t) {
      this._blocked = t;
      let e = !t && this._enabled;
      if (this._composedEnabled !== e) {
        this._composedEnabled = e;
        this._onEnabledChanged(e);
      }
    }
  }
  _setEnabled(t) {
    if (this._enabled !== t) {
      this._enabled = t;
      let e = t && !this._blocked;
      if (this._composedEnabled !== e) {
        this._composedEnabled = e;
        this._onEnabledChanged(e);
      }
    }
  }
  get lockScreen() {
    return this._lockScreen;
  }
  static _emitItemClickAction(t, e) {
    let i = undefined;
    let s = undefined;
    let n = null;
    let r = e.currentTarget;
    let a = e.target;
    while (a !== r && (i || (n = a.dataset) === undefined || (i = n.action || undefined), a.tagName !== "SECTION" || (s = a.dataset.sid) === undefined)) {
      a = a.parentNode;
    }
    if (s) {
      t.emit(de.ITEM_CLICK, s, i);
    }
  }
  constructor(t, e) {
    super(t, e);
    this._lockScreen = true;
    this._enabled = true;
    this._blocked = false;
    this._composedEnabled = true;
    this._addBoxClass("stack-box");
    this._onBodyClick = t => _e._emitItemClickAction(this, t);
  }
  _createElement() {
    let t = super._createElement();
    this._foot = document.createElement("div");
    this._foot.className = "box-foot";
    this._buttons = [];
    this._bodies = [];
    this._clickableBodies = [];
    this._closeBn = this._createButton("CANCEL");
    t.appendChild(this._foot);
    return t;
  }
  _createButton(t, e = false) {
    let i = document.createElement("button");
    i.className = "default-button";
    i.innerHTML = t;
    if (e) {
      this._foot.insertBefore(i, this._foot.firstChild);
    } else {
      this._foot.appendChild(i);
    }
    this._buttons.push(i);
    return i;
  }
  _createBody(t) {
    let e = new he();
    this._element.insertBefore(e.container, this._foot);
    this._bodies.push(e);
    if (t) {
      this._clickableBodies.push(e);
    }
    return e;
  }
  _onActivate() {
    super._onActivate();
  }
  _onDeactivate() {
    super._onDeactivate();
    this.emit(de.CLOSE, this);
  }
  _bindEvents() {
    super._bindEvents();
    let t = this._clickableBodies;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].container.addEventListener("click", this._onBodyClick, false);
    }
  }
  _unbindEvents() {
    super._unbindEvents();
    let t = this._clickableBodies;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].container.removeEventListener("click", this._onBodyClick, false);
    }
  }
  closeLabel(t) {
    if (this._closeBn) {
      this._closeBn.innerHTML = t;
    }
    return this;
  }
  _onEnabledChanged(t) {
    const e = this._buttons;
    const i = this._bodies;
    for (let i = 0, s = e.length; i !== s; ++i) {
      e[i].disabled = !t;
    }
    for (let e = 0, s = i.length; e !== s; ++e) {
      if (t) {
        i[e].container.classList.remove("disabled");
      } else {
        i[e].container.classList.add("disabled");
      }
    }
  }
}
import * as pe from "./57.js";
class fe extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("SELECT LEVEL")._addBoxClass("difficulty-box");
  }
  _createElement() {
    let t = super._createElement();
    let e = this._createBody(true);
    e.empty();
    let i = te.getInfoList();
    for (let t = 0, n = i.length; t !== n; ++t) {
      let n = fe.parseUI(pe);
      n.setAttribute("data-sid", i[t].userId);
      let r = n.querySelector(".ai-name");
      r.innerHTML = i[t].displayName;
      let a = n.querySelector(".diff-dots");
      let o = n.querySelector(".diff-desp");
      let l = i[t].level;
      if (l <= 3) {
        o.innerHTML = "EASY";
        r.classList.add("easy");
      } else if (l < 5) {
        o.innerHTML = "NORMAL";
        r.classList.add("normal");
      } else {
        o.innerHTML = "HARD";
        r.classList.add("hard");
      }
      let h = "";
      for (var s = 0; s < 10; ++s) {
        h += l > 0.5 ? "<div class=\"diff-dot diff-dot-full\"></div>" : l > 0 ? "<div class=\"diff-dot diff-dot-half\"></div>" : "<div class=\"diff-dot\"></div>";
        l -= 1;
      }
      a.innerHTML = h;
      e.pushContent(n);
    }
    return t;
  }
}
import * as ge from "./56.js";
class me extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("ABOUT").closeLabel("CLOSE")._addBoxClass("about-box");
  }
  _createElement() {
    let t = super._createElement();
    this._body = this._createBody(false).replaceContent(ge);
    ge = null;
    return t;
  }
}
const ye = window.gtag || null;
class ve extends At {
  constructor(t) {
    super(t);
    this._model = new ee();
    this._homeMainMenu = null;
    this._enterAnimation = null;
    this._onDifficultyItemClick = t => {
      ye("event", "select", {
        event_category: "ai",
        event_label: t
      });
      switch (t) {
        case "ai1":
          this._model.setSelectedAIIndex(0);
          this._uiLayer.closeBox("hmDifBox");
          this.emit(y.CHANGE_CONTROLLER, "game");
          break;
        case "ai2":
          this._model.setSelectedAIIndex(1);
          this._uiLayer.closeBox("hmDifBox");
          this.emit(y.CHANGE_CONTROLLER, "game");
          break;
        case "ai3":
          this._model.setSelectedAIIndex(2);
          this._uiLayer.closeBox("hmDifBox");
          this.emit(y.CHANGE_CONTROLLER, "game");
          break;
        default:
          0;
      }
    };
    this._onBoxClosed = () => {
      this._homeMainMenu.activate();
    };
  }
  _registerUI() {
    let t = this._uiLayer;
    if (!t.hasRegisteredUI("hmMainMenu")) {
      t.registerUI(new re("hmMainMenu"));
    }
    if (!t.hasRegisteredBox("hmDifBox")) {
      t.registerBox(new fe("hmDifBox"));
    }
    if (!t.hasRegisteredBox("aboutBox")) {
      t.registerBox(new me("aboutBox"));
    }
  }
  _bindUI() {
    this._homeMainMenu = this._uiLayer.getRegisteredUI("hmMainMenu");
  }
  _unbindUI() {
    this._homeMainMenu = null;
  }
  _onItemsReady() {
    this._enterAnimation ||= new j(t => {
      let e = this._gView.camera;
      e.position.y = t.y;
      e.position.x = t.cx + Math.sin(t.angle) * t.radius;
      e.position.z = t.cz + Math.cos(t.angle) * t.radius;
      e.lockedTarget.x = t.lookAtX;
      e.lockedTarget.y = t.lookAtY;
      e.lockedTarget.z = t.lookAtZ;
      this._gView.requireRender();
    });
    super._onItemsReady();
  }
  enter() {
    const t = this._gView.camera;
    const e = this._gView.playArea.position;
    const i = t.position.x - e.x;
    const s = t.position.z - e.z;
    const n = Math.sqrt(i * i + s * s);
    const r = Math.atan2(i, s);
    const a = Math.PI;
    let o;
    let l = -70 / 180 * a;
    let h = l - r;
    if (h > a) {
      l -= a * 2;
    } else if (h < -a) {
      l += a * 2;
    }
    o = 0.5;
    o += Math.abs(l - r) / a * 2.5;
    if ((o += Math.abs(3.1 - n) * 0.5) > 3.5) {
      o = 3.5;
    }
    this._enterAnimation.reset({
      radius: n,
      angle: r,
      y: t.position.y,
      lookAtX: t.lockedTarget.x,
      lookAtY: t.lockedTarget.y,
      lookAtZ: t.lockedTarget.z
    }, {
      radius: 3.1,
      angle: l,
      y: this._model.getControllerSetting().eyeStandHeight,
      lookAtX: e.x,
      lookAtY: e.y,
      lookAtZ: e.z
    }, q.Power1.easeInOut, o, 0.1).play();
    this._enterAnimation.target.cx = e.x;
    this._enterAnimation.target.cz = e.z;
    super.enter();
  }
  updateEntering(t) {
    let e = this._enterAnimation;
    if (e.needsUpdate) {
      e.update(t.dt);
    } else if (e.isComplete()) {
      this.emit(m.ENTERED);
    }
  }
  action() {
    this._homeMainMenu.activate();
    super.action();
  }
  updateActing(t) {
    if (!!this._homeMainMenu.needsUpdate && !this._homeMainMenu.update(t.dt) && !this._homeMainMenu.isActive) {
      this._confirmMenuClick();
    }
  }
  _confirmMenuClick() {
    switch (this._homeMainMenu.clickedIndex) {
      case 0:
        ye("event", "menu_click", {
          event_category: "game_page",
          event_label: "single_play"
        });
        this._uiLayer.popBox("hmDifBox").on(de.CLOSE, this._onBoxClosed).on(de.ITEM_CLICK, this._onDifficultyItemClick);
        break;
      case 1:
        ye("event", "menu_click", {
          event_category: "game_page",
          event_label: "practice"
        });
        this._model.setSelectedAIIndex(-1);
        this.emit(y.CHANGE_CONTROLLER, "game");
        break;
      case 2:
        ye("event", "menu_click", {
          event_category: "game_page",
          event_label: "about"
        });
        this._uiLayer.popBox("aboutBox").on(de.CLOSE, this._onBoxClosed);
        break;
      default:
        0;
        this._homeMainMenu.activate();
    }
  }
  releaseControls() {
    this._homeMainMenu.unhoverAll();
  }
  exit() {
    this._homeMainMenu.deactivate();
    super.exit();
  }
  updateExiting(t) {
    if (this._homeMainMenu.needsUpdate) {
      this._homeMainMenu.update(t.dt);
    } else if (!this._homeMainMenu.isActive) {
      this.emit(m.EXITED);
    }
  }
}
import * as be from "./31.js";
var xe = be;
import * as Se from "./55.js";
var Ce = Se;
import * as Ie from "./15.js";
var Te = Ie;
let Ae = 0;
class Ee extends f {
  get gState() {
    return this._gState;
  }
  get players() {
    return this._players;
  }
  get nPlayers() {
    return this._players.length;
  }
  constructor() {
    super();
    this._players = [];
    this._gContext = o.makeGContext();
    this._refResult = o.makeRefResult();
    this._gState = Te.NO_GAME;
    this._locRef = null;
  }
  release() {
    this.removeAllListeners()._changeState(Te.NO_GAME);
    this._locRef = null;
    for (let t = 0, e = this._players.length; t !== e; ++t) {
      this._players[t].dispose();
    }
    this._players.length = 0;
  }
  asyncLaunch(t) {
    if (this._gState !== Te.NO_GAME) {
      this.release();
    }
    this._changeState(Te.PENDING);
    let e = Object.create(null);
    e.sceneId = p.getGameDefineData("sceneId");
    e.ballSet = p.getGameDefineData("ballSet");
    e.ballRadius = p.getGameDefineData("ballRadius");
    e.ballMass = p.getGameDefineData("ballMass");
    e.stickName = [];
    let i = p.getGameDefineData("refId");
    let s = this._players;
    s.push(new xe(p.getLocalUserInfo(), xe.PLAYER_TYPE_USER));
    let n = te.getSelectedAIInfo();
    if (n) {
      s.push(new xe(n, xe.PLAYER_TYPE_AI));
    }
    for (let t = 0, i = s.length; t !== i; ++t) {
      let i = s[t].getInfoData("stickName");
      if (e.stickName.indexOf(i) === -1) {
        e.stickName.push(i);
      }
    }
    this._locRef = Ce.getInstance(i);
    t(e);
  }
  getLocalAIInstance() {
    return te.getSelectedAIInstance();
  }
  reqReset(t) {
    if (this._gState & (Te.ERROR | Te.NO_GAME)) {
      return undefined;
    }
    let e = this._gState === Te.PENDING;
    this._changeState(Te.JUDGING);
    return this._onResetResponse(t, e, Ae++ % this._players.length, 0);
  }
  _onResetResponse(t, e, i, s) {
    for (let t = 0, e = this._players.length; t !== e; ++t) {
      this._players[t].clearScores();
    }
    if (e) {
      this._locRef.syncAreaWithSimulator(t);
    }
    this._gContext.playerIndex = i;
    this._gContext.nRounds = s;
    this._locRef.resetGContext(this._gContext);
    return this._response(t.reset(true, true), "restart");
  }
  reqEditorReset(t, e, i) {
    if (this._gState & (Te.SIMULATING | Te.READY)) {
      this._changeState(Te.JUDGING);
      this._gContext.playerIndex = e !== undefined ? e : 0;
      this._gContext.nRounds = 0;
      this._gContext.inHand = 1;
      this._gContext.ballOn = i !== undefined ? i : this._locRef.sysReservedBallOn;
      return this._response(t.reset(false, true));
    }
  }
  reqRespotCueball(t, e) {
    if (this._gState === Te.READY) {
      this._changeState(Te.JUDGING);
      if (this._locRef.projectionInSideValidRegion(t.x, t.y, t.z) && (t.y = e.spotY, !e.touchBalls(0, t))) {
        return this._onRespotCueballResponse(e, t.x, t.y, t.z);
      } else {
        return this._response(e);
      }
    }
  }
  _onRespotCueballResponse(t, e, i, s) {
    t.respotIndexXYZ(0, e, i, s);
    if (this._gContext.inHand > 1) {
      this._gContext.inHand = 1;
    }
    return this._response(t);
  }
  reqRoundResult(t) {
    if (this._gState === Te.SIMULATING) {
      this._changeState(Te.JUDGING);
      return this._locRoundResultResponse(t);
    }
  }
  _locRoundResultResponse(t) {
    let e = this._refResult;
    this._locRef.checkResult(this._gContext, t, e);
    let i = this._gContext.playerIndex;
    this._gContext.nRounds++;
    if (e.score > 0) {
      this._players[i].pts += e.score;
      this._players[i].scoreCount++;
      this._players[i].brk += e.score;
    } else {
      this._players[i].penalty += e.score;
      this._players[i].brk = 0;
      this._gContext.playerIndex = (i + 1) % this._players.length;
    }
    return this._response(t, e);
  }
  reportPlayerStroke(t) {
    return this._gState === Te.READY && t === this._gContext.playerIndex && (this._players[t].shootingCount++, this._changeState(Te.SIMULATING), true);
  }
  _changeState(t) {
    if (this._gState !== t) {
      this._gState = t;
      this.emit("gstate_change", t);
    }
  }
  _response(t, e) {
    let i = 0;
    while (t.nAwakened !== 0) {
      if (++i > 200) {
        throw new Error("too much ff(>200), must be some error!");
      }
      t.step(0.1);
    }
    t.save();
    this._changeState(Te.READY);
    if (e === undefined) {
      this.emit("response");
    } else {
      this.emit("response", e);
    }
  }
  isValidInHandPositionUnderRay(t, e, i, s) {
    return !!this._locRef && !!this._locRef.intersectionRayValidRegionPlane(t, e, s) && !!this._locRef.projectionInSideValidRegion(s.x, s.y, s.z) && (s.y = i.spotY, !i.touchBalls(0, s));
  }
  getLocValidRegionGeoCenter() {
    if (this._locRef) {
      return this._locRef.validRegionGeoCenter;
    } else {
      return null;
    }
  }
  pointProjectionOnTable(t, e, i) {
    return this._locRef.projectionOnTable(t, e, i);
  }
  getContext(t) {
    return this._gContext[t];
  }
  getPlayer(t) {
    return this._players[t];
  }
}
import * as we from "./50.js";
var Re = we;
import * as ke from "./27.js";
var Pe = ke;
import * as De from "./28.js";
var Le = De;
import * as Oe from "./26.js";
var Me = Oe;
import * as Ue from "./48.js";
var Be = Ue;
import * as Ne from "./30.js";
var Ve = Ne;
class Fe {
  get state() {
    return this._state;
  }
  set state(t) {
    if (this._state !== t) {
      this._state = t;
      if (this._enabled) {
        this._cancelKeyboards(t);
        this._onPointerUp();
      }
    }
  }
  get enabled() {
    return this._enabled;
  }
  set enabled(t) {
    if (this._enabled !== t) {
      this._enabled = t;
      if (!t) {
        this._cancelKeyboards(0);
        this._onPointerUp();
      }
    }
  }
  constructor() {
    this._enabled = true;
    this._state = 0;
    this.supportsPointer = !!window.PointerEvent;
    this._evtList = Object.create(null);
    this._keyList = Object.create(null);
    this._pointerList = Object.create(null);
    this._isDragging = false;
    this._onKeyDown = t => {
      if (t.repeat || !this._enabled) {
        return;
      }
      if (t.altKey || t.metaKey) {
        t.preventDefault();
        return this._cancelKeyboards(0);
      }
      const e = this._keyList[t.keyCode + ""];
      if (e && e.ss & this._state && !e.triggered) {
        t.preventDefault();
        e.triggered = true;
        e.down();
      }
    };
    this._onKeyUp = t => {
      const e = this._keyList[t.keyCode + ""];
      if (e && e.triggered) {
        t.preventDefault();
        e.triggered = false;
        if (e.up !== undefined) {
          e.up();
        }
      }
    };
    this._onPointerDown = null;
    this._onPointerDownPressOnly = t => {
      if (!this._enabled) {
        return;
      }
      const e = this._pointerList.press;
      if (e.ss & this._state) {
        e.fn(t.clientX, t.clientY, t.altKey || t.metaKey);
      }
    };
    this._onPointerDownDragOnly = t => {
      if (this._isDragging || !this._enabled) {
        return;
      }
      if (this._pointerList.drag.ss & this._state) {
        this._isDragging = true;
        if (this.supportsPointer) {
          t.target.setPointerCapture(t.pointerId);
        }
      }
    };
    this._onPointerDownPressAndDrag = t => {
      this._onPointerDownDragOnly(t);
      this._onPointerDownPressOnly(t);
    };
    this._onPointerMove = null;
    this._onPointerMoveNoFrag = t => {
      if (!this._enabled) {
        return;
      }
      t.preventDefault();
      const e = this._pointerList.move;
      if (e.ss & this._state) {
        e.fn(t.clientX, t.clientY, t.altKey || t.metaKey);
      }
    };
    this._onPointerMoveDragOnly = t => {
      if (!this._isDragging || !this._enabled) {
        return;
      }
      t.preventDefault();
      const e = this._pointerList.drag;
      if (e.ss & this._state) {
        e.fn(t.movementX, t.movementY, t.altKey || t.metaKey);
      }
    };
    this._onPointerMoveAndDrag = t => {
      this._onPointerMoveNoFrag(t);
      this._onPointerMoveDragOnly(t);
    };
    this._onPointerUp = t => {
      if (this._isDragging) {
        this._isDragging = false;
        if (t) {
          t.preventDefault();
          if (this.supportsPointer) {
            t.target.releasePointerCapture(t.pointerId);
          }
        }
      }
    };
    this._onWheel = t => {
      if (!this._enabled) {
        return;
      }
      const e = this._pointerList.wheel;
      if (e.ss & this._state) {
        t.preventDefault();
        let i = t.deltaY * (1 + t.deltaMode * 39);
        e.fn(i, t.altKey || t.metaKey);
      }
    };
    this._onBlur = () => {
      this._cancelKeyboards(0);
      this._onPointerUp();
    };
  }
  initialize(t, e) {
    const i = this._evtList;
    let s = false;
    if (t !== undefined) {
      let e = 0;
      this._keyList = Object.create(null);
      for (let i in t) {
        let s = t[i];
        if (!s) {
          continue;
        }
        const n = i.split("|");
        for (let t = 0, i = n.length; t !== i; ++t) {
          let i = Object.create(null);
          i.triggered = false;
          i.ss = s.ss || 0;
          i.down = s.down;
          if (s.up) {
            i.up = s.up;
          }
          if (!i.ss) {
            console.warn("handler \"" + i[t] + "\" will never be triggered since ss is 0");
          }
          this._keyList[n[t]] = i;
          e++;
        }
      }
      if (e > 0) {
        s = true;
        i.keydown = this._onKeyDown;
        i.keyup = this._onKeyUp;
      }
    }
    if (e !== undefined) {
      this._pointerList = Object.create(null);
      let t = 0;
      let n = 0;
      let r = 0;
      let a = false;
      if (e.press) {
        this._pointerList.press = Object.create(null);
        this._pointerList.press.ss = e.press.ss || 0;
        this._pointerList.press.fn = e.press.fn;
        if (!this._pointerList.press.ss) {
          console.warn("handler \"press\" will never be triggered since ss is 0");
        }
        t |= 1;
      }
      if (e.move) {
        this._pointerList.move = Object.create(null);
        this._pointerList.move.ss = e.move.ss || 0;
        this._pointerList.move.fn = e.move.fn;
        if (!this._pointerList.move.ss) {
          console.warn("handler \"move\" will never be triggered since ss is 0");
        }
        n |= 1;
      }
      if (e.drag) {
        this._pointerList.drag = Object.create(null);
        this._pointerList.drag.ss = e.drag.ss || 0;
        this._pointerList.drag.fn = e.drag.fn;
        if (!this._pointerList.drag.ss) {
          console.warn("handler \"drag\" will never be triggered since ss is 0");
        }
        t |= 2;
        n |= 2;
        a = true;
        s = true;
      }
      if (e.wheel) {
        this._pointerList.wheel = Object.create(null);
        this._pointerList.wheel.ss = e.wheel.ss || 0;
        this._pointerList.wheel.fn = e.wheel.fn;
        if (!this._pointerList.wheel.ss) {
          console.warn("handler \"wheel\" will never be triggered since ss is 0");
        }
        r |= 1;
      }
      this._onPointerDown = null;
      switch (t) {
        case 1:
          this._onPointerDown = this._onPointerDownPressOnly;
          break;
        case 2:
          this._onPointerDown = this._onPointerDownDragOnly;
          break;
        case 3:
          this._onPointerDown = this._onPointerDownPressAndDrag;
      }
      this._onPointerMove = null;
      switch (n) {
        case 1:
          this._onPointerMove = this._onPointerMoveNoFrag;
          break;
        case 2:
          this._onPointerMove = this._onPointerMoveDragOnly;
          break;
        case 3:
          this._onPointerMove = this._onPointerMoveAndDrag;
      }
      if (this._onPointerDown) {
        if (this.supportsPointer) {
          i.pointerdown = this._onPointerDown;
        } else {
          i.mousedown = this._onPointerDown;
        }
      }
      if (this._onPointerMove) {
        if (this.supportsPointer) {
          i.pointermove = this._onPointerMove;
        } else {
          i.mousemove = this._onPointerMove;
        }
      }
      if (a) {
        if (this.supportsPointer) {
          i.pointerup = this._onPointerUp;
          i.pointercancel = this._onPointerUp;
        } else {
          i.mouseup = this._onPointerUp;
          i.mouseleave = this._onPointerUp;
        }
      }
      if (r !== 0) {
        i.wheel = this._onWheel;
      }
    }
    if (s) {
      i.blur = this._onBlur;
    }
  }
  bindEvents(t) {
    const e = this._evtList;
    for (let i in e) {
      t.addEventListener(i, e[i], false);
    }
  }
  unbindEvents(t) {
    this._cancelKeyboards(0);
    this._onPointerUp();
    const e = this._evtList;
    for (let i in e) {
      if (typeof e[i] == "function") {
        t.removeEventListener(i, e[i], false);
      }
    }
  }
  _cancelKeyboards(t) {
    const e = this._keyList;
    for (let i in e) {
      if (!!e[i].triggered && !(e[i].ss & t)) {
        e[i].triggered = false;
        if (e[i].up !== undefined) {
          e[i].up();
        }
      }
    }
  }
}
class ze {
  get active() {
    throw new Error("use isActive instead!");
  }
  get isActive() {
    return this._isActive;
  }
  get name() {
    return this._name;
  }
  get displayUIGroup() {
    return this._displayUIGroup;
  }
  constructor(t, e, i) {
    this._name = t;
    this._binded = false;
    this._isActive = false;
    this._gView = null;
    this._model = null;
    this._simulator = null;
    this._evtBus = null;
    this._fpc = null;
    this._playerCtls = null;
    this._localUIGroup = i;
    this._displayUIGroup = e | i;
    this._evtManager = new Fe();
    this.update = this._defaultUpdateHandler;
  }
  bindUI() {}
  onModelResponse(t) {
    if (this._binded) {
      this._onModelResponseHandler(t);
    }
  }
  _onModelResponseHandler() {}
  _registerLocalUI(t, e, i, s, n) {
    let r = i.getRegisteredUI(t);
    r ||= i.registerUI(new e(t));
    if (s.indexOf(r) === -1) {
      s.push(r);
    }
    r.group = n === undefined ? this._localUIGroup : n;
    return r;
  }
  bind(t, e, i, s, n, r) {
    this._gView = t;
    this._model = e;
    this._simulator = i;
    this._evtBus = r;
    this._fpc = s;
    this._playerCtls = n;
    this._binded = true;
    this.onModelResponse(this._model);
  }
  unbind() {
    this.deactivate();
    this._gView = null;
    this._model = null;
    this._simulator = null;
    this._evtBus = null;
    this._fpc = null;
    this._playerCtls = null;
    this._binded = false;
  }
  activate() {
    if (!this._isActive) {
      this._isActive = true;
      this._onActvate();
    }
    return this;
  }
  deactivate() {
    if (this._isActive) {
      this._isActive = false;
      this._onDeactvate();
    }
    return this;
  }
  setGState(t) {
    this._evtManager.state = t;
  }
  _onActvate() {
    this._evtManager.bindEvents(this._gView.canvas);
  }
  _onDeactvate() {
    this._evtManager.unbindEvents(this._gView.canvas);
  }
  _defaultUpdateHandler() {
    return false;
  }
  updateGameBase(t) {
    const e = this._playerCtls;
    let i = false;
    for (let s = 0, n = e.length; s !== n; ++s) {
      if (e[s].shouldUpdate() && e[s].update(t)) {
        i = true;
      }
    }
    return i;
  }
}
const He = Object.create(null);
He.SWITCH = "switch";
He.POP_BOX = "pop_box";
He.MESSAGE = "msg";
He.CHANGE_CONTROL_GROUP = "gcg";
He.SHOTTING_START = "shotting_start";
var Ge = He;
const qe = Object.create(null);
qe.NULL = 0;
qe.PAUSE = 1;
qe.REPLAY = 2;
class We extends se {
  constructor(t) {
    super(t, {
      on: "flex"
    });
    this._group = 0;
    this._onClick = t => {
      let e = t.target.dataset.action;
      if (e) {
        this.emit(de.ITEM_CLICK, e);
      }
    };
    this._lower = false;
  }
  _createElement() {
    let t = document.createElement("div");
    t.className = "ingame-controls";
    this._buttons = Object.create(null);
    this._addButton("replay", qe.REPLAY, "replay-icon", t);
    this._addButton("pause", qe.PAUSE, "pause-icon", t);
    return t;
  }
  _addButton(t, e, i, s) {
    let n = document.createElement("div");
    n.className = i + " sprite control-button-opa";
    n.dataset.action = t;
    n.style.display = "none";
    s.appendChild(n);
    let r = Object.create(null);
    r.enabled = false;
    r.group = e;
    r.e = n;
    this._buttons[t] = r;
  }
  setGroup(t) {
    if (this._group !== t) {
      this._group = t;
      this._updateGroup();
    }
  }
  setLocationLower(t) {
    if (this._lower !== t) {
      this._lower = t;
      if (t) {
        this._element.classList.add("lower");
      } else {
        this._element.classList.remove("lower");
      }
    }
  }
  _updateGroup() {
    const t = this._buttons;
    const e = this._group;
    let i;
    for (let s in t) {
      let n = !!((i = t[s]).group & e);
      if (n !== i.enabled) {
        i.enabled = n;
        i.e.style.display = n ? "block" : "none";
      }
    }
  }
  _bindEvents() {
    this._element.addEventListener("click", this._onClick, false);
  }
  _unbindEvents() {
    this._element.removeEventListener("click", this._onClick, false);
  }
}
const Ye = new A.Vec3();
class je extends ze {
  constructor(t, e, i) {
    super(t, e, i);
    this._mouseX = NaN;
    this._mouseY = NaN;
    this._spot = new A.Vec3();
    this._isValidSpot = false;
    this._firstLookToSet = false;
    this._needsFirstAutoTip = true;
    this._tipPopped = false;
    this._tipMsgId = "iht";
    this._autoTipTimer = 0;
    this._evtManager.initialize({
      "68|39": {
        down: () => {
          this._fpc.orbit(undefined, 1);
        },
        up: () => {
          this._fpc.orbit(undefined, 0);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      "65|37": {
        down: () => {
          this._fpc.orbit(1, undefined);
        },
        up: () => {
          this._fpc.orbit(0, undefined);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      "80|27": {
        down: () => {
          this._evtBus.emit(Ge.SWITCH, "gaming");
        },
        ss: Te.READY
      },
      "87|38": {
        down: () => {
          const t = this._fpc;
          this._evtBus.emit(Ge.SWITCH, "gaming");
          if (t.active) {
            t.gotoState1();
          }
        },
        ss: Te.READY
      }
    }, {
      press: {
        fn: (t, e) => {
          if (isNaN(this._mouseX) || isNaN(this._mouseY)) {
            this._mouseX = t;
            this._mouseY = e;
            this._needsUpdate = true;
            return;
          }
          if (!!this._isValidSpot && !this._needsUpdate) {
            this._model.reqRespotCueball(this._spot, this._simulator);
          }
        },
        ss: Te.READY
      },
      drag: {
        fn: (t, e) => {
          this._fpc.moveLookAt(t * 0.0025, e * 0.0025);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      move: {
        fn: (t, e) => {
          this._mouseX = t;
          this._mouseY = e;
          this._needsUpdate = true;
        },
        ss: Te.READY
      }
    });
  }
  activate() {
    super.activate();
    let t = this._simulator;
    this._gView.showRespotIcons(t.getCueBallPosition());
    return this;
  }
  _onActvate() {
    super._onActvate();
    this._mouseX = NaN;
    this._mouseY = NaN;
    this._firstLookToSet = false;
    this._isValidSpot = false;
    const t = this._playerCtls;
    for (let e = 0, i = t.length; e !== i; ++e) {
      if (t[e] !== this._fpc) {
        t[e].deactivate();
      }
    }
    this._fpc.gotoState0();
    this._autoTipTimer = 0;
    if (this._needsFirstAutoTip) {
      this._needsFirstAutoTip = false;
      this._showTip(true);
    }
    this._evtBus.emit(Ge.CHANGE_CONTROL_GROUP, qe.PAUSE);
  }
  _onDeactvate() {
    this._gView.hideRespotIcons();
    this._closeTip();
    super._onDeactvate();
  }
  _showTip(t = false) {
    this._tipPopped = true;
    this._evtBus.emit(Ge.MESSAGE, this._tipMsgId, "PLACE CUE BALL", "CLICK IN THE \"D\" AREA ON THE TABLE TO PLACE THE CUE BALL. PRESS <span class=\"kb\">ESC</span>TO CANCEL.", oe.SUCCESS, t);
  }
  _closeTip() {
    if (this._tipPopped) {
      this._tipPopped = false;
      this._evtBus.emit(Ge.MESSAGE, this._tipMsgId);
    }
    this._autoTipTimer = 0;
  }
  _defaultUpdateHandler(t) {
    const e = this._fpc;
    const i = this._gView;
    if (e.stateRatio !== 0) {
      return this.updateGameBase(t.dt);
    }
    if (!this._firstLookToSet) {
      this._firstLookToSet = true;
      const t = this._model.getLocValidRegionGeoCenter();
      if (t) {
        if (Ye.subVectors(t, e.bodyPosition).normalize().dot(e.azimuth.forward) < 0.84) {
          e.lookTo(t.x, t.z);
        }
      }
    }
    if (!this._tipPopped && (this._autoTipTimer += t.dt) > 10) {
      this._showTip(false);
      const t = this._model.getLocValidRegionGeoCenter();
      e.lookTo(t.x, t.z);
    }
    if (this._needsUpdate) {
      this._needsUpdate = false;
      let e;
      let s = i.respotIcon;
      let n = this._spot;
      if (isNaN(this._mouseX) || isNaN(this._mouseY)) {
        s.alpha = 0;
        this._isValidSpot = false;
        return this.updateGameBase(t.dt);
      }
      e = i.mouseCameraRay(this._mouseX, this._mouseY);
      s.alpha = 0.8;
      if (this._model.isValidInHandPositionUnderRay(e.origin, e.direction, this._simulator, n)) {
        s.copyRGB(H.GREEN[0], H.GREEN[1], H.GREEN[2]);
        this._isValidSpot = true;
      } else {
        s.copyRGB(H.RED[0], H.RED[1], H.RED[2]);
        this._isValidSpot = false;
      }
      s.copyPositionXYZ(n.x, 0, n.z);
    }
    return this.updateGameBase(t.dt);
  }
}
class Xe extends r {
  constructor(t) {
    super();
    this.needsUpdate = false;
    this.eps = t || 0.1;
    this.crt = 0;
    this.tgt = 0;
    this.clampMin = -Number.MAX_VALUE;
    this.clampMax = Number.MAX_VALUE;
    this.update = this.update;
    this.to = this._directTo;
    this.move = this._directMove;
    this.reset = this._directReset;
  }
  _getClamped(t) {
    if (t < this.clampMin) {
      t = this.clampMin;
    } else if (t > this.clampMax) {
      t = this.clampMax;
    }
    return t;
  }
  dispose() {
    this.removeAllListeners();
  }
  requireUpdate() {
    if (!this.needsUpdate) {
      this.needsUpdate = true;
      this.emit(Xe.updEvtType);
    }
    return this;
  }
  onUpdateRequired(t) {
    this.on(Xe.updEvtType, t);
  }
  clamp(t, e) {
    let i = false;
    if (t !== undefined) {
      this.clampMin = t;
      i = true;
    } else {
      this.clampMin = -Number.MAX_VALUE;
    }
    if (e !== undefined) {
      this.clampMax = e;
      i = true;
    } else {
      this.clampMax = Number.MAX_VALUE;
    }
    if (i) {
      this.to = this._clampedTo;
      this.move = this._clampedMove;
      this.reset = this._clampedReset;
      this._getClamped = this._getClamped;
    } else {
      this.to = this._directTo;
      this.move = this._directMove;
      this.reset = this._directReset;
    }
    return this;
  }
  _directTo(t) {
    if (this.tgt !== t) {
      this.tgt = t;
      this.requireUpdate();
    }
    return this;
  }
  _directMove(t) {
    if (t !== 0) {
      this.tgt += t;
      this.requireUpdate();
    }
    return this;
  }
  _directReset(t, e = t, i) {
    if (this.tgt !== e || this.crt !== t) {
      this.tgt = e;
      this.crt = t;
      this.requireUpdate();
      if (i) {
        this.update();
      }
    }
    return this;
  }
  _clampedTo(t) {
    t = this._getClamped(t);
    if (this.tgt !== t) {
      this.tgt = t;
      this.requireUpdate();
    }
    return this;
  }
  _clampedMove(t) {
    let e = this._getClamped(this.tgt + t);
    if (this.tgt !== e) {
      this.tgt = e;
      this.requireUpdate();
    }
    return this;
  }
  _clampedReset(t, e, i) {
    t = this._getClamped(t);
    e = e === undefined ? t : this._getClamped(e);
    if (this.tgt !== e || this.crt !== t) {
      this.tgt = e;
      this.crt = t;
      this.requireUpdate();
      if (i) {
        this.update();
      }
    }
    return this;
  }
  update() {
    this.needsUpdate = false;
    this.crt = this.tgt;
    return false;
  }
}
Xe.updEvtType = "require_update";
class Ke extends Xe {
  constructor(t, e) {
    super(e);
    this.step = t || 9;
    this.maxSpeed = 0;
  }
  update() {
    let t;
    let e;
    let i = this.tgt - this.crt;
    this.needsUpdate = false;
    if (Math.abs(i) < this.eps) {
      this.crt = this.tgt;
    } else {
      t = i / this.step;
      if ((e = this.maxSpeed) !== 0) {
        if (t > e) {
          t = e;
        } else if (t < -e) {
          t = -e;
        }
      }
      this.crt += t;
      this.needsUpdate = true;
    }
    return this.needsUpdate;
  }
}
class Ze extends Xe {
  constructor(t, e, i, s) {
    super(s);
    this.bias = t || 0.5;
    this.gain = e || 0.2;
    this.damping = i || 0.45;
    this._v = 0;
  }
  update() {
    this.needsUpdate = false;
    let t = this.tgt - this.crt;
    if (Math.abs(t) < this.eps) {
      this._v = 0;
      this.crt = this.tgt;
    } else {
      this._v = this.bias * this._v + (1 - this.bias) * (this._v + t * this.gain);
      this.crt += this._v *= this.damping;
      this.needsUpdate = true;
    }
    return this.needsUpdate;
  }
}
const Je = new Pt();
const Qe = new class {
  get count() {
    return this._count;
  }
  constructor() {
    this.points = [];
    this._pointCache = [];
    this._count = 0;
  }
  clear() {
    this._count = 0;
    this.points.length = 0;
    return this;
  }
  add(t, e) {
    let i = this._pointCache[this.count];
    if (i) {
      i.set(t, e);
    } else {
      i = new kt(t, e);
      this._pointCache.push(i);
    }
    this.points[this._count++] = i;
    return this;
  }
  setInfinity() {
    this._count = Infinity;
    this.points.length = 0;
    return this;
  }
}();
class $e {
  constructor() {
    this.center = new kt();
    this.radius = 0;
    this.scaleX = 1;
    this._ellipse = new Lt();
    this._ellipseDirty = false;
    this.angle = 0;
  }
  toString() {
    let t = "{ center: " + this.center + ", radius: " + this.radius + ", scaleX: " + this.scaleX + " }";
    return t += "\n" + this._ellipse;
  }
  reset(t, e, i, s) {
    this.center.set(t, e);
    this.radius = i;
    this.scaleX = s;
    this._ellipseDirty = true;
  }
  resetCenter(t, e) {
    this.center.set(t, e);
    this._ellipseDirty = true;
  }
  angleToCenter(t, e) {
    if (this._ellipseDirty) {
      this._ellipseDirty = false;
      this._ellipse.resetWithScaledCircle(this.scaleX, 1, this.radius, this.center.x, this.center.y);
    }
    return this._ellipse.angleToCenter(t, e);
  }
  getLineCrossedPoint(t, e, i, s, n, r) {
    if (this._ellipseDirty) {
      this._ellipseDirty = false;
      this._ellipse.resetWithScaledCircle(this.scaleX, 1, this.radius, this.center.x, this.center.y);
    }
    let a;
    let o;
    let l;
    let h;
    let c;
    let d;
    let u;
    let _;
    let p = Je.resetWithXYXY(t, e, i, s);
    let f = this._ellipse.intersectWithLine(p, Qe);
    if (f.count === 0) {
      return null;
    } else {
      a = f.points;
      _ = 0;
      if (f.count === 2) {
        o = a[_].x;
        l = a[_].y;
        if ((h = i - t) * (d = o - t) + (c = s - e) * (u = l - e) < 0) {
          _ = 1;
        }
        if (r) {
          _ = (_ + 1) % 2;
        }
      }
      if (n) {
        n.x = a[_].x;
        n.y = a[_].y;
        return n;
      } else {
        return a[_];
      }
    }
  }
}
const ti = (t, e, i, s, n) => {
  n.angle = Math.atan2(s - e, i - t);
};
const ei = (t, e, i, s, n) => {
  let r = n.getLineCrossedPoint(t, e, i, s);
  n.angle = r ? n.angleToCenter(r.x, r.y) : Math.atan2(s - e, i - t);
};
const ii = (t, e, i, s) => {
  let n = t.center;
  let r = n.x + Math.cos(t.angle) * t.radius * t.scaleX;
  let a = n.y + Math.sin(t.angle) * t.radius;
  let o = e.center;
  let l = Math.atan2(a - o.y, r - o.x);
  let h = o.x + Math.cos(l) * e.radius * e.scaleX;
  let c = o.y + Math.sin(l) * e.radius;
  i.set(r, a);
  s.set(h - r, c - a);
};
const si = (t, e, i, s) => {
  let n;
  let r;
  let a = e.center;
  let o = a.x + Math.cos(e.angle) * e.radius * e.scaleX;
  let l = a.y + Math.sin(e.angle) * e.radius;
  let h = t.getLineCrossedPoint(a.x, a.y, o, l);
  if (h) {
    n = h.x;
    r = h.y;
  } else {
    n = t.center.x + Math.cos(t.angle) * t.radius * t.scaleX;
    r = t.center.y + Math.sin(t.angle) * t.radius;
  }
  i.set(n, r);
  s.set(o - n, l - r);
};
class ni {
  constructor(t, e) {
    this._dirtyFlag = e;
    this._weakParent = t;
    this._angularSpd = 0;
    this._inertia = 0.82;
    this._orbitDirs = [0, 0];
    this._orbitSpd = new Ke(15, 0.001);
    this._orbitSpd.onUpdateRequired(() => this._weakParent.needsUpdate |= this._dirtyFlag);
    this._tracks = [new $e(), new $e()];
    this._activeTrackIndex = -1;
    this._ctlPoint = new kt();
    this._ctlChange = new kt();
    this._ctlPointsDirty = false;
  }
  orbit(t, e) {
    let i = this._orbitDirs;
    if (t !== undefined) {
      i[0] = t ? 1 : 0;
    }
    if (e !== undefined) {
      i[1] = e ? 1 : 0;
    }
    this._orbitSpd.to((i[1] - i[0]) * 0.0018);
    return this;
  }
  applyAngularSpeed(t) {
    this._angularSpd += t;
    this._weakParent.needsUpdate |= this._dirtyFlag;
  }
  reset(t, e, i, s, n, r, a) {
    this._tracks[0].reset(t, e, i, s);
    this._tracks[1].reset(t, e, n, 1);
    this._ctlPointsDirty = true;
    this._angularSpd = 0;
    this._orbitSpd.reset(0);
    this._activeTrackIndex = r;
    this._tracks[this._activeTrackIndex].angle = typeof a == "number" ? a : this._tracks[this._activeTrackIndex].angleToCenter(a.x, a.z);
    this._weakParent.needsUpdate |= this._dirtyFlag;
  }
  resetInnerCenter(t, e) {
    this._tracks[1].resetCenter(t, e);
    this._ctlPointsDirty = true;
    this._weakParent.needsUpdate |= this._dirtyFlag;
    return this;
  }
  getAimPoint() {
    return this._tracks[1].center;
  }
  resetWithKissDir(t, e, i, s) {
    let n = this._tracks[1];
    let r = this._tracks[0];
    n.angle = Math.atan2(-e, -t);
    let a = n.center.x;
    let o = n.center.y;
    ei(a, o, a - t, o - e, r);
    let l = this._ctlPoint;
    let h = this._ctlChange;
    ii(r, n, l, h);
    i.x = l.x + h.x * s.renderedRatio;
    i.z = l.y + h.y * s.renderedRatio;
    this._angularSpd = 0;
    this._orbitSpd.reset(0);
    this._weakParent.needsUpdate |= this._dirtyFlag;
  }
  update(t, e, i) {
    let s = false;
    let n = this._tracks[t];
    let r = this._orbitSpd;
    if (r.needsUpdate && r.update()) {
      s = true;
    }
    this._angularSpd += r.crt;
    if (this._activeTrackIndex !== t) {
      this._activeTrackIndex = t;
      this._ctlPointsDirty = true;
      const e = this._tracks[1].center;
      if (t === 1) {
        ti(e.x, e.y, i.x, i.z, n);
      } else {
        ei(e.x, e.y, i.x, i.z, n);
      }
    }
    if (this._angularSpd !== 0) {
      this._ctlPointsDirty = true;
      let t = 1 - Math.abs(Math.sin(n.angle));
      let i = e.renderedRatio * 0.2 + 0.8;
      if (Math.abs(this._angularSpd *= this._inertia) < 0.0001) {
        this._angularSpd = 0;
      } else {
        s = true;
      }
      n.angle += (1 + n.scaleX * t - t) * this._angularSpd * i;
    }
    if (e.renderedRatio === 0 || e.renderedRatio === 1) {
      i.x = n.center.x + Math.cos(n.angle) * n.radius * n.scaleX;
      i.z = n.center.y + Math.sin(n.angle) * n.radius;
    } else {
      let s = this._ctlPoint;
      let n = this._ctlChange;
      if (this._ctlPointsDirty) {
        this._ctlPointsDirty = false;
        if (t === 0) {
          ii(this._tracks[0], this._tracks[1], s, n);
        } else {
          si(this._tracks[0], this._tracks[1], s, n);
        }
        let i = n.x * n.x + n.y * n.y;
        if (i < 4) {
          e.timeScale = 1;
        } else {
          if (i > 16) {
            i = 16;
          }
          e.timeScale = 1 - (i - 4) * 0.0125;
        }
      }
      i.x = s.x + n.x * e.renderedRatio;
      i.z = s.y + n.y * e.renderedRatio;
    }
    return s;
  }
}
class ri {
  constructor(t, e) {
    this._dirtyFlag = e;
    this._weakParent = t;
    this._eyeStandHeight = 0;
    this._squatDeltaH = 0;
    this._standUpDownTween = new W().resetBase(q.Power1.easeInOut, 0.6).onUpdateRequired(() => this._weakParent.needsUpdate |= this._dirtyFlag);
  }
  squatDown(t) {
    if (t) {
      this._standUpDownTween.end();
    } else {
      this._standUpDownTween.play();
    }
  }
  standUp(t) {
    if (t) {
      this._standUpDownTween.pause(0);
    } else {
      this._standUpDownTween.reverse();
    }
  }
  reset(t, e) {
    this._eyeStandHeight = t;
    this._squatDeltaH = e - t;
    this.standUp(true);
    this._weakParent.needsUpdate |= this._dirtyFlag;
  }
  update(t, e, i) {
    let s = false;
    const n = this._standUpDownTween;
    if (n.needsUpdate && n.update(t)) {
      s = true;
    }
    e = (1 - e) * n.renderedRatio;
    i.y = this._eyeStandHeight + e * this._squatDeltaH;
    return s;
  }
}
class ai {
  constructor(t, e) {
    this._dirtyFlag = e;
    this._weakParent = t;
    this._followingTarget = null;
    this._isFollowing = false;
    this._eyeTarget = Object.create(null);
    this._eyeTarget.x = new Ze(0.5, 0.25, 0.5, 0.0003);
    this._eyeTarget.y = new Ze(0.5, 0.25, 0.5, 0.0003);
    this._eyeTarget.z = new Ze(0.5, 0.25, 0.5, 0.0003);
    const i = () => {
      this._weakParent.needsUpdate |= this._dirtyFlag;
    };
    for (var s in this._eyeTarget) {
      this._eyeTarget[s].onUpdateRequired(i);
    }
    this._followSpd = new j(t => {
      var e = this._eyeTarget;
      e.x.gain = t.gain;
      e.y.gain = t.gain;
      e.z.gain = t.gain;
    }).reset({
      gain: 0.05
    }, {
      gain: 0.26
    }, q.defaultEase, 0.35).end();
    this._origin = Object.create(null);
    this._origin.x = 0;
    this._origin.y = 0;
    this._origin.z = 0;
  }
  reset(t, e, i, s, n, r) {
    const a = s * 0.5;
    const o = n * 0.5;
    const l = this._origin;
    if (this._isFollowing) {
      this.unfollow();
    }
    l.x = t;
    l.y = e + r + 0.03;
    l.z = i;
    this._eyeTarget.x.reset(l.x);
    this._eyeTarget.y.reset(l.y);
    this._eyeTarget.z.reset(l.z);
    this._eyeTarget.x.clamp(l.x - a, l.x + a);
    this._eyeTarget.z.clamp(l.z - o, l.z + o);
    this._followSpd.end();
  }
  follow(t) {
    this._followingTarget = t;
    this._isFollowing = true;
    this._weakParent.needsUpdate |= this._dirtyFlag;
    this._followSpd.pause(0);
  }
  unfollow() {
    this._followingTarget = null;
    this._isFollowing = false;
    this._followSpd.play();
  }
  moveLookAt(t, e, i) {
    if (this._isFollowing) {
      this.unfollow();
    }
    const s = i.forward;
    const n = i.side;
    const r = this._eyeTarget;
    let a = (e *= 1.5) * s.x + t * n.x;
    let o = e * s.z + t * n.z;
    r.x.move(a);
    r.z.move(o);
  }
  lookTo(t, e, i) {
    if (this._isFollowing) {
      this.unfollow();
    }
    const s = this._eyeTarget;
    if (i) {
      s.x.reset(t);
      s.z.reset(e);
      this._followSpd.end();
    } else {
      if (s.x.tgt !== t && s.z.tgt !== e) {
        this._followSpd.play(0);
      }
      s.x.to(t);
      s.z.to(e);
    }
  }
  resetLookAt() {
    const t = this._origin;
    return this.lookTo(t.x, t.z, false);
  }
  update(t, e) {
    const i = this._eyeTarget;
    let s;
    let n = false;
    if (this._isFollowing) {
      i.x.to(this._followingTarget.position.x);
      i.z.to(this._followingTarget.position.z);
      n = true;
    }
    if (this._followSpd.needsUpdate) {
      this._followSpd.update(t);
    }
    for (s in i) {
      if (i[s].needsUpdate && i[s].update()) {
        n = true;
      }
      e[s] = i[s].crt;
    }
    return n;
  }
}
class oi {
  get isDirty() {
    return this._isDirty;
  }
  get angle() {
    if (this._isDirty) {
      this.update();
    }
    return this._angle;
  }
  get forward() {
    if (this._isDirty) {
      this.update();
    }
    return this._forward;
  }
  get side() {
    if (this._isDirty) {
      this.update();
    }
    return this._side;
  }
  constructor() {
    this._angle = 0;
    this._forward = new s.Vector3(1, 0, 0);
    this._side = new s.Vector3(0, 0, 1);
    this._dx = 0;
    this._dz = 0;
    this._cachedSlope = 0;
    this._isDirty = false;
  }
  setSlope(t, e) {
    let i = e / t;
    if (this._isDirty || Math.abs(i - this._cachedSlope) > 0.000001) {
      this._isDirty = true;
      this._cachedSlope = i;
      this._dx = t;
      this._dz = e;
    }
  }
  update() {
    this._isDirty = false;
    this._angle = Math.atan2(this._dz, this._dx);
    let t = Math.cos(this._angle);
    let e = Math.sin(this._angle);
    this._forward.copyFromFloats(t, 0, e);
    this._side.copyFromFloats(-e, 0, t);
  }
}
class li extends r {
  get active() {
    return this._active;
  }
  get gPlayerIndex() {
    return this._gPlayerIndex;
  }
  get stickName() {
    return this._stickName;
  }
  get activeStickMesh() {
    return this._activeStickMesh;
  }
  constructor() {
    super();
    this._gView = null;
    this._simulator = null;
    this._model = null;
    this._gPlayerIndex = -1;
    this._stickName = undefined;
    this._active = false;
    this._activeStickMesh = null;
  }
  reset(t, e, i, s, n) {
    this._gView = t;
    this._simulator = e;
    this._model = i;
    this._gPlayerIndex = s;
    this._stickName = n;
    if (s !== -1) {
      if (!n || !this._gView.requireStick(n)) {
        this._gPlayerIndex = -1;
        this._stickName = undefined;
      }
    } else {
      this._stickName = undefined;
    }
  }
  syncEnter() {}
  activate() {
    if (!this._active) {
      this._active = true;
      this._onActive();
    }
    return this;
  }
  deactivate() {
    if (this._active) {
      this._active = false;
      this._onDeactive();
    }
    return this;
  }
  _onActive() {
    this._activeStickMesh = this._gView.requireStick(this._stickName);
    if (this._activeStickMesh) {
      this._activeStickMesh.inUse = true;
    }
  }
  _onDeactive() {
    if (this._activeStickMesh) {
      this._gView.markStickAsUnused(this._activeStickMesh);
      this._activeStickMesh = null;
    }
  }
  syncTipMotion(t) {
    throw new Error("override me: " + t);
  }
  update(t) {
    throw new Error("should be overridden: " + t);
  }
  shouldUpdate() {
    return false;
  }
  release() {
    if (this._active) {
      this.deactivate();
    }
    this._gView = null;
    this._simulator = null;
    this._model = null;
    this._stickName = undefined;
    this._gPlayerIndex = -1;
  }
}
class hi {
  constructor(t, e) {
    this._weakParent = t;
    this._stateIndex = e;
    this._isDirty = false;
    this._personBodyX = NaN;
    this._personBodyZ = NaN;
    this._azimuthSideX = NaN;
    this._azimuthSideZ = NaN;
    this._position = new s.Vector3(NaN, 1.86, NaN);
    this._rotation = new s.Vector3(0, 0, Math.PI * 0.5);
  }
  syncPersonCtl(t) {
    const e = t.bodyPosition;
    const i = t.azimuth.side;
    if (this._personBodyX !== e.x || this._personBodyZ !== e.z) {
      this._personBodyX = e.x;
      this._personBodyZ = e.z;
      this._markDirty();
    }
    if (this._azimuthSideX !== i.x || this._azimuthSideZ !== i.z) {
      this._azimuthSideX = i.x;
      this._azimuthSideZ = i.z;
      this._markDirty();
    }
  }
  _markDirty() {
    this._isDirty = true;
    this._weakParent.markStateDirty(this._stateIndex);
  }
  _update() {
    this._isDirty = false;
    this._position.x = this._personBodyX - this._azimuthSideX * 0.2;
    this._position.z = this._personBodyZ - this._azimuthSideZ * 0.2;
  }
  getPosition() {
    if (this._isDirty) {
      this._update();
    }
    return this._position;
  }
  getRotation() {
    return this._rotation;
  }
}
const ci = A.Vec3.EPSILON;
const di = (t, e, i, n, r) => {
  let a = s.Vector3.Dot(i, t);
  let o = n - r;
  if (o > 0 && a > 0) {
    return Number.MAX_VALUE;
  }
  let l = e;
  let h = a * a - l * o;
  if (h <= 0) {
    return Number.MAX_VALUE;
  }
  let c = (-a - Math.sqrt(h)) / l;
  if (c < ci) {
    c = 0;
  }
  return c;
};
const ui = new A.Vec3();
const _i = (t, e, i, s, n, r, a, o) => {
  let l = a.length;
  if (l === 0) {
    return;
  }
  const h = n + r;
  const c = h * h;
  let d;
  let u;
  let _;
  let p = ui;
  let f = ci;
  for (let n = 0, r = l; n !== r; ++n) {
    u = a[n].position;
    p.subVectors(t, u);
    if (!(p.dot(e) > 0) && (d = i.signedDistance(u), Math.abs(d) - h < -f)) {
      (_ = o.next()).reset(u.x - i.normal.x * d, u.y - i.normal.y * d, u.z - i.normal.z * d, Math.sqrt(c - d * d));
      let e = ui.subVectors(_.center, t);
      _.escape = _.radius + e.dot(s);
    }
  }
};
const pi = (t, e, i) => {
  let s = t.x * e[0] + t.y * e[4] + t.z * e[8] + e[12];
  let n = t.x * e[1] + t.y * e[5] + t.z * e[9] + e[13];
  let r = t.x * e[2] + t.y * e[6] + t.z * e[10] + e[14];
  let a = t.x * e[3] + t.y * e[7] + t.z * e[11] + e[15];
  i.x = s / a;
  i.y = n / a;
  i.z = r / a;
};
const fi = new I();
const gi = A.Vec3.UNIT_Y;
const mi = new A.Vec3(0, 0, 0);
const yi = new A.Vec3(0, 0, 0);
const vi = new A.Quaternion(0, 0, 0, 1);
const bi = new class {
  get length() {
    return this._length;
  }
  get array() {
    return this._array;
  }
  constructor(t, e = 3) {
    this._itemClass = t;
    this._length = 0;
    this._array = [];
    for (let t = 0, i = e; t !== i; ++t) {
      this._array.push(new this._itemClass());
    }
  }
  empty() {
    this._length = 0;
    return this;
  }
  next() {
    let t = this._array[this._length++];
    if (!t) {
      t = new this._itemClass();
      this._array.push(t);
    }
    return t;
  }
}(class {
  constructor() {
    this.center = new A.Vec3(0, 0, 0);
    this.radius = 0;
    this.escape = 0;
  }
  reset(t, e, i, s) {
    this.center.set(t, e, i);
    this.radius = s;
  }
}, 6);
const xi = Object.create(null);
xi.ANGLE_H = 1;
xi.WOR_TRANSFORM = 2;
xi.LOC_TIP = 4;
xi.WOR_PROJECTION = 8;
xi.POTENTIAL_TOUCHES = 16;
xi.CORRECTION = 32;
const Si = () => {
  let t = Object.create(null);
  t.ballRadius = NaN;
  t.stickName = undefined;
  t.tipRadius = NaN;
  t.midRadius = NaN;
  t.stickLen = NaN;
  t.ballNTipRadiusSq = NaN;
  t.maxTipOffset = NaN;
  t.maxTipOffsetSq = NaN;
  return t;
};
class Ci {
  constructor(t, e) {
    this._weakParent = t;
    this._stateIndex = e;
    this._cushionBody = null;
    this._balls = null;
    this._potentialTouches = [];
    this._cachedProps = Si();
    this._kissDirtyFlag = 0;
    this._worTargetPoint = new s.Vector3(0, 0, 0);
    this._worCtlPoint = Object.create(null);
    this._worCtlPoint.x = NaN;
    this._worCtlPoint.z = NaN;
    this._angleH = NaN;
    this._angleV = 0;
    this._angleVRange = Object.create(null);
    this._angleVRange.min = 0;
    this._angleVRange.max = Math.PI * 0.25;
    this._cachedSlopeH = 999;
    this._worTransform = new Float32Array(16);
    this._locTipPoint = new s.Vector3(0, 0, 0);
    this._tipMaxEscape = 0;
    this._locSupportPoint = new s.Vector3(-0.66, 0, 0);
    this._worTipPoint = new s.Vector3(0, 0, 0);
    this._worSupportPoint = new s.Vector3(0, 0, 0);
    this._kissPoint = new s.Vector3(0, 0, 0);
    this._kissDir = new s.Vector3(0, 0, 0);
    this.needsUpdate = 0;
    this._position = new s.Vector3(0, 0, 0);
    this._rotation = new s.Vector3(0, 0, 0);
    this._lerpFactor = 1;
    this.animatedPosition = new s.Vector3(0, 0, 0);
    this.animatedRotation = new s.Vector3(0, 0, 0);
    this.lstWorSupportY = 0;
    this._leadingSpace = 0;
    this.onKissPropsChanged = () => {};
  }
  _markKissDirty(t) {
    this._kissDirtyFlag |= t;
    this.needsUpdate |= 2;
    this._weakParent.markStateDirty(this._stateIndex);
  }
  getKissDir() {
    if (this._kissDirtyFlag !== 0) {
      this._updateKissProps();
    }
    return this._kissDir;
  }
  getKissPoint() {
    if (this._kissDirtyFlag !== 0) {
      this._updateKissProps();
    }
    return this._kissPoint;
  }
  get leadingSpace() {
    return this._leadingSpace;
  }
  set leadingSpace(t) {
    if (this._leadingSpace !== t) {
      this._leadingSpace = t;
      this.needsUpdate |= 2;
      this._weakParent.markStateDirty(this._stateIndex);
    }
  }
  get kissToTable() {
    const t = this.getKissDir();
    if (t.y > -ci) {
      return Number.MAX_VALUE;
    }
    return -(this.getKissPoint().y - this._worTargetPoint.y + this._cachedProps.ballRadius - this._cachedProps.tipRadius) / t.y;
  }
  isReadyToStroke() {
    return this._kissDirtyFlag === 0 && this._lerpFactor === 1;
  }
  bind(t, e, i = null) {
    let s = false;
    const n = this._cachedProps;
    let r = 0;
    const a = e[0].radius;
    if (a !== n.ballRadius) {
      s = true;
      n.ballRadius = a;
    }
    if (t.stickName !== n.stickName) {
      s = true;
      n.stickName = t.stickName;
      n.tipRadius = t.specs.tipRadius;
      n.midRadius = (t.specs.tipRadius + t.specs.buttRadius) * 0.5;
      n.stickLen = t.specs.len;
    }
    if (s) {
      n.ballNTipRadiusSq = Math.pow(n.ballRadius + n.tipRadius, 2);
      n.maxTipOffset = Math.min(n.ballRadius * 0.6, (n.ballRadius - n.midRadius) * 0.99);
      n.maxTipOffsetSq = n.maxTipOffset * n.maxTipOffset;
      let t = n.ballRadius * 0.5 + n.midRadius;
      if (this._locSupportPoint.y !== t) {
        this._locSupportPoint.y = t;
        r |= xi.WOR_PROJECTION;
      }
      r |= xi.LOC_TIP | xi.POTENTIAL_TOUCHES | xi.CORRECTION;
    }
    this._balls = e;
    r |= xi.POTENTIAL_TOUCHES;
    if (this._cushionBody !== i) {
      this._cushionBody = i;
      if (i) {
        r |= xi.POTENTIAL_TOUCHES | xi.CORRECTION;
      }
    }
    if (r !== 0) {
      this._markKissDirty(r);
    }
  }
  unbind() {
    this._balls = null;
    this._potentialTouches.length = 0;
    this._cushionBody = null;
  }
  resetAimPoint(t) {
    if (!this._worTargetPoint.equals(t)) {
      this._worTargetPoint.copyFrom(t);
      this._markKissDirty(xi.ANGLE_H | xi.WOR_TRANSFORM | xi.POTENTIAL_TOUCHES);
    }
  }
  setCtlPoint(t, e) {
    let i = this._worCtlPoint;
    if (i.x !== t || i.z !== e) {
      i.x = t;
      i.z = e;
      this._markKissDirty(xi.ANGLE_H);
    }
  }
  setLocTip(t, e, i) {
    let s = this._locTipPoint;
    if (s.z !== t || s.y !== e) {
      s.z = t;
      s.y = e;
      this._markKissDirty(xi.LOC_TIP);
      if (i && this._lerpFactor > 0.4) {
        this._lerpFactor *= 0.4;
      }
    }
  }
  moveLocTip(t, e) {
    return this.setLocTip(this._locTipPoint.z + t, this._locTipPoint.y + e, true);
  }
  get maxTipOffset() {
    return this._cachedProps.maxTipOffset;
  }
  setAngleV(t, e) {
    let i = this._angleVRange;
    if (t < i.min) {
      t = i.min;
    } else if (t > i.max) {
      t = i.max;
    }
    if (t !== this._angleV) {
      this._angleV = t;
      this._markKissDirty(xi.WOR_TRANSFORM);
      if (e) {
        this._lerpFactor *= 0.4;
      }
    }
  }
  moveAngleV(t) {
    return this.setAngleV(t + this._angleV, true);
  }
  _updateKissProps() {
    const t = Math.PI;
    const e = xi;
    let i = this._kissDirtyFlag;
    let s = this._worTargetPoint;
    let n = this._worCtlPoint;
    let r = this._worTipPoint;
    let a = this._worSupportPoint;
    this._kissDirtyFlag = 0;
    if (i & e.ANGLE_H) {
      let r = n.x - s.x;
      let a = n.z - s.z;
      let o = a / r;
      if (Math.abs(o - this._cachedSlopeH) > 0.000001) {
        this._cachedSlopeH = o;
        this._angleH = Math.atan2(-a, r) + t;
        i |= e.WOR_TRANSFORM;
      }
    }
    if (i & e.WOR_TRANSFORM) {
      let t = this._worTransform;
      let n = Math.cos(this._angleH);
      let r = Math.sin(this._angleH);
      let a = Math.cos(-this._angleV);
      let o = Math.sin(-this._angleV);
      t[0] = n * a;
      t[1] = o;
      t[2] = -a * r;
      t[3] = 0;
      t[4] = -n * o;
      t[5] = a;
      t[6] = o * r;
      t[7] = 0;
      t[8] = r;
      t[9] = 0;
      t[10] = n;
      t[11] = 0;
      t[12] = s.x;
      t[13] = s.y;
      t[14] = s.z;
      t[15] = 1;
      i |= e.WOR_PROJECTION;
    }
    if (i & e.LOC_TIP) {
      const t = this._cachedProps.maxTipOffsetSq;
      let s;
      let n;
      let r = this._locTipPoint.z;
      let a = this._locTipPoint.y;
      if (r * r + a * a > t) {
        s = Math.atan2(a, r);
        n = this._cachedProps.maxTipOffset;
        this._locTipPoint.z = r = n * Math.cos(s);
        this._locTipPoint.y = a = n * Math.sin(s);
      }
      this._tipMaxEscape = Math.sqrt(t - r * r) - a;
      i |= e.WOR_PROJECTION;
    }
    if (i & e.WOR_PROJECTION) {
      pi(this._locTipPoint, this._worTransform, r);
      pi(this._locSupportPoint, this._worTransform, a);
      i |= e.CORRECTION;
    }
    if (i & e.POTENTIAL_TOUCHES) {
      this._updatePotentialTouches();
      i |= e.CORRECTION;
    }
    if (i & e.CORRECTION) {
      if (this._correctWorTipAndSupportWithDetection()) {
        let t = 1 - Math.abs(a.y - this.lstWorSupportY) / 0.03;
        if (t < 0.5) {
          t = 0.5;
        }
        if (this._lerpFactor > t) {
          this._lerpFactor *= t;
        }
      }
      this.lstWorSupportY = a.y;
      let t = this._kissPoint;
      let e = this._kissDir;
      r.subtractToRef(a, e);
      e.normalize();
      a.subtractToRef(s, t);
      let i = di(e, 1, t, t.lengthSquared(), this._cachedProps.ballNTipRadiusSq);
      t.copyFromFloats(a.x + i * e.x, a.y + i * e.y, a.z + i * e.z);
      this.onKissPropsChanged(t.x, t.y, t.z, e.x, e.y, e.z);
    }
  }
  updateAnimation(t) {
    const e = Math.PI;
    let i = this.animatedPosition;
    let s = this.animatedRotation;
    let n = this._rotation;
    let r = this._position;
    let a = this.needsUpdate;
    this.needsUpdate = 0;
    if (a & 2) {
      const t = this.getKissDir();
      const i = this.getKissPoint();
      n.y = Math.atan2(t.x, t.z) - e * 0.5;
      n.z = Math.asin(t.y);
      r.copyFromFloats(i.x + t.x * this._leadingSpace, i.y + t.y * this._leadingSpace, i.z + t.z * this._leadingSpace);
    }
    if (this._lerpFactor !== 1) {
      if (!((this._lerpFactor += 0.05) > 0.99)) {
        this.needsUpdate |= 1;
        this._lerpFactor = this._lerpFactor * t + 1 - t;
        i.x += (r.x - i.x) * this._lerpFactor;
        i.y += (r.y - i.y) * this._lerpFactor;
        i.z += (r.z - i.z) * this._lerpFactor;
        s.x += (n.x - s.x) * this._lerpFactor;
        s.z += (n.z - s.z) * this._lerpFactor;
        let a = n.y - s.y;
        if (a > e) {
          a -= e * 2;
        } else if (a < -e) {
          a += e * 2;
        }
        s.y += a * this._lerpFactor;
        return this.needsUpdate;
      }
      this._lerpFactor = 1;
    }
    i.copyFrom(r);
    s.copyFrom(n);
    return this.needsUpdate;
  }
  _updatePotentialTouches() {
    const t = this._cachedProps;
    const e = this._balls;
    let i;
    let n;
    let r = this._potentialTouches;
    let a = t.stickLen + t.ballRadius + 0.1;
    let o = a * a;
    let l = this._worTargetPoint;
    r.length = 0;
    if (e) {
      for (let t = 0, a = e.length; t !== a; ++t) {
        if ((i = e[t]).active && i.number !== 0 && (n = s.Vector3.DistanceSquared(l, i.position)) < o) {
          r.push(i);
        }
      }
    }
    if (this._cushionBody) {
      this._cushionBody.filter(this._worTargetPoint, a);
    }
  }
  _correctWorTipAndSupportWithDetection() {
    let t;
    let e;
    let i;
    let s;
    let n = this._worTipPoint;
    let r = this._worSupportPoint;
    let a = this._cachedProps.ballRadius;
    let o = this._cachedProps.midRadius;
    let l = mi.subVectors(r, n);
    let h = gi;
    let c = fi.setWithPointAnd2Dirs(n, l, h);
    if (c.isZeroNormal()) {
      return false;
    }
    let d = yi.crossVectors(c.normal, l).normalize();
    let u = bi.empty();
    _i(n, l, c, d, o, a, this._potentialTouches, u);
    if (this._cushionBody) {
      this._cushionBody.detect(n, l, o, u);
    }
    if (u.length > 0) {
      t = ci;
      e = 0;
      i = 0;
      s = u.length;
      for (; i !== s; ++i) {
        if (u.array[i].escape > e) {
          e = u.array[i].escape;
        }
      }
      if (e - this._tipMaxEscape <= t) {
        d.scale(e);
        n.x += d.x;
        n.y += d.y;
        n.z += d.z;
        r.x += d.x;
        r.y += d.y;
        r.z += d.z;
      } else {
        if ((e = this._tipMaxEscape) > t) {
          n.x += e * d.x;
          n.y += e * d.y;
          n.z += e * d.z;
        }
        let a = Math.PI * 0.5;
        let o = l;
        i = 0;
        s = u.length;
        for (; i !== s; ++i) {
          let t = u.array[i];
          o.subVectors(t.center, n);
          let e = o.length();
          let s = Math.acos(o.dot(h) / e) - Math.asin(t.radius / e);
          if (s < a) {
            a = s;
          }
        }
        let _ = vi.setFromAngleAxis(c.normal, -a);
        let p = l.vectorApplyQuaternion(_, h).scale(-this._locSupportPoint.x);
        r.x = n.x + p.x;
        r.y = n.y + p.y;
        r.z = n.z + p.z;
      }
      return true;
    }
    return false;
  }
}
const Ii = q.Power3.easeInOut;
const Ti = q.Power1.easeInOut;
const Ai = q.Power1.easeOut;
class Ei {
  get stateRatio() {
    return this._stateRatio;
  }
  get needsUpdate() {
    return this._needsUpdate;
  }
  get rotationZ1() {
    return this._state1.animatedRotation.z;
  }
  get angleH1() {
    return this._state1._angleH;
  }
  get kissDir() {
    return this._state1.getKissDir();
  }
  get kissPoint() {
    return this._state1.getKissPoint();
  }
  get composedPosition() {
    return this._composedPosition;
  }
  get composedRotation() {
    return this._composedRotation;
  }
  get leadingSpace() {
    return this._state1.leadingSpace;
  }
  set leadingSpace(t) {
    this._state1.leadingSpace = t;
  }
  constructor() {
    this._stateRatio = 0;
    this._needsUpdate = false;
    this._state0 = new hi(this, 0);
    this._state1 = new Ci(this, 1);
    this._slerpedS1Position = new s.Vector3(0, 0, 0);
    this._slerpedS1Rotation = new s.Vector3(0, 0, 0);
    this._composedPosition = new s.Vector3(0, 0, 0);
    this._composedRotation = new s.Vector3(0, 0, 0);
  }
  markStateDirty(t) {
    if (!this._needsUpdate && this._stateRatio !== 0 && Math.abs(t - this._stateRatio) < 0.999999) {
      this._needsUpdate = true;
    }
  }
  onKissPropsChanged(t) {
    this._state1.onKissPropsChanged = t;
  }
  reset(t, e, i = null) {
    this._state1.bind(t, e, i);
  }
  release() {
    this._state1.unbind();
  }
  resetAimPoint(t) {
    this._state1.resetAimPoint(t);
  }
  syncPersonCtl(t) {
    if (this._stateRatio !== t.stateRatio) {
      this._stateRatio = t.stateRatio;
      this._needsUpdate = true;
    }
    this._state0.syncPersonCtl(t);
    this._state1.setCtlPoint(t.bodyPosition.x, t.bodyPosition.z);
  }
  setAngleV(t) {
    return this._state1.setAngleV(t);
  }
  moveAngleV(t) {
    return this._state1.moveAngleV(t);
  }
  moveLocTip(t, e) {
    let i = Math.abs(t / e);
    if (i > 1.5) {
      e = 0;
    } else if (i < 1 / 1.5) {
      t = 0;
    }
    return this._state1.moveLocTip(t * 0.00008, e * 0.00008);
  }
  clearTip(t) {
    return this._state1.setLocTip(0, 0, t);
  }
  setTipPercent(t, e) {
    let i = this._state1.maxTipOffset;
    return this._state1.setLocTip(t * i, e * i, false);
  }
  update() {
    const t = this._stateRatio;
    const e = this._composedPosition;
    const i = this._composedRotation;
    let s = this._state0;
    let n = this._state1;
    this._needsUpdate = false;
    if (t === 0) {
      e.copyFrom(s.getPosition());
      i.copyFrom(s.getRotation());
    } else {
      if (n.needsUpdate && n.updateAnimation(t) !== 0) {
        this._needsUpdate = true;
      }
      let r = n.animatedPosition;
      let a = n.animatedRotation;
      if (t === 1) {
        e.copyFrom(r);
        i.copyFrom(a);
      } else {
        let n = s.getPosition();
        let o = s.getRotation();
        let l = Math.min(1, t / 0.9);
        let h = Math.min(1, t / 0.7);
        let c = Ii(l);
        let d = Ti(l);
        let u = Ai(h);
        e.x = n.x + (r.x - n.x) * c;
        e.z = n.z + (r.z - n.z) * c;
        e.y = n.y + (r.y - n.y) * d;
        i.x = a.x;
        i.y = a.y;
        i.z = o.z + (a.z - o.z) * u;
      }
    }
  }
  isReadyToStroke() {
    return this._stateRatio === 1 && this._state1.isReadyToStroke();
  }
  getSlowDownDistance(t, e) {
    let i = 0.015 + t * e * 0.9;
    let s = this._state1.kissToTable;
    if (i > s) {
      return s;
    } else {
      return i;
    }
  }
  getStrokeSpdWithPower(t) {
    return this.getTouchSpdWithPower(t) * this.getKissSpdMulWithPower(t);
  }
  getTouchSpdWithPower(t) {
    return 0.5 + t * 11;
  }
  getKissSpdMulWithPower(t) {
    return 3.2 + t * 6;
  }
  render(t) {
    if (this._stateRatio === 0) {
      t.isVisible = false;
    } else {
      t.isVisible = true;
      const e = t._worldMatrix.m;
      const i = this._composedPosition;
      const s = this._composedRotation;
      t._isWorldMatrixFrozen = true;
      let n = Math.cos(s.y);
      let r = Math.sin(s.y);
      let a = Math.cos(s.z);
      let o = Math.sin(s.z);
      e[0] = n * a;
      e[1] = o;
      e[2] = -a * r;
      e[3] = 0;
      e[4] = -n * o;
      e[5] = a;
      e[6] = o * r;
      e[7] = 0;
      e[8] = r;
      e[9] = 0;
      e[10] = n;
      e[11] = 0;
      e[12] = i.x;
      e[13] = i.y;
      e[14] = i.z;
      e[15] = 1;
      t._worldMatrix._markAsUpdated();
      t._updateBoundingInfo();
      t.material._lightProbeManager._onMeshTransformDirty(t);
    }
  }
}
const wi = -0.9;
const Ri = -0.3;
const ki = 0.08;
const Pi = -0.2;
const Di = 0.3;
const Li = 0.35;
const Oi = 0.00001;
const Mi = Object.create(null);
Mi.TRANSFORM = 1;
Mi.LOCPOSITION = 2;
Mi.LOOKAT = 4;
class Ui {
  constructor(t, e) {
    this._weakParent = t;
    this._dirtyFlag = e;
    this._localDirtyFlag = 0;
    this._angleH = 0;
    this._angleV = 0;
    this._translate = new s.Vector3(0, 0, 0);
    this._transform = new Float32Array(16);
    this._transform[0] = 1;
    this._transform[5] = 1;
    this._transform[10] = 1;
    this._transform[15] = 1;
    this._locOrigX = 0;
    this._locOrigY = 0.12;
    this._locOrigZ = 0;
    this._locX = this._locOrigX;
    this._locY = this._locOrigY;
    this._locZ = this._locOrigZ;
    this._locLookAtOffset = [new Ze(0.4, 0.25, 0.5, 0.001), new Ze(0.4, 0.25, 0.5, 0.001)];
    this._lookAtSpd = new j(t => {
      let e = this._locLookAtOffset;
      e[0].gain = t.gain;
      e[1].gain = t.gain;
    }).reset({
      gain: 0.01
    }, {
      gain: 0.25
    }, q.Power1.easeIn, 0.5).end();
    const i = () => {
      this._markDirty(Mi.LOOKAT);
    };
    for (let t = 0, e = this._locLookAtOffset.length; t !== e; ++t) {
      this._locLookAtOffset[t].onUpdateRequired(i);
    }
    this._locLookAtOffset[0].clamp(-Math.PI * 0.7, Math.PI * 0.7);
    this.position = new s.Vector3(0, 0, 0);
    this.lookAtOffset = new s.Vector3(0, 0, 0);
  }
  _markDirty(t) {
    this._localDirtyFlag |= t;
    this._weakParent.needsUpdate |= this._dirtyFlag;
  }
  reset(t) {
    this._locOrigX = -t;
    this._locLookAtOffset[1].clamp(t * 0.3, 1).reset(t);
    this._markDirty(Mi.LOCPOSITION);
    this._lookAtSpd.end();
  }
  resetAimPoint(t) {
    if (!this._translate.equalsWithEpsilon(t, 0.000001)) {
      this._translate.copyFrom(t);
      this._markDirty(Mi.TRANSFORM);
    }
  }
  moveSideLookAt(t, e) {
    this._locLookAtOffset[0].to(this._locLookAtOffset[0].tgt + t * 0.5);
    this._locLookAtOffset[1].to(this._locLookAtOffset[1].tgt + e * 0.5);
  }
  resetSideLookAt(t) {
    if (t) {
      this._locLookAtOffset[0].reset(0);
      this._locLookAtOffset[1].reset(-this._locOrigX);
      this._lookAtSpd.end();
    } else {
      this._locLookAtOffset[0].to(0);
      this._locLookAtOffset[1].to(-this._locOrigX);
      let t = 1 - Math.abs(this._locLookAtOffset[0].crt) / this._locLookAtOffset[0].clampMax;
      this._lookAtSpd.play(t * t * this._lookAtSpd.duration);
    }
  }
  setAngles(t, e) {
    let i = false;
    if (Math.abs(this._angleH - t) > Oi) {
      this._angleH = t;
      this._localDirtyFlag |= Mi.TRANSFORM;
      i = true;
    }
    if (Math.abs(this._angleV - e) > Oi) {
      this._angleV = e;
      this._localDirtyFlag |= Mi.TRANSFORM | Mi.LOCPOSITION;
      i = true;
    }
    return i;
  }
  _updateLocs(t) {
    let e = t / wi;
    if (e > 1) {
      e = 1;
    } else if (e < 0) {
      e = 0;
    }
    this._locX = this._locOrigX + Ri * e;
    this._locY = this._locOrigY;
    this._locZ = this._locOrigZ;
    this.lookAtOffset.y = 0;
    if (e > Li) {
      e -= Li;
      this._locY += Pi * e;
      this._locZ += ki * e;
      this.lookAtOffset.y = Di * e;
    }
  }
  update() {
    const t = this._transform;
    const e = this._locLookAtOffset;
    let i = this._localDirtyFlag;
    this._localDirtyFlag = 0;
    let s = false;
    let n = false;
    let r = false;
    if (i & Mi.TRANSFORM) {
      let e = Math.cos(this._angleH);
      let i = Math.sin(this._angleH);
      let s = Math.cos(this._angleV);
      let a = Math.sin(this._angleV);
      t[0] = e * s;
      t[1] = a;
      t[2] = -s * i;
      t[3] = 0;
      t[4] = -e * a;
      t[5] = s;
      t[6] = a * i;
      t[7] = 0;
      t[8] = i;
      t[9] = 0;
      t[10] = e;
      t[11] = 0;
      t[12] = this._translate.x;
      t[13] = this._translate.y;
      t[14] = this._translate.z;
      t[15] = 1;
      n = true;
      r = true;
    }
    if (i & Mi.LOCPOSITION) {
      this._updateLocs(this._angleV);
      n = true;
    }
    if (i & Mi.LOOKAT) {
      if (this._lookAtSpd.needsUpdate) {
        this._lookAtSpd.update(0.016);
      }
      for (let t = 0, i = e.length; t !== i; ++t) {
        if (e[t].update()) {
          this._localDirtyFlag |= Mi.LOOKAT;
          s = true;
        }
      }
      r = true;
    }
    if (n) {
      let e = this._locX;
      let i = this._locY;
      let s = this._locZ;
      let n = e * t[0] + i * t[4] + s * t[8] + t[12];
      let r = e * t[1] + i * t[5] + s * t[9] + t[13];
      let a = e * t[2] + i * t[6] + s * t[10] + t[14];
      let o = e * t[3] + i * t[7] + s * t[11] + t[15];
      this.position.x = n / o;
      this.position.y = r / o;
      this.position.z = a / o;
    }
    if (r) {
      let i = e[0].crt;
      let s = e[1].crt;
      let n = Math.cos(i) * s + this._locOrigX;
      let r = Math.sin(i) * s;
      this.lookAtOffset.x = n * t[0] + r * t[8];
      this.lookAtOffset.z = n * t[2] + r * t[10];
    }
    return s;
  }
}
const Bi = Object.create(null);
Bi.TRANSTION = 1;
Bi.HORIZON = 2;
Bi.VERTICAL = 4;
Bi.LOOKAT = 8;
Bi.HORIZON_VERTICAL = 6;
Bi.BODY = 15;
Bi.HEAD = 16;
Bi.FORCE = 32;
const Ni = Object.create(null);
Ni.STATE_STAND = 0;
Ni.STATE_AIM = 1;
const Vi = Object.create(null);
Vi.STATE_CHANGE_START = "sc_start";
Vi.STATE_CHANGE_END = "sc_end";
Vi.AI_SHOT = "ai_shot";
class Fi extends li {
  get bodyPosition() {
    return this._bodyPosition;
  }
  get lockedTarget() {
    return this._lockedTarget;
  }
  get state() {
    return this._state;
  }
  get azimuth() {
    return this._azimuth;
  }
  get stateRatio() {
    return this._stateTransitionTween.uneaseRenderedRatio;
  }
  set strokePower(t) {
    if (t > 1) {
      t = 1;
    } else if (t < 0) {
      t = 0;
    }
    if (t !== this._strokePower) {
      this._strokePower = t;
      this.nPhysicsChanged++;
      this._onStrokePowerChanged();
    }
  }
  get strokePower() {
    return this._strokePower;
  }
  get stickCtl() {
    return this._stickCtl;
  }
  constructor() {
    super();
    this.needsUpdate = 0;
    this._bodyPosition = new s.Vector3(0, 0, 0);
    this._lockedTarget = new s.Vector3(0, 0, 0);
    this._state = Ni.STATE_STAND;
    this._stateTransitionTween = new W().resetBase(q.Power1.easeInOut, 1.2).onUpdateRequired(() => this.needsUpdate |= Bi.TRANSTION);
    this._horizonCtl = new ni(this, Bi.HORIZON);
    this._verticalCtl = new ri(this, Bi.VERTICAL);
    this._lookAtCtl = new ai(this, Bi.LOOKAT);
    this._headCtl = new Ui(this, Bi.HEAD);
    this._azimuth = new oi();
    this._stickCtl = new Ei();
    this._strokeVars = new Float32Array(8);
    this.nPhysicsChanged = 0;
    this._stickCtl.onKissPropsChanged((t, e, i, s, n, r) => {
      this.nPhysicsChanged++;
      const a = this._strokeVars;
      a[0] = t;
      a[1] = e;
      a[2] = i;
      a[3] = s;
      a[4] = n;
      a[5] = r;
    });
    this._strokePower = 0;
  }
  reset(t, e, i, s, n) {
    super.reset(t, e, i, s, n);
    if (this._stickName) {
      let i = t.requireStick(this._stickName);
      let s = i.specs.tipRadius;
      this._stickCtl.reset(i, e.getBalls(), t.cushionBody);
      this._strokeVars[7] = s;
    }
  }
  syncEnter(t, e) {
    const i = t.innerTrackRadius;
    const s = t.eyeStandHeight;
    const n = t.eyeSquatHeight;
    const r = this._gView.playArea.position;
    const a = this._gView.playArea.size;
    const o = this._gView.trackInfo;
    const l = this._gView.ballRadius;
    this._horizonCtl.reset(r.x, r.z, o.radius, o.scaleX, i, 0, e);
    this._verticalCtl.reset(s, n);
    this._lookAtCtl.reset(r.x, r.y, r.z, a.w, a.h, l);
    this._headCtl.reset(i);
    this.gotoState0(true);
  }
  release() {
    this._stickCtl.release();
    super.release();
  }
  activate() {
    super.activate();
    const t = this._simulator.getCueBallPosition();
    this._horizonCtl.resetInnerCenter(t.x, t.z);
    this._stickCtl.resetAimPoint(t);
    this._stickCtl.clearTip(false);
    this._stickCtl.setAngleV(0);
    this._headCtl.resetAimPoint(t);
    this.strokePower = 0.5;
    return this;
  }
  _onActive() {
    super._onActive();
    this.markForceUpdate();
  }
  markForceUpdate() {
    this.needsUpdate |= Bi.FORCE;
  }
  gotoState0(t) {
    if (this._state !== Ni.STATE_STAND) {
      this._state = Ni.STATE_STAND;
      let e = this._stateTransitionTween;
      if (!e.needsUpdate) {
        this.emit(Vi.STATE_CHANGE_START);
      }
      if (t) {
        e.pause(0);
      } else {
        e.reverse();
      }
    } else if (t && !this._stateTransitionTween.isComplete(true)) {
      this._stateTransitionTween.pause(0);
    }
    return this;
  }
  gotoState1(t) {
    if (this._state !== Ni.STATE_AIM) {
      this._state = Ni.STATE_AIM;
      let e = this._horizonCtl.getAimPoint();
      let i = this._stateTransitionTween;
      if (!i.needsUpdate) {
        this.emit(Vi.STATE_CHANGE_START);
      }
      if (t) {
        i.end();
        this._lookAtCtl.lookTo(e.x, e.y, true);
        this._headCtl.resetSideLookAt(true);
      } else {
        i.play();
        this._lookAtCtl.lookTo(e.x, e.y, false);
        this._headCtl.resetSideLookAt(false);
      }
    } else if (t && !this._stateTransitionTween.isComplete()) {
      let t = this._horizonCtl.getAimPoint();
      this._stateTransitionTween.end();
      this._lookAtCtl.lookTo(t.x, t.y, true);
      this._headCtl.resetSideLookAt(true);
    }
    return this;
  }
  lookTo(t, e, i) {
    this._lookAtCtl.lookTo(t, e, i);
  }
  follow(t) {
    return this._lookAtCtl.follow(t);
  }
  get isFollowing() {
    return this._lookAtCtl._isFollowing;
  }
  get followingTarget() {
    return this._lookAtCtl._followingTarget;
  }
  unfollow() {
    return this._lookAtCtl.unfollow();
  }
  squatDown() {
    this._verticalCtl.squatDown();
  }
  standUp() {
    this._verticalCtl.standUp();
  }
  orbit(t, e) {
    this._horizonCtl.orbit(t, e);
  }
  moveLookAt(t, e) {
    if (this._state === Ni.STATE_AIM) {
      this._headCtl.moveSideLookAt(t, e);
    } else {
      this._lookAtCtl.moveLookAt(t, e, this._azimuth);
    }
  }
  resetLookAt() {
    if (this._state === Ni.STATE_AIM) {
      this._headCtl.resetSideLookAt();
    } else {
      this._lookAtCtl.resetLookAt();
    }
  }
  resetWithKissDir(t, e) {
    this._horizonCtl.resetWithKissDir(t, e, this._bodyPosition, this._stateTransitionTween);
  }
  syncTipMotion(t) {
    this._stickCtl.leadingSpace = t.length;
  }
  getKissPoint() {
    return this._stickCtl.kissPoint;
  }
  getKissDir() {
    return this._stickCtl.kissDir;
  }
  moveStickTip(t, e) {
    return this._stickCtl.moveLocTip(t, e);
  }
  clearStickTip(t) {
    return this._stickCtl.clearTip(t);
  }
  moveStickAngleV(t) {
    this._stickCtl.moveAngleV(t);
  }
  isReadyToStroke() {
    return this._state === Ni.STATE_AIM && this._stickCtl.isReadyToStroke();
  }
  getStrokeVars() {
    const t = this._strokeVars;
    t[6] = this._stickCtl.getStrokeSpdWithPower(this._strokePower);
    return t;
  }
  getStickTouchSpd() {
    return this._stickCtl.getTouchSpdWithPower(this._strokePower);
  }
  getStickSlowDownDistance(t) {
    return this._stickCtl.getSlowDownDistance(this._strokePower, t);
  }
  getTipRadius() {
    return this._strokeVars[7];
  }
  shouldUpdate() {
    return this._active && (this.needsUpdate !== 0 || this._stickCtl.needsUpdate);
  }
  update(t) {
    const e = this._stateTransitionTween;
    let i = this.needsUpdate;
    let s = this._bodyPosition;
    let n = this._lockedTarget;
    let r = this._azimuth;
    let a = this._headCtl;
    this.needsUpdate = 0;
    if (i & Bi.BODY) {
      let a = false;
      if (i & Bi.TRANSTION) {
        i |= Bi.HORIZON_VERTICAL;
        if (!e.update(t)) {
          i &= ~Bi.TRANSTION;
          this.emit(Vi.STATE_CHANGE_END);
        }
      }
      if (i & Bi.HORIZON) {
        if (!this._horizonCtl.update(this._state, e, s)) {
          i &= ~Bi.HORIZON;
        }
        a = true;
      }
      if (i & Bi.VERTICAL) {
        if (!this._verticalCtl.update(t, e.renderedRatio, s)) {
          i &= ~Bi.VERTICAL;
        }
      }
      if (i & Bi.LOOKAT) {
        if (!this._lookAtCtl.update(t, n)) {
          i &= ~Bi.LOOKAT;
        }
        a = true;
      }
      if (a) {
        r.setSlope(n.x - s.x, n.z - s.z);
      }
      this._stickCtl.syncPersonCtl(this);
    }
    if (this._stickCtl.needsUpdate || i & Bi.FORCE) {
      this._stickCtl.update();
      if (a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)) {
        i |= Bi.HEAD;
      }
      if (this._active) {
        this._stickCtl.render(this._activeStickMesh);
        this._onStickRendered();
      }
    }
    if (i & Bi.HEAD && !a.update()) {
      i &= ~Bi.HEAD;
    }
    i &= ~Bi.FORCE;
    this.needsUpdate |= i;
    return true;
  }
  _onStickRendered() {}
  _onStrokePowerChanged() {}
}
import * as zi from /*webcrack:missing*/"./0.js";
var Hi = zi;
import * as Gi from "./45.js";
class qi extends se {
  constructor(t) {
    super(t, {
      on: "flex"
    });
    this._currentGroup = -1;
    this._allowAim = this._aimKey.visible;
    this._allowPickUp = this._pickUpKey.visible;
  }
  _createElement() {
    let t = qi.parseUI(Gi);
    let e = t.querySelector(".stand-group");
    let i = t.querySelector(".aim-group");
    this._groups = [this._makeElementWrapper(e, true), this._makeElementWrapper(i, true)];
    this._aimKey = this._makeElementWrapper(e.querySelector(".aim-key"), true);
    this._pickUpKey = this._makeElementWrapper(e.querySelector(".pickup-key"), true);
    this.moreBn = t.querySelector(".more-button");
    let s = t.querySelectorAll(".assi-key");
    if (Hi.mac) {
      for (let t = 0, e = s.length; t !== e; ++t) {
        s[t].innerHTML = "cmd";
      }
    }
    return t;
  }
  _createTween() {
    return new j(t => {
      if (t.r !== 0) {
        if (!t.displayed) {
          t.displayed = true;
          this._element.style.display = this._styleOpts.on;
        }
        this._element.style.opacity = t.r;
      } else if (t.displayed !== false) {
        t.displayed = false;
        this._element.style.display = this._styleOpts.off;
      }
    }).reset({
      r: 0
    }, {
      r: 1
    }, q.Power1.easeIn, 0.15, 0.3).pause(0);
  }
  _makeElementWrapper(t, e) {
    let i = Object.create(null);
    i.e = t;
    i.visible = e;
    return i;
  }
  allowAim(t) {
    if (this._allowAim !== t) {
      this._allowAim = t;
      this._setWrapperVisible(this._aimKey, t);
    }
    return this;
  }
  allowPickUp(t) {
    if (this._allowPickUp !== t) {
      this._allowPickUp = t;
      this._setWrapperVisible(this._pickUpKey, t);
    }
    return this;
  }
  setGroup(t) {
    if (this._currentGroup !== t) {
      this._currentGroup = t;
      if (t === 1) {
        this._setWrapperVisible(this._groups[0], false);
        this._setWrapperVisible(this._groups[1], true);
      } else {
        this._setWrapperVisible(this._groups[0], true);
        this._setWrapperVisible(this._groups[1], false);
      }
    }
    return this;
  }
  _setWrapperVisible(t, e) {
    if (t.visible !== e) {
      t.visible = e;
      t.e.style.display = e ? "flex" : "none";
    }
  }
}
class Wi extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("BASIC CONTROLS").closeLabel("CLOSE")._addBoxClass("controls-guide-box");
    this._lockScreen = false;
  }
  _createElement() {
    let t = super._createElement();
    this._createBody(false).replaceContent("<section class=\"basic-controls-img\"></section><p class=\"comment-copy\">FOR MORE ADVANCED CONTROLS, SEE THE INSTRUCTIONS ON THE BOTTOM-RIGHT SIDE OF THE SCREEN.</p>");
    return t;
  }
}
import * as Yi from "./44.js";
class ji extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("CONTROLS GUIDE").closeLabel("CLOSE")._addBoxClass("controls-guide-box");
  }
  _createElement() {
    let t = super._createElement();
    this._body = this._createBody(false).replaceContent(Yi);
    Yi = null;
    let e = t.querySelectorAll(".assi-key");
    if (Hi.mac) {
      for (let t = 0, i = e.length; t !== i; ++t) {
        e[t].innerHTML = "cmd";
      }
    }
    return t;
  }
  _onDeactivate() {
    this._body.container.scrollTop = 0;
    super._onDeactivate();
  }
}
const Xi = q.Power3.easeInOut;
const Ki = A.Vec3;
const Zi = Ki.EPSILON;
const Ji = (t, e, i, s, n) => {
  let r = i.dot(t);
  let a = s - n;
  if (a > 0 && r > 0) {
    return Number.MAX_VALUE;
  }
  let o = e;
  let l = r * r - o * a;
  if (l <= 0) {
    return Number.MAX_VALUE;
  }
  let h = (-r - Math.sqrt(l)) / o;
  if (h < Zi) {
    h = 0;
  }
  return h;
};
const Qi = 0.25;
class $i {
  get maxPullbackLen() {
    return Qi;
  }
  get needsUpdate() {
    return this._needsUpdate;
  }
  get gap() {
    return this._gap;
  }
  get length() {
    return this._length;
  }
  get pullbackProgress() {
    return this._pullbackProgress;
  }
  constructor(t = -0.015) {
    this._gap = t;
    this._length = t;
    this._pullbackProgress = 0;
    this._tick = 0;
    this._duration = 0;
    this._needsUpdate = false;
    this._distance_s1 = 0;
    this._dura_s1 = 0;
    this._dura_s2 = 0;
    this._acc_s2 = 0;
    this._dura_s3 = 0;
    this._distance_s3 = 0;
    this._tipRadius = 0;
    this._kissDir = new Ki();
    this._kissPoint = new Ki();
    this._tmpSp = new Ki();
    this.launchingController = null;
  }
  reset() {
    this._needsUpdate = false;
    this._length = this._gap;
    this._pullbackProgress = 0;
    this.launchingController = null;
  }
  cancel() {
    this.launchingController = null;
  }
  isReady() {
    return !this._needsUpdate && this._pullbackProgress === 0;
  }
  launch(t) {
    let e = t.getStickTouchSpd();
    let i = t.strokePower;
    let s = t.getStickSlowDownDistance(this.maxPullbackLen);
    this._tipRadius = t.getTipRadius();
    this._kissDir.copy(t.getKissDir());
    this._kissPoint.copy(t.getKissPoint());
    this.launchingController = t;
    this._distance_s1 = q.Power1.easeOut(i) * Qi;
    this._dura_s1 = 0.3 + q.Power1.easeOut(i) * 0.3;
    let n = this._distance_s1 - this._gap;
    this._dura_s2 = n * 2 / e;
    this._acc_s2 = e / this._dura_s2;
    let r = e * 0.92;
    let a = r * 0.5 * r / s;
    this._dura_s3 = r / a;
    this._distance_s3 = s;
    this._tick = 0;
    this._duration = this._dura_s1 + this._dura_s2 + this._dura_s3;
    this._needsUpdate = true;
    return this._dura_s1 + this._dura_s2;
  }
  tick(t) {
    let e = this._tick;
    if (t > 0.02) {
      t = 0.02;
    }
    this._tick += t;
    if (this._tick >= this._duration) {
      this._tick = this._duration;
      this._needsUpdate = false;
      return this._duration - e;
    } else {
      return t;
    }
  }
  updateLength(t) {
    let e = this._tick;
    if (e <= this._dura_s1) {
      this._pullbackProgress = e / this._dura_s1;
      this._length = this._gap - Xi(this._pullbackProgress) * this._distance_s1;
      return;
    }
    this._pullbackProgress = 1;
    if ((e -= this._dura_s1) < this._dura_s2) {
      this._length = this._gap - this._distance_s1 + this._acc_s2 * e * e * 0.5;
      return;
    }
    let i = q.Power2.easeOut((e - this._dura_s2) / this._dura_s3) * this._distance_s3;
    let s = t.radius + this._tipRadius;
    let n = this._tmpSp.subVectors(this._kissPoint, t.position);
    let r = Ji(this._kissDir, 1, n, n.lengthSq(), s * s);
    this._length = Math.min(i, r);
  }
}
class ts extends ze {
  constructor(t, e, i, s) {
    super(t, e, i);
    this._phxStrokeDelay = -1;
    this._strokToStandUpDelay = -1;
    this._tipMotion = new $i(-0.015);
    this._shortcutsBar = null;
    this._needsPopNaviBox = 1;
    this._isRecording = false;
    this._movieClip = s;
    this._camTrack = s.getTrack("cam");
    this._stickTrack = s.getTrack("stick");
    this._ballTracks = [];
    for (let t = 0, e = s.maxBallTracks; t !== e; ++t) {
      this._ballTracks[t] = s.getTrack("b" + t);
    }
    this._evtManager.initialize({
      "68|39": {
        down: () => {
          this._fpc.orbit(undefined, 1);
        },
        up: () => {
          this._fpc.orbit(undefined, 0);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      "65|37": {
        down: () => {
          this._fpc.orbit(1, undefined);
        },
        up: () => {
          this._fpc.orbit(0, undefined);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      "87|38": {
        down: () => {
          const t = this._fpc;
          if (t.active) {
            t.gotoState1();
          }
        },
        ss: Te.READY
      },
      "40|83": {
        down: () => {
          this._fpc.gotoState0();
        },
        ss: Te.READY | Te.SIMULATING
      },
      88: {
        down: () => {
          this._fpc.squatDown();
        },
        up: () => {
          this._fpc.standUp();
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      82: {
        down: () => {
          this._fpc.resetLookAt();
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      67: {
        down: () => {
          const t = this._fpc;
          t.clearStickTip(t.state === Ni.STATE_AIM);
        },
        ss: Te.READY
      },
      80: {
        down: () => {
          if (this._fpc.active && this._model.getContext("inHand") > 0) {
            this._evtBus.emit(Ge.SWITCH, "inHand");
          }
        },
        ss: Te.READY
      },
      32: {
        down: () => {
          this._launchShot(this._fpc);
        },
        ss: Te.READY
      },
      191: {
        down: () => {
          this._evtBus.emit(Ge.POP_BOX, "controlsGuideBox");
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      }
    }, {
      drag: {
        fn: (t, e, i) => {
          const s = this._fpc;
          if (i) {
            if (s.state === Ni.STATE_AIM) {
              s.moveStickTip(-t, -e);
            }
          } else {
            s.moveLookAt(t * 0.0025, e * 0.0025);
          }
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      wheel: {
        fn: (t, e) => {
          const i = this._fpc;
          if (i.state !== Ni.STATE_STAND) {
            if (e) {
              i.moveStickAngleV(-t * 0.0002);
            } else {
              i.strokePower += t * 0.0005;
            }
          }
        },
        ss: Te.READY
      }
    });
    this._onFPCStateChangeStart = () => this._shortcutsBar.deactivate();
    this._onFPCStateChangeEnd = () => this._politeShowShortCuts();
    this._onShortCutsClick = () => {
      this._evtBus.emit(Ge.POP_BOX, "controlsGuideBox");
    };
    this._onAIShot = t => {
      this._launchShot(t);
    };
  }
  setGState(t) {
    super.setGState(t);
    if (t !== Te.READY) {
      this._shortcutsBar.deactivate();
    }
  }
  bindUI(t, e) {
    this._shortcutsBar = this._registerLocalUI("shortcutsBar", qi, t, e, 0);
    if (this._needsPopNaviBox > 0 && !t.hasRegisteredBox("controlsNaviBox")) {
      t.registerBox(new Wi("controlsNaviBox"));
    }
    if (!t.hasRegisteredBox("controlsGuideBox")) {
      t.registerBox(new ji("controlsGuideBox"));
    }
  }
  unbind() {
    super.unbind();
    this._shortcutsBar = null;
  }
  _onModelResponseHandler(t) {
    let e = t.getContext("playerIndex") === this._fpc.gPlayerIndex;
    let i = t.getContext("inHand");
    this._shortcutsBar.allowAim(e).allowPickUp(e && i > 0);
  }
  activate() {
    super.activate();
    const t = this._playerCtls;
    const e = this._model.getContext("playerIndex");
    this._tipMotion.reset();
    this.update = this._defaultUpdateHandler;
    this._isRecording = false;
    let i = null;
    for (let s = 0, n = t.length; s !== n; ++s) {
      if (t[s].gPlayerIndex === e) {
        i = t[s];
      } else {
        t[s].deactivate();
      }
      t[s].syncTipMotion(this._tipMotion);
    }
    if (i) {
      i.activate();
    }
    this._politeShowShortCuts();
    if (this._movieClip.duration > 0.5) {
      this._evtBus.emit(Ge.CHANGE_CONTROL_GROUP, qe.PAUSE | qe.REPLAY);
    } else {
      this._evtBus.emit(Ge.CHANGE_CONTROL_GROUP, qe.PAUSE);
    }
    return this;
  }
  _onActvate() {
    super._onActvate();
    let t = this._fpc;
    t.on(Vi.STATE_CHANGE_START, this._onFPCStateChangeStart);
    t.on(Vi.STATE_CHANGE_END, this._onFPCStateChangeEnd);
    let e = this._playerCtls;
    for (let i = 0, s = e.length; i !== s; ++i) {
      if (e[i] !== t) {
        e[i].on(Vi.AI_SHOT, this._onAIShot);
      }
    }
    this._shortcutsBar.moreBn.addEventListener("click", this._onShortCutsClick, false);
    this._evtManager.enabled = true;
    if (this._needsPopNaviBox > 0) {
      this._needsPopNaviBox--;
      setTimeout(() => {
        if (this._isActive) {
          this._evtBus.emit(Ge.POP_BOX, "controlsNaviBox");
        } else if (this._needsPopNaviBox < 1) {
          this._needsPopNaviBox = 1;
        }
      }, 500);
    }
  }
  _onDeactvate() {
    super._onDeactvate();
    let t = this._fpc;
    t.removeAllListeners(Vi.STATE_CHANGE_START);
    t.removeAllListeners(Vi.STATE_CHANGE_END);
    let e = this._playerCtls;
    for (let i = 0, s = e.length; i !== s; ++i) {
      if (e[i] !== t) {
        e[i].removeAllListeners(Vi.AI_SHOT);
      }
    }
    this._shortcutsBar.moreBn.removeEventListener("click", this._onShortCutsClick, false);
    this._isRecording = false;
    this._tipMotion.cancel();
  }
  _politeShowShortCuts() {
    let t = this._fpc;
    this._shortcutsBar.setGroup(t.state);
    if (!!this._isActive && this._evtManager.state === Te.READY && (t.stateRatio === 0 || t.stateRatio === 1)) {
      this._shortcutsBar.activate();
    }
  }
  _startRecording(t) {
    this._movieClip.erase();
    if (t.active && t.activeStickMesh) {
      this._stickTrack.setSource(t.stickCtl, t.activeStickMesh.stickName);
    } else {
      this._stickTrack.setSource(undefined);
    }
    this._isRecording = true;
    this._recordBase(0);
    this._recordBalls(0);
  }
  _recordBase(t, e = false) {
    let i = this._camTrack;
    let s = this._stickTrack;
    if (i.recordable && !i.record(t)) {
      this._isRecording = false;
    }
    if (s.recordable && !s.record(t, e)) {
      this._isRecording = false;
    }
  }
  _recordBalls(t) {
    let e;
    let i = this._ballTracks;
    if (t > 0.1) {
      this._isRecording = false;
    } else {
      for (let s = 0, n = i.length; s !== n; ++s) {
        if ((e = i[s]).recordable && !e.record(t)) {
          this._isRecording = false;
        }
      }
    }
  }
  _extendsBalls(t) {
    let e = this._ballTracks;
    for (let i = 0, s = e.length; i !== s; ++i) {
      if (e[i].recordable) {
        e[i].extendsLife(t);
      }
    }
    return this;
  }
  _launchShot(t) {
    const e = this._tipMotion;
    if (t.isReadyToStroke() && e.isReady() && this._model.reportPlayerStroke(t.gPlayerIndex)) {
      this._evtBus.emit(Ge.SHOTTING_START);
      if (t === this._fpc) {
        this._evtManager.enabled = false;
        t.follow(this._simulator.getBallAtIndex(0));
      }
      this._strokToStandUpDelay = 0.5;
      this._phxStrokeDelay = e.launch(t);
      this.update = this._updateWithTipMotion;
      this._startRecording(t);
    }
  }
  _updateWithTipMotion(t) {
    const e = this._gView;
    const i = this._simulator;
    const s = this._tipMotion;
    let n = t.dt;
    while (s.needsUpdate) {
      let t = s.tick(n);
      n -= t;
      let r = false;
      if (this._phxStrokeDelay !== -1) {
        if (this._phxStrokeDelay <= t) {
          n += t - this._phxStrokeDelay;
          s._tick -= t - this._phxStrokeDelay;
          t = this._phxStrokeDelay;
          r = true;
          i.stroke(s.launchingController.getStrokeVars());
          this._evtManager.enabled = true;
          this._phxStrokeDelay = -1;
        } else {
          this._phxStrokeDelay -= t;
        }
        this._extendsBalls(t);
      }
      if (i.nAwakened !== 0) {
        let s = i.step(t);
        if (this._isRecording) {
          this._recordBalls(s);
        }
        e.syncBalls(i.getBalls(), i.evolution);
      }
      s.updateLength(i.getBallAtIndex(0));
      s.launchingController.syncTipMotion(s);
      this.updateGameBase(t);
      if (this._isRecording) {
        this._recordBase(t, r);
      }
      if (n < 0.000001) {
        return true;
      }
    }
    if (i.nAwakened !== 0) {
      let t = i.step(n);
      if (this._isRecording) {
        this._recordBalls(t);
      }
      e.syncBalls(i.getBalls(), i.evolution);
    }
    if ((this._strokToStandUpDelay -= n) < 0) {
      s.launchingController.gotoState0();
      this.update = this._defaultUpdateHandler;
    }
    this.updateGameBase(n);
    if (this._isRecording) {
      this._recordBase(n);
    }
    return true;
  }
  _defaultUpdateHandler(t) {
    const e = this._gView;
    const i = this._simulator;
    const s = this._fpc;
    const n = t.dt;
    let r = false;
    let a = false;
    let o = this._tipMotion;
    if (i.nAwakened !== 0) {
      let t = i.step(n);
      if (this._isRecording) {
        this._recordBalls(t);
      }
      e.syncBalls(i.getBalls(), i.evolution);
      r = true;
    }
    if (this.updateGameBase(n)) {
      if (this._isRecording) {
        this._recordBase(n);
      }
      a = true;
    }
    if (!r) {
      if (s.state === Ni.STATE_AIM && s.nPhysicsChanged !== 0 && this._tipMotion.isReady()) {
        s.nPhysicsChanged = 0;
        let t = i.predict(s.getStrokeVars(), 1.6);
        e.gunsight.syncPrediction(t, this._model.getContext("ballOn"), 1.6);
      }
      if (o.launchingController && o.launchingController.stateRatio === 0) {
        o.cancel();
        s.unfollow();
        this._isRecording = false;
        this._movieClip.saveRecording();
        this._model.reqRoundResult(i);
      }
    }
    return a;
  }
}
class es extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("PAUSED").closeLabel("RESUME")._addBoxClass("pause-box");
  }
  _createElement() {
    let t = super._createElement();
    this._body = this._createBody(true);
    let e = [{
      label: "RESUME",
      sid: "resume"
    }, {
      label: "RESTART",
      sid: "restart"
    }, {
      label: "CONTROLS GUIDE",
      sid: "controls_guide"
    }, {
      label: "QUIT",
      sid: "quit"
    }];
    for (let t = 0, i = e.length; t !== i; ++t) {
      let i = document.createElement("section");
      i.className = "line-section ss-l clickable-section";
      i.setAttribute("data-sid", e[t].sid);
      i.innerHTML = e[t].label;
      this._body.pushContent(i);
    }
    return t;
  }
}
import * as is from "./43.js";
class ss extends _e {
  constructor(t) {
    super(t, undefined);
    this.head("RESULTS").closeLabel("BACK");
    this._onRetryClick = () => this.emit("retry");
  }
  _createElement() {
    let t = super._createElement();
    this._retryBn = this._createButton("RETRY", true);
    let e = this._createBody(false).replaceContent(is);
    is = null;
    this._timeValue = e.container.querySelector(".time");
    this._ptsValue = e.container.querySelector(".pts");
    this._brkValue = e.container.querySelector(".brk");
    this._foulsLabel = e.container.querySelector(".fouls-label");
    this._foulsValue = e.container.querySelector(".fouls");
    this._accuracyValue = e.container.querySelector(".accuracy");
    return t;
  }
  data(t) {
    this._timeValue.innerHTML = u.toTimeString(t.time);
    let e = t.players[0];
    this._ptsValue.innerHTML = e.pts;
    this._brkValue.innerHTML = e.maxbrk;
    this._foulsValue.innerHTML = e.penalty;
    if (e.penalty < 0) {
      this._foulsLabel.classList.add("error-copy");
      this._foulsValue.classList.add("error-copy");
    } else {
      this._foulsLabel.classList.remove("error-copy");
      this._foulsValue.classList.remove("error-copy");
    }
    this._accuracyValue.innerHTML = (e.accuracy * 100).toFixed(1) + "%";
    return this;
  }
  _bindEvents() {
    super._bindEvents();
    this._retryBn.addEventListener("click", this._onRetryClick, false);
  }
  _unbindEvents() {
    this._retryBn.removeEventListener("click", this._onRetryClick, false);
    super._unbindEvents();
  }
}
import * as ns from "./42.js";
class rs extends se {
  get isPlaying() {
    return this._isPlaying;
  }
  set isPlaying(t) {
    if (this._isPlaying !== t) {
      this._isPlaying = t;
      if (t) {
        this._playBn.style.display = "none";
        this._pauseBn.style.display = "flex";
      } else {
        this._playBn.style.display = "flex";
        this._pauseBn.style.display = "none";
      }
    }
  }
  setProgress(t) {
    this._progressLen.style.width = Math.round(t * 10000) / 100 + "%";
  }
  slomo(t) {
    if (t) {
      this._progressLen.classList.add("slomo");
    } else {
      this._progressLen.classList.remove("slomo");
    }
  }
  constructor(t) {
    super(t, {
      on: "flex"
    });
    this._isPlaying = false;
    this._onPauseClick = () => this.emit(de.ITEM_CLICK, "pause");
    this._onPlayClick = () => this.emit(de.ITEM_CLICK, "play");
    this._onCloseClick = () => this.emit(de.ITEM_CLICK, "close");
    this.supportsPointer = !!window.PointerEvent;
    this._isDragging = false;
    this._progressTotalLen = 0;
    this._onProgressMouseDown = t => {
      this._isDragging = true;
      if (this.supportsPointer) {
        t.target.setPointerCapture(t.pointerId);
      }
      this._progressTotalLen = t.target.getBoundingClientRect().width;
      let e = t.offsetX / this._progressTotalLen;
      if (e > 1) {
        e = 1;
      } else if (e < 0) {
        e = 0;
      }
      this.emit(de.ITEM_CLICK, "seek", e, true);
    };
    this._onProgressMouseMove = t => {
      if (this._isDragging) {
        t.preventDefault();
        let e = t.offsetX / this._progressTotalLen;
        if (e > 1) {
          e = 1;
        } else if (e < 0) {
          e = 0;
        }
        this.emit(de.ITEM_CLICK, "seek", e);
      }
    };
    this._onProgressMouseUp = t => {
      this._isDragging = false;
      if (this.supportsPointer) {
        t.preventDefault();
        t.target.releasePointerCapture(t.pointerId);
      }
    };
  }
  _createElement() {
    let t = rs.parseUI(ns);
    this._pauseBn = t.querySelector(".pause-button");
    this._playBn = t.querySelector(".play-button");
    this._closeBn = t.querySelector(".close-button");
    this._progressBar = t.querySelector(".progress-bar");
    this._progressLen = t.querySelector(".progress-len");
    return t;
  }
  _createTween() {
    return new j(t => {
      if (t.r !== 0) {
        if (!t.displayed) {
          t.displayed = true;
          this._element.style.display = this._styleOpts.on;
        }
        this._element.style.transform = "translate3d(0," + (40 - t.r * 40) + "px, 0)";
      } else if (t.displayed !== false) {
        t.displayed = false;
        this._element.style.display = this._styleOpts.off;
      }
    }).reset({
      r: 0
    }, {
      r: 1
    }, q.Power1.easeInOut, 0.2).pause(0);
  }
  _onDeactivate() {
    this._isDragging = false;
    super._onDeactivate();
  }
  _bindEvents() {
    this._pauseBn.addEventListener("click", this._onPauseClick, false);
    this._playBn.addEventListener("click", this._onPlayClick, false);
    this._closeBn.addEventListener("click", this._onCloseClick, false);
    if (this.supportsPointer) {
      this._progressBar.addEventListener("pointerdown", this._onProgressMouseDown, false);
      this._progressBar.addEventListener("pointermove", this._onProgressMouseMove, false);
      this._progressBar.addEventListener("pointerup", this._onProgressMouseUp, false);
      this._progressBar.addEventListener("pointercancel", this._onProgressMouseUp, false);
    } else {
      this._progressBar.addEventListener("mousedown", this._onProgressMouseDown, false);
      this._progressBar.addEventListener("mousemove", this._onProgressMouseMove, false);
      this._progressBar.addEventListener("mouseup", this._onProgressMouseUp, false);
      this._progressBar.addEventListener("mouseleave", this._onProgressMouseUp, false);
    }
  }
  _unbindEvents() {
    this._pauseBn.removeEventListener("click", this._onPauseClick, false);
    this._playBn.removeEventListener("click", this._onPlayClick, false);
    this._closeBn.removeEventListener("click", this._onCloseClick, false);
    if (this.supportsPointer) {
      this._progressBar.removeEventListener("pointerdown", this._onProgressMouseDown, false);
      this._progressBar.removeEventListener("pointermove", this._onProgressMouseMove, false);
      this._progressBar.removeEventListener("pointerup", this._onProgressMouseUp, false);
      this._progressBar.removeEventListener("pointercancel", this._onProgressMouseUp, false);
    } else {
      this._progressBar.removeEventListener("mousedown", this._onProgressMouseDown, false);
      this._progressBar.removeEventListener("mousemove", this._onProgressMouseMove, false);
      this._progressBar.removeEventListener("mouseup", this._onProgressMouseUp, false);
      this._progressBar.removeEventListener("mouseleave", this._onProgressMouseUp, false);
    }
  }
}
class as {
  constructor() {
    this._data = [];
    this._renderedDataIndex = 0;
  }
  update(t, e) {
    let i = this._data;
    let s = this._renderedDataIndex;
    let n = i.length - 10;
    while (e >= i[s + 1] && s < n) {
      s += 10;
    }
    while (e < i[s] && s >= 10) {
      s -= 10;
    }
    this._renderedDataIndex = s;
    let r = (e - i[s]) / (i[s + 1] - i[s]);
    let a = (r = r < 0 ? 0 : r > 1 ? 1 : q.Power1.easeInOut(r)) * r;
    t.x = i[s + 2] + i[s + 4] * r + i[s + 6] * a;
    t.z = i[s + 3] + i[s + 5] * r + i[s + 7] * a;
    return i[s + 8] + (i[s + 9] - i[s + 8]) * r;
  }
  resetDataWithPath(t) {
    let e = this._data;
    e.length = 0;
    if (t.length < 4) {
      return;
    }
    let i = t.length / 4;
    if (i === 1) {
      let i = t[0];
      let s = t[1];
      let n = t[2];
      let r = t[3];
      e.push(i, 360000, s, n, 0, 0, 0, 0, r, r);
    } else if (i === 2) {
      let i = t[0];
      let s = t[1];
      let n = t[2];
      let r = t[3];
      let a = t[4];
      let o = t[5];
      let l = t[6];
      let h = t[7];
      e.push(i, a + 0.4, s, n, (o - s) * 0.5, (l - n) * 0.5, 0, 0, r, h);
    } else {
      for (let s = 0, n = i - 2; s !== n; ++s) {
        let i = s * 4;
        let r = t[i];
        let a = t[i + 1];
        let o = t[i + 2];
        let l = t[i + 3];
        let h = t[i + 4];
        let c = t[i + 5];
        let d = t[i + 6];
        let u = t[i + 7];
        let _ = t[i + 8];
        let p = t[i + 9];
        let f = t[i + 10];
        let g = t[i + 11];
        if (s === 0) {
          a -= c - a;
          o -= d - o;
          r -= h - r;
          l -= u - l;
        }
        if (s === n - 1) {
          p += (p - c) * 0.9;
          f += (f - d) * 0.9;
          _ += _ - h + 0.4;
          g += g - u;
        }
        e.push((r + h) * 0.5, (h + _) * 0.5, (a + c) * 0.5, (o + d) * 0.5, c - a, d - o, (a - c * 2 + p) * 0.5, (o - d * 2 + f) * 0.5, (l + u) * 0.5, (g + u) * 0.5);
      }
    }
    this._renderedDataIndex = 0;
    return this;
  }
}
const os = Object.create(null);
os.POINT = 0;
os.PATH = 1;
class ls {
  constructor() {
    this._position = new Float32Array(3);
    this._targetPoint = new Float32Array(3);
    this._targetPath = new as();
    this._targetMode = os.POINT;
  }
  setPosition(t, e, i) {
    this._position[0] = t;
    this._position[1] = e;
    this._position[2] = i;
    return this;
  }
  setTargetPoint(t, e, i) {
    this._targetPoint[0] = t;
    this._targetPoint[1] = e;
    this._targetPoint[2] = i;
    this._targetMode = os.POINT;
    return this;
  }
  setTargetPath(t, e) {
    this._targetPath.resetDataWithPath(t);
    this._targetPoint[1] = e;
    this._targetMode = os.PATH;
    return this;
  }
  update(t, e) {
    let i = t.position;
    let s = t.lockedTarget;
    let n = this._position;
    let r = this._targetPoint;
    let a = 1;
    s.y = r[1];
    if (this._targetMode === os.PATH) {
      a = this._targetPath.update(s, e);
    } else {
      s.x = r[0];
      s.z = r[2];
    }
    let o = 1 - a;
    i.x = n[0] + (s.x - n[0]) * o;
    i.y = n[1] + (s.y - n[1]) * o;
    i.z = n[2] + (s.z - n[2]) * o;
  }
}
class hs {
  constructor() {
    this._camProps0123 = new Float32Array(20);
    this._pocketTestRadiusSq = 0.0324;
  }
  resetWithPlayArea(t) {
    let e = t.position.x;
    let i = t.position.y;
    let s = t.position.z;
    let n = t.size.w / 2;
    let r = t.size.h / 2;
    let a = this._camProps0123;
    a[0] = e + n + 1;
    a[1] = i + 1.1;
    a[2] = s + r + 1.2;
    a[3] = 0.48;
    a[4] = 0.6;
    a[5] = a[0];
    a[6] = a[1];
    a[7] = s - r - 1.2;
    a[8] = a[3];
    a[9] = a[4];
    a[10] = e + n * 0.9;
    a[11] = i + 0.4;
    a[12] = s + r + 1;
    a[13] = 0.5;
    a[14] = 0.75;
    a[15] = a[10];
    a[16] = a[11];
    a[17] = s - r - 1;
    a[18] = a[13];
    a[19] = a[14];
  }
  pocketCameraForPath(t, e, i) {
    let s;
    let n;
    let r;
    let a;
    let o;
    let l;
    let h;
    let c;
    let d;
    let u;
    let _;
    let p;
    let f;
    let g = e.pockets;
    let m = e.size.w / 2;
    let y = e.size.w / 3;
    let v = e.size.h / 2;
    let b = this._pocketTestRadiusSq;
    for (let x = t.length - 4; x > 0; x -= 4) {
      s = t[x + 1];
      n = t[x + 2];
      if ((d = (r = (c = g[h = (o = s < -m ? 0 : s >= m ? 2 : Math.floor((s + m) / y)) * 2 + (l = n < -v ? 0 : n >= v ? 1 : Math.floor((n + v) / v))]).position.x - s) * r + (a = c.position.z - n) * a) < b && (u = t[x - 3], f = n - (_ = t[x - 2]), (p = s - u) * (r = c.position.x - u) + f * (a = c.position.z - _) > 0)) {
        if (o !== 2) {
          let e = this._camProps0123;
          let s = h * 5;
          i.set(e[s], e[s + 1], e[s + 2]);
          this.updatePathZoom(t, i, e[s + 3], e[s + 4]);
        } else {
          i.y = e.position.y + 0.26;
          let t = 0.65;
          let s = Math.sqrt(r * r + a * a);
          i.x = c.position.x + r / s * t;
          i.z = c.position.z + a / s * t;
        }
        return h;
      }
    }
    return -1;
  }
  updatePathZoom(t, e, i, s) {
    let n;
    let r;
    let a = e.x;
    let o = e.z;
    let l = s - i;
    for (let e = 0, s = t.length; e !== s; e += 4) {
      n = a - t[e + 1];
      r = o - t[e + 2];
      let s = Math.sqrt(n * n + r * r);
      if (s < 1) {
        s = 1;
      } else if (s > 6) {
        s = 6;
      }
      t[e + 3] = i + (1 - (s - 1) / 5) * l;
    }
  }
}
class cs {
  get totalFrames() {
    return this._totalFrames;
  }
  get stride() {
    return this._stride;
  }
  get maxKeyFrames() {
    return this._maxKeyFrames;
  }
  get data() {
    return this._data;
  }
  constructor(t, e) {
    this.ls = 0;
    this.rs = 0;
    this._maxKeyFrames = e;
    this._stride = t;
    this._totalFrames = 0;
    this._data = new Float32Array(e * t);
  }
  erase() {
    this._totalFrames = 0;
    this.ls = 0;
    this.rs = 0;
    return this;
  }
  dispose() {
    this._data = null;
    this._totalFrames = 0;
    this.ls = 0;
    this.rs = 0;
    this._maxKeyFrames = 0;
    this._stride = 0;
  }
  updateRenderRatio(t) {
    if (this._totalFrames === 0) {
      return 0;
    }
    let e = this._data;
    let i = this._stride;
    let s = (this._totalFrames - 1) * i;
    let n = this.ls;
    let r = this.rs;
    if (t >= e[r]) {
      do {
        n = r;
        if (r === s) {
          break;
        }
        r += i;
      } while (t >= e[r]);
      this.ls = n;
      this.rs = r;
    } else if (t < e[n]) {
      do {
        r = n;
        if (n === 0) {
          break;
        }
        n -= i;
      } while (t < e[n]);
      this.ls = n;
      this.rs = r;
    }
    let a = e[n];
    let o = e[r];
    let l = e[n + 1];
    let h = t - a - l;
    let c = o - a - l;
    if (c < 0.000001 || h < 0.000001) {
      return 0;
    } else {
      return h / c;
    }
  }
  growToTick(t) {
    if (this._totalFrames < this._maxKeyFrames) {
      let e = this._data;
      let i = this._totalFrames++ * this._stride;
      e[i] = t;
      e[i + 1] = 0;
      return i + 2;
    }
    return -1;
  }
  extendsLife(t, e) {
    this._data[t + 1] += e;
  }
}
class ds {
  get totalFrames() {
    return this._timeline.totalFrames;
  }
  get renderable() {
    return this._renderable;
  }
  get recordable() {
    return this._recordable;
  }
  constructor(t, e, i = 60) {
    this._timeline = new cs(t, e);
    this._actor = null;
    this._renderable = false;
    this._recordable = false;
    this._source = [];
    this._invSR = 1 / i;
    this._accumulator = 0;
    this.header = Object.create(null);
  }
  getHeader(t) {
    return this.header[t];
  }
  getTimelineDuration() {
    let t = this._timeline;
    if (t.totalFrames === 0) {
      return 0;
    }
    {
      let e = (t.totalFrames - 1) * t.stride;
      let i = t.data;
      return i[e] + i[e + 1];
    }
  }
  get canRender() {
    return this._renderable && this._timeline.totalFrames !== 0;
  }
  get actor() {
    return this._actor;
  }
  setActor(t) {
    this._actor = t;
    this._renderable = !!t;
    return this;
  }
  render(t) {
    let e = this._timeline;
    let i = e.updateRenderRatio(t);
    if (i === 0) {
      this._renderF0(e.ls + 2);
    } else {
      this._renderF0F1(e.ls + 2, e.rs + 2, i);
    }
  }
  logCurrentFrame() {
    let t = this._timeline;
    console.log("ls: " + t.ls / t.stride);
  }
  _renderF0(t) {
    throw new Error("Override me: " + t);
  }
  _renderF0F1(t, e, i) {
    throw new Error("Override me: " + t + "-" + e + "/" + i);
  }
  setSource(...t) {
    this._source.length = 0;
    for (let e = 0, i = t.length; e !== i; ++e) {
      if (t[e]) {
        this._source.push(t[e]);
      }
    }
    this._recordable = this._source.length > 0;
    return this;
  }
  record(t, e = false) {
    let i = this._timeline;
    if (i.totalFrames === 0) {
      this._accumulator = 0;
      let e = i.growToTick(t);
      return e !== -1 && (this._recordFrame(e), true);
    }
    if ((this._accumulator += t) < this._invSR && !e) {
      return true;
    }
    t = this._accumulator;
    this._accumulator = 0;
    let s = (i.totalFrames - 1) * i.stride;
    if (this._shouldRecordingKeyFrame(s + 2)) {
      let e = i.data;
      let n = e[s] + e[s + 1];
      return (s = i.growToTick(t + n)) !== -1 && (this._recordFrame(s), true);
    }
    i.extendsLife(s, t);
    return true;
  }
  extendsLife(t) {
    let e = this._timeline;
    e.extendsLife((e.totalFrames - 1) * e.stride, t);
  }
  erase() {
    this._timeline.erase();
    this._accumulator = 0;
    return this;
  }
  _shouldRecordingKeyFrame() {
    return true;
  }
  _recordFrame(t) {
    throw new Error("Override me: " + t);
  }
}
class us extends ds {
  constructor(t, e) {
    super(7, t, e);
  }
  _shouldRecordingKeyFrame(t) {
    let e = this._source[0];
    let i = this._timeline.data;
    return i[t] !== 0 && (i[t] !== 1 || !e.asleep);
  }
  _recordFrame(t) {
    let e = this._source[0];
    let i = this._source[1];
    let s = this._timeline.data;
    s[t] = e.active ? e.asleep ? 1 : 2 : 0;
    let n = e.position;
    s[t + 1] = n.x;
    s[t + 2] = n.y;
    s[t + 3] = n.z;
    s[t + 4] = i.alpha;
  }
  _renderF0(t) {
    let e = this._timeline.data;
    let i = this._actor;
    if (e[t] === 0) {
      i.isVisible = false;
      i.shadow.alpha = 0;
      return;
    }
    i.isVisible = true;
    i.position.x = e[t + 1];
    i.position.y = e[t + 2];
    i.position.z = e[t + 3];
    i.shadow.copyPositionXYZ(e[t + 1], 0, e[t + 3]);
    i.shadow.alpha = e[t + 4];
  }
  _renderF0F1(t, e, i) {
    let s = this._timeline.data;
    let n = this._actor;
    if (s[t] === 0) {
      n.isVisible = false;
      n.shadow.alpha = 0;
      return;
    }
    {
      n.isVisible = true;
      let r = s[t + 1] + (s[e + 1] - s[t + 1]) * i;
      let a = s[t + 2] + (s[e + 2] - s[t + 2]) * i;
      let o = s[t + 3] + (s[e + 3] - s[t + 3]) * i;
      n.position.copyFromFloats(r, a, o);
      n.shadow.copyPositionXYZ(r, 0, o);
      n.shadow.alpha = s[t + 4] + (s[e + 4] - s[t + 4]) * i;
    }
  }
  get data() {
    return this._timeline.data;
  }
  get stride() {
    return this._timeline.stride;
  }
  static get dataOffsetX() {
    return 3;
  }
  static get dataOffsetY() {
    return 4;
  }
  static get dataOffsetZ() {
    return 5;
  }
  static get dataOffsetActiveSleep() {
    return 2;
  }
}
const _s = [];
class ps {
  constructor() {}
  static bTrackToPath(t, e, i, s) {
    const n = t.data;
    const r = t.stride;
    const a = t.totalFrames * r;
    const o = us.dataOffsetX;
    const l = us.dataOffsetY;
    const h = us.dataOffsetZ;
    const c = us.dataOffsetActiveSleep;
    e.length = 0;
    for (let t = r, i = a; t !== i; t += r) {
      if (n[t + c] === 2 && n[t + l] >= s) {
        e.push(n[t], n[t + o], n[t + h], 1);
      }
    }
    ps.douglasPucker(e, i);
  }
  static douglasPucker(t, e) {
    let i = _s;
    for (let e = 0, s = t.length; e !== s; ++e) {
      i[e] = t[e];
    }
    t.length = 4;
    ps._douglasPuckerInternal(i, 0, i.length - 4, e * e, t);
    i.length = 0;
  }
  static _douglasPuckerInternal(t, e, i, s, n) {
    if (e === i) {
      return;
    }
    let r = t[e + 1];
    let a = t[e + 2];
    let o = t[i + 1];
    let l = t[i + 2];
    let h = o - r;
    let c = l - a;
    let d = h * h + c * c;
    let u = s;
    let _ = -1;
    for (let s = e + 4, n = i; s !== n; s += 4) {
      let e;
      let i = t[s + 1];
      let n = t[s + 2];
      let p = i - r;
      let f = n - a;
      let g = p * h + f * c;
      if (g < 0.000001) {
        e = p * p + f * f;
      } else if (g >= d - 0.000001) {
        let t = i - o;
        let s = n - l;
        e = t * t + s * s;
      } else {
        e = p * p + f * f - g * g / d;
      }
      if (e > u) {
        u = e;
        _ = s;
      }
    }
    if (_ !== -1) {
      ps._douglasPuckerInternal(t, e, _, s, n);
      ps._douglasPuckerInternal(t, _, i, s, n);
    } else {
      n.push(t[i], t[i + 1], t[i + 2], t[i + 3]);
    }
  }
}
const fs = A.Vec3;
const gs = [];
const ms = [];
const ys = new Uint8Array(6);
const vs = new fs();
class bs extends ze {
  constructor(t, e, i, s) {
    super(t, e, i);
    this._displayUIGroup = i;
    this._ui = null;
    this._movieClip = s;
    this._sceneId = "";
    this._parsedMcId = "";
    this._pocketCameraCtl = new hs();
    this._camCtls = [];
    for (let t = 0, e = 5; t !== e; ++t) {
      this._camCtls[t] = new ls();
    }
    this._activeCamCtlIndex = -1;
    this._nActiveCamCtls = 0;
    this._forceRender = false;
    this._evtManager.initialize({
      32: {
        down: () => {
          if (this._movieClip.state === 0) {
            this._play();
          } else {
            this._pause();
          }
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      83: {
        down: () => {
          this._play();
          this._movieClip.timeScale = 0.25;
          this._ui.slomo(true);
        },
        up: () => {
          this._movieClip.timeScale = 1;
          this._ui.slomo(false);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      67: {
        down: () => {
          this._setCamCtlIndex(this._activeCamCtlIndex + 1);
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      },
      27: {
        down: () => {
          this._evtBus.emit(Ge.SWITCH, "gaming");
        },
        ss: Te.READY | Te.SIMULATING | Te.JUDGING
      }
    }, undefined);
    this._onControlItemClick = (t, ...e) => {
      switch (t) {
        case "close":
          this._evtBus.emit(Ge.SWITCH, "gaming");
          break;
        case "pause":
          this._pause();
          break;
        case "play":
          this._play();
          break;
        case "seek":
          this._seek(...e);
      }
    };
  }
  bind(t, e, i, s, n, r) {
    super.bind(t, e, i, s, n, r);
    if (this._sceneId !== t.sceneId) {
      this._sceneId = t.sceneId;
      let e = t.playArea.position;
      let i = t.playArea.size;
      let s = this._camCtls[0];
      s.setPosition(e.x + i.w * 0.5 + 1.6, e.y + 1.2, e.z);
      s.setTargetPoint(e.x, e.y, e.z + 0.00001);
      this._pocketCameraCtl.resetWithPlayArea(t.playArea);
    }
  }
  bindUI(t, e) {
    this._ui = this._registerLocalUI("replayControl", rs, t, e);
  }
  unbind() {
    super.unbind();
    this._ui = null;
  }
  _onActvate() {
    super._onActvate();
    this._evtBus.emit(Ge.CHANGE_CONTROL_GROUP, qe.NULL);
    this._ui.on(de.ITEM_CLICK, this._onControlItemClick);
    const t = this._playerCtls;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].deactivate();
    }
    if (this._parsedMcId !== this._movieClip.uniqueId) {
      this._parsedMcId = this._movieClip.uniqueId;
      this._parseMovieClip();
      this._setCamCtlIndex(0, true);
    }
    let e = this._movieClip.getTrack("stick");
    e.setActor(undefined);
    if (e.totalFrames > 0) {
      let t = e.getHeader("stickName");
      if (t) {
        e.setActor(this._gView.requireStick(t));
      }
    }
    this._play(0);
    this._forceRender = true;
  }
  _onDeactvate() {
    super._onDeactvate();
    let t = this._movieClip.getTrack("stick");
    if (t.actor) {
      this._gView.markStickAsUnused(t.actor);
      t.actor.isVisible = false;
      t.setActor(undefined);
    }
    this._fpc.markForceUpdate();
    this._gView.syncBalls(this._simulator.getBalls(), this._simulator.evolution);
    this._ui.removeAllListeners();
  }
  _parseMovieClip() {
    let t;
    let e = this._camCtls;
    let i = this._pocketCameraCtl;
    let s = gs;
    let n = ms;
    let r = vs;
    let a = this._gView.playArea;
    let o = a.position.y;
    let l = ys;
    this._nActiveCamCtls = 1;
    this._movieClip.getLongBTracks(2, s);
    for (let h = s.length - 1; h >= 0; --h) {
      ps.bTrackToPath(s[h], n, 0.2, o);
      if ((t = i.pocketCameraForPath(n, a, r)) !== -1 && l[t] === 0) {
        l[t] = 1;
        e[this._nActiveCamCtls].setPosition(r.x, r.y, r.z).setTargetPath(n, o + 0.1);
        if (++this._nActiveCamCtls >= e.length) {
          break;
        }
      }
    }
    s.length = 0;
    n.length = 0;
    for (let t = 0, e = l.length; t !== e; ++t) {
      l[t] = 0;
    }
  }
  _play(t) {
    let e = this._movieClip;
    if (t === undefined && e.playHead === e.duration) {
      this._movieClip.play(0);
    } else {
      this._movieClip.play(t);
    }
  }
  _pause(t) {
    this._movieClip.pause(t);
  }
  _seek(t, e) {
    let i = this._movieClip;
    i.playHead = t * i.duration;
    if (i.state !== 0 && !e) {
      this._pause();
    }
  }
  _setCamCtlIndex(t, e = false) {
    let i = this._nActiveCamCtls;
    if (t >= i) {
      t = -1;
    } else if (t < -1) {
      t = i - 1;
    }
    if (t !== this._activeCamCtlIndex || e) {
      this._activeCamCtlIndex = t;
      this._forceRender = true;
      this._movieClip.getTrack("cam").setActor(t === -1 ? this._gView.camera : undefined);
    }
  }
  _defaultUpdateHandler(t) {
    let e = this._movieClip;
    let i = false;
    let s = this._activeCamCtlIndex;
    if (e.needsUpdate || this._forceRender) {
      this._forceRender = false;
      i = true;
      e.updatePlayback(t.dt);
      let n = this._ui;
      let r = e.progress;
      n.setProgress(r);
      n.isPlaying = e.state !== 0;
      if (s !== -1) {
        let t = this._gView.camera;
        this._camCtls[s].update(t, e.playHead);
      }
    }
    return i;
  }
}
class xs extends ds {
  constructor(t, e) {
    super(8, t, e);
  }
  _recordFrame(t) {
    let e = this._timeline.data;
    let i = this._source[0].position;
    let s = this._source[0].lockedTarget;
    e[t] = i.x;
    e[t + 1] = i.y;
    e[t + 2] = i.z;
    e[t + 3] = s.x;
    e[t + 4] = s.y;
    e[t + 5] = s.z;
  }
  _renderF0(t) {
    let e = this._timeline.data;
    let i = this._actor;
    i.position.x = e[t];
    i.position.y = e[t + 1];
    i.position.z = e[t + 2];
    i.lockedTarget.x = e[t + 3];
    i.lockedTarget.y = e[t + 4];
    i.lockedTarget.z = e[t + 5];
  }
  _renderF0F1(t, e, i) {
    let s = this._timeline.data;
    let n = this._actor;
    n.position.x = s[t] + (s[e] - s[t]) * i;
    n.position.y = s[t + 1] + (s[e + 1] - s[t + 1]) * i;
    n.position.z = s[t + 2] + (s[e + 2] - s[t + 2]) * i;
    n.lockedTarget.x = s[t + 3] + (s[e + 3] - s[t + 3]) * i;
    n.lockedTarget.y = s[t + 4] + (s[e + 4] - s[t + 4]) * i;
    n.lockedTarget.z = s[t + 5] + (s[e + 5] - s[t + 5]) * i;
  }
}
class Ss extends ds {
  constructor(t, e) {
    super(8, t, e);
  }
  setSource(t, e) {
    this._source.length = 0;
    if (t) {
      this._source[0] = t;
    }
    this.header.stickName = e;
    this._recordable = !!t;
    return this;
  }
  _shouldRecordingKeyFrame(t) {
    let e = this._source[0];
    return this._timeline.data[t] !== 0 || e.stateRatio !== 0;
  }
  _recordFrame(t) {
    let e = this._source[0];
    let i = this._timeline.data;
    let s = e.composedPosition;
    let n = e.composedRotation;
    i[t] = e.stateRatio === 0 ? 0 : 1;
    i[t + 1] = s.x;
    i[t + 2] = s.y;
    i[t + 3] = s.z;
    i[t + 4] = n.y;
    i[t + 5] = n.z;
  }
  _renderF0(t) {
    let e = this._timeline.data;
    let i = this._actor;
    if (e[t] !== 0) {
      i.isVisible = true;
      Ss._updateTargetMatrix(i, e[t + 1], e[t + 2], e[t + 3], e[t + 4], e[t + 5]);
    } else {
      i.isVisible = false;
    }
  }
  _renderF0F1(t, e, i) {
    let s = this._timeline.data;
    let n = this._actor;
    if (s[t] !== 0) {
      n.isVisible = true;
      let r = s[t + 1] + (s[e + 1] - s[t + 1]) * i;
      let a = s[t + 2] + (s[e + 2] - s[t + 2]) * i;
      let o = s[t + 3] + (s[e + 3] - s[t + 3]) * i;
      let l = Math.PI;
      let h = s[e + 4] - s[t + 4];
      if (h > l) {
        h -= l * 2;
      } else if (h < -l) {
        h += l * 2;
      }
      let c = s[t + 4] + h * i;
      let d = s[t + 5] + (s[e + 5] - s[t + 5]) * i;
      Ss._updateTargetMatrix(n, r, a, o, c, d);
    } else {
      n.isVisible = false;
    }
  }
  static _updateTargetMatrix(t, e, i, s, n, r) {
    t._isWorldMatrixFrozen = true;
    let a = t._worldMatrix.m;
    let o = Math.cos(n);
    let l = Math.sin(n);
    let h = Math.cos(r);
    let c = Math.sin(r);
    a[0] = o * h;
    a[1] = c;
    a[2] = -h * l;
    a[3] = 0;
    a[4] = -o * c;
    a[5] = h;
    a[6] = c * l;
    a[7] = 0;
    a[8] = l;
    a[9] = 0;
    a[10] = o;
    a[11] = 0;
    a[12] = e;
    a[13] = i;
    a[14] = s;
    a[15] = 1;
    t._worldMatrix._markAsUpdated();
    t._updateBoundingInfo();
    t.material._lightProbeManager._onMeshTransformDirty(t);
  }
}
const Cs = 22;
class Is {
  get nTracks() {
    return this._tracks.length;
  }
  get tracks() {
    return this._tracks;
  }
  get playHead() {
    return this._playHead;
  }
  set playHead(t) {
    if (this._playHead !== t) {
      this._playHead = t;
      this._needsUpdate = true;
    }
  }
  get duration() {
    return this._duration;
  }
  get progress() {
    return this._playHead / this._duration;
  }
  get state() {
    return this._playbackState;
  }
  get needsUpdate() {
    return this._needsUpdate;
  }
  get maxBallTracks() {
    return Cs;
  }
  get uniqueId() {
    return this._uniqueId;
  }
  constructor() {
    this._tracks = Object.create(null);
    this._tracks.cam = new xs(80, 10);
    this._tracks.stick = new Ss(58, 30);
    for (let t = 0; t !== Cs; ++t) {
      this._tracks["b" + t] = new us(500, 60);
    }
    this._playbackState = 0;
    this._playHead = 0;
    this._duration = 0;
    this._needsUpdate = false;
    this.loop = false;
    this.timeScale = 1;
    this._uniqueId = "";
  }
  syncBallTracks(t, e) {
    let i;
    let s = t.getBalls();
    let n = this.tracks;
    if (s.length > Cs) {
      throw new Error("Not enough Ball tracks: " + s.length + " > " + Cs);
    }
    for (let t = 0, r = s.length; t !== r; ++t) {
      (i = n["b" + t]).setSource(s[t], e[t].shadow).setActor(e[t]);
    }
    for (let t = s.length; t < Cs; ++t) {
      (i = n["b" + t]).setSource(undefined).setActor(undefined);
    }
  }
  erase() {
    let t = this._tracks;
    for (let e in t) {
      t[e].erase();
    }
    this._playbackState = 0;
    this._playHead = 0;
    this._duration = 0;
    return this;
  }
  saveRecording() {
    let t;
    let e = this._tracks;
    this._playbackState = 0;
    this._playHead = 0;
    this._duration = 0;
    for (let i in e) {
      let s = (t = e[i]).getTimelineDuration();
      if (s > this._duration) {
        this._duration = s;
      }
    }
    this._uniqueId = "mc" + Date.now();
    return this;
  }
  getLongBTracks(t, e) {
    let i;
    let s = this._tracks;
    e.push(s.b0);
    for (let n = 1, r = Cs; n !== r; ++n) {
      if ((i = s["b" + n]).totalFrames >= t) {
        e.push(i);
      }
    }
  }
  log() {
    let t;
    let e = this._tracks;
    console.error("[MC LOG]: ");
    for (let i in e) {
      t = e[i];
      console.log("\t" + i + ": keyFrames: " + t.totalFrames + ",recordable: " + t.recordable + ", renderable: " + t.renderable);
    }
    console.log("[MC DURATION]: " + this._duration);
  }
  getTrack(t) {
    return this._tracks[t];
  }
  releaseAllTargets() {
    let t = this._tracks;
    for (let e in t) {
      t[e].setActor(undefined).setSource(undefined);
    }
    return this;
  }
  play(t) {
    return this._playPausePlayHead(1, t);
  }
  reverse(t) {
    return this._playPausePlayHead(-1, t);
  }
  pause(t) {
    return this._playPausePlayHead(0, t);
  }
  _playPausePlayHead(t, e) {
    if (this._playbackState !== t) {
      this._playbackState = t;
      if (t !== 0) {
        this._needsUpdate = true;
      }
    }
    if (e !== undefined && e !== this._playHead) {
      this.playHead = e;
    }
    return this;
  }
  updatePlayback(t) {
    if (this._playbackState === 0) {
      this._needsUpdate = false;
    } else {
      let e = 0;
      let i = this._duration;
      let s = i - e;
      let n = this.loop;
      t *= this._playbackState * this.timeScale;
      if (Math.abs(s) < 0.000001) {
        this._playHead = e;
        this._playbackState = 0;
      } else {
        this._playHead += s > 0 ? t : -t;
        let r = (this._playHead - e) / s;
        if (r < 0) {
          if (n) {
            this._playHead = i - (e - this._playHead) % s;
          } else {
            this._playHead = e;
            this._playbackState = 0;
          }
        } else if (r > 1) {
          if (n) {
            this._playHead = e + (this._playHead - i) % s;
          } else {
            this._playHead = i;
            this._playbackState = 0;
          }
        }
      }
    }
    Is._render(this, this._playHead);
  }
  static _render(t, e) {
    let i;
    let s = t._tracks;
    for (let t in s) {
      if ((i = s[t]).canRender) {
        i.render(e);
      }
    }
  }
}
import * as Ts from "./41.js";
class As extends se {
  get playerCount() {
    return this._playerCount;
  }
  constructor(t, e) {
    super(t, e);
    this._playerCount = 2;
  }
  _createElement() {
    let t = As.parseUI(Ts);
    this._groups = [As._makeGroup(t.querySelector(".left")), As._makeGroup(t.querySelector(".right"))];
    return t;
  }
  static _makeGroup(t) {
    let e = Object.create(null);
    e.head = Object.create(null);
    e.head.value = "";
    e.head.e = t.querySelector(".head");
    e.pts = Object.create(null);
    e.pts.value = NaN;
    e.pts.e = t.querySelector(".pts");
    e.brk = Object.create(null);
    e.brk.value = NaN;
    e.brk.e = t.querySelector(".brk");
    e.ballOn = Object.create(null);
    e.ballOn.value = 0;
    e.ballOn.e = t.querySelector(".ball-on-icon");
    e.e = t;
    e.visible = true;
    return e;
  }
  static setGroupLabel(t, e, i) {
    let s = t[e];
    if (s.value !== i) {
      s.value = i;
      s.e.innerHTML = i;
    }
  }
  static setGroupBallOn(t, e) {
    if (e !== t.ballOn.value) {
      t.ballOn.value = e;
      t.ballOn.e.className = "ball-on-icon snooker b-" + e;
    }
  }
  resetPlayers(t) {
    let e = t[0];
    let i = t[1];
    let s = this._groups[1];
    As.setGroupLabel(this._groups[0], "head", e.displayName.toUpperCase());
    if (i) {
      if (!s.visible) {
        s.visible = true;
        s.e.style.display = "block";
        this._element.classList.remove("single");
      }
      As.setGroupLabel(s, "head", i.displayName.toUpperCase());
      this._playerCount = 2;
    } else {
      if (s.visible) {
        s.visible = false;
        s.e.style.display = "none";
        this._element.classList.add("single");
      }
      this._playerCount = 1;
    }
    return this;
  }
  syncResults(t, e, i) {
    let s = t[0];
    let n = t[1];
    let r = this._groups[0];
    As.setGroupLabel(r, "brk", s.brk);
    As.setGroupBallOn(r, e === 0 ? i : 0);
    let a = s.pts;
    if (n) {
      let t = this._groups[1];
      As.setGroupLabel(t, "brk", n.brk);
      As.setGroupBallOn(t, e === 1 ? i : 0);
      As.setGroupLabel(t, "pts", n.pts - s.penalty);
      a -= n.penalty;
    }
    As.setGroupLabel(r, "pts", a);
  }
}
class Es extends Fi {
  constructor(t) {
    super();
    this._ai = t;
    this._shootingDelay = -1;
    this._aiThinkingRandomDelay = -1;
  }
  shouldUpdate() {
    return this._active;
  }
  activate() {
    super.activate();
    if (this._model.gState === Te.READY && this._ai.checkRestart(this._simulator, this._model)) {
      if (this._state !== Ni.STATE_STAND) {
        this.gotoState0(true);
      }
      this._aiThinkingRandomDelay = 1 + Math.random();
    }
    return this;
  }
  update(t) {
    let e = this._ai;
    if (this._aiThinkingRandomDelay >= 0) {
      this._aiThinkingRandomDelay -= t;
    } else if (e.taskRunning) {
      let t = e.step(this._gView, this._simulator, this._model);
      if (t) {
        this.resetWithKissDir(t.dx, t.dz);
        this.strokePower = 0.3 + t.powerFactor;
        this._stickCtl.setTipPercent(0, t.fbSpin);
        if (t.fbSpin < 0) {
          this._stickCtl.setAngleV(Math.PI * 0.025);
        } else {
          this._stickCtl.setAngleV(0);
        }
        this.gotoState1();
        this._shootingDelay = 1 + Math.random();
      }
    } else if (this.isReadyToStroke() && this._shootingDelay >= 0 && (this._shootingDelay -= t) < 0) {
      this._shootingDelay = -1;
      this.emit(Vi.AI_SHOT, this);
    }
    return (this.needsUpdate !== 0 || !!this._stickCtl.needsUpdate) && super.update(t);
  }
}
class ws extends Fi {
  constructor() {
    super();
    this._camera = null;
    this._uiFactor = 0;
  }
  reset(t, e, i, s, n) {
    super.reset(t, e, i, s, n);
    this._camera = t.camera;
    if (t.powerUI) {
      t.powerUI.percent = this._strokePower;
    }
  }
  syncEnter(t, e) {
    super.syncEnter(t, e);
    this.update(0);
  }
  syncTipMotion(t) {
    super.syncTipMotion(t);
    this._uiFactor = t.pullbackProgress;
  }
  release() {
    this._camera = null;
    super.release();
  }
  _onDeactive() {
    const t = this._gView;
    if (t.powerUI) {
      t.powerUI.autoAlpha = 0;
    }
    if (t.gunsight) {
      t.gunsight.alpha = 0;
    }
    super._onDeactive();
  }
  shouldUpdate() {
    return this.needsUpdate !== 0 || this._stickCtl.needsUpdate;
  }
  update(t) {
    let e = super.update(t);
    let i = this._stateTransitionTween.renderedRatio;
    let n = this._bodyPosition;
    let r = this._lockedTarget;
    let a = this._headCtl;
    s.Vector3.LerpToRef(n, a.position, i, this._camera.position);
    this._camera.lockedTarget.copyFromFloats(r.x + a.lookAtOffset.x * i, r.y + a.lookAtOffset.y * i, r.z + a.lookAtOffset.z * i);
    return e;
  }
  _onStickRendered() {
    let t = this._gView.powerUI;
    let e = this._gView.gunsight;
    let i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
    i = i > 0.8 ? (i - 0.8) / 0.2 : 0;
    t.autoAlpha = i;
    e.alpha = i * 0.6;
    if (i > 0) {
      t._isWorldMatrixFrozen = true;
      t._worldMatrix.copyFrom(this._activeStickMesh._worldMatrix);
      t._updateBoundingInfo();
    }
  }
  _onStrokePowerChanged() {
    if (this._gView && this._gView.powerUI) {
      this._gView.powerUI.percent = this._strokePower;
    }
  }
}
import * as Rs from "./40.js";
class ks extends _e {
  constructor(t) {
    super(t, undefined);
    this.closeLabel("BACK");
    this._onRetryClick = () => this.emit("retry");
  }
  _createElement() {
    let t = super._createElement();
    this._retryBn = this._createButton("RETRY", true);
    let e = this._createBody(false).replaceContent(Rs);
    Rs = null;
    this._timeValue = e.container.querySelector(".time");
    this._names = [e.container.querySelector(".name0"), e.container.querySelector(".name1")];
    this._pts = [e.container.querySelector(".pts0"), e.container.querySelector(".pts1")];
    this._brks = [e.container.querySelector(".brk0"), e.container.querySelector(".brk1")];
    this._fouls = [e.container.querySelector(".fouls0"), e.container.querySelector(".fouls1")];
    this._accuracies = [e.container.querySelector(".accuracy0"), e.container.querySelector(".accuracy1")];
    return t;
  }
  data(t) {
    this._timeValue.innerHTML = u.toTimeString(t.time);
    let e = t.players;
    let i = e[0];
    let s = e[1];
    let n = i.pts - s.penalty;
    let r = s.pts - i.penalty;
    ks._setLabel(this._names, i.displayName.toUpperCase(), s.displayName.toUpperCase());
    ks._setLabel(this._pts, n, r, true);
    ks._setLabel(this._brks, i.maxbrk, s.maxbrk);
    ks._setLabel(this._fouls, i.penalty, s.penalty);
    ks._setLabel(this._accuracies, (i.accuracy * 100).toFixed(1) + "%", (s.accuracy * 100).toFixed(1) + "%");
    if (n > r) {
      this.head("YOU WIN!");
      this._head.className = "box-head success-copy";
      this._names[0].classList.add("success-copy");
      this._names[1].classList.remove("success-copy");
    } else if (n < r) {
      this.head("YOU LOSE");
      this._head.className = "box-head error-copy";
      this._names[0].classList.remove("success-copy");
      this._names[1].classList.add("success-copy");
    } else {
      this.head("DARW");
      this._head.className = "box-head bright-copy";
      this._names[0].classList.remove("success-copy");
      this._names[1].classList.remove("success-copy");
    }
    return this;
  }
  static _setLabel(t, e, i, s = false) {
    t[0].innerHTML = e;
    t[1].innerHTML = i;
    if (s) {
      t[0].classList.remove("success-copy");
      t[1].classList.remove("success-copy");
      if (e > i) {
        t[0].classList.add("success-copy");
      } else if (e < i) {
        t[1].classList.add("success-copy");
      }
    }
  }
  _bindEvents() {
    super._bindEvents();
    this._retryBn.addEventListener("click", this._onRetryClick, false);
  }
  _unbindEvents() {
    this._retryBn.removeEventListener("click", this._onRetryClick, false);
    super._unbindEvents();
  }
}
const Ps = window.gtag || null;
const Ds = new Re("local", new A.WorldClient(), Be);
const Ls = new Is();
class Os extends At {
  constructor(t) {
    super(t);
    this._model = new Ee();
    this._simulator = Ds;
    this._enterAnimation = null;
    this._fpc = new ws();
    this._playerCtls = [];
    this._movieClip = Ls;
    this.selfUIGroup = 1;
    this._subControl = Object.create(null);
    this._subControl.gaming = new ts("gaming", this.selfUIGroup, this.selfUIGroup << 1, this._movieClip);
    this._subControl.inHand = new je("inHand", this.selfUIGroup, this.selfUIGroup << 2);
    this._subControl.replay = new bs("replay", this.selfUIGroup, this.selfUIGroup << 3, this._movieClip);
    this._activeSubControl = null;
    this._holdingSubControlName = undefined;
    this._subControlEvtBus = new r();
    this._localUIInstances = [];
    this._gameTime = 0;
    this._paused = false;
    this._onSubControlSwitch = t => this._activateSubControl(t);
    this._onSubControlPopBox = t => this._uiLayer.popBox(t);
    this._onSubControlMessage = (t, ...e) => {
      if (e.length === 0) {
        this._uiLayer.closeMessage(t);
      } else {
        this._uiLayer.message(e[0], e[1], e[2], e[3], t);
      }
    };
    this._onSubControlChangeControlGroup = t => {
      this._uiLayer.getRegisteredUI("gControl").setGroup(t);
    };
    this._onSubControlShottingStart = () => {
      this._uiLayer.getRegisteredUI("gControl").setGroup(qe.PAUSE);
    };
    this._onInGameControlClick = t => {
      switch (t) {
        case "pause":
          this._paused = true;
          this._uiLayer.popBox("pauseBox").on(de.ITEM_CLICK, this._onPauseItemClick).on(de.CLOSE, this._onPauseBoxClosed);
          return;
        case "replay":
          this._activateSubControl("replay");
          return;
      }
    };
    this._onPauseBoxClosed = () => {
      this._paused = false;
    };
    this._onPauseItemClick = t => {
      switch (t) {
        case "resume":
          this._uiLayer.closeBox("pauseBox");
          return;
        case "restart":
          this._uiLayer.confirm("Are you sure to restart the game?", this._onRestartConfirm);
          return;
        case "quit":
          this._uiLayer.confirm("Are you sure to quit the game?", this._onQuitConfirm);
          return;
        case "controls_guide":
          this._uiLayer.popBox("controlsGuideBox");
          return;
        default:
          return;
      }
    };
    this._onRestartConfirm = () => {
      if (this._paused) {
        Ps("event", "give_up", {
          event_category: "ai",
          event_label: "restart",
          value: 0
        });
      }
      this._uiLayer.closeBox("pauseBox");
      this._uiLayer.closeBox("singleResultBox");
      this._uiLayer.closeBox("duoResultBox");
      this._model.reqReset(this._simulator);
    };
    this._onQuitConfirm = () => {
      if (this._paused) {
        Ps("event", "give_up", {
          event_category: "ai",
          event_label: "quit",
          value: 0
        });
      }
      this._uiLayer.closeBox("pauseBox");
      this.emit(y.CHANGE_CONTROLLER, "home");
    };
    this._onSimFirstKiss = t => {
      let e = this._fpc;
      if (e.isFollowing) {
        e.follow(this._simulator.getBallAtIndex(t));
      }
    };
    this._onSimPrepot = t => {
      let e = this._fpc;
      if (e.followingTarget === this._simulator.getBallAtIndex(t)) {
        e.unfollow();
      }
    };
  }
  _registerUI() {
    let t = this._uiLayer;
    if (!t.hasRegisteredUI("gControl")) {
      t.registerUI(new We("gControl"));
    }
    if (!t.hasRegisteredUI("scoreBar")) {
      t.registerUI(new As("scoreBar"));
    }
    if (!t.hasRegisteredBox("pauseBox")) {
      t.registerBox(new es("pauseBox"));
    }
    if (!t.hasRegisteredBox("controlsGuideBox")) {
      t.registerBox(new ji("controlsGuideBox"));
    }
    if (!t.hasRegisteredBox("singleResultBox")) {
      t.registerBox(new ss("singleResultBox"));
    }
    if (!t.hasRegisteredBox("duoResultBox")) {
      t.registerBox(new ks("duoResultBox"));
    }
  }
  _bindUI() {
    let t = this._localUIInstances;
    let e = this._uiLayer;
    t.push(e.getRegisteredUI("scoreBar"));
    t.push(e.getRegisteredUI("gControl"));
    for (let e = 0, i = t.length; e !== i; ++e) {
      if (t[e].id === "gControl") {
        t[e].group = 255;
      } else {
        t[e].group = this.selfUIGroup;
      }
    }
    let i = this._subControl;
    for (let s in i) {
      i[s].bindUI(e, t);
    }
  }
  _unbindUI() {
    this._localUIInstances.length = 0;
  }
  _onModelLaunched(t) {
    super._onModelLaunched(t);
    let e = this._uiLayer.getRegisteredUI("scoreBar");
    let i = this._uiLayer.getRegisteredUI("gControl");
    e.resetPlayers(this._model.players);
    i.setLocationLower(e.playerCount > 1);
    this._simulator.on(Pe.SYNCHRONIZED, () => {
      this._onItemsReady();
    }).sync(t);
  }
  _onItemsReady() {
    if (this._gView.state !== Ct.READY || this._simulator.state !== Le.SYNCHRONIZED) {
      return;
    }
    this._enterAnimation ||= new j(t => {
      var e = this._gView.camera;
      e.position.x = t.x;
      e.position.y = t.y;
      e.position.z = t.z;
      e.lockedTarget.x = t.lookAtX;
      e.lockedTarget.y = t.lookAtY;
      e.lockedTarget.z = t.lookAtZ;
      this._gView.requireRender();
    });
    let t;
    let e = this._model.players;
    let i = this._playerCtls;
    for (let s = 0, n = e.length; s !== n; ++s) {
      let n = e[s];
      switch (n.type) {
        case xe.PLAYER_TYPE_USER:
          this._fpc.reset(this._gView, this._simulator, this._model, s, n.getInfoData("stickName"));
          i.push(this._fpc);
          break;
        case xe.PLAYER_TYPE_AI:
          (t = new Es(this._model.getLocalAIInstance())).reset(this._gView, this._simulator, this._model, s, n.getInfoData("stickName"));
          i.push(t);
          break;
        default:
          throw new Error("Unhandled GPlayerType: " + n.type);
      }
    }
    if (i.indexOf(this._fpc) === -1) {
      this._fpc.reset(this._gView, this._simulator, this._model, -1, undefined);
      i.push(this._fpc);
    }
    let s = this._movieClip;
    s.getTrack("cam").setSource(this._gView.camera).setActor(this._gView.camera);
    s.syncBallTracks(this._simulator, this._gView.ballMeshes);
    this._gView.removeAllListeners(St.READY);
    this._simulator.removeAllListeners(Pe.SYNCHRONIZED);
    this._model.on("response", t => {
      this._onModelResponse(t);
      if (this._state === v.PENDING) {
        this.emit(m.READY);
      }
    }).on("gstate_change", t => {
      this._onModelGStateChanged(t);
    }).reqReset(this._simulator);
  }
  enter() {
    const t = this._gView.camera;
    const e = this._model.getControllerSetting();
    const i = this._fpc;
    const s = this._playerCtls;
    let n;
    let r = {
      x: t.position.x,
      y: t.position.y,
      z: t.position.z,
      lookAtX: t.lockedTarget.x,
      lookAtY: t.lockedTarget.y,
      lookAtZ: t.lockedTarget.z
    };
    let a = this._model.getContext("playerIndex");
    for (let i = 0, n = s.length; i !== n; ++i) {
      if (s[i].gPlayerIndex === a) {
        s[i].syncEnter(e, Math.PI);
      } else {
        s[i].syncEnter(e, t.position);
      }
    }
    for (let t in this._subControl) {
      this._subControl[t].bind(this._gView, this._model, this._simulator, i, this._playerCtls, this._subControlEvtBus);
    }
    (n = Object.create(null)).x = i.bodyPosition.x;
    n.y = i.bodyPosition.y;
    n.z = i.bodyPosition.z;
    n.lookAtX = i.lockedTarget.x;
    n.lookAtY = i.lockedTarget.y;
    n.lookAtZ = i.lockedTarget.z;
    let o = r.x - n.x;
    let l = r.y - n.y;
    let h = r.z - n.z;
    let c = Math.sqrt(o * o + l * l + h * h);
    let d = Math.min(2, c / 3 + 0.8);
    this._enterAnimation.reset(r, n, q.Power1.easeInOut, d, 0.1).play();
    if (this._simulator.evolution !== this._gView.ballSyncEvolution) {
      this._gView.syncBalls(this._simulator.getBalls(), this._simulator.evolution);
    }
    super.enter();
  }
  updateEntering(t) {
    let e = this._enterAnimation;
    if (e.needsUpdate) {
      e.update(t.dt);
    } else if (e.isComplete()) {
      this.emit(m.ENTERED);
    }
  }
  action() {
    super.action();
    if (this._holdingSubControlName) {
      this._activateSubControl(this._holdingSubControlName);
    }
  }
  updateActing(t) {
    const e = this._localUIInstances;
    for (let i = 0, s = e.length; i !== s; ++i) {
      if (e[i].needsUpdate) {
        e[i].update(t.dt);
      }
    }
    if (!this._paused) {
      this._gameTime += t.dt;
      if (this._activeSubControl.update(t)) {
        this._gView.requireRender();
      }
    }
  }
  _bindEvents() {
    super._bindEvents();
    this._subControlEvtBus.on(Ge.SWITCH, this._onSubControlSwitch);
    this._subControlEvtBus.on(Ge.POP_BOX, this._onSubControlPopBox);
    this._subControlEvtBus.on(Ge.MESSAGE, this._onSubControlMessage);
    this._subControlEvtBus.on(Ge.CHANGE_CONTROL_GROUP, this._onSubControlChangeControlGroup);
    this._subControlEvtBus.on(Ge.SHOTTING_START, this._onSubControlShottingStart);
    let t = this._simulator;
    t.on(Me.FIRST_KISS, this._onSimFirstKiss);
    t.on(Me.PREPOT, this._onSimPrepot);
    this._uiLayer.getRegisteredUI("gControl").on(de.ITEM_CLICK, this._onInGameControlClick);
  }
  _unbindEvents() {
    this._subControlEvtBus.removeAllListeners();
    let t = this._simulator;
    t.removeAllListeners(Me.FIRST_KISS);
    t.removeAllListeners(Me.PREPOT);
    super._unbindEvents();
    this._uiLayer.getRegisteredUI("gControl").removeAllListeners(de.ITEM_CLICK);
  }
  _onModelGStateChanged(t) {
    for (let e in this._subControl) {
      this._subControl[e].setGState(t);
    }
  }
  _onModelResponse(t) {
    let e = this._model;
    let i = this._simulator;
    let s = this._gView;
    let n = this._fpc;
    n.unfollow();
    let r = this._uiLayer;
    let a = e.getContext("playerIndex");
    let o = e.getContext("ballOn");
    let l = e.getContext("inHand");
    r.getRegisteredUI("scoreBar").syncResults(e.players, a, o);
    let h = this._subControl;
    for (let t in h) {
      h[t].onModelResponse(e);
    }
    if (i.evolution !== s.ballSyncEvolution) {
      s.syncBalls(i.getBalls(), i.evolution);
    }
    if (o === 0) {
      this._showResult();
    } else {
      if (t) {
        if (t.foulCode) {
          let e = Ve.getFoulDescription(t.foulCode);
          this._uiLayer.message("FOUL", t.score + ": " + e, oe.ERROR);
        } else if (typeof t == "string") {
          switch (t) {
            case "restart":
              this._gameTime = 0;
              n.gotoState0();
              break;
            default:
              console.error(t);
              throw new Error("unhandled ResponseMessage: ");
          }
        }
      }
      if (a === n.gPlayerIndex && l === 2) {
        this._activateSubControl("inHand");
      } else {
        this._activateSubControl("gaming");
      }
    }
  }
  _activateSubControl(t) {
    let e = false;
    if ((!this._activeSubControl || this._activeSubControl.name !== t) && (e = true, this._activeSubControl && this._activeSubControl.deactivate(), this._state !== v.ACTING)) {
      this._holdingSubControlName = t;
      this._activeSubControl = null;
      return;
    }
    this._holdingSubControlName = undefined;
    this._activeSubControl = this._subControl[t];
    if (e) {
      let t = this._localUIInstances;
      let e = this._activeSubControl.displayUIGroup;
      for (let i = 0, s = t.length; i !== s; ++i) {
        if (t[i].group & e) {
          t[i].activate();
        } else {
          t[i].deactivate();
        }
      }
    }
    this._activeSubControl.activate();
  }
  _showResult() {
    let t = Object.create(null);
    t.time = this._gameTime;
    t.players = this._model.players;
    if (t.players.length > 1) {
      this._uiLayer.popBox("duoResultBox", t).on(de.USER_CLOSE, this._onQuitConfirm).on("retry", this._onRestartConfirm);
      let e = t.players[1];
      if (e.type === xe.PLAYER_TYPE_AI) {
        let i = t.players[0];
        let s = i.pts - e.penalty;
        let n = e.pts - i.penalty > s ? 1 : 0;
        Ps("event", "result", {
          event_category: "ai",
          event_label: e.id,
          value: n
        });
        Ps("event", "timing_complete", {
          name: "frame_time",
          value: Math.round(this._gameTime * 1000),
          event_label: e.id
        });
      }
    } else {
      this._uiLayer.popBox("singleResultBox", t).on(de.USER_CLOSE, this._onQuitConfirm).on("retry", this._onRestartConfirm);
      Ps("event", "result", {
        event_category: "ai",
        event_label: "practice",
        value: 0
      });
      Ps("event", "timing_complete", {
        name: "frame_time",
        value: Math.round(this._gameTime * 1000),
        event_label: "practice"
      });
    }
  }
  exit() {
    this._gView.cancelStickPendingCheck();
    const t = this._localUIInstances;
    for (let e = 0, i = t.length; e !== i; ++e) {
      t[e].deactivate(true);
    }
    for (let t in this._subControl) {
      this._subControl[t].unbind();
    }
    this._activeSubControl = null;
    for (let t = 0, e = this._playerCtls.length; t !== e; ++t) {
      this._playerCtls[t].deactivate();
    }
    this._model.release();
    this._movieClip.releaseAllTargets().erase();
    super.exit();
  }
  updateExiting(t) {
    const e = this._localUIInstances;
    let i = true;
    for (let s = 0, n = e.length; s !== n; ++s) {
      if (e[s].isActive) {
        e[s].deactivate();
      }
      if (e[s].needsUpdate) {
        i = false;
        e[s].update(t.dt);
      }
    }
    if (i) {
      this.emit(m.EXITED);
    }
  }
  free() {
    for (let t = 0, e = this._playerCtls.length; t !== e; ++t) {
      this._playerCtls[t].release();
    }
    this._playerCtls.length = 0;
    super.free();
  }
}
class Ms extends ue {
  constructor(t, e) {
    super(t, e);
    this._addBoxClass("message-box");
    this._msgType = 0;
  }
  _createElement() {
    let t = super._createElement();
    this._body = new he(t);
    this._closeBn = this._createCloseIcon(t);
    return t;
  }
  _createBoxHead(t) {
    let e = document.createElement("h3");
    e.className = "box-head";
    if (t) {
      t.appendChild(e);
    }
    return e;
  }
  data(t, e = 0) {
    this._body.message(t);
    if (e !== this._msgType) {
      let t = this._msgType;
      if (t !== 0) {
        this._head.classList.remove(he.getMessageTypeClass(t));
      }
      this._msgType = e;
      if (e !== 0) {
        this._head.classList.add(he.getMessageTypeClass(e));
      }
    }
    return this;
  }
}
class Us extends _e {
  constructor(t) {
    super(t, undefined);
    this.closeLabel("NO").head("")._addBoxClass("confirm-box");
    this._onConfirmClick = () => {
      this.emit(de.CONFIRM);
      this.deactivate();
    };
  }
  _createElement() {
    let t = super._createElement();
    this._confirmBn = this._createButton("YES");
    this._body = this._createBody(false);
    return t;
  }
  data(t, e) {
    this._body.message(t, e);
    return this;
  }
  _bindEvents() {
    super._bindEvents();
    this._confirmBn.addEventListener("click", this._onConfirmClick, false);
  }
  _unbindEvents() {
    super._unbindEvents();
    this._confirmBn.removeEventListener("click", this._onConfirmClick, false);
  }
}
const Bs = Object.create(null);
Bs.MESSAGE_BOX = 10;
Bs.GAME_BOX = 20;
const Ns = Object.create(null);
Ns.MESSAGE_AUTO_CLOSE = 1;
Ns.ACTIVE_BOX_DIRTY = 2;
class Vs {
  get isBlocked() {
    return this._isBlocked;
  }
  constructor(t, e) {
    this._container = t;
    this._gameCanvas = e;
    this._registeredUI = Object.create(null);
    this._registeredBox = Object.create(null);
    this._activeBoxStack = [];
    this.needsUpdate = 0;
    this._isBlocked = false;
    this._block = document.createElement("div");
    let i = this._block.style;
    i.position = "absolute";
    i.display = "none";
    i.width = "100%";
    i.height = "100%";
    i.top = "0";
    i.left = "0";
    i.backgroundColor = "rgba(0,0,0,0.4)";
    i.zIndex = Bs.GAME_BOX + "";
    this._container.appendChild(this._block);
    this._msgAutoCloseTimer = -1;
    this._msgId = undefined;
    this._bMsgBox = new Ms("msg");
    this._setZIndex(this._bMsgBox, Bs.MESSAGE_BOX);
    this._container.appendChild(this._bMsgBox.element);
    this._bMsgBox.on(de.USER_CLOSE, () => {
      this.closeMessage();
    });
    this._onBoxUserClose = t => {
      t.deactivate();
    };
    this._onBoxClosed = t => {
      t.removeAllListeners();
      let e = this._activeBoxStack;
      let i = e.indexOf(t);
      if (i !== -1) {
        e.splice(i, 1);
        this.needsUpdate |= Ns.ACTIVE_BOX_DIRTY;
      }
    };
    this.registerBox(new Us("confirm"));
  }
  registerUI(t) {
    let e = t.id;
    if (!this._registeredUI[e]) {
      this._registeredUI[e] = t;
      this._container.appendChild(t.element);
      return t;
    }
  }
  hasRegisteredUI(t) {
    return !!this._registeredUI[t];
  }
  getRegisteredUI(t) {
    return this._registeredUI[t];
  }
  registerBox(t) {
    let e = t.id;
    if (!this._registeredBox[e]) {
      this._registeredBox[e] = t;
      this._container.appendChild(t.element);
    }
  }
  hasRegisteredBox(t) {
    return !!this._registeredBox[t];
  }
  popBox(t, e) {
    let i = this._activeBoxStack;
    let s = this._registeredBox[t];
    if (e !== undefined) {
      s.data(e);
    }
    s.activate().on(de.USER_CLOSE, this._onBoxUserClose).on(de.CLOSE, this._onBoxClosed);
    s.blocked = true;
    i.push(s);
    this._setZIndex(s, Bs.GAME_BOX + i.length);
    this.needsUpdate |= Ns.ACTIVE_BOX_DIRTY;
    return s;
  }
  closeBox(t) {
    this._registeredBox[t].deactivate();
  }
  confirm(t, e) {
    return this.popBox("confirm", t).on(de.CONFIRM, e);
  }
  message(t, e, i = 0, s = false, n, r) {
    this._bMsgBox.head(t).data(e, i).activate().pin(s);
    this._msgId = n;
    if (s) {
      this._msgAutoCloseTimer = -1;
    } else {
      if (r !== undefined) {
        this._msgAutoCloseTimer = r;
      } else {
        let i = t ? t.length : 0;
        let s = e.length;
        this._msgAutoCloseTimer = 1 + (i + s) * 0.08;
        if (this._msgAutoCloseTimer > 15) {
          this._msgAutoCloseTimer = 15;
        }
      }
      this.needsUpdate |= Ns.MESSAGE_AUTO_CLOSE;
    }
  }
  closeMessage(t) {
    if (t === undefined || t === this._msgId) {
      this._bMsgBox.deactivate();
      this._msgAutoCloseTimer = -1;
      this._msgId = undefined;
    }
  }
  update(t) {
    let e = this.needsUpdate;
    this.needsUpdate = 0;
    if (this._msgAutoCloseTimer > 0) {
      if ((this._msgAutoCloseTimer -= t) <= 0) {
        this.closeMessage();
      } else {
        this.needsUpdate |= Ns.MESSAGE_AUTO_CLOSE;
      }
    }
    if (e & Ns.ACTIVE_BOX_DIRTY) {
      let t = this._activeBoxStack;
      let e = t.length;
      let i = false;
      for (let s = 0; s !== e; ++s) {
        t[s].blocked = s !== e - 1;
        if (t[s].lockScreen) {
          i = true;
        }
      }
      if (this._isBlocked !== i) {
        this._isBlocked = i;
        if (i) {
          this._block.style.display = "block";
          this._gameCanvas.blur();
        } else {
          this._block.style.display = "none";
          this._gameCanvas.focus();
        }
      } else if (!i) {
        this._gameCanvas.focus();
      }
    }
  }
  _setZIndex(t, e) {
    t.element.style.zIndex = e;
  }
}
import * as Fs from "./25.js";
var zs = Fs;
const Hs = window.gtag || null;
class Gs {
  get dt() {
    return this._dt;
  }
  get duration() {
    return this._duration;
  }
  get frames() {
    return this._frames;
  }
  constructor() {
    this._now = 0;
    this._dt = 0;
    this._duration = 0;
    this._frames = 0;
    this.timeScale = 1;
  }
  reset(t) {
    this._now = t !== undefined ? t : Date.now() * 0.001;
    this._dt = 0;
    this._duration = 0;
    this._frames = 0;
    return this._dt;
  }
  tick() {
    let t = Date.now() * 0.001;
    this._dt = (t - this._now) * this.timeScale;
    this._duration += this._dt;
    this._now = t;
    this._frames++;
    return this._dt;
  }
  tickFixed(t) {
    this._dt = t * this.timeScale;
    this._duration += this._dt;
    this._now += t;
    this._frames++;
    return this._dt;
  }
}
export default class qs extends b {
  showLoading() {
    if (!this._loadingIsOn) {
      this._loadingView.style.display = "block";
      this._loadingIsOn = true;
    }
  }
  hideLoading() {
    if (this._loadingIsOn) {
      this._loadingView.style.display = "none";
      this._loadingIsOn = false;
    }
  }
  constructor() {
    super();
    this._initialLoadingTime = Date.now();
    this._tipBadBrowser = false;
    s.Engine.ShadersRepository = zs.shaders;
    s.SceneLoader.ShowLoadingScreen = false;
    const t = document.getElementById("game-view");
    t.addEventListener("contextmenu", t => {
      t.preventDefault();
      return false;
    }, false);
    this._engine = new s.Engine(t, true, undefined, true);
    this._engine.enableOfflineSupport = false;
    this._engine.disablePerformanceMonitorInBackground = true;
    if (this._engine.getHardwareScalingLevel() < 0.5) {
      this._engine.setHardwareScalingLevel(0.5);
    }
    this._customizeBJSBuiltinEvents(t, this._engine);
    this._loadingView = document.getElementById("game-loading");
    this._loadingIsOn = false;
    this._gView = new Tt(this._engine, t);
    this._model = new g();
    this._controllers.home = new ve("home");
    this._controllers.game = new Os("game");
    this._uiLayer = new Vs(document.getElementById("game-container"), t);
    this._controllerLaunchOptions.gView = this._gView;
    this._controllerLaunchOptions.uiLayer = this._uiLayer;
    this._gTimer = new Gs();
    this._updateHandler = null;
    this._onModelRestored = (t, e) => {
      if (t) {
        throw t;
      }
      this._engine.runRenderLoop(() => {
        let t = this._gTimer.tick();
        if (this._uiLayer.needsUpdate) {
          this._uiLayer.update(t);
        }
        this._updateHandler();
      });
      this.changeController(e);
    };
    this._onChangeController = t => {
      this.changeController(t);
    };
    this._engine.resize();
    window.addEventListener("resize", () => {
      this._engine.resize();
      this._gView.requireRender();
    });
    this._gView.on(St.LOADED, () => {
      const t = this._model.cameraSettings;
      for (const e in t) {
        this._gView.camera[e] = t[e];
      }
    });
  }
  launch(t) {
    this.showLoading();
    this._model.asyncLaunch(t, this._onModelRestored);
  }
  onCurrentControllerStateChanged() {
    this._gTimer.reset();
    let t = this._currentController;
    if (t) {
      switch (t.state) {
        case v.PENDING:
          this._updateHandler = this._updatePending;
          t.on(y.CHANGE_CONTROLLER, this._onChangeController);
          return;
        case v.ENTERING:
          this.hideLoading();
          this._gView.show();
          this._updateHandler = this._updateEntering;
          if (this._initialLoadingTime > 0) {
            let t = Date.now() - this._initialLoadingTime;
            this._initialLoadingTime = -1;
            Hs("event", "timing_complete", {
              name: "initial_load",
              value: t
            });
            Hs("event", "loaded", {
              event_category: "game_page",
              value: 1
            });
          }
          return;
        case v.ACTING:
          if (this._tipBadBrowser) {
            this._tipBadBrowser = false;
            this._uiLayer.message("PERFORMANCE TIP", "The WebGL version of the current browser is low. For better performance, please consider playing this game in a WebGL 2.0 supported browser like the latest version of <b class=\"bright-copy\">Firefox</b> or <b class=\"bright-copy\">Google Chrome</b>.", oe.WARNING, false, undefined, 40);
          }
          this.hideLoading();
          this._gView.show();
          if (!this._uiLayer.isBlocked) {
            this._gView.canvas.focus();
          }
          this._updateHandler = this._updateActing;
          return;
        case v.EXITING:
          this._updateHandler = this._updateExiting;
          t.removeAllListeners(y.CHANGE_CONTROLLER);
          return;
        default:
          this._updateHandler = this._updateNone;
          return;
      }
    } else {
      this._updateHandler = this._updateNone;
    }
  }
  _updateNone() {}
  _updatePending() {
    if (this._gTimer.frames === 10) {
      this.showLoading();
    }
    this._gView.update();
  }
  _updateEntering() {
    this._currentController.updateEntering(this._gTimer);
    this._gView.update();
  }
  _updateActing() {
    this._currentController.updateActing(this._gTimer);
    this._gView.update();
  }
  _updateExiting() {
    this._currentController.updateExiting(this._gTimer);
    this._gView.update();
  }
  _customizeBJSBuiltinEvents(t, e) {
    t.removeEventListener("focus", e._onCanvasFocus);
    t.removeEventListener("blur", e._onCanvasBlur);
    t.removeEventListener("pointerout", e._onCanvasBlur);
    t.removeEventListener("pointerout", e._onCanvasPointerOut);
    document.removeEventListener("pointerlockchange", e._onPointerLockChange);
    document.removeEventListener("mspointerlockchange", e._onPointerLockChange);
    document.removeEventListener("mozpointerlockchange", e._onPointerLockChange);
    document.removeEventListener("webkitpointerlockchange", e._onPointerLockChange);
    document.removeEventListener("fullscreenchange", e._onFullscreenChange);
    document.removeEventListener("mozfullscreenchange", e._onFullscreenChange);
    document.removeEventListener("webkitfullscreenchange", e._onFullscreenChange);
    document.removeEventListener("msfullscreenchange", e._onFullscreenChange);
    window.removeEventListener("vrdisplaypointerrestricted", e._onVRDisplayPointerRestricted);
    window.removeEventListener("vrdisplaypointerunrestricted", e._onVRDisplayPointerUnrestricted);
    document.addEventListener("mouseup", () => {
      if (!this._uiLayer.isBlocked && document.activeElement === document.body) {
        t.focus();
      }
    }, false);
  }
  _checkEvents(t, e) {
    throw new Error("debug function called: checkEvents");
  }
}
qs.VERSION = "0.1.0.03152018";