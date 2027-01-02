import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  Bookmark,
  Calendar,
  Columns3,
  Disc,
  Film,
  FolderOpen,
  HardDrive,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  PageResult,
  SeriesPayload,
  TimelineAsset,
  TimelineEvent,
  TimelineYearsResponse,
} from '../api/types';
import {
  type PageStateCache,
  TIMELINE_ASSET_SORTS,
  TIMELINE_EVENT_SORTS,
  TIMELINE_KIND_FILTERS,
  type TimelineKindFilter,
  type TimelineViewMode,
  computeMasonryAspect,
  createImageLoadQueue,
  emptyPage,
  formatBytes,
  groupTimelineEventsByYear,
  plural,
} from '../viewmodels';
import { useCurationController } from '../components/curation-context';
import { MasonryGrid } from '../components/MasonryGrid';
import { TimelineAssetTile } from '../components/TimelineAssetTile';
import { TimelineEventCard } from '../components/TimelineEventCard';
import {
  Choice,
  CurationActions,
  FolioPageHeader,
  HorizontalScrollStrip,
  Loading,
  MasonrySkeleton,
  PageBar,
  type StatStripItem,
  format,
} from '../components/ui';

const WATERFALL_PAGE_SIZE = 120;
const GRID_PAGE_SIZE = 60;

