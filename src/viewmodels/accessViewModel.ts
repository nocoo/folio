import type { Auth, Series, SeriesDomain } from '../api/types';
import type { Route } from './routerViewModel';

export type SidebarGroupId = 'media' | 'knowledge';

export type ModuleMeta = {
  domain: SeriesDomain;
  label: string;
  group: SidebarGroupId;
  description: string;
};

export const CANONICAL_MODULES: readonly ModuleMeta[] = [
  {
    domain: 'cinema',
    label: 'Cinema',
    group: 'media',
    description: 'Movies, TV shows & collections',
  },
  {
    domain: 'timeline',
    label: 'Moments',
    group: 'media',
    description: 'Chronological photo & video timeline',
  },
  {
    domain: 'visual',
    label: 'Galleries',
    group: 'media',
    description: 'Models, photo sets & visual reels',
  },
  {
    domain: 'books',
    label: 'Books',
    group: 'knowledge',
    description: 'EPUB & PDF reading library',
  },
  {
    domain: 'courses',
    label: 'Courses',
    group: 'knowledge',
    description: 'Video lectures & workshops',
  },
  {
    domain: 'radio',
    label: 'Radio',
    group: 'knowledge',
    description: 'Audio programs & spoken series',
  },
];

export const MODULE_BY_DOMAIN: Record<SeriesDomain, ModuleMeta> = {
  cinema: CANONICAL_MODULES[0],
  timeline: CANONICAL_MODULES[1],
  visual: CANONICAL_MODULES[2],
  books: CANONICAL_MODULES[3],
  courses: CANONICAL_MODULES[4],
  radio: CANONICAL_MODULES[5],
};

export function moduleLabel(domain?: SeriesDomain | null): string {
  if (!domain) return 'Galleries';
  return MODULE_BY_DOMAIN[domain]?.label || 'Galleries';
}

export function defaultRouteForSeries(series: Series): Route {
  const domain = series.domain || 'visual';
  if (domain === 'cinema') return { page: 'cinema', id: series.id };
  if (domain === 'timeline')
    return { page: 'timeline', id: series.id, view: 'waterfall' };
  if (domain === 'books') return { page: 'books', id: series.id };
  if (domain === 'courses') return { page: 'courses', id: series.id };
  if (domain === 'radio') return { page: 'radio', id: series.id };
  return { page: 'series', id: series.id, view: 'models' };
}

export function isSeriesLockedByAuth(
  auth: Auth | null | undefined,
  series: Pick<Series, 'id' | 'domain' | 'locked'>,
): boolean {
  if (!auth || !auth.hasProtection || auth.unlocked) return false;
  if (series.locked) return true;
  if (auth.lockedSeriesIds?.includes(series.id)) return true;
  const domain = series.domain || 'visual';
  if (auth.lockedDomains?.includes(domain)) return true;
  return false;
}

export function isDomainLockedByAuth(
  auth: Auth | null | undefined,
  domain: SeriesDomain,
  allSeries: readonly Series[] = [],
): boolean {
  if (!auth || !auth.hasProtection || auth.unlocked) return false;
  if (auth.lockedDomains?.includes(domain)) return true;
  const enabledInDomain = allSeries.filter(
    (s) => s.enabled !== false && (s.domain || 'visual') === domain,
  );
  if (enabledInDomain.length === 0) return false;
  return enabledInDomain.every((s) => isSeriesLockedByAuth(auth, s));
}

export function isDomainPartiallyLocked(
  auth: Auth | null | undefined,
  domain: SeriesDomain,
  allSeries: readonly Series[],
): boolean {
  if (!auth || !auth.hasProtection || auth.unlocked) return false;
  const enabledInDomain = allSeries.filter(
    (s) => s.enabled !== false && (s.domain || 'visual') === domain,
  );
  return enabledInDomain.some((s) => isSeriesLockedByAuth(auth, s));
}

export type RouteLockState = {
  locked: boolean;
  label: string;
  domain?: SeriesDomain;
  seriesId?: string;
};

