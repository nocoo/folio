import type { Client } from '../api/client';
import type { Series, SeriesPayload } from '../api/types';
import { emptyCurationSummary } from './curationViewModel';

export const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export type SortOption = {
  value: string;
  label: string;
  sort: string;
  order: 'asc' | 'desc';
};

export const SERIES_MODEL_SORTS: readonly SortOption[] = [
  { value: 'albums:desc', label: 'Most sets', sort: 'albums', order: 'desc' },
  { value: 'albums:asc', label: 'Fewest sets', sort: 'albums', order: 'asc' },
  {
    value: 'latest:desc',
    label: 'Latest issue',
    sort: 'latest',
    order: 'desc',
  },
  { value: 'first:asc', label: 'Oldest issue', sort: 'first', order: 'asc' },
  { value: 'images:desc', label: 'Most frames', sort: 'images', order: 'desc' },
  { value: 'videos:desc', label: 'Most films', sort: 'videos', order: 'desc' },
  { value: 'size:desc', label: 'Largest size', sort: 'size', order: 'desc' },
  { value: 'name:asc', label: 'Name A–Z', sort: 'name', order: 'asc' },
  { value: 'name:desc', label: 'Name Z–A', sort: 'name', order: 'desc' },
];

export const GLOBAL_MODEL_SORTS: readonly SortOption[] = [
  { value: 'albums:desc', label: 'Most sets', sort: 'albums', order: 'desc' },
  { value: 'series:desc', label: 'Most series', sort: 'series', order: 'desc' },
  { value: 'images:desc', label: 'Most frames', sort: 'images', order: 'desc' },
  { value: 'videos:desc', label: 'Most films', sort: 'videos', order: 'desc' },
  { value: 'size:desc', label: 'Largest size', sort: 'size', order: 'desc' },
  {
    value: 'latest:desc',
    label: 'Latest issue',
    sort: 'latest',
    order: 'desc',
  },
  { value: 'first:asc', label: 'Oldest issue', sort: 'first', order: 'asc' },
  { value: 'name:asc', label: 'Name A–Z', sort: 'name', order: 'asc' },
  { value: 'name:desc', label: 'Name Z–A', sort: 'name', order: 'desc' },
];

export const ALBUM_SORTS: readonly SortOption[] = [
  {
    value: 'latest:desc',
    label: 'Latest issue',
    sort: 'latest',
    order: 'desc',
  },
  { value: 'oldest:asc', label: 'Oldest issue', sort: 'oldest', order: 'asc' },
  { value: 'name:asc', label: 'Title A–Z', sort: 'name', order: 'asc' },
  { value: 'name:desc', label: 'Title Z–A', sort: 'name', order: 'desc' },
  { value: 'model:asc', label: 'Subject A–Z', sort: 'model', order: 'asc' },
  { value: 'model:desc', label: 'Subject Z–A', sort: 'model', order: 'desc' },
  { value: 'count:desc', label: 'Most frames', sort: 'count', order: 'desc' },
  { value: 'count:asc', label: 'Fewest frames', sort: 'count', order: 'asc' },
  { value: 'date:desc', label: 'Newest date', sort: 'date', order: 'desc' },
];

export const VIDEO_SORTS: readonly SortOption[] = [
  {
    value: 'latest:desc',
    label: 'Latest issue',
    sort: 'latest',
    order: 'desc',
  },
  { value: 'oldest:asc', label: 'Oldest issue', sort: 'oldest', order: 'asc' },
  { value: 'name:asc', label: 'Title A–Z', sort: 'name', order: 'asc' },
  { value: 'name:desc', label: 'Title Z–A', sort: 'name', order: 'desc' },
  { value: 'model:asc', label: 'Subject A–Z', sort: 'model', order: 'asc' },
];

export function parseSortValue(
  value: string,
  fallback: { sort: string; order: 'asc' | 'desc' } = {
    sort: 'albums',
    order: 'desc',
  },
): { sort: string; order: 'asc' | 'desc' } {
  const [sort, order] = String(value || '').split(':');
  if (!sort) return fallback;
  return {
    sort,
    order: order === 'asc' || order === 'desc' ? order : fallback.order,
  };
}

export const emptyArchive = (): SeriesPayload => ({
  series: [],
  stats: {
    series: 0,
    models: 0,
    albums: 0,
    videos: 0,
    images: 0,
    sizeBytes: 0,
    curations: emptyCurationSummary(),
    lastScan: null,
  },
  scanning: false,
  ready: false,
});

export function seriesGroups(series?: Series): string[] {
  if (!series) return [];
  const seen = new Set<string>();
  for (const source of series.sources || []) {
    if (source.group) seen.add(source.group);
  }
  for (const key of Object.keys(series.groups || {})) {
    if (key) seen.add(key);
  }
  return [...seen];
}

export function archiveViewModel(
  client: Client,
  update: (data: SeriesPayload) => void,
  interval = 1200,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const schedule = () => {
    if (!timer)
      timer = setTimeout(() => {
        timer = undefined;
        void refresh();
      }, interval);
  };
  const refresh = async () => {
    if (running) return;
    running = true;
    try {
      const data = await client.series();
      update(data);
      if (data.scanning) schedule();
    } finally {
      running = false;
    }
  };
  return {
    refresh,
    scan: async (seriesId?: string) => {
      const data = await client.scan(seriesId);
      update(data);
      if (data.scanning) schedule();
      return data;
    },
    stop: () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}
