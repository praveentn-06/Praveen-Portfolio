/* =========================================================
   Moments — polaroids scattered on a table
   Every .shot in #moments becomes a polaroid. Drag them around,
   click (or Enter) to open one big, Shuffle to scatter them again.
   Add a photo with <img> inside .shot__img; the caption is the figcaption.
   ========================================================= */
(function () {
  "use strict";

  var section = document.getElementById("moments");
  var board = section && section.querySelector(".board");
  if (!board) return;
  var shots = Array.prototype.slice.call(board.querySelectorAll(".shot"));
  if (!shots.length) return;

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var gsap = window.gsap;
  var zTop = shots.length + 1;

  shots.forEach(function (shot, i) {
    var cap = (shot.querySelector("figcaption") || {}).textContent || "photo";
    shot.setAttribute("tabindex", "0");
    shot.setAttribute("role", "button");
    shot.setAttribute("aria-label", "Open photo: " + cap.trim());
    shot.style.zIndex = i + 1;
  });

  /* ---------- Layout: a loose grid, each print nudged and tilted ---------- */
  function rand(seed) { var x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }
  var seedBase = 1;

  function layout(animateIt) {
    var W = board.clientWidth;
    var cols = W < 520 ? 2 : W < 900 ? 3 : 4;
    var cardW = Math.min(250, (W / cols) * 0.82);
    var cardH = cardW * 1.22;
    var rows = Math.ceil(shots.length / cols);
    var cellW = W / cols, cellH = cardH * 1.04; // rows just touch, so every caption stays readable
    board.style.height = Math.round(rows * cellH + cardH * 0.1) + "px";
    shots.forEach(function (shot, i) {
      var c = i % cols, r = Math.floor(i / cols);
      var s = seedBase * 100 + i;
      var jx = (rand(s) - 0.5) * cellW * 0.28;
      var jy = (rand(s + 0.5) - 0.5) * cellH * 0.1;
      var x = c * cellW + (cellW - cardW) / 2 + jx;
      var y = r * cellH + jy + 10;
      x = Math.max(0, Math.min(W - cardW, x));
      var rot = (rand(s + 0.25) - 0.5) * 16;
      shot.style.width = cardW + "px";
      shot.dataset.x = x; shot.dataset.y = y; shot.dataset.r = rot;
      if (animateIt && gsap && !reduceMotion) {
        gsap.to(shot, { x: x, y: y, rotation: rot, duration: 0.9, ease: "power3.inOut", delay: i * 0.03 });
      } else if (gsap) {
        gsap.set(shot, { x: x, y: y, rotation: rot });
      } else {
        shot.style.transform = "translate(" + x + "px," + y + "px) rotate(" + rot + "deg)";
      }
    });
  }
  layout(false);
  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { layout(false); if (window.ScrollTrigger) ScrollTrigger.refresh(); }, 150);
  });

  /* ---------- Entrance: prints drop onto the table ---------- */
  if (gsap && window.ScrollTrigger && !reduceMotion) {
    shots.forEach(function (shot, i) {
      gsap.from(shot, {
        y: "-=160", rotation: "+=" + ((i % 2 ? 1 : -1) * 18), opacity: 0, scale: 1.15,
        duration: 1, ease: "back.out(1.4)", delay: i * 0.06,
        scrollTrigger: { trigger: board, start: "top 80%", once: true }
      });
    });
  }

  /* ---------- Drag (and click to open) ---------- */
  var drag = null;
  board.addEventListener("pointerdown", function (e) {
    var shot = e.target.closest(".shot");
    if (!shot || e.button > 0) return;
    shot.style.zIndex = ++zTop;
    drag = { shot: shot, id: e.pointerId, sx: e.clientX, sy: e.clientY, x: +shot.dataset.x, y: +shot.dataset.y, moved: 0 };
    shot.classList.add("is-dragging");
    if (gsap) gsap.to(shot, { rotation: +shot.dataset.r * 0.4, scale: 1.06, duration: 0.25 });
  });
  window.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
    if (drag.moved < 6) return; // still a click
    if (e.cancelable) e.preventDefault();
    var W = board.clientWidth, H = board.clientHeight, w = drag.shot.offsetWidth, h = drag.shot.offsetHeight;
    var x = Math.max(-w * 0.3, Math.min(W - w * 0.7, drag.x + dx));
    var y = Math.max(-h * 0.2, Math.min(H - h * 0.6, drag.y + dy));
    drag.shot.dataset.x = x; drag.shot.dataset.y = y;
    if (gsap) gsap.set(drag.shot, { x: x, y: y });
  }, { passive: false });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var d = drag; drag = null;
    d.shot.classList.remove("is-dragging");
    if (gsap) gsap.to(d.shot, { rotation: +d.shot.dataset.r, scale: 1, duration: 0.5, ease: "back.out(2)" });
    if (d.moved < 6 && e && e.type === "pointerup") openShot(shots.indexOf(d.shot));
  }
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  // a vertical swipe on a phone still scrolls the page; only drags that start on a print move it
  board.addEventListener("dragstart", function (e) { e.preventDefault(); });
  board.addEventListener("keydown", function (e) {
    var shot = e.target.closest(".shot");
    if (shot && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openShot(shots.indexOf(shot)); }
  });

  /* ---------- Shuffle ---------- */
  var shuffleBtn = section.querySelector(".board__shuffle");
  if (shuffleBtn) shuffleBtn.addEventListener("click", function () { seedBase++; layout(true); });

  /* ---------- Lightbox (with previous / next) ---------- */
  var box = document.createElement("div");
  box.className = "lightbox lightbox--polaroid";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Photo");
  box.innerHTML =
    '<button class="lightbox__close icon-btn" aria-label="Close photo">✕</button>' +
    '<button class="lightbox__nav lightbox__nav--prev icon-btn" aria-label="Previous photo">←</button>' +
    '<figure class="lightbox__figure"></figure>' +
    '<button class="lightbox__nav lightbox__nav--next icon-btn" aria-label="Next photo">→</button>' +
    '<span class="lightbox__count mono" aria-live="polite"></span>' +
    '<span class="lightbox__flash" aria-hidden="true"></span>';
  document.body.appendChild(box);
  var fig = box.querySelector(".lightbox__figure");
  var closeBtn = box.querySelector(".lightbox__close");
  var count = box.querySelector(".lightbox__count");
  var current = -1, returnFocus = null;

  function show(i) {
    current = (i + shots.length) % shots.length;
    var shot = shots[current];
    fig.innerHTML = "";
    fig.appendChild(shot.querySelector(".shot__img").cloneNode(true));
    var cap = shot.querySelector("figcaption");
    if (cap) fig.appendChild(cap.cloneNode(true));
    count.textContent = (current + 1) + " / " + shots.length;
    develop();
  }
  // camera flash, then the print develops from a pale blur into full colour
  var flash = box.querySelector(".lightbox__flash");
  function develop() {
    if (!gsap || reduceMotion) return;
    var img = fig.querySelector(".shot__img");
    gsap.fromTo(flash, { opacity: 0.9 }, { opacity: 0, duration: 0.6, ease: "power2.out" });
    if (img) gsap.fromTo(img, { filter: "brightness(2.4) saturate(0) blur(6px)" },
      { filter: "brightness(1) saturate(1) blur(0px)", duration: 1.8, ease: "power2.out", clearProps: "filter" });
  }
  function openShot(i) {
    if (i < 0) return;
    show(i);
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
    var back = shots[current] || returnFocus;
    if (back && back.focus) back.focus({ preventScroll: true });
  }
  box.addEventListener("click", function (e) {
    if (e.target.closest(".lightbox__nav--prev")) show(current - 1);
    else if (e.target.closest(".lightbox__nav--next")) show(current + 1);
    else if (e.target === box || e.target.closest(".lightbox__close")) close();
  });
  document.addEventListener("keydown", function (e) {
    if (!isOpen()) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") show(current + 1);
    else if (e.key === "ArrowLeft") show(current - 1);
    else if (e.key === "Tab") { // keep focus inside the dialog
      var f = [closeBtn, box.querySelector(".lightbox__nav--prev"), box.querySelector(".lightbox__nav--next")];
      var k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }
  });
  // swipe left / right inside the lightbox on phones
  var sx = null;
  box.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", function (e) {
    if (sx === null) return;
    var dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 50) show(current + (dx < 0 ? 1 : -1));
  });
})();
