import type {
  CinemaFacets,
  CinemaTitle,
  CinemaTitleKind,
  SeriesUiPreset,
} from '../api/types';
import type { SortFieldOption } from './archiveViewModel';
import type { MultiFilterOption, SetCountPreset } from './filterViewModel';

export type YearRange = {
  min?: number;
  max?: number;
};

export type YearPreset = {
  id: string;
  label: string;
  range: YearRange;
};

export const YEAR_PRESETS: readonly YearPreset[] = [
  { id: '2020s', label: '2020s', range: { min: 2020 } },
  { id: '2010s', label: '2010s', range: { min: 2010, max: 2019 } },
  { id: '2000s', label: '2000s', range: { min: 2000, max: 2009 } },
  { id: '1990s', label: '1990s', range: { min: 1990, max: 1999 } },
  { id: 'classic', label: 'Classic (≤1989)', range: { max: 1989 } },
];

export const ITEM_COUNT_PRESETS: readonly SetCountPreset[] = [
  { id: '1', label: 'Single (1)', range: { min: 1, max: 1 } },
  { id: '2-10', label: '2–10', range: { min: 2, max: 10 } },
  { id: '11-50', label: '11–50', range: { min: 11, max: 50 } },
  { id: '50+', label: '50+', range: { min: 50 } },
];

export const CINEMA_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'title',
    descLabel: 'Title Z–A',
    ascLabel: 'Title A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'year',
    descLabel: 'Newest year',
    ascLabel: 'Oldest year',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
  {
    sort: 'items',
    descLabel: 'Most videos',
    ascLabel: 'Fewest videos',
    defaultOrder: 'desc',
  },
  {
    sort: 'added',
    descLabel: 'Recently updated',
    ascLabel: 'Oldest updated',
    defaultOrder: 'desc',
  },
];

export const CINEMA_TV_SORT_FIELDS: readonly SortFieldOption[] = [
  {
    sort: 'title',
    descLabel: 'Title Z–A',
    ascLabel: 'Title A–Z',
    defaultOrder: 'asc',
  },
  {
    sort: 'seasons',
    descLabel: 'Most seasons',
    ascLabel: 'Fewest seasons',
    defaultOrder: 'desc',
  },
  {
    sort: 'items',
    descLabel: 'Most episodes',
    ascLabel: 'Fewest episodes',
    defaultOrder: 'desc',
  },
  {
    sort: 'size',
    descLabel: 'Largest size',
    ascLabel: 'Smallest size',
    defaultOrder: 'desc',
  },
  {
    sort: 'year',
    descLabel: 'Newest year',
    ascLabel: 'Oldest year',
    defaultOrder: 'desc',
  },
  {
    sort: 'added',
    descLabel: 'Recently updated',
    ascLabel: 'Oldest updated',
    defaultOrder: 'desc',
  },
];

export function cinemaSortFields(
  preset: SeriesUiPreset = 'movie',
): readonly SortFieldOption[] {
  return preset === 'tv' ? CINEMA_TV_SORT_FIELDS : CINEMA_SORT_FIELDS;
}

export function hasYearRangeFilter(range: YearRange): boolean {
  return range.min !== undefined || range.max !== undefined;
}

export function isSameYearRange(a: YearRange, b: YearRange): boolean {
  return a.min === b.min && a.max === b.max;
}

export function formatYearRangeLabel(
  range: YearRange,
  placeholder = 'All years',
): string {
  const { min, max } = range;
  if (min === undefined && max === undefined) return placeholder;
  const preset = YEAR_PRESETS.find((p) => isSameYearRange(p.range, range));
  if (preset) return preset.label;
  if (min !== undefined && max !== undefined) {
    return min === max ? `${min}` : `${min}–${max}`;
  }
  if (min !== undefined) return `${min}+`;
  return `≤${max}`;
}

export function formatTitleKindLabel(kind: CinemaTitleKind): string {
  if (kind === 'show') return 'Series';
  if (kind === 'collection') return 'Collection';
  return 'Film';
}

export function formatEpisodeCode(
  seasonNumber: number | null,
  episodeNumber: number | null,
  partIndex = 0,
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seasonNumber !== null && episodeNumber !== null) {
    return `S${pad(seasonNumber)}E${pad(episodeNumber)}`;
  }
  if (episodeNumber !== null) {
    return `E${pad(episodeNumber)}`;
  }
  return `#${pad(Math.max(1, partIndex))}`;
}

const RES_ORDER = ['4K', '2K', '1080p', '720p', 'SD', 'unknown'];

export function buildResolutionOptions(
  facets?: CinemaFacets | null,
): MultiFilterOption[] {
  if (!facets) return [];
  const entries = Object.entries(facets.resolutions).filter(([, c]) => c > 0);
  entries.sort((a, b) => {
    const ia = RES_ORDER.indexOf(a[0]);
    const ib = RES_ORDER.indexOf(b[0]);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return entries.map(([value, count]) => ({
    value,
    label: value === 'unknown' ? 'Unspecified' : value,
    meta: count.toLocaleString('en-US'),
  }));
}

export function buildContainerOptions(
  facets?: CinemaFacets | null,
): MultiFilterOption[] {
  if (!facets) return [];
  return Object.entries(facets.containers)
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, count]) => ({
      value,
      label: value.toUpperCase(),
      meta: count.toLocaleString('en-US'),
    }));
}

export function buildKindOptions(
  facets?: CinemaFacets | null,
): MultiFilterOption[] {
  if (!facets) return [];
  const order: CinemaTitleKind[] = ['movie', 'collection', 'show'];
  return order
    .filter((k) => (facets.kinds[k] || 0) > 0)
    .map((k) => ({
      value: k,
      label: formatTitleKindLabel(k),
      meta: (facets.kinds[k] || 0).toLocaleString('en-US'),
    }));
}

export function formatSubtitleSummary(
  title: Pick<
    CinemaTitle,
    'hasSubtitles' | 'subtitleCount' | 'hasBilingualSub'
  >,
): string | null {
  if (!title.hasSubtitles || title.subtitleCount <= 0) return null;
  if (title.hasBilingualSub) {
    return title.subtitleCount > 1
      ? `Bilingual · ${title.subtitleCount}`
      : 'Bilingual';
  }
  return title.subtitleCount > 1 ? `${title.subtitleCount} subs` : 'Sub';
}
