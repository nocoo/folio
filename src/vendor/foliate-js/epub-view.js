import * as CFI from './epubcfi.js';
import { TOCProgress, SectionProgress } from './progress.js';
import { Overlayer } from './overlayer.js';
import { textWalker } from './text-walker.js';
import { searchMatcher } from './search.js';
import './fixed-layout.js';
import './paginator.js';

const SEARCH_PREFIX = 'foliate-search:';

class History extends EventTarget {
  #arr = [];
  #index = -1;
  pushState(x) {
    const last = this.#arr[this.#index];
    if (last === x || (last?.fraction && last.fraction === x.fraction)) return;
    this.#arr[++this.#index] = x;
    this.#arr.length = this.#index + 1;
    this.dispatchEvent(new Event('index-change'));
  }
  replaceState(x) {
    if (this.#index < 0) this.#index = 0;
    this.#arr[this.#index] = x;
  }
  back() {
    const index = this.#index;
    if (index <= 0) return;
    const detail = { state: this.#arr[index - 1] };
    this.#index = index - 1;
    this.dispatchEvent(new CustomEvent('popstate', { detail }));
    this.dispatchEvent(new Event('index-change'));
  }
  forward() {
    const index = this.#index;
    if (index >= this.#arr.length - 1) return;
    const detail = { state: this.#arr[index + 1] };
    this.#index = index + 1;
    this.dispatchEvent(new CustomEvent('popstate', { detail }));
    this.dispatchEvent(new Event('index-change'));
  }
  get canGoBack() {
    return this.#index > 0;
  }
  get canGoForward() {
    return this.#index < this.#arr.length - 1;
  }
  clear() {
    this.#arr = [];
    this.#index = -1;
  }
}

const languageInfo = (lang) => {
  if (!lang) return {};
  try {
    const canonical = Intl.getCanonicalLocales(lang)[0];
    const locale = new Intl.Locale(canonical);
    const isCJK = ['zh', 'ja', 'ko', 'kr'].includes(locale.language);
    const direction = (locale.getTextInfo?.() ?? locale.textInfo)?.direction;
    return { canonical, locale, isCJK, direction };
  } catch {
    return {};
  }
};

export class View extends HTMLElement {
  #root = this.attachShadow({ mode: 'closed' });
  #sectionProgress;
  #tocProgress;
  #pageProgress;
  #searchResults = new Map();
  #searchDraw;
  #searchDrawOptions;
  isFixedLayout = false;
  lastLocation;
  history = new History();

  constructor() {
    super();
    this.history.addEventListener('popstate', ({ detail }) => {
      const resolved = this.resolveNavigation(detail.state);
      if (resolved) this.renderer?.goTo(resolved);
    });
  }

  async open(book) {
    this.book = book;
    this.language = languageInfo(book.metadata?.language);

    if (book.splitTOCHref && book.getTOCFragment) {
      const ids = book.sections.map((s) => s.id);
      this.#sectionProgress = new SectionProgress(book.sections, 1500, 1600);
      const splitHref = book.splitTOCHref.bind(book);
      const getFragment = book.getTOCFragment.bind(book);
      this.#tocProgress = new TOCProgress();
      await this.#tocProgress.init({
        toc: book.toc ?? [],
        ids,
        splitHref,
        getFragment,
      });
      this.#pageProgress = new TOCProgress();
      await this.#pageProgress.init({
        toc: book.pageList ?? [],
        ids,
        splitHref,
        getFragment,
      });
    }

    this.isFixedLayout = this.book.rendition?.layout === 'pre-paginated';
    this.renderer = document.createElement(
      this.isFixedLayout ? 'foliate-fxl' : 'foliate-paginator',
    );
    this.renderer.setAttribute('exportparts', 'head,foot,filter');
    this.renderer.addEventListener('load', (e) => this.#onLoad(e.detail));
    this.renderer.addEventListener('relocate', (e) =>
      this.#onRelocate(e.detail),
    );
    this.renderer.addEventListener('create-overlayer', (e) =>
      e.detail.attach(this.#createOverlayer(e.detail)),
    );
    this.renderer.open(book);
    this.#root.append(this.renderer);
  }

  close() {
    try {
      this.renderer?.destroy?.();
    } catch {
      // Renderer may not have mounted an inner view yet.
    }
    this.renderer?.remove();
    this.renderer = null;
    this.#sectionProgress = null;
    this.#tocProgress = null;
    this.#pageProgress = null;
    this.#searchResults = new Map();
    this.lastLocation = null;
    this.history.clear();
  }

  goToTextStart() {
    return this.goTo(
      this.book.landmarks?.find(
        (m) => m.type.includes('bodymatter') || m.type.includes('text'),
      )?.href ?? this.book.sections.findIndex((s) => s.linear !== 'no'),
    );
  }

  async init({ lastLocation, showTextStart } = {}) {
    const resolved = lastLocation ? this.resolveNavigation(lastLocation) : null;
    if (resolved) {
      await this.renderer.goTo(resolved);
      this.history.pushState(lastLocation);
    } else if (showTextStart) {
      await this.goToTextStart();
    } else {
      this.history.pushState(0);
      await this.next();
    }
  }

  #emit(name, detail, cancelable) {
    return this.dispatchEvent(new CustomEvent(name, { detail, cancelable }));
  }

  #onRelocate({ reason, range, index, fraction, size }) {
    const progress =
      this.#sectionProgress?.getProgress(index, fraction, size) ?? {};
    const tocItem = this.#tocProgress?.getProgress(index, range);
    const pageItem = this.#pageProgress?.getProgress(index, range);
    const cfi = this.getCFI(index, range);
    this.lastLocation = { ...progress, tocItem, pageItem, cfi, range, index };
    if (reason === 'snap' || reason === 'page' || reason === 'scroll')
      this.history.replaceState(cfi);
    this.#emit('relocate', this.lastLocation);
  }

