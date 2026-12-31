import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createApp } from '../../server/http/app.mjs';
import { fixturePng } from '../../scripts/icons.mjs';
import { Thumbnails, videoCapabilities } from '../../server/http/media.mjs';

const available = spawnSync('ffmpeg', ['-version']).status === 0;
const executable = available
  ? spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim()
  : null;

test('persisted SQLite database is hot-loaded without rescanning', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-hot-'));
  try {
    const media = path.join(root, 'media');
    const data = path.join(root, 'data');
    await fs.mkdir(path.join(media, 'Studio-Editorial', 'No.1300 Clara'), {
      recursive: true,
    });
    const first = await createApp({ mediaRoot: media, dataDir: data });
    await new Promise((resolve) => first.listen(0, '127.0.0.1', resolve));
    await first.folio.refresh();
    const lastScan = first.folio.repo.lastScanRun().finishedAt;
    expect(lastScan).toBeTruthy();
    await fs.rm(path.join(media, 'Studio-Editorial'), { recursive: true });
    await new Promise((resolve) => first.close(resolve));

    const second = await createApp({ mediaRoot: media, dataDir: data });
    try {
      expect(second.folio.repo.lastScanRun().finishedAt).toBe(lastScan);
      expect(second.folio.repo.listAlbums().total).toBe(1);
    } finally {
      second.folio.repo.close();
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('thumbnail conversion and concurrency are cached with ffmpeg when available', async () => {
  if (!available) return;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-thumb-'));
  const previous = process.env.FFMPEG_BIN;
  process.env.FFMPEG_BIN = executable;
  try {
    const file = path.join(root, 'original.png');
    await fs.writeFile(file, fixturePng(128));
    const thumbs = new Thumbnails(path.join(root, 'data'));
    const results = await Promise.all([
      thumbs.make(file, 32),
      thumbs.make(file, 32),
      thumbs.make(file, 64),
      thumbs.make(file, 48),
    ]);
    expect(results[0]).toBe(results[1]);
    expect(results[0]).toMatch(/\.jpg$/);
    const jpeg = await fs.readFile(results[0]);
    expect(jpeg[0]).toBe(255);
    expect(jpeg[1]).toBe(216);
    expect(await thumbs.make(file, 32)).toBe(results[0]);
    expect(thumbs.active).toBe(0);
  } finally {
    if (previous === undefined) delete process.env.FFMPEG_BIN;
    else process.env.FFMPEG_BIN = previous;
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('WMV and AVI transcode to MP4 and retain an original download', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-video-'));
  const previous = process.env.FFMPEG_BIN;
  try {
    const media = path.join(root, 'media');
    const data = path.join(root, 'data');
    const dir = path.join(media, 'Studio-Film');
    await fs.mkdir(dir, { recursive: true });
    const image = path.join(root, 'image.png');
    await fs.writeFile(image, fixturePng(64));
    const video = path.join(dir, 'Elena0912.avi');
    if (available) {
      process.env.FFMPEG_BIN = executable;
      const result = spawnSync(executable, [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-loop',
        '1',
        '-i',
        image,
        '-t',
        '0.2',
        '-c:v',
        'mpeg4',
        '-y',
        video,
      ]);
      expect(result.status).toBe(0);
    } else await fs.writeFile(video, 'original fallback');
    const server = await createApp({
      mediaRoot: media,
      dataDir: data,
      settings: { pinEnabled: false },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await server.folio.refresh();
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const id = server.folio.repo.listVideos().items[0].id;
      const download = await fetch(`${base}/api/video/${id}?download=1`);
      expect(download.headers.get('content-disposition')).toContain(
        'attachment',
      );
      expect((await download.arrayBuffer()).byteLength).toBeGreaterThan(0);
      if (available && (await videoCapabilities(executable)).videoTranscode) {
        const stream = await fetch(`${base}/api/video/${id}`);
        expect(stream.headers.get('content-type')).toBe('video/mp4');
        const bytes = Buffer.from(await stream.arrayBuffer());
        expect(bytes.includes(Buffer.from('ftyp'))).toBe(true);
      } else if (available) {
        expect((await fetch(`${base}/api/video/${id}`)).status).toBe(415);
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    if (previous === undefined) delete process.env.FFMPEG_BIN;
    else process.env.FFMPEG_BIN = previous;
    await fs.rm(root, { recursive: true, force: true });
  }
});
