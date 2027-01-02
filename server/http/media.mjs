import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { safePath } from '../domain/scanner.mjs';
import {
  ExifThumbCache,
  isJpegPath,
  isRawPath,
  readExifThumbSync,
  readRawPreviewSync,
} from './exif.mjs';

export const THUMB_TIERS = Object.freeze({
  small: 160,
  medium: 560,
  hd: 1600,
});

export const THUMB_PRIORITY = Object.freeze({
  HIGH: 0,
  NORMAL: 1,
  LOW: 2,
});

export function resolveThumbTier(rawWidth) {
  const n = Number(rawWidth);
  if (!Number.isFinite(n) || n <= 0) return THUMB_TIERS.medium;
  if (n <= THUMB_TIERS.small) return THUMB_TIERS.small;
  if (n <= 768) return THUMB_TIERS.medium;
  return THUMB_TIERS.hd;
}

const types = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.cr3': 'image/x-canon-cr3',
  '.cr2': 'image/x-canon-cr2',
  '.dng': 'image/x-adobe-dng',
  '.nef': 'image/x-nikon-nef',
  '.arw': 'image/x-sony-arw',
  '.raf': 'image/x-fuji-raf',
  '.orf': 'image/x-olympus-orf',
  '.rw2': 'image/x-panasonic-rw2',
  '.xmp': 'application/rdf+xml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wmv': 'video/x-ms-wmv',
  '.avi': 'video/x-msvideo',
  '.rmvb': 'application/vnd.rn-realmedia-vbr',
  '.rm': 'application/vnd.rn-realmedia',
  '.flv': 'video/x-flv',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.m4s': 'video/iso.segment',
  '.srt': 'text/plain; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8',
  '.ssa': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.opf': 'application/oebps-package+xml; charset=utf-8',
  '.ncx': 'application/x-dtbncx+xml; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.zip': 'application/zip',
  '.doc': 'application/msword',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export const mime = (file) =>
  types[path.extname(file).toLowerCase()] || 'application/octet-stream';

export function mediaHeaders(file, stat, { immutable = false } = {}) {
  const tag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  return {
    'Content-Type': mime(file),
    'Cache-Control': immutable
      ? 'private, max-age=31536000, immutable'
      : 'private, max-age=86400',
    ETag: tag,
    'Last-Modified': stat.mtime.toUTCString(),
    'Accept-Ranges': 'bytes',
  };
}

export function conditional(req, res, headers) {
  if (
    req.headers['if-none-match'] === headers.ETag ||
    (req.headers['if-modified-since'] &&
      headers['Last-Modified'] &&
      new Date(req.headers['if-modified-since']).getTime() >=
        new Date(headers['Last-Modified']).getTime())
  ) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  return false;
}

export function sendBuffer(
  req,
  res,
  buffer,
  {
    contentType = 'image/jpeg',
    etag,
    mtime,
    immutable = false,
    extraHeaders = null,
  } = {},
) {
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': immutable
      ? 'private, max-age=31536000, immutable'
      : 'private, max-age=86400',
    ...(etag ? { ETag: etag } : {}),
    ...(mtime ? { 'Last-Modified': mtime.toUTCString() } : {}),
    'Content-Length': String(buffer.length),
    ...(extraHeaders || {}),
  };
  if (etag && conditional(req, res, headers)) return;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  res.end(buffer);
}

export async function sendFile(
  req,
  res,
  file,
  download = false,
  { immutable = false, extraHeaders = null } = {},
) {
  const stat = await fs.stat(file);
  if (!stat.isFile())
    throw Object.assign(new Error('Not a file'), { status: 404 });
  const headers = {
    ...mediaHeaders(file, stat, { immutable: immutable && !download }),
    ...(extraHeaders || {}),
  };
  if (download)
    headers['Content-Disposition'] =
      `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`;
  if (conditional(req, res, headers)) return;
  let start = 0,
    end = stat.size - 1;
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!range || (!range[1] && !range[2])) {
      res.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${stat.size}`,
      });
      res.end();
      return;
    }
    if (!range[1]) start = Math.max(0, stat.size - Number(range[2]));
    else {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= stat.size) {
      res.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${stat.size}`,
      });
      res.end();
      return;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    res.statusCode = 206;
  }
  headers['Content-Length'] = String(Math.max(0, end - start + 1));
  res.writeHead(res.statusCode, headers);
  if (req.method === 'HEAD' || stat.size === 0) return res.end();
  const { createReadStream } = await import('node:fs');
  const stream = createReadStream(file, {
    start,
    end,
    highWaterMark: 256 * 1024,
  });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const ffmpegPath = () => process.env.FFMPEG_BIN || '/usr/bin/ffmpeg';
