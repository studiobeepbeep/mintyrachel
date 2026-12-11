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
    model: f.model,   // a 3D scan (model.glb): takes the cover's place once open
    background: f.background,   // a photo behind the model (the cover is the model over it)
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
    // a 3D scan starts loading when the pointer reaches its cover, so it's
    // ready (or nearly) by the time the project has opened
    if (p.model) ['pointerenter', 'touchstart', 'focus'].forEach(ev =>
      b.addEventListener(ev, () => loadModel(p), { once: true, passive: true }));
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
  // phones only (grid.css): a close button in the top right corner. It sits
  // outside the opened view, so it stays put while that scrolls.
  const closer = el('button', 'pfn-lb-close', document.body);
  closer.type = 'button'; closer.hidden = true;
  closer.setAttribute('aria-label', 'close'); closer.innerHTML = '<span aria-hidden="true">×</span>';
  closer.addEventListener('click', () => shut());

  let from = null, slides = [], posters = {}, at = 0;

  // ── a 3D scan, for projects with a model.glb ──
  // Once the cover has grown in and the model has loaded, the model fades in
  // over the cover (same spot, same size) and can be dragged around. The
  // viewer (Google's <model-viewer>) is only fetched the first time it's needed.
  const MODEL_VIEWER = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';
  // the camera her cover was rendered with (angle, height and distance), so
  // the model lands exactly on top of the cover when it takes over
  const START_ORBIT = '20deg 78deg 0.726m', START_TARGET = '0m 0.1023m 0m';
  let mv = null, modelSrc = null, grown = false;
  // behind the model: its background photo, if it has one. The cover is the
  // model over this same photo, so the swap from cover to model is seamless.
  const bgBox = el('div', 'pfn-lb-modelbg', frame);
  let bgSrc = null, bgReady = true;
  function loadBackground(src) {
    if (src === bgSrc) return;
    bgSrc = src; bgBox.style.backgroundImage = '';
    if (!src) { bgReady = true; return; }
    bgReady = false;
    const im = new Image();
    im.onload = () => { if (bgSrc !== src) return; bgBox.style.backgroundImage = `url("${src}")`; bgReady = true; showModel(); };
    im.src = src;
  }
  function modelViewer() {
    if (mv) return mv;
    const s = document.createElement('script');
    s.type = 'module'; s.src = MODEL_VIEWER;
    document.head.appendChild(s);
    mv = el('model-viewer', 'pfn-lb-model', frame);
    Object.entries({
      'camera-controls': '', 'disable-pan': '', 'touch-action': 'pan-y',
      'interaction-prompt': 'none',
      // turns slowly on its own whenever it isn't being dragged
      'auto-rotate': '', 'auto-rotate-delay': '0', 'rotation-per-second': '-18deg',   // negative: turns to her right
      // 25.77deg is what the viewer turns into the cover's 30deg in her 3:4 frame
      // (it widens the angle for tall frames)
      'camera-orbit': START_ORBIT, 'camera-target': START_TARGET, 'field-of-view': '25.77deg', 'min-field-of-view': '10deg',
      'min-camera-orbit': 'auto auto 0.3m', 'max-camera-orbit': 'auto auto 1.5m',   // how far you can zoom
      'shadow-intensity': '0', 'tone-mapping': 'none', loading: 'eager',   // no shadow under it
    }).forEach(([k, v]) => mv.setAttribute(k, v));
    mv.addEventListener('load', showModel);
    return mv;
  }
  function showModel() {
    // only once it's loaded, the cover has finished growing in, and the cover's still the one showing
    // (and its background photo, if any, so nothing flashes pink)
    if (!(from && grown && at === 0 && bgReady && mv && mv.loaded && mv.getAttribute('src') === modelSrc)) return;
    if (frame.classList.contains('model-on')) return;
    // it may have been turning while it loaded out of sight: start it facing
    // the way the cover does
    mv.resetTurntableRotation(0);
    mv.cameraOrbit = START_ORBIT; mv.jumpCameraToGoal();
    // the model fades in over the cover; only once it's fully in does its
    // background photo take the cover's place (doing that sooner left a
    // moment with neither the cover's girl nor the model showing)
    frame.classList.add('model-on');
    const ticket = ++modelTicket;
    setTimeout(() => { if (ticket === modelTicket && frame.classList.contains('model-on')) frame.classList.add('model-set'); }, 380);
  }
  let modelTicket = 0;
  function hideModel() { modelTicket++; frame.classList.remove('model-on', 'model-set'); }
  // start fetching a model (and the viewer) ahead of time. Set as an
  // attribute: setting .src before the viewer's script has run would leave a
  // plain property behind that the viewer never sees, so nothing would load.
  function loadModel(p) {
    const v = modelViewer(), src = abs(p.model);
    if (v.getAttribute('src') !== src) v.setAttribute('src', src);
    loadBackground(p.background ? abs(p.background) : null);
  }

  function fillInfo(p) {
    info.innerHTML = '';
    if (p.year) el('p', 'pfn-lb-year', info).textContent = p.year;
    if (p.title) el('h2', 'pfn-lb-title', info).textContent = p.title;
    if (p.medium) el('p', 'pfn-lb-medium', info).textContent = p.medium;
    if (p.about) el('div', 'pfn-lb-about', info).innerHTML = `<p>${p.about}</p>`;
    if (p.model) el('p', 'pfn-lb-hint', info).textContent = 'rotate me!';   // a 3D scan can be dragged around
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
    if (at !== 0) hideModel(); else showModel();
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
    grown = false; modelSrc = p.model ? abs(p.model) : null;
    lb.classList.toggle('has-model', !!modelSrc);   // a 3D scan's cover gets no drop shadow
    if (modelSrc) {
      loadModel(p);
      setTimeout(() => { grown = true; showModel(); }, reduceMotion ? 0 : 400);
    }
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
    closer.hidden = false;
  }

  function shut() {
    const img = from;
    if (!img || lb.classList.contains('closing')) return;
    lb.classList.remove('open');
    lb.classList.add('closing');
    closer.hidden = true;
    lbVid.pause();
    // the cover takes the model's place again, straight away, to shrink back
    hideModel();
    modelSrc = null;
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
  frame.addEventListener('touchstart', e => { if (frame.classList.contains('model-on') && e.target === mv) return; swipe = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
  frame.addEventListener('touchend', e => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe[0], dy = e.changedTouches[0].clientY - swipe[1];
    swipe = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && slides.length > 1) { e.preventDefault(); step(dx < 0 ? 1 : -1); }
  });
})();
