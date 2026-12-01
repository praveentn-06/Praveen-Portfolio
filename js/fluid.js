/* =========================================================
   Ink / smoke cursor — a small GPU fluid simulation
   (stable fluids: advection, vorticity, pressure projection).
   Day: graphite ink with a touch of orange. Night: blue smoke.
   WebGL2 only; it sleeps when the mouse is idle.
   ========================================================= */
(function () {
  "use strict";

  var canvas = document.getElementById("fluid");
  if (!canvas) return;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!fine || reduceMotion) { canvas.remove(); return; }

  var gl = canvas.getContext("webgl2", { alpha: true, depth: false, stencil: false, antialias: false, premultipliedAlpha: true });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) { canvas.remove(); return; }

  var CFG = {
    SIM: 96, DYE: 400,          // lighter than before: the ink is soft anyway, and it cost ~20 fps
    DENSITY_DISSIPATION: 2.4, VELOCITY_DISSIPATION: 0.6, PRESSURE: 0.8,
    ITERATIONS: 10, CURL: 24, RADIUS: 0.0014, FORCE: 5200
  };

  /* ---------- Shaders ---------- */
  var VERT = [
    "precision highp float;",
    "attribute vec2 aPosition;",
    "varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;",
    "uniform vec2 texelSize;",
    "void main(){",
    "  vUv = aPosition * 0.5 + 0.5;",
    "  vL = vUv - vec2(texelSize.x, 0.0); vR = vUv + vec2(texelSize.x, 0.0);",
    "  vT = vUv + vec2(0.0, texelSize.y); vB = vUv - vec2(0.0, texelSize.y);",
    "  gl_Position = vec4(aPosition, 0.0, 1.0);",
    "}"
  ].join("\n");
  var HEAD = "precision highp float; precision highp sampler2D;\nvarying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;\n";

  var FRAG = {
    splat: "uniform sampler2D uTarget; uniform float aspectRatio; uniform vec3 color; uniform vec2 point; uniform float radius;\n" +
      "void main(){ vec2 p = vUv - point; p.x *= aspectRatio; vec3 s = exp(-dot(p, p) / radius) * color; gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + s, 1.0); }",
    advect: "uniform sampler2D uVelocity; uniform sampler2D uSource; uniform vec2 texelSize; uniform float dt; uniform float dissipation;\n" +
      "void main(){ vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize; gl_FragColor = texture2D(uSource, coord) / (1.0 + dissipation * dt); }",
    divergence: "uniform sampler2D uVelocity;\n" +
      "void main(){ float L = texture2D(uVelocity, vL).x; float R = texture2D(uVelocity, vR).x; float T = texture2D(uVelocity, vT).y; float B = texture2D(uVelocity, vB).y; vec2 C = texture2D(uVelocity, vUv).xy;\n" +
      " if (vL.x < 0.0) L = -C.x; if (vR.x > 1.0) R = -C.x; if (vT.y > 1.0) T = -C.y; if (vB.y < 0.0) B = -C.y;\n" +
      " gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0); }",
    curl: "uniform sampler2D uVelocity;\n" +
      "void main(){ float L = texture2D(uVelocity, vL).y; float R = texture2D(uVelocity, vR).y; float T = texture2D(uVelocity, vT).x; float B = texture2D(uVelocity, vB).x;\n" +
      " gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0); }",
    vorticity: "uniform sampler2D uVelocity; uniform sampler2D uCurl; uniform float curl; uniform float dt;\n" +
      "void main(){ float L = texture2D(uCurl, vL).x; float R = texture2D(uCurl, vR).x; float T = texture2D(uCurl, vT).x; float B = texture2D(uCurl, vB).x; float C = texture2D(uCurl, vUv).x;\n" +
      " vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L)); force /= length(force) + 0.0001; force *= curl * C; force.y *= -1.0;\n" +
      " vec2 v = texture2D(uVelocity, vUv).xy + force * dt; gl_FragColor = vec4(clamp(v, -1000.0, 1000.0), 0.0, 1.0); }",
    pressure: "uniform sampler2D uPressure; uniform sampler2D uDivergence;\n" +
      "void main(){ float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x; float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;\n" +
      " gl_FragColor = vec4((L + R + B + T - texture2D(uDivergence, vUv).x) * 0.25, 0.0, 0.0, 1.0); }",
    gradient: "uniform sampler2D uPressure; uniform sampler2D uVelocity;\n" +
      "void main(){ float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x; float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;\n" +
      " vec2 v = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B); gl_FragColor = vec4(v, 0.0, 1.0); }",
    clear: "uniform sampler2D uTexture; uniform float value;\nvoid main(){ gl_FragColor = value * texture2D(uTexture, vUv); }",
    display: "uniform sampler2D uTexture; uniform vec3 uInkA; uniform vec3 uInkB; uniform float uOpacity;\n" +
      "void main(){ vec3 d = texture2D(uTexture, vUv).rgb; float dens = clamp(d.r, 0.0, 1.0);\n" +
      " vec3 col = mix(uInkA, uInkB, clamp(d.g / max(d.r, 0.0001), 0.0, 1.0));\n" +
      " float a = (1.0 - exp(-dens * 2.2)) * uOpacity; gl_FragColor = vec4(col * a, a); }"
  };

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var vs;
  function program(fragSrc) {
    var p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, HEAD + fragSrc));
    gl.bindAttribLocation(p, 0, "aPosition");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p: p, u: u };
  }

  var P = {};
  try {
    vs = compile(gl.VERTEX_SHADER, VERT);
    Object.keys(FRAG).forEach(function (k) { P[k] = program(FRAG[k]); });
  } catch (e) { canvas.remove(); return; }

  /* ---------- Full-screen quad ---------- */
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);

  function blit(target) {
    if (target) { gl.viewport(0, 0, target.w, target.h); gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); }
    else { gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  /* ---------- Framebuffers ---------- */
  function fbo(w, h) {
    gl.activeTexture(gl.TEXTURE0);
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      tex: tex, fbo: fb, w: w, h: h, tx: 1 / w, ty: 1 / h,
      attach: function (id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, tex); return id; }
    };
  }
  function doubleFbo(w, h) {
    var a = fbo(w, h), b = fbo(w, h);
    return { get read() { return a; }, get write() { return b; }, swap: function () { var t = a; a = b; b = t; } };
  }
  function res(base) {
    var ar = gl.drawingBufferWidth / gl.drawingBufferHeight;
    if (ar < 1) ar = 1 / ar;
    var min = Math.round(base), max = Math.round(base * ar);
    return gl.drawingBufferWidth > gl.drawingBufferHeight ? { w: max, h: min } : { w: min, h: max };
  }

  var velocity, dye, pressure, divergence, curlF;
  function free(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } }
  function freeAll() {
    // release the previous GPU textures before allocating new ones (avoids a leak on resize)
    [velocity, pressure, dye].forEach(function (d) { if (d) { free(d.read); free(d.write); } });
    free(divergence); free(curlF);
  }
  function init() {
    freeAll();
    var s = res(CFG.SIM), d = res(CFG.DYE);
    velocity = doubleFbo(s.w, s.h);
    pressure = doubleFbo(s.w, s.h);
    divergence = fbo(s.w, s.h);
    curlF = fbo(s.w, s.h);
    dye = doubleFbo(d.w, d.h);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("fbo");
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    init();
  }
  try { resize(); } catch (e) { canvas.remove(); return; }
  var resizeTimer;
  window.addEventListener("resize", function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 200); });

  /* ---------- Theme ---------- */
  var ink = null;
  function setTheme(night) {
    ink = night
      ? { a: [0.3, 0.45, 0.95], b: [0.75, 0.88, 1.0], opacity: 0.45 }
      : { a: [0.16, 0.17, 0.2], b: [1.0, 0.42, 0.1], opacity: 0.3 };
  }
  setTheme(document.documentElement.getAttribute("data-theme") === "night");
  document.addEventListener("themechange", function (e) { setTheme(e.detail.night); });

  /* ---------- Input ---------- */
  var ptr = { x: 0, y: 0, dx: 0, dy: 0, moved: false, accent: 0.2 };
  var lastMove = 0, awake = false;
  window.addEventListener("pointermove", function (e) {
    // no new ink while the page is scrolling (the pointer only drifts then, and it costs frames)
    if (window.__lenis && window.__lenis.isScrolling) { lastMove = 0; return; }
    var x = e.clientX / window.innerWidth, y = 1 - e.clientY / window.innerHeight;
    if (lastMove) { ptr.dx = x - ptr.x; ptr.dy = y - ptr.y; ptr.moved = true; }
    ptr.x = x; ptr.y = y;
    lastMove = performance.now();
    if (!awake) { awake = true; last = performance.now(); requestAnimationFrame(frame); }
  }, { passive: true });
  window.addEventListener("pointerdown", function () { ptr.accent = 0.2 + Math.random() * 0.6; });

  function splat(x, y, dx, dy) {
    var ar = canvas.width / canvas.height;
    var r = CFG.RADIUS * (ar > 1 ? ar : 1);
    gl.useProgram(P.splat.p);
    gl.uniform1i(P.splat.u.uTarget, velocity.read.attach(0));
    gl.uniform1f(P.splat.u.aspectRatio, ar);
    gl.uniform2f(P.splat.u.point, x, y);
    gl.uniform3f(P.splat.u.color, dx * CFG.FORCE, dy * CFG.FORCE, 0);
    gl.uniform1f(P.splat.u.radius, r);
    blit(velocity.write); velocity.swap();

    var amt = Math.min(0.35, Math.hypot(dx, dy) * 12);
    gl.uniform1i(P.splat.u.uTarget, dye.read.attach(0));
    gl.uniform3f(P.splat.u.color, amt, amt * ptr.accent, 0);
    blit(dye.write); dye.swap();
  }

  function use(prog, tex) {
    gl.useProgram(prog.p);
    if (prog.u.texelSize) gl.uniform2f(prog.u.texelSize, tex.tx, tex.ty);
  }

  function step(dt) {
    gl.disable(gl.BLEND);
    use(P.curl, velocity.read);
    gl.uniform1i(P.curl.u.uVelocity, velocity.read.attach(0));
    blit(curlF);

    use(P.vorticity, velocity.read);
    gl.uniform1i(P.vorticity.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.vorticity.u.uCurl, curlF.attach(1));
    gl.uniform1f(P.vorticity.u.curl, CFG.CURL);
    gl.uniform1f(P.vorticity.u.dt, dt);
    blit(velocity.write); velocity.swap();

    use(P.divergence, velocity.read);
    gl.uniform1i(P.divergence.u.uVelocity, velocity.read.attach(0));
    blit(divergence);

    use(P.clear, pressure.read);
    gl.uniform1i(P.clear.u.uTexture, pressure.read.attach(0));
    gl.uniform1f(P.clear.u.value, CFG.PRESSURE);
    blit(pressure.write); pressure.swap();

    use(P.pressure, pressure.read);
    gl.uniform1i(P.pressure.u.uDivergence, divergence.attach(0));
    for (var i = 0; i < CFG.ITERATIONS; i++) {
      gl.uniform1i(P.pressure.u.uPressure, pressure.read.attach(1));
      blit(pressure.write); pressure.swap();
    }

    use(P.gradient, velocity.read);
    gl.uniform1i(P.gradient.u.uPressure, pressure.read.attach(0));
    gl.uniform1i(P.gradient.u.uVelocity, velocity.read.attach(1));
    blit(velocity.write); velocity.swap();

    use(P.advect, velocity.read);
    gl.uniform1i(P.advect.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.advect.u.uSource, velocity.read.attach(0));
    gl.uniform1f(P.advect.u.dt, dt);
    gl.uniform1f(P.advect.u.dissipation, CFG.VELOCITY_DISSIPATION);
    blit(velocity.write); velocity.swap();

    gl.uniform1i(P.advect.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.advect.u.uSource, dye.read.attach(1));
    gl.uniform1f(P.advect.u.dissipation, CFG.DENSITY_DISSIPATION);
    blit(dye.write); dye.swap();
  }

  function render() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(P.display.p);
    gl.uniform1i(P.display.u.uTexture, dye.read.attach(0));
    gl.uniform3f(P.display.u.uInkA, ink.a[0], ink.a[1], ink.a[2]);
    gl.uniform3f(P.display.u.uInkB, ink.b[0], ink.b[1], ink.b[2]);
    gl.uniform1f(P.display.u.uOpacity, ink.opacity);
    blit(null);
  }

  var last = 0;
  function frame(now) {
    if (document.hidden) { awake = false; return; }
    var dt = Math.min((now - last) / 1000, 0.016666);
    last = now;
    if (ptr.moved) { splat(ptr.x, ptr.y, ptr.dx, ptr.dy); ptr.moved = false; }
    step(dt);
    render();
    // sleep after a few idle seconds (the ink has faded by then)
    if (now - lastMove > 4500) {
      awake = false;
      gl.clearColor(0, 0, 0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    requestAnimationFrame(frame);
  }
})();
