import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, LayerCard } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Disc,
  HardDrive,
  Headphones,
  Layers,
  Play,
  Radio,
  RefreshCw,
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
  remapPageForSize,
} from '../viewmodels';
import {
  AlphabetBar,
  Choice,
  CurationActions,
  FolioPageHeader,
  Loading,
  PageBar,
  SortControl,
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

  const statsStripItems = useMemo(
    () => [
      {
        key: 'shows',
        icon: <Radio size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Shows',
        value: format(facets?.total ?? active?.titles ?? result.total),
        core: true,
      },
      {
        key: 'episodes',
        icon: <Headphones size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Episodes',
        value: format(active?.mediaItems ?? 0),
        core: true,
      },
      {
        key: 'seasons',
        icon: <Layers size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Years / Seasons',
        value: format(active?.seasons ?? 0),
      },
      {
        key: 'size',
        icon: <HardDrive size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Size',
        value: formatBytes(active?.sizeBytes ?? 0),
        core: true,
      },
    ],
    [facets, active, result.total],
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
    <div className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Radio'}
        onBack={onBack}
        backLabel={backLabel}
        stats={statsStripItems}
        maxInlineStats={4}
        statsTitle={active?.name || 'Radio'}
        actions={
          <div className="header-actions-row">
            {active && (
              <CurationActions
                kind="series"
                id={active.id}
                title={active.name}
                liked={active.liked}
                marked={active.marked}
              />
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={archive.scanning}
              icon={
                <RefreshCw size={14} strokeWidth={1.6} aria-hidden="true" />
              }
              onClick={onScan}
            >
              Rescan
            </Button>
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
                <LayerCard key={ep.id} className="radio-continue-card">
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

      <div className="toolbar">
        <div className="search-field">
          <Search
            size={15}
            strokeWidth={1.6}
            className="search-field-icon"
            aria-hidden="true"
          />
          <Input
            aria-label="Search radio programs"
            placeholder="Search shows or episodes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="search-field-input"
          />
          {search && (
            <button
              type="button"
              className="search-field-clear"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={14} strokeWidth={1.6} aria-hidden="true" />
            </button>
          )}
        </div>

        <Choice
          label="Curation"
          value={curationFilter}
          change={setCurationFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'liked', label: 'Liked' },
            { value: 'marked', label: 'Marked' },
          ]}
        />

        <SortControl
          label="Sort shows"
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
      </div>

      <AlphabetBar value={letter} onChange={setLetter} />

      {result.total > 0 && (
        <PageBar
          value={result}
          placement="top"
          change={(p) => {
            setPage(p);
            onScrollTop();
          }}
        />
      )}

      {loading && result.items.length === 0 ? (
        <Loading variant="cinema" columns={grid.columns} />
      ) : result.items.length === 0 ? (
        <Empty
          icon={<Radio size={28} strokeWidth={1.4} aria-hidden="true" />}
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
            ) : undefined
          }
        />
      ) : (
        <div
          className="cinema-grid"
          style={{ '--grid-cols': grid.columns } as React.CSSProperties}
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

      {result.pages > 1 && (
        <PageBar
          value={result}
          placement="bottom"
          change={(p) => {
            setPage(p);
            onScrollTop();
          }}
        />
      )}
    </div>
  );
}
