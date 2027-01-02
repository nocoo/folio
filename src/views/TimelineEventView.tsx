import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Disc,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Play,
  Sparkles,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  PageResult,
  TimelineAsset,
  TimelineEventDetailResponse,
} from '../api/types';
import {
  type PageStateCache,
  TIMELINE_KIND_FILTERS,
  type TimelineKindFilter,
  computeMasonryAspect,
  createImageLoadQueue,
  emptyPage,
  formatBytes,
  formatTimelineDate,
  plural,
} from '../viewmodels';
import { useCurationController } from '../components/curation-context';
import { MasonryGrid } from '../components/MasonryGrid';
import { TimelineAssetTile } from '../components/TimelineAssetTile';
import {
  Choice,
  CurationActions,
  FolioPageHeader,
  HorizontalScrollStrip,
  MasonrySkeleton,
  PageBar,
  type StatStripItem,
  format,
} from '../components/ui';

const EVENT_PAGE_SIZE = 120;

export function TimelineEventView({
  client,
  eventId,
  columns,
  setColumns,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onOpenEvent,
  onOpenPhoto,
  onStartSlideshow,
  onOpenVideo,
  onLoaded,
  onError,
  onScrollTop,
}: {
  client: Client;
  eventId: string;
  columns: number;
  setColumns: (v: number) => void;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onOpenEvent: (nextEventId: string) => void;
  onOpenPhoto: (asset: TimelineAsset, list: TimelineAsset[]) => void;
  onStartSlideshow: (list: TimelineAsset[]) => void;
  onOpenVideo: (asset: TimelineAsset, playlist: TimelineAsset[]) => void;
  onLoaded?: (detail: TimelineEventDetailResponse | null) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const [detail, setDetail] = useState<TimelineEventDetailResponse | null>(
    null,
  );
  const [loadingDetail, setLoadingDetail] = useState(true);

  const [kind, setKind] = useState<TimelineKindFilter>('all');
  const [hasRaw, setHasRaw] = useState(false);
  const [page, setPage] = useState(1);
  const [assetPage, setAssetPage] = useState<PageResult<TimelineAsset>>(() =>
    emptyPage<TimelineAsset>(EVENT_PAGE_SIZE),
  );
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  const [loadQueue] = useState(() => createImageLoadQueue(6));

  useEffect(() => {
    setPage(1);
    setKind('all');
    setHasRaw(false);
    setPreviews({});
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    setLoadingDetail(true);
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .timelineEvent(eventId)
      .then((res) => {
        if (cancelled) return;
        curationController?.syncFromRead(readGen, [
          {
            type: 'timeline_event',
            id: res.event.id,
            liked: res.event.liked,
            marked: res.event.marked,
          },
        ]);
        setDetail(res);
        onLoaded?.(res);
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, eventId, scanRevision, curationController, onLoaded, onError]);

  useEffect(() => {
    if (!detail?.event.series) return;
    let cancelled = false;
    loadQueue.clear();
    setLoadingAssets(true);
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .timelineAssets(detail.event.series, {
        eventId: detail.event.id,
        kind: kind !== 'all' ? kind : undefined,
        hasRaw: hasRaw || undefined,
        sort: 'idx',
        page,
        pageSize: EVENT_PAGE_SIZE,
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
        if (!cancelled) setLoadingAssets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    client,
    detail?.event.id,
    detail?.event.series,
    kind,
    hasRaw,
    page,
    scanRevision,
    loadQueue,
    curationController,
    onError,
  ]);

  // Instant EXIF/RAW previews for the first chunk of the active page.
  useEffect(() => {
    if (!detail?.event.id || kind === 'video') return;
    const previewKey = `tl-previews:${detail.event.id}:${page}`;
    const cached = pageCache?.get<Record<string, string>>(previewKey);
    if (cached) {
      setPreviews(cached);
      return;
    }
    let cancelled = false;
    void client
      .timelineEventPreviews(detail.event.id, { page, limit: 48 })
      .then((res) => {
        if (cancelled || !res?.previews) return;
        setPreviews((prev) => ({ ...prev, ...res.previews }));
        pageCache?.set(previewKey, res.previews);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, detail?.event.id, kind, page, pageCache]);

  const visualAssets = useMemo(
    () => assetPage.items.filter((a) => a.kind !== 'video'),
    [assetPage.items],
  );
  const videoAssets = useMemo(
    () => assetPage.items.filter((a) => a.kind === 'video'),
    [assetPage.items],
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
        previewSrc={previews[asset.id]}
        loadQueue={loadQueue}
        onOpen={() => {
          if (asset.kind === 'video') {
            onOpenVideo(asset, videoAssets);
          } else {
            onOpenPhoto(asset, visualAssets);
          }
        }}
      />
    ),
    [loadQueue, previews, onOpenPhoto, onOpenVideo, videoAssets, visualAssets],
  );

  if (loadingDetail && !detail) {
    return (
      <MasonrySkeleton
        columns={columns}
        preset="mixed"
        showHeader
        showFilters
      />
    );
  }

  if (!detail) {
    return (
      <Empty
        className="empty"
        icon={<Calendar size={32} strokeWidth={1.5} aria-hidden="true" />}
        title="Timeline event not found"
      />
    );
  }

  const { event, prevEvent, nextEvent } = detail;
  const dateLabel = formatTimelineDate(
    event.eventDate,
    event.effectiveDate,
    event.year,
  );
  const headerStats: StatStripItem[] = [
    ...(dateLabel
      ? [
          {
            key: 'date',
            core: true,
            icon: <Calendar size={12} strokeWidth={1.6} />,
            label: dateLabel,
            title: 'Date',
            value: dateLabel,
          },
        ]
      : []),
    {
      key: 'items',
      core: true,
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(event.assetCount, 'item'),
      title: 'Total items',
      value: format(event.assetCount),
    },
    ...(event.sizeBytes > 0
      ? [
          {
            key: 'size',
            core: true,
            icon: <HardDrive size={12} strokeWidth={1.6} />,
            label: formatBytes(event.sizeBytes),
            title: 'Storage',
            value: formatBytes(event.sizeBytes),
          },
        ]
      : []),
    ...(event.seriesName
      ? [
          {
            key: 'series',
            icon: <Layers size={12} strokeWidth={1.6} />,
            label: event.seriesName,
            title: 'Library',
            value: event.seriesName,
          },
        ]
      : []),
    ...(event.photoCount > 0
      ? [
          {
            key: 'photos',
            icon: <ImageIcon size={12} strokeWidth={1.6} />,
            label: plural(event.photoCount, 'photo'),
            title: 'Photos',
            value: format(event.photoCount),
          },
        ]
      : []),
    ...(event.liveCount > 0
      ? [
          {
            key: 'live',
            icon: <Disc size={12} strokeWidth={1.6} />,
            label: `${format(event.liveCount)} live`,
            title: 'Live Photos',
            value: format(event.liveCount),
          },
        ]
      : []),
    ...(event.videoCount > 0
      ? [
          {
            key: 'videos',
            icon: <Film size={12} strokeWidth={1.6} />,
            label: plural(event.videoCount, 'video'),
            title: 'Videos',
            value: format(event.videoCount),
          },
        ]
      : []),
    ...(event.rawCount > 0
      ? [
          {
            key: 'raw',
            icon: <Sparkles size={12} strokeWidth={1.6} />,
            label: `${format(event.rawCount)} RAW`,
            title: 'RAW files',
            value: format(event.rawCount),
          },
        ]
      : []),
  ];

  return (
    <div className="page-stack view-enter timeline-event-page">
      <FolioPageHeader
        title={event.title}
        stats={headerStats}
        statsMeta={
          event.relDir ? (
            <>
              <FolderOpen size={12} strokeWidth={1.7} aria-hidden="true" />
              <code title={event.relDir}>{event.relDir}</code>
            </>
          ) : undefined
        }
        onBack={onBack}
        backLabel={backLabel}
        actions={
          <div className="toolbar-controls">
            <CurationActions
              kind="timeline_event"
              id={event.id}
              title={event.title}
              liked={event.liked}
              marked={event.marked}
              variant="outline"
            />
            {prevEvent && (
              <Button
                variant="outline"
                size="sm"
                icon={
                  <ChevronLeft size={14} strokeWidth={1.7} aria-hidden="true" />
                }
                onClick={() => onOpenEvent(prevEvent.id)}
              >
                Newer
              </Button>
            )}
            {nextEvent && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenEvent(nextEvent.id)}
              >
                Older
                <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<Play size={14} strokeWidth={1.5} aria-hidden="true" />}
              disabled={!visualAssets.length}
              onClick={() => onStartSlideshow(visualAssets)}
            >
              Slideshow
            </Button>
          </div>
        }
        filters={
          <HorizontalScrollStrip
            className="filters-strip"
            trackClassName="filters-row"
            syncKey={event.rawCount}
          >
            <Choice
              label="Media type"
              size="sm"
              value={kind}
              change={(v) => {
                setKind(v as TimelineKindFilter);
                setPage(1);
              }}
              options={TIMELINE_KIND_FILTERS}
            />
            {event.rawCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant={hasRaw ? 'secondary' : 'outline'}
                aria-pressed={hasRaw}
                onClick={() => {
                  setHasRaw((v) => !v);
                  setPage(1);
                }}
              >
                Has RAW
              </Button>
            )}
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
          </HorizontalScrollStrip>
        }
      />

      <PageBar placement="top" value={assetPage} change={setPage} />

      {loadingAssets && !assetPage.items.length ? (
        <MasonrySkeleton columns={columns} preset="mixed" />
      ) : assetPage.items.length > 0 ? (
        <div data-refreshing={loadingAssets ? 'true' : undefined}>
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
          title="No items match the current filter"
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
    </div>
  );
}
