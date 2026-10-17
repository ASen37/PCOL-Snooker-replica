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
module.exports = n;