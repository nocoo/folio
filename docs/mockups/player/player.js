/* Folio Stage — cinema video player. Same stage, glass and dock vocabulary as the image viewer. */
(() => {
  const {
    $,
    $$,
    icon,
    clamp,
    h,
    formatClock,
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
  const { EPISODES, CUES } = window.FolioData;
  const stage = $('#stage');
  const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  const QUALITIES = [
    ['auto', 'Auto (Original)', 'Direct Play'],
    ['1080p', '1080p · 6 Mbps', 'Transcode · 1080p'],
    ['720p', '720p · 3 Mbps', 'Transcode · 720p'],
  ];
  const AUDIO = ['English · AAC 2ch', 'Director commentary · AAC 2ch'];
  const SUBS = [
    ['bi', 'English + 中文'],
    ['en', 'English'],
    ['zh', '中文'],
  ];
  const FILE_BYTES = 2140900;
  const SPRITE = {
    url: 'media/reel-sprite.jpg',
    every: 2,
    frames: 21,
    w: 192,
    h: 108,
  };

  const V = {
    ep: 2,
    liked: false,
    marked: true,
    vol: 0.8,
    muted: false,
    speed: 1,
    quality: 'auto',
    audio: 0,
    sub: 'bi',
    subOffset: 0,
    subSize: 'md',
    remaining: false,
    autoNext: true,
    dismissed: false,
    stalls: 0,
    recoveries: 0,
    scrub: null,
    loading: true,
    error: null,
    hdr: false,
  };

  stage.innerHTML = `
  <div class="ambient"><canvas width="48" height="27"></canvas></div>
  <video class="video" id="video" preload="auto" playsinline poster="media/reel-poster.jpg" src="media/reel.mp4"></video>
  <div class="vignette"></div>
  <div class="subs" id="subs" aria-live="off"></div>

  <header class="topbar chrome hides">
    <div class="top-left">
      <button class="btn glass back" id="close" aria-label="Close player" data-tip="Close" data-kbd="Esc">${icon('chevron-left')}</button>
      <div class="title-cap glass" id="titleCap"></div>
    </div>
    <div class="top-right">
      <div class="group glass" role="toolbar" aria-label="Player actions">
        <button class="btn like" id="like" aria-pressed="false" data-tip="Like">${icon('heart')}</button>
        <button class="btn mark" id="mark" aria-pressed="false" data-tip="Mark">${icon('bookmark')}</button>
        <button class="btn" id="statsBtn" aria-pressed="false" aria-label="Stream stats" data-tip="Stream stats" data-kbd="I">${icon('activity')}</button>
        <span class="sep"></span>
        <button class="btn" id="pipBtn" aria-label="Picture in Picture" data-tip="Picture in Picture">${icon('picture-in-picture-2')}</button>
        <button class="btn" id="extBtn" aria-haspopup="menu" aria-label="External players and download" data-tip="Open with…">${icon('external-link')}</button>
        <button class="btn desk" id="helpBtn" aria-label="Keyboard shortcuts" data-tip="Shortcuts" data-kbd="?">${icon('keyboard')}</button>
      </div>
      <button class="btn glass demo desk" id="demoBtn" aria-label="Demo states" data-tip="Demo states (mockup only)">${icon('layers')}</button>
    </div>
  </header>

  <div class="center" id="center"></div>

  <div class="resume glass strong" id="resume" hidden role="status">
    <span id="resumeText"></span><span class="bar"><span></span></span>
    <button class="pill-btn" id="startOver">${icon('rotate-ccw')}Start over</button>
  </div>

  <aside class="upnext glass strong" id="upnext" hidden aria-label="Up next">
    <div class="art" id="unArt"><div class="ring"><svg viewBox="0 0 34 34"><circle class="bg" cx="17" cy="17" r="14"/><circle class="fg" id="unRing" cx="17" cy="17" r="14"/></svg><b class="num" id="unSec"></b></div></div>
    <div class="meta"><span id="unLabel">Up next</span><strong id="unTitle"></strong><span id="unFile"></span></div>
    <div class="row"><button class="pill-btn solid" id="unPlay">${icon('skip-forward')}Play next</button><button class="pill-btn" id="unCancel">Cancel</button></div>
  </aside>

  <aside class="sheet glass strong" id="info" hidden aria-label="Playback telemetry"></aside>

  <div class="dock-wrap chrome hides">
    <section class="tray glass" id="tray" hidden aria-label="Episodes">
      <div class="tray-head"><span><strong>Golden Hour · Season 1</strong><span>Clara Lin · ${EPISODES.length} episodes</span></span><span class="num" id="trayCount"></span></div>
      <div class="strip" id="strip"></div>
    </section>
    <div class="dock glass" id="dock">
      <div class="rail-row">
        <span class="time-pill num" id="tCur">0:00</span>
        <div class="rail" id="rail" role="slider" tabindex="0" aria-label="Seek timeline" aria-valuemin="0">
          <div class="track"></div><div class="buffer" id="buf"></div><div class="hover-fill"></div><div class="fill" id="fill"></div><div class="knob" id="knob"></div>
          <div class="preview glass strong" id="preview"><span class="frame" id="pvFrame" style="width:192px;height:108px"></span><div class="cap"><b class="num" id="pvTime"></b><span id="pvCue"></span></div></div>
        </div>
        <button class="time-pill num" id="tDur" aria-label="Toggle remaining time" data-tip="Toggle remaining time">0:00</button>
      </div>
      <div class="dock-row">
        <div class="cluster">
          <button class="btn primary" id="play" aria-label="Play" data-tip="Play" data-kbd="K">${icon('play')}</button>
          <button class="btn desk" id="prevEp" aria-label="Previous episode" data-tip="Previous episode" data-kbd="P">${icon('skip-back')}</button>
          <button class="btn" id="back10" aria-label="Rewind 10 seconds" data-tip="Back 10s" data-kbd="←">${icon('rotate-ccw')}</button>
          <button class="btn" id="fwd10" aria-label="Forward 10 seconds" data-tip="Forward 10s" data-kbd="→">${icon('rotate-cw')}</button>
          <button class="btn desk" id="nextEp" aria-label="Next episode" data-tip="Next episode" data-kbd="N">${icon('skip-forward')}</button>
          <div class="vol desk">
            <button class="btn" id="muteBtn" aria-label="Mute" data-tip="Mute" data-kbd="M">${icon('volume-2')}</button>
            <div class="vol-rail"><div class="rail" id="volRail" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100"><div class="track"></div><div class="fill" id="volFill"></div><div class="knob" id="volKnob"></div></div></div>
          </div>
        </div>
        <div class="grow"></div>
        <div class="cluster">
          <button class="btn text num" id="speedChip" hidden data-tip="Playback speed">1×</button>
          <button class="btn" id="audioBtn" aria-haspopup="menu" aria-label="Audio track" data-tip="Audio track">${icon('audio-lines')}</button>
          <button class="btn" id="subsBtn" aria-haspopup="menu" aria-label="Subtitles" data-tip="Subtitles" data-kbd="C">${icon('subtitles')}</button>
          <button class="btn" id="settings" aria-haspopup="menu" aria-label="Quality and speed" data-tip="Quality & speed">${icon('sliders-horizontal')}</button>
          <button class="btn" id="epBtn" aria-pressed="false" aria-label="Episodes" data-tip="Episodes">${icon('list-video')}</button>
          <button class="btn desk" id="fs" aria-label="Fullscreen" data-tip="Fullscreen" data-kbd="F">${icon('maximize')}</button>
        </div>
      </div>
    </div>
  </div>`;

  const video = $('#video');
  const center = $('#center');
  const info = $('#info');
  const tray = $('#tray');
  const rl = $('#rail');
  const { tips } = boot(stage);
  const idler = idle(stage, { canIdle: () => !video.paused && !V.error });
  const help = helpOverlay(stage, [
    ['Space K', 'Play / pause'],
    ['← →', 'Seek 10s'],
    ['J L', 'Seek 15s'],
    ['0–9', 'Jump to 0–90%'],
    ['↑ ↓', 'Volume'],
    ['M', 'Mute'],
    ['< >', 'Speed'],
    ['C', 'Subtitles on / off'],
    ['[ ]', 'Subtitle timing ∓0.25s'],
    ['I', 'Stream stats'],
    ['N P', 'Next / previous episode'],
    ['F', 'Fullscreen'],
    ['?', 'Shortcuts'],
    ['Esc', 'Close'],
  ]);

  const dur = () => (Number.isFinite(video.duration) ? video.duration : 0);
  const cur = () =>
    V.scrub !== null ? V.scrub * dur() : video.currentTime || 0;
  const ep = () => EPISODES[V.ep];
  const qual = () => QUALITIES.find((q) => q[0] === V.quality);
  const spriteAt = (t, w = SPRITE.w, hh = SPRITE.h) => {
    const k = clamp(Math.floor(t / SPRITE.every), 0, SPRITE.frames - 1);
    return `background-image:url('${SPRITE.url}');background-size:${SPRITE.frames * w}px ${hh}px;background-position:-${k * w}px 0`;
  };

  /* ───── Header ───── */
  function renderTitle() {
    const e = ep();
    $('#titleCap').innerHTML = `
      <div class="t1"><span class="chip ep-code">${e.code}</span><strong class="swap" title="${e.file}">${e.title}</strong></div>
      <div class="t2"><span class="chip">${icon('zap')}${qual()[2]}${V.quality === 'auto' ? ' · 720p' : ''}</span>${V.hdr ? '<span class="chip gold">DoVi</span>' : ''}<span class="chip">NAS ${V.quality === 'auto' ? 'idle' : '38% CPU'}</span><i class="dot"></i><span>Clara Lin · Studio-Film</span></div>`;
    setToggle($('#like'), V.liked, V.liked ? 'Unlike' : 'Like');
    setToggle($('#mark'), V.marked, V.marked ? 'Unmark' : 'Mark');
    $('#prevEp').disabled = V.ep === 0;
    $('#nextEp').disabled = V.ep === EPISODES.length - 1;
  }
  function setToggle(btn, on, label) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', label);
    btn.dataset.tip = label;
  }

  /* ───── Time & rail ───── */
  function bufferedAhead() {
    const t = video.currentTime;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= t + 0.25 && video.buffered.end(i) >= t)
        return { end: video.buffered.end(i), ahead: video.buffered.end(i) - t };
    }
    return { end: t, ahead: 0 };
  }
  function renderTime() {
    const d = dur();
    const t = cur();
    const f = d ? t / d : 0;
    $('#fill').style.width = `${f * 100}%`;
    $('#knob').style.left = `${f * 100}%`;
    $('#buf').style.width = `${d ? (bufferedAhead().end / d) * 100 : 0}%`;
    $('#tCur').textContent = formatClock(t);
    $('#tDur').textContent = V.remaining
      ? `-${formatClock(d - t)}`
      : formatClock(d);
    rl.setAttribute('aria-valuemax', Math.round(d));
    rl.setAttribute('aria-valuenow', Math.round(t));
    rl.setAttribute('aria-valuetext', `${formatClock(t)} of ${formatClock(d)}`);
    renderSubs(t);
    renderUpNext(t, d);
  }

  function renderPlay() {
    const playing = !video.paused;
    const b = $('#play');
    b.innerHTML = icon(playing ? 'pause' : 'play');
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    b.dataset.tip = playing ? 'Pause' : 'Play';
    renderCenter();
    tips.refresh();
  }

  function renderCenter() {
    $$('.big-play, .spin, .fallback', center).forEach((n) => n.remove());
    if (V.error) {
      const ext = V.error === 'external';
      const card = h(`<div class="fallback glass strong" role="status">
        <div class="ico">${icon(ext ? 'film' : 'triangle-alert')}</div>
        <h3>${ext ? 'Play in Native Cinema App' : 'Stream Playback Notice'}</h3>
        <p>${ext ? 'WMV · VC-1 video is not supported by browsers · Transcode is disabled on this NAS' : 'Browser could not decode this stream natively. Try compatibility transcode or an external player.'}</p>
        <div class="row">
          <button class="pill-btn solid" data-ext="IINA">${icon('external-link')}Open in IINA</button>
          <button class="pill-btn" data-ext="Infuse">Infuse</button>
          <button class="pill-btn" data-ext="VLC">VLC</button>
          ${ext ? '' : '<button class="pill-btn" data-act="transcode">Transcode 1080p</button>'}
          <a class="pill-btn" href="media/reel.mp4" download="${ep().file}">${icon('download')}Download</a>
        </div></div>`);
      card.addEventListener('click', (e) => {
        const x = e.target.closest('[data-ext]');
        if (x) toast(stage, `Opening in ${x.dataset.ext}…`, 'external-link');
        if (e.target.closest('[data-act="transcode"]')) {
          V.error = null;
          setQuality('1080p');
        }
      });
      center.append(card);
      return;
    }
    if (V.loading) {
      const bf = bufferedAhead();
      const pct = Math.round(clamp(bf.ahead / 3, 0, 1) * 100);
      center.append(
        h(
          `<div class="spin glass" role="status" aria-label="Buffering video"><div class="arc"></div><span class="num">${pct > 0 && pct < 100 ? `Buffering ${pct}% · ${bf.ahead.toFixed(1)}s` : 'Preparing stream…'}</span></div>`,
        ),
      );
      return;
    }
    if (video.paused) {
      const b = h(
        `<button class="btn glass lg big-play" aria-label="Play">${icon('play')}</button>`,
      );
      b.onclick = togglePlay;
      center.append(b);
    }
  }

  /* ───── Subtitles ───── */
  function renderSubs(t) {
    const el = $('#subs');
    el.className = `subs ${V.subSize}`;
    if (!V.sub) return (el.innerHTML = '');
    const tt = t - V.subOffset;
    const c = CUES.find(([a, b]) => tt >= a && tt <= b);
    const key = c ? `${c[0]}-${V.sub}` : '';
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    if (!c) return (el.innerHTML = '');
    const [, , en, zh] = c;
    const p = V.sub === 'zh' ? zh : en;
    const s = V.sub === 'bi' ? zh : '';
    el.innerHTML = `<div class="cue"><span class="p">${p}</span>${s ? `<span class="s">${s}</span>` : ''}</div>`;
  }
  function cueAt(t) {
    const c = CUES.find(([a, b]) => t >= a && t <= b);
    return c ? c[2] : '';
  }

  /* ───── Up next ───── */
  function renderUpNext(t, d) {
    const nxt = EPISODES[V.ep + 1];
    const rem = d - t;
    const show =
      !!nxt &&
      V.autoNext &&
      !V.dismissed &&
      d > 30 &&
      rem <= 15 &&
      rem > 0 &&
      !V.error;
    const un = $('#upnext');
    if (show && un.hidden) {
      un.hidden = false;
      $('#unArt').setAttribute('style', spriteAt(nxt.at, 112, 64));
      $('#unTitle').textContent = `${nxt.code} · ${nxt.title}`;
      $('#unFile').textContent = nxt.file;
    }
    if (!show && !un.hidden) un.hidden = true;
    if (show) {
      $('#unSec').textContent = Math.max(1, Math.ceil(rem));
      $('#unRing').style.strokeDashoffset = `${88 * (1 - rem / 15)}`;
      $('#unLabel').textContent = `Up next · ${Math.max(1, Math.ceil(rem))}s`;
    }
  }

  /* ───── Episodes ───── */
  function renderEpisodes() {
    $('#strip').innerHTML = EPISODES.map((e, k) => {
      const pct =
        k === V.ep
          ? dur()
            ? (video.currentTime / dur()) * 100
            : 0
          : e.progress * 100;
      return `<button class="ep ${k === V.ep ? 'current' : ''}" data-k="${k}" aria-current="${k === V.ep}">
        <span class="art" style="display:block;${spriteAt(e.at, 212, 118)}"><span class="chip code ep-code" style="background:rgb(0 0 0 / .5);color:#fff">${e.code}</span>
        ${k === V.ep ? '<span class="now"><i></i><i></i><i></i></span>' : ''}${pct > 0 ? `<span class="bar"><span style="width:${pct}%"></span></span>` : ''}</span>
        <strong>${e.title}</strong><small>${k === V.ep ? 'Playing' : e.progress >= 1 ? 'Watched' : e.file}</small></button>`;
    }).join('');
    $('#trayCount').textContent = `${V.ep + 1} / ${EPISODES.length}`;
  }
  $('#strip').addEventListener('click', (e) => {
    const b = e.target.closest('.ep');
    if (!b) return;
    const k = +b.dataset.k;
    setEpisodes(false);
    if (k !== V.ep) selectEpisode(k);
  });
  function setEpisodes(on) {
    if (on ?? tray.hidden) renderEpisodes();
    const open = toggleLayer(tray, on);
    setToggle($('#epBtn'), open, open ? 'Hide episodes' : 'Episodes');
    if (open)
      requestAnimationFrame(() =>
        $('.ep.current', tray)?.scrollIntoView({
          inline: 'center',
          block: 'nearest',
        }),
      );
  }
  function selectEpisode(k) {
    if (k < 0 || k >= EPISODES.length) return;
    EPISODES[V.ep].progress = Math.max(
      EPISODES[V.ep].progress,
      dur() ? video.currentTime / dur() : 0,
    );
    V.ep = k;
    V.dismissed = false;
    $('#upnext').hidden = true;
    renderTitle();
    toast(stage, `Now playing ${ep().code} · ${ep().title}`, 'play');
    video.currentTime = 0;
    startLoading(600);
    video.play().catch(() => {});
    if (!tray.hidden) renderEpisodes();
  }

  /* ───── Telemetry sheet ───── */
  function renderInfo() {
    const bf = bufferedAhead();
    const q = qual();
    const kbps = Math.round((FILE_BYTES * 8) / (dur() || 41) / 1000);
    info.innerHTML = `
      <div class="sheet-head"><div><h2>Playback Telemetry</h2><p class="sub">${ep().file}</p></div><button class="btn" data-close aria-label="Close stats">${icon('x')}</button></div>
      <dl>
        <dt>Engine</dt><dd>${q[2]} · ${V.quality === 'auto' ? 'Native progressive' : 'hls.js'}</dd>
        <dt>Video</dt><dd>H.264 ${video.videoWidth || 1280}×${video.videoHeight || 720} · 25 fps</dd>
        <dt>Audio</dt><dd>${AUDIO[V.audio]}</dd>
        <dt>Container</dt><dd>MP4</dd>
        <dt>Bitrate</dt><dd>${V.quality === 'auto' ? `${kbps} kbps` : q[1].split('· ')[1]}</dd>
      </dl>
      <dl>
        <dt>Buffer</dt><dd>${bf.ahead.toFixed(1)}s ahead${V.stalls ? ` · ${V.stalls} stalls` : ''}${V.recoveries ? ` · ${V.recoveries} recoveries` : ''}<div class="meter"><span style="width:${clamp(bf.ahead / 30, 0, 1) * 100}%"></span></div></dd>
        <dt>Speed</dt><dd>${V.speed}×</dd>
        <dt>Subtitles</dt><dd>${V.sub ? `${SUBS.find((s) => s[0] === V.sub)[1]} · ${V.subOffset >= 0 ? '+' : ''}${V.subOffset.toFixed(2)}s` : 'Off'}</dd>
        <dt>Decision</dt><dd>${V.quality === 'auto' ? 'H.264 / AAC decodes natively in this browser · no server work' : `User selected ${V.quality} · server transcode`}</dd>
        <dt>NAS</dt><dd>${V.quality === 'auto' ? 'idle' : '38% CPU'}</dd>
      </dl>`;
  }
  let infoTimer;
  function setInfo(on) {
    if (on ?? info.hidden) renderInfo();
    const open = toggleLayer(info, on);
    setToggle(
      $('#statsBtn'),
      open,
      open ? 'Hide stream stats' : 'Stream stats',
    );
    clearInterval(infoTimer);
    if (open) infoTimer = setInterval(renderInfo, 500);
  }
  info.addEventListener(
    'click',
    (e) => e.target.closest('[data-close]') && setInfo(false),
  );

  /* ───── Actions ───── */
  function togglePlay() {
    if (V.error) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }
  function seekBy(s) {
    const t = clamp(video.currentTime + s, 0, dur());
    video.currentTime = t;
    renderTime();
    const side = s < 0 ? 'l' : 'r';
    $$('.seek-hint', stage).forEach((n) => n.remove());
    const hint = h(
      `<div class="seek-hint ${side}"><div>${icon(s < 0 ? 'rotate-ccw' : 'rotate-cw')}<span class="num">${s < 0 ? '−' : '+'}${Math.abs(s)}s</span></div></div>`,
    );
    stage.append(hint);
    setTimeout(() => hint.remove(), 720);
  }
  function setVolume(v, announce = true) {
    V.vol = clamp(Math.round(v * 100) / 100, 0, 1);
    V.muted = V.vol === 0;
    applyVolume();
    if (announce)
      feedback(center, volIcon(), `${Math.round(V.vol * 100)}%`, V.vol * 100);
  }
  function volIcon() {
    return V.muted || V.vol === 0
      ? 'volume-x'
      : V.vol < 0.5
        ? 'volume-1'
        : 'volume-2';
  }
  function applyVolume() {
    video.volume = V.vol;
    video.muted = V.muted;
    const shown = V.muted ? 0 : V.vol;
    $('#volFill').style.width = `${shown * 100}%`;
    $('#volKnob').style.left = `${shown * 100}%`;
    $('#volRail').setAttribute('aria-valuenow', Math.round(shown * 100));
    $('#muteBtn').innerHTML = icon(volIcon());
    const label = V.muted ? 'Unmute' : 'Mute';
    $('#muteBtn').setAttribute('aria-label', label);
    $('#muteBtn').dataset.tip = label;
  }
  function toggleMute() {
    V.muted = !V.muted;
    if (!V.muted && V.vol === 0) V.vol = 0.5;
    applyVolume();
    feedback(center, volIcon(), V.muted ? 'Muted' : 'Unmuted');
  }
  function setSpeed(s) {
    V.speed = s;
    video.playbackRate = s;
    const chip = $('#speedChip');
    chip.hidden = s === 1;
    chip.textContent = `${s}×`;
  }
  function startLoading(ms) {
    V.loading = true;
    renderCenter();
    setTimeout(() => {
      V.loading = false;
      renderCenter();
    }, ms);
  }
  function setQuality(id) {
    V.quality = id;
    const t = video.currentTime;
    startLoading(900);
    renderTitle();
    feedback(center, 'gauge', qual()[1]);
    video.currentTime = t;
    video.play().catch(() => {});
  }
  function setSub(id) {
    V.sub = id;
    delete $('#subs').dataset.key;
    setToggle($('#subsBtn'), !!id, 'Subtitles');
    renderSubs(cur());
  }
  function nudgeSub(d) {
    V.subOffset = clamp(Math.round((V.subOffset + d) * 100) / 100, -10, 10);
    delete $('#subs').dataset.key;
    feedback(
      center,
      'subtitles',
      `Subtitle ${V.subOffset >= 0 ? '+' : ''}${V.subOffset.toFixed(2)}s`,
    );
    renderSubs(cur());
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
  async function togglePip() {
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      toast(
        stage,
        'Picture in Picture is unavailable here',
        'picture-in-picture-2',
      );
    }
  }
  function close() {
    stage.style.transition =
      'opacity 320ms var(--ease), transform 420ms var(--ease)';
    stage.style.opacity = '0';
    stage.style.transform = 'scale(0.985)';
    setTimeout(() => (location.href = 'index.html'), 300);
  }

  /* ───── Menus ───── */
  function externalMenu(a) {
    menu(
      a,
      (m) => {
        ['IINA', 'Infuse', 'VLC'].forEach((n) =>
          m.append(
            menuItem({
              ico: 'external-link',
              label: `Open in ${n}`,
              onSelect: () => toast(stage, `Opening in ${n}…`, 'external-link'),
            }),
          ),
        );
        m.append(h('<div class="menu-sep"></div>'));
        m.append(
          menuItem({
            ico: 'copy',
            label: 'Copy direct stream URL',
            meta: '4h',
            onSelect: () => toast(stage, 'Direct stream URL copied (valid 4h)'),
          }),
        );
        m.append(
          menuItem({
            ico: 'download',
            label: 'Download original',
            onSelect: () => {
              const x = document.createElement('a');
              x.href = 'media/reel.mp4';
              x.download = ep().file;
              x.click();
            },
          }),
        );
      },
      { label: 'External players and download' },
    );
  }
  function audioMenu(a) {
    menu(
      a,
      (m) => {
        m.append(h('<div class="menu-label"><span>Audio track</span></div>'));
        AUDIO.forEach((label, k) =>
          m.append(
            menuItem({
              label,
              checked: k === V.audio,
              onSelect: () => (
                (V.audio = k),
                startLoading(500),
                feedback(center, 'audio-lines', label.split(' ·')[0])
              ),
            }),
          ),
        );
      },
      { label: 'Audio track' },
    );
  }
  function subsMenu(a) {
    menu(
      a,
      (m) => {
        m.append(
          h(
            '<div class="menu-label"><span>Subtitles</span><span>C</span></div>',
          ),
        );
        m.append(
          menuItem({
            label: 'Off',
            checked: V.sub === null,
            onSelect: () => setSub(null),
          }),
        );
        SUBS.forEach(([id, label]) =>
          m.append(
            menuItem({
              label,
              checked: V.sub === id,
              onSelect: () => setSub(id),
            }),
          ),
        );
        if (!V.sub) return;
        m.append(h('<div class="menu-sep"></div>'));
        m.append(
          h(
            '<div class="menu-label"><span>Timing</span><span>[ ]</span></div>',
          ),
        );
        const st = h(
          `<div class="stepper"><button class="btn" aria-label="Subtitles earlier">−</button><output class="num"></output><button class="btn" aria-label="Subtitles later">+</button><button class="pill-btn">Reset</button></div>`,
        );
        const out = $('output', st);
        const paint = () =>
          (out.textContent = `${V.subOffset >= 0 ? '+' : ''}${V.subOffset.toFixed(2)}s`);
        const [minus, plus] = $$('.btn', st);
        minus.onclick = () => (nudgeSub(-0.25), paint());
        plus.onclick = () => (nudgeSub(0.25), paint());
        $('.pill-btn', st).onclick = () => (
          (V.subOffset = 0),
          nudgeSub(0),
          paint()
        );
        paint();
        m.append(st);
        m.append(h('<div class="menu-label"><span>Size</span></div>'));
        m.append(
          segmented(
            [
              ['sm', 'Small'],
              ['md', 'Medium'],
              ['lg', 'Large'],
            ],
            V.subSize,
            (v) => ((V.subSize = v), renderSubs(cur())),
            'Subtitle size',
          ),
        );
      },
      { label: 'Subtitles' },
    );
  }
  function settingsMenu(a) {
    menu(
      a,
      (m) => {
        m.append(h('<div class="menu-label"><span>Quality</span></div>'));
        QUALITIES.forEach(([id, label]) =>
          m.append(
            menuItem({
              label,
              meta: id === 'auto' ? 'Direct' : 'Transcode',
              checked: id === V.quality,
              onSelect: () => setQuality(id),
            }),
          ),
        );
        m.append(
          h(
            '<div class="menu-label"><span>Speed</span><span>&lt; &gt;</span></div>',
          ),
        );
        m.append(
          segmented(
            SPEEDS.map((s) => [s, `${s}×`]),
            V.speed,
            setSpeed,
            'Playback speed',
          ),
        );
        m.append(h('<div class="menu-sep"></div>'));
        m.append(
          switchRow(
            'Ambient light',
            stage.classList.contains('ambient-on'),
            (v) => stage.classList.toggle('ambient-on', v),
          ),
        );
        m.append(
          switchRow(
            'Autoplay next episode',
            V.autoNext,
            (v) => (V.autoNext = v),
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
      { label: 'Quality and speed' },
    );
  }
  function demoMenu(a) {
    menu(
      a,
      (m) => {
        m.append(h('<div class="menu-label"><span>Mockup states</span></div>'));
        [
          ['loader-circle', 'Buffering', 'buffer'],
          ['triangle-alert', 'Playback error', 'error'],
          ['film', 'External-only source', 'external'],
          ['skip-forward', 'Up next (last 14s)', 'upnext'],
          ['rotate-ccw', 'Resume banner', 'resume'],
          ['zap', 'Toggle HDR source chip', 'hdr'],
          ['check', 'Reset', 'reset'],
        ].forEach(([ico, label, k]) =>
          m.append(menuItem({ ico, label, onSelect: () => demo(k) })),
        );
      },
      { label: 'Demo states' },
    );
  }
  function demo(k) {
    V.error = null;
    stage.classList.remove('external');
    if (k === 'hdr') V.hdr = !V.hdr;
    if (k === 'buffer') {
      V.stalls++;
      startLoading(2600);
    }
    if (k === 'error' || k === 'external') {
      video.pause();
      V.error = k;
      stage.classList.toggle('external', k === 'external');
    }
    if (k === 'upnext') {
      V.dismissed = false;
      V.autoNext = true;
      video.currentTime = Math.max(0, dur() - 14);
      video.play().catch(() => {});
    }
    if (k === 'resume') showResume(video.currentTime);
    stage.classList.toggle('has-error', !!V.error);
    renderTitle();
    renderCenter();
    renderTime();
  }
  window.__demo = demo;

  /* ───── Resume ───── */
  let resumeTimer;
  function showResume(t) {
    const r = $('#resume');
    $('#resumeText').textContent = `Resumed at ${formatClock(t)}`;
    r.classList.remove('out');
    r.hidden = false;
    const bar = $('.bar span', r);
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = '';
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(hideResume, 6000);
  }
  function hideResume() {
    const r = $('#resume');
    r.classList.add('out');
    setTimeout(() => (r.hidden = true), 320);
  }
  $('#startOver').onclick = () => {
    video.currentTime = 0;
    hideResume();
  };

  /* ───── Ambient light from the live frame ───── */
  const amb = $('.ambient canvas', stage);
  const actx = amb.getContext('2d');
  let ambT = 0;
  function paintAmbient(ts = 0) {
    if (ts - ambT > 160 && video.readyState >= 2) {
      ambT = ts;
      try {
        actx.drawImage(video, 0, 0, amb.width, amb.height);
        amb.classList.add('on');
      } catch {
        amb.classList.remove('on');
      }
    }
    requestAnimationFrame(paintAmbient);
  }
  requestAnimationFrame(paintAmbient);

  /* ───── Video events ───── */
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = 8;
    showResume(8);
    renderTime();
  });
  video.addEventListener('canplay', () => {
    if (V.loading && !loadingHeld) {
      V.loading = false;
      renderCenter();
    }
  });
  let loadingHeld = false;
  video.addEventListener('waiting', () => {
    V.loading = true;
    renderCenter();
  });
  video.addEventListener('playing', () => {
    V.loading = false;
    renderPlay();
  });
  video.addEventListener('play', renderPlay);
  video.addEventListener('pause', () => {
    renderPlay();
    idler.wake();
  });
  video.addEventListener('timeupdate', renderTime);
  video.addEventListener('progress', renderTime);
  video.addEventListener('ended', () => {
    renderPlay();
    if (V.autoNext && !V.dismissed && EPISODES[V.ep + 1])
      selectEpisode(V.ep + 1);
  });
  video.addEventListener('error', () => demo('error'));

  let clickTimer;
  let lastTap = 0;
  video.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') {
      const now = performance.now();
      const x = e.clientX / innerWidth;
      if (now - lastTap < 300 && (x < 0.35 || x > 0.65)) {
        seekBy(x < 0.35 ? -10 : 10);
        lastTap = 0;
        return;
      }
      lastTap = now;
      stage.classList.toggle('idle');
      return;
    }
    clearTimeout(clickTimer);
    clickTimer = setTimeout(togglePlay, 220);
  });
  video.addEventListener('dblclick', () => {
    clearTimeout(clickTimer);
    toggleFs();
  });

  /* ───── Wiring ───── */
  $('#close').onclick = close;
  $('#like').onclick = (e) => {
    V.liked = !V.liked;
    renderTitle();
    burst(e.currentTarget);
  };
  $('#mark').onclick = (e) => {
    V.marked = !V.marked;
    renderTitle();
    burst(e.currentTarget);
  };
  $('#statsBtn').onclick = () => setInfo();
  $('#pipBtn').onclick = togglePip;
  $('#extBtn').onclick = (e) => externalMenu(e.currentTarget);
  $('#helpBtn').onclick = () => help.toggle();
  $('#demoBtn').onclick = (e) => demoMenu(e.currentTarget);
  $('#play').onclick = togglePlay;
  $('#back10').onclick = () => seekBy(-10);
  $('#fwd10').onclick = () => seekBy(10);
  $('#prevEp').onclick = () => selectEpisode(V.ep - 1);
  $('#nextEp').onclick = () => selectEpisode(V.ep + 1);
  $('#muteBtn').onclick = toggleMute;
  $('#speedChip').onclick = () => settingsMenu($('#settings'));
  $('#audioBtn').onclick = (e) => audioMenu(e.currentTarget);
  $('#subsBtn').onclick = (e) => subsMenu(e.currentTarget);
  $('#settings').onclick = (e) => settingsMenu(e.currentTarget);
  $('#epBtn').onclick = () => setEpisodes();
  $('#fs').onclick = toggleFs;
  $('#tDur').onclick = () => {
    V.remaining = !V.remaining;
    renderTime();
  };
  $('#unPlay').onclick = () => selectEpisode(V.ep + 1);
  $('#unCancel').onclick = () => {
    V.dismissed = true;
    $('#upnext').hidden = true;
  };

  rail(rl, {
    onHover(f) {
      if (f === null) return;
      const t = f * dur();
      $('#pvFrame').setAttribute(
        'style',
        `width:${SPRITE.w}px;height:${SPRITE.h}px;${spriteAt(t)}`,
      );
      $('#pvTime').textContent = formatClock(t);
      $('#pvCue').textContent = cueAt(t)
        ? `“${cueAt(t).slice(0, 26)}${cueAt(t).length > 26 ? '…' : ''}”`
        : '';
      const r = rl.getBoundingClientRect();
      const half = SPRITE.w / 2 + 6;
      $('#preview').style.left =
        `${clamp(f * r.width, half - r.left + 8, innerWidth - r.left - half - 8)}px`;
      $('.hover-fill', rl).style.width = `${f * 100}%`;
    },
    onScrub(f) {
      V.scrub = f;
      video.currentTime = f * dur();
      renderTime();
    },
    onCommit(f) {
      V.scrub = null;
      video.currentTime = f * dur();
      renderTime();
    },
    onKey(d, big) {
      seekBy(d * (big ? 30 : 5));
    },
  });
  rail($('#volRail'), {
    onScrub: (f) => setVolume(f, false),
    onCommit: (f) => setVolume(f, false),
    onKey: (d) => setVolume(V.vol + d * 0.05),
  });

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (help.open) return help.toggle(false);
      if (menuIsOpen()) return closeMenu();
      if (!tray.hidden) return setEpisodes(false);
      if (!info.hidden) return setInfo(false);
      if (!document.fullscreenElement) close();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (e.key === ' ' && (tag === 'BUTTON' || tag === 'A')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (/^[0-9]$/.test(k)) {
      video.currentTime = (dur() * +k) / 10;
      return;
    }
    const map = {
      ' ': togglePlay,
      k: togglePlay,
      ArrowLeft: () => seekBy(-10),
      ArrowRight: () => seekBy(10),
      j: () => seekBy(-15),
      l: () => seekBy(15),
      ArrowUp: () => ((V.muted = false), setVolume(V.vol + 0.1)),
      ArrowDown: () => setVolume(V.vol - 0.1),
      m: toggleMute,
      f: toggleFs,
      c: () => {
        setSub(V.sub ? null : 'bi');
        feedback(center, 'subtitles', V.sub ? 'Subtitles on' : 'Subtitles off');
      },
      '[': () => nudgeSub(-0.25),
      ']': () => nudgeSub(0.25),
      i: () => setInfo(),
      n: () => selectEpisode(V.ep + 1),
      p: () => selectEpisode(V.ep - 1),
      '<': () => (
        setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(V.speed) - 1)]),
        feedback(center, 'gauge', `${V.speed}×`)
      ),
      '>': () => (
        setSpeed(
          SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(V.speed) + 1)],
        ),
        feedback(center, 'gauge', `${V.speed}×`)
      ),
      '?': () => help.toggle(),
    };
    const fn = map[k];
    if (
      !fn ||
      (e.target.closest?.('.rail') && (k === 'ArrowLeft' || k === 'ArrowRight'))
    )
      return;
    e.preventDefault();
    fn();
  });

  /* ───── Boot ───── */
  new Image().src = SPRITE.url;
  renderTitle();
  setSub(V.sub);
  applyVolume();
  renderCenter();
  video.play().catch(() => {
    V.muted = true;
    applyVolume();
    video.play().catch(() => renderPlay());
  });
})();
