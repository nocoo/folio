import {
  type Route,
  formatRoute,
  normalizeAppPath,
  parseRoute,
} from './routerViewModel';

export type HistoryEntryState = {
  __folio: 1;
  idx: number;
  key: string;
  depth: number;
};

export type NavMode = 'push' | 'root' | 'replace';

export type NavRecord = HistoryEntryState & {
  path: string;
};

export type NavigationSnapshot = {
  route: Route;
  path: string;
  key: string;
  idx: number;
  depth: number;
  canGoBack: boolean;
  restoreScroll: number | null;
  restored: boolean;
};

export interface HistoryAdapter {
  getPath(): string;
  getState(): unknown;
  pushState(state: HistoryEntryState, path: string): void;
  replaceState(state: HistoryEntryState, path: string): void;
  go(delta: number): void;
  setManualScrollRestoration?(): void;
}

export interface PageStateCache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
  delete(key: string): void;
  clear(): void;
  size(): number;
}

export function createPageStateCache(maxEntries = 24): PageStateCache {
  const store = new Map<string, unknown>();
  return {
    get<T>(key: string): T | undefined {
      if (!store.has(key)) return undefined;
      const value = store.get(key) as T;
      store.delete(key);
      store.set(key, value);
      return value;
    },
    set<T>(key: string, value: T): void {
      if (store.has(key)) store.delete(key);
      store.set(key, value);
      while (store.size > maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
    },
    delete(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    },
  };
}

export function isFolioHistoryState(
  value: unknown,
): value is HistoryEntryState {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.__folio === 1 &&
    typeof rec.idx === 'number' &&
    Number.isInteger(rec.idx) &&
    rec.idx >= 0 &&
    typeof rec.key === 'string' &&
    rec.key.length > 0 &&
    typeof rec.depth === 'number' &&
    Number.isInteger(rec.depth) &&
    rec.depth >= 0
  );
}

export function createHistoryRouter(
  adapter: HistoryAdapter,
  { maxScrollEntries = 60 }: { maxScrollEntries?: number } = {},
) {
  adapter.setManualScrollRestoration?.();

  let seq = 0;
  const nextKey = () => `f-${++seq}`;
  const scrollByKey = new Map<string, number>();
  const scrollByPath = new Map<string, number>();
  const timeline = new Map<number, NavRecord>();

  function setBounded(map: Map<string, number>, key: string, value: number) {
    const safe = Math.max(0, Math.round(value));
    if (map.has(key)) map.delete(key);
    map.set(key, safe);
    while (map.size > maxScrollEntries) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    return safe;
  }

  function rememberScroll(record: NavRecord, scrollTop: number) {
    setBounded(scrollByKey, record.key, scrollTop);
    setBounded(scrollByPath, record.path, scrollTop);
  }

  function pruneTimelineAfter(idx: number) {
    for (const key of timeline.keys()) {
      if (key > idx) timeline.delete(key);
    }
  }

  function makeState(
    idx: number,
    key: string,
    depth: number,
  ): HistoryEntryState {
    return { __folio: 1, idx, key, depth };
  }

  function toSnapshot(
    record: NavRecord,
    restoreScroll: number | null,
    restored: boolean,
  ): NavigationSnapshot {
    return {
      route: parseRoute(record.path),
      path: record.path,
      key: record.key,
      idx: record.idx,
      depth: record.depth,
      canGoBack: record.depth > 0,
      restoreScroll,
      restored,
    };
  }

  const bootRawPath = normalizeAppPath(adapter.getPath());
  const bootRoute = parseRoute(bootRawPath);
  const bootCanonicalPath = formatRoute(bootRoute);
  const existing = adapter.getState();

  let current: NavRecord;
  if (isFolioHistoryState(existing)) {
    current = { ...existing, path: bootCanonicalPath };
    if (bootCanonicalPath !== bootRawPath) {
      adapter.replaceState(
        makeState(current.idx, current.key, current.depth),
        bootCanonicalPath,
      );
    }
  } else {
    const state = makeState(0, nextKey(), 0);
    current = { ...state, path: bootCanonicalPath };
    adapter.replaceState(state, bootCanonicalPath);
  }
  timeline.set(current.idx, current);

  return {
    current(): NavigationSnapshot {
      return toSnapshot(current, null, false);
    },
    canGoBack(): boolean {
      return current.depth > 0;
    },
    navigate(
      next: Route,
      mode: NavMode,
      currentScrollTop: number,
    ): NavigationSnapshot {
      const nextPath = formatRoute(next);
      if (mode === 'replace') {
        const state = makeState(current.idx, current.key, current.depth);
        current = { ...state, path: nextPath };
        timeline.set(current.idx, current);
        adapter.replaceState(state, nextPath);
        rememberScroll(current, currentScrollTop);
        return toSnapshot(current, null, false);
      }

      rememberScroll(current, currentScrollTop);
      if (nextPath === current.path) {
        return toSnapshot(current, 0, false);
      }

      const nextIdx = current.idx + 1;
      const nextDepth = mode === 'root' ? 0 : current.depth + 1;
      const nextState = makeState(nextIdx, nextKey(), nextDepth);
      pruneTimelineAfter(current.idx);
      current = { ...nextState, path: nextPath };
      timeline.set(current.idx, current);
      adapter.pushState(nextState, nextPath);
      return toSnapshot(current, 0, false);
    },
    /**
     * Navigate to an in-app path (e.g. breadcrumb link). If the path matches an
     * ancestor in the active drill-down flow, jumps back via history.go(delta)
     * so browser history stays clean and the ancestor's exact scroll restores.
     */
    navigatePath(
      rawPath: string,
      currentScrollTop: number,
    ): NavigationSnapshot | null {
      const nextRoute = parseRoute(rawPath);
      const nextPath = formatRoute(nextRoute);
      if (nextPath === current.path) {
        return toSnapshot(current, 0, false);
      }
      for (let step = 1; step <= current.depth; step += 1) {
        const ancestor = timeline.get(current.idx - step);
        if (ancestor && ancestor.path === nextPath) {
          rememberScroll(current, currentScrollTop);
          adapter.go(-step);
          return null;
        }
      }
      return this.navigate(nextRoute, 'push', currentScrollTop);
    },
    back(currentScrollTop: number): boolean {
      if (current.depth <= 0) return false;
      rememberScroll(current, currentScrollTop);
      adapter.go(-1);
      return true;
    },
    handlePopState(
      rawPath: string,
      rawState: unknown,
      leavingScrollTop: number,
    ): NavigationSnapshot {
      rememberScroll(current, leavingScrollTop);
      const canonical = formatRoute(parseRoute(rawPath));

      if (isFolioHistoryState(rawState)) {
        const hasKeyScroll = scrollByKey.has(rawState.key);
        const hasPathScroll = scrollByPath.has(canonical);
        const restoreScroll =
          scrollByKey.get(rawState.key) ?? scrollByPath.get(canonical) ?? 0;
        current = { ...rawState, path: canonical };
        timeline.set(current.idx, current);
        return toSnapshot(
          current,
          restoreScroll,
          hasKeyScroll || hasPathScroll,
        );
      }

      const fallbackState = makeState(current.idx + 1, nextKey(), 0);
      const hasPathScroll = scrollByPath.has(canonical);
      const restoreScroll = scrollByPath.get(canonical) ?? 0;
      current = { ...fallbackState, path: canonical };
      timeline.set(current.idx, current);
      adapter.replaceState(fallbackState, canonical);
      return toSnapshot(current, restoreScroll, hasPathScroll);
    },
  };
}

