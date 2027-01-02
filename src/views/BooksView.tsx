import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  BookOpen,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Search,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  Book,
  BookDetailResponse,
  BooksStatsResponse,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import {
  BOOK_SORT_FIELDS,
  type PageStateCache,
  emptyBooksStats,
  emptyPage,
  formatBytes,
  parseSortValue,
  plural,
  remapPageForSize,
} from '../viewmodels';
import { BookCard, BookDetailModal } from '../components/books-ui';
import { useCurationController } from '../components/curation-context';
import { useGridPagination } from '../components/use-grid-pagination';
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

type BooksSnapshot = {
  search: string;
  category: string;
  formatFilter: string;
  volumeFilter: string;
  authorFilter: string;
  curationFilter: string;
  letter: string;
  sort: string;
  page: number;
  pageSize: number;
  seriesDetail: Series | null;
  stats: BooksStatsResponse;
  result: PageResult<Book>;
  querySig: string;
};

export function BooksView({
  client,
  archive,
  seriesId,
  scanRevision,
  pageCache,
  onBack,
  backLabel,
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
  onScan: () => void;
  onError: (e: unknown) => void;
  onScrollTop: () => void;
}) {
  const curationController = useCurationController();
  const cacheKey = `books:${seriesId}`;
  const initialRef = useRef<BooksSnapshot | undefined>(
    pageCache?.get<BooksSnapshot>(cacheKey),
  );
  const initial = initialRef.current;

  const [search, setSearch] = useState(() => initial?.search ?? '');
  const [category, setCategory] = useState(() => initial?.category ?? 'all');
  const [formatFilter, setFormatFilter] = useState(
    () => initial?.formatFilter ?? 'all',
  );
  const [volumeFilter, setVolumeFilter] = useState(
    () => initial?.volumeFilter ?? 'all',
  );
  const [authorFilter, setAuthorFilter] = useState(
    () => initial?.authorFilter ?? 'all',
  );
  const [curationFilter, setCurationFilter] = useState(
    () => initial?.curationFilter ?? 'all',
  );
  const [letter, setLetter] = useState(() => initial?.letter ?? '');
  const [sort, setSort] = useState(() => initial?.sort ?? 'name:asc');
  const [page, setPage] = useState(() => initial?.page ?? 1);

  const grid = useGridPagination('cinema', {
    initialPageSize: initial?.pageSize,
    onPageSizeChange: (prev, next) =>
      setPage((p) => remapPageForSize(p, prev, next)),
  });

  const [seriesDetail, setSeriesDetail] = useState<Series | null>(
    () => initial?.seriesDetail ?? null,
  );
  const [stats, setStats] = useState<BooksStatsResponse>(
    () => initial?.stats ?? emptyBooksStats(),
  );
  const [result, setResult] = useState<PageResult<Book>>(
    () => initial?.result ?? emptyPage<Book>(grid.pageSize),
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDetail, setModalDetail] = useState<BookDetailResponse | null>(
    null,
  );
  const [modalLoading, setModalLoading] = useState(false);

  const active =
    seriesDetail?.id === seriesId
      ? seriesDetail
      : archive.series.find((s) => s.id === seriesId) || null;

  const querySig = JSON.stringify([
    seriesId,
    search.trim(),
    category,
    formatFilter,
    volumeFilter,
    authorFilter,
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

  const filterKey = JSON.stringify([
    search,
    category,
    formatFilter,
    volumeFilter,
    authorFilter,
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
    if (!seriesId || !grid.ready) return;
    const cached = pageCache?.get<BooksSnapshot>(cacheKey);
    if (cached && cached.querySig === querySig) {
      if (cached.seriesDetail) setSeriesDetail(cached.seriesDetail);
      setStats(cached.stats);
      setResult(cached.result);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const parsedSort = parseSortValue(sort, { sort: 'name', order: 'asc' });
    const readGen = curationController?.beginRead() ?? 0;

    Promise.all([
      client.booksStats(seriesId),
      client.seriesBooks(seriesId, {
        q: search.trim() || undefined,
        category: category !== 'all' ? category : undefined,
        format: formatFilter !== 'all' ? formatFilter : undefined,
        multiVolume:
          volumeFilter === 'multi'
            ? 'true'
            : volumeFilter === 'single'
              ? 'false'
              : undefined,
        author: authorFilter !== 'all' ? authorFilter : undefined,
        letter: letter || undefined,
        liked: curationFilter === 'liked' ? true : undefined,
        marked: curationFilter === 'marked' ? true : undefined,
        sort: parsedSort.sort,
        order: parsedSort.order,
        page,
        pageSize: grid.pageSize,
      }),
    ])
      .then(([statsRes, listRes]) => {
        if (cancelled) return;
        const entities = [
          ...(listRes.series
            ? [
                {
                  type: 'series' as const,
                  id: listRes.series.id,
                  liked: listRes.series.liked,
                  marked: listRes.series.marked,
                },
              ]
            : []),
          ...listRes.items.map((b) => ({
            type: 'book' as const,
            id: b.id,
            liked: b.liked,
            marked: b.marked,
          })),
        ];
        curationController?.syncFromRead(readGen, entities);
        if (listRes.series) setSeriesDetail(listRes.series);
        setStats(statsRes);
        setResult(listRes);
        pageCache?.set<BooksSnapshot>(cacheKey, {
          search,
          category,
          formatFilter,
          volumeFilter,
          authorFilter,
          curationFilter,
          letter,
          sort,
          page,
          pageSize: grid.pageSize,
          seriesDetail: listRes.series ?? null,
          stats: statsRes,
          result: listRes,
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
    category,
    formatFilter,
    volumeFilter,
    authorFilter,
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

  const openBookModal = (b: Book) => {
    setModalDetail({ book: b, files: [], series: active || ({} as Series) });
    setModalOpen(true);
    setModalLoading(true);
    void client
      .book(b.id)
      .then((res) => {
        setModalDetail(res);
      })
      .catch(onError)
      .finally(() => setModalLoading(false));
  };

  const hasFilters = Boolean(
    search.trim() ||
    category !== 'all' ||
    formatFilter !== 'all' ||
    volumeFilter !== 'all' ||
    authorFilter !== 'all' ||
    curationFilter !== 'all' ||
    letter,
  );

  const clearFilters = () => {
    setSearch('');
    setCategory('all');
    setFormatFilter('all');
    setVolumeFilter('all');
    setAuthorFilter('all');
    setCurationFilter('all');
    setLetter('');
    setPage(1);
  };

  const statsStripItems = useMemo(
    () => [
      {
        key: 'works',
        icon: <BookOpen size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Works',
        value: format(stats.totalWorks),
        core: true,
      },
      {
        key: 'files',
        icon: <FileText size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Volumes',
        value: format(stats.totalFiles),
        core: true,
      },
      {
        key: 'size',
        icon: <HardDrive size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Size',
        value: formatBytes(stats.totalSizeBytes),
        core: true,
      },
      {
        key: 'formats',
        icon: <Layers size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Formats',
        value: `EPUB ${stats.formats.epub.works} · PDF ${stats.formats.pdf.works}`,
      },
      {
        key: 'covers',
        icon: <ImageIcon size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Covers',
        value: `${stats.coverCoverage.withCover}/${stats.totalWorks} (${stats.coverCoverage.pct}%)`,
      },
      {
        key: 'volumes',
        icon: <BookOpen size={14} strokeWidth={1.6} aria-hidden="true" />,
        label: 'Series',
        value: `${stats.volumes.single} single · ${stats.volumes.multi} multi`,
      },
    ],
    [stats],
  );

  const authorOptions = useMemo(
    () => [
      { value: 'all', label: 'All authors' },
      ...stats.authors.map((a) => ({
        value: a.name,
        label: `${a.name} (${a.works})`,
      })),
    ],
    [stats.authors],
  );

  return (
    <div className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Books'}
        onBack={onBack}
        backLabel={backLabel}
        stats={statsStripItems}
        maxInlineStats={4}
        statsTitle={active?.name || 'Books Statistics'}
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

      {stats.categories.length > 0 && (
        <div
          className="books-category-bar"
          role="region"
          aria-label="Categories"
        >
          <Button
            type="button"
            size="sm"
            variant={category === 'all' ? 'secondary' : 'outline'}
            aria-pressed={category === 'all'}
            onClick={() => setCategory('all')}
          >
            All Categories · {format(stats.totalWorks)}
          </Button>
          {stats.categories.map((cat) => (
            <Button
              key={cat.name}
              type="button"
              size="sm"
              variant={category === cat.name ? 'secondary' : 'outline'}
              aria-pressed={category === cat.name}
              onClick={() =>
                setCategory((prev) => (prev === cat.name ? 'all' : cat.name))
              }
            >
              {cat.name} · {format(cat.works)} ({cat.pct}%)
            </Button>
          ))}
        </div>
      )}

      <div className="toolbar">
        <div className="search-field">
          <Search
            size={15}
            strokeWidth={1.6}
            className="search-field-icon"
            aria-hidden="true"
          />
          <Input
            aria-label="Search books"
            placeholder="Search titles, authors, categories…"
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
          label="Format"
          value={formatFilter}
          change={setFormatFilter}
          options={[
            { value: 'all', label: `All formats (${stats.totalWorks})` },
            { value: 'epub', label: `EPUB (${stats.formats.epub.works})` },
            { value: 'pdf', label: `PDF (${stats.formats.pdf.works})` },
          ]}
        />

        <Choice
          label="Volumes"
          value={volumeFilter}
          change={setVolumeFilter}
          options={[
            { value: 'all', label: 'All works' },
            { value: 'single', label: `Single (${stats.volumes.single})` },
            { value: 'multi', label: `Multi-vol (${stats.volumes.multi})` },
          ]}
        />

        {stats.authors.length > 0 && (
          <Choice
            label="Author"
            value={authorFilter}
            change={setAuthorFilter}
            options={authorOptions}
          />
        )}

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
          label="Sort books"
          fields={BOOK_SORT_FIELDS}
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
          icon={<BookOpen size={28} strokeWidth={1.4} aria-hidden="true" />}
          title={hasFilters ? 'No matching books' : 'No books indexed'}
          description={
            hasFilters
              ? 'Try clearing filters or searching another title or author.'
              : 'Add EPUB or PDF folders under Category/Work and run a scan.'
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
          className="cinema-grid books-grid"
          style={{ '--grid-cols': grid.columns } as React.CSSProperties}
        >
          {result.items.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              onClick={() => openBookModal(book)}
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

      <div className="books-summary-foot" aria-hidden="true">
        {plural(result.total, 'work')}
      </div>

      <BookDetailModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        detail={modalDetail}
        loading={modalLoading}
      />
    </div>
  );
}
