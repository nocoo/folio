import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { Client } from '../api/client';
import {
  type FlatTocEntry,
  type ReaderPreferences,
  buildEpubStylesheet,
  epubEntryUrl,
  flattenEpubToc,
} from '../viewmodels';
import { EPUB, type EpubLoader } from '../vendor/foliate-js/epub.js';
import '../vendor/foliate-js/epub-view.js';
import type {
  FoliateRelocateDetail,
  FoliateViewElement,
} from '../vendor/foliate-js/epub-view.js';
import { FootnoteHandler } from '../vendor/foliate-js/footnotes.js';

export type ReaderSearchHit = {
  id: string;
  label: string;
  target: string | number;
  pre: string;
  match: string;
  post: string;
};

export type EpubLocationUpdate = {
  cfi: string;
  fraction: number;
  chapterLabel: string;
  tocHref: string;
  sectionIndex: number;
  sectionTotal: number;
};

export type EpubFootnotePopup = {
  title: string;
  text: string;
};

export type EpubEngineHandle = {
  prev: () => void;
  next: () => void;
  goTo: (target: string | number) => void;
  goToFraction: (fraction: number) => void;
  search: (
    query: string,
    onHit: (hit: ReaderSearchHit) => void,
    signal: AbortSignal,
  ) => Promise<void>;
  clearSearch: () => void;
};

type EpubReaderEngineProps = {
  client: Client;
  bookId: string;
  fileId: string;
  initialLocator?: string | null;
  prefs: ReaderPreferences;
  reducedMotion: boolean;
  onReady: (info: {
    toc: FlatTocEntry[];
    sectionFractions: number[];
    sectionCount: number;
  }) => void;
  onRelocate: (loc: EpubLocationUpdate) => void;
  onTapZone: (zone: 'prev' | 'next' | 'center') => void;
  onKeyCommand: (e: KeyboardEvent) => void;
  onFootnote: (note: EpubFootnotePopup) => void;
  onError: (message: string) => void;
};

function normalizeZipPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

function createServerEpubLoader(
  bookId: string,
  fileId: string,
  entries: Record<string, number>,
): EpubLoader {
  const exactMap = new Map<string, { name: string; size: number }>();
  const lowerMap = new Map<string, { name: string; size: number }>();
  for (const [name, size] of Object.entries(entries)) {
    const norm = normalizeZipPath(name);
    exactMap.set(norm, { name, size });
    lowerMap.set(norm.toLowerCase(), { name, size });
  }

  const resolve = (raw: string) => {
    const norm = normalizeZipPath(raw);
    const hit = exactMap.get(norm) || lowerMap.get(norm.toLowerCase());
    if (hit) return hit;
    try {
      const decoded = normalizeZipPath(decodeURIComponent(norm));
      return (
        exactMap.get(decoded) || lowerMap.get(decoded.toLowerCase()) || null
      );
    } catch {
      return null;
    }
  };

  const textCache = new Map<string, Promise<string | null>>();

  return {
    async loadText(uri: string) {
      const entry = resolve(uri);
      if (!entry) return null;
      const existing = textCache.get(entry.name);
      if (existing) return existing;
      const promise = fetch(epubEntryUrl(bookId, fileId, entry.name), {
        credentials: 'same-origin',
      })
        .then(async (res) => {
          if (!res.ok) return null;
          return res.text();
        })
        .catch(() => null);
      textCache.set(entry.name, promise);
      return promise;
    },
    async loadBlob(uri: string) {
      const entry = resolve(uri);
      if (!entry) return null;
      try {
        const res = await fetch(epubEntryUrl(bookId, fileId, entry.name), {
          credentials: 'same-origin',
        });
        if (!res.ok) return null;
        return await res.blob();
      } catch {
        return null;
      }
    },
    getSize(uri: string) {
      return resolve(uri)?.size ?? 0;
    },
  };
}

export const EpubReaderEngine = forwardRef<
  EpubEngineHandle,
  EpubReaderEngineProps
