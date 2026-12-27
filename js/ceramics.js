// Ceramics: a vertical carousel of photos. The current piece sits large in the middle; the one
// before and after peek in smaller above and below. Every few seconds the column glides up to the
// next piece and the "now showing" label follows. The numbers (or a peeking photo) jump to a piece,
// and scrolling (wheel, trackpad or a swipe on the middle photo) steps through them by hand.
(() => {
  const section = document.getElementById('ceramics');
  if (!section) return;
  const track = section.querySelector('.cer-track');
  const slides = [...section.querySelectorAll('.cer-slide')];
  const labels = [...section.querySelectorAll('.cer-now li')];
  const steps = [...section.querySelectorAll('.cer-steps button')];
  const N = slides.length;
  const HOLD = 4200; // ms each piece stays in the middle (the glide itself is 1.25s, in the CSS)
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let current = 0;
  const offset = (i) => { let d = i - current; d -= Math.round(d / N) * N; return d; }; // -N/2..N/2

  function place(instant) {
    const gap = track.clientHeight * 0.47; // distance between neighbouring photos
    slides.forEach((el, i) => {
      const d = offset(i), ad = Math.abs(d);
      const prev = el._d;
      // a photo wrapping from one end of the loop to the other jumps there unseen;
      // with reduced motion the photos swap with a fade instead of gliding
      const jump = instant || (prev !== undefined && Math.abs(d - prev) > 1);
      el.style.transition = jump ? 'none' : still ? 'opacity .6s ease' : '';
      el.style.transform = `translate(-50%, -50%) translateY(${d * gap}px) scale(${ad === 0 ? 1 : ad === 1 ? 0.56 : 0.4})`;
      el.style.opacity = ad === 0 ? 1 : ad === 1 ? 0.55 : 0;
      el.style.zIndex = String(10 - ad);
      el.classList.toggle('near', ad === 1);
      el.setAttribute('aria-hidden', String(ad !== 0));
      el._d = d;
    });
    labels.forEach((l, k) => l.classList.toggle('on', k === current));
    steps.forEach((b, k) => b.setAttribute('aria-current', String(k === current)));
  }

  function show(i) {
    current = ((i % N) + N) % N;
    place(false);
    schedule();
  }

  // autoplay: always running while the section is on screen
  let timer = 0, onScreen = false;
  function schedule() {
    clearTimeout(timer);
    if (onScreen && !document.hidden) timer = setTimeout(() => show(current + 1), HOLD);
  }
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; schedule(); }, { threshold: 0.3 }).observe(track);
  document.addEventListener('visibilitychange', schedule);

  steps.forEach((b, i) => b.addEventListener('click', () => show(i)));
  slides.forEach((el, i) => el.addEventListener('click', () => { if (el.classList.contains('near')) show(i); }));
  new ResizeObserver(() => place(true)).observe(track);
  place(true);

  /* ---------- scrolling through it by hand ---------- */
  // Wheel / trackpad over the photos steps the carousel, but only once the section fills the
  // screen, so scrolling the page into (and on past) the section still works normally.
  const settled = () => { const r = section.getBoundingClientRect(); return r.top <= innerHeight * 0.12 && r.bottom >= innerHeight * 0.88; };
  let acc = 0, lastWheel = 0, lastStep = 0, cooling = false;
  track.addEventListener('wheel', (e) => {
    if (!settled() || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
    e.preventDefault();
    const now = performance.now();
    // a trackpad keeps sending a tail of events after one flick: let that die down before the next step
    if (cooling) {
      const tail = now - lastWheel < 160 && now - lastStep < 1100;
      lastWheel = now;
      if (tail) return;
      cooling = false;
    }
    lastWheel = now;
    acc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (Math.abs(acc) < 50) return;
    show(current + Math.sign(acc));
    acc = 0; lastStep = now; cooling = true;
  }, { passive: false });

  // touch: swipe up/down on the middle photo (the rest of the column still scrolls the page)
  let touchY = null;
  track.addEventListener('touchstart', (e) => { touchY = e.target.closest('.cer-slide') === slides[current] ? e.touches[0].clientY : null; }, { passive: true });
  track.addEventListener('touchmove', (e) => { if (touchY !== null) e.preventDefault(); }, { passive: false });
  track.addEventListener('touchend', (e) => {
    if (touchY === null) return;
    const dy = touchY - e.changedTouches[0].clientY;
    touchY = null;
    if (Math.abs(dy) > 40) show(current + Math.sign(dy));
  });

})();
