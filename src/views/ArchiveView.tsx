import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Input,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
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
import type {
  AlbumSummary,
  Model,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import {
  ALBUM_SORT_FIELDS,
  type PageStateCache,
  SERIES_MODEL_SORT_FIELDS,
  type SeriesViewMode,
  type SetCountRange,
  albumCaption,
  emptyPage,
  formatBytes,
  formatSetCountLabel,
  hasSetCountFilter,
  issueRange,
  parseSortValue,
  plural,
  remapPageForSize,
  seriesGroups,
} from '../viewmodels';
import { useGridPagination } from '../components/use-grid-pagination';
import {
  AlphabetBar,
  Choice,
  CurationActions,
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
  issue,
} from '../components/ui';
import { useCurationController } from '../components/curation-context';

type ArchiveSnapshot = {
  search: string;
  selectedGroups: string[];
  setCountRange: SetCountRange;
  kindFilter: string;
  curationFilter: string;
  letter: string;
  modelSort: string;
  albumSort: string;
  page: number;
  pageSize: number;
  seriesDetail: Series | null;
  modelsPage: PageResult<Model>;
  albumsPage: PageResult<AlbumSummary>;
  modelsQuerySig: string;
  albumsQuerySig: string;
  scanRevision: number;
};

export function ArchiveView({
  client,
  archive,
  seriesId,
  viewMode,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
  onChangeViewMode,
  onOpenModel,
  onOpenAlbum,
  onScan,
  onError,
  onScrollTop,
}: {
  client: Client;
  archive: SeriesPayload;
  seriesId: string;
  viewMode: SeriesViewMode;
  scanRevision: number;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  onChangeViewMode: (mode: SeriesViewMode) => void;
  onOpenModel: (m: Model, seriesScope?: string) => void;
  onOpenAlbum: (a: AlbumSummary) => void;
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const resolvedSeriesId =
    archive.series.find((s) => s.id === seriesId)?.id ||
    archive.series[0]?.id ||
    seriesId;
  const cacheKey = `series:${resolvedSeriesId}`;
  const initialRef = useRef<ArchiveSnapshot | undefined>(
    pageCache?.get<ArchiveSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [search, setSearch] = useState(() => initial?.search ?? '');
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    () => initial?.selectedGroups ?? [],
  );
  const [setCountRange, setSetCountRange] = useState<SetCountRange>(
    () => initial?.setCountRange ?? {},
  );
  const [kindFilter, setKindFilter] = useState(
    () => initial?.kindFilter ?? 'all',
  );
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [modelSort, setModelSort] = useState(
    () => initial?.modelSort ?? 'albums:desc',
  );
  const [albumSort, setAlbumSort] = useState(
    () => initial?.albumSort ?? 'latest:desc',
  );
  const [page, setPage] = useState(() => initial?.page ?? 1);
  const grid = useGridPagination('gallery', {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) =>
      setPage((p) => remapPageForSize(p, prev, next)),
  });

  const [seriesDetail, setSeriesDetail] = useState<Series | null>(
    () => initial?.seriesDetail ?? null,
  );
  const [modelsPage, setModelsPage] = useState<PageResult<Model>>(
    () => initial?.modelsPage ?? emptyPage<Model>(grid.pageSize),
  );
  const [albumsPage, setAlbumsPage] = useState<PageResult<AlbumSummary>>(
    () => initial?.albumsPage ?? emptyPage<AlbumSummary>(grid.pageSize),
  );

  const active =
    seriesDetail?.id === resolvedSeriesId
      ? seriesDetail
      : archive.series.find((s) => s.id === resolvedSeriesId) ||
        archive.series[0];

  const effectiveKind =
    viewMode === 'albums' && kindFilter === 'video' ? 'all' : kindFilter;

  const querySig = JSON.stringify([
    resolvedSeriesId,
    viewMode,
    search.trim(),
    selectedGroups,
    viewMode === 'models' ? (setCountRange.min ?? null) : null,
    viewMode === 'models' ? (setCountRange.max ?? null) : null,
    effectiveKind,
    curationFilter,
    letter,
    viewMode === 'albums' ? albumSort : modelSort,
    page,
    grid.pageSize,
    scanRevision,
  ]);
  const [loading, setLoading] = useState(() => {
    if (!initial) return true;
    const matchedSig =
      viewMode === 'albums' ? initial.albumsQuerySig : initial.modelsQuerySig;
    return matchedSig !== querySig;
  });

  useEffect(() => {
    if (viewMode === 'albums' && kindFilter === 'video') {
      setKindFilter('all');
    }
  }, [viewMode, kindFilter]);

  const filterKey = JSON.stringify([
    viewMode,
    search,
    selectedGroups,
    viewMode === 'models' ? (setCountRange.min ?? null) : null,
    viewMode === 'models' ? (setCountRange.max ?? null) : null,
    effectiveKind,
    curationFilter,
    letter,
    modelSort,
    albumSort,
  ]);
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  useEffect(() => {
    if (!resolvedSeriesId || !grid.ready) return;
    const cached = pageCache?.get<ArchiveSnapshot>(cacheKey);
    const cachedSig =
      viewMode === 'albums' ? cached?.albumsQuerySig : cached?.modelsQuerySig;
    if (cached && cachedSig === querySig) {
      if (cached.seriesDetail) setSeriesDetail(cached.seriesDetail);
      if (viewMode === 'albums') setAlbumsPage(cached.albumsPage);
      else setModelsPage(cached.modelsPage);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const activeSort = parseSortValue(
      viewMode === 'albums' ? albumSort : modelSort,
      viewMode === 'albums'
        ? { sort: 'latest', order: 'desc' }
        : { sort: 'albums', order: 'desc' },
    );
    const params = {
      q: search.trim() || undefined,
      kind: effectiveKind !== 'all' ? effectiveKind : undefined,
      group: selectedGroups.length ? selectedGroups : undefined,
      ...(viewMode === 'models'
        ? { minAlbums: setCountRange.min, maxAlbums: setCountRange.max }
        : {}),
      letter: letter || undefined,
      liked: curationFilter === 'liked' ? true : undefined,
      marked: curationFilter === 'marked' ? true : undefined,
      sort: activeSort.sort,
      order: activeSort.order,
      page,
      pageSize: grid.pageSize,
    };

    const readGen = curationController?.beginRead() ?? 0;
    const req =
      viewMode === 'albums'
        ? client.seriesAlbums(resolvedSeriesId, params).then((res) => {
            if (cancelled) return;
            curationController?.syncFromRead(readGen, [
              {
                type: 'series',
                id: res.series.id,
                liked: res.series.liked,
                marked: res.series.marked,
              },
              ...res.items.map((a) => ({
                type: 'album' as const,
                id: a.id,
                liked: a.liked,
                marked: a.marked,
              })),
            ]);
            setSeriesDetail(res.series);
            setAlbumsPage(res);
            const prev = pageCache?.get<ArchiveSnapshot>(cacheKey);
            pageCache?.set<ArchiveSnapshot>(cacheKey, {
              search,
              selectedGroups,
              setCountRange,
              kindFilter,
              curationFilter,
              letter,
              modelSort,
              albumSort,
              page,
              pageSize: grid.pageSize,
              seriesDetail: res.series,
              modelsPage: prev?.modelsPage ?? emptyPage<Model>(grid.pageSize),
              albumsPage: res,
              modelsQuerySig: prev?.modelsQuerySig ?? '',
              albumsQuerySig: querySig,
              scanRevision,
            });
          })
        : client.seriesModels(resolvedSeriesId, params).then((res) => {
            if (cancelled) return;
            curationController?.syncFromRead(readGen, [
              {
                type: 'series',
                id: res.series.id,
                liked: res.series.liked,
                marked: res.series.marked,
              },
              ...res.items.map((m) => ({
                type: 'model' as const,
                id: m.id,
                liked: m.liked,
                marked: m.marked,
              })),
            ]);
            setSeriesDetail(res.series);
            setModelsPage(res);
            const prev = pageCache?.get<ArchiveSnapshot>(cacheKey);
            pageCache?.set<ArchiveSnapshot>(cacheKey, {
              search,
              selectedGroups,
              setCountRange,
              kindFilter,
              curationFilter,
              letter,
              modelSort,
              albumSort,
              page,
              pageSize: grid.pageSize,
              seriesDetail: res.series,
              modelsPage: res,
              albumsPage:
                prev?.albumsPage ?? emptyPage<AlbumSummary>(grid.pageSize),
              modelsQuerySig: querySig,
              albumsQuerySig: prev?.albumsQuerySig ?? '',
              scanRevision,
            });
          });

    void req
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
    resolvedSeriesId,
    viewMode,
    search,
    selectedGroups,
    setCountRange,
    kindFilter,
    effectiveKind,
    curationFilter,
    letter,
    modelSort,
    albumSort,
    page,
    grid.ready,
    grid.pageSize,
    querySig,
    scanRevision,
    pageCache,
    curationController,
    onError,
  ]);

  const groups = useMemo(() => seriesGroups(active), [active]);
  const groupOptions = useMemo(
    () =>
      groups.map((g) => ({
        value: g,
        label: g,
        meta: format(active?.groups[g] || 0),
      })),
    [groups, active],
  );
  const indexing =
    (archive.scanning && !archive.ready) || !archive.series.length;
  const setCountActive =
    viewMode === 'models' && hasSetCountFilter(setCountRange);
  const filtering =
    !!search ||
    selectedGroups.length > 0 ||
    setCountActive ||
    effectiveKind !== 'all' ||
    curationFilter !== 'all' ||
    !!letter;
  const clear = () => {
    setSearch('');
    setSelectedGroups([]);
    setSetCountRange({});
    setKindFilter('all');
    setCurationFilter('all');
    setLetter('');
  };

  const currentPage = viewMode === 'albums' ? albumsPage : modelsPage;
  const changePage = (next: number) => {
    setPage(next);
    onScrollTop();
  };

  const headerStats: StatStripItem[] = [
    {
      key: 'models',
      core: true,
      icon: <Users size={12} strokeWidth={1.6} />,
      label: plural(active?.models || 0, 'model'),
      title: 'Models',
      value: format(active?.models || 0),
    },
    {
      key: 'albums',
      core: true,
      icon: <FolderOpen size={12} strokeWidth={1.6} />,
      label: plural(active?.albums || 0, 'set'),
      title: 'Photo sets',
      value: format(active?.albums || 0),
    },
    {
      key: 'size',
      core: true,
      icon: <HardDrive size={12} strokeWidth={1.6} />,
      label: formatBytes(active?.sizeBytes),
      title: 'Storage',
      value: formatBytes(active?.sizeBytes),
    },
    {
      key: 'images',
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(active?.images || 0, 'frame'),
      title: 'Frames',
      value: format(active?.images || 0),
    },
    ...(active?.videos
      ? [
          {
            key: 'videos',
            icon: <Film size={12} strokeWidth={1.6} />,
            label: plural(active.videos, 'film'),
            title: 'Films',
            value: format(active.videos),
          },
        ]
      : []),
    ...(groups.length > 1
      ? [
          {
            key: 'groups',
            icon: <Layers size={12} strokeWidth={1.6} />,
            label: plural(groups.length, 'group'),
            title: 'Groups',
            value: format(groups.length),
          },
        ]
      : []),
  ];

  return (
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Archive'}
        stats={headerStats}
        statsLoading={indexing}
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
              syncKey={`${viewMode}:${groupOptions.length}:${active?.videos || 0}`}
            >
              <Tabs
                value={viewMode}
                onValueChange={(v) => onChangeViewMode(v as SeriesViewMode)}
                className="mode-switch"
              >
                <TabsList showIndicator={false}>
                  <TabsTrigger value="models">
                    <Users size={13} strokeWidth={1.6} aria-hidden="true" />
                    By Model
                  </TabsTrigger>
                  <TabsTrigger value="albums">
                    <FolderOpen
                      size={13}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    By Album
                  </TabsTrigger>
                </TabsList>
              </Tabs>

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
                  aria-label="Filter in series"
                  placeholder={
                    viewMode === 'albums'
                      ? 'Filter albums or issue'
                      : 'Filter models or issue'
                  }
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

              {groupOptions.length > 0 && (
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

              {viewMode === 'models' && (
                <SetCountFilter
                  label="Filter by set count"
                  placeholder="All sets"
                  className="filter-select"
                  size="sm"
                  value={setCountRange}
                  onChange={setSetCountRange}
                />
              )}

              {viewMode === 'models' && (active?.videos || 0) > 0 && (
                <Choice
                  label="Filter type"
                  className="filter-select"
                  size="sm"
                  value={effectiveKind}
                  change={setKindFilter}
                  options={[
                    { value: 'all', label: 'All types' },
                    { value: 'photo', label: 'Photo sets' },
                    { value: 'video', label: 'Films' },
                  ]}
                />
              )}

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

              <SortControl
                label="Sort"
                size="sm"
                value={viewMode === 'albums' ? albumSort : modelSort}
                fields={
                  viewMode === 'albums'
                    ? ALBUM_SORT_FIELDS
                    : SERIES_MODEL_SORT_FIELDS
                }
                onChange={viewMode === 'albums' ? setAlbumSort : setModelSort}
              />
            </HorizontalScrollStrip>

            {(selectedGroups.length > 0 || setCountActive) && (
              <HorizontalScrollStrip
                trackClassName="active-filter-chips"
                syncKey={selectedGroups.length + (setCountActive ? 1 : 0)}
              >
                {setCountActive && (
                  <FilterChip
                    label="Sets"
                    value={formatSetCountLabel(setCountRange)}
                    onRemove={() => setSetCountRange({})}
                  />
                )}
                {selectedGroups.map((g) => (
                  <FilterChip
                    key={g}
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
                  onClick={() => {
                    setSelectedGroups([]);
                    setSetCountRange({});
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
          title={
            indexing || loading
              ? viewMode === 'albums'
                ? 'Photo sets'
                : 'Models'
              : viewMode === 'albums'
                ? plural(albumsPage.total, 'set')
                : plural(modelsPage.total, 'model')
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
                  value={currentPage}
                  change={setPage}
                />
              </div>
            ) : (
              <PageBar
                placement="top"
                compact
                value={currentPage}
                change={setPage}
              />
            )
          }
        />

        {indexing || (loading && !currentPage.items.length) ? (
          <Loading columns={grid.columns} gridStyle={grid.gridStyle} />
        ) : viewMode === 'albums' ? (
          albumsPage.items.length ? (
            <div
              className="album-grid"
              style={grid.gridStyle}
              data-refreshing={loading ? 'true' : undefined}
            >
              {albumsPage.items.map((a, idx) => {
                const caption = albumCaption(a.title, a.modelName);
                return (
                  <GalleryCard
                    key={a.id}
                    id={a.id}
                    kind="album"
                    title={a.number === null ? a.title : issue(a.number)}
                    subtitle={
                      caption ? `${a.modelName} · ${caption}` : a.modelName
                    }
                    onSubtitleClick={() =>
                      onOpenModel(
                        {
                          id: a.model,
                          key: a.modelKey,
                          name: a.modelName,
                          albumCount: 0,
                          videoCount: 0,
                          imageCount: 0,
                          seriesCount: 1,
                          seriesList: [],
                          first: null,
                          latest: null,
                          cover: a.id,
                          coverIndex: a.coverIndex,
                          groups: [a.group],
                          liked: false,
                          marked: false,
                        },
                        resolvedSeriesId,
                      )
                    }
                    date={a.date}
                    badge={a.group}
                    album={a.id}
                    index={a.coverIndex || 0}
                    eager={idx < grid.columns * 2}
                    liked={a.liked}
                    marked={a.marked}
                    chips={[plural(a.count, 'frame')]}
                    open={() => onOpenAlbum(a)}
                  />
                );
              })}
            </div>
          ) : (
            <Empty
              className="empty"
              icon={
                <ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />
              }
              title={filtering ? 'No matching sets' : 'Series is empty'}
              action={
                filtering ? (
                  <Button variant="outline" size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                ) : archive.ready ? null : (
                  <Button variant="outline" size="sm" onClick={onScan}>
                    Scan library
                  </Button>
                )
              }
            />
          )
        ) : modelsPage.items.length ? (
          <div
            className="model-grid"
            style={grid.gridStyle}
            data-refreshing={loading ? 'true' : undefined}
          >
            {modelsPage.items.map((m, idx) => (
              <GalleryCard
                key={m.id}
                id={m.id}
                kind="model"
                title={m.name}
                subtitle={
                  m.seriesCount > 1 ? `${m.seriesCount} series` : undefined
                }
                album={m.cover}
                index={m.coverIndex || 0}
                eager={idx < grid.columns * 2}
                liked={m.liked}
                marked={m.marked}
                badge={issueRange(m.first, m.latest)}
                chips={[
                  plural(m.albumCount, 'set'),
                  ...(m.videoCount ? [plural(m.videoCount, 'film')] : []),
                  plural(m.imageCount, 'frame'),
                ]}
                open={() => onOpenModel(m, resolvedSeriesId)}
              />
            ))}
          </div>
        ) : (
          <Empty
            className="empty"
            icon={<ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />}
            title={filtering ? 'No matching models' : 'Series is empty'}
            action={
              filtering ? (
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : archive.ready ? null : (
                <Button variant="outline" size="sm" onClick={onScan}>
                  Scan library
                </Button>
              )
            }
          />
        )}
      </section>

      <PageBar placement="bottom" value={currentPage} change={changePage} />
    </div>
  );
}