>(function EpubReaderEngine(
  {
    client,
    bookId,
    fileId,
    initialLocator,
    prefs,
    reducedMotion,
    onReady,
    onRelocate,
    onTapZone,
    onKeyCommand,
    onFootnote,
    onError,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FoliateViewElement | null>(null);
  const bookRef = useRef<EPUB | null>(null);
  const [ready, setReady] = useState(false);

  const initialLocatorRef = useRef(initialLocator);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const callbacksRef = useRef({
    onReady,
    onRelocate,
    onTapZone,
    onKeyCommand,
    onFootnote,
    onError,
  });
  callbacksRef.current = {
    onReady,
    onRelocate,
    onTapZone,
    onKeyCommand,
    onFootnote,
    onError,
  };

  const applyLayoutAndStyles = (
    view: FoliateViewElement | null,
    nextPrefs: ReaderPreferences,
    isReduced: boolean,
  ) => {
    const renderer = view?.renderer;
    if (!renderer) return;
    if (!view.isFixedLayout) {
      renderer.setAttribute('flow', nextPrefs.flow);
      if (isReduced) renderer.removeAttribute('animated');
      else renderer.setAttribute('animated', '');
      const narrow = typeof window !== 'undefined' && window.innerWidth < 760;
      renderer.setAttribute('gap', narrow ? '5%' : '4.5%');
      renderer.setAttribute('margin', '84px');
      renderer.setAttribute('max-inline-size', `${nextPrefs.maxInlineSize}px`);
      renderer.setAttribute('max-block-size', '1440px');
      renderer.setAttribute(
        'max-column-count',
        nextPrefs.spread === 'single' ? '1' : '2',
      );
      renderer.setStyles?.(buildEpubStylesheet(nextPrefs));
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      prev: () => {
        void viewRef.current?.goLeft();
      },
      next: () => {
        void viewRef.current?.goRight();
      },
      goTo: (target) => {
        void viewRef.current?.goTo(target);
      },
      goToFraction: (fraction) => {
        void viewRef.current?.goToFraction(
          Math.max(0, Math.min(0.9999, fraction)),
        );
      },
      search: async (query, onHit, signal) => {
        const view = viewRef.current;
        if (!view || !query.trim()) return;
        let seq = 0;
        for await (const res of view.search({ query: query.trim() })) {
          if (signal.aborted) break;
          if (res === 'done') break;
          if (res.subitems?.length) {
            const label = res.label || 'Chapter';
            for (const sub of res.subitems) {
              if (signal.aborted) break;
              seq += 1;
              onHit({
                id: `hit-${seq}`,
                label,
                target: sub.cfi,
                pre: sub.excerpt?.pre || '',
                match: sub.excerpt?.match || query,
                post: sub.excerpt?.post || '',
              });
              if (seq >= 120) return;
            }
          }
        }
      },
      clearSearch: () => {
        viewRef.current?.clearSearch();
      },
    }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    const host = hostRef.current;
    if (!host) return;

    const cleanupView = () => {
      const view = viewRef.current;
      viewRef.current = null;
      if (view) {
        try {
          view.close();
        } catch {
          // Ignore teardown errors when closed before render.
        }
        view.remove();
      }
      if (bookRef.current) {
        try {
          bookRef.current.destroy();
        } catch {
          // Ignore teardown errors.
        }
        bookRef.current = null;
      }
    };

    const boot = async () => {
      try {
        const manifest = await client.bookEpubManifest(bookId, fileId);
        if (cancelled) return;
        const loader = createServerEpubLoader(bookId, fileId, manifest.entries);
        const epub = await new EPUB(loader).init();
        if (cancelled) {
          epub.destroy();
          return;
        }
        bookRef.current = epub;
        epub.transformTarget?.addEventListener('data', (ev) => {
          const detail = (
            ev as CustomEvent<{ data: Promise<unknown>; name: string }>
          ).detail;
          if (detail) {
            detail.data = Promise.resolve(detail.data).catch(() => '');
          }
        });

        const view = document.createElement(
          'foliate-view',
        ) as FoliateViewElement;
        viewRef.current = view;
        host.replaceChildren(view);

        const footnoteHandler = new FootnoteHandler();
        footnoteHandler.addEventListener('render', (ev) => {
          const detail = (
            ev as CustomEvent<{
              view: FoliateViewElement;
              type?: string | null;
              target?: Element | null;
            }>
          ).detail;
          const text =
            detail?.target?.textContent?.replace(/\s+/g, ' ').trim() ||
            detail?.view?.renderer
              ?.getContents?.()[0]
              ?.doc?.body?.textContent?.replace(/\s+/g, ' ')
              .trim() ||
            '';
          try {
            detail?.view?.close();
          } catch {
            // Ignore temp footnote view cleanup error.
          }
          if (text) {
            callbacksRef.current.onFootnote({
              title: detail?.type ? detail.type.toUpperCase() : 'Note',
              text,
            });
          }
        });

        const prefetched = new Set<number>();

        view.addEventListener('load', (ev) => {
          const { doc, index } = (
            ev as CustomEvent<{ doc: Document; index: number }>
          ).detail;
          applyLayoutAndStyles(view, prefsRef.current, reducedRef.current);

          doc.addEventListener('keydown', (ke) => {
            callbacksRef.current.onKeyCommand(ke);
          });

          let downPos: { x: number; y: number; t: number } | null = null;
          doc.addEventListener('pointerdown', (pe) => {
            downPos = { x: pe.clientX, y: pe.clientY, t: Date.now() };
          });
          doc.addEventListener('click', (ce) => {
            const target = ce.target as Element | null;
            if (target?.closest?.('a[href], button, input, video, audio')) {
              return;
            }
            const sel = doc.defaultView?.getSelection?.()?.toString().trim();
            if (sel) return;
            if (downPos) {
              const dx = Math.abs(ce.clientX - downPos.x);
              const dy = Math.abs(ce.clientY - downPos.y);
              if (dx > 12 || dy > 12) return;
            }
            const iframeRect =
              doc.defaultView?.frameElement?.getBoundingClientRect?.();
            const hostRect = host.getBoundingClientRect();
            const xInHost = iframeRect
              ? iframeRect.left + ce.clientX - hostRect.left
              : ce.clientX;
            const ratio = hostRect.width > 0 ? xInHost / hostRect.width : 0.5;
            if (prefsRef.current.flow === 'scrolled') {
              callbacksRef.current.onTapZone('center');
              return;
            }
            if (ratio < 0.24) callbacksRef.current.onTapZone('prev');
            else if (ratio > 0.76) callbacksRef.current.onTapZone('next');
            else callbacksRef.current.onTapZone('center');
          });

          // Prefetch next linear section's XHTML silently for zero-latency page turns.
          const nextIdx = index + 1;
          if (
            nextIdx < epub.sections.length &&
            !prefetched.has(nextIdx) &&
            epub.sections[nextIdx]?.id
          ) {
            prefetched.add(nextIdx);
            void loader.loadText(epub.sections[nextIdx].id);
          }
        });

        view.addEventListener('link', (ev) => {
          const custom = ev as CustomEvent<{
            a: HTMLAnchorElement;
            href: string;
          }>;
          const handled = footnoteHandler.handle(epub, custom);
          if (handled) {
            void handled.catch(() => {
              void view.goTo(custom.detail.href);
            });
          }
        });

        view.addEventListener('relocate', (ev) => {
          const detail = (ev as CustomEvent<FoliateRelocateDetail>).detail;
          if (!detail) return;
          callbacksRef.current.onRelocate({
            cfi: detail.cfi || '',
            fraction: Number.isFinite(detail.fraction) ? detail.fraction : 0,
            chapterLabel: detail.tocItem?.label?.trim() || '',
            tocHref: detail.tocItem?.href || '',
            sectionIndex: detail.section?.current ?? detail.index ?? 0,
            sectionTotal: detail.section?.total ?? epub.sections.length,
          });
        });

        await view.open(epub);
        if (cancelled) {
          cleanupView();
          return;
        }
        applyLayoutAndStyles(view, prefsRef.current, reducedRef.current);

        const initLoc = initialLocatorRef.current;
        await view.init({
          lastLocation: initLoc || undefined,
          showTextStart: !initLoc,
        });
        if (cancelled) {
          cleanupView();
          return;
        }

        const toc = flattenEpubToc(epub.toc);
        const sectionFractions = view.getSectionFractions();
        setReady(true);
        callbacksRef.current.onReady({
          toc,
          sectionFractions,
          sectionCount: epub.sections.length,
        });
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error ? err.message : 'Unable to open EPUB file';
          callbacksRef.current.onError(msg);
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
      cleanupView();
    };
  }, [client, bookId, fileId]);

  useEffect(() => {
    applyLayoutAndStyles(viewRef.current, prefs, reducedMotion);
  }, [prefs, reducedMotion]);

  return (
    <div
      ref={hostRef}
      className={`fs-epub-host${ready ? ' ready' : ''}`}
      data-reader-engine="epub"
    />
  );
});
