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
  curationViewModel,
  emptyArchive,
  formatRoute,
  imagesToLightboxPhotos,
  isGlobalSearchShortcut,
  parseRoute,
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
    (next: Route) => {
      const hash = formatRoute(next);
      if (window.location.hash !== hash) window.location.hash = hash;
      setRoute(next);
      setDrawerOpen(false);
      scrollIslandTop('instant');
    },
    [scrollIslandTop],
  );

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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
        navigate({ page: 'models' });
        handleError(e);
      })
      .finally(() => {
        if (!cancelled) setLoadingAlbum(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locked, route, album, scanRevision, navigate, handleError, openLightbox]);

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
        navigate({ page: 'series', id: '', view: 'models' });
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
      setAlbum(null);
      navigate({ page: 'album', id });
    },
    [navigate],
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
            onClick={() => navigate({ page: 'models' })}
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
                navigate({ page: 'series', id: item.id, view: 'models' })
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
            onClick={() => navigate({ page: 'likes' })}
          />
          <SidebarItem
            icon={<Bookmark size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Marks"
            count={curationSummary.marks.total}
            active={route.page === 'marks'}
            onClick={() => navigate({ page: 'marks' })}
          />
          <SidebarItem
            icon={<Search size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Search"
            active={route.page === 'search'}
            onClick={() => navigate({ page: 'search', q: '' })}
          />
          <SidebarItem
            icon={
              <SettingsIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            }
            label="Settings"
            active={route.page === 'settings'}
            onClick={() => navigate({ page: 'settings' })}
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
              <ContentIsland className="folio-island">
                {route.page === 'series' ? (
                  <ArchiveView
                    client={client}
                    archive={archiveData}
                    seriesId={route.id || defaultSeriesId}
                    viewMode={route.view}
                    scanRevision={scanRevision}
                    onChangeViewMode={(view) =>
                      navigate({
                        page: 'series',
                        id: route.id || defaultSeriesId,
                        view,
                      })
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
                    onOpenModel={(m) => openModel(m)}
                    onError={handleError}
                    onScrollTop={() => scrollIslandTop('smooth')}
                  />
                ) : route.page === 'model' ? (
                  <ModelView
                    client={client}
                    modelId={route.id}
                    initialSeries={route.series}
                    scanRevision={scanRevision}
                    onChangeSeriesScope={(nextSeries) =>
                      navigate({
                        page: 'model',
                        id: route.id,
                        ...(nextSeries ? { series: nextSeries } : {}),
                      })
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
                      client={client}
                      album={album}
                      columns={grid}
                      setColumns={setGrid}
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
                    onOpenSeries={(s) =>
                      navigate({ page: 'series', id: s.id, view: 'models' })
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
                    client={client}
                    query={route.q}
                    initialType={route.type}
                    scanRevision={scanRevision}
                    onUpdateRoute={(q, type) =>
                      navigate({ page: 'search', q, ...(type ? { type } : {}) })
                    }
                    onOpenSeries={(s) =>
                      navigate({ page: 'series', id: s.id, view: 'models' })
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
