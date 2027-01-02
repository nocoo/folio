import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  type FlatTocEntry,
  type ReaderPreferences,
  bookInlineFileUrl,
  computePdfPageScale,
  computePdfVirtualWindow,
  resolvePdfFilterClass,
} from '../viewmodels';
import type { ReaderSearchHit } from './EpubReaderEngine';

export type PdfLocationUpdate = {
  pageNum: number;
  totalPages: number;
  fraction: number;
};

export type PdfEngineHandle = {
  prev: () => void;
  next: () => void;
  goToPage: (page: number) => void;
  goToFraction: (fraction: number) => void;
  search: (
    query: string,
    onHit: (hit: ReaderSearchHit) => void,
    signal: AbortSignal,
  ) => Promise<void>;
  clearSearch: () => void;
};

type PdfReaderEngineProps = {
  bookId: string;
  fileId: string;
  initialPage?: number | null;
  prefs: ReaderPreferences;
  onReady: (info: { toc: FlatTocEntry[]; totalPages: number }) => void;
  onRelocate: (loc: PdfLocationUpdate) => void;
  onTapCenter: () => void;
  onError: (message: string) => void;
};

type PdfJsModule = typeof import('pdfjs-dist');

type PdfOutlineNode = {
  title?: string;
  dest?: string | unknown[] | null;
  items?: PdfOutlineNode[];
};

let pdfjsPromise: Promise<PdfJsModule> | null = null;
async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return mod;
    });
  }
  return pdfjsPromise;
}

async function resolveOutlineToFlatToc(
  doc: PDFDocumentProxy,
  items: PdfOutlineNode[] | null | undefined,
  depth = 0,
  prefix = 'pdf-toc',
): Promise<FlatTocEntry[]> {
  if (!items?.length) return [];
  const out: FlatTocEntry[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const id = `${prefix}-${i}`;
    let pageNumber: number | undefined;
    try {
      let dest = item.dest;
      if (typeof dest === 'string') {
        dest = await doc.getDestination(dest);
      }
      if (Array.isArray(dest) && dest[0]) {
        const idx = await doc.getPageIndex(
          dest[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0],
        );
        if (Number.isFinite(idx) && idx >= 0) pageNumber = idx + 1;
      }
    } catch {
      // Skip unresolved outline destination.
    }
    const label = String(item.title || '').trim();
    if (label && pageNumber) {
      out.push({
        id,
        label,
        href: String(pageNumber),
        depth,
        pageNumber,
      });
    }
    if (item.items?.length) {
      out.push(
        ...(await resolveOutlineToFlatToc(doc, item.items, depth + 1, id)),
      );
    }
  }
  return out;
}

function PdfPageCanvas({
  pdfDoc,
  pdfjs,
  pageNum,
  scale,
  cropMarginPct,
}: {
  pdfDoc: PDFDocumentProxy;
  pdfjs: PdfJsModule;
  pageNum: number;
  scale: number;
  cropMarginPct: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let pageProxy: PDFPageProxy | null = null;

    const renderPage = async () => {
      try {
        pageProxy = await pdfDoc.getPage(pageNum);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = pageProxy.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        renderTask = pageProxy.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) return;

        const textHost = textLayerRef.current;
        if (textHost) {
          const textContent = await pageProxy.getTextContent();
          if (cancelled || !textLayerRef.current) return;
          textHost.replaceChildren();
          const frag = document.createDocumentFragment();
          for (const rawItem of textContent.items) {
            if (!('str' in rawItem) || !rawItem.str) continue;
            const tx = pdfjs.Util.transform(
              viewport.transform,
              rawItem.transform,
            );
            const fontHeight = Math.hypot(tx[2], tx[3]);
            if (fontHeight < 2) continue;
            const span = document.createElement('span');
            span.textContent = rawItem.str;
            span.style.left = `${tx[4]}px`;
            span.style.top = `${tx[5] - fontHeight}px`;
            span.style.fontSize = `${fontHeight}px`;
            if (rawItem.width > 0) {
              const targetW = rawItem.width * scale;
              span.style.width = `${targetW}px`;
            }
            frag.appendChild(span);
          }
          textHost.appendChild(frag);
        }
      } catch {
        // Ignore RenderingCancelledException on fast scroll/zoom.
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation error.
      }
    };
  }, [pdfDoc, pdfjs, pageNum, scale]);

  const cropShift =
    cropMarginPct > 0
      ? {
          transform: `translate(-${cropMarginPct}%, -${cropMarginPct}%)`,
          width: `${100 / Math.max(0.6, 1 - (cropMarginPct * 2) / 100)}%`,
          height: `${100 / Math.max(0.6, 1 - (cropMarginPct * 2) / 100)}%`,
        }
      : undefined;

  return (
    <div className="fs-pdf-page-inner" style={cropShift}>
      <canvas ref={canvasRef} className="fs-pdf-canvas" />
      <div ref={textLayerRef} className="fs-pdf-text-layer" />
    </div>
  );
}

