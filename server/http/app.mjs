import http from 'node:http';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PAGE_SIZE, openRepository } from '../domain/db.mjs';
import { createEpubArchiveCache } from '../domain/books.mjs';
import {
  QUALITY_PRESETS,
  buildExternalPlayerUrls,
  decidePlaybackPlan,
  inferResolutionLabel,
  normalizeHlsPlaylist,
  signPlaybackToken,
  verifyPlaybackToken,
} from '../domain/playback.mjs';
import { subtitleToWebVtt } from '../domain/subtitles.mjs';
import { safePath, scan, verifyArchiveRoot } from '../domain/scanner.mjs';
import { createAuthorProfileClient } from './author-profile.mjs';
import {
  EmbeddedSubtitleExtractor,
  HlsSessionManager,
  probeMediaFile,
  probePlaybackCapabilities,
  resolveMediaBinaries,
} from './playback.mjs';
import { sendStatic } from './static.mjs';
import {
  THUMB_PRIORITY,
  THUMB_TIERS,
  Thumbnails,
  resolveThumbTier,
  sendBuffer,
  sendFile,
  transcode,
  videoCapabilities,
} from './media.mjs';
import { readAlbumDimensions, readImageDimensions } from './dimensions.mjs';
import { readExifMetaSync } from './exif.mjs';
import { MetadataService } from './metadata.mjs';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LIVE_TIMEOUT_MS = 2_000;
const base = fileURLToPath(new URL('../../', import.meta.url));
const APP_VERSION = String(
  JSON.parse(readFileSync(path.join(base, 'package.json'), 'utf8')).version ||
    '0.0.0',
).replace(/^v/i, '');

async function withLiveDeadline(promise, deadline) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error('live_timeout');
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('live_timeout')), remaining);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    const jsonText = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(jsonText);
  } catch {
    return null;
  }
}

function nameFromEmail(email) {
  const local = email.split('@')[0] || email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

async function resolveAccessUser(req, fallbackUser, lookupProfile) {
  const jwt = decodeJwtPayload(req.headers['cf-access-jwt-assertion']);
  const headerEmail = String(
    req.headers['cf-access-authenticated-user-email'] || '',
  ).trim();
  const email = String(jwt?.email || headerEmail || '').trim();
  if (email) {
    const profile = await lookupProfile(email);
    const name =
      profile.name || String(jwt?.name || '').trim() || nameFromEmail(email);
    return {
      name,
      email,
      avatar: profile.avatar,
      source: 'cloudflare-access',
    };
  }
  if (fallbackUser?.email) {
    const profile = await lookupProfile(fallbackUser.email);
    return {
      name:
        profile.name || fallbackUser.name || nameFromEmail(fallbackUser.email),
      email: fallbackUser.email,
      avatar: profile.avatar || fallbackUser.avatar || null,
      source: 'local',
    };
  }
  return null;
}

const cookie = (req) =>
  (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('folio_session='))
    ?.slice(14);

const bearer = (req) =>
  (req.headers.authorization || '').replace(/^Bearer /i, '').trim();

function pinEquals(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    size += buf.length;
    if (size > 32768)
      throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('Request body must be a JSON object'), {
      status: 400,
    });
  }
  return parsed;
}

function json(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(value));
}

function validatePin(pin) {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

const flag = (value) => value === '1' || value === 'true';

const optionalNonNegInt = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
};

function queryList(searchParams, key, { splitComma = false } = {}) {
  const out = [];
  for (const raw of searchParams.getAll(key)) {
    const parts = splitComma ? raw.split(',') : [raw];
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed && trimmed !== 'all') out.push(trimmed);
    }
  }
  return out;
}

