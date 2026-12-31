import { useCallback, useEffect, useRef, useState } from 'react';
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
  Camera,
  FolderOpen,
  Heart,
  RefreshCw,
  Settings as SettingsIcon,
} from '@nocoo/basalt/icons';
import { AccentProvider } from '@nocoo/basalt/providers/accent';
import '@nocoo/basalt/fonts.css';
import '@nocoo/basalt/styles/standalone';
import './style.css';
import { ApiError, createClient } from './api/client';
import type {
  Album,
  AuthUser,
  Index,
  Model,
  Settings,
  Video,
} from './api/types';
import {
  type Route,
  albumColumns,
  albumViewModel,
  archiveViewModel,
  authViewModel,
  emptyIndex,
  favoriteIds,
  formatRoute,
  modelDetailViewModel,
  parseRoute,
  settingsViewModel,
} from './viewmodels';
import { AlbumSkeleton, Loading, ModelSkeleton, issue } from './components/ui';
import { VideoPlayer } from './components/video-player';
import { PinView } from './views/PinView';
import { ArchiveView } from './views/ArchiveView';
import { ModelView } from './views/ModelView';
import { AlbumView } from './views/AlbumView';
import { LightboxView } from './views/LightboxView';
import { SettingsView } from './views/SettingsView';

const client = createClient();
const auth = authViewModel(client);
const detail = modelDetailViewModel(client);
const albums = albumViewModel(client);
const preferences = settingsViewModel(client);

