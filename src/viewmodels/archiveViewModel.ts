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

export type SortFieldOption = {
  sort: string;
  descLabel: string;
  ascLabel: string;
  defaultOrder: 'asc' | 'desc';
};

export const SERIES_MODEL_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'albums',
    descLabel: 'Most sets',
    ascLabel: 'Fewest sets',
    defaultOrder: 'desc',
  },
  {
    sort: 'latest',
    descLabel: 'Latest issue',
    ascLabel: 'Earliest latest',
    defaultOrder: 'desc',
  },
  {
    sort: 'first',
    descLabel: 'Latest debut',
    ascLabel: 'Oldest issue',
    defaultOrder: 'asc',
  },
  {
    sort: 'images',
    descLabel: 'Most frames',
    ascLabel: 'Fewest frames',
    defaultOrder: 'desc',
  },
  {
    sort: 'videos',
    descLabel: 'Most films',
    ascLabel: 'Fewest films',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
  {
    sort: 'name',
    descLabel: 'Name Z–A',
    ascLabel: 'Name A–Z',
    defaultOrder: 'asc',
  },
];

export const GLOBAL_MODEL_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'albums',
    descLabel: 'Most sets',
    ascLabel: 'Fewest sets',
    defaultOrder: 'desc',
  },
  {
    sort: 'series',
    descLabel: 'Most series',
    ascLabel: 'Fewest series',
    defaultOrder: 'desc',
  },
  {
    sort: 'images',
    descLabel: 'Most frames',
    ascLabel: 'Fewest frames',
    defaultOrder: 'desc',
  },
  {
    sort: 'videos',
    descLabel: 'Most films',
    ascLabel: 'Fewest films',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
  {
    sort: 'latest',
    descLabel: 'Latest issue',
    ascLabel: 'Earliest latest',
    defaultOrder: 'desc',
  },
  {
    sort: 'first',
    descLabel: 'Latest debut',
    ascLabel: 'Oldest issue',
    defaultOrder: 'asc',
  },
  {
    sort: 'name',
    descLabel: 'Name Z–A',
    ascLabel: 'Name A–Z',
    defaultOrder: 'asc',
  },
];

export const ALBUM_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'latest',
    descLabel: 'Latest issue',
    ascLabel: 'Oldest issue',
    defaultOrder: 'desc',
  },
  {
    sort: 'name',
    descLabel: 'Title Z–A',
    ascLabel: 'Title A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'model',
    descLabel: 'Subject Z–A',
    ascLabel: 'Subject A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'count',
    descLabel: 'Most frames',
    ascLabel: 'Fewest frames',
    defaultOrder: 'desc',
  },
  {
    sort: 'date',
    descLabel: 'Newest date',
    ascLabel: 'Oldest date',
    defaultOrder: 'desc',
  },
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

export function selectSortField(
  sort: string,
  fields: readonly SortFieldOption[],
): string {
  const found = fields.find((f) => f.sort === sort);
  const order = found ? found.defaultOrder : 'desc';
  return `${sort}:${order}`;
}

export function toggleSortOrder(
  value: string,
  fields: readonly SortFieldOption[],
): string {
  const parsed = parseSortValue(value, {
    sort: fields[0]?.sort || 'albums',
    order: fields[0]?.defaultOrder || 'desc',
  });
  return `${parsed.sort}:${parsed.order === 'desc' ? 'asc' : 'desc'}`;
}

export function formatSortFieldLabel(
  field: SortFieldOption,
  activeSort: string,
  activeOrder: 'asc' | 'desc',
): string {
  const order = field.sort === activeSort ? activeOrder : field.defaultOrder;
  return order === 'desc' ? field.descLabel : field.ascLabel;
}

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
