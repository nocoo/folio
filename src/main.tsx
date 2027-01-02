import {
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
  Radio,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Tv,
  Users,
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
  AuthUser,
  Book,
  BookDetailResponse,
  CinemaItem,
  CinemaTitle,
  CinemaTitleDetailResponse,
  ImageItem,
  LightboxPhoto,
  MediaAttachment,
  Model,
  ModelDetailResponse,
  Series,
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
  computeFabDodgeOffset,
  createBrowserHistoryAdapter,
  createHistoryRouter,
  createMiniAudioState,
  createPageStateCache,
  curationViewModel,
  emptyArchive,
  formatRoute,
  imagesToLightboxPhotos,
  isGlobalSearchShortcut,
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
import { AlbumSkeleton, Loading, issue } from './components/ui';
import { CinemaPlayer, type PlaybackSource } from './components/CinemaPlayer';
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

function cinemaPresetIcon(preset?: SeriesUiPreset) {
  if (preset === 'tv')
    return <Tv size={16} strokeWidth={1.5} aria-hidden="true" />;
  if (preset === 'education')
    return <GraduationCap size={16} strokeWidth={1.5} aria-hidden="true" />;
  if (preset === 'children')
    return <Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />;
  return <Film size={16} strokeWidth={1.5} aria-hidden="true" />;
}

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2)
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'FS';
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

