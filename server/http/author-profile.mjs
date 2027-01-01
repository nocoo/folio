import { createHash } from 'node:crypto';

export const AUTHOR_PROFILE_URL = 'https://lizheng.blog/api/authors/profile';
export const AUTHOR_PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const AUTHOR_PROFILE_CACHE_MAX = 64;
const FETCH_TIMEOUT_MS = 2500;
const EMPTY_PROFILE = Object.freeze({ name: null, avatar: null });

export function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

export function hashEmail(email) {
  return createHash('sha256').update(normalizeEmail(email)).digest('hex');
}

export function sanitizeAvatarUrl(avatar) {
  if (typeof avatar !== 'string' || !avatar.trim()) return null;
  try {
    const parsed = new URL(avatar.trim());
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

export function parseAuthorProfile(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ...EMPTY_PROFILE };
  }
  const name =
    typeof data.name === 'string' && data.name.trim().length > 0
      ? data.name.trim()
      : null;
  const avatar = sanitizeAvatarUrl(data.avatar);
  return { name, avatar };
}

function skipLookup(email) {
  const normalized = normalizeEmail(email);
  return (
    !normalized ||
    !normalized.includes('@') ||
    normalized.endsWith('.test') ||
    normalized.endsWith('.invalid')
  );
}

export function createAuthorProfileClient(options = {}) {
  const fetcher = options.fetcher || globalThis.fetch;
  const ttlMs = options.ttlMs ?? AUTHOR_PROFILE_CACHE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const maxEntries = options.maxEntries ?? AUTHOR_PROFILE_CACHE_MAX;
  const cache = new Map();

  function setCache(key, profile, now) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, { profile, exp: now + ttlMs });
    while (cache.size > maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  return async function lookupAuthorProfile(email) {
    if (skipLookup(email) || typeof fetcher !== 'function') {
      return { ...EMPTY_PROFILE };
    }
    const hash = hashEmail(email);
    const now = Date.now();
    const cached = cache.get(hash);
    if (cached && cached.exp > now) {
      return cached.profile;
    }

    try {
      const res = await fetcher(`${AUTHOR_PROFILE_URL}?hash=${hash}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) {
        const miss = { ...EMPTY_PROFILE };
        setCache(hash, miss, now);
        return miss;
      }
      if (!res.ok) return { ...EMPTY_PROFILE };
      const profile = parseAuthorProfile(await res.json());
      setCache(hash, profile, now);
      return profile;
    } catch {
      return { ...EMPTY_PROFILE };
    }
  };
}
