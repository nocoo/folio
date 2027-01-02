import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Film,
  GraduationCap,
  HardDrive,
  Layers,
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

  const indexing = archive.scanning && !archive.ready;
  const courseCount = facets?.total ?? active?.titles ?? result.total;
  const statsStripItems = useMemo<StatStripItem[]>(
    () => [
      {
        key: 'courses',
        core: true,
        icon: <GraduationCap size={12} strokeWidth={1.6} />,
        label: plural(courseCount, 'course'),
        title: 'Courses',
        value: format(courseCount),
      },
      {
        key: 'lessons',
        core: true,
        icon: <Film size={12} strokeWidth={1.6} />,
        label: plural(active?.mediaItems ?? 0, 'lesson'),
        title: 'Lessons',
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
              key: 'chapters',
              icon: <Layers size={12} strokeWidth={1.6} />,
              label: plural(active.seasons, 'chapter'),
              title: 'Chapters',
              value: format(active.seasons),
            },
          ]
        : []),
    ],
    [courseCount, active],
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
        title={active?.name || 'Courses'}
        stats={statsStripItems}
        statsLoading={indexing}
        statsTitle={active?.name || 'Courses'}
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
                  aria-label="Search courses"
                  placeholder="Search courses or lessons…"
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
                label="Sort courses"
                size="sm"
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
            </HorizontalScrollStrip>

            <AlphabetBar value={letter} onChange={setLetter} />
          </div>
        }
      />

      <section className="gallery-section">
        <SectionRule
          title={
            indexing || loading
              ? active?.name || 'Courses'
              : plural(result.total, 'course')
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
            icon={
              <GraduationCap size={32} strokeWidth={1.5} aria-hidden="true" />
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
