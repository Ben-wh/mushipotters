/* Gallery: a masonry wall built from data/gallery.json.
   - Collapsed, the wall is clipped so the whole section fits one screen; "Load more" opens it a screen at a time.
   - Clicking a photo opens a slideshow over the whole gallery (arrows, keys, swipe, wheel, thumbnail strip). */
(() => {
  const section = document.querySelector('.gallery');
  const wall = document.querySelector('.g-wall');
  const clip = document.querySelector('.g-clip');
  const more = document.querySelector('.g-more');
  if (!wall || !clip) return;
  const moreText = more && more.querySelector('.g-more-text');
  const phone = matchMedia('(max-width: 820px)');

  const PLACEHOLDERS = ['4 / 5','1 / 1','4 / 5','3 / 4','1 / 1','4 / 5','4 / 3','4 / 5','1 / 1','3 / 4','4 / 5','1 / 1'];
  let list = [];

  function placeholders() {
    wall.replaceChildren(...PLACEHOLDERS.map(ar => {
      const f = document.createElement('figure');
      f.className = 'g-item g-empty';
      f.style.setProperty('--ar', ar);
      return f;
    }));
    clip.style.maxHeight = collapsedHeight() + 'px';
  }

  function tile({ src, alt = '', w, h }, i) {
    const f = document.createElement('figure');
    f.className = 'g-item';
    f.tabIndex = 0;
    f.setAttribute('role', 'button');
    f.setAttribute('aria-label', 'Open ' + (alt || 'photo ' + (i + 1)));
    f.dataset.i = i;
    const img = new Image();
    img.src = src;
    img.alt = alt;
    if (w && h) { img.width = w; img.height = h; } // reserves the tile's shape before it loads
    img.loading = 'lazy';
    img.decoding = 'async';
    f.append(img);
    return f;
  }

  /* ---------- collapse / load more ---------- */
  // Collapsed: the head + clipped wall + button together stay within one viewport.
  function collapsedHeight() {
    const vh = innerHeight;
    const head = section.querySelector('.g-head').offsetHeight;
    const cs = getComputedStyle(section);
    const chrome = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + head + 40 /* head gap */ + 80 /* button */;
    return Math.max(phone.matches ? 340 : 360, vh - chrome);
  }
  let shown = 0;       // current max-height in px
  let expanded = false; // true once the user has loaded more

  function fullHeight() { return wall.scrollHeight; }

  function sync() {
    const full = fullHeight();
    const done = shown >= full - 2;
    clip.style.maxHeight = (done ? full : shown) + 'px';
    clip.classList.toggle('clipped', !done);
    if (!more) return;
    more.hidden = full <= collapsedHeight() + 2;
    more.classList.toggle('less', done);
    moreText.textContent = done ? 'Show less' : 'Load more';
    more.setAttribute('aria-expanded', String(expanded));
  }

  function collapse() {
    expanded = false;
    shown = collapsedHeight();
    sync();
  }

  more && more.addEventListener('click', () => {
    if (more.classList.contains('less')) {
      collapse();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    expanded = true;
    shown = Math.min(fullHeight(), shown + Math.round(innerHeight * 0.9));
    sync();
  });

  // images load lazily and change the wall's height, so keep the clip honest
  new ResizeObserver(() => {
    if (!expanded) shown = collapsedHeight();
    sync();
  }).observe(wall);
  addEventListener('resize', () => { if (!expanded) { shown = collapsedHeight(); sync(); } });

  /* ---------- slideshow ---------- */
  let lb, lbImg, lbCount, lbStrip, lbClose, cur = 0, opener = null;
  const pad = n => String(n).padStart(2, '0');
  const arrow = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

  function buildLightbox() {
    lb = document.createElement('div');
    lb.className = 'lb';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', 'Gallery slideshow');
    lb.innerHTML = `
      <div class="lb-top"><span class="lb-count"></span><button class="lb-close" type="button">Close</button></div>
      <button class="lb-prev" type="button" aria-label="Previous photo">${arrow('M15 5l-7 7 7 7')}</button>
      <figure class="lb-stage"><img class="lb-img" alt=""></figure>
      <button class="lb-next" type="button" aria-label="Next photo">${arrow('M9 5l7 7-7 7')}</button>
      <div class="lb-strip" role="tablist" aria-label="All photos"></div>`;
    document.body.append(lb);
    lbImg = lb.querySelector('.lb-img');
    lbCount = lb.querySelector('.lb-count');
    lbStrip = lb.querySelector('.lb-strip');
    lbClose = lb.querySelector('.lb-close');

    lbStrip.append(...list.map((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', p.alt || 'Photo ' + (i + 1));
      const t = new Image();
      t.src = p.src;
      t.alt = '';
      t.loading = 'lazy';
      b.append(t);
      b.addEventListener('click', () => go(i));
      return b;
    }));

    lbClose.addEventListener('click', close);
    lb.querySelector('.lb-prev').addEventListener('click', () => go(cur - 1));
    lb.querySelector('.lb-next').addEventListener('click', () => go(cur + 1));
    // click the empty backdrop to close
    lb.addEventListener('click', e => {
      if (e.target === lb || e.target.classList.contains('lb-stage')) close();
    });
    lbImg.addEventListener('load', () => lbImg.classList.remove('loading'));

    // swipe left/right on the photo
    let x0 = null, y0 = 0;
    lb.addEventListener('touchstart', e => {
      if (e.target.closest('.lb-strip')) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    lb.addEventListener('touchend', e => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
    });

    // scroll through photos with the wheel / trackpad (one step per gesture)
    let last = 0, stepped = 0, acc = 0;
    lb.addEventListener('wheel', e => {
      if (e.target.closest('.lb-strip')) return; // let the strip scroll itself
      e.preventDefault();
      const now = performance.now();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const gap = now - last;
      last = now;
      if (now - stepped < 1100 && gap < 160) return; // tail of the same trackpad flick
      acc = gap > 200 ? d : acc + d;
      if (Math.abs(acc) >= 50) {
        go(cur + (acc > 0 ? 1 : -1));
        stepped = now;
        acc = 0;
      }
    }, { passive: false });
  }

  function go(i) {
    const n = list.length;
    cur = ((i % n) + n) % n;
    const p = list[cur];
    if (lbImg.getAttribute('src') !== p.src) {
      lbImg.classList.add('loading');
      lbImg.src = p.src;
      if (lbImg.complete) lbImg.classList.remove('loading');
    }
    lbImg.alt = p.alt || '';
    lbCount.textContent = `${pad(cur + 1)} / ${pad(n)}`;
    [...lbStrip.children].forEach((b, j) => b.setAttribute('aria-current', String(j === cur)));
    const t = lbStrip.children[cur];
    t && t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: lb.classList.contains('open') ? 'smooth' : 'auto' });
    // warm the neighbours so stepping feels instant
    [cur - 1, cur + 1].forEach(j => { new Image().src = list[((j % n) + n) % n].src; });
  }

  function open(i, from) {
    if (!lb) buildLightbox();
    opener = from || null;
    lb.classList.add('open');
    document.documentElement.classList.add('lb-open');
    go(i);
    lbClose.focus({ preventScroll: true });
  }

  function close() {
    lb.classList.remove('open');
    document.documentElement.classList.remove('lb-open');
    opener && opener.focus({ preventScroll: true });
  }

  addEventListener('keydown', e => {
    if (!lb || !lb.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(cur + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(cur - 1); }
    else if (e.key === 'Tab') { // keep focus inside the dialog
      const f = [...lb.querySelectorAll('button')].filter(b => b.offsetParent);
      const first = f[0], lastB = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastB.focus(); }
      else if (!e.shiftKey && document.activeElement === lastB) { e.preventDefault(); first.focus(); }
    }
  });

  wall.addEventListener('click', e => {
    const f = e.target.closest('.g-item[data-i]');
    if (f) open(+f.dataset.i, f);
  });
  wall.addEventListener('keydown', e => {
    const f = e.target.closest('.g-item[data-i]');
    if (f && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(+f.dataset.i, f); }
  });

  /* ---------- load ---------- */
  fetch('data/gallery.json', { cache: 'no-cache' })
    .then(r => r.json())
    .then(({ photos = [] }) => {
      list = photos.filter(p => p && p.src);
      if (list.length) wall.replaceChildren(...list.map(tile));
      else placeholders();
      collapse();
    })
    .catch(() => { placeholders(); collapse(); });
})();
