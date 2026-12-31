import { useCallback, useEffect, useState } from 'react';

export type CurationKind = 'model' | 'album' | 'video';
export type CurationAction = 'like' | 'mark';

export type CurationBucket = {
  models: string[];
  albums: string[];
  videos: string[];
};

export type CurationStore = {
  likes: CurationBucket;
  marks: CurationBucket;
};

const storageName = 'folio-curation-v1';
const legacyStorageName = 'folio-favorites';
const CHANGE_EVENT = 'folio-curation-change';

const BUCKET_FIELD: Record<CurationKind, keyof CurationBucket> = {
  model: 'models',
  album: 'albums',
  video: 'videos',
};

export function emptyBucket(): CurationBucket {
  return { models: [], albums: [], videos: [] };
}

export function emptyCuration(): CurationStore {
  return { likes: emptyBucket(), marks: emptyBucket() };
}

function uniqueStrings(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && item && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function normalizeBucket(raw: unknown): CurationBucket {
  if (!raw || typeof raw !== 'object') return emptyBucket();
  const obj = raw as Record<string, unknown>;
  return {
    models: uniqueStrings(obj.models),
    albums: uniqueStrings(obj.albums),
    videos: uniqueStrings(obj.videos),
  };
}

export function readCuration(
  storage: Pick<Storage, 'getItem'> | null,
): CurationStore {
  if (!storage) return emptyCuration();
  try {
    const raw = storage.getItem(storageName);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        likes: normalizeBucket(parsed.likes),
        marks: normalizeBucket(parsed.marks),
      };
    }
    // Migrate legacy flat favorite IDs into likes.models if present.
    const legacy = storage.getItem(legacyStorageName);
    if (legacy) {
      const ids = uniqueStrings(JSON.parse(legacy));
      return {
        likes: { models: ids, albums: [], videos: [] },
        marks: emptyBucket(),
      };
    }
  } catch {
    return emptyCuration();
  }
  return emptyCuration();
}

export function hasCuration(
  store: CurationStore,
  action: CurationAction,
  kind: CurationKind,
  id: string,
): boolean {
  const bucket = action === 'like' ? store.likes : store.marks;
  return bucket[BUCKET_FIELD[kind]].includes(id);
}

export function countBucket(bucket: CurationBucket): number {
  return bucket.models.length + bucket.albums.length + bucket.videos.length;
}

export function firstNonEmptyTab(
  bucket: CurationBucket,
): 'models' | 'albums' | 'videos' {
  if (bucket.models.length > 0) return 'models';
  if (bucket.albums.length > 0) return 'albums';
  if (bucket.videos.length > 0) return 'videos';
  return 'models';
}

export function toggleCuration(
  action: CurationAction,
  kind: CurationKind,
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
): CurationStore {
  const current = readCuration(storage);
  const key = action === 'like' ? 'likes' : 'marks';
  const field = BUCKET_FIELD[kind];
  const list = current[key][field];
  const nextList = list.includes(id)
    ? list.filter((value) => value !== id)
    : [...list, id];
  const next: CurationStore = {
    ...current,
    [key]: {
      ...current[key],
      [field]: nextList,
    },
  };
  try {
    storage?.setItem(storageName, JSON.stringify(next));
  } catch {
    return next;
  }
  return next;
}

function browserStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function useCurationStore(): CurationStore {
  const [store, setStore] = useState<CurationStore>(() =>
    readCuration(browserStorage()),
  );
  useEffect(() => {
    const sync = () => setStore(readCuration(browserStorage()));
    sync();
    if (typeof window === 'undefined') return;
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return store;
}

export function useCurationItem(kind: CurationKind, id: string) {
  const read = useCallback(() => {
    const store = readCuration(browserStorage());
    return {
      liked: hasCuration(store, 'like', kind, id),
      marked: hasCuration(store, 'mark', kind, id),
    };
  }, [kind, id]);

  const [state, setState] = useState(read);

  useEffect(() => {
    const sync = () => setState(read());
    sync();
    if (typeof window === 'undefined') return;
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, [read]);

  const toggleLike = useCallback(() => {
    const next = toggleCuration('like', kind, id, browserStorage());
    setState({
      liked: hasCuration(next, 'like', kind, id),
      marked: hasCuration(next, 'mark', kind, id),
    });
    if (typeof window !== 'undefined')
      window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [kind, id]);

  const toggleMark = useCallback(() => {
    const next = toggleCuration('mark', kind, id, browserStorage());
    setState({
      liked: hasCuration(next, 'like', kind, id),
      marked: hasCuration(next, 'mark', kind, id),
    });
    if (typeof window !== 'undefined')
      window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [kind, id]);

  return { ...state, toggleLike, toggleMark };
}
