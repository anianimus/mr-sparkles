// The flashlight switch (ADR 0040): slid past 60%, tapped or pressed, it starts the walk. It
// works before the app has loaded: the app then starts the walk as soon as it is up.
(function () {
  var B = window.__wl, go = document.getElementById('wl-go');
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  // How far it is slid, where it eases to, the drag that holds it, and whether that drag moved.
  var at = 0, to = 0, held = null, moved = false, last = 0, easing = false;
  // The app opens his beam on the map as far as B.slide says (src/app/app.ts).
  function set(v) {
    at = B.slide = Math.max(0, Math.min(1, v));
    go.style.setProperty('--s', at);
    go.toggleAttribute('data-on', at > 0 || !!held);
  }
  function ease(t) {
    easing = !held && at !== to;
    if (!easing) return;
    var k = calm.matches ? 1 : 1 - Math.exp(-Math.min(100, Math.max(0, t - last)) / 70);
    last = t;
    set(Math.abs(to - at) < 0.004 ? to : at + (to - at) * k);
    requestAnimationFrame(ease);
  }
  B.slideTo = function (v) {
    to = v;
    if (easing) return;
    easing = true;
    last = performance.now();
    requestAnimationFrame(ease);
  };
  go.addEventListener('pointerdown', function (e) {
    moved = false;
    if (!e.isPrimary || go.hasAttribute('aria-busy')) return;
    try {
      go.setPointerCapture(e.pointerId);
    } catch (err) {}
    held = { x: e.clientX, at: at };
    set(at);
  });
  go.addEventListener('pointermove', function (e) {
    if (!held || !e.isPrimary) return;
    var d = e.clientX - held.x;
    if (Math.abs(d) > 8) moved = true;
    if (moved) set(held.at + d / (go.clientWidth - 70));
  });
  function drop(e) {
    if (!held || !e.isPrimary) return;
    held = null;
    // Without a move it is a tap, and its click comes next.
    if (moved && at > 0.6 && e.type === 'pointerup') go.click();
    else B.slideTo(0);
  }
  go.addEventListener('pointerup', drop);
  go.addEventListener('pointercancel', drop);
  go.addEventListener('click', function (e) {
    // A mouse clicks at the end of a drag too, which has decided already.
    if (e.detail && moved) {
      e.stopImmediatePropagation();
      return;
    }
    B.slideTo(1);
    // Turn the phone to look around: on iPhone the compass needs permission, which a page
    // may only ask for in a tap, so it asks on every start until it has it (the iPhone
    // app grants it without asking). The demo reads nothing live from the phone and never
    // asks (ADR 0027).
    var DOE = window.DeviceOrientationEvent;
    if (!B.sim && DOE && typeof DOE.requestPermission === 'function') {
      try {
        DOE.requestPermission().catch(function () {});
      } catch (err) {}
    }
    if (B.app || B.tapped) return;
    B.tapped = Date.now();
    go.setAttribute('aria-busy', 'true');
  });
})();
