import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  Film,
  GraduationCap,
  HardDrive,
  Layers,
  RefreshCw,
  Search,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  CinemaFacets,
  CinemaTitle,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import {
  type PageStateCache,
  type SortFieldOption,
  emptyPage,
  formatBytes,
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

const COURSE_SORT_FIELDS: readonly SortFieldOption[] = [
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
    descLabel: 'Most lessons',
    ascLabel: 'Fewest lessons',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
];

type CoursesSnapshot = {
  search: string;
  curationFilter: string;
  letter: string;
  sort: string;
  page: number;
  pageSize: number;
  seriesDetail: Series | null;
  result: PageResult<CinemaTitle>;
  facets: CinemaFacets | null;
  querySig: string;
};

export function CoursesView({
  client,
  archive,
  seriesId,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onOpenTitle,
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
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const cacheKey = `courses:${seriesId}`;
  const initialRef = useRef<CoursesSnapshot | undefined>(
    pageCache?.get<CoursesSnapshot>(cacheKey),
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
    const cached = pageCache?.get<CoursesSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      if (cached.seriesDetail) setSeriesDetail(cached.seriesDetail);
      setResult(cached.result);
      setFacets(cached.facets);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const parsedSort = parseSortValue(sort, { sort: 'title', order: 'asc' });
    const readGen = curationController?.beginRead() ?? 0;

    void client
      .seriesTitles(seriesId, {
        q: search.trim() || undefined,
        letter: letter || undefined,
        liked: curationFilter === 'liked' ? true : undefined,
        marked: curationFilter === 'marked' ? true : undefined,
        sort: parsedSort.sort,
        order: parsedSort.order,
        page,
        pageSize: grid.pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        curationController?.syncFromRead(readGen, [
          ...(res.series
            ? [
                {
                  type: 'series' as const,
                  id: res.series.id,
                  liked: res.series.liked,
                  marked: res.series.marked,
                },
              ]
            : []),
          ...res.items.map((t) => ({
            type: 'title' as const,
            id: t.id,
            liked: t.liked,
            marked: t.marked,
          })),
        ]);
        if (res.series) setSeriesDetail(res.series);
        setResult(res);
        setFacets(res.facets ?? null);
        pageCache?.set<CoursesSnapshot>(cacheKey, {
          search,
          curationFilter,
          letter,
          sort,
          page,
          pageSize: grid.pageSize,
          seriesDetail: res.series ?? null,
          result: res,
          facets: res.facets ?? null,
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
        key: 'courses',
        icon: <GraduationCap size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Courses',
        value: format(facets?.total ?? active?.titles ?? result.total),
        core: true,
      },
      {
        key: 'lessons',
        icon: <Film size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Lessons',
        value: format(active?.mediaItems ?? 0),
        core: true,
      },
      {
        key: 'chapters',
        icon: <Layers size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Chapters',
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
        title={active?.name || 'Courses'}
        onBack={onBack}
        backLabel={backLabel}
        stats={statsStripItems}
        maxInlineStats={4}
        statsTitle={active?.name || 'Courses'}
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

      <div className="toolbar">
        <div className="search-field">
          <Search
            size={15}
            strokeWidth={1.6}
            className="search-field-icon"
            aria-hidden="true"
          />
          <Input
            aria-label="Search courses"
            placeholder="Search courses or lessons…"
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
          label="Sort courses"
          fields={COURSE_SORT_FIELDS}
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
          icon={
            <GraduationCap size={28} strokeWidth={1.4} aria-hidden="true" />
          }
          title={hasFilters ? 'No matching courses' : 'No courses indexed'}
          description={
            hasFilters
              ? 'Try clearing filters or searching another course name.'
              : 'Add course folders under courses/ and run a scan.'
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