const convertPath = () => process.env.CONVERT_BIN || '/usr/bin/convert';
const pythonPath = () => process.env.PYTHON_BIN || '/usr/bin/python3';
const turboWorkerScript = fileURLToPath(
  new URL('./turbo-worker.py', import.meta.url),
);

const probes = new Map();
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (data) => {
      stdout = (stdout + data).slice(-100000);
    });
    child.stderr.on('data', (data) => {
      stderr = (stderr + data).slice(-100000);
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve(stdout + '\n' + stderr)
        : reject(new Error(stderr || `${command} exited ${code}`)),
    );
  });
}

export function videoCapabilities(ffmpeg = ffmpegPath()) {
  if (!probes.has(ffmpeg))
    probes.set(
      ffmpeg,
      run(ffmpeg, ['-hide_banner', '-encoders']).then(
        (output) => {
          const has = (name) =>
            new RegExp(`^\\s*\\S+\\s+${name}(?:\\s|$)`, 'm').test(output);
          return { videoTranscode: has('libx264') && has('aac') };
        },
        () => ({ videoTranscode: false }),
      ),
    );
  return probes.get(ffmpeg);
}

// Persistent single-process multi-thread libturbojpeg daemon manager.
// Lazily spawned on first JPEG transcode; falls back silently when unavailable.
export class TurboWorker {
  constructor({ pythonBin = pythonPath(), workers = null } = {}) {
    this.pythonBin =
      typeof pythonBin === 'function' ? pythonBin : () => pythonBin;
    this.workers = workers || Math.max(1, Math.min(4, os.cpus().length || 2));
    this.child = null;
    this.readyPromise = null;
    this.unavailable = false;
    this.closed = false;
    this.nextId = 1;
    this.inflight = new Map();
    this.info = null;
  }

  ensureReady() {
    if (this.closed || this.unavailable) return Promise.resolve(false);
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };

      let child;
      try {
        child = spawn(this.pythonBin(), ['-u', turboWorkerScript], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env,
            FOLIO_THUMB_WORKERS: String(this.workers),
          },
        });
      } catch {
        this.unavailable = true;
        finish(false);
        return;
      }

      this.child = child;
      const rl = readline.createInterface({ input: child.stdout });
      const timer = setTimeout(() => {
        if (!settled) {
          this.unavailable = true;
          try {
            child.kill();
          } catch {
            // Ignore kill error.
          }
          finish(false);
        }
      }, 4000);
      timer.unref?.();

      rl.on('line', (line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (msg.ready) {
          clearTimeout(timer);
          this.info = msg;
          finish(true);
          return;
        }
        const entry = this.inflight.get(msg.id);
        if (!entry) return;
        this.inflight.delete(msg.id);
        if (msg.ok) entry.resolve(msg);
        else entry.reject(new Error(msg.error || 'Turbo thumbnail failed'));
      });

      const failAll = (reason) => {
        clearTimeout(timer);
        if (this.child === child) {
          this.child = null;
          this.readyPromise = null;
        }
        for (const [, entry] of this.inflight) {
          entry.reject(new Error(reason));
        }
        this.inflight.clear();
        if (!settled) {
          this.unavailable = true;
          finish(false);
        }
      };

      child.on('error', () => failAll('Turbo worker spawn error'));
      child.on('close', (code) => {
        if (code === 2) this.unavailable = true;
        failAll(`Turbo worker exited (${code})`);
      });
    });

    return this.readyPromise;
  }

  async convert(src, dst, width, quality) {
    const ok = await this.ensureReady();
    if (!ok || !this.child || !this.child.stdin.writable) {
      throw new Error('Turbo worker unavailable');
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.inflight.set(id, { resolve, reject });
      const payload = JSON.stringify({
        id,
        src,
        dst,
        w: width,
        q: quality ?? (width >= 1200 ? 82 : 75),
      });
      this.child.stdin.write(`${payload}\n`, (err) => {
        if (err) {
          this.inflight.delete(id);
          reject(err);
        }
      });
    });
  }

  close() {
    this.closed = true;
    const child = this.child;
    this.child = null;
    this.readyPromise = null;
    for (const [, entry] of this.inflight) {
      entry.reject(new Error('Turbo worker closed'));
    }
    this.inflight.clear();
    if (child) {
      try {
        child.stdin.end();
      } catch {
        // Ignore end error.
      }
      try {
        child.kill();
      } catch {
        // Ignore kill error.
      }
    }
  }
}

