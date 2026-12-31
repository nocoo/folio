import { useCallback, useEffect, useState } from 'react';
const key = 'folio-favorites';
const event = 'folio-favorites-change';
export function favoriteIds(
  storage: Pick<Storage, 'getItem'> | null,
): string[] {
  try {
    const value = JSON.parse(storage?.getItem(key) || '[]');
    return Array.isArray(value)
      ? value.filter((id) => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}
export function toggleFavorite(
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
) {
  const ids = favoriteIds(storage);
  const next = ids.includes(id)
    ? ids.filter((value) => value !== id)
    : [...ids, id];
  try {
    storage?.setItem(key, JSON.stringify(next));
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
export function useFavorite(id: string) {
  const read = useCallback(
    () => favoriteIds(browserStorage()).includes(id),
    [id],
  );
  const [active, setActive] = useState(read);
  useEffect(() => {
    const update = () => setActive(read());
    update();
    if (typeof window === 'undefined') return;
    window.addEventListener(event, update);
    return () => window.removeEventListener(event, update);
  }, [read]);
  const toggle = () => {
    setActive(toggleFavorite(id, browserStorage()).includes(id));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(event));
  };
  return { active, toggle };
}