export function getRouteLockState(
  route: Route,
  auth: Auth | null | undefined,
  allSeries: readonly Series[],
): RouteLockState {
  if (!auth || !auth.hasProtection || auth.unlocked) {
    return { locked: false, label: '' };
  }
  if (auth.allProtected) {
    return { locked: true, label: 'Folio' };
  }
  if (route.page === 'settings') {
    return { locked: true, label: 'Settings' };
  }
  if (route.page === 'models') {
    if (isDomainLockedByAuth(auth, 'visual', allSeries)) {
      return { locked: true, label: moduleLabel('visual'), domain: 'visual' };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'model') {
    if (route.series) {
      const target = allSeries.find((s) => s.id === route.series);
      if (target && isSeriesLockedByAuth(auth, target)) {
        return {
          locked: true,
          label: target.name,
          domain: target.domain || 'visual',
          seriesId: target.id,
        };
      }
    }
    if (isDomainLockedByAuth(auth, 'visual', allSeries)) {
      return { locked: true, label: moduleLabel('visual'), domain: 'visual' };
    }
    return { locked: false, label: '' };
  }
  if (
    route.page === 'series' ||
    route.page === 'cinema' ||
    route.page === 'timeline' ||
    route.page === 'books' ||
    route.page === 'courses' ||
    route.page === 'radio'
  ) {
    const target = allSeries.find((s) => s.id === route.id);
    if (target && isSeriesLockedByAuth(auth, target)) {
      const domain = target.domain || 'visual';
      return {
        locked: true,
        label: target.name || moduleLabel(domain),
        domain,
        seriesId: target.id,
      };
    }
    const routeDomain: SeriesDomain =
      route.page === 'series' ? 'visual' : route.page;
    if (isDomainLockedByAuth(auth, routeDomain, allSeries)) {
      return {
        locked: true,
        label: moduleLabel(routeDomain),
        domain: routeDomain,
      };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'album') {
    if (isDomainLockedByAuth(auth, 'visual', allSeries)) {
      return { locked: true, label: moduleLabel('visual'), domain: 'visual' };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'title') {
    if (isDomainLockedByAuth(auth, 'cinema', allSeries)) {
      return { locked: true, label: moduleLabel('cinema'), domain: 'cinema' };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'course_title') {
    if (isDomainLockedByAuth(auth, 'courses', allSeries)) {
      return { locked: true, label: moduleLabel('courses'), domain: 'courses' };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'radio_title') {
    if (isDomainLockedByAuth(auth, 'radio', allSeries)) {
      return { locked: true, label: moduleLabel('radio'), domain: 'radio' };
    }
    return { locked: false, label: '' };
  }
  if (route.page === 'timeline_event') {
    if (isDomainLockedByAuth(auth, 'timeline', allSeries)) {
      return {
        locked: true,
        label: moduleLabel('timeline'),
        domain: 'timeline',
      };
    }
    return { locked: false, label: '' };
  }
  return { locked: false, label: '' };
}

export function findFirstPublicRoute(
  auth: Auth | null | undefined,
  allSeries: readonly Series[],
): Route {
  const enabled = allSeries.filter((s) => s.enabled !== false);
  for (const mod of CANONICAL_MODULES) {
    const candidates = enabled.filter(
      (s) => (s.domain || 'visual') === mod.domain,
    );
    const unlocked = candidates.find((s) => !isSeriesLockedByAuth(auth, s));
    if (unlocked) return defaultRouteForSeries(unlocked);
  }
  if (enabled[0]) return defaultRouteForSeries(enabled[0]);
  return { page: 'series', id: '', view: 'models' };
}

export type SidebarModuleEntry = {
  domain: SeriesDomain;
  label: string;
  group: SidebarGroupId;
  series: Series[];
  primarySeries: Series;
  targetRoute: Route;
  locked: boolean;
  partialLock: boolean;
  count: number;
};

export type SidebarModel = {
  media: SidebarModuleEntry[];
  knowledge: SidebarModuleEntry[];
};

function seriesPrimaryCount(s: Series): number {
  const domain = s.domain || 'visual';
  if (domain === 'cinema' || domain === 'courses' || domain === 'radio') {
    return s.titles ?? 0;
  }
  if (domain === 'timeline') return s.timelineEvents ?? 0;
  if (domain === 'books') return s.books ?? 0;
  return s.albums ?? 0;
}

export function buildSidebarModel(
  allSeries: readonly Series[],
  auth: Auth | null | undefined,
): SidebarModel {
  const enabled = allSeries.filter((s) => s.enabled !== false);
  const media: SidebarModuleEntry[] = [];
  const knowledge: SidebarModuleEntry[] = [];

  for (const mod of CANONICAL_MODULES) {
    const list = enabled.filter((s) => (s.domain || 'visual') === mod.domain);
    if (!list.length) continue;
    const unlockedList = list.filter((s) => !isSeriesLockedByAuth(auth, s));
    const locked =
      isDomainLockedByAuth(auth, mod.domain, enabled) ||
      unlockedList.length === 0;
    const partialLock =
      !locked && isDomainPartiallyLocked(auth, mod.domain, enabled);
    const primarySeries = unlockedList[0] ?? list[0];
    const count = locked
      ? 0
      : unlockedList.reduce((sum, s) => sum + seriesPrimaryCount(s), 0);
    const entry: SidebarModuleEntry = {
      domain: mod.domain,
      label: mod.label,
      group: mod.group,
      series: list,
      primarySeries,
      targetRoute: defaultRouteForSeries(primarySeries),
      locked,
      partialLock,
      count,
    };
    if (mod.group === 'media') media.push(entry);
    else knowledge.push(entry);
  }

  return { media, knowledge };
}

export function isRouteInDomain(
  route: Route,
  domain: SeriesDomain,
  allSeries: readonly Series[],
): boolean {
  switch (route.page) {
    case 'cinema':
    case 'title':
      return domain === 'cinema';
    case 'timeline':
    case 'timeline_event':
      return domain === 'timeline';
    case 'books':
      return domain === 'books';
    case 'courses':
    case 'course_title':
      return domain === 'courses';
    case 'radio':
    case 'radio_title':
      return domain === 'radio';
    case 'models':
    case 'model':
    case 'album':
      return domain === 'visual';
    case 'series': {
      const target = allSeries.find((s) => s.id === route.id);
      return (target?.domain || 'visual') === domain;
    }
    default:
      return false;
  }
}