function makeAbortError() {
  return Object.assign(new Error('Thumbnail request aborted'), {
    name: 'AbortError',
    code: 'ABORT_ERR',
  });
}

export class Thumbnails {
  constructor(
    dataDir,
    ffmpeg = ffmpegPath,
    convert = convertPath,
    options = {},
  ) {
    this.ffmpeg = typeof ffmpeg === 'function' ? ffmpeg : () => ffmpeg;
    this.convert = typeof convert === 'function' ? convert : () => convert;
    this.dir = path.join(dataDir, 'thumbs');
    this.active = 0;
    this.queue = [];
    this.pending = new Map();
    this.exifCache = new ExifThumbCache(options.exifCacheSize ?? 512);
    const turboEnabled =
      options.turbo !== false && process.env.FOLIO_NO_TURBO !== '1';
    this.turbo = turboEnabled
      ? new TurboWorker({
          pythonBin: options.pythonBin || pythonPath,
          workers: options.workers || null,
        })
      : null;
    this.maxConcurrency =
      options.concurrency || Math.max(2, Math.min(4, os.cpus().length || 2));
  }

  close() {
    this.turbo?.close();
    this.exifCache.clear();
    while (this.queue.length) {
      const job = this.queue.shift();
      job.reject(makeAbortError());
    }
  }

