/* =========================================================
   Interactions & scroll choreography
   GSAP + ScrollTrigger + Lenis (smooth scroll)
   ========================================================= */
(function () {
  "use strict";

  var hasGsap = !!(window.gsap && window.ScrollTrigger);
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var Scene = window.Scene;

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  document.body.classList.add("is-loading");

  /* ---------- Footer year + local clock ---------- */
  $("#year").textContent = new Date().getFullYear();
  var clock = $("#clock");
  function updateClock() {
    clock.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " in Arakkonam";
  }
  updateClock();
  setInterval(updateClock, 30000);

  /* ---------- Mobile nav ---------- */
  var nav = $("#nav");
  var toggle = $("#navToggle");
  toggle.addEventListener("click", function () {
    var open = nav.classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });
  $$("#navPill a").forEach(function (a) {
    a.addEventListener("click", function () {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    });
  });

  /* ---------- Nav: hide on scroll down, glass when scrolled ---------- */
  var lastY = window.scrollY;
  window.addEventListener("scroll", function () {
    var y = window.scrollY;
    if (y > lastY && y > 200 && !nav.classList.contains("is-open")) nav.classList.add("is-hidden");
    else if (y < lastY) nav.classList.remove("is-hidden");
    nav.classList.toggle("is-scrolled", y > 40);
    lastY = y;
  }, { passive: true });

  /* ---------- Text splitting ---------- */
  // statement → words
  var statement = $("#statement");
  if (statement) {
    statement.innerHTML = statement.textContent.trim().split(/\s+/).map(function (w) {
      return '<span class="w">' + w + "</span>";
    }).join(" ");
  }

  // .split-chars → words → chars (keeps <em> styling)
  function splitChars(el) {
    var nodes = Array.prototype.slice.call(el.childNodes);
    el.innerHTML = "";
    nodes.forEach(function (node) {
      var isText = node.nodeType === 3;
      var text = isText ? node.textContent : node.textContent;
      var wrapperTag = isText ? null : node.tagName.toLowerCase();
      text.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { el.appendChild(document.createTextNode(" ")); return; }
        var word = document.createElement("span");
        word.className = "word";
        var host = word;
        if (wrapperTag) { host = document.createElement(wrapperTag); word.appendChild(host); }
        part.split("").forEach(function (ch) {
          var c = document.createElement("span");
          c.className = "char";
          c.textContent = ch;
          host.appendChild(c);
        });
        el.appendChild(word);
      });
    });
    el.setAttribute("aria-label", el.textContent);
  }
  $$(".split-chars").forEach(splitChars);

  /* ---------- Without GSAP: show everything and stop ---------- */
  if (!hasGsap) {
    document.documentElement.classList.add("no-js");
    $("#loader").style.display = "none";
    document.body.classList.remove("is-loading");
    $$(".statement .w").forEach(function (w) { w.style.opacity = 1; });
    $$(".milestone").forEach(function (m) { m.style.opacity = 1; });
    $(".photo").style.clipPath = "none";
    $$("[data-count]").forEach(function (el) { el.textContent = el.dataset.count; });
    $$(".signature text").forEach(function (t) { t.style.fillOpacity = 1; t.style.strokeDashoffset = 0; });
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  /* ---------- Smooth scrolling (Lenis) ---------- */
  var lenis = null;
  if (window.Lenis && !reduceMotion) {
    // lerp: how quickly the page catches up with the wheel (higher = snappier; 1.15s duration felt laggy)
    lenis = new window.Lenis({ lerp: 0.16, wheelMultiplier: 1, smoothWheel: true });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
    gsap.ticker.lagSmoothing(0);
    lenis.stop();
    window.__lenis = lenis;
  }

  // anchor links scroll smoothly
  $$('a[href^="#"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      var id = a.getAttribute("href");
      var target = id === "#home" ? 0 : $(id);
      if (target === null) return;
      e.preventDefault();
      // a pinned section is wrapped in a "pin-spacer": scroll to the wrapper's top
      if (target && target.parentNode && target.parentNode.classList && target.parentNode.classList.contains("pin-spacer")) target = target.parentNode;
      if (lenis) lenis.scrollTo(target, { duration: 1.6 });
      else window.scrollTo({ top: target === 0 ? 0 : target.getBoundingClientRect().top + window.scrollY, behavior: reduceMotion ? "auto" : "smooth" });
    });
  });

  /* ---------- Scramble / decode text effect ---------- */
  var GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=?/<>";
  function scramble(el, duration) {
    if (reduceMotion) return;
    var final = el.dataset.final || el.textContent;
    el.dataset.final = final;
    var state = { p: 0 };
    gsap.to(state, {
      p: 1, duration: duration || 1.1, ease: "power2.out",
      onUpdate: function () {
        var reveal = Math.floor(state.p * final.length);
        var out = "";
        for (var i = 0; i < final.length; i++) {
          var ch = final[i];
          if (i < reveal || ch === " " || ch.charCodeAt(0) > 127) out += ch;
          else out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
        }
        el.textContent = out;
      },
      onComplete: function () { el.textContent = final; }
    });
  }
  $$("[data-scramble]").forEach(function (el) {
    if (el.closest(".hero")) return; // hero chip runs in the intro
    ScrollTrigger.create({ trigger: el, start: "top 90%", once: true, onEnter: function () { scramble(el); } });
  });

  /* ---------- Custom cursor + magnetic ---------- */
  var cursor = $("#cursor");
  var label = $("#cursorLabel");
  var sphereHover = false;

  function interactive(target) { return target && target.closest && target.closest("a, button, .card, .globe, .carousel, .materials, input, textarea"); }

  if (finePointer) {
    var cx = gsap.quickTo(cursor, "x", { duration: 0.35, ease: "power3" });
    var cy = gsap.quickTo(cursor, "y", { duration: 0.35, ease: "power3" });

    window.addEventListener("pointermove", function (e) {
      cx(e.clientX); cy(e.clientY);
      // label the cursor when it is over the 3D object
      var over = Scene && !interactive(e.target) && Scene.hitTest(e.clientX, e.clientY);
      if (over !== sphereHover) {
        sphereHover = over;
        if (over) { label.textContent = "Click"; cursor.classList.add("is-label"); }
        else if (!cursor.dataset.locked) cursor.classList.remove("is-label");
      }
    }, { passive: true });

    // the object moves while scrolling, so re-check the "Click" label
    var lastPX = -1, lastPY = -1;
    window.addEventListener("pointermove", function (e) { lastPX = e.clientX; lastPY = e.clientY; }, { passive: true });
    var scrollCheckQueued = false;
    window.addEventListener("scroll", function () {
      if (scrollCheckQueued) return; // at most one check per frame
      scrollCheckQueued = true;
      requestAnimationFrame(function () {
        scrollCheckQueued = false;
        if (!Scene || lastPX < 0 || cursor.dataset.locked) return;
        var over = Scene.hitTest(lastPX, lastPY) && !interactive(document.elementFromPoint(lastPX, lastPY));
        if (over !== sphereHover) {
          sphereHover = over;
          if (over) { label.textContent = "Click"; cursor.classList.add("is-label"); }
          else cursor.classList.remove("is-label");
        }
      });
    }, { passive: true });

    $$("a, button, .card, #globeCanvas, #carouselCanvas").forEach(function (el) {
      el.addEventListener("mouseenter", function () {
        var host = el.closest("[data-cursor]");
        cursor.dataset.locked = "1";
        if (host) { label.textContent = host.dataset.cursor; cursor.classList.add("is-label"); }
        else if (el.classList.contains("card--music")) cursor.classList.add("is-hover"); // a big label would cover the songs
        else if (el.classList.contains("card")) { label.textContent = "Flip"; cursor.classList.add("is-label"); }
        else cursor.classList.add("is-hover");
      });
      el.addEventListener("mouseleave", function () {
        // leaving a song link but still inside a card: go back to the card's label
        var card = el.closest && el.closest(".card");
        if (card && card !== el) { cursor.classList.remove("is-label"); cursor.classList.add("is-hover"); return; }
        delete cursor.dataset.locked;
        cursor.classList.remove("is-hover", "is-label");
      });
    });

    var dark = $("#valuesFrame");
    dark.addEventListener("mouseenter", function () { cursor.classList.add("on-dark"); });
    dark.addEventListener("mouseleave", function () { cursor.classList.remove("on-dark"); });

    $$(".magnetic").forEach(function (el) {
      var mx = gsap.quickTo(el, "x", { duration: 0.6, ease: "elastic.out(1, 0.4)" });
      var my = gsap.quickTo(el, "y", { duration: 0.6, ease: "elastic.out(1, 0.4)" });
      el.addEventListener("mousemove", function (e) {
        var r = el.getBoundingClientRect();
        mx((e.clientX - (r.left + r.width / 2)) * 0.3);
        my((e.clientY - (r.top + r.height / 2)) * 0.3);
      });
      el.addEventListener("mouseleave", function () { mx(0); my(0); });
    });
  }

  // click / tap the 3D object → burst
  window.addEventListener("pointerdown", function (e) {
    if (!Scene || interactive(e.target)) return;
    if (Scene.hitTest(e.clientX, e.clientY)) {
      Scene.burst(gsap);
    }
  });

  /* ---------- Loader → intro ---------- */
  var counter = { v: 0 };
  // returning visitors (seen it in the last day) get a quick loader
  var seenRecently = false;
  try {
    seenRecently = Date.now() - (+localStorage.getItem("seenAt") || 0) < 864e5;
    localStorage.setItem("seenAt", String(Date.now()));
  } catch (e) {}
  var loaderTl = gsap.timeline({ paused: true });
  loaderTl
    .to(counter, {
      v: 100, duration: reduceMotion ? 0.2 : (seenRecently ? 0.35 : 1.6), ease: "power2.inOut",
      onUpdate: function () { $("#loaderCount").textContent = Math.round(counter.v); }
    })
    .to("#loader", { yPercent: -100, duration: seenRecently ? 0.6 : 0.9, ease: "expo.inOut" })
    .add(function () {
      document.body.classList.remove("is-loading");
      $("#loader").style.display = "none";
      if (lenis) lenis.start();
      ScrollTrigger.refresh();
    })
    .add(playIntro, "-=0.6");

  var started = false;
  function startLoader() { if (!started) { started = true; loaderTl.play(); } }
  if (document.readyState === "complete") startLoader();
  else window.addEventListener("load", startLoader);
  setTimeout(startLoader, 2500); // never block the page for long

  // hidden start states for the intro (skipped entirely with reduced motion)
  if (!reduceMotion) {
    gsap.set(".hero-word", { yPercent: 110 });
    gsap.set(".hero-in", { autoAlpha: 0, y: 20 });
    gsap.set(".hud__line", { scaleX: 0 });
    gsap.set(".hud__text", { autoAlpha: 0, x: -8 });
    gsap.set(".nav", { autoAlpha: 0, y: -20 });
  }

  function playIntro() {
    if (reduceMotion) { window.dispatchEvent(new Event("intro:done")); return; }
    var tl = gsap.timeline({ defaults: { ease: "expo.out" } });
    if (Scene) {
      var sceneIntro = Scene.intro(gsap);
      if (sceneIntro) tl.add(sceneIntro, 0);
    }
    tl.to(".hero-word", { yPercent: 0, duration: 1.4, stagger: 0.1 }, 0.2)
      .to(".hero-in", { autoAlpha: 1, y: 0, duration: 1.2, stagger: 0.08 }, 0.6)
      .add(function () { scramble($(".hero [data-scramble]"), 1.2); }, 0.6)
      .to(".nav", { autoAlpha: 1, y: 0, duration: 1.2, clearProps: "transform" }, 0.5)
      .to(".hud__line", { scaleX: 1, duration: 1.2, stagger: 0.15 }, 1.2)
      .to(".hud__text", { autoAlpha: 1, x: 0, duration: 1, stagger: 0.15 }, 1.4)
      .add(function () { window.dispatchEvent(new Event("intro:done")); }, 2.2);
  }

  /* ---------- Scroll velocity (feeds skew, marquee, 3D strands) ---------- */
  var velocity = 0;
  ScrollTrigger.create({
    start: 0, end: "max",
    onUpdate: function (self) {
      velocity = self.getVelocity();
      if (Scene) Scene.setVelocity(velocity);
    }
  });

  /* ---------- Pinned / horizontal sections ---------- */
  var mm = gsap.matchMedia();

  mm.add("(min-width: 821px)", function () {
    var track = $("#valuesTrack");
    var distance = function () { return Math.max(0, track.scrollWidth - window.innerWidth); };
    gsap.to(track, {
      x: function () { return -distance(); },
      ease: "none",
      scrollTrigger: {
        trigger: ".values",
        start: "top top",
        end: function () { return "+=" + distance(); },
        pin: true,
        scrub: 1,
        invalidateOnRefresh: true,
        refreshPriority: 1 // measure the pin first so later triggers include its spacing
      }
    });
  });

  // dark frame grows from a rounded card to full-bleed
  gsap.fromTo("#valuesFrame",
    { clipPath: "inset(0% 4% 0% 4% round 48px)" },
    {
      clipPath: "inset(0% 0% 0% 0% round 0px)", ease: "none",
      scrollTrigger: { trigger: ".values", start: "top bottom", end: "top top", scrub: true }
    });

  // velocity skew on value cards
  var skewSet = gsap.quickTo(".value", "skewX", { duration: 0.5, ease: "power3" });
  gsap.ticker.add(function () {
    var s = gsap.utils.clamp(-3, 3, velocity / -600);
    skewSet(s);
  });

  /* ---------- 3D object choreography ---------- */
  if (Scene) {
    var P = Scene.params;
    var steps = function (states) {
      gsap.set(P, states[0].state);
      for (var i = 1; i < states.length; i++) {
        gsap.fromTo(P, Object.assign({}, states[i - 1].state), Object.assign({}, states[i].state, {
          ease: "none",
          immediateRender: false,
          scrollTrigger: {
            trigger: states[i].trigger,
            start: states[i].start || "top bottom",
            end: states[i].end || "top 30%",
            scrub: 0.5
          }
        }));
      }
    };

    mm.add("(min-width: 821px)", function () {
      steps([
        { state: { x: 0.34, y: -0.06, scale: 0.9, heat: 1.0, opacity: 1, morph: 0, reflect: 1, cable: 1 } },
        { trigger: "#about", state: { x: 0.86, y: -0.62, scale: 0.34, heat: 0.9, opacity: 1, morph: 0, reflect: 0, cable: 0 } },
        { trigger: "#story", state: { x: -0.55, y: 0.42, scale: 0.55, heat: 1.1, opacity: 0.9, morph: 0, reflect: 0 } },
        // the sphere becomes a heart next to "Things I love"
        { trigger: "#interests", state: { x: 0.6, y: -0.12, scale: 0.55, heat: 1.2, opacity: 1, morph: 1, reflect: 0 } },
        { trigger: ".facts-big", end: "top 60%", state: { x: 0.72, y: 0.0, scale: 0.45, heat: 1.0, opacity: 1, morph: 0, reflect: 0 } },
        { trigger: "#travel", state: { x: 0.95, y: 0.0, scale: 0.3, heat: 0.8, opacity: 0, morph: 0, reflect: 0 } },
        // hidden behind the photo carousel
        { trigger: "#moments", state: { x: 0.0, y: 0.0, scale: 0.4, heat: 1.0, opacity: 0, morph: 0, reflect: 0 } },
        { trigger: "#contact", end: "top top", state: { x: 0.0, y: 1.0, scale: 1.2, heat: 1.3, opacity: 1, morph: 0, reflect: 0 } }
      ]);
    });

    mm.add("(max-width: 820px)", function () {
      steps([
        { state: { x: 0.0, y: -0.42, scale: 1.0, heat: 1.0, opacity: 1, morph: 0, reflect: 0, cable: 0 } },
        { trigger: "#about", state: { x: 0.65, y: -0.72, scale: 0.38, heat: 0.9, opacity: 0.7, morph: 0, reflect: 0 } },
        { trigger: "#interests", state: { x: 0.0, y: -0.5, scale: 0.6, heat: 1.2, opacity: 0.55, morph: 1, reflect: 0 } },
        { trigger: "#travel", state: { x: 0.0, y: -0.5, scale: 0.4, heat: 0.8, opacity: 0, morph: 0, reflect: 0 } },
        { trigger: "#contact", end: "top top", state: { x: 0.0, y: 0.95, scale: 1.1, heat: 1.3, opacity: 1, morph: 0, reflect: 0 } }
      ]);
    });
  }

  /* ---------- Hero: a pinned 3D journey ----------
     While the hero stays pinned, one scrubbed timeline plays:
       (with a head) the head turns, burns away and the strands burst out (params.face 1 → 0)
       then         close-up on the glowing strand tips, and a pull back to the whole sphere
       text         three short slides replace each other on the left
     It ends exactly where the normal scroll choreography (steps above) begins. */
  if (Scene) {
    var P2 = Scene.params;
    var withFace = Scene.hasFace;
    var z0 = withFace ? 6 : 1.4;          // when the close-up starts
    var desk = function () { return window.innerWidth > 820; };
    var hero0 = function () { return desk() ? { x: 0.34, y: -0.06, scale: 0.9 } : { x: 0.0, y: -0.42, scale: 1.0 }; };
    var jt = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: {
        trigger: "#home", start: "top top", pin: true, scrub: 0.6, invalidateOnRefresh: true, refreshPriority: 2,
        end: function () { return "+=" + Math.round(window.innerHeight * (reduceMotion ? 1.2 : (withFace ? 3.2 : 2.2))); }
      }
    });
    if (withFace) { P2.face = 1; jt.to(P2, { face: 0, duration: 6 }, 0); }
    if (!reduceMotion) jt
      // close-up on the strand tips, then back out to the sphere
      .fromTo(P2, { scale: function () { return hero0().scale; }, x: function () { return hero0().x; }, y: function () { return hero0().y; }, glow: 0 },
        { scale: function () { return desk() ? 2.1 : 1.8; }, x: function () { return desk() ? 0.5 : 0.0; }, y: function () { return desk() ? 0.55 : 0.3; }, glow: 1,
          duration: 1.6, ease: "power2.inOut", immediateRender: false }, z0)
      .to(P2, { scale: function () { return hero0().scale; }, x: function () { return hero0().x; }, y: function () { return hero0().y; }, glow: 0,
          duration: 2.0, ease: "power2.inOut" }, z0 + 1.8);
    jt
      // text slides
      .to(".hero__slide--1", { autoAlpha: 0, y: -40, duration: 1 }, withFace ? 1.4 : 0.3)
      .fromTo(".hero__slide--2", { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 1 }, withFace ? 2.6 : 0.9)
      .to(".hero__slide--2", { autoAlpha: 0, y: -40, duration: 1 }, z0 + 0.4)
      .fromTo(".hero__slide--3", { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 1 }, z0 + 2.0)
      // warm wash fades to the normal page colour
      .fromTo("#tint", { opacity: 1 }, { opacity: 0, duration: z0 + 2 }, withFace ? 1 : 0)
      // HUD: the first note fades early, the other two (and the material switcher) come back with the sphere
      // (opacity on the wrapper, so it doesn't fight the intro's fade on .hud__text)
      .fromTo(".hud__item--1", { opacity: 1 }, { opacity: 0, duration: 0.8 }, withFace ? 0.4 : 0.2)
      .fromTo(".hud__item--2, .hud__item--3", { opacity: 0 }, { opacity: 1, duration: 1 }, z0 + 3.6)
      .fromTo(".materials", { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 1 }, z0 + 3.6)
      .to({}, { duration: 0.6 }, z0 + 4.4); // a short hold before the page moves on
  } else {
    gsap.set("#tint", { opacity: 0 });
  }

  // weather (rain, snow, mist, sunbeams) belongs to the hero; it fades once you scroll on
  var heroWeather = function (on) {
    document.documentElement.classList.toggle("past-hero", !on);
    document.dispatchEvent(new CustomEvent("herovisibility", { detail: on }));
  };
  ScrollTrigger.create({
    trigger: "#home", start: "bottom 35%",
    onEnter: function () { heroWeather(false); },
    onLeaveBack: function () { heroWeather(true); }
  });

  /* ---------- Music card: the song list scrolls by wheel and finger ---------- */
  $$(".mlist__songs").forEach(function (list) {
    function scrollBy(dy) {
      var max = list.scrollHeight - list.clientHeight;
      var next = Math.max(0, Math.min(max, list.scrollTop + dy));
      if (next === list.scrollTop) return false;
      list.scrollTop = next;
      return true;
    }
    list.addEventListener("wheel", function (e) {
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (scrollBy(dy)) { e.preventDefault(); e.stopPropagation(); }
    }, { passive: false });
    var lastY = null;
    list.addEventListener("touchstart", function (e) { lastY = e.touches[0].clientY; }, { passive: true });
    list.addEventListener("touchmove", function (e) {
      if (lastY === null) return;
      var y = e.touches[0].clientY;
      if (scrollBy(lastY - y)) e.preventDefault();
      lastY = y;
    }, { passive: false });
    list.addEventListener("touchend", function () { lastY = null; });
  });

  /* ---------- Hero greeting: Tamil, Telugu, English ---------- */
  var greeting = $("#greeting");
  if (greeting && !reduceMotion) {
    var GREETINGS = ["Vanakkam · வணக்கம்", "Namaskaram · నమస్కారం", "Hello · Hi there"];
    var gi = 0, heroInView = true;
    if (window.IntersectionObserver) new IntersectionObserver(function (en) { heroInView = en[en.length - 1].isIntersecting; }).observe($("#home"));
    setInterval(function () {
      if (!heroInView || document.hidden) return;
      gi = (gi + 1) % GREETINGS.length;
      greeting.dataset.final = GREETINGS[gi];
      scramble(greeting, 0.9);
    }, 3200);
  }

  /* ---------- Titles: letters rise in ---------- */
  var animate = !reduceMotion; // entrance animations only when motion is welcome
  if (animate) $$(".split-chars:not(.quote__text)").forEach(function (el) {
    gsap.from($$(".char", el), {
      yPercent: 115, rotate: 6, duration: 1.1, ease: "expo.out", stagger: 0.018,
      scrollTrigger: { trigger: el, start: "top 85%", once: true }
    });
  });

  // quote: letters light up while scrolling
  var quote = $(".quote__text");
  if (quote) {
    gsap.fromTo($$(".char", quote), { opacity: 0.12 }, {
      opacity: 1, stagger: 0.02, ease: "none",
      scrollTrigger: { trigger: quote, start: "top 80%", end: "bottom 45%", scrub: 1 }
    });
  }

  /* ---------- About ---------- */
  gsap.to(".statement .w", {
    opacity: 1, stagger: 0.05, ease: "none",
    scrollTrigger: { trigger: "#statement", start: "top 80%", end: "bottom 50%", scrub: 1 }
  });

  gsap.to(".photo", {
    clipPath: "inset(0% 0 0 0 round 28px)", duration: 1.6, ease: "expo.inOut",
    scrollTrigger: { trigger: ".photo", start: "top 80%", once: true }
  });
  if (animate) {
    gsap.from("#photoInner", {
      scale: 1.35, duration: 2, ease: "expo.out",
      scrollTrigger: { trigger: ".photo", start: "top 80%", once: true }
    });
    gsap.fromTo("#photoInner", { yPercent: -6 }, {
      yPercent: 6, ease: "none",
      scrollTrigger: { trigger: ".about", start: "top bottom", end: "bottom top", scrub: true }
    });
    gsap.from(".badge", {
      scale: 0, rotate: -180, duration: 1.4, ease: "back.out(1.6)",
      scrollTrigger: { trigger: ".photo", start: "top 60%", once: true }
    });
  }

  /* ---------- Story: sticky year counts to each milestone ---------- */
  var yearEl = $("#storyYear");
  var yearState = { v: +yearEl.textContent };
  var milestones = $$(".milestone");

  function activate(m) {
    milestones.forEach(function (x) { x.classList.toggle("is-active", x === m); });
    var target = +m.dataset.year;
    gsap.to(yearState, {
      v: target, duration: 1, ease: "power3.out", overwrite: true,
      onUpdate: function () { yearEl.textContent = Math.round(yearState.v); }
    });
    gsap.fromTo(yearEl, { yPercent: 12, opacity: 0.4 }, { yPercent: 0, opacity: 1, duration: 0.8, ease: "expo.out", overwrite: true });
  }
  milestones.forEach(function (m) {
    ScrollTrigger.create({
      trigger: m, start: "top 60%", end: "bottom 60%",
      onToggle: function (self) { if (self.isActive) activate(m); }
    });
  });
  if (milestones[0]) milestones[0].classList.add("is-active");

  gsap.to("#storyProgress", {
    scaleX: 1, ease: "none",
    scrollTrigger: { trigger: ".milestones", start: "top 60%", endTrigger: ".milestone:last-child", end: "top 60%", scrub: true }
  });

  if (animate) milestones.forEach(function (m) {
    gsap.from(m.querySelectorAll("h3, p"), {
      y: 40, autoAlpha: 0, duration: 1.1, ease: "expo.out", stagger: 0.08,
      scrollTrigger: { trigger: m, start: "top 80%", once: true }
    });
  });

  /* ---------- Interest cards ---------- */
  if (animate) gsap.from(".card", {
    y: 90, rotateX: -35, opacity: 0, transformOrigin: "50% 0%",
    duration: 1.3, ease: "expo.out", stagger: { each: 0.08, from: "start" },
    scrollTrigger: { trigger: ".cards", start: "top 80%", once: true }
  });

  $$(".card").forEach(function (card) {
    card.addEventListener("click", function (e) {
      if (e.target.closest("a, .mlist__songs")) return; // a song link, or scrolling the list
      if (!finePointer) card.classList.toggle("is-flipped");
    });
    card.addEventListener("keydown", function (e) {
      if (e.target !== card) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); card.classList.toggle("is-flipped"); }
    });
    if (!finePointer) return;
    var rx = gsap.quickTo(card, "rotationX", { duration: 0.6, ease: "power3" });
    var ry = gsap.quickTo(card, "rotationY", { duration: 0.6, ease: "power3" });
    card.addEventListener("mousemove", function (e) {
      var r = card.getBoundingClientRect();
      ry(((e.clientX - r.left) / r.width - 0.5) * 14);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 14);
    });
    card.addEventListener("mouseleave", function () { rx(0); ry(0); });
  });

  /* ---------- Marquee: speed & direction follow scroll ---------- */
  var marquee = $("#marquee");
  if (marquee && !reduceMotion) {
    var mxPos = 0;
    var dir = -1;
    var stars = $$("i", marquee);
    var starRot = 0;
    // the content is duplicated: one loop = distance to the first item of the second copy
    var kids = marquee.children;
    var half = 0;
    var measure = function () { half = kids[kids.length / 2].offsetLeft - kids[0].offsetLeft; };
    measure();
    window.addEventListener("resize", measure);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
    var marqueeVisible = false;
    new IntersectionObserver(function (en) { marqueeVisible = en[en.length - 1].isIntersecting; }).observe(marquee);
    gsap.ticker.add(function (time, delta) {
      if (!marqueeVisible || !half) return;
      var dt = Math.min(delta, 50) / 1000;
      if (velocity > 20) dir = -1; else if (velocity < -20) dir = 1;
      var speed = 70 * (1 + Math.min(Math.abs(velocity) / 250, 8));
      mxPos += dir * speed * dt;
      if (mxPos <= -half) mxPos += half;
      if (mxPos > 0) mxPos -= half;
      marquee.style.transform = "translate3d(" + mxPos + "px,0,0)";
      starRot += dir * speed * dt * 0.8;
      stars.forEach(function (s) { s.style.transform = "rotate(" + starRot + "deg)"; });
    });
  }

  /* ---------- Generic reveals ---------- */
  if (animate) $$(".reveal").forEach(function (el) {
    gsap.from(el, {
      y: 40, autoAlpha: 0, duration: 1.1, ease: "expo.out",
      scrollTrigger: { trigger: el, start: "top 90%", once: true }
    });
  });

  if (animate) gsap.from(".value", {
    y: 80, autoAlpha: 0, duration: 1.2, ease: "expo.out", stagger: 0.08,
    scrollTrigger: { trigger: ".values", start: "top 60%", once: true }
  });

  /* ---------- Counters ---------- */
  $$("[data-count]").forEach(function (el) {
    var target = +el.dataset.count;
    var obj = { v: 0 };
    ScrollTrigger.create({
      trigger: el, start: "top 90%", once: true,
      onEnter: function () {
        gsap.to(obj, {
          v: target, duration: 2.2, ease: "power3.out",
          onUpdate: function () { el.textContent = Math.round(obj.v); }
        });
      }
    });
  });

  /* ---------- Gallery: clip reveal + parallax ---------- */
  $$(".shot").forEach(function (shot, i) {
    var img = $(".shot__img", shot);
    gsap.fromTo(img, { clipPath: "inset(100% 0% 0% 0% round 20px)" }, {
      clipPath: "inset(0% 0% 0% 0% round 20px)", duration: 1.5, ease: "expo.inOut", delay: i * 0.08,
      scrollTrigger: { trigger: ".gallery", start: "top 85%", once: true }
    });
    var speed = parseFloat(shot.dataset.speed) || 0;
    gsap.to(shot, {
      y: function () { return -speed * 160; }, ease: "none",
      scrollTrigger: { trigger: ".gallery", start: "top bottom", end: "bottom top", scrub: true, invalidateOnRefresh: true }
    });
  });

  /* ---------- Contact ---------- */
  if (animate) {
    gsap.set(".contact-word", { yPercent: 110 });
    gsap.to(".contact-word", {
      yPercent: 0, duration: 1.4, ease: "expo.out", stagger: 0.12,
      scrollTrigger: { trigger: ".contact__title", start: "top 85%", once: true }
    });
  }

  /* ---------- Material switcher ---------- */
  $$(".mat").forEach(function (b) {
    b.setAttribute("aria-pressed", b.classList.contains("is-active") ? "true" : "false");
    b.addEventListener("click", function () {
      $$(".mat").forEach(function (x) {
        x.classList.toggle("is-active", x === b);
        x.setAttribute("aria-pressed", x === b ? "true" : "false");
      });
      if (Scene) {
        Scene.setMaterial(b.dataset.mat, gsap);
        Scene.burst(gsap);
      }
    });
  });

  /* ---------- Signature: pen draws the outline, then ink fills ---------- */
  $$(".signature text").forEach(function (t) {
    if (reduceMotion) return;
    gsap.timeline({ scrollTrigger: { trigger: t.closest(".signature"), start: "top 85%", once: true } })
      .to(t, { strokeDashoffset: 0, duration: 2.6, ease: "power1.inOut" })
      .to(t, { fillOpacity: 1, strokeWidth: 0, duration: 0.9, ease: "power2.out" }, "-=0.6");
  });

  /* ---------- Torch (night mode) ---------- */
  var torchBtn = $("#torchBtn");
  var torch = $("#torch");
  if (torchBtn && torch && finePointer) {
    var tPos = { x: innerWidth / 2, y: innerHeight / 2 }, tTarget = { x: tPos.x, y: tPos.y };
    window.addEventListener("pointermove", function (e) { tTarget.x = e.clientX; tTarget.y = e.clientY; }, { passive: true });
    gsap.ticker.add(function () {
      if (!document.documentElement.classList.contains("torch-on")) return;
      tPos.x += (tTarget.x - tPos.x) * 0.18;
      tPos.y += (tTarget.y - tPos.y) * 0.18;
      torch.style.setProperty("--tx", tPos.x + "px");
      torch.style.setProperty("--ty", tPos.y + "px");
    });
    var setTorch = function (on) {
      document.documentElement.classList.toggle("torch-on", on);
      torchBtn.setAttribute("aria-pressed", on ? "true" : "false");
      torchBtn.setAttribute("aria-label", on ? "Turn torch off" : "Turn torch on");
    };
    torchBtn.addEventListener("click", function () {
      setTorch(!document.documentElement.classList.contains("torch-on"));
    });
    // the torch only makes sense at night
    document.addEventListener("themechange", function (e) { if (!e.detail.night) setTorch(false); });
  }

  /* ---------- Active nav link ---------- */
  ["about", "story", "interests", "travel", "values"].forEach(function (id) {
    var link = $('#navPill a[href="#' + id + '"]');
    var section = document.getElementById(id);
    if (!link || !section) return;
    ScrollTrigger.create({
      trigger: section, start: "top center", end: "bottom center",
      onToggle: function (self) { link.classList.toggle("is-active", self.isActive); }
    });
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { ScrollTrigger.refresh(); });
  }
})();
