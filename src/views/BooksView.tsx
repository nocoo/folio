import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Spinner } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  BookOpen,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Search,
  X,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  Book,
  BookDetailResponse,
  BookFile,
  BookProgress,
  BooksStatsResponse,
  PageResult,
  Series,
  SeriesPayload,
} from '../api/types';
import type { BookReaderSession } from '../components/BookReader';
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
  HorizontalScrollStrip,
  Loading,
  PageBar,
  SortControl,
  type StatStripItem,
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
  onOpenReader,
  latestBookProgress,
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
  onOpenReader?: (session: BookReaderSession) => void;
  latestBookProgress?: { bookId: string; progress: BookProgress } | null;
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

  useEffect(() => {
    if (!latestBookProgress) return;
    const { bookId, progress } = latestBookProgress;
    setResult((prev) =>
      prev.items.some((b) => b.id === bookId)
        ? {
            ...prev,
            items: prev.items.map((b) =>
              b.id === bookId ? { ...b, progress } : b,
            ),
          }
        : prev,
    );
    setModalDetail((prev) =>
      prev && prev.book.id === bookId
        ? {
            ...prev,
            book: { ...prev.book, progress },
            files: prev.files.map((f) =>
              f.id === progress.fileId ? { ...f, progress } : f,
            ),
          }
        : prev,
    );
  }, [latestBookProgress]);

  const handleReadFromModal = (b: Book, file?: BookFile) => {
    setModalOpen(false);
    onOpenReader?.({
      book: b,
      files: modalDetail?.book.id === b.id ? modalDetail.files : undefined,
      fileId: file?.id ?? null,
    });
  };

  const indexing = archive.scanning && !archive.ready;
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

  const statsStripItems = useMemo<StatStripItem[]>(
    () => [
      {
        key: 'works',
        core: true,
        icon: <BookOpen size={12} strokeWidth={1.6} />,
        label: plural(stats.totalWorks, 'work'),
        title: 'Works',
        value: format(stats.totalWorks),
      },
      {
        key: 'files',
        core: true,
        icon: <FileText size={12} strokeWidth={1.6} />,
        label: plural(stats.totalFiles, 'vol'),
        title: 'Volumes',
        value: format(stats.totalFiles),
      },
      {
        key: 'size',
        core: true,
        icon: <HardDrive size={12} strokeWidth={1.6} />,
        label: formatBytes(stats.totalSizeBytes),
        title: 'Storage',
        value: formatBytes(stats.totalSizeBytes),
      },
      {
        key: 'formats',
        icon: <Layers size={12} strokeWidth={1.6} />,
        label: `EPUB ${stats.formats.epub.works} · PDF ${stats.formats.pdf.works}`,
        title: 'Formats',
        value: `EPUB ${stats.formats.epub.works} · PDF ${stats.formats.pdf.works}`,
      },
      {
        key: 'covers',
        icon: <ImageIcon size={12} strokeWidth={1.6} />,
        label: `${stats.coverCoverage.withCover}/${stats.totalWorks} (${stats.coverCoverage.pct}%)`,
        title: 'Covers',
        value: `${stats.coverCoverage.withCover}/${stats.totalWorks} (${stats.coverCoverage.pct}%)`,
      },
      {
        key: 'volumes',
        icon: <BookOpen size={12} strokeWidth={1.6} />,
        label: `${stats.volumes.single} single · ${stats.volumes.multi} multi`,
        title: 'Series',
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
    <div ref={grid.ref} className="page-stack view-enter">
      <FolioPageHeader
        title={active?.name || 'Books'}
        stats={statsStripItems}
        statsLoading={indexing}
        statsTitle={active?.name || 'Books Statistics'}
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
              syncKey={`${stats.totalWorks}:${stats.authors.length}:${hasFilters}`}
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
                  aria-label="Search books"
                  placeholder="Search titles, authors, categories…"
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
                label="Format"
                className="filter-select"
                size="sm"
                value={formatFilter}
                change={setFormatFilter}
                options={[
                  { value: 'all', label: `All formats (${stats.totalWorks})` },
                  {
                    value: 'epub',
                    label: `EPUB (${stats.formats.epub.works})`,
                  },
                  { value: 'pdf', label: `PDF (${stats.formats.pdf.works})` },
                ]}
              />

              <Choice
                label="Volumes"
                className="filter-select"
                size="sm"
                value={volumeFilter}
                change={setVolumeFilter}
                options={[
                  { value: 'all', label: 'All works' },
                  {
                    value: 'single',
                    label: `Single (${stats.volumes.single})`,
                  },
                  {
                    value: 'multi',
                    label: `Multi-vol (${stats.volumes.multi})`,
                  },
                ]}
              />

              {stats.authors.length > 0 && (
                <Choice
                  label="Author"
                  className="filter-select"
                  size="sm"
                  value={authorFilter}
                  change={setAuthorFilter}
                  options={authorOptions}
                />
              )}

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
                label="Sort books"
                size="sm"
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
            </HorizontalScrollStrip>

            {stats.categories.length > 0 && (
              <HorizontalScrollStrip
                className="timeline-year-rail-wrap"
                trackClassName="timeline-year-rail"
                role="tablist"
                ariaLabel="Categories"
                syncKey={stats.categories.length}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === 'all'}
                  className={`timeline-year-chip${category === 'all' ? ' active' : ''}`}
                  onClick={() => setCategory('all')}
                >
                  <span>All</span>
                  <span className="timeline-year-count">
                    {format(stats.totalWorks)}
                  </span>
                </button>
                {stats.categories.map((cat) => (
                  <button
                    key={cat.name}
                    type="button"
                    role="tab"
                    aria-selected={category === cat.name}
                    className={`timeline-year-chip${category === cat.name ? ' active' : ''}`}
                    onClick={() =>
                      setCategory((prev) =>
                        prev === cat.name ? 'all' : cat.name,
                      )
                    }
                  >
                    <span>{cat.name}</span>
                    <span className="timeline-year-count">
                      {format(cat.works)}
                    </span>
                  </button>
                ))}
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
              ? active?.name || 'Books'
              : plural(result.total, 'work')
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
            icon={<BookOpen size={32} strokeWidth={1.5} aria-hidden="true" />}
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
              ) : (
                <Button variant="outline" size="sm" onClick={onScan}>
                  Scan library
                </Button>
              )
            }
          />
        ) : (
          <div
            className="books-grid"
            style={grid.gridStyle}
            data-refreshing={loading ? 'true' : undefined}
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
      </section>

      <PageBar
        value={result}
        placement="bottom"
        change={(p) => {
          setPage(p);
          onScrollTop();
        }}
      />

      <BookDetailModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        detail={modalDetail}
        loading={modalLoading}
        onRead={onOpenReader ? handleReadFromModal : undefined}
      />
    </div>
  );
}