  #extractExifResolved(real, stat) {
    if (!isJpegPath(real)) return null;
    const cacheKey = `${real}:${stat.size}:${Math.floor(stat.mtimeMs)}`;
    const cached = this.exifCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const extracted = readExifThumbSync(real);
    if (!extracted) {
      this.exifCache.set(cacheKey, null);
      return null;
    }
    const etag = `"exif-${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const value = {
      buffer: extracted.jpeg,
      orientation: extracted.orientation,
      etag,
      mtime: stat.mtime,
    };
    this.exifCache.set(cacheKey, value);
    return value;
  }

  async extractExif(file, { resolvedReal = null, stat = null } = {}) {
    const real = resolvedReal || (await fs.realpath(file));
    if (!isJpegPath(real)) return null;
    const st = stat || (await fs.stat(real));
    return this.#extractExifResolved(real, st);
  }

  async extractExifBatch(items) {
    const previews = {};
    for (const item of items) {
      try {
        if (isJpegPath(item.file)) {
          const hit = await this.extractExif(item.file, {
            resolvedReal: item.resolvedReal || null,
          });
          if (hit) {
            previews[item.id] =
              `data:image/jpeg;base64,${hit.buffer.toString('base64')}`;
          }
        } else if (isRawPath(item.file)) {
          const rawHit = readRawPreviewSync(item.resolvedReal || item.file);
          if (rawHit && rawHit.jpeg.length <= 256 * 1024) {
            previews[item.id] =
              `data:image/jpeg;base64,${rawHit.jpeg.toString('base64')}`;
          }
        }
      } catch {
        // Ignore single-file EXIF/RAW preview errors in batch.
      }
    }
    return previews;
  }

  /**
   * Returns a cached web-displayable JPEG path for a RAW negative or HEIC file.
   * Prefers zero-cost embedded JPEG extraction for RAWs, falling back to ffmpeg.
   */
  async resolveWebImage(file, { resolvedReal = null } = {}) {
    const real = resolvedReal || (await fs.realpath(file));
    const stat = await fs.stat(real);
    const key = createHash('sha256')
      .update(`view:${real}:${stat.size}:${stat.mtimeMs}`)
      .digest('hex');
    const viewDir = path.join(this.dir, 'views');
    const target = path.join(viewDir, `${key}.jpg`);
    if (
      await fs.access(target).then(
        () => true,
        () => false,
      )
    ) {
      return { file: target, source: 'cache' };
    }
    await fs.mkdir(viewDir, { recursive: true });
    const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;

    if (isRawPath(real)) {
      const embedded = readRawPreviewSync(real);
      if (embedded?.jpeg?.length) {
        await fs.writeFile(temp, embedded.jpeg);
        await fs.rename(temp, target);
        return { file: target, source: 'raw-embedded' };
      }
    }

    try {
      await run(this.ffmpeg(), [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-threads',
        '1',
        '-i',
        real,
        '-frames:v',
        '1',
        '-c:v',
        'mjpeg',
        '-q:v',
        '2',
        '-f',
        'mjpeg',
        '-y',
        temp,
      ]);
      if (!(await fs.stat(temp)).size) throw new Error('Empty web preview');
      await fs.rename(temp, target);
      return { file: target, source: 'ffmpeg' };
    } catch {
      await fs.rm(temp, { force: true }).catch(() => {});
      return { file: real, source: 'original' };
    }
  }

  prewarm(files, width = THUMB_TIERS.medium, limit = 12) {
    if (!files?.length || this.queue.length > 32) return;
    const targets = files.slice(0, limit);
    for (const file of targets) {
      void this.resolve(file, width, { priority: THUMB_PRIORITY.LOW }).catch(
        () => {},
      );
    }
  }

  async resolve(
    file,
    width,
    { priority = THUMB_PRIORITY.HIGH, signal = null, resolvedReal = null } = {},
  ) {
    if (signal?.aborted) throw makeAbortError();
    const real = resolvedReal || (await fs.realpath(file));
    const stat = await fs.stat(real);
    const clampedWidth = Math.min(1920, Math.max(32, Number(width) || 480));

    // Tier 1 fast path: for small thumbnails on JPEG files, return embedded EXIF thumbnail
    // directly from memory (~0.13 ms cold / ~0.005 ms LRU hit, zero disk write, zero decode).
    if (clampedWidth <= THUMB_TIERS.small && isJpegPath(real)) {
      const exifHit = this.#extractExifResolved(real, stat);
      if (exifHit) {
        return {
          kind: 'buffer',
          buffer: exifHit.buffer,
          etag: exifHit.etag,
          mtime: exifHit.mtime,
          source: 'exif',
        };
      }
    }

    const key = createHash('sha256')
      .update(`${real}:${stat.size}:${stat.mtimeMs}:${clampedWidth}`)
      .digest('hex');
    const target = path.join(this.dir, `${key}.jpg`);
    if (
      await fs.access(target).then(
        () => true,
        () => false,
      )
    ) {
      return { kind: 'file', file: target, source: 'cache' };
    }

    const result = await this.#enqueue(key, real, target, clampedWidth, {
      priority,
      signal,
    });
    return { kind: 'file', file: result.file, source: result.source };
  }

  async make(file, width, options = {}) {
    const real = await fs.realpath(file);
    const stat = await fs.stat(real);
    const clampedWidth = Math.min(1920, Math.max(32, Number(width) || 480));
    const key = createHash('sha256')
      .update(`${real}:${stat.size}:${stat.mtimeMs}:${clampedWidth}`)
      .digest('hex');
    const target = path.join(this.dir, `${key}.jpg`);
    if (
      await fs.access(target).then(
        () => true,
        () => false,
      )
    ) {
      return target;
    }
    const result = await this.#enqueue(
      key,
      real,
      target,
      clampedWidth,
      options,
    );
    return result.file;
  }

  #enqueue(
    key,
    real,
    target,
    width,
    { priority = THUMB_PRIORITY.HIGH, signal = null } = {},
  ) {
    if (signal?.aborted) return Promise.reject(makeAbortError());

    let shared = this.pending.get(key);
    if (shared) {
      // Promote queued job if a higher-priority caller joins.
      if (priority < shared.priority && !shared.started) {
        shared.priority = priority;
      }
      shared.refs++;
    } else {
      let resolveJob;
      let rejectJob;
      const promise = new Promise((resolve, reject) => {
        resolveJob = resolve;
        rejectJob = reject;
      });
      shared = {
        key,
        priority,
        started: false,
        cancelled: false,
        refs: 1,
        promise,
        resolve: resolveJob,
        reject: rejectJob,
        run: () => this.#generate(real, target, width),
      };
      this.pending.set(key, shared);
      this.queue.push(shared);
      promise.finally(() => this.pending.delete(key)).catch(() => {});
      this.drain();
    }

    if (!signal) return shared.promise;

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        shared.refs--;
        if (shared.refs <= 0 && !shared.started) {
          shared.cancelled = true;
          const idx = this.queue.indexOf(shared);
          if (idx !== -1) this.queue.splice(idx, 1);
          this.pending.delete(key);
          shared.reject(makeAbortError());
        }
        reject(makeAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      shared.promise.then(
        (val) => {
          signal.removeEventListener('abort', onAbort);
          resolve(val);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  async #generate(real, target, width) {
    await fs.mkdir(this.dir, { recursive: true });

    // Primary fast path for RAW negatives: extract embedded JPEG preview first, then downscale.
    if (isRawPath(real)) {
      const embedded = readRawPreviewSync(real);
      if (embedded?.jpeg?.length) {
        const rawSrc = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.src.jpg`;
        try {
          await fs.writeFile(rawSrc, embedded.jpeg);
          if (this.turbo) {
            try {
              await this.turbo.convert(rawSrc, target, width);
              if ((await fs.stat(target)).size > 0) {
                return { file: target, source: 'raw-turbo' };
              }
            } catch {
              // Fall through to ffmpeg resize of extracted JPEG
            }
          }
          const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
          try {
            await run(this.ffmpeg(), [
              '-nostdin',
              '-hide_banner',
              '-loglevel',
              'error',
              '-threads',
              '1',
              '-i',
              rawSrc,
              '-frames:v',
              '1',
              '-vf',
              `scale=${width}:${width}:force_original_aspect_ratio=decrease:flags=fast_bilinear`,
              '-c:v',
              'mjpeg',
              '-q:v',
              '4',
              '-f',
              'mjpeg',
              '-y',
              temp,
            ]);
            if ((await fs.stat(temp)).size > 0) {
              await fs.rename(temp, target);
              return { file: target, source: 'raw-ffmpeg' };
            }
          } catch {
            await fs.rm(temp, { force: true }).catch(() => {});
          }
          // Even without ffmpeg/turbo, the extracted embedded JPEG itself is directly renderable!
          await fs.rename(rawSrc, target);
          return { file: target, source: 'raw-embedded' };
        } finally {
          await fs.rm(rawSrc, { force: true }).catch(() => {});
        }
      }
    }

    // Primary fast path for JPEG: persistent multi-thread libturbojpeg YUV->YUV DCT engine.
    if (this.turbo && isJpegPath(real)) {
      try {
        await this.turbo.convert(real, target, width);
        if ((await fs.stat(target)).size > 0) {
          return { file: target, source: 'turbo' };
        }
      } catch {
        // Fall through cleanly to ffmpeg / convert.
      }
    }

    const isVideo = /\.(mp4|mov|m4v|mkv|avi|webm|wmv|rmvb)$/i.test(real);
    const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      const ffArgs = [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-threads',
        '1',
        ...(isVideo ? ['-ss', '0.5'] : []),
        '-i',
        real,
        '-frames:v',
        '1',
        '-vf',
        `scale=${width}:${width}:force_original_aspect_ratio=decrease:flags=fast_bilinear`,
        '-c:v',
        'mjpeg',
        '-q:v',
        '4',
        '-f',
        'mjpeg',
        '-y',
        temp,
      ];
      await run(this.ffmpeg(), ffArgs);
      if (!(await fs.stat(temp)).size) {
        if (isVideo) {
          await run(
            this.ffmpeg(),
            ffArgs.filter((a, i) => !(a === '-ss' || ffArgs[i - 1] === '-ss')),
          );
        }
        if (!(await fs.stat(temp)).size) throw new Error('Empty thumbnail');
      }
      await fs.rename(temp, target);
      return { file: target, source: 'ffmpeg' };
    } catch {
      await fs.rm(temp, { force: true }).catch(() => {});
      if (isVideo) {
        try {
          await run(this.ffmpeg(), [
            '-nostdin',
            '-hide_banner',
            '-loglevel',
            'error',
            '-threads',
            '1',
            '-i',
            real,
            '-frames:v',
            '1',
            '-vf',
            `scale=${width}:${width}:force_original_aspect_ratio=decrease:flags=fast_bilinear`,
            '-c:v',
            'mjpeg',
            '-q:v',
            '4',
            '-f',
            'mjpeg',
            '-y',
            temp,
          ]);
          if ((await fs.stat(temp)).size > 0) {
            await fs.rename(temp, target);
            return { file: target, source: 'ffmpeg' };
          }
        } catch {
          await fs.rm(temp, { force: true }).catch(() => {});
        }
      }
      try {
        await run(this.convert(), [
          `${real}[0]`,
          '-auto-orient',
          '-thumbnail',
          `${width}x${width}`,
          '-quality',
          '75',
          `jpeg:${temp}`,
        ]);
        if (!(await fs.stat(temp)).size) throw new Error('Empty thumbnail');
        await fs.rename(temp, target);
        return { file: target, source: 'convert' };
      } catch {
        await fs.rm(temp, { force: true }).catch(() => {});
        return { file: real, source: 'original' };
      }
    }
  }

  drain() {
    const limit =
      this.turbo && !this.turbo.unavailable ? this.maxConcurrency : 2;
    while (this.active < limit && this.queue.length) {
      // Pick highest-priority (lowest numeric priority) job in FIFO order.
      let bestIdx = 0;
      for (let i = 1; i < this.queue.length; i++) {
        if (this.queue[i].priority < this.queue[bestIdx].priority) {
          bestIdx = i;
        }
      }
      const item = this.queue.splice(bestIdx, 1)[0];
      if (item.cancelled) continue;
      item.started = true;
      this.active++;
      item
        .run()
        .then(item.resolve, item.reject)
        .finally(() => {
          this.active--;
          this.drain();
        });
    }
  }
}

