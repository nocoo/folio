import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  LayerCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  Film,
  FolderOpen,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Layers,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type { AlbumSummary, ModelDetailResponse, Video } from '../api/types';
import {
  ALBUM_SORTS,
  type PageStateCache,
  VIDEO_SORTS,
  albumCaption,
  formatBytes,
  issueRange,
  parseSortValue,
  plural,
  remapPageForSize,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
  Choice,
  Cover,
  CurationActions,
  FolioPageHeader,
  GalleryCard,
  HorizontalScrollStrip,
  ModelSkeleton,
  MultiFilter,
  PageBar,
  format,
  issue,
} from '../components/ui';
import { useCurationController } from '../components/curation-context';

type ModelSnapshot = {
  tab: 'albums' | 'videos';
  selectedGroups: string[];
  albumSort: string;
  videoSort: string;
  albumPage: number;
  videoPage: number;
  pageSize: number;
  detail: ModelDetailResponse;
  querySig: string;
  scanRevision: number;
};

const dateOf = (item: { date?: string | null; title: string }) =>
  item.date || item.title.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || null;

export function ModelView({
  client,
  modelId,
  initialSeries,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onChangeSeriesScope,
  onOpenAlbum,
  onOpenVideo,
  onModelLoaded,
  onError,
  onScrollTop,
}: {
  client: Client;
  modelId: string;
  initialSeries?: string;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onChangeSeriesScope: (seriesId?: string) => void;
  onOpenAlbum: (v: AlbumSummary) => void;
  onOpenVideo: (v: Video, list?: Video[]) => void;
  onModelLoaded: (detail: ModelDetailResponse) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const cacheKey = `model:${modelId}:${initialSeries || ''}`;
  const initialRef = useRef<ModelSnapshot | undefined>(
    pageCache?.get<ModelSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [detail, setDetail] = useState<ModelDetailResponse | null>(
    () => initial?.detail ?? null,
  );
  const [tab, setTab] = useState<'albums' | 'videos'>(
    () => initial?.tab ?? 'albums',
  );
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    () => initial?.selectedGroups ?? [],
  );
  const [albumSort, setAlbumSort] = useState(
    () => initial?.albumSort ?? 'latest:desc',
  );
  const [videoSort, setVideoSort] = useState(
    () => initial?.videoSort ?? 'latest:desc',
  );
  const [albumPage, setAlbumPage] = useState(() => initial?.albumPage ?? 1);
  const [videoPage, setVideoPage] = useState(() => initial?.videoPage ?? 1);
  const grid = useGridPagination('gallery', {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) => {
      setAlbumPage((p) => remapPageForSize(p, prev, next));
      setVideoPage((p) => remapPageForSize(p, prev, next));
    },
  });

  const querySig = JSON.stringify([
    modelId,
    initialSeries || '',
    selectedGroups,
    albumSort,
    videoSort,
    albumPage,
    videoPage,
    grid.pageSize,
    scanRevision,
  ]);
  const [loading, setLoading] = useState(
    () => !(initial && initial.querySig === querySig),
  );

  useEffect(() => {
    if (!grid.ready) return;
    const cached = pageCache?.get<ModelSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      setDetail(cached.detail);
      onModelLoaded(cached.detail);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const parsedAlbumSort = parseSortValue(albumSort, {
      sort: 'latest',
      order: 'desc',
    });
    const parsedVideoSort = parseSortValue(videoSort, {
      sort: 'latest',
      order: 'desc',
    });
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .model(modelId, {
        series: initialSeries || undefined,
        group: selectedGroups.length ? selectedGroups : undefined,
        sort: parsedAlbumSort.sort,
        order: parsedAlbumSort.order,
        videoSort: parsedVideoSort.sort,
        videoOrder: parsedVideoSort.order,
        page: albumPage,
        videoPage,
        pageSize: grid.pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        curationController?.syncFromRead(readGen, [
          {
            type: 'model',
            id: res.model.id,
            liked: res.model.liked,
            marked: res.model.marked,
          },
          ...res.albums.items.map((a) => ({
            type: 'album' as const,
            id: a.id,
            liked: a.liked,
            marked: a.marked,
          })),
          ...res.videos.items.map((v) => ({
            type: 'video' as const,
            id: v.id,
            liked: !!v.liked,
            marked: !!v.marked,
          })),
        ]);
        const currentTab = tabRef.current;
        const nextTab =
          res.albums.total === 0 && res.videos.total > 0
            ? 'videos'
            : currentTab;
        setDetail(res);
        onModelLoaded(res);
        if (nextTab !== currentTab) setTab(nextTab);
        pageCache?.set<ModelSnapshot>(cacheKey, {
          tab: nextTab,
          selectedGroups,
          albumSort,
          videoSort,
          albumPage,
          videoPage,
          pageSize: grid.pageSize,
          detail: res,
          querySig,
          scanRevision,
        });
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    client,
    cacheKey,
    modelId,
    initialSeries,
    selectedGroups,
    albumSort,
    videoSort,
    albumPage,
    videoPage,
    grid.ready,
    grid.pageSize,
    querySig,
    scanRevision,
    pageCache,
    curationController,
    onModelLoaded,
    onError,
  ]);

  // Persist tab switches immediately so Back restores the exact tab without refetching.
  useEffect(() => {
    const cached = pageCache?.get<ModelSnapshot>(cacheKey);
    if (cached && cached.tab !== tab) {
      pageCache?.set<ModelSnapshot>(cacheKey, { ...cached, tab });
    }
  }, [pageCache, cacheKey, tab]);

  if (loading && !detail)
    return (
      <ModelSkeleton
        containerRef={grid.ref}
        columns={grid.columns}
        gridStyle={grid.gridStyle}
      />
    );
  if (!detail) return null;

  const { model, albums, videos } = detail;
  const multiSeries = model.seriesList.length > 1;
  const activeTab =
    videos.total > 0 && (tab === 'videos' || albums.total === 0)
      ? 'videos'
      : 'albums';
  const multiGroup = model.groups.length > 1;
  const range = issueRange(model.first, model.latest);
  const totalSeriesWorks = model.seriesList.reduce(
    (sum, s) => sum + s.albums + s.videos,
    0,
  );

  const stats = [
    {
      label: 'Sets',
      value: format(model.albumCount),
      icon: <FolderOpen size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Films',
      value: format(model.videoCount),
      icon: <Film size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Frames',
      value: format(model.imageCount),
      icon: <ImageIcon size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: multiSeries ? 'Series' : 'Issues',
      value: multiSeries ? format(model.seriesCount) : (range ?? '—'),
      icon: multiSeries ? (
        <Layers size={15} strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Hash size={15} strokeWidth={1.6} aria-hidden="true" />
      ),
    },
    {
      label: 'Size',
      value: formatBytes(model.sizeBytes),
      icon: <HardDrive size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
  ];

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={model.name}
        onBack={onBack}
        backLabel={backLabel}
        actions={
          <CurationActions
            kind="model"
            id={model.id}
            title={model.name}
            liked={model.liked}
            marked={model.marked}
            variant="outline"
          />
        }
      />

      <LayerCard className="profile-card">
        <div className="profile-layout">
          <Cover
            album={model.cover}
            index={model.coverIndex || 0}
            className="profile-cover"
            eager
          />
          <div className="profile-meta">
            <dl className="profile-stats">
              {stats.map((stat) => (
                <div key={stat.label} className="profile-stat">
                  <span className="profile-stat-icon" aria-hidden="true">
                    {stat.icon}
                  </span>
                  <div className="profile-stat-body">
                    <dt className="profile-stat-label">{stat.label}</dt>
                    <dd className="profile-stat-value">{stat.value}</dd>
                  </div>
                </div>
              ))}
            </dl>
            {multiSeries && (
              <HorizontalScrollStrip
                trackClassName="series-scope-bar"
                role="group"
                ariaLabel="Filter works by series"
                syncKey={model.seriesList.length}
              >
                <Button
                  size="sm"
                  variant={!initialSeries ? 'secondary' : 'outline'}
                  onClick={() => onChangeSeriesScope(undefined)}
                >
                  All series ({format(totalSeriesWorks)})
                </Button>
                {model.seriesList.map((s) => (
                  <Button
                    key={s.id}
                    size="sm"
                    variant={initialSeries === s.id ? 'secondary' : 'outline'}
                    onClick={() => onChangeSeriesScope(s.id)}
                  >
                    {s.name} ({format(s.albums + s.videos)})
                  </Button>
                ))}
              </HorizontalScrollStrip>
            )}
          </div>
        </div>
      </LayerCard>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setTab(v as 'albums' | 'videos')}
      >
        <div className="tabs-toolbar">
          <HorizontalScrollStrip
            className="tabs-scroll-strip"
            trackClassName="tabs-scroll-track"
          >
            <TabsList className="scroll-tabs-list">
              <TabsTrigger value="albums">
                Photo sets <Badge>{albums.total}</Badge>
              </TabsTrigger>
              <TabsTrigger value="videos">
                Films <Badge>{videos.total}</Badge>
              </TabsTrigger>
            </TabsList>
          </HorizontalScrollStrip>

          <div className="toolbar-controls">
            {multiGroup && (
              <MultiFilter
                label="Filter groups"
                placeholder="All groups"
                summaryLabel="Groups"
                searchPlaceholder="Filter groups…"
                emptyLabel="No matching groups"
                size="sm"
                options={model.groups.map((g) => ({ value: g, label: g }))}
                value={selectedGroups}
                onChange={(next) => {
                  setSelectedGroups(next);
                  setAlbumPage(1);
                  setVideoPage(1);
                }}
              />
            )}
            <Choice
              label="Sort items"
              size="sm"
              value={activeTab === 'videos' ? videoSort : albumSort}
              change={(v) => {
                if (activeTab === 'videos') {
                  setVideoSort(v);
                  setVideoPage(1);
                } else {
                  setAlbumSort(v);
                  setAlbumPage(1);
                }
              }}
              options={(activeTab === 'videos' ? VIDEO_SORTS : ALBUM_SORTS).map(
                (o) => ({ value: o.value, label: o.label }),
              )}
            />
          </div>
        </div>

        <TabsContent value="albums">
          {activeTab === 'albums' && (
            <PageBar placement="top" value={albums} change={setAlbumPage} />
          )}
          {activeTab === 'albums' &&
            (albums.items.length ? (
              <div className="album-grid" style={grid.gridStyle}>
                {albums.items.map((album, idx) => {
                  const caption = albumCaption(album.title, model.name);
                  const subtitleParts = [
                    !initialSeries && multiSeries ? album.seriesName : '',
                    caption,
                  ].filter(Boolean);
                  return (
                    <GalleryCard
                      key={album.id}
                      id={album.id}
                      kind="album"
                      title={
                        album.number === null
                          ? album.title
                          : issue(album.number)
                      }
                      subtitle={subtitleParts.join(' · ') || undefined}
                      date={dateOf(album)}
                      badge={album.group}
                      album={album.id}
                      index={album.coverIndex || 0}
                      eager={idx < grid.columns * 2}
                      liked={album.liked}
                      marked={album.marked}
                      chips={[plural(album.count, 'frame')]}
                      open={() => onOpenAlbum(album)}
                    />
                  );
                })}
              </div>
            ) : (
              <Empty
                className="empty"
                icon={
                  <ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />
                }
                title="No photo sets"
              />
            ))}
          {activeTab === 'albums' && (
            <PageBar
              placement="bottom"
              value={albums}
              change={(next) => {
                setAlbumPage(next);
                onScrollTop();
              }}
            />
          )}
        </TabsContent>

        <TabsContent value="videos">
          {activeTab === 'videos' && (
            <PageBar placement="top" value={videos} change={setVideoPage} />
          )}
          {activeTab === 'videos' &&
            (videos.items.length ? (
              <div className="album-grid" style={grid.gridStyle}>
                {videos.items.map((video) => (
                  <GalleryCard
                    key={video.id}
                    id={video.id}
                    kind="video"
                    title={
                      video.number === null ? video.title : issue(video.number)
                    }
                    subtitle={
                      [
                        !initialSeries && multiSeries ? video.seriesName : '',
                        albumCaption(video.title, model.name),
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                    date={dateOf(video)}
                    badge={video.group}
                    video
                    liked={video.liked}
                    marked={video.marked}
                    chips={[video.name.split('.').pop()?.toUpperCase() || '']}
                    open={() => onOpenVideo(video, videos.items)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                className="empty"
                icon={<Film size={32} strokeWidth={1.5} aria-hidden="true" />}
                title="No films"
              />
            ))}
          {activeTab === 'videos' && (
            <PageBar
              placement="bottom"
              value={videos}
              change={(next) => {
                setVideoPage(next);
                onScrollTop();
              }}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
