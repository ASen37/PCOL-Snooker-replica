const s = require("./47.js");
const n = require("./46.js");
const r = require("./13.js");
const a = r.exts.uv4pg;
const o = require("./25.js");
module.exports = new class extends s {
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