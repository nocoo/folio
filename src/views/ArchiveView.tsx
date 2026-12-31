import { Button, Input, Skeleton, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import { Image as ImageIcon, Search, X } from '@nocoo/basalt/icons';
import type { Index, Model } from '../api/types';
import {
  archiveState,
  issueRange,
  letters,
  paginationKey,
  plural,
  seriesGroups,
  usePagination,
} from '../viewmodels';
import {
  Choice,
  GalleryCard,
  Loading,
  PageBar,
  format,
} from '../components/ui';

export function ArchiveView({
  data,
  series,
  search,
  setSearch,
  dimension,
  setDimension,
  letter,
  setLetter,
  sort,
  setSort,
  open,
  scan,
}: {
  data: Index;
  series: string;
  search: string;
  setSearch: (v: string) => void;
  dimension: string;
  setDimension: (v: string) => void;
  letter: string;
  setLetter: (v: string) => void;
  sort: string;
  setSort: (v: string) => void;
  open: (v: Model) => void;
  scan: () => void;
}) {
  const { active, filtered } = archiveState(
    data,
    series,
    search,
    dimension,
    letter,
    sort,
  );
  const groups = seriesGroups(active);
  const pagination = usePagination(
    filtered,
    paginationKey(series, 'all', search, dimension, letter, sort),
  );
  const indexing =
    (data.scanning && !data.ready) || !Object.keys(data.series).length;
  const filtering = !!search || dimension !== 'all' || !!letter;
  const clear = () => {
    setSearch('');
    setDimension('all');
    setLetter('');
  };

  const summary = indexing ? (
    <Skeleton height={14} width={240} />
  ) : (
    <span className="stats-strip">
      {[
        plural(active?.models || 0, 'subject'),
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
                  aria-label="Search subjects or issue"
                  placeholder="Search"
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
                label="Filter category"
                value={dimension}
                change={setDimension}
                options={[
                  { value: 'all', label: 'All categories' },
                  { value: 'photo', label: 'Photo sets' },
                  { value: 'video', label: 'Films' },
                  ...groups.map((g) => ({
                    value: g,
                    label: `${g} · ${format(active?.groups[g] || 0)}`,
                  })),
                ]}
              />
              <Choice
                label="Sort"
                value={sort}
                change={setSort}
                options={[
                  { value: 'albums', label: 'Most sets' },
                  { value: 'latest', label: 'Latest issue' },
                  { value: 'name', label: 'Name A–Z' },
                  { value: 'images', label: 'Most frames' },
                ]}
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
          title={indexing ? 'Subjects' : plural(filtered.length, 'subject')}
          actions={
            data.scanning && data.ready ? (
              <span className="scan-status" role="status">
                <Spinner size="sm" /> Updating
              </span>
            ) : null
          }
        />

        {indexing ? (
          <Loading />
        ) : filtered.length ? (
          <div className="model-grid">
            {pagination.items.map((m, idx) => (
              <GalleryCard
                key={m.id}
                id={m.id}
                kind="model"
                title={m.name}
                album={m.cover}
                index={m.coverIndex || 0}
                eager={idx < 10}
                badge={issueRange(m.first, m.latest)}
                chips={[
                  plural(m.albums.length, 'set'),
                  ...(m.videos.length ? [plural(m.videos.length, 'film')] : []),
                  plural(m.images, 'frame'),
                ]}
                open={() => open(m)}
              />
            ))}
          </div>
        ) : (
          <Empty
            className="empty"
            icon={<ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />}
            title={filtering ? 'No matches' : 'Archive is empty'}
            action={
              filtering ? (
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : data.scannedAt ? null : (
                <Button variant="outline" size="sm" onClick={scan}>
                  Scan library
                </Button>
              )
            }
          />
        )}
      </section>

      <PageBar value={pagination} change={pagination.change} />
    </div>
  );
}
