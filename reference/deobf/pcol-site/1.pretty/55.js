const s = Object.create(null);
s["std-sno"] = require("./54.js");
const n = Object.create(null);
module.exports = {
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