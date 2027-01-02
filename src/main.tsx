import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  ContentIsland,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  LinkProvider,
  Sidebar,
  SidebarBrand,
  SidebarDrawer,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarItem,
  SidebarNav,
  SidebarProvider,
  SidebarSearch,
  SidebarToggle,
  SidebarUser,
  ThemeProvider,
  ThemeToggle,
  Toaster,
  TooltipProvider,
  toast,
} from '@nocoo/basalt';
import type { LinkComponent } from '@nocoo/basalt/providers/link';
import {
  AppHeader,
  AppHeaderMenuButton,
  HeaderAction,
} from '@nocoo/basalt/components/app-header';
import {
  AppMain,
  AppShell,
  AppSkipLink,
} from '@nocoo/basalt/components/app-shell';
import { LoadingScreen } from '@nocoo/basalt/components/loading-screen';
import {
  ArrowUp,
  BookOpen,
  Bookmark,
  Calendar,
  Camera,
  Film,
  GraduationCap,
  Heart,
  Lock,
  Radio,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
} from '@nocoo/basalt/icons';
import { AccentProvider } from '@nocoo/basalt/providers/accent';
import '@nocoo/basalt/fonts.css';
import '@fontsource/noto-serif-sc/900.css';
import '@nocoo/basalt/styles/standalone';
import './style.css';
import './styles/folio-stage.css';
import { ApiError, createClient } from './api/client';
import type {
  AlbumDetail,
  AlbumSummary,
  Auth,
  AuthUser,
  Book,
  BookDetailResponse,
  BookProgress,
  CinemaItem,
  CinemaTitle,
  CinemaTitleDetailResponse,
  ImageItem,
  LightboxPhoto,
  MediaAttachment,
  Model,
  ModelDetailResponse,
  Series,
  SeriesDomain,
  SeriesPayload,
  SeriesUiPreset,
  Settings,
  TimelineAsset,
  TimelineEventDetailResponse,
} from './api/types';
import {
  type MiniAudioState,
  type NavMode,
  type NavigationSnapshot,
  type Route,
  albumColumns,
  albumToLightboxPhotos,
  albumViewModel,
  archiveViewModel,
  authViewModel,
  buildSidebarModel,
  computeFabDodgeOffset,
  createBrowserHistoryAdapter,
  createHistoryRouter,
  createMiniAudioState,
  createPageStateCache,
  curationViewModel,
  emptyArchive,
  findFirstPublicRoute,
  formatRoute,
  getRouteLockState,
  imagesToLightboxPhotos,
  isGlobalSearchShortcut,
  isRouteInDomain,
  isSeriesLockedByAuth,
  moduleLabel,
  resolveFallbackBackRoute,
  resolveInternalHref,
  settingsViewModel,
  timelineAssetToLightboxPhoto,
} from './viewmodels';
import {
  CurationProvider,
  useCurationSummary,
} from './components/curation-context';
import { BookDetailModal } from './components/books-ui';
import { GlobalSearch } from './components/GlobalSearch';
import { MiniAudioPlayer } from './components/MiniAudioPlayer';
import { ModuleBar } from './components/ModuleBar';
import { AlbumSkeleton, Loading, issue } from './components/ui';
import { CinemaPlayer, type PlaybackSource } from './components/CinemaPlayer';
import type { BookReaderSession } from './components/BookReader';

const LazyBookReader = lazy(() =>
  import('./components/BookReader').then((m) => ({ default: m.BookReader })),
);
import { PinView } from './views/PinView';
import { ArchiveView } from './views/ArchiveView';
import { ModelsView } from './views/ModelsView';
import { CurationView } from './views/CurationView';
import { ModelView } from './views/ModelView';
import { AlbumView } from './views/AlbumView';
import { CinemaView } from './views/CinemaView';
import { CinemaTitleView } from './views/CinemaTitleView';
import { TimelineView } from './views/TimelineView';
import { TimelineEventView } from './views/TimelineEventView';
import { BooksView } from './views/BooksView';
import { CoursesView } from './views/CoursesView';
import { CourseTitleView } from './views/CourseTitleView';
import { RadioView } from './views/RadioView';
import { RadioTitleView } from './views/RadioTitleView';
import { LightboxView } from './views/LightboxView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';

const client = createClient();
const auth = authViewModel(client);
const albums = albumViewModel(client);
const preferences = settingsViewModel(client);
const curationController = curationViewModel(client);

function moduleIcon(domain: SeriesDomain) {
  switch (domain) {
    case 'cinema':
      return <Film size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'timeline':
      return <Calendar size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'visual':
      return <Camera size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'books':
      return <BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'courses':
      return <GraduationCap size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'radio':
      return <Radio size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
}

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2)
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'FO';
}

function useIsMobile() {
  const [mobile, setMobile] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 767px)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return mobile;
}

function getIslandScroller(container: HTMLElement | null): HTMLElement | null {
  const island = container?.querySelector<HTMLElement>('.folio-island');
  if (!island || typeof window === 'undefined') return null;
  const overflowY = window.getComputedStyle(island).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll' ? island : null;
}

function ScrollTopFab({
  containerRef,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [visible, setVisible] = useState(false);
  const [dodgeY, setDodgeY] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const root = containerRef.current;
    const island = root?.querySelector<HTMLElement>('.folio-island');
    if (!root || !island) return;
    const sync = () => {
      const scroller = getIslandScroller(root);
      const scrollTop = scroller ? scroller.scrollTop : window.scrollY;
      const show = scrollTop > 420;
      setVisible(show);
      if (!show) {
        setDodgeY(0);
        return;
      }
      const bottomNav = island.querySelector<HTMLElement>(
        '[data-pagination-placement="bottom"] .pagination-nav',
      );
      const btn = btnRef.current;
      if (!bottomNav || !btn) {
        setDodgeY(0);
        return;
      }
      const barRect = bottomNav.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      const right = parseFloat(cs.right) || 32;
      const bottom = parseFloat(cs.bottom) || 28;
      const width = btn.offsetWidth || 40;
      const height = btn.offsetHeight || 40;
      const restingFab = {
        left: window.innerWidth - right - width,
        right: window.innerWidth - right,
        top: window.innerHeight - bottom - height,
        bottom: window.innerHeight - bottom,
      };
      setDodgeY(computeFabDodgeOffset(restingFab, barRect, 12));
    };
    sync();
    island.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      island.removeEventListener('scroll', sync);
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [containerRef]);

  return (
    <Button
      ref={btnRef}
      type="button"
      variant="outline"
      size="icon"
      className={visible ? 'scroll-top-btn visible' : 'scroll-top-btn'}
      style={
        dodgeY
          ? ({ '--fab-dodge-y': `${dodgeY}px` } as React.CSSProperties)
          : undefined
      }
      aria-label="Back to top"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={() => {
        const behavior: ScrollBehavior = window.matchMedia(
          '(prefers-reduced-motion: reduce)',
        ).matches
          ? 'instant'
          : 'smooth';
        const scroller = getIslandScroller(containerRef.current);
        if (scroller) {
          scroller.scrollTo({ top: 0, behavior });
        } else {
          window.scrollTo({ top: 0, behavior });
        }
      }}
    >
      <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
    </Button>
  );
}

type LightboxSession = {
  photos: LightboxPhoto[];
  index: number;
  playing: boolean;
  allowOpenAlbum?: boolean;
  openContainerKind?: 'album' | 'timeline_event';
};

