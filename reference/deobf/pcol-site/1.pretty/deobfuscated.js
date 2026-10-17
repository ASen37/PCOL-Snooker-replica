(window.webpackJsonp = window.webpackJsonp || []).push([[1], [,,,,,,,,,, function (t, e, i) {
  "use strict";

  i.r(e);
  var s = i(11);
  var n = i(14);
  var r = i.n(n);
  var a = i(19);
  var o = i.n(a);
  class l {
    constructor(t) {
      this.userInfo = o.a.makeUserInfo(t.userId, t.displayName, t.level, t.stickName);
      this.money = t.money || 0;
    }
  }
  var h = i(96);
  var c = i.n(h);
  var d = i(24);
  var u = i.n(d);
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
      return u.a.deepClone(c.a[this._gameDefineId][t]);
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
      this._gameSettings = u.a.deepClone(_);
      if (t.settings) {
        for (let e in t.settings) {
          u.a.politeMerge(this._gameSettings, e, t.settings[e]);
        }
      }
      return this._validate();
    }
    _validate() {
      return true;
    }
  }();
  class f extends r.a {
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
  class S extends r.a {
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
  var C = i(18);
  var I = i.n(C);
  var T = i(13);
  var A = i.n(T);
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
      let t = new A.a.Vec3(0, 1, 0);
      return function (e, i, s, n, r, a) {
        let o = new A.a.Vec3(i, 0, s);
        let l = new A.a.Vec3(n, 0, r);
        let h = new A.a.Vec3(0, 0, 0).subVectors(l, o);
        let c = {
          index: e,
          prev: a,
          next: null,
          plane: new I.a().setWithPointAnd2Dirs(o, h, t),
          a: o,
          b: l,
          ab: h,
          tp: new A.a.Vec3(),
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
      let t = new A.a.Vec3(0, 0, 0);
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
  i(79);
  i(33);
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
      "ball-ao-new": i(78),
      "ball-ref-g8.rad": i(77),
      "carpet-light": i(76),
      "carpet-normal": i(75),
      "carpet-overlay": i(74),
      "carpet-tiled": i(73),
      "com-irrd0": i(72),
      "com-irrd1": i(71),
      "frame-diffuse": i(70),
      "frame-light": i(69),
      "frame-normal-1024": i(68),
      "frame-ref": i(67),
      "frame-roughness": i(66),
      "ground-tiled": i(65),
      "mask-table": i(64),
      model: i(63),
      "pocket-glossy": i(62)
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
    "table-ui": i(61)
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
  class W extends r.a {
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
  i(33);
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
        model: i(60),
        glossy: i(59),
        color: i(58)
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
  class ut extends r.a {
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
  const bt = A.a.Vec3;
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
  class Tt extends r.a {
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
  var Et = i(32);
  var wt = i.n(Et);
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
  const Ot = A.a.Vec3;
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
          let r = wt.a.nIntersectSphereRay(s, t.radius + g.radius, c, d);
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
        if (o.active && r.indexOf(o) === -1 && wt.a.nIntersectSphereADirLen(o.position, o.radius + s, t, e, i) !== 0) {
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
        userInfo: o.a.makeUserInfo("ai1", "AI-1", 2.5, "stickAlpha"),
        range: 1.9,
        abf: 1.2,
        bcf: 1.6,
        chaoticSeed: 3,
        mpm: 0.8,
        bpm: 1.2
      }, {
        instance: t,
        userInfo: o.a.makeUserInfo("ai2", "AI-2", 4, "stickAlpha"),
        range: 2.5,
        abf: 1,
        bcf: 1,
        chaoticSeed: 3,
        mpm: 0.7,
        bpm: 1
      }, {
        instance: t,
        userInfo: o.a.makeUserInfo("ai3", "AI-3", 5, "stickAlpha"),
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
  class se extends r.a {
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
  const pe = i(57);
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
  let ge = i(56);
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
  var be = i(31);
  var xe = i.n(be);
  var Se = i(55);
  var Ce = i.n(Se);
  var Ie = i(15);
  var Te = i.n(Ie);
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
      this._gContext = o.a.makeGContext();
      this._refResult = o.a.makeRefResult();
      this._gState = Te.a.NO_GAME;
      this._locRef = null;
    }
    release() {
      this.removeAllListeners()._changeState(Te.a.NO_GAME);
      this._locRef = null;
      for (let t = 0, e = this._players.length; t !== e; ++t) {
        this._players[t].dispose();
      }
      this._players.length = 0;
    }
    asyncLaunch(t) {
      if (this._gState !== Te.a.NO_GAME) {
        this.release();
      }
      this._changeState(Te.a.PENDING);
      let e = Object.create(null);
      e.sceneId = p.getGameDefineData("sceneId");
      e.ballSet = p.getGameDefineData("ballSet");
      e.ballRadius = p.getGameDefineData("ballRadius");
      e.ballMass = p.getGameDefineData("ballMass");
      e.stickName = [];
      let i = p.getGameDefineData("refId");
      let s = this._players;
      s.push(new xe.a(p.getLocalUserInfo(), xe.a.PLAYER_TYPE_USER));
      let n = te.getSelectedAIInfo();
      if (n) {
        s.push(new xe.a(n, xe.a.PLAYER_TYPE_AI));
      }
      for (let t = 0, i = s.length; t !== i; ++t) {
        let i = s[t].getInfoData("stickName");
        if (e.stickName.indexOf(i) === -1) {
          e.stickName.push(i);
        }
      }
      this._locRef = Ce.a.getInstance(i);
      t(e);
    }
    getLocalAIInstance() {
      return te.getSelectedAIInstance();
    }
    reqReset(t) {
      if (this._gState & (Te.a.ERROR | Te.a.NO_GAME)) {
        return undefined;
      }
      let e = this._gState === Te.a.PENDING;
      this._changeState(Te.a.JUDGING);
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
      if (this._gState & (Te.a.SIMULATING | Te.a.READY)) {
        this._changeState(Te.a.JUDGING);
        this._gContext.playerIndex = e !== undefined ? e : 0;
        this._gContext.nRounds = 0;
        this._gContext.inHand = 1;
        this._gContext.ballOn = i !== undefined ? i : this._locRef.sysReservedBallOn;
        return this._response(t.reset(false, true));
      }
    }
    reqRespotCueball(t, e) {
      if (this._gState === Te.a.READY) {
        this._changeState(Te.a.JUDGING);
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
      if (this._gState === Te.a.SIMULATING) {
        this._changeState(Te.a.JUDGING);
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
      return this._gState === Te.a.READY && t === this._gContext.playerIndex && (this._players[t].shootingCount++, this._changeState(Te.a.SIMULATING), true);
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
      this._changeState(Te.a.READY);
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
  var we = i(50);
  var Re = i.n(we);
  var ke = i(27);
  var Pe = i.n(ke);
  var De = i(28);
  var Le = i.n(De);
  var Oe = i(26);
  var Me = i.n(Oe);
  var Ue = i(48);
  var Be = i.n(Ue);
  var Ne = i(30);
  var Ve = i.n(Ne);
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
  const Ye = new A.a.Vec3();
  class je extends ze {
    constructor(t, e, i) {
      super(t, e, i);
      this._mouseX = NaN;
      this._mouseY = NaN;
      this._spot = new A.a.Vec3();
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
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        "65|37": {
          down: () => {
            this._fpc.orbit(1, undefined);
          },
          up: () => {
            this._fpc.orbit(0, undefined);
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        "80|27": {
          down: () => {
            this._evtBus.emit(Ge.SWITCH, "gaming");
          },
          ss: Te.a.READY
        },
        "87|38": {
          down: () => {
            const t = this._fpc;
            this._evtBus.emit(Ge.SWITCH, "gaming");
            if (t.active) {
              t.gotoState1();
            }
          },
          ss: Te.a.READY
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
          ss: Te.a.READY
        },
        drag: {
          fn: (t, e) => {
            this._fpc.moveLookAt(t * 0.0025, e * 0.0025);
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        move: {
          fn: (t, e) => {
            this._mouseX = t;
            this._mouseY = e;
            this._needsUpdate = true;
          },
          ss: Te.a.READY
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
  class Xe extends r.a {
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
  class li extends r.a {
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
  const ci = A.a.Vec3.EPSILON;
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
  const ui = new A.a.Vec3();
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
  const fi = new I.a();
  const gi = A.a.Vec3.UNIT_Y;
  const mi = new A.a.Vec3(0, 0, 0);
  const yi = new A.a.Vec3(0, 0, 0);
  const vi = new A.a.Quaternion(0, 0, 0, 1);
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
      this.center = new A.a.Vec3(0, 0, 0);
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
  var zi = i(0);
  var Hi = i.n(zi);
  const Gi = i(45);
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
      if (Hi.a.mac) {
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
  let Yi = i(44);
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
      if (Hi.a.mac) {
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
  const Ki = A.a.Vec3;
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
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        "65|37": {
          down: () => {
            this._fpc.orbit(1, undefined);
          },
          up: () => {
            this._fpc.orbit(0, undefined);
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        "87|38": {
          down: () => {
            const t = this._fpc;
            if (t.active) {
              t.gotoState1();
            }
          },
          ss: Te.a.READY
        },
        "40|83": {
          down: () => {
            this._fpc.gotoState0();
          },
          ss: Te.a.READY | Te.a.SIMULATING
        },
        88: {
          down: () => {
            this._fpc.squatDown();
          },
          up: () => {
            this._fpc.standUp();
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        82: {
          down: () => {
            this._fpc.resetLookAt();
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        67: {
          down: () => {
            const t = this._fpc;
            t.clearStickTip(t.state === Ni.STATE_AIM);
          },
          ss: Te.a.READY
        },
        80: {
          down: () => {
            if (this._fpc.active && this._model.getContext("inHand") > 0) {
              this._evtBus.emit(Ge.SWITCH, "inHand");
            }
          },
          ss: Te.a.READY
        },
        32: {
          down: () => {
            this._launchShot(this._fpc);
          },
          ss: Te.a.READY
        },
        191: {
          down: () => {
            this._evtBus.emit(Ge.POP_BOX, "controlsGuideBox");
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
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
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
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
          ss: Te.a.READY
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
      if (t !== Te.a.READY) {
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
      if (!!this._isActive && this._evtManager.state === Te.a.READY && (t.stateRatio === 0 || t.stateRatio === 1)) {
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
  let is = i(43);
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
      this._timeValue.innerHTML = u.a.toTimeString(t.time);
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
  const ns = i(42);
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
  const fs = A.a.Vec3;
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
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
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
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        67: {
          down: () => {
            this._setCamCtlIndex(this._activeCamCtlIndex + 1);
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
        },
        27: {
          down: () => {
            this._evtBus.emit(Ge.SWITCH, "gaming");
          },
          ss: Te.a.READY | Te.a.SIMULATING | Te.a.JUDGING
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
  const Ts = i(41);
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
      if (this._model.gState === Te.a.READY && this._ai.checkRestart(this._simulator, this._model)) {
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
  let Rs = i(40);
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
      this._timeValue.innerHTML = u.a.toTimeString(t.time);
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
  const Ds = new Re.a("local", new A.a.WorldClient(), Be.a);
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
      this._subControlEvtBus = new r.a();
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
      this._simulator.on(Pe.a.SYNCHRONIZED, () => {
        this._onItemsReady();
      }).sync(t);
    }
    _onItemsReady() {
      if (this._gView.state !== Ct.READY || this._simulator.state !== Le.a.SYNCHRONIZED) {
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
          case xe.a.PLAYER_TYPE_USER:
            this._fpc.reset(this._gView, this._simulator, this._model, s, n.getInfoData("stickName"));
            i.push(this._fpc);
            break;
          case xe.a.PLAYER_TYPE_AI:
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
      this._simulator.removeAllListeners(Pe.a.SYNCHRONIZED);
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
      t.on(Me.a.FIRST_KISS, this._onSimFirstKiss);
      t.on(Me.a.PREPOT, this._onSimPrepot);
      this._uiLayer.getRegisteredUI("gControl").on(de.ITEM_CLICK, this._onInGameControlClick);
    }
    _unbindEvents() {
      this._subControlEvtBus.removeAllListeners();
      let t = this._simulator;
      t.removeAllListeners(Me.a.FIRST_KISS);
      t.removeAllListeners(Me.a.PREPOT);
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
            let e = Ve.a.getFoulDescription(t.foulCode);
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
        if (e.type === xe.a.PLAYER_TYPE_AI) {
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
  var Fs = i(25);
  var zs = i.n(Fs);
  i.d(e, "default", function () {
    return qs;
  });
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
  class qs extends b {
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
      s.Engine.ShadersRepository = zs.a.shaders;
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
},, function (t, e) {
  function i(t, e, i) {
    this.x = t || 0;
    this.y = e || 0;
    this.z = i || 0;
  }
  i.ZERO = new i(0, 0, 0);
  i.UNIT_X = new i(1, 0, 0);
  i.UNIT_Y = new i(0, 1, 0);
  i.UNIT_Z = new i(0, 0, 1);
  i.EPSILON = 0.000001;
  i.prototype.toArray = function (t, e) {
    t[e] = this.x;
    t[e + 1] = this.y;
    t[e + 2] = this.z;
  };
  i.prototype.fromArray = function (t, e) {
    e = e || 0;
    this.x = t[e];
    this.y = t[e + 1];
    this.z = t[e + 2];
    return 3;
  };
  i.prototype.set = function (t, e, i) {
    this.x = t;
    this.y = e;
    this.z = i;
    return this;
  };
  i.prototype.setZero = function () {
    this.x = this.y = this.z = 0;
    return this;
  };
  i.prototype.copy = function (t) {
    this.x = t.x;
    this.y = t.y;
    this.z = t.z;
    return this;
  };
  i.prototype.copyNeg = function (t) {
    this.x = -t.x;
    this.y = -t.y;
    this.z = -t.z;
    return this;
  };
  i.prototype.clone = function () {
    return new i(this.x, this.y, this.z);
  };
  i.prototype.lengthSq = function () {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  };
  i.prototype.length = function () {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  };
  i.prototype.normalize = function () {
    const t = this.length();
    if (t > 0) {
      const e = 1 / t;
      this.x *= e;
      this.y *= e;
      this.z *= e;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
    }
    return this;
  };
  i.prototype.normalizeVector = function (t) {
    const e = t.length();
    if (e > 0) {
      const i = 1 / e;
      this.x = t.x * i;
      this.y = t.y * i;
      this.z = t.z * i;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
    }
    return this;
  };
  i.prototype.add = function (t) {
    this.x += t.x;
    this.y += t.y;
    this.z += t.z;
    return this;
  };
  i.prototype.addScaled = function (t, e) {
    this.x += t.x * e;
    this.y += t.y * e;
    this.z += t.z * e;
    return this;
  };
  i.prototype.interpolate = function (t, e, i) {
    this.x = t.x + e.x * i;
    this.y = t.y + e.y * i;
    this.z = t.z + e.z * i;
    return this;
  };
  i.prototype.addVectors = function (t, e) {
    this.x = t.x + e.x;
    this.y = t.y + e.y;
    this.z = t.z + e.z;
    return this;
  };
  i.prototype.sub = function (t) {
    this.x -= t.x;
    this.y -= t.y;
    this.z -= t.z;
    return this;
  };
  i.prototype.subVectors = function (t, e) {
    this.x = t.x - e.x;
    this.y = t.y - e.y;
    this.z = t.z - e.z;
    return this;
  };
  i.prototype.cross = function (t) {
    let e = this.x;
    let i = this.y;
    let s = this.z;
    this.x = i * t.z - s * t.y;
    this.y = s * t.x - e * t.z;
    this.z = e * t.y - i * t.x;
    return this;
  };
  i.prototype.crossVectors = function (t, e) {
    let i = t.x;
    let s = t.y;
    let n = t.z;
    let r = e.x;
    let a = e.y;
    let o = e.z;
    this.x = s * o - n * a;
    this.y = n * r - i * o;
    this.z = i * a - s * r;
    return this;
  };
  i.prototype.setCrossThenAdd = function (t, e, i) {
    let s = t.x;
    let n = t.y;
    let r = t.z;
    let a = e.x;
    let o = e.y;
    let l = e.z;
    this.x = n * l - r * o + i.x;
    this.y = r * a - s * l + i.y;
    this.z = s * o - n * a + i.z;
    return this;
  };
  i.prototype.distanceToSq = function (t) {
    let e = this.x - t.x;
    let i = this.y - t.y;
    let s = this.z - t.z;
    return e * e + i * i + s * s;
  };
  i.prototype.distanceTo = function (t) {
    let e = this.x - t.x;
    let i = this.y - t.y;
    let s = this.z - t.z;
    return Math.sqrt(e * e + i * i + s * s);
  };
  i.prototype.scale = function (t) {
    this.x *= t;
    this.y *= t;
    this.z *= t;
    return this;
  };
  i.prototype.scaleVector = function (t, e) {
    this.x = t * e.x;
    this.y = t * e.y;
    this.z = t * e.z;
    return this;
  };
  i.prototype.multiply = function (t) {
    this.x *= t.x;
    this.y *= t.y;
    this.z *= t.z;
    return this;
  };
  i.prototype.negate = function () {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  };
  i.prototype.dot = function (t) {
    return this.x * t.x + this.y * t.y + this.z * t.z;
  };
  i.prototype.isZero = function () {
    return this.x === 0 && this.y === 0 && this.z === 0;
  };
  i.prototype.almostZero = function (t = i.EPSILON) {
    return !(Math.abs(this.x) > t) && !(Math.abs(this.y) > t) && !(Math.abs(this.z) > t);
  };
  i.prototype.almostEquals = function (t) {
    const e = i.EPSILON;
    const s = Math.abs;
    return !(s(this.x - t.x) > e) && !(s(this.y - t.y) > e) && !(s(this.z - t.z) > e);
  };
  i.prototype.toString = function () {
    return "{" + this.x + ", " + this.y + ", " + this.z + "}";
  };
  i.prototype.lerp = function (t, e) {
    this.x += (t.x - this.x) * e;
    this.y += (t.y - this.y) * e;
    this.z += (t.z - this.z) * e;
    return this;
  };
  i.prototype.applyQuaternion = function (t) {
    let e = this.x;
    let i = this.y;
    let s = this.z;
    let n = t.x;
    let r = t.y;
    let a = t.z;
    let o = t.w;
    let l = o * e + r * s - a * i;
    let h = o * i + a * e - n * s;
    let c = o * s + n * i - r * e;
    let d = -n * e - r * i - a * s;
    this.x = l * o + d * -n + h * -a - c * -r;
    this.y = h * o + d * -r + c * -n - l * -a;
    this.z = c * o + d * -a + l * -r - h * -n;
    return this;
  };
  i.prototype.vectorApplyQuaternion = function (t, e) {
    let i = e.x;
    let s = e.y;
    let n = e.z;
    let r = t.x;
    let a = t.y;
    let o = t.z;
    let l = t.w;
    let h = l * i + a * n - o * s;
    let c = l * s + o * i - r * n;
    let d = l * n + r * s - a * i;
    let u = -r * i - a * s - o * n;
    this.x = h * l + u * -r + c * -o - d * -a;
    this.y = c * l + u * -a + d * -r - h * -o;
    this.z = d * l + u * -o + h * -a - c * -r;
    return this;
  };
  t.exports = i;
}, function (t, e, i) {
  t.exports = {
    Vec3: i(12),
    Quaternion: i(23),
    WorldClient: i(95),
    World: i(39),
    MeshBody: i(84),
    Sphere: i(36),
    exts: {
      uv4pg: i(80)
    }
  };
}, function (t, e, i) {
  "use strict";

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
  t.exports = class {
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
}, function (t, e) {
  const i = Object.create(null);
  i.ERROR = 0;
  i.NO_GAME = 1;
  i.PENDING = 2;
  i.READY = 4;
  i.SIMULATING = 8;
  i.JUDGING = 16;
  t.exports = i;
}, function (t, e, i) {
  const s = i(12);
  t.exports = {
    gravity: new s(0, -19, 0),
    tPrecision: 0.0003,
    islandUpdMinDisSq: 0.1,
    airAngularDamping: 0.99,
    frictionS: 0.01,
    frictionP: 0.15,
    restitution: {
      ball: 0.985,
      ground: 0.3,
      sidehard: 0.92,
      sidesoft: 0.45,
      tunnel: 0,
      pocket: 0.002,
      default: 0.5
    },
    __gravityDir: null,
    getGravityDir: function () {
      this.__gravityDir ||= new s().normalizeVector(this.gravity);
      return this.__gravityDir;
    },
    setBallFrictionAndRestitution: function (t) {
      t.restitution = this.restitution.ball;
      t.friction = this.frictionS;
    },
    setPolyFrictionAndRestitution: function (t) {
      t.friction = this.frictionP;
      var e = this.restitution;
      for (var i in e) {
        if (t[i]) {
          t.restitution = e[i];
          return;
        }
      }
      t.restitution = e.default;
    }
  };
}, function (t, e) {
  function i() {
    this.data = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }
  i.prototype.toArray = function (t, e) {
    let i = this.data;
    for (let s = 0, n = i.length; s !== n; ++s) {
      t[e + s] = i[s];
    }
  };
  i.prototype.toString = function () {
    let t = this.data;
    return "Mat: [\n\t" + t[0] + "," + t[1] + "," + t[2] + "\n\t" + t[3] + "," + t[4] + "," + t[5] + "\n\t" + t[6] + "," + t[7] + "," + t[8] + "]";
  };
  i.prototype.transform = function (t, e) {
    let i = this.data;
    let s = t.x * i[0] + t.y * i[1] + t.z * i[2];
    let n = t.x * i[3] + t.y * i[4] + t.z * i[5];
    let r = t.x * i[6] + t.y * i[7] + t.z * i[8];
    e.set(s, n, r);
  };
  i.prototype.transformTranspose = function (t, e) {
    let i = this.data;
    let s = t.x * i[0] + t.y * i[3] + t.z * i[6];
    let n = t.x * i[1] + t.y * i[4] + t.z * i[7];
    let r = t.x * i[2] + t.y * i[5] + t.z * i[8];
    e.set(s, n, r);
  };
  i.prototype.set = function (t, e, i, s, n, r, a, o, l) {
    let h = this.data;
    h[0] = t;
    h[1] = s;
    h[2] = a;
    h[3] = e;
    h[4] = n;
    h[5] = o;
    h[6] = i;
    h[7] = r;
    h[8] = l;
    return this;
  };
  i.prototype.identity = function () {
    this.set(1, 0, 0, 0, 1, 0, 0, 0, 1);
    return this;
  };
  i.prototype.clone = function () {
    return new i().fromArray(this.data);
  };
  i.prototype.fromArray = function (t, e = 0) {
    for (let i = 0; i < 9; i++) {
      this.data[i] = t[i + e];
    }
    return 9;
  };
  i.prototype.copy = function (t) {
    let e = t.data;
    this.set(e[0], e[3], e[6], e[1], e[4], e[7], e[2], e[5], e[8]);
    return this;
  };
  i.prototype.multiplyScalar = function (t) {
    let e = this.data;
    e[0] *= t;
    e[3] *= t;
    e[6] *= t;
    e[1] *= t;
    e[4] *= t;
    e[7] *= t;
    e[2] *= t;
    e[5] *= t;
    e[8] *= t;
    return this;
  };
  i.prototype.multiply = function (t) {
    let e = this.data;
    let i = t.data;
    let s = e[0] * i[0] + e[1] * i[3] + e[2] * i[6];
    let n = e[0] * i[1] + e[1] * i[4] + e[2] * i[7];
    let r = e[0] * i[2] + e[1] * i[5] + e[2] * i[8];
    e[0] = s;
    e[1] = n;
    e[2] = r;
    s = e[3] * i[0] + e[4] * i[3] + e[5] * i[6];
    n = e[3] * i[1] + e[4] * i[4] + e[5] * i[7];
    r = e[3] * i[2] + e[4] * i[5] + e[5] * i[8];
    e[3] = s;
    e[4] = n;
    e[5] = r;
    s = e[6] * i[0] + e[7] * i[3] + e[8] * i[6];
    n = e[6] * i[1] + e[7] * i[4] + e[8] * i[7];
    r = e[6] * i[2] + e[7] * i[5] + e[8] * i[8];
    e[6] = s;
    e[7] = n;
    e[8] = r;
    return this;
  };
  i.prototype.add = function (t) {
    let e = this.data;
    let i = t.data;
    e[0] += i[0];
    e[1] += i[1];
    e[2] += i[2];
    e[3] += i[3];
    e[4] += i[4];
    e[5] += i[5];
    e[6] += i[6];
    e[7] += i[7];
    e[8] += i[8];
    return this;
  };
  i.prototype.addToDiagonal = function (t) {
    let e = this.data;
    e[0] += t;
    e[4] += t;
    e[8] += t;
    return this;
  };
  i.prototype.setInverse = function (t) {
    let e = t.data;
    let i = this.data;
    let s = e[0];
    let n = e[1];
    let r = e[2];
    let a = e[3];
    let o = e[4];
    let l = e[5];
    let h = e[6];
    let c = e[7];
    let d = e[8];
    let u = d * o - l * c;
    let _ = l * h - d * a;
    let p = c * a - o * h;
    let f = s * u + n * _ + r * p;
    if (f === 0) {
      console.warn("setInverse(): can't invert matrix, determinant is 0");
      return this.identity();
    }
    let g = 1 / f;
    i[0] = u * g;
    i[1] = (r * c - d * n) * g;
    i[2] = (l * n - r * o) * g;
    i[3] = _ * g;
    i[4] = (d * s - r * h) * g;
    i[5] = (r * a - l * s) * g;
    i[6] = p * g;
    i[7] = (n * h - c * s) * g;
    i[8] = (o * s - n * a) * g;
    return this;
  };
  i.prototype.setTranspose = function (t) {
    let e = this.data;
    let i = t.data;
    e[0] = i[0];
    e[1] = i[3];
    e[2] = i[6];
    e[3] = i[1];
    e[4] = i[4];
    e[5] = i[7];
    e[6] = i[2];
    e[7] = i[5];
    e[8] = i[8];
    return this;
  };
  i.prototype.transpose = function () {
    let t;
    let e = this.data;
    t = e[1];
    e[1] = e[3];
    e[3] = t;
    t = e[2];
    e[2] = e[6];
    e[6] = t;
    t = e[5];
    e[5] = e[7];
    e[7] = t;
    return this;
  };
  i.prototype.setSkewSymmetric = function (t) {
    let e = this.data;
    e[0] = e[4] = e[8] = 0;
    e[1] = -t.z;
    e[2] = t.y;
    e[3] = t.z;
    e[5] = -t.x;
    e[6] = -t.y;
    e[7] = t.x;
    return this;
  };
  i.prototype.setComponents = function (t, e, i) {
    let s = this.data;
    s[0] = t.x;
    s[1] = e.x;
    s[2] = i.x;
    s[3] = t.y;
    s[4] = e.y;
    s[5] = i.y;
    s[6] = t.z;
    s[7] = e.z;
    s[8] = i.z;
  };
  t.exports = i;
}, function (t, e, i) {
  const s = i(13).Vec3;
  const n = s.EPSILON;
  class r {
    get geoCenter() {
      return null;
    }
    constructor() {
      this.normal = new s(0, 0, 0);
      this.d = 0;
    }
    isZeroNormal() {
      const t = n;
      const e = this.normal;
      return !(Math.abs(e.x) > t) && !(Math.abs(e.y) > t) && !(Math.abs(e.z) > t);
    }
    setWithPointNormal(t, e) {
      this.normal.copy(e);
      this.d = -e.x * t.x - e.y * t.y - e.z * t.z;
      return this;
    }
    setWithPointAnd2Dirs(t, e, i) {
      let s = this.normal;
      s.crossVectors(e, i).normalize();
      this.d = -s.x * t.x - s.y * t.y - s.z * t.z;
      return this;
    }
    setWithPoint(t, e, i) {
      let s = e.x - t.x;
      let n = e.y - t.y;
      let r = e.z - t.z;
      let a = i.x - t.x;
      let o = i.y - t.y;
      let l = i.z - t.z;
      let h = n * l - r * o;
      let c = r * a - s * l;
      let d = s * o - n * a;
      let u = Math.sqrt(h * h + c * c + d * d);
      let _ = u !== 0 ? 1 / u : 0;
      let p = this.normal;
      p.x = h * _;
      p.y = c * _;
      p.z = d * _;
      this.d = -(p.x * t.x + p.y * t.y + p.z * t.z);
      return this;
    }
    signedDistance(t) {
      let e = this.normal;
      return e.x * t.x + e.y * t.y + e.z * t.z + this.d;
    }
    intersectionWithRay(t, e, i, s = 9999) {
      const r = t;
      const a = e;
      const o = this.signedDistance(r);
      const l = n;
      let h = o / -this.normal.dot(a);
      return !(h < -l) && !(h > s) && (h < 0 && (h = 0), i.copy(r).addScaled(a, h), true);
    }
    projectionInside() {
      return true;
    }
  }
  r.TmpV = new s();
  t.exports = r;
}, function (t, e) {
  const i = {
    makeUserInfo: function (t, e, i, s) {
      let n = Object.create(null);
      n.userId = t;
      n.displayName = e;
      n.level = i;
      n.stickName = s;
      return n;
    },
    makeGContext: function () {
      let t = Object.create(null);
      t.nRounds = 0;
      t.inHand = 0;
      t.playerIndex = -1;
      t.ballOn = 0;
      return t;
    },
    makeSimulatorResult: function () {
      let t = Object.create(null);
      t.nKissed = 0;
      t.firstKissIndex = 0;
      t.pottedIndices = [];
      t.outOfBoundsIndices = [];
      return t;
    },
    makeRefResult: function () {
      let t = Object.create(null);
      t.score = 0;
      t.foulCode = 0;
      return t;
    }
  };
  t.exports = i;
}, function (t, e, i) {
  const s = i(90);
  const n = i(89);
  t.exports = new class {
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
}, function (t, e, i) {
  "use strict";

  const s = i(20);
  const n = i(12);
  const r = n.EPSILON;
  const a = new n();
  const o = new n();
  const l = new n();
  const h = new n();
  const c = new n();
  class d {
    constructor() {
      this.maxIter = 4;
    }
    solveContact(t) {
      let e = t.transformLocVel2Imp;
      let i = t.spaceTransformL2W;
      let s = a;
      let n = -1 - t.restitution;
      i.transformTranspose(t.getRelativeVelocity(), s);
      let r = s.x >= t.bounceThreshold ? -s.x : n * s.x;
      let c = o.set(r, -s.y, -s.z);
      let d = l;
      let u = h;
      e.transform(c, d);
      let _ = Math.sqrt(d.y * d.y + d.z * d.z);
      let p = d.x * t.friction;
      if (_ > p) {
        let t = p / _;
        d.y *= t;
        d.z *= t;
      }
      p = d.x * t.rollingFriction;
      i.transform(d, u);
      t.bi.applyImpulseAtPoint(u, t.armI, p / t.armLenI);
      if (t.isSS) {
        u.scale(-1);
        t.bj.applyImpulseAtPoint(u, t.armJ, p / t.armLenJ);
      }
    }
    solveList(t, e) {
      s.startTick("solve");
      let i = t.entry;
      if (e) {
        while (i) {
          this.solveIsland(i);
          i = i.next;
        }
      } else {
        while (i) {
          if (i.dirty) {
            this.solveIsland(i);
          }
          i = i.next;
        }
      }
      s.stopTick("solve");
    }
    solveIsland(t) {
      t.dirty = false;
      for (let e = 0, i = this.maxIter; e !== i && !this._solveMostUrgentChildren(t); ++e);
      this._sloveChildrenPene(t);
    }
    _solveMostUrgentChildren(t) {
      const e = r;
      let i;
      let n;
      let a;
      let o;
      if (t.totalItems === 1) {
        if ((i = t.itemEntry).getCloseSpeed() < -e) {
          this.solveContact(i);
          s.count("nSolvedCts", 1);
        }
        return true;
      }
      for (let r = 0, l = t.totalItems; r !== l; ++r) {
        i = t.itemEntry;
        n = 0;
        o = null;
        while (i) {
          if ((a = i.getCloseSpeed()) < n) {
            n = a;
            o = i;
          }
          i = i.next;
        }
        if (!o || !(n < -e)) {
          return true;
        }
        this.solveContact(o);
        s.count("nSolvedCts", 1);
      }
      return false;
    }
    _sloveChildrenPene(t) {
      const e = r;
      let i = t.itemEntry;
      let s = c;
      while (i) {
        if (i.penetration < -e) {
          let t = i.penetration;
          s.scaleVector(-t * 0.5, i.normal);
          i.bi.addPeneOffset(t, s);
          if (i.isSS) {
            i.bj.addPeneOffset(t, s.scale(-1));
          }
        }
        i = i.next;
      }
    }
  }
  d.sharedInstance = new d();
  t.exports = d;
}, function (t, e, i) {
  "use strict";

  const s = i(12);
  const n = i(17);
  const r = s.EPSILON;
  const a = new s();
  const o = new s();
  class l {
    get label() {
      return this.idi + "->" + this.idj;
    }
    get penetration() {
      return this._penetration;
    }
    get normal() {
      if (this.normalDirty) {
        this.normalUpdateHandler();
      }
      return this._normal;
    }
    get bounceThreshold() {
      if (this.bounceThresholdDirty) {
        this.bounceThresholdDirty = false;
        this._bounceThreshold = l.gt.dot(this.normal);
      }
      return this._bounceThreshold;
    }
    get armI() {
      if (this.armDirty) {
        this.updateForceArm();
      }
      return this._armI;
    }
    get armLenI() {
      if (this.armDirty) {
        this.updateForceArm();
      }
      return this._armLenI;
    }
    get spaceTransformL2W() {
      if (this.spaceTransformDirty) {
        this.updateSpaceTransform();
      }
      return this._m_loc2Wor;
    }
    get spaceTransformW2L() {
      if (this.spaceTransformDirty) {
        this.updateSpaceTransform();
      }
      return this._m_wor2Loc;
    }
    get transformImp2LocVel() {
      if (this.impulseTransformDirty) {
        this.updateImpulseTransform();
      }
      return this._m_imp2LocVel;
    }
    get transformLocVel2Imp() {
      if (this.impulseTransformDirty) {
        this.updateImpulseTransform();
      }
      return this._m_locVel2Imp;
    }
    constructor(t, e) {
      this.__weakParent = t;
      this.poolIndex = t ? e : -1;
      this.inUse = false;
      this.next = null;
      this.prev = null;
      this.isSS = false;
      this.markedAsKilled = false;
      this.bi = null;
      this.bj = null;
      this.idi = NaN;
      this.idj = NaN;
      this.cdRoundI = NaN;
      this.restitution = 0;
      this.friction = 0;
      this.toi = 0;
      this.life = 0;
      this._penetration = 0;
      this.restingCheckPosI = new s(0, 0, 0);
      this.normalUpdateHandler = null;
      this.armDirty = false;
      this._armI = new s(0, 0, 0);
      this._armLenI = 0;
      this.bounceThresholdDirty = false;
      this._bounceThreshold = 0;
      this.relVelDirty = false;
      this._closeSpeed = 0;
      this.relativeVelW = new s();
      this.vChangedCountI = -1;
      this.spaceTransformDirty = false;
      this._m_loc2Wor = new n();
      this._m_wor2Loc = new n();
      this.impulseTransformDirty = false;
      this._m_locVel2Imp = new n();
      this._m_imp2LocVel = new n();
      this.m_imp2WorVel = new n();
      this.skewSymmetric = new n();
      this.normalDirty = false;
      this._normal = new s(0, 0, 0);
      this.rollingFriction = 0.013;
    }
    toString() {
      return this.label + ": {toi:" + this.toi + ", life:" + this.life + ", outdated:" + this.isOutdated() + ", isSS:" + this.isSS + "}";
    }
    free() {
      this.bi = null;
      this.bj = null;
      this.inUse = false;
      this.__weakParent.freeIndex(this.poolIndex);
    }
    dispose() {
      this.bi = null;
      this.bj = null;
      this.inUse = false;
      this.__weakParent = null;
    }
    activate() {
      this.inUse = true;
      this.life = 0;
      this.toi = Number.MAX_VALUE;
      this._penetration = 0;
      return this;
    }
    isOutdated() {
      return this.cdRoundI !== this.bi.cdRound || this.markedAsKilled;
    }
    startResting() {
      let t = this.bi;
      let e = this.bj;
      this.restingCheckPosI.copy(t.position);
      this.restitution = t.restitution > e.restitution ? e.restitution : t.restitution;
      this.friction = t.friction > e.friction ? t.friction : e.friction;
    }
    needsUpdateResting() {
      return !this.restingCheckPosI.almostEquals(this.bi.position);
    }
    resetRestingWithPeneNormal(t, e) {
      this._penetration = t > -r ? 0 : t;
      this.restingCheckPosI.copy(this.bi.position);
      this.normalDirty = false;
      if (!this._normal.almostEquals(e)) {
        this._normal.copy(e);
        this.markNormalRelatedDirty();
      }
    }
    stopResting() {
      this.bi.wakeUp();
    }
    resetWithBiBj(t, e) {
      if (this.bi !== t || this.bj !== e) {
        this.bi = t;
        this.idi = t.uid;
        this.bj = e;
        this.idj = e.uid;
        this.markObjectChanged();
      }
    }
    getCloseSpeed() {
      if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
        this.updateRelVelocity();
      }
      return this._closeSpeed;
    }
    getRelativeVelocity() {
      if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
        this.updateRelVelocity();
      }
      return this.relativeVelW;
    }
    updateRelVelocity() {
      this.vChangedCountI = this.bi.vChangedCount;
      this.relVelDirty = false;
      this.relativeVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
      this._closeSpeed = this.relativeVelW.dot(this.normal);
    }
    markNormalRelatedDirty() {
      this.bounceThresholdDirty = true;
      this.spaceTransformDirty = true;
      this.armDirty = true;
      this.relVelDirty = true;
      this.impulseTransformDirty = true;
    }
    markNormalDirty() {
      this.normalDirty = true;
      this.markNormalRelatedDirty();
    }
    markObjectChanged() {
      this.armDirty = true;
      this.relVelDirty = true;
      this.impulseTransformDirty = true;
    }
    updateForceArm() {
      this.armDirty = false;
      console.log("BaseContact.updateForceArm: Overwrite me!!!");
    }
    updateSpaceTransform() {
      this.spaceTransformDirty = false;
      let t = this.normal;
      if (Math.abs(t.x) > Math.abs(t.y)) {
        let e = 1 / Math.sqrt(t.z * t.z + t.x * t.x);
        a.x = t.z * e;
        a.y = 0;
        a.z = -t.x * e;
        o.x = t.y * a.z;
        o.y = t.z * a.x - t.x * a.z;
        o.z = -t.y * a.x;
      } else {
        let e = 1 / Math.sqrt(t.z * t.z + t.y * t.y);
        a.x = 0;
        a.y = -t.z * e;
        a.z = t.y * e;
        o.x = t.y * a.z - t.z * a.y;
        o.y = -t.x * a.z;
        o.z = t.x * a.y;
      }
      this._m_loc2Wor.setComponents(t, a, o);
      this._m_wor2Loc.setTranspose(this._m_loc2Wor);
    }
    updateImpulseTransform() {
      this.impulseTransformDirty = false;
      let t = this._m_imp2LocVel;
      let e = this.skewSymmetric.setSkewSymmetric(this.armI);
      let i = this.m_imp2WorVel.copy(e);
      i.multiply(this.bi.invInertia);
      i.multiply(e);
      i.multiplyScalar(-1);
      t.copy(this.spaceTransformW2L);
      t.multiply(i);
      t.multiply(this.spaceTransformL2W);
      t.addToDiagonal(this.bi.invMass);
      this._m_locVel2Imp.setInverse(t);
    }
  }
  l.gt = new s();
  t.exports = l;
}, function (t, e) {
  function i(t, e, i, s) {
    this.x = t || 0;
    this.y = e || 0;
    this.z = i || 0;
    this.w = s !== undefined ? s : 1;
  }
  i.prototype.toArray = function (t, e) {
    t[e] = this.x;
    t[e + 1] = this.y;
    t[e + 2] = this.z;
    t[e + 3] = this.w;
  };
  i.prototype.fromArray = function (t, e) {
    e = e || 0;
    this.x = t[e];
    this.y = t[e + 1];
    this.z = t[e + 2];
    this.w = t[e + 3];
    return 4;
  };
  i.prototype.toString = function () {
    return "{x:" + this.x + ",y:" + this.y + ",z:" + this.z + ",w:" + this.w;
  };
  i.prototype.set = function (t, e, i, s) {
    this.x = t;
    this.y = e;
    this.z = i;
    this.w = s;
    return this;
  };
  i.prototype.setFromAngleAxis = function (t, e) {
    let i = Math.sin(e / 2);
    this.w = Math.cos(e / 2);
    this.x = t.x * i;
    this.y = t.y * i;
    this.z = t.z * i;
    return this;
  };
  i.prototype.setFromEuler = function (t, e, i, s) {
    let n = Math.cos(t / 2);
    let r = Math.cos(e / 2);
    let a = Math.cos(i / 2);
    let o = Math.sin(t / 2);
    let l = Math.sin(e / 2);
    let h = Math.sin(i / 2);
    if (s === undefined) {
      this.x = o * r * a + n * l * h;
      this.y = n * l * a - o * r * h;
      this.z = n * r * h + o * l * a;
      this.w = n * r * a - o * l * h;
      return this;
    }
    switch (s) {
      case "XYZ":
        this.x = o * r * a + n * l * h;
        this.y = n * l * a - o * r * h;
        this.z = n * r * h + o * l * a;
        this.w = n * r * a - o * l * h;
        return this;
      case "YXZ":
        this.x = o * r * a + n * l * h;
        this.y = n * l * a - o * r * h;
        this.z = n * r * h - o * l * a;
        this.w = n * r * a + o * l * h;
        return this;
      case "ZXY":
        this.x = o * r * a - n * l * h;
        this.y = n * l * a + o * r * h;
        this.z = n * r * h + o * l * a;
        this.w = n * r * a - o * l * h;
        return this;
      case "ZYX":
        this.x = o * r * a - n * l * h;
        this.y = n * l * a + o * r * h;
        this.z = n * r * h - o * l * a;
        this.w = n * r * a + o * l * h;
        return this;
      case "YZX":
        this.x = o * r * a + n * l * h;
        this.y = n * l * a + o * r * h;
        this.z = n * r * h - o * l * a;
        this.w = n * r * a - o * l * h;
        return this;
      case "XZY":
        this.x = o * r * a - n * l * h;
        this.y = n * l * a - o * r * h;
        this.z = n * r * h + o * l * a;
        this.w = n * r * a + o * l * h;
        return this;
      default:
        throw new Error("Unknown order");
    }
  };
  i.prototype.clone = function () {
    return new i(this.x, this.y, this.z, this.w);
  };
  i.prototype.copy = function (t) {
    this.x = t.x;
    this.y = t.y;
    this.z = t.z;
    this.w = t.w;
    return this;
  };
  i.prototype.normalize = function () {
    let t = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
    if (t === 0) {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    } else {
      t = 1 / t;
      this.x = this.x * t;
      this.y = this.y * t;
      this.z = this.z * t;
      this.w = this.w * t;
    }
    return this;
  };
  i.prototype.integrate = function (t, e) {
    e *= 0.5;
    let i = t.x;
    let s = t.y;
    let n = t.z;
    let r = this.w;
    let a = this.x;
    let o = this.y;
    let l = this.z;
    let h = (-i * a - s * o - n * l) * e + r;
    let c = (i * r + s * l - n * o) * e + a;
    let d = (-i * l + s * r + n * a) * e + o;
    let u = (i * o - s * a + n * r) * e + l;
    let _ = 1 / Math.sqrt(h * h + c * c + d * d + u * u);
    this.w = h * _;
    this.x = c * _;
    this.y = d * _;
    this.z = u * _;
    return this;
  };
  i.prototype.integrateQuad = function (t, e, i) {
    i *= 0.5;
    let s = e.x;
    let n = e.y;
    let r = e.z;
    let a = t.w;
    let o = t.x;
    let l = t.y;
    let h = t.z;
    let c = (-s * o - n * l - r * h) * i + a;
    let d = (s * a + n * h - r * l) * i + o;
    let u = (-s * h + n * a + r * o) * i + l;
    let _ = (s * l - n * o + r * a) * i + h;
    let p = 1 / Math.sqrt(c * c + d * d + u * u + _ * _);
    this.w = c * p;
    this.x = d * p;
    this.y = u * p;
    this.z = _ * p;
    return this;
  };
  i.prototype.slerpQuaternions = function (t, e, i) {
    let s;
    let n;
    let r = i;
    let a = t.x * e.x + t.y * e.y + t.z * e.z + t.w * e.w;
    let o = false;
    if (a < 0) {
      o = true;
      a = -a;
    }
    if (a > 0.999999) {
      n = 1 - r;
      s = o ? -r : r;
    } else {
      let t = Math.acos(a);
      let e = 1 / Math.sin(t);
      n = Math.sin((1 - r) * t) * e;
      s = o ? -Math.sin(r * t) * e : Math.sin(r * t) * e;
    }
    this.x = n * t.x + s * e.x;
    this.y = n * t.y + s * e.y;
    this.z = n * t.z + s * e.z;
    this.w = n * t.w + s * e.w;
  };
  i.prototype.multiply = function (t) {
    let e = this.x;
    let i = this.y;
    let s = this.z;
    let n = this.w;
    let r = t.x;
    let a = t.y;
    let o = t.z;
    let l = t.w;
    this.x = e * l + n * r + i * o - s * a;
    this.y = i * l + n * a + s * r - e * o;
    this.z = s * l + n * o + e * a - i * r;
    this.w = n * l - e * r - i * a - s * o;
    return this;
  };
  t.exports = i;
}, function (t, e, i) {
  const s = Object.create(null);
  s.number = true;
  s.string = true;
  s.boolean = true;
  s[undefined] = true;
  const n = Object.create(null);
  n.deepClone = t => {
    const e = typeof t;
    if (s[e] || t === null) {
      return t;
    }
    if (Array.isArray(t)) {
      let e = [];
      for (let i = 0, s = t.length; i !== s; ++i) {
        e[i] = n.deepClone(t[i]);
      }
      return e;
    }
    if (e === "object") {
      let e = {};
      for (let i in t) {
        e[i] = n.deepClone(t[i]);
      }
      return e;
    }
  };
  n.politeMerge = (t, e, i) => {
    const r = typeof i;
    if (!s[r] && i !== null && !Array.isArray(i) && e in t) {
      if (r === "object") {
        for (let s in i) {
          n.politeMerge(t[e], s, i[s]);
        }
      } else {
        0;
      }
    } else {
      t[e] = i;
    }
  };
  n.toTimeString = t => {
    if (t <= 0) {
      return "00:00:00";
    }
    {
      let e = Math.floor(t % 60);
      t /= 60;
      let i = Math.floor(t % 60);
      t /= 60;
      let s = Math.floor(t % 60);
      let n = s > 9 ? s : "0" + s;
      n += i > 9 ? ":" + i : ":0" + i;
      return n += e > 9 ? ":" + e : ":0" + e;
    }
  };
  n.xhr = (t, e, i) => {
    let s = new XMLHttpRequest();
    s.open(t, e, true);
    let n = () => {
      if (s.readyState === (XMLHttpRequest.DONE || 4)) {
        s.removeEventListener("readystatechange", n, false);
        i(s.status, s.responseText);
      }
    };
    s.addEventListener("readystatechange", n, false);
    return s;
  };
  n.requestJson = (t, e) => {
    let i = n.xhr("GET", t, e);
    i.setRequestHeader("Content-Type", "application/json; charset=UTF-8");
    i.send();
  };
  t.exports = n;
}, function (t, e, i) {
  const s = Object.create(null);
  s.rgb = "http://cdn.heyzxz.me/pcol_1_0_0/";
  s.shaders = "http://cdn.heyzxz.me/pcol_1_0_0/";
  t.exports = s;
}, function (t, e) {
  const i = Object.create(null);
  i.FIRST_KISS = "fk";
  i.OUT_OF_BOUNDS = "oob";
  i.POTTED = "ptd";
  i.PREPOT = "ppt";
  t.exports = i;
}, function (t, e) {
  const i = Object.create(null);
  i.ERROR = "error";
  i.SYNCHRONIZED = "synchronized";
  t.exports = i;
}, function (t, e) {
  const i = Object.create(null);
  i.ERROR = -1;
  i.NO_SCENE = 0;
  i.LOADING = 1;
  i.SYNCHRONIZED = 2;
  t.exports = i;
}, function (t, e) {
  t.exports = {
    tigerClubSno: {
      rgb: "tiger-club-sno-rgb.json",
      dArea: {
        cx: -1.04,
        cz: 0,
        sx: -1.33,
        sz: 0
      }
    }
  };
}, function (t, e) {
  const i = Object.create(null);
  i.MISS_TARGET = 1;
  i.ILLEGAL_FIRST_HIT = 2;
  i.ILLEGAL_POTTING = 4;
  i.POTTING_CUE_BALL = 8;
  i.OFF_TABLE = 16;
  const s = ["", "MISS TARGET", "ILLEGAL FIRST HIT", "ILLEGAL POTTING", "POTTING THE CUE BALL", "OFF TABLE"];
  t.exports = {
    FoulCode: i,
    getFoulDescription: t => {
      let e = "";
      let i = 1;
      let n = 1;
      let r = false;
      while (i <= t) {
        if (i & t) {
          e += r ? ", " + s[n] : s[n];
          r = true;
        }
        i <<= 1;
        n++;
      }
      if (r) {
        return e + ".";
      } else {
        return e;
      }
    }
  };
}, function (t, e) {
  class i {
    get id() {
      return this._userId;
    }
    get type() {
      return this._type;
    }
    get displayName() {
      return this._userInfo.displayName;
    }
    constructor(t, e) {
      this._userInfo = t;
      this._userId = t.userId;
      this._type = e;
      this.pts = 0;
      this.penalty = 0;
      this._brk = 0;
      this._maxBrk = 0;
      this.shootingCount = 0;
      this.scoreCount = 0;
    }
    get maxbrk() {
      return this._maxBrk;
    }
    get brk() {
      return this._brk;
    }
    set brk(t) {
      this._brk = t;
      if (this._maxBrk < t) {
        this._maxBrk = t;
      }
    }
    get accuracy() {
      if (this.shootingCount === 0) {
        return 0;
      } else {
        return this.scoreCount / this.shootingCount;
      }
    }
    clearScores() {
      this.pts = 0;
      this.penalty = 0;
      this._brk = 0;
      this._maxBrk = 0;
      this.shootingCount = 0;
      this.scoreCount = 0;
    }
    getInfoData(t) {
      return this._userInfo[t];
    }
    dispose() {
      this._userInfo = null;
    }
  }
  i.PLAYER_TYPE_USER = 0;
  i.PLAYER_TYPE_AI = 1;
  i.PLAYER_TYPE_REMOTE = 2;
  t.exports = i;
}, function (t, e, i) {
  const s = i(13).Vec3;
  const n = s.EPSILON;
  const r = new class {
    constructor() {
      this._tmpSP = new s();
      this._tmpAB = new s();
      this._tmpSectionsSubCopy = [];
      this._tmpSectionsSubResults = [];
      this._tmpResults = [];
      this._tmpIndices = [];
    }
    sectionSub(t, e, i, s, r) {
      const a = n;
      if (s <= t || i >= e) {
        r[0] = t;
        r[1] = e;
        return 2;
      }
      let o = 0;
      if (i > t + a) {
        r[o++] = t;
        r[o++] = i;
      }
      if (e > s + a) {
        r[o++] = s;
        r[o++] = e;
      }
      return o;
    }
    sectionsSub(t, e, i) {
      let s = this._tmpSectionsSubCopy;
      let n = this._tmpSectionsSubResults;
      let r = t.length;
      for (let e = 0, i = r; e !== i; ++e) {
        s[e] = t[e];
      }
      t.length = 0;
      for (let a = 0, o = r / 2; a !== o; ++a) {
        let r = this.sectionSub(s[a * 2], s[a * 2 + 1], e, i, n);
        for (let e = 0; e < r; ++e) {
          t.push(n[e]);
        }
      }
    }
    findClosestTInSections(t, e) {
      let i = e.length;
      if (i === 0) {
        return t;
      }
      let s = 0;
      let n = false;
      while (s < i && t - e[s] >= 0) {
        n = !n;
        s++;
      }
      if (n) {
        return t;
      }
      if (s === 0) {
        return e[s];
      }
      if (s === i) {
        return e[s - 1];
      }
      {
        let i = e[s - 1];
        let n = e[s];
        if (t - i > n - t) {
          return n;
        } else {
          return i;
        }
      }
    }
    findCenterOfLongestInSections(t, e = 0) {
      let i = NaN;
      let s = t.length / 2;
      if (s === 0) {
        return i;
      }
      let n = 0;
      for (let r = 0; r !== s; ++r) {
        let s = t[r * 2];
        let a = t[r * 2 + 1];
        let o = a - s;
        if (o - n > e) {
          n = o;
          i = (s + a) / 2;
        }
      }
      return i;
    }
    intersectSphereRay(t, e, i, s, r) {
      const a = n;
      let o = this._tmpSP.subVectors(i, t);
      let l = o.dot(s);
      let h = o.dot(o) - e * e;
      if (h > 0 && l > 0) {
        return 0;
      }
      let c = l * l - h;
      if (c < -a) {
        return 0;
      }
      if (c > a) {
        let t = Math.sqrt(c);
        let e = -l - t;
        let i = -l + t;
        r[0] = e < 0 ? 0 : e;
        r[1] = i < 0 ? 0 : i;
        return 2;
      }
      r[0] = -l < 0 ? 0 : -l;
      return 1;
    }
    nIntersectSphereRay(t, e, i, s) {
      return this.intersectSphereRay(t, e, i, s, this._tmpResults);
    }
    intersectSphereAB(t, e, i, s, n) {
      let r = this._tmpAB.subVectors(s, i);
      let a = r.length();
      return this.intersectSphereADirLen(t, e, i, r.normalize(), a, n);
    }
    intersectSphereADirLen(t, e, i, s, n, r) {
      let a = this.intersectSphereRay(t, e, i, s, r);
      if (a === 0) {
        return 0;
      } else if (a === 1) {
        if (r[0] > n) {
          return 0;
        } else {
          return 1;
        }
      } else if (r[0] > n) {
        return 0;
      } else {
        if (r[1] > n) {
          r[1] = n;
        }
        return 2;
      }
    }
    nIntersectSphereADirLen(t, e, i, s, n) {
      return this.intersectSphereADirLen(t, e, i, s, n, this._tmpResults);
    }
    sectionsBallsAB(t, e, i, s, r, a, o) {
      const l = n;
      let h;
      let c = this._tmpAB.subVectors(r, s);
      let d = c.length();
      let u = this._tmpResults;
      let _ = this._tmpIndices;
      let p = 0;
      c.normalize();
      a[0] = 0;
      a[1] = d;
      a.length = 2;
      for (let n = 0, r = t.length; n !== r; ++n) {
        if ((h = t[n]) !== e && h.active) {
          let t = i + h.radius;
          if (this.intersectSphereADirLen(h.position, t, s, c, d, u) === 2 && u[1] - u[0] > l) {
            this.sectionsSub(a, u[0], u[1]);
            _[p++] = h.index;
          }
        }
      }
      if (a.length > 0) {
        return true;
      }
      if (o) {
        let e = this._tmpSP;
        let n = Number.MAX_VALUE;
        for (let r = 0, a = p; r !== a; ++r) {
          h = t[_[r]];
          e.subVectors(s, h.position);
          let a = i + h.radius - e.dot(o);
          if (a < n) {
            n = a;
          }
        }
        a[0] = n;
      }
      return false;
    }
  }();
  t.exports = r;
}, function (t, e, i) {
  const s = i(11);
  s.Effect.ShadersStore.pcolDyIBLVertexShader = "#include<__decl__pcolDyIBLVertex>\n\nattribute vec3 position;\n#ifdef NORMAL\nattribute vec3 normal;\n#endif\n#ifdef UV1\nattribute vec2 uv;\n#endif\n#ifdef UV2\nattribute vec2 uv2;\n#endif\n#ifdef VERTEXCOLOR\nattribute vec4 color;\n#endif\n\n#include<instancesDeclaration>\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0\nvarying vec2 vDiffuseUV;\n#endif\n#if defined(AO) && AODIRECTUV == 0\nvarying vec2 vAoUV;\n#endif\n#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0\nvarying vec2 vReflectivityRoughnessUV;\n#endif\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vEyePosition;\nvarying float vLodFallOffFactor;\n#endif\n#include<clipPlaneVertexDeclaration>\nvoid main(void) {\n#include<instancesVertex>\ngl_Position=viewProjection*finalWorld*vec4(position,1.0);\nvec4 worldPos=finalWorld*vec4(position,1.0);\nvPositionW=vec3(worldPos);\n#ifdef NORMAL\nvNormalW=normalize(vec3(finalWorld*vec4(normal,0.0)));\n#endif\n\n#ifndef UV1\nvec2 uv=vec2(0.,0.);\n#endif\n#ifndef UV2\nvec2 uv2=vec2(0.,0.);\n#endif\n#ifdef MAINUV1\nvMainUV1=uv;\n#endif\n#ifdef MAINUV2\nvMainUV2=uv2;\n#endif\n#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0\nif (vDiffuseInfos.x == 0.){\nvDiffuseUV=vec2(diffuseMatrix*vec4(uv,1.0,0.0));\n}else{\nvDiffuseUV=vec2(diffuseMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(AO) && AODIRECTUV == 0\nif (vAoInfos.x == 0.){\nvAoUV=vec2(aoMatrix*vec4(uv,1.0,0.0));\n}else{\nvAoUV=vec2(aoMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0\nif (vReflectivityRoughnessInfos.x == 0.){\nvReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv,1.0,0.0));\n}else{\nvReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#ifdef USELODFALLOFF\nfloat dis=distance(vPositionW,vEyePosition.xyz);\n\nvLodFallOffFactor=clamp( (dis-vLodFallOff.x)/vLodFallOff.y,0.0,1.0);\n#endif\n\n#include<clipPlaneVertex>\n\n#ifdef VERTEXCOLOR\nvColor=color;\n#endif\n#include<pointCloudVertex>\n}\n";
  s.Effect.ShadersStore.pcolDyIBLPixelShader = "#ifdef NORMAL\n#extension GL_OES_standard_derivatives : enable\n#endif\n#ifdef LODBASEDMICROSURFACE\n#extension GL_EXT_shader_texture_lod : enable\n#endif\nprecision highp float;\n#include<__decl__pcolDyIBLFragment>\n\nuniform vec4 vEyePosition;\n#if defined(IRRADIANCE) || defined(DYAO)\n\nuniform float vDynamicRatios[9];\n#endif\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n#ifdef USELODFALLOFF\nvarying float vLodFallOffFactor;\n#endif\n\n#include<helperFunctions>\n#include<pbrFunctions>\n\n#ifdef DIFFUSE\n#if DIFFUSEDIRECTUV == 1\n#define vDiffuseUV vMainUV1\n#elif DIFFUSEDIRECTUV == 2\n#define vDiffuseUV vMainUV2\n#else\nvarying vec2 vDiffuseUV;\n#endif\nuniform sampler2D diffuseSampler;\n#endif\n#ifdef AO\n#if AODIRECTUV == 10\nuniform samplerCube aoSampler;\n#else\nuniform sampler2D aoSampler;\n#if AODIRECTUV == 1\n#define vAoUV vMainUV1\n#elif AODIRECTUV == 2\n#define vAoUV vMainUV2\n#else\nvarying vec2 vAoUV;\n#endif\n#endif\n#endif\n#define sampleCube(s,c) textureCube(s,c)\n#ifdef LODBASEDMICROSURFACE\n#define sampleCubeLod(s,c,l) textureCubeLodEXT(s,c,l)\n#endif\n\n#ifdef IRRADIANCE\nuniform samplerCube iradSampler0;\nuniform samplerCube iradSampler1;\nuniform samplerCube iradSampler2;\nuniform samplerCube iradSampler3;\nuniform samplerCube iradSampler4;\nuniform samplerCube iradSampler5;\nuniform samplerCube iradSampler6;\nuniform samplerCube iradSampler7;\n#endif\n\n#ifdef RADIANCE\nuniform samplerCube radSampler;\n#endif\n#ifdef ENVIRONMENTBRDF\nuniform sampler2D environmentBrdfSampler;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\n#if REFLECTIVITYROUGHNESSDIRECTUV == 1\n#define vReflectivityRoughnessUV vMainUV1\n#elif REFLECTIVITYROUGHNESSDIRECTUV == 2\n#define vReflectivityRoughnessUV vMainUV2\n#else\nvarying vec2 vReflectivityRoughnessUV;\n#endif\nuniform sampler2D reflectivityRoughnessSampler;\n#endif\n#include<clipPlaneFragmentDeclaration>\n\n\n\n\n\n\nvec3 fresnelSchlickRoughness(float cosTheta,vec3 F0,float roughness){\nreturn F0+(max(vec3(1.0-roughness),F0)-F0)*pow(1.0-cosTheta,5.0);\n}\n\n\nvec3 toneMappingACES( vec3 color) {\nconst float A=2.51;\nconst float B=0.03;\nconst float C=2.43;\nconst float D=0.59;\nconst float E=0.14;\nreturn (color*(A*color+B))/(color*(C*color+D)+E);\n}\nvoid main(void) {\n#include<clipPlaneFragment>\n\nvec3 viewDirectionW=normalize(vEyePosition.xyz-vPositionW);\n\n\n#ifdef NORMAL\nvec3 normalW=normalize(vNormalW)*-vEyePosition.w;\n#else\n\nvec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)))*-vEyePosition.w;\n#endif\n\n\nvec3 surfaceAlbedo=vDiffuseColor.rgb;\nfloat alpha=vDiffuseColor.a;\n#ifdef DIFFUSE\nvec4 baseDiffuseTexture=texture2D(diffuseSampler,vDiffuseUV);\n#ifdef ALPHATEST\nalpha*=baseDiffuseTexture.a;\n#endif\nsurfaceAlbedo*=toLinearSpace(baseDiffuseTexture.rgb);\nsurfaceAlbedo*=vDiffuseInfos.y;\n#endif\n\n\n#ifdef VERTEXCOLOR\nsurfaceAlbedo*=vColor.rgb;\n#ifdef VERTEXALPHA\nalpha*=vColor.a;\n#endif\n#endif\n\n\n#ifdef ALPHATEST\nif (alpha<=0.4)discard;\n#endif\n\n\nfloat NdotVUnclamped=dot( normalW,viewDirectionW ); \nfloat NdotV=max(NdotVUnclamped,0.0); \nfloat roughness=vReflectivity.a;\n#ifdef REFLECTIVITYROUGHNESS\nvec4 specularRoughness=texture2D(reflectivityRoughnessSampler,vReflectivityRoughnessUV);\nroughness*=1.0-specularRoughness.a;\nvec3 F0=specularRoughness.rgb;\n#else\nvec3 F0=vReflectivity.rgb;\n#endif\nvec3 F=fresnelSchlickRoughness( NdotV,F0,roughness);\n\n#ifdef RADIANCE\nvec3 radCoords=reflect(-1.*viewDirectionW,normalW);\n#ifdef USEPARALLAXCORRECTION\nvec3 localPos=vPositionW-vAABB[0].xyz;\nvec3 intersect1=(vAABB[2].xyz-localPos)/radCoords;\nvec3 intersect2=(vAABB[1].xyz-localPos)/radCoords;\nvec3 intersect=max(intersect1,intersect2);\nfloat dis=min(min(intersect.x,intersect.y),intersect.z);\n\nintersect=vPositionW+radCoords*dis;\nradCoords=intersect-vAABB[0].xyz;\n#endif\n#ifdef LODBASEDMICROSURFACE\n#ifdef USERADIANCELODROUGHNESS\nfloat radLod=log2(vLightProbeInfos.x*roughness*roughness);\n#else\nfloat radLod=0.0;\n#endif\n#ifdef USELODFALLOFF\nradLod+=vLodFallOffFactor*vLodFallOff.z;\n#endif\nvec3 radiance=sampleCubeLod(radSampler,radCoords,radLod).rgb;\n#else\nvec3 radiance=sampleCube(radSampler,radCoords ).rgb;\n#endif\nradiance*=vLightProbeInfos.y;\n#else\nvec3 radiance=vec3(0.0);\n#endif\n\n\n\n#ifdef IRRADIANCE\nvec3 irradiance=vec3(0.0);\n#ifdef LODBASEDMICROSURFACE\n#ifdef USELODFALLOFF\nfloat lmLOD=vLodFallOffFactor*vLodFallOff.w;\n#else\nfloat lmLOD=0.;\n#endif\n\n\n\n\nirradiance+=sampleCubeLod( iradSampler0,normalW,lmLOD).rgb*vDynamicRatios[0];\nirradiance+=sampleCubeLod( iradSampler1,normalW,lmLOD).rgb*vDynamicRatios[1];\nirradiance+=sampleCubeLod( iradSampler4,normalW,lmLOD).rgb*vDynamicRatios[4];\nirradiance+=sampleCubeLod( iradSampler5,normalW,lmLOD).rgb*vDynamicRatios[5];\nif( vDynamicRatios[2]>=0.) {\nirradiance+=sampleCubeLod( iradSampler2,normalW,lmLOD).rgb*vDynamicRatios[2];\nirradiance+=sampleCubeLod( iradSampler3,normalW,lmLOD).rgb*vDynamicRatios[3];\nirradiance+=sampleCubeLod( iradSampler6,normalW,lmLOD).rgb*vDynamicRatios[6];\nirradiance+=sampleCubeLod( iradSampler7,normalW,lmLOD).rgb*vDynamicRatios[7];\n}\n#else\nirradiance+=sampleCube( iradSampler0,normalW).rgb*vDynamicRatios[0];\nirradiance+=sampleCube( iradSampler1,normalW).rgb*vDynamicRatios[1];\nirradiance+=sampleCube( iradSampler4,normalW).rgb*vDynamicRatios[4];\nirradiance+=sampleCube( iradSampler5,normalW).rgb*vDynamicRatios[5];\nif( vDynamicRatios[2]>=0. ) {\nirradiance+=sampleCube( iradSampler2,normalW).rgb*vDynamicRatios[2];\nirradiance+=sampleCube( iradSampler3,normalW).rgb*vDynamicRatios[3];\nirradiance+=sampleCube( iradSampler6,normalW).rgb*vDynamicRatios[6];\nirradiance+=sampleCube( iradSampler7,normalW).rgb*vDynamicRatios[7];\n}\n#endif\nirradiance=mix( vec3(1.0),irradiance,vLightProbeInfos.z);\n#else\n\nvec3 irradiance=vec3(0.6);\n#endif\n\n\nvec3 brdf=vec3(0.0);\n#ifdef ENVIRONMENTBRDF\nvec2 envBRDF=texture2D( environmentBrdfSampler,vec2(NdotV,roughness) ).xy;\nbrdf=F*envBRDF.x+envBRDF.y;\n#endif\n\n\n#ifdef AO\n#if AODIRECTUV == 10\nfloat ao=textureCube(aoSampler,normalW).r;\n#else\nfloat ao=toLinearSpace( texture2D(aoSampler,vAoUV).rgb).r;\n#endif\n#ifdef DYAO\nao=mix(1.0,ao,vAoInfos.y*vDynamicRatios[8] );\n\n#else\nao=mix(1.0,ao,vAoInfos.y );\n#endif\nbrdf*=environmentRadianceOcclusion(ao,NdotVUnclamped);\n#else\nfloat ao=1.0;\n#endif\n\n\nvec3 diffuse=surfaceAlbedo*irradiance*(1.0-F)*ao;\nvec3 specular=brdf*radiance*ao;\nvec3 final=diffuse+specular;\n\n#if TONEMAPPINGMODE == 3\nfinal=toneMappingACES( final );\n#elif TONEMAPPINGMODE == 2\nconst float tonemappingCalibration=1.590579;\nfinal=1.0-exp2(-tonemappingCalibration*final);\n#elif TONEMAPPINGMODE == 1\nfinal=final/(final+vec3(1.0));\n#endif\n\nfinal=toGammaSpace( final );\ngl_FragColor=vec4( final,alpha );\n\n}\n";
  s.Effect.IncludesShadersStore.pcolDyIBLFragmentDeclaration = "uniform vec4 vDiffuseColor;\n\n#ifdef DIFFUSE\nuniform vec2 vDiffuseInfos;\n#endif\n#ifdef AO\nuniform vec2 vAoInfos;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\nuniform vec2 vReflectivityRoughnessInfos;\n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vLodFallOff;\n#endif\nuniform vec4 vLightProbeInfos;\nuniform vec4 vReflectivity;\n#ifdef USEPARALLAXCORRECTION\nuniform mat3 vAABB;\n#endif\n#ifdef POINTSIZE\nuniform float pointSize;\n#endif\n";
  s.Effect.IncludesShadersStore.pcolDyIBLUboDeclaration = "layout(std140,column_major) uniform;\nuniform Material {\nvec4 vDiffuseColor;\nvec2 vDiffuseInfos;\nmat4 diffuseMatrix;\nvec2 vAoInfos;\nmat4 aoMatrix;\nvec2 vReflectivityRoughnessInfos;\nmat4 reflectivityRoughnessMatrix;\nvec4 vLodFallOff;\nvec4 vLightProbeInfos;\nvec4 vReflectivity;\nmat4 vAABB;\nfloat pointSize;\n};\nuniform Scene {\nmat4 viewProjection;\nmat4 view;\n};\n";
  s.Effect.IncludesShadersStore.pcolDyIBLVertexDeclaration = "\nuniform mat4 viewProjection;\nuniform mat4 view;\n#ifdef DIFFUSE\nuniform mat4 diffuseMatrix;\nuniform vec2 vDiffuseInfos;\n#endif\n#ifdef AO\nuniform mat4 aoMatrix;\nuniform vec2 vAoInfos;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\nuniform mat4 reflectivityRoughnessMatrix;\nuniform vec2 vReflectivityRoughnessInfos; \n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vLodFallOff;\n#endif\n#ifdef POINTSIZE\nuniform float pointSize;\n#endif";
  var n;
  var r = this && this.__extends || (n = Object.setPrototypeOf || {
    __proto__: []
  } instanceof Array && function (t, e) {
    t.__proto__ = e;
  } || function (t, e) {
    for (var i in e) {
      if (e.hasOwnProperty(i)) {
        t[i] = e[i];
      }
    }
  }, function (t, e) {
    function i() {
      this.constructor = t;
    }
    n(t, e);
    t.prototype = e === null ? Object.create(e) : (i.prototype = e.prototype, new i());
  });
  var a = this && this.__decorate || function (t, e, i, s) {
    var n;
    var r = arguments.length;
    var a = r < 3 ? e : s === null ? s = Object.getOwnPropertyDescriptor(e, i) : s;
    if (typeof Reflect == "object" && typeof Reflect.decorate == "function") {
      a = Reflect.decorate(t, e, i, s);
    } else {
      for (var o = t.length - 1; o >= 0; o--) {
        if (n = t[o]) {
          a = (r < 3 ? n(a) : r > 3 ? n(e, i, a) : n(e, i)) || a;
        }
      }
    }
    if (r > 3 && a) {
      Object.defineProperty(e, i, a);
    }
    return a;
  };
  (function (t) {
    var e = function (t) {
      function e() {
        var e = t.call(this) || this;
        e.MAINUV1 = false;
        e.MAINUV2 = false;
        e.DIFFUSE = false;
        e.DIFFUSEDIRECTUV = 0;
        e.AO = false;
        e.AODIRECTUV = 0;
        e.DYAO = false;
        e.REFLECTIVITYROUGHNESS = false;
        e.REFLECTIVITYROUGHNESSDIRECTUV = 0;
        e.TONEMAPPINGMODE = 0;
        e.RADIANCE = false;
        e.IRRADIANCE = false;
        e.USEPARALLAXCORRECTION = false;
        e.USELODFALLOFF = false;
        e.USERADIANCELODROUGHNESS = false;
        e.LODBASEDMICROSURFACE = false;
        e.ENVIRONMENTBRDF = false;
        e.CLIPPLANE = false;
        e.ALPHATEST = false;
        e.DEPTHPREPASS = false;
        e.POINTSIZE = false;
        e.NORMAL = false;
        e.UV1 = false;
        e.UV2 = false;
        e.VERTEXCOLOR = false;
        e.VERTEXALPHA = false;
        e.INSTANCES = false;
        e.PBR = true;
        e.USEPHYSICALLIGHTFALLOFF = true;
        e.rebuild();
        return e;
      }
      r(e, t);
      e.prototype.reset = function () {
        t.prototype.reset.call(this);
        this.PBR = true;
        this.USEPHYSICALLIGHTFALLOFF = true;
      };
      return e;
    }(t.MaterialDefines);
    var i = function (i) {
      function s(e, s, n = null) {
        var r = i.call(this, e, s) || this;
        r._environmentBRDFTexture = null;
        r._diffuseColor = new t.Color3(1, 1, 1);
        r._lastBindedLPGroupId = -1;
        r._lightProbeManager = null;
        r._reflectivityColor = new t.Color3(0.04, 0.04, 0.04);
        r._roughness = 0;
        r.radianceLevel = 1;
        r.irradianceLevel = 1;
        r._toneMappingMode = 1;
        r.useRadianceLodRoughness = false;
        r.lodFallOffFactor = {
          near: 0,
          farSubNear: 0,
          radMax: 0,
          iradMax: 0
        };
        r._lightProbeManager = n;
        r._environmentBRDFTexture = t.TextureTools.GetEnvironmentBRDFTexture(s);
        return r;
      }
      r(s, i);
      s.prototype.setLodFallOff = function (t, e, i, s) {
        this.lodFallOffFactor.near = t;
        this.lodFallOffFactor.farSubNear = e - t;
        this.lodFallOffFactor.radMax = i;
        this.lodFallOffFactor.iradMax = s;
      };
      s.prototype.getClassName = function () {
        return "PcolDyIBLMaterial";
      };
      s.prototype.needAlphaBlending = function () {
        return false;
      };
      s.prototype.needAlphaTesting = function () {
        return false;
      };
      s.prototype.getAlphaTestTexture = function () {
        return null;
      };
      s.prototype.isReadyForSubMesh = function (i, s, n) {
        if (s.effect && this.isFrozen && this._wasPreviouslyReady) {
          return true;
        }
        s._materialDefines ||= new e();
        var r = this.getScene();
        var a = s._materialDefines;
        if (!this.checkReadyOnEveryCall && s.effect && a._renderId === r.getRenderId()) {
          return true;
        }
        var o = this._lightProbeManager;
        var l = r.getEngine();
        a._needNormals = true;
        if (a._areTexturesDirty) {
          a._needUVs = false;
          a.MAINUV1 = false;
          a.MAINUV2 = false;
          if (r.texturesEnabled) {
            if (o) {
              if (!o.isReady()) {
                return false;
              }
              if (o.radianceMap) {
                a.RADIANCE = true;
                a.USERADIANCELODROUGHNESS = this.useRadianceLodRoughness;
              } else {
                a.RADIANCE = false;
                a.USERADIANCELODROUGHNESS = false;
              }
              a.IRRADIANCE = o.hasGroup();
              a.USEPARALLAXCORRECTION = !!o.aabb;
              a.USELODFALLOFF = this.lodFallOffFactor.farSubNear > 0;
            } else {
              a.RADIANCE = false;
              a.USERADIANCELODROUGHNESS = false;
              a.IRRADIANCE = false;
              a.USEPARALLAXCORRECTION = false;
              a.USELODFALLOFF = false;
            }
            if (r.getEngine().getCaps().textureLOD) {
              a.LODBASEDMICROSURFACE = true;
            }
            if (this._diffuseTexture) {
              if (!this._diffuseTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._diffuseTexture, a, "DIFFUSE");
            } else {
              a.DIFFUSE = false;
            }
            if (this._aoTexture) {
              if (!this._aoTexture.isReadyOrNotBlocking()) {
                return false;
              }
              a.AO = true;
              if (this._aoTexture.isCube) {
                a.AODIRECTUV = 10;
              } else {
                t.MaterialHelper.PrepareDefinesForMergedUV(this._aoTexture, a, "AO");
              }
              a.DYAO = !!o && !!o.aabb && !!o.aabb.useDyao;
            } else {
              a.AO = false;
              a.AODIRECTUV = 0;
              a.DYAO = false;
            }
            if (this._reflectivityRoughnessTexture) {
              if (!this._reflectivityRoughnessTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._reflectivityRoughnessTexture, a, "REFLECTIVITYROUGHNESS");
            } else {
              a.REFLECTIVITYROUGHNESS = false;
            }
            if (this._environmentBRDFTexture) {
              if (!this._environmentBRDFTexture.isReady()) {
                return false;
              }
              a.ENVIRONMENTBRDF = true;
            } else {
              a.ENVIRONMENTBRDF = false;
            }
          } else {
            a.LODBASEDMICROSURFACE = false;
            a.DIFFUSE = false;
            a.AO = false;
            a.DYAO = false;
            a.REFLECTIVITYROUGHNESS = false;
            a.RADIANCE = false;
            a.USERADIANCELODROUGHNESS = false;
            a.IRRADIANCE = false;
            a.USEPARALLAXCORRECTION = false;
            a.USELODFALLOFF = false;
            a.ENVIRONMENTBRDF = false;
          }
          a.TONEMAPPINGMODE = this._toneMappingMode;
        }
        if (a._areMiscDirty) {
          a.POINTSIZE = this.pointsCloud || r.forcePointsCloud;
        }
        if (t.MaterialHelper.PrepareDefinesForAttributes(i, a, true, false, false) && i) {
          if (!l.getCaps().standardDerivatives && !i.isVerticesDataPresent(t.VertexBuffer.NormalKind)) {
            i.createNormals(true);
          }
        }
        t.MaterialHelper.PrepareDefinesForFrameBoundValues(r, l, a, !!n);
        if (a.isDirty) {
          a.markAsProcessed();
          r.resetCachedMaterial();
          var h = new t.EffectFallbacks();
          var c = [t.VertexBuffer.PositionKind];
          if (a.NORMAL) {
            c.push(t.VertexBuffer.NormalKind);
          }
          if (a.UV1) {
            c.push(t.VertexBuffer.UVKind);
          }
          if (a.UV2) {
            c.push(t.VertexBuffer.UV2Kind);
          }
          if (a.VERTEXCOLOR) {
            c.push(t.VertexBuffer.ColorKind);
          }
          t.MaterialHelper.PrepareAttributesForInstances(c, a);
          var d = [{
            name: "vDiffuseColor",
            len: 4
          }, {
            name: "vDiffuseInfos",
            len: 2
          }, {
            name: "diffuseMatrix",
            len: 16
          }, {
            name: "vAoInfos",
            len: 2
          }, {
            name: "aoMatrix",
            len: 16
          }, {
            name: "vReflectivityRoughnessInfos",
            len: 2
          }, {
            name: "reflectivityRoughnessMatrix",
            len: 16
          }, {
            name: "vLodFallOff",
            len: 4
          }, {
            name: "vLightProbeInfos",
            len: 4
          }, {
            name: "vReflectivity",
            len: 4
          }, {
            name: "vAABB",
            len: 16
          }, {
            name: "pointSize",
            len: 1
          }];
          var u = ["world", "view", "viewProjection", "vEyePosition", "vFogInfos", "vFogColor", "vClipPlane", "vDynamicRatios"];
          var _ = ["diffuseSampler", "aoSampler", "radSampler", "iradSampler0", "iradSampler1", "iradSampler2", "iradSampler3", "iradSampler4", "iradSampler5", "iradSampler6", "iradSampler7", "reflectivityRoughnessSampler", "environmentBrdfSampler"];
          for (var p = 0, f = d.length; p !== f; ++p) {
            u.push(d[p].name);
          }
          var g = ["Material", "Scene"];
          t.MaterialHelper.PrepareUniformsAndSamplersList({
            uniformsNames: u,
            uniformBuffersNames: g,
            samplers: _,
            defines: a
          });
          s.setEffect(r.getEngine().createEffect("pcolDyIBL", {
            attributes: c,
            uniformsNames: u,
            uniformBuffersNames: g,
            samplers: _,
            defines: a.toString(),
            fallbacks: h,
            onCompiled: this.onCompiled,
            onError: this.onError
          }, l), a);
          this.buildUniformLayout(d);
          if (o) {
            o.watchMesh(i);
          }
        }
        return !!s.effect && !!s.effect.isReady() && (a._renderId = r.getRenderId(), this._wasPreviouslyReady = true, true);
      };
      s.prototype.buildUniformLayout = function (t) {
        for (var e = 0, i = t.length; e !== i; ++e) {
          this._uniformBuffer.addUniform(t[e].name, t[e].len);
        }
        this._uniformBuffer.create();
      };
      s.prototype.bindForSubMesh = function (e, i, s) {
        var n = this.getScene();
        if (s._materialDefines) {
          var r = s.effect;
          if (r) {
            this._activeEffect = r;
            this.bindOnlyWorldMatrix(e);
            var a = this._mustRebind(n, r, i.visibility);
            var o = this._lightProbeManager;
            if (a) {
              this._uniformBuffer.bindToEffect(r, "Material");
              this.bindViewProjection(r);
              if (!this._uniformBuffer.useUbo || !this.isFrozen || !this._uniformBuffer.isSync) {
                if (n.texturesEnabled) {
                  if (this._diffuseTexture) {
                    this._uniformBuffer.updateFloat2("vDiffuseInfos", this._diffuseTexture.coordinatesIndex, this._diffuseTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._diffuseTexture, this._uniformBuffer, "diffuse");
                  }
                  if (this._aoTexture) {
                    this._uniformBuffer.updateFloat2("vAoInfos", this._aoTexture.coordinatesIndex, this._aoTexture.level);
                    if (!this._aoTexture.isCube) {
                      t.MaterialHelper.BindTextureMatrix(this._aoTexture, this._uniformBuffer, "ao");
                    }
                  }
                  if (this._reflectivityRoughnessTexture) {
                    this._uniformBuffer.updateFloat2("vReflectivityRoughnessInfos", this._reflectivityRoughnessTexture.coordinatesIndex, this._reflectivityRoughnessTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._reflectivityRoughnessTexture, this._uniformBuffer, "reflectivityRoughness");
                  }
                  this._uniformBuffer.updateFloat4("vReflectivity", this._reflectivityColor.r, this._reflectivityColor.g, this._reflectivityColor.b, this._roughness);
                  if (o) {
                    if (o.radianceMap) {
                      this._uniformBuffer.updateFloat4("vLightProbeInfos", o.radianceMap.getSize().width, o.radianceLevel * this.radianceLevel, o.irradianceLevel * this.irradianceLevel, 0);
                    } else {
                      this._uniformBuffer.updateFloat4("vLightProbeInfos", 0, o.radianceLevel * this.radianceLevel, o.irradianceLevel * this.irradianceLevel, 0);
                    }
                    if (o.aabb) {
                      this._uniformBuffer.updateMatrix3x3("vAABB", o.aabb.array);
                    }
                  }
                }
                if (this.lodFallOffFactor.farSubNear > 0) {
                  this._uniformBuffer.updateFloat4("vLodFallOff", this.lodFallOffFactor.near, this.lodFallOffFactor.farSubNear, this.lodFallOffFactor.radMax, this.lodFallOffFactor.iradMax);
                }
                if (this.pointsCloud) {
                  this._uniformBuffer.updateFloat("pointSize", this.pointSize);
                }
                this._uniformBuffer.updateColor4("vDiffuseColor", this._diffuseColor, this.alpha * i.visibility);
              }
              if (n.texturesEnabled) {
                if (this._diffuseTexture && t.StandardMaterial.DiffuseTextureEnabled) {
                  r.setTexture("diffuseSampler", this._diffuseTexture);
                }
                if (this._aoTexture) {
                  r.setTexture("aoSampler", this._aoTexture);
                }
                if (this._reflectivityRoughnessTexture) {
                  r.setTexture("reflectivityRoughnessSampler", this._reflectivityRoughnessTexture);
                }
                if (o && o.radianceMap) {
                  r.setTexture("radSampler", o.radianceMap);
                }
                if (this._environmentBRDFTexture) {
                  r.setTexture("environmentBrdfSampler", this._environmentBRDFTexture);
                }
              }
              t.MaterialHelper.BindClipPlane(r, n);
              var l = n._forcedViewPosition ? n._forcedViewPosition : n._mirroredCameraPosition ? n._mirroredCameraPosition : n.activeCamera.globalPosition;
              var h = n.useRightHandedSystem === (n._mirroredCameraPosition != null);
              r.setFloat4("vEyePosition", l.x, l.y, l.z, h ? -1 : 1);
            }
            if (o) {
              var c = o.getIBLData(i.uniqueId);
              var d = o.hasGroup();
              var u = d || o.aabb && o.aabb.useDyao;
              if (c.isDirty) {
                o.updateDynamicRatios(i, c);
              }
              if (d && (a || c.groupId !== this._lastBindedLPGroupId)) {
                this._lastBindedLPGroupId = c.groupId;
                var _ = o.getGroup(c.groupId).probes;
                r.setTexture("iradSampler0", _[0].texture);
                r.setTexture("iradSampler1", _[1].texture);
                r.setTexture("iradSampler4", _[4].texture);
                r.setTexture("iradSampler5", _[5].texture);
                r.setTexture("iradSampler2", _[2].texture);
                r.setTexture("iradSampler3", _[3].texture);
                r.setTexture("iradSampler6", _[6].texture);
                r.setTexture("iradSampler7", _[7].texture);
              }
              if (u) {
                r.setArray("vDynamicRatios", c.dynamicRatios);
              }
            }
            this._uniformBuffer.update();
            this._afterBind(i, this._activeEffect);
          }
        }
      };
      s.prototype.getAnimatables = function () {
        var t = [];
        if (this._diffuseTexture && this._diffuseTexture.animations && this._diffuseTexture.animations.length > 0) {
          t.push(this._diffuseTexture);
        }
        if (this._aoTexture && this._aoTexture.animations && this._aoTexture.animations.length > 0) {
          t.push(this._aoTexture);
        }
        if (this._reflectivityRoughnessTexture && this._reflectivityRoughnessTexture.animations && this._reflectivityRoughnessTexture.animations.length > 0) {
          t.push(this._reflectivityRoughnessTexture);
        }
        return t;
      };
      s.prototype.getActiveTextures = function () {
        var t = i.prototype.getActiveTextures.call(this);
        if (this._diffuseTexture) {
          t.push(this._diffuseTexture);
        }
        if (this._aoTexture) {
          t.push(this._aoTexture);
        }
        if (this._reflectivityRoughnessTexture) {
          t.push(this._reflectivityRoughnessTexture);
        }
        return t;
      };
      s.prototype.hasTexture = function (t) {
        return !!i.prototype.hasTexture.call(this, t) || this._diffuseTexture === t || this._aoTexture === t || this._reflectivityRoughnessTexture === t;
      };
      s.prototype.dispose = function (t, e) {
        if (e) {
          if (this._diffuseTexture) {
            this._diffuseTexture.dispose();
          }
          if (this._aoTexture) {
            this._aoTexture.dispose();
          }
          if (this._reflectivityRoughnessTexture) {
            this._reflectivityRoughnessTexture.dispose();
          }
          if (this._environmentBRDFTexture && this.getScene()._environmentBRDFTexture !== this._environmentBRDFTexture) {
            this._environmentBRDFTexture.dispose();
          }
        }
        this._lightProbeManager = null;
        i.prototype.dispose.call(this, t, e);
      };
      s.prototype.clone = function (t) {
        throw new Error("PcolDyIBLMaterial no clone implemented");
      };
      a([t.serializeAsTexture("diffuseTexture")], s.prototype, "_diffuseTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseTexture", undefined);
      a([t.serializeAsTexture("aoTexture")], s.prototype, "_aoTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "aoTexture", undefined);
      a([t.serializeAsTexture("reflectivityRoughnessTexture")], s.prototype, "_reflectivityRoughnessTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "reflectivityRoughnessTexture", undefined);
      a([t.serializeAsColor3("diffuseColor")], s.prototype, "_diffuseColor", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseColor", undefined);
      a([t.serializeAsColor3("reflectivity")], s.prototype, "_reflectivityColor", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "reflectivityColor", undefined);
      a([t.serialize("roughness")], s.prototype, "_roughness", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "roughness", undefined);
      a([t.serialize("toneMappingMode")], s.prototype, "_toneMappingMode", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "toneMappingMode", undefined);
      return s;
    }(t.PushMaterial);
    t.PcolDyIBLMaterial = i;
  })(s ||= {});
  r = this && this.__extends || function () {
    var t = Object.setPrototypeOf || {
      __proto__: []
    } instanceof Array && function (t, e) {
      t.__proto__ = e;
    } || function (t, e) {
      for (var i in e) {
        if (e.hasOwnProperty(i)) {
          t[i] = e[i];
        }
      }
    };
    return function (e, i) {
      function s() {
        this.constructor = e;
      }
      t(e, i);
      e.prototype = i === null ? Object.create(i) : (s.prototype = i.prototype, new s());
    };
  }();
  (function (t) {
    var e = function (e) {
      function i(i, s, n, r = 0) {
        var a = e.call(this, i) || this;
        a.coordinatesMode = t.Texture.CUBIC_MODE;
        a.isGC = false;
        a.hasAlpha = false;
        a.isCube = true;
        a.gammaSpace = false;
        a.lodGenerationScale = 1;
        a.name = s;
        a.url = n;
        a.dataIndex = r;
        a.__initInternalTexture();
        return a;
      }
      r(i, e);
      i.prototype.__initInternalTexture = function () {
        var e = this.getScene();
        if (e) {
          var i = t.PcolCubeMapDataManager.getInstance().getData(e, this.url, this.dataIndex);
          if (i) {
            var s = e.getEngine();
            this._texture = s.createRawCubeTexture(i.getFaceArray(), i.fsize, t.Engine.TEXTUREFORMAT_RGB, s.getCaps().textureFloat ? t.Engine.TEXTURETYPE_FLOAT : t.Engine.TEXTURETYPE_UNSIGNED_INT, true, false, t.Texture.TRILINEAR_SAMPLINGMODE);
            this._texture.isReady = true;
          }
        }
      };
      i.prototype.isReady = function () {
        if (!this._texture) {
          this.__initInternalTexture();
        }
        return e.prototype.isReady.call(this);
      };
      i.prototype.clone = function () {
        throw new Error("PcolHdrCubeTexture no clone implemented");
      };
      i.prototype.dispose = function () {
        if (!this.isGC) {
          this.isGC = true;
          e.prototype.dispose.call(this);
        }
      };
      return i;
    }(t.BaseTexture);
    t.PcolHdrCubeTexture = e;
  })(s ||= {});
  (function (t) {
    var e = function () {
      function t(t) {
        this._faceDatas = [];
        this.fsize = t;
        for (var e = 0; e < 6; ++e) {
          this._faceDatas[e] = new Float32Array(t * t * 3);
        }
      }
      t.prototype.getFaceData = function (t) {
        return this._faceDatas[t];
      };
      t.prototype.getFaceArray = function () {
        return this._faceDatas;
      };
      return t;
    }();
    t.PcolCubeMapData = e;
    var i = function () {
      function i() {
        this._cachedDatas = {};
        this._pendingDatas = {};
        if (i._sharedInstance) {
          throw new Error("PcolCubeMapDataManager should be singleton");
        }
      }
      i.tmpCanvas = function () {
        i._tmpCanvas ||= document.createElement("canvas");
        return i._tmpCanvas;
      };
      i.getInstance = function () {
        i._sharedInstance ||= new i();
        return i._sharedInstance;
      };
      i.prototype.getData = function (t, e, i = 0, s = false) {
        var n = this._cachedDatas[e];
        if (n) {
          if (i >= n.length || i < 0) {
            i = 0;
          }
          return n[i];
        } else {
          if (!s && !this._pendingDatas[e]) {
            this.__loadAndCache(t, e);
          }
          return null;
        }
      };
      i.prototype.getDataLen = function (t) {
        var e = this._cachedDatas[t];
        if (e) {
          return e.length;
        } else {
          return 0;
        }
      };
      i.prototype.clear = function () {
        this._cachedDatas = {};
        this._pendingDatas = {};
      };
      i.prototype.__loadAndCache = function (e, i) {
        this._pendingDatas[i] = true;
        var s = this;
        if (/\.hdr$/.test(i)) {
          t.Tools.LoadFile(i, function (t) {
            if (s._pendingDatas[i]) {
              s.__parseAndCacheHdrData(t, i);
            }
          }, undefined, e.database, true, undefined);
        } else {
          t.Tools.LoadImage(i, function (t) {
            if (s._pendingDatas[i]) {
              s.__parseAndCacheLdrData(t, i);
            }
          }, function (t, e) {
            if (t) {
              throw new Error(t);
            }
            if (e) {
              throw e;
            }
          }, e.database);
        }
      };
      i.prototype.__parseAndSaveCubeMapDatas = function (t, i, s, n, r, a, o) {
        var l = n / 6;
        var h = s / l;
        if (h < 1 || h !== Math.floor(h) || l !== Math.floor(l)) {
          throw new Error("data size error: " + t);
        }
        var c = [];
        for (var d = 0, u = h; d < u; ++d) {
          var _ = new e(l);
          for (var p = 0; p < 6; ++p) {
            var f = _.getFaceData(p);
            for (var g = 0; g < l; ++g) {
              var m = g * l;
              var y = (g + l * p) * s + d * l;
              for (var v = 0; v < l; ++v) {
                var b = m + v;
                var x = y + v;
                f[b * 3] = Math.pow(i[r * x] / a, o);
                f[b * 3 + 1] = Math.pow(i[r * x + 1] / a, o);
                f[b * 3 + 2] = Math.pow(i[r * x + 2] / a, o);
              }
            }
          }
          c[d] = _;
        }
        this._cachedDatas[t] = c;
        this._pendingDatas[t] = false;
      };
      i.prototype.__parseAndCacheHdrData = function (e, i) {
        var s = new Uint8Array(e);
        var n = t.HDRTools.RGBE_ReadHeader(s);
        var r = t.HDRTools.RGBE_ReadPixels(s, n);
        this.__parseAndSaveCubeMapDatas(i, r, n.width, n.height, 3, 1, 1);
      };
      i.prototype.__parseAndCacheLdrData = function (t, e) {
        var s = t.width;
        var n = t.height;
        var r = i.tmpCanvas();
        r.width = s;
        r.height = n;
        var a = r.getContext("2d");
        if (!a) {
          throw new Error("No canvas2D support");
        }
        a.clearRect(0, 0, s, n);
        a.drawImage(t, 0, 0);
        this.__parseAndSaveCubeMapDatas(e, a.getImageData(0, 0, s, n).data, s, n, 4, 255, 2.2);
      };
      return i;
    }();
    t.PcolCubeMapDataManager = i;
  })(s ||= {});
  r = this && this.__extends || function () {
    var t = Object.setPrototypeOf || {
      __proto__: []
    } instanceof Array && function (t, e) {
      t.__proto__ = e;
    } || function (t, e) {
      for (var i in e) {
        if (e.hasOwnProperty(i)) {
          t[i] = e[i];
        }
      }
    };
    return function (e, i) {
      function s() {
        this.constructor = e;
      }
      t(e, i);
      e.prototype = i === null ? Object.create(i) : (s.prototype = i.prototype, new s());
    };
  }();
  (function (t) {
    var e = function (t) {
      function e(e, i, s, n = null) {
        var r = t.call(this, e, i, s) || this;
        r.texture = n;
        return r;
      }
      r(e, t);
      e.prototype.dispose = function () {
        if (this.texture) {
          this.texture.dispose();
          this.texture = null;
        }
      };
      return e;
    }(t.Vector3);
    t.PcolLightProbe = e;
  })(s ||= {});
  (function (t) {
    var e = function () {
      function e(i, s) {
        this.left = null;
        this.right = null;
        this.front = null;
        this.back = null;
        this.size = new t.Vector3(0, 0, 0);
        this.id = i;
        this.probes = s;
        this.size.copyFromFloats(s[1].x - s[0].x, s[3].y - s[0].y, s[4].z - s[0].z);
        if (!e.validate(this)) {
          console.error("Invalid cube: id " + i);
          this.log();
          throw new Error("Invalid cube: id " + i);
        }
      }
      e.prototype.release = function () {
        this.probes.length = 0;
        this.left = null;
        this.right = null;
        this.front = null;
        this.back = null;
      };
      e.prototype.log = function (t = null) {
        var e;
        var i;
        var s = "";
        var n = this.probes;
        if (n) {
          if (t) {
            e = 0;
            i = t.length;
            for (; e !== i; ++e) {
              var r = t[e];
              s += r + ": " + n[r].x + "|" + n[r].y + "|" + n[r].z + "\n";
            }
          } else {
            e = 0;
            i = n.length;
            for (; e !== i; ++e) {
              s += e + ": " + n[e].x + "|" + n[e].y + "|" + n[e].z + "\n";
            }
          }
          console.log(s + "\nsize: {" + this.size.x + "," + this.size.y + "," + this.size.z + "}");
        } else {
          console.log("NO probes...");
        }
      };
      e.validate = function (t) {
        var e = t.probes;
        var i = 0.000001;
        var s = t.size;
        return !!e && !(s.x < i) && !(Math.abs(e[2].x - e[3].x - s.x) > i) && !(Math.abs(e[6].x - e[7].x - s.x) > i) && !(Math.abs(e[5].x - e[4].x - s.x) > i) && !(s.y < i) && !(Math.abs(e[2].y - e[1].y - s.y) > i) && !(Math.abs(e[6].y - e[5].y - s.y) > i) && !(Math.abs(e[7].y - e[4].y - s.y) > i) && !(s.z < i) && !(Math.abs(e[5].z - e[1].z - s.z) > i) && !(Math.abs(e[6].z - e[2].z - s.z) > i) && !(Math.abs(e[7].z - e[3].z - s.z) > i);
      };
      return e;
    }();
    t.PcolLightProbeGroupCube = e;
  })(s ||= {});
  (function (t) {
    var e = function () {
      return function (t, e, i) {
        this.array = new Float32Array(9);
        this.useDyao = false;
        this.aoCenter = 1;
        this.aoOffset = 0;
        this.aoRangeY = 0;
        this.aoRangeXZSq = 0;
        var s = this.array;
        s[0] = t[0];
        s[1] = t[1];
        s[2] = t[2];
        s[3] = e[0] - t[0];
        s[4] = e[1] - t[1];
        s[5] = e[2] - t[2];
        s[6] = i[0] - t[0];
        s[7] = i[1] - t[1];
        s[8] = i[2] - t[2];
        this.aoRangeY = s[7];
        var n = (i[0] - e[0]) * 0.5;
        var r = (i[2] - e[2]) * 0.5;
        this.aoRangeXZSq = n * n + r * r;
      };
    }();
    t.PcolLightProbeAABB = e;
    var i = function () {
      function i(i, s, n, r) {
        var a = this;
        this._isReady = false;
        this.radianceLevel = 1;
        this.radianceMap = null;
        this.irradianceLevel = 1;
        this._probes = [];
        this._groups = [];
        this._cachedIBLDatas = Object.create(null);
        this.aabb = null;
        this._id = r.id;
        this._onMeshTransformDirty = function (t) {
          a.getIBLData(t.uniqueId).isDirty = true;
        };
        this._onMeshDisposed = function (t) {
          a.deleteIBLData(t.uniqueId);
        };
        if (s && s.length) {
          this.radianceMap = new t.PcolHdrCubeTexture(i, this._id + "-r", s);
        } else {
          this.radianceMap = null;
        }
        if (r.aabbPosition && r.aabbSizeMin && r.aabbSizeMax) {
          this.aabb = new e(r.aabbPosition, r.aabbSizeMin, r.aabbSizeMax);
          if (r.aabbAO) {
            this.aabb.aoCenter = r.aabbAO[0];
            this.aabb.aoOffset = r.aabbAO[1] - r.aabbAO[0];
            this.aabb.aoRangeY = r.aabbAO[2];
            this.aabb.useDyao = true;
          }
        } else {
          this.aabb = null;
        }
        var o;
        var l = r.lpx;
        var h = r.lpy;
        var c = r.lpz;
        if (l && l.length !== 0 && h && c && c.length !== 0 && n && n.length !== 0) {
          if (h.length !== 2) {
            throw new Error("Invalid config: Length of py not 2");
          }
          var d = this._probes;
          var u = this._groups;
          for (var _ = 0, p = h.length; _ !== p; ++_) {
            var f = n[_];
            var g = 0;
            for (var m = 0, y = c.length; m !== y; ++m) {
              for (var v = 0, b = l.length; v !== b; ++v) {
                o = new t.PcolHdrCubeTexture(i, this._id + "-i" + g, f, g++);
                d.push(new t.PcolLightProbe(l[v], h[_], c[m], o));
              }
            }
          }
          var x;
          var S;
          var C;
          var I;
          var T;
          var A = l.length - 1;
          var E = c.length - 1;
          var w = l.length * c.length;
          var R = A * E;
          for (var k = 0, P = R; k !== P; ++k) {
            I = (C = (S = (x = k + Math.floor(k / A)) + 1) + A) + 1;
            T = new t.PcolLightProbeGroupCube(k, [d[x], d[S], d[S + w], d[x + w], d[C], d[I], d[I + w], d[C + w]]);
            u.push(T);
          }
          k = 0;
          P = R;
          for (; k !== P; ++k) {
            (T = u[k]).right = k - A >= 0 ? u[k - A] : null;
            T.front = k % A < A - 1 ? u[k + 1] : null;
            T.left = k + A < R ? u[k + A] : null;
            T.back = k % A > 0 ? u[k - 1] : null;
          }
        } else {
          this._probes.length = 0;
          this._groups.length = 0;
        }
      }
      Object.defineProperty(i.prototype, "id", {
        get: function () {
          return this._id;
        },
        enumerable: true,
        configurable: true
      });
      i.prototype.hasGroup = function () {
        return this._groups.length > 0;
      };
      i.prototype.getGroup = function (t) {
        return this._groups[t];
      };
      i.prototype.isReady = function () {
        if (!this._isReady) {
          if (this.radianceMap && !this.radianceMap.isReadyOrNotBlocking()) {
            return false;
          }
          var t = this._probes;
          for (var e = 0, i = t.length; e !== i; ++e) {
            var s = t[e].texture;
            if (s && !s.isReadyOrNotBlocking()) {
              return false;
            }
          }
          this._isReady = true;
        }
        return this._isReady;
      };
      i.prototype.dispose = function () {
        this._isReady = false;
        for (var t = 0, e = this._groups.length; t !== e; ++t) {
          this._groups[t].release();
        }
        t = 0;
        e = this._probes.length;
        for (; t !== e; ++t) {
          this._probes[t].dispose();
        }
        this._groups.length = 0;
        this._probes.length = 0;
        if (this.radianceMap) {
          this.radianceMap.dispose();
          this.radianceMap = null;
        }
        this._cachedIBLDatas = Object.create(null);
      };
      i.prototype.watchMesh = function (t) {
        if (!this.getIBLData(t.uniqueId, true)) {
          this.getIBLData(t.uniqueId);
          t.registerAfterWorldMatrixUpdate(this._onMeshTransformDirty);
          t.onDispose = this._onMeshDisposed;
        }
      };
      i.prototype.getIBLData = function (e, i = false) {
        var s = e + "";
        var n = this._cachedIBLDatas[s];
        if (!n && !i) {
          n = new t.PcolIBLMeshData();
          this._cachedIBLDatas[s] = n;
        }
        return n;
      };
      i.prototype.deleteIBLData = function (t) {
        var e = t + "";
        if (this._cachedIBLDatas[e]) {
          delete this._cachedIBLDatas[e];
        }
      };
      i.prototype.updateDynamicRatios = function (t, e) {
        e.isDirty = false;
        var i;
        var s;
        var n = e.dynamicRatios;
        var r = t.position;
        var a = 0;
        if (this._groups.length > 0) {
          var o;
          var l;
          var h;
          var c = 0.00001;
          var d = e.groupId !== -1 ? this._groups[e.groupId] : this._groups[0];
          i = r.x - d.probes[0].x;
          s = r.z - d.probes[0].z;
          if (i < -c) {
            while (d.back && (d = d.back, !((i = r.x - d.probes[0].x) >= -c)));
          } else {
            while (i > d.size.x + c && d.front) {
              d = d.front;
              i = r.x - d.probes[0].x;
            }
          }
          if (s < -c) {
            while (d.right && (d = d.right, !((s = r.z - d.probes[0].z) >= -c)));
          } else {
            while (s > d.size.z + c && d.left) {
              d = d.left;
              s = r.z - d.probes[0].z;
            }
          }
          e.groupId = d.id;
          i /= d.size.x;
          a = (r.y - d.probes[0].y) / d.size.y;
          s /= d.size.z;
          if (i < c) {
            i = 0;
          } else if (i > 1 - c) {
            i = 1;
          }
          if (a < c) {
            a = 0;
          } else if (a > 1 - c) {
            a = 1;
          }
          if (s < c) {
            s = 0;
          } else if (s > 1 - c) {
            s = 1;
          }
          o = 1 - i;
          l = 1 - a;
          h = 1 - s;
          n[0] = o * l * h;
          n[1] = i * l * h;
          n[4] = o * l * s;
          n[5] = i * l * s;
          if (a > c) {
            n[2] = i * a * h;
            n[3] = o * a * h;
            n[6] = i * a * s;
            n[7] = o * a * s;
          } else {
            n[2] = -1;
          }
        }
        var u = this.aabb;
        if (u && u.useDyao) {
          var _ = undefined;
          if ((a = Math.max(0, r.y - u.array[1])) < u.aoRangeY) {
            n[8] = 1 - a / u.aoRangeY;
            _ = (i = r.x - u.array[0]) * i + (s = r.z - u.array[2]) * s;
            n[8] *= u.aoCenter + u.aoOffset * Math.min(1, _ / u.aoRangeXZSq);
          } else {
            n[8] = 0;
          }
        } else {
          n[8] = 1;
        }
      };
      return i;
    }();
    t.PcolLightProbeManager = i;
  })(s ||= {});
  (function (t) {
    var e = function () {
      return function () {
        this.groupId = -1;
        this.dynamicRatios = new Float32Array(9);
        this.isDirty = false;
        this.isDirty = true;
      };
    }();
    t.PcolIBLMeshData = e;
  })(s ||= {});
}, function (t, e, i) {
  "use strict";

  const s = i(20);
  const n = i(12);
  const r = i(16).tPrecision;
  const a = n.EPSILON;
  const o = new n();
  const l = new n();
  const h = new n();
  const c = new n();
  const d = new n();
  const u = new n();
  const _ = new n();
  const p = new n();
  var f;
  var g;
  var m = [];
  t.exports = {
    initIslands: function (t, e, i, s, n) {
      var r;
      var a;
      var o;
      var l = e.groups;
      for (var h = 0, c = t.length; h !== c; ++h) {
        if ((r = t[h]).active) {
          o = s.acquire();
          for (var d = h + 1, u = c; d < u; ++d) {
            if ((a = t[d]).active) {
              o.resetWithBiBj(r, a);
              if (this.dcdSS(o)) {
                i.add(o);
                o.startResting();
                if (o.impulseTransformDirty) {
                  o.updateImpulseTransform();
                }
                o = s.acquire();
              }
            }
          }
          o.free();
          o = n.acquire();
          d = 0;
          u = l.length;
          for (; d !== u; ++d) {
            var _ = l[d].polys;
            for (var p = 0, f = _.length; p !== f; ++p) {
              o.resetWithBiBj(r, _[p]);
              if (this.dcdSP(o)) {
                i.add(o);
                o.startResting();
                if (o.impulseTransformDirty) {
                  o.updateImpulseTransform();
                }
                o = n.acquire();
              }
            }
          }
          o.free();
        }
      }
    },
    updateIslands: function (t, e) {
      var i;
      var n = t.entry;
      s.startTick("island_update");
      if (e) {
        while (n) {
          i = n.next;
          this.updateIsland(n, t);
          n = i;
        }
      } else {
        while (n) {
          i = n.next;
          if (n.needsUpdate) {
            this.updateIsland(n, t);
          }
          n = i;
        }
      }
      s.stopTick("island_update");
    },
    updateIsland: function (t, e) {
      var i = t.itemEntry;
      var s = m;
      for (t.needsUpdate = false; i;) {
        if (i.markedAsKilled) {
          s.push(i);
        } else if (i.needsUpdateResting()) {
          if (i.isSS) {
            if (!this.dcdSS(i)) {
              i.bi.predictionDirty = true;
              i.bj.predictionDirty = true;
              s.push(i);
            }
          } else if (!this.dcdSP(i)) {
            i.bi.predictionDirty = true;
            s.push(i);
          }
        }
        i = i.next;
      }
      if (s.length !== 0) {
        for (var n = 0, r = s.length; n !== r; ++n) {
          (i = s[n]).stopResting();
          e.remove(i, true);
        }
        s.length = 0;
      }
    },
    updateSSToi: function (t, e, i, s, n, r, a) {
      var o;
      var l = i.acquire();
      var h = t.uid;
      for (var c = 0, d = e.length; c !== d; ++c) {
        if (!!(o = e[c]).active && o != t && !(t.collisionGroup & o.collisionMask) && !(o.collisionGroup & t.collisionMask) && n.indexOf(o.uid) === -1 && !s.isResting(h, o.uid)) {
          if (this.ccdSS(t, o, r, l)) {
            a.add(l);
            l = i.acquire();
          }
        }
      }
      l.free();
    },
    updateSPToi: function (t, e, i, s, n) {
      var a = e.groups;
      var o = m;
      var l = Number.MAX_VALUE;
      var h = 0;
      var c = null;
      for (var d = 0, u = a.length; d !== u; ++d) {
        if ((h = this.dSPB(t, a[d], i, s, l, o)) < l) {
          l = h;
        }
      }
      var _ = o.length;
      if (_ !== 0) {
        if (l !== Number.MAX_VALUE) {
          l += r;
          for (var p = 0; p != _; ++p) {
            if ((c = o[p]).toi <= l) {
              n.add(c);
            } else {
              c.free();
            }
          }
        } else {
          p = 0;
          for (var f = o.length; p != f; ++p) {
            o[p].free();
          }
        }
        o.length = 0;
      }
    },
    dSPB: function (t, e, i, n, a, o) {
      s.startTick("dSPB");
      var l;
      var h = e.polys;
      var c = i.acquire();
      var d = r;
      var u = a + d;
      var _ = t.uid;
      for (var p = 0, f = h.length; p !== f; ++p) {
        l = h[p];
        if (!n.isResting(_, l.uid)) {
          if (this.ccdSP(t, l, u, c)) {
            o.push(c);
            if (c.toi < a) {
              u = (a = c.toi) + d;
            }
            c = i.acquire();
          }
        }
      }
      c.free();
      s.stopTick("dSPB");
      return a;
    },
    dcdSS: function (t) {
      var e = t.bi;
      var i = t.bj;
      var s = e.radius;
      var n = i.radius;
      var r = a;
      var o = e.position.distanceToSq(i.position);
      if (o - e.radiusSq - i.radiusSq - s * 2 * n > r) {
        return false;
      }
      var l = Math.sqrt(o);
      var h = u;
      if (l < a) {
        h.set(0, 1, 0);
      } else {
        h.subVectors(e.position, i.position).scale(1 / l);
      }
      t.resetRestingWithPeneNormal((l - s - n) * 0.5, h);
      return true;
    },
    dcdSP: function (t) {
      var e = t.bi;
      var i = t.bj;
      var s = e.position;
      var n = e.radius;
      var r = i.edges;
      var o = i.distanceFromPointToPlane(s);
      var l = a;
      var h = o - n;
      if (h > l || h < l - n * 2) {
        return false;
      }
      if (this.pointInPolygon(r, i.edgeXNormals, s)) {
        if (i.hasCustomNormalHandler) {
          t.resetRestingWithPeneCP(h, s);
        } else {
          t.resetRestingWithPeneNormal(h, i.normal);
        }
        return true;
      }
      var c = _;
      var d = this.closestPointOnEdges(r, s, c);
      return !(d - e.radiusSq > l) && (t.resetRestingWithPeneCP(Math.sqrt(d) - n, c), true);
    },
    ccdSS: function (t, e, i, n) {
      s.startTick("ccdSS");
      var r = d.subVectors(t.position, e.position);
      var a = o.subVectors(t.v, e.v);
      if (a.dot(r) > 0) {
        s.stopTick("ccdSS");
        return false;
      }
      s.count("nCcdSS", 1);
      var l = t.radius;
      var h = e.radius;
      var c = t.radiusSq;
      var u = e.radiusSq;
      var _ = r.lengthSq();
      var p = c + u + l * 2 * h;
      if (_ < p) {
        n.resetPendingWithToiPene(t, e, 0, (Math.sqrt(_) - l - h) * 0.5);
        s.stopTick("ccdSS");
        return true;
      }
      var f = this.pRaySphereToi(a, a.dot(a), r, _, p);
      if (f < i) {
        n.resetPendingWithToiPene(t, e, f, 0);
        s.stopTick("ccdSS");
        return true;
      } else {
        s.stopTick("ccdSS");
        return false;
      }
    },
    ccdSP: function (t, e, i, s) {
      if (t.collisionMask & e.collisionGroup) {
        return false;
      }
      if (e.bR !== 0 && !this.rayIntersect(t.position, t.v, t.vSq, e.bCenter, t.radiusSq + e.bRSq + t.radius * 2 * e.bR)) {
        return false;
      }
      var n = e.distanceFromPointToPlane(t.position);
      var r = t.radius;
      var o = a;
      if (n - r >= -o) {
        var l = t.v.dot(e.normal);
        return !(l >= 0) && this.__ccdspFar(n, t, e, l, i, s);
      }
      return n > o - r && this.__ccdspNear(n, t, e, i, s);
    },
    __ccdspFar: function (t, e, i, n, r, o) {
      s.count("nCcdSP_Far", 1);
      s.startTick("ccdSP_Far");
      var u = i.normal;
      var p = e.v;
      var f = e.position;
      var g = e.radius;
      var m = i.edges;
      var y = l.scaleVector(g, u);
      var v = (g - t) / n;
      if (v < a) {
        v = 0;
      }
      if (v > r) {
        s.stopTick("ccdSP_Far");
        return false;
      }
      var b = h.interpolate(f, p, v).sub(y);
      if (this.pointInPolygon(m, i.edgeXNormals, b)) {
        if (i.hasCustomNormalHandler) {
          o.resetPendingWithToiPeneCP(e, i, v, 0, b);
        } else {
          o.resetPendingWithToiPeneNormal(e, i, v, 0, u);
        }
        s.stopTick("ccdSP_Far");
        return true;
      }
      var x = _;
      this.closestPointOnEdges(m, b, x);
      var S = c.copyNeg(p);
      var C = d.subVectors(x, f);
      if ((v = this.pRaySphereToi(S, e.vSq, C, C.lengthSq(), e.radiusSq)) <= r && v !== Number.MAX_VALUE) {
        o.resetPendingWithToiPeneCP(e, i, v, 0, x);
        s.stopTick("ccdSP_Far");
        return true;
      } else {
        s.stopTick("ccdSP_Far");
        return false;
      }
    },
    __ccdspNear: function (t, e, i, n, r) {
      s.count("nCcdSP_Near", 1);
      s.startTick("ccdSP_Near");
      var a = e.position;
      var o = e.radius;
      var u = i.normal;
      var p = i.edges;
      var f = l.scaleVector(o, u);
      var g = h.subVectors(a, f);
      if (this.pointInPolygon(p, i.edgeXNormals, g)) {
        if (i.hasCustomNormalHandler) {
          r.resetPendingWithToiPeneCP(e, i, 0, t - o, g);
        } else {
          r.resetPendingWithToiPeneNormal(e, i, 0, t - o, u);
        }
        s.stopTick("ccdSP_Near");
        return true;
      }
      var m = _;
      this.closestPointOnEdges(p, g, m);
      var y = d.subVectors(m, a);
      var v = y.lengthSq();
      var b = e.radiusSq;
      if (v <= b) {
        r.resetPendingWithToiPeneCP(e, i, 0, Math.sqrt(v) - o, m);
        s.stopTick("ccdSP_Near");
        return true;
      }
      var x = c.copyNeg(e.v);
      var S = this.pRaySphereToi(x, e.vSq, y, v, b);
      if (S <= n && S !== Number.MAX_VALUE) {
        r.resetPendingWithToiPeneCP(e, i, S, 0, m);
        s.stopTick("ccdSP_Near");
        return true;
      } else {
        s.stopTick("ccdSP_Near");
        return false;
      }
    },
    pointInPolygon: function (t, e, i) {
      var s;
      var n;
      var r = null;
      var a = p;
      for (var o = 0, l = t.length; o !== l; ++o) {
        s = t[o];
        a.subVectors(i, s.va);
        n = e[o].dot(a);
        if (r !== null && (!(n > 0) || r !== true) && (!(n <= 0) || r !== false)) {
          return false;
        }
        if (r === null) {
          r = n > 0;
        }
      }
      return true;
    },
    rayIntersect: function (t, e, i, s, n) {
      var r = d.subVectors(t, s);
      var a = r.lengthSq() - n;
      var o = r.dot(e);
      return (!(a > 0) || !(o > 0)) && o * o - a * i >= 0;
    },
    pRaySphereToi: function (t, e, i, s, n) {
      var r = i.dot(t);
      var o = s - n;
      if (o > 0 && r > 0) {
        return Number.MAX_VALUE;
      }
      var l = e;
      var h = r * r - l * o;
      if (h <= 0) {
        return Number.MAX_VALUE;
      }
      var c = (-r - Math.sqrt(h)) / l;
      if (c < a) {
        c = 0;
      }
      return c;
    },
    closestPointOnEdges: (f = new n(), g = new n(), function (t, e, i) {
      var s = null;
      var n = f;
      var r = g;
      var a = null;
      var o = 0;
      var l = Number.MAX_VALUE;
      var h = 0;
      for (var c = 0, d = t.length; c !== d; ++c) {
        s = t[c];
        n.subVectors(e, s.va);
        if (l > (h = (a = (o = n.dot(s.vab) / s.abDotAb) <= 0 ? s.va : o >= 1 ? s.vb : r.scaleVector(o, s.vab).add(s.va)).distanceToSq(e))) {
          l = h;
          i.copy(a);
        }
      }
      return l;
    })
  };
}, function (t, e, i) {
  const s = i(12);
  const n = i(17);
  const r = i(23);
  const a = i(16);
  const o = s.EPSILON;
  const l = a.gravity;
  const h = new s();
  const c = ["uid", "active", "acc", "cdRound", "v", "vProp_dir", "vProp_sq", "vProp_dirty", "vChangedCount", "vProp0_dir", "vProp0_sq", "__vState", "__vStateDirty", "w", "wProp_sq", "wProp_dirty", "position", "orientation", "predictionDirty", "steppedLenSq", "canSleep", "asleep", "energy"];
  class d {
    get wSq() {
      if (this.wProp_dirty) {
        this.wProp_dirty = false;
        this.wProp_sq = this.w.lengthSq();
      }
      return this.wProp_sq;
    }
    get vDir() {
      if (this.vProp_dirty) {
        this.updateVProps();
      }
      return this.vProp_dir;
    }
    get vSq() {
      if (this.vProp_dirty) {
        this.updateVProps();
      }
      return this.vProp_sq;
    }
    get vState() {
      if (this.__vStateDirty) {
        this.updateVState();
      }
      return this.__vState;
    }
    constructor(t, e, i, o, h, c, u) {
      this.uid = -1;
      this.active = true;
      this.mass = t;
      this.invMass = t > 0 ? 1 / t : 0;
      this.acc = l.clone();
      this.cdRound = 0;
      this.v = new s();
      this.vProp_dir = new s();
      this.vProp_sq = 0;
      this.vProp_dirty = false;
      this.vChangedCount = 0;
      this.vProp0_dir = new s();
      this.vProp0_sq = 0;
      this.__vState = 0;
      this.__vStateDirty = false;
      this.w = new s(0, 0, 0);
      this.wProp_sq = 0;
      this.wProp_dirty = false;
      this.invInertia = new n();
      this.airAngularDamping = a.airAngularDamping;
      this.rfPower = 0;
      this.rfDir = new s(0, 0, 0);
      this.position = new s(e || 0, i || 0, o || 0);
      this.orientation = new r().setFromEuler(h || 0, c || 0, u || 0);
      this.predictionDirty = false;
      this.steppedLenSq = 0;
      this.canSleep = true;
      this.asleep = false;
      this.energy = d.minEnergy;
      this.userData = null;
      this.restitution = 0;
      this.friction = 0;
      this.peneOffset = new s(0, 0, 0);
      this.penetration = 0;
      this.serializable = true;
      this.collisionGroup = 1;
      this.collisionMask = 0;
    }
    serialize(t) {
      if (!this.serializable) {
        t.push(-1 - Math.floor(Math.random() * 10));
        return;
      }
      t.push(this.uid);
      t.push(this.active ? 1 : 0);
      if (!this.active) {
        return;
      }
      let e = c;
      for (let i = 2, s = e.length; i !== s; ++i) {
        let s = this[e[i]];
        switch (typeof s) {
          case "number":
            t.push(s);
            break;
          case "boolean":
            t.push(s ? 1 : 0);
            break;
          case "object":
            s.toArray(t, t.length);
        }
      }
    }
    deserialize(t, e) {
      if (t[e] < 0) {
        return e + 1;
      }
      if (t[e + 1] === 0) {
        this.active = false;
        return e + 2;
      }
      this.active = true;
      e += 2;
      let i = c;
      for (let s = 2, n = i.length; s !== n; ++s) {
        let n = i[s];
        switch (typeof this[n]) {
          case "number":
            this[n] = t[e++];
            break;
          case "boolean":
            this[n] = !!t[e++];
            break;
          case "object":
            e += this[n].fromArray(t, e);
        }
      }
      return e;
    }
    dispose() {
      this.acc = null;
      this.v = null;
      this.vProp_dir = null;
      this.vProp0_dir = null;
      this.w = null;
      this.invInertia = null;
      this.position = null;
      this.orientation = null;
      this.userData = null;
    }
    setSleep() {
      if (!this.asleep) {
        this.asleep = true;
        this.energy = 0;
        this.vProp0_dir.set(0, 0, 0);
        this.vProp0_sq = 0;
        this.v.set(0, 0, 0);
        this.w.set(0, 0, 0);
        this.__vStateDirty = true;
        this.vProp_dirty = true;
        this.wProp_dirty = true;
      }
    }
    wakeUp() {
      if (this.asleep) {
        this.asleep = false;
        this.energy = d.wakeUpEnergy;
      }
    }
    applyForce(t) {
      this.acc.addScaled(t, this.invMass);
      this.wakeUp();
    }
    applyForce2(t, e) {
      this.acc.addScaled(e, this.invMass * t);
      this.wakeUp();
    }
    predVelocities(t) {
      this.predictionDirty = false;
      if (!this.asleep) {
        this.v.addScaled(this.acc, t);
        if (this.rfPower !== 0) {
          let t = this.rfDir.normalize().scale(this.rfPower);
          let e = t.x >= 0 ? t.x : -t.x;
          let i = t.y >= 0 ? t.y : -t.y;
          let s = t.z >= 0 ? t.z : -t.z;
          let n = this.w;
          if (n.x > e) {
            n.x -= e;
          } else if (n.x < -e) {
            n.x += e;
          } else {
            n.x = 0;
          }
          if (n.y > i) {
            n.y -= i;
          } else if (n.y < -i) {
            n.y += i;
          } else {
            n.y = 0;
          }
          if (n.z > s) {
            n.z -= s;
          } else if (n.z < -s) {
            n.z += s;
          } else {
            n.z = 0;
          }
          this.rfPower = 0;
          t.set(0, 0, 0);
        }
        this.w.scale(this.airAngularDamping);
        this.__vStateDirty = true;
        this.vProp_dirty = true;
        this.vChangedCount++;
      }
    }
    applyImpulseAtPoint(t, e, i) {
      this.v.addScaled(t, this.invMass);
      let s = h.crossVectors(e, t);
      this.invInertia.transform(s, s);
      this.w.add(s);
      if (i > this.rfPower) {
        this.rfPower = i;
      }
      this.rfDir.add(s);
      this.__vStateDirty = true;
      this.vProp_dirty = true;
      this.wProp_dirty = true;
      this.vChangedCount++;
      this.wakeUp();
      this.canSleep = true;
    }
    step(t) {
      if (this.asleep) {
        this.steppedLenSq = 0;
        this.penetration = 0;
        return true;
      }
      this.position.addScaled(this.v, t);
      if (this.penetration !== 0) {
        this.position.add(this.peneOffset);
        this.penetration = 0;
        this.canSleep = false;
      }
      this.orientation.integrate(this.w, t);
      this.acc.copy(l);
      this.steppedLenSq = this.vSq * t;
      let e = Math.pow(d.baseSleepBias, t);
      let i = e * this.energy + (1 - e) * this.getMotion();
      if (i > d.maxEnergy) {
        i = d.maxEnergy;
      } else if (i < d.minEnergy && this.canSleep) {
        this.setSleep();
        return true;
      }
      this.energy = i;
      this.vProp0_dir.copy(this.vDir);
      this.vProp0_sq = this.vSq;
      return false;
    }
    addPeneOffset(t, e) {
      if (t < this.penetration) {
        this.penetration = t;
        this.peneOffset.copy(e);
        if (t < -0.001) {
          this.wakeUp();
        }
      }
    }
    reset(t, e, i) {
      this.position.set(t, e, i);
      this.vProp0_dir.set(0, 0, 0);
      this.vProp0_sq = 0;
      this.acc.copy(l);
      this.v.set(0, 0, 0);
      this.w.set(0, 0, 0);
      this.__vStateDirty = true;
      this.vProp_dirty = true;
      this.wProp_dirty = true;
      this.wakeUp();
    }
    updateVProps() {
      this.vProp_dirty = false;
      this.vProp_sq = this.v.lengthSq();
      let t = this.vProp_dir;
      if (this.vProp_sq < o) {
        this.vProp_sq = 0;
        t.set(0, 0, 0);
        this.v.set(0, 0, 0);
      } else {
        t.scaleVector(1 / Math.sqrt(this.vProp_sq), this.v);
      }
    }
    updateVState() {
      this.__vStateDirty = false;
      const t = d.vStates;
      let e = this.vSq;
      if (e === 0) {
        this.__vState = t.ZERO;
        return;
      } else if (e > this.vProp0_sq) {
        this.__vState = t.FASTER;
        return;
      } else {
        this.__vState = 1 - o > this.vDir.dot(this.vProp0_dir) ? t.DIR_CHANGE : t.SLOWER;
        return;
      }
    }
    getMotion() {
      return this.vSq + this.wSq;
    }
  }
  d.baseSleepBias = 0.3;
  d.minEnergy = NaN;
  d.maxEnergy = NaN;
  d.wakeUpEnergy = NaN;
  d.vStates = {
    ZERO: 0,
    SLOWER: 1,
    FASTER: 2,
    DIR_CHANGE: 3
  };
  t.exports = d;
}, function (t, e, i) {
  const s = i(35);
  const n = i(12);
  const r = i(23);
  t.exports = class extends s {
    constructor(t, e, i, s, a, o, l, h) {
      super(e, i, s, a, o, l, h);
      this.radius = t;
      this.radiusSq = t * t;
      let c = 1 / (this.mass * 0.4 * this.radiusSq);
      this.invInertia.set(c, 0, 0, 0, c, 0, 0, 0, c);
      this.states = {
        position: new n(),
        orientation: new r()
      };
    }
    getMotion() {
      return this.vSq + this.wSq * this.radiusSq;
    }
    syncStates(t) {
      let e = this.states;
      e.position.interpolate(this.position, this.v, t);
      e.orientation.integrateQuad(this.orientation, this.w, t);
    }
  };
}, function (t, e, i) {
  const s = i(22);
  const n = i(17);
  const r = i(12);
  const a = r.EPSILON;
  t.exports = class extends s {
    get armJ() {
      if (this.armDirty) {
        this.updateForceArm();
      }
      return this._armJ;
    }
    get armLenJ() {
      if (this.armDirty) {
        this.updateForceArm();
      }
      return this._armLenJ;
    }
    constructor(t, e) {
      super(t, e);
      this.isSS = true;
      this.cdRoundJ = NaN;
      this.vChangedCountJ = -1;
      this._armJ = new r(0, 0, 0);
      this._armLenJ = 0;
      this.restingCheckPosJ = new r(0, 0, 0);
      this.relVelWJ = new r();
      this.m_imp2LocVel2 = new n();
      this.normalUpdateHandler = () => {
        this.normalDirty = false;
        this._normal.subVectors(this.bi.position, this.bj.position);
        let t = this._normal.length();
        if (t < a) {
          this._normal.set(0, 1, 0);
        } else {
          this._normal.scale(1 / t);
        }
      };
      this.rollingFriction = 0;
    }
    isOutdated() {
      return this.cdRoundI !== this.bi.cdRound || this.cdRoundJ !== this.bj.cdRound || this.markedAsKilled;
    }
    startResting() {
      this.restingCheckPosJ.copy(this.bj.position);
      super.startResting();
    }
    needsUpdateResting() {
      return !this.restingCheckPosI.almostEquals(this.bi.position) || !this.restingCheckPosJ.almostEquals(this.bj.position);
    }
    resetRestingWithPeneNormal(t, e) {
      this.restingCheckPosJ.copy(this.bj.position);
      super.resetRestingWithPeneNormal(t, e);
    }
    resetPendingWithToiPene(t, e, i, s) {
      this.resetWithBiBj(t, e);
      this.toi = i;
      this._penetration = s > -a ? 0 : s;
      this.cdRoundI = t.cdRound;
      this.cdRoundJ = e.cdRound;
      this.life = 0;
      this.markNormalDirty();
    }
    stopResting() {
      this.bi.wakeUp();
      this.bj.wakeUp();
    }
    updateForceArm() {
      this.armDirty = false;
      this._armLenI = this.bi.radius;
      this._armLenJ = this.bj.radius;
      this._armI.scaleVector(-this._armLenI, this.normal);
      this._armJ.scaleVector(this._armLenJ, this.normal);
    }
    getCloseSpeed() {
      if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount || this.vChangedCountJ !== this.bj.vChangedCount) {
        this.updateRelVelocity();
      }
      return this._closeSpeed;
    }
    getRelativeVelocity() {
      if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount || this.vChangedCountJ !== this.bj.vChangedCount) {
        this.updateRelVelocity();
      }
      return this.relativeVelW;
    }
    updateRelVelocity() {
      this.vChangedCountI = this.bi.vChangedCount;
      this.vChangedCountJ = this.bj.vChangedCount;
      this.relVelDirty = false;
      this.relativeVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
      this.relativeVelW.sub(this.relVelWJ.setCrossThenAdd(this.bj.w, this.armJ, this.bj.v));
      this._closeSpeed = this.relativeVelW.dot(this.normal);
    }
    updateImpulseTransform() {
      this.impulseTransformDirty = false;
      let t = this._m_imp2LocVel;
      let e = this.skewSymmetric.setSkewSymmetric(this.armI);
      let i = this.m_imp2WorVel.copy(e);
      i.multiply(this.bi.invInertia);
      i.multiply(e);
      i.multiplyScalar(-1);
      e.setSkewSymmetric(this.armJ);
      let s = this.m_imp2LocVel2.copy(e);
      s.multiply(this.bj.invInertia);
      s.multiply(e);
      s.multiplyScalar(-1);
      i.add(s);
      t.copy(this.spaceTransformW2L);
      t.multiply(i);
      t.multiply(this.spaceTransformL2W);
      t.addToDiagonal(this.bi.invMass + this.bj.invMass);
      this._m_locVel2Imp.setInverse(t);
    }
  };
}, function (t, e, i) {
  "use strict";

  t.exports = class {
    get size() {
      return this.pool.length;
    }
    get nInUse() {
      let t = this.pool;
      let e = 0;
      for (let i = 0, s = t.length; i !== s; ++i) {
        if (t[i].inUse) {
          e++;
        }
      }
      return e;
    }
    constructor(t, e, i) {
      this.pool = [];
      for (let t = 0; t !== i; ++t) {
        this.pool[t] = new e(this, t);
      }
      this.freedIndices = new Uint16Array(i);
      this.maxFreedIndex = i - 1;
      this.freedIndex = -1;
      this.poolIndex = -1;
      this.itemClass = e;
      this.maxExpCount = Math.max(1, i);
      this.name = t;
    }
    freeIndex(t) {
      if (this.freedIndex < this.maxFreedIndex) {
        this.freedIndices[++this.freedIndex] = t;
      }
    }
    dispose() {
      let t = this.pool;
      for (let e = 0, i = t.length; e < i; ++e) {
        t[e].dispose();
      }
    }
    indexAt(t) {
      return this.pool[t];
    }
    freeAll() {
      let t = this.pool;
      for (let e = 0, i = t.length; e < i; ++e) {
        t[e].free();
      }
      this.freedIndex = -1;
      this.poolIndex = -1;
    }
    acquire() {
      let t;
      let e = this.pool;
      if (this.freedIndex !== -1) {
        t = e[this.freedIndices[this.freedIndex]];
        this.freedIndex--;
        return t.activate();
      }
      for (let i = 0, s = e.length; i !== s; ++i) {
        if (!(t = e[++this.poolIndex % s]).inUse) {
          return t.activate();
        }
      }
      let i = e.length;
      this.poolIndex = i;
      for (let t = 0, s = Math.min(this.maxExpCount, Math.floor(Math.floor(i / 3) + 1)); t < s; ++t) {
        e.push(new this.itemClass(this, e.length));
      }
      console.warn("::: POOL EXPANDED ::: " + e.length + "(" + this.name + ")");
      return e[this.poolIndex].activate();
    }
    log() {
      let t = this.pool;
      console.log("===== ObjectPool: (" + t.length + ") =====");
      for (var e = 0, i = t.length; e !== i; ++e) {
        console.log("\t>inUse: " + t[e].inUse + ": " + t[e]);
      }
      console.log("=============================================\n");
    }
  };
}, function (t, e, i) {
  "use strict";

  const s = i(94);
  const n = i(38);
  const r = i(92);
  const a = i(37);
  i(36);
  const o = i(35);
  const l = i(22);
  const h = i(91);
  const c = i(16);
  const d = i(21);
  const u = i(34);
  const _ = i(20);
  const p = i(86);
  const f = t => {};
  const g = t => {};
  t.exports = class {
    get stepSize() {
      return this._stepSize;
    }
    set stepSize(t) {
      if (this._stepSize !== t) {
        this._stepSize = t;
        o.minEnergy = Math.round(c.gravity.length() * t * (1 - Math.pow(o.baseSleepBias, t)) * 0.5 * 1000) / 1000;
        o.maxEnergy = o.minEnergy * 4.5;
        o.wakeUpEnergy = o.minEnergy * 1.4;
        l.gt.scaleVector(t * 2.3, c.gravity);
      }
    }
    get environmentReady() {
      return this._environmentReady;
    }
    get timestamp() {
      throw new Error("No more timestamp, use evolution");
    }
    get evolution() {
      return this._evolution;
    }
    constructor() {
      this.accumulator = 0;
      this.meshBody = null;
      this.balls = [];
      this.qCDSP = [];
      this.qCDSS = [];
      this.ssSkips = [];
      this.p2a = [];
      this.rechecks = [];
      this.nRechecks = 0;
      this.cActings = new s(44);
      this.cPendings = new h();
      this.spPool = new n("sp", r, 70);
      this.ssPool = new n("ss", a, 70);
      this._environmentReady = false;
      this.internalStep = this.__internalStep_error;
      this.nAwakened = 0;
      this.touchPresolveHandler = f;
      this.outOfBoundsHandler = g;
      this.useStrictMode = true;
      this.solver = d.sharedInstance;
      this.lowestBoundY = -Number.MAX_VALUE;
      this._maxSteps = 10;
      this.stepSize = 0.0167;
      this._evolution = 0;
    }
    static makeSerialData() {
      let t = Object.create(null);
      t.balls = [];
      t.mbid = "";
      t.evolution = 0;
      return t;
    }
    static copySerialDataAToB(t, e) {
      e.evolution = t.evolution;
      e.mbid = t.mbid;
      for (let i = 0, s = t.balls.length; i !== s; ++i) {
        e.balls[i] = t.balls[i];
      }
      e.balls.length = t.balls.length;
    }
    onTouchPresolve(t) {
      if (t !== undefined) {
        this.touchPresolveHandler = t;
      }
    }
    onOutOfBounds(t) {
      if (t !== undefined) {
        this.outOfBoundsHandler = t;
      }
    }
    clearCallbacks() {
      this.touchPresolveHandler = f;
      this.outOfBoundsHandler = g;
    }
    shoot(t, e) {
      this.tipContact ||= new p(0.15);
      this.tipContact.resetTip(t, e);
      this.solver.solveContact(this.tipContact);
      this.tipContact.free();
      t.wakeUp();
    }
    _breakEnvironment() {
      this._environmentReady = false;
      this.internalStep = this.__internalStep_error;
      this.cPendings.freeAll();
      this.cActings.freeAll();
      this.spPool.freeAll();
      this.ssPool.freeAll();
      this.qCDSP.length = 0;
      this.qCDSS.length = 0;
      this.ssSkips.length = 0;
      this.p2a.length = 0;
    }
    _rebuildEnvironment() {
      this._environmentReady = true;
      let t = this.balls;
      let e = this.meshBody.nPolygons;
      let i = e;
      for (let i = 0, s = t.length; i !== s; ++i) {
        t[i].uid = e++;
        c.setBallFrictionAndRestitution(t[i]);
      }
      this.cActings.resize(e, i);
      this.internalStep = this.__internalStep__;
    }
    emptyMeshBody() {
      if (this._environmentReady) {
        this._breakEnvironment();
      }
      this.meshBody = null;
    }
    emptyBalls() {
      if (this._environmentReady) {
        this._breakEnvironment();
      }
      for (let t = 0, e = this.balls.length; t !== e; ++t) {
        this.balls[t].dispose();
      }
      this.balls.length = 0;
    }
    reset() {
      let t = this.balls;
      let e = this.meshBody;
      if (this._environmentReady) {
        this.cPendings.freeAll();
        this.cActings.freeAll();
        this.spPool.freeAll();
        this.ssPool.freeAll();
        if (this.nRechecks !== 0) {
          throw new Error("logic error: nRechecks not zero when reset");
        }
      } else {
        this._rebuildEnvironment();
      }
      u.initIslands(t, e, this.cActings, this.ssPool, this.spPool);
      this._evolution++;
    }
    serialize(t) {
      if (!this._environmentReady) {
        throw new Error("serialize should be called after environmentReady");
      }
      t.balls.length = 0;
      const e = this.balls;
      for (let i = 0, s = e.length; i !== s; ++i) {
        e[i].serialize(t.balls);
      }
      t.evolution = this._evolution;
      t.mbid = this.meshBody.id;
      return t;
    }
    deserialize(t) {
      if (!this._environmentReady) {
        throw new Error("deserialize should be called after environmentReady");
      }
      if (t.mbid !== this.meshBody.id) {
        throw new Error("deserialize data error: mbid not match: " + t.mbid + ", " + this.meshBody.id);
      }
      const e = this.balls;
      this.nAwakened = 0;
      let i = 0;
      for (let s = 0, n = e.length; s !== n; ++s) {
        i = e[s].deserialize(t.balls, i);
        if (e[s].active && !e[s].asleep) {
          this.nAwakened++;
        }
      }
      this.reset();
      this._evolution = t.evolution;
    }
    addBall(t) {
      if (this._environmentReady) {
        throw new Error("addBall after environmentReady");
      }
      this.balls.push(t);
    }
    setMeshBody(t) {
      if (this._environmentReady) {
        throw new Error("setMeshBody after environmentReady");
      }
      this.meshBody = t;
      this.lowestBoundY = t.lowestPosition.y;
    }
    inactivateBall(t) {
      if (!t.active) {
        return;
      }
      let e = t.uid;
      t.active = false;
      this.cActings.removeAllContactsWithId(e);
      let i;
      let s = this.cPendings.stack;
      for (let t = 0, n = s.length; t !== n; ++t) {
        if ((i = s[t]).idi === e || i.idj === e) {
          i.markedAsKilled = true;
        }
      }
    }
    step(t) {
      _.clear();
      _.startTick("step");
      let e = this._stepSize;
      let i = this._maxSteps;
      let s = 0;
      for (this.accumulator += t; this.accumulator >= e && s < i;) {
        this.accumulator -= e;
        s++;
        this.internalStep();
      }
      if (s === 0) {
        this.nAwakened = 0;
        let t = this.balls;
        for (let e = 0, i = t.length; e !== i; ++e) {
          if (t[e].active && !t[e].asleep) {
            this.nAwakened++;
          }
        }
      }
      _.count("nSteps", s);
      _.count("nIslands", this.cActings.nIslands);
      _.count("nPendings", this.cPendings.length);
      _.count("nAwakened", this.nAwakened);
      _.stopTick("step");
      _.end();
      return s * e;
    }
    markRecheck(t) {
      this.nRechecks++;
      this.rechecks.push(t);
    }
    flushRechecks(t, e) {
      let i;
      let s = this.rechecks;
      let n = this.cPendings;
      let r = u;
      for (let a = 0, o = s.length; a !== o; ++a) {
        if ((i = s[a]).isOutdated()) {
          i.free();
        } else if (i.isSS) {
          if (!i.bi.active || !i.bj.active || t.indexOf(i.bi) !== -1 || t.indexOf(i.bj) !== -1 || i.bi.vState === 0 && i.bj.vState === 0 || !r.ccdSS(i.bi, i.bj, e, i)) {
            i.free();
            continue;
          }
          n.add(i);
        } else if (i.bi.active && i.bi.vState !== 0 && r.ccdSP(i.bi, i.bj, Number.MAX_VALUE, i)) {
          n.add(i);
        } else {
          i.free();
        }
      }
      s.length = 0;
      this.nRechecks = 0;
    }
    __internalStep_error() {
      throw new Error("Reset should be called explicitly before any simulation start");
    }
    __internalStep__() {
      let t = this.balls;
      let e = this.cActings;
      let i = this.cPendings;
      let s = u;
      let n = this.solver;
      let r = this.ssPool;
      let a = this.spPool;
      let l = this.p2a;
      let h = this.qCDSP;
      let d = this.qCDSS;
      let p = this.ssSkips;
      let f = c.islandUpdMinDisSq;
      let g = o.vStates.ZERO;
      let m = o.vStates.SLOWER;
      let y = null;
      let v = null;
      let b = this.useStrictMode;
      let x = 0;
      let S = 0;
      let C = 0;
      let I = 0;
      let T = this._stepSize;
      _.count("internalStep", 1);
      this._evolution++;
      if (b) {
        i.removeAllSS();
      } else {
        g = m;
      }
      s.updateIslands(e, true);
      for (let e = 0, i = t.length; e !== i; ++e) {
        if (t[e].active) {
          t[e].predVelocities(T);
        }
      }
      n.solveList(e, true);
      for (let e = 0, i = t.length; e !== i; ++e) {
        if ((y = t[e]).active) {
          if (y.vState > m) {
            y.cdRound++;
            h.push(y);
            d.push(y);
          } else if (y.vState > g) {
            d.push(y);
          }
        }
      }
      while (x < T || h.length) {
        S = T - x;
        C = b ? S : Number.MAX_VALUE;
        if (++I > 100) {
          throw new Error("Loop overflow: " + I);
        }
        _.count("iteration", 1);
        if (h.length !== 0) {
          for (let t = 0, n = h.length; t < n; ++t) {
            s.updateSPToi(h[t], this.meshBody, a, e, i);
          }
          h.length = 0;
        }
        if (this.nRechecks) {
          this.flushRechecks(d, C);
        }
        if (d.length !== 0) {
          for (let n = 0, a = d.length; n < a; ++n) {
            s.updateSSToi(d[n], t, r, e, p, C, i);
            p.push(d[n].uid);
          }
          d.length = 0;
          p.length = 0;
        }
        _.startTick("pending_step");
        S = i.step2(S, l);
        _.stopTick("pending_step");
        if (l.length === 0) {
          this.nAwakened = 0;
          let e = this.lowestBoundY;
          for (let i = 0, s = t.length; i !== s; ++i) {
            if (t[i].active) {
              if (!t[i].step(S)) {
                this.nAwakened++;
              }
              if (t[i].position.y < e) {
                this.inactivateBall(t[i]);
                this.outOfBoundsHandler(t[i]);
              }
            }
          }
          if (this.nAwakened === 0) {
            i.freeAll();
            this.accumulator = 0;
          }
          break;
        }
        if (S > 0) {
          x += S;
          this.nAwakened = 0;
          for (let e = 0, i = t.length; e !== i; ++e) {
            if (t[e].active && !t[e].step(S)) {
              this.nAwakened++;
            }
          }
          for (let t = 0, i = l.length; t !== i; ++t) {
            if ((v = l[t]).bi.steppedLenSq > f) {
              e.markReupdate(v.idi);
            }
            if (v.isSS && v.bj.steppedLenSq > f) {
              e.markReupdate(v.idj);
            }
          }
          s.updateIslands(e, false);
          for (let e = 0, i = t.length; e !== i; ++e) {
            if ((y = t[e]).active && y.predictionDirty) {
              t[e].predVelocities(T - x);
            }
          }
        }
        for (let t = 0, i = l.length; t !== i; ++t) {
          if (!(v = l[t]).bi.active || v.isSS && !v.bj.active) {
            v.free();
          } else if (v.life === 0) {
            e.add(v);
            v.startResting();
            this.touchPresolveHandler(v);
          } else {
            this.markRecheck(v);
          }
        }
        l.length = 0;
        n.solveList(e, false);
        for (let e = 0, s = t.length; e !== s; ++e) {
          if ((y = t[e]).active) {
            if (y.vState > m) {
              y.cdRound++;
              h.push(y);
              d.push(y);
            } else if (y.vState > g) {
              i.outdateAllSSWithId(y.uid);
              d.push(y);
            }
          }
        }
      }
    }
  };
}, function (t, e) {
  t.exports = "<section class=\"multi-section-group duo-result-box\">\n\t<section class=\"flex-section ss-xxl ali-justify s-split\">\n\t\t<div class=\"name0 bright-copy\"></div>\n\t\t<div class=\"name1 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-xl ali-justify-fixed\">\n\t\t<div class=\"pts0 label-div-250 bright-copy\"></div>\n\t\t<label class=\"dark-copy\">POINTS</label>\n\t\t<div class=\"pts1 label-div-250 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify-fixed\">\n\t\t<div class=\"brk0 label-div-150 bright-copy\"></div>\n\t\t<label class=\"dark-copy\">MAX BREAK</label>\n\t\t<div class=\"brk1 label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify-fixed\">\n\t\t<div class=\"fouls0 label-div-150 bright-copy\"></div>\n\t\t<label class=\"fouls-label dark-copy\">FOULS</label>\n\t\t<div class=\"fouls1 label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify-fixed  s-split\">\n\t\t<div class=\"accuracy0 label-div-150 bright-copy\"></div>\n\t\t<label class=\"dark-copy\">ACCURACY</label>\n\t\t<div class=\"accuracy1 label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-l-xspace ali-justify-fixed\">\n\t\t<label class=\"dark-copy\">TIME</label>\n\t\t<div class=\"time label-div-150 bright-copy\"></div>\n\t</section>\n</section>\n";
}, function (t, e) {
  t.exports = "<div class=\"score-container no-drag\">\n\t<div class=\"left\">\n\t\t<h2 class=\"head\"></h2>\n\t\t<div class=\"ball-on-icon snooker\"></div>\n\t\t<div class=\"brk-label label-div-125\">BRK</div>\n\t\t<div class=\"brk label-div-125\">999</div>\n\t\t<div class=\"pts\">999</div>\n\t</div>\n\t<div class=\"right\">\n\t\t<h2 class=\"head\"></h2>\n\t\t<div class=\"ball-on-icon snooker\"></div>\n\t\t<div class=\"brk-label label-div-125\">BRK</div>\n\t\t<div class=\"brk label-div-125\">999</div>\n\t\t<div class=\"pts\">999</div>\n\t</div>\n</div>\n\n";
}, function (t, e) {
  t.exports = "<div class=\"replay-control\">\n\t<h3 class=\"head bright-copy\">REPLAY</h3>\n\t<div class=\"pause-button sprite-button-std\"><div class=\"pause-icon sprite\"></div></div>\n\t<div class=\"play-button sprite-button-std\"><div class=\"play-icon sprite\"></div></div>\n\t<div class=\"progress-bar\"><div class=\"progress-len\"></div></div>\n\t<div class=\"shortcut-group no-drag\">\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">SPACE</span>PLAY/PAUSE</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">C</span>CAMERA</div>\n\t</div>\n\t<div class=\"close-button sprite-button-std\"><div class=\"close-icon sprite\"></div></div>\n</div>\n";
}, function (t, e) {
  t.exports = "<section class=\"multi-section-group single-result-box\">\n\t<section class=\"flex-section ss-m ali-justify\">\n\t\t<label class=\"dark-copy\">TIME</label>\n\t\t<div class=\"time label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify\">\n\t\t<label class=\"dark-copy\">POINTS</label>\n\t\t<div class=\"pts label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify\">\n\t\t<label class=\"dark-copy\">MAX BREAK</label>\n\t\t<div class=\"brk label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify\">\n\t\t<label class=\"fouls-label dark-copy\">FOULS</label>\n\t\t<div class=\"fouls label-div-150 bright-copy\"></div>\n\t</section>\n\t<section class=\"flex-section ss-m ali-justify\">\n\t\t<label class=\"dark-copy\">ACCURACY</label>\n\t\t<div class=\"accuracy label-div-150 bright-copy\"></div>\n\t</section>\n</section>\n";
}, function (t, e) {
  t.exports = "<section>\n\t<h3 class=\"subhead-section\">GENERAL</h3>\n\t<section class=\"basic-controls-img\"></section>\n</section>\n<section>\n\t<h3 class=\"subhead-section\">STANDING</h3>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>AIM</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">W</span><span class=\"ps\"> (WHEN YOUR TURN)</span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>CROUCH</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">X</span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>PLACE BALL</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">P</span><span class=\"ps\"> (WHEN BALL IN HAND)</span></div>\n\t</section>\n</section>\n<section>\n\t<h3 class=\"subhead-section\">AIMING</h3>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>SHOT</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">SPACE</span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>ADD SPIN</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb assi-key\">Alt</span><span class=\"plus-icon sprite\"></span><span class=\"m-d-i sprite\"></span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>CLEAR SPIN</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">C</span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>SET POWER</label>\n\t\t<div class=\"shortcut-item\"><span class=\"m-w-i sprite\"></span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>ELEVATION</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb assi-key\">Alt</span><span class=\"plus-icon sprite\"></span><span class=\"m-w-i sprite\"></span></div>\n\t</section>\n\t<section class=\"flex-section ss-s ali-ms46\">\n\t\t<label>STAND</label>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">S</span></div>\n\t</section>\n</section>\n\n";
}, function (t, e) {
  t.exports = "<div class=\"shortcuts-bar\">\n\t<div class=\"shortcut-group no-drag stand-group\">\n\t\t<div class=\"shortcut-item aim-key\"><span class=\"kb\">W</span>AIM</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">X</span>CROUCH</div>\n\t\t<div class=\"shortcut-item pickup-key\"><span class=\"kb\">P</span>PLACE BALL</div>\n\t</div>\n\t<div class=\"shortcut-group no-drag aim-group\">\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">S</span>STAND</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">SPACE</span>SHOT</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb assi-key\">Alt</span><span class=\"plus-icon sprite\"></span><span class=\"m-d-i sprite\"></span>ADD SPIN</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb\">C</span>CLEAR SPIN</div>\n\t\t<div class=\"shortcut-item\"><span class=\"m-w-i sprite\"></span>SET POWER</div>\n\t\t<div class=\"shortcut-item\"><span class=\"kb assi-key\">Alt</span><span class=\"plus-icon sprite\"></span><span class=\"m-w-i sprite\"></span>ELEVATION</div>\n\t</div>\n\t<a class=\"more-button\">...</a>\n</div>\n";
}, function (t, e) {
  const i = {
    joinPath: function (t, e) {
      if (t && t.length !== 0) {
        return t.replace(/\/+$/, "").concat("/" + e);
      } else {
        return e;
      }
    },
    ajaxGet: function (t, e, i) {
      if (!i) {
        i = e;
        e = null;
      }
      let s = new XMLHttpRequest();
      s.open("GET", t, true);
      let n = () => {
        if (s.readyState === XMLHttpRequest.DONE) {
          s.removeEventListener("readystatechange", n, false);
          if (s.status >= 200 && s.status < 300) {
            i(null, s.response);
          } else {
            i(new Error("Error status: " + s.status + " - Unable to load " + t));
          }
        }
      };
      s.addEventListener("readystatechange", n, false);
      if (e) {
        for (let t in e) {
          s.setRequestHeader(t, e[t]);
        }
      }
      s.send(null);
    },
    loadImg: function (t, e) {
      let i = document.createElement("img");
      i.crossOrigin = "anonymous";
      let s = () => {
        i.removeEventListener("load", s, false);
        i.removeEventListener("error", n, false);
        return e(null, i);
      };
      let n = t => {
        i.removeEventListener("load", s, false);
        i.removeEventListener("error", n, false);
        return e(t, i);
      };
      i.addEventListener("load", s, false);
      i.addEventListener("error", n, false);
      i.src = t;
      return i;
    },
    img2ImgData: function () {
      let t = null;
      return function (e) {
        t ||= document.createElement("canvas");
        t.width = e.width;
        t.height = e.height;
        const i = t.getContext("2d");
        i.drawImage(e, 0, 0);
        return i.getImageData(0, 0, e.width, e.height);
      };
    }()
  };
  t.exports = i;
}, function (t, e) {
  const i = Object.create(null);
  i.isPending = true;
  t.exports = class {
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
}, function (t, e, i) {
  const s = i(47);
  const n = i(46);
  const r = i(13);
  const a = r.exts.uv4pg;
  const o = i(25);
  t.exports = new class extends s {
    constructor(t) {
      super(t);
    }
    _loadHandler(t) {
      let e = o.rgb + t;
      n.ajaxGet(e, (e, i) => {
        if (e) {
          return this._onTaskComplete(t, s.errObj(e.message));
        }
        const l = JSON.parse(i);
        let h = new r.MeshBody(l);
        let c = h.groups;
        let d = Object.create(null);
        let u = 0;
        let _ = null;
        const p = (e, i) => {
          if (e) {
            _ = e;
            for (let t = 0, e = c.length; t !== e; ++t) {
              if (c[t].pendingImg === i) {
                delete c[t].pendingImg;
              }
            }
          } else {
            let t = n.img2ImgData(i);
            let e = a.createNTableWithImgData(t);
            for (let t = 0, s = c.length; t !== s; ++t) {
              if (c[t].pendingImg === i) {
                a.extendPolyGroup(c[t], e);
                delete c[t].pendingImg;
              }
            }
          }
          if (--u == 0) {
            if (_) {
              return this._onTaskComplete(t, s.errObj(_.message));
            } else {
              return this._onTaskComplete(t, h);
            }
          }
        };
        for (let t = 0, e = c.length; t !== e; ++t) {
          let e = l[c[t].name];
          if (e.nt) {
            var f = d[e.nt];
            if (!f) {
              f = n.loadImg(o.rgb + e.nt, p);
              d[e.nt] = f;
              u++;
            }
            c[t].pendingImg = f;
          }
        }
        if (u === 0) {
          return this._onTaskComplete(t, h);
        }
        for (let t in d) {
          d[t] = null;
        }
        d = null;
      });
    }
  }();
}, function (t, e, i) {
  const s = i(13);
  const n = s.Vec3;
  const r = s.Sphere;
  t.exports = class extends r {
    constructor(t, e, i, s, r, a, o) {
      super(e, i, 0, 0, 0, 0, 0, 0);
      this.number = t;
      this.spot = new n(s, r, a);
      this.index = o;
    }
  };
}, function (t, e, i) {
  const s = i(14);
  const n = i(28);
  const r = i(27);
  const a = i(26);
  const o = i(49);
  const l = i(29);
  const h = i(13).Vec3.EPSILON;
  const c = i(19);
  t.exports = class extends s {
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
}, function (t, e, i) {
  const s = i(13).Vec3;
  const n = i(18);
  t.exports = class extends n {
    get radius() {
      return this._radius;
    }
    get center() {
      return this._center;
    }
    get arcDir() {
      return this._arcDir;
    }
    get geoCenter() {
      this._geoCenter ||= this._center.clone().addScaled(this._arcDir, this._radius * 0.5);
      return this._geoCenter;
    }
    get diameterDir() {
      return this._diameterDir;
    }
    get diameterA() {
      return this._diameterA;
    }
    get diameterB() {
      return this._diameterB;
    }
    constructor() {
      super();
      this._center = new s();
      this._radius = 0;
      this._arcDir = new s();
      this._diameterA = new s();
      this._diameterB = new s();
      this._diameterDir = new s();
      this._geoCenter = null;
    }
    resetWithCenterTopNormal(t, e, i, s, n, r, a) {
      this._center.set(t, e, i);
      this.setWithPointNormal(this._center, a);
      this._arcDir.set(s, n, r).sub(this._center);
      this._radius = this._arcDir.length();
      this._arcDir.normalize();
      this._diameterDir.crossVectors(a, this._arcDir).normalize();
      this._diameterA.interpolate(this._center, this._diameterDir, -this._radius);
      this._diameterB.interpolate(this._center, this._diameterDir, this._radius);
      this._geoCenter = null;
    }
    projectionInside(t, e, i) {
      if (n.TmpV.set(t, e, i).sub(this._center).dot(this._arcDir) < 0) {
        return false;
      }
      let s = n.TmpV.set(t, e, i);
      let r = this.signedDistance(s);
      return s.addScaled(this.normal, -r).distanceToSq(this._center) <= this._radius * this._radius;
    }
    toString() {
      return "{c: " + this._center.toString() + ", n: " + this.normal.toString() + ", radius: " + this._radius + "}";
    }
  };
}, function (t, e, i) {
  const s = i(18);
  const n = i(13).Vec3;
  t.exports = class extends s {
    get geoCenter() {
      if (!this._geoCenter) {
        const t = this._ps.length;
        if (t === 0) {
          return null;
        }
        let e = new n();
        for (let i = 0, s = t; i !== s; ++i) {
          e.add(this._ps[i]);
        }
        this._geoCenter = e.scale(1 / t);
      }
      return this._geoCenter;
    }
    constructor() {
      super();
      this._ps = [];
      this._edgeXNormals = [];
      this._geoCenter = null;
    }
    resetWithAtomPolygon(t) {
      const e = t.edges;
      for (let t = 0, i = e.length; t !== i; ++t) {
        let i = this._ps[t];
        if (i) {
          i.copy(e[t].va);
        } else {
          this._ps[t] = e[t].va.clone();
        }
      }
      this._ps.length = e.length;
      if (this._ps.length < 3) {
        throw new Error("err polygon3d, ps count < 3: \"" + this._ps.length + "\"");
      }
      this.setWithPointNormal(this._ps[0], t.normal);
      for (let e = 0, i = t.edgeXNormals.length; e !== i; ++e) {
        if (this._edgeXNormals[e]) {
          this._edgeXNormals[e].copy(t.edgeXNormals[e]);
        } else {
          this._edgeXNormals[e] = t.edgeXNormals[e].clone();
        }
      }
      this._edgeXNormals.length = t.edgeXNormals.length;
      this._geoCenter = null;
    }
    projectionInside(t, e, i) {
      const n = this._ps;
      const r = this._edgeXNormals;
      let a;
      let o = null;
      let l = s.TmpV;
      for (var h = 0, c = n.length; h !== c; ++h) {
        l.set(t, e, i).sub(n[h]);
        a = r[h].dot(l);
        if (o !== null && (!(a > 0) || o !== true) && (!(a <= 0) || o !== false)) {
          return false;
        }
        if (o === null) {
          o = a > 0;
        }
      }
      return true;
    }
  };
}, function (t, e, i) {
  const s = i(14);
  const n = i(52);
  const r = 65535;
  t.exports = class extends s {
    get validRegionGeoCenter() {
      return this._playArea.geoCenter;
    }
    get sysReservedBallOn() {
      return r;
    }
    constructor() {
      super();
      this._sceneId = "";
      this._playArea = new n();
    }
    syncAreaWithSimulator(t) {
      if (this._sceneId !== t.sceneId) {
        this._sceneId = t.sceneId;
        this._playArea.resetWithAtomPolygon(t.ground);
      }
    }
    intersectionRayValidRegionPlane(t, e, i) {
      return this._playArea.intersectionWithRay(t, e, i, 10);
    }
    projectionInSideValidRegion(t, e, i) {
      return this.projectionOnTable(t, e, i);
    }
    projectionOnTable(t, e, i) {
      return this._playArea.projectionInside(t, e, i);
    }
    resetGContext(t) {
      t.inHand = 2;
      t.ballOn = 0;
      throw new Error("Override me!");
    }
    checkResult(t, e, i) {
      throw new Error("Override me!" + t + e + i);
    }
  };
}, function (t, e, i) {
  const s = i(30).FoulCode;
  const n = i(53);
  const r = i(29);
  const a = i(51);
  const o = i(32);
  const l = i(13).Vec3;
  const h = Object.create(null);
  h.RED = 2;
  h.YELLOW = 4;
  h.BLACK = 128;
  h.COLOR_ALL = 252;
  t.exports = class extends n {
    get validRegionGeoCenter() {
      return this._dArea.geoCenter;
    }
    constructor() {
      super();
      this._dArea = new a();
      this._tmpArray = [];
      this._tmpOccupiedSpots = [];
      this._tmpSections = [];
      this._tmpA = new l();
      this._tmpB = new l();
      this._respotColorBallsSortHandler = (t, e) => t.number - e.number;
    }
    syncAreaWithSimulator(t) {
      if (this._sceneId !== t.sceneId) {
        this._sceneId = t.sceneId;
        const e = r[this._sceneId].dArea;
        const i = t.ground;
        this._playArea.resetWithAtomPolygon(i);
        this._dArea.resetWithCenterTopNormal(e.cx, i.centerPosition.y, e.cz, e.sx, i.centerPosition.y, e.sz, i.normal);
      }
    }
    intersectionRayValidRegionPlane(t, e, i) {
      return this._dArea.intersectionWithRay(t, e, i, 10);
    }
    projectionInSideValidRegion(t, e, i) {
      return this._dArea.projectionInside(t, e, i);
    }
    resetGContext(t) {
      t.inHand = 2;
      t.ballOn = h.RED;
    }
    checkResult(t, e, i) {
      const n = e.result;
      i.score = 0;
      i.foulCode = 0;
      let r = 0;
      let a = e.getBallAtIndex(n.firstKissIndex).number;
      if (t.ballOn === this.sysReservedBallOn) {
        this._liveRespot(n.pottedIndices, n.outOfBoundsIndices, e);
        t.inHand = 1;
        return;
      }
      let o = 0;
      let l = 0;
      if (t.ballOn === h.COLOR_ALL) {
        if (a <= 1) {
          i.foulCode |= a === 0 ? s.MISS_TARGET : s.ILLEGAL_FIRST_HIT;
          o = -7;
        } else {
          l = a;
        }
      } else if (Math.pow(2, a) !== t.ballOn) {
        i.foulCode |= a === 0 ? s.MISS_TARGET : s.ILLEGAL_FIRST_HIT;
        o = Math.min(-a, -Math.log2(t.ballOn), -4);
      } else {
        l = a;
      }
      let c = n.outOfBoundsIndices;
      let d = 0;
      for (let t = 0, n = c.length; t !== n; ++t) {
        let n = e.getBallAtIndex(c[t]).number;
        d = Math.min(d, -n, -l, -4);
        i.foulCode |= s.OFF_TABLE;
      }
      let u = n.pottedIndices;
      let _ = 0;
      for (let t = 0, n = u.length; t !== n; ++t) {
        let n = e.getBallAtIndex(u[t]).number;
        if (n !== 0 && n === l) {
          r += n;
        } else {
          _ = Math.min(_, -n, -l, -4);
          i.foulCode |= n === 0 ? s.POTTING_CUE_BALL : s.ILLEGAL_POTTING;
        }
      }
      let p = Math.min(o, d, _);
      i.score = p === 0 ? r : p;
      t.inHand = 0;
      if (t.ballOn === h.BLACK && i.score !== 0) {
        t.ballOn = 0;
      } else {
        if (i.score <= 0 || t.ballOn === h.RED || t.ballOn === h.COLOR_ALL) {
          if (!e.getBallAtIndex(0).active) {
            t.inHand = 2;
          }
          this._liveRespot(n.pottedIndices, n.outOfBoundsIndices, e);
        }
        if (i.score > 0) {
          if (t.ballOn === h.RED) {
            t.ballOn = h.COLOR_ALL;
          } else if (t.ballOn === h.COLOR_ALL) {
            t.ballOn = this._nActiveReds(e) === 0 ? h.YELLOW : h.RED;
          } else {
            t.ballOn = t.ballOn << 1;
          }
        } else if (t.ballOn === h.RED || t.ballOn === h.COLOR_ALL) {
          t.ballOn = this._nActiveReds(e) === 0 ? h.YELLOW : h.RED;
        }
      }
    }
    _liveRespot(t, e, i) {
      const s = this._tmpArray;
      let n;
      let r = false;
      for (let e = 0, a = t.length; e !== a; ++e) {
        if ((n = i.getBallAtIndex(t[e])).number > 1) {
          s.push(n);
        } else if (n.number === 0) {
          r = true;
        }
      }
      for (let t = 0, a = e.length; t !== a; ++t) {
        if ((n = i.getBallAtIndex(e[t])).number > 1) {
          s.push(n);
        } else if (n.number === 0) {
          r = true;
        }
      }
      if (s.length !== 0) {
        this._liveRespotColorBalls(s, i);
        s.length = 0;
      }
      if (r) {
        this._liveRespotCueBall(i);
      }
    }
    _nActiveReds(t) {
      const e = t.getBalls();
      let i = 0;
      for (let t = 0, s = e.length; t !== s; ++t) {
        if (e[t].number === 1 && e[t].active) {
          i++;
        }
      }
      return i;
    }
    _liveRespotColorBalls(t, e) {
      const i = e.ballRadius * 1.05;
      const s = this._tmpOccupiedSpots;
      let n;
      s.length = 0;
      for (let r = t.length - 1; r >= 0; --r) {
        n = t[r];
        if (!e.touchBalls(n.index, n.spot, i)) {
          t.splice(r, 1);
          e.respotIndexDefault(n.index);
        }
        s[n.number] = 1;
      }
      if (t.length === 0) {
        return;
      }
      t.sort(this._respotColorBallsSortHandler);
      let r = e.getBalls();
      for (let a = r.length - 1; a >= 0 && !((n = r[a]).number < 2); --a) {
        let r = t[t.length - 1].index;
        if (!s[n.number] && !e.touchBalls(r, n.spot, i) && (e.resetBallPosition(t.pop(), n.spot), t.length === 0)) {
          return;
        }
      }
      let a = e.ground;
      let h = this._tmpA;
      let c = this._tmpB;
      let d = this._tmpSections;
      let u = l.UNIT_Z;
      for (let s = t.length - 1; s >= 0; --s) {
        let l = (n = t[s]).spot;
        h.set(a.centerPosition.x - a.size.x / 2 + i, l.y, l.z);
        c.set(a.centerPosition.x + a.size.x / 2 - i, l.y, l.z);
        let _ = 10;
        while (_ > 0 && !o.sectionsBallsAB(r, n, i, h, c, d, u)) {
          h.addScaled(u, d[0]);
          c.addScaled(u, d[0]);
          _--;
        }
        if (_ > 0) {
          let t = o.findClosestTInSections(l.x - h.x, d);
          e.resetBallXYZ(n, h.x + t, h.y, h.z);
        } else {
          e.resetBallPosition(n, n.spot);
        }
      }
    }
    _liveRespotCueBall(t) {
      const e = t.ballRadius * 1.05;
      const i = t.getBallAtIndex(0);
      if (!t.touchBalls(0, i.spot, e)) {
        return t.respotIndexDefault(0);
      }
      let s = t.getBalls();
      let n = this._dArea;
      let r = this._tmpA.copy(n.diameterA);
      let a = this._tmpB.copy(n.diameterB);
      let l = this._tmpSections;
      let h = 0;
      let c = n.radius;
      r.y = i.spot.y;
      a.y = i.spot.y;
      while (!o.sectionsBallsAB(s, i, e, r, a, l, n.arcDir)) {
        if ((h += l[0]) > c) {
          t.respotIndexDefault(0);
          return;
        }
        let e = c - Math.sqrt(c * c - h * h);
        r.addScaled(n.arcDir, l[0]).addScaled(n.diameterDir, e);
        a.addScaled(n.arcDir, l[0]).addScaled(n.diameterDir, -e);
      }
      let d = o.findCenterOfLongestInSections(l);
      t.resetBallPosition(i, r.addScaled(n.diameterDir, d));
    }
  };
}, function (t, e, i) {
  const s = Object.create(null);
  s["std-sno"] = i(54);
  const n = Object.create(null);
  t.exports = {
    getInstance(t) {
      let e = n[t];
      if (e !== undefined) {
        return e;
      }
      const i = s[t];
      if (i !== undefined) {
        e = new i();
        n[t] = e;
        return e;
      }
      throw new Error("Ref not found: \"" + t + "\"");
    }
  };
}, function (t, e) {
  t.exports = "<section>\n\t<div>CREATED BY</div>\n\t<div class=\"author\">\n\t\t<a class=\"name\" href=\"http://www.heyzxz.me\" target=\"_blank\">ZHENGXI ZHANG</a>\n\t</div>\n\t<div class=\"label-value-v\">\n\t\t<div class=\"label\">THIS GAME IS POWERED BY</div>\n\t\t<div class=\"value logo-container\">\n\t\t\t<a href=\"https://www.babylonjs.com/\" target=\"_blank\"><div class=\"bjs-logo\"></div></a>\n\t\t</div>\n\t</div>\n\t<p class=\"para-copy\">FOR MORE INFORMATIONS AND BUG REPORT, PLEASE <a href=\"https://github.com/heyzxz/all-about-pcol\" target=\"_blank\">SEE HERE.</a></p>\n</section>\n";
}, function (t, e) {
  t.exports = "<section class=\"difficulty-item clickable-section\">\n\t<div class=\"ai-name label-div-420\"></div>\n\t<div class=\"diff-label\">\n\t\t<div class=\"diff-dots\"></div>\n\t\t<h3 class=\"diff-desp\"></h3>\n\t</div>\n</section>\n";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/1d7af82a4bcfa1d965e85bf46a90bb29.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/fea245db64f3c20d58337e086797b65a.png";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/3427c4cbb59a2e2ab0efe1f0ecc91863.babylon";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/1a2152a3740bde223ab5523cc9458021.png";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/50bfb6586540c6eca915efab8949b3fc.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/413ac7b2bf52ce05e45f4f6d8497a651.babylon";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/0b8abbd09ae011d71d4558e0d30e0c85.png";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/fab6def1bc4a56974cd45ffc0be44b25.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/912c4020723463fc80e708a4ed8356cf.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/49d071e163c3ec19a212dd057dad38a1.hdr";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/d6e4cbeb6e1babc3e26cb444422bed49.png";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/5401661d949732feeeb754ef7f93f5be.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/f04dbae40e7d593c7914bf51880dfe87.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/19cfc57b94b49b3ebac00319a7b7a0f0.hdr";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/819e348970711b27f3ad5f5ffeeac62e.hdr";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/154a31248c69da93379562cbf6763238.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/1d6ef5b7e6c568c14684b0458ea0f5f4.png";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/d9ffaafe595fd0df1c3eb7f32b7ece5a.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/dbbde6970d29f635825a2403197b8699.jpg";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/b5198a9d33ee6ddd70a2b62c32cbc866.hdr";
}, function (t, e, i) {
  t.exports = i.p + "pcol_1_0_0/bccbcdf0859ab8fd3ba7f7adac09c284.png";
}, function (t, e, i) {
  const s = i(11);
  var n;
  var r = this && this.__extends || (n = Object.setPrototypeOf || {
    __proto__: []
  } instanceof Array && function (t, e) {
    t.__proto__ = e;
  } || function (t, e) {
    for (var i in e) {
      if (e.hasOwnProperty(i)) {
        t[i] = e[i];
      }
    }
  }, function (t, e) {
    function i() {
      this.constructor = t;
    }
    n(t, e);
    t.prototype = e === null ? Object.create(e) : (i.prototype = e.prototype, new i());
  });
  var a = this && this.__decorate || function (t, e, i, s) {
    var n;
    var r = arguments.length;
    var a = r < 3 ? e : s === null ? s = Object.getOwnPropertyDescriptor(e, i) : s;
    if (typeof Reflect == "object" && typeof Reflect.decorate == "function") {
      a = Reflect.decorate(t, e, i, s);
    } else {
      for (var o = t.length - 1; o >= 0; o--) {
        if (n = t[o]) {
          a = (r < 3 ? n(a) : r > 3 ? n(e, i, a) : n(e, i)) || a;
        }
      }
    }
    if (r > 3 && a) {
      Object.defineProperty(e, i, a);
    }
    return a;
  };
  (function (t) {
    var e = function (t) {
      function e() {
        var e = t.call(this) || this;
        e.MAINUV1 = false;
        e.MAINUV2 = false;
        e.CHAOTIC = false;
        e.CHAOTICDIRECTUV = 0;
        e.DIFFUSEBASE = false;
        e.DIFFUSEBASEDIRECTUV = 0;
        e.DIFFUSEOVERLAY = false;
        e.DIFFUSEOVERLAYDIRECTUV = 0;
        e.LIGHTMAP = false;
        e.LIGHTMAPDIRECTUV = 0;
        e.TONEMAPPINGMODE = 0;
        e.CLIPPLANE = false;
        e.ALPHATEST = false;
        e.DEPTHPREPASS = false;
        e.POINTSIZE = false;
        e.NORMAL = false;
        e.UV1 = false;
        e.UV2 = false;
        e.VERTEXCOLOR = false;
        e.VERTEXALPHA = false;
        e.INSTANCES = false;
        e.PBR = true;
        e.USEPHYSICALLIGHTFALLOFF = true;
        e.rebuild();
        return e;
      }
      r(e, t);
      e.prototype.reset = function () {
        t.prototype.reset.call(this);
        this.PBR = true;
        this.USEPHYSICALLIGHTFALLOFF = true;
      };
      return e;
    }(t.MaterialDefines);
    var i = function (i) {
      function s(e, s) {
        var n = i.call(this, e, s) || this;
        n.diffuseColor = new t.Color3(1, 1, 1);
        n.reflectivityColor = new t.Color3(0.04, 0.04, 0.04);
        n._disableLighting = false;
        n._maxSimultaneousLights = 4;
        n._toneMappingMode = 2;
        return n;
      }
      r(s, i);
      s.prototype.getClassName = function () {
        return "PcolCarpetMaterial";
      };
      s.prototype.needAlphaBlending = function () {
        return this.alpha < 1;
      };
      s.prototype.needAlphaTesting = function () {
        return false;
      };
      s.prototype.getAlphaTestTexture = function () {
        return null;
      };
      s.prototype.isReadyForSubMesh = function (i, s, n) {
        if (s.effect && this.isFrozen && this._wasPreviouslyReady) {
          return true;
        }
        s._materialDefines ||= new e();
        var r = this.getScene();
        var a = s._materialDefines;
        if (!this.checkReadyOnEveryCall && s.effect && a._renderId === r.getRenderId()) {
          return true;
        }
        var o = r.getEngine();
        a._needNormals = t.MaterialHelper.PrepareDefinesForLights(r, i, a, true, this._maxSimultaneousLights, this._disableLighting);
        if (a._areTexturesDirty) {
          a._needUVs = false;
          a.MAINUV1 = false;
          a.MAINUV2 = false;
          if (r.texturesEnabled) {
            if (this._chaoticTexture) {
              if (!this._chaoticTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._chaoticTexture, a, "CHAOTIC");
            } else {
              a.CHAOTIC = false;
            }
            if (this._diffuseBaseTexture) {
              if (!this._diffuseBaseTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._diffuseBaseTexture, a, "DIFFUSEBASE");
            } else {
              a.DIFFUSEBASE = false;
            }
            if (this._diffuseOverlayTexture) {
              if (!this._diffuseOverlayTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._diffuseOverlayTexture, a, "DIFFUSEOVERLAY");
            } else {
              a.DIFFUSEOVERLAY = false;
            }
            if (this._lightmapTexture) {
              if (!this._lightmapTexture.isReadyOrNotBlocking()) {
                return false;
              }
              t.MaterialHelper.PrepareDefinesForMergedUV(this._lightmapTexture, a, "LIGHTMAP");
            } else {
              a.LIGHTMAP = false;
            }
          } else {
            a.CHAOTIC = false;
            a.DIFFUSEBASE = false;
            a.DIFFUSEOVERLAY = false;
            a.LIGHTMAP = false;
          }
          a.TONEMAPPINGMODE = this._toneMappingMode;
        }
        if (a._areMiscDirty) {
          a.POINTSIZE = this.pointsCloud || r.forcePointsCloud;
        }
        t.MaterialHelper.PrepareDefinesForAttributes(i, a, true, false, false);
        t.MaterialHelper.PrepareDefinesForFrameBoundValues(r, o, a, !!n);
        if (a.isDirty) {
          a.markAsProcessed();
          r.resetCachedMaterial();
          var l = new t.EffectFallbacks();
          t.MaterialHelper.HandleFallbacksForShadows(a, l, this.maxSimultaneousLights);
          var h = [t.VertexBuffer.PositionKind];
          if (a.NORMAL) {
            h.push(t.VertexBuffer.NormalKind);
          }
          if (a.UV1) {
            h.push(t.VertexBuffer.UVKind);
          }
          if (a.UV2) {
            h.push(t.VertexBuffer.UV2Kind);
          }
          if (a.VERTEXCOLOR) {
            h.push(t.VertexBuffer.ColorKind);
          }
          t.MaterialHelper.PrepareAttributesForInstances(h, a);
          var c = ["world", "view", "viewProjection", "vEyePosition", "vLightsType", "vDiffuseColor", "vReflectivityColor", "vFogInfos", "vFogColor", "pointSize", "vChaoticInfos", "vDiffuseBaseInfos", "vDiffuseOverlayInfos", "vLightmapInfos", "vClipPlane", "chaoticMatrix", "diffuseBaseMatrix", "diffuseOverlayMatrix", "lightmapMatrix"];
          var d = ["chaoticSampler", "diffuseBaseSampler", "diffuseOverlaySampler", "lightmapSampler"];
          var u = ["Material", "Scene"];
          t.MaterialHelper.PrepareUniformsAndSamplersList({
            uniformsNames: c,
            uniformBuffersNames: u,
            samplers: d,
            defines: a,
            maxSimultaneousLights: this.maxSimultaneousLights
          });
          var _ = a.toString();
          s.setEffect(r.getEngine().createEffect("pcolCarpet", {
            attributes: h,
            uniformsNames: c,
            uniformBuffersNames: u,
            samplers: d,
            defines: _,
            fallbacks: l,
            onCompiled: this.onCompiled,
            onError: this.onError,
            indexParameters: {
              maxSimultaneousLights: this._maxSimultaneousLights
            }
          }, o), a);
          this.buildUniformLayout();
        }
        return !!s.effect && !!s.effect.isReady() && (a._renderId = r.getRenderId(), this._wasPreviouslyReady = true, true);
      };
      s.prototype.buildUniformLayout = function () {
        this._uniformBuffer.addUniform("vChaoticInfos", 2);
        this._uniformBuffer.addUniform("vDiffuseBaseInfos", 2);
        this._uniformBuffer.addUniform("vDiffuseOverlayInfos", 2);
        this._uniformBuffer.addUniform("vLightmapInfos", 2);
        this._uniformBuffer.addUniform("chaoticMatrix", 16);
        this._uniformBuffer.addUniform("diffuseBaseMatrix", 16);
        this._uniformBuffer.addUniform("diffuseOverlayMatrix", 16);
        this._uniformBuffer.addUniform("lightmapMatrix", 16);
        this._uniformBuffer.addUniform("vDiffuseColor", 4);
        this._uniformBuffer.addUniform("vReflectivityColor", 3);
        this._uniformBuffer.addUniform("pointSize", 1);
        this._uniformBuffer.create();
      };
      s.prototype.bindForSubMesh = function (e, i, s) {
        var n = this.getScene();
        var r = s._materialDefines;
        if (r) {
          var a = s.effect;
          if (a) {
            this._activeEffect = a;
            this.bindOnlyWorldMatrix(e);
            var o = this._mustRebind(n, a, i.visibility);
            if (o) {
              this._uniformBuffer.bindToEffect(a, "Material");
              this.bindViewProjection(a);
              if (!this._uniformBuffer.useUbo || !this.isFrozen || !this._uniformBuffer.isSync) {
                if (n.texturesEnabled) {
                  if (this._chaoticTexture) {
                    this._uniformBuffer.updateFloat2("vChaoticInfos", this._chaoticTexture.coordinatesIndex, this._chaoticTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._chaoticTexture, this._uniformBuffer, "chaotic");
                  }
                  if (this._diffuseBaseTexture) {
                    this._uniformBuffer.updateFloat2("vDiffuseBaseInfos", this._diffuseBaseTexture.coordinatesIndex, this._diffuseBaseTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._diffuseBaseTexture, this._uniformBuffer, "diffuseBase");
                  }
                  if (this._diffuseOverlayTexture) {
                    this._uniformBuffer.updateFloat2("vDiffuseOverlayInfos", this._diffuseOverlayTexture.coordinatesIndex, this._diffuseOverlayTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._diffuseOverlayTexture, this._uniformBuffer, "diffuseOverlay");
                  }
                  if (this._lightmapTexture) {
                    this._uniformBuffer.updateFloat2("vLightmapInfos", this._lightmapTexture.coordinatesIndex, this._lightmapTexture.level);
                    t.MaterialHelper.BindTextureMatrix(this._lightmapTexture, this._uniformBuffer, "lightmap");
                  }
                }
                if (this.pointsCloud) {
                  this._uniformBuffer.updateFloat("pointSize", this.pointSize);
                }
                this._uniformBuffer.updateColor4("vDiffuseColor", this.diffuseColor, this.alpha * i.visibility);
                this._uniformBuffer.updateColor3("vReflectivityColor", this.reflectivityColor);
              }
              if (n.texturesEnabled) {
                if (this._chaoticTexture) {
                  a.setTexture("chaoticSampler", this._chaoticTexture);
                }
                if (this._diffuseBaseTexture) {
                  a.setTexture("diffuseBaseSampler", this._diffuseBaseTexture);
                }
                if (this._diffuseOverlayTexture) {
                  a.setTexture("diffuseOverlaySampler", this._diffuseOverlayTexture);
                }
                if (this._lightmapTexture) {
                  a.setTexture("lightmapSampler", this._lightmapTexture);
                }
              }
              t.MaterialHelper.BindClipPlane(a, n);
              var l = n._forcedViewPosition ? n._forcedViewPosition : n._mirroredCameraPosition ? n._mirroredCameraPosition : n.activeCamera.globalPosition;
              var h = n.useRightHandedSystem === (n._mirroredCameraPosition != null);
              a.setFloat4("vEyePosition", l.x, l.y, l.z, h ? -1 : 1);
            }
            if (!!o || !this.isFrozen) {
              if (n.lightsEnabled && !this._disableLighting) {
                t.MaterialHelper.BindLights(n, i, a, r, this._maxSimultaneousLights);
              }
            }
            this._uniformBuffer.update();
            this._afterBind(i, this._activeEffect);
          }
        }
      };
      s.prototype.getAnimatables = function () {
        var t = [];
        if (this._chaoticTexture && this._chaoticTexture.animations && this._chaoticTexture.animations.length > 0) {
          t.push(this._chaoticTexture);
        }
        if (this._diffuseBaseTexture && this._diffuseBaseTexture.animations && this._diffuseBaseTexture.animations.length > 0) {
          t.push(this._diffuseBaseTexture);
        }
        if (this._diffuseOverlayTexture && this._diffuseOverlayTexture.animations && this._diffuseOverlayTexture.animations.length > 0) {
          t.push(this._diffuseOverlayTexture);
        }
        if (this._lightmapTexture && this._lightmapTexture.animations && this._lightmapTexture.animations.length > 0) {
          t.push(this._lightmapTexture);
        }
        return t;
      };
      s.prototype.getActiveTextures = function () {
        var t = i.prototype.getActiveTextures.call(this);
        if (this._chaoticTexture) {
          t.push(this._chaoticTexture);
        }
        if (this._diffuseBaseTexture) {
          t.push(this._diffuseBaseTexture);
        }
        if (this._diffuseOverlayTexture) {
          t.push(this._diffuseOverlayTexture);
        }
        if (this._lightmapTexture) {
          t.push(this._lightmapTexture);
        }
        return t;
      };
      s.prototype.hasTexture = function (t) {
        return !!i.prototype.hasTexture.call(this, t) || this._chaoticTexture === t || this._diffuseBaseTexture === t || this._diffuseOverlayTexture === t || this._lightmapTexture === t;
      };
      s.prototype.dispose = function (t, e) {
        if (e) {
          if (this._chaoticTexture) {
            this._chaoticTexture.dispose();
          }
          if (this._diffuseBaseTexture) {
            this._diffuseBaseTexture.dispose();
          }
          if (this._diffuseOverlayTexture) {
            this._diffuseOverlayTexture.dispose();
          }
          if (this._lightmapTexture) {
            this._lightmapTexture.dispose();
          }
        }
        i.prototype.dispose.call(this, t, e);
      };
      s.prototype.clone = function (e) {
        var i = this;
        var n = t.SerializationHelper.Clone(function () {
          return new s(e, i.getScene());
        }, this);
        n.name = e;
        n.id = e;
        return n;
      };
      s.prototype.serialize = function () {
        return t.SerializationHelper.Serialize(this);
      };
      s.Parse = function (e, i, n) {
        return t.SerializationHelper.Parse(function () {
          return new s(e.name, i);
        }, e, i, n);
      };
      a([t.serializeAsTexture("chaoticTexture")], s.prototype, "_chaoticTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "chaoticTexture", undefined);
      a([t.serializeAsTexture("diffuseBaseTexture")], s.prototype, "_diffuseBaseTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseBaseTexture", undefined);
      a([t.serializeAsTexture("diffuseOverlayTexture")], s.prototype, "_diffuseOverlayTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseOverlayTexture", undefined);
      a([t.serializeAsTexture("lightmapTexture")], s.prototype, "_lightmapTexture", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "lightmapTexture", undefined);
      a([t.serializeAsColor3("diffuse")], s.prototype, "diffuseColor", undefined);
      a([t.serializeAsColor3("reflectivity")], s.prototype, "reflectivityColor", undefined);
      a([t.serialize("disableLighting")], s.prototype, "_disableLighting", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsLightsDirty")], s.prototype, "disableLighting", undefined);
      a([t.serialize("maxSimultaneousLights")], s.prototype, "_maxSimultaneousLights", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsLightsDirty")], s.prototype, "maxSimultaneousLights", undefined);
      a([t.serialize("toneMappingMode")], s.prototype, "_toneMappingMode", undefined);
      a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "toneMappingMode", undefined);
      return s;
    }(t.PushMaterial);
    t.PcolCarpetMaterial = i;
  })(s ||= {});
  s.Effect.ShadersStore.pcolCarpetVertexShader = "#include<__decl__pcolCarpetVertex>\n\nattribute vec3 position;\n#ifdef NORMAL\nattribute vec3 normal;\n#endif\n#ifdef UV1\nattribute vec2 uv;\n#endif\n#ifdef UV2\nattribute vec2 uv2;\n#endif\n#ifdef VERTEXCOLOR\nattribute vec4 color;\n#endif\n\n#include<instancesDeclaration>\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0\nvarying vec2 vChaoticUV;\n#endif\n#if defined(DIFFUSEBASE) && DIFFUSEBASEDIRECTUV == 0\nvarying vec2 vDiffuseBaseUV;\n#endif\n#if defined(DIFFUSEOVERLAY) && DIFFUSEOVERLAYDIRECTUV == 0\nvarying vec2 vDiffuseOverlayUV;\n#endif\n#if defined(LIGHTMAP) && LIGHTMAPDIRECTUV == 0\nvarying vec2 vLightmapUV;\n#endif\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#include<clipPlaneVertexDeclaration>\n#include<__decl__lightFragment>[0..maxSimultaneousLights]\nvoid main(void) {\n#include<instancesVertex>\ngl_Position=viewProjection*finalWorld*vec4(position,1.0);\nvec4 worldPos=finalWorld*vec4(position,1.0);\nvPositionW=vec3(worldPos);\n#ifdef NORMAL\nvNormalW=normalize(vec3(finalWorld*vec4(normal,0.0)));\n#endif\n\n#ifndef UV1\nvec2 uv=vec2(0.,0.);\n#endif\n#ifndef UV2\nvec2 uv2=vec2(0.,0.);\n#endif\n#ifdef MAINUV1\nvMainUV1=uv;\n#endif\n#ifdef MAINUV2\nvMainUV2=uv2;\n#endif\n#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0\nif (vChaoticInfos.x == 0.){\nvChaoticUV=vec2(chaoticMatrix*vec4(uv,1.0,0.0));\n}else{\nvChaoticUV=vec2(chaoticMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(DIFFUSEBASE) && DIFFUSEBASEDIRECTUV == 0\nif (vDiffuseBaseInfos.x == 0.){\nvDiffuseBaseUV=vec2(diffuseBaseMatrix*vec4(uv,1.0,0.0));\n}else{\nvDiffuseBaseUV=vec2(diffuseBaseMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(DIFFUSEOVERLAY) && DIFFUSEOVERLAYDIRECTUV == 0\nif (vDiffuseOverlayInfos.x == 0.){\nvDiffuseOverlayUV=vec2(diffuseOverlayMatrix*vec4(uv,1.0,0.0));\n}else{\nvDiffuseOverlayUV=vec2(diffuseOverlayMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(LIGHTMAP) && LIGHTMAPDIRECTUV == 0\nif (vLightmapInfos.x == 0.){\nvLightmapUV=vec2( lightmapMatrix*vec4(uv,1.0,0.0) );\n}else{\nvLightmapUV=vec2( lightmapMatrix*vec4(uv2,1.0,0.0) );\n}\n#endif\n\n#include<clipPlaneVertex>\n#include<shadowsVertex>[0..maxSimultaneousLights]\n\n#ifdef VERTEXCOLOR\nvColor=color;\n#endif\n#include<pointCloudVertex>\n}\n";
  s.Effect.ShadersStore.pcolCarpetPixelShader = "#if defined(CHAOTIC) || !defined(NORMAL)\n#extension GL_OES_standard_derivatives : enable\n#endif\n#include<__decl__pcolCarpetFragment>\n\nuniform vec4 vEyePosition;\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n\n#include<helperFunctions>\n#include<pbrFunctions>\n\n#include<__decl__lightFragment>[0..maxSimultaneousLights]\n#include<pbrLightFunctions>\n#include<shadowsFragmentFunctions>\n\n#ifdef CHAOTIC\n#if CHAOTICDIRECTUV == 1\n#define vChaoticUV vMainUV1\n#elif CHAOTICDIRECTUV == 2\n#define vChaoticUV vMainUV2\n#else\nvarying vec2 vChaoticUV;\n#endif\nuniform sampler2D chaoticSampler;\n#endif\n#ifdef DIFFUSEBASE\n#if DIFFUSEBASEDIRECTUV == 1\n#define vDiffuseBaseUV vMainUV1\n#elif DIFFUSEBASEDIRECTUV == 2\n#define vDiffuseBaseUV vMainUV2\n#else\nvarying vec2 vDiffuseBaseUV;\n#endif\nuniform sampler2D diffuseBaseSampler;\n#endif\n#ifdef DIFFUSEOVERLAY\n#if DIFFUSEOVERLAYDIRECTUV == 1\n#define vDiffuseOverlayUV vMainUV1\n#elif DIFFUSEOVERLAYDIRECTUV == 2\n#define vDiffuseOverlayUV vMainUV2\n#else\nvarying vec2 vDiffuseOverlayUV;\n#endif\nuniform sampler2D diffuseOverlaySampler;\n#endif\n#ifdef LIGHTMAP\n#if LIGHTMAPDIRECTUV == 1\n#define vLightmapUV vMainUV1\n#elif LIGHTMAPDIRECTUV == 2\n#define vLightmapUV vMainUV2\n#else\nvarying vec2 vLightmapUV;\n#endif\nuniform sampler2D lightmapSampler;\n#endif\n#include<clipPlaneFragmentDeclaration>\nconst vec3 axisY=vec3(0.0,1.0,0.0);\nconst vec3 white=vec3(1.0,1.0,1.0);\nmat3 cotangent_frame(vec3 normal,vec3 p,vec2 uv){\n\nuv=gl_FrontFacing ? uv : -uv;\n\nvec3 dp1=dFdx(p);\nvec3 dp2=dFdy(p);\nvec2 duv1=dFdx(uv);\nvec2 duv2=dFdy(uv);\n\nvec3 dp2perp=cross(dp2,normal);\nvec3 dp1perp=cross(normal,dp1);\nvec3 tangent=dp2perp*duv1.x+dp1perp*duv2.x;\nvec3 bitangent=dp2perp*duv1.y+dp1perp*duv2.y;\n\nfloat invmax=inversesqrt(max(dot(tangent,tangent),dot(bitangent,bitangent)));\nreturn mat3(tangent*invmax,bitangent*invmax,normal);\n}\n\n\nvec3 toneMappingACES( vec3 color) {\nconst float A=2.51;\nconst float B=0.03;\nconst float C=2.43;\nconst float D=0.59;\nconst float E=0.14;\nreturn (color*(A*color+B))/(color*(C*color+D)+E);\n}\nvoid main(void) {\n#include<clipPlaneFragment>\n\nvec3 viewDirectionW=normalize(vEyePosition.xyz-vPositionW);\n\n\nvec3 surfaceAlbedo=vDiffuseColor.rgb;\nfloat alpha=vDiffuseColor.a;\n#ifdef DIFFUSEOVERLAY\nvec4 overlayTexture=texture2D(diffuseOverlaySampler,vDiffuseOverlayUV);\nfloat overlayMixFactor=overlayTexture.a*vDiffuseOverlayInfos.y;\nsurfaceAlbedo=mix( surfaceAlbedo,toLinearSpace(overlayTexture.rgb),overlayMixFactor );\n#endif\n\n\n#ifdef VERTEXCOLOR\nsurfaceAlbedo*=vColor.rgb;\n#endif\n#ifdef VERTEXALPHA\nalpha*=vColor.a;\n#endif\n\n\n#ifdef ALPHATEST\nif (alpha<=0.4)discard;\n#endif\n\n\n#ifdef NORMAL\n#ifdef CHAOTIC\nmat3 transform=cotangent_frame(vNormalW,vPositionW,vChaoticUV );\nvec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0;\n\nconst vec3 normalOffset0=vec3(0.0,0.0,1.0);\nnormalOffset=mix(normalOffset0,normalOffset,vChaoticInfos.y);\nvec3 normalW=normalize( transform*normalOffset )*-vEyePosition.w;\n#else\nvec3 normalW=normalize(vNormalW)*-vEyePosition.w;\n#endif\n#else\n#ifdef CHAOTIC\nvec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW));\nmat3 transform=cotangent_frame(normalW,vPositionW,vChaoticUV );\nvec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0;\nnormalW=normalize( transform*normalOffset )*-vEyePosition.w;\n#else\nvec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)))*-vEyePosition.w;\n#endif\n#endif\n\n\n\nfloat NdotVUnclamped=dot( normalW,viewDirectionW );\nfloat NdotV=clamp(NdotVUnclamped,0.,1.)+0.00001;\nfloat reflectance=max(max(vReflectivityColor.r,vReflectivityColor.g),vReflectivityColor.b);\nvec3 specularEnvironmentR0=vReflectivityColor;\nvec3 specularEnvironmentR90=vec3(1.0);\n\nvec3 diffuseBase=vec3(0.,0.,0.);\n#ifdef SPECULARTERM\nvec3 specularBase=vec3(0.,0.,0.);\n#endif\nlightingInfo info;\nfloat shadow=1.;\nfloat roughness=1.0;\nfloat NdotL=-1.;\n\nfloat geometricRoughnessFactor=0.;\n\n#include<lightFragment>[0..maxSimultaneousLights]\n#ifdef DIFFUSEBASE\nvec3 diffuseBaseTexture=toLinearSpace(texture2D(diffuseBaseSampler,vDiffuseBaseUV).rgb);\ndiffuseBase*=mix( white,diffuseBaseTexture,vDiffuseBaseInfos.y);\n#ifdef SPECULARTERM\n\nspecularBase*=diffuseBaseTexture*2.0;\n#endif\n#endif\n\n\n#ifdef LIGHTMAP\nvec3 lightmapColor=texture2D(lightmapSampler,vLightmapUV).rgb;\n\n\ndiffuseBase+=lightmapColor.b;\ndiffuseBase*=lightmapColor.g;\n#ifdef SPECULARTERM\n\nreflectance*=(1.0-lightmapColor.r);\nspecularBase*=lightmapColor.g*(1.0-lightmapColor.r);\n#endif\n#endif\n\n\nvec3 finalDiffuse=max(diffuseBase*surfaceAlbedo*(1.0-reflectance),0.0);\n\n\nvec3 final=finalDiffuse;\n#ifdef SPECULARTERM\nfinal+=specularBase;\n#endif\n\n#if TONEMAPPINGMODE == 3\nfinal=toneMappingACES( final );\n#elif TONEMAPPINGMODE == 2\nconst float tonemappingCalibration=1.590579;\nfinal=1.0-exp2(-tonemappingCalibration*final);\n#elif TONEMAPPINGMODE == 1\nfinal=final/(final+vec3(1.0));\n#endif\n\nfinal=toGammaSpace( final );\ngl_FragColor=vec4( final,alpha );\n}\n";
  s.Effect.IncludesShadersStore.pcolCarpetFragmentDeclaration = "uniform vec4 vDiffuseColor;\nuniform vec3 vReflectivityColor;\n\n#ifdef CHAOTIC\nuniform vec2 vChaoticInfos;\n#endif\n#ifdef DIFFUSEBASE\nuniform vec2 vDiffuseBaseInfos;\n#endif\n#ifdef DIFFUSEOVERLAY\nuniform vec2 vDiffuseOverlayInfos;\n#endif\n#ifdef LIGHTMAP\nuniform vec2 vLightmapInfos;\n#endif";
  s.Effect.IncludesShadersStore.pcolCarpetUboDeclaration = "layout(std140,column_major) uniform;\nuniform Material\n{\nvec2 vChaoticInfos;\nvec2 vDiffuseBaseInfos;\nvec2 vDiffuseOverlayInfos;\nvec2 vLightmapInfos;\nmat4 chaoticMatrix;\nmat4 diffuseBaseMatrix;\nmat4 diffuseOverlayMatrix;\nmat4 lightmapMatrix;\nvec4 vDiffuseColor;\nvec3 vReflectivityColor;\nfloat pointSize; \n};\nuniform Scene {\nmat4 viewProjection;\nmat4 view;\n};";
  s.Effect.IncludesShadersStore.pcolCarpetVertexDeclaration = "\nuniform mat4 viewProjection;\nuniform mat4 view;\n#ifdef CHAOTIC\nuniform mat4 chaoticMatrix;\nuniform vec2 vChaoticInfos;\n#endif\n#ifdef DIFFUSEBASE\nuniform mat4 diffuseBaseMatrix;\nuniform vec2 vDiffuseBaseInfos;\n#endif\n#ifdef DIFFUSEOVERLAY\nuniform mat4 diffuseOverlayMatrix;\nuniform vec2 vDiffuseOverlayInfos;\n#endif\n#ifdef LIGHTMAP\nuniform mat4 lightmapMatrix;\nuniform vec2 vLightmapInfos;\n#endif\n#ifdef POINTSIZE\nuniform float pointSize;\n#endif";
}, function (t, e, i) {
  const s = i(12);
  const n = s.EPSILON;
  function r(t) {
    const e = t.width;
    const i = t.height;
    let s = [];
    for (let n = i - 1; n >= 0; --n) {
      let i = n * e;
      let r = new Float32Array(e * 3);
      for (let s = 0; s < e; ++s) {
        let e = (i + s) * 4;
        let n = t.data[e];
        let a = t.data[e + 1];
        let o = t.data[e + 2];
        r[s * 3] = (n / 255 - 0.5) * 2;
        r[s * 3 + 1] = (o / 255 - 0.5) * 2;
        r[s * 3 + 2] = -(a / 255 - 0.5) * 2;
      }
      s.push(r);
    }
    this.array2D = s;
    this.maxRow = e - 1;
    this.maxLine = i - 1;
  }
  r.prototype.getNormalByUV = function (t, e, i) {
    let s = Math.floor(e * this.maxLine);
    let n = Math.floor(t * this.maxRow) * 3;
    let r = this.array2D;
    i.set(r[s][n], r[s][n + 1], r[s][n + 2]);
  };
  const a = function (t) {
    if (t.edges.length !== 4) {
      throw new Error("validateUV4Poly Error: error edge count: " + t.edges.length);
    }
    if (!t.uv) {
      throw new Error("validateUV4Poly Error: uv not found for poly: " + t.uid);
    }
    if (t.uv.length !== 8) {
      throw new Error("validateUV4Poly Error: error uv count: " + t.uv.length);
    }
    return true;
  };
  const o = function (t) {
    const e = n;
    let i = t.edges;
    let r = null;
    let a = null;
    let o = 0;
    for (let s = 0, n = i.length; s !== n; ++s) {
      let l = i[s].vab;
      if (Math.abs(l.y) <= e && t.edgeXNormals[s].y > e) {
        o = s;
        r = i[s];
        a = s === n - 1 ? i[0] : i[s + 1];
        break;
      }
    }
    if (!r) {
      throw new Error("setUVLonLat Error: No right edge found for poly: " + t.uid);
    }
    let l = r.va.distanceTo(r.vb);
    let h = a.va.distanceTo(a.vb);
    t.lonLatOrigin = r.va;
    t.lonDir = new s().normalizeVector(r.vab);
    t.lon = l;
    t.lat = h;
    t.u0 = t.uv[o * 2];
    t.v0 = t.uv[o * 2 + 1];
    o = o === 3 ? 0 : o + 1;
    t.uChange = t.uv[o * 2] - t.u0;
    o = o === 3 ? 0 : o + 1;
    t.vChange = t.uv[o * 2 + 1] - t.v0;
  };
  const l = function () {
    let t = new s();
    return function (e, i) {
      let s = this.lonLatOrigin;
      t.subVectors(e, s);
      let n = t.dot(this.lonDir);
      let r = this.u0 + n / this.lon * this.uChange;
      let a = this.v0 + (e.y - s.y) / this.lat * this.vChange;
      if (r > 1) {
        r = 1;
      } else if (r < 0) {
        r = 0;
      }
      if (a > 1) {
        a = 1;
      } else if (a < 0) {
        a = 0;
      }
      this.nTable.getNormalByUV(r, a, i);
    };
  }();
  t.exports = {
    createNTableWithImgData: function (t) {
      return new r(t);
    },
    extendPolyGroup: function (t, e) {
      let i = t.polys;
      for (let t = 0, s = i.length; t !== s; ++t) {
        let s = i[t];
        a(s);
        o(s);
        s.nTable = e;
        s.hasCustomNormalHandler = true;
        s.customNormalHandler = l.bind(s);
      }
    }
  };
}, function (t, e, i) {
  const s = i(16);
  t.exports = class {
    constructor(t, e) {
      this.name = t;
      this.polys = e;
    }
    getPolygonByID(t) {
      let e = this.polys;
      for (let i = 0, s = e.length; i !== s; ++i) {
        if (e[i].uid === t) {
          return e[i];
        }
      }
      return null;
    }
    setCollisionGroup(t) {
      let e = this.polys;
      for (let i = 0, s = e.length; i !== s; ++i) {
        e[i].collisionGroup = t;
      }
    }
    setPolyFrictionAndRestitution() {
      let t = this.polys;
      for (let e = 0, i = t.length; e !== i; ++e) {
        s.setPolyFrictionAndRestitution(t[e]);
      }
    }
    setCustomRelativeVelHandler(t) {
      let e = this.polys;
      for (let i = 0, s = e.length; i !== s; ++i) {
        e[i].setCustomRelativeVelHandler(t);
      }
    }
  };
}, function (t, e, i) {
  const s = i(12);
  t.exports = class {
    get label() {
      return this.uid + ": ground:" + !!this.ground + ", sidesoft:" + !!this.sidesoft + ", sidehard:" + !!this.sidehard + ", tunnel:" + !!this.tunnel + ", pocket:" + !!this.pocket;
    }
    get size() {
      if (!this._size) {
        let t = Number.MAX_VALUE;
        let e = 0;
        let i = Number.MAX_VALUE;
        let n = 0;
        let r = Number.MAX_VALUE;
        let a = 0;
        let o = this.edges;
        for (let s = 0, l = o.length; s !== l; ++s) {
          let l = o[s].va;
          if (t > l.x) {
            t = l.x;
          }
          if (e < l.x) {
            e = l.x;
          }
          if (i > l.y) {
            i = l.y;
          }
          if (n < l.y) {
            n = l.y;
          }
          if (r > l.z) {
            r = l.z;
          }
          if (a < l.z) {
            a = l.z;
          }
        }
        this._size = new s(e - t, n - i, a - r);
      }
      return this._size;
    }
    constructor(t, e) {
      this.ground = false;
      this.sidesoft = false;
      this.sidehard = false;
      this.pocket = false;
      this.tunnel = false;
      this.end = false;
      this.uid = -1;
      this.normal = t;
      this.edges = e;
      this.edgeXNormals = [];
      let i = 0;
      let n = 0;
      let r = 0;
      let a = this.edges.length;
      for (let t = 0, e = a; t !== e; ++t) {
        this.edgeXNormals[t] = new s();
        this.edgeXNormals[t].crossVectors(this.edges[t].vab, this.normal);
        i += this.edges[t].va.x;
        n += this.edges[t].va.y;
        r += this.edges[t].va.z;
      }
      this.centerPosition = new s(i / a, n / a, r / a);
      this.a = this.normal.x;
      this.b = this.normal.y;
      this.c = this.normal.z;
      this.d = -this.normal.dot(this.edges[0].va);
      this.bCenter = null;
      this.bR = 0;
      this.bRSq = 0;
      this.restitution = 0;
      this.friction = 0;
      this.collisionGroup = 1;
      this.uv = null;
      this._size = null;
    }
    toString() {
      return this.a + "x + " + this.b + "y + " + this.c + "z + " + this.d + " = 0,restitution:" + this.restitution + ",bCenter: " + this.bCenter + ",bR:" + this.bR;
    }
    toStringShort() {
      var t = "uid: " + this.uid;
      if (this.ground) {
        t = t.concat(", ground");
      }
      if (this.sidesoft) {
        t = t.concat(", sidesoft");
      }
      if (this.sidehard) {
        t = t.concat(", sidehard");
      }
      if (this.pocket) {
        t = t.concat(", pocket");
      }
      if (this.tunnel) {
        t = t.concat(", tunnel");
      }
      if (this.end) {
        t = t.concat(", end");
      }
      return t = t.concat(", restitution: " + this.restitution + ", friction: " + this.friction + ", cg: " + this.collisionGroup);
    }
    setBoundingSphere(t, e) {
      this.bCenter = t;
      this.bR = e;
      this.bRSq = e * e;
    }
    distanceFromPointToPlane(t) {
      return this.a * t.x + this.b * t.y + this.c * t.z + this.d;
    }
    dispose() {
      this.normal = null;
      this.edges = null;
      this.edgeXNormals = null;
      this.bCenter = null;
      this.bR = 0;
    }
  };
}, function (t, e, i) {
  const s = i(12);
  function n(t, e, i) {
    this.va = t;
    this.vb = e;
    this.vab = new s();
    this.vab.subVectors(e, t);
    this.abDotAb = this.vab.dot(this.vab);
    this.sharedData = i || {
      count: 0
    };
    this.sharedData.count++;
  }
  n.prototype.cloneReversed = function () {
    return new n(this.vb, this.va, this.sharedData);
  };
  t.exports = n;
}, function (t, e, i) {
  const s = i(12);
  const n = i(83);
  const r = i(82);
  const a = i(81);
  const o = {
    ground: 0,
    side: 1,
    tunnel: 2
  };
  const l = {
    ground: 2,
    side: 4,
    tunnel: 8
  };
  t.exports = class {
    get ground() {
      return this._groundPolygon;
    }
    constructor(t) {
      this.groups = [];
      this._groundPolygon = null;
      this.lowestPosition = new s(0, Number.MAX_VALUE, 0);
      this.initData(t);
    }
    getGroupByName(t) {
      let e = this.groups;
      for (let i = 0, s = e.length; i !== s; ++i) {
        if (e[i].name === t) {
          return e[i];
        }
      }
      return null;
    }
    getPolygonByID(t) {
      let e = this.groups;
      for (let i = 0, s = e.length; i !== s; ++i) {
        let s = e[i].getPolygonByID(t);
        if (s) {
          return s;
        }
      }
      return null;
    }
    slice(t) {
      let e = [];
      let i = this.groups;
      for (let s = 0, n = i.length; s !== n; ++s) {
        if (i[s].name === t) {
          e.push(i[s]);
        }
      }
      let s = Object.create(null);
      s.groups = e;
      return s;
    }
    initData(t) {
      let e = this.groups;
      this.nPolygons = 0;
      this.nEdges = 0;
      for (let i in t) {
        let s = new a(i, this.dataToPolys(t[i]));
        s.setCollisionGroup(l[i] || 1);
        s.setPolyFrictionAndRestitution();
        e.push(s);
      }
      e.sort(function (t, e) {
        return o[t.name] - o[e.name];
      });
    }
    dataToPolys(t) {
      let e = t.p;
      let i = [];
      for (let t = 0, n = e.length / 3; t !== n; ++t) {
        i.push(new s(e[t * 3], e[t * 3 + 1], e[t * 3 + 2]));
      }
      let a;
      let o;
      let l = t.q;
      let h = [];
      let c = {};
      for (let t = 0, e = l.length; t !== e; ++t) {
        let e = l[t];
        let d = e.i;
        if (d.length < 3) {
          throw new Error("PolyGroup Error: invalid indices length" + d.length);
        }
        let u;
        let _;
        let p = [];
        for (let t = 0, e = d.length; t !== e; ++t) {
          if (c[u = (a = d[t]) + "-" + (o = d[(t + 1) % e])]) {
            p.push(c[u]);
          } else if (c[_ = o + "-" + a]) {
            p.push(c[_].cloneReversed());
          } else {
            c[u] = new n(i[a], i[o]);
            this.nEdges++;
            p.push(c[u]);
          }
        }
        let f = new r(new s(e.n[0], e.n[1], e.n[2]), p);
        if (e.uv) {
          f.uv = e.uv;
        }
        f.uid = this.nPolygons++;
        if (e.s) {
          f.setBoundingSphere(new s(e.s[0], e.s[1], e.s[2]), e.s[3]);
        }
        let g = e.f;
        if (g) {
          for (let t = 0, e = g.length; t !== e; ++t) {
            f[g[t]] = true;
          }
        }
        if (f.ground) {
          this._groundPolygon = f;
        }
        if (f.centerPosition.y < this.lowestPosition.y) {
          this.lowestPosition.copy(f.centerPosition);
        }
        h.push(f);
      }
      i.length = 0;
      i = null;
      return h;
    }
    log() {
      let t = this.groups;
      let e = "";
      for (let i = 0, s = t.length; i !== s; ++i) {
        e = e.concat(t[i].name + "\n");
        for (let s = 0, n = t[i].polys.length; s !== n; ++s) {
          e = e.concat("\t" + s + ": " + t[i].polys[s].toStringShort() + "\n");
        }
      }
      console.log(e);
    }
  };
}, function (t, e, i) {
  "use strict";

  const s = i(21);
  const n = i(12).EPSILON;
  class r extends s {
    constructor() {
      super();
      this.callback = null;
      this.interrupt = false;
    }
    reset(t) {
      this.callback = t;
    }
    solveList(t, e) {
      if (this.interrupt) {
        return;
      }
      let i = t.entry;
      if (e) {
        while (i) {
          this.solveIsland(i);
          if (this.interrupt) {
            return;
          }
          i = i.next;
        }
      } else {
        while (i) {
          if (i.dirty && (this.solveIsland(i), this.interrupt)) {
            return;
          }
          i = i.next;
        }
      }
    }
    solveIsland(t) {
      t.dirty = false;
      for (let e = 0, i = this.maxIter; e !== i && !this._solveMostUrgentChildren(t); ++e);
      this._sloveChildrenPene(t);
    }
    _solveMostUrgentChildren(t) {
      const e = n;
      let i;
      let s;
      let r;
      let a;
      if (t.totalItems === 1) {
        return !((i = t.itemEntry).getCloseSpeed() < -e) || !(this.solveContact(i), this.callback(i)) || (this.interrupt = true, true);
      }
      for (let n = 0, o = t.totalItems; n !== o; ++n) {
        i = t.itemEntry;
        s = 0;
        a = null;
        while (i) {
          if ((r = i.getCloseSpeed()) < s) {
            s = r;
            a = i;
          }
          i = i.next;
        }
        if (!a || !(s < -e)) {
          return true;
        }
        this.solveContact(a);
        if (this.callback(a)) {
          this.interrupt = true;
          return true;
        }
      }
      return false;
    }
  }
  r.sharedInstance = new r();
  t.exports = r;
}, function (t, e, i) {
  const s = i(37);
  const n = i(12);
  const r = i(17);
  t.exports = class extends s {
    get label() {
      return "tip";
    }
    constructor(t) {
      super(null, 0);
      this.isSS = false;
      this.restitution = 0;
      this.friction = 0.9;
      this.bj = {
        v: new n(0, 0, 0),
        w: new n(0, 0, 0),
        radius: 0,
        mass: t,
        invMass: t > 0 ? 1 / t : 0,
        invInertia: new r().set(0, 0, 0, 0, 0, 0, 0, 0, 0)
      };
    }
    resetTip(t, e) {
      this.bi = t;
      let i = this.bj;
      i.radius = e[7];
      i.v.set(e[3], e[4], e[5]).scale(e[6]);
      let s = t.position;
      this._normal.set(s.x - e[0], s.y - e[1], s.z - e[2]).normalize();
      this.markNormalRelatedDirty();
    }
    free() {
      this.bi = null;
    }
    dispose() {
      this.bi = null;
      this.bj = null;
    }
  };
}, function (t, e) {
  t.exports = class {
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
}, function (t, e, i) {
  const s = i(87);
  t.exports = class {
    constructor(t, e, i, n, r) {
      this.recorder = new s(n === undefined ? 320 : n);
      this.precision = r === undefined ? 1 : r;
      this.name = t;
      this.color = e;
      this.upperBound = i;
      this.width = 245;
      this.height = 36;
      this.fpu = 60;
      this.frame = Math.round(Math.random() * this.fpu);
      this.initView();
    }
    initView() {
      this.container = document.createElement("div");
      var t = this.container.style;
      t.width = this.width + "px";
      t.height = this.height + "px";
      t.backgroundColor = "#1a1a1a";
      t.opacity = "0.9";
      t.display = "block";
      t.position = "absolute";
      t.borderTop = "1px solid #2c2c2c";
      t.borderRight = "1px solid #2c2c2c";
      t.borderBottom = "1px solid #2c2c2c";
      t.boxSizing = "border-box";
      var e = document.createElement("div");
      (t = e.style).display = "block";
      t.position = "absolute";
      t.width = "2px";
      t.height = this.height + "px";
      t.top = "-1px";
      t.left = "-1px";
      t.backgroundColor = this.color;
      this.container.appendChild(e);
      var i = document.createElement("div");
      i.innerHTML = this.name;
      (t = i.style).display = "block";
      t.position = "absolute";
      t.color = this.color;
      t.top = "14px";
      t.left = "8px";
      t.fontSize = "10px";
      this.container.appendChild(i);
      var s = document.createElement("canvas");
      s.width = 320;
      s.height = 60;
      (t = s.style).display = "block";
      t.position = "absolute";
      t.width = "160px";
      t.height = "30px";
      t.top = "2px";
      t.left = "81px";
      t.backgroundColor = "#303030";
      this.container.appendChild(s);
      var n = document.createElement("div");
      (t = n.style).display = "block";
      t.position = "absolute";
      t.color = this.color;
      t.fontSize = "12px";
      t.left = "88px";
      t.top = "12px";
      this.container.appendChild(n);
      var r = document.createElement("div");
      (t = r.style).display = "block";
      t.position = "absolute";
      t.color = "#ccc";
      t.fontSize = "9px";
      t.right = "4px";
      t.top = "4px";
      this.container.appendChild(r);
      var a = document.createElement("div");
      (t = a.style).display = "block";
      t.position = "absolute";
      t.color = "#ccc";
      t.fontSize = "9px";
      t.right = "4px";
      t.bottom = "4px";
      this.container.appendChild(a);
      this.viewWidth = s.width;
      this.viewHeight = s.height;
      this.ctx = s.getContext("2d");
      this.ctx.strokeStyle = this.color;
      this.ctx.lineWidth = 1;
      this.valueLabel = n;
      this.peakLabel = r;
      this.avgLabel = a;
    }
    push(t) {
      this.recorder.push(t);
    }
    update() {
      var t = this.recorder;
      var e = this.ctx;
      var i = this.viewWidth;
      var s = this.viewHeight;
      var n = this.upperBound;
      this.valueLabel.innerHTML = t.current.toFixed(this.precision);
      this.peakLabel.innerHTML = "P " + t.peak.toFixed(this.precision);
      this.avgLabel.innerHTML = "A " + t.avg.toFixed(this.precision);
      if (t.counter > 1 && ++this.frame >= this.fpu) {
        this.frame = 0;
        e.clearRect(0, 0, i, s);
        e.beginPath();
        var r = Math.min(t.counter, t.length);
        var a = i / (t.length - 1);
        var o = t.a;
        var l = t.counter - 1;
        var h = i;
        var c = (1 - o[l % t.length] / n) * s;
        if (c < 0) {
          c = 0;
        }
        e.moveTo(h, c);
        for (var d = 1; d !== r; ++d) {
          h -= a;
          if ((c = (1 - o[--l % t.length] / n) * s) < 0) {
            c = 0;
          }
          e.lineTo(h, c);
        }
        e.stroke();
      }
    }
    setPosition(t, e) {
      let i = this.container.style;
      i.left = e + "px";
      i.top = t + "px";
    }
  };
}, function (t, e, i) {
  const s = i(88);
  const n = 600;
  const r = function (t) {
    return t.toUpperCase();
  };
  t.exports = class {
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
}, function (t, e) {
  t.exports = [{
    name: "step",
    color: "#62C6E3",
    ceiling: 18,
    digits: 3,
    visible: true
  }, {
    name: "nSteps",
    color: "#62C6E3",
    ceiling: 10,
    digits: 0,
    visible: true
  }, {
    name: "internalStep",
    color: "#62C6E3",
    ceiling: 10,
    digits: 0,
    visible: true
  }, {
    name: "iteration",
    color: "#62C6E3",
    ceiling: 10,
    digits: 0,
    visible: true
  }, {
    name: "pending_step",
    color: "#A64DD9",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "island_update",
    color: "#A64DD9",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "nIslands",
    color: "#A64DD9",
    ceiling: 22,
    digits: 0,
    visible: true
  }, {
    name: "nPendings",
    color: "#A64DD9",
    ceiling: 22,
    digits: 0,
    visible: true
  }, {
    name: "nAwakened",
    color: "#A64DD9",
    ceiling: 22,
    digits: 0,
    visible: true
  }, {
    name: "solve",
    color: "#7FCC5B",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "nSolvedCts",
    color: "#7FCC5B",
    ceiling: 100,
    digits: 0,
    visible: 1
  }, {
    name: "dSPB",
    color: "#D94A6C",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "ccdSS",
    color: "#D94A6C",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "nCcdSS",
    color: "#D94A6C",
    ceiling: 200,
    digits: 0,
    visible: 1
  }, {
    name: "ccdSP_Far",
    color: "#D94A6C",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "nCcdSP_Far",
    color: "#D94A6C",
    ceiling: 200,
    digits: 0,
    visible: 1
  }, {
    name: "ccdSP_Near",
    color: "#D94A6C",
    ceiling: 5,
    digits: 3,
    visible: 1
  }, {
    name: "nCcdSP_Near",
    color: "#D94A6C",
    ceiling: 200,
    digits: 0,
    visible: 1
  }];
}, function (t, e, i) {
  const s = i(16).tPrecision;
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
  t.exports = n;
}, function (t, e, i) {
  const s = i(22);
  const n = i(12);
  const r = n.EPSILON;
  t.exports = class extends s {
    constructor(t, e) {
      super(t, e);
      this.contactPoint = new n(0, 0, 0);
      this.normalUpdateCP = () => {
        this.normalDirty = false;
        if (this.bj.hasCustomNormalHandler) {
          this.bj.customNormalHandler(this.contactPoint, this._normal);
        } else {
          this._normal.subVectors(this.bi.position, this.contactPoint);
          let t = this._normal.length();
          if (t < r) {
            this._normal.copy(this.bj.normal);
          } else {
            this._normal.scale(1 / t);
          }
        }
      };
    }
    resetRestingWithPeneCP(t, e) {
      this._penetration = t > -r ? 0 : t;
      this.restingCheckPosI.copy(this.bi.position);
      this.contactPoint.copy(e);
      this.normalUpdateHandler = this.normalUpdateCP;
      this.markNormalDirty();
    }
    updateRelVelocity() {
      this.vChangedCountI = this.bi.vChangedCount;
      this.relVelDirty = false;
      this.relativeVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
      this._closeSpeed = this.relativeVelW.dot(this.normal);
    }
    resetPendingWithToiPeneNormal(t, e, i, s, n) {
      this.resetWithBiBj(t, e);
      this.toi = i;
      this._penetration = s > -r ? 0 : s;
      this.cdRoundI = t.cdRound;
      this.life = 0;
      this.normalDirty = false;
      if (!this._normal.almostEquals(n)) {
        this._normal.copy(n);
        this.markNormalRelatedDirty();
      }
    }
    resetPendingWithToiPeneCP(t, e, i, s, n) {
      this.resetWithBiBj(t, e);
      this.toi = i;
      this._penetration = s > -r ? 0 : s;
      this.cdRoundI = t.cdRound;
      this.life = 0;
      this.contactPoint.copy(n);
      this.normalUpdateHandler = this.normalUpdateCP;
      this.markNormalDirty();
    }
    updateForceArm() {
      this.armDirty = false;
      this._armLenI = this.bi.radius;
      this._armI.scaleVector(-this._armLenI, this.normal);
    }
  };
}, function (t, e, i) {
  "use strict";

  t.exports = class {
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
}, function (t, e, i) {
  "use strict";

  const s = i(38);
  const n = i(93);
  const r = i(12).EPSILON;
  const a = [];
  t.exports = class {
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
}, function (t, e, i) {
  const s = i(39);
  i(34);
  const n = i(21);
  const r = i(85);
  const a = i(12);
  const o = () => {};
  const l = function (t) {
    let e;
    let i;
    let s = this.predictionCtx;
    if (s.impactOccured || t.bj.ground) {
      return false;
    }
    if (t.idi === s._b1.uid) {
      e = t.bi;
      i = t.bj;
    } else {
      e = t.bj;
      i = t.bi;
    }
    this.meshBody = this.simplifiedMeshBody;
    s.onImpact(t.isSS ? i : null);
    let n = this.balls;
    for (let t = 0, s = n.length; t !== s; ++t) {
      if (n[t] != e && n[t] != i) {
        this.inactivateBall(n[t]);
      }
    }
    return true;
  };
  class h {
    constructor() {
      this.p0 = new a(0, 0, 0);
      this.p1 = new a(0, 0, 0);
      this.cue = new a(0, 0, 0);
      this.cueVSq = 0;
      this.impactV1 = new a(0, 0, 0);
      this.targetNumber = 0;
      this.p2 = new a(0, 0, 0);
      this.target = new a(0, 0, 0);
      this.targetVSq = 0;
      this._b1 = null;
      this._b2 = null;
      this.impactOccured = false;
      this.hasImpactTarget = false;
    }
    onPredictionStart(t) {
      this._b1 = t;
      this._b2 = null;
      this.impactOccured = false;
      this.hasImpactTarget = false;
      this.p0.copy(this._b1.position);
      this.cue.copy(this.p0);
    }
    onStepped() {
      let t = this.cue.distanceTo(this._b1.position);
      this.cue.copy(this._b1.position);
      return t;
    }
    onImpact(t) {
      this.impactOccured = true;
      this.p1.copy(this._b1.position);
      this._b1.collisionMask = 12;
      if (t) {
        this.hasImpactTarget = true;
        this._b2 = t;
        this.p2.copy(t.position);
        t.collisionMask = 12;
        this.targetNumber = t.number;
      }
    }
    onPredictionEnd() {
      this.cueVSq = this._b1.vSq;
      this._b1.collisionMask = 0;
      this._b1 = null;
      if (this._b2) {
        this.target.copy(this._b2.position);
        this.targetVSq = this._b2.vSq;
        this._b2.collisionMask = 0;
        this._b2 = null;
      }
    }
  }
  t.exports = class extends s {
    constructor() {
      super();
      this.predictionCtx = new h();
      this.predictorSolver = r.sharedInstance;
      this._serialData = s.makeSerialData();
      this.predictorCallback = l.bind(this);
      this.simplifiedMeshBody = null;
    }
    setMeshBody(t) {
      super.setMeshBody(t);
      this.originMeshBody = t;
      this.simplifiedMeshBody = t.slice("ground");
    }
    emptyMeshBody() {
      this.simplifiedMeshBody = null;
      this.originMeshBody = null;
      super.emptyMeshBody();
    }
    save() {
      this.serialize(this._serialData);
    }
    restore(t) {
      if (!this._environmentReady) {
        this._rebuildEnvironment();
      }
      if (t !== undefined) {
        s.copySerialDataAToB(t, this._serialData);
      }
      this.deserialize(this._serialData);
    }
    step(t) {
      let e = super.step(t);
      let i = this.balls;
      let s = this.accumulator;
      if (s > this._stepSize) {
        s = 0;
      }
      for (let t = 0, e = i.length; t !== e; ++t) {
        i[t].syncStates(s);
      }
      return e;
    }
    predict(t, e, i) {
      let s = this.touchPresolveHandler;
      let r = this.outOfBoundsHandler;
      let a = this.predictionCtx;
      let l = 0;
      let h = 0;
      this.solver = this.predictorSolver;
      this.touchPresolveHandler = o;
      this.outOfBoundsHandler = o;
      this.useStrictMode = false;
      this.predictorSolver.reset(this.predictorCallback);
      a.onPredictionStart(t);
      this.shoot(t, e);
      a.impactV1.copy(t.v);
      while (h < i && ++l < 70 && (this.predictorSolver.interrupt = false, this.internalStep(), h += a.onStepped(), a.impactOccured || a.impactV1.copy(t.v), !(t.getMotion() < 1)));
      this.meshBody = this.originMeshBody;
      this.touchPresolveHandler = s;
      this.outOfBoundsHandler = r;
      this.predictorSolver.reset(null);
      this.solver = n.sharedInstance;
      this.useStrictMode = true;
      a.onPredictionEnd();
      this.restore();
      return a;
    }
  };
}, function (t, e) {
  t.exports = {
    default: {
      sceneId: "tigerClubSno",
      ballSet: [0, -1.04, -0.145, 1, 0.915125, 0, 1, 0.960591333698683, -0.026250000000000006, 1, 0.960591333698683, 0.026249999999999992, 1, 1.006057667397366, -0.05250000000000001, 1, 1.006057667397366, -1.3877787807814457e-17, 1, 1.006057667397366, 0.052499999999999984, 1, 1.0515240010960492, -0.07875000000000001, 1, 1.0515240010960492, -0.026250000000000016, 1, 1.0515240010960492, 0.02624999999999998, 1, 1.0515240010960492, 0.07874999999999999, 1, 1.096990334794732, -0.10500000000000002, 1, 1.096990334794732, -0.052500000000000026, 1, 1.096990334794732, -2.7755575615628914e-17, 1, 1.096990334794732, 0.05249999999999997, 1, 1.096990334794732, 0.10499999999999997, 2, -1.04, -0.29, 3, -1.04, 0.29, 4, -1.04, 0, 5, 0, 0, 6, 0.86, 0, 7, 1.42, 0],
      ballRadius: 0.02625,
      ballMass: 1.5,
      refId: "std-sno"
    }
  };
}]]);