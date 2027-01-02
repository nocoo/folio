import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, LayerCard, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Disc,
  HardDrive,
  Headphones,
  Layers,
  Play,
  Radio,
  Search,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  CinemaFacets,
  CinemaItem,
  CinemaTitle,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import {
  type PageStateCache,
  type SortFieldOption,
  computeProgressRatio,
  emptyPage,
  formatBytes,
  formatClock,
  parseSortValue,
  plural,
  remapPageForSize,
} from '../viewmodels';
import {
  AlphabetBar,
  Choice,
  CurationActions,
  FolioPageHeader,
  HorizontalScrollStrip,
  Loading,
  PageBar,
  SortControl,
  type StatStripItem,
  format,
} from '../components/ui';
import { CinemaCard } from '../components/cinema-ui';
import { useCurationController } from '../components/curation-context';
import { useGridPagination } from '../components/use-grid-pagination';

const RADIO_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'title',
    descLabel: 'Title Z–A',
    ascLabel: 'Title A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'added',
    descLabel: 'Recently updated',
    ascLabel: 'Oldest updated',
    defaultOrder: 'desc',
  },
  {
    sort: 'items',
    descLabel: 'Most episodes',
    ascLabel: 'Fewest episodes',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
];

type RadioSnapshot = {
  search: string;
  curationFilter: string;
  letter: string;
  sort: string;
  page: number;
  pageSize: number;
  seriesDetail: Series | null;
  continueItems: CinemaItem[];
  result: PageResult<CinemaTitle>;
  facets: CinemaFacets | null;
  querySig: string;
};

