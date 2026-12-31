import { useEffect, useState } from 'react';
export const PAGE_SIZE = 100;
export function paginate<T>(items: T[], requested = 1) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(requested) || 1));
  const offset = (page - 1) * PAGE_SIZE;
  return {
    items: items.slice(offset, offset + PAGE_SIZE),
    page,
    pages,
    total,
    start: total ? offset + 1 : 0,
    end: Math.min(offset + PAGE_SIZE, total),
  };
}
export function paginationKey(
  ...values: (string | number | null | undefined)[]
) {
  return JSON.stringify(values);
}
export function paginationPage(previousKey: string, key: string, page: number) {
  return previousKey === key ? page : 1;
}
export function usePagination<T>(items: T[], key: string) {
  const [state, setState] = useState({ key, page: 1 });
  const result = paginate(items, paginationPage(state.key, key, state.page));
  useEffect(() => {
    if (state.key !== key || state.page !== result.page)
      setState({ key, page: result.page });
  }, [key, state.key, state.page, result.page]);
  const change = (page: number) => {
    const next = paginate(items, page).page;
    if (next === result.page) return;
    setState({ key, page: next });
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  };
  return { ...result, change };
}
