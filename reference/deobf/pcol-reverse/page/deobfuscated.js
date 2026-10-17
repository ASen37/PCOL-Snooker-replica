(function (e) {
  function n(n) {
    var o;
    var i;
    for (var t = n[0], s = n[1], a = 0, d = []; a < t.length; a++) {
      i = t[a];
      if (r[i]) {
        d.push(r[i][0]);
      }
      r[i] = 0;
    }
    for (o in s) {
      if (Object.prototype.hasOwnProperty.call(s, o)) {
        e[o] = s[o];
      }
    }
    for (l && l(n); d.length;) {
      d.shift()();
    }
  }
  var o = {};
  var r = {
    2: 0
  };
  function i(n) {
    if (o[n]) {
      return o[n].exports;
    }
    var r = o[n] = {
      i: n,
      l: false,
      exports: {}
    };
    e[n].call(r.exports, r, r.exports, i);
    r.l = true;
    return r.exports;
  }
  i.e = function (e) {
    var n = [];
    var o = r[e];
    if (o !== 0) {
      if (o) {
        n.push(o[2]);
      } else {
        var t = new Promise(function (n, i) {
          o = r[e] = [n, i];
        });
        n.push(o[2] = t);
        var s;
        var a = document.getElementsByTagName("head")[0];
        var l = document.createElement("script");
        l.charset = "utf-8";
        l.timeout = 120;
        if (i.nc) {
          l.setAttribute("nonce", i.nc);
        }
        l.src = function (e) {
          return i.p + "pcol_1_0_0/" + ({}[e] || e) + ".chunk.js";
        }(e);
        s = function (n) {
          l.onerror = l.onload = null;
          clearTimeout(d);
          var o = r[e];
          if (o !== 0) {
            if (o) {
              var i = n && (n.type === "load" ? "missing" : n.type);
              var t = n && n.target && n.target.src;
              var s = new Error("Loading chunk " + e + " failed.\n(" + i + ": " + t + ")");
              s.type = i;
              s.request = t;
              o[1](s);
            }
            r[e] = undefined;
          }
        };
        var d = setTimeout(function () {
          s({
            type: "timeout",
            target: l
          });
        }, 120000);
        l.onerror = l.onload = s;
        a.appendChild(l);
      }
    }
    return Promise.all(n);
  };
  i.m = e;
  i.c = o;
  i.d = function (e, n, o) {
    if (!i.o(e, n)) {
      Object.defineProperty(e, n, {
        enumerable: true,
        get: o
      });
    }
  };
  i.r = function (e) {
    if (typeof Symbol != "undefined" && Symbol.toStringTag) {
      Object.defineProperty(e, Symbol.toStringTag, {
        value: "Module"
      });
    }
    Object.defineProperty(e, "__esModule", {
      value: true
    });
  };
  i.t = function (e, n) {
    if (n & 1) {
      e = i(e);
    }
    if (n & 8) {
      return e;
    }
    if (n & 4 && typeof e == "object" && e && e.__esModule) {
      return e;
    }
    var o = Object.create(null);
    i.r(o);
    Object.defineProperty(o, "default", {
      enumerable: true,
      value: e
    });
    if (n & 2 && typeof e != "string") {
      for (var r in e) {
        i.d(o, r, function (n) {
          return e[n];
        }.bind(null, r));
      }
    }
    return o;
  };
  i.n = function (e) {
    var n = e && e.__esModule ? function () {
      return e.default;
    } : function () {
      return e;
    };
    i.d(n, "a", n);
    return n;
  };
  i.o = function (e, n) {
    return Object.prototype.hasOwnProperty.call(e, n);
  };
  i.p = "http://cdn.heyzxz.me/";
  i.oe = function (e) {
    console.error(e);
    throw e;
  };
  var t = window.webpackJsonp = window.webpackJsonp || [];
  var s = t.push.bind(t);
  t.push = n;
  t = t.slice();
  for (var a = 0; a < t.length; a++) {
    n(t[a]);
  }
  var l = s;
  i(i.s = 9);
})([function (e, n, o) {
  var r;
  r = function () {
    var e = true;
    function n(n) {
      function o(e) {
        var o = n.match(e);
        return o && o.length > 1 && o[1] || "";
      }
      function r(e) {
        var o = n.match(e);
        return o && o.length > 1 && o[2] || "";
      }
      var i;
      var t = o(/(ipod|iphone|ipad)/i).toLowerCase();
      var s = !/like android/i.test(n) && /android/i.test(n);
      var a = /nexus\s*[0-6]\s*/i.test(n);
      var l = !a && /nexus\s*[0-9]+/i.test(n);
      var d = /CrOS/.test(n);
      var c = /silk/i.test(n);
      var u = /sailfish/i.test(n);
      var m = /tizen/i.test(n);
      var p = /(web|hpw)os/i.test(n);
      var f = /windows phone/i.test(n);
      /SamsungBrowser/i.test(n);
      var v = !f && /windows/i.test(n);
      var b = !t && !c && /macintosh/i.test(n);
      var h = !s && !u && !m && !p && /linux/i.test(n);
      var g = r(/edg([ea]|ios)\/(\d+(\.\d+)?)/i);
      var w = o(/version\/(\d+(\.\d+)?)/i);
      var E = /tablet/i.test(n) && !/tablet pc/i.test(n);
      var S = !E && /[^-]mobi/i.test(n);
      var y = /xbox/i.test(n);
      if (/opera/i.test(n)) {
        i = {
          name: "Opera",
          opera: e,
          version: w || o(/(?:opera|opr|opios)[\s\/](\d+(\.\d+)?)/i)
        };
      } else if (/opr\/|opios/i.test(n)) {
        i = {
          name: "Opera",
          opera: e,
          version: o(/(?:opr|opios)[\s\/](\d+(\.\d+)?)/i) || w
        };
      } else if (/SamsungBrowser/i.test(n)) {
        i = {
          name: "Samsung Internet for Android",
          samsungBrowser: e,
          version: w || o(/(?:SamsungBrowser)[\s\/](\d+(\.\d+)?)/i)
        };
      } else if (/coast/i.test(n)) {
        i = {
          name: "Opera Coast",
          coast: e,
          version: w || o(/(?:coast)[\s\/](\d+(\.\d+)?)/i)
        };
      } else if (/yabrowser/i.test(n)) {
        i = {
          name: "Yandex Browser",
          yandexbrowser: e,
          version: w || o(/(?:yabrowser)[\s\/](\d+(\.\d+)?)/i)
        };
      } else if (/ucbrowser/i.test(n)) {
        i = {
          name: "UC Browser",
          ucbrowser: e,
          version: o(/(?:ucbrowser)[\s\/](\d+(?:\.\d+)+)/i)
        };
      } else if (/mxios/i.test(n)) {
        i = {
          name: "Maxthon",
          maxthon: e,
          version: o(/(?:mxios)[\s\/](\d+(?:\.\d+)+)/i)
        };
      } else if (/epiphany/i.test(n)) {
        i = {
          name: "Epiphany",
          epiphany: e,
          version: o(/(?:epiphany)[\s\/](\d+(?:\.\d+)+)/i)
        };
      } else if (/puffin/i.test(n)) {
        i = {
          name: "Puffin",
          puffin: e,
          version: o(/(?:puffin)[\s\/](\d+(?:\.\d+)?)/i)
        };
      } else if (/sleipnir/i.test(n)) {
        i = {
          name: "Sleipnir",
          sleipnir: e,
          version: o(/(?:sleipnir)[\s\/](\d+(?:\.\d+)+)/i)
        };
      } else if (/k-meleon/i.test(n)) {
        i = {
          name: "K-Meleon",
          kMeleon: e,
          version: o(/(?:k-meleon)[\s\/](\d+(?:\.\d+)+)/i)
        };
      } else if (f) {
        i = {
          name: "Windows Phone",
          osname: "Windows Phone",
          windowsphone: e
        };
        if (g) {
          i.msedge = e;
          i.version = g;
        } else {
          i.msie = e;
          i.version = o(/iemobile\/(\d+(\.\d+)?)/i);
        }
      } else if (/msie|trident/i.test(n)) {
        i = {
          name: "Internet Explorer",
          msie: e,
          version: o(/(?:msie |rv:)(\d+(\.\d+)?)/i)
        };
      } else if (d) {
        i = {
          name: "Chrome",
          osname: "Chrome OS",
          chromeos: e,
          chromeBook: e,
          chrome: e,
          version: o(/(?:chrome|crios|crmo)\/(\d+(\.\d+)?)/i)
        };
      } else if (/edg([ea]|ios)/i.test(n)) {
        i = {
          name: "Microsoft Edge",
          msedge: e,
          version: g
        };
      } else if (/vivaldi/i.test(n)) {
        i = {
          name: "Vivaldi",
          vivaldi: e,
          version: o(/vivaldi\/(\d+(\.\d+)?)/i) || w
        };
      } else if (u) {
        i = {
          name: "Sailfish",
          osname: "Sailfish OS",
          sailfish: e,
          version: o(/sailfish\s?browser\/(\d+(\.\d+)?)/i)
        };
      } else if (/seamonkey\//i.test(n)) {
        i = {
          name: "SeaMonkey",
          seamonkey: e,
          version: o(/seamonkey\/(\d+(\.\d+)?)/i)
        };
      } else if (/firefox|iceweasel|fxios/i.test(n)) {
        i = {
          name: "Firefox",
          firefox: e,
          version: o(/(?:firefox|iceweasel|fxios)[ \/](\d+(\.\d+)?)/i)
        };
        if (/\((mobile|tablet);[^\)]*rv:[\d\.]+\)/i.test(n)) {
          i.firefoxos = e;
          i.osname = "Firefox OS";
        }
      } else if (c) {
        i = {
          name: "Amazon Silk",
          silk: e,
          version: o(/silk\/(\d+(\.\d+)?)/i)
        };
      } else if (/phantom/i.test(n)) {
        i = {
          name: "PhantomJS",
          phantom: e,
          version: o(/phantomjs\/(\d+(\.\d+)?)/i)
        };
      } else if (/slimerjs/i.test(n)) {
        i = {
          name: "SlimerJS",
          slimer: e,
          version: o(/slimerjs\/(\d+(\.\d+)?)/i)
        };
      } else if (/blackberry|\bbb\d+/i.test(n) || /rim\stablet/i.test(n)) {
        i = {
          name: "BlackBerry",
          osname: "BlackBerry OS",
          blackberry: e,
          version: w || o(/blackberry[\d]+\/(\d+(\.\d+)?)/i)
        };
      } else if (p) {
        i = {
          name: "WebOS",
          osname: "WebOS",
          webos: e,
          version: w || o(/w(?:eb)?osbrowser\/(\d+(\.\d+)?)/i)
        };
        if (/touchpad\//i.test(n)) {
          i.touchpad = e;
        }
      } else if (/bada/i.test(n)) {
        i = {
          name: "Bada",
          osname: "Bada",
          bada: e,
          version: o(/dolfin\/(\d+(\.\d+)?)/i)
        };
      } else if (m) {
        i = {
          name: "Tizen",
          osname: "Tizen",
          tizen: e,
          version: o(/(?:tizen\s?)?browser\/(\d+(\.\d+)?)/i) || w
        };
      } else if (/qupzilla/i.test(n)) {
        i = {
          name: "QupZilla",
          qupzilla: e,
          version: o(/(?:qupzilla)[\s\/](\d+(?:\.\d+)+)/i) || w
        };
      } else if (/chromium/i.test(n)) {
        i = {
          name: "Chromium",
          chromium: e,
          version: o(/(?:chromium)[\s\/](\d+(?:\.\d+)?)/i) || w
        };
      } else if (/chrome|crios|crmo/i.test(n)) {
        i = {
          name: "Chrome",
          chrome: e,
          version: o(/(?:chrome|crios|crmo)\/(\d+(\.\d+)?)/i)
        };
      } else if (s) {
        i = {
          name: "Android",
          version: w
        };
      } else if (/safari|applewebkit/i.test(n)) {
        i = {
          name: "Safari",
          safari: e
        };
        if (w) {
          i.version = w;
        }
      } else if (t) {
        i = {
          name: t == "iphone" ? "iPhone" : t == "ipad" ? "iPad" : "iPod"
        };
        if (w) {
          i.version = w;
        }
      } else {
        i = /googlebot/i.test(n) ? {
          name: "Googlebot",
          googlebot: e,
          version: o(/googlebot\/(\d+(\.\d+))/i) || w
        } : {
          name: o(/^(.*)\/(.*) /),
          version: r(/^(.*)\/(.*) /)
        };
      }
      if (!i.msedge && /(apple)?webkit/i.test(n)) {
        if (/(apple)?webkit\/537\.36/i.test(n)) {
          i.name = i.name || "Blink";
          i.blink = e;
        } else {
          i.name = i.name || "Webkit";
          i.webkit = e;
        }
        if (!i.version && w) {
          i.version = w;
        }
      } else if (!i.opera && /gecko\//i.test(n)) {
        i.name = i.name || "Gecko";
        i.gecko = e;
        i.version = i.version || o(/gecko\/(\d+(\.\d+)?)/i);
      }
      if (i.windowsphone || !s && !i.silk) {
        if (!i.windowsphone && t) {
          i[t] = e;
          i.ios = e;
          i.osname = "iOS";
        } else if (b) {
          i.mac = e;
          i.osname = "macOS";
        } else if (y) {
          i.xbox = e;
          i.osname = "Xbox";
        } else if (v) {
          i.windows = e;
          i.osname = "Windows";
        } else if (h) {
          i.linux = e;
          i.osname = "Linux";
        }
      } else {
        i.android = e;
        i.osname = "Android";
      }
      var O = "";
      if (i.windows) {
        O = function (e) {
          switch (e) {
            case "NT":
              return "NT";
            case "XP":
              return "XP";
            case "NT 5.0":
              return "2000";
            case "NT 5.1":
              return "XP";
            case "NT 5.2":
              return "2003";
            case "NT 6.0":
              return "Vista";
            case "NT 6.1":
              return "7";
            case "NT 6.2":
              return "8";
            case "NT 6.3":
              return "8.1";
            case "NT 10.0":
              return "10";
            default:
              return;
          }
        }(o(/Windows ((NT|XP)( \d\d?.\d)?)/i));
      } else if (i.windowsphone) {
        O = o(/windows phone (?:os)?\s?(\d+(\.\d+)*)/i);
      } else if (i.mac) {
        O = (O = o(/Mac OS X (\d+([_\.\s]\d+)*)/i)).replace(/[_\s]/g, ".");
      } else if (t) {
        O = (O = o(/os (\d+([_\s]\d+)*) like mac os x/i)).replace(/[_\s]/g, ".");
      } else if (s) {
        O = o(/android[ \/-](\d+(\.\d+)*)/i);
      } else if (i.webos) {
        O = o(/(?:web|hpw)os\/(\d+(\.\d+)*)/i);
      } else if (i.blackberry) {
        O = o(/rim\stablet\sos\s(\d+(\.\d+)*)/i);
      } else if (i.bada) {
        O = o(/bada\/(\d+(\.\d+)*)/i);
      } else if (i.tizen) {
        O = o(/tizen[\/\s](\d+(\.\d+)*)/i);
      }
      if (O) {
        i.osversion = O;
      }
      var T = !i.windows && O.split(".")[0];
      if (E || l || t == "ipad" || s && (T == 3 || T >= 4 && !S) || i.silk) {
        i.tablet = e;
      } else if (S || t == "iphone" || t == "ipod" || s || a || i.blackberry || i.webos || i.bada) {
        i.mobile = e;
      }
      if (i.msedge || i.msie && i.version >= 10 || i.yandexbrowser && i.version >= 15 || i.vivaldi && i.version >= 1 || i.chrome && i.version >= 20 || i.samsungBrowser && i.version >= 4 || i.firefox && i.version >= 20 || i.safari && i.version >= 6 || i.opera && i.version >= 10 || i.ios && i.osversion && i.osversion.split(".")[0] >= 6 || i.blackberry && i.version >= 10.1 || i.chromium && i.version >= 20) {
        i.a = e;
      } else if (i.msie && i.version < 10 || i.chrome && i.version < 20 || i.firefox && i.version < 20 || i.safari && i.version < 6 || i.opera && i.version < 10 || i.ios && i.osversion && i.osversion.split(".")[0] < 6 || i.chromium && i.version < 20) {
        i.c = e;
      } else {
        i.x = e;
      }
      return i;
    }
    var o = n(typeof navigator != "undefined" && navigator.userAgent || "");
    function r(e) {
      return e.split(".").length;
    }
    function i(e, n) {
      var o;
      var r = [];
      if (Array.prototype.map) {
        return Array.prototype.map.call(e, n);
      }
      for (o = 0; o < e.length; o++) {
        r.push(n(e[o]));
      }
      return r;
    }
    function t(e) {
      for (var n = Math.max(r(e[0]), r(e[1])), o = i(e, function (e) {
          var o = n - r(e);
          return i((e += new Array(o + 1).join(".0")).split("."), function (e) {
            return new Array(20 - e.length).join("0") + e;
          }).reverse();
        }); --n >= 0;) {
        if (o[0][n] > o[1][n]) {
          return 1;
        }
        if (o[0][n] !== o[1][n]) {
          return -1;
        }
        if (n === 0) {
          return 0;
        }
      }
    }
    function s(e, r, i) {
      var s = o;
      if (typeof r == "string") {
        i = r;
        r = undefined;
      }
      if (r === undefined) {
        r = false;
      }
      if (i) {
        s = n(i);
      }
      var a = "" + s.version;
      for (var l in e) {
        if (e.hasOwnProperty(l) && s[l]) {
          if (typeof e[l] != "string") {
            throw new Error("Browser version in the minVersion map should be a string: " + l + ": " + String(e));
          }
          return t([a, e[l]]) < 0;
        }
      }
      return r;
    }
    o.test = function (e) {
      for (var n = 0; n < e.length; ++n) {
        var r = e[n];
        if (typeof r == "string" && r in o) {
          return true;
        }
      }
      return false;
    };
    o.isUnsupportedBrowser = s;
    o.compareVersions = t;
    o.check = function (e, n, o) {
      return !s(e, n, o);
    };
    o._detect = n;
    o.detect = n;
    return o;
  };
  if (e !== undefined && e.exports) {
    e.exports = r();
  } else {
    o(2)("bowser", r);
  }
}, function (e, n, o) {
  e.exports = o.p + "pcol_1_0_0/71d7e9a206dbcc1777cadd7484cc700e.jpg";
}, function (e, n) {
  e.exports = function () {
    throw new Error("define cannot be used indirect");
  };
}, function (e, n) {
  /*! modernizr 3.6.0 (Custom Build) | MIT *
   * https://modernizr.com/download/?-webgl-setclasses !*/
  (function (e, n, o) {
    function r(e, n) {
      return typeof e === n;
    }
    function i() {
      if (typeof n.createElement != "function") {
        return n.createElement(arguments[0]);
      } else if (c) {
        return n.createElementNS.call(n, "http://www.w3.org/2000/svg", arguments[0]);
      } else {
        return n.createElement.apply(n, arguments);
      }
    }
    var t = [];
    var s = [];
    var a = {
      _version: "3.6.0",
      _config: {
        classPrefix: "",
        enableClasses: true,
        enableJSClass: true,
        usePrefixes: true
      },
      _q: [],
      on: function (e, n) {
        var o = this;
        setTimeout(function () {
          n(o[e]);
        }, 0);
      },
      addTest: function (e, n, o) {
        s.push({
          name: e,
          fn: n,
          options: o
        });
      },
      addAsyncTest: function (e) {
        s.push({
          name: null,
          fn: e
        });
      }
    };
    function l() {}
    l.prototype = a;
    l = new l();
    var d = n.documentElement;
    var c = d.nodeName.toLowerCase() === "svg";
    l.addTest("webgl", function () {
      var n = i("canvas");
      var o = "probablySupportsContext" in n ? "probablySupportsContext" : "supportsContext";
      if (o in n) {
        return n[o]("webgl") || n[o]("experimental-webgl");
      } else {
        return "WebGLRenderingContext" in e;
      }
    });
    (function () {
      var e;
      var n;
      var o;
      var i;
      var a;
      var d;
      for (var c in s) {
        if (s.hasOwnProperty(c)) {
          e = [];
          if ((n = s[c]).name && (e.push(n.name.toLowerCase()), n.options && n.options.aliases && n.options.aliases.length)) {
            for (o = 0; o < n.options.aliases.length; o++) {
              e.push(n.options.aliases[o].toLowerCase());
            }
          }
          i = r(n.fn, "function") ? n.fn() : n.fn;
          a = 0;
          for (; a < e.length; a++) {
            if ((d = e[a].split(".")).length === 1) {
              l[d[0]] = i;
            } else {
              if (!!l[d[0]] && !(l[d[0]] instanceof Boolean)) {
                l[d[0]] = new Boolean(l[d[0]]);
              }
              l[d[0]][d[1]] = i;
            }
            t.push((i ? "" : "no-") + d.join("-"));
          }
        }
      }
    })();
    (function (e) {
      var n = d.className;
      var o = l._config.classPrefix || "";
      if (c) {
        n = n.baseVal;
      }
      if (l._config.enableJSClass) {
        var r = new RegExp("(^|\\s)" + o + "no-js(\\s|$)");
        n = n.replace(r, "$1" + o + "js$2");
      }
      if (l._config.enableClasses) {
        n += " " + o + e.join(" " + o);
        if (c) {
          d.className.baseVal = n;
        } else {
          d.className = n;
        }
      }
    })(t);
    delete a.addTest;
    delete a.addAsyncTest;
    for (var u = 0; u < l._q.length; u++) {
      l._q[u]();
    }
    e.Modernizr = l;
  })(window, document);
},, function (e, n, o) {},,, function (e, n, o) {}, function (e, n, o) {
  "use strict";

  o.r(n);
  o(8);
  o(5);
  o(3);
  var r = o(0);
  var i = o.n(r);
  const t = window.gtag;
  function s(e, n, r) {
    let i = document.getElementById("intro");
    let t = i.querySelector("h2");
    let s = i.querySelector("p");
    t.innerHTML = e;
    s.innerHTML = n;
    i.style.visibility = "visible";
    let a = o(1);
    i.style.backgroundImage = "url(" + a + ")";
    if (r) {
      i.querySelector(".browsers").innerHTML = "<img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/firefox/firefox_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/chrome/chrome_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/safari/safari_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/edge/edge_64x64.png\">";
    }
  }
  if (i.a.mobile || i.a.tablet) {
    s("UNSUPPORTED DEVICE...", "MOBILE DEVICES ARE TEMPORARILY NOT SUPPORTED. PLEASE VISIT THIS SITE ON DESKTOP, AND USE ONE OF THE LATEST MODERN BROWSERS TO PLAY THIS GAME.", true);
    t("event", "startup", {
      event_category: "game_page",
      event_label: "mobile",
      value: 0
    });
  } else if (i.a.msie) {
    s("UNSUPPORTED BROWSER...", "YOUR CURRENT BROWSER IS NOT SUPPORTED. PLEASE USE ONE OF THE FOLLOWING SUPPORTED BROWSERS AND TRY AGAIN.", true);
    t("event", "startup", {
      event_category: "game_page",
      event_label: "ie",
      value: 0
    });
  } else if (Modernizr.webgl) {
    Promise.all([o.e(0), o.e(1)]).then(o.bind(null, 10)).then(function (e) {
      document.getElementById("intro").remove();
      t("event", "startup", {
        event_category: "game_page",
        event_label: "success",
        value: 1
      });
      new (0, e.default)().launch({
        first_name: "PLAYER 1",
        id: "user",
        picture: {
          data: {
            url: "xxx"
          }
        }
      });
    }).catch(function (e) {
      s("LAUNCH ERROR...", "AN ERROR OCCURRED WHEN LAUNCHING THE GAME, PLEASE TRY AGAIN LATER...", false);
      t("event", "startup", {
        event_category: "game_page",
        event_label: "launch_error",
        value: 0
      });
    });
  } else {
    s("UNSUPPORTED BROWSER...", "IT LOOKS THAT THE CURRENT BROWSER DOES NOT SUPPORT WEBGL. PLEASE CHANGE TO ANOTHER WEBGL SUPPORTED BROWSER TO PLAY THIS GAME. ( SUCH AS BELOW, LATEST FIREFOX IS RECOMMENDED )", true);
    t("event", "startup", {
      event_category: "game_page",
      event_label: "no_webgl",
      value: 0
    });
  }
}]);