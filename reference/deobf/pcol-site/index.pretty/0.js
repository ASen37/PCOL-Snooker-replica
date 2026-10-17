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
if (module !== undefined && module.exports) {
  module.exports = r();
} else {
  require("./2.js")("bowser", r);
}