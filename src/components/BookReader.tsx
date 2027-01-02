import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileText,
  Heart,
  Info,
  Keyboard,
  List,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  Type,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  Book,
  BookDetailResponse,
  BookFile,
  BookProgress,
} from '../api/types';
import {
  type FlatTocEntry,
  type PdfDarkFilterMode,
  type PdfFitMode,
  READER_SHORTCUTS,
  READER_THEMES,
  READER_THEME_LIST,
  type ReaderFlowMode,
  type ReaderFontId,
  type ReaderPreferences,
  type ReaderSpreadMode,
  type ReaderThemeId,
  clampStageValue,
  formatBookFormatLabel,
  formatBookVolumeSummary,
  formatBytes,
  formatReaderLocationLabel,
  formatReaderProgressPct,
  loadReaderPreferences,
  resolveInitialBookFile,
  saveReaderPreferences,
  shouldPersistReaderProgress,
} from '../viewmodels';
import { BookCover } from './books-ui';
import { useCurationItem } from './curation-context';
import {
  type EpubEngineHandle,
  type EpubFootnotePopup,
  type EpubLocationUpdate,
  EpubReaderEngine,
  type ReaderSearchHit,
} from './EpubReaderEngine';
import {
  type PdfEngineHandle,
  type PdfLocationUpdate,
  PdfReaderEngine,
} from './PdfReaderEngine';
import {
  BurstParticles,
  StageHelpOverlay,
  StageNotices,
  type StageNoticeItem,
  StagePopoverMenu,
  StageSegmented,
  StageSwitchRow,
  useDialogFocusTrap,
  useReducedMotion,
  useStageDockHeight,
  useStageGlassLight,
  useStageTooltips,
  useWakeLock,
} from './stage-ui';

export type BookReaderSession = {
  book: Book;
  files?: BookFile[];
  fileId?: string | null;
};

type SheetTab = 'toc' | 'search' | 'volumes' | 'info';

type FeedbackState = {
  key: number;
  icon: ReactNode;
  text: string;
};

