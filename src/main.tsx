import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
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
  Camera,
  FolderOpen,
  Heart,
  Lock,
  RefreshCw,
  Settings as SettingsIcon,
} from '@nocoo/basalt/icons';
import { AccentProvider } from '@nocoo/basalt/providers/accent';
import '@nocoo/basalt/fonts.css';
import '@nocoo/basalt/styles/standalone';
import './style.css';
import { ApiError, createClient } from './api/client';
import type { Album, Index, Model, Settings, Video } from './api/types';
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
import { Loading, issue } from './components/ui';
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

function App() {
  const [locked, setLocked] = useState<boolean | null>(null);
  const [data, setData] = useState<Index>(emptyIndex);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [route, setRoute] = useState<Route>(() =>
    parseRoute(window.location.hash),
  );
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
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

  const navigate = useCallback((next: Route) => {
    const hash = formatRoute(next);
    if (window.location.hash !== hash) window.location.hash = hash;
    setRoute(next);
    setDrawerOpen(false);
  }, []);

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
      .then((s) => setLocked(!s.unlocked))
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

  // Synchronize route target data when navigating via URL hash or back/forward.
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

  const breadcrumbs: { href?: string; label: string }[] = [
    {
      label: activeSeries?.name || 'Archive',
      href: route.page === 'list' ? undefined : formatRoute({ page: 'list' }),
    },
  ];
  if (route.page === 'favorites') {
    breadcrumbs.push({ label: 'Favorites' });
  } else if (route.page === 'settings') {
    breadcrumbs.push({ label: 'Settings' });
  } else if (route.page === 'model' && model) {
    breadcrumbs.push({ label: model.name });
  } else if (route.page === 'album' && album) {
    if (model) {
      breadcrumbs.push({
        label: model.name,
        href: formatRoute({ page: 'model', id: model.id }),
      });
    }
    breadcrumbs.push({
      label: album.number === null ? 'Editorial' : issue(album.number),
    });
  }

  const renderSidebarContent = (isDrawer: boolean) => (
    <>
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
          version="0.3.0"
          action={
            isDrawer ? (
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
        <SidebarItem
          icon={<Lock size={16} strokeWidth={1.5} aria-hidden="true" />}
          label="Lock archive"
          onClick={lock}
        />
      </SidebarFooter>
    </>
  );

  return (
    <SidebarProvider storageKey="folio-sidebar-collapsed">
      <AppShell layout="responsive">
        <AppSkipLink href="#main-content">Skip to content</AppSkipLink>

        <Sidebar className="desktop-sidebar" aria-label="Primary sidebar">
          {renderSidebarContent(false)}
        </Sidebar>

        <SidebarDrawer open={drawerOpen} onOpenChange={setDrawerOpen}>
          {renderSidebarContent(true)}
        </SidebarDrawer>

        <AppMain>
          <AppHeader
            sticky
            leading={
              <AppHeaderMenuButton
                className="mobile-menu-btn"
                onClick={() => setDrawerOpen(true)}
              />
            }
            breadcrumbs={breadcrumbs}
            breadcrumbsLabel="Archive navigation"
            actions={
              <>
                <HeaderAction label="Refresh index" onClick={scan}>
                  <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                </HeaderAction>
                <HeaderAction label="Lock archive" onClick={lock}>
                  <Lock size={16} strokeWidth={1.5} aria-hidden="true" />
                </HeaderAction>
                <ThemeToggle />
              </>
            }
          />

          <ContentIsland id="main-content" className="folio-island">
            {loadingRoute ? (
              <Loading />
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
            ) : (
              <Loading />
            )}
          </ContentIsland>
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
    </SidebarProvider>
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
        <TooltipProvider>
          <App />
        </TooltipProvider>
      </LinkProvider>
    </AccentProvider>
  </ThemeProvider>,
);
