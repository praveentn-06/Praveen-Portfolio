/* =========================================================
   Moments — 3D curved photo carousel (Three.js r128)
   Photos sit on two rows of a cylinder around the camera; the rows
   turn in opposite directions. Drag or scroll to spin; the photos bend and split colour
   with speed; tap one to open it.
   Source photos are the .shot figures inside #moments
   (add <img> inside each .shot__img to use your own pictures).
   ========================================================= */
(function () {
  "use strict";

  var section = document.getElementById("moments");
  var wrap = document.getElementById("carousel");
  var canvas = document.getElementById("carouselCanvas");
  if (!section || !wrap || !canvas || !window.THREE) return;

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var shots = Array.prototype.slice.call(section.querySelectorAll(".shot"));
  if (!shots.length) return;

  var renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true }); }
  catch (e) { return; }
  if (renderer.debug) renderer.debug.checkShaderErrors = false; // don't freeze the page waiting for shader compiles
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputEncoding = THREE.sRGBEncoding;
  section.classList.add("has-carousel");

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  /* ---------- Layout: rows on a cylinder ---------- */
  var ROWS = 2;
  var R = 7;
  var count = 16;                       // slots per row (photos repeat to fill the ring)
  var spacing = (Math.PI * 2) / count;
  var itemW = spacing * R * 0.84;
  var itemH = itemW * 1.32;
  var GAP = itemH * 0.1;
  var rows = [];
  for (var r = 0; r < ROWS; r++) { var g = new THREE.Group(); g.position.y = ((ROWS - 1) / 2 - r) * (itemH + GAP); scene.add(g); rows.push(g); }

  var geo = new THREE.PlaneGeometry(itemW, itemH, 32, 8);
  var pos = geo.attributes.position;
  for (var v = 0; v < pos.count; v++) {
    var a = pos.getX(v) / R;
    pos.setX(v, R * Math.sin(a));
    pos.setZ(v, R * (1 - Math.cos(a))); // curve towards the viewer
  }
  geo.computeVertexNormals();

  var VERT = [
    "uniform float uVel; uniform float uHover;",
    "varying vec2 vUv;",
    "void main(){",
    "  vUv = uv;",
    "  vec3 p = position;",
    "  p.y += sin(uv.x * 3.14159) * uVel * 0.9;",
    "  p.z += uHover * 0.35 + sin(uv.y * 3.14159) * abs(uVel) * 0.6;",
    "  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);",
    "}"
  ].join("\n");
  var FRAG = [
    "uniform sampler2D uTex; uniform float uVel; uniform float uHover; uniform float uAspect; uniform vec2 uCover;",
    "varying vec2 vUv;",
    "float rounded(vec2 uv, float r){",
    "  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);",
    "  vec2 b = vec2(uAspect, 1.0) * 0.5 - r;",
    "  vec2 q = abs(p) - b;",
    "  return length(max(q, 0.0)) - r;",
    "}",
    "void main(){",
    "  vec2 uv = (vUv - 0.5) * uCover * (1.0 - uHover * 0.06) + 0.5;",
    "  vec2 off = vec2(uVel * 0.03, 0.0);",
    "  vec3 col = vec3(texture2D(uTex, uv + off).r, texture2D(uTex, uv).g, texture2D(uTex, uv - off).b);",
    "  float d = rounded(vUv, 0.06);",
    "  float a = 1.0 - smoothstep(-0.004, 0.004, d);",
    "  gl_FragColor = vec4(col, a);",
    "}"
  ].join("\n");

  /* ---------- Textures (photo, or a generated placeholder) ---------- */
  var GRADS = {
    g1: ["linear", ["#ffb347", 0], ["#ff6a1a", 0.6], ["#8a2c0a", 1]],
    g2: ["linear", ["#2a2b2f", 0], ["#0f0f11", 1]],
    g3: ["linear", ["#d9dade", 0], ["#9a9ca4", 1]],
    g4: ["radial", ["#ffd59a", 0], ["#ff8a3c", 0.45], ["#3a2a22", 1]],
    g5: ["linear", ["#c9cbd0", 0], ["#5b5d64", 1]],
    g6: ["linear", ["#9fd3c7", 0], ["#3f8f88", 0.6], ["#163b3a", 1]],
    g7: ["linear", ["#f6d365", 0], ["#fda085", 0.6], ["#7a3b2e", 1]],
    g8: ["linear", ["#a18cd1", 0], ["#5f4b8b", 0.6], ["#1f1a3a", 1]],
    g9: ["linear", ["#ffd1a6", 0], ["#e8735a", 0.6], ["#4a1f2b", 1]],
    g10: ["linear", ["#e0e4ea", 0], ["#8a96a8", 0.6], ["#2c3440", 1]],
    g11: ["radial", ["#fff0c2", 0], ["#f2a23a", 0.45], ["#5a2a10", 1]],
    g12: ["linear", ["#f8c8d4", 0], ["#d16b86", 0.6], ["#4b1c2b", 1]]
  };

  var grain = null;
  function grainTile() {
    if (grain) return grain;
    grain = document.createElement("canvas");
    grain.width = grain.height = 96;
    var g = grain.getContext("2d"), d = g.createImageData(96, 96);
    for (var i = 0; i < d.data.length; i += 4) {
      var v = Math.random() < 0.5 ? 0 : 255;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 10;
    }
    g.putImageData(d, 0, 0);
    return grain;
  }

  function placeholder(shot) {
    var w = 600, h = 790;
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var x = c.getContext("2d");
    var box = shot.querySelector(".shot__img");
    var key = Object.keys(GRADS).filter(function (k) { return box.classList.contains(k); })[0] || "g3";
    var spec = GRADS[key];
    var g = spec[0] === "radial"
      ? x.createRadialGradient(w * 0.3, h * 0.3, 0, w * 0.3, h * 0.3, h * 0.9)
      : x.createLinearGradient(0, 0, w * 0.5, h);
    spec.slice(1).forEach(function (s) { g.addColorStop(s[1], s[0]); });
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    // soft light leak + grain for a film look
    var leak = x.createRadialGradient(w * 0.85, h * 0.1, 0, w * 0.85, h * 0.1, w * 0.8);
    leak.addColorStop(0, "rgba(255,255,255,0.35)");
    leak.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = leak; x.fillRect(0, 0, w, h);
    // film grain from one small tile (per-pixel noise over the whole card froze the page)
    x.fillStyle = x.createPattern(grainTile(), "repeat");
    x.fillRect(0, 0, w, h);
    x.fillStyle = "rgba(255,255,255,0.85)";
    var cap = (shot.querySelector("figcaption") || {}).textContent || "";
    x.font = "italic 64px 'Instrument Serif', Georgia, serif";
    x.fillText(cap.split("·")[0].trim(), 32, h - 70);
    x.font = "500 22px 'JetBrains Mono', monospace";
    x.fillText((cap.split("·")[1] || "").trim(), 34, h - 32);
    return c;
  }

  function texture(source) {
    var t = new THREE.Texture(source);
    t.encoding = THREE.sRGBEncoding;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }

  // placeholders are painted once the web fonts are ready, one per idle moment,
  // so building them never freezes the page
  var blank = document.createElement("canvas");
  blank.width = blank.height = 2;
  var paintQueue = [];
  function paintNext(deadline) {
    while (paintQueue.length && (!deadline || deadline.timeRemaining() > 8)) {
      var job = paintQueue.shift();
      if (job.entry.photo) continue;
      job.entry.tex.image = placeholder(job.shot);
      job.entry.tex.needsUpdate = true;
      if (!deadline) break;
    }
    if (paintQueue.length) idle(paintNext);
  }
  function idle(fn) { if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: 600 }); else setTimeout(fn, 40); }
  var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(function () { idle(paintNext); });

  var shotTex = shots.map(function (shot) {
    var entry = { tex: texture(blank), aspect: 600 / 790, photo: false };
    paintQueue.push({ entry: entry, shot: shot });
    var im = shot.querySelector("img");
    if (im) {
      var load = new Image();
      load.onload = function () {
        try {
          var probe = document.createElement("canvas").getContext("2d");
          probe.drawImage(load, 0, 0, 1, 1);
          probe.getImageData(0, 0, 1, 1); // readable? (not from file://)
        } catch (e) { return; }
        entry.photo = true;
        entry.tex.image = load;
        entry.tex.needsUpdate = true;
        entry.aspect = load.naturalWidth / load.naturalHeight;
        items.forEach(function (it) { if (it.entry === entry) cover(it); });
      };
      load.src = im.currentSrc || im.src;
    }
    return entry;
  });

  /* ---------- Items ---------- */
  var items = [];
  var frameAspect = itemW / itemH;
  function cover(it) {
    var u = it.mesh.material.uniforms.uCover.value;
    if (frameAspect > it.entry.aspect) u.set(1, it.entry.aspect / frameAspect);
    else u.set(frameAspect / it.entry.aspect, 1);
  }
  // each row starts at a different photo, so the two rows never show the same one together
  var rowStart = Math.max(1, Math.round(shots.length / ROWS) + 1);
  for (var n = 0; n < count * ROWS; n++) {
    var row = Math.floor(n / count), i = n % count;
    var shotIndex = (i + row * rowStart) % shots.length;
    var entry = shotTex[shotIndex];
    var m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: entry.tex }, uVel: { value: 0 }, uHover: { value: 0 },
        uAspect: { value: frameAspect }, uCover: { value: new THREE.Vector2(1, 1) }
      },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, side: THREE.DoubleSide
    }));
    m.material.toneMapped = false;
    var angle = i * spacing;
    m.position.set(R * Math.sin(angle), 0, -R * Math.cos(angle));
    m.rotation.y = -angle;
    m.userData.index = shotIndex;
    rows[row].add(m);
    var it = { mesh: m, entry: entry, hover: 0 };
    items.push(it);
    cover(it);
  }

  /* ---------- Size ---------- */
  function resize() {
    var w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // both rows together fill most of the view height (less on narrow phones so neighbours peek in)
    var totalH = ROWS * itemH + (ROWS - 1) * GAP;
    var fill = w < 600 ? 0.62 : 0.86;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((totalH / fill) / 2 / R));
    camera.updateProjectionMatrix();
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  window.addEventListener("resize", resize);
  resize();

  /* ---------- Interaction ---------- */
  var offset = 0, target = 0, prev = 0, vel = 0;
  var dragging = false, moved = 0, lastX = 0, lastInput = 0;

  // which photo of the top row is in front (item i is centred when the rotation equals i · spacing)
  function frontIndex() {
    var i = Math.round(offset / spacing);
    return ((i % count) + count) % count;
  }

  // keyboard: arrows spin, Enter / Space opens the photo in front
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.addEventListener("keydown", function (e) {
    if (e.key === "ArrowRight") { target += spacing; lastInput = performance.now(); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { target -= spacing; lastInput = performance.now(); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIndex(items[frontIndex()].mesh.userData.index); }
  });

  canvas.addEventListener("pointerdown", function (e) {
    lastInput = performance.now();
    dragging = true; moved = 0; lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", function (e) {
    hoverAt(e);
    if (!dragging) return;
    var dx = e.clientX - lastX;
    lastX = e.clientX;
    moved += Math.abs(dx);
    target -= dx * 0.0035;
  });
  canvas.addEventListener("pointerup", function (e) {
    dragging = false;
    if (moved < 6) open(e);
  });
  canvas.addEventListener("pointercancel", function () { dragging = false; });
  canvas.addEventListener("pointerleave", function () { hovered = null; });

  var lastScroll = window.scrollY;
  window.addEventListener("scroll", function () {
    var dy = window.scrollY - lastScroll;
    lastScroll = window.scrollY;
    if (visible && !reduceMotion) { target += dy * 0.0011; lastInput = performance.now(); }
  }, { passive: true });

  var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), hovered = null;
  function pick(e) {
    var r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(rows, true);
    return hits.length ? hits[0].object : null;
  }
  function hoverAt(e) { hovered = pick(e); }

  /* ---------- Lightbox ---------- */
  var box = document.createElement("div");
  box.className = "lightbox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Photo");
  box.innerHTML = '<button class="lightbox__close icon-btn" aria-label="Close photo">✕</button><figure class="lightbox__figure"></figure>';
  document.body.appendChild(box);
  var fig = box.querySelector(".lightbox__figure");
  var closeBtn = box.querySelector(".lightbox__close");
  var returnFocus = null;

  function open(e) {
    var hit = pick(e);
    if (hit) openIndex(hit.userData.index);
  }
  function openIndex(index) {
    var shot = shots[index];
    if (!shot) return;
    fig.innerHTML = "";
    fig.appendChild(shot.querySelector(".shot__img").cloneNode(true));
    var cap = shot.querySelector("figcaption");
    if (cap) fig.appendChild(cap.cloneNode(true));
    returnFocus = document.activeElement;
    box.classList.add("is-open");
    closeBtn.focus({ preventScroll: true });
    if (window.__lenis) window.__lenis.stop();
  }
  function isOpen() { return box.classList.contains("is-open"); }
  function close() {
    if (!isOpen()) return;
    box.classList.remove("is-open");
    if (window.__lenis) window.__lenis.start();
    if (returnFocus && returnFocus.focus) returnFocus.focus({ preventScroll: true });
  }
  box.addEventListener("click", function (e) { if (e.target === box || e.target.closest(".lightbox__close")) close(); });
  document.addEventListener("keydown", function (e) {
    if (!isOpen()) return;
    if (e.key === "Escape") close();
    if (e.key === "Tab") { e.preventDefault(); closeBtn.focus(); } // keep focus inside the dialog
  });

  /* ---------- Loop (only while visible) ---------- */
  var visible = false, raf = 0;
  new IntersectionObserver(function (en) {
    visible = en[en.length - 1].isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(loop);
  }, { threshold: 0.05 }).observe(wrap);

  function loop() {
    raf = 0;
    if (!visible) return;
    // when idle, settle so a photo sits in the centre (no empty gap in front)
    if (!dragging && performance.now() - lastInput > 900) {
      var snap = Math.round(target / spacing) * spacing;
      target += (snap - target) * 0.08;
    }
    offset += (target - offset) * 0.08;
    vel = Math.max(-0.6, Math.min(0.6, (offset - prev) * 12));
    prev = offset;
    rows.forEach(function (g, r) { g.rotation.y = r % 2 ? -offset : offset; });
    items.forEach(function (it) {
      it.hover += ((it.mesh === hovered ? 1 : 0) - it.hover) * 0.12;
      it.mesh.material.uniforms.uHover.value = it.hover;
      it.mesh.material.uniforms.uVel.value = reduceMotion ? 0 : vel;
    });
    canvas.style.cursor = hovered ? "pointer" : "grab";
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }
})();