export const PdfReaderEngine = forwardRef<
  PdfEngineHandle,
  PdfReaderEngineProps
>(function PdfReaderEngine(
  {
    bookId,
    fileId,
    initialPage,
    prefs,
    onReady,
    onRelocate,
    onTapCenter,
    onError,
  },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [pdfjs, setPdfjs] = useState<PdfJsModule | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [baseSize, setBaseSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792,
  });
  const [viewportBox, setViewportBox] = useState<{
    width: number;
    height: number;
  }>({ width: 960, height: 760 });
  const [activePage, setActivePage] = useState(() =>
    Math.max(1, Number(initialPage || 1)),
  );
  const initialPageRef = useRef(initialPage);
  const initialScrolledRef = useRef(false);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  const callbacksRef = useRef({ onReady, onRelocate, onTapCenter, onError });
  callbacksRef.current = { onReady, onRelocate, onTapCenter, onError };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      setViewportBox({ width: el.clientWidth, height: el.clientHeight });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;
    let docInstance: PDFDocumentProxy | null = null;
    initialScrolledRef.current = false;

    const boot = async () => {
      try {
        const mod = await loadPdfJs();
        if (cancelled) return;
        setPdfjs(mod);

        loadingTask = mod.getDocument({
          url: bookInlineFileUrl(bookId, fileId),
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          disableAutoFetch: true,
          disableStream: false,
          rangeChunkSize: 65536,
          withCredentials: true,
        });

        docInstance = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        const firstPage = await docInstance.getPage(1);
        if (cancelled) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        const vp = firstPage.getViewport({ scale: 1 });
        setBaseSize({ width: vp.width || 612, height: vp.height || 792 });
        setPdfDoc(docInstance);
        setTotalPages(docInstance.numPages);

        const clampedInit = Math.max(
          1,
          Math.min(
            docInstance.numPages,
            Math.trunc(Number(initialPageRef.current || 1)),
          ),
        );
        setActivePage(clampedInit);

        let toc: FlatTocEntry[] = [];
        try {
          const outline = (await docInstance.getOutline()) as
            PdfOutlineNode[] | null;
          toc = await resolveOutlineToFlatToc(docInstance, outline);
        } catch {
          toc = [];
        }
        if (cancelled) return;
        callbacksRef.current.onReady({ toc, totalPages: docInstance.numPages });
        callbacksRef.current.onRelocate({
          pageNum: clampedInit,
          totalPages: docInstance.numPages,
          fraction:
            docInstance.numPages > 1
              ? (clampedInit - 1) / (docInstance.numPages - 1)
              : 1,
        });
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error ? err.message : 'Unable to open PDF file';
          callbacksRef.current.onError(msg);
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
      setPdfDoc(null);
      setTotalPages(0);
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [bookId, fileId]);

  const metrics = useMemo(
    () =>
      computePdfPageScale({
        containerWidth: viewportBox.width,
        containerHeight: viewportBox.height,
        pageWidth: baseSize.width,
        pageHeight: baseSize.height,
        fit: prefs.pdfFit,
        zoom: prefs.pdfZoom,
        cropMarginPct: prefs.pdfCropMargin,
      }),
    [
      viewportBox.width,
      viewportBox.height,
      baseSize.width,
      baseSize.height,
      prefs.pdfFit,
      prefs.pdfZoom,
      prefs.pdfCropMargin,
    ],
  );

  const scrollToPage = useCallback(
    (page: number, smooth = false) => {
      if (totalPages <= 0) return;
      const clamped = Math.max(1, Math.min(totalPages, Math.trunc(page)));
      setActivePage(clamped);
      const slot = slotRefs.current.get(clamped);
      if (slot) {
        slot.scrollIntoView({
          behavior: smooth ? 'smooth' : 'auto',
          block: 'start',
        });
      }
      callbacksRef.current.onRelocate({
        pageNum: clamped,
        totalPages,
        fraction: totalPages > 1 ? (clamped - 1) / (totalPages - 1) : 1,
      });
    },
    [totalPages],
  );

  useEffect(() => {
    if (!pdfDoc || totalPages <= 0 || initialScrolledRef.current) return;
    initialScrolledRef.current = true;
    const target = Math.max(
      1,
      Math.min(totalPages, Math.trunc(Number(initialPageRef.current || 1))),
    );
    if (target > 1) {
      requestAnimationFrame(() => scrollToPage(target, false));
    }
  }, [pdfDoc, totalPages, scrollToPage]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || totalPages <= 0 || typeof IntersectionObserver === 'undefined')
      return;
    const ratios = new Map<number, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const p = Number((entry.target as HTMLElement).dataset.page || 0);
          if (p > 0) ratios.set(p, entry.intersectionRatio);
        }
        let bestPage = activePageRef.current;
        let bestRatio = -1;
        for (const [p, r] of ratios) {
          if (r > bestRatio) {
            bestRatio = r;
            bestPage = p;
          }
        }
        if (bestRatio > 0 && bestPage !== activePageRef.current) {
          setActivePage(bestPage);
          callbacksRef.current.onRelocate({
            pageNum: bestPage,
            totalPages,
            fraction: totalPages > 1 ? (bestPage - 1) / (totalPages - 1) : 1,
          });
        }
      },
      { root, threshold: [0, 0.2, 0.5, 0.8] },
    );
    for (const el of slotRefs.current.values()) io.observe(el);
    return () => io.disconnect();
  }, [totalPages, metrics.displayWidth, metrics.displayHeight, prefs.pdfFit]);

  useImperativeHandle(
    ref,
    () => ({
      prev: () => {
        const step =
          prefs.pdfFit === 'spread' && viewportBox.width >= 900 ? 2 : 1;
        scrollToPage(activePageRef.current - step, true);
      },
      next: () => {
        const step =
          prefs.pdfFit === 'spread' && viewportBox.width >= 900 ? 2 : 1;
        scrollToPage(activePageRef.current + step, true);
      },
      goToPage: (page) => scrollToPage(page, true),
      goToFraction: (fraction) => {
        if (totalPages <= 0) return;
        const clamped = Math.max(0, Math.min(1, fraction));
        const page = Math.max(
          1,
          Math.min(totalPages, Math.round(clamped * (totalPages - 1)) + 1),
        );
        scrollToPage(page, false);
      },
      search: async (query, onHit, signal) => {
        if (!pdfDoc || !query.trim()) return;
        const needle = query.trim().toLowerCase();
        let hits = 0;
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (signal.aborted) break;
          const page = await pdfDoc.getPage(p);
          if (signal.aborted) break;
          const content = await page.getTextContent();
          const fullText = content.items
            .map((it) => ('str' in it ? it.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ');
          const lower = fullText.toLowerCase();
          let pos = lower.indexOf(needle);
          while (pos !== -1) {
            hits += 1;
            const preStart = Math.max(0, pos - 32);
            const postEnd = Math.min(fullText.length, pos + needle.length + 48);
            onHit({
              id: `pdf-hit-${p}-${pos}`,
              label: `Page ${p}`,
              target: p,
              pre: fullText.slice(preStart, pos),
              match: fullText.slice(pos, pos + needle.length),
              post: fullText.slice(pos + needle.length, postEnd),
            });
            if (hits >= 120) return;
            pos = lower.indexOf(needle, pos + needle.length);
          }
        }
      },
      clearSearch: () => {},
    }),
    [pdfDoc, totalPages, prefs.pdfFit, viewportBox.width, scrollToPage],
  );

  const windowPages = useMemo(
    () =>
      new Set(
        computePdfVirtualWindow(
          activePage,
          totalPages,
          prefs.pdfFit === 'spread' ? 3 : 2,
        ).pages,
      ),
    [activePage, totalPages, prefs.pdfFit],
  );

  const filterClass = resolvePdfFilterClass(prefs.theme, prefs.pdfDarkFilter);
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, i) => i + 1),
    [totalPages],
  );

  return (
    <div
      ref={scrollRef}
      className={`fs-pdf-scroll${prefs.pdfFit === 'spread' ? ' spread' : ''}`}
      data-reader-engine="pdf"
      onClick={(e) => {
        const sel = window.getSelection?.()?.toString().trim();
        if (sel) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('a, button')) return;
        callbacksRef.current.onTapCenter();
      }}
    >
      {pageNumbers.map((pageNum) => {
        const active = windowPages.has(pageNum);
        return (
          <div
            key={pageNum}
            ref={(el) => {
              if (el) slotRefs.current.set(pageNum, el);
              else slotRefs.current.delete(pageNum);
            }}
            data-page={pageNum}
            className={`fs-pdf-page-slot${filterClass !== 'none' ? ` filter-${filterClass}` : ''}`}
            style={{
              width: `${metrics.displayWidth}px`,
              height: `${metrics.displayHeight}px`,
            }}
          >
            {active && pdfDoc && pdfjs ? (
              <PdfPageCanvas
                pdfDoc={pdfDoc}
                pdfjs={pdfjs}
                pageNum={pageNum}
                scale={metrics.scale}
                cropMarginPct={prefs.pdfCropMargin}
              />
            ) : null}
            <span className="fs-pdf-page-badge">{pageNum}</span>
          </div>
        );
      })}
    </div>
  );
});
