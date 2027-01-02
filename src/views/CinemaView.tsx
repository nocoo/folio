import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { FilterChip } from '@nocoo/basalt/components/filter-bar';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Clapperboard,
  Film,
  HardDrive,
  Layers,
  Search,
  Sparkles,
  Square,
  Subtitles,
  Tv,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  CinemaFacets,
  CinemaTitle,
  MetadataStatusResponse,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import {
  type PageStateCache,
  type SetCountRange,
  type YearRange,
  buildContainerOptions,
  buildKindOptions,
  buildMatchStatusOptions,
  buildResolutionOptions,
  cinemaSortFields,
  emptyPage,
  formatBytes,
  formatSetCountLabel,
  formatTitleKindLabel,
  formatYearRangeLabel,
  hasSetCountFilter,
  hasYearRangeFilter,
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
  MultiFilter,
  PageBar,
  SetCountFilter,
  SortControl,
  type StatStripItem,
  format,
} from '../components/ui';
import { CinemaCard, YearRangeFilter } from '../components/cinema-ui';
import { useCurationController } from '../components/curation-context';
import { useGridPagination } from '../components/use-grid-pagination';

type CinemaSnapshot = {
  search: string;
  selectedResolutions: string[];
  selectedContainers: string[];
  selectedKinds: string[];
  selectedGroups: string[];
  yearRange: YearRange;
  itemCountRange: SetCountRange;
  subtitlesFilter: string;
  specFilter: string;
  curationFilter: string;
  matchStatusFilter: string;
  letter: string;
  sort: string;
  page: number;
  pageSize: number;
  seriesDetail: Series | null;
  result: PageResult<CinemaTitle>;
  facets: CinemaFacets | null;
  querySig: string;
  scanRevision: number;
};