function ScrollTopFab({
  containerRef,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [visible, setVisible] = useState(false);
  const [dodgeY, setDodgeY] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const frame = containerRef.current;
    const island = frame?.querySelector<HTMLElement>('.folio-island');
    if (!frame || !island) return;
    const sync = () => {
      const show = island.scrollTop > 420;
      setVisible(show);
      if (!show) {
        setDodgeY(0);
        return;
      }
      const bottomNav = island.querySelector<HTMLElement>(
        '[data-pagination-placement="bottom"] [data-slot="pagination"]',
      );
      const btn = btnRef.current;
      if (!bottomNav || !btn) {
        setDodgeY(0);
        return;
      }
      const barRect = bottomNav.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      const right = parseFloat(cs.right) || 32;
      const bottom = parseFloat(cs.bottom) || 28;
      const width = btn.offsetWidth || 40;
      const height = btn.offsetHeight || 40;
      const restingFab = {
        left: frameRect.right - right - width,
        right: frameRect.right - right,
        top: frameRect.bottom - bottom - height,
        bottom: frameRect.bottom - bottom,
      };
      setDodgeY(computeFabDodgeOffset(restingFab, barRect, 12));
    };
    sync();
    island.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      island.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [containerRef]);

  return (
    <button
      ref={btnRef}
      type="button"
      className={visible ? 'scroll-top-btn visible' : 'scroll-top-btn'}
      style={
        dodgeY
          ? ({ '--fab-dodge-y': `${dodgeY}px` } as React.CSSProperties)
          : undefined
      }
      aria-label="Back to top"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={() =>
        containerRef.current?.querySelector('.folio-island')?.scrollTo({
          top: 0,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
        })
      }
    >
      <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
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
  const [locked, setLocked] = useState<boolean | null>(null);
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
  const islandFrameRef = useRef<HTMLDivElement>(null);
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

  const stageModalOpen = Boolean(lightbox || playerSource);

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
          islandFrameRef.current?.querySelector<HTMLElement>(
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

  const getIslandScrollTop = useCallback(
    () =>
      islandFrameRef.current?.querySelector<HTMLElement>('.folio-island')
        ?.scrollTop ?? 0,
    [],
  );

  const scrollIslandTop = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      islandFrameRef.current
        ?.querySelector('.folio-island')
        ?.scrollTo({ top: 0, behavior });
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
    if (e instanceof ApiError && e.status === 401) setLocked(true);
    else toast((e as Error).message);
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

  // Canonicalize bare root '/' to default Cinema library first (falling back to timeline/visual series).
  const firstCinemaSeries = archiveData.series.find(
    (s) => s.enabled && s.domain === 'cinema',
  );
  const firstTimelineSeries = archiveData.series.find(
    (s) => s.enabled && s.domain === 'timeline',
  );
  const firstVisualSeries = archiveData.series.find(
    (s) => s.enabled && s.domain !== 'cinema' && s.domain !== 'timeline',
  );
  const firstEnabledSeries =
    firstCinemaSeries || firstTimelineSeries || firstVisualSeries;
  useEffect(() => {
    if (route.page === 'series' && !route.id && firstEnabledSeries) {
      if (firstEnabledSeries.domain === 'cinema') {
        navigate({ page: 'cinema', id: firstEnabledSeries.id }, 'replace');
      } else if (firstEnabledSeries.domain === 'timeline') {
        navigate(
          { page: 'timeline', id: firstEnabledSeries.id, view: 'waterfall' },
          'replace',
        );
      } else {
        navigate(
          { page: 'series', id: firstEnabledSeries.id, view: route.view },
          'replace',
        );
      }
    }
  }, [route, firstEnabledSeries, navigate]);

  const routeAlbumId = route.page === 'album' ? route.id : '';
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.entryKey !== nav.key) return;
    if (routeAlbumId && (loadingAlbum || !album || album.id !== routeAlbumId)) {
      return;
    }
    pendingScrollRef.current = null;
    const island =
      islandFrameRef.current?.querySelector<HTMLElement>('.folio-island');
    if (!island) return;
    island.scrollTop = pending.scrollTop;
    if (pending.scrollTop > 0) {
      const raf = requestAnimationFrame(() => {
        if (island.scrollTop !== pending.scrollTop) {
          island.scrollTop = pending.scrollTop;
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [nav.key, nav.path, routeAlbumId, loadingAlbum, album]);

  useEffect(() => {
    if (locked !== false) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightbox || playerSource) return;
      if (isGlobalSearchShortcut(e)) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locked, lightbox, playerSource]);

  useEffect(() => {
    void auth
      .status()
      .then((s) => {
        setLocked(!s.unlocked);
        setUser(s.user ?? null);
      })
      .catch(handleError);
  }, [handleError]);

  useEffect(() => {
    if (locked === false) {
      void archive.refresh().catch(handleError);
      void curationController.loadSummary().catch(handleError);
      void preferences
        .load()
        .then((s) => {
          setSettings(s);
          setGrid(albumColumns(s.gridColumns, window.innerWidth));
        })
        .catch(handleError);
    }
    return () => archive.stop();
  }, [locked, archive, handleError]);

  useEffect(() => {
    const resize = () =>
      setGrid(albumColumns(settings?.gridColumns || 4, window.innerWidth));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [settings?.gridColumns]);

  const loadedAlbumRevRef = useRef(-1);

  useEffect(() => {
    if (locked !== false) return;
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
        navigate({ page: 'models' }, 'root');
        handleError(e);
      })
      .finally(() => {
        if (!cancelled) setLoadingAlbum(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    locked,
    route,
    album,
    scanRevision,
    pageCache,
    navigate,
    handleError,
    openLightbox,
  ]);

  const scan = () => {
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
      .then(() => {
        setLocked(true);
        setLightbox(null);
        setPlayerSource(null);
        setSearchOpen(false);
        pageCache.clear();
        navigate({ page: 'series', id: '', view: 'models' }, 'root');
      })
      .catch(handleError);
  };

  const save = (patch: Partial<Settings>) => {
    void preferences
      .save(patch)
      .then((s) => {
        setSettings((prev) => ({ ...(prev || {}), ...s }));
        if (patch.gridColumns !== undefined)
          setGrid(albumColumns(s.gridColumns, window.innerWidth));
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

  if (locked === null) {
    return (
      <LoadingScreen
        label="Loading Folio"
        mark={
          <img
            src="/logo-mark.png?v=0.6.1"
            alt=""
            width={80}
            height={80}
            className="loading-mark"
          />
        }
      />
    );
  }

  if (locked) {
    return <PinView client={client} onUnlock={() => setLocked(false)} />;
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

  const trail: { href?: string; label: string }[] = [];
  if (route.page === 'models') {
    trail.push({ label: 'Models' });
  } else if (route.page === 'series') {
    trail.push({ label: activeSeries?.name || 'Archive' });
  } else if (route.page === 'books') {
    trail.push({ label: activeSeries?.name || 'Books' });
  } else if (route.page === 'courses') {
    trail.push({ label: activeSeries?.name || 'Courses' });
  } else if (route.page === 'radio') {
    trail.push({ label: activeSeries?.name || 'Radio' });
  } else if (route.page === 'cinema') {
    trail.push({ label: activeSeries?.name || 'Cinema' });
  } else if (route.page === 'timeline') {
    trail.push({ label: activeSeries?.name || 'Timeline' });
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
      trail.push({ label: 'Timeline' });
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
      trail.push({ label: 'Models', href: formatRoute({ page: 'models' }) });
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
    trail.push({ label: 'Likes' });
  } else if (route.page === 'marks') {
    trail.push({ label: 'Marks' });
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

  const displayName = user?.name || 'Studio Operator';
  const displayEmail = user?.email || 'Cloudflare Access';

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
    <Sidebar resizable={!inDrawer} aria-label="Studio sidebar">
      <SidebarHeader>
        <SidebarBrand
          logo={
            <img
              src="/logo-mark.png?v=0.6.1"
              alt="Folio"
              className="brand-mark-sm"
            />
          }
          name="Folio"
          version="v0.6.1"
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

      <div className="sidebar-search-wrap">
        <SidebarSearch
          shortcut="⌘K"
          aria-label="Global search"
          onClick={() => {
            setDrawerOpen(false);
            setSearchOpen(true);
          }}
        >
          Search archive…
        </SidebarSearch>
      </div>

      <SidebarNav aria-label="Studio navigation">
        {booksSeries.length > 0 && (
          <SidebarGroup label="Books" count={booksSeries.length}>
            {booksSeries.map((item) => (
              <SidebarItem
                key={item.id}
                icon={
                  <BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />
                }
                label={item.name}
                count={item.books || 0}
                active={activeSeriesId === item.id && route.page === 'books'}
                onClick={() => navigate({ page: 'books', id: item.id }, 'root')}
              />
            ))}
          </SidebarGroup>
        )}

        {coursesSeries.length > 0 && (
          <SidebarGroup label="Courses" count={coursesSeries.length}>
            {coursesSeries.map((item) => (
              <SidebarItem
                key={item.id}
                icon={
                  <GraduationCap
                    size={16}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                }
                label={item.name}
                count={item.titles || 0}
                active={
                  activeSeriesId === item.id &&
                  (route.page === 'courses' || route.page === 'course_title')
                }
                onClick={() =>
                  navigate({ page: 'courses', id: item.id }, 'root')
                }
              />
            ))}
          </SidebarGroup>
        )}

        {radioSeries.length > 0 && (
          <SidebarGroup label="Radio" count={radioSeries.length}>
            {radioSeries.map((item) => (
              <SidebarItem
                key={item.id}
                icon={<Radio size={16} strokeWidth={1.5} aria-hidden="true" />}
                label={item.name}
                count={item.titles || 0}
                active={
                  activeSeriesId === item.id &&
                  (route.page === 'radio' || route.page === 'radio_title')
                }
                onClick={() => navigate({ page: 'radio', id: item.id }, 'root')}
              />
            ))}
          </SidebarGroup>
        )}

        {cinemaSeries.length > 0 && (
          <SidebarGroup label="Cinema" count={cinemaSeries.length}>
            {cinemaSeries.map((item) => (
              <SidebarItem
                key={item.id}
                icon={cinemaPresetIcon(item.uiPreset)}
                label={item.name}
                count={item.titles || 0}
                active={
                  activeSeriesId === item.id &&
                  (route.page === 'cinema' || route.page === 'title')
                }
                onClick={() =>
                  navigate({ page: 'cinema', id: item.id }, 'root')
                }
              />
            ))}
          </SidebarGroup>
        )}

        {timelineSeries.length > 0 && (
          <SidebarGroup label="Timeline" count={timelineSeries.length}>
            {timelineSeries.map((item) => (
              <SidebarItem
                key={item.id}
                icon={
                  <Calendar size={16} strokeWidth={1.5} aria-hidden="true" />
                }
                label={item.name}
                count={item.timelineEvents || 0}
                active={
                  activeSeriesId === item.id &&
                  (route.page === 'timeline' || route.page === 'timeline_event')
                }
                onClick={() =>
                  navigate(
                    { page: 'timeline', id: item.id, view: 'waterfall' },
                    'root',
                  )
                }
              />
            ))}
          </SidebarGroup>
        )}

        <SidebarGroup label="Photos" count={visualSeries.length + 1}>
          <SidebarItem
            icon={<Users size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="All Models"
            count={archiveData.stats.models}
            active={
              route.page === 'models' ||
              (route.page === 'model' && !route.series)
            }
            onClick={() => navigate({ page: 'models' }, 'root')}
          />
          {visualSeries.map((item) => (
            <SidebarItem
              key={item.id}
              icon={<Camera size={16} strokeWidth={1.5} aria-hidden="true" />}
              label={item.name}
              count={item.models}
              active={
                activeSeriesId === item.id &&
                (route.page === 'series' ||
                  route.page === 'model' ||
                  route.page === 'album')
              }
              onClick={() =>
                navigate(
                  { page: 'series', id: item.id, view: 'models' },
                  'root',
                )
              }
            />
          ))}
        </SidebarGroup>

        <SidebarGroup label="Studio">
          <SidebarItem
            icon={<Heart size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Likes"
            count={curationSummary.likes.total}
            active={route.page === 'likes'}
            onClick={() => navigate({ page: 'likes' }, 'root')}
          />
          <SidebarItem
            icon={<Bookmark size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Marks"
            count={curationSummary.marks.total}
            active={route.page === 'marks'}
            onClick={() => navigate({ page: 'marks' }, 'root')}
          />
          <SidebarItem
            icon={<Search size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Search"
            active={route.page === 'search'}
            onClick={() => navigate({ page: 'search', q: '' }, 'root')}
          />
          <SidebarItem
            icon={
              <SettingsIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            }
            label="Settings"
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
          signOutLabel="Lock archive"
          onSignOut={lock}
        />
      </SidebarFooter>
    </Sidebar>
  );

  return (
    <LinkProvider render={HistoryLink}>
      <div
        ref={shellWrapRef}
        aria-hidden={lightbox ? 'true' : undefined}
        style={{ display: 'contents' }}
      >
        <AppShell
          layout="workspace"
          className={miniAudio ? 'folio-shell has-mini-audio' : 'folio-shell'}
        >
          <AppSkipLink href="#main-content">Skip to content</AppSkipLink>

          {!isMobile ? (
            <SidebarProvider
              collapsed={collapsed}
              onCollapsedChange={setCollapsed}
              storageKey="folio-sidebar-collapsed"
            >
              {renderSidebar(false)}
            </SidebarProvider>
          ) : (
            <SidebarDrawer
              open={drawerOpen}
              onOpenChange={setDrawerOpen}
              id="folio-sidebar-drawer"
              returnFocusRef={mobileTriggerRef}
            >
              {renderSidebar(true)}
            </SidebarDrawer>
          )}

          <AppMain>
            <AppHeader
              titleAs="span"
              leading={
                isMobile ? (
                  <AppHeaderMenuButton
                    ref={mobileTriggerRef}
                    onClick={() => setDrawerOpen(true)}
                    aria-controls="folio-sidebar-drawer"
                  />
                ) : null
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

            <div ref={islandFrameRef} className="island-frame">
              <ContentIsland
                className="folio-island"
                data-restored={nav.restored ? 'true' : undefined}
              >
                {route.page === 'series' ? (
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
                    scanRevision={scanRevision}
                    pageCache={pageCache}
                    onBack={handleBack}
                    backLabel={backLabel}
                    onOpenSeries={(s) => openSeries(s, 'push')}
                    onOpenModel={(m) => openModel(m)}
                    onOpenTitle={openTitle}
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
                    key={`${route.q}:${route.type || ''}`}
                    client={client}
                    query={route.q}
                    initialType={route.type}
                    scanRevision={scanRevision}
                    pageCache={pageCache}
                    onBack={handleBack}
                    backLabel={backLabel}
                    onUpdateRoute={(q, type) =>
                      navigate(
                        { page: 'search', q, ...(type ? { type } : {}) },
                        'replace',
                      )
                    }
                    onOpenSeries={(s) => openSeries(s, 'push')}
                    onOpenModel={(m) => openModel(m)}
                    onOpenTitle={openTitle}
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
              <ScrollTopFab containerRef={islandFrameRef} />
            </div>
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
        onSelectBook={openBookDetail}
        onSelectTimelineEvent={(ev) => openTimelineEvent(ev.id)}
        onSelectTimelineAsset={openTimelineAssetAny}
        onSelectAlbum={openAlbum}
        onSelectVideo={(v) => {
          openVideoPlayer({ kind: 'video', video: v, playlist: [v] });
        }}
        onSelectImage={openImageList}
        onViewAll={(q) => navigate({ page: 'search', q })}
        onError={handleError}
      />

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
          interval={settings?.slideInterval || 3}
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

      <BookDetailModal
        open={bookModalOpen}
        onOpenChange={setBookModalOpen}
        detail={bookModalDetail}
        loading={bookModalLoading}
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
