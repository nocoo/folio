import {
  useCallback,
  useEffect,
  useLayoutEffect,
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
  Bookmark,
  Camera,
  Heart,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Users,
} from '@nocoo/basalt/icons';
import { AccentProvider } from '@nocoo/basalt/providers/accent';
import '@nocoo/basalt/fonts.css';
import '@nocoo/basalt/styles/standalone';
import './style.css';
import { ApiError, createClient } from './api/client';
import type {
  AlbumDetail,
  AlbumSummary,
  AuthUser,
  ImageItem,
  LightboxPhoto,
  Model,
  ModelDetailResponse,
  SeriesPayload,
  Settings,
  Video,
} from './api/types';
import {
  type Route,
  albumColumns,
  albumToLightboxPhotos,
  albumViewModel,
  archiveViewModel,
  authViewModel,
  createNavigationHistory,
  createPageStateCache,
  curationViewModel,
  emptyArchive,
  formatRoute,
  imagesToLightboxPhotos,
  isGlobalSearchShortcut,
  parseRoute,
  resolveFallbackBackRoute,
  settingsViewModel,
} from './viewmodels';
import {
  CurationProvider,
  useCurationSummary,
} from './components/curation-context';
import { GlobalSearch } from './components/GlobalSearch';
import {
  AlbumSkeleton,
  CurationActions,
  Loading,
  issue,
} from './components/ui';
import { VideoPlayer } from './components/video-player';
import { PinView } from './views/PinView';
import { ArchiveView } from './views/ArchiveView';
import { ModelsView } from './views/ModelsView';
import { CurationView } from './views/CurationView';
import { ModelView } from './views/ModelView';
import { AlbumView } from './views/AlbumView';
import { LightboxView } from './views/LightboxView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';

const client = createClient();
const auth = authViewModel(client);
const albums = albumViewModel(client);
const preferences = settingsViewModel(client);
const curationController = curationViewModel(client);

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
  useEffect(() => {
    const island = containerRef.current?.querySelector('.folio-island');
    if (!island) return;
    const onScroll = () => setVisible(island.scrollTop > 420);
    onScroll();
    island.addEventListener('scroll', onScroll, { passive: true });
    return () => island.removeEventListener('scroll', onScroll);
  }, [containerRef]);

  return (
    <button
      type="button"
      className={visible ? 'scroll-top-btn visible' : 'scroll-top-btn'}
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
};