export async function createApp(options = {}) {
  const dataDir =
    options.dataDir || process.env.DATA_DIR || path.join(base, 'data');
  await fs.mkdir(dataDir, { recursive: true });
  const dbPath = options.dbPath || path.join(dataDir, 'folio.db');
  const repo = openRepository(dbPath, {
    settings: options.settings,
    defaultsFile: options.defaultsFile,
    seedDefaults: options.seedDefaults,
  });

  const overrideMediaRoot = options.mediaRoot || process.env.MEDIA_ROOT;
  if (overrideMediaRoot) {
    repo.updateSettings({ mediaRoot: overrideMediaRoot });
  }

  let closing = false;
  let activeScan = null;
  let scanQueue = Promise.resolve();
  const FULL_SCAN_SCOPE = Symbol('full-scan');
  const pendingByScope = new Map();

  const sessionTtlMs = options.sessionTtlMs ?? SESSION_TTL_MS;
  const lookupAuthorProfile = createAuthorProfileClient({
    fetcher: options.profileFetcher,
    ttlMs: options.profileCacheTtlMs,
  });
  const sessionMaxAge = Math.max(1, Math.floor(sessionTtlMs / 1000));
  const resolvedBins = resolveMediaBinaries({
    ffmpegBin: options.ffmpegBin,
    ffprobeBin: options.ffprobeBin,
  });
  const getFfmpeg = () =>
    options.ffmpegBin || process.env.FFMPEG_BIN || resolvedBins.ffmpegBin;
  const getFfprobe = () =>
    options.ffprobeBin || process.env.FFPROBE_BIN || resolvedBins.ffprobeBin;
  const getConvert = () =>
    options.convertBin || process.env.CONVERT_BIN || '/usr/bin/convert';
  const capabilities = () => videoCapabilities(getFfmpeg());
  const playbackCapabilities = () =>
    probePlaybackCapabilities(getFfmpeg(), getFfprobe());
  const hls = new HlsSessionManager({
    dataDir,
    ffmpegBin: getFfmpeg,
    maxSessions: options.maxHlsSessions ?? 2,
    idleTimeoutMs: options.hlsIdleTimeoutMs ?? 180_000,
  });
  const embeddedSubs = new EmbeddedSubtitleExtractor({
    dataDir,
    ffmpegBin: getFfmpeg,
  });
  const thumbs = new Thumbnails(dataDir, getFfmpeg, getConvert, {
    turbo: options.turbo,
    pythonBin: options.pythonBin,
    workers: options.thumbWorkers,
    concurrency: options.thumbConcurrency,
  });
  const metadata = new MetadataService({
    repo,
    dataDir,
    fetchImpl: options.metadataFetch,
    ratePerSec: options.metadataRatePerSec,
    maxConcurrency: options.metadataConcurrency,
    retryBaseMs: options.metadataRetryBaseMs,
    bangumiEnabled: options.bangumiEnabled,
  });
  const dist = options.dist || path.join(base, 'dist');

  const formatPublicSettings = (rawSettings) => {
    const cfg = metadata.resolveConfig();
    return {
      ...rawSettings,
      tmdbToken: '',
      tmdbTokenConfigured: cfg.tokenConfigured,
      tmdbTokenMask: cfg.tokenMask,
      tmdbAuthMode: cfg.authMode,
    };
  };

  function refresh(seriesId = null) {
    if (closing) return Promise.resolve(null);
    const scope = seriesId ?? FULL_SCAN_SCOPE;
    if (pendingByScope.has(scope)) return pendingByScope.get(scope);

    const run = scanQueue
      .catch(() => {})
      .then(async () => {
        if (closing) return null;
        activeScan = { scope };
        try {
          if (options.scanDelay)
            await new Promise((resolve) =>
              setTimeout(resolve, options.scanDelay),
            );
          if (closing) return null;
          const res = await scan({
            repo,
            mediaRoot: repo.getSetting('mediaRoot'),
            seriesId,
            probeCoverDimensions: readImageDimensions,
            readExifMeta: readExifMetaSync,
            dataDir,
          });
          if (
            !closing &&
            !options.disableAutoMetadata &&
            metadata.resolveConfig().tokenConfigured &&
            metadata.resolveConfig().autoScrape
          ) {
            try {
              metadata.startBatch({
                seriesId:
                  seriesId && repo.getSeries(seriesId)?.domain === 'cinema'
                    ? seriesId
                    : null,
                mode: 'missing',
              });
            } catch {
              // Non-blocking background enrichment; ignore if already running.
            }
          }
          return res;
        } finally {
          if (activeScan?.scope === scope) activeScan = null;
        }
      })
      .finally(() => {
        if (pendingByScope.get(scope) === run) pendingByScope.delete(scope);
      });

    pendingByScope.set(scope, run);
    scanQueue = run;
    return run;
  }

  const hlsSessionSeries = new Map();
  const epubArchiveCache = createEpubArchiveCache();

  const isSessionUnlocked = (req) =>
    repo.hasSession(cookie(req)) || repo.hasSession(bearer(req));

  const pinStateFor = (req) =>
    repo.getPinState({ unlocked: isSessionUnlocked(req) });

  const requireUnlocked = (req, res, scope = 'settings') => {
    const state = pinStateFor(req);
    if (state.hasProtection && !state.unlocked) {
      json(res, 401, {
        error: 'Unlock Folio to continue',
        locked: true,
        scope,
      });
      return false;
    }
    return true;
  };

  const requireDomainAccess = (req, res, domain) => {
    const state = pinStateFor(req);
    if (!state.hasProtection || state.unlocked) return true;
    if (domain && repo.isDomainLocked(domain, false)) {
      json(res, 401, {
        error: 'Unlock Folio to access this protected module',
        locked: true,
        domain,
      });
      return false;
    }
    return true;
  };

  const requireSeriesAccess = (
    req,
    res,
    seriesId,
    { allowPlaybackToken = false } = {},
  ) => {
    if (allowPlaybackToken) return true;
    const state = pinStateFor(req);
    if (!state.hasProtection || state.unlocked) return true;
    if (seriesId && repo.isSeriesLocked(seriesId, false)) {
      const row = repo.db
        .prepare('SELECT domain FROM series WHERE id = ?')
        .get(seriesId);
      json(res, 401, {
        error: 'Unlock Folio to access this protected module',
        locked: true,
        seriesId,
        domain: row?.domain || null,
      });
      return false;
    }
    return true;
  };

  async function resolveMediaFile(relPath) {
    const { baseReal } = await verifyArchiveRoot({
      repo,
      mediaRoot: repo.getActiveMediaRoot(),
      readOnly: true,
    });
    return safePath(baseReal, relPath);
  }

  async function serveThumbnail(req, res, file, query) {
    const immutable = Boolean(query.v);
    if (query.mode === 'exif') {
      const hit = await thumbs.extractExif(file, { resolvedReal: file });
      if (!hit) {
        res.writeHead(204, {
          'Cache-Control': 'private, max-age=3600',
          'X-Folio-Thumb': 'exif-miss',
        });
        res.end();
        return;
      }
      return sendBuffer(req, res, hit.buffer, {
        contentType: 'image/jpeg',
        etag: hit.etag,
        mtime: hit.mtime,
        immutable,
        extraHeaders: { 'X-Folio-Thumb': 'exif' },
      });
    }

    const tierWidth = resolveThumbTier(query.w);
    const priority =
      query.priority === 'low'
        ? THUMB_PRIORITY.LOW
        : query.priority === 'normal'
          ? THUMB_PRIORITY.NORMAL
          : THUMB_PRIORITY.HIGH;
    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) ac.abort();
    };
    res.once('close', onClose);
    try {
      const resolved = await thumbs.resolve(file, tierWidth, {
        priority,
        signal: ac.signal,
        resolvedReal: file,
      });
      res.off('close', onClose);
      if (res.destroyed || ac.signal.aborted) return;
      if (resolved.kind === 'buffer') {
        return sendBuffer(req, res, resolved.buffer, {
          contentType: 'image/jpeg',
          etag: resolved.etag,
          mtime: resolved.mtime,
          immutable,
          extraHeaders: { 'X-Folio-Thumb': resolved.source },
        });
      }
      return sendFile(req, res, resolved.file, false, {
        immutable,
        extraHeaders: { 'X-Folio-Thumb': resolved.source },
      });
    } catch (error) {
      res.off('close', onClose);
      if (error?.name === 'AbortError' || res.destroyed) return;
      throw error;
    }
  }

  function issueSession(res) {
    const token = randomBytes(32).toString('hex');
    repo.createSession(token, sessionTtlMs);
    res.setHeader(
      'Set-Cookie',
      `folio_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMaxAge}`,
    );
    return token;
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      const route = url.pathname;
      const query = Object.fromEntries(url.searchParams);
      req.query = query;
      const method = req.method;

      if (route === '/api/live' && (method === 'GET' || method === 'HEAD')) {
        const deadline = Date.now() + LIVE_TIMEOUT_MS;
        const checks = { db: 'error' };
        let healthy = false;
        try {
          const checkFn =
            typeof options.liveDbCheck === 'function'
              ? () => Promise.resolve(options.liveDbCheck(repo))
              : () =>
                  Promise.resolve().then(() => {
                    if (repo.closed) throw new Error('db_closed');
                    const row = repo.db.prepare('SELECT 1 AS ok').get();
                    if (row?.ok !== 1) throw new Error('unexpected_result');
                    return true;
                  });
          const ok = await withLiveDeadline(checkFn(), deadline);
          if (ok !== true) throw new Error('unexpected_result');
          checks.db = 'ok';
          healthy = true;
        } catch (err) {
          checks.db = 'error';
          healthy = false;
          console.error(
            'live_check_db_failed',
            err instanceof Error ? err.message : String(err),
          );
        }
        const payload = JSON.stringify({
          status: healthy ? 'ok' : 'down',
          version: APP_VERSION,
          checks,
        });
        res.writeHead(healthy ? 200 : 503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(method === 'HEAD' ? undefined : payload);
        return;
      }

      if (route === '/api/health') {
        return json(res, 200, {
          ok: true,
          name: 'Folio',
          version: APP_VERSION,
          scanning: !!activeScan,
          ready: repo.isReady(),
        });
      }

      if (route === '/api/auth/status') {
        const devUser =
          options.devUser ||
          (process.env.DEV_USER_EMAIL
            ? {
                email: process.env.DEV_USER_EMAIL,
                name: process.env.DEV_USER_NAME || undefined,
                avatar: process.env.DEV_USER_AVATAR || undefined,
              }
            : null);
        const settings = repo.getSettings();
        const state = pinStateFor(req);
        return json(res, 200, {
          enabled: state.enabled,
          unlocked: state.unlocked,
          hasProtection: state.hasProtection,
          allProtected: state.allProtected,
          protectedDomains: state.protectedDomains,
          protectedSeriesIds: state.protectedSeriesIds,
          lockedDomains: state.lockedDomains,
          lockedSeriesIds: state.lockedSeriesIds,
          preferences: {
            slideInterval: settings.slideInterval,
            gridColumns: settings.gridColumns,
          },
          user: await resolveAccessUser(req, devUser, lookupAuthorProfile),
        });
      }

      if (route === '/api/auth/unlock' && method === 'POST') {
        const settings = repo.getSettings();
        const input = await body(req);
        if (!settings.pinEnabled)
          return json(res, 200, { ok: true, token: issueSession(res) });
        if (!validatePin(input.pin) || !pinEquals(input.pin, settings.pin))
          return json(res, 401, { error: 'Incorrect PIN' });
        return json(res, 200, { ok: true, token: issueSession(res) });
      }

      if (route === '/api/auth/lock' && method === 'POST') {
        repo.deleteSession(cookie(req));
        repo.deleteSession(bearer(req));
        res.setHeader(
          'Set-Cookie',
          'folio_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
        );
        return json(res, 200, { ok: true });
      }

      const cinemaStreamEarly =
        /^\/api\/cinema\/items\/([a-f0-9]+)\/stream$/.exec(route);
      const videoStreamEarly = /^\/api\/video\/([a-f0-9]+)\/stream$/.exec(
        route,
      );
      const timelineStreamEarly =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/stream$/.exec(route);
      const tokenItemId =
        cinemaStreamEarly?.[1] ||
        videoStreamEarly?.[1] ||
        timelineStreamEarly?.[1] ||
        '';
      const hasValidPlaybackToken =
        Boolean(tokenItemId) &&
        (method === 'GET' || method === 'HEAD') &&
        Boolean(query.pt) &&
        verifyPlaybackToken(query.pt, tokenItemId, repo.getPlaybackSecret());

      const pinState = pinStateFor(req);
      const lockedSet = new Set(pinState.lockedSeriesIds);
      if (
        route.startsWith('/api/') &&
        pinState.allProtected &&
        !pinState.unlocked &&
        !hasValidPlaybackToken
      ) {
        return json(res, 401, {
          error: 'Unlock Folio to continue',
          locked: true,
          scope: 'all',
        });
      }

      if (route === '/api/scan' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        if (
          input.seriesId !== undefined &&
          input.seriesId !== null &&
          (typeof input.seriesId !== 'string' || !input.seriesId.trim())
        ) {
          return json(res, 400, { error: 'Invalid seriesId' });
        }
        const result = await refresh(input.seriesId || null);
        return json(res, 200, {
          ok: true,
          status: result?.status ?? 'ok',
          scanning: !!activeScan,
          ready: repo.isReady(),
          summary: result?.summary ?? null,
          stats: result?.stats ?? repo.stats(),
          series: repo.listSeries({ includeDisabled: false }),
          capabilities: await capabilities(),
        });
      }

      if (route === '/api/settings' && method === 'GET') {
        if (!requireUnlocked(req, res, 'settings')) return;
        return json(res, 200, {
          ...formatPublicSettings(repo.getSettings()),
          capabilities: await capabilities(),
          roots: repo.listRoots(),
          series: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      if (route === '/api/settings' && method === 'PATCH') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        const { settings, securityChanged, keptSessionCount } =
          repo.applySettingsPatch(input, {
            keepTokens: [cookie(req), bearer(req)],
          });
        if (securityChanged && keptSessionCount === 0) {
          issueSession(res);
        }
        return json(res, 200, {
          ...formatPublicSettings(settings),
          capabilities: await capabilities(),
          roots: repo.listRoots(),
          series: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      if (route === '/api/roots' && method === 'GET') {
        if (!requireUnlocked(req, res, 'settings')) return;
        return json(res, 200, { roots: repo.listRoots() });
      }

      if (route === '/api/roots' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        const root = repo.upsertRoot(input);
        return json(res, 200, { root, roots: repo.listRoots() });
      }

      const rootRoute = /^\/api\/roots\/([^/]+)$/.exec(route);
      if (rootRoute && method === 'DELETE') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const id = decodeURIComponent(rootRoute[1]);
        const removed = repo.deleteRoot(id);
        return json(res, 200, { ...removed, roots: repo.listRoots() });
      }

      if (route === '/api/series' && method === 'GET') {
        const rawSeries = repo.listSeries({
          includeDisabled: flag(query.all) && pinState.unlocked,
        });
        const seriesList = rawSeries.map((s) =>
          lockedSet.has(s.id)
            ? repo.sanitizeLockedSeries(s)
            : { ...s, locked: false },
        );
        return json(res, 200, {
          series: seriesList,
          roots: pinState.unlocked ? repo.listRoots() : [],
          stats: repo.stats({ excludeSeriesIds: pinState.lockedSeriesIds }),
          scanning: !!activeScan,
          ready: repo.isReady(),
          capabilities: await capabilities(),
        });
      }

      if (route === '/api/series' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        const isNew = typeof input.id === 'string' && !repo.getSeries(input.id);
        let normalizedInput = input;
        if (
          isNew &&
          (!Array.isArray(input.sources) || input.sources.length === 0)
        ) {
          if (input.domain === 'timeline' || input.adapter === 'timeline') {
            normalizedInput = {
              ...input,
              sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
            };
          } else if (input.domain === 'books' || input.adapter === 'books') {
            normalizedInput = {
              ...input,
              sources: [{ dir: '.', kind: 'books', group: 'Books' }],
            };
          }
        }
        const created = repo.upsertSeries(normalizedInput);
        return json(res, 200, {
          series: created,
          allSeries: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      const seriesSingleRoute = /^\/api\/series\/([^/]+)$/.exec(route);
      if (seriesSingleRoute && method === 'PATCH') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const id = decodeURIComponent(seriesSingleRoute[1]);
        const input = await body(req);
        const existing = repo.getSeries(id);
        if (!existing) return json(res, 404, { error: 'Series not found' });
        const updated =
          Object.keys(input).length === 1 && typeof input.enabled === 'boolean'
            ? repo.setSeriesEnabled(id, input.enabled)
            : repo.upsertSeries({
                ...existing,
                ...input,
                id,
                sources: Array.isArray(input.sources)
                  ? input.sources
                  : existing.sources,
              });
        return json(res, 200, {
          series: updated,
          allSeries: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      if (seriesSingleRoute && method === 'DELETE') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const id = decodeURIComponent(seriesSingleRoute[1]);
        const removed = repo.deleteSeries(id);
        return json(res, 200, {
          ...removed,
          allSeries: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      const seriesTitlesRoute = /^\/api\/series\/([^/]+)\/titles$/.exec(route);
      if (seriesTitlesRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesTitlesRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series) return json(res, 404, { error: 'Series not found' });
        const result = repo.listCinemaTitles({
          seriesId,
          q: query.q || '',
          kinds: queryList(url.searchParams, 'kind', { splitComma: true }),
          groups: queryList(url.searchParams, 'group'),
          resolutions: queryList(url.searchParams, 'resolution', {
            splitComma: true,
          }),
          containers: queryList(url.searchParams, 'container', {
            splitComma: true,
          }),
          hdr: query.hdr || null,
          subtitles: query.subtitles || null,
          playable: query.playable || null,
          matchStatus: query.matchStatus || null,
          minYear: optionalNonNegInt(query.minYear),
          maxYear: optionalNonNegInt(query.maxYear),
          minItems: optionalNonNegInt(query.minItems),
          maxItems: optionalNonNegInt(query.maxItems),
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || 'title',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
          includeFacets: true,
        });
        return json(res, 200, { series, ...result });
      }

      if (route === '/api/titles' && method === 'GET') {
        if (query.series && !requireSeriesAccess(req, res, query.series))
          return;
        if (query.domain && !requireDomainAccess(req, res, query.domain))
          return;
        const result = repo.listCinemaTitles({
          seriesId: query.series || null,
          domain: query.domain || null,
          excludeSeriesIds: pinState.lockedSeriesIds,
          q: query.q || '',
          kinds: queryList(url.searchParams, 'kind', { splitComma: true }),
          groups: queryList(url.searchParams, 'group'),
          resolutions: queryList(url.searchParams, 'resolution', {
            splitComma: true,
          }),
          containers: queryList(url.searchParams, 'container', {
            splitComma: true,
          }),
          hdr: query.hdr || null,
          subtitles: query.subtitles || null,
          playable: query.playable || null,
          matchStatus: query.matchStatus || null,
          minYear: optionalNonNegInt(query.minYear),
          maxYear: optionalNonNegInt(query.maxYear),
          minItems: optionalNonNegInt(query.minItems),
          maxItems: optionalNonNegInt(query.maxItems),
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || 'title',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
          includeFacets: true,
        });
        return json(res, 200, result);
      }

      const titleDetailRoute = /^\/api\/titles\/([a-f0-9]+)$/.exec(route);
      if (titleDetailRoute && method === 'GET') {
        const titleSeriesId = repo.getEntitySeriesId(
          'title',
          titleDetailRoute[1],
        );
        if (titleSeriesId && !requireSeriesAccess(req, res, titleSeriesId))
          return;
        const detail = repo.getCinemaTitle(titleDetailRoute[1]);
        if (!detail) return json(res, 404, { error: 'Title not found' });
        return json(res, 200, detail);
      }

      // ── Cinema Metadata & Artwork Routes ──────────────────────────────────

      const cinemaArtworkRoute = /^\/api\/cinema\/artwork\/([a-f0-9]+)$/.exec(
        route,
      );
      if (cinemaArtworkRoute && (method === 'GET' || method === 'HEAD')) {
        const art = repo.getMediaArtwork(cinemaArtworkRoute[1]);
        if (!art) return json(res, 404, { error: 'Artwork not found' });
        if (art.seriesId && !requireSeriesAccess(req, res, art.seriesId))
          return;
        if (art.source === 'tmdb') {
          const cachedFile = await metadata.resolveRemoteArtworkFile(art);
          if (!cachedFile)
            return json(res, 404, { error: 'Cached artwork unavailable' });
          return sendFile(req, res, cachedFile, false, { immutable: true });
        }
        if (art.source === 'local' && art.relPath && art.seriesId) {
          const rootPath = repo.resolveSeriesRootPath(
            art.seriesId,
            repo.getActiveMediaRoot(),
          );
          const file = await safePath(rootPath, art.relPath);
          const tier = art.role === 'poster' ? '560' : '1600';
          return serveThumbnail(req, res, file, {
            w: tier,
            v: query.v || String(Math.floor(art.mtimeMs || 1)),
          });
        }
        return json(res, 404, { error: 'Artwork source unavailable' });
      }

      if (route === '/api/cinema/metadata/status' && method === 'GET') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const status = await metadata.getStatus(query.series || null);
        return json(res, 200, status);
      }

      if (route === '/api/cinema/metadata/test' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        const result = await metadata.testConnection({
          ...(typeof input.tmdbToken === 'string' && input.tmdbToken.trim()
            ? { tmdbToken: input.tmdbToken }
            : {}),
          ...(input.tmdbProxyUrl !== undefined
            ? { tmdbProxyUrl: input.tmdbProxyUrl }
            : {}),
          ...(input.tmdbApiBase !== undefined
            ? { tmdbApiBase: input.tmdbApiBase }
            : {}),
          ...(input.tmdbImageBase !== undefined
            ? { tmdbImageBase: input.tmdbImageBase }
            : {}),
        });
        return json(res, result.ok ? 200 : result.status || 502, result);
      }

      if (route === '/api/cinema/metadata/scrape' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const input = await body(req);
        const mode = ['missing', 'review', 'stale', 'all'].includes(input.mode)
          ? input.mode
          : 'missing';
        const started = metadata.startBatch({
          seriesId: input.seriesId ? String(input.seriesId) : null,
          mode,
          limit: optionalNonNegInt(input.limit) || 0,
        });
        return json(res, 200, {
          started: started.started,
          alreadyRunning: Boolean(started.alreadyRunning),
          empty: Boolean(started.empty),
          job: started.job,
        });
      }

      if (route === '/api/cinema/metadata/stop' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        return json(res, 200, metadata.stopBatch());
      }

      if (route === '/api/cinema/metadata/clear-cache' && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        return json(res, 200, await metadata.clearArtworkCache());
      }

      if (route === '/api/cinema/metadata/search' && method === 'GET') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const q = String(query.q || '').trim();
        const type = ['movie', 'tv', 'multi'].includes(query.type)
          ? query.type
          : 'multi';
        const year = optionalNonNegInt(query.year);
        const result = await metadata.searchCandidates(q, { type, year });
        return json(res, 200, result);
      }

      const cinemaTitleMatchRoute =
        /^\/api\/cinema\/titles\/([a-f0-9]+)\/match$/.exec(route);
      if (cinemaTitleMatchRoute && method === 'POST') {
        if (!requireUnlocked(req, res, 'settings')) return;
        const titleId = cinemaTitleMatchRoute[1];
        const input = await body(req);
        if (input.action === 'unmatch') {
          return json(res, 200, metadata.markUnmatched(titleId));
        }
        if (input.action === 'unlock') {
          return json(res, 200, metadata.unlockTitle(titleId));
        }
        if (input.action === 'auto') {
          const resAuto = await metadata.enrichTitle(titleId, { force: true });
          return json(res, 200, {
            status: resAuto.status,
            artworkDownloaded: resAuto.artworkDownloaded,
            ...resAuto.detail,
          });
        }
        const detail = await metadata.applyManualMatch(titleId, {
          tmdbId: input.tmdbId,
          mediaType: input.mediaType || 'movie',
        });
        return json(res, 200, detail);
      }

      async function buildPlaybackSessionResponse({
        item,
        seriesId = null,
        file,
        input,
        caps,
        probe,
        baseStreamPath,
        subtitles,
        bitmapSubtitles,
        fallbackVideo,
        fallbackBitrate,
        fallbackDurationSec,
        fallbackResolution,
        progress,
      }) {
        if (
          typeof input.previousSessionId === 'string' &&
          input.previousSessionId
        ) {
          hlsSessionSeries.delete(input.previousSessionId);
          await hls.destroy(input.previousSessionId);
        }

        const startSec = Math.max(0, Number(input.startSec) || 0);
        const clientCaps =
          input.client && typeof input.client === 'object' ? input.client : {};
        const plan = decidePlaybackPlan({
          item,
          probe,
          clientCaps,
          capabilities: caps,
          quality: typeof input.quality === 'string' ? input.quality : 'auto',
          audioIndex:
            input.audioIndex !== undefined && input.audioIndex !== null
              ? Number(input.audioIndex)
              : null,
        });

        let sessionId = null;
        let streamUrl = baseStreamPath;
        let effectiveStartOffset = 0;

        if (plan.protocol === 'hls') {
          const session = await hls.createSession({
            itemId: item.id,
            file,
            plan,
            startSec,
          });
          sessionId = session.id;
          if (seriesId) hlsSessionSeries.set(session.id, seriesId);
          streamUrl = `/api/playback/sessions/${session.id}/index.m3u8`;
          effectiveStartOffset = session.startSec;
        }

        const proto =
          String(req.headers['x-forwarded-proto'] || '')
            .split(',')[0]
            .trim() || 'http';
        const hostHeader = req.headers.host || '127.0.0.1';
        const token = signPlaybackToken(item.id, repo.getPlaybackSecret());
        const signedPath = `${baseStreamPath}?pt=${encodeURIComponent(token)}`;
        const externalUrl = `${proto}://${hostHeader}${signedPath}`;
        const externalPlayers = buildExternalPlayerUrls(externalUrl);

        const durationSec = probe?.durationSec || fallbackDurationSec || 0;
        const resolution = inferResolutionLabel(
          probe?.video?.height || fallbackVideo.height,
          fallbackResolution,
        );

        return {
          itemId: item.id,
          sessionId,
          mode: plan.mode,
          protocol: plan.protocol,
          streamUrl,
          downloadUrl: `${baseStreamPath}?download=1`,
          externalUrl,
          externalPlayers,
          startOffset: effectiveStartOffset,
          durationSec,
          bitrate: probe?.bitrate || fallbackBitrate || 0,
          resolution,
          nasCpuHint: plan.nasCpuHint,
          quality: plan.quality,
          reasons: plan.reasons,
          video: probe?.video || fallbackVideo,
          audioTracks: probe?.audioTracks || [],
          selectedAudioIndex: plan.audioTrackIndex,
          subtitles,
          bitmapSubtitles,
          qualityOptions: QUALITY_PRESETS.filter(
            (p) => p.id === 'auto' || caps.videoTranscode,
          ).map((p) => ({ id: p.id, label: p.label })),
          progress,
        };
      }

      const cinemaStreamRoute =
        /^\/api\/cinema\/items\/([a-f0-9]+)\/stream$/.exec(route);
      if (cinemaStreamRoute && (method === 'GET' || method === 'HEAD')) {
        const item = repo.getCinemaItem(cinemaStreamRoute[1]);
        if (!item) return json(res, 404, { error: 'Media item not found' });
        if (
          !requireSeriesAccess(req, res, item.series, {
            allowPlaybackToken: hasValidPlaybackToken,
          })
        )
          return;
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.relPath);
        return sendFile(req, res, file, query.download === '1');
      }

      const cinemaPlayRoute = /^\/api\/cinema\/items\/([a-f0-9]+)\/play$/.exec(
        route,
      );
      if (cinemaPlayRoute && method === 'POST') {
        const item = repo.getCinemaItem(cinemaPlayRoute[1]);
        if (!item) return json(res, 404, { error: 'Media item not found' });
        if (!requireSeriesAccess(req, res, item.series)) return;
        const input = await body(req);
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.relPath);
        const stat = await fs.stat(file);
        const caps = await playbackCapabilities();

        // Lazy cached ffprobe: probe once per (item, mtime) and persist into SQLite.
        let probe =
          item.streams &&
          item.probedAt &&
          Math.floor(stat.mtimeMs) === Math.floor(item.mtimeMs)
            ? item.streams
            : null;
        if (!probe && caps.ffprobeAvailable) {
          try {
            probe = await probeMediaFile(file, getFfprobe());
            repo.updateCinemaItemProbe(item.id, probe);
          } catch {
            probe = null;
          }
        }

        const subtitles = [
          ...item.subtitles
            .filter((s) => s.webReady)
            .map((s) => ({
              id: `sidecar:${s.id}`,
              source: 'sidecar',
              label: s.isBilingual
                ? `Bilingual · ${s.format.toUpperCase()}`
                : s.lang
                  ? `${s.lang.toUpperCase()} · ${s.format.toUpperCase()}`
                  : s.filename,
              lang: s.lang || '',
              format: s.format,
              isBilingual: s.isBilingual,
              filename: s.filename,
              url: `/api/cinema/subtitles/${encodeURIComponent(s.id)}/vtt?v=${Math.floor(stat.mtimeMs)}`,
            })),
          ...(probe?.subtitleTracks || [])
            .filter((s) => s.webReady)
            .map((s) => ({
              id: `embedded:${s.streamIndex}`,
              source: 'embedded',
              label:
                s.title ||
                `${(s.lang || 'track').toUpperCase()} · ${s.format.toUpperCase()} (Embedded)`,
              lang: s.lang || '',
              format: s.format,
              isBilingual: /双语|简英|繁英|bilingual/i.test(s.title || ''),
              filename: s.title || `Stream #${s.streamIndex}`,
              url: `/api/cinema/items/${encodeURIComponent(item.id)}/subtitles/embedded/${s.streamIndex}/vtt?v=${Math.floor(stat.mtimeMs)}`,
            })),
        ];

        const bitmapSubtitles = [
          ...item.subtitles
            .filter((s) => !s.webReady)
            .map((s) => ({ label: s.filename, format: s.format })),
          ...(probe?.subtitleTracks || [])
            .filter((s) => s.isBitmap)
            .map((s) => ({
              label:
                s.title || `${(s.lang || 'PGS').toUpperCase()} (${s.codec})`,
              format: s.codec,
            })),
        ];

        const payload = await buildPlaybackSessionResponse({
          item,
          seriesId: item.series,
          file,
          input,
          caps,
          probe,
          baseStreamPath: `/api/cinema/items/${item.id}/stream`,
          subtitles,
          bitmapSubtitles,
          fallbackVideo: {
            codec: item.videoCodec || '',
            profile: item.videoProfile || '',
            tag: item.videoTag || '',
            width: item.width || 0,
            height: item.height || 0,
            bitDepth: 8,
            fps: null,
            isHdr: Boolean(item.hdrTag),
            isDolbyVision: item.hdrTag === 'DoVi',
          },
          fallbackBitrate: item.bitrate || 0,
          fallbackDurationSec: item.durationSec || 0,
          fallbackResolution: item.resolution,
          progress: item.progress || null,
        });
        return json(res, 200, payload);
      }

      const videoStreamRoute = /^\/api\/video\/([a-f0-9]+)\/stream$/.exec(
        route,
      );
      if (videoStreamRoute && (method === 'GET' || method === 'HEAD')) {
        const item = repo.getVideo(videoStreamRoute[1]);
        if (!item) return json(res, 404, { error: 'Video not found' });
        if (
          !requireSeriesAccess(req, res, item.series, {
            allowPlaybackToken: hasValidPlaybackToken,
          })
        )
          return;
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.path);
        return sendFile(req, res, file, query.download === '1');
      }

      const videoPlayRoute = /^\/api\/video\/([a-f0-9]+)\/play$/.exec(route);
      if (videoPlayRoute && method === 'POST') {
        const item = repo.getVideo(videoPlayRoute[1]);
        if (!item) return json(res, 404, { error: 'Video not found' });
        if (!requireSeriesAccess(req, res, item.series)) return;
        const input = await body(req);
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.path);
        const caps = await playbackCapabilities();

        let probe = null;
        if (caps.ffprobeAvailable) {
          try {
            probe = await probeMediaFile(file, getFfprobe());
          } catch {
            probe = null;
          }
        }

        const ext = path
          .extname(item.name || '')
          .replace(/^\./, '')
          .toLowerCase();
        const payload = await buildPlaybackSessionResponse({
          item: {
            id: item.id,
            filename: item.name,
            container: ext,
          },
          seriesId: item.series,
          file,
          input,
          caps,
          probe,
          baseStreamPath: `/api/video/${item.id}/stream`,
          subtitles: [],
          bitmapSubtitles: [],
          fallbackVideo: {
            codec: '',
            profile: '',
            tag: '',
            width: 0,
            height: 0,
            bitDepth: 8,
            fps: null,
            isHdr: false,
            isDolbyVision: false,
          },
          fallbackBitrate: 0,
          fallbackDurationSec: 0,
          fallbackResolution: null,
          progress: null,
        });
        return json(res, 200, payload);
      }

      const hlsAssetRoute =
        /^\/api\/playback\/sessions\/([a-f0-9]+)\/([^/]+)$/.exec(route);
      if (hlsAssetRoute && (method === 'GET' || method === 'HEAD')) {
        const [, sid, asset] = hlsAssetRoute;
        const sidSeries = hlsSessionSeries.get(sid);
        if (sidSeries && !requireSeriesAccess(req, res, sidSeries)) return;
        const file = await hls.waitForFile(sid, asset);
        if (!file) return json(res, 404, { error: 'HLS asset not available' });
        if (asset === 'index.m3u8') {
          const raw = await fs.readFile(file, 'utf8');
          const normalized = normalizeHlsPlaylist(raw);
          return sendBuffer(req, res, Buffer.from(normalized, 'utf8'), {
            contentType: 'application/vnd.apple.mpegurl',
            extraHeaders: { 'Cache-Control': 'no-store' },
          });
        }
        return sendFile(req, res, file, false, { immutable: true });
      }

      const hlsSessionRoute =
        /^\/api\/playback\/sessions\/([a-f0-9]+)(?:\/close)?$/.exec(route);
      if (
        hlsSessionRoute &&
        (method === 'DELETE' || (method === 'POST' && route.endsWith('/close')))
      ) {
        hlsSessionSeries.delete(hlsSessionRoute[1]);
        await hls.destroy(hlsSessionRoute[1]);
        return json(res, 200, { closed: hlsSessionRoute[1] });
      }

      const sidecarSubRoute =
        /^\/api\/cinema\/subtitles\/([a-f0-9]+)\/vtt$/.exec(route);
      if (sidecarSubRoute && (method === 'GET' || method === 'HEAD')) {
        const sub = repo.getCinemaSubtitle(sidecarSubRoute[1]);
        if (!sub) return json(res, 404, { error: 'Subtitle not found' });
        if (!requireSeriesAccess(req, res, sub.series)) return;
        const rootPath = repo.resolveSeriesRootPath(
          sub.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, sub.relPath);
        const stat = await fs.stat(file);
        const raw = await fs.readFile(file);
        const { vtt, encoding } = subtitleToWebVtt(raw, sub.format);
        return sendBuffer(req, res, Buffer.from(vtt, 'utf8'), {
          contentType: 'text/vtt; charset=utf-8',
          etag: `"vtt-${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
          mtime: stat.mtime,
          immutable: Boolean(query.v),
          extraHeaders: { 'X-Folio-Subtitle-Encoding': encoding },
        });
      }

      const embeddedSubRoute =
        /^\/api\/cinema\/items\/([a-f0-9]+)\/subtitles\/embedded\/(\d+)\/vtt$/.exec(
          route,
        );
      if (embeddedSubRoute && (method === 'GET' || method === 'HEAD')) {
        const item = repo.getCinemaItem(embeddedSubRoute[1]);
        if (!item) return json(res, 404, { error: 'Media item not found' });
        if (!requireSeriesAccess(req, res, item.series)) return;
        const streamIndex = Number(embeddedSubRoute[2]);
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.relPath);
        const stat = await fs.stat(file);
        const vtt = await embeddedSubs.extractVtt({
          itemId: item.id,
          filePath: file,
          streamIndex,
          mtimeMs: stat.mtimeMs,
        });
        return sendBuffer(req, res, Buffer.from(vtt, 'utf8'), {
          contentType: 'text/vtt; charset=utf-8',
          etag: `"evtt-${item.id}-${streamIndex}-${Math.floor(stat.mtimeMs).toString(16)}"`,
          mtime: stat.mtime,
          immutable: Boolean(query.v),
        });
      }

      const progressRoute =
        /^\/api\/cinema\/items\/([a-f0-9]+)\/progress$/.exec(route);
      if (progressRoute && (method === 'PATCH' || method === 'POST')) {
        const itemSeriesId = repo.getEntitySeriesId(
          'media_item',
          progressRoute[1],
        );
        if (itemSeriesId && !requireSeriesAccess(req, res, itemSeriesId))
          return;
        const input = await body(req);
        const saved = repo.setWatchProgress(progressRoute[1], {
          positionSec: input.positionSec,
          durationSec: input.durationSec,
          completed: input.completed,
        });
        return json(res, 200, { progress: saved });
      }

      const attachmentRoute = /^\/api\/cinema\/attachments\/([a-f0-9]+)$/.exec(
        route,
      );
      if (attachmentRoute && (method === 'GET' || method === 'HEAD')) {
        const att = repo.getMediaAttachment(attachmentRoute[1]);
        if (!att) return json(res, 404, { error: 'Attachment not found' });
        if (!requireSeriesAccess(req, res, att.seriesId)) return;
        const rootPath = repo.resolveSeriesRootPath(
          att.seriesId,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, att.relPath);
        return sendFile(req, res, file, query.download === '1', {
          immutable: Boolean(query.v) && query.download !== '1',
        });
      }

      if (route === '/api/radio/continue' && method === 'GET') {
        if (query.series) {
          if (!requireSeriesAccess(req, res, query.series)) return;
        } else if (!requireDomainAccess(req, res, 'radio')) {
          return;
        }
        return json(res, 200, {
          items: repo.listContinueListening({
            seriesId: query.series || null,
            excludeSeriesIds: pinState.lockedSeriesIds,
            limit: Number(query.limit || 12),
          }),
        });
      }

      // ── Books (Contract D) Endpoints ────────────────────────────────────

      if (route === '/api/books/stats' && method === 'GET') {
        if (query.series) {
          if (!requireSeriesAccess(req, res, query.series)) return;
        } else if (!requireDomainAccess(req, res, 'books')) {
          return;
        }
        return json(
          res,
          200,
          repo.getBooksStats({
            seriesId: query.series || null,
            excludeSeriesIds: pinState.lockedSeriesIds,
          }),
        );
      }

      const seriesBooksStatsRoute =
        /^\/api\/series\/([^/]+)\/books\/stats$/.exec(route);
      if (seriesBooksStatsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesBooksStatsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series) return json(res, 404, { error: 'Series not found' });
        return json(res, 200, {
          series,
          ...repo.getBooksStats({ seriesId }),
        });
      }

      const seriesBooksRoute = /^\/api\/series\/([^/]+)\/books$/.exec(route);
      if (seriesBooksRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesBooksRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series) return json(res, 404, { error: 'Series not found' });
        const result = repo.listBooks({
          seriesId,
          category: query.category || null,
          format: query.format || null,
          multiVolume: query.multiVolume ?? null,
          author: query.author || null,
          q: query.q || '',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || 'name',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, { series, ...result });
      }

      if (route === '/api/books' && method === 'GET') {
        if (query.series) {
          if (!requireSeriesAccess(req, res, query.series)) return;
        } else if (!requireDomainAccess(req, res, 'books')) {
          return;
        }
        const result = repo.listBooks({
          seriesId: query.series || null,
          excludeSeriesIds: pinState.lockedSeriesIds,
          category: query.category || null,
          format: query.format || null,
          multiVolume: query.multiVolume ?? null,
          author: query.author || null,
          q: query.q || '',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || 'name',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, result);
      }

      const bookCoverRoute = /^\/api\/books\/([a-f0-9]+)\/cover$/.exec(route);
      if (bookCoverRoute && (method === 'GET' || method === 'HEAD')) {
        const bookSeriesId = repo.getEntitySeriesId('book', bookCoverRoute[1]);
        if (bookSeriesId && !requireSeriesAccess(req, res, bookSeriesId))
          return;
        const detail = repo.getBook(bookCoverRoute[1]);
        if (!detail || !detail.book.hasCover) {
          return json(res, 404, { error: 'Book cover not found' });
        }
        if (detail.book.coverSource === 'local' && detail.book.coverRelPath) {
          const rootPath = repo.resolveSeriesRootPath(
            detail.book.series,
            repo.getActiveMediaRoot(),
          );
          const file = await safePath(rootPath, detail.book.coverRelPath);
          return serveThumbnail(req, res, file, {
            w: query.w || '560',
            v: query.v || String(Math.floor(detail.book.latestMtimeMs || 1)),
          });
        }
        if (detail.book.coverSource === 'epub' && detail.book.coverCacheRel) {
          const file = await safePath(
            path.join(dataDir, 'cache'),
            detail.book.coverCacheRel,
          );
          if (query.w) {
            return serveThumbnail(req, res, file, {
              w: query.w,
              v: query.v || String(Math.floor(detail.book.latestMtimeMs || 1)),
            });
          }
          return sendFile(req, res, file, false, {
            immutable: Boolean(query.v),
          });
        }
        return json(res, 404, { error: 'Book cover unavailable' });
      }

      const bookFileDownloadRoute =
        /^\/api\/books\/([a-f0-9]+)\/files\/([a-f0-9]+)\/download$/.exec(route);
      if (bookFileDownloadRoute && (method === 'GET' || method === 'HEAD')) {
        const [, bookId, fileId] = bookFileDownloadRoute;
        const bf = repo.getBookFile(bookId, fileId);
        if (!bf) return json(res, 404, { error: 'Book file not found' });
        if (!requireSeriesAccess(req, res, bf.seriesId)) return;
        const rootPath = repo.resolveSeriesRootPath(
          bf.seriesId,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, bf.relPath);
        return sendFile(req, res, file, query.inline !== '1');
      }

      const bookEpubManifestRoute =
        /^\/api\/books\/([a-f0-9]+)\/files\/([a-f0-9]+)\/epub-manifest$/.exec(
          route,
        );
      if (bookEpubManifestRoute && method === 'GET') {
        const [, bookId, fileId] = bookEpubManifestRoute;
        const bf = repo.getBookFile(bookId, fileId);
        if (!bf || bf.format !== 'epub') {
          return json(res, 404, { error: 'EPUB file not found' });
        }
        if (!requireSeriesAccess(req, res, bf.seriesId)) return;
        const rootPath = repo.resolveSeriesRootPath(
          bf.seriesId,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, bf.relPath);
        const manifest = await epubArchiveCache.getManifest(file);
        if (!manifest) {
          return json(res, 422, { error: 'Invalid EPUB archive' });
        }
        return json(res, 200, {
          bookId: bf.bookId,
          fileId: bf.id,
          sizeBytes: manifest.size,
          mtimeMs: manifest.mtimeMs,
          entries: manifest.entries,
        });
      }

      const bookEpubEntryRoute =
        /^\/api\/books\/([a-f0-9]+)\/files\/([a-f0-9]+)\/epub\/(.+)$/.exec(
          route,
        );
      if (bookEpubEntryRoute && (method === 'GET' || method === 'HEAD')) {
        const [, bookId, fileId, rawEntry] = bookEpubEntryRoute;
        const bf = repo.getBookFile(bookId, fileId);
        if (!bf || bf.format !== 'epub') {
          return json(res, 404, { error: 'EPUB file not found' });
        }
        if (!requireSeriesAccess(req, res, bf.seriesId)) return;
        let entryPath;
        try {
          entryPath = rawEntry
            .split('/')
            .map((seg) => decodeURIComponent(seg))
            .join('/');
        } catch {
          return json(res, 400, { error: 'Malformed EPUB entry path' });
        }
        if (
          !entryPath ||
          entryPath.includes('\0') ||
          entryPath.split('/').includes('..')
        ) {
          return json(res, 400, { error: 'Invalid EPUB entry path' });
        }
        const rootPath = repo.resolveSeriesRootPath(
          bf.seriesId,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, bf.relPath);
        const result = await epubArchiveCache.readEntry(file, entryPath);
        if (!result) {
          return json(res, 404, { error: 'EPUB entry not found' });
        }
        const etag = `"${bf.id}-${Math.floor(result.mtimeMs).toString(16)}-${result.entry.localHeaderOffset.toString(16)}-${result.entry.compressedSize.toString(16)}"`;
        return sendBuffer(req, res, result.buffer, {
          contentType: result.contentType,
          etag,
          mtime: new Date(result.mtimeMs),
          extraHeaders: {
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=3600',
          },
        });
      }

      const bookProgressRoute =
        /^\/api\/books\/([a-f0-9]+)\/files\/([a-f0-9]+)\/progress$/.exec(route);
      if (bookProgressRoute) {
        const [, bookId, fileId] = bookProgressRoute;
        const bf = repo.getBookFile(bookId, fileId);
        if (!bf) return json(res, 404, { error: 'Book file not found' });
        if (!requireSeriesAccess(req, res, bf.seriesId)) return;
        if (method === 'GET') {
          return json(res, 200, {
            progress: repo.getBookProgress(bookId, fileId),
          });
        }
        if (method === 'PUT') {
          const payload = await body(req);
          const progress = repo.upsertBookProgress(bookId, fileId, {
            locator: payload.locator,
            fraction: payload.fraction,
            pageNum: payload.pageNum,
            totalPages: payload.totalPages,
            label: payload.label,
          });
          return json(res, 200, { progress });
        }
        if (method === 'DELETE') {
          const removed = repo.deleteBookProgress(bookId, fileId);
          return json(res, 200, removed);
        }
      }

      const bookDetailRoute = /^\/api\/books\/([a-f0-9]+)$/.exec(route);
      if (bookDetailRoute && method === 'GET') {
        const bookSeriesId = repo.getEntitySeriesId('book', bookDetailRoute[1]);
        if (bookSeriesId && !requireSeriesAccess(req, res, bookSeriesId))
          return;
        const detail = repo.getBook(bookDetailRoute[1]);
        if (!detail) return json(res, 404, { error: 'Book not found' });
        return json(res, 200, detail);
      }

      // ── Timeline (Contract C) Endpoints ──────────────────────────────────

      async function resolveSeriesMediaFile(seriesId, relPath) {
        const rootPath = repo.resolveSeriesRootPath(
          seriesId,
          repo.getActiveMediaRoot(),
        );
        return safePath(rootPath, relPath);
      }

      async function hydrateTimelinePageDimensions(seriesId, items) {
        const missing = items
          .filter((a) => a.kind !== 'video' && (!a.width || !a.height))
          .slice(0, 60);
        if (!missing.length) return;
        const rootPath = repo.resolveSeriesRootPath(
          seriesId,
          repo.getActiveMediaRoot(),
        );
        const resolvedPaths = await Promise.all(
          missing.map((a) => safePath(rootPath, a.relPath).catch(() => '')),
        );
        const dims = await readAlbumDimensions(resolvedPaths);
        missing.forEach((asset, i) => {
          const pair = dims[i];
          if (pair && pair[0] > 0 && pair[1] > 0) {
            asset.width = pair[0];
            asset.height = pair[1];
            repo.updateTimelineAssetDimensions(asset.id, pair[0], pair[1]);
          }
        });
      }

      const timelineYearsRoute = /^\/api\/timeline\/([^/]+)\/years$/.exec(
        route,
      );
      if (timelineYearsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(timelineYearsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const data = repo.getTimelineYears(seriesId);
        if (!data)
          return json(res, 404, { error: 'Timeline series not found' });
        return json(res, 200, data);
      }

      const timelineEventsRoute = /^\/api\/timeline\/([^/]+)\/events$/.exec(
        route,
      );
      if (timelineEventsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(timelineEventsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series || !series.enabled)
          return json(res, 404, { error: 'Timeline series not found' });
        const result = repo.listTimelineEvents({
          seriesId,
          year: optionalNonNegInt(query.year),
          q: query.q || '',
          hasRaw: flag(query.hasRaw),
          hasLive: flag(query.hasLive),
          hasVideo: flag(query.hasVideo),
          rawOnly: flag(query.rawOnly),
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || 'date',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, { series, ...result });
      }

      const timelineAssetsRoute = /^\/api\/timeline\/([^/]+)\/assets$/.exec(
        route,
      );
      if (timelineAssetsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(timelineAssetsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series || !series.enabled)
          return json(res, 404, { error: 'Timeline series not found' });
        const result = repo.listTimelineAssets({
          seriesId,
          eventId: query.eventId || null,
          year: optionalNonNegInt(query.year),
          q: query.q || '',
          kind: query.kind || 'all',
          hasRaw: flag(query.hasRaw),
          hasLive: flag(query.hasLive),
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.sort || null,
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        await hydrateTimelinePageDimensions(seriesId, result.items);
        if (result.items.length) {
          const rootPath = repo.resolveSeriesRootPath(
            seriesId,
            repo.getActiveMediaRoot(),
          );
          void Promise.all(
            result.items
              .slice(0, 12)
              .map((a) => safePath(rootPath, a.relPath).catch(() => null)),
          )
            .then((paths) => {
              const valid = paths.filter(Boolean);
              if (valid.length) thumbs.prewarm(valid, THUMB_TIERS.medium, 12);
            })
            .catch(() => {});
        }
        return json(res, 200, { series, ...result });
      }

      const timelineEventDetailRoute =
        /^\/api\/timeline\/events\/([a-f0-9]+)$/.exec(route);
      if (timelineEventDetailRoute && method === 'GET') {
        const eventSeriesId = repo.getEntitySeriesId(
          'timeline_event',
          timelineEventDetailRoute[1],
        );
        if (eventSeriesId && !requireSeriesAccess(req, res, eventSeriesId))
          return;
        const detail = repo.getTimelineEvent(timelineEventDetailRoute[1]);
        if (!detail)
          return json(res, 404, { error: 'Timeline event not found' });
        return json(res, 200, detail);
      }

      const timelineEventPreviewsRoute =
        /^\/api\/timeline\/events\/([a-f0-9]+)\/previews$/.exec(route);
      if (timelineEventPreviewsRoute && method === 'GET') {
        const eventSeriesId = repo.getEntitySeriesId(
          'timeline_event',
          timelineEventPreviewsRoute[1],
        );
        if (eventSeriesId && !requireSeriesAccess(req, res, eventSeriesId))
          return;
        const detail = repo.getTimelineEvent(timelineEventPreviewsRoute[1]);
        if (!detail)
          return json(res, 404, { error: 'Timeline event not found' });
        const page = Math.max(1, Math.trunc(Number(query.page) || 1));
        const pageSize = Math.min(
          48,
          Math.max(1, Math.trunc(Number(query.limit) || 24)),
        );
        const list = repo.listTimelineAssets({
          eventId: detail.event.id,
          kind: 'photos',
          page,
          pageSize,
        });
        const rootPath = repo.resolveSeriesRootPath(
          detail.event.series,
          repo.getActiveMediaRoot(),
        );
        const items = (
          await Promise.all(
            list.items.map(async (asset) => {
              try {
                const file = await safePath(rootPath, asset.relPath);
                return { id: asset.id, file, resolvedReal: file };
              } catch {
                return null;
              }
            }),
          )
        ).filter(Boolean);
        const previews = await thumbs.extractExifBatch(items);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, max-age=3600',
        });
        return res.end(JSON.stringify({ eventId: detail.event.id, previews }));
      }

      const timelineAssetThumbRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/thumb$/.exec(route);
      if (timelineAssetThumbRoute && (method === 'GET' || method === 'HEAD')) {
        const asset = repo.getTimelineAsset(timelineAssetThumbRoute[1]);
        if (!asset)
          return json(res, 404, { error: 'Timeline asset not found' });
        if (!requireSeriesAccess(req, res, asset.series)) return;
        const file = await resolveSeriesMediaFile(asset.series, asset.relPath);
        return serveThumbnail(req, res, file, query);
      }

      const timelineAssetViewRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/view$/.exec(route);
      if (timelineAssetViewRoute && (method === 'GET' || method === 'HEAD')) {
        const asset = repo.getTimelineAsset(timelineAssetViewRoute[1]);
        if (!asset)
          return json(res, 404, { error: 'Timeline asset not found' });
        if (!requireSeriesAccess(req, res, asset.series)) return;
        const file = await resolveSeriesMediaFile(asset.series, asset.relPath);
        const immutable = Boolean(query.v);
        if (query.download === '1') {
          return sendFile(req, res, file, true, { immutable });
        }
        const needsWebJpeg =
          asset.kind === 'raw_photo' ||
          asset.ext === 'heic' ||
          asset.ext === 'heif';
        if (needsWebJpeg) {
          const web = await thumbs.resolveWebImage(file, {
            resolvedReal: file,
          });
          if (web) {
            return sendFile(req, res, web.file, false, {
              immutable,
              extraHeaders: { 'X-Folio-View': web.source },
            });
          }
          return serveThumbnail(req, res, file, { ...query, w: '1200' });
        }
        return sendFile(req, res, file, false, { immutable });
      }

      const timelineAssetLiveRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/live$/.exec(route);
      if (timelineAssetLiveRoute && (method === 'GET' || method === 'HEAD')) {
        const asset = repo.getTimelineAsset(timelineAssetLiveRoute[1]);
        if (!asset || !asset.liveVideoRelPath)
          return json(res, 404, { error: 'Live Photo motion clip not found' });
        if (!requireSeriesAccess(req, res, asset.series)) return;
        const file = await resolveSeriesMediaFile(
          asset.series,
          asset.liveVideoRelPath,
        );
        if (query.transcode === '1') {
          return transcode(req, res, file, getFfmpeg());
        }
        return sendFile(req, res, file, false, {
          immutable: Boolean(query.v),
        });
      }

      const timelineAssetRawRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/raw$/.exec(route);
      if (timelineAssetRawRoute && (method === 'GET' || method === 'HEAD')) {
        const asset = repo.getTimelineAsset(timelineAssetRawRoute[1]);
        if (!asset || !asset.rawRelPath)
          return json(res, 404, { error: 'RAW original not found' });
        if (!requireSeriesAccess(req, res, asset.series)) return;
        const file = await resolveSeriesMediaFile(
          asset.series,
          asset.rawRelPath,
        );
        return sendFile(req, res, file, true);
      }

      const timelineAssetStreamRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/stream$/.exec(route);
      if (timelineAssetStreamRoute && (method === 'GET' || method === 'HEAD')) {
        const asset = repo.getTimelineAsset(timelineAssetStreamRoute[1]);
        if (!asset)
          return json(res, 404, { error: 'Timeline asset not found' });
        if (
          !requireSeriesAccess(req, res, asset.series, {
            allowPlaybackToken: hasValidPlaybackToken,
          })
        )
          return;
        const file = await resolveSeriesMediaFile(asset.series, asset.relPath);
        return sendFile(req, res, file, query.download === '1');
      }

      const timelineAssetPlayRoute =
        /^\/api\/timeline\/assets\/([a-f0-9]+)\/play$/.exec(route);
      if (timelineAssetPlayRoute && method === 'POST') {
        const asset = repo.getTimelineAsset(timelineAssetPlayRoute[1]);
        if (!asset)
          return json(res, 404, { error: 'Timeline asset not found' });
        if (!requireSeriesAccess(req, res, asset.series)) return;
        const input = await body(req);
        const file = await resolveSeriesMediaFile(asset.series, asset.relPath);
        const stat = await fs.stat(file);
        const caps = await playbackCapabilities();

        let probe =
          asset.streams &&
          asset.probedAt &&
          Math.floor(stat.mtimeMs) === Math.floor(asset.mtimeMs)
            ? asset.streams
            : null;
        if (!probe && caps.ffprobeAvailable) {
          try {
            probe = await probeMediaFile(file, getFfprobe());
            repo.updateTimelineAssetProbe(asset.id, probe);
          } catch {
            probe = null;
          }
        }

        const payload = await buildPlaybackSessionResponse({
          item: {
            id: asset.id,
            filename: asset.filename,
            container: asset.ext || '',
          },
          seriesId: asset.series,
          file,
          input,
          caps,
          probe,
          baseStreamPath: `/api/timeline/assets/${asset.id}/stream`,
          subtitles: [],
          bitmapSubtitles: [],
          fallbackVideo: {
            codec: asset.videoCodec || '',
            profile: asset.videoProfile || '',
            tag: asset.videoTag || '',
            width: asset.width || 0,
            height: asset.height || 0,
            bitDepth: 8,
            fps: null,
            isHdr: false,
            isDolbyVision: false,
          },
          fallbackBitrate: asset.bitrate || 0,
          fallbackDurationSec: asset.durationSec || 0,
          fallbackResolution: null,
          progress: null,
        });
        return json(res, 200, payload);
      }

      const seriesModelsRoute = /^\/api\/series\/([^/]+)\/models$/.exec(route);
      if (seriesModelsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesModelsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series) return json(res, 404, { error: 'Series not found' });
        const result = repo.listModels({
          seriesId,
          q: query.q || '',
          groups: queryList(url.searchParams, 'group'),
          kind: query.kind || 'all',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          includeFree: flag(query.includeFree),
          minAlbums: optionalNonNegInt(query.minAlbums),
          maxAlbums: optionalNonNegInt(query.maxAlbums),
          sort: query.sort || 'albums',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, { series, ...result });
      }

      const seriesAlbumsRoute = /^\/api\/series\/([^/]+)\/albums$/.exec(route);
      if (seriesAlbumsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesAlbumsRoute[1]);
        if (!requireSeriesAccess(req, res, seriesId)) return;
        const series = repo.getSeries(seriesId);
        if (!series) return json(res, 404, { error: 'Series not found' });
        const result = repo.listAlbums({
          seriesId,
          q: query.q || '',
          groups: queryList(url.searchParams, 'group'),
          kind: query.kind || 'all',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          includeFree: query.includeFree !== '0',
          sort: query.sort || 'latest',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, { series, ...result });
      }

      if (route === '/api/models' && method === 'GET') {
        const reqSeriesIds = queryList(url.searchParams, 'series', {
          splitComma: true,
        });
        if (reqSeriesIds.length) {
          for (const sid of reqSeriesIds) {
            if (!requireSeriesAccess(req, res, sid)) return;
          }
        } else if (!requireDomainAccess(req, res, 'visual')) {
          return;
        }
        const result = repo.listModels({
          seriesIds: reqSeriesIds,
          excludeSeriesIds: pinState.lockedSeriesIds,
          crossSeries: flag(query.crossSeries),
          q: query.q || '',
          groups: queryList(url.searchParams, 'group'),
          kind: query.kind || 'all',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          includeFree: flag(query.includeFree),
          minAlbums: optionalNonNegInt(query.minAlbums),
          maxAlbums: optionalNonNegInt(query.maxAlbums),
          sort: query.sort || 'albums',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, result);
      }

      const modelRoute = /^\/api\/models\/([^/]+)$/.exec(route);
      if (modelRoute && method === 'GET') {
        const idOrKey = decodeURIComponent(modelRoute[1]);
        const seriesId = query.series || null;
        if (seriesId) {
          if (!requireSeriesAccess(req, res, seriesId)) return;
        } else if (!requireDomainAccess(req, res, 'visual')) {
          return;
        } else if (!pinState.unlocked && pinState.lockedSeriesIds.length) {
          const modelSeries = repo.getModelSeriesIds(idOrKey);
          if (
            modelSeries.length > 0 &&
            modelSeries.every((sid) => lockedSet.has(sid))
          ) {
            return json(res, 401, {
              error: 'Unlock Folio to access this protected module',
              locked: true,
              domain: 'visual',
            });
          }
        }
        const groups = queryList(url.searchParams, 'group');
        const model = repo.getModel(idOrKey, {
          seriesId,
          excludeSeriesIds: pinState.lockedSeriesIds,
        });
        if (!model) return json(res, 404, { error: 'Model not found' });
        const albums = repo.listAlbums({
          modelId: model.id,
          seriesId,
          excludeSeriesIds: pinState.lockedSeriesIds,
          groups,
          liked: flag(query.liked),
          marked: flag(query.marked),
          includeFree: true,
          sort: query.sort || 'latest',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        const videos = repo.listVideos({
          modelId: model.id,
          seriesId,
          excludeSeriesIds: pinState.lockedSeriesIds,
          groups,
          liked: flag(query.liked),
          marked: flag(query.marked),
          sort: query.videoSort || query.sort || 'latest',
          order: query.videoOrder || null,
          page: Number(query.videoPage || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, { model, albums, videos });
      }

      if (route === '/api/albums' && method === 'GET') {
        const reqSeriesIds = queryList(url.searchParams, 'series', {
          splitComma: true,
        });
        if (reqSeriesIds.length) {
          for (const sid of reqSeriesIds) {
            if (!requireSeriesAccess(req, res, sid)) return;
          }
        } else if (!requireDomainAccess(req, res, 'visual')) {
          return;
        }
        const result = repo.listAlbums({
          seriesIds: reqSeriesIds,
          excludeSeriesIds: pinState.lockedSeriesIds,
          modelId: query.model || null,
          groups: queryList(url.searchParams, 'group'),
          kind: query.kind || 'all',
          q: query.q || '',
          letter: query.letter || '',
          liked: flag(query.liked),
          marked: flag(query.marked),
          includeFree: query.includeFree !== '0',
          sort: query.sort || 'latest',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, result);
      }

      const albumRoute = /^\/api\/albums\/([a-f0-9]+)$/.exec(route);
      if (albumRoute && method === 'GET') {
        const albumSeriesId = repo.getEntitySeriesId('album', albumRoute[1]);
        if (albumSeriesId && !requireSeriesAccess(req, res, albumSeriesId))
          return;
        const album = repo.getAlbum(albumRoute[1]);
        if (!album) return json(res, 404, { error: 'Album not found' });
        const missing = album.images.filter((img) => !img.width || !img.height);
        if (missing.length) {
          const verifiedRoot = await verifyArchiveRoot({
            repo,
            mediaRoot: repo.getActiveMediaRoot(),
            readOnly: true,
          }).catch(() => null);
          const resolved = verifiedRoot
            ? await Promise.all(
                missing.map(async (img) => {
                  try {
                    const file = await safePath(
                      verifiedRoot.baseReal,
                      path.join(album.path, img.filename),
                    );
                    const st = await fs.stat(file);
                    return {
                      file,
                      sizeBytes: st.size,
                      mtimeMs: Math.floor(st.mtimeMs),
                    };
                  } catch {
                    return null;
                  }
                }),
              )
            : [];
          const dims = await readAlbumDimensions(
            resolved.map((r) => r?.file || ''),
          );
          const updates = [];
          missing.forEach((img, i) => {
            const pair = dims[i];
            const info = resolved[i];
            if (pair && pair[0] > 0 && pair[1] > 0 && info) {
              img.width = pair[0];
              img.height = pair[1];
              updates.push({
                id: img.id,
                width: pair[0],
                height: pair[1],
                sizeBytes: info.sizeBytes,
                mtimeMs: info.mtimeMs,
              });
            }
          });
          repo.updateImageDimensions(updates);
          album.dimensions = album.images.map((img) =>
            img.width && img.height ? [img.width, img.height] : null,
          );
        }
        // Kick off low-priority background pre-warm of the first viewport while the browser parses JSON.
        if (album.images.length) {
          void verifyArchiveRoot({
            repo,
            mediaRoot: repo.getActiveMediaRoot(),
            readOnly: true,
          })
            .then(async ({ baseReal }) => {
              const firstPaths = (
                await Promise.all(
                  album.images
                    .slice(0, 12)
                    .map((img) =>
                      safePath(
                        baseReal,
                        path.join(album.path, img.filename),
                      ).catch(() => null),
                    ),
                )
              ).filter(Boolean);
              thumbs.prewarm(firstPaths, THUMB_TIERS.medium, 12);
            })
            .catch(() => {});
        }
        return json(res, 200, album);
      }

      const albumPreviewsRoute = /^\/api\/albums\/([a-f0-9]+)\/previews$/.exec(
        route,
      );
      if (albumPreviewsRoute && method === 'GET') {
        const albumSeriesId = repo.getEntitySeriesId(
          'album',
          albumPreviewsRoute[1],
        );
        if (albumSeriesId && !requireSeriesAccess(req, res, albumSeriesId))
          return;
        const album = repo.getAlbum(albumPreviewsRoute[1]);
        if (!album) return json(res, 404, { error: 'Album not found' });
        const offset = Math.max(0, Math.trunc(Number(query.offset) || 0));
        const limit = Math.min(
          48,
          Math.max(1, Math.trunc(Number(query.limit) || 24)),
        );
        const slice = album.images.slice(offset, offset + limit);
        const { baseReal } = await verifyArchiveRoot({
          repo,
          mediaRoot: repo.getActiveMediaRoot(),
          readOnly: true,
        });
        const items = (
          await Promise.all(
            slice.map(async (img) => {
              try {
                const file = await safePath(
                  baseReal,
                  path.join(album.path, img.filename),
                );
                return { id: img.id, file, resolvedReal: file };
              } catch {
                return null;
              }
            }),
          )
        ).filter(Boolean);
        const previews = await thumbs.extractExifBatch(items);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, max-age=3600',
        });
        return res.end(JSON.stringify({ albumId: album.id, previews }));
      }

      if (route === '/api/curations' && method === 'GET') {
        return json(
          res,
          200,
          repo.getCurationSummary({
            excludeSeriesIds: pinState.lockedSeriesIds,
          }),
        );
      }

      const curationDomainRoute = /^\/api\/curations\/(like|mark)$/.exec(route);
      if (curationDomainRoute && method === 'GET') {
        const [, action] = curationDomainRoute;
        const domain = query.domain || 'all';
        if (domain !== 'all' && !requireDomainAccess(req, res, domain)) return;
        const result = repo.listCurationsByDomain(action, {
          domain,
          subType: query.subType || 'all',
          sort: query.sort || 'recent',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
          excludeSeriesIds: pinState.lockedSeriesIds,
        });
        return json(res, 200, result);
      }

      const curationListRoute =
        /^\/api\/curations\/(like|mark)\/([a-z_]+)$/.exec(route);
      if (curationListRoute && method === 'GET') {
        const [, action, entityType] = curationListRoute;
        if (
          query.domain &&
          query.domain !== 'all' &&
          !requireDomainAccess(req, res, query.domain)
        ) {
          return;
        }
        const result = repo.listCurations(action, entityType, {
          domain: query.domain || null,
          excludeSeriesIds: pinState.lockedSeriesIds,
          sort: query.sort || 'recent',
          order: query.order || null,
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, result);
      }

      const curationItemRoute =
        /^\/api\/curations\/(like|mark)\/([a-z_]+)\/([^/]+)$/.exec(route);
      if (curationItemRoute) {
        const [, action, entityType, rawId] = curationItemRoute;
        const entityId = decodeURIComponent(rawId);
        if (entityType === 'model') {
          if (!requireDomainAccess(req, res, 'visual')) return;
          if (!pinState.unlocked && pinState.lockedSeriesIds.length) {
            const modelSeries = repo.getModelSeriesIds(entityId);
            if (
              modelSeries.length > 0 &&
              modelSeries.every((sid) => lockedSet.has(sid))
            ) {
              return json(res, 401, {
                error: 'Unlock Folio to access this protected module',
                locked: true,
                domain: 'visual',
              });
            }
          }
        } else {
          const ownerSeriesId = repo.getEntitySeriesId(entityType, entityId);
          if (ownerSeriesId && !requireSeriesAccess(req, res, ownerSeriesId))
            return;
        }
        if (method === 'PUT') {
          const input = await body(req);
          const noteArg = Object.prototype.hasOwnProperty.call(input, 'note')
            ? (input.note ?? null)
            : undefined;
          const result = repo.setCuration(
            action,
            entityType,
            entityId,
            noteArg,
          );
          return json(res, 200, {
            ...result,
            summary: repo.getCurationSummary({
              excludeSeriesIds: pinState.lockedSeriesIds,
            }),
          });
        }
        if (method === 'DELETE') {
          const result = repo.removeCuration(action, entityType, entityId);
          return json(res, 200, {
            ...result,
            summary: repo.getCurationSummary({
              excludeSeriesIds: pinState.lockedSeriesIds,
            }),
          });
        }
      }

      if (route === '/api/search' && method === 'GET') {
        if (
          query.domain &&
          query.domain !== 'all' &&
          !requireDomainAccess(req, res, query.domain)
        ) {
          return;
        }
        const types = query.type
          ? [query.type]
          : query.types
            ? query.types.split(',').filter(Boolean)
            : null;
        const mode = query.mode === 'page' ? 'page' : 'palette';
        const result = repo.search(query.q || '', {
          types,
          domain: query.domain || null,
          excludeSeriesIds: pinState.lockedSeriesIds,
          mode,
          limit: Number(query.limit || 6),
          page: Number(query.page || 1),
          pageSize: Number(query.pageSize || DEFAULT_PAGE_SIZE),
        });
        return json(res, 200, result);
      }

      const mediaThumb = /^\/api\/media\/thumb\/([a-f0-9]+)$/.exec(route);
      if (mediaThumb) {
        const item = repo.getImage(mediaThumb[1]);
        if (!item) return json(res, 404, { error: 'Image not found' });
        if (!requireSeriesAccess(req, res, item.seriesId)) return;
        const file = await resolveMediaFile(item.relPath);
        return serveThumbnail(req, res, file, query);
      }

      const mediaImage = /^\/api\/media\/image\/([a-f0-9]+)$/.exec(route);
      if (mediaImage) {
        const item = repo.getImage(mediaImage[1]);
        if (!item) return json(res, 404, { error: 'Image not found' });
        if (!requireSeriesAccess(req, res, item.seriesId)) return;
        const file = await resolveMediaFile(item.relPath);
        return sendFile(req, res, file, query.download === '1', {
          immutable: Boolean(query.v),
        });
      }

      const thumb = /^\/api\/thumb\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (thumb) {
        const row = repo.getAlbumImageByIndex(thumb[1], Number(thumb[2]));
        if (!row) return json(res, 404, { error: 'Image not found' });
        if (!requireSeriesAccess(req, res, row.series_id)) return;
        const file = await resolveMediaFile(
          path.join(row.rel_path, row.filename),
        );
        return serveThumbnail(req, res, file, query);
      }

      const image = /^\/api\/image\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (image) {
        const row = repo.getAlbumImageByIndex(image[1], Number(image[2]));
        if (!row) return json(res, 404, { error: 'Image not found' });
        if (!requireSeriesAccess(req, res, row.series_id)) return;
        const file = await resolveMediaFile(
          path.join(row.rel_path, row.filename),
        );
        return sendFile(req, res, file, query.download === '1', {
          immutable: Boolean(query.v),
        });
      }

      const video = /^\/api\/video\/([a-f0-9]+)$/.exec(route);
      if (video) {
        const item = repo.getVideo(video[1]);
        if (!item) return json(res, 404, { error: 'Video not found' });
        if (!requireSeriesAccess(req, res, item.series)) return;
        return transcode(
          req,
          res,
          await resolveMediaFile(item.path),
          getFfmpeg(),
        );
      }

      if (route.startsWith('/api/'))
        return json(res, 404, { error: 'Not found' });
      if (method !== 'GET' && method !== 'HEAD')
        return json(res, 405, { error: 'Method not allowed' });

      const relative =
        route === '/' ? 'index.html' : decodeURIComponent(route.slice(1));
      const file = await safePath(dist, relative).catch(() => null);
      if (file && (await fs.stat(file)).isFile())
        return sendStatic(req, res, file, {
          html: relative === 'index.html',
          immutable: route.startsWith('/assets/'),
        });
      if (path.extname(route)) return json(res, 404, { error: 'Not found' });
      return sendStatic(req, res, path.join(dist, 'index.html'), {
        html: true,
      });
    } catch (error) {
      if (!res.headersSent)
        json(res, error.status || (error.code === 'ENOENT' ? 404 : 500), {
          error: error.message || 'Internal error',
        });
      else res.destroy();
    }
  };

  const server = http.createServer(handler);
  server.once('close', () => {
    closing = true;
    metadata.stopBatch();
    thumbs.close();
    void hls.close();
    const shutdown = () => {
      try {
        repo.close();
      } catch {
        // Already closed.
      }
    };
    if (activeScan || pendingByScope.size > 0) {
      void scanQueue.then(shutdown, shutdown);
    } else {
      shutdown();
    }
  });

  if (repo.needsStartupScan()) {
    const exists = await fs.access(repo.getSetting('mediaRoot')).then(
      () => true,
      () => false,
    );
    if (exists) {
      server.once('listening', () => {
        if (closing) return;
        void refresh().catch((error) => {
          if (!closing) console.error('Folio scan failed:', error);
        });
      });
    }
  }

  server.folio = {
    refresh,
    repo,
    thumbs,
    metadata,
    dataDir,
    get settings() {
      return repo.getSettings();
    },
    get scanning() {
      return !!activeScan;
    },
  };
  return server;
}
