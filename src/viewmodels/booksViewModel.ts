import type { Book, BookFormat, BooksStatsResponse } from '../api/types';
import type { SortFieldOption } from './archiveViewModel';

export const BOOK_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'name',
    descLabel: 'Title Z–A',
    ascLabel: 'Title A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'latest',
    descLabel: 'Recently updated',
    ascLabel: 'Oldest updated',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
  {
    sort: 'volumes',
    descLabel: 'Most volumes',
    ascLabel: 'Fewest volumes',
    defaultOrder: 'desc',
  },
  {
    sort: 'category',
    descLabel: 'Category Z–A',
    ascLabel: 'Category A–Z',
    defaultOrder: 'asc',
  },
];

export function formatBookFormatLabel(format: BookFormat): string {
  return format === 'epub' ? 'EPUB' : 'PDF';
}

export function formatBookVolumeSummary(
  book: Pick<Book, 'volumeCount' | 'isMultiVolume'>,
): string {
  return book.isMultiVolume ? `${book.volumeCount} vols` : '1 vol';
}

export function emptyBooksStats(): BooksStatsResponse {
  return {
    totalWorks: 0,
    totalFiles: 0,
    totalSizeBytes: 0,
    formats: {
      epub: { works: 0, files: 0, sizeBytes: 0 },
      pdf: { works: 0, files: 0, sizeBytes: 0 },
    },
    coverCoverage: { withCover: 0, withoutCover: 0, pct: 0 },
    volumes: { single: 0, multi: 0 },
    categories: [],
    authors: [],
  };
}