export function TimelineView({
  client,
  archive,
  seriesId,
  viewMode,
  selectedYear,
  columns,
  setColumns,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onChangeView,
  onOpenEvent,
  onOpenPhoto,
  onStartSlideshow,
  onOpenVideo,
  onScan,
  onError,
  onScrollTop,
}: {
  client: Client;
  archive: SeriesPayload;
  seriesId: string;
  viewMode: TimelineViewMode;
  selectedYear?: number;
  columns: number;
  setColumns: (v: number) => void;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onChangeView: (view: TimelineViewMode, year?: number) => void;
  onOpenEvent: (eventId: string) => void;
  onOpenPhoto: (asset: TimelineAsset, list: TimelineAsset[]) => void;
  onStartSlideshow: (list: TimelineAsset[]) => void;
  onOpenVideo: (asset: TimelineAsset, playlist: TimelineAsset[]) => void;
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const seriesFromArchive = archive.series.find((s) => s.id === seriesId);

  const [yearsData, setYearsData] = useState<TimelineYearsResponse | null>(
    () =>
      pageCache?.get<TimelineYearsResponse>(
        `tl-years:${seriesId}:${scanRevision}`,
      ) ?? null,
  );
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [kind, setKind] = useState<TimelineKindFilter>('all');
  const [hasRaw, setHasRaw] = useState(false);
  const [hasLive, setHasLive] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [rawOnly, setRawOnly] = useState(false);
  const [liked, setLiked] = useState(false);
  const [marked, setMarked] = useState(false);
  const [assetSort, setAssetSort] = useState('date');
  const [eventSort, setEventSort] = useState('date');
  const [page, setPage] = useState(1);

  const [assetPage, setAssetPage] = useState<PageResult<TimelineAsset>>(() =>
    emptyPage<TimelineAsset>(WATERFALL_PAGE_SIZE),
  );
  const [eventPage, setEventPage] = useState<PageResult<TimelineEvent>>(() =>
    emptyPage<TimelineEvent>(GRID_PAGE_SIZE),
  );
  const [loading, setLoading] = useState(true);

  const [loadQueue] = useState(() => createImageLoadQueue(6));

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 160);
    return () => clearTimeout(t);
  }, [query]);

  // Reset to page 1 when filters/view/year change.
  const filterKey = JSON.stringify([
    seriesId,
    viewMode,
    selectedYear ?? null,
    debouncedQuery,
    kind,
    hasRaw,
    hasLive,
    hasVideo,
    rawOnly,
    liked,
    marked,
    assetSort,
    eventSort,
  ]);
  const prevFilterRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterRef.current !== filterKey) {
      prevFilterRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  // Load years histogram.
  useEffect(() => {
    const key = `tl-years:${seriesId}:${scanRevision}`;
    const cached = pageCache?.get<TimelineYearsResponse>(key);
    if (cached) {
      setYearsData(cached);
      return;
    }
    let cancelled = false;
    void client
      .timelineYears(seriesId)
      .then((res) => {
        if (cancelled) return;
        setYearsData(res);
        pageCache?.set(key, res);
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [client, seriesId, scanRevision, pageCache, onError]);

  // Load active page (Waterfall assets or Grid events).
  useEffect(() => {
    let cancelled = false;
    loadQueue.clear();
    setLoading(true);
    const readGen = curationController?.beginRead() ?? 0;

    if (viewMode === 'waterfall') {
      void client
        .timelineAssets(seriesId, {
          year: selectedYear,
          q: debouncedQuery || undefined,
          kind: kind !== 'all' ? kind : undefined,
          hasRaw: hasRaw || undefined,
          liked: liked || undefined,
          marked: marked || undefined,
          sort: assetSort,
          page,
          pageSize: WATERFALL_PAGE_SIZE,
        })
        .then((res) => {
          if (cancelled) return;
          curationController?.syncFromRead(
            readGen,
            res.items.map((a) => ({
              type: 'timeline_asset' as const,
              id: a.id,
              liked: a.liked,
              marked: a.marked,
            })),
          );
          setAssetPage(res);
        })
        .catch((err) => {
          if (!cancelled) onError(err);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      void client
        .timelineEvents(seriesId, {
          year: selectedYear,
          q: debouncedQuery || undefined,
          hasRaw: hasRaw || undefined,
          hasLive: hasLive || undefined,
          hasVideo: hasVideo || undefined,
          rawOnly: rawOnly || undefined,
          liked: liked || undefined,
          marked: marked || undefined,
          sort: eventSort,
          page,
          pageSize: GRID_PAGE_SIZE,
        })
        .then((res) => {
          if (cancelled) return;
          curationController?.syncFromRead(
            readGen,
            res.items.map((ev) => ({
              type: 'timeline_event' as const,
              id: ev.id,
              liked: ev.liked,
              marked: ev.marked,
            })),
          );
          setEventPage(res);
        })
        .catch((err) => {
          if (!cancelled) onError(err);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [
    client,
    seriesId,
    viewMode,
    selectedYear,
    debouncedQuery,
    kind,
    hasRaw,
    hasLive,
    hasVideo,
    rawOnly,
    liked,
    marked,
    assetSort,
    eventSort,
    page,
    scanRevision,
    loadQueue,
    curationController,
    onError,
  ]);

  const activeSeries = yearsData?.series || seriesFromArchive;
  const title = activeSeries?.name || 'Timeline';
  const headerStats = useMemo<StatStripItem[]>(() => {
    const totals = yearsData?.totals;
    if (!totals) return [];
    const items: StatStripItem[] = [];
    if (totals.years > 0) {
      items.push({
        key: 'years',
        core: true,
        icon: <Calendar size={12} strokeWidth={1.6} />,
        label: `${totals.years} ${totals.years === 1 ? 'yr' : 'yrs'}`,
        title: 'Years',
        value: format(totals.years),
      });
    }
    items.push({
      key: 'assets',
      core: true,
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(totals.assets, 'item'),
      title: 'Total items',
      value: format(totals.assets),
    });
    if (totals.sizeBytes > 0) {
      items.push({
        key: 'size',
        core: true,
        icon: <HardDrive size={12} strokeWidth={1.6} />,
        label: formatBytes(totals.sizeBytes),
        title: 'Storage',
        value: formatBytes(totals.sizeBytes),
      });
    }
    if (totals.events > 0) {
      items.push({
        key: 'events',
        icon: <FolderOpen size={12} strokeWidth={1.6} />,
        label: plural(totals.events, 'event'),
        title: 'Events',
        value: format(totals.events),
      });
    }
    if (totals.photos > 0) {
      items.push({
        key: 'photos',
        icon: <ImageIcon size={12} strokeWidth={1.6} />,
        label: plural(totals.photos, 'photo'),
        title: 'Photos',
        value: format(totals.photos),
      });
    }
    if (totals.livePhotos > 0) {
      items.push({
        key: 'live',
        icon: <Disc size={12} strokeWidth={1.6} />,
        label: `${format(totals.livePhotos)} live`,
        title: 'Live Photos',
        value: format(totals.livePhotos),
      });
    }
    if (totals.videos > 0) {
      items.push({
        key: 'videos',
        icon: <Film size={12} strokeWidth={1.6} />,
        label: plural(totals.videos, 'video'),
        title: 'Videos',
        value: format(totals.videos),
      });
    }
    if (totals.raws > 0) {
      items.push({
        key: 'raws',
        icon: <Sparkles size={12} strokeWidth={1.6} />,
        label: `${format(totals.raws)} RAW`,
        title: 'RAW files',
        value: format(totals.raws),
      });
    }
    return items;
  }, [yearsData]);

  const visualAssets = useMemo(
    () => assetPage.items.filter((a) => a.kind !== 'video'),
    [assetPage.items],
  );
  const videoAssets = useMemo(
    () => assetPage.items.filter((a) => a.kind === 'video'),
    [assetPage.items],
  );

  const yearGroups = useMemo(
    () => groupTimelineEventsByYear(eventPage.items),
    [eventPage.items],
  );

  const getHeight = useCallback(
    (asset: TimelineAsset, _idx: number, colWidth: number) => {
      const aspect =
        asset.kind === 'video' && (!asset.width || !asset.height)
          ? 16 / 9
          : computeMasonryAspect(asset.width, asset.height);
      return Math.max(92, Math.round(colWidth / aspect));
    },
    [],
  );

  const renderTile = useCallback(
    (asset: TimelineAsset, idx: number) => (
      <TimelineAssetTile
        asset={asset}
        index={idx}
        eager={idx < 12}
        loadQueue={loadQueue}
        showEventMeta
        onOpen={() => {
          if (asset.kind === 'video') {
            onOpenVideo(asset, videoAssets);
          } else {
            onOpenPhoto(asset, visualAssets);
          }
        }}
        onOpenEvent={onOpenEvent}
      />
    ),
    [
      loadQueue,
      onOpenEvent,
      onOpenPhoto,
      onOpenVideo,
      videoAssets,
      visualAssets,
    ],
  );

  const hasFilters = Boolean(
    selectedYear ||
    debouncedQuery ||
    kind !== 'all' ||
    hasRaw ||
    hasLive ||
    hasVideo ||
    rawOnly ||
    liked ||
    marked,
  );

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setKind('all');
    setHasRaw(false);
    setHasLive(false);
    setHasVideo(false);
    setRawOnly(false);
    setLiked(false);
    setMarked(false);
    if (selectedYear !== undefined) {
      onChangeView(viewMode, undefined);
    }
  };

  return (
    <div className="page-stack view-enter timeline-page">
      <FolioPageHeader
        title={title}
        stats={headerStats}
        statsLoading={!yearsData && loading}
        onBack={onBack}
        backLabel={backLabel}
        actions={
          <div className="toolbar-controls">
            {activeSeries && (
              <CurationActions
                kind="series"
                id={activeSeries.id}
                title={title}
                liked={activeSeries.liked}
                marked={activeSeries.marked}
                variant="outline"
              />
            )}

            <div
              className="timeline-view-switch"
              role="group"
              aria-label="Timeline view mode"
            >
              <button
                type="button"
                className={`timeline-switch-btn${viewMode === 'waterfall' ? ' active' : ''}`}
                aria-pressed={viewMode === 'waterfall'}
                onClick={() => onChangeView('waterfall', selectedYear)}
              >
                <Columns3 size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>Waterfall</span>
              </button>
              <button
                type="button"
                className={`timeline-switch-btn${viewMode === 'grid' ? ' active' : ''}`}
                aria-pressed={viewMode === 'grid'}
                onClick={() => onChangeView('grid', selectedYear)}
              >
                <LayoutGrid size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>Events</span>
              </button>
            </div>
          </div>
        }
        filters={
          <div className="timeline-filters-wrap">
            <HorizontalScrollStrip
              className="filters-strip"
              trackClassName="filters-row"
              syncKey={`${viewMode}:${hasFilters}`}
            >
              <div className="search-field">
                <Search
                  size={14}
                  strokeWidth={1.5}
                  className="search-icon"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  size="sm"
                  aria-label="Search timeline"
                  placeholder="Search date, event or filename…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                  >
                    <X size={13} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                )}
              </div>

              {viewMode === 'waterfall' ? (
                <>
                  <Choice
                    label="Media type"
                    size="sm"
                    value={kind}
                    change={(v) => setKind(v as TimelineKindFilter)}
                    options={TIMELINE_KIND_FILTERS}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant={hasRaw ? 'secondary' : 'outline'}
                    aria-pressed={hasRaw}
                    onClick={() => setHasRaw((v) => !v)}
                  >
                    Has RAW
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant={hasLive ? 'secondary' : 'outline'}
                    aria-pressed={hasLive}
                    icon={
                      <Disc size={13} strokeWidth={1.8} aria-hidden="true" />
                    }
                    onClick={() => setHasLive((v) => !v)}
                  >
                    Live
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={hasVideo ? 'secondary' : 'outline'}
                    aria-pressed={hasVideo}
                    icon={
                      <Film size={13} strokeWidth={1.7} aria-hidden="true" />
                    }
                    onClick={() => setHasVideo((v) => !v)}
                  >
                    Videos
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={hasRaw ? 'secondary' : 'outline'}
                    aria-pressed={hasRaw}
                    onClick={() => setHasRaw((v) => !v)}
                  >
                    RAW
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={rawOnly ? 'secondary' : 'outline'}
                    aria-pressed={rawOnly}
                    icon={
                      <Sparkles
                        size={13}
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                    }
                    onClick={() => setRawOnly((v) => !v)}
                  >
                    Pure RAW
                  </Button>
                </>
              )}

              <Button
                type="button"
                size="sm"
                variant={liked ? 'secondary' : 'outline'}
                aria-pressed={liked}
                icon={
                  <Heart
                    size={13}
                    strokeWidth={1.7}
                    fill={liked ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                }
                onClick={() => setLiked((v) => !v)}
              >
                Liked
              </Button>
              <Button
                type="button"
                size="sm"
                variant={marked ? 'secondary' : 'outline'}
                aria-pressed={marked}
                icon={
                  <Bookmark
                    size={13}
                    strokeWidth={1.7}
                    fill={marked ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                }
                onClick={() => setMarked((v) => !v)}
              >
                Marked
              </Button>

              <Choice
                label="Sort timeline"
                size="sm"
                value={viewMode === 'waterfall' ? assetSort : eventSort}
                change={(v) =>
                  viewMode === 'waterfall' ? setAssetSort(v) : setEventSort(v)
                }
                options={
                  viewMode === 'waterfall'
                    ? TIMELINE_ASSET_SORTS
                    : TIMELINE_EVENT_SORTS
                }
              />

              {viewMode === 'waterfall' && (
                <>
                  <Choice
                    label="Columns"
                    size="sm"
                    className="density-select"
                    value={String(columns)}
                    change={(value) => setColumns(Number(value))}
                    options={[2, 3, 4, 5, 6].map((n) => ({
                      value: String(n),
                      label: `${n} cols`,
                    }))}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={
                      <Play size={14} strokeWidth={1.5} aria-hidden="true" />
                    }
                    disabled={!visualAssets.length}
                    onClick={() => onStartSlideshow(visualAssets)}
                  >
                    Slideshow
                  </Button>
                </>
              )}

              {hasFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={clearFilters}
                >
                  Reset
                </Button>
              )}
            </HorizontalScrollStrip>

            {yearsData && yearsData.years.length > 0 && (
              <HorizontalScrollStrip
                className="timeline-year-rail-wrap"
                trackClassName="timeline-year-rail"
                role="tablist"
                ariaLabel="Filter by year"
                syncKey={yearsData.years.length}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedYear === undefined}
                  className={`timeline-year-chip${selectedYear === undefined ? ' active' : ''}`}
                  onClick={() => {
                    onChangeView(viewMode, undefined);
                    onScrollTop();
                  }}
                >
                  <span>All years</span>
                  <span className="timeline-year-count">
                    {viewMode === 'waterfall'
                      ? yearsData.totals.assets.toLocaleString()
                      : yearsData.totals.events.toLocaleString()}
                  </span>
                </button>
                {yearsData.years.map((y) => (
                  <button
                    key={y.year}
                    type="button"
                    role="tab"
                    aria-selected={selectedYear === y.year}
                    className={`timeline-year-chip${selectedYear === y.year ? ' active' : ''}`}
                    onClick={() => {
                      onChangeView(viewMode, y.year);
                      onScrollTop();
                    }}
                  >
                    <span>{y.year}</span>
                    <span className="timeline-year-count">
                      {viewMode === 'waterfall'
                        ? y.assets.toLocaleString()
                        : y.events}
                    </span>
                  </button>
                ))}
              </HorizontalScrollStrip>
            )}
          </div>
        }
      />

      {viewMode === 'waterfall' ? (
        <>
          <PageBar placement="top" value={assetPage} change={setPage} />
          {loading && !assetPage.items.length ? (
            <MasonrySkeleton columns={columns} preset="mixed" />
          ) : assetPage.items.length > 0 ? (
            <div data-refreshing={loading ? 'true' : undefined}>
              <MasonryGrid
                items={assetPage.items}
                columns={columns}
                gapPx={12}
                getKey={(item) => item.id}
                getHeight={getHeight}
                renderItem={renderTile}
              />
            </div>
          ) : (
            <Empty
              className="empty"
              icon={<Calendar size={32} strokeWidth={1.5} aria-hidden="true" />}
              title={
                hasFilters
                  ? 'No matching timeline items'
                  : 'No timeline photos indexed yet'
              }
              action={
                hasFilters ? (
                  <Button size="sm" variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={
                      <RefreshCw
                        size={14}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    }
                    onClick={onScan}
                  >
                    Scan timeline
                  </Button>
                )
              }
            />
          )}
          <PageBar
            placement="bottom"
            value={assetPage}
            change={(next) => {
              setPage(next);
              onScrollTop();
            }}
          />
        </>
      ) : (
        <>
          <PageBar placement="top" value={eventPage} change={setPage} />
          {loading && !eventPage.items.length ? (
            <Loading variant="timeline_event" columns={4} showYearHeader />
          ) : yearGroups.length > 0 ? (
            <div
              className="timeline-year-sections"
              data-refreshing={loading ? 'true' : undefined}
            >
              {yearGroups.map((group) => (
                <section key={group.year} className="timeline-year-section">
                  <header className="timeline-year-heading">
                    <h2>{group.year}</h2>
                    <span className="timeline-year-heading-meta">
                      {group.events.length}{' '}
                      {group.events.length === 1 ? 'event' : 'events'} ·{' '}
                      {group.assetCount.toLocaleString()} items
                      {group.sizeBytes > 0
                        ? ` · ${formatBytes(group.sizeBytes)}`
                        : ''}
                    </span>
                    <span
                      className="timeline-year-heading-rule"
                      aria-hidden="true"
                    />
                  </header>
                  <div className="timeline-event-grid">
                    {group.events.map((ev, idx) => (
                      <TimelineEventCard
                        key={ev.id}
                        event={ev}
                        eager={idx < 8}
                        onOpen={() => onOpenEvent(ev.id)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <Empty
              className="empty"
              icon={<Calendar size={32} strokeWidth={1.5} aria-hidden="true" />}
              title={
                hasFilters
                  ? 'No matching timeline events'
                  : 'No timeline events indexed yet'
              }
              action={
                hasFilters ? (
                  <Button size="sm" variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={
                      <RefreshCw
                        size={14}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    }
                    onClick={onScan}
                  >
                    Scan timeline
                  </Button>
                )
              }
            />
          )}
          <PageBar
            placement="bottom"
            value={eventPage}
            change={(next) => {
              setPage(next);
              onScrollTop();
            }}
          />
        </>
      )}
    </div>
  );
}
