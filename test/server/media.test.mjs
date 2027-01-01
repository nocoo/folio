import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/http/app.mjs';
import {
  THUMB_PRIORITY,
  THUMB_TIERS,
  Thumbnails,
  resolveThumbTier,
  videoCapabilities,
} from '../../server/http/media.mjs';
import {
  ExifThumbCache,
  ensureExifOrientation,
  isRawPath,
  parseExifMeta,
  parseExifThumb,
  readExifMetaSync,
  readRawPreviewSync,
} from '../../server/http/exif.mjs';
import {
  parseImageDimensions,
  readImageDimensions,
} from '../../server/http/dimensions.mjs';
import { resolveMediaBinaries } from '../../server/http/playback.mjs';

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-media-'));
  const media = path.join(root, 'media');
  const data = path.join(root, 'data');
  const dir = path.join(media, 'Studio-Film');
  await fs.mkdir(dir, { recursive: true });
  for (const name of ['Elena.wmv', 'Elena.avi', 'Elena.mp4'])
    await fs.writeFile(path.join(dir, name), 'original video');
  return { root, media, data, dir };
}
async function tool(root, name, body) {
  const binary = path.join(root, name);
  const log = `${binary}.log`;
  await fs.writeFile(
    binary,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\n${body}\n`,
    { mode: 0o755 },
  );
  return { binary, log };
}
async function lines(log) {
  return (await fs.readFile(log, 'utf8')).trim().split('\n');
}
async function serve(f, ffmpegBin) {
  const server = await createApp({
    mediaRoot: f.media,
    dataDir: f.data,
    settings: { pinEnabled: false },
    ffmpegBin,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await server.folio.refresh();
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('thumbnails use mjpeg and fall back to convert only when ffmpeg fails', async () => {
  const f = await fixture();
  try {
    const input = path.join(f.root, 'input.png');
    await fs.writeFile(input, 'original');
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'for last; do :; done\nprintf JPEG > "$last"',
    );
    const convert = await tool(f.root, 'convert', 'exit 1');
    const thumbs = new Thumbnails(f.data, ffmpeg.binary, convert.binary);
    const result = await thumbs.make(input, 32);
    expect(await fs.readFile(result, 'utf8')).toBe('JPEG');
    const args = (await lines(ffmpeg.log))[0];
    expect(args).toContain('-c:v mjpeg -q:v 4 -f mjpeg');
    expect(args).not.toContain('image2');
    expect(
      await fs.access(convert.log).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    const broken = await tool(f.root, 'broken', 'exit 1');
    const working = await tool(
      f.root,
      'working',
      'for last; do :; done\nprintf CONVERT > "${last#jpeg:}"',
    );
    const fallback = new Thumbnails(
      path.join(f.data, 'fallback'),
      broken.binary,
      working.binary,
    );
    const converted = await fallback.make(input, 48);
    expect(await fs.readFile(converted, 'utf8')).toBe('CONVERT');
    expect((await lines(working.log))[0]).toContain(
      '-auto-orient -thumbnail 48x48 -quality 75 jpeg:',
    );
    expect((await lines(working.log))[0]).toContain('input.png[0]');
    const original = new Thumbnails(
      path.join(f.data, 'original'),
      broken.binary,
      path.join(f.root, 'missing-convert'),
    );
    expect(await original.make(input, 64)).toBe(await fs.realpath(input));
    const absent = new Thumbnails(
      path.join(f.data, 'absent'),
      path.join(f.root, 'missing-ffmpeg'),
      working.binary,
    );
    expect(await fs.readFile(await absent.make(input, 80), 'utf8')).toBe(
      'CONVERT',
    );
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('video capability probe is cached and requires both named encoders', async () => {
  const f = await fixture();
  try {
    const both = await tool(
      f.root,
      'both',
      'printf " V....D libx264 H.264\\n A..... aac AAC\\n"',
    );
    const one = await tool(
      f.root,
      'one',
      'printf " V....D libx264 H.264\\n A..... libfdk_aac AAC\\n"',
    );
    const broken = await tool(f.root, 'broken', 'exit 1');
    expect(
      await Promise.all([
        videoCapabilities(both.binary),
        videoCapabilities(both.binary),
      ]),
    ).toEqual([{ videoTranscode: true }, { videoTranscode: true }]);
    expect(await lines(both.log)).toEqual(['-hide_banner -encoders']);
    expect(await videoCapabilities(one.binary)).toEqual({
      videoTranscode: false,
    });
    expect(await videoCapabilities(broken.binary)).toEqual({
      videoTranscode: false,
    });
    expect(await videoCapabilities(path.join(f.root, 'missing'))).toEqual({
      videoTranscode: false,
    });
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('unsupported WMV/AVI return 415 JSON; download and MP4 ranges remain available', async () => {
  const f = await fixture();
  try {
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'printf " V....D mpeg4 MPEG-4\\n"',
    );
    const app = await serve(f, ffmpeg.binary);
    try {
      const series = await (await fetch(`${app.url}/api/series`)).json();
      expect(series.capabilities).toEqual({ videoTranscode: false });
      expect(
        (await (await fetch(`${app.url}/api/settings`)).json()).capabilities,
      ).toEqual({ videoTranscode: false });
      for (const item of app.server.folio.repo.listVideos().items) {
        const response = await fetch(`${app.url}/api/video/${item.id}`);
        if (item.name.endsWith('.mp4')) {
          expect(response.status).toBe(200);
          expect(await response.text()).toBe('original video');
          const range = await fetch(`${app.url}/api/video/${item.id}`, {
            headers: { Range: 'bytes=0-3' },
          });
          expect(range.status).toBe(206);
          expect(await range.text()).toBe('orig');
        } else {
          expect(response.status).toBe(415);
          expect(response.headers.get('content-type')).toContain(
            'application/json',
          );
          const payload = await response.json();
          expect(payload.code).toBe('VIDEO_TRANSCODE_UNAVAILABLE');
          expect(payload.error).toContain('Download the original');
          expect(payload.error).toContain('libx264 and aac');
          expect(
            (await fetch(`${app.url}/api/video/${item.id}`, { method: 'HEAD' }))
              .status,
          ).toBe(415);
        }
        const download = await fetch(
          `${app.url}/api/video/${item.id}?download=1`,
        );
        expect(download.status).toBe(200);
        expect(download.headers.get('content-disposition')).toContain(
          'attachment',
        );
        expect(await download.text()).toBe('original video');
      }
      expect(await lines(ffmpeg.log)).toEqual(['-hide_banner -encoders']);
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('a capable encoder that emits no video returns 415 instead of a black stream', async () => {
  const f = await fixture();
  try {
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'case "$*" in *-encoders*) printf " V....D libx264 H.264\\n A..... aac AAC\\n";; *) exit 1;; esac',
    );
    const app = await serve(f, ffmpeg.binary);
    try {
      const item = app.server.folio.repo
        .listVideos()
        .items.find((video) => video.name.endsWith('.wmv'));
      const response = await fetch(`${app.url}/api/video/${item.id}`);
      expect(response.status).toBe(415);
      expect((await response.json()).code).toBe('VIDEO_TRANSCODE_UNAVAILABLE');
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('unified Studio video playback endpoint negotiates direct Range 206, playback tokens, and external fallback', async () => {
  const f = await fixture();
  try {
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'printf " V....D mpeg4 MPEG-4\\n"',
    );
    const app = await serve(f, ffmpeg.binary);
    try {
      const items = app.server.folio.repo.listVideos().items;
      const mp4 = items.find((v) => v.name.endsWith('.mp4'));
      const wmv = items.find((v) => v.name.endsWith('.wmv'));

      const mp4Play = await fetch(`${app.url}/api/video/${mp4.id}/play`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quality: 'auto' }),
      });
      expect(mp4Play.status).toBe(200);
      const mp4Session = await mp4Play.json();
      expect(mp4Session.mode).toBe('direct');
      expect(mp4Session.protocol).toBe('progressive');
      expect(mp4Session.streamUrl).toBe(`/api/video/${mp4.id}/stream`);
      expect(mp4Session.externalPlayers.iina).toContain('iina://');

      const range = await fetch(`${app.url}${mp4Session.streamUrl}`, {
        headers: { Range: 'bytes=0-3' },
      });
      expect(range.status).toBe(206);
      expect(await range.text()).toBe('orig');

      const signedToken = new URL(mp4Session.externalUrl).searchParams.get(
        'pt',
      );
      expect(signedToken).toBeTruthy();

      const wmvPlay = await fetch(`${app.url}/api/video/${wmv.id}/play`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quality: 'auto' }),
      });
      expect(wmvPlay.status).toBe(200);
      const wmvSession = await wmvPlay.json();
      expect(wmvSession.mode).toBe('external_only');
      expect(wmvSession.protocol).toBe('external');
      expect(wmvSession.downloadUrl).toBe(
        `/api/video/${wmv.id}/stream?download=1`,
      );
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

function buildJpegWithExifThumb({
  littleEndian = true,
  orientation = 1,
  thumbPayload = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.alloc(80, 0x42),
    Buffer.from([0xff, 0xd9]),
  ]),
} = {}) {
  const writeU16 = (buf, off, val) =>
    littleEndian ? buf.writeUInt16LE(val, off) : buf.writeUInt16BE(val, off);
  const writeU32 = (buf, off, val) =>
    littleEndian ? buf.writeUInt32LE(val, off) : buf.writeUInt32BE(val, off);
  const ifd0Off = 8;
  const ifd1Off = ifd0Off + 18;
  const thumbOff = ifd1Off + 42;
  const tiff = Buffer.alloc(thumbOff + thumbPayload.length);
  tiff.write(littleEndian ? 'II' : 'MM', 0, 'ascii');
  writeU16(tiff, 2, 42);
  writeU32(tiff, 4, ifd0Off);
  writeU16(tiff, ifd0Off, 1);
  writeU16(tiff, ifd0Off + 2, 0x0112);
  writeU16(tiff, ifd0Off + 4, 3);
  writeU32(tiff, ifd0Off + 6, 1);
  writeU16(tiff, ifd0Off + 10, orientation);
  writeU32(tiff, ifd0Off + 14, ifd1Off);
  writeU16(tiff, ifd1Off, 3);
  let p = ifd1Off + 2;
  writeU16(tiff, p, 0x0103);
  writeU16(tiff, p + 2, 3);
  writeU32(tiff, p + 4, 1);
  writeU16(tiff, p + 8, 6);
  p += 12;
  writeU16(tiff, p, 0x0201);
  writeU16(tiff, p + 2, 4);
  writeU32(tiff, p + 4, 1);
  writeU32(tiff, p + 8, thumbOff);
  p += 12;
  writeU16(tiff, p, 0x0202);
  writeU16(tiff, p + 2, 4);
  writeU32(tiff, p + 4, 1);
  writeU32(tiff, p + 8, thumbPayload.length);
  p += 12;
  writeU32(tiff, p, 0);
  thumbPayload.copy(tiff, thumbOff);

  const app1Len = 2 + 6 + tiff.length;
  const app1 = Buffer.alloc(2 + app1Len);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1.writeUInt16BE(app1Len, 2);
  app1.write('Exif\0\0', 4, 'ascii');
  tiff.copy(app1, 10);

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app1,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9]),
  ]);
}

test('3-tier EXIF fast path, orientation injection, priority queue, abort cancellation and batch previews work', async () => {
  expect(resolveThumbTier(96)).toBe(THUMB_TIERS.small);
  expect(resolveThumbTier(160)).toBe(THUMB_TIERS.small);
  expect(resolveThumbTier(480)).toBe(THUMB_TIERS.medium);
  expect(resolveThumbTier(640)).toBe(THUMB_TIERS.medium);
  expect(resolveThumbTier(1600)).toBe(THUMB_TIERS.hd);
  expect(resolveThumbTier(4000)).toBe(THUMB_TIERS.hd);
  expect(resolveThumbTier(undefined)).toBe(THUMB_TIERS.medium);

  const leJpeg = buildJpegWithExifThumb({ littleEndian: true, orientation: 1 });
  const leParsed = parseExifThumb(leJpeg);
  expect(leParsed?.orientation).toBe(1);
  expect(leParsed?.jpeg[0]).toBe(0xff);
  expect(leParsed?.jpeg[1]).toBe(0xd8);

  const beRotated = buildJpegWithExifThumb({
    littleEndian: false,
    orientation: 6,
  });
  const beParsed = parseExifThumb(beRotated);
  expect(beParsed?.orientation).toBe(6);
  expect(beParsed?.jpeg[2]).toBe(0xff);
  expect(beParsed?.jpeg[3]).toBe(0xe1);
  expect(beParsed?.jpeg.toString('ascii', 6, 12)).toBe('Exif\0\0');
  expect(ensureExifOrientation(beParsed.jpeg, 6).length).toBe(
    beParsed.jpeg.length,
  );
  expect(parseExifThumb(leJpeg.subarray(0, 32))?.needMore).toBeGreaterThan(32);
  expect(parseExifThumb(Buffer.from('not-a-jpeg'))).toBeNull();

  const lru = new ExifThumbCache(2);
  lru.set('a', 1);
  lru.set('b', 2);
  expect(lru.get('a')).toBe(1);
  lru.set('c', 3);
  expect(lru.get('b')).toBeUndefined();
  expect(lru.get('a')).toBe(1);
  expect(lru.get('c')).toBe(3);

  const f = await fixture();
  try {
    const albDir = path.join(f.media, 'Studio-Editorial', 'No.001 Exif Test');
    await fs.mkdir(albDir, { recursive: true });
    const withExif = path.join(albDir, '01.jpg');
    const noExif = path.join(albDir, '02.png');
    await fs.writeFile(withExif, leJpeg);
    await fs.writeFile(
      noExif,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]),
    );

    const slowFfmpeg = await tool(
      f.root,
      'slow-ffmpeg',
      'sleep 0.08\nfor last; do :; done\nprintf JPEG > "$last"',
    );
    const thumbs = new Thumbnails(
      path.join(f.data, 'direct'),
      slowFfmpeg.binary,
      path.join(f.root, 'missing-convert'),
      { turbo: false, concurrency: 1 },
    );
    try {
      const fast = await thumbs.resolve(withExif, THUMB_TIERS.small);
      expect(fast.kind).toBe('buffer');
      expect(fast.source).toBe('exif');
      expect(
        await fs.access(slowFfmpeg.log).then(
          () => true,
          () => false,
        ),
      ).toBe(false);

      const p1 = thumbs.resolve(noExif, 400, { priority: THUMB_PRIORITY.LOW });
      const ac = new AbortController();
      const p2 = thumbs.resolve(noExif, 500, {
        priority: THUMB_PRIORITY.HIGH,
        signal: ac.signal,
      });
      ac.abort();
      await expect(p2).rejects.toThrow('aborted');
      const r1 = await p1;
      expect(r1.kind).toBe('file');
    } finally {
      thumbs.close();
    }

    const app = await serve(f, slowFfmpeg.binary);
    try {
      const alb = app.server.folio.repo.listAlbums({ seriesId: 'studio' })
        .items[0];
      const detail = await (
        await fetch(`${app.url}/api/albums/${alb.id}`)
      ).json();
      const jpgImg = detail.images.find((i) => i.filename === '01.jpg');
      const pngImg = detail.images.find((i) => i.filename === '02.png');

      const previewsRes = await fetch(
        `${app.url}/api/albums/${alb.id}/previews?limit=10`,
      );
      expect(previewsRes.status).toBe(200);
      const previewsJson = await previewsRes.json();
      expect(previewsJson.previews[jpgImg.id]).toStartWith(
        'data:image/jpeg;base64,',
      );
      expect(previewsJson.previews[pngImg.id]).toBeUndefined();

      const exifHit = await fetch(
        `${app.url}/api/media/thumb/${jpgImg.id}?w=160&mode=exif&v=123`,
      );
      expect(exifHit.status).toBe(200);
      expect(exifHit.headers.get('x-folio-thumb')).toBe('exif');
      expect(exifHit.headers.get('cache-control')).toContain('immutable');

      const exifMiss = await fetch(
        `${app.url}/api/media/thumb/${pngImg.id}?w=160&mode=exif`,
      );
      expect(exifMiss.status).toBe(204);
      expect(exifMiss.headers.get('x-folio-thumb')).toBe('exif-miss');
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('EXIF metadata, orientation-aware dimensions, and CR3/TIFF RAW embedded preview extraction work', async () => {
  const makeMinimalJpeg = (
    width = 320,
    height = 200,
    { exifOrientation = 1, dateTimeOriginal = null } = {},
  ) => {
    const chunks = [Buffer.from([0xff, 0xd8])];
    if (exifOrientation !== 1 || dateTimeOriginal) {
      const entries = [];
      if (exifOrientation !== 1) {
        entries.push({ tag: 0x0112, type: 3, count: 1, val: exifOrientation });
      }
      const ifd0Count = entries.length + (dateTimeOriginal ? 1 : 0);
      const ifd0Size = 2 + ifd0Count * 12 + 4;
      const exifIfdOff = 8 + ifd0Size;
      const dateStr = dateTimeOriginal ? `${dateTimeOriginal}\0` : '';
      const dateOff = exifIfdOff + 2 + 12 + 4;
      const tiffLen = dateTimeOriginal
        ? dateOff + dateStr.length
        : 8 + ifd0Size;
      const tiff = Buffer.alloc(tiffLen);
      tiff.write('II', 0, 'ascii');
      tiff.writeUInt16LE(42, 2);
      tiff.writeUInt32LE(8, 4);
      tiff.writeUInt16LE(ifd0Count, 8);
      let pos = 10;
      for (const e of entries) {
        tiff.writeUInt16LE(e.tag, pos);
        tiff.writeUInt16LE(e.type, pos + 2);
        tiff.writeUInt32LE(e.count, pos + 4);
        tiff.writeUInt16LE(e.val, pos + 8);
        pos += 12;
      }
      if (dateTimeOriginal) {
        tiff.writeUInt16LE(0x8769, pos);
        tiff.writeUInt16LE(4, pos + 2);
        tiff.writeUInt32LE(1, pos + 4);
        tiff.writeUInt32LE(exifIfdOff, pos + 8);
        tiff.writeUInt16LE(1, exifIfdOff);
        tiff.writeUInt16LE(0x9003, exifIfdOff + 2);
        tiff.writeUInt16LE(2, exifIfdOff + 4);
        tiff.writeUInt32LE(dateStr.length, exifIfdOff + 6);
        tiff.writeUInt32LE(dateOff, exifIfdOff + 10);
        tiff.write(dateStr, dateOff, 'ascii');
      }
      const app1Payload = Buffer.concat([
        Buffer.from('Exif\0\0', 'ascii'),
        tiff,
      ]);
      const app1Hdr = Buffer.alloc(4);
      app1Hdr[0] = 0xff;
      app1Hdr[1] = 0xe1;
      app1Hdr.writeUInt16BE(app1Payload.length + 2, 2);
      chunks.push(app1Hdr, app1Payload);
    }
    const sof = Buffer.alloc(19);
    sof[0] = 0xff;
    sof[1] = 0xc0;
    sof.writeUInt16BE(17, 2);
    sof[4] = 8;
    sof.writeUInt16BE(height, 5);
    sof.writeUInt16BE(width, 7);
    sof[9] = 3;
    chunks.push(sof);
    const padBody = Buffer.alloc(1200, 0x41);
    const comHdr = Buffer.alloc(4);
    comHdr[0] = 0xff;
    comHdr[1] = 0xfe;
    comHdr.writeUInt16BE(padBody.length + 2, 2);
    chunks.push(comHdr, padBody, Buffer.from([0xff, 0xd9]));
    return Buffer.concat(chunks);
  };

  const buildSyntheticCr3 = (jpegBytes, orientation = 1) => {
    const box = (type, payload) => {
      const out = Buffer.alloc(8 + payload.length);
      out.writeUInt32BE(out.length, 0);
      out.write(type, 4, 4, 'ascii');
      payload.copy(out, 8);
      return out;
    };
    const ftyp = box(
      'ftyp',
      Buffer.from('crx \x00\x00\x00\x01crx isom', 'latin1'),
    );
    const cmt1Payload = Buffer.alloc(8 + 2 + 12 + 4);
    cmt1Payload.write('II', 0, 'ascii');
    cmt1Payload.writeUInt16LE(42, 2);
    cmt1Payload.writeUInt32LE(8, 4);
    cmt1Payload.writeUInt16LE(1, 8);
    cmt1Payload.writeUInt16LE(0x0112, 10);
    cmt1Payload.writeUInt16LE(3, 12);
    cmt1Payload.writeUInt32LE(1, 14);
    cmt1Payload.writeUInt16LE(orientation, 18);
    const cmt1 = box('CMT1', cmt1Payload);
    const prvw = box('PRVW', Buffer.concat([Buffer.alloc(16), jpegBytes]));
    const uuid = box(
      'uuid',
      Buffer.concat([
        Buffer.from('85c0b687820f11e08111f4ce462b6a48', 'hex'),
        cmt1,
        prvw,
      ]),
    );
    return Buffer.concat([ftyp, box('moov', uuid)]);
  };

  const buildSyntheticTiffRaw = (jpegBytes, orientation = 6) => {
    const headerLen = 8;
    const ifdLen = 2 + 3 * 12 + 4;
    const jpegOffset = headerLen + ifdLen;
    const buf = Buffer.alloc(jpegOffset + jpegBytes.length);
    buf.write('II', 0, 'ascii');
    buf.writeUInt16LE(42, 2);
    buf.writeUInt32LE(headerLen, 4);
    buf.writeUInt16LE(3, headerLen);
    let p = headerLen + 2;
    buf.writeUInt16LE(0x0112, p);
    buf.writeUInt16LE(3, p + 2);
    buf.writeUInt32LE(1, p + 4);
    buf.writeUInt16LE(orientation, p + 8);
    p += 12;
    buf.writeUInt16LE(0x0201, p);
    buf.writeUInt16LE(4, p + 2);
    buf.writeUInt32LE(1, p + 4);
    buf.writeUInt32LE(jpegOffset, p + 8);
    p += 12;
    buf.writeUInt16LE(0x0202, p);
    buf.writeUInt16LE(4, p + 2);
    buf.writeUInt32LE(1, p + 4);
    buf.writeUInt32LE(jpegBytes.length, p + 8);
    jpegBytes.copy(buf, jpegOffset);
    return buf;
  };

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-raw-test-'));
  try {
    expect(isRawPath('photo.CR3')).toBe(true);
    expect(isRawPath('photo.dng')).toBe(true);
    expect(isRawPath('photo.jpg')).toBe(false);

    const orientedJpeg = makeMinimalJpeg(320, 200, {
      exifOrientation: 6,
      dateTimeOriginal: '2021:01:24 14:30:05',
    });
    const meta = parseExifMeta(orientedJpeg);
    expect(meta.orientation).toBe(6);
    expect(meta.capturedAt).toBe(Date.UTC(2021, 0, 24, 14, 30, 5));
    expect(parseImageDimensions(orientedJpeg)).toEqual([200, 320]);

    const jpegPath = path.join(temp, 'oriented.jpg');
    await fs.writeFile(jpegPath, orientedJpeg);
    expect(readExifMetaSync(jpegPath).capturedAt).toBe(
      Date.UTC(2021, 0, 24, 14, 30, 5),
    );
    expect(await readImageDimensions(jpegPath)).toEqual([200, 320]);

    const plainJpeg = makeMinimalJpeg(400, 300);
    const cr3Path = path.join(temp, 'studio.CR3');
    await fs.writeFile(cr3Path, buildSyntheticCr3(plainJpeg, 8));
    const cr3Preview = readRawPreviewSync(cr3Path);
    expect(cr3Preview).not.toBeNull();
    expect(cr3Preview.orientation).toBe(8);
    expect(await readImageDimensions(cr3Path)).toEqual([300, 400]);

    const cr2Path = path.join(temp, 'portrait.CR2');
    await fs.writeFile(cr2Path, buildSyntheticTiffRaw(plainJpeg, 6));
    const cr2Preview = readRawPreviewSync(cr2Path);
    expect(cr2Preview).not.toBeNull();
    expect(cr2Preview.orientation).toBe(6);
    expect(await readImageDimensions(cr2Path)).toEqual([300, 400]);

    const { ffmpegBin } = resolveMediaBinaries();
    let hasFfmpeg = false;
    try {
      execFileSync(ffmpegBin, ['-version'], { stdio: 'ignore' });
      hasFfmpeg = true;
    } catch {
      // Ignore if absent
    }
    if (hasFfmpeg) {
      const realJpgPath = path.join(temp, 'real.jpg');
      execFileSync(
        ffmpegBin,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'color=c=0x2d6a4f:s=320x240:d=1',
          '-frames:v',
          '1',
          realJpgPath,
        ],
        { stdio: 'ignore' },
      );
      const realJpg = await fs.readFile(realJpgPath);
      const realCr3 = path.join(temp, 'real.CR3');
      await fs.writeFile(realCr3, buildSyntheticCr3(realJpg, 1));
      expect(await readImageDimensions(realCr3)).toEqual([320, 240]);
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
