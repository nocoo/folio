import { Button, Input, Skeleton, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@nocoo/basalt/components/select';
import { Image as ImageIcon, RefreshCw, Search } from '@nocoo/basalt/icons';
import type { Index, Model } from '../api/types';
import {
  archiveState,
  letters,
  paginationKey,
  seriesGroups,
  usePagination,
} from '../viewmodels';
import { GalleryCard, Loading, PageBar, format, issue } from '../components/ui';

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
  favoritesOnly = false,
  favoriteIds,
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
  favoritesOnly?: boolean;
  favoriteIds?: readonly string[];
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
    favoritesOnly ? favoriteIds : undefined,
  );
  const groups = seriesGroups(active);
  const pagination = usePagination(
    filtered,
    paginationKey(
      series,
      favoritesOnly ? 'fav' : 'all',
      search,
      dimension,
      letter,
      sort,
    ),
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={favoritesOnly ? 'Favorites' : active?.name || 'Studio Archive'}
        description={
          data.scannedAt
            ? `Personal photography studio archive · Indexed ${new Date(data.scannedAt).toLocaleString()}`
            : 'Personal photography studio archive · Ready to scan'
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="nowrap-btn desktop-only-action"
            loading={data.scanning}
            icon={<RefreshCw size={15} strokeWidth={1.5} aria-hidden="true" />}
            onClick={scan}
          >
            {data.scanning ? 'Scanning…' : 'Refresh index'}
          </Button>
        }
        filters={
          <div className="filters-row">
            <div className="search-field">
              <Search
                size={15}
                strokeWidth={1.5}
                className="search-icon"
                aria-hidden="true"
              />
              <Input
                aria-label="Search subjects or issue"
                placeholder="Search subjects or issue…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={dimension} onValueChange={setDimension}>
              <SelectTrigger aria-label="Filter category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                <SelectItem value="photo">Photo sets</SelectItem>
                <SelectItem value="video">Films</SelectItem>
                {groups.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g} ({format(active?.groups[g] || 0)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger aria-label="Sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="albums">Most photo sets</SelectItem>
                <SelectItem value="latest">Latest issue</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="images">Most frames</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      <div className="archive-controls">
        {!favoritesOnly && (
          <div className="stats-strip" aria-label="Archive summary">
            {data.scanning && !data.ready ? (
              <Skeleton height={16} width={280} />
            ) : (
              <>
                <span>
                  <strong>{format(active?.models || 0)}</strong> subjects
                </span>
                <i aria-hidden="true">·</i>
                <span>
                  <strong>{format(active?.albums || 0)}</strong> sets
                </span>
                <i aria-hidden="true">·</i>
                <span>
                  <strong>{format(active?.images || 0)}</strong> frames
                </span>
                <i aria-hidden="true">·</i>
                <span>
                  <strong>{format(active?.videos || 0)}</strong> films
                </span>
              </>
            )}
          </div>
        )}

        <div className="alphabet" role="group" aria-label="Filter by letter">
          <Button
            variant={!letter ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setLetter('')}
          >
            ALL
          </Button>
          {letters.map((l) => (
            <Button
              key={l}
              size="sm"
              variant={letter === l ? 'secondary' : 'ghost'}
              onClick={() => setLetter(letter === l ? '' : l)}
            >
              {l}
            </Button>
          ))}
        </div>
      </div>

      <section className="gallery-section">
        <SectionRule
          title={`${filtered.length} ${filtered.length === 1 ? 'Subject' : 'Subjects'}`}
          actions={
            data.scanning && data.ready ? (
              <span className="scan-status" role="status">
                <Spinner size="sm" /> Updating archive…
              </span>
            ) : null
          }
        />

        {(data.scanning && !data.ready) || !Object.keys(data.series).length ? (
          <>
            <p role="status" className="muted-caption">
              Indexing your studio archive…
            </p>
            <Loading />
          </>
        ) : (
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
                badge={
                  m.first !== null && m.latest !== null && m.first !== m.latest
                    ? `${issue(m.first)} – ${issue(m.latest)}`
                    : m.latest !== null
                      ? issue(m.latest)
                      : 'STUDIO'
                }
                chips={[
                  `${m.albums.length} sets`,
                  ...(m.videos.length ? [`${m.videos.length} films`] : []),
                  `${format(m.images)} frames`,
                ]}
                open={() => open(m)}
              />
            ))}
          </div>
        )}
      </section>

      {!filtered.length &&
        !data.scanning &&
        !!Object.keys(data.series).length && (
          <Empty
            className="empty"
            icon={<ImageIcon size={36} strokeWidth={1.5} aria-hidden="true" />}
            title={
              favoritesOnly ? 'No favorites yet.' : 'No matching subjects.'
            }
            description={
              favoritesOnly
                ? 'Mark subjects with the heart icon to collect them here.'
                : data.scannedAt
                  ? 'Try another filter or search query.'
                  : 'Refresh the index to discover your studio collection.'
            }
          />
        )}

      {filtered.length > 0 && (
        <PageBar value={pagination} change={pagination.change} />
      )}
    </div>
  );
}
