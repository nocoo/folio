/* Folio Stage — shared behaviours: glass light, tooltips, idle chrome, menus, rails, trays, sheets, feedback. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function vt(fn) {
  if (document.startViewTransition && !reduced())
    document.startViewTransition(fn);
  else fn();
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/* Specular highlight follows the pointer across any glass surface. */
function glassLight(root) {
  root.addEventListener(
    'pointermove',
    (e) => {
      const g = e.target.closest?.('.glass');
      if (!g) return;
      const r = g.getBoundingClientRect();
      g.style.setProperty('--mx', `${e.clientX - r.left}px`);
      g.style.setProperty('--my', `${e.clientY - r.top}px`);
    },
    { passive: true },
  );
}

/* Tooltips: data-tip="Label" data-kbd="L". */
function tooltips(root) {
  const tip = h('<div class="tip glass strong" role="tooltip"></div>');
  document.body.append(tip);
  let timer;
  let cur = null;
  const show = (el) => {
    cur = el;
    const kbd = el.dataset.kbd ? ` <kbd>${el.dataset.kbd}</kbd>` : '';
    tip.innerHTML = `<span>${el.dataset.tip}</span>${kbd}`;
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    const below = r.top < 90;
    tip.style.left = `${clamp(r.left + r.width / 2 - tr.width / 2, 8, innerWidth - tr.width - 8)}px`;
    tip.style.top = `${below ? r.bottom + 10 : r.top - tr.height - 10}px`;
    tip.classList.add('on');
  };
  const hide = () => {
    clearTimeout(timer);
    cur = null;
    tip.classList.remove('on');
  };
  root.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el || el === cur) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(el), cur ? 0 : 420);
  });
  root.addEventListener('pointerout', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && !el.contains(e.relatedTarget)) hide();
  });
  root.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el.matches(':focus-visible')) show(el);
  });
  root.addEventListener('focusout', hide);
  root.addEventListener('pointerdown', hide);
  return { hide, refresh: () => cur && show(cur) };
}

/* Idle: hide chrome after quiet period unless hovering chrome, a menu is open, or canIdle() says no. */
function idle(stage, { delay = 2800, canIdle = () => true } = {}) {
  let t;
  const arm = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (
        !canIdle() ||
        stage.querySelector(
          '.chrome:hover, .menu, .sheet:not([hidden]):hover',
        ) ||
        document.querySelector('.menu')
      )
        arm();
      else stage.classList.add('idle');
    }, delay);
  };
  const wake = () => {
    stage.classList.remove('idle');
    arm();
  };
  ['pointermove', 'pointerdown', 'wheel', 'touchstart'].forEach((ev) =>
    stage.addEventListener(ev, wake, { passive: true }),
  );
  stage.addEventListener('focusin', wake);
  addEventListener('keydown', wake);
  arm();
  return { wake, arm };
}

/* Like / mark micro-interaction. */
function burst(btn) {
  btn.classList.remove('pop');
  void btn.offsetWidth;
  btn.classList.add('pop');
  if (!btn.classList.contains('on') || reduced()) return;
  const b = h('<span class="burst"></span>');
  for (let i = 0; i < 8; i++)
    b.append(
      Object.assign(document.createElement('i'), { style: `--a:${i * 45}deg` }),
    );
  btn.append(b);
  setTimeout(() => b.remove(), 700);
}

/* Centre feedback pill. */
let fbEl;
function feedback(center, ico, text, meter) {
  fbEl?.remove();
  fbEl = h(
    `<div class="feedback glass" role="status">${ico ? icon(ico) : ''}<span class="num">${text}</span>${meter != null ? `<div class="meter"><span style="width:${meter}%"></span></div>` : ''}</div>`,
  );
  center.append(fbEl);
  const el = fbEl;
  setTimeout(() => el.remove(), 950);
}

/* One notice lane for every transient message: centred under the top bar, newest on top. */
function notify(stage, { id, text, ico = 'check', action, duration = 2600 }) {
  let lane = stage.querySelector('.notices');
  if (!lane) {
    lane = h('<div class="notices" role="status" aria-live="polite"></div>');
    stage.append(lane);
  }
  if (id) lane.querySelector(`[data-id="${id}"]`)?.remove();
  const n = h(
    `<div class="notice glass strong ${action ? 'has-action' : ''}" ${id ? `data-id="${id}"` : ''}>${icon(ico)}<span>${text}</span>${
      action
        ? `<span class="drain" style="--d:${duration}ms"><span></span></span><button class="pill-btn">${action.ico ? icon(action.ico) : ''}${action.label}</button>`
        : ''
    }</div>`,
  );
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    n.classList.add('out');
    setTimeout(() => n.remove(), 280);
  };
  n.querySelector('button')?.addEventListener('click', () => {
    action.onClick();
    dismiss();
  });
  lane.prepend(n);
  while (lane.children.length > 3) lane.lastElementChild.remove();
  setTimeout(dismiss, duration);
  return { dismiss };
}
function toast(stage, text, ico = 'check') {
  return notify(stage, { text, ico });
}

