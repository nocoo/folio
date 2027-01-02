import { useEffect, useRef, useState } from 'react';
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  BookOpen,
  Bookmark,
  Calendar,
  Clapperboard,
  Film,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  Layers,
  Users,
} from '@nocoo/basalt/icons';
import {
  type Client,
  THUMB_MEDIUM,
  thumbById,
  timelineThumbUrl,
} from '../api/client';
import type {
  AlbumSummary,
  Book,
  CinemaTitle,
  CurationAction,
  EntityType,
  ImageItem,
  Model,
  PageResult,
  Series,
  TimelineAsset,
  TimelineEvent,
  Video,
} from '../api/types';
import {
  CURATION_TABS,
  type PageStateCache,
  albumCaption,
  emptyPage,
  firstNonEmptyCurationTab,
  issueRange,
  parseSortValue,
  plural,
  remapPageForSize,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
  useCurationController,
  useCurationSummary,
} from '../components/curation-context';
import {
  Choice,
  CurationActions,
  FolioPageHeader,
  GalleryCard,
  HorizontalScrollStrip,
  Loading,
  PageBar,
  type StatStripItem,
  format,
  issue,
} from '../components/ui';
import { BookCard } from '../components/books-ui';
import { CinemaCard } from '../components/cinema-ui';
import { TimelineEventCard } from '../components/TimelineEventCard';

type CurationSnapshot = {
  tab: EntityType;
  sort: string;
  page: number;
  pageSize: number;
  loaded: { tab: EntityType; data: PageResult<unknown> };
  querySig: string;
};

const CURATION_SORTS = [
  { value: 'recent:desc', label: 'Recently added' },
  { value: 'recent:asc', label: 'Oldest added' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'name:desc', label: 'Name Z–A' },
];

