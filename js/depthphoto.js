/* =========================================================
   3D depth photo (About section)
   The photo shifts by its depth map as the mouse moves, like a
   "3D photo". Use your own picture:
     <img src="assets/me.jpg" data-depth="assets/me-depth.jpg" alt="…">
   (data-depth is optional — without it a soft centre-bulge depth
   is generated, which suits portraits). Until a photo is added,
   the placeholder card is rendered in 3D instead.
   ========================================================= */
(function () {
  "use strict";

  var host = document.getElementById("photoInner");
  if (!host || !window.THREE) return;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var canvas = document.createElement("canvas");
  canvas.className = "depth-canvas";
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
  } catch (e) { return; }
  if (renderer.debug) renderer.debug.checkShaderErrors = false; // don't freeze the page waiting for shader compiles
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputEncoding = THREE.sRGBEncoding;

  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  var uniforms = {
    uImage: { value: null },
    uDepth: { value: null },
    uMouse: { value: new THREE.Vector2() },
    uStrength: { value: 0.035 },
    uCover: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 }
  };
  var mat = new THREE.ShaderMaterial({
    uniforms: uniforms,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: [
      "uniform sampler2D uImage; uniform sampler2D uDepth; uniform vec2 uMouse; uniform float uStrength; uniform vec2 uCover; uniform float uTime;",
      "varying vec2 vUv;",
      "void main(){",
      "  vec2 uv = (vUv - 0.5) * uCover + 0.5;",
      "  vec2 m = uMouse + vec2(sin(uTime * 0.5), cos(uTime * 0.4)) * 0.08;",
      // a few steps of parallax for a cleaner result than a single offset
      "  vec2 off = vec2(0.0);",
      "  for (int i = 0; i < 4; i++) {",
      "    float d = texture2D(uDepth, uv + off).r;",
      "    off = m * (d - 0.5) * uStrength;",
      "  }",
      "  vec4 c = texture2D(uImage, clamp(uv + off, 0.001, 0.999));",
      "  gl_FragColor = c;",
      "}"
    ].join("\n")
  });
  mat.toneMapped = false;
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));

  /* ---------- Textures ---------- */
  var img = host.querySelector("img");
  var aspectImg = 0.8;

  function radialDepth(w, h, bias) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var x = c.getContext("2d");
    var g = x.createRadialGradient(w / 2, h * (bias || 0.42), 0, w / 2, h * 0.5, Math.max(w, h) * 0.62);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.55, "#9a9a9a");
    g.addColorStop(1, "#000");
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    return c;
  }

  // the placeholder card, drawn on a canvas (redrawn for day / night)
  function placeholderTextures(night) {
    var w = 800, h = 1000;
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var x = c.getContext("2d");
    var bg = x.createLinearGradient(0, 0, w * 0.4, h);
    bg.addColorStop(0, night ? "#241f1b" : "#fbf7f1");
    bg.addColorStop(1, night ? "#120f0d" : "#ddd2c3");
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    var glow = x.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, w * 0.55);
    glow.addColorStop(0, night ? "rgba(156,196,255,0.9)" : "rgba(255,179,71,0.95)");
    glow.addColorStop(0.35, night ? "rgba(91,140,255,0.45)" : "rgba(255,106,26,0.55)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = glow; x.fillRect(0, 0, w, h);
    var initials = (host.querySelector(".photo__initials") || {}).textContent || "YN";
    x.fillStyle = "#fff";
    x.font = "italic 300px 'Instrument Serif', Georgia, serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.shadowColor = night ? "rgba(91,140,255,0.6)" : "rgba(255,106,26,0.5)";
    x.shadowBlur = 50;
    x.fillText(initials, w / 2, h * 0.42);
    x.shadowBlur = 0;

    // depth: the initials pop forward, the glow bulges
    var d = radialDepth(w, h, 0.42);
    var dx = d.getContext("2d");
    dx.fillStyle = "#fff";
    dx.font = "italic 300px 'Instrument Serif', Georgia, serif";
    dx.textAlign = "center"; dx.textBaseline = "middle";
    dx.filter = "blur(14px)";
    dx.fillText(initials, w / 2, h * 0.42);
    return { image: c, depth: d };
  }

  function texFrom(source, srgb) {
    var t = new THREE.Texture(source);
    t.needsUpdate = true;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    if (srgb) t.encoding = THREE.sRGBEncoding;
    return t;
  }

  function usePlaceholder() {
    aspectImg = 0.8;
    var p = placeholderTextures(document.documentElement.getAttribute("data-theme") === "night");
    if (uniforms.uImage.value) uniforms.uImage.value.dispose();
    if (uniforms.uDepth.value) uniforms.uDepth.value.dispose();
    uniforms.uImage.value = texFrom(p.image, true);
    uniforms.uDepth.value = texFrom(p.depth, false);
    ready();
  }

  function useImage() {
    var main = new Image();
    main.onload = function () {
      aspectImg = main.naturalWidth / main.naturalHeight;
      // WebGL can't use images the page isn't allowed to read (e.g. from file://)
      try {
        var probe = document.createElement("canvas").getContext("2d");
        probe.drawImage(main, 0, 0, 1, 1);
        probe.getImageData(0, 0, 1, 1);
      } catch (e) { return; } // keep the plain <img>
      uniforms.uImage.value = texFrom(main, true);
      var dsrc = img.getAttribute("data-depth");
      if (dsrc) {
        var dimg = new Image();
        dimg.onload = function () { uniforms.uDepth.value = texFrom(dimg, false); ready(); };
        dimg.onerror = function () { uniforms.uDepth.value = texFrom(radialDepth(256, 320, 0.38), false); ready(); };
        dimg.src = dsrc;
      } else {
        uniforms.uDepth.value = texFrom(radialDepth(256, 320, 0.38), false);
        ready();
      }
    };
    main.src = img.currentSrc || img.src;
  }

  var isReady = false;
  function ready() {
    if (!canvas.parentNode) host.appendChild(canvas);
    host.classList.add("has-depth");
    isReady = true;
    resize();
    draw();
    wake(); // start the gentle sway even before the pointer moves (touch devices)
  }

  if (img) useImage();
  else if (document.fonts && document.fonts.ready) document.fonts.ready.then(usePlaceholder);
  else usePlaceholder();

  document.addEventListener("themechange", function () { if (!img && isReady) usePlaceholder(); });

  /* ---------- Size (object-fit: cover) ---------- */
  function resize() {
    var w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    var boxAspect = w / h;
    if (boxAspect > aspectImg) uniforms.uCover.value.set(1, aspectImg / boxAspect);
    else uniforms.uCover.value.set(boxAspect / aspectImg, 1);
    uniforms.uCover.value.multiplyScalar(0.94); // small margin so edges never show while shifting
  }
  window.addEventListener("resize", resize);

  /* ---------- Mouse & loop ---------- */
  var target = new THREE.Vector2(), visible = false, raf = 0;
  window.addEventListener("pointermove", function (e) {
    var r = host.getBoundingClientRect();
    target.set(
      Math.max(-1.5, Math.min(1.5, ((e.clientX - r.left) / r.width - 0.5) * 2)),
      Math.max(-1.5, Math.min(1.5, -((e.clientY - r.top) / r.height - 0.5) * 2))
    );
    wake();
  }, { passive: true });

  new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) wake();
  }).observe(host);

  var clock = new THREE.Clock();
  function wake() { if (!raf && visible && isReady) raf = requestAnimationFrame(loop); }
  function loop() {
    raf = 0;
    if (!visible) return;
    uniforms.uMouse.value.lerp(target, 0.08);
    if (!reduceMotion) uniforms.uTime.value = clock.getElapsedTime();
    draw();
    raf = requestAnimationFrame(loop);
  }
  function draw() {
    if (!isReady) return;
    try {
      renderer.render(scene, camera);
    } catch (e) {
      // e.g. a photo loaded from file:// can't be used by WebGL → keep the plain <img>
      isReady = false;
      host.classList.remove("has-depth");
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
  }
})();
