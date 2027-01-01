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
  GLOBAL_MODEL_SORTS,
  PAGE_SIZE,
  type PageStateCache,
  emptyPage,
  formatBytes,
  issueRange,
  letters,
  parseSortValue,
  plural,
} from '../viewmodels';
import {
  Choice,
  FolioPageHeader,
  GalleryCard,
  Loading,
  MultiFilter,
  PageBar,
  StatsStrip,
  format,
} from '../components/ui';
import { useCurationController } from '../components/curation-context';

type ModelsSnapshot = {
  search: string;
  selectedSeries: string[];
  crossSeries: boolean;
  curationFilter: string;
  letter: string;
  sort: string;
  page: number;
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
  const [crossSeries, setCrossSeries] = useState(
    () => initial?.crossSeries ?? false,
  );
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [sort, setSort] = useState(() => initial?.sort ?? 'albums:desc');
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const [result, setResult] = useState<PageResult<Model>>(
    () => initial?.result ?? emptyPage<Model>(PAGE_SIZE),
  );

  const querySig = JSON.stringify([
    search.trim(),
    selectedSeries,
    crossSeries,
    curationFilter,
    letter,
    sort,
    page,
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
        crossSeries: crossSeries ? true : undefined,
        letter: letter || undefined,
        liked: curationFilter === 'liked' ? true : undefined,
        marked: curationFilter === 'marked' ? true : undefined,
        sort: parsedSort.sort,
        order: parsedSort.order,
        page,
        pageSize: PAGE_SIZE,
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
            crossSeries,
            curationFilter,
            letter,
            sort,
            page,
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
    crossSeries,
    curationFilter,
    letter,
    sort,
    page,
    querySig,
    scanRevision,
    pageCache,
    curationController,
    onError,
  ]);

  const filtering =
    !!search ||
    selectedSeries.length > 0 ||
    crossSeries ||
    curationFilter !== 'all' ||
    !!letter;
  const clear = () => {
    setSearch('');
    setSelectedSeries([]);
    setCrossSeries(false);
    setCurationFilter('all');
    setLetter('');
  };

  const summary = (
    <StatsStrip
      items={[
        {
          key: 'models',
          icon: <Users size={13} strokeWidth={1.6} />,
          label: plural(archive.stats.models, 'model'),
        },
        {
          key: 'series',
          icon: <Layers size={13} strokeWidth={1.6} />,
          label: plural(archive.stats.series, 'series'),
        },
        {
          key: 'albums',
          icon: <FolderOpen size={13} strokeWidth={1.6} />,
          label: plural(archive.stats.albums, 'set'),
        },
        {
          key: 'images',
          icon: <ImageIcon size={13} strokeWidth={1.6} />,
          label: plural(archive.stats.images, 'frame'),
        },
        ...(archive.stats.videos > 0
          ? [
              {
                key: 'videos',
                icon: <Film size={13} strokeWidth={1.6} />,
                label: plural(archive.stats.videos, 'film'),
              },
            ]
          : []),
        {
          key: 'size',
          icon: <HardDrive size={13} strokeWidth={1.6} />,
          label: formatBytes(archive.stats.sizeBytes),
        },
      ]}
    />
  );

  return (
    <div className="page-stack view-enter">
      <FolioPageHeader
        title="Models"
        description={summary}
        onBack={onBack}
        backLabel={backLabel}
        filters={
          <div className="archive-filters">
            <div className="filters-row">
              <div className="search-field">
                <Search
                  size={15}
                  strokeWidth={1.5}
                  className="search-icon"
                  aria-hidden="true"
                />
                <Input
                  type="search"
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
                    <X size={14} strokeWidth={1.5} aria-hidden="true" />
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
                options={seriesOptions}
                value={selectedSeries}
                onChange={setSelectedSeries}
              />

              {archive.series.length > 1 && (
                <Button
                  type="button"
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
                value={curationFilter}
                change={setCurationFilter}
                options={[
                  { value: 'all', label: 'All models' },
                  { value: 'liked', label: 'Liked only' },
                  { value: 'marked', label: 'Marked only' },
                ]}
              />

              <Choice
                label="Sort models"
                className="filter-select"
                value={sort}
                change={setSort}
                options={GLOBAL_MODEL_SORTS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
              />
            </div>

            {(selectedSeries.length > 0 || crossSeries) && (
              <div className="active-filter-chips">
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
                    setCrossSeries(false);
                  }}
                >
                  Clear series
                </Button>
              </div>
            )}

            <div
              className="alphabet"
              role="group"
              aria-label="Filter by letter"
            >
              <Button
                variant={!letter ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={!letter}
                onClick={() => setLetter('')}
              >
                All
              </Button>
              {letters.map((l) => (
                <Button
                  key={l}
                  size="sm"
                  variant={letter === l ? 'secondary' : 'ghost'}
                  aria-pressed={letter === l}
                  onClick={() => setLetter(letter === l ? '' : l)}
                >
                  {l}
                </Button>
              ))}
            </div>
          </div>
        }
      />

      <section className="gallery-section">
        <SectionRule
          title={loading ? 'Models' : plural(result.total, 'model')}
          actions={
            archive.scanning && archive.ready ? (
              <span className="scan-status" role="status">
                <Spinner size="sm" /> Updating
              </span>
            ) : null
          }
        />

        {loading && !result.items.length ? (
          <Loading />
        ) : result.items.length ? (
          <div className="model-grid">
            {result.items.map((m, idx) => (
              <GalleryCard
                key={m.id}
                id={m.id}
                kind="model"
                title={m.name}
                subtitle={m.seriesList.map((s) => s.name).join(' · ')}
                album={m.cover}
                index={m.coverIndex || 0}
                eager={idx < 10}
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
        value={result}
        change={(next) => {
          setPage(next);
          onScrollTop();
        }}
      />
    </div>
  );
}