export function CinemaView({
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
  const cacheKey = `cinema:${seriesId}`;
  const initialRef = useRef<CinemaSnapshot | undefined>(
    pageCache?.get<CinemaSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [search, setSearch] = useState(() => initial?.search ?? '');
  const [selectedResolutions, setSelectedResolutions] = useState<string[]>(
    () => initial?.selectedResolutions ?? [],
  );
  const [selectedContainers, setSelectedContainers] = useState<string[]>(
    () => initial?.selectedContainers ?? [],
  );
  const [selectedKinds, setSelectedKinds] = useState<string[]>(
    () => initial?.selectedKinds ?? [],
  );
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    () => initial?.selectedGroups ?? [],
  );
  const [yearRange, setYearRange] = useState<YearRange>(
    () => initial?.yearRange ?? {},
  );
  const [itemCountRange, setItemCountRange] = useState<SetCountRange>(
    () => initial?.itemCountRange ?? {},
  );
  const [subtitlesFilter, setSubtitlesFilter] = useState(
    () => initial?.subtitlesFilter ?? 'all',
  );
  const [specFilter, setSpecFilter] = useState(
    () => initial?.specFilter ?? 'all',
  );
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [matchStatusFilter, setMatchStatusFilter] = useState(
    () => initial?.matchStatusFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [sort, setSort] = useState(() => initial?.sort ?? 'title:asc');
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const [metaStatus, setMetaStatus] = useState<MetadataStatusResponse | null>(
    null,
  );
  const [metaRefreshTick, setMetaRefreshTick] = useState(0);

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
  const preset = active?.uiPreset || 'movie';
  const sortFields = useMemo(() => cinemaSortFields(preset), [preset]);

  const querySig = JSON.stringify([
    seriesId,
    search.trim(),
    selectedResolutions,
    selectedContainers,
    selectedKinds,
    selectedGroups,
    yearRange.min ?? null,
    yearRange.max ?? null,
    itemCountRange.min ?? null,
    itemCountRange.max ?? null,
    subtitlesFilter,
    specFilter,
    curationFilter,
    matchStatusFilter,
    letter,
    sort,
    page,
    grid.pageSize,
    scanRevision,
    metaRefreshTick,
  ]);
  const [loading, setLoading] = useState(
    () => !(initial && initial.querySig === querySig),
  );

  const filterKey = JSON.stringify([
    search,
    selectedResolutions,
    selectedContainers,
    selectedKinds,
    selectedGroups,
    yearRange.min ?? null,
    yearRange.max ?? null,
    itemCountRange.min ?? null,
    itemCountRange.max ?? null,
    subtitlesFilter,
    specFilter,
    curationFilter,
    matchStatusFilter,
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
    if (!seriesId || !grid.ready) return;
    const cached = pageCache?.get<CinemaSnapshot>(cacheKey);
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
    const hdr =
      specFilter === 'hdr'
        ? 'any'
        : specFilter === 'dovi'
          ? 'DoVi'
          : specFilter === 'sdr'
            ? 'sdr'
            : undefined;
    const playable =
      specFilter === 'direct'
        ? 'direct'
        : specFilter === 'external'
          ? 'external'
          : undefined;
    const readGen = curationController?.beginRead() ?? 0;

    void client
      .seriesTitles(seriesId, {
        q: search.trim() || undefined,
        resolution: selectedResolutions.length
          ? selectedResolutions
          : undefined,
        container: selectedContainers.length ? selectedContainers : undefined,
        kind: selectedKinds.length ? selectedKinds : undefined,
        group: selectedGroups.length ? selectedGroups : undefined,
        minYear: yearRange.min,
        maxYear: yearRange.max,
        minItems: itemCountRange.min,
        maxItems: itemCountRange.max,
        subtitles: subtitlesFilter !== 'all' ? subtitlesFilter : undefined,
        hdr,
        playable,
        matchStatus:
          matchStatusFilter !== 'all' ? matchStatusFilter : undefined,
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
          {
            type: 'series',
            id: res.series.id,
            liked: res.series.liked,
            marked: res.series.marked,
          },
          ...res.items.map((t) => ({
            type: 'title' as const,
            id: t.id,
            liked: t.liked,
            marked: t.marked,
          })),
        ]);
        setSeriesDetail(res.series);
        setResult(res);
        setFacets(res.facets ?? null);
        pageCache?.set<CinemaSnapshot>(cacheKey, {
          search,
          selectedResolutions,
          selectedContainers,
          selectedKinds,
          selectedGroups,
          yearRange,
          itemCountRange,
          subtitlesFilter,
          specFilter,
          curationFilter,
          matchStatusFilter,
          letter,
          sort,
          page,
          pageSize: grid.pageSize,
          seriesDetail: res.series,
          result: res,
          facets: res.facets ?? null,
          querySig,
          scanRevision,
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
    seriesId,
    search,
    selectedResolutions,
    selectedContainers,
    selectedKinds,
    selectedGroups,
    yearRange,
    itemCountRange,
    subtitlesFilter,
    specFilter,
    curationFilter,
    matchStatusFilter,
    letter,
    sort,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    scanRevision,
    metaRefreshTick,
    pageCache,
    curationController,
    onError,
  ]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let wasRunning = false;
    const poll = () => {
      void client
        .metadataStatus(seriesId)
        .then((res) => {
          if (cancelled) return;
          setMetaStatus(res);
          if (res.job.running) {
            wasRunning = true;
            timer = window.setTimeout(poll, 2200);
          } else if (wasRunning) {
            wasRunning = false;
            setMetaRefreshTick((t) => t + 1);
          }
        })
        .catch(() => {});
    };
    poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [client, seriesId, scanRevision]);

  const startEnrich = async () => {
    try {
      await client.startMetadataScrape({ seriesId, mode: 'missing' });
      const next = await client.metadataStatus(seriesId);
      setMetaStatus(next);
      if (!next.job.running) setMetaRefreshTick((t) => t + 1);
    } catch (err) {
      onError(err);
    }
  };

  const stopEnrich = async () => {
    try {
      await client.stopMetadataScrape();
      const next = await client.metadataStatus(seriesId);
      setMetaStatus(next);
      setMetaRefreshTick((t) => t + 1);
    } catch (err) {
      onError(err);
    }
  };

  const resolutionOptions = useMemo(
    () => buildResolutionOptions(facets),
    [facets],
  );
  const containerOptions = useMemo(
    () => buildContainerOptions(facets),
    [facets],
  );
  const kindOptions = useMemo(() => buildKindOptions(facets), [facets]);
  const matchStatusOptions = useMemo(
    () => buildMatchStatusOptions(facets),
    [facets],
  );
  const groupOptions = useMemo(
    () =>
      Object.entries(facets?.groups || {})
        .filter(([, c]) => c > 0)
        .map(([value, count]) => ({
          value,
          label: value,
          meta: format(count),
        })),
    [facets],
  );

  const yearActive = hasYearRangeFilter(yearRange);
  const itemCountActive = hasSetCountFilter(itemCountRange);
  const hasChipFilters =
    selectedResolutions.length > 0 ||
    selectedContainers.length > 0 ||
    selectedKinds.length > 0 ||
    selectedGroups.length > 0 ||
    yearActive ||
    itemCountActive;
  const filtering =
    !!search ||
    hasChipFilters ||
    subtitlesFilter !== 'all' ||
    specFilter !== 'all' ||
    curationFilter !== 'all' ||
    matchStatusFilter !== 'all' ||
    !!letter;

  const clearAll = () => {
    setSearch('');
    setSelectedResolutions([]);
    setSelectedContainers([]);
    setSelectedKinds([]);
    setSelectedGroups([]);
    setYearRange({});
    setItemCountRange({});
    setSubtitlesFilter('all');
    setSpecFilter('all');
    setCurationFilter('all');
    setMatchStatusFilter('all');
    setLetter('');
  };

  const indexing = archive.scanning && !archive.ready;
  const showItemCountFilter =
    preset === 'tv' ||
    preset === 'education' ||
    preset === 'children' ||
    (facets?.kinds.collection ?? 0) > 0 ||
    (facets?.kinds.show ?? 0) > 0;

  const hdrCount = useMemo(
    () =>
      Object.entries(facets?.hdrTags || {}).reduce(
        (sum, [tag, count]) => (tag && tag !== 'SDR' ? sum + count : sum),
        0,
      ),
    [facets],
  );
  const uhdCount = facets?.resolutions?.['4K'] || 0;

  const headerStats: StatStripItem[] = [
    {
      key: 'titles',
      core: true,
      icon:
        preset === 'tv' ? (
          <Tv size={12} strokeWidth={1.6} />
        ) : (
          <Clapperboard size={12} strokeWidth={1.6} />
        ),
      label: plural(
        active?.titles || 0,
        preset === 'tv' ? 'show' : preset === 'movie' ? 'title' : 'item',
      ),
      title: preset === 'tv' ? 'Shows' : 'Titles',
      value: format(active?.titles || 0),
    },
    {
      key: 'mediaItems',
      core: true,
      icon: <Film size={12} strokeWidth={1.6} />,
      label: plural(
        active?.mediaItems || 0,
        preset === 'tv' ? 'episode' : 'video',
      ),
      title: preset === 'tv' ? 'Episodes' : 'Videos',
      value: format(active?.mediaItems || 0),
    },
    {
      key: 'size',
      core: true,
      icon: <HardDrive size={12} strokeWidth={1.6} />,
      label: formatBytes(active?.sizeBytes),
      title: 'Storage',
      value: formatBytes(active?.sizeBytes),
    },
    ...(active?.seasons
      ? [
          {
            key: 'seasons',
            icon: <Layers size={12} strokeWidth={1.6} />,
            label: plural(active.seasons, 'season'),
            title: 'Seasons',
            value: format(active.seasons),
          },
        ]
      : []),
    ...(active?.subtitles
      ? [
          {
            key: 'subtitles',
            icon: <Subtitles size={12} strokeWidth={1.6} />,
            label: plural(active.subtitles, 'subtitle'),
            title: 'Subtitles',
            value: format(active.subtitles),
          },
        ]
      : []),
    ...(uhdCount > 0
      ? [
          {
            key: 'uhd',
            icon: <Clapperboard size={12} strokeWidth={1.6} />,
            label: `${format(uhdCount)} 4K`,
            title: '4K UHD',
            value: format(uhdCount),
          },
        ]
      : []),
    ...(hdrCount > 0
      ? [
          {
            key: 'hdr',
            icon: <Sparkles size={12} strokeWidth={1.6} />,
            label: `${format(hdrCount)} HDR`,
            title: 'HDR / DoVi',
            value: format(hdrCount),
          },
        ]
      : []),
    ...(metaStatus && metaStatus.summary.total > 0
      ? [
          {
            key: 'matched',
            icon: <Sparkles size={12} strokeWidth={1.6} />,
            label: `${format(metaStatus.summary.matched)}/${format(metaStatus.summary.total)} matched`,
            title: 'Metadata',
            value: `${format(metaStatus.summary.matched)} / ${format(metaStatus.summary.total)}`,
          },
        ]
      : []),
  ];

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Cinema'}
        stats={headerStats}
        statsLoading={indexing}
        onBack={onBack}
        backLabel={backLabel}
        actions={
          active ? (
            <div className="cinema-header-actions">
              {metaStatus?.job.running ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={<Square size={12} strokeWidth={2} aria-hidden="true" />}
                  onClick={() => void stopEnrich()}
                >
                  Enriching {metaStatus.job.processed}/{metaStatus.job.total}
                </Button>
              ) : metaStatus?.configured &&
                (metaStatus.summary.pending > 0 ||
                  metaStatus.summary.needsReview > 0) ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={
                    <Sparkles size={14} strokeWidth={1.6} aria-hidden="true" />
                  }
                  onClick={() => void startEnrich()}
                >
                  Enrich ({metaStatus.summary.pending})
                </Button>
              ) : null}
              <CurationActions
                kind="series"
                id={active.id}
                title={active.name}
                liked={active.liked}
                marked={active.marked}
                variant="outline"
              />
            </div>
          ) : null
        }
        filters={
          <div className="archive-filters">
            <HorizontalScrollStrip
              className="filters-strip"
              trackClassName="filters-row"
              syncKey={`${resolutionOptions.length}:${containerOptions.length}:${kindOptions.length}:${groupOptions.length}:${showItemCountFilter}`}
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
                  aria-label="Filter titles in library"
                  placeholder="Search title, original name, year or file"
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

              {(facets?.yearRange || yearActive) && (
                <YearRangeFilter
                  label="Filter by year"
                  placeholder="All years"
                  className="filter-select"
                  size="sm"
                  value={yearRange}
                  onChange={setYearRange}
                />
              )}

              {resolutionOptions.length > 1 && (
                <MultiFilter
                  label="Filter resolution"
                  placeholder="All resolutions"
                  summaryLabel="Resolution"
                  searchPlaceholder="Filter resolution…"
                  emptyLabel="No matching resolution"
                  className="filter-select"
                  size="sm"
                  options={resolutionOptions}
                  value={selectedResolutions}
                  onChange={setSelectedResolutions}
                />
              )}

              {containerOptions.length > 1 && (
                <MultiFilter
                  label="Filter format"
                  placeholder="All formats"
                  summaryLabel="Format"
                  searchPlaceholder="Filter format…"
                  emptyLabel="No matching format"
                  className="filter-select"
                  size="sm"
                  options={containerOptions}
                  value={selectedContainers}
                  onChange={setSelectedContainers}
                />
              )}

              {kindOptions.length > 1 && (
                <MultiFilter
                  label="Filter structure"
                  placeholder="All types"
                  summaryLabel="Types"
                  searchPlaceholder="Filter type…"
                  emptyLabel="No matching type"
                  className="filter-select"
                  size="sm"
                  options={kindOptions}
                  value={selectedKinds}
                  onChange={setSelectedKinds}
                />
              )}

              {groupOptions.length > 1 && (
                <MultiFilter
                  label="Filter groups"
                  placeholder="All groups"
                  summaryLabel="Groups"
                  searchPlaceholder="Filter groups…"
                  emptyLabel="No matching groups"
                  className="filter-select"
                  size="sm"
                  options={groupOptions}
                  value={selectedGroups}
                  onChange={setSelectedGroups}
                />
              )}

              {showItemCountFilter && (
                <SetCountFilter
                  label="Filter by video count"
                  placeholder={preset === 'tv' ? 'All episodes' : 'All counts'}
                  className="filter-select"
                  size="sm"
                  value={itemCountRange}
                  onChange={setItemCountRange}
                />
              )}

              <Choice
                label="Filter subtitles"
                className="filter-select"
                size="sm"
                value={subtitlesFilter}
                change={setSubtitlesFilter}
                options={[
                  { value: 'all', label: 'All subtitles' },
                  { value: 'with', label: 'Has subtitles' },
                  { value: 'bilingual', label: 'Bilingual subs' },
                  { value: 'without', label: 'No subtitles' },
                ]}
              />

              <Choice
                label="Filter playback & HDR"
                className="filter-select"
                size="sm"
                value={specFilter}
                change={setSpecFilter}
                options={[
                  { value: 'all', label: 'All specs' },
                  { value: 'direct', label: 'Direct play (MP4)' },
                  { value: 'external', label: 'MKV / External' },
                  { value: 'hdr', label: 'HDR / DoVi' },
                  { value: 'dovi', label: 'Dolby Vision' },
                  { value: 'sdr', label: 'SDR only' },
                ]}
              />

              <Choice
                label="Filter curation"
                className="filter-select"
                size="sm"
                value={curationFilter}
                change={setCurationFilter}
                options={[
                  { value: 'all', label: 'All items' },
                  { value: 'liked', label: 'Liked only' },
                  { value: 'marked', label: 'Marked only' },
                ]}
              />

              <Choice
                label="Filter metadata status"
                className="filter-select"
                size="sm"
                value={matchStatusFilter}
                change={setMatchStatusFilter}
                options={matchStatusOptions}
              />

              <SortControl
                label="Sort titles"
                size="sm"
                value={sort}
                fields={sortFields}
                onChange={setSort}
              />
            </HorizontalScrollStrip>

            {hasChipFilters && (
              <HorizontalScrollStrip
                trackClassName="active-filter-chips"
                syncKey={
                  selectedResolutions.length +
                  selectedContainers.length +
                  selectedKinds.length +
                  selectedGroups.length +
                  (yearActive ? 1 : 0) +
                  (itemCountActive ? 1 : 0)
                }
              >
                {yearActive && (
                  <FilterChip
                    label="Year"
                    value={formatYearRangeLabel(yearRange)}
                    onRemove={() => setYearRange({})}
                  />
                )}
                {itemCountActive && (
                  <FilterChip
                    label={preset === 'tv' ? 'Episodes' : 'Videos'}
                    value={formatSetCountLabel(itemCountRange)}
                    onRemove={() => setItemCountRange({})}
                  />
                )}
                {selectedResolutions.map((r) => (
                  <FilterChip
                    key={`res:${r}`}
                    label="Res"
                    value={r === 'unknown' ? 'Unspecified' : r}
                    onRemove={() =>
                      setSelectedResolutions((prev) =>
                        prev.filter((item) => item !== r),
                      )
                    }
                  />
                ))}
                {selectedContainers.map((c) => (
                  <FilterChip
                    key={`fmt:${c}`}
                    label="Format"
                    value={c.toUpperCase()}
                    onRemove={() =>
                      setSelectedContainers((prev) =>
                        prev.filter((item) => item !== c),
                      )
                    }
                  />
                ))}
                {selectedKinds.map((k) => (
                  <FilterChip
                    key={`kind:${k}`}
                    label="Type"
                    value={formatTitleKindLabel(
                      k as 'movie' | 'collection' | 'show',
                    )}
                    onRemove={() =>
                      setSelectedKinds((prev) =>
                        prev.filter((item) => item !== k),
                      )
                    }
                  />
                ))}
                {selectedGroups.map((g) => (
                  <FilterChip
                    key={`grp:${g}`}
                    label="Group"
                    value={g}
                    onRemove={() =>
                      setSelectedGroups((prev) =>
                        prev.filter((item) => item !== g),
                      )
                    }
                  />
                ))}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearAll}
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
          title={
            indexing || loading
              ? active?.name || 'Titles'
              : plural(result.total, preset === 'tv' ? 'show' : 'title')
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

        {indexing || (loading && !result.items.length) ? (
          <Loading
            variant="cinema"
            columns={grid.columns}
            gridStyle={grid.gridStyle}
          />
        ) : result.items.length ? (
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
        ) : (
          <Empty
            className="empty"
            icon={<Film size={32} strokeWidth={1.5} aria-hidden="true" />}
            title={filtering ? 'No matching titles' : 'Library is empty'}
            action={
              filtering ? (
                <Button variant="outline" size="sm" onClick={clearAll}>
                  Clear filters
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={onScan}>
                  Scan library
                </Button>
              )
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