/* Popover menus anchored to a control. build(menuEl, close) fills content. */
let openMenuState = null;
function closeMenu() {
  if (!openMenuState) return;
  const { el, anchor } = openMenuState;
  openMenuState = null;
  anchor.setAttribute('aria-expanded', 'false');
  anchor.classList.remove('on');
  el.classList.add('out');
  setTimeout(() => el.remove(), 180);
}
function menu(anchor, build, { label = '' } = {}) {
  if (openMenuState?.anchor === anchor) return closeMenu();
  closeMenu();
  const el = h(
    `<div class="menu glass strong" role="menu" aria-label="${label}"></div>`,
  );
  build(el, closeMenu);
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  const mr = el.getBoundingClientRect();
  const above = r.top > innerHeight / 2;
  const left = clamp(
    r.left + r.width / 2 - mr.width / 2,
    12,
    innerWidth - mr.width - 12,
  );
  el.style.left = `${left}px`;
  el.style.top = `${above ? r.top - mr.height - 12 : r.bottom + 12}px`;
  el.style.setProperty(
    '--origin',
    `${r.left + r.width / 2 - left}px ${above ? '100%' : '0%'}`,
  );
  anchor.setAttribute('aria-expanded', 'true');
  anchor.classList.add('on');
  openMenuState = { el, anchor };
  el.querySelector('button')?.focus({ preventScroll: true });
  const off = (e) => {
    if (!openMenuState || openMenuState.el !== el)
      return document.removeEventListener('pointerdown', off, true);
    if (!el.contains(e.target) && !anchor.contains(e.target)) {
      closeMenu();
      document.removeEventListener('pointerdown', off, true);
    }
  };
  setTimeout(() => document.addEventListener('pointerdown', off, true));
  return el;
}
const menuIsOpen = () => !!openMenuState;

function menuItem({
  ico,
  label,
  meta = '',
  checked = null,
  onSelect,
  keepOpen = false,
}) {
  const b =
    h(`<button class="menu-item" role="${checked === null ? 'menuitem' : 'menuitemradio'}" ${checked !== null ? `aria-checked="${checked}"` : ''}>
    <span class="${checked ? 'ck' : ''}">${checked ? icon('check') : ico ? icon(ico) : ''}</span><span>${label}</span><span class="meta">${meta}</span></button>`);
  b.addEventListener('click', () => {
    onSelect?.();
    if (!keepOpen) closeMenu();
  });
  return b;
}

/* Segmented control with a sliding glass lens. */
function segmented(options, value, onChange, label = '') {
  const el = h(
    `<div class="seg" role="group" aria-label="${label}"><span class="lens"></span></div>`,
  );
  const lens = el.firstElementChild;
  const place = () => {
    const btn = el.querySelector('[aria-pressed="true"]');
    if (!btn) return;
    lens.style.width = `${btn.offsetWidth}px`;
    lens.style.transform = `translateX(${btn.offsetLeft - 3}px)`;
  };
  options.forEach(([v, text]) => {
    const b = h(`<button aria-pressed="${v === value}">${text}</button>`);
    b.addEventListener('click', () => {
      el.querySelectorAll('button').forEach((x) =>
        x.setAttribute('aria-pressed', String(x === b)),
      );
      place();
      onChange(v);
    });
    el.append(b);
  });
  requestAnimationFrame(place);
  return el;
}

function switchRow(label, on, onChange) {
  const row = h(
    `<button class="switch-row menu-item" style="display:flex" role="menuitemcheckbox" aria-checked="${on}"><span>${label}</span><span class="switch" aria-checked="${on}"></span></button>`,
  );
  row.addEventListener('click', () => {
    on = !on;
    row.setAttribute('aria-checked', String(on));
    row.querySelector('.switch').setAttribute('aria-checked', String(on));
    onChange(on);
  });
  return row;
}

/* Scrub rail: pointer + keyboard. onHover(frac|null), onScrub(frac), onCommit(frac), onKey(dir). */
function rail(el, { onHover, onScrub, onCommit, onKey } = {}) {
  const frac = (e) => {
    const r = el.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width, 0, 1);
  };
  let dragging = false;
  el.addEventListener('pointermove', (e) => {
    const f = frac(e);
    el.style.setProperty('--hx', `${f * 100}%`);
    onHover?.(f);
    if (dragging) onScrub?.(f);
  });
  el.addEventListener('pointerleave', () => !dragging && onHover?.(null));
  el.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);
    onScrub?.(frac(e));
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    onCommit?.(frac(e));
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onKey?.(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
    }
  });
}

/* Tray & sheet: toggle with exit animation. */
function toggleLayer(el, force) {
  const open = force ?? el.hidden;
  if (open === !el.hidden) return open;
  if (open) {
    el.classList.remove('out');
    el.hidden = false;
  } else {
    el.classList.add('out');
    setTimeout(() => {
      if (el.classList.contains('out')) {
        el.hidden = true;
        el.classList.remove('out');
      }
    }, 260);
  }
  return open;
}

/* Keyboard shortcut overlay. */
function helpOverlay(stage, groups) {
  const el =
    h(`<div class="help" hidden role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
    <div class="help-card glass strong"><h2>Keyboard shortcuts <button class="btn" data-close aria-label="Close shortcuts" style="--ctrl:32px;--icon:15px">${icon('x')}</button></h2>
    <div class="help-grid">${groups
      .map(
        ([k, d]) =>
          `<div><span>${d}</span><span>${k
            .split(' ')
            .map((x) => `<kbd>${x}</kbd>`)
            .join('')}</span></div>`,
      )
      .join('')}</div></div></div>`);
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-close]')) el.hidden = true;
  });
  stage.append(el);
  return {
    toggle: (f) => (el.hidden = f === undefined ? !el.hidden : !f),
    get open() {
      return !el.hidden;
    },
  };
}

function boot(stage) {
  glassLight(document);
  const tips = tooltips(document);
  stage.focus({ preventScroll: true });
  const dw = stage.querySelector('.dock-wrap');
  if (dw)
    new ResizeObserver(() =>
      stage.style.setProperty('--dock-h', `${dw.offsetHeight}px`),
    ).observe(dw);
  return { tips };
}

window.FolioStage = {
  notify,
  $,
  $$,
  icon,
  clamp,
  reduced,
  h,
  vt,
  formatClock,
  glassLight,
  tooltips,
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
};
