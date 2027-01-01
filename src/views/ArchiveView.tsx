import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Input,
  Skeleton,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { FilterChip } from '@nocoo/basalt/components/filter-bar';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  FolderOpen,
  Image as ImageIcon,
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
  ALBUM_SORTS,
  PAGE_SIZE,
  SERIES_MODEL_SORTS,
  type SeriesViewMode,
  albumCaption,
  emptyPage,
  issueRange,
  letters,
  parseSortValue,
  plural,
  seriesGroups,
} from '../viewmodels';
import {
  Choice,
  CurationActions,
  GalleryCard,
  Loading,
  MultiFilter,
  PageBar,
  format,
  issue,
} from '../components/ui';
import { useCurationController } from '../components/curation-context';

export function ArchiveView({
  client,
  archive,
  seriesId,
  viewMode,
  scanRevision,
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
  onChangeViewMode: (mode: SeriesViewMode) => void;
  onOpenModel: (m: Model, seriesScope?: string) => void;
  onOpenAlbum: (a: AlbumSummary) => void;
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const [search, setSearch] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [kindFilter, setKindFilter] = useState('all');
  const [curationFilter, setCurationFilter] = useState('all');
  const [letter, setLetter] = useState('');
  const [modelSort, setModelSort] = useState('albums:desc');
  const [albumSort, setAlbumSort] = useState('latest:desc');
  const [page, setPage] = useState(1);

  const [seriesDetail, setSeriesDetail] = useState<Series | null>(null);
  const [modelsPage, setModelsPage] = useState<PageResult<Model>>(() =>
    emptyPage<Model>(PAGE_SIZE),
  );
  const [albumsPage, setAlbumsPage] = useState<PageResult<AlbumSummary>>(() =>
    emptyPage<AlbumSummary>(PAGE_SIZE),
  );
  const [loading, setLoading] = useState(true);

  const active =
    seriesDetail?.id === seriesId
      ? seriesDetail
      : archive.series.find((s) => s.id === seriesId) || archive.series[0];
  const resolvedSeriesId = active?.id || seriesId;

  useEffect(() => {
    setSelectedGroups([]);
    setKindFilter('all');
    setLetter('');
    setPage(1);
  }, [resolvedSeriesId]);

  const effectiveKind =
    viewMode === 'albums' && kindFilter === 'video' ? 'all' : kindFilter;

  useEffect(() => {
    if (viewMode === 'albums' && kindFilter === 'video') {
      setKindFilter('all');
    }
  }, [viewMode, kindFilter]);

  useEffect(() => {
    setPage(1);
  }, [
    viewMode,
    search,
    selectedGroups,
    effectiveKind,
    curationFilter,
    letter,
    modelSort,
    albumSort,
  ]);

  useEffect(() => {
    if (!resolvedSeriesId) return;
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
      letter: letter || undefined,
      liked: curationFilter === 'liked' ? true : undefined,
      marked: curationFilter === 'marked' ? true : undefined,
      sort: activeSort.sort,
      order: activeSort.order,
      page,
      pageSize: PAGE_SIZE,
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
    resolvedSeriesId,
    viewMode,
    search,
    selectedGroups,
    effectiveKind,
    curationFilter,
    letter,
    modelSort,
    albumSort,
    page,
    scanRevision,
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
  const filtering =
    !!search ||
    selectedGroups.length > 0 ||
    effectiveKind !== 'all' ||
    curationFilter !== 'all' ||
    !!letter;
  const clear = () => {
    setSearch('');
    setSelectedGroups([]);
    setKindFilter('all');
    setCurationFilter('all');
    setLetter('');
  };

  const currentPage = viewMode === 'albums' ? albumsPage : modelsPage;
  const changePage = (next: number) => {
    setPage(next);
    onScrollTop();
  };

  const summary = indexing ? (
    <Skeleton height={14} width={240} />
  ) : (
    <span className="stats-strip">
      {[
        plural(active?.models || 0, 'model'),
        plural(active?.albums || 0, 'set'),
        plural(active?.images || 0, 'frame'),
        ...(active?.videos ? [plural(active.videos, 'film')] : []),
      ].map((item, i) => (
        <span key={item}>
          {i > 0 && <i aria-hidden="true">·</i>}
          {item}
        </span>
      ))}
    </span>
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={active?.name || 'Archive'}
        description={summary}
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
            <div className="filters-row">
              <Tabs
                value={viewMode}
                onValueChange={(v) => onChangeViewMode(v as SeriesViewMode)}
                className="mode-switch"
              >
                <TabsList>
                  <TabsTrigger value="models">
                    <Users size={14} strokeWidth={1.5} aria-hidden="true" />
                    By Model
                  </TabsTrigger>
                  <TabsTrigger value="albums">
                    <FolderOpen
                      size={14}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    By Album
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="search-field">
                <Search
                  size={15}
                  strokeWidth={1.5}
                  className="search-icon"
                  aria-hidden="true"
                />
                <Input
                  type="search"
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
                    <X size={14} strokeWidth={1.5} aria-hidden="true" />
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
                  options={groupOptions}
                  value={selectedGroups}
                  onChange={setSelectedGroups}
                />
              )}

              {viewMode === 'models' && (active?.videos || 0) > 0 && (
                <Choice
                  label="Filter type"
                  className="filter-select"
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
                value={curationFilter}
                change={setCurationFilter}
                options={[
                  { value: 'all', label: 'All items' },
                  { value: 'liked', label: 'Liked only' },
                  { value: 'marked', label: 'Marked only' },
                ]}
              />

              <Choice
                label="Sort"
                className="filter-select"
                value={viewMode === 'albums' ? albumSort : modelSort}
                change={viewMode === 'albums' ? setAlbumSort : setModelSort}
                options={(viewMode === 'albums'
                  ? ALBUM_SORTS
                  : SERIES_MODEL_SORTS
                ).map((o) => ({ value: o.value, label: o.label }))}
              />
            </div>

            {selectedGroups.length > 0 && (
              <div className="active-filter-chips">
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
                  onClick={() => setSelectedGroups([])}
                >
                  Clear groups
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
              <span className="scan-status" role="status">
                <Spinner size="sm" /> Updating
              </span>
            ) : null
          }
        />

        {indexing || (loading && !currentPage.items.length) ? (
          <Loading />
        ) : viewMode === 'albums' ? (
          albumsPage.items.length ? (
            <div className="album-grid">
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
                    eager={idx < 10}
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
          <div className="model-grid">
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
                eager={idx < 10}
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

      <PageBar value={currentPage} change={changePage} />
    </div>
  );
}