function readFavorites(): string[] {
  try {
    return favoriteIds(
      typeof window === 'undefined' ? null : window.localStorage,
    );
  } catch {
    return [];
  }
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
  useEffect(() => {
    const island = containerRef.current?.querySelector('.folio-island');
    if (!island) return;
    const onScroll = () => setVisible(island.scrollTop > 420);
    onScroll();
    island.addEventListener('scroll', onScroll, { passive: true });
    return () => island.removeEventListener('scroll', onScroll);
  }, [containerRef]);

  if (!visible) return null;
  return (
    <button
      type="button"
      className="scroll-top-btn"
      aria-label="Back to top"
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

function App() {
  const isMobile = useIsMobile();
  const [locked, setLocked] = useState<boolean | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [data, setData] = useState<Index>(emptyIndex);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [route, setRoute] = useState<Route>(() =>
    parseRoute(window.location.hash),
  );
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const islandFrameRef = useRef<HTMLDivElement>(null);
  const scrollIslandTop = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      islandFrameRef.current
        ?.querySelector('.folio-island')
        ?.scrollTo({ top: 0, behavior });
    },
    [],
  );
  const [series, setSeries] = useState('studio');
  const [search, setSearch] = useState('');
  const [dimension, setDimension] = useState('all');
  const [letter, setLetter] = useState('');
  const [sort, setSort] = useState('albums');
  const [model, setModel] = useState<Model | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [light, setLight] = useState<number | null>(null);
  const [slidePlaying, setSlidePlaying] = useState(false);
  const [tab, setTab] = useState('albums');
  const [scanning, setScanning] = useState(false);
  const [grid, setGrid] = useState(albumColumns(4, window.innerWidth));
  const [group, setGroup] = useState('all');
  const [detailSort, setDetailSort] = useState('latest');
  const [fallback, setFallback] = useState(false);
  const [favs, setFavs] = useState<string[]>(readFavorites);

  const [archive] = useState(() =>
    archiveViewModel(client, (value) => {
      setData(value);
      setScanning(!!value.scanning);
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
    const syncFavs = () => setFavs(readFavorites());
    window.addEventListener('folio-favorites-change', syncFavs);
    return () => window.removeEventListener('folio-favorites-change', syncFavs);
  }, []);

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

  useEffect(() => {
    if (!data.series[series]) {
      const active = Object.values(data.series).find((s) => s.enabled);
      if (active) setSeries(active.id);
    }
  }, [data, series]);

  useEffect(() => {
    if (locked !== false) return;
    if (route.page === 'model') {
      if (model?.id === route.id) return;
      setLoadingRoute(true);
      void detail
        .load(route.id)
        .then((value) => {
          setModel(value);
          setAlbum(null);
          setTab('albums');
          setGroup('all');
        })
        .catch((e) => {
          navigate({ page: 'list' });
          handleError(e);
        })
        .finally(() => setLoadingRoute(false));
    } else if (route.page === 'album') {
      if (album?.id === route.id) return;
      setLoadingRoute(true);
      void albums
        .load(route.id)
        .then((value) => setAlbum(value))
        .catch((e) => {
          navigate(model ? { page: 'model', id: model.id } : { page: 'list' });
          handleError(e);
        })
        .finally(() => setLoadingRoute(false));
    }
  }, [locked, route, model, album, navigate, handleError]);

  const scan = () => {
    setScanning(true);
    void archive
      .scan()
      .then(() => toast('Index refreshed'))
      .catch(handleError)
      .finally(() => setScanning(false));
  };

  const lock = () => {
    void auth
      .lock()
      .then(() => {
        setLocked(true);
        setLight(null);
        setVideo(null);
        navigate({ page: 'list' });
      })
      .catch(handleError);
  };

  const save = (patch: Partial<Settings>) => {
    void preferences
      .save(patch)
      .then((s) => {
        setSettings(s);
        if (patch.gridColumns !== undefined)
          setGrid(albumColumns(s.gridColumns, window.innerWidth));
        toast(
          patch.pin || patch.pinEnabled !== undefined
            ? 'Settings saved; current session kept'
            : 'Settings saved',
        );
      })
      .catch(handleError);
  };

  const openModel = (m: Model) => {
    setModel(null);
    setAlbum(null);
    navigate({ page: 'model', id: m.id });
  };

  const openAlbum = (a: Album) => {
    setAlbum(null);
    navigate({ page: 'album', id: a.id });
  };

  if (locked === null) {
    return (
      <LoadingScreen
        label="Loading studio archive…"
        mark={
          <img
            src="/logo-mark.png?v=0.3.0"
            alt="Folio"
            width={64}
            height={64}
            className="loading-mark"
          />
        }
      />
    );
  }

  if (locked) {
    return <PinView client={client} onUnlock={() => setLocked(false)} />;
  }

  const enabledSeries = Object.values(data.series).filter((s) => s.enabled);
  const activeSeries = data.series[series];

  const trail: { href?: string; label: string }[] = [
    {
      label: activeSeries?.name || 'Archive',
      href: formatRoute({ page: 'list' }),
    },
  ];
  if (route.page === 'favorites') {
    trail.push({ label: 'Favorites' });
  } else if (route.page === 'settings') {
    trail.push({ label: 'Settings' });
  } else if (route.page === 'model' && model) {
    trail.push({ label: model.name });
  } else if (route.page === 'album' && album) {
    if (model) {
      trail.push({
        label: model.name,
        href: formatRoute({ page: 'model', id: model.id }),
      });
    }
    trail.push({
      label: album.number === null ? 'Editorial' : issue(album.number),
    });
  }
  const currentTrail = trail[trail.length - 1];
  const ancestorTrail = trail.slice(0, -1);

  const displayName = user?.name || 'Studio Operator';
  const displayEmail = user?.email || 'Cloudflare Access';

  const userAvatar = (
    <Avatar className="user-avatar">
      {user?.avatar ? (
        <AvatarImage src={user.avatar} alt={displayName} />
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
              src="/logo-mark.png?v=0.3.0"
              alt="Folio"
              className="brand-mark-sm"
            />
          }
          name="Folio"
          version="v0.3.0"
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

      <SidebarNav aria-label="Studio navigation">
        <SidebarGroup label="Collections">
          {enabledSeries.map((item) => (
            <SidebarItem
              key={item.id}
              icon={<Camera size={16} strokeWidth={1.5} aria-hidden="true" />}
              label={item.name}
              count={item.models}
              active={
                series === item.id &&
                (route.page === 'list' ||
                  route.page === 'model' ||
                  route.page === 'album')
              }
              onClick={() => {
                setSeries(item.id);
                setDimension('all');
                setLetter('');
                navigate({ page: 'list' });
              }}
            />
          ))}
        </SidebarGroup>

        <SidebarGroup label="Studio">
          <SidebarItem
            icon={<FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="All subjects"
            active={route.page === 'list'}
            onClick={() => navigate({ page: 'list' })}
          />
          <SidebarItem
            icon={<Heart size={16} strokeWidth={1.5} aria-hidden="true" />}
            label="Favorites"
            count={favs.length}
            active={route.page === 'favorites'}
            onClick={() => navigate({ page: 'favorites' })}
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
          signOutLabel="Lock archive"
          onSignOut={lock}
        />
      </SidebarFooter>
    </Sidebar>
  );

  return (
    <>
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
              !isMobile && ancestorTrail.length > 0 ? ancestorTrail : undefined
            }
            breadcrumbsLabel="Archive navigation"
            title={currentTrail?.label}
            actions={
              <>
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
              {loadingRoute ? (
                route.page === 'model' ? (
                  <ModelSkeleton />
                ) : route.page === 'album' ? (
                  <AlbumSkeleton columns={grid} />
                ) : (
                  <Loading />
                )
              ) : route.page === 'list' ? (
                <ArchiveView
                  data={data}
                  series={series}
                  search={search}
                  setSearch={setSearch}
                  dimension={dimension}
                  setDimension={setDimension}
                  letter={letter}
                  setLetter={setLetter}
                  sort={sort}
                  setSort={setSort}
                  open={openModel}
                  scan={scan}
                />
              ) : route.page === 'favorites' ? (
                <ArchiveView
                  data={data}
                  series={series}
                  search={search}
                  setSearch={setSearch}
                  dimension={dimension}
                  setDimension={setDimension}
                  letter={letter}
                  setLetter={setLetter}
                  sort={sort}
                  setSort={setSort}
                  favoritesOnly
                  favoriteIds={favs}
                  open={openModel}
                  scan={scan}
                />
              ) : route.page === 'settings' ? (
                <SettingsView
                  settings={settings}
                  data={data}
                  scanning={scanning}
                  save={save}
                  scan={scan}
                  lock={lock}
                />
              ) : route.page === 'model' && model ? (
                <ModelView
                  model={model}
                  tab={tab}
                  setTab={setTab}
                  group={group}
                  setGroup={setGroup}
                  sort={detailSort}
                  setSort={setDetailSort}
                  openAlbum={openAlbum}
                  openVideo={(v) => {
                    setVideo(v);
                    setFallback(false);
                  }}
                />
              ) : route.page === 'album' && album ? (
                <AlbumView
                  album={album}
                  grid={grid}
                  setGrid={setGrid}
                  open={(i, playing = false) => {
                    setLight(i);
                    setSlidePlaying(playing);
                  }}
                />
              ) : route.page === 'model' ? (
                <ModelSkeleton />
              ) : route.page === 'album' ? (
                <AlbumSkeleton columns={grid} />
              ) : (
                <Loading />
              )}
            </ContentIsland>
            <ScrollTopFab containerRef={islandFrameRef} />
          </div>
        </AppMain>
      </AppShell>

      <Dialog
        open={!!video}
        onOpenChange={(open) => {
          if (!open) setVideo(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{video?.title || 'Film'}</DialogTitle>
          {video && (
            <VideoPlayer
              video={video}
              transcode={data.capabilities?.videoTranscode}
              fallback={fallback}
              onError={() => setFallback(true)}
            />
          )}
        </DialogContent>
      </Dialog>

      {light !== null && album && (
        <LightboxView
          album={album}
          index={light}
          playing={slidePlaying}
          interval={settings?.slideInterval || 3}
          onClose={() => {
            setLight(null);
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
        primary: { light: '23 43% 38%', dark: '28 57% 73%' },
      }}
    >
      <LinkProvider>
        <TooltipProvider delayDuration={0}>
          <App />
        </TooltipProvider>
      </LinkProvider>
    </AccentProvider>
  </ThemeProvider>,
);
