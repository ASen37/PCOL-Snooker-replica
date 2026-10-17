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