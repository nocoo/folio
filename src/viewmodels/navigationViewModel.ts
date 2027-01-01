import type { Route } from './routerViewModel';

export type NavEntry = {
  hash: string;
  scrollTop: number;
};

export type NavTransition = {
  hash: string;
  restoreScroll: number;
  restored: boolean;
};

export type ExternalHashSync = {
  action: 'noop' | 'back' | 'forward' | 'push';
  restoreScroll: number | null;
  restored: boolean;
};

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

export function createNavigationHistory(initialHash: string, maxEntries = 30) {
  let stack: NavEntry[] = [{ hash: initialHash, scrollTop: 0 }];
  let cursor = 0;
  const scrollByHash = new Map<string, number>();

  function rememberScroll(hash: string, scrollTop: number) {
    const safe = Math.max(0, Math.round(scrollTop));
    if (scrollByHash.has(hash)) scrollByHash.delete(hash);
    scrollByHash.set(hash, safe);
    while (scrollByHash.size > maxEntries * 2) {
      const oldest = scrollByHash.keys().next().value;
      if (oldest === undefined) break;
      scrollByHash.delete(oldest);
    }
    return safe;
  }

  return {
    current(): NavEntry {
      return stack[cursor];
    },
    canGoBack(): boolean {
      return cursor > 0;
    },
    previousHash(): string | null {
      return cursor > 0 ? stack[cursor - 1].hash : null;
    },
    depth(): number {
      return cursor;
    },
    push(nextHash: string, currentScrollTop: number): NavTransition {
      const saved = rememberScroll(stack[cursor].hash, currentScrollTop);
      stack[cursor] = { ...stack[cursor], scrollTop: saved };
      if (nextHash === stack[cursor].hash) {
        return { hash: nextHash, restoreScroll: 0, restored: false };
      }
      stack = stack.slice(0, cursor + 1);
      stack.push({ hash: nextHash, scrollTop: 0 });
      if (stack.length > maxEntries) {
        stack = stack.slice(stack.length - maxEntries);
      }
      cursor = stack.length - 1;
      return { hash: nextHash, restoreScroll: 0, restored: false };
    },
    root(nextHash: string, currentScrollTop: number): NavTransition {
      rememberScroll(stack[cursor].hash, currentScrollTop);
      stack = [{ hash: nextHash, scrollTop: 0 }];
      cursor = 0;
      return { hash: nextHash, restoreScroll: 0, restored: false };
    },
    replace(nextHash: string, currentScrollTop: number): NavTransition {
      const saved = rememberScroll(nextHash, currentScrollTop);
      stack[cursor] = { hash: nextHash, scrollTop: saved };
      return { hash: nextHash, restoreScroll: saved, restored: false };
    },
    pop(currentScrollTop: number): NavTransition | null {
      if (cursor <= 0) return null;
      const saved = rememberScroll(stack[cursor].hash, currentScrollTop);
      stack[cursor] = { ...stack[cursor], scrollTop: saved };
      cursor -= 1;
      const target = stack[cursor];
      return {
        hash: target.hash,
        restoreScroll: target.scrollTop,
        restored: true,
      };
    },
    syncExternalHash(
      nextHash: string,
      currentScrollTop: number,
    ): ExternalHashSync {
      if (nextHash === stack[cursor].hash) {
        return { action: 'noop', restoreScroll: null, restored: false };
      }
      const saved = rememberScroll(stack[cursor].hash, currentScrollTop);
      stack[cursor] = { ...stack[cursor], scrollTop: saved };

      if (cursor > 0 && stack[cursor - 1].hash === nextHash) {
        cursor -= 1;
        return {
          action: 'back',
          restoreScroll: stack[cursor].scrollTop,
          restored: true,
        };
      }
      if (cursor + 1 < stack.length && stack[cursor + 1].hash === nextHash) {
        cursor += 1;
        return {
          action: 'forward',
          restoreScroll: stack[cursor].scrollTop,
          restored: true,
        };
      }
      for (let i = cursor - 2; i >= 0; i -= 1) {
        if (stack[i].hash === nextHash) {
          cursor = i;
          return {
            action: 'back',
            restoreScroll: stack[i].scrollTop,
            restored: true,
          };
        }
      }
      const priorScroll = scrollByHash.get(nextHash) ?? 0;
      stack = stack.slice(0, cursor + 1);
      stack.push({ hash: nextHash, scrollTop: priorScroll });
      if (stack.length > maxEntries) {
        stack = stack.slice(stack.length - maxEntries);
      }
      cursor = stack.length - 1;
      return {
        action: 'push',
        restoreScroll: priorScroll,
        restored: scrollByHash.has(nextHash),
      };
    },
  };
}

export function resolveFallbackBackRoute(
  route: Route,
  context: {
    album?: { model: string; modelName: string; series: string } | null;
    seriesName?: string | null;
  } = {},
): { route: Route; label: string } | null {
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
