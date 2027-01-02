import type { EntityType, SeriesDomain } from '../api/types';
import type { TimelineViewMode } from './timelineViewModel';

export type SeriesViewMode = 'models' | 'albums';

export type Route =
  | { page: 'series'; id: string; view: SeriesViewMode }
  | { page: 'cinema'; id: string }
  | { page: 'title'; id: string }
  | { page: 'books'; id: string }
  | { page: 'courses'; id: string }
  | { page: 'course_title'; id: string }
  | { page: 'radio'; id: string }
  | { page: 'radio_title'; id: string }
  | {
      page: 'timeline';
      id: string;
      view: TimelineViewMode;
      year?: number;
    }
  | { page: 'timeline_event'; id: string }
  | { page: 'models' }
  | { page: 'model'; id: string; series?: string }
  | { page: 'album'; id: string; photo?: number }
  | { page: 'likes' }
  | { page: 'marks' }
  | { page: 'search'; q: string; domain?: SeriesDomain; type?: EntityType }
  | { page: 'settings' };

const VALID_TYPES = new Set<EntityType>([
  'series',
  'model',
  'album',
  'video',
  'image',
  'title',
  'media_item',
  'timeline_event',
  'timeline_asset',
  'book',
]);

const VALID_DOMAINS = new Set<SeriesDomain>([
  'visual',
  'cinema',
  'timeline',
  'books',
  'courses',
  'radio',
]);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function normalizeAppPath(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const cleanedPath = `/${pathPart.replace(/^\/+|\/+$/g, '')}`;
  return queryPart ? `${cleanedPath}?${queryPart}` : cleanedPath;
}

export function parseRoute(input: string): Route {
  const normalized = normalizeAppPath(input);
  const [rawPath, rawQuery = ''] = normalized.split('?');
  const trimmed = rawPath.replace(/^\/+/, '');
  const params = new URLSearchParams(rawQuery);
  if (!trimmed) return { page: 'series', id: '', view: 'models' };
  const parts = trimmed.split('/').map(safeDecode);

  if (parts[0] === 'series' && parts[1]) {
    const view: SeriesViewMode =
      params.get('view') === 'albums' ? 'albums' : 'models';
    return { page: 'series', id: parts[1], view };
  }
  if (parts[0] === 'cinema') {
    if (parts[1] === 'titles' && parts[2]) {
      return { page: 'title', id: parts[2] };
    }
    if (parts[1]) {
      return { page: 'cinema', id: parts[1] };
    }
  }
  if (parts[0] === 'books' && parts[1]) {
    return { page: 'books', id: parts[1] };
  }
  if (parts[0] === 'courses') {
    if (parts[1] === 'titles' && parts[2]) {
      return { page: 'course_title', id: parts[2] };
    }
    if (parts[1]) {
      return { page: 'courses', id: parts[1] };
    }
  }
  if (parts[0] === 'radio') {
    if (parts[1] === 'titles' && parts[2]) {
      return { page: 'radio_title', id: parts[2] };
    }
    if (parts[1]) {
      return { page: 'radio', id: parts[1] };
    }
  }
  if (parts[0] === 'timeline') {
    if (parts[1] === 'events' && parts[2]) {
      return { page: 'timeline_event', id: parts[2] };
    }
    if (parts[1]) {
      const view: TimelineViewMode =
        params.get('view') === 'grid' ? 'grid' : 'waterfall';
      const rawYear = params.get('year');
      const year =
        rawYear && /^\d{4}$/.test(rawYear) ? Number(rawYear) : undefined;
      return {
        page: 'timeline',
        id: parts[1],
        view,
        ...(year !== undefined ? { year } : {}),
      };
    }
  }
  if (parts[0] === 'models') {
    if (parts[1]) {
      const series = params.get('series') || undefined;
      return { page: 'model', id: parts[1], ...(series ? { series } : {}) };
    }
    return { page: 'models' };
  }
  if (parts[0] === 'albums' && parts[1]) {
    const photoParam = params.get('photo');
    const photo =
      photoParam !== null && /^\d+$/.test(photoParam)
        ? Number(photoParam)
        : undefined;
    return {
      page: 'album',
      id: parts[1],
      ...(photo !== undefined ? { photo } : {}),
    };
  }
  if (parts[0] === 'favorites') return { page: 'likes' };
  if (parts[0] === 'bookmarks') return { page: 'marks' };
  if (parts[0] === 'search') {
    const rawDomain = params.get('domain') as SeriesDomain | null;
    const domain =
      rawDomain && VALID_DOMAINS.has(rawDomain) ? rawDomain : undefined;
    const rawType = params.get('type') as EntityType | null;
    const type = rawType && VALID_TYPES.has(rawType) ? rawType : undefined;
    return {
      page: 'search',
      q: params.get('q') || '',
      ...(domain ? { domain } : {}),
      ...(type ? { type } : {}),
    };
  }
  if (parts[0] === 'settings') return { page: 'settings' };
  return { page: 'series', id: '', view: 'models' };
}

export function formatRoute(route: Route): string {
  switch (route.page) {
    case 'series': {
      if (!route.id) return '/';
      const base = `/series/${encodeURIComponent(route.id)}`;
      return route.view === 'albums' ? `${base}?view=albums` : base;
    }
    case 'cinema':
      return `/cinema/${encodeURIComponent(route.id)}`;
    case 'title':
      return `/cinema/titles/${encodeURIComponent(route.id)}`;
    case 'books':
      return `/books/${encodeURIComponent(route.id)}`;
    case 'courses':
      return `/courses/${encodeURIComponent(route.id)}`;
    case 'course_title':
      return `/courses/titles/${encodeURIComponent(route.id)}`;
    case 'radio':
      return `/radio/${encodeURIComponent(route.id)}`;
    case 'radio_title':
      return `/radio/titles/${encodeURIComponent(route.id)}`;
    case 'timeline': {
      const base = `/timeline/${encodeURIComponent(route.id)}`;
      const params = new URLSearchParams();
      if (route.view === 'grid') params.set('view', 'grid');
      if (route.year !== undefined) params.set('year', String(route.year));
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    }
    case 'timeline_event':
      return `/timeline/events/${encodeURIComponent(route.id)}`;
    case 'models':
      return '/models';
    case 'model': {
      const base = `/models/${encodeURIComponent(route.id)}`;
      return route.series
        ? `${base}?series=${encodeURIComponent(route.series)}`
        : base;
    }
    case 'album': {
      const base = `/albums/${encodeURIComponent(route.id)}`;
      return route.photo !== undefined ? `${base}?photo=${route.photo}` : base;
    }
    case 'likes':
      return '/favorites';
    case 'marks':
      return '/bookmarks';
    case 'search': {
      const params = new URLSearchParams();
      if (route.q) params.set('q', route.q);
      if (route.domain) params.set('domain', route.domain);
      if (route.type) params.set('type', route.type);
      const qs = params.toString();
      return qs ? `/search?${qs}` : '/search';
    }
    case 'settings':
      return '/settings';
  }
}

export function resolveInternalHref(
  href: string,
  origin: string,
): string | null {
  if (!href) return null;
  try {
    const parsed = new URL(href, origin);
    if (parsed.origin !== origin) return null;
    if (parsed.pathname.startsWith('/api/')) return null;
    return normalizeAppPath(`${parsed.pathname}${parsed.search}`);
  } catch {
    return null;
  }
}
