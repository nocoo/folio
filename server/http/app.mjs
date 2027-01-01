import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PAGE_SIZE, openRepository } from '../domain/db.mjs';
import { safePath, scan, verifyArchiveRoot } from '../domain/scanner.mjs';
import { createAuthorProfileClient } from './author-profile.mjs';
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
import { readAlbumDimensions } from './dimensions.mjs';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const base = fileURLToPath(new URL('../../', import.meta.url));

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
  const ffmpeg =
    options.ffmpegBin || process.env.FFMPEG_BIN || '/usr/bin/ffmpeg';
  const convert =
    options.convertBin || process.env.CONVERT_BIN || '/usr/bin/convert';
  const capabilities = () => videoCapabilities(ffmpeg);
  const thumbs = new Thumbnails(dataDir, ffmpeg, convert, {
    turbo: options.turbo,
    pythonBin: options.pythonBin,
    workers: options.thumbWorkers,
    concurrency: options.thumbConcurrency,
  });
  const dist = options.dist || path.join(base, 'dist');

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
          return await scan({
            repo,
            mediaRoot: repo.getSetting('mediaRoot'),
            seriesId,
          });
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

  const auth = (req) => {
    const settings = repo.getSettings();
    return (
      !settings.pinEnabled ||
      repo.hasSession(cookie(req)) ||
      repo.hasSession(bearer(req))
    );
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

      if (route === '/api/health') {
        return json(res, 200, {
          ok: true,
          name: 'Folio',
          version: '0.4.1',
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
        return json(res, 200, {
          enabled: repo.getSettings().pinEnabled,
          unlocked: auth(req),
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

      if (route.startsWith('/api/') && !auth(req))
        return json(res, 401, { error: 'Unlock Folio to continue' });

      if (route === '/api/scan' && method === 'POST') {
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
        return json(res, 200, {
          ...repo.getSettings(),
          capabilities: await capabilities(),
          roots: repo.listRoots(),
          series: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      if (route === '/api/settings' && method === 'PATCH') {
        const input = await body(req);
        const { settings, securityChanged, keptSessionCount } =
          repo.applySettingsPatch(input, {
            keepTokens: [cookie(req), bearer(req)],
          });
        if (securityChanged && keptSessionCount === 0) {
          issueSession(res);
        }
        return json(res, 200, {
          ...settings,
          capabilities: await capabilities(),
          roots: repo.listRoots(),
          series: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      if (route === '/api/roots' && method === 'GET') {
        return json(res, 200, { roots: repo.listRoots() });
      }

      if (route === '/api/roots' && method === 'POST') {
        const input = await body(req);
        const root = repo.upsertRoot(input);
        return json(res, 200, { root, roots: repo.listRoots() });
      }

      const rootRoute = /^\/api\/roots\/([^/]+)$/.exec(route);
      if (rootRoute && method === 'DELETE') {
        const id = decodeURIComponent(rootRoute[1]);
        const removed = repo.deleteRoot(id);
        return json(res, 200, { ...removed, roots: repo.listRoots() });
      }

      if (route === '/api/series' && method === 'GET') {
        return json(res, 200, {
          series: repo.listSeries({ includeDisabled: flag(query.all) }),
          roots: repo.listRoots(),
          stats: repo.stats(),
          scanning: !!activeScan,
          ready: repo.isReady(),
          capabilities: await capabilities(),
        });
      }

      if (route === '/api/series' && method === 'POST') {
        const input = await body(req);
        const created = repo.upsertSeries(input);
        return json(res, 200, {
          series: created,
          allSeries: repo.listSeries({ includeDisabled: true }),
          stats: repo.stats(),
        });
      }

      const seriesSingleRoute = /^\/api\/series\/([^/]+)$/.exec(route);
      if (seriesSingleRoute && method === 'PATCH') {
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
        const result = repo.listCinemaTitles({
          seriesId: query.series || null,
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
        const detail = repo.getCinemaTitle(titleDetailRoute[1]);
        if (!detail) return json(res, 404, { error: 'Title not found' });
        return json(res, 200, detail);
      }

      const cinemaStreamRoute =
        /^\/api\/cinema\/items\/([a-f0-9]+)\/stream$/.exec(route);
      if (cinemaStreamRoute && (method === 'GET' || method === 'HEAD')) {
        const item = repo.getCinemaItem(cinemaStreamRoute[1]);
        if (!item) return json(res, 404, { error: 'Media item not found' });
        const rootPath = repo.resolveSeriesRootPath(
          item.series,
          repo.getActiveMediaRoot(),
        );
        const file = await safePath(rootPath, item.relPath);
        return sendFile(req, res, file, query.download === '1');
      }

      const seriesModelsRoute = /^\/api\/series\/([^/]+)\/models$/.exec(route);
      if (seriesModelsRoute && method === 'GET') {
        const seriesId = decodeURIComponent(seriesModelsRoute[1]);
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
        const result = repo.listModels({
          seriesIds: queryList(url.searchParams, 'series', {
            splitComma: true,
          }),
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
        const groups = queryList(url.searchParams, 'group');
        const model = repo.getModel(idOrKey, { seriesId });
        if (!model) return json(res, 404, { error: 'Model not found' });
        const albums = repo.listAlbums({
          modelId: model.id,
          seriesId,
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
        const result = repo.listAlbums({
          seriesIds: queryList(url.searchParams, 'series', {
            splitComma: true,
          }),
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
        return json(res, 200, repo.getCurationSummary());
      }

      const curationListRoute =
        /^\/api\/curations\/(like|mark)\/([a-z_]+)$/.exec(route);
      if (curationListRoute && method === 'GET') {
        const [, action, entityType] = curationListRoute;
        const result = repo.listCurations(action, entityType, {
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
        if (method === 'PUT') {
          const input = await body(req);
          return json(
            res,
            200,
            repo.setCuration(action, entityType, entityId, input.note ?? null),
          );
        }
        if (method === 'DELETE') {
          return json(
            res,
            200,
            repo.removeCuration(action, entityType, entityId),
          );
        }
      }

      if (route === '/api/search' && method === 'GET') {
        const types = query.type
          ? [query.type]
          : query.types
            ? query.types.split(',').filter(Boolean)
            : null;
        const mode = query.mode === 'page' ? 'page' : 'palette';
        const result = repo.search(query.q || '', {
          types,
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
        const file = await resolveMediaFile(item.relPath);
        return serveThumbnail(req, res, file, query);
      }

      const mediaImage = /^\/api\/media\/image\/([a-f0-9]+)$/.exec(route);
      if (mediaImage) {
        const item = repo.getImage(mediaImage[1]);
        if (!item) return json(res, 404, { error: 'Image not found' });
        const file = await resolveMediaFile(item.relPath);
        return sendFile(req, res, file, query.download === '1', {
          immutable: Boolean(query.v),
        });
      }

      const thumb = /^\/api\/thumb\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (thumb) {
        const row = repo.getAlbumImageByIndex(thumb[1], Number(thumb[2]));
        if (!row) return json(res, 404, { error: 'Image not found' });
        const file = await resolveMediaFile(
          path.join(row.rel_path, row.filename),
        );
        return serveThumbnail(req, res, file, query);
      }

      const image = /^\/api\/image\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (image) {
        const row = repo.getAlbumImageByIndex(image[1], Number(image[2]));
        if (!row) return json(res, 404, { error: 'Image not found' });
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
        return transcode(req, res, await resolveMediaFile(item.path), ffmpeg);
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
    thumbs.close();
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
