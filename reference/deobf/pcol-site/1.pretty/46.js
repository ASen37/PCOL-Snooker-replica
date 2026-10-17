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
module.exports = i;