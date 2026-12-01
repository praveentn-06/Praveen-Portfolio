/* =========================================================
   Living world
   - live weather of your home town (Open-Meteo, free, no key)
     → rain / storm / snow / mist / clouds / sun effects
   - real sky colours from your town's actual sunrise & sunset
     (dawn · day · golden hour · dusk · night)
   - a hero widget shows it; clicking it previews other weather
   Home coordinates come from the travel list (.place[data-home]).
   ========================================================= */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var widget = document.getElementById("weather");
  var wIcon = document.getElementById("weatherIcon");
  var wText = document.getElementById("weatherText");
  var wMode = document.getElementById("weatherMode");
  var flash = document.getElementById("flash");
  var canvas = document.getElementById("rain");
  if (!widget || !canvas) return;

  var homeEl = document.querySelector(".place[data-home]");
  var LAT = homeEl ? parseFloat(homeEl.dataset.lat) : 13.08;
  var LON = homeEl ? parseFloat(homeEl.dataset.lon) : 80.27;
  var CITY = (widget.dataset.city || "my city").trim();

  var LABELS = { clear: "Clear sky", clouds: "Cloudy", mist: "Misty", rain: "Rain", storm: "Thunderstorm", snow: "Snow" };
  var ICONS = { clear: "☀", clouds: "☁", mist: "≋", rain: "☂", storm: "⚡", snow: "❄" };
  var PREVIEW = ["live", "clear", "clouds", "mist", "rain", "storm", "snow"];

  var live = { type: "clear", temp: null, phase: null, ok: false };
  var previewIdx = 0;
  var current = "clear";

  /* ---------- Weather code → type ---------- */
  function typeFromCode(c) {
    if (c === 0 || c === 1) return "clear";
    if (c === 2 || c === 3) return "clouds";
    if (c === 45 || c === 48) return "mist";
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return "rain";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
    if (c >= 95) return "storm";
    return "clear";
  }

  /* ---------- Sky phase ---------- */
  function minutesOf(iso) { var t = iso.split("T")[1].split(":"); return +t[0] * 60 + +t[1]; }
  function phaseFor(now, rise, set) {
    if (now < rise - 40 || now > set + 45) return "night";
    if (now < rise + 50) return "dawn";
    if (now > set) return "dusk";
    if (now > set - 70) return "golden";
    return "day";
  }
  var PHASE_LABEL = { dawn: "Sunrise", day: "Daytime", golden: "Golden hour", dusk: "Dusk", night: "Night" };

  function setPhase(phase) {
    live.phase = phase;
    document.documentElement.setAttribute("data-sky", phase);
  }

  // fallback: estimate from the visitor's clock until the API answers
  (function () {
    var d = new Date();
    setPhase(phaseFor(d.getHours() * 60 + d.getMinutes(), 6 * 60 + 10, 18 * 60 + 10));
  })();

  /* ---------- Fetch live data ---------- */
  function load() {
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + LAT + "&longitude=" + LON +
      "&current=temperature_2m,weather_code,is_day&daily=sunrise,sunset&timezone=auto&forecast_days=1";
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) {
        live.ok = true;
        live.type = typeFromCode(data.current.weather_code);
        live.temp = Math.round(data.current.temperature_2m);
        setPhase(phaseFor(minutesOf(data.current.time), minutesOf(data.daily.sunrise[0]), minutesOf(data.daily.sunset[0])));
        if (PREVIEW[previewIdx] === "live") apply(live.type);
      })
      .catch(function () { if (PREVIEW[previewIdx] === "live") apply("clear"); });
  }
  load();
  setInterval(load, 15 * 60 * 1000);

  /* ---------- Widget ---------- */
  function render() {
    var mode = PREVIEW[previewIdx];
    wIcon.textContent = ICONS[current];
    var parts = [];
    if (mode === "live" && live.temp !== null) parts.push(live.temp + "°");
    parts.push(LABELS[current]);
    if (live.phase) parts.push(PHASE_LABEL[live.phase] + " in " + CITY);
    wText.textContent = parts.join(" · ");
    wMode.textContent = mode === "live" ? (live.ok ? "Live" : "Offline") : "Preview";
    widget.setAttribute("data-mode", mode === "live" ? "live" : "preview");
  }

  widget.addEventListener("click", function () {
    previewIdx = (previewIdx + 1) % PREVIEW.length;
    var mode = PREVIEW[previewIdx];
    apply(mode === "live" ? live.type : mode);
  });

  /* ---------- Apply a weather type ---------- */
  function apply(type) {
    current = type;
    document.documentElement.setAttribute("data-weather", type);
    if (window.Scene) window.Scene.setWeather(type);
    setupParticles(type);
    render();
  }

  /* ---------- Rain / snow / window drops (2D canvas) ---------- */
  var ctx = canvas.getContext("2d");
  var W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  var drops = [], beads = [], flakes = [];
  var running = false, lastT = 0, nextBolt = 0, rafId = 0;

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  function setupParticles(type) {
    drops = []; beads = []; flakes = [];
    if (reduceMotion) { stop(); return; }
    var heavy = type === "storm";
    if (type === "rain" || type === "storm") {
      var n = heavy ? 380 : 200;
      for (var i = 0; i < n; i++) drops.push(newDrop(true));
      for (var j = 0; j < (heavy ? 26 : 16); j++) beads.push(newBead(true));
    }
    if (type === "snow") for (var k = 0; k < 160; k++) flakes.push(newFlake(true));
    nextBolt = performance.now() + 2500;
    if (drops.length || flakes.length) { if (heroVisible) start(); } else stop();
  }

  function newDrop(anywhere) {
    return { x: Math.random() * (W + 200) - 100, y: anywhere ? Math.random() * H : -20 - Math.random() * 100, len: 10 + Math.random() * 18, v: 900 + Math.random() * 500, w: 0.6 + Math.random() * 0.8 };
  }
  // drops sliding down the "window" (the screen)
  function newBead(anywhere) {
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, r: 2 + Math.random() * 4.5, v: 0, wait: Math.random() * 3 };
  }
  function newFlake(anywhere) {
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, r: 1 + Math.random() * 2.6, v: 30 + Math.random() * 50, ph: Math.random() * 6.28 };
  }

  // exactly one animation loop at a time
  function start() {
    if (running) return;
    running = true;
    lastT = performance.now();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(rafId); ctx.clearRect(0, 0, W, H); }

  // the weather belongs to the hero: it fades out once you scroll on, so text stays easy to read
  var heroVisible = true;
  canvas.style.transition = "opacity 0.8s ease";
  // main.js says when the hero has scrolled away (event detail: true = hero on screen)
  document.addEventListener("herovisibility", function (e) {
    heroVisible = !!e.detail;
    canvas.style.opacity = heroVisible ? "1" : "0";
    if (heroVisible) { if (drops.length || flakes.length) start(); }
    else setTimeout(function () { if (!heroVisible) stop(); }, 900);
  });

  function frame(now) {
    if (!running) return;
    var dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;
    ctx.clearRect(0, 0, W, H);
    var night = document.documentElement.getAttribute("data-theme") === "night";
    var wind = current === "storm" ? 0.32 : 0.16;

    // falling rain
    if (drops.length) {
      ctx.strokeStyle = night ? "rgba(190,210,255,0.28)" : "rgba(70,80,100,0.22)";
      ctx.lineCap = "round";
      ctx.beginPath();
      for (var i = 0; i < drops.length; i++) {
        var d = drops[i];
        d.y += d.v * dt; d.x += d.v * wind * dt;
        if (d.y > H + 20) { drops[i] = newDrop(false); continue; }
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * wind, d.y - d.len);
      }
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // beads on the glass: wait, then slide and leave a faint trail
    for (var b = 0; b < beads.length; b++) {
      var bd = beads[b];
      if (bd.wait > 0) bd.wait -= dt;
      else { bd.v = Math.min(bd.v + 60 * dt * bd.r, 120); bd.y += bd.v * dt; bd.x += Math.sin(bd.y * 0.05) * 0.2; }
      if (bd.y > H + 10) { beads[b] = newBead(false); continue; }
      var g = ctx.createRadialGradient(bd.x - bd.r * 0.3, bd.y - bd.r * 0.3, 0, bd.x, bd.y, bd.r);
      g.addColorStop(0, night ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.85)");
      g.addColorStop(0.6, night ? "rgba(160,190,255,0.12)" : "rgba(160,175,200,0.18)");
      g.addColorStop(1, night ? "rgba(160,190,255,0.3)" : "rgba(90,100,120,0.28)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bd.x, bd.y, bd.r, 0, Math.PI * 2);
      ctx.fill();
      if (bd.v > 5) {
        ctx.strokeStyle = night ? "rgba(190,210,255,0.08)" : "rgba(90,100,120,0.08)";
        ctx.lineWidth = bd.r * 0.6;
        ctx.beginPath();
        ctx.moveTo(bd.x, bd.y - bd.r);
        ctx.lineTo(bd.x, bd.y - bd.r - 40);
        ctx.stroke();
      }
    }

    // snow
    if (flakes.length) {
      ctx.fillStyle = night ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.95)";
      ctx.shadowColor = night ? "rgba(255,255,255,0.4)" : "rgba(80,90,110,0.35)";
      ctx.shadowBlur = 4;
      ctx.beginPath();
      for (var f = 0; f < flakes.length; f++) {
        var fl = flakes[f];
        fl.y += fl.v * dt; fl.ph += dt; fl.x += Math.sin(fl.ph) * 0.4;
        if (fl.y > H + 10) { flakes[f] = newFlake(false); continue; }
        ctx.moveTo(fl.x + fl.r, fl.y);
        ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // lightning
    if (current === "storm" && heroVisible && now > nextBolt) {
      nextBolt = now + 6000 + Math.random() * 9000;
      lightning();
    }

    rafId = requestAnimationFrame(frame);
  }

  function lightning() {
    if (!flash) return;
    flash.animate(
      [{ opacity: 0 }, { opacity: 0.85, offset: 0.05 }, { opacity: 0.1, offset: 0.15 }, { opacity: 0.6, offset: 0.22 }, { opacity: 0 }],
      { duration: 900, easing: "ease-out" }
    );
    if (window.Scene) window.Scene.flare(1.6);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { running = false; cancelAnimationFrame(rafId); }
    else if (drops.length || flakes.length) start();
  });

  // the sky / mist / sunbeam layers are driven by CSS through
  // data-sky and data-weather on <html>
  render();
})();
