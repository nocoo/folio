import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  BookOpen,
  Calendar,
  Camera,
  Film,
  GraduationCap,
  Lock,
  Radio,
  Search,
  X,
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
  EntityType,
  ImageItem,
  Model,
  SearchResponse,
  Series,
  SeriesDomain,
  TimelineAsset,
  TimelineEvent,
  Video,
} from '../api/types';
import {
  CURATION_DOMAINS,
  type PageStateCache,
  albumCaption,
  emptySearchResponse,
  firstNonEmptySearchDomain,
  issueRange,
  moduleLabel,
  plural,
  remapPageForSize,
  searchViewModel,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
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
import { useCurationController } from '../components/curation-context';

type DomainTab = 'all' | SeriesDomain;

type SearchSnapshot = {
  domain: DomainTab;
  page: number;
  pageSize: number;
  result: SearchResponse;
  querySig: string;
};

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

export function SearchView({
  client,
  query,
  initialDomain,
  initialType,
  authStatus,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onRequestUnlock,
  onUpdateRoute,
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
  client: Client;
  query: string;
  initialDomain?: SeriesDomain;
  initialType?: EntityType;
  authStatus?: Auth | null;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onRequestUnlock?: () => void;
  onUpdateRoute: (q: string, domain?: SeriesDomain, type?: EntityType) => void;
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
  const [vm] = useState(() => searchViewModel(client));
  const cacheKey = `search:${query.trim()}:${initialDomain || 'all'}:${initialType || ''}`;
  const initialRef = useRef<SearchSnapshot | undefined>(
    pageCache?.get<SearchSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [input, setInput] = useState(query);
  const [domain, setDomain] = useState<DomainTab>(
    () => initial?.domain ?? initialDomain ?? 'all',
  );
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const grid = useGridPagination(
    domain === 'cinema' ||
      domain === 'books' ||
      domain === 'courses' ||
      domain === 'radio'
      ? 'cinema'
      : 'gallery',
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
    domain,
    initialType || '',
    page,
    grid.pageSize,
    scanRevision,
    authStatus?.unlocked ?? true,
  ]);
  const [loading, setLoading] = useState(
    () => !!query.trim() && !(initial && initial.querySig === querySig),
  );

  const routeKey = `${query}\0${initialDomain || ''}\0${initialType || ''}`;
  const prevRouteKeyRef = useRef(routeKey);
  useEffect(() => {
    if (prevRouteKeyRef.current !== routeKey) {
      prevRouteKeyRef.current = routeKey;
      setInput(query);
      setPage(1);
      setDomain(initialDomain ?? 'all');
    }
  }, [routeKey, query, initialDomain]);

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
      .queryPage(clean, {
        domain,
        ...(initialType ? { type: initialType } : {}),
        page,
        pageSize: grid.pageSize,
      })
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
            ...(res.mediaItems || []).map((mi) => ({
              type: 'media_item' as const,
              id: mi.id,
              liked: mi.liked,
              marked: mi.marked,
            })),
            ...(res.books || []).map((b: Book) => ({
              type: 'book' as const,
              id: b.id,
              liked: b.liked,
              marked: b.marked,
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
          const autoDomain =
            !initialDomain && domain === 'all'
              ? firstNonEmptySearchDomain(res)
              : domain;
          pageCache?.set<SearchSnapshot>(cacheKey, {
            domain: autoDomain,
            page,
            pageSize: grid.pageSize,
            result: res,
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
    vm,
    cacheKey,
    query,
    domain,
    initialDomain,
    initialType,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    pageCache,
    curationController,
    onError,
  ]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateRoute(input.trim(), domain === 'all' ? undefined : domain);
  };

  const trimmedQuery = query.trim();
  const dc = useMemo(
    () =>
      result.domainCounts ?? {
        cinema: 0,
        timeline: 0,
        visual: 0,
        books: 0,
        courses: 0,
        radio: 0,
      },
    [result.domainCounts],
  );
  const visibleDomainTabs = useMemo(
    () =>
      CURATION_DOMAINS.filter(
        (d) => (dc[d.value] ?? 0) > 0 || domain === d.value,
      ),
    [dc, domain],
  );

  const headerStats: StatStripItem[] = trimmedQuery
    ? [
        {
          key: 'matches',
          core: true,
          icon: <Search size={12} strokeWidth={1.6} />,
          label: `${format(result.counts.total)} ${result.counts.total === 1 ? 'match' : 'matches'}`,
          title: 'Total matches',
          value: format(result.counts.total),
        },
        {
          key: 'query',
          core: true,
          label: `“${trimmedQuery}”`,
          title: 'Query',
          value: trimmedQuery,
        },
        ...CURATION_DOMAINS.filter((d) => (dc[d.value] ?? 0) > 0).map((d) => ({
          key: d.value,
          icon: domainIcon(d.value),
          label: `${format(dc[d.value] ?? 0)} ${d.label}`,
          title: d.label,
          value: format(dc[d.value] ?? 0),
        })),
      ]
    : [
        {
          key: 'scope',
          icon: <Search size={12} strokeWidth={1.6} />,
          label: 'All modules',
        },
      ];

  const titles = result.titles || [];
  const mediaItems = result.mediaItems || [];
  const books = result.books || [];
  const timelineEvents = result.timelineEvents || [];
  const timelineAssets = result.timelineAssets || [];
  const hasVisibleMatches =
    result.series.length > 0 ||
    titles.length > 0 ||
    mediaItems.length > 0 ||
    books.length > 0 ||
    timelineEvents.length > 0 ||
    timelineAssets.length > 0 ||
    result.models.length > 0 ||
    result.albums.length > 0 ||
    result.videos.length > 0 ||
    result.images.length > 0;

  const excludedLocked = result.excludedLockedCount ?? 0;

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title="Search"
        stats={headerStats}
        statsLoading={loading && !!trimmedQuery && result.counts.total === 0}
        onBack={onBack}
        backLabel={backLabel}
        filters={
          <form className="filters-row" onSubmit={submit}>
            <div className="search-field search-field-wide">
              <Search
                size={14}
                strokeWidth={1.5}
                className="search-icon"
                aria-hidden="true"
              />
              <Input
                type="search"
                size="sm"
                aria-label="Global search"
                placeholder="Search across Cinema, Moments, Galleries, Books, Courses & Radio…"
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
                    onUpdateRoute('');
                  }}
                >
                  <X size={13} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              )}
            </div>
            <Button type="submit" variant="secondary" size="sm">
              Search
            </Button>
          </form>
        }
      />

      {excludedLocked > 0 && (
        <div className="locked-notice-bar" role="status">
          <span className="locked-notice-text">
            <Lock size={13} strokeWidth={1.7} aria-hidden="true" />
            <span>
              {plural(excludedLocked, 'protected library')} excluded from search
              results.
            </span>
          </span>
          {onRequestUnlock && (
            <Button size="sm" variant="outline" onClick={onRequestUnlock}>
              Unlock
            </Button>
          )}
        </div>
      )}

      {!trimmedQuery ? (
        <Empty
          className="empty"
          icon={<Search size={32} strokeWidth={1.5} aria-hidden="true" />}
          title="Start typing to search"
          description="Find titles, courses, radio episodes, books, moments, models, sets, and photos."
        />
      ) : (
        <Tabs
          value={domain}
          onValueChange={(v) => {
            const next = v as DomainTab;
            setDomain(next);
            setPage(1);
            onUpdateRoute(trimmedQuery, next === 'all' ? undefined : next);
          }}
        >
          <div className="tabs-toolbar">
            <HorizontalScrollStrip
              className="tabs-scroll-strip"
              trackClassName="tabs-scroll-track"
              syncKey={result.counts.total}
            >
              <TabsList className="scroll-tabs-list">
                <TabsTrigger value="all">
                  All <Badge>{result.counts.total}</Badge>
                </TabsTrigger>
                {visibleDomainTabs.map((d) => (
                  <TabsTrigger key={d.value} value={d.value}>
                    {d.label} <Badge>{dc[d.value] ?? 0}</Badge>
                  </TabsTrigger>
                ))}
              </TabsList>
            </HorizontalScrollStrip>
          </div>

          {result.pagination && (
            <PageBar
              placement="top"
              value={result.pagination}
              change={setPage}
            />
          )}

          {loading && !hasVisibleMatches ? (
            <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
          ) : !hasVisibleMatches ? (
            <Empty
              className="empty"
              icon={<Search size={32} strokeWidth={1.5} aria-hidden="true" />}
              title={`No matches for “${trimmedQuery}”`}
              description={
                domain !== 'all'
                  ? `No results found in ${moduleLabel(domain)}. Try switching back to All.`
                  : undefined
              }
            />
          ) : (
            <div className="search-sections">
              {titles.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={
                      domain === 'courses'
                        ? `Courses · ${format(titles.length)}`
                        : domain === 'radio'
                          ? `Radio Shows · ${format(titles.length)}`
                          : domain === 'cinema'
                            ? `Cinema Titles · ${format(titles.length)}`
                            : `Titles, Courses & Shows · ${format(titles.length)}`
                    }
                  />
                  <div className="cinema-grid" style={grid.gridStyle}>
                    {titles.map((t) => (
                      <CinemaCard
                        key={t.id}
                        item={t}
                        onOpen={() => onOpenTitle?.(t)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {mediaItems.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={
                      domain === 'courses'
                        ? `Lessons · ${format(mediaItems.length)}`
                        : domain === 'radio'
                          ? `Radio Episodes · ${format(mediaItems.length)}`
                          : `Episodes & Lessons · ${format(mediaItems.length)}`
                    }
                  />
                  <div className="model-grid" style={grid.gridStyle}>
                    {mediaItems.map((mi) => (
                      <MediaItemCard
                        key={mi.id}
                        item={mi}
                        onPlay={() => onPlayMediaItem?.(mi, mediaItems)}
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
                    ))}
                  </div>
                </section>
              )}

              {books.length > 0 && (
                <section className="search-section">
                  <SectionRule title={`Books · ${format(books.length)}`} />
                  <div className="books-grid" style={grid.gridStyle}>
                    {books.map((b, idx) => (
                      <BookCard
                        key={b.id}
                        book={b}
                        eager={idx < grid.columns * 2}
                        onClick={() => onOpenBook?.(b)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {timelineEvents.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Moments · Events · ${format(timelineEvents.length)}`}
                  />
                  <div className="timeline-event-grid" style={grid.gridStyle}>
                    {timelineEvents.map((ev) => (
                      <TimelineEventCard
                        key={ev.id}
                        event={ev}
                        onOpen={() => onOpenTimelineEvent?.(ev.id)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {timelineAssets.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Moments · Media · ${format(timelineAssets.length)}`}
                  />
                  <div className="curated-photo-grid" style={grid.gridStyle}>
                    {timelineAssets.map((asset, idx) => (
                      <div key={asset.id} className="curated-photo-card">
                        <button
                          type="button"
                          className="curated-photo-btn"
                          aria-label={`Open ${asset.filename}`}
                          onClick={() =>
                            onOpenTimelineAsset?.(asset, timelineAssets)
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
                          />
                          <span className="curated-photo-caption">
                            <strong title={asset.eventTitle}>
                              {asset.eventTitle}
                            </strong>
                            <span>
                              {asset.eventDate || asset.effectiveDate}
                            </span>
                          </span>
                        </button>
                        <div className="photo-curation-overlay">
                          <CurationActions
                            kind="timeline_asset"
                            id={asset.id}
                            title={asset.filename}
                            liked={asset.liked}
                            marked={asset.marked}
                            note={asset.markNote ?? null}
                            stopPropagation
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {result.models.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Galleries · Models · ${format(result.models.length)}`}
                  />
                  <div className="model-grid" style={grid.gridStyle}>
                    {result.models.map((m, idx) => (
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
                        note={m.markNote ?? null}
                        badge={
                          m.seriesCount > 1
                            ? `${m.seriesCount} libraries`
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
                </section>
              )}

              {result.albums.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Galleries · Sets · ${format(result.albums.length)}`}
                  />
                  <div className="model-grid" style={grid.gridStyle}>
                    {result.albums.map((a, idx) => (
                      <GalleryCard
                        key={a.id}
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
                        note={a.markNote ?? null}
                        chips={[plural(a.count, 'frame'), a.seriesName]}
                        open={() => onOpenAlbum(a)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {result.videos.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Galleries · Reels · ${format(result.videos.length)}`}
                  />
                  <div className="model-grid" style={grid.gridStyle}>
                    {result.videos.map((v) => (
                      <GalleryCard
                        key={v.id}
                        id={v.id}
                        kind="video"
                        video
                        title={v.title}
                        subtitle={v.modelName}
                        date={v.date}
                        badge="Reel"
                        liked={!!v.liked}
                        marked={!!v.marked}
                        note={v.markNote ?? null}
                        chips={[v.group, v.seriesName || ''].filter(Boolean)}
                        open={() => onOpenVideo(v, result.videos)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {result.images.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Galleries · Photos · ${format(result.images.length)}`}
                  />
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
                          />
                          <span className="curated-photo-caption">
                            <strong title={img.modelName}>
                              {img.modelName}
                            </strong>
                            <span>
                              {img.albumNumber !== null
                                ? issue(img.albumNumber)
                                : img.albumTitle}
                            </span>
                          </span>
                        </button>
                        <div className="photo-curation-overlay">
                          <CurationActions
                            kind="image"
                            id={img.id}
                            title={img.filename}
                            liked={img.liked}
                            marked={img.marked}
                            note={img.markNote ?? null}
                            stopPropagation
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {result.series.length > 0 && (
                <section className="search-section">
                  <SectionRule
                    title={`Libraries · ${format(result.series.length)}`}
                  />
                  <div className="model-grid" style={grid.gridStyle}>
                    {result.series.map((s, idx) => (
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
                        note={s.markNote ?? null}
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
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {result.pagination && (
            <PageBar
              placement="bottom"
              value={result.pagination}
              change={(nextPage) => {
                setPage(nextPage);
                onScrollTop();
              }}
            />
          )}
        </Tabs>
      )}
    </div>
  );
}