function App() {
  const isMobile = useIsMobile();
  const [authStatus, setAuthStatus] = useState<Auth | null>(null);
  const [runtimeLock, setRuntimeLock] = useState<{
    label: string;
    domain?: SeriesDomain;
    seriesId?: string;
  } | null>(null);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [archiveData, setArchiveData] = useState<SeriesPayload>(emptyArchive);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [pageCache] = useState(() => createPageStateCache(24));
  const [router] = useState(() =>
    createHistoryRouter(createBrowserHistoryAdapter()),
  );
  const [nav, setNav] = useState<NavigationSnapshot>(() => router.current());
  const route = nav.route;
  const pendingScrollRef = useRef<{
    entryKey: string;
    scrollTop: number;
  } | null>(null);
  const [loadingAlbum, setLoadingAlbum] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const shellWrapRef = useRef<HTMLDivElement>(null);
  const lightboxOpenerRef = useRef<HTMLElement | null>(null);
  const wasLightboxOpenRef = useRef(false);

  const [loadedModel, setLoadedModel] = useState<ModelDetailResponse | null>(
    null,
  );
  const [loadedTitle, setLoadedTitle] =
    useState<CinemaTitleDetailResponse | null>(null);
  const [loadedTimelineEvent, setLoadedTimelineEvent] =
    useState<TimelineEventDetailResponse | null>(null);
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [playerSource, setPlayerSource] = useState<PlaybackSource | null>(null);
  const [miniAudio, setMiniAudio] = useState<MiniAudioState | null>(null);
  const [attachmentImageModal, setAttachmentImageModal] =
    useState<MediaAttachment | null>(null);
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [bookModalDetail, setBookModalDetail] =
    useState<BookDetailResponse | null>(null);
  const [bookModalLoading, setBookModalLoading] = useState(false);
  const [readerSession, setReaderSession] = useState<BookReaderSession | null>(
    null,
  );
  const [latestBookProgress, setLatestBookProgress] = useState<{
    bookId: string;
    progress: BookProgress;
  } | null>(null);
  const [lightbox, setLightbox] = useState<LightboxSession | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanRevision, setScanRevision] = useState(0);
  const archiveSyncRef = useRef<{
    initialized: boolean;
    ready: boolean;
    revision: number;
    finishedAt: string | null;
  }>({ initialized: false, ready: false, revision: 0, finishedAt: null });
  const [grid, setGrid] = useState(albumColumns(4, window.innerWidth));

  const openLightbox = useCallback((session: LightboxSession) => {
    if (!wasLightboxOpenRef.current) {
      lightboxOpenerRef.current = document.activeElement as HTMLElement | null;
    }
    setLightbox(session);
  }, []);

  const openVideoPlayer = useCallback((source: PlaybackSource) => {
    if (!wasLightboxOpenRef.current) {
      lightboxOpenerRef.current = document.activeElement as HTMLElement | null;
    }
    setPlayerSource(source);
  }, []);

  const openBookReader = useCallback((session: BookReaderSession) => {
    if (!wasLightboxOpenRef.current) {
      lightboxOpenerRef.current = document.activeElement as HTMLElement | null;
    }
    setBookModalOpen(false);
    setReaderSession(session);
  }, []);

  const stageModalOpen = Boolean(lightbox || playerSource || readerSession);

  // Coordinate inert background with post-close focus restoration so focus never lands on BODY.
  useLayoutEffect(() => {
    const el = shellWrapRef.current as
      (HTMLDivElement & { inert?: boolean }) | null;
    if (stageModalOpen) {
      if (el) el.inert = true;
      wasLightboxOpenRef.current = true;
      return;
    }
    if (el) el.inert = false;
    if (wasLightboxOpenRef.current) {
      wasLightboxOpenRef.current = false;
      const opener = lightboxOpenerRef.current;
      lightboxOpenerRef.current = null;
      if (opener && opener.isConnected && !opener.hasAttribute('disabled')) {
        opener.focus({ preventScroll: true });
      } else {
        const fallbackTarget =
          shellWrapRef.current
            ?.querySelector<HTMLElement>('.folio-island')
            ?.querySelector<HTMLElement>(
              '.masonry-tile button:not([disabled]), button:not([disabled]), a[href]',
            ) ??
          document.querySelector<HTMLElement>(
            'main button:not([disabled]), header button:not([disabled])',
          );
        fallbackTarget?.focus({ preventScroll: true });
      }
    }
  }, [stageModalOpen]);

  const curationSummary = useCurationSummary();

  const getIslandScrollTop = useCallback(() => {
    const scroller = getIslandScroller(shellWrapRef.current);
    return scroller ? scroller.scrollTop : window.scrollY;
  }, []);

  const scrollIslandTop = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      const scroller = getIslandScroller(shellWrapRef.current);
      if (scroller) {
        scroller.scrollTo({ top: 0, behavior });
      } else {
        window.scrollTo({ top: 0, behavior });
      }
    },
    [],
  );

  const [archive] = useState(() =>
    archiveViewModel(client, (value) => {
      setArchiveData(value);
      setScanning(!!value.scanning);
      const rev = value.stats?.indexRevision ?? 0;
      const finished = value.stats?.lastScan?.finishedAt ?? null;
      const prev = archiveSyncRef.current;
      const becameReady = !prev.ready && !!value.ready;
      const revChanged =
        prev.initialized &&
        (rev !== prev.revision || finished !== prev.finishedAt);
      archiveSyncRef.current = {
        initialized: true,
        ready: !!value.ready,
        revision: rev,
        finishedAt: finished,
      };
      if (value.stats?.curations) {
        curationController.setSummary(value.stats.curations);
      }
      if (becameReady || revChanged) {
        setScanRevision((r) => r + 1);
      }
    }),
  );

  const handleError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) {
      if (e.scope === 'all') {
        setAuthStatus((prev) =>
          prev
            ? { ...prev, unlocked: false, allProtected: true }
            : {
                enabled: true,
                unlocked: false,
                hasProtection: true,
                allProtected: true,
              },
        );
        return;
      }
      if (e.locked) {
        setRuntimeLock({
          label: e.domain
            ? moduleLabel(e.domain)
            : e.scope === 'settings'
              ? 'Settings'
              : 'Protected content',
          domain: e.domain ?? undefined,
          seriesId: e.seriesId ?? undefined,
        });
        return;
      }
      void auth
        .status()
        .then((s) => {
          setAuthStatus(s);
          setUser(s.user ?? null);
        })
        .catch(() => {});
      return;
    }
    toast((e as Error).message);
  }, []);

  const applyNavigation = useCallback(
    (snapshot: NavigationSnapshot) => {
      if (snapshot.restoreScroll !== null) {
        if (snapshot.path === nav.path && snapshot.key === nav.key) {
          scrollIslandTop('smooth');
        } else {
          pendingScrollRef.current = {
            entryKey: snapshot.key,
            scrollTop: snapshot.restoreScroll,
          };
        }
      }
      setNav(snapshot);
      setDrawerOpen(false);
    },
    [nav.path, nav.key, scrollIslandTop],
  );

  const navigate = useCallback(
    (next: Route, mode: NavMode = 'push') => {
      const snapshot = router.navigate(next, mode, getIslandScrollTop());
      applyNavigation(snapshot);
    },
    [router, getIslandScrollTop, applyNavigation],
  );

  const navigatePath = useCallback(
    (rawPath: string) => {
      const snapshot = router.navigatePath(rawPath, getIslandScrollTop());
      if (snapshot) applyNavigation(snapshot);
    },
    [router, getIslandScrollTop, applyNavigation],
  );

  const navigatePathRef = useRef(navigatePath);
  navigatePathRef.current = navigatePath;

  const HistoryLink = useMemo<LinkComponent>(() => {
    return function FolioHistoryLink({ href, className, children, ...rest }) {
      return (
        <a
          href={href}
          className={className}
          {...rest}
          onClick={(e) => {
            if (
              e.defaultPrevented ||
              e.button !== 0 ||
              e.metaKey ||
              e.ctrlKey ||
              e.shiftKey ||
              e.altKey
            ) {
              return;
            }
            const internal = resolveInternalHref(href, window.location.origin);
            if (!internal) return;
            e.preventDefault();
            navigatePathRef.current(internal);
          }}
        >
          {children}
        </a>
      );
    };
  }, []);

  const goBack = useCallback(() => {
    router.back(getIslandScrollTop());
  }, [router, getIslandScrollTop]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const nextPath = `${window.location.pathname}${window.location.search}`;
      const snapshot = router.handlePopState(
        nextPath,
        event.state,
        getIslandScrollTop(),
      );
      if (snapshot.restoreScroll !== null) {
        pendingScrollRef.current = {
          entryKey: snapshot.key,
          scrollTop: snapshot.restoreScroll,
        };
      }
      setNav(snapshot);
      setDrawerOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [router, getIslandScrollTop]);

  // Canonicalize bare root '/' to the first unlocked enabled library in module order.
  const firstPublicRoute = useMemo(
    () =>
      archiveData.series.length > 0
        ? findFirstPublicRoute(authStatus, archiveData.series)
        : null,
    [authStatus, archiveData.series],
  );
  useEffect(() => {
    if (route.page === 'series' && !route.id && firstPublicRoute) {
      if (firstPublicRoute.page !== 'series' || firstPublicRoute.id !== '') {
        navigate(firstPublicRoute, 'replace');
      }
    }
  }, [route, firstPublicRoute, navigate]);

  useEffect(() => {
    setRuntimeLock(null);
  }, [nav.path]);

  const routeAlbumId = route.page === 'album' ? route.id : '';
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.entryKey !== nav.key) return;
    if (routeAlbumId && (loadingAlbum || !album || album.id !== routeAlbumId)) {
      return;
    }
    pendingScrollRef.current = null;
    const scroller = getIslandScroller(shellWrapRef.current);
    if (scroller) {
      scroller.scrollTop = pending.scrollTop;
      if (pending.scrollTop > 0) {
        const raf = requestAnimationFrame(() => {
          if (scroller.scrollTop !== pending.scrollTop) {
            scroller.scrollTop = pending.scrollTop;
          }
        });
        return () => cancelAnimationFrame(raf);
      }
      return;
    }
    window.scrollTo(0, pending.scrollTop);
    if (pending.scrollTop > 0) {
      const raf = requestAnimationFrame(() => {
        if (window.scrollY !== pending.scrollTop) {
          window.scrollTo(0, pending.scrollTop);
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [nav.key, nav.path, routeAlbumId, loadingAlbum, album]);

  const fullScreenLocked = Boolean(
    authStatus?.allProtected && !authStatus.unlocked,
  );
  const shellReady = authStatus !== null && !fullScreenLocked;

  useEffect(() => {
    if (!shellReady) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightbox || playerSource || readerSession || unlockDialogOpen) return;
      if (isGlobalSearchShortcut(e)) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shellReady, lightbox, playerSource, readerSession, unlockDialogOpen]);

  useEffect(() => {
    void auth
      .status()
      .then((s) => {
        setAuthStatus(s);
        setUser(s.user ?? null);
        if (s.preferences?.gridColumns) {
          setGrid(albumColumns(s.preferences.gridColumns, window.innerWidth));
        }
      })
      .catch(handleError);
  }, [handleError]);

  const authUnlocked = Boolean(authStatus?.unlocked);
  const authAllProtected = Boolean(authStatus?.allProtected);
  const authGridColumns = authStatus?.preferences?.gridColumns;

  useEffect(() => {
    if (!shellReady) return;
    void archive.refresh().catch(handleError);
    void curationController.loadSummary().catch(handleError);
    if (authUnlocked) {
      void preferences
        .load()
        .then((s) => {
          setSettings(s);
          setGrid(albumColumns(s.gridColumns, window.innerWidth));
        })
        .catch(handleError);
    } else {
      setSettings(null);
      if (authGridColumns) {
        setGrid(albumColumns(authGridColumns, window.innerWidth));
      }
    }
    return () => archive.stop();
  }, [
    shellReady,
    authUnlocked,
    authAllProtected,
    authGridColumns,
    archive,
    handleError,
  ]);

  useEffect(() => {
    const cols =
      settings?.gridColumns || authStatus?.preferences?.gridColumns || 4;
    const resize = () => setGrid(albumColumns(cols, window.innerWidth));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [settings?.gridColumns, authStatus?.preferences?.gridColumns]);

  const loadedAlbumRevRef = useRef(-1);
  const activeRouteLock = useMemo(
    () => getRouteLockState(route, authStatus, archiveData.series),
    [route, authStatus, archiveData.series],
  );

  useEffect(() => {
    if (!shellReady || activeRouteLock.locked) return;
    if (route.page !== 'album') return;
    const albumCacheKey = `album:${route.id}`;
    const cachedAlbum = pageCache.get<{
      data: AlbumDetail;
      scanRevision: number;
    }>(albumCacheKey);
    if (cachedAlbum && cachedAlbum.scanRevision === scanRevision) {
      loadedAlbumRevRef.current = scanRevision;
      if (album?.id !== cachedAlbum.data.id) setAlbum(cachedAlbum.data);
      setLoadingAlbum(false);
      if (route.photo !== undefined) {
        openLightbox({
          photos: albumToLightboxPhotos(cachedAlbum.data),
          index: route.photo,
          playing: false,
        });
      }
      return;
    }
    const stale = loadedAlbumRevRef.current !== scanRevision;
    if (album?.id === route.id && !stale) {
      if (route.photo !== undefined) {
        openLightbox({
          photos: albumToLightboxPhotos(album),
          index: route.photo,
          playing: false,
        });
      }
      return;
    }
    let cancelled = false;
    if (album?.id !== route.id) setLoadingAlbum(true);
    const readGen = curationController.beginRead();
    void albums
      .load(route.id)
      .then((value) => {
        if (cancelled) return;
        curationController.syncFromRead(readGen, [
          {
            type: 'album',
            id: value.id,
            liked: value.liked,
            marked: value.marked,
          },
          ...value.images.map((img) => ({
            type: 'image' as const,
            id: img.id,
            liked: img.liked,
            marked: img.marked,
          })),
        ]);
        loadedAlbumRevRef.current = scanRevision;
        pageCache.set(albumCacheKey, { data: value, scanRevision });
        setAlbum(value);
        const refreshedPhotos = albumToLightboxPhotos(value);
        setLightbox((prev) => {
          if (prev && !prev.allowOpenAlbum) {
            return { ...prev, photos: refreshedPhotos };
          }
          return prev;
        });
        if (route.photo !== undefined) {
          openLightbox({
            photos: refreshedPhotos,
            index: route.photo,
            playing: false,
          });
        }
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401 && e.locked) {
          handleError(e);
          return;
        }
        navigate(findFirstPublicRoute(authStatus, archiveData.series), 'root');
        handleError(e);
      })
      .finally(() => {
        if (!cancelled) setLoadingAlbum(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    shellReady,
    activeRouteLock.locked,
    authStatus,
    archiveData.series,
    route,
    album,
    scanRevision,
    pageCache,
    navigate,
    handleError,
    openLightbox,
  ]);

  const handleUnlock = useCallback(() => {
    setUnlockDialogOpen(false);
    setRuntimeLock(null);
    pageCache.clear();
    void auth
      .status()
      .then(async (s) => {
        setAuthStatus(s);
        setUser(s.user ?? null);
        if (s.preferences?.gridColumns) {
          setGrid(albumColumns(s.preferences.gridColumns, window.innerWidth));
        }
        await Promise.all([
          archive.refresh(),
          curationController.loadSummary(),
          s.unlocked ? preferences.load().then(setSettings) : Promise.resolve(),
        ]);
        setScanRevision((r) => r + 1);
      })
      .catch(handleError);
  }, [archive, pageCache, handleError]);

  const scan = () => {
    if (authStatus?.hasProtection && !authStatus.unlocked) {
      setUnlockDialogOpen(true);
      toast('Unlock PIN to refresh index');
      return;
    }
    setScanning(true);
    void archive
      .scan()
      .then((value) => {
        const partial =
          value.status === 'partial' ||
          value.summary?.incomplete ||
          value.stats?.lastScan?.status === 'partial';
        if (partial) {
          const readErrors = Number(
            value.summary?.readErrorCount ??
              (value.stats?.lastScan?.summary?.readErrorCount as number) ??
              0,
          );
          toast(
            readErrors > 0
              ? `Index updated with ${readErrors} read error${readErrors === 1 ? '' : 's'}; unreadable items preserved`
              : 'Index updated partially; unreadable items preserved',
          );
        } else {
          toast.success('Index updated');
        }
      })
      .catch(handleError)
      .finally(() => setScanning(false));
  };

  const lock = () => {
    void auth
      .lock()
      .then(async () => {
        setLightbox(null);
        setPlayerSource(null);
        setSearchOpen(false);
        setBookModalOpen(false);
        setBookModalDetail(null);
        setAttachmentImageModal(null);
        setSettings(null);
        setLoadedModel(null);
        setLoadedTitle(null);
        setLoadedTimelineEvent(null);
        setAlbum(null);
        setRuntimeLock(null);
        pageCache.clear();
        curationController.clearOverrides();
        const nextAuth = await auth.status();
        setAuthStatus(nextAuth);
        setUser(nextAuth.user ?? null);
        setMiniAudio((prev) => {
          if (!prev) return null;
          const cur = prev.queue[prev.currentIndex]?.item;
          if (
            cur &&
            isSeriesLockedByAuth(nextAuth, {
              id: cur.series,
              domain: cur.domain || 'radio',
            })
          ) {
            return null;
          }
          return prev;
        });
        if (nextAuth.allProtected && !nextAuth.unlocked) {
          navigate({ page: 'series', id: '', view: 'models' }, 'root');
          return;
        }
        const nextArchive = await client.series();
        await archive.refresh();
        await curationController.loadSummary();
        setScanRevision((r) => r + 1);
        const nextSeries = nextArchive.series;
        if (getRouteLockState(route, nextAuth, nextSeries).locked) {
          navigate(findFirstPublicRoute(nextAuth, nextSeries), 'root');
        }
      })
      .catch(handleError);
  };

  const save = (patch: Partial<Settings>) => {
    void preferences
      .save(patch)
      .then(async (s) => {
        setSettings((prev) => ({ ...(prev || {}), ...s }));
        if (patch.gridColumns !== undefined)
          setGrid(albumColumns(s.gridColumns, window.innerWidth));
        if (
          patch.pinEnabled !== undefined ||
          patch.pinScopes !== undefined ||
          patch.pin !== undefined
        ) {
          const nextAuth = await auth.status();
          setAuthStatus(nextAuth);
        }
        toast.success('Saved');
      })
      .catch(handleError);
  };

  const refreshConfigAndArchive = useCallback(async () => {
    const [nextSettings] = await Promise.all([
      preferences.load(),
      archive.refresh(),
    ]);
    setSettings(nextSettings);
  }, [archive]);

  const addRoot = useCallback(
    async (root: { id: string; name: string; path: string }) => {
      try {
        await client.saveRoot(root);
        await refreshConfigAndArchive();
        toast.success('Media root added');
      } catch (e) {
        handleError(e);
      }
    },
    [refreshConfigAndArchive, handleError],
  );

  const deleteRoot = useCallback(
    async (id: string) => {
      try {
        await client.deleteRoot(id);
        await refreshConfigAndArchive();
        toast.success('Media root removed');
      } catch (e) {
        handleError(e);
      }
    },
    [refreshConfigAndArchive, handleError],
  );

  const addCinemaLibrary = useCallback(
    async (config: {
      id: string;
      name: string;
      domain?: 'cinema' | 'timeline' | 'books' | 'courses' | 'radio';
      uiPreset: SeriesUiPreset;
      rootId: string | null;
      dir: string;
      kind:
        | 'cinema_folder'
        | 'cinema_tv'
        | 'timeline_year'
        | 'books'
        | 'courses'
        | 'radio';
      group: string;
    }) => {
      try {
        const domain =
          config.domain ||
          (config.kind === 'timeline_year'
            ? 'timeline'
            : config.kind === 'books'
              ? 'books'
              : config.kind === 'courses'
                ? 'courses'
                : config.kind === 'radio'
                  ? 'radio'
                  : 'cinema');
        const adapter =
          domain === 'timeline'
            ? 'timeline'
            : domain === 'books'
              ? 'books'
              : domain === 'courses'
                ? 'courses'
                : domain === 'radio'
                  ? 'radio'
                  : 'cinema';
        const uiPreset: SeriesUiPreset =
          domain === 'timeline' ||
          domain === 'books' ||
          domain === 'courses' ||
          domain === 'radio'
            ? domain
            : config.uiPreset;
        await client.saveSeries({
          id: config.id,
          name: config.name,
          domain,
          uiPreset,
          rootId: config.rootId,
          adapter,
          enabled: true,
          sources: [
            {
              dir: config.dir || '.',
              kind: config.kind,
              group: config.group,
            },
          ],
        });
        await refreshConfigAndArchive();
        toast.success(`${config.name} library added`);
        setScanning(true);
        try {
          await client.scan(config.id);
          await refreshConfigAndArchive();
        } finally {
          setScanning(false);
        }
      } catch (e) {
        handleError(e);
      }
    },
    [refreshConfigAndArchive, handleError],
  );

  const toggleSeries = useCallback(
    async (id: string, enabled: boolean) => {
      try {
        await client.updateSeries(id, { enabled });
        await refreshConfigAndArchive();
      } catch (e) {
        handleError(e);
      }
    },
    [refreshConfigAndArchive, handleError],
  );

  const deleteSeries = useCallback(
    async (id: string) => {
      try {
        await client.deleteSeries(id);
        pageCache.clear();
        await refreshConfigAndArchive();
        toast.success('Library removed');
      } catch (e) {
        handleError(e);
      }
    },
    [pageCache, refreshConfigAndArchive, handleError],
  );

  const openSeries = useCallback(
    (s: Series, mode: NavMode = 'push') => {
      if (s.domain === 'books') {
        navigate({ page: 'books', id: s.id }, mode);
      } else if (s.domain === 'courses') {
        navigate({ page: 'courses', id: s.id }, mode);
      } else if (s.domain === 'radio') {
        navigate({ page: 'radio', id: s.id }, mode);
      } else if (s.domain === 'cinema') {
        navigate({ page: 'cinema', id: s.id }, mode);
      } else if (s.domain === 'timeline') {
        navigate({ page: 'timeline', id: s.id, view: 'waterfall' }, mode);
      } else {
        navigate({ page: 'series', id: s.id, view: 'models' }, mode);
      }
    },
    [navigate],
  );

  const openTimelineEvent = useCallback(
    (eventId: string) => {
      navigate({ page: 'timeline_event', id: eventId }, 'push');
    },
    [navigate],
  );

  const openTimelinePhoto = useCallback(
    (
      asset: TimelineAsset,
      list: TimelineAsset[],
      allowOpenEvent = true,
      playing = false,
    ) => {
      const visual = list.filter((a) => a.kind !== 'video');
      const photos = visual.map(timelineAssetToLightboxPhoto);
      const idx = Math.max(
        0,
        visual.findIndex((a) => a.id === asset.id),
      );
      openLightbox({
        photos,
        index: idx,
        playing,
        allowOpenAlbum: allowOpenEvent,
        openContainerKind: 'timeline_event',
      });
    },
    [openLightbox],
  );

  const openTimelineAssetAny = useCallback(
    (asset: TimelineAsset, list: TimelineAsset[]) => {
      if (asset.kind === 'video') {
        const videos = list.filter((a) => a.kind === 'video');
        openVideoPlayer({
          kind: 'timeline',
          asset,
          playlist: videos.length ? videos : [asset],
        });
      } else {
        openTimelinePhoto(asset, list, true, false);
      }
    },
    [openTimelinePhoto, openVideoPlayer],
  );

  const openTitle = useCallback(
    (t: CinemaTitle | string) => {
      const id = typeof t === 'string' ? t : t.id;
      if (typeof t !== 'string' && t.domain === 'courses') {
        navigate({ page: 'course_title', id }, 'push');
      } else if (typeof t !== 'string' && t.domain === 'radio') {
        navigate({ page: 'radio_title', id }, 'push');
      } else {
        navigate({ page: 'title', id }, 'push');
      }
    },
    [navigate],
  );

  const openBookDetail = useCallback(
    (b: Book) => {
      setBookModalDetail({
        book: b,
        files: [],
        series:
          archiveData.series.find((s) => s.id === b.series) || ({} as Series),
      });
      setBookModalOpen(true);
      setBookModalLoading(true);
      void client
        .book(b.id)
        .then((res) => setBookModalDetail(res))
        .catch(handleError)
        .finally(() => setBookModalLoading(false));
    },
    [archiveData.series, handleError],
  );

  const startAudioPlayback = useCallback(
    (item: CinemaItem, playlist: CinemaItem[], posterUrl?: string | null) => {
      setMiniAudio(createMiniAudioState(item, playlist, posterUrl));
    },
    [],
  );

  const openMediaItem = useCallback(
    (item: CinemaItem, list?: CinemaItem[]) => {
      const queue = list && list.length ? list : [item];
      if (item.domain === 'radio') {
        startAudioPlayback(item, queue, item.posterUrl);
      } else {
        openVideoPlayer({ kind: 'cinema', item, playlist: queue });
      }
    },
    [startAudioPlayback, openVideoPlayer],
  );

  const openModel = useCallback(
    (m: Model, seriesScope?: string) => {
      navigate({
        page: 'model',
        id: m.id,
        ...(seriesScope ? { series: seriesScope } : {}),
      });
    },
    [navigate],
  );

  const openAlbum = useCallback(
    (a: AlbumSummary | string) => {
      const id = typeof a === 'string' ? a : a.id;
      const cached = pageCache.get<{ data: AlbumDetail; scanRevision: number }>(
        `album:${id}`,
      );
      if (cached && cached.scanRevision === scanRevision) {
        setAlbum(cached.data);
      } else {
        setAlbum(null);
      }
      navigate({ page: 'album', id }, 'push');
    },
    [navigate, pageCache, scanRevision],
  );

  const openImageList = useCallback(
    (img: ImageItem, list: ImageItem[]) => {
      const photos = imagesToLightboxPhotos(list);
      const idx = Math.max(
        0,
        list.findIndex((item) => item.id === img.id),
      );
      openLightbox({
        photos,
        index: idx,
        playing: false,
        allowOpenAlbum: true,
      });
    },
    [openLightbox],
  );

  if (authStatus === null) {
    return (
      <LoadingScreen
        label="Loading Folio"
        mark={
          <img
            src="/logo-mark.png?v=0.8.3"
            alt=""
            width={80}
            height={80}
            className="loading-mark"
          />
        }
      />
    );
  }

  if (fullScreenLocked) {
    return <PinView client={client} onUnlock={handleUnlock} />;
  }

  const enabledSeries = archiveData.series.filter((s) => s.enabled);
  const visualSeries = enabledSeries.filter(
    (s) =>
      s.domain !== 'cinema' &&
      s.domain !== 'timeline' &&
      s.domain !== 'books' &&
      s.domain !== 'courses' &&
      s.domain !== 'radio',
  );
  const booksSeries = enabledSeries.filter((s) => s.domain === 'books');
  const coursesSeries = enabledSeries.filter((s) => s.domain === 'courses');
  const radioSeries = enabledSeries.filter((s) => s.domain === 'radio');
  const cinemaSeries = enabledSeries.filter((s) => s.domain === 'cinema');
  const timelineSeries = enabledSeries.filter((s) => s.domain === 'timeline');
  const sidebarModel = buildSidebarModel(enabledSeries, authStatus);
  const defaultSeriesId =
    visualSeries[0]?.id || enabledSeries[0]?.id || 'studio';
  const activeSeriesId =
    route.page === 'series'
      ? route.id || defaultSeriesId
      : route.page === 'cinema' ||
          route.page === 'books' ||
          route.page === 'courses' ||
          route.page === 'radio'
        ? route.id
        : route.page === 'timeline'
          ? route.id
          : route.page === 'timeline_event' &&
              loadedTimelineEvent?.event.id === route.id
            ? loadedTimelineEvent.event.series
            : (route.page === 'title' ||
                  route.page === 'course_title' ||
                  route.page === 'radio_title') &&
                loadedTitle?.title.id === route.id
              ? loadedTitle.title.series
              : route.page === 'model' && route.series
                ? route.series
                : route.page === 'album' && album
                  ? album.series
                  : '';
  const activeSeries = enabledSeries.find((s) => s.id === activeSeriesId);

  const moduleBarContext: {
    domain: SeriesDomain;
    series: Series[];
  } | null =
    route.page === 'cinema'
      ? { domain: 'cinema', series: cinemaSeries }
      : route.page === 'timeline'
        ? { domain: 'timeline', series: timelineSeries }
        : route.page === 'series' || route.page === 'models'
          ? { domain: 'visual', series: visualSeries }
          : route.page === 'books'
            ? { domain: 'books', series: booksSeries }
            : route.page === 'courses'
              ? { domain: 'courses', series: coursesSeries }
              : route.page === 'radio'
                ? { domain: 'radio', series: radioSeries }
                : null;

  const trail: { href?: string; label: string }[] = [];
  if (route.page === 'models') {
    trail.push({ label: 'Galleries' });
    trail.push({ label: 'All Models' });
  } else if (route.page === 'series') {
    trail.push({ label: activeSeries?.name || 'Galleries' });
  } else if (route.page === 'books') {
    trail.push({ label: activeSeries?.name || 'Books' });
  } else if (route.page === 'courses') {
    trail.push({ label: activeSeries?.name || 'Courses' });
  } else if (route.page === 'radio') {
    trail.push({ label: activeSeries?.name || 'Radio' });
  } else if (route.page === 'cinema') {
    trail.push({ label: activeSeries?.name || 'Cinema' });
  } else if (route.page === 'timeline') {
    trail.push({ label: activeSeries?.name || 'Moments' });
    if (route.year !== undefined) {
      trail.push({ label: String(route.year) });
    }
  } else if (route.page === 'timeline_event') {
    if (loadedTimelineEvent?.event.id === route.id) {
      trail.push({
        label: loadedTimelineEvent.event.seriesName,
        href: formatRoute({
          page: 'timeline',
          id: loadedTimelineEvent.event.series,
          view: 'grid',
          year: loadedTimelineEvent.event.year,
        }),
      });
      trail.push({ label: loadedTimelineEvent.event.title });
    } else {
      trail.push({ label: 'Moments' });
    }
  } else if (route.page === 'title') {
    if (loadedTitle?.title.id === route.id) {
      trail.push({
        label: loadedTitle.title.seriesName,
        href: formatRoute({ page: 'cinema', id: loadedTitle.title.series }),
      });
      trail.push({ label: loadedTitle.title.title });
    } else {
      trail.push({ label: 'Cinema' });
    }
  } else if (route.page === 'course_title') {
    if (loadedTitle?.title.id === route.id) {
      trail.push({
        label: loadedTitle.title.seriesName,
        href: formatRoute({ page: 'courses', id: loadedTitle.title.series }),
      });
      trail.push({ label: loadedTitle.title.title });
    } else {
      trail.push({ label: 'Courses' });
    }
  } else if (route.page === 'radio_title') {
    if (loadedTitle?.title.id === route.id) {
      trail.push({
        label: loadedTitle.title.seriesName,
        href: formatRoute({ page: 'radio', id: loadedTitle.title.series }),
      });
      trail.push({ label: loadedTitle.title.title });
    } else {
      trail.push({ label: 'Radio' });
    }
  } else if (route.page === 'model') {
    if (route.series && activeSeries) {
      trail.push({
        label: activeSeries.name,
        href: formatRoute({
          page: 'series',
          id: activeSeries.id,
          view: 'models',
        }),
      });
    } else {
      trail.push({ label: 'Galleries', href: formatRoute({ page: 'models' }) });
    }
    if (loadedModel?.model.id === route.id) {
      trail.push({ label: loadedModel.model.name });
    }
  } else if (route.page === 'album' && album) {
    trail.push({
      label: album.seriesName,
      href: formatRoute({ page: 'series', id: album.series, view: 'models' }),
    });
    trail.push({
      label: album.modelName,
      href: formatRoute({
        page: 'model',
        id: album.model,
        series: album.series,
      }),
    });
    trail.push({
      label: album.number === null ? album.title : issue(album.number),
    });
  } else if (route.page === 'likes') {
    trail.push({ label: 'Favorites' });
  } else if (route.page === 'marks') {
    trail.push({ label: 'Bookmarks' });
  } else if (route.page === 'search') {
    trail.push({ label: 'Search' });
  } else if (route.page === 'settings') {
    trail.push({ label: 'Settings' });
  }

  const canGoBack = nav.canGoBack;
  const fallbackBack = !canGoBack
    ? resolveFallbackBackRoute(route, {
        album:
          album && album.id === (route.page === 'album' ? route.id : '')
            ? album
            : null,
        title:
          loadedTitle &&
          loadedTitle.title.id ===
            (route.page === 'title' ||
            route.page === 'course_title' ||
            route.page === 'radio_title'
              ? route.id
              : '')
            ? {
                series: loadedTitle.title.series,
                seriesName: loadedTitle.title.seriesName,
              }
            : null,
        timelineEvent:
          loadedTimelineEvent &&
          loadedTimelineEvent.event.id ===
            (route.page === 'timeline_event' ? route.id : '')
            ? {
                series: loadedTimelineEvent.event.series,
                seriesName: loadedTimelineEvent.event.seriesName,
                year: loadedTimelineEvent.event.year,
              }
            : null,
        seriesName: activeSeries?.name,
      })
    : null;
  const handleBack = canGoBack
    ? goBack
    : fallbackBack
      ? () => navigate(fallbackBack.route, 'root')
      : undefined;
  const backLabel = canGoBack ? 'Back' : fallbackBack?.label;

  const currentTrail = trail[trail.length - 1];
  const ancestorTrail = trail.slice(0, -1);

  const displayName = user?.name || 'Archive Owner';
  const displayEmail = user?.email || 'Personal Archive';
  const isProtectedAndLocked = Boolean(
    authStatus.hasProtection && !authStatus.unlocked,
  );
  const inlineLockState = activeRouteLock.locked
    ? activeRouteLock
    : runtimeLock
      ? { locked: true, ...runtimeLock }
      : null;

  const userAvatar = (
    <Avatar>
      {user?.avatar ? (
        <AvatarImage
          src={user.avatar}
          alt={displayName}
          referrerPolicy="no-referrer"
        />
      ) : null}
      <AvatarFallback>{userInitials(displayName)}</AvatarFallback>
    </Avatar>
  );

  const renderSidebar = (inDrawer: boolean) => (
    <Sidebar resizable={!inDrawer} aria-label="Folio sidebar">
      <SidebarHeader>
        <SidebarBrand
          logo={
            <img
              src="/logo-mark.png?v=0.8.3"
              alt="Folio"
              className="brand-mark-sm"
            />
          }
          name="Folio"
          version="v0.8.3"
          action={
            inDrawer ? (
              <SidebarToggle
                mode="dismiss"
                onDismiss={() => setDrawerOpen(false)}
              />
            ) : (
              <SidebarToggle />
            )
          }
        />
      </SidebarHeader>

      <SidebarNav aria-label="Primary navigation">
        <SidebarSearch
          shortcut={inDrawer ? undefined : '⌘K'}
          aria-label="Global search"
          onClick={() => {
            setDrawerOpen(false);
            setSearchOpen(true);
          }}
        >
          Search archive…
        </SidebarSearch>
        {sidebarModel.media.length > 0 && (
          <SidebarGroup label="Media">
            {sidebarModel.media.map((entry) => (
              <SidebarItem
                key={entry.domain}
                icon={moduleIcon(entry.domain)}
                label={entry.label}
                count={entry.locked ? undefined : entry.count}
                badge={
                  entry.locked ? (
                    <Lock
                      size={12}
                      strokeWidth={1.75}
                      className="sidebar-lock-icon"
                      aria-label={`${entry.label} is PIN protected`}
                    />
                  ) : entry.partialLock ? (
                    <Lock
                      size={11}
                      strokeWidth={1.75}
                      className="sidebar-lock-icon partial"
                      aria-label={`${entry.label} has PIN protected libraries`}
                    />
                  ) : undefined
                }
                active={isRouteInDomain(route, entry.domain, enabledSeries)}
                onClick={() => navigate(entry.targetRoute, 'root')}
              />
            ))}
          </SidebarGroup>
        )}

        {sidebarModel.knowledge.length > 0 && (
          <SidebarGroup label="Knowledge">
            {sidebarModel.knowledge.map((entry) => (
              <SidebarItem
                key={entry.domain}
                icon={moduleIcon(entry.domain)}
                label={entry.label}
                count={entry.locked ? undefined : entry.count}
                badge={
                  entry.locked ? (
                    <Lock
                      size={12}
                      strokeWidth={1.75}
                      className="sidebar-lock-icon"
                      aria-label={`${entry.label} is PIN protected`}
                    />
                  ) : entry.partialLock ? (
                    <Lock
                      size={11}
                      strokeWidth={1.75}
                      className="sidebar-lock-icon partial"
                      aria-label={`${entry.label} has PIN protected libraries`}
                    />
                  ) : undefined
                }
                active={isRouteInDomain(route, entry.domain, enabledSeries)}
                onClick={() => navigate(entry.targetRoute, 'root')}
              />
            ))}
          </SidebarGroup>
        )}

        <SidebarGroup label="Personal">
          <SidebarItem
            icon={<Heart size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Favorites"
            count={curationSummary.likes.total}
            active={route.page === 'likes'}
            onClick={() => navigate({ page: 'likes' }, 'root')}
          />
          <SidebarItem
            icon={<Bookmark size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Bookmarks"
            count={curationSummary.marks.total}
            active={route.page === 'marks'}
            onClick={() => navigate({ page: 'marks' }, 'root')}
          />
          <SidebarItem
            icon={
              <SettingsIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            }
            label="Settings"
            badge={
              isProtectedAndLocked ? (
                <Lock
                  size={12}
                  strokeWidth={1.75}
                  className="sidebar-lock-icon"
                  aria-label="Settings is PIN protected"
                />
              ) : undefined
            }
            active={route.page === 'settings'}
            onClick={() => navigate({ page: 'settings' }, 'root')}
          />
        </SidebarGroup>
      </SidebarNav>

      <SidebarFooter>
        <SidebarUser
          name={displayName}
          email={displayEmail}
          avatar={userAvatar}
          tooltip={displayName}
          signOutLabel={
            authStatus.hasProtection
              ? authStatus.unlocked
                ? 'Lock protected'
                : 'Unlock PIN'
              : undefined
          }
          onSignOut={
            authStatus.hasProtection
              ? authStatus.unlocked
                ? lock
                : () => {
                    setDrawerOpen(false);
                    setUnlockDialogOpen(true);
                  }
              : undefined
          }
        />
      </SidebarFooter>
    </Sidebar>
  );

  return (
    <LinkProvider render={HistoryLink}>
      <div
        ref={shellWrapRef}
        aria-hidden={stageModalOpen ? 'true' : undefined}
        style={{ display: 'contents' }}
      >
        <AppShell
          className={miniAudio ? 'folio-shell has-mini-audio' : 'folio-shell'}
        >
          <AppSkipLink href="#main-content">Skip to content</AppSkipLink>

          <div className="folio-desktop-rail">
            <SidebarProvider
              collapsed={collapsed}
              onCollapsedChange={setCollapsed}
              storageKey="folio-sidebar-collapsed"
            >
              {renderSidebar(false)}
            </SidebarProvider>
          </div>
          <SidebarDrawer
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            id="folio-sidebar-drawer"
            returnFocusRef={mobileTriggerRef}
          >
            {renderSidebar(true)}
          </SidebarDrawer>

          <AppMain>
            <AppHeader
              className="folio-app-header"
              titleAs="span"
              leading={
                <AppHeaderMenuButton
                  ref={mobileTriggerRef}
                  className="folio-mobile-menu-btn"
                  aria-expanded={drawerOpen}
                  aria-controls="folio-sidebar-drawer"
                  onClick={() => setDrawerOpen(true)}
                />
              }
              breadcrumbs={
                !isMobile && ancestorTrail.length > 0
                  ? ancestorTrail
                  : undefined
              }
              breadcrumbsLabel="Archive navigation"
              title={currentTrail?.label}
              actions={
                <>
                  <HeaderAction
                    label="Global search (⌘K)"
                    onClick={() => setSearchOpen(true)}
                  >
                    <Search size={16} strokeWidth={1.5} aria-hidden="true" />
                  </HeaderAction>
                  <HeaderAction label="Refresh index" onClick={scan}>
                    <RefreshCw
                      size={16}
                      strokeWidth={1.5}
                      className={scanning ? 'spin' : undefined}
                      aria-hidden="true"
                    />
                  </HeaderAction>
                  <ThemeToggle />
                </>
              }
            />

            <ContentIsland
              className="folio-island"
              data-restored={nav.restored ? 'true' : undefined}
            >
              {moduleBarContext && (
                <ModuleBar
                  domain={moduleBarContext.domain}
                  series={moduleBarContext.series}
                  route={route}
                  authStatus={authStatus}
                  totalModels={archiveData.stats.models}
                  onSelectRoute={(next) => navigate(next, 'root')}
                />
              )}
              {inlineLockState ? (
                <PinView
                  inline
                  client={client}
                  scopeLabel={inlineLockState.label}
                  onUnlock={handleUnlock}
                />
              ) : route.page === 'series' ? (
                <ArchiveView
                  key={route.id || defaultSeriesId}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id || defaultSeriesId}
                  viewMode={route.view}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onChangeViewMode={(view) =>
                    navigate(
                      {
                        page: 'series',
                        id: route.id || defaultSeriesId,
                        view,
                      },
                      'replace',
                    )
                  }
                  onOpenModel={openModel}
                  onOpenAlbum={openAlbum}
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'books' ? (
                <BooksView
                  key={route.id}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenReader={openBookReader}
                  latestBookProgress={latestBookProgress}
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'courses' ? (
                <CoursesView
                  key={route.id}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenTitle={(t) =>
                    navigate({ page: 'course_title', id: t.id }, 'push')
                  }
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'course_title' ? (
                <CourseTitleView
                  key={route.id}
                  client={client}
                  titleId={route.id}
                  scanRevision={scanRevision}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onPlayItem={(item, playlist) => {
                    openVideoPlayer({ kind: 'cinema', item, playlist });
                  }}
                  onOpenAttachmentImage={setAttachmentImageModal}
                  onLoaded={setLoadedTitle}
                  onError={handleError}
                />
              ) : route.page === 'radio' ? (
                <RadioView
                  key={route.id}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenTitle={(t) =>
                    navigate({ page: 'radio_title', id: t.id }, 'push')
                  }
                  onPlayAudio={startAudioPlayback}
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'radio_title' ? (
                <RadioTitleView
                  key={route.id}
                  client={client}
                  titleId={route.id}
                  scanRevision={scanRevision}
                  activeAudioItemId={
                    miniAudio?.queue[miniAudio.currentIndex]?.item.id || null
                  }
                  onBack={handleBack}
                  backLabel={backLabel}
                  onPlayAudio={startAudioPlayback}
                  onOpenAttachmentImage={setAttachmentImageModal}
                  onLoaded={setLoadedTitle}
                  onError={handleError}
                />
              ) : route.page === 'cinema' ? (
                <CinemaView
                  key={route.id}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenTitle={openTitle}
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'title' ? (
                <CinemaTitleView
                  key={route.id}
                  client={client}
                  titleId={route.id}
                  scanRevision={scanRevision}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onPlayItem={(item, playlist) => {
                    openVideoPlayer({ kind: 'cinema', item, playlist });
                  }}
                  onLoaded={setLoadedTitle}
                  onError={handleError}
                />
              ) : route.page === 'timeline' ? (
                <TimelineView
                  key={route.id}
                  client={client}
                  archive={archiveData}
                  seriesId={route.id}
                  viewMode={route.view}
                  selectedYear={route.year}
                  columns={grid}
                  setColumns={setGrid}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onChangeView={(view, year) =>
                    navigate(
                      {
                        page: 'timeline',
                        id: route.id,
                        view,
                        ...(year !== undefined ? { year } : {}),
                      },
                      'replace',
                    )
                  }
                  onOpenEvent={openTimelineEvent}
                  onOpenPhoto={(asset, list) =>
                    openTimelinePhoto(asset, list, true, false)
                  }
                  onStartSlideshow={(list) => {
                    if (list.length)
                      openTimelinePhoto(list[0], list, true, true);
                  }}
                  onOpenVideo={(asset, playlist) =>
                    openVideoPlayer({ kind: 'timeline', asset, playlist })
                  }
                  onScan={scan}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'timeline_event' ? (
                <TimelineEventView
                  key={route.id}
                  client={client}
                  eventId={route.id}
                  columns={grid}
                  setColumns={setGrid}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenEvent={openTimelineEvent}
                  onOpenPhoto={(asset, list) =>
                    openTimelinePhoto(asset, list, false, false)
                  }
                  onStartSlideshow={(list) => {
                    if (list.length)
                      openTimelinePhoto(list[0], list, false, true);
                  }}
                  onOpenVideo={(asset, playlist) =>
                    openVideoPlayer({ kind: 'timeline', asset, playlist })
                  }
                  onLoaded={setLoadedTimelineEvent}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'models' ? (
                <ModelsView
                  client={client}
                  archive={archiveData}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onOpenModel={(m) => openModel(m)}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'model' ? (
                <ModelView
                  key={`${route.id}:${route.series || ''}`}
                  client={client}
                  modelId={route.id}
                  initialSeries={route.series}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onChangeSeriesScope={(nextSeries) =>
                    navigate(
                      {
                        page: 'model',
                        id: route.id,
                        ...(nextSeries ? { series: nextSeries } : {}),
                      },
                      'replace',
                    )
                  }
                  onOpenAlbum={openAlbum}
                  onOpenVideo={(v, list) => {
                    openVideoPlayer({
                      kind: 'video',
                      video: v,
                      playlist: list,
                    });
                  }}
                  onModelLoaded={setLoadedModel}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'album' ? (
                loadingAlbum || !album || album.id !== route.id ? (
                  <AlbumSkeleton columns={grid} />
                ) : (
                  <AlbumView
                    key={album.id}
                    client={client}
                    album={album}
                    columns={grid}
                    setColumns={setGrid}
                    pageCache={pageCache}
                    onBack={handleBack}
                    backLabel={backLabel}
                    openLight={(idx) =>
                      openLightbox({
                        photos: albumToLightboxPhotos(album),
                        index: idx,
                        playing: false,
                      })
                    }
                    startSlide={() =>
                      openLightbox({
                        photos: albumToLightboxPhotos(album),
                        index: 0,
                        playing: true,
                      })
                    }
                  />
                )
              ) : route.page === 'likes' || route.page === 'marks' ? (
                <CurationView
                  key={route.page}
                  action={route.page === 'likes' ? 'like' : 'mark'}
                  client={client}
                  authStatus={authStatus}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onRequestUnlock={() => setUnlockDialogOpen(true)}
                  onOpenSeries={(s) => openSeries(s, 'push')}
                  onOpenModel={(m) => openModel(m)}
                  onOpenTitle={openTitle}
                  onPlayMediaItem={openMediaItem}
                  onOpenBook={openBookDetail}
                  onOpenTimelineEvent={openTimelineEvent}
                  onOpenTimelineAsset={openTimelineAssetAny}
                  onOpenAlbum={openAlbum}
                  onOpenVideo={(v, list) => {
                    openVideoPlayer({
                      kind: 'video',
                      video: v,
                      playlist: list,
                    });
                  }}
                  onOpenImage={openImageList}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'search' ? (
                <SearchView
                  key={`${route.q}:${route.domain || ''}:${route.type || ''}`}
                  client={client}
                  query={route.q}
                  initialDomain={route.domain}
                  initialType={route.type}
                  authStatus={authStatus}
                  scanRevision={scanRevision}
                  pageCache={pageCache}
                  onBack={handleBack}
                  backLabel={backLabel}
                  onRequestUnlock={() => setUnlockDialogOpen(true)}
                  onUpdateRoute={(q, domain, type) =>
                    navigate(
                      {
                        page: 'search',
                        q,
                        ...(domain ? { domain } : {}),
                        ...(type ? { type } : {}),
                      },
                      'replace',
                    )
                  }
                  onOpenSeries={(s) => openSeries(s, 'push')}
                  onOpenModel={(m) => openModel(m)}
                  onOpenTitle={openTitle}
                  onPlayMediaItem={openMediaItem}
                  onOpenBook={openBookDetail}
                  onOpenTimelineEvent={openTimelineEvent}
                  onOpenTimelineAsset={openTimelineAssetAny}
                  onOpenAlbum={openAlbum}
                  onOpenVideo={(v, list) => {
                    openVideoPlayer({
                      kind: 'video',
                      video: v,
                      playlist: list,
                    });
                  }}
                  onOpenImage={openImageList}
                  onError={handleError}
                  onScrollTop={() => scrollIslandTop('smooth')}
                />
              ) : route.page === 'settings' ? (
                <SettingsView
                  client={client}
                  settings={settings}
                  data={archiveData}
                  scanning={scanning}
                  onBack={handleBack}
                  backLabel={backLabel}
                  save={save}
                  scan={scan}
                  lock={lock}
                  onAddRoot={addRoot}
                  onDeleteRoot={deleteRoot}
                  onAddCinemaLibrary={addCinemaLibrary}
                  onToggleSeries={toggleSeries}
                  onDeleteSeries={deleteSeries}
                />
              ) : (
                <Loading variant="gallery" />
              )}
            </ContentIsland>
            <ScrollTopFab containerRef={shellWrapRef} />
          </AppMain>
        </AppShell>
      </div>

      <GlobalSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        client={client}
        onSelectSeries={(s) => openSeries(s, 'push')}
        onSelectModel={(m) => openModel(m)}
        onSelectTitle={openTitle}
        onSelectMediaItem={(item) => openMediaItem(item, [item])}
        onSelectBook={openBookDetail}
        onSelectTimelineEvent={(ev) => openTimelineEvent(ev.id)}
        onSelectTimelineAsset={openTimelineAssetAny}
        onSelectAlbum={openAlbum}
        onSelectVideo={(v) => {
          openVideoPlayer({ kind: 'video', video: v, playlist: [v] });
        }}
        onSelectImage={openImageList}
        onViewAll={(q) => navigate({ page: 'search', q })}
        onRequestUnlock={() => setUnlockDialogOpen(true)}
        onError={handleError}
      />

      <Dialog open={unlockDialogOpen} onOpenChange={setUnlockDialogOpen}>
        <DialogContent className="pin-dialog">
          <DialogHeader className="sr-only">
            <DialogTitle>Unlock protected modules</DialogTitle>
            <DialogDescription>
              Enter your PIN to access protected modules in this session.
            </DialogDescription>
          </DialogHeader>
          <PinView
            inline
            client={client}
            scopeLabel="Protected Modules"
            onUnlock={handleUnlock}
          />
        </DialogContent>
      </Dialog>

      {playerSource && (
        <CinemaPlayer
          client={client}
          source={playerSource}
          onSelectCinemaItem={(next) =>
            setPlayerSource((prev) =>
              prev?.kind === 'cinema'
                ? { ...prev, item: next }
                : { kind: 'cinema', item: next, playlist: [next] },
            )
          }
          onSelectVideo={(next) =>
            setPlayerSource((prev) =>
              prev?.kind === 'video'
                ? { ...prev, video: next }
                : { kind: 'video', video: next, playlist: [next] },
            )
          }
          onSelectTimelineAsset={(next) =>
            setPlayerSource((prev) =>
              prev?.kind === 'timeline'
                ? { ...prev, asset: next }
                : { kind: 'timeline', asset: next, playlist: [next] },
            )
          }
          onProgressChange={(itemId, progress) => {
            setPlayerSource((prev) =>
              prev?.kind === 'cinema'
                ? {
                    ...prev,
                    item:
                      prev.item.id === itemId
                        ? { ...prev.item, progress }
                        : prev.item,
                    playlist: prev.playlist?.map((p) =>
                      p.id === itemId ? { ...p, progress } : p,
                    ),
                  }
                : prev,
            );
            setLoadedTitle((prev) =>
              prev
                ? {
                    ...prev,
                    items: prev.items.map((p) =>
                      p.id === itemId ? { ...p, progress } : p,
                    ),
                  }
                : null,
            );
          }}
          onClose={() => setPlayerSource(null)}
        />
      )}

      {lightbox && (
        <LightboxView
          photos={lightbox.photos}
          index={lightbox.index}
          playing={lightbox.playing}
          interval={
            settings?.slideInterval ||
            authStatus.preferences?.slideInterval ||
            3
          }
          onOpenAlbum={
            lightbox.allowOpenAlbum
              ? lightbox.openContainerKind === 'timeline_event'
                ? openTimelineEvent
                : openAlbum
              : undefined
          }
          openAlbumLabel={
            lightbox.openContainerKind === 'timeline_event'
              ? 'Open event'
              : 'Open album'
          }
          onClose={() => {
            setLightbox(null);
            if (document.fullscreenElement)
              void document.exitFullscreen().catch(() => {});
          }}
        />
      )}

      {readerSession && (
        <Suspense fallback={null}>
          <LazyBookReader
            client={client}
            session={readerSession}
            appDark={
              typeof document !== 'undefined' &&
              document.documentElement.classList.contains('dark')
            }
            onProgressChange={(bookId, progress) => {
              setLatestBookProgress({ bookId, progress });
              setBookModalDetail((prev) =>
                prev && prev.book.id === bookId
                  ? {
                      ...prev,
                      book: { ...prev.book, progress },
                      files: prev.files.map((f) =>
                        f.id === progress.fileId ? { ...f, progress } : f,
                      ),
                    }
                  : prev,
              );
            }}
            onClose={() => setReaderSession(null)}
          />
        </Suspense>
      )}

      <BookDetailModal
        open={bookModalOpen}
        onOpenChange={setBookModalOpen}
        detail={bookModalDetail}
        loading={bookModalLoading}
        onRead={(book, file) =>
          openBookReader({
            book,
            files:
              bookModalDetail?.book.id === book.id
                ? bookModalDetail.files
                : undefined,
            fileId: file?.id ?? null,
          })
        }
      />

      <Dialog
        open={Boolean(attachmentImageModal)}
        onOpenChange={(open) => {
          if (!open) setAttachmentImageModal(null);
        }}
      >
        <DialogContent className="attachment-preview-dialog">
          {attachmentImageModal && (
            <>
              <DialogHeader>
                <DialogTitle>{attachmentImageModal.filename}</DialogTitle>
                <DialogDescription>Companion visual material</DialogDescription>
              </DialogHeader>
              <div className="attachment-preview-stage">
                <img
                  src={attachmentImageModal.url}
                  alt={attachmentImageModal.filename}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {miniAudio && (
        <MiniAudioPlayer
          client={client}
          state={miniAudio}
          onChangeIndex={(currentIndex) =>
            setMiniAudio((prev) => (prev ? { ...prev, currentIndex } : null))
          }
          onOpenShow={(titleId) =>
            navigate({ page: 'radio_title', id: titleId }, 'push')
          }
          onOpenAttachmentImage={setAttachmentImageModal}
          onProgressSynced={(itemId, positionSec, durationSec, completed) => {
            const nextProgress = {
              positionSec,
              durationSec,
              completed,
              updatedAt: Date.now(),
            };
            setMiniAudio((prev) =>
              prev
                ? {
                    ...prev,
                    queue: prev.queue.map((q) =>
                      q.item.id === itemId
                        ? { ...q, item: { ...q.item, progress: nextProgress } }
                        : q,
                    ),
                  }
                : null,
            );
            setLoadedTitle((prev) =>
              prev
                ? {
                    ...prev,
                    items: prev.items.map((p) =>
                      p.id === itemId ? { ...p, progress: nextProgress } : p,
                    ),
                  }
                : null,
            );
          }}
          onClose={() => setMiniAudio(null)}
        />
      )}

      <Toaster />
    </LinkProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <AccentProvider
      paletteOverrides={{
        primary: { light: '358 74% 46%', dark: '358 85% 66%' },
      }}
    >
      <TooltipProvider delayDuration={0}>
        <CurationProvider controller={curationController}>
          <App />
        </CurationProvider>
      </TooltipProvider>
    </AccentProvider>
  </ThemeProvider>,
);
