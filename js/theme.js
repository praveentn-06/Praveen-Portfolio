/* =========================================================
   Day / Night theme
   - default follows the visitor's local time (night 7pm–6am)
   - the toggle saves a manual choice
   - switching uses a circular reveal (View Transitions API)
   - fires a "themechange" event that scene.js / globe.js listen to
   ========================================================= */
(function () {
  "use strict";

  var root = document.documentElement;
  var btn = document.getElementById("themeBtn");
  var meta = document.querySelector('meta[name="theme-color"]');
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function autoTheme() {
    var h = new Date().getHours();
    return h >= 19 || h < 6 ? "night" : "day";
  }
  function saved() {
    try { var t = localStorage.getItem("theme"); return t === "day" || t === "night" ? t : null; } catch (e) { return null; }
  }
  function current() { return root.getAttribute("data-theme") === "night" ? "night" : "day"; }

  function apply(theme, instant) {
    root.setAttribute("data-theme", theme);
    if (meta) meta.setAttribute("content", theme === "night" ? "#14110f" : "#f3ede4");
    if (btn) btn.setAttribute("aria-label", theme === "night" ? "Switch to day mode" : "Switch to night mode");
    document.dispatchEvent(new CustomEvent("themechange", { detail: { night: theme === "night", instant: !!instant } }));
  }

  // sync everything with the theme chosen in <head>
  apply(current(), true);

  if (btn) {
    btn.addEventListener("click", function () {
      var next = current() === "night" ? "day" : "night";
      try { localStorage.setItem("theme", next); } catch (e) {}

      if (!document.startViewTransition || reduceMotion) { apply(next, false); return; }

      // circular reveal growing out of the button
      var r = btn.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      var vt = document.startViewTransition(function () {
        apply(next, true);
        // let the WebGL canvases paint the new colours before the snapshot
        return new Promise(function (res) { requestAnimationFrame(function () { requestAnimationFrame(res); }); });
      });
      vt.ready.then(function () {
        root.animate(
          { clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + radius + "px at " + x + "px " + y + "px)"] },
          { duration: 900, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" }
        );
      }).catch(function () {});
    });
  }

  // follow the clock while the visitor has not chosen manually
  setInterval(function () {
    if (!saved() && autoTheme() !== current()) apply(autoTheme(), false);
  }, 5 * 60 * 1000);
})();
