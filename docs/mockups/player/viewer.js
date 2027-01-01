/* Folio Stage — image viewer and slideshow. Same stage, same dock, two modes. */
(() => {
  const {
    $,
    $$,
    icon,
    clamp,
    reduced,
    h,
    vt,
    idle,
    burst,
    feedback,
    toast,
    closeMenu,
    menu,
    menuIsOpen,
    menuItem,
    segmented,
    switchRow,
    rail,
    toggleLayer,
    helpOverlay,
    boot,
  } = window.FolioStage;
  const { ALBUM, PHOTOS, fmtBytes, fmtDate } = window.FolioData;
  const stage = $('#stage');
  const count = PHOTOS.length;
  const INTERVALS = [2, 3, 5, 8];
  const S = {
    i: Math.min(6, count - 1),
    zoom: 1,
    pan: { x: 0, y: 0 },
    rot: 0,
    slideshow: false,
    playing: false,
    interval: 3,
    transition: 'drift',
    shuffle: false,
    loop: true,
    preferOriginal: false,
    p: 0,
    order: null,
    hoverIdx: null,
  };

  stage.innerHTML = `
  <div class="ambient"><i></i><i></i></div>
  <div class="canvas" id="canvas"><div class="plate" id="plate"></div></div>
  <div class="vignette"></div>

  <div class="edge prev vw-only"><button class="btn glass" id="edgePrev" aria-label="Previous image" data-tip="Previous" data-kbd="←">${icon('chevron-left')}</button></div>
  <div class="edge next vw-only"><button class="btn glass" id="edgeNext" aria-label="Next image" data-tip="Next" data-kbd="→">${icon('chevron-right')}</button></div>

  <div class="caption chrome" id="caption" aria-live="polite"></div>

  <header class="topbar chrome hides">
    <div class="top-left">
      <button class="btn glass back" id="close" aria-label="Close viewer" data-tip="Close" data-kbd="Esc">${icon('chevron-left')}</button>
      <div class="title-cap glass" id="titleCap"></div>
    </div>
    <div class="top-right">
      <div class="group glass" role="toolbar" aria-label="Image actions">
        <button class="btn like" id="like" aria-pressed="false" data-tip="Like" data-kbd="L">${icon('heart')}</button>
        <button class="btn mark" id="mark" aria-pressed="false" data-tip="Mark" data-kbd="M">${icon('bookmark')}</button>
        <button class="btn" id="openAlbum" aria-label="Open owning album" data-tip="Open album">${icon('folder-open')}</button>
        <span class="sep"></span>
        <button class="btn" id="infoBtn" aria-label="Image info" aria-pressed="false" data-tip="Info" data-kbd="I">${icon('info')}</button>
        <button class="btn desk" id="helpBtn" aria-label="Keyboard shortcuts" data-tip="Shortcuts" data-kbd="?">${icon('keyboard')}</button>
      </div>
      <button class="btn glass demo desk" id="demoBtn" aria-label="Demo states" data-tip="Demo states (mockup only)">${icon('layers')}</button>
    </div>
  </header>

  <div class="center" id="center"></div>

  <div class="minimap glass strong chrome hides" id="minimap" hidden>
    <div class="mm" id="mm"><img alt=""><span class="view"></span></div>
    <div class="mm-cap"><span>Navigator</span><span class="num" id="mmZoom">100%</span></div>
  </div>

  <aside class="sheet glass strong" id="info" hidden aria-label="Image info"></aside>

  <div class="dock-wrap chrome hides">
    <section class="tray glass" id="tray" hidden aria-label="Filmstrip">
      <div class="tray-head"><span><strong id="trayTitle"></strong><span id="trayMeta"></span></span><span class="num" id="trayCount"></span></div>
      <div class="strip" id="strip"></div>
    </section>
    <div class="dock vdock glass" id="dock">
      <div class="d-rail rail-row">
        <div class="rail" id="rail" role="slider" tabindex="0" aria-label="Album position" aria-valuemin="1" aria-valuemax="${count}">
          <div class="track"></div><div class="hover-fill"></div><div class="fill" id="fill"></div>
          <div class="ticks" id="ticks"></div><div class="marks" id="marks"></div><div class="knob" id="knob"></div>
          <div class="preview glass strong" id="preview"><span class="frame" id="pvFrame"></span><div class="cap"><b class="num" id="pvIdx"></b><span id="pvName"></span></div></div>
        </div>
        <span class="time-pill num" id="counter"></span>
        <span class="next-peek ss-only" id="peek" data-tip="Up next"></span>
      </div>

      <div class="d-left cluster">
        <button class="btn vw-only" id="prev" aria-label="Previous image" data-tip="Previous" data-kbd="←">${icon('skip-back')}</button>
        <button class="btn primary" id="play" aria-label="Play slideshow" data-tip="Play slideshow" data-kbd="Space">${icon('play')}</button>
        <button class="btn vw-only" id="next" aria-label="Next image" data-tip="Next" data-kbd="→">${icon('skip-forward')}</button>
      </div>

      <div class="d-mid cluster vw-only">
        <button class="btn desk" id="zoomOut" aria-label="Zoom out" data-tip="Zoom out" data-kbd="−">${icon('zoom-out')}</button>
        <button class="btn text desk zoom-pill num" id="zoomPill" aria-label="Reset zoom" data-tip="Fit to screen" data-kbd="0">100%</button>
        <button class="btn desk" id="zoomIn" aria-label="Zoom in" data-tip="Zoom in" data-kbd="+">${icon('zoom-in')}</button>
        <button class="btn desk" id="rotate" aria-label="Rotate" data-tip="Rotate view" data-kbd="R">${icon('rotate-cw')}</button>
      </div>

      <div class="d-right cluster">
        <button class="btn like ss-only" id="ssLike" aria-pressed="false" data-tip="Like" data-kbd="L">${icon('heart')}</button>
        <button class="btn text ss-only num" id="interval" data-tip="Slide interval">3s</button>
        <button class="btn ss-only" id="shuffle" aria-pressed="false" data-tip="Shuffle">${icon('shuffle')}</button>
        <button class="btn text vw-only" id="hd" aria-pressed="false" data-tip="HD preview · click for full original">HD</button>
        <button class="btn vw-only" id="filmBtn" aria-pressed="false" aria-label="Show filmstrip" data-tip="Filmstrip" data-kbd="G">${icon('gallery-horizontal-end')}</button>
        <button class="btn" id="settings" aria-haspopup="menu" aria-label="Viewer settings" data-tip="Settings">${icon('sliders-horizontal')}</button>
        <a class="btn vw-only" id="download" download aria-label="Download original" data-tip="Download original">${icon('download')}</a>
        <button class="btn desk" id="fs" aria-label="Fullscreen" data-tip="Fullscreen" data-kbd="F">${icon('maximize')}</button>
        <button class="btn ss-only" id="exitSs" aria-label="Exit slideshow" data-tip="Exit slideshow" data-kbd="Esc">${icon('x')}</button>
      </div>
    </div>
  </div>
  <div class="hair" id="hair"></div>`;

  const canvas = $('#canvas');
  const plate = $('#plate');
  const center = $('#center');
  const info = $('#info');
  const tray = $('#tray');
  const rl = $('#rail');
  const { tips } = boot(stage);
  idle(stage);

  const help = helpOverlay(stage, [
    ['← →', 'Previous / next image'],
    ['Home End', 'First / last image'],
    ['Space', 'Play / pause slideshow'],
    ['+ −', 'Zoom in / out'],
    ['0', 'Fit to screen'],
    ['Dbl-click', 'Zoom to point / fit'],
    ['R', 'Rotate view'],
    ['L', 'Like'],
    ['M', 'Mark'],
    ['I', 'Info panel'],
    ['G', 'Filmstrip'],
    ['F', 'Fullscreen'],
    ['?', 'Shortcuts'],
    ['Esc', 'Exit slideshow / close'],
  ]);

  const photo = () => PHOTOS[S.i];
  const usingHd = () => !S.preferOriginal && S.zoom <= 1;
  const W = () => innerWidth;
  const H = () => innerHeight;

  /* ───── Geometry ───── */
  function contain(ph) {
    const ar = ph.width / ph.height;
    const dw = Math.min(W(), H() * ar);
    return { dw, dh: dw / ar };
  }
  function rotFit(ph) {
    const { dw, dh } = contain(ph);
    const odd = Math.abs(S.rot / 90) % 2 === 1;
    if (!odd) return { f: 1, bw: dw, bh: dh };
    const f = Math.min(W() / dh, H() / dw);
    return { f, bw: dh * f, bh: dw * f };
  }
  function clampPan() {
    const { bw, bh } = rotFit(photo());
    const mx = Math.max(0, (bw * S.zoom - W()) / 2);
    const my = Math.max(0, (bh * S.zoom - H()) / 2);
    S.pan.x = clamp(S.pan.x, -mx, mx);
    S.pan.y = clamp(S.pan.y, -my, my);
  }
  function applyView(instant = false) {
    plate.classList.toggle('instant', instant);
    plate.style.transform = `translate(${S.pan.x}px, ${S.pan.y}px) scale(${S.zoom})`;
    canvas.classList.toggle('zoomed', S.zoom > 1.01);
    const pct = Math.round(S.zoom * 100);
    $('#zoomPill').textContent = S.zoom > 1.01 ? `${pct}%` : 'Fit';
    $('#zoomPill').disabled = S.zoom <= 1.01;
    $('#zoomOut').disabled = S.zoom <= 1.01;
    $('#zoomIn').disabled = S.zoom >= 4;
    renderHd();
    renderMinimap();
  }
  function zoomTo(z, cx = W() / 2, cy = H() / 2, instant = false) {
    z = clamp(z, 1, 4);
    const z1 = S.zoom;
    const qx = (cx - W() / 2 - S.pan.x) / z1;
    const qy = (cy - H() / 2 - S.pan.y) / z1;
    S.pan.x = cx - W() / 2 - z * qx;
    S.pan.y = cy - H() / 2 - z * qy;
    S.zoom = z;
    if (z <= 1.001) S.pan = { x: 0, y: 0 };
    clampPan();
    applyView(instant);
  }
  function fit() {
    S.zoom = 1;
    S.pan = { x: 0, y: 0 };
    applyView();
  }
  function applyRotation() {
    const { f } = rotFit(photo());
    const rot = $('.shot:not(.leave) .rot', plate);
    if (rot) rot.style.transform = `rotate(${S.rot}deg) scale(${f})`;
  }

  /* ───── Rendering ───── */
  let ambientFlip = 0;
  function ambient(src) {
    const layers = $$('.ambient i', stage);
    ambientFlip ^= 1;
    layers[ambientFlip].style.backgroundImage = `url("${src}")`;
    layers[ambientFlip].classList.add('on');
    layers[ambientFlip ^ 1].classList.remove('on');
  }

  function renderShot(dir = 1, kind = 'nav') {
    const ph = photo();
    const kx = `${(S.i % 2 ? -1 : 1) * 2.2}%`;
    const ky = `${(S.i % 3 ? 1 : -1) * 1.6}%`;
    const shot =
      h(`<div class="shot ${kind === 'init' ? '' : 'enter'} ${kind === 'scrub' ? 'scrub' : ''}" style="--dir:${dir}">
      <div class="kb" style="--kx:${kx};--ky:${ky};--kb:${S.interval + 1.6}s"><div class="rot">
        <img class="pre" src="${ph.thumb}" alt="" aria-hidden="true"><img class="photo" alt="${ph.filename}" draggable="false">
      </div></div></div>`);
    const img = $('.photo', shot);
    img.addEventListener('load', () => shot.classList.add('ready'), {
      once: true,
    });
    img.src = ph.src;
    $$('.shot:not(.leave)', plate).forEach((o) => {
      o.classList.remove('enter', 'scrub');
      if (kind === 'scrub') o.classList.add('scrub');
      o.classList.add('leave');
      o.style.setProperty('--dir', dir);
      setTimeout(() => o.remove(), 1600);
    });
    plate.append(shot);
    ambient(ph.thumb);
    applyRotation();
  }

  function renderMeta() {
    const ph = photo();
    $('#titleCap').innerHTML = `
      <div class="t1"><strong class="swap" title="${ph.title}">${ph.title}</strong>${ph.liked ? '<span class="chip red">Liked</span>' : ''}${ph.marked ? '<span class="chip gold">Marked</span>' : ''}</div>
      <div class="t2"><span>${ph.subtitle}</span><i class="dot"></i><span class="num">${S.i + 1} / ${count}</span></div>`;
    $('#counter').textContent = `${S.i + 1} / ${count}`;
    rl.setAttribute('aria-valuenow', S.i + 1);
    rl.setAttribute('aria-valuetext', `Image ${S.i + 1} of ${count}`);
    $('#download').href = ph.src;
    $('#download').setAttribute('download', ph.filename);
    ['#like', '#ssLike'].forEach((s) =>
      setToggle($(s), ph.liked, ph.liked ? 'Unlike' : 'Like'),
    );
    setToggle($('#mark'), ph.marked, ph.marked ? 'Remove mark' : 'Mark');
    const cap = $('#caption');
    cap.classList.remove('show');
    cap.innerHTML = `<h1 class="swap">${ph.title}</h1><p><span>${ph.subtitle}</span><i class="dot"></i><span class="num">${S.i + 1} of ${count}</span></p>`;
    requestAnimationFrame(() => cap.classList.add('show'));
    const nxt = PHOTOS[nextIndex()];
    $('#peek').style.backgroundImage = nxt ? `url("${nxt.thumb}")` : 'none';
    renderRail();
    renderStrip();
    if (!info.hidden) renderInfo();
    edgeState();
  }

  function setToggle(btn, on, label) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', label);
    btn.dataset.tip = label;
  }

  function renderRail() {
    const f = S.slideshow ? (S.i + S.p) / count : (S.i + 1) / count;
    $('#fill').style.width = `${f * 100}%`;
    $('#knob').style.left = `${f * 100}%`;
    stage.querySelector('#hair').style.setProperty('--p', f);
  }
  function buildTicks() {
    $('#ticks').innerHTML =
      count <= 80
        ? PHOTOS.slice(1)
            .map((_, k) => `<i style="left:${((k + 1) / count) * 100}%"></i>`)
            .join('')
        : '';
    $('#marks').innerHTML = PHOTOS.map((p, k) => {
      const x = ((k + 0.5) / count) * 100;
      return `${p.liked ? `<i class="like" style="left:${x}%"></i>` : ''}${p.marked ? `<i class="mark" style="left:${x}%"></i>` : ''}`;
    }).join('');
  }
  function renderHd() {
    const hd = usingHd();
    const b = $('#hd');
    b.textContent = hd ? 'HD' : 'RAW';
    b.classList.toggle('on', !hd);
    b.setAttribute('aria-pressed', String(!hd));
    b.setAttribute(
      'aria-label',
      hd ? 'Load original full resolution' : 'Switch to HD preview',
    );
    b.dataset.tip = hd
      ? 'HD preview · click for full original'
      : 'Viewing full original · click for fast HD preview';
  }

  function renderStrip() {
    const strip = $('#strip');
    if (!strip.childElementCount) {
      strip.innerHTML = PHOTOS.map(
        (p, k) =>
          `<button class="thumb ${p.width > p.height ? 'wide' : ''}" data-k="${k}" aria-label="Image ${k + 1}" style="background-image:url('${p.thumb}')"><span class="flag"></span></button>`,
      ).join('');
      strip.addEventListener('click', (e) => {
        const t = e.target.closest('.thumb');
        if (t) go(+t.dataset.k);
      });
    }
    $$('.thumb', strip).forEach((t, k) => {
      t.classList.toggle('current', k === S.i);
      t.setAttribute('aria-current', String(k === S.i));
      const p = PHOTOS[k];
      t.firstElementChild.innerHTML = `${p.liked ? '<i class="like"></i>' : ''}${p.marked ? '<i class="mark"></i>' : ''}`;
    });
    $('#trayTitle').textContent = ALBUM.title;
    $('#trayMeta').textContent =
      `${ALBUM.model} · ${PHOTOS.filter((p) => p.liked).length} liked · ${PHOTOS.filter((p) => p.marked).length} marked`;
    $('#trayCount').textContent = `${S.i + 1} / ${count}`;
    if (!tray.hidden)
      $('.thumb.current', strip)?.scrollIntoView({
        inline: 'center',
        block: 'nearest',
        behavior: reduced() ? 'instant' : 'smooth',
      });
  }

  function renderInfo() {
    const ph = photo();
    const mp = ((ph.width * ph.height) / 1e6).toFixed(1);
    info.innerHTML = `
      <div class="sheet-head"><div><h2>${ph.filename}</h2><p class="sub">Image ${S.i + 1} of ${count}</p></div>
      <button class="btn" data-close aria-label="Close info">${icon('x')}</button></div>
      <dl>
        <dt>Dimensions</dt><dd>${ph.width} × ${ph.height} · ${mp} MP</dd>
        <dt>File size</dt><dd>${fmtBytes(ph.sizeBytes)}</dd>
        <dt>Modified</dt><dd>${fmtDate(ph.mtimeMs)}</dd>
        <dt>Orientation</dt><dd>${ph.width > ph.height ? 'Landscape' : 'Portrait'}${S.rot % 360 ? ` · view rotated ${((S.rot % 360) + 360) % 360}°` : ''}</dd>
      </dl>
      <dl>
        <dt>Album</dt><dd>${ALBUM.title}</dd>
        <dt>Model</dt><dd>${ALBUM.model}</dd>
        <dt>Series</dt><dd>${ALBUM.series}</dd>
        <dt>Curation</dt><dd>${ph.liked || ph.marked ? `${ph.liked ? '<span class="chip red">Liked</span> ' : ''}${ph.marked ? '<span class="chip gold">Marked</span>' : ''}` : '<span style="color:var(--plume-3)">None</span>'}</dd>
      </dl>
      <dl>
        <dt>Source</dt><dd>${usingHd() ? 'HD preview (fast)' : 'Full original'}</dd>
        <dt>Zoom</dt><dd>${S.zoom > 1.01 ? `${Math.round(S.zoom * 100)}%` : 'Fit to screen'}</dd>
      </dl>
      <div class="actions">
        <button class="pill-btn" data-act="album">${icon('folder-open')}Open album</button>
        <a class="pill-btn" href="${ph.src}" download="${ph.filename}">${icon('download')}Download original</a>
      </div>`;
  }

  function renderMinimap() {
    const mm = $('#minimap');
    const show = S.zoom > 1.01 && !S.slideshow;
    if (show === mm.hidden) mm.hidden = !show;
    if (!show) return;
    const ph = photo();
    const { bw, bh } = rotFit(ph);
    const box = $('#mm');
    const boxW = 132;
    box.style.height = `${(boxW * bh) / bw}px`;
    const img = $('img', box);
    if (img.getAttribute('src') !== ph.thumb) img.src = ph.thumb;
    const odd = Math.abs(S.rot / 90) % 2 === 1;
    img.classList.toggle('q', odd);
    img.style.setProperty('--r', `${S.rot}deg`);
    if (odd) {
      img.style.setProperty('--qw', `${(boxW * bh) / bw}px`);
      img.style.setProperty('--qh', `${boxW}px`);
    }
    const z = S.zoom;
    const vx = -S.pan.x / z - W() / (2 * z);
    const vy = -S.pan.y / z - H() / (2 * z);
    const l = clamp((vx + bw / 2) / bw, 0, 1);
    const t = clamp((vy + bh / 2) / bh, 0, 1);
    const w = clamp(W() / z / bw, 0, 1 - l);
    const hh = clamp(H() / z / bh, 0, 1 - t);
    Object.assign($('.view', box).style, {
      left: `${l * 100}%`,
      top: `${t * 100}%`,
      width: `${w * 100}%`,
      height: `${hh * 100}%`,
    });
    $('#mmZoom').textContent = `${Math.round(z * 100)}%`;
  }

  function edgeState() {
    const solo = count < 2;
    ['#edgePrev', '#edgeNext', '#prev', '#next'].forEach(
      (s) => ($(s).disabled = solo),
    );
    if (!S.loop && !S.slideshow) {
      $('#edgePrev').disabled = $('#prev').disabled = S.i === 0;
      $('#edgeNext').disabled = $('#next').disabled = S.i === count - 1;
    }
  }

  /* ───── Navigation ───── */
  function nextIndex() {
    if (S.shuffle && S.order) {
      const pos = S.order.indexOf(S.i);
      return S.order[(pos + 1) % count];
    }
    return S.i + 1 < count ? S.i + 1 : S.loop ? 0 : S.i;
  }
  function go(n, dir, kind = 'nav') {
    if (!count) return;
    n = S.loop ? (n + count) % count : clamp(n, 0, count - 1);
    if (n === S.i) return;
    dir = dir ?? (n > S.i ? 1 : -1);
    S.i = n;
    S.p = 0;
    if (S.zoom > 1 || S.rot) {
      S.rot = 0;
      S.zoom = 1;
      S.pan = { x: 0, y: 0 };
      applyView();
    }
    renderShot(dir, kind);
    renderMeta();
    preload();
  }
  const step = (d) => go(S.i + d, d);

  function preload() {
    [1, 2, -1].forEach((d) => {
      const p = PHOTOS[(S.i + d + count) % count];
      if (p) new Image().src = p.src;
    });
  }

  /* ───── Slideshow ───── */
  let raf = 0;
  let last = 0;
  function loop(ts) {
    if (!S.playing) return;
    const dt = last ? ts - last : 0;
    last = ts;
    S.p += dt / (S.interval * 1000);
    if (S.p >= 1) {
      const n = nextIndex();
      if (n === S.i) {
        setPlaying(false);
        toast(stage, 'End of album', 'check');
        return;
      }
      S.p = 0;
      go(n, 1);
    }
    renderRail();
    raf = requestAnimationFrame(loop);
  }
  function setPlaying(on) {
    S.playing = on;
    stage.classList.toggle('paused', !on);
    const b = $('#play');
    b.innerHTML = icon(on ? 'pause' : 'play');
    const label = on
      ? 'Pause slideshow'
      : S.slideshow
        ? 'Resume slideshow'
        : 'Play slideshow';
    b.setAttribute('aria-label', label);
    b.dataset.tip = label;
    cancelAnimationFrame(raf);
    last = 0;
    if (on) raf = requestAnimationFrame(loop);
    tips.refresh();
  }
  function enterSlideshow() {
    vt(() => {
      S.slideshow = true;
      stage.classList.add('slideshow');
      S.rot = 0;
      fit();
      applyRotation();
      toggleLayer(info, false);
      setFilm(false);
      closeMenu();
      if (S.shuffle) buildOrder();
      renderMeta();
    });
    setPlaying(true);
  }
  function exitSlideshow() {
    setPlaying(false);
    vt(() => {
      S.slideshow = false;
      stage.classList.remove('slideshow');
      renderRail();
      setPlaying(false);
    });
  }
  function togglePlay() {
    if (!S.slideshow) return enterSlideshow();
    setPlaying(!S.playing);
    feedback(
      center,
      S.playing ? 'play' : 'pause',
      S.playing ? `Slideshow · ${S.interval}s` : 'Paused',
    );
  }
  function buildOrder() {
    const rest = PHOTOS.map((_, k) => k).filter((k) => k !== S.i);
    for (let k = rest.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [rest[k], rest[j]] = [rest[j], rest[k]];
    }
    S.order = [S.i, ...rest];
  }
  function setInterval_(v) {
    S.interval = v;
    $('#interval').textContent = `${v}s`;
    $('#interval').setAttribute('aria-label', `Slide interval ${v} seconds`);
    $$('.shot .kb', plate).forEach((k) =>
      k.style.setProperty('--kb', `${v + 1.6}s`),
    );
  }
  function setTransition(t) {
    S.transition = t;
    stage.classList.remove('t-fade', 't-drift', 't-slide');
    stage.classList.add(`t-${t}`);
  }
  function setShuffle(on) {
    S.shuffle = on;
    setToggle($('#shuffle'), on, on ? 'Shuffle on' : 'Shuffle');
    S.order = null;
    if (on) buildOrder();
    const nxt = PHOTOS[nextIndex()];
    $('#peek').style.backgroundImage = `url("${nxt.thumb}")`;
  }

  /* ───── Curation ───── */
  function toggleLike() {
    const ph = photo();
    ph.liked = !ph.liked;
    renderMeta();
    burst(S.slideshow ? $('#ssLike') : $('#like'));
    buildTicks();
    feedback(center, 'heart', ph.liked ? 'Liked' : 'Like removed');
  }
  function toggleMark() {
    const ph = photo();
    ph.marked = !ph.marked;
    renderMeta();
    burst($('#mark'));
    buildTicks();
    feedback(center, 'bookmark', ph.marked ? 'Marked' : 'Mark removed');
  }

  /* ───── Layers ───── */
  function setFilm(on) {
    const open = toggleLayer(tray, on);
    setToggle($('#filmBtn'), open, open ? 'Hide filmstrip' : 'Show filmstrip');
    if (open)
      requestAnimationFrame(() =>
        $('.thumb.current', tray)?.scrollIntoView({
          inline: 'center',
          block: 'nearest',
        }),
      );
  }
  function setInfo(on) {
    if (on ?? info.hidden) renderInfo();
    const open = toggleLayer(info, on);
    setToggle($('#infoBtn'), open, open ? 'Hide info' : 'Info');
  }
  info.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) setInfo(false);
    if (e.target.closest('[data-act="album"]')) openAlbum();
  });
  function openAlbum() {
    toast(stage, `Opening “${ALBUM.title}”`, 'folder-open');
    setTimeout(() => (location.href = 'index.html'), 700);
  }
  function close() {
    stage.style.transition =
      'opacity 320ms var(--ease), transform 420ms var(--ease)';
    stage.style.opacity = '0';
    stage.style.transform = 'scale(0.985)';
    setTimeout(() => (location.href = 'index.html'), 300);
  }
  async function toggleFs() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen?.().catch(() => {});
  }
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    $('#fs').innerHTML = icon(on ? 'minimize' : 'maximize');
    $('#fs').dataset.tip = on ? 'Exit fullscreen' : 'Fullscreen';
    $('#fs').setAttribute('aria-label', $('#fs').dataset.tip);
  });

  function settingsMenu(anchor) {
    menu(
      anchor,
      (m) => {
        m.append(
          h('<div class="menu-label"><span>Slide interval</span></div>'),
        );
        m.append(
          segmented(
            INTERVALS.map((v) => [v, `${v}s`]),
            S.interval,
            setInterval_,
            'Slide interval',
          ),
        );
        m.append(h('<div class="menu-label"><span>Transition</span></div>'));
        m.append(
          segmented(
            [
              ['fade', 'Fade'],
              ['drift', 'Drift'],
              ['slide', 'Slide'],
            ],
            S.transition,
            setTransition,
            'Transition',
          ),
        );
        m.append(switchRow('Shuffle', S.shuffle, setShuffle));
        m.append(
          switchRow('Loop album', S.loop, (v) => ((S.loop = v), edgeState())),
        );
        m.append(h('<div class="menu-sep"></div>'));
        m.append(h('<div class="menu-label"><span>Display</span></div>'));
        m.append(
          switchRow(
            'Ambient light',
            stage.classList.contains('ambient-on'),
            (v) => stage.classList.toggle('ambient-on', v),
          ),
        );
        m.append(
          switchRow(
            'Always load original',
            S.preferOriginal,
            (v) => ((S.preferOriginal = v), applyView()),
          ),
        );
        m.append(h('<div class="menu-sep"></div>'));
        m.append(
          menuItem({
            ico: 'keyboard',
            label: 'Keyboard shortcuts',
            meta: '?',
            onSelect: () => help.toggle(true),
          }),
        );
      },
      { label: 'Viewer settings' },
    );
  }
  function demoMenu(anchor) {
    menu(
      anchor,
      (m) => {
        m.append(h('<div class="menu-label"><span>Mockup states</span></div>'));
        m.append(
          menuItem({
            ico: 'image',
            label: 'Simulate slow load (blur-up)',
            onSelect: slowLoad,
          }),
        );
        m.append(
          menuItem({
            ico: 'zoom-in',
            label: 'Zoom 250% at centre',
            onSelect: () => zoomTo(2.5),
          }),
        );
        m.append(
          menuItem({
            ico: 'play',
            label: 'Start slideshow',
            onSelect: enterSlideshow,
          }),
        );
        m.append(
          menuItem({
            ico: 'gallery-horizontal-end',
            label: 'Open filmstrip + info',
            onSelect: () => (setFilm(true), setInfo(true)),
          }),
        );
      },
      { label: 'Demo states' },
    );
  }
  function slowLoad() {
    const shot = $('.shot:not(.leave)', plate);
    shot.classList.remove('ready');
    setTimeout(() => shot.classList.add('ready'), 1800);
  }

  /* ───── Wiring ───── */
  $('#close').onclick = close;
  $('#like').onclick = toggleLike;
  $('#ssLike').onclick = toggleLike;
  $('#mark').onclick = toggleMark;
  $('#openAlbum').onclick = openAlbum;
  $('#infoBtn').onclick = () => setInfo();
  $('#helpBtn').onclick = () => help.toggle();
  $('#demoBtn').onclick = (e) => demoMenu(e.currentTarget);
  $('#prev').onclick = $('#edgePrev').onclick = () => step(-1);
  $('#next').onclick = $('#edgeNext').onclick = () => step(1);
  $('#play').onclick = togglePlay;
  $('#zoomIn').onclick = () => zoomTo(S.zoom + 0.5);
  $('#zoomOut').onclick = () => zoomTo(S.zoom - 0.5);
  $('#zoomPill').onclick = fit;
  $('#rotate').onclick = rotate;
  $('#hd').onclick = () => {
    S.preferOriginal = usingHd();
    applyView();
    slowLoad();
    feedback(center, 'image', usingHd() ? 'HD preview' : 'Full original');
  };
  $('#filmBtn').onclick = () => setFilm();
  $('#settings').onclick = (e) => settingsMenu(e.currentTarget);
  $('#fs').onclick = toggleFs;
  $('#exitSs').onclick = exitSlideshow;
  $('#interval').onclick = () => {
    setInterval_(
      INTERVALS[(INTERVALS.indexOf(S.interval) + 1) % INTERVALS.length],
    );
    feedback(center, 'timer', `Every ${S.interval}s`);
  };
  $('#shuffle').onclick = () => {
    setShuffle(!S.shuffle);
    feedback(center, 'shuffle', S.shuffle ? 'Shuffle on' : 'Shuffle off');
  };

  function rotate() {
    S.rot += 90;
    S.zoom = 1;
    S.pan = { x: 0, y: 0 };
    applyView();
    applyRotation();
    if (!info.hidden) renderInfo();
  }

  rail(rl, {
    onHover(f) {
      if (f === null) return;
      const k = clamp(Math.floor(f * count), 0, count - 1);
      const p = PHOTOS[k];
      const pv = $('#preview');
      const fw = p.width > p.height ? 150 : 90;
      Object.assign($('#pvFrame').style, {
        width: `${fw}px`,
        height: `${(fw * p.height) / p.width}px`,
        backgroundImage: `url("${p.thumb}")`,
      });
      $('#pvIdx').textContent = `${k + 1} / ${count}`;
      $('#pvName').textContent = p.liked ? 'Liked' : p.marked ? 'Marked' : '';
      const r = rl.getBoundingClientRect();
      const half = (fw + 10) / 2;
      pv.style.left = `${clamp(f * r.width, half - r.left + 8, innerWidth - r.left - half - 8)}px`;
      rl.querySelector('.hover-fill').style.width = `${f * 100}%`;
    },
    onScrub(f) {
      const k = clamp(Math.floor(f * count), 0, count - 1);
      if (k !== S.i) go(k, k > S.i ? 1 : -1, 'scrub');
    },
    onKey(d, big) {
      step(big ? d * 5 : d);
    },
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (S.slideshow) return;
      e.preventDefault();
      const k = e.ctrlKey ? 0.012 : 0.0024;
      zoomTo(S.zoom * Math.exp(-e.deltaY * k), e.clientX, e.clientY, true);
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', (e) => {
    if (S.slideshow) return;
    if (S.zoom > 1.01) fit();
    else zoomTo(2.2, e.clientX, e.clientY);
  });

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = {
      x: e.clientX,
      y: e.clientY,
      px: S.pan.x,
      py: S.pan.y,
      t: performance.now(),
      type: e.pointerType,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
    if (S.zoom > 1.01) canvas.classList.add('panning');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (S.zoom > 1.01) {
      S.pan.x = drag.px + dx;
      S.pan.y = drag.py + dy;
      clampPan();
      applyView(true);
    } else if (drag.type === 'touch' && dy > 0 && Math.abs(dy) > Math.abs(dx)) {
      stage.classList.add('dismissing');
      plate.classList.add('dismissing');
      plate.style.transform = `translate(${dx * 0.4}px, ${dy}px) scale(${1 - Math.min(dy, 400) / 1600})`;
      stage.style.background = `rgb(6 7 10 / ${1 - Math.min(dy, 300) / 420})`;
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    canvas.classList.remove('panning');
    if (S.zoom <= 1.01 && drag.type === 'touch') {
      if (stage.classList.contains('dismissing')) {
        if (dy > 140) return close();
        stage.classList.remove('dismissing');
        plate.classList.remove('dismissing');
        stage.style.background = '';
        applyView();
      } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy))
        step(dx < 0 ? 1 : -1);
      else if (!drag.moved) stage.classList.toggle('idle');
    }
    drag = null;
  });

  $('#mm').addEventListener('pointerdown', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const move = (ev) => {
      const { bw, bh } = rotFit(photo());
      const fx = (ev.clientX - r.left) / r.width - 0.5;
      const fy = (ev.clientY - r.top) / r.height - 0.5;
      S.pan.x = -fx * bw * S.zoom;
      S.pan.y = -fy * bh * S.zoom;
      clampPan();
      applyView(true);
    };
    move(e);
    const up = () => (
      removeEventListener('pointermove', move),
      removeEventListener('pointerup', up)
    );
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (help.open) return help.toggle(false);
      if (menuIsOpen()) return closeMenu();
      if (!info.hidden) return setInfo(false);
      if (!tray.hidden) return setFilm(false);
      if (S.zoom > 1.01) return fit();
      if (S.slideshow) return exitSlideshow();
      return close();
    }
    const tag = document.activeElement?.tagName;
    const k = e.key;
    if (k === ' ' && (tag === 'BUTTON' || tag === 'A')) return;
    const map = {
      ArrowRight: () => step(1),
      ArrowLeft: () => step(-1),
      Home: () => go(0, -1),
      End: () => go(count - 1, 1),
      ' ': togglePlay,
      '+': () => zoomTo(S.zoom + 0.5),
      '=': () => zoomTo(S.zoom + 0.5),
      '-': () => zoomTo(S.zoom - 0.5),
      0: fit,
      r: rotate,
      l: toggleLike,
      m: toggleMark,
      i: () => setInfo(),
      g: () => setFilm(),
      f: toggleFs,
      '?': () => help.toggle(),
    };
    const fn = map[k.length === 1 ? k.toLowerCase() : k] ?? map[k];
    if (!fn || (e.repeat && /[lm]/i.test(k))) return;
    if (S.slideshow && /^[+=\-0rg]$/i.test(k)) return;
    e.preventDefault();
    fn();
  });

  addEventListener('resize', () => {
    clampPan();
    applyView(true);
    applyRotation();
  });

  /* ───── Boot ───── */
  setTransition(S.transition);
  buildTicks();
  renderShot(1, 'init');
  renderMeta();
  applyView(true);
  preload();
  stage.classList.add('paused');
  if (stage.dataset.start === 'slideshow') setTimeout(enterSlideshow, 500);
})();
