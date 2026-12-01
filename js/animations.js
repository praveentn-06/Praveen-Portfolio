/* =========================================================
   Extra animations (loaded after main.js)
    1 page-transition curtain for in-page links
    2 line-by-line text reveal on scroll
    3 cursor trail
    4 scroll-progress ring that doubles as "back to top"
    5 typewriter facts (About)
    6 timeline line + popping dots (Story)
    7 holographic glare on the interest cards
    8 slot-machine numbers
    9 values cards dealt from a deck
   10 quote words come into focus
   12 contact letters dodge the cursor + confetti on the email
   13 sun sets / moon rises when switching day ↔ night
   (11 polaroid flash lives in moments.js, 14 the loader in index.html + css)
   Everything is skipped when the visitor prefers reduced motion.
   ========================================================= */
(function () {
  "use strict";

  var gsap = window.gsap, ST = window.ScrollTrigger;
  if (!gsap || !ST) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  function make(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function scrollToTarget(target, immediate) {
    var l = window.__lenis;
    if (l) l.scrollTo(target, immediate ? { immediate: true, force: true } : { duration: 1.4 });
    else window.scrollTo(0, target === 0 ? 0 : target.getBoundingClientRect().top + window.scrollY);
  }

  /* ---------- 1. Curtain between sections ---------- */
  var curtain = make("div", "curtain", document.body);
  curtain.setAttribute("aria-hidden", "true");
  var curtainLabel = make("span", "curtain__label", curtain);
  var curtainBusy = false;
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('.nav a[href^="#"], .hero__actions a[href^="#"], .footer a[href^="#"]');
    if (!a || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey) return;
    var id = a.getAttribute("href");
    var target = id === "#home" ? 0 : $(id);
    if (target === null) return;
    e.preventDefault();
    e.stopPropagation(); // main.js would otherwise start a smooth scroll as well
    if (curtainBusy) return;
    curtainBusy = true;
    if (target && target.parentNode && target.parentNode.classList && target.parentNode.classList.contains("pin-spacer")) target = target.parentNode;
    var nav = $("#nav");
    if (nav && nav.classList.contains("is-open")) { var t = $("#navToggle"); if (t) t.click(); }
    curtainLabel.textContent = (a.textContent || "").replace(/[↗↓↑]/g, "").trim() || "Home";
    gsap.timeline({ onComplete: function () { curtainBusy = false; } })
      .set(curtain, { display: "flex", yPercent: 100 })
      .to(curtain, { yPercent: 0, duration: 0.55, ease: "power4.inOut" })
      .fromTo(curtainLabel, { yPercent: 120, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.4, ease: "power3.out" }, "-=0.2")
      .add(function () { scrollToTarget(target, true); ST.update(); })
      .to(curtainLabel, { yPercent: -120, opacity: 0, duration: 0.35, ease: "power3.in" }, "+=0.15")
      .to(curtain, { yPercent: -100, duration: 0.6, ease: "power4.inOut" }, "-=0.1")
      .set(curtain, { display: "none" });
  }, true);

  /* ---------- 2. Lines slide up out of a mask ---------- */
  function splitLines(el) {
    if (!el.dataset.text) el.dataset.text = el.textContent.replace(/\s+/g, " ").trim();
    var words = el.dataset.text.split(" ");
    el.innerHTML = "";
    var spans = words.map(function (w, i) {
      var s = make("span", "rl-word", el); s.textContent = w;
      if (i < words.length - 1) el.appendChild(document.createTextNode(" "));
      return s;
    });
    var lines = [], top = null;
    spans.forEach(function (s) {
      if (s.offsetTop !== top) { lines.push([]); top = s.offsetTop; }
      lines[lines.length - 1].push(s.textContent);
    });
    el.innerHTML = "";
    lines.forEach(function (ws) {
      var mask = make("span", "rl-line", el);
      make("span", "rl-inner", mask).textContent = ws.join(" ");
    });
    el.setAttribute("aria-label", el.dataset.text);
    return $$(".rl-inner", el);
  }
  var revealEls = $$(".milestone p, .interests .hint, .board__hint, .travel__lead");
  function setupReveal(done) {
    revealEls.forEach(function (el) {
      var inner = splitLines(el);
      if (done || el.dataset.revealed) return;
      gsap.set(inner, { yPercent: 105 });
      ST.create({
        trigger: el, start: "top 88%", once: true,
        onEnter: function () { el.dataset.revealed = "1"; gsap.to(inner, { yPercent: 0, duration: 1, ease: "expo.out", stagger: 0.09 }); }
      });
    });
  }
  var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(function () { setupReveal(false); ST.refresh(); });
  var resizeT = 0, lastW = window.innerWidth;
  window.addEventListener("resize", function () {
    if (window.innerWidth === lastW) return; // phones fire resize while scrolling
    lastW = window.innerWidth;
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { revealEls.forEach(function (el) { splitLines(el); }); }, 200);
  });

  /* ---------- 3. Cursor trail ---------- */
  if (fine) {
    var N = 10, dots = [], mouse = { x: -100, y: -100 };
    for (var i = 0; i < N; i++) {
      var d = make("span", "trail", document.body);
      d.setAttribute("aria-hidden", "true");
      var s = 1 - i / N;
      d.style.transform = "translate(-100px,-100px)";
      d.style.opacity = (0.55 * s).toFixed(2);
      d.style.width = d.style.height = (4 + 6 * s).toFixed(1) + "px";
      dots.push({ el: d, x: -100, y: -100 });
    }
    window.addEventListener("pointermove", function (e) { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
    gsap.ticker.add(function () {
      var px = mouse.x, py = mouse.y;
      for (var k = 0; k < N; k++) {
        var p = dots[k];
        p.x += (px - p.x) * 0.38; p.y += (py - p.y) * 0.38;
        p.el.style.transform = "translate(" + p.x.toFixed(1) + "px," + p.y.toFixed(1) + "px) translate(-50%,-50%)";
        px = p.x; py = p.y;
      }
    });
  }

  /* ---------- 4. Scroll progress ring / back to top ---------- */
  var ring = make("button", "progress-ring", document.body);
  ring.type = "button";
  ring.setAttribute("aria-label", "Back to top");
  ring.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="progress-ring__track" cx="24" cy="24" r="21"/>' +
    '<circle class="progress-ring__bar" cx="24" cy="24" r="21" pathLength="100"/></svg><span aria-hidden="true">↑</span>';
  var bar = $(".progress-ring__bar", ring);
  ST.create({
    start: 0, end: "max",
    onUpdate: function (self) {
      bar.style.strokeDashoffset = (100 - self.progress * 100).toFixed(2);
      ring.classList.toggle("is-visible", self.progress > 0.06);
    }
  });
  ring.addEventListener("click", function () { scrollToTarget(0, false); });

  /* ---------- 5. Typewriter facts ---------- */
  $$(".fact dd").forEach(function (dd, i) {
    var text = dd.textContent.trim();
    dd.textContent = "";
    make("span", "tw-ghost", dd).textContent = text;          // keeps the size, so nothing jumps
    var live = make("span", "tw-live", dd);
    var typed = document.createTextNode("");
    live.appendChild(typed);
    var caret = make("span", "tw-caret", live);
    dd.setAttribute("aria-label", text);
    ST.create({
      trigger: dd, start: "top 90%", once: true,
      onEnter: function () {
        var n = 0;
        setTimeout(function type() {
          typed.textContent = text.slice(0, ++n);
          if (n < text.length) setTimeout(type, 38 + Math.random() * 50);
          else setTimeout(function () { caret.classList.add("is-done"); }, 900);
        }, 250 + i * 320);
      }
    });
  });

  /* ---------- 6. Story timeline ---------- */
  var list = $(".milestones");
  if (list) {
    var track = make("span", "timeline", list);
    track.setAttribute("aria-hidden", "true");
    var fill = make("span", "timeline__fill", track);
    gsap.fromTo(fill, { scaleY: 0 }, {
      scaleY: 1, ease: "none",
      scrollTrigger: { trigger: list, start: "top 60%", endTrigger: ".milestone:last-child", end: "top 60%", scrub: 0.4 }
    });
  }

  /* ---------- 7. Card glare ---------- */
  if (fine) $$(".card").forEach(function (card) {
    card.addEventListener("mousemove", function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty("--gx", ((e.clientX - r.left) / r.width * 100).toFixed(1) + "%");
      card.style.setProperty("--gy", ((e.clientY - r.top) / r.height * 100).toFixed(1) + "%");
    });
  });

  /* ---------- 8. Slot-machine numbers ---------- */
  $$(".numbers .number__val > span:first-child").forEach(function (el, n) {
    var final = el.dataset.count || el.textContent.trim();
    el.textContent = "";
    el.classList.add("slot");
    el.setAttribute("aria-label", final);
    var strips = [];
    final.split("").forEach(function (ch, i) {
      var reel = make("span", "slot__reel", el);
      reel.setAttribute("aria-hidden", "true");
      make("span", "slot__ghost", reel).textContent = ch;
      var strip = make("span", "slot__strip", reel);
      var pool = /\d/.test(ch) ? "0123456789" : "7∞3∞9∞";
      var seq = [];
      for (var k = 0; k < 14 + i * 5; k++) seq.push(pool[(k * 7 + i * 3 + n) % pool.length]);
      seq.push(ch);
      seq.forEach(function (c) { make("span", "", strip).textContent = c; });
      strips.push({ strip: strip, len: seq.length });
    });
    gsap.set(strips.map(function (s) { return s.strip; }), { yPercent: 0 });
    ST.create({
      trigger: el, start: "top 88%", once: true,
      onEnter: function () {
        strips.forEach(function (s, i) {
          gsap.to(s.strip, { yPercent: -100 * (s.len - 1) / s.len, duration: 1.6 + i * 0.35, ease: "back.out(0.9)", delay: n * 0.12 });
        });
      }
    });
  });

  /* ---------- 9. Values dealt from a deck ---------- */
  var values = $$(".value");
  if (values.length) {
    ST.create({
      trigger: ".values", start: "top 65%", once: true,
      onEnter: function () {
        var first = values[0].getBoundingClientRect().left;
        values.forEach(function (v, i) {
          var dx = first - v.getBoundingClientRect().left;
          gsap.fromTo(v, { x: dx, y: 30 + i * 4, rotation: (i % 2 ? 1 : -1) * (3 + i * 2) },
            { x: 0, y: 0, rotation: 0, duration: 1.2, ease: "expo.out", delay: 0.15 + i * 0.12, clearProps: "rotation" });
        });
      }
    });
  }

  /* ---------- 10. Quote words come into focus ---------- */
  var words = $$(".quote__text .word");
  if (words.length) {
    gsap.fromTo(words, { opacity: 0.1, filter: "blur(6px)", y: 8 }, {
      opacity: 1, filter: "blur(0px)", y: 0, ease: "none", stagger: 0.12,
      scrollTrigger: { trigger: ".quote__text", start: "top 82%", end: "bottom 50%", scrub: 0.8 }
    });
  }

  /* ---------- 12. Contact: letters dodge the cursor, confetti on the email ---------- */
  var title = $(".contact__title");
  if (title && fine) {
    var letters = [];
    $$(".contact-word", title).forEach(function (w) {
      var host = $("em", w) || w;
      var text = host.textContent;
      host.textContent = "";
      text.split("").forEach(function (ch) {
        var c = make("span", "dodge", host);
        c.textContent = ch === " " ? " " : ch;
        letters.push({ el: c, x: gsap.quickTo(c, "x", { duration: 0.6, ease: "elastic.out(1, 0.45)" }), y: gsap.quickTo(c, "y", { duration: 0.6, ease: "elastic.out(1, 0.45)" }) });
      });
    });
    title.setAttribute("aria-label", "Let's be friends.");
    // the rise-in intro needs the lines clipped; afterwards letters may move outside them
    ST.create({ trigger: title, start: "top 85%", once: true, onEnter: function () { setTimeout(function () { title.classList.add("is-in"); }, 1700); } });
    var contact = $("#contact");
    contact.addEventListener("pointermove", function (e) {
      letters.forEach(function (l) {
        var r = l.el.getBoundingClientRect();
        var dx = r.left + r.width / 2 - e.clientX, dy = r.top + r.height / 2 - e.clientY;
        var d = Math.hypot(dx, dy), R = 140;
        if (d < R) { var f = (1 - d / R) * 38; l.x(dx / (d || 1) * f); l.y(dy / (d || 1) * f); }
        else { l.x(0); l.y(0); }
      });
    });
    contact.addEventListener("pointerleave", function () { letters.forEach(function (l) { l.x(0); l.y(0); }); });
  }
  var mail = $(".contact__mail");
  if (mail) {
    var lastBurst = 0;
    var COLORS = ["#ff6a1a", "#ffb347", "#5b8cff", "#2ecc71", "#ff4d8d", "#f3d250"];
    var burst = function () {
      if (Date.now() - lastBurst < 1200) return;
      lastBurst = Date.now();
      var r = mail.getBoundingClientRect();
      for (var k = 0; k < 28; k++) {
        var p = make("span", "confetti", document.body);
        p.style.background = COLORS[k % COLORS.length];
        p.style.left = (r.left + r.width / 2) + "px";
        p.style.top = (r.top + r.height / 2) + "px";
        var ang = Math.random() * Math.PI * 2, v = 120 + Math.random() * 180;
        gsap.timeline({ onComplete: (function (el) { return function () { el.parentNode && el.parentNode.removeChild(el); }; })(p) })
          .to(p, { x: Math.cos(ang) * v, y: Math.sin(ang) * v * 0.7 - 60, rotation: Math.random() * 540, duration: 0.7, ease: "power3.out" })
          .to(p, { y: "+=" + (140 + Math.random() * 120), opacity: 0, duration: 0.9, ease: "power1.in" });
      }
    };
    mail.addEventListener("mouseenter", burst);
    mail.addEventListener("focus", burst);
  }

  /* ---------- 13. Sun sets / moon rises ---------- */
  var sky = make("div", "skyswap", document.body);
  sky.setAttribute("aria-hidden", "true");
  sky.innerHTML = '<span class="skyswap__sun"></span><span class="skyswap__moon"></span>' + new Array(15).join('<i class="skyswap__star"></i>');
  $$(".skyswap__star", sky).forEach(function (st, k) {
    st.style.left = (8 + (k * 37) % 84) + "%";
    st.style.top = (6 + (k * 23) % 40) + "%";
  });
  var sun = $(".skyswap__sun", sky), moon = $(".skyswap__moon", sky), stars = $$(".skyswap__star", sky);
  var ready = false;
  setTimeout(function () { ready = true; }, 1500); // ignore the theme set while the page loads
  document.addEventListener("themechange", function (e) {
    if (!ready) return;
    var night = e.detail && e.detail.night;
    var wait = document.startViewTransition ? 0.75 : 0; // after the circular reveal
    // the old light sets to the right, the new one rises from the left (along an arc)
    var up = function () { return { left: "50%", top: "18%", opacity: 1 }; };
    var downL = function () { return { left: "8%", top: "82%", opacity: 0 }; };
    var downR = function () { return { left: "92%", top: "82%", opacity: 0 }; };
    var tl = gsap.timeline({ delay: wait, onComplete: function () { sky.style.display = "none"; } });
    tl.set(sky, { display: "block", opacity: 1 });
    var setting = night ? sun : moon, rising = night ? moon : sun;
    gsap.set([sun, moon], { opacity: 0 });
    tl.fromTo(setting, up(), Object.assign({ duration: 1.1, ease: "power2.in" }, downR()), 0)
      .fromTo(rising, downL(), Object.assign({ duration: 1.2, ease: "power2.out" }, up()), 0.25);
    if (night) tl.fromTo(stars, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.5, stagger: 0.04, ease: "back.out(3)" }, 0.5);
    else tl.to(stars, { opacity: 0, duration: 0.4 }, 0);
    tl.to(sky, { opacity: 0, duration: 0.6 }, "+=0.5");
  });
})();