export function createBrowserHistoryAdapter(
  win: Pick<Window, 'location' | 'history'> = window,
): HistoryAdapter {
  return {
    getPath: () => `${win.location.pathname}${win.location.search}`,
    getState: () => win.history.state,
    pushState: (state, path) => win.history.pushState(state, '', path),
    replaceState: (state, path) => win.history.replaceState(state, '', path),
    go: (delta) => win.history.go(delta),
    setManualScrollRestoration() {
      if ('scrollRestoration' in win.history) {
        win.history.scrollRestoration = 'manual';
      }
    },
  };
}

export function resolveFallbackBackRoute(
  route: Route,
  context: {
    album?: { model: string; modelName: string; series: string } | null;
    title?: { series: string; seriesName: string } | null;
    timelineEvent?: { series: string; seriesName: string; year: number } | null;
    seriesName?: string | null;
  } = {},
): { route: Route; label: string } | null {
  if (route.page === 'timeline_event' && context.timelineEvent) {
    return {
      route: {
        page: 'timeline',
        id: context.timelineEvent.series,
        view: 'grid',
        year: context.timelineEvent.year,
      },
      label: `Back to ${context.timelineEvent.seriesName || 'Timeline'}`,
    };
  }
  if (route.page === 'title' && context.title) {
    return {
      route: { page: 'cinema', id: context.title.series },
      label: `Back to ${context.title.seriesName || context.title.series}`,
    };
  }
  if (route.page === 'course_title' && context.title) {
    return {
      route: { page: 'courses', id: context.title.series },
      label: `Back to ${context.title.seriesName || context.title.series}`,
    };
  }
  if (route.page === 'radio_title' && context.title) {
    return {
      route: { page: 'radio', id: context.title.series },
      label: `Back to ${context.title.seriesName || context.title.series}`,
    };
  }
  if (route.page === 'album' && context.album) {
    return {
      route: {
        page: 'model',
        id: context.album.model,
        series: context.album.series,
      },
      label: `Back to ${context.album.modelName}`,
    };
  }
  if (route.page === 'model') {
    if (route.series) {
      return {
        route: { page: 'series', id: route.series, view: 'models' },
        label: `Back to ${context.seriesName || 'series'}`,
      };
    }
    return {
      route: { page: 'models' },
      label: 'Back to Models',
    };
  }
  return null;
}
