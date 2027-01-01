import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { Search, X } from '@nocoo/basalt/icons';
import {
  type Client,
  THUMB_MEDIUM,
  thumbById,
  timelineThumbUrl,
} from '../api/client';
import type {
  AlbumSummary,
  CinemaTitle,
  EntityType,
  ImageItem,
  Model,
  SearchResponse,
  Series,
  TimelineAsset,
  TimelineEvent,
  Video,
} from '../api/types';
import {
  CURATION_TABS,
  type PageStateCache,
  albumCaption,
  emptySearchResponse,
  firstNonEmptySearchTab,
  issueRange,
  plural,
  remapPageForSize,
  searchViewModel,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
  CurationActions,
  FolioPageHeader,
  GalleryCard,
  Loading,
  PageBar,
  issue,
} from '../components/ui';
import { CinemaCard } from '../components/cinema-ui';
import { TimelineEventCard } from '../components/TimelineEventCard';
import { useCurationController } from '../components/curation-context';

type SearchSnapshot = {
  tab: EntityType;
  page: number;
  pageSize: number;
  result: SearchResponse;
  querySig: string;
};

export function SearchView({
  client,
  query,
  initialType,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onUpdateRoute,
  onOpenSeries,
  onOpenModel,
  onOpenTitle,
  onOpenTimelineEvent,
  onOpenTimelineAsset,
  onOpenAlbum,
  onOpenVideo,
  onOpenImage,
  onError,
  onScrollTop,
}: {
  client: Client;
  query: string;
  initialType?: EntityType;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onUpdateRoute: (q: string, type?: EntityType) => void;
  onOpenSeries: (s: Series) => void;
  onOpenModel: (m: Model) => void;
  onOpenTitle?: (t: CinemaTitle) => void;
  onOpenTimelineEvent?: (eventId: string) => void;
  onOpenTimelineAsset?: (asset: TimelineAsset, list: TimelineAsset[]) => void;
  onOpenAlbum: (a: AlbumSummary) => void;
  onOpenVideo: (v: Video, list?: Video[]) => void;
  onOpenImage: (img: ImageItem, list: ImageItem[]) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const [vm] = useState(() => searchViewModel(client));
  const cacheKey = `search:${query.trim()}:${initialType || ''}`;
  const initialRef = useRef<SearchSnapshot | undefined>(
    pageCache?.get<SearchSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [input, setInput] = useState(query);
  const [tab, setTab] = useState<EntityType>(
    () => initial?.tab ?? initialType ?? 'model',
  );
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const grid = useGridPagination(
    tab === 'image' || tab === 'timeline_asset' ? 'photo' : 'gallery',
    {
      initialPageSize: initial?.pageSize,
      onPageSizeChange: (prev, next) =>
        setPage((p) => remapPageForSize(p, prev, next)),
    },
  );
  const [result, setResult] = useState<SearchResponse>(
    () => initial?.result ?? emptySearchResponse(query),
  );

  const querySig = JSON.stringify([
    query.trim(),
    tab,
    page,
    grid.pageSize,
    scanRevision,
  ]);
  const [loading, setLoading] = useState(
    () => !!query.trim() && !(initial && initial.querySig === querySig),
  );

  const routeKey = `${query}\0${initialType || ''}`;
  const prevRouteKeyRef = useRef(routeKey);
  useEffect(() => {
    if (prevRouteKeyRef.current !== routeKey) {
      prevRouteKeyRef.current = routeKey;
      setInput(query);
      setPage(1);
      if (initialType) setTab(initialType);
    }
  }, [routeKey, query, initialType]);

  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setResult(emptySearchResponse(''));
      setLoading(false);
      return;
    }
    if (!grid.ready) return;
    const cached = pageCache?.get<SearchSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      setResult(cached.result);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const readGen = curationController?.beginRead() ?? 0;
    void vm
      .queryPage(clean, tab, page, grid.pageSize)
      .then((res) => {
        if (!cancelled && res) {
          curationController?.syncFromRead(readGen, [
            ...res.series.map((s) => ({
              type: 'series' as const,
              id: s.id,
              liked: s.liked,
              marked: s.marked,
            })),
            ...res.models.map((m) => ({
              type: 'model' as const,
              id: m.id,
              liked: m.liked,
              marked: m.marked,
            })),
            ...res.albums.map((a) => ({
              type: 'album' as const,
              id: a.id,
              liked: a.liked,
              marked: a.marked,
            })),
            ...res.videos.map((v) => ({
              type: 'video' as const,
              id: v.id,
              liked: !!v.liked,
              marked: !!v.marked,
            })),
            ...res.images.map((i) => ({
              type: 'image' as const,
              id: i.id,
              liked: i.liked,
              marked: i.marked,
            })),
            ...(res.titles || []).map((t) => ({
              type: 'title' as const,
              id: t.id,
              liked: t.liked,
              marked: t.marked,
            })),
            ...(res.timelineEvents || []).map((ev: TimelineEvent) => ({
              type: 'timeline_event' as const,
              id: ev.id,
              liked: ev.liked,
              marked: ev.marked,
            })),
            ...(res.timelineAssets || []).map((a: TimelineAsset) => ({
              type: 'timeline_asset' as const,
              id: a.id,
              liked: a.liked,
              marked: a.marked,
            })),
          ]);
          setResult(res);
          const nextTab =
            !initialType && (res.counts[tab] ?? 0) === 0 && res.counts.total > 0
              ? firstNonEmptySearchTab(res.counts)
              : tab;
          if (nextTab !== tab) setTab(nextTab);
          pageCache?.set<SearchSnapshot>(cacheKey, {
            tab: nextTab,
            page,
            pageSize: grid.pageSize,
            result: res,
            querySig: JSON.stringify([
              clean,
              nextTab,
              page,
              grid.pageSize,
              scanRevision,
            ]),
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
    vm,
    cacheKey,
    query,
    tab,
    page,
    grid.ready,
    grid.pageSize,
    initialType,
    querySig,
    scanRevision,
    pageCache,
    curationController,
    onError,
  ]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateRoute(input.trim(), tab);
  };

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title="Search"
        onBack={onBack}
        backLabel={backLabel}
        description={
          query.trim()
            ? `${result.counts.total.toLocaleString('en-US')} matches for “${query.trim()}”`
            : 'Match across series, models, aliases, albums, films and photos.'
        }
        filters={
          <form className="filters-row" onSubmit={submit}>
            <div className="search-field search-field-wide">
              <Search
                size={15}
                strokeWidth={1.5}
                className="search-icon"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Global search"
                placeholder="Search everything…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              {input && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setInput('');
                    onUpdateRoute('', tab);
                  }}
                >
                  <X size={14} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              )}
            </div>
            <Button type="submit" variant="secondary" size="sm">
              Search
            </Button>
          </form>
        }
      />

      {!query.trim() ? (
        <Empty
          className="empty"
          icon={<Search size={32} strokeWidth={1.5} aria-hidden="true" />}
          title="Start typing to search"
        />
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) => {
            const next = v as EntityType;
            setTab(next);
            setPage(1);
            onUpdateRoute(query.trim(), next);
          }}
        >
          <div className="tabs-toolbar">
            <TabsList>
              {CURATION_TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label} <Badge>{result.counts[t.value] ?? 0}</Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          {result.pagination && (
            <PageBar
              placement="top"
              value={result.pagination}
              change={setPage}
            />
          )}

          <TabsContent value="series">
            {tab === 'series' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : result.series.length ? (
                <div className="model-grid" style={grid.gridStyle}>
                  {result.series.map((s) => (
                    <GalleryCard
                      key={s.id}
                      id={s.id}
                      kind="series"
                      title={s.name}
                      album={s.cover}
                      index={s.coverIndex}
                      liked={s.liked}
                      marked={s.marked}
                      badge="Series"
                      chips={[
                        plural(s.models, 'model'),
                        plural(s.albums, 'set'),
                      ]}
                      open={() => onOpenSeries(s)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching series"
                />
              ))}
          </TabsContent>

          <TabsContent value="model">
            {tab === 'model' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : result.models.length ? (
                <div className="model-grid" style={grid.gridStyle}>
                  {result.models.map((m, idx) => (
                    <GalleryCard
                      key={m.id}
                      id={m.id}
                      kind="model"
                      title={m.name}
                      subtitle={m.seriesList.map((s) => s.name).join(' · ')}
                      album={m.cover}
                      index={m.coverIndex}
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
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching models"
                />
              ))}
          </TabsContent>

          <TabsContent value="title">
            {tab === 'title' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : (result.titles?.length || 0) > 0 ? (
                <div className="model-grid cinema-grid" style={grid.gridStyle}>
                  {(result.titles || []).map((t) => (
                    <CinemaCard
                      key={t.id}
                      item={t}
                      showSeries
                      onOpen={() => onOpenTitle?.(t)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching cinema titles"
                />
              ))}
          </TabsContent>

          <TabsContent value="timeline_event">
            {tab === 'timeline_event' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : (result.timelineEvents?.length || 0) > 0 ? (
                <div className="timeline-event-grid">
                  {(result.timelineEvents || []).map((ev, idx) => (
                    <TimelineEventCard
                      key={ev.id}
                      event={ev}
                      eager={idx < 8}
                      onOpen={() => onOpenTimelineEvent?.(ev.id)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching timeline events"
                />
              ))}
          </TabsContent>

          <TabsContent value="timeline_asset">
            {tab === 'timeline_asset' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : (result.timelineAssets?.length || 0) > 0 ? (
                <div className="curated-photo-grid" style={grid.gridStyle}>
                  {(result.timelineAssets || []).map((asset, idx) => (
                    <div key={asset.id} className="curated-photo-card">
                      <button
                        type="button"
                        className="curated-photo-btn"
                        aria-label={`Open ${asset.filename}`}
                        onClick={() =>
                          onOpenTimelineAsset?.(
                            asset,
                            result.timelineAssets || [],
                          )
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
                            {asset.eventDate ||
                              asset.effectiveDate ||
                              asset.year}
                          </strong>
                          <span>{asset.filename}</span>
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
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching timeline items"
                />
              ))}
          </TabsContent>

          <TabsContent value="album">
            {tab === 'album' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : result.albums.length ? (
                <div className="album-grid" style={grid.gridStyle}>
                  {result.albums.map((a, idx) => (
                    <GalleryCard
                      key={a.id}
                      id={a.id}
                      kind="album"
                      title={a.number === null ? a.title : issue(a.number)}
                      subtitle={`${a.modelName} · ${a.seriesName}`}
                      badge={a.group}
                      album={a.id}
                      index={a.coverIndex}
                      eager={idx < grid.columns * 2}
                      liked={a.liked}
                      marked={a.marked}
                      chips={[plural(a.count, 'frame')]}
                      open={() => onOpenAlbum(a)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching albums"
                />
              ))}
          </TabsContent>

          <TabsContent value="video">
            {tab === 'video' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : result.videos.length ? (
                <div className="album-grid" style={grid.gridStyle}>
                  {result.videos.map((v) => (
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
                      open={() => onOpenVideo(v, result.videos)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching films"
                />
              ))}
          </TabsContent>

          <TabsContent value="image">
            {tab === 'image' &&
              (loading ? (
                <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
              ) : result.images.length ? (
                <div className="curated-photo-grid" style={grid.gridStyle}>
                  {result.images.map((img, idx) => (
                    <div key={img.id} className="curated-photo-card">
                      <button
                        type="button"
                        className="curated-photo-btn"
                        aria-label={`Open ${img.filename}`}
                        onClick={() => onOpenImage(img, result.images)}
                      >
                        <img
                          src={thumbById(img.id, THUMB_MEDIUM)}
                          alt={img.filename}
                          loading={idx < grid.columns * 2 ? 'eager' : 'lazy'}
                          decoding="async"
                        />
                        <span className="curated-photo-caption">
                          <strong>{img.modelName}</strong>
                          <span>{img.filename}</span>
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
                <Empty
                  className="empty"
                  icon={
                    <Search size={32} strokeWidth={1.5} aria-hidden="true" />
                  }
                  title="No matching photos"
                />
              ))}
          </TabsContent>
        </Tabs>
      )}

      {result.pagination && (
        <PageBar
          placement="bottom"
          value={result.pagination}
          change={(next) => {
            setPage(next);
            onScrollTop();
          }}
        />
      )}
    </div>
  );
}
