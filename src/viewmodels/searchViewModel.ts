import type { Client } from '../api/client';
import type { CurationCounts, EntityType, SearchResponse } from '../api/types';
import { CURATION_TABS, emptyCurationCounts } from './curationViewModel';
import { PAGE_SIZE } from './paginationViewModel';

export function emptySearchResponse(query = ''): SearchResponse {
  return {
    query,
    counts: emptyCurationCounts(),
    series: [],
    models: [],
    albums: [],
    videos: [],
    images: [],
    titles: [],
    timelineEvents: [],
    timelineAssets: [],
    books: [],
  };
}

export function firstNonEmptySearchTab(counts: CurationCounts): EntityType {
  for (const tab of CURATION_TABS) {
    if ((counts[tab.value] ?? 0) > 0) return tab.value;
  }
  return 'model';
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
  };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function isGlobalSearchShortcut(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  target?: EventTarget | null;
}): boolean {
  if (event.isComposing || event.altKey) return false;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    return true;
  }
  if (
    !event.metaKey &&
    !event.ctrlKey &&
    event.key === '/' &&
    !isEditableTarget(event.target ?? null)
  ) {
    return true;
  }
  return false;
}

export function searchViewModel(client: Client) {
  let seq = 0;
  return {
    cancel() {
      seq++;
      return seq;
    },
    isCurrent(token: number) {
      return token === seq;
    },
    async queryPalette(q: string, limit = 6): Promise<SearchResponse | null> {
      const clean = q.trim();
      const id = ++seq;
      if (!clean) return emptySearchResponse('');
      const res = await client.search({ q: clean, mode: 'palette', limit });
      return id === seq ? res : null;
    },
    async queryPage(
      q: string,
      type: EntityType,
      page = 1,
      pageSize = PAGE_SIZE,
    ): Promise<SearchResponse | null> {
      const clean = q.trim();
      const id = ++seq;
      if (!clean) return emptySearchResponse('');
      const res = await client.search({
        q: clean,
        type,
        mode: 'page',
        page,
        pageSize,
      });
      return id === seq ? res : null;
    },
  };
}
