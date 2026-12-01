/* =========================================================
   3D centrepiece — a sphere of soft strands radiating from a
   glowing core. Built with Three.js (r128).

   - studio environment lighting, depth fog, contact shadow
   - mirror reflection on a glossy floor
   - layered light bloom (warm by day, moonlight by night)
   - fireflies at night / dust motes by day, with bokeh blur
   - materials: silk, glass, gold, clay
   - weather: wet strands in rain, closer fog in mist
   - strands bend away from the cursor, heart morph, click burst
   - adaptive quality (lowers resolution on slow devices)

   Exposes window.Scene so the other scripts can drive it.
   ========================================================= */
(function () {
  "use strict";

  var canvas = document.getElementById("webgl");

  function fail() {
    document.documentElement.classList.add("no-webgl");
    window.Scene = null;
  }

  if (!window.THREE) { fail(); return; }

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var isMobile = window.matchMedia("(max-width: 820px)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ---------- Renderer / camera ---------- */
  var renderer;
  try {
    // MSAA is wasted on high-DPI screens (the extra pixels already smooth edges)
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: (window.devicePixelRatio || 1) < 1.5, alpha: true, powerPreference: "high-performance" });
  } catch (e) { fail(); return; }
  if (renderer.debug) renderer.debug.checkShaderErrors = false; // don't freeze the page waiting for shader compiles
  var maxPR = Math.min(window.devicePixelRatio || 1, 1.25); // thin strands look the same; ~30% fewer pixels than 1.5 on scaled laptop screens
  var pixelRatio = maxPR;
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 9);

  // atmospheric depth: far strands melt into the page colour
  scene.fog = new THREE.Fog(new THREE.Color(0xf3ede4).convertSRGBToLinear(), 8.6, 14);

  /* ---------- Studio lighting ---------- */
  scene.environment = makeStudioEnvironment();
  var hemi = new THREE.HemisphereLight(0xffffff, 0x8e9098, 0.3);
  scene.add(hemi);
  var key = new THREE.DirectionalLight(0xffffff, 0.95);
  key.position.set(-5, 6, 5);
  scene.add(key);
  var rim = new THREE.DirectionalLight(0xfff1e6, 0.45);
  rim.position.set(3, 4, -6);
  scene.add(rim);

  /* ---------- Hierarchy ----------
     root    -> moved / scaled by scroll (holds shadow + reflection)
     tilt    -> follows the pointer
     spinner -> slow automatic rotation           */
  var root = new THREE.Group();
  var tilt = new THREE.Group();
  var spinner = new THREE.Group();
  scene.add(root);
  root.add(tilt);
  tilt.add(spinner);

  /* ---------- Strand geometry (one strand, instanced many times) ---------- */
  var R0 = 0.3;   // where strands start (core surface)
  var R1 = 2.0;   // where strands end
  var STRAND_R = 0.046;
  var FLOOR_Y = -(R1 + 0.45);

  // a wavy, rope-like strand: a gentle bend plus a ripple that grows towards the tip
  var pts = [];
  for (var i = 0; i <= 24; i++) {
    var t0 = i / 24;
    pts.push(new THREE.Vector3(
      Math.sin(t0 * Math.PI * 1.25) * 0.13 + Math.sin(t0 * Math.PI * 7) * 0.05 * t0,
      R0 + (R1 - R0) * t0,
      Math.sin(t0 * Math.PI * 2.0) * 0.07 + Math.cos(t0 * Math.PI * 7) * 0.05 * t0
    ));
  }
  var curve = new THREE.CatmullRomCurve3(pts);
  var tip = curve.getPoint(1);
  function strandGeometry(segments, radial, capW, capH) {
    var tube = new THREE.TubeGeometry(curve, segments, STRAND_R, radial, false);
    var cap = new THREE.SphereGeometry(STRAND_R, capW, capH);
    cap.translate(tip.x, tip.y, tip.z);
    return mergeIndexed([tube, cap]);
  }
  // ~690 triangles per strand on desktop (was ~1170); the blurred floor
  // reflection uses a much coarser copy since its detail is never visible
  var strandGeo = isMobile ? strandGeometry(30, 5, 8, 6) : strandGeometry(44, 6, 10, 8);
  var reflGeo = strandGeometry(22, 4, 6, 4);

  var COUNT = isMobile ? 380 : 700;
  var phases = new Float32Array(COUNT);
  strandGeo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));

  var uniforms = {
    uTime: { value: 0 },
    uAmp: { value: 1 },
    uGrow: { value: reduceMotion ? 1 : 0 },
    uHeat: { value: 1 },
    uCore: { value: new THREE.Color(0xff5a14) },
    uHot: { value: new THREE.Color(0xffc977) },
    uMouse: { value: new THREE.Vector3(999, 999, 0) },
    uRepel: { value: 0 },
    uRadius: { value: 1 },
    uFresnel: { value: 0 },
    uFloorY: { value: -2 },
    uFadeLen: { value: 1.5 },
    uReflect: { value: 0 },
    uReveal: { value: 1 },                          // strands grow out as the face dissolves
    uTip: { value: 1.6 },                           // glowing strand tips
    uTipCol: { value: new THREE.Color(1.0, 0.5, 0.15) }
  };

  // shared shader patch for the strands and their reflection
  function patchShader(shader, mirror) {
    Object.keys(uniforms).forEach(function (k) { shader.uniforms[k] = uniforms[k]; });

    shader.vertexShader =
      [
        "uniform float uTime;", "uniform float uAmp;", "uniform float uGrow;",
        "uniform vec3 uMouse;", "uniform float uRepel;", "uniform float uRadius;",
        "uniform float uFloorY;", "uniform float uFadeLen;", "uniform float uReveal;",
        "attribute float aPhase;", "varying float vT;", "varying float vFade;", "varying float vPhase;", ""
      ].join("\n") +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          [
            "vec3 transformed = vec3(position);",
            "float t = clamp((position.y - " + R0.toFixed(3) + ") / " + (R1 - R0).toFixed(3) + ", 0.0, 1.0);",
            "vT = t;",
            "vPhase = aPhase;",
            "transformed.y = " + R0.toFixed(3) + " + (transformed.y - " + R0.toFixed(3) + ") * uGrow * uReveal;",
            "float amp = 0.11 * t * t * uAmp;",
            "transformed.x += sin(uTime * 1.1 + aPhase + t * 3.5) * amp;",
            "transformed.z += cos(uTime * 0.9 + aPhase * 1.7 + t * 3.0) * amp;"
          ].join("\n")
        )
        .replace(
          "#include <project_vertex>",
          [
            "vec4 mvPosition = vec4(transformed, 1.0);",
            "#ifdef USE_INSTANCING",
            "  mvPosition = instanceMatrix * mvPosition;",
            "#endif",
            "vec4 wp = modelMatrix * mvPosition;",
            "vec2 dxy = wp.xy - uMouse.xy;",
            "float dd = length(dxy);",
            "float fall = 1.0 - smoothstep(0.0, uRadius, dd);",
            "vec3 push = vec3(dxy / max(dd, 0.0001), 0.35);",
            "wp.xyz += push * fall * fall * uRepel * vT;",
            "vFade = clamp(1.0 - (uFloorY - wp.y) / uFadeLen, 0.0, 1.0);",
            "mvPosition = viewMatrix * wp;",
            "gl_Position = projectionMatrix * mvPosition;"
          ].join("\n")
        );

    var frag = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      [
        "#include <emissivemap_fragment>",
        "float inner = clamp(1.0 - vT, 0.0, 1.0);",
        "float heat = pow(inner, 2.6) * uHeat;",
        "vec3 glowCol = mix(uCore, uHot, pow(inner, 8.0));",
        "totalEmissiveRadiance += glowCol * heat * 2.0;",
        "diffuseColor.rgb = mix(diffuseColor.rgb, uCore, clamp(heat * 0.6, 0.0, 1.0));",
        // fresnel rim for the glass look
        "float fr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);",
        "totalEmissiveRadiance += vec3(0.85, 0.92, 1.0) * fr * uFresnel;",
        "diffuseColor.a = clamp(diffuseColor.a + fr * uFresnel * 0.45, 0.0, 1.0);",
        // glowing copper tips that pulse gently, each strand on its own rhythm
        "float tipK = smoothstep(0.955, 0.995, vT);",
        "float tipPulse = 0.65 + 0.35 * sin(uTime * 2.4 + vPhase * 3.0);",
        "totalEmissiveRadiance += uTipCol * tipK * tipPulse * uTip * 0.6;",
        "diffuseColor.rgb = mix(diffuseColor.rgb, uTipCol * uTipCol, tipK * 0.92);"
      ].join("\n")
    );
    if (mirror) {
      frag = frag.replace(
        "#include <dithering_fragment>",
        "#include <dithering_fragment>\n  gl_FragColor.a *= vFade * vFade * uReflect * 0.55;"
      );
    }
    shader.fragmentShader =
      "uniform float uHeat;\nuniform vec3 uCore;\nuniform vec3 uHot;\nuniform float uFresnel;\nuniform float uReflect;\n" +
      "uniform float uTime;\nuniform float uTip;\nuniform vec3 uTipCol;\nvarying float vT;\nvarying float vFade;\nvarying float vPhase;\n" + frag;
  }

  // strands are closed tubes, so back faces are never seen: FrontSide halves the work
  var material = new THREE.MeshStandardMaterial({
    color: 0xf1f0ec, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.85, side: THREE.FrontSide
  });
  material.onBeforeCompile = function (s) { patchShader(s, false); };
  material.customProgramCacheKey = function () { return "strands"; };

  var strands = new THREE.InstancedMesh(strandGeo, material, COUNT);
  strands.frustumCulled = false;
  spinner.add(strands);

  /* ---------- Two layouts: sphere (A) and heart (B) ---------- */
  var up = new THREE.Vector3(0, 1, 0);
  var golden = Math.PI * (3 - Math.sqrt(5));
  var CRATER_START = 0.25;
  var CRATER_END = 0.8;
  var HEART_CENTER = new THREE.Vector3(0, -0.12, 0);

  var A = [], B = [], delays = new Float32Array(COUNT);
  var dir = new THREE.Vector3();
  var tw = new THREE.Quaternion();

  for (var n = 0; n < COUNT; n++) {
    var y = 1 - (n / (COUNT - 1)) * 2;
    var r = Math.sqrt(1 - y * y);
    var th = golden * n;
    dir.set(Math.cos(th) * r, y, Math.sin(th) * r);
    dir.x += (Math.random() - 0.5) * 0.06;
    dir.y += (Math.random() - 0.5) * 0.06;
    dir.z += (Math.random() - 0.5) * 0.06;
    dir.normalize();

    var twistAngle = Math.random() * Math.PI * 2;
    var len = 0.86 + Math.random() * 0.2;
    var thick = 0.85 + Math.random() * 0.35;

    // A: sphere with a crater facing the camera
    var lenA = len, thickA = thick;
    if (dir.z > CRATER_END) { lenA = 0.0001; thickA = 0.0001; }
    else if (dir.z > CRATER_START) {
      var k = (dir.z - CRATER_START) / (CRATER_END - CRATER_START);
      lenA *= 1 - Math.pow(k, 0.8) * 0.8;
    }
    var qA = new THREE.Quaternion().setFromUnitVectors(up, dir);
    qA.multiply(tw.setFromAxisAngle(up, twistAngle));
    A.push({ p: new THREE.Vector3(), q: qA, s: new THREE.Vector3(thickA, lenA, thickA) });

    // B: puffy 3D heart
    var hp = heartPoint(dir);
    var normal = hp.clone().sub(HEART_CENTER).normalize();
    var lenB = 0.34 + Math.random() * 0.12;
    var qB = new THREE.Quaternion().setFromUnitVectors(up, normal);
    qB.multiply(tw.setFromAxisAngle(up, twistAngle));
    var pB = hp.clone().addScaledVector(normal, -R0 * lenB);
    B.push({ p: pB, q: qB, s: new THREE.Vector3(thick * 0.95, lenB, thick * 0.95) });

    phases[n] = Math.random() * Math.PI * 2;
    delays[n] = (1 - (y + 1) / 2) * 0.35 + Math.random() * 0.15;
  }

  var m4 = new THREE.Matrix4();
  var tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3();
  var lastMorph = -1;

  function applyMorph(m) {
    for (var i2 = 0; i2 < COUNT; i2++) {
      var p = Math.min(1, Math.max(0, (m * 1.5 - delays[i2])));
      p = p * p * (3 - 2 * p);
      tp.lerpVectors(A[i2].p, B[i2].p, p);
      tq.copy(A[i2].q).slerp(B[i2].q, p);
      ts.lerpVectors(A[i2].s, B[i2].s, p);
      m4.compose(tp, tq, ts);
      strands.setMatrixAt(i2, m4);
    }
    strands.instanceMatrix.needsUpdate = true;
  }
  applyMorph(0);

  /* ---------- Core + layered bloom ---------- */
  var coreMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
  coreMat.toneMapped = false;
  var core = new THREE.Mesh(new THREE.SphereGeometry(R0 * 1.15, 32, 32), coreMat);
  spinner.add(core);

  function glowSprite(tex, size, opacity, order, additive, parent) {
    var s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, opacity: opacity,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    }));
    s.renderOrder = order;
    s.scale.set(size, size, 1);
    s.userData.base = size;
    s.userData.opacity = opacity;
    (parent || tilt).add(s);
    return s;
  }
  var texGlowDay = makeRadialTexture([
    [0, "rgba(255,250,235,1)"], [0.1, "rgba(255,214,140,0.95)"], [0.24, "rgba(255,130,40,0.7)"],
    [0.45, "rgba(255,95,20,0.22)"], [0.7, "rgba(255,90,20,0.05)"], [1, "rgba(255,90,20,0)"]
  ]);
  var texGlowNight = makeRadialTexture([
    [0, "rgba(240,248,255,1)"], [0.1, "rgba(170,210,255,0.95)"], [0.24, "rgba(80,140,255,0.7)"],
    [0.45, "rgba(50,100,255,0.22)"], [0.7, "rgba(40,90,255,0.05)"], [1, "rgba(40,90,255,0)"]
  ]);
  var halo = glowSprite(makeRadialTexture([[0, "rgba(255,170,90,0.45)"], [0.25, "rgba(255,130,60,0.12)"], [0.6, "rgba(255,120,50,0.03)"], [1, "rgba(255,110,30,0)"]]), 4.4, 0.4, 9);
  var rays = glowSprite(makeRaysTexture(), 3.6, 0.28, 10);
  var glow = glowSprite(texGlowDay, 2.2, 0.8, 11);
  var haloN = glowSprite(makeRadialTexture([[0, "rgba(120,170,255,0.5)"], [0.25, "rgba(80,130,255,0.14)"], [0.6, "rgba(60,110,255,0.04)"], [1, "rgba(60,110,255,0)"]]), 4.6, 0.55, 9, true);
  var raysN = glowSprite(makeRaysTexture("rgba(170,205,255,0.55)", "rgba(90,140,255,0)"), 3.8, 0.35, 10, true);
  var glowN = glowSprite(texGlowNight, 2.3, 0.9, 11, true);

  var coreLight = new THREE.PointLight(0xff6a1a, 5.5, 2.6, 2);
  tilt.add(coreLight);

  /* ---------- Contact shadow ---------- */
  var shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: makeRadialTexture([[0, "rgba(40,40,48,0.55)"], [0.45, "rgba(40,40,48,0.22)"], [1, "rgba(40,40,48,0)"]]),
      transparent: true, depthWrite: false, fog: false, toneMapped: false
    })
  );
  shadow.position.set(0, FLOOR_Y, -0.4);
  shadow.scale.set(3.6, 0.7, 1);
  root.add(shadow);

  /* ---------- Mirror reflection on the floor ---------- */
  var reflMat = new THREE.MeshStandardMaterial({
    color: 0xf1f0ec, roughness: 0.5, metalness: 0, envMapIntensity: 0.85,
    side: THREE.FrontSide, transparent: true, depthWrite: false
  });
  reflMat.onBeforeCompile = function (s) { patchShader(s, true); };
  reflMat.customProgramCacheKey = function () { return "strands-mirror"; };

  var mirror = new THREE.Group();
  var mirrorSpin = new THREE.Group();
  mirror.matrixAutoUpdate = false;
  mirrorSpin.matrixAutoUpdate = false;
  root.add(mirror);
  mirror.add(mirrorSpin);
  var reflStrands = new THREE.InstancedMesh(reflGeo, reflMat, COUNT);
  reflStrands.instanceMatrix = strands.instanceMatrix; // shares the morph
  reflStrands.frustumCulled = false;
  reflStrands.renderOrder = -1;
  mirrorSpin.add(reflStrands);
  var reflGlow = glowSprite(texGlowDay, 2.2, 0.35, 8, false, root);
  var reflGlowN = glowSprite(texGlowNight, 2.3, 0.4, 8, true, root);
  reflGlow.position.set(0, FLOOR_Y * 2, 0);
  reflGlowN.position.set(0, FLOOR_Y * 2, 0);
  var reflectM = new THREE.Matrix4().makeTranslation(0, FLOOR_Y * 2, 0).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
  var reflectEnabled = !isMobile;

  /* ---------- Fireflies (night) / dust motes (day) ---------- */
  var PCOUNT = isMobile ? 110 : 240;
  var pPos = new Float32Array(PCOUNT * 3), pSeed = new Float32Array(PCOUNT * 3);
  for (var q = 0; q < PCOUNT; q++) {
    pPos[q * 3] = (Math.random() - 0.5) * 13;
    pPos[q * 3 + 1] = (Math.random() - 0.5) * 7.5;
    pPos[q * 3 + 2] = (Math.random() - 0.5) * 9 - 0.5;
    pSeed[q * 3] = Math.random();
    pSeed[q * 3 + 1] = Math.random();
    pSeed[q * 3 + 2] = Math.random();
  }
  var pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute("aSeed", new THREE.BufferAttribute(pSeed, 3));
  var pUniforms = {
    uTime: { value: 0 }, uNight: { value: 0 }, uPR: { value: pixelRatio },
    uMouse: { value: new THREE.Vector3(999, 999, 0) }, uAmount: { value: 1 }, uFocus: { value: 9 }
  };
  var pMat = new THREE.ShaderMaterial({
    uniforms: pUniforms, transparent: true, depthWrite: false,
    vertexShader: [
      "uniform float uTime; uniform float uNight; uniform float uPR; uniform vec3 uMouse; uniform float uFocus;",
      "attribute vec3 aSeed; varying float vBlur; varying float vBlink;",
      "void main(){",
      "  vec3 p = position;",
      "  float sp = mix(0.12, 0.35, uNight);",
      "  p.x += sin(uTime * sp * (0.6 + aSeed.x) + aSeed.y * 6.283) * 0.7;",
      "  p.y += cos(uTime * sp * (0.5 + aSeed.y) + aSeed.z * 6.283) * 0.55 + sin(uTime * 0.05 + aSeed.x * 6.283) * 0.4;",
      "  p.z += sin(uTime * sp * 0.7 + aSeed.z * 6.283) * 0.5;",
      "  vec2 d = p.xy - uMouse.xy; float l = length(d);",
      "  p.xy += d / max(l, 0.001) * (1.0 - smoothstep(0.0, 1.4, l)) * 0.8;",
      "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
      "  float depth = -mv.z;",
      "  vBlur = clamp(abs(depth - uFocus) / 4.5, 0.0, 1.0);",
      "  float size = mix(2.2, 11.0, vBlur * vBlur) * mix(1.0, 1.25, uNight) * (0.7 + aSeed.x * 0.6);",
      "  gl_PointSize = size * uPR * (9.0 / depth);",
      "  float bl = 0.5 + 0.5 * sin(uTime * (1.2 + aSeed.x * 2.2) + aSeed.z * 20.0);",
      "  vBlink = mix(1.0, pow(bl, 3.0), uNight);",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform float uNight; uniform float uAmount; varying float vBlur; varying float vBlink;",
      "void main(){",
      "  float d = length(gl_PointCoord - 0.5);",
      "  if (d > 0.5) discard;",
      "  float soft = mix(0.12, 0.48, vBlur);",
      "  float a = 1.0 - smoothstep(0.5 - soft, 0.5, d);",
      "  a *= mix(1.0, 0.35, vBlur);",
      "  vec3 dayCol = vec3(0.55, 0.5, 0.45);",
      "  vec3 nightCol = mix(vec3(0.85, 1.0, 0.55), vec3(1.0, 1.0, 0.85), 1.0 - smoothstep(0.0, 0.35, d));",
      "  vec3 col = mix(dayCol, nightCol, uNight);",
      "  float alpha = a * mix(0.22, 0.95, uNight) * vBlink * uAmount;",
      "  gl_FragColor = vec4(col, alpha);",
      "}"
    ].join("\n")
  });
  var particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  scene.add(particles);

  /* ---------- Embers rising around the sphere ---------- */
  var ECOUNT = isMobile ? 36 : 80;
  var eSeed = new Float32Array(ECOUNT * 3);
  for (var ei = 0; ei < ECOUNT * 3; ei++) eSeed[ei] = Math.random();
  var eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ECOUNT * 3), 3));
  eGeo.setAttribute("aSeed", new THREE.BufferAttribute(eSeed, 3));
  var eUniforms = { uTime: { value: 0 }, uPR: { value: pixelRatio }, uScale: { value: 1 }, uAmount: { value: 1 }, uNight: { value: 0 } };
  var eMat = new THREE.ShaderMaterial({
    uniforms: eUniforms, transparent: true, depthWrite: false,
    vertexShader: [
      "uniform float uTime; uniform float uPR; uniform float uScale; uniform float uAmount;",
      "attribute vec3 aSeed; varying float vA;",
      "void main(){",
      "  float a = aSeed.x * 6.2832;",
      "  float r = 1.3 + aSeed.y * 1.9;",
      "  float span = 6.5;",
      "  float y = mod(aSeed.z * span + uTime * (0.22 + aSeed.y * 0.32), span) - span * 0.5;",
      "  vec3 p = vec3(cos(a) * r + sin(uTime * 1.3 + aSeed.z * 10.0) * 0.25, y, sin(a) * r * 0.6);",
      "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
      "  float flicker = 0.55 + 0.45 * sin(uTime * (6.0 + aSeed.x * 6.0) + aSeed.z * 40.0);",
      "  vA = smoothstep(-3.2, -2.2, y) * (1.0 - smoothstep(1.4, 3.2, y)) * flicker * uAmount;",
      "  gl_PointSize = (2.5 + aSeed.x * 3.5) * uPR * uScale * (9.0 / -mv.z);",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform float uNight; varying float vA;",
      "void main(){",
      "  float d = length(gl_PointCoord - 0.5);",
      "  if (d > 0.5) discard;",
      "  float core = 1.0 - smoothstep(0.0, 0.22, d);",
      "  float a = (1.0 - smoothstep(0.1, 0.5, d)) * vA;",
      "  vec3 day = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.88, 0.55), core);",
      "  vec3 night = mix(vec3(0.4, 0.65, 1.0), vec3(0.9, 0.96, 1.0), core);",
      "  gl_FragColor = vec4(mix(day, night, uNight), a);",
      "}"
    ].join("\n")
  });
  var embers = new THREE.Points(eGeo, eMat);
  embers.frustumCulled = false;
  root.add(embers);

  /* ---------- Cable cord plugged into the core (three braided wires) ---------- */
  var cableGroup = new THREE.Group();
  tilt.add(cableGroup);
  var CABLE_DIR = new THREE.Vector3(-1, 0.72, 0.05).normalize();
  var cableMat = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.5, metalness: 0, envMapIntensity: 0.85 });
  cableMat.onBeforeCompile = function (shader) {
    shader.uniforms.uHeat = uniforms.uHeat;
    shader.uniforms.uCore = uniforms.uCore;
    shader.uniforms.uHot = uniforms.uHot;
    shader.vertexShader = "varying float vDist;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\n  vDist = length(position);"
    );
    shader.fragmentShader = "uniform float uHeat; uniform vec3 uCore; uniform vec3 uHot; varying float vDist;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n  float ck = pow(1.0 - clamp(vDist / 1.6, 0.0, 1.0), 3.0);\n  totalEmissiveRadiance += mix(uCore, uHot, ck * ck) * ck * uHeat * 1.6;"
      );
  };
  cableMat.customProgramCacheKey = function () { return "cable"; };
  (function buildCable() {
    if (isMobile) return; // keeps phones light; the cable is a desktop flourish
    var spine = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.8, 0.8, -0.3), new THREE.Vector3(-2.3, 2.1, -0.5),
      new THREE.Vector3(-4.2, 3.3, -0.2), new THREE.Vector3(-7.0, 5.0, 0.4), new THREE.Vector3(-11.5, 7.6, 1.0)
    ]);
    var N = 160;
    var frames = spine.computeFrenetFrames(N, false);
    var wires = [];
    for (var w = 0; w < 3; w++) {
      var wp = [];
      for (var s = 0; s <= N; s++) {
        var tt = s / N;
        var p = spine.getPointAt(tt);
        var phi = tt * 34 + w * (Math.PI * 2 / 3);
        var rad = 0.1 * Math.min(1, tt * 12); // wires converge into the core
        p.addScaledVector(frames.normals[s], Math.cos(phi) * rad).addScaledVector(frames.binormals[s], Math.sin(phi) * rad);
        wp.push(p);
      }
      wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wp), 320, 0.07, 8, false));
    }
    cableGroup.add(new THREE.Mesh(mergeIndexed(wires), cableMat));
  })();

  /* ---------- Hero portrait: a solid 3D head that dissolves into the sphere ----------
     With a photo: the head is a mesh textured with your photo and shaped by a depth map.
     On scroll it turns, burns away from the back (orange edge -> white contour lines),
     and the burnt pieces fly off as particles while the strands grow out of it.
     Without a photo, a sculpted particle bust is used instead. */
  var face = { points: null, head: null, uniforms: null };

  // shared by the head and the particles: where the dissolve reaches first (0) and last (1)
  var SWEEP_GLSL = [
    "float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }",
    "float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),",
    "             mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }",
    // starts at the top-left-back of the head, ends at the front of the face
    "float sweepAt(vec3 p){ return clamp(0.5 - dot(p, vec3(-0.30, 0.22, -0.34)) * 0.42 + (vnoise(p * 2.4) - 0.5) * 0.3, 0.0, 1.0); }"
  ].join("\n");

  var fUniforms = {
    uEdge: { value: 1.4 }, uSolid: { value: 0 }, uAssemble: { value: reduceMotion ? 1 : 0 }, uTime: { value: 0 },
    uPR: { value: pixelRatio }, uScale: { value: 1 }, uOpacity: { value: 1 },
    uMouse: { value: new THREE.Vector3(999, 999, 0) }, uRepel: { value: 0 },
    uGlow: { value: new THREE.Color(1.0, 0.55, 0.2) }, uLift: { value: 0 }
  };
  face.uniforms = fUniforms;
  var faceGroup = new THREE.Group();
  faceGroup.position.y = -0.1;
  root.add(faceGroup);

  var fMat = new THREE.ShaderMaterial({
    uniforms: fUniforms, transparent: true, depthWrite: false,
    vertexShader: [
      "uniform float uEdge; uniform float uSolid; uniform float uTime; uniform float uPR; uniform float uScale;",
      "uniform vec3 uMouse; uniform float uRepel; uniform vec3 uGlow;",
      "attribute vec3 aTarget; attribute vec3 aColor; attribute vec4 aRand;",
      "varying vec3 vColor; varying float vE; varying float vSq; varying float vA;",
      SWEEP_GLSL,
      "void main(){",
      "  float k = sweepAt(position) - uEdge;",
      // released once the dissolve edge has passed, then flies to a spot on the sphere
      "  float rel = clamp(-k / 0.28 - aRand.x * 0.25, 0.0, 1.0);",
      "  float e = rel * rel * (3.0 - 2.0 * rel);",
      "  vec3 dir = normalize(aRand.yzw - 0.5 + 0.0001);",
      "  vec3 p = mix(position, aTarget, e) + dir * (0.6 + aRand.x * 1.6) * sin(e * 3.14159);",
      "  float ang = e * (1.0 - e) * 5.0 * (aRand.y - 0.5);",
      "  p.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xz;",
      "  p += dir * sin(uTime * 1.6 + aRand.x * 30.0) * 0.012 * (1.0 - e) * (1.0 - uSolid);",
      "  vec4 wp = modelMatrix * vec4(p, 1.0);",
      "  vec2 dm = wp.xy - uMouse.xy; float l = length(dm);",
      "  wp.xy += dm / max(l, 0.001) * (1.0 - smoothstep(0.0, 1.1 * uScale, l)) * uRepel * (1.0 - e) * (1.0 - uSolid);",
      "  vec4 mv = viewMatrix * wp;",
      "  gl_PointSize = mix(3.3, 4.4, e) * uPR * uScale * (9.0 / -mv.z);",
      "  vColor = mix(aColor, uGlow, e * 0.75);",
      "  vE = e; vSq = step(0.5, aRand.w);",
      // in front of a solid head a particle only exists once it has been released
      "  vA = mix(1.0, step(k, 0.0), uSolid) * (1.0 - smoothstep(0.75, 1.0, e));",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform float uOpacity; uniform float uLift;",
      "varying vec3 vColor; varying float vE; varying float vSq; varying float vA;",
      "void main(){",
      "  if (vA < 0.01) discard;",
      "  vec2 c = gl_PointCoord - 0.5;",
      // round dots at rest, little square 'pixels' while flying
      "  float dotShape = 1.0 - smoothstep(0.42, 0.5, length(c));",
      "  float pixShape = 1.0 - step(0.42, max(abs(c.x), abs(c.y)));",
      "  float shape = mix(dotShape, pixShape, vE * vSq);",
      "  if (shape < 0.01) discard;",
      // at night, lift the darkest tones (hair, beard) so they don't vanish into the background
      "  vec3 col = vColor + uLift * (1.0 - vColor) * vec3(0.26, 0.28, 0.36) * (1.0 - vE);",
      "  gl_FragColor = vec4(col * (0.92 + vE * 0.33), shape * vA * uOpacity);",
      "}"
    ].join("\n")
  });

  var hUniforms = {
    uMap: { value: null }, uEdge: fUniforms.uEdge, uTime: fUniforms.uTime,
    uGlow: fUniforms.uGlow, uOpacity: fUniforms.uOpacity, uLift: fUniforms.uLift
  };
  var hMat = new THREE.ShaderMaterial({
    uniforms: hUniforms, transparent: true, depthWrite: true,
    extensions: { derivatives: true },
    vertexShader: [
      "uniform float uEdge; uniform float uTime;",
      "varying vec2 vUv; varying vec3 vObj; varying vec3 vView; varying float vK;",
      SWEEP_GLSL,
      "void main(){",
      "  vUv = uv; vObj = position;",
      "  float k = sweepAt(position) - uEdge;",
      "  vK = k;",
      "  vec3 p = position;",
      // burnt parts peel away from the head, rising and drifting
      "  if (k < 0.0) {",
      "    float a = -k;",
      "    vec3 dir = normalize(vec3(position.x * 0.9, position.y * 0.4 + 0.7, position.z + 0.5));",
      "    p += dir * a * a * 5.0 + vec3(0.0, 0.0, sin(position.y * 9.0 + uTime * 2.0) * a * 0.2);",
      "  }",
      "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
      "  vView = mv.xyz;",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform sampler2D uMap; uniform vec3 uGlow; uniform float uOpacity; uniform float uLift;",
      "varying vec2 vUv; varying vec3 vObj; varying vec3 vView; varying float vK;",
      "void main(){",
      "  vec4 t = texture2D(uMap, vUv);",
      "  if (t.a < 0.04) discard;",
      "  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));",
      "  float lam = clamp(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);",
      // hide the stretched slivers where the surface turns edge-on (the photo has no data there)
      "  vec3 col; float a = t.a * smoothstep(0.05, 0.2, abs(n.z));",
      "  if (vK >= 0.0) {",
      // the photo, gently re-lit so turning the head reads as 3D
      "    col = t.rgb * (0.84 + 0.24 * lam);",
      "    col += uLift * (1.0 - col) * vec3(0.06, 0.07, 0.1);",
      // glowing burn line just ahead of the dissolve
      "    float rim = 1.0 - smoothstep(0.0, 0.018, vK);",
      "    col = mix(col, uGlow * 1.5, rim * 0.85);",
      "  } else {",
      // burnt region: white contour lines that follow the shape of the head
      "    if (vK < -0.24) discard;",
      "    float st = fract((vObj.y + vObj.z * 0.45) * 24.0);",
      "    if (st > 0.34) discard;",
      // grey-blue on the light page, bright white at night
      "    vec3 dayLine = mix(vec3(0.3, 0.32, 0.4), vec3(0.8, 0.82, 0.88), lam);",
      "    vec3 nightLine = mix(vec3(0.68, 0.7, 0.76), vec3(1.0), lam);",
      "    col = mix(dayLine, nightLine, uLift);",
      "    a = smoothstep(-0.24, -0.12, vK) * smoothstep(0.05, 0.2, abs(n.z));",
      "  }",
      "  gl_FragColor = vec4(col, a * uOpacity);",
      "}"
    ].join("\n")
  });

  function landingSpots(n) {
    // each particle lands somewhere along a random strand of the sphere
    var target = new Float32Array(n * 3), rnd = new Float32Array(n * 4), v = new THREE.Vector3();
    for (var i3 = 0; i3 < n; i3++) {
      v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      v.multiplyScalar(R0 + Math.pow(Math.random(), 0.7) * (R1 - R0));
      target[i3 * 3] = v.x; target[i3 * 3 + 1] = v.y; target[i3 * 3 + 2] = v.z;
      for (var r = 0; r < 4; r++) rnd[i3 * 4 + r] = Math.random();
    }
    return { target: target, rnd: rnd };
  }

  function buildFace(data) {
    var n = data.pos.length / 3;
    var g = new THREE.BufferGeometry();
    var spots = landingSpots(n);
    g.setAttribute("position", new THREE.Float32BufferAttribute(data.pos, 3));
    g.setAttribute("aColor", new THREE.Float32BufferAttribute(data.col, 3));
    g.setAttribute("aTarget", new THREE.BufferAttribute(spots.target, 3));
    g.setAttribute("aRand", new THREE.BufferAttribute(spots.rnd, 4));
    if (face.points) { faceGroup.remove(face.points); face.points.geometry.dispose(); }
    face.points = new THREE.Points(g, fMat);
    face.points.frustumCulled = false;
    faceGroup.add(face.points);
  }

  // Placeholder: a sculpted bust made from maths (used until you add your own photo)
  function sculptedBust(night) {
    var step = isMobile ? 0.028 : 0.019;
    var pos = [], col = [];
    var L = new THREE.Vector3(-0.45, 0.6, 0.75).normalize();
    var base = night ? [0.72, 0.78, 0.95] : [0.95, 0.92, 0.88];
    function gauss(x, y, sx, sy) { return Math.exp(-(x * x / sx + y * y / sy)); }
    function depth(u, v) {
      var z = -1;
      // head (jaw narrows towards the chin)
      var rx = v < 0.28 ? 0.56 * (1 - 0.38 * Math.pow((0.28 - v) / 0.74, 1.6)) : 0.56;
      var q = Math.pow(u / rx, 2) + Math.pow((v - 0.28) / 0.74, 2);
      if (q <= 1) {
        var zh = 0.55 * Math.sqrt(1 - q);
        zh += 0.17 * gauss(u, v - 0.12, 0.004, 0.03);                                   // nose
        zh += 0.05 * gauss(u, v - 0.43, 0.06, 0.003);                                   // brow
        zh -= 0.07 * gauss(Math.abs(u) - 0.19, v - 0.32, 0.006, 0.004);                 // eye sockets
        zh += 0.045 * gauss(u, v + 0.1, 0.018, 0.0018);                                 // lips
        zh += 0.05 * gauss(u, v + 0.33, 0.02, 0.006);                                   // chin
        zh += 0.04 * gauss(Math.abs(u) - 0.3, v - 0.05, 0.01, 0.01);                    // cheeks
        z = Math.max(z, zh);
      }
      if (Math.abs(u) < 0.21 && v < -0.2 && v > -0.75) z = Math.max(z, 0.22 * Math.sqrt(1 - Math.pow(u / 0.21, 2)));  // neck
      var qs = Math.pow(u / 1.15, 2) + Math.pow((v + 1.45) / 0.9, 2);                    // shoulders
      if (qs <= 1 && v > -1.62) z = Math.max(z, 0.36 * Math.sqrt(1 - qs));
      return z;
    }
    var e = 0.01;
    for (var v = 1.08; v > -1.62; v -= step) {
      for (var u = -1.2; u < 1.2; u += step) {
        var ju = u + (Math.random() - 0.5) * step * 0.8, jv = v + (Math.random() - 0.5) * step * 0.8;
        var z = depth(ju, jv);
        if (z < 0) continue;
        var nx = depth(ju - e, jv) - depth(ju + e, jv), ny = depth(ju, jv - e) - depth(ju, jv + e);
        var nrm = new THREE.Vector3(nx / (2 * e), ny / (2 * e), 1).normalize();
        var lit = 0.3 + 0.7 * Math.max(0, nrm.dot(L)) + 0.15 * Math.pow(1 - nrm.z, 2);
        pos.push(ju * 1.9, (jv + 0.15) * 1.9, z * 1.9);
        col.push(base[0] * lit, base[1] * lit, base[2] * lit);
      }
    }
    return { pos: pos, col: col };
  }

  // Your photo: a PNG of your head with a transparent background, plus an optional depth map
  var HEAD_H = isMobile ? 3.6 : 3.9;  // units tall (the sphere is ~4 across)
  var HEAD_DEPTH = 1.15;

  // reads an image's pixels at a given size (throws when the browser won't allow it, e.g. file://)
  function pixels(img, w, h) {
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var x = c.getContext("2d");
    x.drawImage(img, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }

  function buildHead(img, depthImg) {
    var w = HEAD_H * img.naturalWidth / img.naturalHeight;
    var gw = isMobile ? 110 : 170, gh = Math.round(gw * HEAD_H / w);
    var geo = new THREE.PlaneGeometry(w, HEAD_H, gw, gh);
    var dp = depthImg ? pixels(depthImg, gw + 1, gh + 1) : null;
    var al = pixels(img, gw + 1, gh + 1);
    var pos = geo.attributes.position;
    // PlaneGeometry vertices run row by row from the top, like canvas pixels
    for (var i = 0; i < pos.count; i++) {
      var dz = dp ? dp[i * 4] / 255 : (al[i * 4 + 3] / 255) * 0.6;
      pos.setZ(i, (dz - 0.5) * HEAD_DEPTH);
    }
    var tex = new THREE.Texture(img);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    hUniforms.uMap.value = tex;
    if (face.head) { faceGroup.remove(face.head); face.head.geometry.dispose(); }
    face.head = new THREE.Mesh(geo, hMat);
    face.head.frustumCulled = false;
    faceGroup.add(face.head);

    // the particles that break off: same coordinates as the head
    var W = isMobile ? 100 : 150, H = Math.round(W * HEAD_H / w);
    var px = pixels(img, W, H), dpx = depthImg ? pixels(depthImg, W, H) : null;
    var pts = [], col = [], sc = HEAD_H / H;
    for (var j = 0; j < H; j++) {
      for (var k = 0; k < W; k++) {
        var o = (j * W + k) * 4;
        if (px[o + 3] < 128) continue;
        var z = ((dpx ? dpx[o] / 255 : 0.5) - 0.5) * HEAD_DEPTH;
        pts.push((k - W / 2) * sc, (H / 2 - j) * sc, z);
        col.push(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255);
      }
    }
    buildFace({ pos: pts, col: col });
    fUniforms.uSolid.value = 1;
  }

  /* ---------- Cartoon head (placeholder until a real 3D head is added) ----------
     A stylised head made from simple shapes. It is real 3D, so it can turn all the way
     to a side view. Every part burns away with the same sweep as the photo head. */
  var uHeadInv = { value: new THREE.Matrix4() };
  var cartoonMats = [];
  function cartoonMat(hex, rough) {
    var m = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).convertSRGBToLinear(), roughness: rough || 0.6, metalness: 0 });
    m.userData.hex = hex;
    m.onBeforeCompile = function (s) {
      s.uniforms.uEdge = fUniforms.uEdge; s.uniforms.uGlow = fUniforms.uGlow; s.uniforms.uLift = fUniforms.uLift; s.uniforms.uHeadInv = uHeadInv;
      s.vertexShader = "uniform mat4 uHeadInv;\nvarying vec3 vHead;\n" + s.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n  vHead = (uHeadInv * modelMatrix * vec4(transformed, 1.0)).xyz;"
      );
      s.fragmentShader = "uniform float uEdge;\nuniform vec3 uGlow;\nuniform float uLift;\nvarying vec3 vHead;\n" + SWEEP_GLSL + "\n" +
        s.fragmentShader.replace(
          "#include <dithering_fragment>",
          [
            "#include <dithering_fragment>",
            "  float hk = sweepAt(vHead) - uEdge;",
            "  if (hk < 0.0) {",
            // burnt: white contour lines that wrap around the head
            "    if (hk < -0.24) discard;",
            "    float st = fract((vHead.y + vHead.z * 0.45) * 24.0);",
            "    if (st > 0.34) discard;",
            "    vec3 dayLine = vec3(0.36, 0.38, 0.46);",
            "    vec3 nightLine = vec3(0.95);",
            "    gl_FragColor.rgb = mix(dayLine, nightLine, uLift);",
            "  } else {",
            // glowing burn line just ahead of the dissolve
            "    float rim = 1.0 - smoothstep(0.0, 0.018, hk);",
            "    gl_FragColor.rgb = mix(gl_FragColor.rgb, uGlow * 1.5, rim * 0.85);",
            "  }"
          ].join("\n")
        );
    };
    m.customProgramCacheKey = function () { return "cartoon-head"; };
    cartoonMats.push(m);
    return m;
  }

  function buildCartoon() {
    var g = new THREE.Group();
    var skin = cartoonMat("#c68863", 0.55), hair = cartoonMat("#2a1d17", 0.85), beard = cartoonMat("#35261d", 0.9);
    var white = cartoonMat("#f5f1ea", 0.3), pupil = cartoonMat("#1b1410", 0.2), lip = cartoonMat("#6b3326", 0.5);
    var shirt = cartoonMat("#2f4f86", 0.7);
    function part(geo, mat, x, y, z, sx, sy, sz) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.scale.set(sx || 1, sy || 1, sz || 1);
      g.add(m); return m;
    }
    var S = function (r, w, h) { return new THREE.SphereGeometry(r, w || 40, h || 28); };
    part(S(1), skin, 0, 0.45, 0, 1.0, 1.15, 1.02);                     // skull
    part(S(0.82), skin, 0, -0.2, 0.12, 1.0, 0.9, 0.95);                 // cheeks + jaw
    part(S(0.42), skin, 0, -0.72, 0.42, 1.1, 0.9, 0.9);                 // chin
    // beard: only the lower part of a slightly bigger jaw shell
    part(new THREE.SphereGeometry(0.83, 40, 24, 0, Math.PI * 2, Math.PI * 0.68, Math.PI * 0.32), beard, 0, -0.2, 0.12, 1.02, 0.95, 0.97);
    part(new THREE.SphereGeometry(0.46, 32, 20, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58), beard, 0, -0.72, 0.44, 1.12, 0.95, 0.95);
    // mustache + smile
    [-1, 1].forEach(function (sd) {
      var mu = part(S(0.2, 20, 12), beard, sd * 0.14, -0.15, 0.9, 0.95, 0.32, 0.4);
      mu.rotation.z = sd * -0.25;
    });
    var smile = part(new THREE.TorusGeometry(0.19, 0.035, 10, 28, Math.PI), lip, 0, -0.27, 0.9);
    smile.rotation.z = Math.PI;
    part(S(0.17, 24, 16), skin, 0, 0.1, 1.0, 0.9, 1.2, 1.1);           // nose
    // eyes, pupils, eyebrows
    [-1, 1].forEach(function (sd) {
      part(S(0.17, 24, 16), white, sd * 0.36, 0.45, 0.88, 1.15, 0.9, 0.6);
      part(S(0.085, 16, 12), pupil, sd * 0.35, 0.44, 0.97);
      var br = part(new THREE.BoxGeometry(0.34, 0.07, 0.08), hair, sd * 0.36, 0.72, 0.92);
      br.rotation.z = sd * -0.12;
      part(S(0.3, 24, 16), skin, sd * 1.0, 0.3, 0.0, 0.45, 0.75, 0.35); // ears
    });
    // hair: a cap over the back and top, plus curly clumps
    part(new THREE.SphereGeometry(1.04, 40, 24, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9, 0, Math.PI * 0.56), hair, 0, 0.47, 0, 1.0, 1.15, 1.02);
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    // curly beard along the jaw line (soft, uneven top edge instead of a straight cut)
    for (var bi = 0; bi < 70; bi++) {
      var ang = -1.25 + (bi / 69) * 2.5 + (rnd() - 0.5) * 0.08;      // around the front of the jaw
      var drop = 0.35 + rnd() * 0.32;
      var jx = Math.sin(ang) * 0.84, jz = 0.12 + Math.cos(ang) * 0.8, jy = -0.2 - drop * (0.75 + 0.25 * Math.cos(ang));
      if (Math.abs(ang) < 0.32 && drop < 0.45) continue;                 // leave the mouth clear
      part(S(0.1 + rnd() * 0.07, 12, 8), beard, jx, jy, jz, 1, 0.85, 0.8);
    }
    for (var i = 0; i < 90; i++) {
      var th = Math.acos(1 - rnd() * 0.95), ph = rnd() * Math.PI * 2;
      var dx = Math.sin(th) * Math.cos(ph), dy = Math.cos(th), dz = Math.sin(th) * Math.sin(ph);
      if (dz > 0.55 && dy < 0.7) continue;                                // keep the forehead clear
      var r = 0.22 + rnd() * 0.16;
      part(S(r, 16, 12), hair, dx * 1.0, 0.47 + dy * 1.18, dz * 1.04, 1, 0.9, 1);
    }
    part(new THREE.CylinderGeometry(0.42, 0.46, 1.1, 32), skin, 0, -1.15, -0.05); // neck
    part(new THREE.CylinderGeometry(0.62, 1.05, 0.62, 40, 1, true), shirt, 0, -1.78, -0.05).material.side = THREE.DoubleSide;
    g.position.y = 0.15;
    return g;
  }

  // particles that break off the cartoon: spread over the surfaces (bigger parts get more)
  function sampleSurface(group, count) {
    group.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    var tris = [], total = 0, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    group.children.forEach(function (m) {
      var geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      var pos = geo.attributes.position, mtx = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      var col = new THREE.Color(m.material.userData.hex || "#cccccc");
      for (var i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i).applyMatrix4(mtx); b.fromBufferAttribute(pos, i + 1).applyMatrix4(mtx); c.fromBufferAttribute(pos, i + 2).applyMatrix4(mtx);
        var area = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).length() * 0.5;
        if (area <= 0) continue;
        total += area; tris.push({ a: a.clone(), b: b.clone(), c: c.clone(), cum: total, col: col });
      }
    });
    var pts = [], cols = [];
    for (var n = 0; n < count; n++) {
      var t = Math.random() * total, lo = 0, hi = tris.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (tris[mid].cum < t) lo = mid + 1; else hi = mid; }
      var tr = tris[lo], u = Math.random(), v = Math.random();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      var p = tr.a.clone().addScaledVector(new THREE.Vector3().subVectors(tr.b, tr.a), u).addScaledVector(new THREE.Vector3().subVectors(tr.c, tr.a), v);
      pts.push(p.x, p.y + group.position.y, p.z);
      cols.push(tr.col.r, tr.col.g, tr.col.b);
    }
    return { pos: pts, col: cols };
  }

  function useCartoon() {
    var head = buildCartoon();
    if (face.head) { faceGroup.remove(face.head); }
    face.head = head;
    faceGroup.add(head);
    buildFace(sampleSurface(head, isMobile ? 5000 : 9000));
    fUniforms.uSolid.value = 1;
  }

  var hero = document.getElementById("home");
  var portraitSrc = hero && hero.getAttribute("data-portrait");
  var usingPhoto = false;
  // no data-portrait on the hero = no face at all: the page opens straight on the sphere
  var faceEnabled = !!portraitSrc;
  var isCartoon = portraitSrc === "cartoon";
  if (isCartoon) { useCartoon(); usingPhoto = true; }
  else if (faceEnabled) buildFace(sculptedBust(document.documentElement.getAttribute("data-theme") === "night"));
  if (portraitSrc && !isCartoon) {
    var pImg = new Image();
    pImg.onload = function () {
      var depthSrc = hero.getAttribute("data-portrait-depth");
      var finish = function (dImg) {
        try { buildHead(pImg, dImg); usingPhoto = true; }
        catch (err) { /* e.g. opened from file:// — keep the sculpted placeholder */ }
      };
      if (!depthSrc) return finish(null);
      var dImg = new Image();
      dImg.onload = function () { finish(dImg); };
      dImg.onerror = function () { finish(null); };
      dImg.src = depthSrc;
    };
    pImg.src = portraitSrc;
  }
  document.addEventListener("themechange", function (e) {
    if (faceEnabled && !usingPhoto) buildFace(sculptedBust(e.detail.night));
  });

  /* ---------- Materials ---------- */
  var MATERIALS = {
    silk: { color: 0xf1f0ec, rough: 0.5, metal: 0, env: 0.85, opacity: 1, fresnel: 0 },
    glass: { color: 0xdfe9f3, rough: 0.06, metal: 0, env: 2.2, opacity: 0.28, fresnel: 1.1 },
    gold: { color: 0xffb53d, rough: 0.22, metal: 1, env: 1.7, opacity: 1, fresnel: 0 },
    clay: { color: 0xd9a688, rough: 0.95, metal: 0, env: 0.35, opacity: 1, fresnel: 0 }
  };
  var matName = "silk";
  var mat = { r: 0, g: 0, b: 0, rough: 0.5, metal: 0, env: 0.85, opacity: 1, fresnel: 0 };
  (function () { var c = new THREE.Color(MATERIALS.silk.color); mat.r = c.r; mat.g = c.g; mat.b = c.b; })();

  function setTransparent(on) {
    if (material.transparent === on) return;
    material.transparent = on;
    material.depthWrite = !on;
    material.needsUpdate = true;
  }

  /* ---------- Day / night + weather ---------- */
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  var PAL = {
    day: { core: new THREE.Color(0xff5a14), hot: new THREE.Color(0xffc977), coreMesh: new THREE.Color(0xffe2b0), light: new THREE.Color(0xff6a1a), fog: lin(0xf3ede4), hemi: 0.3, key: 0.95 },
    night: { strand: new THREE.Color(0x9fa3ae), core: new THREE.Color(0x2f6bff), hot: new THREE.Color(0xa8d4ff), coreMesh: new THREE.Color(0xd6ebff), light: new THREE.Color(0x4d8dff), fog: lin(0x14110f), hemi: 0.12, key: 0.5 }
  };
  var theme = { mix: document.documentElement.getAttribute("data-theme") === "night" ? 1 : 0, target: 0 };
  theme.target = theme.mix;
  document.addEventListener("themechange", function (e) {
    theme.target = e.detail.night ? 1 : 0;
    if (e.detail.instant) theme.mix = theme.target;
  });

  var weather = { wet: 0, mist: 0, wetT: 0, mistT: 0 };
  var baseCol = new THREE.Color(), nightCol = new THREE.Color();

  function applyLook() {
    var k = theme.mix;
    baseCol.setRGB(mat.r, mat.g, mat.b);
    if (matName === "silk") nightCol.copy(PAL.night.strand);
    else nightCol.copy(baseCol).multiplyScalar(0.62);
    material.color.lerpColors(baseCol, nightCol, k).multiplyScalar(1 - weather.wet * 0.18);
    material.roughness = mat.rough * (1 - weather.wet * 0.65);
    material.metalness = mat.metal;
    material.envMapIntensity = mat.env * (1 - 0.55 * k) * (1 + weather.wet * 0.5);
    material.opacity = mat.opacity;
    uniforms.uFresnel.value = mat.fresnel * (1 - 0.3 * k);

    reflMat.color.copy(material.color);
    reflMat.roughness = material.roughness;
    reflMat.metalness = material.metalness;
    reflMat.envMapIntensity = material.envMapIntensity;
    reflMat.opacity = mat.opacity;

    uniforms.uCore.value.lerpColors(PAL.day.core, PAL.night.core, k);
    uniforms.uHot.value.lerpColors(PAL.day.hot, PAL.night.hot, k);
    coreMat.color.lerpColors(PAL.day.coreMesh, PAL.night.coreMesh, k);
    coreLight.color.lerpColors(PAL.day.light, PAL.night.light, k);
    scene.fog.color.lerpColors(PAL.day.fog, PAL.night.fog, k);
    scene.fog.near = 8.6 - weather.mist * 2.4;
    scene.fog.far = 14 - weather.mist * 4.5;
    hemi.intensity = PAL.day.hemi + (PAL.night.hemi - PAL.day.hemi) * k;
    key.intensity = PAL.day.key + (PAL.night.key - PAL.day.key) * k;

    pUniforms.uNight.value = k;
    pUniforms.uAmount.value = 1 - weather.wet * 0.85;
    pMat.blending = k > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;

    // copper tips by day, icy blue by night
    uniforms.uTipCol.value.setRGB(1.0 - 0.55 * k, 0.5 + 0.22 * k, 0.15 + 0.85 * k);
    // the cable matches the strands
    cableMat.color.copy(material.color);
    cableMat.roughness = material.roughness;
    cableMat.metalness = material.metalness;
    cableMat.envMapIntensity = material.envMapIntensity;
    eUniforms.uNight.value = k;
    eMat.blending = k > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;
    fUniforms.uGlow.value.setRGB(1.0 - 0.6 * k, 0.55 + 0.17 * k, 0.2 + 0.8 * k);
    fUniforms.uLift.value = k;
  }
  applyLook();

  /* ---------- Layout ---------- */
  // Animatable params, driven by main.js (GSAP / ScrollTrigger).
  // x, y are fractions of half the visible width / height.
  // face: 1 = your 3D head, 0 = strand sphere · cable: 0..1 plugged in
  var params = { x: 0, y: 0, scale: 1, heat: 1, opacity: 1, morph: 0, reflect: 1, face: faceEnabled ? 1 : 0, cable: 0, glow: 0 };
  var view = { halfW: 1, halfH: 1, base: 1 };

  function resize() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    var visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    var visW = visH * camera.aspect;
    view.halfW = visW / 2;
    view.halfH = visH / 2;
    view.base = (Math.min(visW, visH) * 0.4) / (R1 + 0.15);
  }
  window.addEventListener("resize", resize);
  resize();

  /* ---------- Pointer ---------- */
  var pointer = { x: 0, y: 0, tx: 0, ty: 0, inside: false };
  window.addEventListener("pointermove", function (e) {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    pointer.inside = true;
  }, { passive: true });
  document.addEventListener("mouseleave", function () { pointer.inside = false; });

  var projected = new THREE.Vector3();
  var hitPoint = new THREE.Vector3();
  var ray = new THREE.Vector3();
  var mouseWorld = new THREE.Vector3(999, 999, 0);

  /* ---------- Loop ---------- */
  var clock = new THREE.Clock();
  var heatBoost = 0;
  var velocity = 0;
  var bursting = false;
  var roll = 0;
  var running = true;
  var slowFrames = 0, frames = 0;
  var flare = 0; // extra, decaying heat from clicks / lightning
  // (requestAnimationFrame already pauses in background tabs, so no visibility handling is needed)

  // sprite pairs, built once (not every frame)
  var GLOW_PAIRS = [[glow, 0], [glowN, 1]];
  var HALO_PAIRS = [[halo, 0], [haloN, 1]];
  var RAYS_PAIRS = [[rays, 0], [raysN, 1]];
  var REFL_PAIRS = [[reflGlow, 0], [reflGlowN, 1]];

  // steps down one notch at a time: reflection off first, then lower resolution
  var MIN_PR = 0.75;
  function degrade() {
    if (reflectEnabled) { reflectEnabled = false; return; }
    if (pixelRatio <= MIN_PR) return;
    pixelRatio = Math.max(MIN_PR, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio);
    pUniforms.uPR.value = pixelRatio;
    eUniforms.uPR.value = pixelRatio;
    fUniforms.uPR.value = pixelRatio;
    resize();
  }

  function tick() {
    var rawDt = clock.getDelta();
    var dt = Math.min(rawDt, 0.05);
    var time = clock.elapsedTime;
    var morph = params.morph;

    // adaptive quality: drop resolution if frames are consistently slow
    // (only judged while we are actually drawing, and ignoring tab-switch gaps)
    if (params.opacity > 0.001 && rawDt < 0.5) {
      frames++;
      if (rawDt > 1 / 45) slowFrames++;
      if (frames >= 40) {
        if (slowFrames > 24) degrade();
        frames = 0; slowFrames = 0;
      }
    }

    if (!reduceMotion) {
      uniforms.uTime.value = time;
      pUniforms.uTime.value = time;
      eUniforms.uTime.value = time;
      fUniforms.uTime.value = time;
    }

    // portrait → sphere (params.face goes 1 → 0 while scrolling the hero):
    //   1.0–0.3   the head turns to look up and away
    //   0.88–0.2  it burns away from the back; the pieces fly off as particles
    //   0.62–0.17 the strands burst out of it and become the sphere
    var faceK = params.face;
    var r0 = clamp01((0.62 - faceK) / 0.45);
    var reveal = r0 * r0 * (3 - 2 * r0);
    uniforms.uReveal.value = reveal;
    uniforms.uTip.value = 1.6 * (1 + params.glow * 0.9); // brighter tips for the close-up
    strands.visible = reveal > 0.002;
    core.visible = reveal > 0.02;
    var dissolve = smooth01((0.88 - faceK) / 0.68);
    var built = Math.max(dissolve, 1 - fUniforms.uAssemble.value); // the intro plays it backwards
    fUniforms.uEdge.value = built * 1.6 - 0.2;
    if (face.points) face.points.visible = faceK > 0.001 && (!face.head || built > 0.001);
    if (face.head) face.head.visible = built < 0.999;
    var turn = smooth01((1 - faceK) / 0.7);

    if (Math.abs(morph - lastMorph) > 0.0005) { applyMorph(morph); lastMorph = morph; }

    pointer.x += (pointer.tx - pointer.x) * 0.05;
    pointer.y += (pointer.ty - pointer.y) * 0.05;

    tilt.rotation.y = pointer.x * 0.45 * (1 - morph * 0.5);
    tilt.rotation.x = pointer.y * 0.3 * (1 - morph * 0.5);
    if (!reduceMotion) {
      roll += dt * 0.06;
      roll = ((roll + Math.PI) % (Math.PI * 2)) - Math.PI;
      spinner.rotation.z = roll * (1 - morph);
      spinner.rotation.y = Math.sin(time * 0.3) * 0.12 + (morph > 0 ? Math.sin(time * 0.8) * 0.18 * morph : 0);
    }

    // layout from params
    root.position.set(params.x * view.halfW, -params.y * view.halfH, 0);
    var beat = morph > 0.5 ? Math.pow(Math.max(0, Math.sin(time * 4.2)), 12) * 0.05 * morph : 0;
    var sc = view.base * params.scale * (1 + Math.sin(time * 1.4) * 0.008 + beat);
    root.scale.setScalar(sc);

    // mirror the whole object below the floor
    tilt.updateMatrix();
    spinner.updateMatrix();
    mirror.matrix.multiplyMatrices(reflectM, tilt.matrix);
    mirrorSpin.matrix.copy(spinner.matrix);
    mirror.matrixWorldNeedsUpdate = true;
    var reflect = reflectEnabled ? params.reflect * reveal : 0;
    mirror.visible = reflect > 0.01;
    uniforms.uReflect.value = reflect;
    uniforms.uFloorY.value = root.position.y + FLOOR_Y * sc;
    uniforms.uFadeLen.value = 1.6 * sc;

    // pointer near the object → hotter core
    projected.copy(root.position).project(camera);
    var dx = pointer.tx - projected.x;
    var dy = -pointer.ty - projected.y;
    var d = Math.sqrt(dx * dx * camera.aspect * camera.aspect + dy * dy);
    var targetBoost = Math.max(0, 1 - d / (0.9 * Math.max(params.scale, 0.01))) * 0.9;
    if (isFinite(targetBoost)) heatBoost += (targetBoost - heatBoost) * 0.06;

    // cursor repel: project the pointer onto the plane z = 0
    if (finePointer && pointer.inside && !reduceMotion) {
      ray.set(pointer.x, -pointer.y, 0.5).unproject(camera).sub(camera.position).normalize();
      var dist = -camera.position.z / ray.z;
      var mx = camera.position.x + ray.x * dist;
      var my = camera.position.y + ray.y * dist;
      if (isFinite(mx) && isFinite(my)) mouseWorld.set(mx, my, 0);
      uniforms.uRepel.value += (0.55 * sc - uniforms.uRepel.value) * 0.08;
    } else {
      uniforms.uRepel.value += (0 - uniforms.uRepel.value) * 0.08;
    }
    uniforms.uMouse.value.copy(mouseWorld);
    pUniforms.uMouse.value.copy(mouseWorld);
    uniforms.uRadius.value = 1.1 * sc;

    // portrait: follows the pointer a little, dots part around the cursor
    var pxScale = sc * window.innerHeight / 800;
    // a real 3D head can turn to a side view; a photo head only a little
    faceGroup.rotation.y = pointer.x * 0.3 + turn * (isCartoon ? 1.15 : 0.55);
    faceGroup.rotation.x = pointer.y * 0.15 - turn * (isCartoon ? 0.38 : 0.45);
    faceGroup.rotation.z = turn * 0.12;
    if (isCartoon) { root.updateMatrixWorld(true); uHeadInv.value.copy(faceGroup.matrixWorld).invert(); }
    fUniforms.uMouse.value.copy(mouseWorld);
    fUniforms.uRepel.value = uniforms.uRepel.value * 0.9;
    fUniforms.uScale.value = pxScale;

    // embers (put out by rain) and the cable (desktop hero only)
    eUniforms.uScale.value = pxScale;
    eUniforms.uAmount.value = reveal * (1 - weather.wet * 0.9) * (1 - morph * 0.4);
    embers.visible = eUniforms.uAmount.value > 0.01;
    var plug = params.cable * reveal;
    cableGroup.visible = plug > 0.01;
    cableGroup.position.copy(CABLE_DIR).multiplyScalar((1 - plug) * 13);

    // scroll velocity (and wind in storms) → extra sway
    var targetAmp = 1 + Math.min(Math.abs(velocity) / 1200, 3) + weather.wet * 0.6;
    uniforms.uAmp.value += (targetAmp - uniforms.uAmp.value) * 0.08;
    velocity *= 0.92;

    // theme + weather easing
    if (Math.abs(theme.target - theme.mix) > 0.001) theme.mix += (theme.target - theme.mix) * 0.05;
    weather.wet += (weather.wetT - weather.wet) * 0.02;
    weather.mist += (weather.mistT - weather.mist) * 0.02;
    applyLook();
    var dayK = 1 - theme.mix, nightK = theme.mix;

    // light
    flare *= 0.965;
    // while it's still a face the core is just a soft glow behind it
    var heatNow = params.heat * (1 + flare) * (0.03 + 0.97 * reveal);
    var pulse = 1 + Math.sin(time * 2.2) * 0.06;
    uniforms.uHeat.value = heatNow * (1 + heatBoost) * pulse;
    coreLight.intensity = 5.5 * heatNow * (1 + heatBoost);

    var gs = (1 + heatBoost * 0.3) * pulse * (1 + morph * 0.25);
    var glowOp = Math.min(1, heatNow * (1 + heatBoost * 0.5));
    var haloScale = (1 + heatBoost * 0.2) * (1 + morph * 0.2);
    var raysOp = Math.min(1.6, heatNow * (1 + heatBoost));
    var k, s;
    for (var gi = 0; gi < 2; gi++) {
      k = gi === 0 ? dayK : nightK;
      s = GLOW_PAIRS[gi][0];
      s.scale.setScalar(s.userData.base * gs);
      s.material.opacity = Math.min(1, s.userData.opacity * glowOp) * k;
      s = HALO_PAIRS[gi][0];
      s.scale.setScalar(s.userData.base * haloScale);
      s.material.opacity = Math.min(1, s.userData.opacity * heatNow) * k;
      s = RAYS_PAIRS[gi][0];
      s.scale.setScalar(s.userData.base * gs);
      s.material.rotation = time * 0.05;
      s.material.opacity = s.userData.opacity * raysOp * k;
      s = REFL_PAIRS[gi][0];
      s.visible = mirror.visible;
      s.scale.setScalar(s.userData.base * gs);
      s.material.opacity = s.userData.opacity * glowOp * k * reflect;
    }

    shadow.material.opacity = (1 - morph * 0.3) * (1 - nightK * 0.75);

    canvas.style.opacity = params.opacity;

    if (params.opacity > 0.001) renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  tick();

  /* ---------- Public API ---------- */
  window.Scene = {
    params: params,
    hasFace: faceEnabled,
    uniforms: uniforms,
    spinner: spinner,
    materials: Object.keys(MATERIALS),
    hitTest: function (clientX, clientY) {
      if (params.opacity < 0.5 || params.face > 0.5) return false;
      var nx = (clientX / window.innerWidth) * 2 - 1;
      var ny = -((clientY / window.innerHeight) * 2 - 1);
      hitPoint.copy(root.position).project(camera);
      var hdx = (nx - hitPoint.x) * camera.aspect;
      var hdy = ny - hitPoint.y;
      var hr = (R1 * root.scale.x) / view.halfH * 0.8;
      return Math.sqrt(hdx * hdx + hdy * hdy) < hr;
    },
    setVelocity: function (v) { if (isFinite(v)) velocity = v; },
    // brief extra glow that fades by itself (doesn't fight the scroll-driven heat)
    flare: function (amount) { flare = Math.max(flare, amount); },
    // "silk" | "glass" | "gold" | "clay"
    setMaterial: function (name, gsap) {
      var m = MATERIALS[name];
      if (!m || name === matName) return;
      matName = name;
      var c = new THREE.Color(m.color);
      if (m.opacity < 1) setTransparent(true);
      var to = { r: c.r, g: c.g, b: c.b, rough: m.rough, metal: m.metal, env: m.env, opacity: m.opacity, fresnel: m.fresnel };
      if (gsap && !reduceMotion) {
        gsap.to(mat, Object.assign(to, {
          duration: 1.2, ease: "power2.inOut", overwrite: true,
          onComplete: function () { if (m.opacity >= 1) setTransparent(false); }
        }));
      } else {
        Object.assign(mat, to);
        if (m.opacity >= 1) setTransparent(false);
      }
    },
    // "clear" | "clouds" | "mist" | "rain" | "storm" | "snow"
    setWeather: function (type) {
      weather.wetT = type === "rain" || type === "storm" ? 1 : type === "snow" ? 0.4 : 0;
      weather.mistT = type === "mist" ? 1 : type === "clouds" ? 0.35 : type === "rain" || type === "storm" ? 0.4 : 0;
    },
    burst: function (gsap) {
      if (bursting || reduceMotion) return;
      bursting = true;
      gsap.timeline({ onComplete: function () { bursting = false; } })
        .to(uniforms.uGrow, { value: 1.35, duration: 0.25, ease: "power3.out" }, 0)
        .to(uniforms.uGrow, { value: 1, duration: 1.4, ease: "elastic.out(1, 0.3)" }, 0.25)
        .add(function () { velocity = 5000; flare = 2.2; }, 0);
    },
    intro: function (gsap) {
      if (reduceMotion) return null;
      var tl = gsap.timeline();
      tl.fromTo(fUniforms.uAssemble, { value: 0 }, { value: 1, duration: 2.4, ease: "power3.out" }, 0)
        .fromTo(uniforms.uGrow, { value: 0 }, { value: 1, duration: 2.6, ease: "expo.out" }, 0)
        .fromTo(spinner.rotation, { x: -1.2 }, { x: 0, duration: 2.8, ease: "expo.out" }, 0)
        .fromTo(params, { heat: 3 }, { heat: 1, duration: 2.4, ease: "power2.out" }, 0);
      return tl;
    }
  };

  /* ---------- Helpers ---------- */
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }
  function smooth01(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  // Heart surface: 2D heart curve, puffed into 3D.
  function heartPoint(dv) {
    var tAng = Math.atan2(dv.x, dv.y);
    var sx = 16 * Math.pow(Math.sin(tAng), 3);
    var sy = 13 * Math.cos(tAng) - 5 * Math.cos(2 * tAng) - 2 * Math.cos(3 * tAng) - Math.cos(4 * tAng);
    var ring = Math.sqrt(Math.max(0, 1 - dv.z * dv.z));
    var S = 1.75 / 16;
    return new THREE.Vector3(sx * S * ring, (sy + 2.5) * S * ring, dv.z * 0.95);
  }

  function makeStudioEnvironment() {
    var pmrem = new THREE.PMREMGenerator(renderer);
    var env = new THREE.Scene();
    env.add(new THREE.Mesh(
      new THREE.BoxGeometry(10, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x9a9ca3, side: THREE.BackSide })
    ));
    function softbox(w, h, x, yy, z, intensity) {
      var mm = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity), side: THREE.DoubleSide }));
      mm.position.set(x, yy, z);
      mm.lookAt(0, 0, 0);
      env.add(mm);
    }
    softbox(6, 3, -1.5, 4.9, 1.5, 5);
    softbox(2.5, 6, -4.9, 0.5, 2, 2.5);
    softbox(3, 4, 4.9, 1, -1, 1.4);
    softbox(5, 2, 0, -1, 4.9, 1.2);
    var tex = pmrem.fromScene(env, 0.04).texture;
    pmrem.dispose();
    return tex;
  }

  function makeRadialTexture(stops) {
    var size = 256;
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // soft light rays (like a lens bloom) radiating from the core
  function makeRaysTexture(inner, outer) {
    inner = inner || "rgba(255,200,130,0.55)";
    outer = outer || "rgba(255,140,60,0)";
    var size = 512;
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var ctx = c.getContext("2d");
    ctx.translate(size / 2, size / 2);
    var RAYS = 22;
    for (var kk = 0; kk < RAYS; kk++) {
      var a = (kk / RAYS) * Math.PI * 2 + Math.random() * 0.2;
      var w = 0.025 + Math.random() * 0.05;
      var L = size * (0.3 + Math.random() * 0.2);
      var g = ctx.createLinearGradient(0, 0, Math.cos(a) * L, Math.sin(a) * L);
      g.addColorStop(0, inner);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, L, a - w, a + w);
      ctx.closePath();
      ctx.fill();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // Merge indexed BufferGeometries (position + normal only).
  function mergeIndexed(geos) {
    var pos = [], nor = [], idx = [], offset = 0;
    geos.forEach(function (g) {
      var p = g.attributes.position.array;
      var nr = g.attributes.normal.array;
      for (var a = 0; a < p.length; a++) { pos.push(p[a]); nor.push(nr[a]); }
      var ix = g.index.array;
      for (var b = 0; b < ix.length; b++) idx.push(ix[b] + offset);
      offset += g.attributes.position.count;
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
  }
})();
