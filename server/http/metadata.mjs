import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  ARTWORK_SIZES,
  DEFAULT_TMDB_API_BASE,
  DEFAULT_TMDB_IMAGE_BASE,
  QUERY_CACHE_TTL_MS,
  artworkCacheRelPath,
  buildTmdbImageUrl,
  classifyMatchCandidates,
  computeMetadataExpiry,
  isTmdbV3ApiKey,
  maskSecretToken,
  normalizeBaseUrl,
  normalizeTmdbDetail,
  parseDirectMatchInput,
  parseMediaQuery,
  scoreTmdbCandidate,
} from '../domain/metadata.mjs';

const MAX_ARTWORK_BYTES = 10 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 12_000;
const TEST_TIMEOUT_MS = 6_000;
const BANGUMI_API_BASE = 'https://api.bgm.tv';

let appliedProxyUrl = null;

export function applyGlobalProxy(proxyUrl) {
  const normalized = String(proxyUrl || '').trim();
  if (normalized === appliedProxyUrl) return;
  appliedProxyUrl = normalized;
  if (typeof http.setGlobalProxyFromEnv !== 'function') return;
  try {
    if (normalized) {
      http.setGlobalProxyFromEnv({
        http_proxy: normalized,
        https_proxy: normalized,
        HTTP_PROXY: normalized,
        HTTPS_PROXY: normalized,
        no_proxy: '127.0.0.1,localhost,::1',
        NO_PROXY: '127.0.0.1,localhost,::1',
      });
    } else {
      http.setGlobalProxyFromEnv({});
    }
  } catch {
    // Ignore environments without global proxy env setter.
  }
}

function isValidImageBuffer(buf) {
  if (!buf || buf.length < 12 || buf.length > MAX_ARTWORK_BYTES) return false;
  // JPEG SOI
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG signature
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return true;
  }
  // WebP RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  return false;
}

class TokenBucket {
  constructor(ratePerSec = 15, burst = 15) {
    this.ratePerSec = Math.max(1, ratePerSec);
    this.capacity = Math.max(1, burst);
    this.tokens = this.capacity;
    this.lastRefill = Date.now();
  }

