import type { PageResult } from '../api/types';

export const PAGE_SIZE = 50;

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
