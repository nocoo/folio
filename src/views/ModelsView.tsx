import { useEffect, useState } from 'react';
import { Button, Input, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import { Search, Users, X } from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type { Model, PageResult, SeriesPayload } from '../api/types';
import {
  GLOBAL_MODEL_SORTS,
  PAGE_SIZE,
  emptyPage,
  issueRange,
  letters,
  parseSortValue,
  plural,
} from '../viewmodels';
import { Choice, GalleryCard, Loading, PageBar } from '../components/ui';
import { useCurationController } from '../components/curation-context';

export function ModelsView({
  client,
  archive,
  scanRevision,
  onOpenModel,
  onError,
  onScrollTop,
}: {
  client: Client;
  archive: SeriesPayload;
  scanRevision: number;
  onOpenModel: (m: Model) => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const [search, setSearch] = useState('');
  const [seriesFilter, setSeriesFilter] = useState('all');
  const [curationFilter, setCurationFilter] = useState('all');
  const [letter, setLetter] = useState('');
  const [sort, setSort] = useState('albums:desc');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PageResult<Model>>(() =>
    emptyPage<Model>(PAGE_SIZE),
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setPage(1);
  }, [search, seriesFilter, curationFilter, letter, sort]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const parsedSort = parseSortValue(sort, { sort: 'albums', order: 'desc' });
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .models({
        q: search.trim() || undefined,
        series:
          seriesFilter !== 'all' && seriesFilter !== 'cross'
            ? seriesFilter
            : undefined,
        crossSeries: seriesFilter === 'cross' ? true : undefined,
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
    seriesFilter,
    curationFilter,
    letter,
    sort,
    page,
    scanRevision,
    curationController,
    onError,
  ]);

  const filtering =
    !!search || seriesFilter !== 'all' || curationFilter !== 'all' || !!letter;
  const clear = () => {
    setSearch('');
    setSeriesFilter('all');
    setCurationFilter('all');
    setLetter('');
  };

  const summary = (
    <span className="stats-strip">
      {[
        plural(archive.stats.models, 'model'),
        plural(archive.stats.series, 'series'),
        plural(archive.stats.albums, 'set'),
        plural(archive.stats.images, 'frame'),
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
        title="Models"
        description={summary}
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

              <Choice
                label="Filter series"
                className="filter-select"
                value={seriesFilter}
                change={setSeriesFilter}
                options={[
                  { value: 'all', label: 'All series' },
                  { value: 'cross', label: 'Cross-series (2+)' },
                  ...archive.series.map((s) => ({
                    value: s.id,
                    label: s.name,
                  })),
                ]}
              />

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
