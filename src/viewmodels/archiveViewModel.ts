import type { Client } from '../api/client';
import type { Index, Model, Series } from '../api/types';

export const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export const emptyIndex = (): Index => ({
  scannedAt: null,
  duration: 0,
  series: {},
  models: [],
  ready: false,
  scanning: false,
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

export function archiveState(
  index: Index,
  series: string,
  search: string,
  dimension: string,
  letter: string,
  sort: string,
  favoriteIds?: readonly string[],
) {
  const issue = search
    .trim()
    .replace(/^no\.?\s*/i, '')
    .replace(/^#/, '');
  const active = index.series[series];
  const freeGroups = new Set(
    (active?.sources || [])
      .filter((s) => s.kind === 'free')
      .map((s) => s.group),
  );
  const favSet = favoriteIds ? new Set(favoriteIds) : null;
  const includeFree =
    dimension === 'free' || freeGroups.has(dimension) || !!favSet;
  const models = index.models.filter(
    (m) =>
      m.series === series &&
      (includeFree || !m.free) &&
      (!favSet || favSet.has(m.id)),
  );
  const filtered = models
    .filter(
      (m) =>
        (!search ||
          m.name.toLowerCase().includes(search.toLowerCase()) ||
          String(m.latest ?? '').includes(issue) ||
          String(m.first ?? '').includes(issue) ||
          m.issues?.some((n) => String(n).includes(issue))) &&
        (!letter || m.name[0]?.toUpperCase() === letter) &&
        (dimension === 'all' ||
          (dimension === 'photo' && m.albums.length > 0) ||
          (dimension === 'video' && m.videos.length > 0) ||
          (dimension === 'free' && !!m.free) ||
          m.groups.includes(dimension)),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'latest'
          ? (b.latest ?? -1) - (a.latest ?? -1)
          : sort === 'images'
            ? b.images - a.images
            : b.albums.length - a.albums.length,
    );
  return { active, models, filtered };
}

export function archiveViewModel(
  client: Client,
  update: (data: Index) => void,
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
      const data = await client.index();
      update(data);
      if (data.scanning) schedule();
    } finally {
      running = false;
    }
  };
  return {
    refresh,
    scan: async () => {
      const data = await client.scan();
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

export const modelSummary = (model: Model) => ({
  albums: model.albums.length,
  videos: model.videos.length,
  images: model.images,
});
