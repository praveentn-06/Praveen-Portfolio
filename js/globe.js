/* =========================================================
   Interactive travel globe (Three.js r128)
   - land drawn as dots (world-atlas + topojson-client)
   - glowing pins + flying arcs from home to each place
   - drag to spin, click a pin / list item to fly there
   Places come from the <button class="place"> list in index.html.
   ========================================================= */
(function () {
  "use strict";

  // Only the home town so far? Hide the section (and its nav link) until more places are added.
  if (document.querySelectorAll(".place").length < 2) {
    var travelSection = document.getElementById("travel");
    if (travelSection) travelSection.hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll('a[href="#travel"]'), function (a) { a.remove(); });
    return;
  }

  var wrap = document.getElementById("globe");
  var canvas = document.getElementById("globeCanvas");
  if (!wrap || !canvas) return;

  if (!window.THREE) { wrap.classList.add("globe--fallback"); return; }

  var LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";
  var D = Math.PI / 180;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var isMobile = window.matchMedia("(max-width: 820px)").matches;

  /* ---------- Renderer ---------- */
  var renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); }
  catch (e) { wrap.classList.add("globe--fallback"); return; }
  if (renderer.debug) renderer.debug.checkShaderErrors = false; // don't freeze the page waiting for shader compiles
  var PR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(PR);
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 4.7);

  var hemi = new THREE.HemisphereLight(0xffffff, 0xb9bbc2, 0.85);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xffffff, 0.6);
  sun.position.set(-3, 3, 4);
  scene.add(sun);

  var globe = new THREE.Group();
  scene.add(globe);

  /* ---------- Base sphere, grid & atmosphere ---------- */
  var baseMat = new THREE.MeshStandardMaterial({ color: 0xfbf7f1, roughness: 0.9, metalness: 0 });
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), baseMat));

  var gridPts = [];
  for (var lat = -60; lat <= 60; lat += 30) {
    for (var lon = -180; lon < 180; lon += 4) {
      gridPts.push(ll(lat, lon, 1.001), ll(lat, lon + 4, 1.001));
    }
  }
  for (var lo = -180; lo < 180; lo += 30) {
    for (var la = -86; la < 86; la += 4) {
      gridPts.push(ll(la, lo, 1.001), ll(la + 4, lo, 1.001));
    }
  }
  var gridMat = new THREE.LineBasicMaterial({ color: 0x0f0f11, transparent: true, opacity: 0.06 });
  globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gridPts), gridMat));

  // warm rim light around the globe (fresnel)
  var atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.12, 64, 64),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: { uColor: { value: new THREE.Color(0xff7a2a) } },
      vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 uColor; varying vec3 vN; void main(){ float i = smoothstep(0.0, 0.55, -vN.z); gl_FragColor = vec4(uColor, i * i * 0.4); }"
    })
  );
  scene.add(atmosphere);

  /* ---------- Land dots ---------- */
  var dotsMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uSize: { value: isMobile ? 1.9 : 2.2 }, uPR: { value: PR }, uColor: { value: new THREE.Color(0x2a2b2f) } },
    vertexShader: [
      "uniform float uSize; uniform float uPR; varying float vFacing;",
      "void main(){",
      "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
      "  vFacing = normalize(normalMatrix * normalize(position)).z;",
      "  gl_PointSize = uSize * uPR * (4.7 / -mv.z);",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform vec3 uColor; varying float vFacing;",
      "void main(){",
      "  float d = length(gl_PointCoord - 0.5);",
      "  if (d > 0.5) discard;",
      "  float a = (1.0 - smoothstep(0.25, 0.5, d)) * mix(0.1, 0.9, smoothstep(-0.05, 0.6, vFacing));",
      "  gl_FragColor = vec4(uColor, a);",
      "}"
    ].join("\n")
  });

  function buildLandDots(mask) {
    var N = isMobile ? 14000 : 26000;
    var golden = Math.PI * (3 - Math.sqrt(5));
    var pos = [];
    var W = mask.width, H = mask.height;
    var data = mask.getContext("2d").getImageData(0, 0, W, H).data;
    for (var i = 0; i < N; i++) {
      var y = 1 - (i / (N - 1)) * 2;
      var latDeg = Math.asin(y) / D;
      if (latDeg < -58) continue; // skip Antarctica
      var lonDeg = ((golden * i) / D) % 360 - 180;
      var px = Math.floor(((lonDeg + 180) / 360) * W);
      var py = Math.floor(((90 - latDeg) / 180) * H);
      if (data[(py * W + px) * 4 + 3] > 128) {
        var v = ll(latDeg, lonDeg, 1.004);
        pos.push(v.x, v.y, v.z);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    globe.add(new THREE.Points(g, dotsMat));
  }

  function drawLandMask(land) {
    var W = 1024, H = 512;
    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#000";
    var polys = land.type === "FeatureCollection"
      ? land.features.map(function (f) { return f.geometry; })
      : [land.geometry || land];
    polys.forEach(function (geom) {
      var list = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
      list.forEach(function (poly) {
        poly.forEach(function (ring) {
          ctx.beginPath();
          ring.forEach(function (p, k) {
            var x = ((p[0] + 180) / 360) * W;
            var y = ((90 - p[1]) / 180) * H;
            // break the path where a ring jumps across the ±180° date line
            if (k > 0 && Math.abs(p[0] - ring[k - 1][0]) <= 180) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          });
          ctx.fill();
        });
      });
    });
    return c;
  }

  if (window.topojson && window.fetch) {
    fetch(LAND_URL)
      .then(function (r) { return r.json(); })
      .then(function (topo) { buildLandDots(drawLandMask(window.topojson.feature(topo, topo.objects.land))); })
      .catch(function () { wrap.classList.add("globe--nodata"); });
  }

  /* ---------- Places, pins & arcs ---------- */
  var buttons = Array.prototype.slice.call(document.querySelectorAll(".place"));
  var places = buttons.map(function (b) {
    return {
      el: b,
      name: b.textContent.trim(),
      lat: parseFloat(b.dataset.lat),
      lon: parseFloat(b.dataset.lon),
      year: b.dataset.year || "",
      note: b.dataset.note || "",
      home: b.hasAttribute("data-home")
    };
  });
  var home = places.filter(function (p) { return p.home; })[0] || places[0];

  var pinGeo = new THREE.SphereGeometry(0.022, 16, 16);
  var ringGeo = new THREE.RingGeometry(0.03, 0.04, 32);
  var pinMeshes = [];
  var rings = [];
  var arcs = [];
  var themed = []; // [material, dayHex, nightHex]

  places.forEach(function (p, idx) {
    var pos = ll(p.lat, p.lon, 1.005);
    var pin = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ color: p.home ? 0x0f0f11 : 0xff6a1a }));
    pin.position.copy(pos);
    if (p.home) pin.scale.setScalar(1.4);
    themed.push([pin.material, p.home ? 0x0f0f11 : 0xff6a1a, p.home ? 0xffffff : 0x5b8cff]);
    globe.add(pin);

    // larger invisible target so small pins are easy to click
    var hit = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.copy(pos);
    hit.userData.index = idx;
    globe.add(hit);
    pinMeshes.push(hit);

    var ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: p.home ? 0x6c6e75 : 0xff6a1a, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.position.copy(pos);
    ring.lookAt(pos.clone().multiplyScalar(2));
    ring.userData.offset = Math.random();
    themed.push([ring.material, p.home ? 0x6c6e75 : 0xff6a1a, p.home ? 0xc3c5cc : 0x5b8cff]);
    globe.add(ring);
    rings.push(ring);

    if (p !== home) {
      var a = ll(home.lat, home.lon, 1.005);
      var b = pos.clone();
      var dist = a.distanceTo(b);
      var mid = a.clone().add(b).normalize().multiplyScalar(1.005 + dist * 0.38);
      var curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      var tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 64, 0.0045, 5, false),
        new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.85 })
      );
      tube.geometry.setDrawRange(0, 0);
      globe.add(tube);

      var comet = new THREE.Mesh(
        new THREE.SphereGeometry(0.014, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffc977 })
      );
      comet.visible = false;
      themed.push([tube.material, 0xff6a1a, 0x5b8cff], [comet.material, 0xffc977, 0xcfe4ff]);
      globe.add(comet);
      arcs.push({ tube: tube, curve: curve, comet: comet, total: tube.geometry.index.count, offset: Math.random(), delay: idx * 0.12 });
    }
  });

  /* ---------- Day / night ---------- */
  function setTheme(night) {
    baseMat.color.set(night ? 0x1a1613 : 0xfbf7f1);
    gridMat.color.set(night ? 0xffffff : 0x0f0f11);
    gridMat.opacity = night ? 0.05 : 0.06;
    dotsMat.uniforms.uColor.value.set(night ? 0xc3c5cc : 0x2a2b2f);
    atmosphere.material.uniforms.uColor.value.set(night ? 0x4d8dff : 0xff7a2a);
    hemi.intensity = night ? 0.35 : 0.85;
    sun.intensity = night ? 0.35 : 0.6;
    hemi.groundColor.set(night ? 0x202228 : 0xb9bbc2);
    themed.forEach(function (t) { t[0].color.set(night ? t[2] : t[1]); });
    if (visible) renderer.render(scene, camera);
  }
  setTheme(document.documentElement.getAttribute("data-theme") === "night");
  document.addEventListener("themechange", function (e) { setTheme(e.detail.night); });

  /* ---------- Info card ---------- */
  var card = document.getElementById("globeCard");
  var cardName = document.getElementById("globeCardName");
  var cardMeta = document.getElementById("globeCardMeta");
  var cardNote = document.getElementById("globeCardNote");

  function showCard(p) {
    if (!card) return;
    card.classList.remove("is-visible");
    // restart the transition
    void card.offsetWidth;
    cardName.textContent = p.name;
    cardMeta.textContent = (p.home ? "Home" : p.year) + " · " + p.lat.toFixed(2) + "°, " + p.lon.toFixed(2) + "°";
    cardNote.textContent = p.note;
    card.classList.add("is-visible");
  }

  /* ---------- Rotation / interaction ---------- */
  var rot = { x: 0.3, y: 0 };
  var vel = { x: 0, y: 0 };
  var target = null;
  var active = -1;

  function focus(i) {
    var p = places[i];
    if (!p) return;
    var v = ll(p.lat, p.lon, 1);
    var ty = Math.atan2(-v.x, v.z);
    var zr = Math.sqrt(v.x * v.x + v.z * v.z);
    var tx = Math.atan2(v.y, zr) - 0.18;
    // shortest way round
    var dy = ty - rot.y;
    dy = ((dy + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    target = { x: tx, y: rot.y + dy };
    active = i;
    buttons.forEach(function (b, k) { b.classList.toggle("is-active", k === i); });
    showCard(p);
  }

  buttons.forEach(function (b, i) { b.addEventListener("click", function () { focus(i); }); });

  var dragging = false, moved = 0, last = { x: 0, y: 0 };
  canvas.addEventListener("pointerdown", function (e) {
    dragging = true; moved = 0; target = null;
    last.x = e.clientX; last.y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!dragging) return;
    var dx = e.clientX - last.x, dy = e.clientY - last.y;
    moved += Math.abs(dx) + Math.abs(dy);
    last.x = e.clientX; last.y = e.clientY;
    vel.y = dx * 0.006; vel.x = dy * 0.006;
    rot.y += vel.y; rot.x += vel.x;
  });
  canvas.addEventListener("pointerup", function (e) {
    dragging = false;
    if (moved < 6) pick(e);
  });
  canvas.addEventListener("pointercancel", function () { dragging = false; });

  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var tmpV = new THREE.Vector3();
  function pick(e) {
    var r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(pinMeshes);
    for (var h = 0; h < hits.length; h++) {
      // only pins on the side facing the viewer
      if (hits[h].object.getWorldPosition(tmpV).z > 0.15) { focus(hits[h].object.userData.index); return; }
    }
  }

  /* ---------- Size & visibility ---------- */
  function resize() {
    var s = wrap.clientWidth;
    renderer.setSize(s, s, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  window.addEventListener("resize", resize);
  resize();

  var visible = false, revealed = false, revealStart = 0;
  var clock = new THREE.Clock();
  new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && !revealed) {
      revealed = true;
      revealStart = clock.getElapsedTime();
      setTimeout(function () { if (active < 0) focus(places.indexOf(home)); }, 300);
    }
    if (visible) loop();
  }, { threshold: 0.15 }).observe(wrap);

  var looping = false;
  function loop() {
    if (looping) return;
    looping = true;
    requestAnimationFrame(tick);
  }

  function tick() {
    if (!visible) { looping = false; return; }
    var time = clock.getElapsedTime();

    if (target) {
      rot.x += (target.x - rot.x) * 0.06;
      rot.y += (target.y - rot.y) * 0.06;
    } else if (!dragging) {
      rot.y += vel.y; rot.x += vel.x;
      vel.x *= 0.94; vel.y *= 0.94;
      if (!reduceMotion && Math.abs(vel.y) < 0.0005) rot.y += 0.0012;
    }
    rot.x = Math.max(-1.1, Math.min(1.1, rot.x));
    globe.rotation.set(rot.x, rot.y, 0);

    // pulsing rings
    rings.forEach(function (ring, k) {
      var ph = (time * 0.7 + ring.userData.offset) % 1;
      var big = k === active ? 1.4 : 0.8;
      ring.scale.setScalar((1 + ph * 1.8) * big);
      ring.material.opacity = (1 - ph) * (k === active ? 0.7 : 0.45);
    });

    // arcs draw in, then comets fly along them
    var since = time - revealStart;
    arcs.forEach(function (arc) {
      var prog = reduceMotion ? 1 : Math.min(1, Math.max(0, (since - 0.4 - arc.delay) / 1.4));
      prog = 1 - Math.pow(1 - prog, 3);
      var count = Math.floor(arc.total * prog / 3) * 3;
      arc.tube.geometry.setDrawRange(0, count);
      if (prog >= 1 && !reduceMotion) {
        var tt = (time * 0.3 + arc.offset) % 1;
        arc.comet.visible = true;
        arc.curve.getPoint(tt, arc.comet.position);
      }
    });

    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }

  /* ---------- Helpers ---------- */
  function ll(latDeg, lonDeg, r) {
    var phi = (90 - latDeg) * D;
    var theta = (lonDeg + 180) * D;
    return new THREE.Vector3(
      -r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    );
  }
})();
