import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { FilterChip } from '@nocoo/basalt/components/filter-bar';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Search,
  Users,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type { Model, PageResult, SeriesPayload } from '../api/types';
import {
  GLOBAL_MODEL_SORT_FIELDS,
  type PageStateCache,
  type SetCountRange,
  emptyPage,
  formatBytes,
  formatSetCountLabel,
  hasSetCountFilter,
  issueRange,
  parseSortValue,
  plural,
  remapPageForSize,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
  AlphabetBar,
  Choice,
  FolioPageHeader,
  GalleryCard,
  HorizontalScrollStrip,
  Loading,
  MultiFilter,
  PageBar,
  SetCountFilter,
  SortControl,
  type StatStripItem,
  format,
} from '../components/ui';
import { useCurationController } from '../components/curation-context';

type ModelsSnapshot = {
  search: string;
  selectedSeries: string[];
  setCountRange: SetCountRange;
  crossSeries: boolean;
  curationFilter: string;
  letter: string;
  sort: string;
  page: number;
  pageSize: number;
  result: PageResult<Model>;
  querySig: string;
  scanRevision: number;
};

const MODELS_CACHE_KEY = 'models';

export function ModelsView({
  client,
  archive,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onOpenModel,
  onError,
  onScrollTop,
}: {
  client: Client;
  archive: SeriesPayload;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onOpenModel: (m: Model) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const initialRef = useRef<ModelsSnapshot | undefined>(
    pageCache?.get<ModelsSnapshot>(MODELS_CACHE_KEY),
  );
  const initial = initialRef.current;

  const [search, setSearch] = useState(() => initial?.search ?? '');
  const [selectedSeries, setSelectedSeries] = useState<string[]>(
    () => initial?.selectedSeries ?? [],
  );
  const [setCountRange, setSetCountRange] = useState<SetCountRange>(
    () => initial?.setCountRange ?? {},
  );
  const [crossSeries, setCrossSeries] = useState(
    () => initial?.crossSeries ?? false,
  );
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [sort, setSort] = useState(() => initial?.sort ?? 'albums:desc');
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const grid = useGridPagination('gallery', {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) =>
      setPage((p) => remapPageForSize(p, prev, next)),
  });
  const [result, setResult] = useState<PageResult<Model>>(
    () => initial?.result ?? emptyPage<Model>(grid.pageSize),
  );

  const querySig = JSON.stringify([
    search.trim(),
    selectedSeries,
    setCountRange.min ?? null,
    setCountRange.max ?? null,
    crossSeries,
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

  const seriesOptions = useMemo(
    () =>
      archive.series.map((s) => ({
        value: s.id,
        label: s.name,
        meta: format(s.models),
      })),
    [archive.series],
  );

  const filterKey = JSON.stringify([
    search,
    selectedSeries,
    setCountRange.min ?? null,
    setCountRange.max ?? null,
    crossSeries,
    curationFilter,
    letter,
    sort,
  ]);
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  useEffect(() => {
    if (!grid.ready) return;
    const cached = pageCache?.get<ModelsSnapshot>(MODELS_CACHE_KEY);
    if (cached && cached.querySig === querySig) {
      setResult(cached.result);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const parsedSort = parseSortValue(sort, { sort: 'albums', order: 'desc' });
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .models({
        q: search.trim() || undefined,
        series: selectedSeries.length ? selectedSeries : undefined,
        minAlbums: setCountRange.min,
        maxAlbums: setCountRange.max,
        crossSeries: crossSeries ? true : undefined,
        letter: letter || undefined,
        liked: curationFilter === 'liked' ? true : undefined,
        marked: curationFilter === 'marked' ? true : undefined,
        sort: parsedSort.sort,
        order: parsedSort.order,
        page,
        pageSize: grid.pageSize,
      })
      .then((res) => {
        if (!cancelled) {
          curationController?.syncFromRead(
            readGen,
            res.items.map((m) => ({
              type: 'model' as const,
              id: m.id,
              liked: m.liked,
              marked: m.marked,
            })),
          );
          setResult(res);
          pageCache?.set<ModelsSnapshot>(MODELS_CACHE_KEY, {
            search,
            selectedSeries,
            setCountRange,
            crossSeries,
            curationFilter,
            letter,
            sort,
            page,
            pageSize: grid.pageSize,
            result: res,
            querySig,
            scanRevision,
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
    search,
    selectedSeries,
    setCountRange,
    crossSeries,
    curationFilter,
    letter,
    sort,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    scanRevision,
    pageCache,
    curationController,
    onError,
  ]);

  const setCountActive = hasSetCountFilter(setCountRange);
  const filtering =
    !!search ||
    selectedSeries.length > 0 ||
    setCountActive ||
    crossSeries ||
    curationFilter !== 'all' ||
    !!letter;
  const clear = () => {
    setSearch('');
    setSelectedSeries([]);
    setSetCountRange({});
    setCrossSeries(false);
    setCurationFilter('all');
    setLetter('');
  };

  const headerStats: StatStripItem[] = [
    {
      key: 'models',
      core: true,
      icon: <Users size={12} strokeWidth={1.6} />,
      label: plural(archive.stats.models, 'model'),
      title: 'Models',
      value: format(archive.stats.models),
    },
    {
      key: 'albums',
      core: true,
      icon: <FolderOpen size={12} strokeWidth={1.6} />,
      label: plural(archive.stats.albums, 'set'),
      title: 'Photo sets',
      value: format(archive.stats.albums),
    },
    {
      key: 'size',
      core: true,
      icon: <HardDrive size={12} strokeWidth={1.6} />,
      label: formatBytes(archive.stats.sizeBytes),
      title: 'Storage',
      value: formatBytes(archive.stats.sizeBytes),
    },
    {
      key: 'series',
      icon: <Layers size={12} strokeWidth={1.6} />,
      label: plural(archive.stats.series, 'series'),
      title: 'Series',
      value: format(archive.stats.series),
    },
    {
      key: 'images',
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(archive.stats.images, 'frame'),
      title: 'Frames',
      value: format(archive.stats.images),
    },
    ...(archive.stats.videos > 0
      ? [
          {
            key: 'videos',
            icon: <Film size={12} strokeWidth={1.6} />,
            label: plural(archive.stats.videos, 'film'),
            title: 'Films',
            value: format(archive.stats.videos),
          },
        ]
      : []),
  ];

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title="Models"
        stats={headerStats}
        onBack={onBack}
        backLabel={backLabel}
        filters={
          <div className="archive-filters">
            <HorizontalScrollStrip
              className="filters-strip"
              trackClassName="filters-row"
              syncKey={archive.series.length}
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
                  aria-label="Filter models across all series"
                  placeholder="Search models, aliases or issue"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <Button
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

              <MultiFilter
                label="Filter series"
                placeholder="All series"
                summaryLabel="Series"
                searchPlaceholder="Filter series…"
                emptyLabel="No matching series"
                className="filter-select"
                size="sm"
                options={seriesOptions}
                value={selectedSeries}
                onChange={setSelectedSeries}
              />

              <SetCountFilter
                label="Filter by set count"
                placeholder="All sets"
                className="filter-select"
                size="sm"
                value={setCountRange}
                onChange={setSetCountRange}
              />

              {archive.series.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant={crossSeries ? 'secondary' : 'outline'}
                  className="filter-toggle"
                  aria-pressed={crossSeries}
                  onClick={() => setCrossSeries((v) => !v)}
                >
                  Cross-series (2+)
                </Button>
              )}

              <Choice
                label="Filter curation"
                className="filter-select"
                size="sm"
                value={curationFilter}
                change={setCurationFilter}
                options={[
                  { value: 'all', label: 'All models' },
                  { value: 'liked', label: 'Liked only' },
                  { value: 'marked', label: 'Marked only' },
                ]}
              />

              <SortControl
                label="Sort models"
                size="sm"
                value={sort}
                fields={GLOBAL_MODEL_SORT_FIELDS}
                onChange={setSort}
              />
            </HorizontalScrollStrip>

            {(selectedSeries.length > 0 || crossSeries || setCountActive) && (
              <HorizontalScrollStrip
                trackClassName="active-filter-chips"
                syncKey={
                  selectedSeries.length +
                  (crossSeries ? 1 : 0) +
                  (setCountActive ? 1 : 0)
                }
              >
                {setCountActive && (
                  <FilterChip
                    label="Sets"
                    value={formatSetCountLabel(setCountRange)}
                    onRemove={() => setSetCountRange({})}
                  />
                )}
                {crossSeries && (
                  <FilterChip
                    label="Scope"
                    value="Cross-series (2+)"
                    onRemove={() => setCrossSeries(false)}
                  />
                )}
                {selectedSeries.map((id) => {
                  const seriesItem = archive.series.find((s) => s.id === id);
                  return (
                    <FilterChip
                      key={id}
                      label="Series"
                      value={seriesItem?.name || id}
                      onRemove={() =>
                        setSelectedSeries((prev) =>
                          prev.filter((item) => item !== id),
                        )
                      }
                    />
                  );
                })}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedSeries([]);
                    setSetCountRange({});
                    setCrossSeries(false);
                  }}
                >
                  Clear filters
                </Button>
              </HorizontalScrollStrip>
            )}

            <AlphabetBar value={letter} onChange={setLetter} />
          </div>
        }
      />

      <section className="gallery-section">
        <SectionRule
          title={loading ? 'Models' : plural(result.total, 'model')}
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

        {loading && !result.items.length ? (
          <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
        ) : result.items.length ? (
          <div
            className="model-grid"
            style={grid.gridStyle}
            data-refreshing={loading ? 'true' : undefined}
          >
            {result.items.map((m, idx) => (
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
                  ...(m.videoCount ? [plural(m.videoCount, 'film')] : []),
                  plural(m.imageCount, 'frame'),
                ]}
                open={() => onOpenModel(m)}
              />
            ))}
          </div>
        ) : (
          <Empty
            className="empty"
            icon={<Users size={32} strokeWidth={1.5} aria-hidden="true" />}
            title={filtering ? 'No matching models' : 'No models indexed'}
            action={
              filtering ? (
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : null
            }
          />
        )}
      </section>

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
