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
    sort: 'rating',
    descLabel: 'Highest rated',
    ascLabel: 'Lowest rated',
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
    sort: 'rating',
    descLabel: 'Highest rated',
    ascLabel: 'Lowest rated',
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

export function formatRating(rating?: number | null): string | null {
  if (
    rating === null ||
    rating === undefined ||
    !Number.isFinite(rating) ||
    rating <= 0
  ) {
    return null;
  }
  return rating.toFixed(1);
}

export function formatRuntime(minutes?: number | null): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function formatMatchStatusLabel(status?: string | null): string {
  switch (status) {
    case 'matched':
      return 'Matched';
    case 'manual':
      return 'Locked match';
    case 'needs_review':
      return 'Needs review';
    case 'unmatched':
      return 'Local only';
    default:
      return 'Pending';
  }
}

export function buildMatchStatusOptions(
  facets?: CinemaFacets | null,
): { value: string; label: string }[] {
  const counts = facets?.matchStatuses || {};
  const matchedCount = (counts.matched || 0) + (counts.manual || 0);
  const reviewCount = counts.needs_review || 0;
  const unmatchedCount = counts.unmatched || 0;
  const pendingCount = counts.pending || 0;
  return [
    { value: 'all', label: 'All metadata' },
    {
      value: 'matched',
      label: matchedCount ? `Matched (${matchedCount})` : 'Matched',
    },
    {
      value: 'needs_review',
      label: reviewCount ? `Needs review (${reviewCount})` : 'Needs review',
    },
    {
      value: 'unmatched',
      label: unmatchedCount ? `Local only (${unmatchedCount})` : 'Local only',
    },
    {
      value: 'pending',
      label: pendingCount ? `Pending (${pendingCount})` : 'Pending',
    },
  ];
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

export type PosterPalette = {
  id: string;
  base: string;
  deep: string;
  glowA: string;
  glowB: string;
  accent: string;
  ink: string;
};

export type PosterTheme = PosterPalette & {
  glowAX: number;
  glowAY: number;
  glowBX: number;
  glowBY: number;
  beamAngle: number;
};

// Red-crowned crane poster palettes: ink grounds, restrained plume sheen, indigo neck shadow
export const CINEMA_POSTER_PALETTES: readonly PosterPalette[] = [
  {
    id: 'crane-ink',
    base: '#121319',
    deep: '#07080b',
    glowA: 'rgba(237, 234, 232, 0.085)',
    glowB: 'rgba(48, 52, 82, 0.34)',
    accent: '#d9d5d2',
    ink: '#f4f1ee',
  },
  {
    id: 'crane-neck',
    base: '#131424',
    deep: '#07070f',
    glowA: 'rgba(221, 217, 216, 0.075)',
    glowB: 'rgba(64, 68, 114, 0.34)',
    accent: '#c9cadb',
    ink: '#f2f1f6',
  },
  {
    id: 'crane-snow',
    base: '#18191f',
    deep: '#090a0d',
    glowA: 'rgba(245, 243, 240, 0.1)',
    glowB: 'rgba(38, 40, 54, 0.36)',
    accent: '#e6e2de',
    ink: '#faf8f6',
  },
  {
    id: 'crane-mist',
    base: '#14181e',
    deep: '#07090c',
    glowA: 'rgba(214, 222, 230, 0.08)',
    glowB: 'rgba(46, 58, 76, 0.34)',
    accent: '#cdd4dc',
    ink: '#f2f5f8',
  },
  {
    id: 'crane-lacquer',
    base: '#161114',
    deep: '#080607',
    glowA: 'rgba(237, 228, 224, 0.075)',
    glowB: 'rgba(76, 46, 52, 0.28)',
    accent: '#dcd0cc',
    ink: '#f7f2f0',
  },
  {
    id: 'crane-slate',
    base: '#12151a',
    deep: '#07080b',
    glowA: 'rgba(228, 230, 236, 0.08)',
    glowB: 'rgba(54, 60, 82, 0.32)',
    accent: '#d2d5de',
    ink: '#f3f4f7',
  },
  {
    id: 'crane-moon',
    base: '#16161b',
    deep: '#08080b',
    glowA: 'rgba(250, 248, 242, 0.095)',
    glowB: 'rgba(44, 44, 62, 0.3)',
    accent: '#ebe6dc',
    ink: '#fbfaf6',
  },
  {
    id: 'crane-dusk',
    base: '#16141c',
    deep: '#08070b',
    glowA: 'rgba(230, 222, 232, 0.08)',
    glowB: 'rgba(62, 52, 86, 0.32)',
    accent: '#d8d0dc',
    ink: '#f6f3f7',
  },
  {
    id: 'crane-charcoal',
    base: '#111214',
    deep: '#060607',
    glowA: 'rgba(232, 232, 230, 0.07)',
    glowB: 'rgba(44, 46, 54, 0.32)',
    accent: '#d0cfcc',
    ink: '#f2f1ef',
  },
  {
    id: 'crane-beak',
    base: '#15130f',
    deep: '#080706',
    glowA: 'rgba(236, 228, 210, 0.085)',
    glowB: 'rgba(110, 88, 34, 0.22)',
    accent: '#d3b973',
    ink: '#f8f5ee',
  },
  {
    id: 'crane-indigo',
    base: '#10121e',
    deep: '#06070d',
    glowA: 'rgba(226, 228, 240, 0.08)',
    glowB: 'rgba(35, 38, 62, 0.46)',
    accent: '#c8cbe0',
    ink: '#f1f2f8',
  },
  {
    id: 'crane-feather',
    base: '#19181b',
    deep: '#0a090b',
    glowA: 'rgba(240, 236, 234, 0.09)',
    glowB: 'rgba(54, 52, 64, 0.3)',
    accent: '#e0dbd8',
    ink: '#f9f7f5',
  },
];
function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildPosterTheme(seed: string): PosterTheme {
  const h1 = hashSeed(seed || 'folio-cinema');
  const h2 = hashSeed(`${seed}:light`);
  const palette = CINEMA_POSTER_PALETTES[h1 % CINEMA_POSTER_PALETTES.length];
  return {
    ...palette,
    glowAX: 16 + (h1 % 68),
    glowAY: 10 + ((h1 >>> 8) % 34),
    glowBX: 18 + (h2 % 64),
    glowBY: 58 + ((h2 >>> 8) % 32),
    beamAngle: 122 + ((h2 >>> 16) % 56),
  };
}

export function extractPosterMonogram(
  title: string,
  originalTitle?: string | null,
  year?: number | null,
): string {
  const cleaned = title.trim();
  if (cleaned) {
    const first = Array.from(cleaned)[0];
    if (first && /[\u4e00-\u9fff]/.test(first)) return first;
  }
  const latinSource = (originalTitle || cleaned).trim();
  const words = latinSource
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return year ? String(year).slice(-2) : 'F';
}

export type EpisodeDisplay = {
  code: string;
  badge: string;
  shortNumber: string;
  zhLabel: string;
  seasonLabel: string | null;
};

export function formatEpisodeDisplay(
  seasonNumber: number | null,
  episodeNumber: number | null,
  partIndex = 0,
): EpisodeDisplay {
  const code = formatEpisodeCode(seasonNumber, episodeNumber, partIndex);
  if (episodeNumber !== null) {
    const shortNumber = String(episodeNumber).padStart(2, '0');
    return {
      code,
      badge: `EP ${shortNumber}`,
      shortNumber,
      zhLabel: `第 ${episodeNumber} 集`,
      seasonLabel:
        seasonNumber !== null
          ? `S${String(seasonNumber).padStart(2, '0')}`
          : null,
    };
  }
  const part = Math.max(1, partIndex);
  const shortNumber = String(part).padStart(2, '0');
  return {
    code,
    badge: `PT ${shortNumber}`,
    shortNumber,
    zhLabel: part > 1 ? `第 ${part} 部分` : '正片',
    seasonLabel: null,
  };
}
