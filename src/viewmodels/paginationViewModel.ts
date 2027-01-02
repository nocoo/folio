import type { PageResult } from '../api/types';

export const PAGE_SIZE = 100;
export const MAX_PAGE_SIZE = 200;

export type GridKind = 'gallery' | 'photo' | 'cinema' | 'books';

const FALLBACK_COLUMNS = 5;

export function resolveGridColumns(
  containerWidth: number,
  viewportWidth: number,
  kind: GridKind = 'gallery',
): number {
  const safeViewport =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  if (safeViewport > 0 && safeViewport <= 480) return 2;

  const safeWidth =
    Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;
  if (safeWidth <= 0) return FALLBACK_COLUMNS;

  if (kind === 'photo') {
    return Math.max(1, Math.floor((safeWidth + 12) / (180 + 12)));
  }

  if (kind === 'cinema') {
    const isCompact = safeViewport > 0 && safeViewport <= 900;
    const minWidth = isCompact ? 188 : 240;
    const gap = isCompact ? 14 : 20;
    return Math.max(1, Math.floor((safeWidth + gap) / (minWidth + gap)));
  }

  if (kind === 'books') {
    const isCompact = safeViewport > 0 && safeViewport <= 900;
    const minWidth = isCompact ? 172 : 220;
    const gap = isCompact ? 14 : 16;
    return Math.max(1, Math.floor((safeWidth + gap) / (minWidth + gap)));
  }

  const isCompact = safeViewport > 0 && safeViewport <= 767;
  const minWidth = isCompact ? 156 : 196;
  const gap = isCompact ? 12 : 16;
  return Math.max(1, Math.floor((safeWidth + gap) / (minWidth + gap)));
}

export function alignPageSize(
  columns: number,
  target = PAGE_SIZE,
  maxPageSize = MAX_PAGE_SIZE,
): number {
  const safeCols = Math.max(1, Math.trunc(columns) || 1);
  const safeTarget = Math.max(safeCols, Math.trunc(target) || PAGE_SIZE);
  const safeMax = Math.max(safeCols, Math.trunc(maxPageSize) || MAX_PAGE_SIZE);
  const maxRows = Math.max(1, Math.floor(safeMax / safeCols));
  const idealRows = Math.max(1, Math.round(safeTarget / safeCols));
  return Math.min(idealRows, maxRows) * safeCols;
}

export function remapPageForSize(
  currentPage: number,
  previousPageSize: number,
  nextPageSize: number,
): number {
  const safePage = Math.max(1, Math.trunc(currentPage) || 1);
  if (
    !Number.isFinite(previousPageSize) ||
    !Number.isFinite(nextPageSize) ||
    previousPageSize <= 0 ||
    nextPageSize <= 0 ||
    previousPageSize === nextPageSize
  ) {
    return safePage;
  }
  const firstIndex = (safePage - 1) * Math.trunc(previousPageSize);
  return Math.floor(firstIndex / Math.trunc(nextPageSize)) + 1;
}

export function emptyPage<T>(pageSize = PAGE_SIZE): PageResult<T> {
  return {
    items: [],
    total: 0,
    page: 1,
    pageSize,
    pages: 1,
    start: 0,
    end: 0,
  };
}

export function paginate<T>(items: T[], requested = 1, pageSize = PAGE_SIZE) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(requested) || 1));
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    page,
    pageSize,
    pages,
    total,
    start: total ? offset + 1 : 0,
    end: Math.min(offset + pageSize, total),
  };
}

export function paginationKey(
  ...values: (string | number | boolean | null | undefined)[]
) {
  return JSON.stringify(values);
}

export function paginationPage(previousKey: string, key: string, page: number) {
  return previousKey === key ? page : 1;
}
