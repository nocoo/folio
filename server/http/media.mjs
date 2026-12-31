import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { safePath } from '../domain/scanner.mjs';

const types = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.wmv': 'video/x-ms-wmv',
  '.avi': 'video/x-msvideo',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};
export const mime = (file) =>
  types[path.extname(file).toLowerCase()] || 'application/octet-stream';
export function mediaHeaders(file, stat) {
  const tag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  return {
    'Content-Type': mime(file),
    'Cache-Control': 'private, max-age=3600',
    ETag: tag,
    'Last-Modified': stat.mtime.toUTCString(),
    'Accept-Ranges': 'bytes',
  };
}
export function conditional(req, res, headers) {
  if (
    req.headers['if-none-match'] === headers.ETag ||
    (req.headers['if-modified-since'] &&
      new Date(req.headers['if-modified-since']).getTime() >=
        new Date(headers['Last-Modified']).getTime())
  ) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  return false;
}
export async function sendFile(req, res, file, download = false) {
  const stat = await fs.stat(file);
  if (!stat.isFile())
    throw Object.assign(new Error('Not a file'), { status: 404 });
  const headers = mediaHeaders(file, stat);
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
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
const ffmpegPath = () => process.env.FFMPEG_BIN || '/usr/bin/ffmpeg';
const convertPath = () => process.env.CONVERT_BIN || '/usr/bin/convert';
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
export class Thumbnails {
  constructor(dataDir, ffmpeg = ffmpegPath, convert = convertPath) {
    this.ffmpeg = typeof ffmpeg === 'function' ? ffmpeg : () => ffmpeg;
    this.convert = typeof convert === 'function' ? convert : () => convert;
    this.dir = path.join(dataDir, 'thumbs');
    this.active = 0;
    this.queue = [];
    this.pending = new Map();
  }
  async make(file, width) {
    const real = await fs.realpath(file);
    const stat = await fs.stat(real);
    width = Math.min(960, Math.max(32, Number(width) || 480));
    const key = createHash('sha256')
      .update(`${real}:${stat.size}:${stat.mtimeMs}:${width}`)
      .digest('hex');
    const target = path.join(this.dir, `${key}.jpg`);
    if (
      await fs.access(target).then(
        () => true,
        () => false,
      )
    )
      return target;
    if (this.pending.has(key)) return this.pending.get(key);
    const promise = new Promise((resolve, reject) => {
      this.queue.push({
        run: async () => {
          await fs.mkdir(this.dir, { recursive: true });
          const temp = `${target}.${process.pid}.tmp`;
          try {
            await run(this.ffmpeg(), [
              '-nostdin',
              '-hide_banner',
              '-loglevel',
              'error',
              '-i',
              real,
              '-frames:v',
              '1',
              '-vf',
              `scale=${width}:${width}:force_original_aspect_ratio=decrease`,
              '-c:v',
              'mjpeg',
              '-q:v',
              '4',
              '-f',
              'mjpeg',
              '-y',
              temp,
            ]);
            if (!(await fs.stat(temp)).size) throw new Error('Empty thumbnail');
            await fs.rename(temp, target);
            return target;
          } catch {
            await fs.rm(temp, { force: true }).catch(() => {});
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
              if (!(await fs.stat(temp)).size)
                throw new Error('Empty thumbnail');
              await fs.rename(temp, target);
              return target;
            } catch {
              await fs.rm(temp, { force: true }).catch(() => {});
              return real;
            }
          }
        },
        resolve,
        reject,
      });
      this.drain();
    });
    this.pending.set(key, promise);
    promise.finally(() => this.pending.delete(key)).catch(() => {});
    return promise;
  }
  drain() {
    while (this.active < 2 && this.queue.length) {
      const item = this.queue.shift();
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