export function CurationView({
  action,
  client,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onOpenSeries,
  onOpenModel,
  onOpenTitle,
  onOpenBook,
  onOpenTimelineEvent,
  onOpenTimelineAsset,
  onOpenAlbum,
  onOpenVideo,
  onOpenImage,
  onError,
  onScrollTop,
}: {
  action: CurationAction;
  client: Client;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onOpenSeries: (s: Series) => void;
  onOpenModel: (m: Model) => void;
  onOpenTitle?: (t: CinemaTitle) => void;
  onOpenBook?: (b: Book) => void;
  onOpenTimelineEvent?: (eventId: string) => void;
  onOpenTimelineAsset?: (asset: TimelineAsset, list: TimelineAsset[]) => void;
  onOpenAlbum: (a: AlbumSummary) => void;
  onOpenVideo: (v: Video, list?: Video[]) => void;
  onOpenImage: (img: ImageItem, list: ImageItem[]) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const summary = useCurationSummary();
  const counts = action === 'like' ? summary.likes : summary.marks;
  const summaryRevision = summary.revision ?? 0;
  const cacheKey = `curation:${action}`;
  const initialRef = useRef<CurationSnapshot | undefined>(
    pageCache?.get<CurationSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [tab, setTab] = useState<EntityType>(
    () => initial?.tab ?? firstNonEmptyCurationTab(counts),
  );
  const [sort, setSort] = useState(() => initial?.sort ?? 'recent:desc');
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const grid = useGridPagination(
    tab === 'image' || tab === 'timeline_asset'
      ? 'photo'
      : tab === 'title'
        ? 'cinema'
        : 'gallery',
    {
      initialPageSize: initial?.pageSize,
      onPageSizeChange: (prev, next) =>
        setPage((p) => remapPageForSize(p, prev, next)),
    },
  );
  const [loaded, setLoaded] = useState<{
    tab: EntityType;
    data: PageResult<unknown>;
  }>(() => initial?.loaded ?? { tab, data: emptyPage<unknown>(grid.pageSize) });

  const querySig = JSON.stringify([
    action,
    tab,
    sort,
    page,
    grid.pageSize,
    counts.total,
    summaryRevision,
    scanRevision,
  ]);
  const [loading, setLoading] = useState(
    () => !(initial && initial.querySig === querySig),
  );

  const filterKey = JSON.stringify([action, tab, sort]);
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  useEffect(() => {
    if (!grid.ready) return;
    const cached = pageCache?.get<CurationSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      setLoaded(cached.loaded);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const parsed = parseSortValue(sort, { sort: 'recent', order: 'desc' });
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .curationList(action, tab, {
        sort: parsed.sort,
        order: parsed.order,
        page,
        pageSize: grid.pageSize,
      })
      .then((res) => {
        if (!cancelled) {
          curationController?.syncFromRead(
            readGen,
            (
              res.items as Array<{
                id: string;
                liked?: boolean;
                marked?: boolean;
              }>
            ).map((item) => ({
              type: tab,
              id: item.id,
              liked: !!item.liked,
              marked: !!item.marked,
            })),
          );
          const nextLoaded = { tab, data: res };
          setLoaded(nextLoaded);
          pageCache?.set<CurationSnapshot>(cacheKey, {
            tab,
            sort,
            page,
            pageSize: grid.pageSize,
            loaded: nextLoaded,
            querySig,
          });
        }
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
    action,
    tab,
    sort,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    pageCache,
    curationController,
    onError,
  ]);

  const result =
    loaded.tab === tab ? loaded.data : emptyPage<unknown>(grid.pageSize);
  const isTabLoading = loading || loaded.tab !== tab;

  const isLike = action === 'like';
  const title = isLike ? 'Likes' : 'Marks';
  const emptyIcon = isLike ? (
    <Heart size={32} strokeWidth={1.5} aria-hidden="true" />
  ) : (
    <Bookmark size={32} strokeWidth={1.5} aria-hidden="true" />
  );
  const empty = (label: string) => (
    <Empty
      className="empty"
      icon={emptyIcon}
      title={`No ${isLike ? 'liked' : 'marked'} ${label}`}
    />
  );

  const seriesItems = (tab === 'series' ? result.items : []) as Series[];
  const modelItems = (tab === 'model' ? result.items : []) as Model[];
  const titleItems = (tab === 'title' ? result.items : []) as CinemaTitle[];
  const bookItems = (tab === 'book' ? result.items : []) as Book[];
  const timelineEventItems = (
    tab === 'timeline_event' ? result.items : []
  ) as TimelineEvent[];
  const timelineAssetItems = (
    tab === 'timeline_asset' ? result.items : []
  ) as TimelineAsset[];
  const albumItems = (tab === 'album' ? result.items : []) as AlbumSummary[];
  const videoItems = (tab === 'video' ? result.items : []) as Video[];
  const imageItems = (tab === 'image' ? result.items : []) as ImageItem[];

  const totalCurated =
    (counts.series ?? 0) +
    (counts.model ?? 0) +
    (counts.title ?? 0) +
    (counts.book ?? 0) +
    (counts.timeline_event ?? 0) +
    (counts.timeline_asset ?? 0) +
    (counts.album ?? 0) +
    (counts.video ?? 0) +
    (counts.image ?? 0);

  const layerStats: Array<StatStripItem & { count: number }> = [
    {
      key: 'series',
      count: counts.series ?? 0,
      icon: <Layers size={12} strokeWidth={1.6} />,
      label: plural(counts.series ?? 0, 'series'),
      title: 'Series',
      value: format(counts.series ?? 0),
    },
    {
      key: 'model',
      count: counts.model ?? 0,
      icon: <Users size={12} strokeWidth={1.6} />,
      label: plural(counts.model ?? 0, 'model'),
      title: 'Models',
      value: format(counts.model ?? 0),
    },
    {
      key: 'title',
      count: counts.title ?? 0,
      icon: <Clapperboard size={12} strokeWidth={1.6} />,
      label: plural(counts.title ?? 0, 'title'),
      title: 'Media titles',
      value: format(counts.title ?? 0),
    },
    {
      key: 'book',
      count: counts.book ?? 0,
      icon: <BookOpen size={12} strokeWidth={1.6} />,
      label: plural(counts.book ?? 0, 'book'),
      title: 'Books',
      value: format(counts.book ?? 0),
    },
    {
      key: 'timeline_event',
      count: counts.timeline_event ?? 0,
      icon: <Calendar size={12} strokeWidth={1.6} />,
      label: plural(counts.timeline_event ?? 0, 'event'),
      title: 'Events',
      value: format(counts.timeline_event ?? 0),
    },
    {
      key: 'timeline_asset',
      count: counts.timeline_asset ?? 0,
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(counts.timeline_asset ?? 0, 'timeline item'),
      title: 'Timeline items',
      value: format(counts.timeline_asset ?? 0),
    },
    {
      key: 'album',
      count: counts.album ?? 0,
      icon: <FolderOpen size={12} strokeWidth={1.6} />,
      label: plural(counts.album ?? 0, 'set'),
      title: 'Photo sets',
      value: format(counts.album ?? 0),
    },
    {
      key: 'video',
      count: counts.video ?? 0,
      icon: <Film size={12} strokeWidth={1.6} />,
      label: plural(counts.video ?? 0, 'film'),
      title: 'Films',
      value: format(counts.video ?? 0),
    },
    {
      key: 'image',
      count: counts.image ?? 0,
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(counts.image ?? 0, 'photo'),
      title: 'Photos',
      value: format(counts.image ?? 0),
    },
  ];

  const topLayerKeys = new Set(
    layerStats
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2)
      .map((item) => item.key),
  );

  const headerStats: StatStripItem[] = [
    {
      key: 'total',
      core: true,
      icon: isLike ? (
        <Heart size={12} strokeWidth={1.6} />
      ) : (
        <Bookmark size={12} strokeWidth={1.6} />
      ),
      label: `${format(totalCurated)} total`,
      title: isLike ? 'Total liked' : 'Total marked',
      value: format(totalCurated),
      wide: true,
    },
    ...layerStats.map(({ count: _count, ...item }) => ({
      ...item,
      core: topLayerKeys.has(item.key),
    })),
  ];

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={title}
        stats={headerStats}
        onBack={onBack}
        backLabel={backLabel}
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as EntityType)}>
        <div className="tabs-toolbar">
          <HorizontalScrollStrip
            className="tabs-scroll-strip"
            trackClassName="tabs-scroll-track"
            syncKey={totalCurated}
          >
            <TabsList className="scroll-tabs-list">
              {CURATION_TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label} <Badge>{counts[t.value] ?? 0}</Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </HorizontalScrollStrip>

          <div className="toolbar-controls">
            <Choice
              label="Sort curated items"
              size="sm"
              value={sort}
              change={setSort}
              options={CURATION_SORTS}
            />
          </div>
        </div>

        <PageBar placement="top" value={result} change={setPage} />

        <TabsContent value="series">
          {tab === 'series' &&
            (isTabLoading && !seriesItems.length ? (
              <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
            ) : seriesItems.length ? (
              <div className="model-grid" style={grid.gridStyle}>
                {seriesItems.map((s, idx) => (
                  <GalleryCard
                    key={s.id}
                    id={s.id}
                    kind="series"
                    title={s.name}
                    album={s.cover}
                    index={s.coverIndex || 0}
                    eager={idx < grid.columns * 2}
                    liked={s.liked}
                    marked={s.marked}
                    badge="Series"
                    chips={[
                      plural(s.models, 'model'),
                      plural(s.albums, 'set'),
                      plural(s.images, 'frame'),
                    ]}
                    open={() => onOpenSeries(s)}
                  />
                ))}
              </div>
            ) : (
              empty('series')
            ))}
        </TabsContent>

        <TabsContent value="model">
          {tab === 'model' &&
            (isTabLoading && !modelItems.length ? (
              <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
            ) : modelItems.length ? (
              <div className="model-grid" style={grid.gridStyle}>
                {modelItems.map((m, idx) => (
                  <GalleryCard
                    key={m.id}
                    id={m.id}
                    kind="model"
                    title={m.name}
                    subtitle={m.seriesList.map((s) => s.name).join(' · ')}
                    album={m.cover}
                    index={m.coverIndex || 0}
                    eager={idx < grid.columns * 2}
                    liked={m.liked}
                    marked={m.marked}
                    badge={
                      m.seriesCount > 1
                        ? `${m.seriesCount} series`
                        : issueRange(m.first, m.latest)
                    }
                    chips={[
                      plural(m.albumCount, 'set'),
                      plural(m.imageCount, 'frame'),
                    ]}
                    open={() => onOpenModel(m)}
                  />
                ))}
              </div>
            ) : (
              empty('models')
            ))}
        </TabsContent>

        <TabsContent value="title">
          {tab === 'title' &&
            (isTabLoading && !titleItems.length ? (
              <Loading
                variant="cinema"
                columns={grid.columns}
                gridStyle={grid.gridStyle}
              />
            ) : titleItems.length ? (
              <div
                className="model-grid cinema-grid"
                style={grid.gridStyle}
                data-refreshing={isTabLoading ? 'true' : undefined}
              >
                {titleItems.map((item) => (
                  <CinemaCard
                    key={item.id}
                    item={item}
                    showSeries
                    onOpen={() => onOpenTitle?.(item)}
                  />
                ))}
              </div>
            ) : (
              empty('titles')
            ))}
        </TabsContent>

        <TabsContent value="book">
          {tab === 'book' &&
            (isTabLoading && !bookItems.length ? (
              <Loading
                variant="cinema"
                columns={grid.columns}
                gridStyle={grid.gridStyle}
              />
            ) : bookItems.length ? (
              <div
                className="model-grid cinema-grid"
                style={grid.gridStyle}
                data-refreshing={isTabLoading ? 'true' : undefined}
              >
                {bookItems.map((b) => (
                  <BookCard
                    key={b.id}
                    book={b}
                    onClick={() => onOpenBook?.(b)}
                  />
                ))}
              </div>
            ) : (
              empty('books')
            ))}
        </TabsContent>

        <TabsContent value="timeline_event">
          {tab === 'timeline_event' &&
            (isTabLoading && !timelineEventItems.length ? (
              <Loading variant="timeline_event" columns={4} />
            ) : timelineEventItems.length ? (
              <div
                className="timeline-event-grid"
                data-refreshing={isTabLoading ? 'true' : undefined}
              >
                {timelineEventItems.map((ev, idx) => (
                  <TimelineEventCard
                    key={ev.id}
                    event={ev}
                    eager={idx < 8}
                    onOpen={() => onOpenTimelineEvent?.(ev.id)}
                  />
                ))}
              </div>
            ) : (
              empty('timeline events')
            ))}
        </TabsContent>

        <TabsContent value="timeline_asset">
          {tab === 'timeline_asset' &&
            (isTabLoading && !timelineAssetItems.length ? (
              <Loading
                variant="photo"
                columns={grid.columns}
                gridStyle={grid.gridStyle}
              />
            ) : timelineAssetItems.length ? (
              <div
                className="curated-photo-grid"
                style={grid.gridStyle}
                data-refreshing={isTabLoading ? 'true' : undefined}
              >
                {timelineAssetItems.map((asset, idx) => (
                  <div key={asset.id} className="curated-photo-card">
                    <button
                      type="button"
                      className="curated-photo-btn"
                      aria-label={`Open ${asset.filename}`}
                      onClick={() =>
                        onOpenTimelineAsset?.(asset, timelineAssetItems)
                      }
                    >
                      <img
                        src={timelineThumbUrl(
                          asset.id,
                          THUMB_MEDIUM,
                          asset.mtimeMs,
                        )}
                        alt={asset.filename}
                        loading={idx < grid.columns * 2 ? 'eager' : 'lazy'}
                        decoding="async"
                      />
                      <span className="curated-photo-caption">
                        <strong>
                          {asset.eventDate || asset.effectiveDate || asset.year}
                        </strong>
                        <span>{asset.eventTitle || asset.filename}</span>
                      </span>
                    </button>
                    <div className="photo-curation-overlay pinned">
                      <CurationActions
                        kind="timeline_asset"
                        id={asset.id}
                        title={asset.filename}
                        liked={asset.liked}
                        marked={asset.marked}
                        stopPropagation
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              empty('timeline items')
            ))}
        </TabsContent>

        <TabsContent value="album">
          {tab === 'album' &&
            (isTabLoading && !albumItems.length ? (
              <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
            ) : albumItems.length ? (
              <div className="album-grid" style={grid.gridStyle}>
                {albumItems.map((a, idx) => (
                  <GalleryCard
                    key={a.id}
                    id={a.id}
                    kind="album"
                    title={a.number === null ? a.title : issue(a.number)}
                    subtitle={`${a.modelName} · ${a.seriesName}`}
                    badge={a.group}
                    album={a.id}
                    index={a.coverIndex || 0}
                    eager={idx < grid.columns * 2}
                    liked={a.liked}
                    marked={a.marked}
                    chips={[plural(a.count, 'frame')]}
                    open={() => onOpenAlbum(a)}
                  />
                ))}
              </div>
            ) : (
              empty('albums')
            ))}
        </TabsContent>

        <TabsContent value="video">
          {tab === 'video' &&
            (isTabLoading && !videoItems.length ? (
              <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
            ) : videoItems.length ? (
              <div className="album-grid" style={grid.gridStyle}>
                {videoItems.map((v) => (
                  <GalleryCard
                    key={v.id}
                    id={v.id}
                    kind="video"
                    title={v.number === null ? v.title : issue(v.number)}
                    subtitle={
                      [v.modelName, albumCaption(v.title, v.modelName || '')]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                    badge={v.group}
                    video
                    liked={v.liked}
                    marked={v.marked}
                    chips={[v.name.split('.').pop()?.toUpperCase() || '']}
                    open={() => onOpenVideo(v, videoItems)}
                  />
                ))}
              </div>
            ) : (
              empty('films')
            ))}
        </TabsContent>

        <TabsContent value="image">
          {tab === 'image' &&
            (isTabLoading && !imageItems.length ? (
              <Loading
                variant="photo"
                columns={grid.columns}
                gridStyle={grid.gridStyle}
              />
            ) : imageItems.length ? (
              <div
                className="curated-photo-grid"
                style={grid.gridStyle}
                data-refreshing={isTabLoading ? 'true' : undefined}
              >
                {imageItems.map((img, idx) => (
                  <div key={img.id} className="curated-photo-card">
                    <button
                      type="button"
                      className="curated-photo-btn"
                      aria-label={`Open ${img.filename}`}
                      onClick={() => onOpenImage(img, imageItems)}
                    >
                      <img
                        src={thumbById(img.id, THUMB_MEDIUM)}
                        alt={img.filename}
                        loading={idx < grid.columns * 2 ? 'eager' : 'lazy'}
                        decoding="async"
                      />
                      <span className="curated-photo-caption">
                        <strong>{img.modelName}</strong>
                        <span>
                          {img.albumNumber !== null
                            ? issue(img.albumNumber)
                            : img.albumTitle}
                        </span>
                      </span>
                    </button>
                    <div className="photo-curation-overlay pinned">
                      <CurationActions
                        kind="image"
                        id={img.id}
                        title={img.filename}
                        liked={img.liked}
                        marked={img.marked}
                        stopPropagation
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              empty('photos')
            ))}
        </TabsContent>
      </Tabs>

      <PageBar
        placement="bottom"
        value={result}
        change={(next) => {
          setPage(next);
          onScrollTop();
        }}
      />
    </div>
  );
}