function App() {
  const isMobile = useIsMobile();
  const [locked, setLocked] = useState<boolean | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [archiveData, setArchiveData] = useState<SeriesPayload>(emptyArchive);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [route, setRoute] = useState<Route>(() =>
    parseRoute(window.location.hash),
  );
  const [pageCache] = useState(() => createPageStateCache(24));
  const navHistoryRef = useRef<ReturnType<
    typeof createNavigationHistory
  > | null>(null);
  if (!navHistoryRef.current) {
    navHistoryRef.current = createNavigationHistory(
      formatRoute(parseRoute(window.location.hash)),
    );
  }
  const pushedHistoryRef = useRef(0);
  const ignoreHashRef = useRef<string | null>(null);
  const pendingScrollRef = useRef<{
    routeKey: string;
    scrollTop: number;
  } | null>(null);
  const [restoredView, setRestoredView] = useState(false);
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
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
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
  const [fallback, setFallback] = useState(false);

  const openLightbox = useCallback((session: LightboxSession) => {
    if (!wasLightboxOpenRef.current) {
      lightboxOpenerRef.current = document.activeElement as HTMLElement | null;
    }
    setLightbox(session);
  }, []);

  // Coordinate inert background with post-close focus restoration so focus never lands on BODY.
  useLayoutEffect(() => {
    const el = shellWrapRef.current as
      (HTMLDivElement & { inert?: boolean }) | null;
    if (lightbox) {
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
  }, [lightbox]);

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

  const navigate = useCallback(
    (next: Route, mode: 'push' | 'root' | 'replace' = 'push') => {
      const nextHash = formatRoute(next);
      const scrollTop = getIslandScrollTop();
      const history = navHistoryRef.current!;
      if (mode === 'replace') {
        history.replace(nextHash, scrollTop);
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, '', nextHash);
        }
        setRestoredView(false);
        setRoute(next);
        setDrawerOpen(false);
        return;
      }
      if (mode === 'root') {
        history.root(nextHash, scrollTop);
        pushedHistoryRef.current = 0;
        if (window.location.hash !== nextHash) {
          ignoreHashRef.current = nextHash;
          window.location.hash = nextHash;
        }
        pendingScrollRef.current = { routeKey: nextHash, scrollTop: 0 };
        setRestoredView(false);
        setRoute(next);
        setDrawerOpen(false);
        return;
      }
      const prevHash = history.current().hash;
      history.push(nextHash, scrollTop);
      if (nextHash !== prevHash) {
        pushedHistoryRef.current += 1;
        if (window.location.hash !== nextHash) {
          ignoreHashRef.current = nextHash;
          window.location.hash = nextHash;
        }
      }
      pendingScrollRef.current = { routeKey: nextHash, scrollTop: 0 };
      setRestoredView(false);
      setRoute(next);
      setDrawerOpen(false);
    },
    [getIslandScrollTop],
  );

  const goBack = useCallback(() => {
    const history = navHistoryRef.current!;
    if (!history.canGoBack()) return;
    if (pushedHistoryRef.current > 0) {
      window.history.back();
      return;
    }
    const popped = history.pop(getIslandScrollTop());
    if (!popped) return;
    if (window.location.hash !== popped.hash) {
      window.history.replaceState(null, '', popped.hash);
    }
    pendingScrollRef.current = {
      routeKey: popped.hash,
      scrollTop: popped.restoreScroll,
    };
    setRestoredView(true);
    setRoute(parseRoute(popped.hash));
    setDrawerOpen(false);
  }, [getIslandScrollTop]);

  useEffect(() => {
    const onHash = () => {
      const nextRoute = parseRoute(window.location.hash);
      const nextHash = formatRoute(nextRoute);
      if (ignoreHashRef.current === nextHash) {
        ignoreHashRef.current = null;
        return;
      }
      ignoreHashRef.current = null;
      const sync = navHistoryRef.current!.syncExternalHash(
        nextHash,
        getIslandScrollTop(),
      );
      if (sync.action === 'noop') return;
      if (sync.action === 'back' && pushedHistoryRef.current > 0) {
        pushedHistoryRef.current -= 1;
      } else if (sync.action === 'forward') {
        pushedHistoryRef.current += 1;
      }
      if (sync.restoreScroll !== null) {
        pendingScrollRef.current = {
          routeKey: nextHash,
          scrollTop: sync.restoreScroll,
        };
      }
      setRestoredView(sync.restored);
      setRoute(nextRoute);
      setDrawerOpen(false);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [getIslandScrollTop]);

  const currentHash = formatRoute(route);
  const routeAlbumId = route.page === 'album' ? route.id : '';
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.routeKey !== currentHash) return;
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
  }, [currentHash, routeAlbumId, loadingAlbum, album]);

  useEffect(() => {
    if (locked !== false) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightbox || video) return;
      if (isGlobalSearchShortcut(e)) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locked, lightbox, video]);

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
        setVideo(null);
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
            src="/logo-mark.png?v=0.4.0"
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
  const defaultSeriesId = enabledSeries[0]?.id || 'studio';
  const activeSeriesId =
    route.page === 'series'
      ? route.id || defaultSeriesId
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

  const canGoBack = navHistoryRef.current.canGoBack();
  const fallbackBack = !canGoBack
    ? resolveFallbackBackRoute(route, {
        album:
          album && album.id === (route.page === 'album' ? route.id : '')
            ? album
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
              src="/logo-mark.png?v=0.4.0"
              alt="Folio"
              className="brand-mark-sm"
            />
          }
          name="Folio"
          version="v0.4.0"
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
        <SidebarGroup label="Library">
          <SidebarItem
            icon={<Users size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Models"
            count={archiveData.stats.models}
            active={
              route.page === 'models' ||
              (route.page === 'model' && !route.series)
            }
            onClick={() => navigate({ page: 'models' }, 'root')}
          />
          {enabledSeries.map((item) => (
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
    <>
      <div
        ref={shellWrapRef}
        aria-hidden={lightbox ? 'true' : undefined}
        style={{ display: 'contents' }}
      >
        <AppShell layout="workspace" className="folio-shell">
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
                data-restored={restoredView ? 'true' : undefined}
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
                    onOpenVideo={(v) => {
                      setVideo(v);
                      setFallback(false);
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
                    onOpenSeries={(s) =>
                      navigate(
                        { page: 'series', id: s.id, view: 'models' },
                        'push',
                      )
                    }
                    onOpenModel={(m) => openModel(m)}
                    onOpenAlbum={openAlbum}
                    onOpenVideo={(v) => {
                      setVideo(v);
                      setFallback(false);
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
                    onOpenSeries={(s) =>
                      navigate(
                        { page: 'series', id: s.id, view: 'models' },
                        'push',
                      )
                    }
                    onOpenModel={(m) => openModel(m)}
                    onOpenAlbum={openAlbum}
                    onOpenVideo={(v) => {
                      setVideo(v);
                      setFallback(false);
                    }}
                    onOpenImage={openImageList}
                    onError={handleError}
                    onScrollTop={() => scrollIslandTop('smooth')}
                  />
                ) : route.page === 'settings' ? (
                  <SettingsView
                    settings={settings}
                    data={archiveData}
                    scanning={scanning}
                    onBack={handleBack}
                    backLabel={backLabel}
                    save={save}
                    scan={scan}
                    lock={lock}
                  />
                ) : (
                  <Loading />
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
        onSelectSeries={(s) =>
          navigate({ page: 'series', id: s.id, view: 'models' })
        }
        onSelectModel={(m) => openModel(m)}
        onSelectAlbum={openAlbum}
        onSelectVideo={(v) => {
          setVideo(v);
          setFallback(false);
        }}
        onSelectImage={openImageList}
        onViewAll={(q) => navigate({ page: 'search', q })}
        onError={handleError}
      />

      <Dialog
        open={!!video}
        onOpenChange={(open) => {
          if (!open) setVideo(null);
        }}
      >
        <DialogContent size="xl" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="video-dialog-header">
            <DialogTitle>{video?.title || 'Film'}</DialogTitle>
            {video && (
              <CurationActions
                kind="video"
                id={video.id}
                title={video.title}
                liked={video.liked}
                marked={video.marked}
                variant="outline"
              />
            )}
          </div>
          {video && (
            <VideoPlayer
              video={video}
              transcode={archiveData.capabilities?.videoTranscode}
              fallback={fallback}
              onError={() => setFallback(true)}
            />
          )}
        </DialogContent>
      </Dialog>

      {lightbox && (
        <LightboxView
          photos={lightbox.photos}
          index={lightbox.index}
          playing={lightbox.playing}
          interval={settings?.slideInterval || 3}
          onOpenAlbum={lightbox.allowOpenAlbum ? openAlbum : undefined}
          onClose={() => {
            setLightbox(null);
            if (document.fullscreenElement)
              void document.exitFullscreen().catch(() => {});
          }}
        />
      )}

      <Toaster />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <AccentProvider
      paletteOverrides={{
        primary: { light: '358 74% 46%', dark: '358 85% 66%' },
      }}
    >
      <LinkProvider>
        <TooltipProvider delayDuration={0}>
          <CurationProvider controller={curationController}>
            <App />
          </CurationProvider>
        </TooltipProvider>
      </LinkProvider>
    </AccentProvider>
  </ThemeProvider>,
);
