require("./8.js");
require("./5.js");
require("./3.js");
import * as r from "./0.js";
var i = r;
const t = window.gtag;
function s(e, n, r) {
  let i = document.getElementById("intro");
  let t = i.querySelector("h2");
  let s = i.querySelector("p");
  t.innerHTML = e;
  s.innerHTML = n;
  i.style.visibility = "visible";
  let a = require("./1.js");
  i.style.backgroundImage = "url(" + a + ")";
  if (r) {
    i.querySelector(".browsers").innerHTML = "<img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/firefox/firefox_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/chrome/chrome_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/safari/safari_64x64.png\"><img src=\"https://cdnjs.cloudflare.com/ajax/libs/browser-logos/45.8.0/edge/edge_64x64.png\">";
  }
}
if (i.mobile || i.tablet) {
  s("UNSUPPORTED DEVICE...", "MOBILE DEVICES ARE TEMPORARILY NOT SUPPORTED. PLEASE VISIT THIS SITE ON DESKTOP, AND USE ONE OF THE LATEST MODERN BROWSERS TO PLAY THIS GAME.", true);
  t("event", "startup", {
    event_category: "game_page",
    event_label: "mobile",
    value: 0
  });
} else if (i.msie) {
  s("UNSUPPORTED BROWSER...", "YOUR CURRENT BROWSER IS NOT SUPPORTED. PLEASE USE ONE OF THE FOLLOWING SUPPORTED BROWSERS AND TRY AGAIN.", true);
  t("event", "startup", {
    event_category: "game_page",
    event_label: "ie",
    value: 0
  });
} else if (Modernizr.webgl) {
  Promise.all([require.e(0), require.e(1)]).then(require.bind(null, 10)).then(function (e) {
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