  async take(signal) {
    while (true) {
      if (signal?.aborted) {
        const err = new Error('Metadata scrape aborted');
        err.name = 'AbortError';
        throw err;
      }
      const now = Date.now();
      const elapsedSec = (now - this.lastRefill) / 1000;
      if (elapsedSec > 0) {
        this.tokens = Math.min(
          this.capacity,
          this.tokens + elapsedSec * this.ratePerSec,
        );
        this.lastRefill = now;
      }
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const waitMs = Math.max(
        5,
        Math.ceil(((1 - this.tokens) / this.ratePerSec) * 1000),
      );
      await sleepAbortable(waitMs, signal);
    }
  }
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Metadata scrape aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Metadata scrape aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class ArtworkCache {
  constructor(cacheDir, options = {}) {
    this.cacheDir = cacheDir;
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    this.inflight = new Map();
  }

  filePathFor(relKey) {
    const clean = String(relKey || '').replace(/^\/+/, '');
    if (!clean || clean.includes('..') || path.isAbsolute(clean)) return null;
    const resolved = path.resolve(this.cacheDir, clean);
    const base = path.resolve(this.cacheDir);
    if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
    return resolved;
  }

  async has(relKey) {
    const file = this.filePathFor(relKey);
    if (!file) return false;
    try {
      const stat = await fs.stat(file);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  async ensureTmdbImage(
    size,
    tmdbFilePath,
    { imageBase, proxyUrl, signal } = {},
  ) {
    if (!tmdbFilePath) return null;
    const relKey = artworkCacheRelPath(size, tmdbFilePath);
    const target = this.filePathFor(relKey);
    if (!target) return null;

    if (await this.has(relKey)) {
      return { cacheKey: relKey, file: target, downloaded: false };
    }

    const existing = this.inflight.get(relKey);
    if (existing) return existing;

    const job = (async () => {
      applyGlobalProxy(proxyUrl || '');
      const url = buildTmdbImageUrl(imageBase, size, tmdbFilePath);
      if (!url) return null;
      const combinedSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)])
        : AbortSignal.timeout(this.timeoutMs);

      const res = await this.fetchImpl(url, {
        headers: {
          Accept: 'image/jpeg,image/png,image/webp,*/*',
          'User-Agent': 'Folio/0.8.4',
        },
        signal: combinedSignal,
      });
      if (!res.ok) {
        const err = new Error(`Artwork HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!isValidImageBuffer(bytes)) {
        throw new Error('Invalid artwork image payload');
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fs.writeFile(tmp, bytes);
      try {
        await fs.rename(tmp, target);
      } catch (err) {
        await fs.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
      return {
        cacheKey: relKey,
        file: target,
        bytes: bytes.length,
        downloaded: true,
      };
    })();

    this.inflight.set(relKey, job);
    try {
      return await job;
    } finally {
      if (this.inflight.get(relKey) === job) this.inflight.delete(relKey);
    }
  }

  async stats() {
    let files = 0;
    let bytes = 0;
    const walk = async (dir) => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
          try {
            const st = await fs.stat(full);
            files += 1;
            bytes += st.size;
          } catch {
            // Skip disappeared entry.
          }
        }
      }
    };
    await walk(this.cacheDir);
    return { files, bytes };
  }

  async clear() {
    await fs.rm(this.cacheDir, { recursive: true, force: true });
    await fs.mkdir(this.cacheDir, { recursive: true });
  }
}

export class MetadataService {
  constructor({
    repo,
    dataDir,
    fetchImpl = fetch,
    ratePerSec = 15,
    maxConcurrency = 4,
    retryBaseMs = 1500,
    bangumiEnabled = true,
  }) {
    this.repo = repo;
    this.dataDir = dataDir;
    this.fetchImpl = fetchImpl;
    this.maxConcurrency = Math.max(1, maxConcurrency);
    this.retryBaseMs = Math.max(10, retryBaseMs);
    this.bangumiEnabled = bangumiEnabled;
    this.bucket = new TokenBucket(ratePerSec, ratePerSec);
    this.artworkCache = new ArtworkCache(
      path.join(dataDir, 'cache', 'artwork'),
      { fetchImpl },
    );
    this.#batchState = {
      running: false,
      seriesId: null,
      mode: null,
      total: 0,
      processed: 0,
      matched: 0,
      needsReview: 0,
      unmatched: 0,
      failed: 0,
      artworkDownloaded: 0,
      currentTitle: '',
      startedAt: null,
      finishedAt: null,
      lastError: null,
    };
    this.#batchAbort = null;
    this.#batchPromise = null;
  }

  #batchState;
  #batchAbort;
  #batchPromise;

  resolveConfig(overrides = {}) {
    const s = this.repo.getSettings();
    const token = String(
      overrides.tmdbToken !== undefined
        ? overrides.tmdbToken
        : s.tmdbToken || process.env.TMDB_TOKEN || '',
    ).trim();
    const proxyUrl = String(
      overrides.tmdbProxyUrl !== undefined
        ? overrides.tmdbProxyUrl
        : s.tmdbProxyUrl ||
            process.env.HTTPS_PROXY ||
            process.env.HTTP_PROXY ||
            '',
    ).trim();
    const apiBase = normalizeBaseUrl(
      overrides.tmdbApiBase !== undefined
        ? overrides.tmdbApiBase
        : s.tmdbApiBase,
      DEFAULT_TMDB_API_BASE,
    );
    const imageBase = normalizeBaseUrl(
      overrides.tmdbImageBase !== undefined
        ? overrides.tmdbImageBase
        : s.tmdbImageBase,
      DEFAULT_TMDB_IMAGE_BASE,
    );
    const autoScrape =
      overrides.tmdbAutoScrape !== undefined
        ? Boolean(overrides.tmdbAutoScrape)
        : s.tmdbAutoScrape !== false;
    return {
      token,
      tokenConfigured: Boolean(token),
      tokenMask: maskSecretToken(token),
      authMode: token ? (isTmdbV3ApiKey(token) ? 'api_key' : 'bearer') : 'none',
      proxyUrl,
      apiBase,
      imageBase,
      autoScrape,
    };
  }

  async tmdbRequest(endpointPath, params = {}, options = {}) {
    const cfg = this.resolveConfig(options.config);
    if (!cfg.token) {
      const err = new Error('TMDB API token is not configured');
      err.status = 400;
      err.code = 'TMDB_NOT_CONFIGURED';
      throw err;
    }

    const useCache = Boolean(options.cache);
    const cleanParams = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .sort(([a], [b]) => a.localeCompare(b));
    const cacheKey = useCache
      ? crypto
          .createHash('sha256')
          .update(
            `tmdb:${cfg.apiBase}:${endpointPath}?${cleanParams.map(([k, v]) => `${k}=${v}`).join('&')}`,
          )
          .digest('hex')
      : null;

    if (cacheKey) {
      const cached = this.repo.getMetadataQueryCache(cacheKey);
      if (cached) return cached;
    }

    applyGlobalProxy(cfg.proxyUrl);

    const url = new URL(`${cfg.apiBase}${endpointPath}`);
    for (const [k, v] of cleanParams) url.searchParams.set(k, String(v));
    const headers = {
      Accept: 'application/json',
      'User-Agent': 'Folio/0.8.4',
    };
    if (cfg.authMode === 'api_key') {
      url.searchParams.set('api_key', cfg.token);
    } else {
      headers.Authorization = `Bearer ${cfg.token}`;
    }

    const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    const maxAttempts = options.noRetry ? 1 : 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await this.bucket.take(options.signal);
      const signal = options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs);
      try {
        const res = await this.fetchImpl(url.toString(), { headers, signal });
        if (res.status === 401 || res.status === 403) {
          const err = new Error(
            'TMDB authentication failed (HTTP ' +
              res.status +
              ') — verify your API Read Access Token or v3 API Key',
          );
          err.status = res.status;
          err.code = 'TMDB_AUTH_ERROR';
          throw err;
        }
        if (res.status === 404) {
          const err = new Error(`TMDB resource not found: ${endpointPath}`);
          err.status = 404;
          err.code = 'TMDB_NOT_FOUND';
          throw err;
        }
        if (res.status === 429 || res.status >= 500) {
          if (attempt < maxAttempts) {
            const retryAfter = Number(res.headers.get('retry-after'));
            const waitMs =
              Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(10_000, retryAfter * 1000)
                : this.retryBaseMs * 2 ** (attempt - 1);
            await sleepAbortable(waitMs, options.signal);
            continue;
          }
          const err = new Error(`TMDB request failed with HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        if (!res.ok) {
          const err = new Error(`TMDB request failed with HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        const data = await res.json();
        if (cacheKey) {
          this.repo.setMetadataQueryCache(cacheKey, data, QUERY_CACHE_TTL_MS);
        }
        return data;
      } catch (err) {
        if (
          err?.name === 'AbortError' ||
          err?.code === 'TMDB_AUTH_ERROR' ||
          err?.code === 'TMDB_NOT_FOUND' ||
          attempt >= maxAttempts
        ) {
          throw err;
        }
        await sleepAbortable(
          this.retryBaseMs * 2 ** (attempt - 1),
          options.signal,
        );
      }
    }
    throw new Error('TMDB request exhausted retries');
  }

  async testConnection(overrides = {}) {
    const cfg = this.resolveConfig(overrides);
    if (!cfg.token) {
      return {
        ok: false,
        status: 400,
        error: 'TMDB API token is not configured',
        apiBase: cfg.apiBase,
        imageBase: cfg.imageBase,
        proxyConfigured: Boolean(cfg.proxyUrl),
      };
    }
    const started = Date.now();
    try {
      const data = await this.tmdbRequest(
        '/3/configuration',
        {},
        { config: overrides, timeoutMs: TEST_TIMEOUT_MS, noRetry: true },
      );
      return {
        ok: true,
        status: 200,
        latencyMs: Date.now() - started,
        authMode: cfg.authMode,
        apiBase: cfg.apiBase,
        imageBase: cfg.imageBase,
        proxyConfigured: Boolean(cfg.proxyUrl),
        secureBaseUrl: data?.images?.secure_base_url || null,
      };
    } catch (err) {
      return {
        ok: false,
        status: err?.status || 502,
        latencyMs: Date.now() - started,
        authMode: cfg.authMode,
        apiBase: cfg.apiBase,
        imageBase: cfg.imageBase,
        proxyConfigured: Boolean(cfg.proxyUrl),
        error:
          err?.message ||
          'Unable to reach TMDB — check network proxy or custom reverse proxy URL',
      };
    }
  }

  async #searchTmdb(mediaType, query, extra = {}, options = {}) {
    if (!query || !query.trim()) return [];
    const endpoint =
      mediaType === 'tv'
        ? '/3/search/tv'
        : mediaType === 'collection'
          ? '/3/search/collection'
          : '/3/search/movie';
    const data = await this.tmdbRequest(
      endpoint,
      {
        query: query.trim(),
        language: extra.language || 'zh-CN',
        include_adult: 'false',
        ...(mediaType === 'movie' && extra.primaryYear
          ? { primary_release_year: extra.primaryYear }
          : {}),
        ...(mediaType === 'movie' && extra.year ? { year: extra.year } : {}),
        ...(mediaType === 'tv' && extra.primaryYear
          ? { first_air_date_year: extra.primaryYear }
          : {}),
      },
      { ...options, cache: true },
    );
    return Array.isArray(data?.results) ? data.results : [];
  }

  async #lookupBangumiBridge(query, signal) {
    if (!this.bangumiEnabled || !query) return null;
    try {
      const url = `${BANGUMI_API_BASE}/search/subject/${encodeURIComponent(query)}?type=2&responseGroup=small&max_results=3`;
      const sig = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
        : AbortSignal.timeout(5000);
      const res = await this.fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Folio/0.8.4 (https://github.com/nocoo/folio)',
        },
        signal: sig,
      });
      if (!res.ok) return null;
      const data = await res.json();
      const first = Array.isArray(data?.list) ? data.list[0] : null;
      if (!first) return null;
      return {
        name: first.name_cn || first.name || '',
        originalName: first.name || '',
        year: /^\d{4}/.test(String(first.air_date || ''))
          ? Number(String(first.air_date).slice(0, 4))
          : null,
      };
    } catch {
      return null;
    }
  }

  async #findMatchForTitle(titleRow, signal) {
    const parsed = parseMediaQuery(titleRow);

    // Pass 0: Explicit TMDB ID or IMDb ID from folder tag or .nfo
    if (parsed.explicitIds.tmdbId) {
      const primaryType = parsed.mediaTypes[0] || 'movie';
      return {
        parsed,
        direct: {
          tmdbId: parsed.explicitIds.tmdbId,
          mediaType: titleRow.tmdbMediaType || primaryType,
          score: 1,
          reason: { code: 'explicit_tmdb_id' },
        },
      };
    }
    if (parsed.explicitIds.imdbId) {
      try {
        const found = await this.tmdbRequest(
          `/3/find/${encodeURIComponent(parsed.explicitIds.imdbId)}`,
          { external_source: 'imdb_id', language: 'zh-CN' },
          { signal, cache: true },
        );
        const movieHit = found?.movie_results?.[0];
        const tvHit = found?.tv_results?.[0];
        const pick =
          parsed.mediaTypes[0] === 'tv'
            ? tvHit
              ? { hit: tvHit, mediaType: 'tv' }
              : movieHit
                ? { hit: movieHit, mediaType: 'movie' }
                : null
            : movieHit
              ? { hit: movieHit, mediaType: 'movie' }
              : tvHit
                ? { hit: tvHit, mediaType: 'tv' }
                : null;
        if (pick) {
          return {
            parsed,
            direct: {
              tmdbId: Number(pick.hit.id),
              mediaType: pick.mediaType,
              score: 1,
              reason: { code: 'explicit_imdb_id' },
            },
          };
        }
      } catch {
        // Fall through to title search.
      }
    }

    const scored = [];
    const primaryType = parsed.mediaTypes[0] || 'movie';
    const secondaryType = parsed.mediaTypes[1] || null;
    const collect = (items, mediaType) => {
      for (const item of items.slice(0, 8)) {
        scored.push(scoreTmdbCandidate(parsed, item, { mediaType }));
      }
    };
    const hasStrongMatch = () =>
      scored.some((c) => c.score >= 0.9 && !c.yearConflict);

    // Pass 1: English title + primary release year
    if (parsed.enTitle && parsed.year) {
      collect(
        await this.#searchTmdb(
          primaryType,
          parsed.enTitle,
          { primaryYear: parsed.year },
          { signal },
        ),
        primaryType,
      );
    }

    // Pass 2: Chinese title + primary release year
    if (!hasStrongMatch() && parsed.zhTitle && parsed.year) {
      collect(
        await this.#searchTmdb(
          primaryType,
          parsed.zhTitle,
          { primaryYear: parsed.year },
          { signal },
        ),
        primaryType,
      );
    }

    // Pass 3: Relaxed year search (catches ±1 year festival vs release & surfaces year conflicts)
    if (!hasStrongMatch() && parsed.year) {
      if (parsed.enTitle) {
        collect(
          await this.#searchTmdb(primaryType, parsed.enTitle, {}, { signal }),
          primaryType,
        );
      }
      if (!hasStrongMatch() && parsed.zhTitle) {
        collect(
          await this.#searchTmdb(primaryType, parsed.zhTitle, {}, { signal }),
          primaryType,
        );
      }
    }

    // Pass 4: No-year primary search + altTitles + sequel collection shorthand (e.g. "指环王1")
    if (!parsed.year) {
      if (parsed.enTitle) {
        collect(
          await this.#searchTmdb(primaryType, parsed.enTitle, {}, { signal }),
          primaryType,
        );
      }
      if (!hasStrongMatch() && parsed.zhTitle) {
        collect(
          await this.#searchTmdb(primaryType, parsed.zhTitle, {}, { signal }),
          primaryType,
        );
      }
    }

    if (!hasStrongMatch() && parsed.partInfo && primaryType === 'movie') {
      const cols = await this.#searchTmdb(
        'collection',
        parsed.partInfo.base,
        {},
        { signal },
      );
      if (cols[0]?.id) {
        try {
          const colDetail = await this.tmdbRequest(
            `/3/collection/${cols[0].id}`,
            { language: 'zh-CN' },
            { signal, cache: true },
          );
          const parts = (colDetail?.parts || [])
            .filter((p) => p?.release_date)
            .sort((a, b) =>
              String(a.release_date).localeCompare(String(b.release_date)),
            );
          const chosen = parts[parsed.partInfo.part - 1];
          if (chosen?.id) {
            scored.push({
              ...scoreTmdbCandidate(parsed, chosen, { mediaType: 'movie' }),
              score: 0.9,
              baseSim: 0.9,
            });
          }
        } catch {
          // Ignore collection lookup failure.
        }
      }
    }

    if (!hasStrongMatch() && parsed.altTitles.length) {
      for (const alt of parsed.altTitles.slice(0, 2)) {
        collect(
          await this.#searchTmdb(
            primaryType,
            alt,
            parsed.year ? { primaryYear: parsed.year } : {},
            { signal },
          ),
          primaryType,
        );
        if (hasStrongMatch()) break;
      }
    }

    // Pass 5: Cross-type fallback (e.g. documentary in education/ or animation in children/) + Bangumi romaji bridge
    if (
      !hasStrongMatch() &&
      secondaryType &&
      (parsed.uiPreset === 'education' ||
        parsed.uiPreset === 'children' ||
        !scored.length)
    ) {
      const q = parsed.enTitle || parsed.zhTitle;
      if (q) {
        collect(
          await this.#searchTmdb(
            secondaryType,
            q,
            parsed.year ? { primaryYear: parsed.year } : {},
            { signal },
          ),
          secondaryType,
        );
      }
    }

    if (!scored.length && parsed.isLikelyRomaji && parsed.enTitle) {
      const bgm = await this.#lookupBangumiBridge(parsed.enTitle, signal);
      const bridgeTitle = bgm?.name || bgm?.originalName;
      if (bridgeTitle) {
        const bridged = await this.#searchTmdb(
          primaryType,
          bridgeTitle,
          bgm.year ? { primaryYear: bgm.year } : {},
          { signal },
        );
        for (const item of bridged.slice(0, 5)) {
          const base = scoreTmdbCandidate(
            { ...parsed, zhTitle: bridgeTitle, year: parsed.year || bgm.year },
            item,
            { mediaType: primaryType },
          );
          scored.push(base);
        }
      }
    }

    return {
      parsed,
      decision: classifyMatchCandidates(scored, parsed),
    };
  }

  async #fetchAndPersistDetail(
    titleId,
    tmdbId,
    mediaType,
    {
      matchStatus = 'matched',
      matchScore = 1,
      matchReason = null,
      candidates = [],
      lock = false,
      signal,
    } = {},
  ) {
    const cfg = this.resolveConfig();
    const endpoint =
      mediaType === 'tv' ? `/3/tv/${tmdbId}` : `/3/movie/${tmdbId}`;
    const rawDetail = await this.tmdbRequest(
      endpoint,
      {
        language: 'zh-CN',
        include_image_language: 'zh,en,null',
        append_to_response: 'credits,images,external_ids,translations',
      },
      { signal },
    );
    const normalized = normalizeTmdbDetail(rawDetail, mediaType);

    let artworkDownloaded = 0;
    let posterCacheKey = null;
    let backdropCacheKey = null;
    const artTasks = [];
    if (normalized.posterPath) {
      artTasks.push(
        this.artworkCache
          .ensureTmdbImage(ARTWORK_SIZES.poster, normalized.posterPath, {
            imageBase: cfg.imageBase,
            proxyUrl: cfg.proxyUrl,
            signal,
          })
          .then((res) => {
            if (res) {
              posterCacheKey = res.cacheKey;
              if (res.downloaded) artworkDownloaded++;
            }
          })
          .catch(() => {}),
      );
    }
    if (normalized.backdropPath) {
      artTasks.push(
        this.artworkCache
          .ensureTmdbImage(ARTWORK_SIZES.backdrop, normalized.backdropPath, {
            imageBase: cfg.imageBase,
            proxyUrl: cfg.proxyUrl,
            signal,
          })
          .then((res) => {
            if (res) {
              backdropCacheKey = res.cacheKey;
              if (res.downloaded) artworkDownloaded++;
            }
          })
          .catch(() => {}),
      );
    }
    await Promise.all(artTasks);

    const now = Date.now();
    const updated = this.repo.applyTitleMetadata(titleId, {
      ...normalized,
      posterCacheKey,
      backdropCacheKey,
      matchStatus,
      matchScore,
      matchReason,
      candidates,
      metadataSource: 'tmdb',
      lock,
      fetchedAt: now,
      expiresAt: computeMetadataExpiry(normalized.releaseDate, now),
      rawJson: {
        id: rawDetail.id,
        mediaType: normalized.tmdbMediaType,
        title: rawDetail.title || rawDetail.name,
        originalTitle: rawDetail.original_title || rawDetail.original_name,
        releaseDate: normalized.releaseDate,
        popularity: rawDetail.popularity,
        status: rawDetail.status,
      },
    });

    // If TV show, lazily hydrate only seasons that exist locally on disk!
    if (normalized.tmdbMediaType === 'tv' && updated) {
      const seasonNums = new Set();
      for (const s of updated.seasons || []) seasonNums.add(s.seasonNumber);
      for (const it of updated.items || []) {
        if (it.seasonNumber !== null && it.seasonNumber !== undefined) {
          seasonNums.add(it.seasonNumber);
        } else if (
          it.episodeNumber !== null &&
          it.episodeNumber !== undefined
        ) {
          seasonNums.add(1);
        }
      }

      const seasonMetaByNum = new Map(
        (normalized.seasons || []).map((s) => [s.seasonNumber, s]),
      );

      for (const sNum of seasonNums) {
        if (signal?.aborted) break;
        const sMeta = seasonMetaByNum.get(sNum);
        let sPosterCacheKey = null;
        if (sMeta?.posterPath) {
          const cached = await this.artworkCache
            .ensureTmdbImage(ARTWORK_SIZES.poster, sMeta.posterPath, {
              imageBase: cfg.imageBase,
              proxyUrl: cfg.proxyUrl,
              signal,
            })
            .catch(() => null);
          if (cached) {
            sPosterCacheKey = cached.cacheKey;
            if (cached.downloaded) artworkDownloaded++;
          }
        }
        if (sMeta) {
          this.repo.applySeasonMetadata(titleId, sNum, {
            overview: sMeta.overview,
            airDate: sMeta.airDate,
            posterPath: sMeta.posterPath,
            posterCacheKey: sPosterCacheKey,
          });
        }

        // Fetch episode details for this locally-present season
        let seasonDetail;
        try {
          seasonDetail = await this.tmdbRequest(
            `/3/tv/${tmdbId}/season/${sNum}`,
            { language: 'zh-CN' },
            { signal, cache: true },
          );
        } catch {
          seasonDetail = null;
        }
        const episodes = Array.isArray(seasonDetail?.episodes)
          ? seasonDetail.episodes
          : [];
        if (!episodes.length) continue;

        const localEps = new Set(
          (updated.items || [])
            .filter(
              (it) =>
                (it.seasonNumber === sNum ||
                  (it.seasonNumber === null && sNum === 1)) &&
                it.episodeNumber !== null,
            )
            .map((it) => it.episodeNumber),
        );

        for (const ep of episodes) {
          const epNum = Number(ep?.episode_number);
          if (!localEps.has(epNum)) continue;
          let stillCacheKey = null;
          if (ep.still_path) {
            const cached = await this.artworkCache
              .ensureTmdbImage(ARTWORK_SIZES.still, ep.still_path, {
                imageBase: cfg.imageBase,
                proxyUrl: cfg.proxyUrl,
                signal,
              })
              .catch(() => null);
            if (cached) {
              stillCacheKey = cached.cacheKey;
              if (cached.downloaded) artworkDownloaded++;
            }
          }
          this.repo.applyEpisodeMetadata(titleId, sNum, epNum, {
            name: ep.name || '',
            overview: ep.overview || '',
            airDate: ep.air_date || null,
            runtimeMin:
              typeof ep.runtime === 'number' && ep.runtime > 0
                ? Math.round(ep.runtime)
                : null,
            voteAverage:
              typeof ep.vote_average === 'number' && ep.vote_average > 0
                ? Number(ep.vote_average.toFixed(1))
                : null,
            stillPath: ep.still_path || null,
            stillCacheKey,
          });
        }
      }
    }

    return {
      detail: this.repo.getCinemaTitle(titleId),
      artworkDownloaded,
    };
  }

  async enrichTitle(titleId, { signal, force = false } = {}) {
    const detail = this.repo.getCinemaTitle(titleId);
    if (!detail) {
      throw Object.assign(new Error(`Title not found: ${titleId}`), {
        status: 404,
      });
    }
    if (detail.series?.domain && detail.series.domain !== 'cinema') {
      return { status: detail.title.matchStatus, detail, artworkDownloaded: 0 };
    }
    if (detail.title.metadataLocked && !force) {
      return { status: detail.title.matchStatus, detail, artworkDownloaded: 0 };
    }

    const match = await this.#findMatchForTitle(detail.title, signal);
    if (match.direct) {
      const res = await this.#fetchAndPersistDetail(
        titleId,
        match.direct.tmdbId,
        match.direct.mediaType,
        {
          matchStatus: 'matched',
          matchScore: match.direct.score,
          matchReason: match.direct.reason,
          lock: false,
          signal,
        },
      );
      return { status: 'matched', ...res };
    }

    const { decision } = match;
    if (decision.status === 'matched' && decision.best) {
      const res = await this.#fetchAndPersistDetail(
        titleId,
        decision.best.tmdbId,
        decision.best.mediaType,
        {
          matchStatus: 'matched',
          matchScore: decision.best.score,
          matchReason: decision.reason,
          candidates: decision.candidates,
          lock: false,
          signal,
        },
      );
      return { status: 'matched', ...res };
    }

    this.repo.recordTitleMatchAttempt(titleId, {
      matchStatus: decision.status,
      matchScore: decision.candidates[0]?.score ?? null,
      matchReason: decision.reason,
      candidates: decision.candidates,
    });
    return {
      status: decision.status,
      detail: this.repo.getCinemaTitle(titleId),
      artworkDownloaded: 0,
    };
  }

  async searchCandidates(input, { type = 'multi', year = null } = {}) {
    const parsedInput = parseDirectMatchInput(input);
    const cfg = this.resolveConfig();
    const toPreviewUrl = (p) =>
      p ? buildTmdbImageUrl(cfg.imageBase, 'w185', p) : null;

    if (parsedInput.kind === 'empty') {
      return { query: '', items: [] };
    }

    if (parsedInput.kind === 'tmdb') {
      const tryTypes = parsedInput.mediaType
        ? [parsedInput.mediaType]
        : type === 'tv'
          ? ['tv', 'movie']
          : ['movie', 'tv'];
      const items = [];
      for (const mt of tryTypes) {
        try {
          const d = await this.tmdbRequest(
            mt === 'tv'
              ? `/3/tv/${parsedInput.tmdbId}`
              : `/3/movie/${parsedInput.tmdbId}`,
            { language: 'zh-CN' },
            { cache: true, noRetry: true },
          );
          if (d?.id) {
            items.push({
              tmdbId: Number(d.id),
              mediaType: mt,
              title: d.title || d.name || '',
              originalTitle: d.original_title || d.original_name || '',
              year: /^\d{4}/.test(
                String(d.release_date || d.first_air_date || ''),
              )
                ? Number(String(d.release_date || d.first_air_date).slice(0, 4))
                : null,
              overview: String(d.overview || '').slice(0, 260),
              posterPath: d.poster_path || null,
              posterPreviewUrl: toPreviewUrl(d.poster_path),
              voteAverage:
                typeof d.vote_average === 'number'
                  ? Number(d.vote_average.toFixed(1))
                  : null,
              voteCount: Number(d.vote_count || 0),
            });
            if (parsedInput.mediaType) break;
          }
        } catch {
          // Try next type.
        }
      }
      return { query: String(input || '').trim(), items };
    }

    if (parsedInput.kind === 'imdb') {
      const found = await this.tmdbRequest(
        `/3/find/${encodeURIComponent(parsedInput.imdbId)}`,
        { external_source: 'imdb_id', language: 'zh-CN' },
        { cache: true },
      );
      const items = [
        ...(found?.movie_results || []).map((r) => ({
          ...r,
          media_type: 'movie',
        })),
        ...(found?.tv_results || []).map((r) => ({ ...r, media_type: 'tv' })),
      ].map((r) => ({
        tmdbId: Number(r.id),
        mediaType: r.media_type,
        title: r.title || r.name || '',
        originalTitle: r.original_title || r.original_name || '',
        year: /^\d{4}/.test(String(r.release_date || r.first_air_date || ''))
          ? Number(String(r.release_date || r.first_air_date).slice(0, 4))
          : null,
        overview: String(r.overview || '').slice(0, 260),
        posterPath: r.poster_path || null,
        posterPreviewUrl: toPreviewUrl(r.poster_path),
        voteAverage:
          typeof r.vote_average === 'number'
            ? Number(r.vote_average.toFixed(1))
            : null,
        voteCount: Number(r.vote_count || 0),
      }));
      return { query: parsedInput.imdbId, items };
    }

    const effectiveYear = year || parsedInput.year || null;
    const types =
      type === 'movie' ? ['movie'] : type === 'tv' ? ['tv'] : ['movie', 'tv'];
    const rawItems = [];
    for (const mt of types) {
      const results = await this.#searchTmdb(
        mt,
        parsedInput.query,
        effectiveYear ? { primaryYear: effectiveYear } : {},
      );
      for (const r of results.slice(0, 8)) {
        rawItems.push({
          tmdbId: Number(r.id),
          mediaType: mt,
          title: r.title || r.name || '',
          originalTitle: r.original_title || r.original_name || '',
          year: /^\d{4}/.test(String(r.release_date || r.first_air_date || ''))
            ? Number(String(r.release_date || r.first_air_date).slice(0, 4))
            : null,
          overview: String(r.overview || '').slice(0, 260),
          posterPath: r.poster_path || null,
          posterPreviewUrl: toPreviewUrl(r.poster_path),
          voteAverage:
            typeof r.vote_average === 'number'
              ? Number(r.vote_average.toFixed(1))
              : null,
          voteCount: Number(r.vote_count || 0),
          popularity: Number(r.popularity || 0),
        });
      }
    }
    rawItems.sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
    return { query: parsedInput.query, items: rawItems.slice(0, 12) };
  }

  async applyManualMatch(titleId, { tmdbId, mediaType = 'movie' }) {
    const idNum = Number(tmdbId);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      throw Object.assign(new Error('Valid numeric tmdbId is required'), {
        status: 400,
      });
    }
    const mt = mediaType === 'tv' ? 'tv' : 'movie';
    const res = await this.#fetchAndPersistDetail(titleId, idNum, mt, {
      matchStatus: 'manual',
      matchScore: 1,
      matchReason: { code: 'manual_match' },
      lock: true,
    });
    return res.detail;
  }

  markUnmatched(titleId) {
    return this.repo.markTitleUnmatched(titleId, { lock: true });
  }

  unlockTitle(titleId) {
    return this.repo.unlockTitleMetadata(titleId);
  }

  async getStatus(seriesId = null) {
    const cfg = this.resolveConfig();
    const summary = this.repo.getMetadataSummary(seriesId);
    const cache = await this.artworkCache.stats();
    return {
      configured: cfg.tokenConfigured,
      tokenMask: cfg.tokenMask,
      authMode: cfg.authMode,
      proxyConfigured: Boolean(cfg.proxyUrl),
      apiBase: cfg.apiBase,
      imageBase: cfg.imageBase,
      autoScrape: cfg.autoScrape,
      summary,
      cache,
      job: { ...this.#batchState },
    };
  }

  startBatch({ seriesId = null, mode = 'missing', limit = 0 } = {}) {
    if (this.#batchState.running && this.#batchPromise) {
      return {
        started: false,
        alreadyRunning: true,
        job: { ...this.#batchState },
      };
    }
    const cfg = this.resolveConfig();
    if (!cfg.token) {
      throw Object.assign(new Error('TMDB API token is not configured'), {
        status: 400,
      });
    }

    const targets = this.repo.getCinemaTitlesForMetadata({
      seriesId,
      mode,
      limit,
    });
    if (!targets.length) {
      this.#batchState = {
        running: false,
        seriesId,
        mode,
        total: 0,
        processed: 0,
        matched: 0,
        needsReview: 0,
        unmatched: 0,
        failed: 0,
        artworkDownloaded: 0,
        currentTitle: '',
        startedAt: Date.now(),
        finishedAt: Date.now(),
        lastError: null,
      };
      return { started: false, empty: true, job: { ...this.#batchState } };
    }

    const ac = new AbortController();
    this.#batchAbort = ac;
    this.#batchState = {
      running: true,
      seriesId,
      mode,
      total: targets.length,
      processed: 0,
      matched: 0,
      needsReview: 0,
      unmatched: 0,
      failed: 0,
      artworkDownloaded: 0,
      currentTitle: '',
      startedAt: Date.now(),
      finishedAt: null,
      lastError: null,
    };

    const run = async () => {
      try {
        // Fast pre-flight connectivity & auth check before burning batch queue
        const probe = await this.testConnection();
        if (!probe.ok) {
          this.#batchState.lastError = probe.error || 'TMDB connection failed';
          return;
        }

        let cursor = 0;
        const worker = async () => {
          while (cursor < targets.length && !ac.signal.aborted) {
            const item = targets[cursor++];
            this.#batchState.currentTitle = item.title;
            try {
              const res = await this.enrichTitle(item.id, {
                signal: ac.signal,
                force: mode === 'all',
              });
              if (res.status === 'matched') this.#batchState.matched++;
              else if (res.status === 'needs_review')
                this.#batchState.needsReview++;
              else this.#batchState.unmatched++;
              this.#batchState.artworkDownloaded += res.artworkDownloaded || 0;
            } catch (err) {
              if (err?.name === 'AbortError') break;
              this.#batchState.failed++;
              this.#batchState.lastError = err?.message || 'Scrape failed';
              if (err?.code === 'TMDB_AUTH_ERROR') {
                ac.abort();
                break;
              }
            } finally {
              this.#batchState.processed++;
            }
          }
        };

        const workers = [];
        const count = Math.min(this.maxConcurrency, targets.length);
        for (let i = 0; i < count; i++) workers.push(worker());
        await Promise.all(workers);
      } finally {
        this.#batchState.running = false;
        this.#batchState.currentTitle = '';
        this.#batchState.finishedAt = Date.now();
        this.#batchAbort = null;
      }
    };

    this.#batchPromise = run();
    return {
      started: true,
      job: { ...this.#batchState },
      promise: this.#batchPromise,
    };
  }

  stopBatch() {
    if (this.#batchAbort) this.#batchAbort.abort();
    return { stopped: true, job: { ...this.#batchState } };
  }

  async waitForBatch() {
    if (this.#batchPromise) await this.#batchPromise;
    return { ...this.#batchState };
  }

  async clearArtworkCache() {
    await this.artworkCache.clear();
    return { cleared: true, cache: await this.artworkCache.stats() };
  }

  async resolveRemoteArtworkFile(artworkRow) {
    if (!artworkRow || artworkRow.source !== 'tmdb') return null;
    if (artworkRow.cacheKey) {
      const existing = this.artworkCache.filePathFor(artworkRow.cacheKey);
      if (existing && (await this.artworkCache.has(artworkRow.cacheKey))) {
        return existing;
      }
    }
    // Transparent lazy re-fetch if disk cache was pruned while DB row remains
    if (!artworkRow.relPath) return null;
    const cfg = this.resolveConfig();
    const size =
      artworkRow.role === 'backdrop'
        ? ARTWORK_SIZES.backdrop
        : artworkRow.role === 'still'
          ? ARTWORK_SIZES.still
          : ARTWORK_SIZES.poster;
    const fetched = await this.artworkCache
      .ensureTmdbImage(size, artworkRow.relPath, {
        imageBase: cfg.imageBase,
        proxyUrl: cfg.proxyUrl,
      })
      .catch(() => null);
    return fetched?.file || null;
  }
}