  #onLoad({ doc, index }) {
    doc.documentElement.lang ||= this.language.canonical ?? '';
    if (!this.language.isCJK)
      doc.documentElement.dir ||= this.language.direction ?? '';
    this.#handleLinks(doc, index);
    this.#emit('load', { doc, index });
  }

  #handleLinks(doc, index) {
    const { book } = this;
    const section = book.sections[index];
    doc.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      const href_ = a.getAttribute('href');
      const href = section?.resolveHref?.(href_) ?? href_;
      if (book?.isExternal?.(href))
        Promise.resolve(this.#emit('external-link', { a, href_ }, true))
          .then((x) => (x ? globalThis.open(href_, '_blank', 'noopener') : null))
          .catch(() => {});
      else
        Promise.resolve(this.#emit('link', { a, href }, true))
          .then((x) => (x ? this.goTo(href) : null))
          .catch(() => {});
    });
  }

  async addAnnotation(annotation, remove) {
    const { value } = annotation;
    if (value.startsWith(SEARCH_PREFIX)) {
      const cfi = value.replace(SEARCH_PREFIX, '');
      const resolved = await this.resolveNavigation(cfi);
      if (!resolved) return;
      const { index, anchor } = resolved;
      const obj = this.#getOverlayer(index);
      if (obj) {
        const { overlayer, doc } = obj;
        if (remove) {
          overlayer.remove(value);
          return;
        }
        const range = doc ? anchor(doc) : anchor;
        overlayer.add(value, range, this.#searchDraw, this.#searchDrawOptions);
      }
      return;
    }
    const resolved = await this.resolveNavigation(value);
    if (!resolved) return;
    const { index, anchor } = resolved;
    const obj = this.#getOverlayer(index);
    if (obj) {
      const { overlayer, doc } = obj;
      overlayer.remove(value);
      if (!remove) {
        const range = doc ? anchor(doc) : anchor;
        const draw = (func, opts) => overlayer.add(value, range, func, opts);
        this.#emit('draw-annotation', { draw, annotation, doc, range });
      }
    }
    const label = this.#tocProgress?.getProgress(index)?.label ?? '';
    return { index, label };
  }

  deleteAnnotation(annotation) {
    return this.addAnnotation(annotation, true);
  }

  #getOverlayer(index) {
    return this.renderer
      ?.getContents?.()
      .find((x) => x.index === index && x.overlayer);
  }

  #createOverlayer({ doc, index }) {
    const overlayer = new Overlayer();
    doc.addEventListener(
      'click',
      (e) => {
        const [value, range] = overlayer.hitTest(e);
        if (value && !value.startsWith(SEARCH_PREFIX)) {
          this.#emit('show-annotation', { value, index, range });
        }
      },
      false,
    );

    const list = this.#searchResults.get(index);
    if (list) for (const item of list) this.addAnnotation(item);

    this.#emit('create-overlay', { index });
    return overlayer;
  }

  getCFI(index, range) {
    const baseCFI =
      this.book.sections[index]?.cfi ?? CFI.fake.fromIndex(index);
    if (!range) return baseCFI;
    return CFI.joinIndir(baseCFI, CFI.fromRange(range));
  }

  resolveCFI(cfi) {
    if (this.book.resolveCFI) return this.book.resolveCFI(cfi);
    const parts = CFI.parse(cfi);
    const index = CFI.fake.toIndex((parts.parent ?? parts).shift());
    const anchor = (doc) => CFI.toRange(doc, parts);
    return { index, anchor };
  }

  resolveNavigation(target) {
    try {
      if (typeof target === 'number') return { index: target };
      if (target && typeof target.fraction === 'number') {
        const [index, anchor] = this.#sectionProgress.getSection(
          target.fraction,
        );
        return { index, anchor };
      }
      if (typeof target === 'string' && CFI.isCFI.test(target))
        return this.resolveCFI(target);
      return this.book.resolveHref(target);
    } catch {
      return null;
    }
  }

  async goTo(target) {
    const resolved = this.resolveNavigation(target);
    if (!resolved) return null;
    try {
      await this.renderer.goTo(resolved);
      this.history.pushState(target);
      return resolved;
    } catch {
      return null;
    }
  }

  async goToFraction(frac) {
    if (!this.#sectionProgress) return;
    const [index, anchor] = this.#sectionProgress.getSection(frac);
    await this.renderer.goTo({ index, anchor });
    this.history.pushState({ fraction: frac });
  }

  getSectionFractions() {
    return (this.#sectionProgress?.sectionFractions ?? []).map(
      (x) => x + Number.EPSILON,
    );
  }

  async prev(distance) {
    await this.renderer?.prev(distance);
  }

  async next(distance) {
    await this.renderer?.next(distance);
  }

  goLeft() {
    return this.book?.dir === 'rtl' ? this.next() : this.prev();
  }

  goRight() {
    return this.book?.dir === 'rtl' ? this.prev() : this.next();
  }

  async *#searchBook(matcher, query) {
    const { sections } = this.book;
    for (const [index, { createDocument }] of sections.entries()) {
      if (!createDocument) continue;
      const doc = await createDocument();
      const subitems = Array.from(
        matcher(doc, query),
        ({ range, excerpt }) => ({
          cfi: this.getCFI(index, range),
          excerpt,
        }),
      );
      const progress = (index + 1) / sections.length;
      yield { progress };
      if (subitems.length) yield { index, subitems };
    }
  }

  async *search(opts) {
    this.clearSearch();
    this.#searchDraw = opts.draw ?? Overlayer.outline;
    this.#searchDrawOptions = opts.drawOptions;
    const { query } = opts;
    const matcher = searchMatcher(textWalker, {
      defaultLocale: this.language,
      ...opts,
    });
    for await (const result of this.#searchBook(matcher, query)) {
      if (result.subitems) {
        const list = result.subitems.map(({ cfi }) => ({
          value: SEARCH_PREFIX + cfi,
        }));
        this.#searchResults.set(result.index, list);
        for (const item of list) this.addAnnotation(item);
        yield {
          label: this.#tocProgress?.getProgress(result.index)?.label ?? '',
          subitems: result.subitems,
        };
      } else {
        yield result;
      }
    }
    yield 'done';
  }

  clearSearch() {
    for (const list of this.#searchResults.values())
      for (const item of list) this.deleteAnnotation(item);
    this.#searchResults.clear();
  }
}

if (!customElements.get('foliate-view')) {
  customElements.define('foliate-view', View);
}
