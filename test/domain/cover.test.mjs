import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import {
  isExactCoverFilename,
  isPortraitDimensions,
  parseImageDimensionsHeader,
  pickBestExactCover,
  pickBestPosterAlias,
  posterAliasRank,
  readImageDimensionsHeader,
  selectCoverCandidate,
} from '../../server/domain/cover.mjs';
import { openRepository } from '../../server/domain/db.mjs';
import { scan } from '../../server/domain/scanner.mjs';
import { chooseCover } from '../../server/domain/series/index.mjs';
import { pickTimelineCover } from '../../server/domain/timeline.mjs';

function makePngHeader(width, height) {
  const buf = Buffer.alloc(33, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

function makeGifHeader(width, height) {
  const buf = Buffer.alloc(14, 0);
  buf.write('GIF89a', 0, 'ascii');
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function makeWebpHeader(kind, width, height) {
  if (kind === 'VP8X') {
    const buf = Buffer.alloc(30, 0);
    buf.write('RIFF', 0, 'ascii');
    buf.writeUInt32LE(22, 4);
    buf.write('WEBP', 8, 'ascii');
    buf.write('VP8X', 12, 'ascii');
    buf.writeUIntLE(width - 1, 24, 3);
    buf.writeUIntLE(height - 1, 27, 3);
    return buf;
  }
  if (kind === 'VP8 ') {
    const buf = Buffer.alloc(30, 0);
    buf.write('RIFF', 0, 'ascii');
    buf.writeUInt32LE(22, 4);
    buf.write('WEBP', 8, 'ascii');
    buf.write('VP8 ', 12, 'ascii');
    buf.writeUInt16LE(width, 26);
    buf.writeUInt16LE(height, 28);
    return buf;
  }
  const buf = Buffer.alloc(25, 0);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(17, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8L', 12, 'ascii');
  const bits = ((height - 1) << 14) | (width - 1);
  buf.writeUInt32LE(bits >>> 0, 21);
  return buf;
}

function makeJpegHeader(
  width,
  height,
  { orientation = null, endian = 'II' } = {},
) {
  const chunks = [Buffer.from([0xff, 0xd8])];
  if (orientation !== null) {
    const le = endian === 'II';
    const tiff = Buffer.alloc(26, 0);
    tiff.write(endian, 0, 'ascii');
    if (le) {
      tiff.writeUInt16LE(42, 2);
      tiff.writeUInt32LE(8, 4);
      tiff.writeUInt16LE(1, 8);
      tiff.writeUInt16LE(0x0112, 10);
      tiff.writeUInt16LE(3, 12);
      tiff.writeUInt32LE(1, 14);
      tiff.writeUInt16LE(orientation, 18);
    } else {
      tiff.writeUInt16BE(42, 2);
      tiff.writeUInt32BE(8, 4);
      tiff.writeUInt16BE(1, 8);
      tiff.writeUInt16BE(0x0112, 10);
      tiff.writeUInt16BE(3, 12);
      tiff.writeUInt32BE(1, 14);
      tiff.writeUInt16BE(orientation, 18);
    }
    const exifPayload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
    const app1Head = Buffer.alloc(4);
    app1Head[0] = 0xff;
    app1Head[1] = 0xe1;
    app1Head.writeUInt16BE(exifPayload.length + 2, 2);
    chunks.push(app1Head, exifPayload);
  }
  const sof = Buffer.alloc(11, 0);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(9, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  chunks.push(sof, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(chunks);
}

test('cover header parser reads PNG, JPEG (+EXIF orientation), WebP, and GIF dimensions', async () => {
  expect(isPortraitDimensions(100, 200)).toBe(true);
  expect(isPortraitDimensions(200, 100)).toBe(false);
  expect(isPortraitDimensions(100, 100)).toBe(false);
  expect(isPortraitDimensions(0, 100)).toBe(false);

  expect(parseImageDimensionsHeader(makePngHeader(600, 900))).toEqual([
    600, 900,
  ]);
  expect(parseImageDimensionsHeader(makeGifHeader(320, 480))).toEqual([
    320, 480,
  ]);
  expect(parseImageDimensionsHeader(makeWebpHeader('VP8X', 400, 600))).toEqual([
    400, 600,
  ]);
  expect(parseImageDimensionsHeader(makeWebpHeader('VP8 ', 500, 750))).toEqual([
    500, 750,
  ]);
  expect(parseImageDimensionsHeader(makeWebpHeader('VP8L', 300, 450))).toEqual([
    300, 450,
  ]);
  expect(parseImageDimensionsHeader(makeJpegHeader(800, 600))).toEqual([
    800, 600,
  ]);
  // EXIF orientation 6 (90 deg CW) flips 800x600 raw pixels to 600x800 portrait
  expect(
    parseImageDimensionsHeader(
      makeJpegHeader(800, 600, { orientation: 6, endian: 'II' }),
    ),
  ).toEqual([600, 800]);
  expect(
    parseImageDimensionsHeader(
      makeJpegHeader(800, 600, { orientation: 8, endian: 'MM' }),
    ),
  ).toEqual([600, 800]);
  expect(
    parseImageDimensionsHeader(
      makeJpegHeader(800, 600, { orientation: 1, endian: 'II' }),
    ),
  ).toEqual([800, 600]);
  expect(parseImageDimensionsHeader(Buffer.from('not-an-image'))).toBeNull();
  expect(parseImageDimensionsHeader(null)).toBeNull();

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cover-hdr-'));
  try {
    const pngPath = path.join(temp, 'p.png');
    await fs.writeFile(pngPath, makePngHeader(120, 240));
    expect(await readImageDimensionsHeader(pngPath)).toEqual([120, 240]);
    expect(
      await readImageDimensionsHeader(path.join(temp, 'missing.png')),
    ).toBeNull();
    expect(await readImageDimensionsHeader('')).toBeNull();
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('cover selector prioritizes cover.(png|jpg|...) then first portrait with lazy short-circuit', async () => {
  expect(isExactCoverFilename('cover.png')).toBe(true);
  expect(isExactCoverFilename('COVER.JPG')).toBe(true);
  expect(isExactCoverFilename('cover.heic')).toBe(false);
  expect(isExactCoverFilename('cover.heic', { allowHeic: true })).toBe(true);
  expect(posterAliasRank('cover.png')).toBe(0);
  expect(posterAliasRank('poster.jpg')).toBe(1);
  expect(posterAliasRank('show-cover.jpg')).toBe(2);
  expect(posterAliasRank('show_poster.png')).toBe(3);
  expect(posterAliasRank('folder.jpg')).toBe(4);
  expect(posterAliasRank('01.jpg')).toBe(-1);

  expect(
    pickBestExactCover([
      { filename: 'cover.webp' },
      { filename: 'cover.jpg' },
      { filename: 'cover.png' },
    ]).filename,
  ).toBe('cover.png');
  expect(
    pickBestPosterAlias([
      { filename: 'folder.jpg' },
      { filename: 'poster.jpg' },
      { filename: 'cover.jpg' },
    ]).filename,
  ).toBe('cover.jpg');

  // Synchronous chooseCover supports extension rank + portrait dimensions
  expect(chooseCover(['cover.jpg', 'cover.png', '1.jpg'])).toBe('cover.png');
  expect(
    chooseCover([
      { filename: '01.jpg', width: 1200, height: 800 },
      { filename: '02.jpg', width: 800, height: 800 },
      { filename: '03.jpg', width: 800, height: 1200 },
      { filename: '04.jpg', width: 700, height: 1100 },
    ]),
  ).toBe('03.jpg');

  // Lazy probe stops immediately upon hitting first portrait image
  const probed = [];
  const items = [
    { filename: '01.png', dims: [1200, 800] },
    { filename: '02.png', dims: [800, 800] },
    { filename: '03.png', dims: [600, 900] },
    { filename: '04.png', dims: [500, 900] },
  ];
  const winner = await selectCoverCandidate(items, {
    probeDimensions: async (c) => {
      probed.push(c.filename);
      return c.dims;
    },
    onDimensions: (c, w, h) => {
      c.width = w;
      c.height = h;
    },
    fallbackToFirst: true,
  });
  expect(winner.filename).toBe('03.png');
  expect(probed).toEqual(['01.png', '02.png', '03.png']);
  expect(items[2].width).toBe(600);
  expect(items[2].height).toBe(900);
  expect(items[3].width).toBeUndefined();

  // Strict portrait mode returns null when no cover.* and no portrait exists
  const strictNone = await selectCoverCandidate(
    [{ filename: '01.png', width: 1200, height: 800 }],
    { fallbackToFirst: false },
  );
  expect(strictNone).toBeNull();
  expect(await selectCoverCandidate([])).toBeNull();

  // Timeline cover prioritizes cover.* > first portrait photo > first portrait raw > fallback
  expect(
    pickTimelineCover([
      { filename: 'A.jpg', kind: 'photo', width: 1200, height: 800 },
      { filename: 'B.jpg', kind: 'photo', width: 800, height: 1200 },
    ]).filename,
  ).toBe('B.jpg');
  expect(
    pickTimelineCover([
      { filename: 'A.jpg', kind: 'photo', width: 800, height: 1200 },
      { filename: 'cover.jpg', kind: 'photo', width: 1200, height: 800 },
    ]).filename,
  ).toBe('cover.jpg');
  expect(
    pickTimelineCover([
      { filename: 'A.jpg', kind: 'photo', width: 1200, height: 800 },
      { filename: 'R.cr3', kind: 'raw_photo', width: 800, height: 1200 },
    ]).filename,
  ).toBe('R.cr3');
  expect(pickTimelineCover([])).toBeNull();
});

test('scanner enforces cover.(png|jpg|...) then first portrait across Galleries, Books, Courses, Radio, Cinema, and Timeline', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cover-all-'));
  const mediaRoot = path.join(temp, 'media');
  const booksRoot = path.join(temp, 'books');
  const learningRoot = path.join(temp, 'learning');
  const cinemaRoot = path.join(temp, 'cinema');
  const timelineRoot = path.join(temp, 'timeline');
  const dataDir = path.join(temp, 'data');

  const landscapePng = makePngHeader(400, 200);
  const squarePng = makePngHeader(200, 200);
  const portraitPng = makePngHeader(200, 360);
  const rotatedPortraitJpg = makeJpegHeader(400, 200, {
    orientation: 6,
    endian: 'II',
  });

  try {
    await fs.mkdir(dataDir, { recursive: true });

    // 1. Galleries: portrait selection, cover.png > cover.jpg, EXIF portrait, landscape fallback
    const g1 = path.join(mediaRoot, 'Studio-Editorial', 'No.001 Portrait Pick');
    await fs.mkdir(g1, { recursive: true });
    await fs.writeFile(path.join(g1, '01.png'), landscapePng);
    await fs.writeFile(path.join(g1, '02.png'), squarePng);
    await fs.writeFile(path.join(g1, '03.png'), portraitPng);
    await fs.writeFile(path.join(g1, '04.png'), portraitPng);

    const g2 = path.join(mediaRoot, 'Studio-Editorial', 'No.002 Cover Ext');
    await fs.mkdir(g2, { recursive: true });
    await fs.writeFile(path.join(g2, '01.png'), portraitPng);
    await fs.writeFile(path.join(g2, 'cover.jpg'), landscapePng);
    await fs.writeFile(path.join(g2, 'cover.png'), landscapePng);

    const g3 = path.join(mediaRoot, 'Studio-Editorial', 'No.003 Exif Portrait');
    await fs.mkdir(g3, { recursive: true });
    await fs.writeFile(path.join(g3, '01.png'), landscapePng);
    await fs.writeFile(path.join(g3, '02.jpg'), rotatedPortraitJpg);

    const g4 = path.join(mediaRoot, 'Studio-Editorial', 'No.004 All Landscape');
    await fs.mkdir(g4, { recursive: true });
    await fs.writeFile(path.join(g4, '01.png'), landscapePng);
    await fs.writeFile(path.join(g4, '02.png'), landscapePng);

    // 2. Books: cover.png > portrait local image > skip landscape local image
    const b1 = path.join(booksRoot, 'History', 'Portrait Book');
    await fs.mkdir(b1, { recursive: true });
    await fs.writeFile(path.join(b1, 'book.pdf'), '%PDF-1.4');
    await fs.writeFile(path.join(b1, '01_banner.png'), landscapePng);
    await fs.writeFile(path.join(b1, '02_vertical.png'), portraitPng);

    const b2 = path.join(booksRoot, 'History', 'Landscape Only Book');
    await fs.mkdir(b2, { recursive: true });
    await fs.writeFile(path.join(b2, 'book.pdf'), '%PDF-1.4');
    await fs.writeFile(path.join(b2, 'banner.png'), landscapePng);

    const b3 = path.join(booksRoot, 'History', 'Explicit Cover Book');
    await fs.mkdir(b3, { recursive: true });
    await fs.writeFile(path.join(b3, 'book.pdf'), '%PDF-1.4');
    await fs.writeFile(path.join(b3, 'cover.jpg'), landscapePng);
    await fs.writeFile(path.join(b3, 'cover.png'), landscapePng);

    // 3. Courses & Radio: standalone portrait promoted to poster; same-stem & landscape stay attachments
    const c1 = path.join(learningRoot, 'courses', 'Design Course');
    await fs.mkdir(c1, { recursive: true });
    await fs.writeFile(path.join(c1, '01_Intro.mp4'), 'mp4');
    await fs.writeFile(path.join(c1, '01_Intro.png'), portraitPng);
    await fs.writeFile(path.join(c1, '02_wide.png'), landscapePng);
    await fs.writeFile(path.join(c1, '03_vertical.png'), portraitPng);

    const r1 = path.join(learningRoot, 'audio', 'Wide Banner Radio');
    await fs.mkdir(r1, { recursive: true });
    await fs.writeFile(path.join(r1, '01_Ep.mp3'), 'mp3');
    await fs.writeFile(path.join(r1, 'banner.png'), landscapePng);

    // 4. Cinema: cover.png > poster.jpg; portrait standalone promoted; landscape skipped
    const m1 = path.join(cinemaRoot, 'movies', 'Explicit Movie (2024)');
    await fs.mkdir(m1, { recursive: true });
    await fs.writeFile(path.join(m1, 'movie.mp4'), 'mp4');
    await fs.writeFile(path.join(m1, 'poster.jpg'), portraitPng);
    await fs.writeFile(path.join(m1, 'cover.png'), landscapePng);
    await fs.writeFile(path.join(m1, 'fanart.png'), landscapePng);

    const m2 = path.join(cinemaRoot, 'movies', 'Portrait Fallback (2024)');
    await fs.mkdir(m2, { recursive: true });
    await fs.writeFile(path.join(m2, 'movie.mp4'), 'mp4');
    await fs.writeFile(path.join(m2, '01_wide.png'), landscapePng);
    await fs.writeFile(path.join(m2, '02_tall.png'), portraitPng);

    const m3 = path.join(cinemaRoot, 'movies', 'Landscape Only (2024)');
    await fs.mkdir(m3, { recursive: true });
    await fs.writeFile(path.join(m3, 'movie.mp4'), 'mp4');
    await fs.writeFile(path.join(m3, 'still.png'), landscapePng);

    // 5. Timeline: cover.jpg wins; otherwise first portrait skips leading landscape
    const t1 = path.join(timelineRoot, '2024', '2024-05-01 Portrait Event');
    await fs.mkdir(t1, { recursive: true });
    await fs.writeFile(path.join(t1, '01_wide.png'), landscapePng);
    await fs.writeFile(path.join(t1, '02_tall.png'), portraitPng);
    await fs.writeFile(path.join(t1, '03_tall.png'), portraitPng);

    const t2 = path.join(timelineRoot, '2024', '2024-05-02 Explicit Cover');
    await fs.mkdir(t2, { recursive: true });
    await fs.writeFile(path.join(t2, '01_tall.png'), portraitPng);
    await fs.writeFile(path.join(t2, 'cover.jpg'), landscapePng);

    const repo = openRepository(path.join(dataDir, 'folio.db'));
    try {
      repo.upsertRoot({ id: 'books', name: 'Books', path: booksRoot });
      repo.upsertSeries({
        id: 'books',
        name: 'Books',
        domain: 'books',
        uiPreset: 'books',
        rootId: 'books',
        adapter: 'books',
        enabled: true,
        sources: [{ dir: '.', kind: 'books', group: 'Books' }],
      });
      repo.upsertRoot({ id: 'learning', name: 'Learning', path: learningRoot });
      repo.upsertSeries({
        id: 'courses',
        name: 'Courses',
        domain: 'courses',
        uiPreset: 'courses',
        rootId: 'learning',
        adapter: 'courses',
        enabled: true,
        sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
      });
      repo.upsertSeries({
        id: 'radio',
        name: 'Radio',
        domain: 'radio',
        uiPreset: 'radio',
        rootId: 'learning',
        adapter: 'radio',
        enabled: true,
        sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
      });
      repo.upsertRoot({ id: 'cinema', name: 'Cinema', path: cinemaRoot });
      repo.upsertSeries({
        id: 'movies',
        name: 'Movies',
        domain: 'cinema',
        uiPreset: 'movie',
        rootId: 'cinema',
        adapter: 'cinema',
        enabled: true,
        sources: [{ dir: 'movies', kind: 'cinema_folder', group: 'Movies' }],
      });
      repo.upsertRoot({ id: 'timeline', name: 'Timeline', path: timelineRoot });
      repo.upsertSeries({
        id: 'timeline',
        name: 'Timeline',
        domain: 'timeline',
        uiPreset: 'timeline',
        rootId: 'timeline',
        adapter: 'timeline',
        enabled: true,
        sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
      });

      await scan({ repo, mediaRoot, dataDir });

      // Assert Galleries
      const albums = repo.listAlbums({ seriesId: 'studio' }).items;
      const byName = new Map(albums.map((a) => [a.name, repo.getAlbum(a.id)]));
      const a1 = byName.get('No.001 Portrait Pick');
      expect(a1.images[a1.coverIndex].filename).toBe('03.png');
      expect(a1.images[0].width).toBe(400);
      expect(a1.images[2].height).toBe(360);
      // 04.png was never probed because 03.png short-circuited
      expect(a1.images[3].width).toBeNull();

      const a2 = byName.get('No.002 Cover Ext');
      expect(a2.images[a2.coverIndex].filename).toBe('cover.png');

      const a3 = byName.get('No.003 Exif Portrait');
      expect(a3.images[a3.coverIndex].filename).toBe('02.jpg');

      const a4 = byName.get('No.004 All Landscape');
      expect(a4.images[a4.coverIndex].filename).toBe('01.png');

      // Assert Books
      const bookItems = repo.listBooks({ seriesId: 'books' }).items;
      const bookByTitle = new Map(
        bookItems.map((b) => [b.title, repo.getBook(b.id).book]),
      );
      expect(bookByTitle.get('Portrait Book').hasCover).toBe(true);
      expect(bookByTitle.get('Portrait Book').coverRelPath).toBe(
        'History/Portrait Book/02_vertical.png',
      );
      expect(bookByTitle.get('Landscape Only Book').hasCover).toBe(false);
      expect(bookByTitle.get('Explicit Cover Book').coverRelPath).toBe(
        'History/Explicit Cover Book/cover.png',
      );

      // Assert Courses & Radio
      const courseRow = repo.listCinemaTitles({ seriesId: 'courses' }).items[0];
      const courseDetail = repo.getCinemaTitle(courseRow.id);
      const coursePosterArt = repo.db
        .prepare(
          "SELECT rel_path FROM media_artworks WHERE entity_id = ? AND role = 'poster'",
        )
        .get(courseRow.id);
      expect(coursePosterArt.rel_path).toBe(
        'courses/Design Course/03_vertical.png',
      );
      // Same-stem 01_Intro.png stays attached to lesson 1; 03_vertical.png not duplicated in attachments
      expect(courseDetail.attachments.map((a) => a.filename)).toEqual([
        '01_Intro.png',
        '02_wide.png',
      ]);

      const radioRow = repo.listCinemaTitles({ seriesId: 'radio' }).items[0];
      expect(radioRow.posterUrl).toBeNull();

      // Assert Cinema
      const movies = repo.listCinemaTitles({ seriesId: 'movies' }).items;
      const movieByTitle = new Map(movies.map((m) => [m.title, m]));
      const explicitArt = repo.db
        .prepare(
          "SELECT rel_path FROM media_artworks WHERE entity_id = ? AND role = 'poster'",
        )
        .get(movieByTitle.get('Explicit Movie').id);
      expect(explicitArt.rel_path).toBe(
        'movies/Explicit Movie (2024)/cover.png',
      );

      const fallbackArt = repo.db
        .prepare(
          "SELECT rel_path FROM media_artworks WHERE entity_id = ? AND role = 'poster'",
        )
        .get(movieByTitle.get('Portrait Fallback').id);
      expect(fallbackArt.rel_path).toBe(
        'movies/Portrait Fallback (2024)/02_tall.png',
      );

      expect(movieByTitle.get('Landscape Only').posterUrl).toBeNull();

      // Assert Timeline
      const tlEvents = repo.listTimelineEvents({ seriesId: 'timeline' }).items;
      const evByTitle = new Map(tlEvents.map((e) => [e.title, e]));
      const ev1Cover = repo.db
        .prepare('SELECT filename FROM timeline_assets WHERE id = ?')
        .get(evByTitle.get('Portrait Event').coverAssetId);
      expect(ev1Cover.filename).toBe('02_tall.png');

      const ev2Cover = repo.db
        .prepare('SELECT filename FROM timeline_assets WHERE id = ?')
        .get(evByTitle.get('Explicit Cover').coverAssetId);
      expect(ev2Cover.filename).toBe('cover.jpg');
    } finally {
      repo.close();
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
