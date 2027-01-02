import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Tabs, TabsList, TabsTrigger } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  BookOpen,
  Bookmark,
  Calendar,
  Camera,
  Film,
  GraduationCap,
  Heart,
  Lock,
  Radio,
  StickyNote,
} from '@nocoo/basalt/icons';
import {
  type Client,
  THUMB_MEDIUM,
  thumbById,
  timelineThumbUrl,
} from '../api/client';
import type {
  AlbumSummary,
  Auth,
  Book,
  CinemaItem,
  CinemaTitle,
  CuratedDomainPage,
  CuratedEntry,
  CurationAction,
  EntityType,
  ImageItem,
  Model,
  Series,
  SeriesDomain,
  TimelineAsset,
  TimelineEvent,
  Video,
} from '../api/types';
import {
  CURATION_DOMAINS,
  DOMAIN_SUBTYPES,
  type PageStateCache,
  albumCaption,
  emptyDomainCounts,
  emptyPage,
  firstNonEmptyCurationDomain,
  issueRange,
  moduleLabel,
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
import { MediaItemCard } from '../components/MediaItemCard';
import { TimelineEventCard } from '../components/TimelineEventCard';

type DomainTab = 'all' | SeriesDomain;
type SubTypeFilter = 'all' | EntityType;

type CurationSnapshot = {
  domain: DomainTab;
  subType: SubTypeFilter;
  sort: string;
  page: number;
  pageSize: number;
  data: CuratedDomainPage;
  querySig: string;
};

const CURATION_SORTS = [
  { value: 'recent:desc', label: 'Recently added' },
  { value: 'recent:asc', label: 'Oldest added' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'name:desc', label: 'Name Z–A' },
];

function emptyCuratedDomainPage(pageSize: number): CuratedDomainPage {
  return {
    ...emptyPage<CuratedEntry>(pageSize),
    domainCounts: { all: 0, ...emptyDomainCounts() },
    subTypeCounts: {},
  };
}

function domainIcon(domain: SeriesDomain) {
  switch (domain) {
    case 'cinema':
      return <Film size={12} strokeWidth={1.6} />;
    case 'timeline':
      return <Calendar size={12} strokeWidth={1.6} />;
    case 'visual':
      return <Camera size={12} strokeWidth={1.6} />;
    case 'books':
      return <BookOpen size={12} strokeWidth={1.6} />;
    case 'courses':
      return <GraduationCap size={12} strokeWidth={1.6} />;
    case 'radio':
      return <Radio size={12} strokeWidth={1.6} />;
  }
}

export function CurationView({
  action,
  client,
  authStatus,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onRequestUnlock,
  onOpenSeries,
  onOpenModel,
  onOpenTitle,
  onPlayMediaItem,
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
  authStatus?: Auth | null;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onRequestUnlock?: () => void;
  onOpenSeries: (s: Series) => void;
  onOpenModel: (m: Model) => void;
  onOpenTitle?: (t: CinemaTitle | string) => void;
  onPlayMediaItem?: (item: CinemaItem, list?: CinemaItem[]) => void;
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

  const [domain, setDomain] = useState<DomainTab>(
    () => initial?.domain ?? firstNonEmptyCurationDomain(counts),
  );
  const [subType, setSubType] = useState<SubTypeFilter>(
    () => initial?.subType ?? 'all',
  );
  const [sort, setSort] = useState(() => initial?.sort ?? 'recent:desc');
  const [page, setPage] = useState(() => initial?.page ?? 1);

  const gridPreset =
    subType === 'image' || subType === 'timeline_asset'
      ? 'photo'
      : subType === 'title' || subType === 'book'
        ? 'cinema'
        : 'gallery';

  const grid = useGridPagination(gridPreset, {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) =>
      setPage((p) => remapPageForSize(p, prev, next)),
  });

  const [data, setData] = useState<CuratedDomainPage>(
    () => initial?.data ?? emptyCuratedDomainPage(grid.pageSize),
  );

  const querySig = JSON.stringify([
    action,
    domain,
    subType,
    sort,
    page,
    grid.pageSize,
    counts.total,
    summaryRevision,
    scanRevision,
    authStatus?.unlocked ?? true,
  ]);
  const [loading, setLoading] = useState(
    () => !(initial && initial.querySig === querySig),
  );

  const filterKey = JSON.stringify([action, domain, subType, sort]);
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
      setData(cached.data);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const parsed = parseSortValue(sort, { sort: 'recent', order: 'desc' });
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .curationByDomain(action, {
        domain,
        subType,
        sort: parsed.sort,
        order: parsed.order,
        page,
        pageSize: grid.pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        curationController?.syncFromRead(
          readGen,
          res.items.map((entry) => ({
            type: entry.entityType,
            id: entry.id,
            liked: Boolean((entry.item as { liked?: boolean }).liked),
            marked: Boolean((entry.item as { marked?: boolean }).marked),
            note: entry.note,
          })),
        );
        setData(res);
        pageCache?.set<CurationSnapshot>(cacheKey, {
          domain,
          subType,
          sort,
          page,
          pageSize: grid.pageSize,
          data: res,
          querySig,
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
    action,
    domain,
    subType,
    sort,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    pageCache,
    curationController,
    onError,
  ]);

  const isLike = action === 'like';
  const title = isLike ? 'Favorites' : 'Bookmarks';
  const effectiveDomainCounts = useMemo(() => {
    const byDomain = counts.byDomain ?? data.domainCounts;
    const all = counts.total || data.domainCounts.all || 0;
    return {
      all,
      cinema: byDomain?.cinema ?? 0,
      timeline: byDomain?.timeline ?? 0,
      visual: byDomain?.visual ?? 0,
      books: byDomain?.books ?? 0,
      courses: byDomain?.courses ?? 0,
      radio: byDomain?.radio ?? 0,
    };
  }, [counts, data.domainCounts]);

  const visibleDomainTabs = useMemo(
    () =>
      CURATION_DOMAINS.filter(
        (d) => (effectiveDomainCounts[d.value] ?? 0) > 0 || domain === d.value,
      ),
    [effectiveDomainCounts, domain],
  );

  const activeSubTypes = useMemo(() => {
    if (domain === 'all') return [];
    const defs = DOMAIN_SUBTYPES[domain] || [];
    const available = defs.filter(
      (st) => (data.subTypeCounts[st.value] ?? 0) > 0 || subType === st.value,
    );
    return available.length > 1 ? available : [];
  }, [domain, data.subTypeCounts, subType]);

  const domainStats: Array<StatStripItem & { count: number }> =
    CURATION_DOMAINS.map((d) => ({
      key: d.value,
      count: effectiveDomainCounts[d.value] ?? 0,
      icon: domainIcon(d.value),
      label: `${format(effectiveDomainCounts[d.value] ?? 0)} ${d.label}`,
      title: d.label,
      value: format(effectiveDomainCounts[d.value] ?? 0),
    }));

  const topDomainKeys = new Set(
    domainStats
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2)
      .map((s) => s.key),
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
      label: `${format(effectiveDomainCounts.all)} ${isLike ? 'favorites' : 'bookmarks'}`,
      title: title,
      value: format(effectiveDomainCounts.all),
      wide: true,
    },
    ...domainStats.map(({ count: _count, ...item }) => ({
      ...item,
      core: topDomainKeys.has(item.key),
    })),
  ];

  const lockedCount =
    authStatus?.hasProtection && !authStatus.unlocked
      ? (authStatus.lockedSeriesIds?.length ?? 0)
      : 0;

  const pageImages = useMemo(
    () =>
      data.items
        .filter((e) => e.entityType === 'image')
        .map((e) => e.item as unknown as ImageItem),
    [data.items],
  );
  const pageTimelineAssets = useMemo(
    () =>
      data.items
        .filter((e) => e.entityType === 'timeline_asset')
        .map((e) => e.item as unknown as TimelineAsset),
    [data.items],
  );
  const pageVideos = useMemo(
    () =>
      data.items
        .filter((e) => e.entityType === 'video')
        .map((e) => e.item as unknown as Video),
    [data.items],
  );
  const pageMediaItems = useMemo(
    () =>
      data.items
        .filter((e) => e.entityType === 'media_item')
        .map((e) => e.item as unknown as CinemaItem),
    [data.items],
  );

  const isPurePhotoGrid =
    data.items.length > 0 &&
    data.items.every(
      (e) => e.entityType === 'image' || e.entityType === 'timeline_asset',
    );
  const isPureBookGrid =
    data.items.length > 0 && data.items.every((e) => e.entityType === 'book');
  const isPureTitleGrid =
    data.items.length > 0 && data.items.every((e) => e.entityType === 'title');
  const isPureEventGrid =
    data.items.length > 0 &&
    data.items.every((e) => e.entityType === 'timeline_event');

  const renderEntry = (entry: CuratedEntry, idx: number) => {
    const key = `${entry.entityType}:${entry.id}`;
    const note = entry.note;

    if (entry.entityType === 'series') {
      const s = entry.item as unknown as Series;
      return (
        <GalleryCard
          key={key}
          id={s.id}
          kind="series"
          title={s.name}
          album={s.cover}
          index={s.coverIndex || 0}
          eager={idx < grid.columns * 2}
          liked={s.liked}
          marked={s.marked}
          note={note}
          badge={moduleLabel(s.domain)}
          chips={[
            s.domain === 'books'
              ? plural(s.books || 0, 'book')
              : s.domain === 'timeline'
                ? plural(s.timelineEvents || 0, 'event')
                : s.domain === 'cinema' ||
                    s.domain === 'courses' ||
                    s.domain === 'radio'
                  ? plural(s.titles || 0, 'title')
                  : plural(s.albums, 'set'),
          ]}
          open={() => onOpenSeries(s)}
        />
      );
    }

    if (entry.entityType === 'model') {
      const m = entry.item as unknown as Model;
      return (
        <GalleryCard
          key={key}
          id={m.id}
          kind="model"
          title={m.name}
          subtitle={m.seriesList.map((s) => s.name).join(' · ')}
          album={m.cover}
          index={m.coverIndex || 0}
          eager={idx < grid.columns * 2}
          liked={m.liked}
          marked={m.marked}
          note={note}
          badge={
            m.seriesCount > 1
              ? `${m.seriesCount} libraries`
              : issueRange(m.first, m.latest)
          }
          chips={[plural(m.albumCount, 'set'), plural(m.imageCount, 'frame')]}
          open={() => onOpenModel(m)}
        />
      );
    }

    if (entry.entityType === 'album') {
      const a = entry.item as unknown as AlbumSummary;
      return (
        <GalleryCard
          key={key}
          id={a.id}
          kind="album"
          title={albumCaption(a.title, a.modelName)}
          subtitle={a.modelName}
          date={a.date}
          badge={a.number !== null ? issue(a.number) : a.group}
          album={a.cover ? a.id : null}
          index={a.coverIndex || 0}
          eager={idx < grid.columns * 2}
          liked={a.liked}
          marked={a.marked}
          note={note}
          chips={[plural(a.count, 'frame'), a.seriesName]}
          open={() => onOpenAlbum(a)}
        />
      );
    }

    if (entry.entityType === 'video') {
      const v = entry.item as unknown as Video;
      return (
        <GalleryCard
          key={key}
          id={v.id}
          kind="video"
          video
          title={v.title}
          subtitle={v.modelName}
          date={v.date}
          badge="Reel"
          liked={!!v.liked}
          marked={!!v.marked}
          note={note}
          chips={[v.group, v.seriesName || ''].filter(Boolean)}
          open={() => onOpenVideo(v, pageVideos)}
        />
      );
    }

    if (entry.entityType === 'title') {
      const t = entry.item as unknown as CinemaTitle;
      return (
        <CinemaCard
          key={key}
          item={{ ...t, note }}
          onOpen={() => onOpenTitle?.(t)}
        />
      );
    }

    if (entry.entityType === 'media_item') {
      const mi = entry.item as unknown as CinemaItem;
      const sameDomainQueue = pageMediaItems.filter(
        (x) => (x.domain || 'cinema') === (mi.domain || 'cinema'),
      );
      return (
        <MediaItemCard
          key={key}
          item={mi}
          note={note}
          onPlay={() =>
            onPlayMediaItem?.(
              mi,
              sameDomainQueue.length ? sameDomainQueue : [mi],
            )
          }
          onOpenTitle={
            onOpenTitle
              ? () =>
                  onOpenTitle({
                    id: mi.titleId,
                    domain: mi.domain,
                  } as CinemaTitle)
              : undefined
          }
        />
      );
    }

    if (entry.entityType === 'book') {
      const b = entry.item as unknown as Book;
      return (
        <BookCard
          key={key}
          book={{ ...b, note }}
          eager={idx < grid.columns * 2}
          onClick={() => onOpenBook?.(b)}
        />
      );
    }

    if (entry.entityType === 'timeline_event') {
      const ev = entry.item as unknown as TimelineEvent;
      return (
        <TimelineEventCard
          key={key}
          event={{ ...ev, note }}
          onOpen={() => onOpenTimelineEvent?.(ev.id)}
        />
      );
    }

    if (entry.entityType === 'timeline_asset') {
      const asset = entry.item as unknown as TimelineAsset;
      return (
        <div key={key} className="curated-photo-card">
          <button
            type="button"
            className="curated-photo-btn"
            aria-label={`Open ${asset.filename}`}
            onClick={() => onOpenTimelineAsset?.(asset, pageTimelineAssets)}
          >
            <img
              src={timelineThumbUrl(asset.id, THUMB_MEDIUM, asset.mtimeMs)}
              alt={asset.filename}
              loading={idx < grid.columns * 2 ? 'eager' : 'lazy'}
            />
            <span className="curated-photo-caption">
              <strong title={asset.eventTitle}>{asset.eventTitle}</strong>
              <span>{asset.eventDate || asset.effectiveDate}</span>
              {note && (
                <span className="card-bookmark-note" title={note}>
                  <StickyNote size={10} strokeWidth={1.6} aria-hidden="true" />
                  <span>{note}</span>
                </span>
              )}
            </span>
          </button>
          <div className="photo-curation-overlay">
            <CurationActions
              kind="timeline_asset"
              id={asset.id}
              title={asset.filename}
              liked={asset.liked}
              marked={asset.marked}
              note={note}
              stopPropagation
            />
          </div>
        </div>
      );
    }

    // image
    const img = entry.item as unknown as ImageItem;
    return (
      <div key={key} className="curated-photo-card">
        <button
          type="button"
          className="curated-photo-btn"
          aria-label={`Open ${img.filename}`}
          onClick={() => onOpenImage(img, pageImages)}
        >
          <img
            src={thumbById(img.id, THUMB_MEDIUM)}
            alt={img.filename}
            loading={idx < grid.columns * 2 ? 'eager' : 'lazy'}
          />
          <span className="curated-photo-caption">
            <strong title={img.modelName}>{img.modelName}</strong>
            <span>
              {img.albumNumber !== null
                ? issue(img.albumNumber)
                : img.albumTitle}
            </span>
            {note && (
              <span className="card-bookmark-note" title={note}>
                <StickyNote size={10} strokeWidth={1.6} aria-hidden="true" />
                <span>{note}</span>
              </span>
            )}
          </span>
        </button>
        <div className="photo-curation-overlay">
          <CurationActions
            kind="image"
            id={img.id}
            title={img.filename}
            liked={img.liked}
            marked={img.marked}
            note={note}
            stopPropagation
          />
        </div>
      </div>
    );
  };

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={title}
        stats={headerStats}
        onBack={onBack}
        backLabel={backLabel}
      />

      {lockedCount > 0 && (
        <div className="locked-notice-bar" role="status">
          <span className="locked-notice-text">
            <Lock size={13} strokeWidth={1.7} aria-hidden="true" />
            <span>
              {plural(lockedCount, 'protected library')} hidden until PIN is
              unlocked.
            </span>
          </span>
          {onRequestUnlock && (
            <Button size="sm" variant="outline" onClick={onRequestUnlock}>
              Unlock
            </Button>
          )}
        </div>
      )}

      <Tabs
        value={domain}
        onValueChange={(v) => {
          setDomain(v as DomainTab);
          setSubType('all');
          setPage(1);
        }}
      >
        <div className="tabs-toolbar">
          <HorizontalScrollStrip
            className="tabs-scroll-strip"
            trackClassName="tabs-scroll-track"
            syncKey={effectiveDomainCounts.all}
          >
            <TabsList className="scroll-tabs-list">
              <TabsTrigger value="all">
                All <Badge>{effectiveDomainCounts.all}</Badge>
              </TabsTrigger>
              {visibleDomainTabs.map((d) => (
                <TabsTrigger key={d.value} value={d.value}>
                  {d.label} <Badge>{effectiveDomainCounts[d.value] ?? 0}</Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </HorizontalScrollStrip>

          <div className="toolbar-controls">
            <Choice
              label={`Sort ${title.toLowerCase()}`}
              size="sm"
              value={sort}
              change={setSort}
              options={CURATION_SORTS}
            />
          </div>
        </div>

        {activeSubTypes.length > 0 && (
          <HorizontalScrollStrip
            className="curation-subfilters-strip"
            trackClassName="curation-subfilters"
            role="group"
            ariaLabel="Filter by item type"
            syncKey={`${domain}:${activeSubTypes.length}`}
          >
            <button
              type="button"
              className={
                subType === 'all'
                  ? 'curation-subfilter-pill active'
                  : 'curation-subfilter-pill'
              }
              onClick={() => setSubType('all')}
            >
              All
              <span className="curation-subfilter-count">
                {effectiveDomainCounts[domain as SeriesDomain] ?? 0}
              </span>
            </button>
            {activeSubTypes.map((st) => (
              <button
                key={st.value}
                type="button"
                className={
                  subType === st.value
                    ? 'curation-subfilter-pill active'
                    : 'curation-subfilter-pill'
                }
                onClick={() => setSubType(st.value)}
              >
                {st.label}
                <span className="curation-subfilter-count">
                  {data.subTypeCounts[st.value] ?? 0}
                </span>
              </button>
            ))}
          </HorizontalScrollStrip>
        )}

        <PageBar placement="top" value={data} change={setPage} />

        {loading && !data.items.length ? (
          <Loading
            variant={
              subType === 'book'
                ? 'book'
                : gridPreset === 'photo'
                  ? 'photo'
                  : gridPreset === 'cinema'
                    ? 'cinema'
                    : 'gallery'
            }
            columns={grid.columns}
            gridStyle={grid.gridStyle}
          />
        ) : data.items.length ? (
          <div
            className={
              isPurePhotoGrid
                ? 'curated-photo-grid'
                : isPureBookGrid
                  ? 'books-grid'
                  : isPureTitleGrid
                    ? 'cinema-grid'
                    : isPureEventGrid
                      ? 'timeline-event-grid'
                      : 'model-grid'
            }
            style={grid.gridStyle}
          >
            {data.items.map(renderEntry)}
          </div>
        ) : (
          <Empty
            className="empty"
            icon={
              isLike ? (
                <Heart size={32} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Bookmark size={32} strokeWidth={1.5} aria-hidden="true" />
              )
            }
            title={
              domain === 'all'
                ? isLike
                  ? 'No favorites yet'
                  : 'No bookmarks yet'
                : `No ${isLike ? 'favorites' : 'bookmarks'} in ${moduleLabel(domain)}`
            }
            description={
              isLike
                ? 'Tap the heart on any item across Folio to save it here.'
                : 'Bookmark any title, lesson, episode, book or photo — and add an optional reminder note.'
            }
          />
        )}

        <PageBar
          placement="bottom"
          value={data}
          change={(nextPage) => {
            setPage(nextPage);
            onScrollTop();
          }}
        />
      </Tabs>
    </div>
  );
}
