// The regular portfolio: a grid of project covers. Clicking one opens the
// project: its cover, video and extra photos to step through, with its year,
// title and description beside them (below them on phones).
//
// Every project folder in images/portfolio/ shows up here (photos.js, made by
// tools/portfolio_photos.py), as long as it has a cover photo. Folders in
// images/portfolio/wip/ don't.
(function () {
  const root = document.getElementById('pf-normal');
  const FOLDERS = window.PORTFOLIO_PROJECTS || {};
  if (!root) return;

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // paths are from the site root, whatever the current URL is
  const abs = p => new URL(p, location.origin + '/').href;
  const isVideo = p => /\.(mp4|webm|mov)$/i.test(p);
  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  // every project folder, in the order photos.js lists them
  const projects = Object.entries(FOLDERS).map(([id, f]) => ({
    id, title: f.title || '', year: f.year, medium: f.medium,
    about: f.about, links: f.links, cover: f.cover, posters: f.posters || {}, size: f.coverSize,
    // the cover first, then the video, then the photos/ folder in order
    slides: [f.cover, f.video, ...(f.photos || [])].filter(Boolean),
  })).filter(p => p.cover);

  // ── the grid ──────────────────────────────────────────────────
  // Covers go in order, left to right, row by row, keeping their own heights
  // (so the columns are staggered).
  const grid = el('div', 'pfn-grid', root);
  const tiles = projects.map(p => {
    const b = el('button', 'pfn-photo');
    b.type = 'button';
    b.setAttribute('aria-label', p.title || 'project' + (p.year ? ', ' + p.year : ''));
    const img = el('img', '', b);
    img.src = abs(p.cover); img.alt = p.title; img.loading = 'lazy'; img.draggable = false;
    if (p.size) { img.width = p.size[0]; img.height = p.size[1]; }   // holds its space before it loads
    b.addEventListener('click', () => open(img, p));
    return { b, ratio: p.size ? p.size[1] / p.size[0] : 1.3 };
  });
  let cols = 0;
  function layout() {
    const w = grid.clientWidth || root.clientWidth;
    const n = matchMedia('(max-width: 760px)').matches ? 2 : Math.max(1, Math.min(3, Math.floor((w + 16) / (260 + 16))));
    if (n === cols) return;
    cols = n;
    grid.innerHTML = '';
    const columns = Array.from({ length: n }, () => ({ el: el('div', 'pfn-col', grid), h: 0 }));
    // strictly left to right, so the grid reads in projects.md's order (filling
    // the shortest column instead could put a later project before an earlier one)
    tiles.forEach((t, i) => {
      const c = columns[i % n];
      c.el.appendChild(t.b);
      c.h += t.ratio;
    });
  }
  layout();
  addEventListener('resize', layout);
  // the tab is hidden at first, so lay out again once it's showing
  document.addEventListener('tabchange', e => { if (e.detail === 'portfolio') { cols = 0; layout(); } });

  // ── a project, opened ─────────────────────────────────────────
  // The cover grows out of its spot in the grid and shrinks back into it.
  // Below it, small thumbnails of the project's other photos and videos:
  // click one to show it. Past 5 the thumbnails scroll, with arrows.
  // Escape or a click outside the photo and text closes it.
  const STRIP_MAX = 5;
  const lb = el('div', 'pfn-lb', document.body);
  lb.hidden = true;
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  const stage = el('div', 'pfn-lb-stage', lb);
  const frame = el('div', 'pfn-lb-frame', stage);
  const lbImg = el('img', '', frame);
  const lbVid = el('video', '', frame);
  Object.assign(lbVid, { muted: true, loop: true, playsInline: true, controls: true, preload: 'none' });
  lbVid.setAttribute('playsinline', '');
  lbVid.hidden = true;
  lbVid.addEventListener('loadedmetadata', () => { lbVid.style.width = lbVid.style.height = ''; });
  const strip = el('div', 'pfn-lb-strip', stage);
  const back = el('button', 'pfn-lb-scroll', strip);
  const thumbs = el('div', 'pfn-lb-thumbs', strip);
  const fwd = el('button', 'pfn-lb-scroll', strip);
  back.type = fwd.type = 'button';
  back.setAttribute('aria-label', 'scroll back'); back.innerHTML = '<span aria-hidden="true">‹</span>';
  fwd.setAttribute('aria-label', 'scroll forward'); fwd.innerHTML = '<span aria-hidden="true">›</span>';
  const info = el('div', 'pfn-lb-info', lb);

  let from = null, slides = [], posters = {}, at = 0;

  function fillInfo(p) {
    info.innerHTML = '';
    if (p.year) el('p', 'pfn-lb-year', info).textContent = p.year;
    if (p.title) el('h2', 'pfn-lb-title', info).textContent = p.title;
    if (p.medium) el('p', 'pfn-lb-medium', info).textContent = p.medium;
    if (p.about) el('div', 'pfn-lb-about', info).innerHTML = `<p>${p.about}</p>`;
    if (p.links && p.links.length) {
      const links = el('div', 'pfn-lb-links', info);
      p.links.forEach(([label, href]) => {
        const a = el('a', '', links);
        a.href = href; a.textContent = label + ' →';
        if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
      });
    }
    lb.classList.toggle('no-info', !info.children.length);
  }

  function fillStrip(title) {
    thumbs.innerHTML = '';
    lb.classList.toggle('many', slides.length > 1);
    lb.classList.toggle('scrolls', slides.length > STRIP_MAX);
    if (slides.length < 2) return;
    slides.forEach((src, i) => {
      const t = el('button', 'pfn-lb-thumb', thumbs);
      t.type = 'button';
      t.setAttribute('aria-label', `${title}: ${isVideo(src) ? 'video' : 'photo'} ${i + 1} of ${slides.length}`);
      // videos show their poster (first frame) with a play mark
      const im = el('img', '', t);
      im.src = abs(isVideo(src) ? posters[src] || '' : src); im.alt = ''; im.draggable = false;
      if (isVideo(src)) t.classList.add('video');
      t.addEventListener('click', e => { e.stopPropagation(); show(i); });
    });
    thumbs.scrollLeft = 0;
  }

  let showing = 0;   // so a slow photo can't land after a newer click
  async function show(i) {
    at = (i + slides.length) % slides.length;
    const ticket = ++showing;
    const src = abs(slides[at]), vid = isVideo(src);
    [...thumbs.children].forEach((t, j) => t.classList.toggle('on', j === at));
    // load the photo (or the video's poster, its first frame) fully before
    // swapping it in, so it never flashes blank
    const still = vid ? posters[slides[at]] && abs(posters[slides[at]]) : lbImg.src !== src && src;
    if (still) {
      const next = new Image();
      next.src = still;
      await next.decode().catch(() => {});
      if (ticket !== showing) return;
    }
    const was = { width: lbImg.offsetWidth, height: lbImg.offsetHeight };   // its laid-out size, ignoring any animation
    lbImg.hidden = vid; lbVid.hidden = !vid;
    if (vid) {
      if (lbVid.src !== src) { lbVid.poster = posters[slides[at]] ? abs(posters[slides[at]]) : ''; lbVid.src = src; }
      if (lbVid.readyState < 1 && was.width) {
        // hold the photo's size until the video knows its own, so nothing jumps
        Object.assign(lbVid.style, { width: was.width + 'px', height: was.height + 'px' });
      }
      lbVid.play().catch(() => {});
    } else {
      lbVid.pause();
      lbImg.src = src;
    }
    const cur = thumbs.children[at];
    if (cur && lb.classList.contains('scrolls')) {
      // keep the current thumbnail in view
      const l = cur.offsetLeft - thumbs.offsetLeft, r = l + cur.offsetWidth;
      if (l < thumbs.scrollLeft) thumbs.scrollTo({ left: l, behavior: 'smooth' });
      else if (r > thumbs.scrollLeft + thumbs.clientWidth) thumbs.scrollTo({ left: r - thumbs.clientWidth, behavior: 'smooth' });
    }
  }
  function step(d) { if (from && slides.length > 1 && !lb.classList.contains('closing')) show(at + d); }
  back.addEventListener('click', e => { e.stopPropagation(); thumbs.scrollBy({ left: -thumbs.clientWidth, behavior: 'smooth' }); });
  fwd.addEventListener('click', e => { e.stopPropagation(); thumbs.scrollBy({ left: thumbs.clientWidth, behavior: 'smooth' }); });

  const flipFrom = (a, b) => {
    const r = a.getBoundingClientRect(), s = b.getBoundingClientRect();
    return `translate(${r.left - s.left}px, ${r.top - s.top}px) scale(${r.width / s.width}, ${r.height / s.height})`;
  };

  async function open(img, p) {
    if (from) return;
    from = img;
    slides = p.slides; posters = p.posters;
    lbImg.alt = p.title;
    lbImg.src = abs(slides[0]);
    fillStrip(p.title);
    show(0);
    fillInfo(p);
    // start downloading the video now, so it's ready by the time it's clicked
    const video = slides.find(isVideo);
    if (video) {
      lbVid.preload = 'auto'; lbVid.poster = posters[video] ? abs(posters[video]) : ''; lbVid.src = abs(video);
      if (posters[video]) new Image().src = abs(posters[video]);   // and its poster
    }
    await lbImg.decode().catch(() => {});
    lb.hidden = false;
    lb.scrollTop = info.scrollTop = 0;
    lbImg.style.transition = 'none';
    // closing on the cover leaves it shrunk to its old grid spot: clear that
    // first, or the measurement below is off and the cover jumps on open
    lbImg.style.transform = '';
    lbImg.style.transform = flipFrom(img, lbImg);
    img.style.visibility = 'hidden';
    // hiding the page's scrollbar mustn't shift the page underneath
    const bar = innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (bar) document.body.style.paddingRight = bar + 'px';
    void lbImg.offsetWidth;
    lbImg.style.transition = '';
    lbImg.style.transform = '';
    lb.classList.add('open');
  }

  function shut() {
    const img = from;
    if (!img || lb.classList.contains('closing')) return;
    lb.classList.remove('open');
    lb.classList.add('closing');
    lbVid.pause();
    // only the cover has the grid spot's shape: anything else just fades
    if (at === 0) lbImg.style.transform = flipFrom(img, lbImg);
    else {
      frame.style.opacity = '0';
      // nothing flies back into the grid spot, so show the cover there now
      // (it's there as the pink fades), not after: that left a blank flash
      img.style.visibility = '';
    }
    const done = () => {
      lb.hidden = true; lb.classList.remove('closing');
      frame.style.opacity = '';
      lbVid.removeAttribute('src'); lbVid.preload = 'none'; lbVid.load();   // stop downloading it
      lbVid.style.width = lbVid.style.height = '';
      img.style.visibility = '';
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
      from = null;
    };
    reduceMotion ? done() : setTimeout(done, 380);
  }

  // a click anywhere but the photo, the text and the thumbnails closes it
  lb.addEventListener('click', shut);
  [info, frame, strip].forEach(e => e.addEventListener('click', ev => ev.stopPropagation()));
  document.addEventListener('keydown', e => {
    if (!from) return;
    if (e.key === 'Escape') shut();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  });
  // swipe sideways on the photo to step through on touch screens
  let swipe = null;
  frame.addEventListener('touchstart', e => { swipe = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
  frame.addEventListener('touchend', e => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe[0], dy = e.changedTouches[0].clientY - swipe[1];
    swipe = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && slides.length > 1) { e.preventDefault(); step(dx < 0 ? 1 : -1); }
  });
})();