export async function transcode(req, res, file, ffmpeg = ffmpegPath()) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.mp4')
    return sendFile(req, res, file, req.query?.download === '1');
  if (req.query?.download === '1') return sendFile(req, res, file, true);
  if (!(await videoCapabilities(ffmpeg)).videoTranscode) {
    res.writeHead(415, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    return res.end(
      JSON.stringify({
        error:
          'This video cannot be played here. Download the original or install a full ffmpeg build with libx264 and aac.',
        code: 'VIDEO_TRANSCODE_UNAVAILABLE',
        capabilities: { videoTranscode: false },
      }),
    );
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Type': 'video/mp4' });
    return res.end();
  }
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    file,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-f',
    'mp4',
    'pipe:1',
  ];
  const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const failed = () => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(415, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        error:
          'This video cannot be played here. Download the original or install a full ffmpeg build with libx264 and aac.',
        code: 'VIDEO_TRANSCODE_UNAVAILABLE',
      }),
    );
  };
  child.stdout.once('data', (chunk) => {
    if (res.destroyed) return;
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'inline',
    });
    res.write(chunk);
    child.stdout.pipe(res);
  });
  child.on('error', failed);
  child.on('close', () => {
    if (res.headersSent) res.end();
    else failed();
  });
  res.on('close', () => child.kill());
}

export async function albumImage(mediaRoot, album, index) {
  const name = album?.images?.[index];
  if (!name) throw Object.assign(new Error('Image not found'), { status: 404 });
  return safePath(mediaRoot, path.join(album.path, name));
}
