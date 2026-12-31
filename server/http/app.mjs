import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  scan,
  readJson,
  writeJson,
  publicIndex,
  safePath,
  indexVersion,
} from '../domain/scanner.mjs';
import { SeriesRegistry } from '../domain/series/index.mjs';
import { sendStatic } from './static.mjs';
import {
  Thumbnails,
  sendFile,
  albumImage,
  transcode,
  videoCapabilities,
} from './media.mjs';
import { readAlbumDimensions } from './dimensions.mjs';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const defaults = {
  pinEnabled: true,
  pin: '0000',
  mediaRoot: '/volume1/archive',
  slideInterval: 3,
  gridColumns: 4,
};

function gravatarUrl(email) {
  const digest = createHash('sha256')
    .update(email.trim().toLowerCase())
    .digest('hex');
  return `https://www.gravatar.com/avatar/${digest}?s=80&d=404`;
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

function resolveAccessUser(req, fallbackUser) {
  const jwt = decodeJwtPayload(req.headers['cf-access-jwt-assertion']);
  const headerEmail = String(
    req.headers['cf-access-authenticated-user-email'] || '',
  ).trim();
  const email = String(jwt?.email || headerEmail || '').trim();
  if (email) {
    const name = String(jwt?.name || '').trim() || nameFromEmail(email);
    return {
      name,
      email,
      avatar: gravatarUrl(email),
      source: 'cloudflare-access',
    };
  }
  if (fallbackUser?.email) {
    return {
      name: fallbackUser.name || nameFromEmail(fallbackUser.email),
      email: fallbackUser.email,
      avatar: fallbackUser.avatar || gravatarUrl(fallbackUser.email),
      source: 'local',
    };
  }
  return null;
}
const base = fileURLToPath(new URL('../../', import.meta.url));
const emptyIndex = (registry) => ({
  schemaVersion: indexVersion,
  version: indexVersion,
  scannedAt: null,
  duration: 0,
  series: Object.fromEntries(
    registry.list().map((adapter) => [
      adapter.id,
      {
        id: adapter.id,
        name: adapter.name,
        enabled: adapter.enabled,
        sources: adapter.sources.map((source) => ({
          ...source,
          found: false,
        })),
        groups: {},
        models: 0,
        albums: 0,
        images: 0,
        videos: 0,
      },
    ]),
  ),
  models: {},
  albums: {},
  videos: {},
  sources: {},
});
const cookie = (req) =>
  (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('folio_session='))
    ?.slice(14);
function pinEquals(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}
async function body(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 32768)
      throw Object.assign(new Error('Request too large'), { status: 413 });
  }
  return data ? JSON.parse(data) : {};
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
export async function createApp(options = {}) {
  const dataDir =
    options.dataDir || process.env.DATA_DIR || path.join(base, 'data');
  await fs.mkdir(dataDir, { recursive: true });
  const settingsFile = path.join(dataDir, 'settings.json');
  let settings = {
    ...defaults,
    ...options.settings,
    ...(await readJson(settingsFile, {})),
  };
  if (options.mediaRoot) settings.mediaRoot = options.mediaRoot;
  if (process.env.MEDIA_ROOT) settings.mediaRoot = process.env.MEDIA_ROOT;
  await writeJson(settingsFile, settings);
  const registry = await SeriesRegistry.load(dataDir);
  const persisted = await readJson(path.join(dataDir, 'index.json'), null);
  let data =
    persisted?.schemaVersion === indexVersion
      ? persisted
      : emptyIndex(registry);
  let scanning = null;
  const sessionsFile = path.join(dataDir, 'sessions.json');
  const sessionTtlMs = options.sessionTtlMs ?? SESSION_TTL_MS;
  const sessionMaxAge = Math.max(1, Math.floor(sessionTtlMs / 1000));
  const sessions = new Map();
  const persistedSessions = await readJson(sessionsFile, null);
  const nowOnBoot = Date.now();
  if (persistedSessions && typeof persistedSessions === 'object') {
    for (const [token, expiresAt] of Object.entries(persistedSessions)) {
      if (typeof expiresAt === 'number' && expiresAt > nowOnBoot)
        sessions.set(token, expiresAt);
    }
  }
  let sessionSaveQueue = Promise.resolve();
  function saveSessions() {
    const now = Date.now();
    const snapshot = {};
    for (const [token, expiresAt] of sessions) {
      if (expiresAt > now) snapshot[token] = expiresAt;
      else sessions.delete(token);
    }
    sessionSaveQueue = sessionSaveQueue
      .catch(() => {})
      .then(() => writeJson(sessionsFile, snapshot));
    return sessionSaveQueue;
  }
  function hasSession(token) {
    if (!token) return false;
    const expiresAt = sessions.get(token);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
      sessions.delete(token);
      void saveSessions();
      return false;
    }
    return true;
  }
  const ffmpeg =
    options.ffmpegBin || process.env.FFMPEG_BIN || '/usr/bin/ffmpeg';
  const convert =
    options.convertBin || process.env.CONVERT_BIN || '/usr/bin/convert';
  const capabilities = () => videoCapabilities(ffmpeg);
  const thumbs = new Thumbnails(dataDir, ffmpeg, convert);
  const dist = options.dist || path.join(base, 'dist');
  async function refresh() {
    if (scanning) return scanning;
    scanning = (async () => {
      if (options.scanDelay)
        await new Promise((resolve) => setTimeout(resolve, options.scanDelay));
      const next = await scan({
        mediaRoot: settings.mediaRoot,
        dataDir,
        registry,
      });
      data = next;
      return next;
    })().finally(() => {
      scanning = null;
    });
    return scanning;
  }
  const auth = (req) =>
    !settings.pinEnabled ||
    hasSession(cookie(req)) ||
    hasSession((req.headers.authorization || '').replace(/^Bearer /i, ''));
  async function session(res) {
    const token = randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + sessionTtlMs);
    await saveSessions();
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
      req.query = Object.fromEntries(url.searchParams);
      const method = req.method;
      if (route === '/api/health')
        return json(res, 200, {
          ok: true,
          name: 'Folio',
          version: '0.3.1',
          scanning: !!scanning,
          ready: !!data.scannedAt,
        });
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
          enabled: settings.pinEnabled,
          unlocked: auth(req),
          user: resolveAccessUser(req, devUser),
        });
      }
      if (route === '/api/auth/unlock' && method === 'POST') {
        const input = await body(req);
        if (!settings.pinEnabled)
          return json(res, 200, { ok: true, token: await session(res) });
        if (!validatePin(input.pin) || !pinEquals(input.pin, settings.pin))
          return json(res, 401, { error: 'Incorrect PIN' });
        return json(res, 200, { ok: true, token: await session(res) });
      }
      if (route === '/api/auth/lock' && method === 'POST') {
        sessions.delete(cookie(req));
        sessions.delete(
          (req.headers.authorization || '').replace(/^Bearer /i, ''),
        );
        await saveSessions();
        res.setHeader(
          'Set-Cookie',
          'folio_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
        );
        return json(res, 200, { ok: true });
      }
      if (route.startsWith('/api/') && !auth(req))
        return json(res, 401, { error: 'Unlock Folio to continue' });
      if (route === '/api/index' && method === 'GET')
        return json(res, 200, {
          ...publicIndex(data),
          scanning: !!scanning,
          ready: !!data.scannedAt,
          capabilities: await capabilities(),
        });
      if (route === '/api/scan' && method === 'POST') {
        const next = await refresh();
        return json(res, 200, {
          ...publicIndex(next),
          scanning: !!scanning,
          ready: !!next.scannedAt,
          capabilities: await capabilities(),
        });
      }
      if (route === '/api/settings' && method === 'GET')
        return json(res, 200, {
          ...settings,
          capabilities: await capabilities(),
          series: registry
            .list()
            .map((a) => ({ ...a.config, enabled: a.enabled })),
        });
      if (route === '/api/settings' && method === 'PATCH') {
        const input = await body(req);
        if (input.pin !== undefined && !validatePin(input.pin))
          return json(res, 400, { error: 'PIN must contain 4–8 digits' });
        if (
          input.pinEnabled !== undefined &&
          typeof input.pinEnabled !== 'boolean'
        )
          return json(res, 400, { error: 'Invalid PIN setting' });
        if (
          input.mediaRoot !== undefined &&
          (typeof input.mediaRoot !== 'string' ||
            !path.isAbsolute(input.mediaRoot))
        )
          return json(res, 400, {
            error: 'Media root must be an absolute path',
          });
        if (
          input.slideInterval !== undefined &&
          ![2, 3, 5].includes(Number(input.slideInterval))
        )
          return json(res, 400, { error: 'Invalid slide interval' });
        if (
          input.gridColumns !== undefined &&
          ![2, 3, 4, 5, 6].includes(Number(input.gridColumns))
        )
          return json(res, 400, { error: 'Invalid grid columns' });
        const securityChange =
          (input.pin !== undefined && input.pin !== settings.pin) ||
          (input.pinEnabled !== undefined &&
            input.pinEnabled !== settings.pinEnabled);
        const currentTokens = [
          cookie(req),
          (req.headers.authorization || '').replace(/^Bearer /i, ''),
        ].filter((token) => hasSession(token));
        for (const key of [
          'pin',
          'pinEnabled',
          'mediaRoot',
          'slideInterval',
          'gridColumns',
        ])
          if (input[key] !== undefined)
            settings[key] =
              key === 'slideInterval' || key === 'gridColumns'
                ? Number(input[key])
                : input[key];
        if (securityChange) {
          for (const token of sessions.keys())
            if (!currentTokens.includes(token)) sessions.delete(token);
          if (!currentTokens.length) await session(res);
          else await saveSessions();
        }
        await writeJson(settingsFile, settings);
        return json(res, 200, settings);
      }
      const modelRoute = /^\/api\/models\/([a-f0-9]+)$/.exec(route);
      if (modelRoute) {
        const model = data.models[modelRoute[1]];
        if (!model) return json(res, 404, { error: 'Model not found' });
        return json(res, 200, {
          ...model,
          albums: model.albums.map((id) => data.albums[id]),
          videos: model.videos.map((id) => data.videos[id]),
        });
      }
      const albumRoute = /^\/api\/albums\/([a-f0-9]+)$/.exec(route);
      if (albumRoute) {
        const album = data.albums[albumRoute[1]];
        if (!album) return json(res, 404, { error: 'Album not found' });
        const files = await Promise.all(
          album.images.map((_, idx) =>
            albumImage(settings.mediaRoot, album, idx).catch(() => null),
          ),
        );
        const dimensions = await readAlbumDimensions(files.map((f) => f || ''));
        return json(res, 200, { ...album, dimensions });
      }
      const thumb = /^\/api\/thumb\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (thumb) {
        const album = data.albums[thumb[1]];
        if (!album) return json(res, 404, { error: 'Album not found' });
        const file = await albumImage(
          settings.mediaRoot,
          album,
          Number(thumb[2]),
        );
        return sendFile(req, res, await thumbs.make(file, req.query.w));
      }
      const image = /^\/api\/image\/([a-f0-9]+)\/(\d+)$/.exec(route);
      if (image) {
        const album = data.albums[image[1]];
        if (!album) return json(res, 404, { error: 'Album not found' });
        return sendFile(
          req,
          res,
          await albumImage(settings.mediaRoot, album, Number(image[2])),
          req.query.download === '1',
        );
      }
      const video = /^\/api\/video\/([a-f0-9]+)$/.exec(route);
      if (video) {
        const item = data.videos[video[1]];
        if (!item) return json(res, 404, { error: 'Video not found' });
        return transcode(
          req,
          res,
          await safePath(settings.mediaRoot, item.path),
          ffmpeg,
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
  if (!persisted || persisted.schemaVersion !== indexVersion) {
    const exists = await fs.access(settings.mediaRoot).then(
      () => true,
      () => false,
    );
    if (exists)
      server.once('listening', () => {
        void refresh().catch((error) =>
          console.error('Folio scan failed:', error),
        );
      });
  }
  server.folio = {
    refresh,
    get data() {
      return data;
    },
    get settings() {
      return settings;
    },
    get scanning() {
      return !!scanning;
    },
    registry,
    dataDir,
  };
  return server;
}