export function RadioView({
  client,
  archive,
  seriesId,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onOpenTitle,
  onPlayAudio,
  onScan,
  onError,
  onScrollTop,
}: {
  client: Client;
  archive: SeriesPayload;
  seriesId: string;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onOpenTitle: (t: CinemaTitle) => void;
  onPlayAudio: (
    item: CinemaItem,
    playlist: CinemaItem[],
    posterUrl?: string | null,
  ) => void;
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const cacheKey = `radio:${seriesId}`;
  const initialRef = useRef<RadioSnapshot | undefined>(
    pageCache?.get<RadioSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [search, setSearch] = useState(() => initial?.search ?? '');
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [sort, setSort] = useState(() => initial?.sort ?? 'title:asc');
  const [page, setPage] = useState(() => initial?.page ?? 1);

  const grid = useGridPagination('cinema', {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) =>
      setPage((p) => remapPageForSize(p, prev, next)),
  });

  const [seriesDetail, setSeriesDetail] = useState<Series | null>(
    () => initial?.seriesDetail ?? null,
  );
  const [continueItems, setContinueItems] = useState<CinemaItem[]>(
    () => initial?.continueItems ?? [],
  );
  const [result, setResult] = useState<PageResult<CinemaTitle>>(
    () => initial?.result ?? emptyPage<CinemaTitle>(grid.pageSize),
  );
  const [facets, setFacets] = useState<CinemaFacets | null>(
    () => initial?.facets ?? null,
  );

  const active =
    seriesDetail?.id === seriesId
      ? seriesDetail
      : archive.series.find((s) => s.id === seriesId) || null;

  const querySig = JSON.stringify([
    seriesId,
    search.trim(),
    curationFilter,
    letter,
    sort,
    page,
    grid.pageSize,
    scanRevision,
  ]);
  const [loading, setLoading] = useState(
    () => !(initial && initial.querySig === querySig),
  );

  const filterKey = JSON.stringify([search, curationFilter, letter, sort]);
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  useEffect(() => {
    if (!seriesId || !grid.ready) return;
    const cached = pageCache?.get<RadioSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      if (cached.seriesDetail) setSeriesDetail(cached.seriesDetail);
      setContinueItems(cached.continueItems);
      setResult(cached.result);
      setFacets(cached.facets);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const parsedSort = parseSortValue(sort, { sort: 'title', order: 'asc' });
    const readGen = curationController?.beginRead() ?? 0;

    Promise.all([
      client.radioContinue(seriesId, 8),
      client.seriesTitles(seriesId, {
        q: search.trim() || undefined,
        letter: letter || undefined,
        liked: curationFilter === 'liked' ? true : undefined,
        marked: curationFilter === 'marked' ? true : undefined,
        sort: parsedSort.sort,
        order: parsedSort.order,
        page,
        pageSize: grid.pageSize,
      }),
    ])
      .then(([contRes, listRes]) => {
        if (cancelled) return;
        curationController?.syncFromRead(readGen, [
          ...(listRes.series
            ? [
                {
                  type: 'series' as const,
                  id: listRes.series.id,
                  liked: listRes.series.liked,
                  marked: listRes.series.marked,
                },
              ]
            : []),
          ...listRes.items.map((t) => ({
            type: 'title' as const,
            id: t.id,
            liked: t.liked,
            marked: t.marked,
          })),
        ]);
        if (listRes.series) setSeriesDetail(listRes.series);
        setContinueItems(contRes.items);
        setResult(listRes);
        setFacets(listRes.facets ?? null);
        pageCache?.set<RadioSnapshot>(cacheKey, {
          search,
          curationFilter,
          letter,
          sort,
          page,
          pageSize: grid.pageSize,
          seriesDetail: listRes.series ?? null,
          continueItems: contRes.items,
          result: listRes,
          facets: listRes.facets ?? null,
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
    seriesId,
    search,
    curationFilter,
    letter,
    sort,
    page,
    grid.pageSize,
    grid.ready,
    scanRevision,
    cacheKey,
    querySig,
    pageCache,
    curationController,
    onError,
  ]);

  const indexing = archive.scanning && !archive.ready;
  const showCount = facets?.total ?? active?.titles ?? result.total;
  const statsStripItems = useMemo<StatStripItem[]>(
    () => [
      {
        key: 'shows',
        core: true,
        icon: <Radio size={12} strokeWidth={1.6} />,
        label: plural(showCount, 'show'),
        title: 'Shows',
        value: format(showCount),
      },
      {
        key: 'episodes',
        core: true,
        icon: <Headphones size={12} strokeWidth={1.6} />,
        label: plural(active?.mediaItems ?? 0, 'episode'),
        title: 'Episodes',
        value: format(active?.mediaItems ?? 0),
      },
      {
        key: 'size',
        core: true,
        icon: <HardDrive size={12} strokeWidth={1.6} />,
        label: formatBytes(active?.sizeBytes ?? 0),
        title: 'Storage',
        value: formatBytes(active?.sizeBytes ?? 0),
      },
      ...(active?.seasons
        ? [
            {
              key: 'seasons',
              icon: <Layers size={12} strokeWidth={1.6} />,
              label: plural(active.seasons, 'season'),
              title: 'Years / Seasons',
              value: format(active.seasons),
            },
          ]
        : []),
    ],
    [showCount, active],
  );

  const hasFilters = Boolean(
    search.trim() || curationFilter !== 'all' || letter,
  );
  const clearFilters = () => {
    setSearch('');
    setCurationFilter('all');
    setLetter('');
    setPage(1);
  };

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Radio'}
        stats={statsStripItems}
        statsLoading={indexing}
        statsTitle={active?.name || 'Radio'}
        onBack={onBack}
        backLabel={backLabel}
        actions={
          active ? (
            <CurationActions
              kind="series"
              id={active.id}
              title={active.name}
              liked={active.liked}
              marked={active.marked}
              variant="outline"
            />
          ) : null
        }
        filters={
          <div className="archive-filters">
            <HorizontalScrollStrip
              className="filters-strip"
              trackClassName="filters-row"
              syncKey={`${hasFilters}`}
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
                  aria-label="Search radio programs"
                  placeholder="Search shows or episodes…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                  >
                    <X size={13} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                )}
              </div>

              <Choice
                label="Curation"
                className="filter-select"
                size="sm"
                value={curationFilter}
                change={setCurationFilter}
                options={[
                  { value: 'all', label: 'All items' },
                  { value: 'liked', label: 'Favorites' },
                  { value: 'marked', label: 'Bookmarks' },
                ]}
              />

              <SortControl
                label="Sort shows"
                size="sm"
                fields={RADIO_SORT_FIELDS}
                value={sort}
                onChange={setSort}
              />

              {hasFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                >
                  Reset
                </Button>
              )}
            </HorizontalScrollStrip>

            <AlphabetBar value={letter} onChange={setLetter} />
          </div>
        }
      />

      {continueItems.length > 0 && !hasFilters && (
        <section
          className="radio-continue-section"
          aria-label="Continue Listening"
        >
          <SectionRule title="Continue Listening" />
          <div className="radio-continue-grid">
            {continueItems.map((ep) => {
              const pct = ep.progress
                ? Math.round(
                    computeProgressRatio(
                      ep.progress.positionSec,
                      ep.durationSec || ep.progress.durationSec || 0,
                    ) * 100,
                  )
                : 0;
              return (
                <LayerCard
                  key={ep.id}
                  padding="none"
                  className="radio-continue-card"
                >
                  <button
                    type="button"
                    className="radio-continue-hit"
                    onClick={() =>
                      onPlayAudio(ep, continueItems, ep.posterUrl || null)
                    }
                  >
                    <div className="radio-continue-thumb">
                      {ep.posterUrl ? (
                        <img src={ep.posterUrl} alt="" />
                      ) : (
                        <Disc size={20} strokeWidth={1.5} aria-hidden="true" />
                      )}
                    </div>
                    <div className="radio-continue-body">
                      <span className="radio-continue-title" title={ep.title}>
                        {ep.title}
                      </span>
                      <span
                        className="radio-continue-show"
                        title={ep.titleName}
                      >
                        {ep.titleName}
                      </span>
                      <span className="radio-continue-time">
                        {formatClock(ep.progress?.positionSec || 0)}
                        {ep.durationSec || ep.progress?.durationSec
                          ? ` / ${formatClock(ep.durationSec || ep.progress?.durationSec || 0)}`
                          : ''}
                      </span>
                      {pct > 0 && (
                        <span className="radio-progress-track">
                          <span style={{ width: `${pct}%` }} />
                        </span>
                      )}
                    </div>
                    <span className="radio-continue-play" aria-hidden="true">
                      <Play size={15} strokeWidth={1.8} />
                    </span>
                  </button>
                </LayerCard>
              );
            })}
          </div>
        </section>
      )}

      <section className="gallery-section">
        <SectionRule
          title={
            indexing || loading
              ? active?.name || 'Radio'
              : plural(result.total, 'show')
          }
          actions={
            archive.scanning && archive.ready ? (
              <div className="section-rule-actions">
                <span className="scan-status" role="status">
                  <Spinner size="sm" /> Updating
                </span>
                <PageBar
                  placement="top"
                  compact
                  value={result}
                  change={setPage}
                />
              </div>
            ) : (
              <PageBar
                placement="top"
                compact
                value={result}
                change={setPage}
              />
            )
          }
        />

        {indexing || (loading && result.items.length === 0) ? (
          <Loading
            variant="cinema"
            columns={grid.columns}
            gridStyle={grid.gridStyle}
          />
        ) : result.items.length === 0 ? (
          <Empty
            className="empty"
            icon={<Radio size={32} strokeWidth={1.5} aria-hidden="true" />}
            title={hasFilters ? 'No matching shows' : 'No radio shows indexed'}
            description={
              hasFilters
                ? 'Try clearing filters or searching another show name.'
                : 'Add audio folders under audio/ and run a scan.'
            }
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={onScan}>
                  Scan library
                </Button>
              )
            }
          />
        ) : (
          <div
            className="model-grid cinema-grid"
            style={grid.gridStyle}
            data-refreshing={loading ? 'true' : undefined}
          >
            {result.items.map((item) => (
              <CinemaCard
                key={item.id}
                item={item}
                onOpen={() => onOpenTitle(item)}
              />
            ))}
          </div>
        )}
      </section>

      <PageBar
        value={result}
        placement="bottom"
        change={(p) => {
          setPage(p);
          onScrollTop();
        }}
      />
    </div>
  );
}