export function BookReader({
  client,
  session,
  appDark = false,
  onProgressChange,
  onClose,
}: {
  client: Client;
  session: BookReaderSession;
  appDark?: boolean;
  onProgressChange?: (bookId: string, progress: BookProgress) => void;
  onClose: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const dockWrapRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const epubRef = useRef<EpubEngineHandle>(null);
  const pdfRef = useRef<PdfEngineHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reduced = useReducedMotion();
  useDialogFocusTrap(stageRef);
  useStageDockHeight(stageRef, dockWrapRef);
  useStageGlassLight(stageRef);
  const { tooltipNode, hideTooltip } = useStageTooltips(stageRef);

  const [detail, setDetail] = useState<BookDetailResponse | null>(() =>
    session.files?.length
      ? {
          book: session.book,
          files: session.files,
          series: {
            id: session.book.series,
            name: session.book.seriesName,
          } as BookDetailResponse['series'],
        }
      : null,
  );
  const [loadingBook, setLoadingBook] = useState(!session.files?.length);
  const [engineReady, setEngineReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeFileId, setActiveFileId] = useState<string | null>(() =>
    session.files?.length
      ? (resolveInitialBookFile(
          session.files,
          session.fileId,
          session.book.progress,
        )?.id ?? null)
      : (session.fileId ?? null),
  );

  const [prefs, setPrefs] = useState<ReaderPreferences>(() =>
    loadReaderPreferences(
      typeof localStorage !== 'undefined' ? localStorage : null,
      appDark,
    ),
  );

  useWakeLock(prefs.wakeLock);

  const updatePrefs = useCallback((patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPreferences(
        next,
        typeof localStorage !== 'undefined' ? localStorage : null,
      );
      return next;
    });
  }, []);

  const book = detail?.book ?? session.book;
  const files = useMemo(
    () => detail?.files ?? session.files ?? [],
    [detail?.files, session.files],
  );
  const activeFile = useMemo(
    () =>
      files.find((f) => f.id === activeFileId) ??
      resolveInitialBookFile(files, session.fileId, book.progress),
    [files, activeFileId, session.fileId, book.progress],
  );
  const activeFileRef = useRef(activeFile);
  activeFileRef.current = activeFile;

  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    'book',
    book.id,
    book.liked,
    book.marked,
  );
  const [likeBurst, setLikeBurst] = useState(0);
  const [markBurst, setMarkBurst] = useState(0);

  const [chromeVisible, setChromeVisible] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<SheetTab>('toc');
  const [displayAnchor, setDisplayAnchor] = useState<HTMLElement | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [footnote, setFootnote] = useState<EpubFootnotePopup | null>(null);

  const [toc, setToc] = useState<FlatTocEntry[]>([]);
  const [sectionFractions, setSectionFractions] = useState<number[]>([]);
  const [fraction, setFraction] = useState(0);
  const [chapterLabel, setChapterLabel] = useState('');
  const [activeTocHref, setActiveTocHref] = useState('');
  const [pageNum, setPageNum] = useState<number | null>(null);
  const [totalPages, setTotalPages] = useState<number | null>(null);

  const [scrubFrac, setScrubFrac] = useState<number | null>(null);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<ReaderSearchHit[]>([]);

  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [notices, setNotices] = useState<StageNoticeItem[]>([]);
  const noticeSeqRef = useRef(1);

  const latestProgressRef = useRef<{
    bookId: string;
    fileId: string;
    locator: string;
    fraction: number;
    pageNum: number | null;
    totalPages: number | null;
    label: string;
  } | null>(null);
  const lastPersistedRef = useRef<{
    locator: string;
    fraction: number;
    pageNum: number | null;
  } | null>(null);
  const lastSavedAtRef = useRef(0);

  const flashFeedback = useCallback((icon: ReactNode, text: string) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ key: Date.now() + Math.random(), icon, text });
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 920);
  }, []);

  const pushNotice = useCallback(
    (text: string, icon: ReactNode, duration = 2600) => {
      const key = noticeSeqRef.current++;
      setNotices((prev) => [...prev.slice(-2), { key, text, icon, duration }]);
      setTimeout(() => {
        setNotices((prev) => prev.filter((n) => n.key !== key));
      }, duration);
    },
    [],
  );

  const flushProgress = useCallback(
    (force = false) => {
      const snap = latestProgressRef.current;
      if (!snap) return;
      const now = Date.now();
      if (
        !force &&
        !shouldPersistReaderProgress(
          lastPersistedRef.current,
          {
            locator: snap.locator,
            fraction: snap.fraction,
            pageNum: snap.pageNum,
          },
          now,
          lastSavedAtRef.current,
        )
      ) {
        return;
      }
      lastPersistedRef.current = {
        locator: snap.locator,
        fraction: snap.fraction,
        pageNum: snap.pageNum,
      };
      lastSavedAtRef.current = now;
      void client
        .saveBookProgress(snap.bookId, snap.fileId, {
          locator: snap.locator,
          fraction: snap.fraction,
          pageNum: snap.pageNum,
          totalPages: snap.totalPages,
          label: snap.label,
        })
        .then((res) => {
          if (res.progress) onProgressChange?.(snap.bookId, res.progress);
        })
        .catch(() => {
          // Best-effort background progress persistence.
        });
    },
    [client, onProgressChange],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingBook(true);
    void client
      .book(session.book.id)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setActiveFileId((prev) => {
          if (prev && res.files.some((f) => f.id === prev)) return prev;
          return (
            resolveInitialBookFile(res.files, session.fileId, res.book.progress)
              ?.id ?? null
          );
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load book details',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBook(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, session.book.id, session.fileId]);

  useEffect(() => {
    setEngineReady(false);
    setErrorMsg(null);
    setToc([]);
    setSectionFractions([]);
    setFootnote(null);
    setSearchHits([]);
    setSearchQuery('');
    searchAbortRef.current?.abort();
    lastPersistedRef.current = null;
    latestProgressRef.current = null;
    const current = activeFileRef.current;
    if (current?.progress) {
      setFraction(current.progress.fraction || 0);
      setPageNum(current.progress.pageNum ?? null);
      setTotalPages(current.progress.totalPages ?? null);
      setChapterLabel(current.progress.label || '');
    } else {
      setFraction(0);
      setPageNum(null);
      setTotalPages(null);
      setChapterLabel('');
    }
  }, [activeFile?.id]);

  useEffect(() => {
    const onPageHide = () => flushProgress(true);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      flushProgress(true);
      searchAbortRef.current?.abort();
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [flushProgress]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const handleClose = useCallback(() => {
    flushProgress(true);
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    }
    onClose();
  }, [flushProgress, onClose]);

  const handlePrev = useCallback(() => {
    setFootnote(null);
    if (activeFile?.format === 'epub') epubRef.current?.prev();
    else if (activeFile?.format === 'pdf') pdfRef.current?.prev();
  }, [activeFile?.format]);

  const handleNext = useCallback(() => {
    setFootnote(null);
    if (activeFile?.format === 'epub') epubRef.current?.next();
    else if (activeFile?.format === 'pdf') pdfRef.current?.next();
  }, [activeFile?.format]);

  const handleScrubTo = useCallback(
    (frac: number) => {
      const clamped = clampStageValue(frac, 0, 1);
      setFraction(clamped);
      if (activeFile?.format === 'epub') epubRef.current?.goToFraction(clamped);
      else if (activeFile?.format === 'pdf')
        pdfRef.current?.goToFraction(clamped);
    },
    [activeFile?.format],
  );

  const handleAdjustScale = useCallback(
    (delta: number) => {
      if (activeFile?.format === 'pdf') {
        const nextZoom =
          Math.round(
            clampStageValue(prefs.pdfZoom + delta * 0.15, 0.5, 2.5) * 20,
          ) / 20;
        updatePrefs({ pdfZoom: nextZoom });
        flashFeedback(
          <SlidersHorizontal size={16} strokeWidth={1.7} />,
          `${Math.round(nextZoom * 100)}%`,
        );
      } else {
        const nextSize = clampStageValue(prefs.fontSize + delta, 13, 30);
        updatePrefs({ fontSize: nextSize });
        flashFeedback(<Type size={16} strokeWidth={1.7} />, `${nextSize} px`);
      }
    },
    [
      activeFile?.format,
      prefs.pdfZoom,
      prefs.fontSize,
      updatePrefs,
      flashFeedback,
    ],
  );

  const handleResetScale = useCallback(() => {
    if (activeFile?.format === 'pdf') {
      updatePrefs({ pdfZoom: 1, pdfCropMargin: 0 });
      flashFeedback(<RotateCcw size={16} strokeWidth={1.7} />, '100%');
    } else {
      updatePrefs({ fontSize: 18, lineHeight: 1.75 });
      flashFeedback(<Type size={16} strokeWidth={1.7} />, '18 px');
    }
  }, [activeFile?.format, updatePrefs, flashFeedback]);

  const cycleTheme = useCallback(() => {
    const idx = READER_THEME_LIST.findIndex((t) => t.id === prefs.theme);
    const next = READER_THEME_LIST[(idx + 1) % READER_THEME_LIST.length];
    updatePrefs({ theme: next.id });
    flashFeedback(
      next.isDark ? (
        <Moon size={16} strokeWidth={1.7} />
      ) : (
        <Sun size={16} strokeWidth={1.7} />
      ),
      next.label,
    );
  }, [prefs.theme, updatePrefs, flashFeedback]);

  const openSheet = useCallback((tab: SheetTab) => {
    setDisplayAnchor(null);
    setChromeVisible(true);
    setSheetTab(tab);
    setSheetOpen(true);
    if (tab === 'search') {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, []);

  const handleLikeToggle = useCallback(() => {
    const willLike = !liked;
    toggleLike();
    if (willLike) setLikeBurst((k) => k + 1);
    flashFeedback(
      <Heart
        size={16}
        strokeWidth={1.75}
        fill={willLike ? 'currentColor' : 'none'}
      />,
      willLike ? 'Added to Favorites' : 'Removed from Favorites',
    );
  }, [liked, toggleLike, flashFeedback]);

  const handleMarkToggle = useCallback(() => {
    const willMark = !marked;
    toggleMark();
    if (willMark) setMarkBurst((k) => k + 1);
    flashFeedback(
      <Bookmark
        size={16}
        strokeWidth={1.75}
        fill={willMark ? 'currentColor' : 'none'}
      />,
      willMark ? 'Bookmarked' : 'Removed Bookmark',
    );
  }, [marked, toggleMark, flashFeedback]);

  const handleKeyCommand = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (inInput) {
        if (e.key === 'Escape') {
          e.preventDefault();
          (target as HTMLElement).blur();
          setSheetOpen(false);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (helpOpen) setHelpOpen(false);
        else if (footnote) setFootnote(null);
        else if (displayAnchor) setDisplayAnchor(null);
        else if (sheetOpen) setSheetOpen(false);
        else handleClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key) {
        case 'ArrowLeft':
        case 'PageUp':
          e.preventDefault();
          handlePrev();
          break;
        case 'ArrowRight':
        case 'PageDown':
          e.preventDefault();
          handleNext();
          break;
        case ' ':
          e.preventDefault();
          if (e.shiftKey) handlePrev();
          else handleNext();
          break;
        case '+':
        case '=':
          e.preventDefault();
          handleAdjustScale(1);
          break;
        case '-':
        case '_':
          e.preventDefault();
          handleAdjustScale(-1);
          break;
        case '0':
          e.preventDefault();
          handleResetScale();
          break;
        case 't':
        case 'T':
          e.preventDefault();
          if (sheetOpen && sheetTab === 'toc') setSheetOpen(false);
          else openSheet('toc');
          break;
        case '/':
          e.preventDefault();
          openSheet('search');
          break;
        case 'i':
        case 'I':
          e.preventDefault();
          if (sheetOpen && sheetTab === 'info') setSheetOpen(false);
          else openSheet('info');
          break;
        case 'a':
        case 'A':
          e.preventDefault();
          setChromeVisible(true);
          if (displayAnchor) {
            setDisplayAnchor(null);
          } else {
            const btn = stageRef.current?.querySelector<HTMLElement>(
              '[data-reader-display-btn]',
            );
            if (btn) setDisplayAnchor(btn);
          }
          break;
        case 'l':
        case 'L':
          e.preventDefault();
          handleLikeToggle();
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          handleMarkToggle();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          toggleFullscreen();
          break;
        case '?':
          e.preventDefault();
          setHelpOpen((v) => !v);
          break;
      }
    },
    [
      helpOpen,
      footnote,
      displayAnchor,
      sheetOpen,
      sheetTab,
      handleClose,
      handlePrev,
      handleNext,
      handleAdjustScale,
      handleResetScale,
      openSheet,
      handleLikeToggle,
      handleMarkToggle,
      toggleFullscreen,
    ],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyCommand);
    return () => window.removeEventListener('keydown', handleKeyCommand);
  }, [handleKeyCommand]);

  const handleEpubRelocate = useCallback(
    (loc: EpubLocationUpdate) => {
      setFraction(loc.fraction);
      setChapterLabel(loc.chapterLabel);
      setActiveTocHref(loc.tocHref);
      setPageNum(loc.sectionIndex + 1);
      setTotalPages(loc.sectionTotal);
      if (activeFile) {
        latestProgressRef.current = {
          bookId: book.id,
          fileId: activeFile.id,
          locator: loc.cfi,
          fraction: loc.fraction,
          pageNum: loc.sectionIndex + 1,
          totalPages: loc.sectionTotal,
          label: loc.chapterLabel,
        };
        flushProgress(false);
      }
    },
    [activeFile, book.id, flushProgress],
  );

  const handlePdfRelocate = useCallback(
    (loc: PdfLocationUpdate) => {
      setFraction(loc.fraction);
      setPageNum(loc.pageNum);
      setTotalPages(loc.totalPages);
      setChapterLabel(`Page ${loc.pageNum} / ${loc.totalPages}`);
      if (activeFile) {
        latestProgressRef.current = {
          bookId: book.id,
          fileId: activeFile.id,
          locator: `page:${loc.pageNum}`,
          fraction: loc.fraction,
          pageNum: loc.pageNum,
          totalPages: loc.totalPages,
          label: `Page ${loc.pageNum} / ${loc.totalPages}`,
        };
        flushProgress(false);
      }
    },
    [activeFile, book.id, flushProgress],
  );

  const runSearch = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      searchAbortRef.current?.abort();
      if (!q) {
        setSearchHits([]);
        setSearching(false);
        epubRef.current?.clearSearch();
        pdfRef.current?.clearSearch();
        return;
      }
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setSearchHits([]);
      setSearching(true);
      try {
        const pushHit = (hit: ReaderSearchHit) => {
          if (!ctrl.signal.aborted) {
            setSearchHits((prev) => [...prev, hit]);
          }
        };
        if (activeFile?.format === 'epub') {
          await epubRef.current?.search(q, pushHit, ctrl.signal);
        } else if (activeFile?.format === 'pdf') {
          await pdfRef.current?.search(q, pushHit, ctrl.signal);
        }
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    },
    [activeFile?.format],
  );

  const handleSelectVolume = useCallback(
    (nextFile: BookFile) => {
      if (nextFile.id === activeFile?.id) return;
      flushProgress(true);
      setActiveFileId(nextFile.id);
      if (window.innerWidth < 760) setSheetOpen(false);
      pushNotice(
        `Switched to ${nextFile.title || nextFile.filename}`,
        <BookOpen size={15} strokeWidth={1.7} />,
      );
    },
    [activeFile?.id, flushProgress, pushNotice],
  );

  const updateRailFractionFromEvent = useCallback((clientX: number) => {
    const rail = railRef.current;
    if (!rail) return 0;
    const r = rail.getBoundingClientRect();
    if (r.width <= 0) return 0;
    return clampStageValue((clientX - r.left) / r.width, 0, 1);
  }, []);

  const theme = READER_THEMES[prefs.theme] || READER_THEMES.paper;
  const chromePinned =
    sheetOpen ||
    Boolean(displayAnchor) ||
    helpOpen ||
    Boolean(errorMsg) ||
    !engineReady;
  const isIdle = !chromeVisible && !chromePinned;
  const displayedFraction = scrubFrac ?? fraction;
  const locationText = formatReaderLocationLabel(
    activeFile?.format ?? book.primaryFormat,
    {
      fraction: displayedFraction,
      pageNum,
      totalPages,
      chapterLabel,
    },
  );

  const stageClass = [
    'folio-stage',
    'reader',
    theme.isDark ? 'reader-dark' : 'reader-light',
    `reader-theme-${theme.id}`,
    isIdle ? 'idle' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const stageStyle = {
    '--reader-bg': theme.bg,
    '--reader-fg': theme.fg,
    '--reader-muted': theme.muted,
    '--reader-link': theme.link,
  } as CSSProperties;

  const sheetTabOptions = useMemo((): readonly [SheetTab, string][] => {
    const opts: [SheetTab, string][] = [
      ['toc', 'Contents'],
      ['search', 'Search'],
    ];
    if (files.length > 1) opts.push(['volumes', `Vols (${files.length})`]);
    opts.push(['info', 'Info']);
    return opts;
  }, [files.length]);

  const initialEpubLocator =
    activeFile?.format === 'epub' ? activeFile.progress?.locator || null : null;
  const initialPdfPage =
    activeFile?.format === 'pdf' ? activeFile.progress?.pageNum || 1 : null;

  return (
    <div
      ref={stageRef}
      className={stageClass}
      style={stageStyle}
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${book.title}`}
      tabIndex={-1}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        const nearTop = e.clientY <= 84;
        const nearBottom = e.clientY >= window.innerHeight - 104;
        if (nearTop || nearBottom) {
          if (!chromeVisible) setChromeVisible(true);
        }
      }}
    >
      {/* Main reading canvas */}
      <div className="fs-reader-viewport">
        {activeFile?.format === 'epub' && (
          <EpubReaderEngine
            key={`${book.id}:${activeFile.id}`}
            ref={epubRef}
            client={client}
            bookId={book.id}
            fileId={activeFile.id}
            initialLocator={initialEpubLocator}
            prefs={prefs}
            reducedMotion={reduced}
            onReady={({ toc: nextToc, sectionFractions: fracs }) => {
              setToc(nextToc);
              setSectionFractions(fracs);
              setEngineReady(true);
            }}
            onRelocate={handleEpubRelocate}
            onTapZone={(zone) => {
              if (zone === 'prev') {
                setChromeVisible(false);
                handlePrev();
              } else if (zone === 'next') {
                setChromeVisible(false);
                handleNext();
              } else {
                setFootnote(null);
                setDisplayAnchor(null);
                setChromeVisible((v) => !v);
              }
            }}
            onKeyCommand={handleKeyCommand}
            onFootnote={(note) => setFootnote(note)}
            onError={(msg) => {
              setErrorMsg(msg);
              setEngineReady(true);
            }}
          />
        )}

        {activeFile?.format === 'pdf' && (
          <PdfReaderEngine
            key={`${book.id}:${activeFile.id}`}
            ref={pdfRef}
            bookId={book.id}
            fileId={activeFile.id}
            initialPage={initialPdfPage}
            prefs={prefs}
            onReady={({ toc: nextToc, totalPages: count }) => {
              setToc(nextToc);
              setTotalPages(count);
              setEngineReady(true);
            }}
            onRelocate={handlePdfRelocate}
            onTapCenter={() => {
              setDisplayAnchor(null);
              setChromeVisible((v) => !v);
            }}
            onError={(msg) => {
              setErrorMsg(msg);
              setEngineReady(true);
            }}
          />
        )}
      </div>

      {/* Subtle idle reading footer */}
      <div className="fs-reader-statusline" aria-hidden="true">
        <span>{chapterLabel || activeFile?.title || book.title}</span>
        <span>{formatReaderProgressPct(displayedFraction)}</span>
      </div>

      {/* Side edge prev / next arrows matching LightboxView */}
      <div className="fs-edge prev">
        <button
          type="button"
          className="fs-btn fs-glass"
          aria-label="Previous page"
          data-tip="Previous page"
          data-kbd="←"
          onClick={handlePrev}
        >
          <ChevronLeft strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <div className="fs-edge next">
        <button
          type="button"
          className="fs-btn fs-glass"
          aria-label="Next page"
          data-tip="Next page"
          data-kbd="→"
          onClick={handleNext}
        >
          <ChevronRight strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {(loadingBook || (!engineReady && !errorMsg)) && (
        <div className="fs-reader-skeleton" aria-hidden="true">
          <i className="h" />
          <i />
          <i style={{ width: '94%' }} />
          <i style={{ width: '88%' }} />
          <i className="gap" style={{ width: '62%' }} />
          <i />
          <i style={{ width: '91%' }} />
          <i style={{ width: '96%' }} />
          <i style={{ width: '74%' }} />
        </div>
      )}

      {/* Center loading / error / transient feedback layer */}
      <div className="fs-center">
        {(loadingBook || (!engineReady && !errorMsg)) && (
          <div
            className="fs-spin fs-glass"
            role="status"
            aria-label={`Opening ${activeFile?.title || book.title}`}
          >
            <div className="arc" />
            <span>Opening {activeFile?.title || book.title}…</span>
          </div>
        )}

        {errorMsg && (
          <div className="fs-reader-state fs-glass strong" role="alert">
            <strong>Unable to open book</strong>
            <p>{errorMsg}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              {activeFile && (
                <a
                  className="fs-pill-btn solid"
                  href={activeFile.downloadUrl}
                  download={activeFile.filename}
                >
                  <Download size={14} strokeWidth={1.7} aria-hidden="true" />
                  Download file
                </a>
              )}
              <button
                type="button"
                className="fs-pill-btn"
                onClick={handleClose}
              >
                Close
              </button>
            </div>
          </div>
        )}

        {feedback && !errorMsg && (
          <div
            key={feedback.key}
            className="fs-feedback fs-glass strong"
            role="status"
            aria-live="polite"
          >
            {feedback.icon}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      <StageNotices
        notices={notices}
        onDismiss={(key) =>
          setNotices((prev) => prev.filter((n) => n.key !== key))
        }
      />

      {/* Topbar chrome */}
      <header className="fs-topbar fs-chrome hides">
        <div className="fs-top-left">
          <button
            type="button"
            className="fs-btn fs-back fs-glass"
            aria-label="Close reader"
            data-tip="Close reader"
            data-kbd="Esc"
            onClick={handleClose}
          >
            <ChevronLeft strokeWidth={1.9} aria-hidden="true" />
          </button>

          <div className="fs-title-cap fs-glass">
            <div className="t1">
              <strong>{book.title}</strong>
              <span className="fs-chip">
                {formatBookFormatLabel(
                  activeFile?.format ?? book.primaryFormat,
                )}
              </span>
            </div>
            <div className="t2">
              <span className="fs-swap" key={chapterLabel || activeFile?.id}>
                {chapterLabel ||
                  (files.length > 1 && activeFile
                    ? activeFile.title
                    : book.author || book.category)}
              </span>
              {files.length > 1 && activeFile && (
                <>
                  <i className="dot" aria-hidden="true" />
                  <span>
                    Vol {activeFile.idx + 1}/{files.length}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="fs-top-right">
          <div className="fs-group fs-glass">
            <button
              type="button"
              className={`fs-btn like${liked ? ' on pop' : ''}`}
              aria-label={liked ? 'Remove from favorites' : 'Add to favorites'}
              aria-pressed={liked}
              data-tip={liked ? 'Favorited' : 'Favorite'}
              data-kbd="L"
              onClick={handleLikeToggle}
            >
              <Heart
                strokeWidth={1.8}
                fill={liked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <BurstParticles activeKey={likeBurst} />
            </button>

            <button
              type="button"
              className={`fs-btn mark${marked ? ' on pop' : ''}`}
              aria-label={marked ? 'Remove bookmark' : 'Bookmark book'}
              aria-pressed={marked}
              data-tip={marked ? 'Bookmarked' : 'Bookmark'}
              data-kbd="M"
              onClick={handleMarkToggle}
            >
              <Bookmark
                strokeWidth={1.8}
                fill={marked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <BurstParticles activeKey={markBurst} />
            </button>

            <span className="fs-sep" aria-hidden="true" />

            <button
              type="button"
              className={`fs-btn${sheetOpen && sheetTab === 'toc' ? ' on' : ''}`}
              aria-label="Table of contents"
              data-tip="Contents"
              data-kbd="T"
              onClick={() =>
                sheetOpen && sheetTab === 'toc'
                  ? setSheetOpen(false)
                  : openSheet('toc')
              }
            >
              <List strokeWidth={1.8} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={`fs-btn desk${sheetOpen && sheetTab === 'search' ? ' on' : ''}`}
              aria-label="Search in book"
              data-tip="Search in book"
              data-kbd="/"
              onClick={() =>
                sheetOpen && sheetTab === 'search'
                  ? setSheetOpen(false)
                  : openSheet('search')
              }
            >
              <Search strokeWidth={1.8} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={`fs-btn${sheetOpen && sheetTab === 'info' ? ' on' : ''}`}
              aria-label="Book info"
              data-tip="Book info"
              onClick={() =>
                sheetOpen && sheetTab === 'info'
                  ? setSheetOpen(false)
                  : openSheet('info')
              }
            >
              <Info strokeWidth={1.8} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="fs-btn desk"
              aria-label="Keyboard shortcuts"
              data-tip="Shortcuts"
              data-kbd="?"
              onClick={() => setHelpOpen(true)}
            >
              <Keyboard strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Footnote floating popup */}
      {footnote && (
        <aside
          className="fs-footnote-card fs-glass strong"
          role="dialog"
          aria-label="Footnote"
        >
          <div className="fs-footnote-head">
            <span>{footnote.title}</span>
            <button
              type="button"
              className="fs-btn"
              style={
                {
                  '--fs-ctrl': '28px',
                  '--fs-icon': '14px',
                } as CSSProperties
              }
              aria-label="Close footnote"
              onClick={() => setFootnote(null)}
            >
              <X size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <div className="fs-footnote-body">{footnote.text}</div>
        </aside>
      )}

      {/* Right glass sheet: TOC, Search, Volumes, Info */}
      {sheetOpen && (
        <aside
          className="fs-sheet fs-glass strong"
          aria-label="Reader navigation"
        >
          <div className="fs-sheet-head">
            <div>
              <h2>{book.title}</h2>
              <p className="sub">
                {book.author || book.category} · {locationText}
              </p>
            </div>
            <button
              type="button"
              className="fs-btn"
              aria-label="Close panel"
              onClick={() => setSheetOpen(false)}
            >
              <X size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          <div className="fs-reader-sheet-tabs">
            <StageSegmented
              label="Reader panel"
              options={sheetTabOptions}
              value={sheetTab}
              onChange={(tab) => {
                setSheetTab(tab);
                if (tab === 'search') {
                  requestAnimationFrame(() => searchInputRef.current?.focus());
                }
              }}
            />
          </div>

          {sheetTab === 'toc' &&
            (toc.length > 0 ? (
              <ul className="fs-toc-list">
                {toc.map((entry) => {
                  const isActive =
                    activeFile?.format === 'pdf'
                      ? entry.pageNumber === pageNum
                      : Boolean(activeTocHref && entry.href === activeTocHref);
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className={`fs-toc-btn${isActive ? ' active' : ''}`}
                        style={{ paddingLeft: `${10 + entry.depth * 14}px` }}
                        onClick={() => {
                          if (
                            activeFile?.format === 'pdf' &&
                            entry.pageNumber
                          ) {
                            pdfRef.current?.goToPage(entry.pageNumber);
                          } else if (entry.href) {
                            epubRef.current?.goTo(entry.href);
                          }
                          if (window.innerWidth < 760) setSheetOpen(false);
                        }}
                      >
                        <span>{entry.label}</span>
                        {entry.pageNumber && (
                          <span className="meta">p.{entry.pageNumber}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="fs-menu-note">
                No table of contents metadata found in this file.
              </p>
            ))}

          {sheetTab === 'search' && (
            <div>
              <form
                className="fs-reader-search-box"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(searchQuery);
                }}
              >
                <input
                  ref={searchInputRef}
                  type="search"
                  className="fs-reader-search-input"
                  placeholder="Find text in book…"
                  aria-label="Search text in book"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <button type="submit" className="fs-pill-btn solid">
                  Find
                </button>
              </form>
              {searching && <p className="fs-menu-note">Searching book…</p>}
              {!searching && searchQuery.trim() && searchHits.length === 0 && (
                <p className="fs-menu-note">No matches found.</p>
              )}
              <div className="fs-toc-list">
                {searchHits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    className="fs-search-hit"
                    onClick={() => {
                      if (
                        activeFile?.format === 'pdf' &&
                        typeof hit.target === 'number'
                      ) {
                        pdfRef.current?.goToPage(hit.target);
                      } else {
                        epubRef.current?.goTo(hit.target);
                      }
                      if (window.innerWidth < 760) setSheetOpen(false);
                    }}
                  >
                    <small>{hit.label}</small>
                    <span>
                      {hit.pre}
                      <mark>{hit.match}</mark>
                      {hit.post}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {sheetTab === 'volumes' && (
            <ul className="fs-toc-list">
              {files.map((f) => {
                const isCurrent = f.id === activeFile?.id;
                const pct = f.progress
                  ? formatReaderProgressPct(f.progress.fraction)
                  : null;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      className={`fs-toc-btn${isCurrent ? ' active' : ''}`}
                      onClick={() => handleSelectVolume(f)}
                    >
                      <span>{f.title || f.filename}</span>
                      <span className="meta">
                        {pct ? `${pct} · ` : ''}
                        {formatBookFormatLabel(f.format)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {sheetTab === 'info' && (
            <div className="fs-reader-info">
              <div className="fs-reader-info-hero">
                <div className="fs-reader-info-cover">
                  <BookCover book={book} size="card" />
                </div>
                <div className="fs-reader-info-head">
                  <strong>{book.title}</strong>
                  {book.opfTitle && book.opfTitle !== book.title && (
                    <span className="opf-sub">{book.opfTitle}</span>
                  )}
                  <span className="meta-line">
                    {book.author || book.category}
                  </span>
                </div>
              </div>

              <dl>
                <dt>Category</dt>
                <dd>{book.category}</dd>
                {book.author && (
                  <>
                    <dt>Author</dt>
                    <dd>{book.author}</dd>
                  </>
                )}
                {book.publisher && (
                  <>
                    <dt>Publisher</dt>
                    <dd>{book.publisher}</dd>
                  </>
                )}
                {book.language && (
                  <>
                    <dt>Language</dt>
                    <dd>{book.language.toUpperCase()}</dd>
                  </>
                )}
                <dt>Format</dt>
                <dd>
                  {book.formats.map(formatBookFormatLabel).join(' / ')} ·{' '}
                  {formatBookVolumeSummary(book)}
                </dd>
                <dt>Size</dt>
                <dd>{formatBytes(book.sizeBytes)}</dd>
                <dt>Progress</dt>
                <dd>{locationText}</dd>
              </dl>

              {files.length > 0 && (
                <div className="fs-reader-info-files">
                  <div className="fs-reader-info-files-head">
                    Files ({files.length})
                  </div>
                  <ul className="fs-reader-files-list">
                    {files.map((f) => {
                      const isCurrent = f.id === activeFile?.id;
                      return (
                        <li
                          key={f.id}
                          className={`fs-reader-file-item${isCurrent ? ' active' : ''}`}
                        >
                          <button
                            type="button"
                            className="fs-reader-file-main"
                            onClick={() => handleSelectVolume(f)}
                            disabled={isCurrent}
                          >
                            <span className="name" title={f.filename}>
                              {f.filename}
                            </span>
                            <span className="sub">
                              {formatBookFormatLabel(f.format)} ·{' '}
                              {formatBytes(f.sizeBytes)}
                              {f.progress && f.progress.fraction > 0
                                ? ` · ${formatReaderProgressPct(f.progress.fraction)}`
                                : ''}
                            </span>
                          </button>
                          <a
                            className="fs-btn"
                            style={
                              {
                                '--fs-ctrl': '32px',
                                '--fs-icon': '15px',
                              } as CSSProperties
                            }
                            href={f.downloadUrl}
                            download={f.filename}
                            aria-label={`Download ${f.filename}`}
                            data-tip="Download"
                          >
                            <Download strokeWidth={1.8} aria-hidden="true" />
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="actions">
                <button
                  type="button"
                  className={`fs-pill-btn${liked ? ' solid' : ''}`}
                  onClick={handleLikeToggle}
                >
                  <Heart
                    size={13}
                    strokeWidth={1.8}
                    fill={liked ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  {liked ? 'Favorited' : 'Favorite'}
                </button>
                <button
                  type="button"
                  className={`fs-pill-btn${marked ? ' solid' : ''}`}
                  onClick={handleMarkToggle}
                >
                  <Bookmark
                    size={13}
                    strokeWidth={1.8}
                    fill={marked ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  {marked ? 'Bookmarked' : 'Bookmark'}
                </button>
                {activeFile && (
                  <a
                    className="fs-pill-btn"
                    href={activeFile.downloadUrl}
                    download={activeFile.filename}
                  >
                    <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                    Download
                  </a>
                )}
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Typography & Display Popover Menu */}
      <StagePopoverMenu
        anchorEl={displayAnchor}
        label="Typography and display settings"
        onClose={() => setDisplayAnchor(null)}
      >
        <div className="fs-menu-label">
          <span>Paper theme</span>
          <span>{theme.label}</span>
        </div>
        <div className="fs-theme-swatches" role="group" aria-label="Theme">
          {READER_THEME_LIST.map((t) => (
            <button
              key={t.id}
              type="button"
              className="fs-theme-swatch"
              aria-pressed={prefs.theme === t.id}
              onClick={() => updatePrefs({ theme: t.id as ReaderThemeId })}
            >
              <span
                className="fs-theme-dot"
                style={{ background: t.bg }}
                aria-hidden="true"
              />
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {activeFile?.format === 'epub' ? (
          <>
            <div className="fs-menu-label">
              <span>Font size</span>
              <span>{prefs.fontSize} px</span>
            </div>
            <div className="fs-stepper">
              <button
                type="button"
                className="fs-btn"
                aria-label="Decrease font size"
                onClick={() => handleAdjustScale(-1)}
              >
                <Minus strokeWidth={1.8} aria-hidden="true" />
              </button>
              <output>{prefs.fontSize} px</output>
              <button
                type="button"
                className="fs-btn"
                aria-label="Increase font size"
                onClick={() => handleAdjustScale(1)}
              >
                <Plus strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="fs-btn"
                aria-label="Reset font size"
                onClick={handleResetScale}
              >
                <RotateCcw strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <div className="fs-menu-label">
              <span>Typeface</span>
            </div>
            <StageSegmented<ReaderFontId>
              label="Typeface"
              value={prefs.fontFamily}
              options={[
                ['serif', 'Serif'],
                ['sans', 'Sans'],
                ['publisher', 'Book'],
              ]}
              onChange={(fontFamily) => updatePrefs({ fontFamily })}
            />

            <div className="fs-menu-label">
              <span>Line spacing</span>
              <span>{prefs.lineHeight.toFixed(2)}</span>
            </div>
            <StageSegmented<number>
              label="Line spacing"
              value={prefs.lineHeight}
              options={[
                [1.5, 'Tight'],
                [1.75, 'Normal'],
                [2.0, 'Airy'],
              ]}
              onChange={(lineHeight) => updatePrefs({ lineHeight })}
            />

            <div className="fs-menu-label">
              <span>Reading flow</span>
            </div>
            <StageSegmented<ReaderFlowMode>
              label="Reading flow"
              value={prefs.flow}
              options={[
                ['paginated', 'Paginated'],
                ['scrolled', 'Scroll'],
              ]}
              onChange={(flow) => updatePrefs({ flow })}
            />

            {prefs.flow === 'paginated' && (
              <>
                <div className="fs-menu-label">
                  <span>Columns</span>
                </div>
                <StageSegmented<ReaderSpreadMode>
                  label="Columns"
                  value={prefs.spread}
                  options={[
                    ['auto', 'Auto spread'],
                    ['single', 'Single page'],
                  ]}
                  onChange={(spread) => updatePrefs({ spread })}
                />
              </>
            )}

            <div className="fs-menu-sep" />
            <StageSwitchRow
              label="Justify paragraphs"
              checked={prefs.justify}
              onChange={(justify) => updatePrefs({ justify })}
            />
          </>
        ) : (
          <>
            <div className="fs-menu-label">
              <span>Zoom</span>
              <span>{Math.round(prefs.pdfZoom * 100)}%</span>
            </div>
            <div className="fs-stepper">
              <button
                type="button"
                className="fs-btn"
                aria-label="Zoom out"
                onClick={() => handleAdjustScale(-1)}
              >
                <Minus strokeWidth={1.8} aria-hidden="true" />
              </button>
              <output>{Math.round(prefs.pdfZoom * 100)}%</output>
              <button
                type="button"
                className="fs-btn"
                aria-label="Zoom in"
                onClick={() => handleAdjustScale(1)}
              >
                <Plus strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="fs-btn"
                aria-label="Reset zoom"
                onClick={handleResetScale}
              >
                <RotateCcw strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <div className="fs-menu-label">
              <span>Page layout</span>
            </div>
            <StageSegmented<PdfFitMode>
              label="Page layout"
              value={prefs.pdfFit}
              options={[
                ['width', 'Width'],
                ['page', 'Page'],
                ['spread', 'Spread'],
              ]}
              onChange={(pdfFit) => updatePrefs({ pdfFit })}
            />

            <div className="fs-menu-label">
              <span>Trim margins</span>
              <span>{prefs.pdfCropMargin}%</span>
            </div>
            <StageSegmented<number>
              label="Trim margins"
              value={prefs.pdfCropMargin}
              options={[
                [0, '0%'],
                [6, '6%'],
                [12, '12%'],
              ]}
              onChange={(pdfCropMargin) => updatePrefs({ pdfCropMargin })}
            />

            <div className="fs-menu-label">
              <span>Color tone</span>
            </div>
            <StageSegmented<PdfDarkFilterMode>
              label="PDF color tone"
              value={prefs.pdfDarkFilter}
              options={[
                ['auto', 'Auto'],
                ['invert', 'Invert'],
                ['none', 'Original'],
              ]}
              onChange={(pdfDarkFilter) => updatePrefs({ pdfDarkFilter })}
            />
          </>
        )}

        <div className="fs-menu-sep" />
        <StageSwitchRow
          label="Keep screen awake"
          checked={prefs.wakeLock}
          onChange={(wakeLock) => updatePrefs({ wakeLock })}
        />
      </StagePopoverMenu>

      {/* Bottom capsule dock matching LightboxView & CinemaPlayer */}
      <div ref={dockWrapRef} className="fs-dock-wrap fs-chrome hides">
        <div className="fs-dock fs-vdock fs-glass strong fs-reader-dock">
          <div className="d-rail fs-rail-row">
            <span className="fs-time-pill fs-num">
              {formatReaderProgressPct(displayedFraction)}
            </span>

            <div
              ref={railRef}
              className={`fs-rail${scrubFrac !== null ? ' dragging' : ''}`}
              role="slider"
              tabIndex={0}
              aria-label="Reading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(displayedFraction * 100)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const frac = updateRailFractionFromEvent(e.clientX);
                setScrubFrac(frac);
              }}
              onPointerMove={(e) => {
                const frac = updateRailFractionFromEvent(e.clientX);
                setHoverFrac(frac);
                if (scrubFrac !== null) setScrubFrac(frac);
              }}
              onPointerUp={(e) => {
                if (scrubFrac !== null) {
                  const frac = updateRailFractionFromEvent(e.clientX);
                  setScrubFrac(null);
                  handleScrubTo(frac);
                }
              }}
              onPointerLeave={() => setHoverFrac(null)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  handleScrubTo(displayedFraction - 0.02);
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  handleScrubTo(displayedFraction + 0.02);
                }
              }}
            >
              <div className="track" />
              <div
                className="fill"
                style={{ width: `${displayedFraction * 100}%` }}
              />
              {hoverFrac !== null && (
                <div
                  className="hover-fill"
                  style={{ width: `${hoverFrac * 100}%` }}
                />
              )}
              {sectionFractions.length > 1 && sectionFractions.length <= 60 && (
                <div className="ticks" aria-hidden="true">
                  {sectionFractions.slice(1).map((f, idx) => (
                    <i key={idx} style={{ left: `${f * 100}%` }} />
                  ))}
                </div>
              )}
              <div
                className="knob"
                style={{ left: `${displayedFraction * 100}%` }}
              />
            </div>

            <span className="fs-time-pill fs-num dim">
              {pageNum && totalPages ? `${pageNum} / ${totalPages}` : '—'}
            </span>
          </div>

          <div className="d-left fs-cluster">
            <button
              type="button"
              className="fs-btn"
              aria-label="Previous page"
              data-tip="Previous page"
              data-kbd="←"
              onClick={handlePrev}
            >
              <ChevronLeft strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn"
              aria-label="Next page"
              data-tip="Next page"
              data-kbd="→"
              onClick={handleNext}
            >
              <ChevronRight strokeWidth={1.8} aria-hidden="true" />
            </button>
            {files.length > 1 && (
              <button
                type="button"
                className={`fs-btn text${sheetOpen && sheetTab === 'volumes' ? ' on' : ''}`}
                aria-label="Switch volume"
                data-tip="Volumes"
                onClick={() =>
                  sheetOpen && sheetTab === 'volumes'
                    ? setSheetOpen(false)
                    : openSheet('volumes')
                }
              >
                <FileText size={15} strokeWidth={1.7} aria-hidden="true" />
                <span style={{ marginLeft: 5 }}>
                  Vol {(activeFile?.idx ?? 0) + 1}/{files.length}
                </span>
              </button>
            )}
          </div>

          <div className="d-mid fs-cluster">
            <button
              type="button"
              className="fs-btn"
              aria-label={
                activeFile?.format === 'pdf' ? 'Zoom out' : 'Smaller text'
              }
              data-tip={
                activeFile?.format === 'pdf' ? 'Zoom out' : 'Smaller text'
              }
              data-kbd="−"
              onClick={() => handleAdjustScale(-1)}
            >
              <Minus strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn text fs-zoom-pill fs-num"
              aria-label={
                activeFile?.format === 'pdf' ? 'Reset zoom' : 'Reset text size'
              }
              data-tip={
                activeFile?.format === 'pdf' ? 'Reset zoom' : 'Reset text size'
              }
              onClick={handleResetScale}
            >
              {activeFile?.format === 'pdf'
                ? `${Math.round(prefs.pdfZoom * 100)}%`
                : `${prefs.fontSize}px`}
            </button>
            <button
              type="button"
              className="fs-btn"
              aria-label={
                activeFile?.format === 'pdf' ? 'Zoom in' : 'Larger text'
              }
              data-tip={
                activeFile?.format === 'pdf' ? 'Zoom in' : 'Larger text'
              }
              data-kbd="+"
              onClick={() => handleAdjustScale(1)}
            >
              <Plus strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          <div className="d-right fs-cluster">
            <button
              type="button"
              data-reader-display-btn
              className={`fs-btn${displayAnchor ? ' on' : ''}`}
              aria-label="Typography and display"
              aria-expanded={Boolean(displayAnchor)}
              data-tip="Typography & theme"
              data-kbd="A"
              onClick={(e) => {
                hideTooltip();
                setDisplayAnchor((cur) => (cur ? null : e.currentTarget));
              }}
            >
              <Type strokeWidth={1.8} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="fs-btn"
              aria-label={`Switch theme (${theme.label})`}
              data-tip={`Theme: ${theme.label}`}
              onClick={cycleTheme}
            >
              {theme.isDark ? (
                <Moon strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Sun strokeWidth={1.8} aria-hidden="true" />
              )}
            </button>

            {activeFile?.format === 'epub' && (
              <button
                type="button"
                className={`fs-btn desk${prefs.spread === 'auto' && prefs.flow === 'paginated' ? ' on' : ''}`}
                aria-label="Toggle single or dual columns"
                data-tip={
                  prefs.spread === 'single' ? 'Single page' : 'Auto spread'
                }
                onClick={() => {
                  const next = prefs.spread === 'single' ? 'auto' : 'single';
                  updatePrefs({ flow: 'paginated', spread: next });
                  flashFeedback(
                    <Columns2 size={16} strokeWidth={1.7} />,
                    next === 'single' ? 'Single page' : 'Auto spread',
                  );
                }}
              >
                <Columns2 strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}

            {activeFile && (
              <a
                className="fs-btn desk"
                href={activeFile.downloadUrl}
                download={activeFile.filename}
                aria-label="Download original file"
                data-tip="Download"
              >
                <Download strokeWidth={1.8} aria-hidden="true" />
              </a>
            )}

            <button
              type="button"
              className="fs-btn desk"
              aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-tip={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-kbd="F"
              onClick={toggleFullscreen}
            >
              {fullscreen ? (
                <Minimize2 strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Maximize2 strokeWidth={1.8} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      <StageHelpOverlay
        open={helpOpen}
        items={READER_SHORTCUTS}
        onClose={() => setHelpOpen(false)}
      />

      {tooltipNode}
    </div>
  );
}
