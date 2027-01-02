import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../server/http/app.mjs';
import { resolveMediaBinaries } from '../server/http/playback.mjs';
import { fixturePng } from './icons.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sizes = [
  [390, 844],
  [768, 1024],
  [1440, 900],
];
const screenshots =
  process.env.FOLIO_SCREENSHOTS || path.join(os.tmpdir(), 'folio-responsive');
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-responsive-'));
const media = path.join(fixture, 'media');
const data = path.join(fixture, 'data');

// 130 subjects in Studio-Editorial so dynamic ~100/page pagination has 2 pages across all viewports
// Includes Chinese names to verify Pinyin letter filtering & interleaved A-Z sorting
const SUBJECT_COUNT = 130;
const chineseSubjects = ['安妮', '陈美玲', '林晚'];
for (let i = 0; i < SUBJECT_COUNT; i++) {
  const subject =
    i === 0
      ? 'Clara Lin'
      : i <= chineseSubjects.length
        ? chineseSubjects[i - 1]
        : `Subject${String(i).padStart(3, '0')}`;
  const album = path.join(
    media,
    'Studio-Editorial',
    `No.${1300 + i} ${subject}`,
  );
  await fs.mkdir(album, { recursive: true });
  for (let j = 0; j < (i === 0 ? 12 : 2); j++)
    await fs.writeFile(
      path.join(album, j === 0 ? 'cover.png' : `${j}.png`),
      fixturePng(64),
    );
}
for (let i = 0; i < 4; i++) {
  const album = path.join(
    media,
    'Studio-Editorial',
    `No.${1000 + i} Clara Lin`,
  );
  await fs.mkdir(album, { recursive: true });
  await fs.writeFile(path.join(album, 'cover.png'), fixturePng(64));
}
// Second series with overlapping Clara Lin for cross-series verification
const portfolioAlbum = path.join(media, 'Portfolio-A', 'No.010 Clara Lin');
await fs.mkdir(portfolioAlbum, { recursive: true });
await fs.writeFile(path.join(portfolioAlbum, 'cover.png'), fixturePng(64));

const videos = path.join(media, 'Studio-Film');
await fs.mkdir(videos, { recursive: true });

// Synthetic multi-root Cinema fixture (Contract A: movie/education/children, Contract B: tv)
const moviesRoot = path.join(fixture, 'movies');
const { ffmpegBin } = resolveMediaBinaries();
const sampleMp4 = path.join(fixture, 'sample-cinema.mp4');
const sampleMkv = path.join(fixture, 'sample-cinema.mkv');
const sampleMp3 = path.join(fixture, 'sample-radio.mp3');
try {
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=duration=6:size=960x540:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=6',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-movflags',
      '+faststart',
      sampleMp4,
    ],
    { stdio: 'ignore' },
  );
  execFileSync(
    ffmpegBin,
    ['-y', '-i', sampleMp4, '-c', 'copy', '-f', 'matroska', sampleMkv],
    { stdio: 'ignore' },
  );
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=6',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      sampleMp3,
    ],
    { stdio: 'ignore' },
  );
  await fs.copyFile(sampleMp4, path.join(videos, 'HD1300 Clara Lin.mp4'));
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-i',
      sampleMp4,
      '-t',
      '1',
      '-c:v',
      'wmv2',
      '-c:a',
      'wmav2',
      path.join(videos, 'HD1301 Clara Lin.wmv'),
    ],
    { stdio: 'ignore' },
  );
} catch {
  await fs.writeFile(sampleMp4, 'mock-mp4');
  await fs.writeFile(sampleMkv, 'mock-mkv');
  await fs.writeFile(sampleMp3, 'mock-mp3');
  for (const name of ['HD1300 Clara Lin.mp4', 'HD1301 Clara Lin.wmv'])
    await fs.writeFile(path.join(videos, name), 'local fixture');
}
const sampleSrt = `1
00:00:00,200 --> 00:00:05,800
欢迎来到 Folio 液态玻璃影院
Welcome to Folio Liquid Glass Theater
`;

const CINEMA_MOVIE_COUNT = 108;
for (let i = 0; i < CINEMA_MOVIE_COUNT; i++) {
  const folder =
    i === 0
      ? '004 蝙蝠侠：黑暗骑士 The Dark Knight (2008) 4K HDR'
      : i === 1
        ? '指环王1 60FPS (2001)'
        : i === 2
          ? '沙丘2 Dune Part Two (2024) 4K DoVi'
          : `电影样本${String(i).padStart(3, '0')} Sample Film ${String(i).padStart(3, '0')} (${1990 + (i % 35)}) ${i % 2 === 0 ? '4K' : '1080p'}`;
  const dir = path.join(moviesRoot, 'movie', folder);
  await fs.mkdir(dir, { recursive: true });
  if (i === 0) {
    await fs.copyFile(
      sampleMp4,
      path.join(dir, 'The.Dark.Knight.2008.2160p.HDR.mp4'),
    );
    await fs.writeFile(
      path.join(dir, 'The.Dark.Knight.2008.chs.eng.srt'),
      sampleSrt,
    );
  } else if (i === 1) {
    await fs.copyFile(sampleMkv, path.join(dir, 'LOTR.Part1.1080p.mkv'));
    await fs.writeFile(path.join(dir, 'LOTR.Part2.1080p.mkv'), 'mock-part2');
    await fs.writeFile(path.join(dir, 'LOTR.Part1.zh.ass'), 'sub');
  } else {
    const ext = i % 3 === 0 ? 'mp4' : 'mkv';
    await fs.writeFile(
      path.join(
        dir,
        `Video.${i}.${i % 2 === 0 ? '2160p.HDR' : '1080p'}.${ext}`,
      ),
      'mock-movie',
    );
    if (i % 2 === 0) {
      await fs.writeFile(path.join(dir, `Video.${i}.chs.eng.srt`), sampleSrt);
    }
  }
}
for (const season of ['S01', 'S02']) {
  const sDir = path.join(moviesRoot, 'tv', 'Friends 老友记 (1994)', season);
  await fs.mkdir(sDir, { recursive: true });
  await fs.copyFile(
    sampleMkv,
    path.join(sDir, `Friends.${season}E01.1080p.mkv`),
  );
  await fs.writeFile(
    path.join(sDir, `Friends.${season}E01.chs.eng.srt`),
    sampleSrt,
  );
}
await fs.mkdir(path.join(moviesRoot, 'education', '何以中国 (2023) 4K'), {
  recursive: true,
});
await fs.writeFile(
  path.join(moviesRoot, 'education', '何以中国 (2023) 4K', 'E01.2160p.mp4'),
  'mock-edu',
);
await fs.mkdir(
  path.join(moviesRoot, 'children', '龙猫 My Neighbor Totoro (1988)'),
  {
    recursive: true,
  },
);
await fs.writeFile(
  path.join(
    moviesRoot,
    'children',
    '龙猫 My Neighbor Totoro (1988)',
    'Totoro.1988.1080p.mkv',
  ),
  'mock-children',
);

// Synthetic multi-year Timeline fixture (Contract C)
const timelineRoot = path.join(fixture, 'timeline');
let sampleTimelineJpg;
try {
  const jpgPath = path.join(fixture, 'sample-tl.jpg');
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x2d4f6c:s=480x360:d=1',
      '-frames:v',
      '1',
      jpgPath,
    ],
    { stdio: 'ignore' },
  );
  sampleTimelineJpg = await fs.readFile(jpgPath);
} catch {
  sampleTimelineJpg = fixturePng(64);
}
const cr3Box = (type, payload) => {
  const out = Buffer.alloc(8 + payload.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, 4, 'ascii');
  payload.copy(out, 8);
  return out;
};
const sampleTimelineCr3 = Buffer.concat([
  cr3Box('ftyp', Buffer.from('crx \x00\x00\x00\x01crx isom', 'latin1')),
  cr3Box(
    'moov',
    cr3Box(
      'uuid',
      Buffer.concat([
        Buffer.from('85c0b687820f11e08111f4ce462b6a48', 'hex'),
        cr3Box('PRVW', Buffer.concat([Buffer.alloc(16), sampleTimelineJpg])),
      ]),
    ),
  ),
]);
await fs.mkdir(path.join(timelineRoot, 'Lightroom'), { recursive: true });
await fs.writeFile(
  path.join(timelineRoot, 'Lightroom', 'ignored.jpg'),
  sampleTimelineJpg,
);
const tlEv2021 = path.join(timelineRoot, '2021', '2021-01-24 City Museum');
await fs.mkdir(path.join(tlEv2021, 'raw'), { recursive: true });
await fs.mkdir(path.join(tlEv2021, 'Originals'), { recursive: true });
await fs.writeFile(path.join(tlEv2021, 'IMG_0001.JPG'), sampleTimelineJpg);
await fs.copyFile(sampleMp4, path.join(tlEv2021, 'IMG_0001.MOV'));
await fs.writeFile(
  path.join(tlEv2021, 'raw', 'IMG_0001.CR3'),
  sampleTimelineCr3,
);
await fs.writeFile(path.join(tlEv2021, 'IMG_0002.JPG'), sampleTimelineJpg);
await fs.writeFile(
  path.join(tlEv2021, 'Originals', 'IMG_0002.JPG'),
  sampleTimelineJpg,
);
await fs.copyFile(sampleMp4, path.join(tlEv2021, 'CLIP_0009.MP4'));

const tlEv2024 = path.join(timelineRoot, '2024', '2024-06-26 Studio Session');
await fs.mkdir(path.join(tlEv2024, 'raw'), { recursive: true });
await fs.writeFile(
  path.join(tlEv2024, 'raw', 'RAW_001.CR3'),
  sampleTimelineCr3,
);
await fs.writeFile(
  path.join(tlEv2024, 'raw', 'RAW_002.CR3'),
  sampleTimelineCr3,
);

// Synthetic Books (Contract D), Courses (Contract E1), and Radio (Contract E2) fixtures
function buildBrowserZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const l = Buffer.alloc(30 + name.length);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(20, 4);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(name.length, 26);
    name.copy(l, 30);

    const c = Buffer.alloc(46 + name.length);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    name.copy(c, 46);

    locals.push(l, data);
    centrals.push(c);
    offset += l.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function buildBrowserEpub(title, author) {
  return buildBrowserZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    },
    {
      name: 'OEBPS/nav.xhtml',
      data: '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">Chapter 1: Foundations</a></li><li><a href="ch2.xhtml">Chapter 2: Empire</a></li></ol></nav></body></html>',
    },
    {
      name: 'OEBPS/ch1.xhtml',
      data: `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 1</title></head><body><h1>Chapter 1: Foundations</h1><p>Welcome to ${title} by ${author}. Folio streams chapters directly from EPUB archives.</p></body></html>`,
    },
    {
      name: 'OEBPS/ch2.xhtml',
      data: '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 2</title></head><body><h1>Chapter 2: Empire</h1><p>The astrolabe meridian chapter confirms smooth pagination and search.</p></body></html>',
    },
    {
      name: 'OEBPS/content.opf',
      data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:folio:e2e</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/><itemref idref="ch2"/></spine></package>`,
    },
  ]);
}

function buildBrowserPdf(pages) {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  );
  const pageIds = [];
  for (const text of pages) {
    const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
    pageIds.push(
      addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let cursor = chunks[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(cursor);
    const c = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'ascii');
    chunks.push(c);
    cursor += c.length;
  }
  const xrefPos = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(
    Buffer.from(
      `${xrefLines.join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`,
      'ascii',
    ),
  );
  return Buffer.concat(chunks);
}

const sampleEpub = buildBrowserEpub('Ancient Rome', 'Marcus Aurelius');
const samplePdf = buildBrowserPdf([
  'Quantum Primer - Page 1: Foundations',
  'Quantum Primer - Page 2: Wave Functions',
]);

const booksRoot = path.join(fixture, 'books');
for (const [cat, work, files] of [
  ['History', 'Ancient Rome', ['Ancient Rome.epub', 'cover.png']],
  [
    'History',
    'World Chronicles',
    ['Vol.01 Early Era.pdf', 'Vol.02 Modern Era.pdf'],
  ],
  ['Science', 'Quantum Primer', ['Quantum Primer.pdf']],
  ['Design', 'Grid Systems', ['Grid Systems.pdf', 'cover.png']],
  ['Comics', 'Star Runner', ['Vol.01.pdf', 'Vol.02.pdf', 'cover.png']],
]) {
  const dir = path.join(booksRoot, cat, work);
  await fs.mkdir(dir, { recursive: true });
  for (const f of files) {
    await fs.writeFile(
      path.join(dir, f),
      f.endsWith('.png')
        ? fixturePng(96)
        : f.endsWith('.epub')
          ? sampleEpub
          : samplePdf,
    );
  }
}

const learningRoot = path.join(fixture, 'learning');
const courseWorkshop = path.join(
  learningRoot,
  'courses',
  'Video Editing Workshop',
);
await fs.mkdir(path.join(courseWorkshop, '01_Basics'), { recursive: true });
await fs.mkdir(path.join(courseWorkshop, '02_Color_Grading'), {
  recursive: true,
});
await fs.copyFile(
  sampleMp4,
  path.join(courseWorkshop, '01_Basics', '01_Interface.mp4'),
);
await fs.writeFile(
  path.join(courseWorkshop, '01_Basics', 'Assets.zip'),
  'PK\x03\x04mock',
);
await fs.copyFile(
  sampleMp4,
  path.join(courseWorkshop, '02_Color_Grading', '01_Color_Wheels.mp4'),
);
await fs.writeFile(
  path.join(courseWorkshop, '02_Color_Grading', 'Slides.pdf'),
  '%PDF-1.4 mock',
);

const radioClub = path.join(learningRoot, 'audio', 'Classic Reading Club');
await fs.mkdir(path.join(radioClub, '2024'), { recursive: true });
await fs.mkdir(path.join(radioClub, '2025'), { recursive: true });
await fs.copyFile(
  sampleMp3,
  path.join(radioClub, '2024', '0712_Urban_History.mp3'),
);
await fs.writeFile(
  path.join(radioClub, '2024', '0712_Urban_History.png'),
  fixturePng(96),
);
await fs.copyFile(
  sampleMp3,
  path.join(radioClub, '2025', '0101_New_Beginnings.mp3'),
);
await fs.writeFile(
  path.join(radioClub, '2025', '0101_New_Beginnings.pdf'),
  '%PDF-1.4 mock',
);

const server = await createApp({
  mediaRoot: media,
  dataDir: data,
  dist: path.join(root, 'dist'),
});
server.folio.repo.setSeriesEnabled('portfolio', true);
server.folio.repo.upsertRoot({
  id: 'movies',
  name: 'Cinema Volume',
  path: moviesRoot,
});
for (const lib of [
  {
    id: 'movies',
    name: 'Movies',
    uiPreset: 'movie',
    dir: 'movie',
    kind: 'cinema_folder',
    group: 'Movies',
  },
  {
    id: 'tv',
    name: 'TV',
    uiPreset: 'tv',
    dir: 'tv',
    kind: 'cinema_tv',
    group: 'TV',
  },
  {
    id: 'education',
    name: 'Education',
    uiPreset: 'education',
    dir: 'education',
    kind: 'cinema_folder',
    group: 'Education',
  },
  {
    id: 'children',
    name: 'Children',
    uiPreset: 'children',
    dir: 'children',
    kind: 'cinema_folder',
    group: 'Children',
  },
]) {
  server.folio.repo.upsertSeries({
    id: lib.id,
    name: lib.name,
    domain: 'cinema',
    uiPreset: lib.uiPreset,
    rootId: 'movies',
    adapter: 'cinema',
    enabled: true,
    sources: [{ dir: lib.dir, kind: lib.kind, group: lib.group }],
  });
}
server.folio.repo.upsertRoot({
  id: 'timeline',
  name: 'Timeline Volume',
  path: timelineRoot,
});
server.folio.repo.upsertSeries({
  id: 'timeline',
  name: 'Photo Timeline',
  domain: 'timeline',
  uiPreset: 'timeline',
  rootId: 'timeline',
  adapter: 'timeline',
  enabled: true,
  sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
});
server.folio.repo.upsertRoot({
  id: 'books',
  name: 'Books Volume',
  path: booksRoot,
});
server.folio.repo.upsertSeries({
  id: 'books',
  name: 'Books',
  domain: 'books',
  uiPreset: 'books',
  rootId: 'books',
  adapter: 'books',
  enabled: true,
  sources: [{ dir: '.', kind: 'books', group: 'Books' }],
});
server.folio.repo.upsertRoot({
  id: 'learning',
  name: 'Learning Volume',
  path: learningRoot,
});
server.folio.repo.upsertSeries({
  id: 'courses',
  name: 'Courses',
  domain: 'courses',
  uiPreset: 'courses',
  rootId: 'learning',
  adapter: 'courses',
  enabled: true,
  sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
});
server.folio.repo.upsertSeries({
  id: 'radio',
  name: 'Radio',
  domain: 'radio',
  uiPreset: 'radio',
  rootId: 'learning',
  adapter: 'radio',
  enabled: true,
  sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
await server.folio.refresh();

// Seed cached synthetic TMDB metadata + poster/backdrop/still for browser verification
{
  const artDir = path.join(data, 'cache', 'artwork');
  await fs.mkdir(path.join(artDir, 'w500', 'dk'), { recursive: true });
  await fs.mkdir(path.join(artDir, 'w1280', 'dk'), { recursive: true });
  await fs.mkdir(path.join(artDir, 'w300', 'fr'), { recursive: true });
  await fs.writeFile(
    path.join(artDir, 'w500', 'dk', 'dk-poster.jpg'),
    sampleTimelineJpg,
  );
  await fs.writeFile(
    path.join(artDir, 'w1280', 'dk', 'dk-bg.jpg'),
    sampleTimelineJpg,
  );
  await fs.writeFile(
    path.join(artDir, 'w300', 'fr', 'fr-ep1.jpg'),
    sampleTimelineJpg,
  );
  const dkRow = server.folio.repo.listCinemaTitles({
    seriesId: 'movies',
    q: '黑暗骑士',
  }).items[0];
  if (dkRow) {
    server.folio.repo.applyTitleMetadata(dkRow.id, {
      title: '蝙蝠侠：黑暗骑士',
      originalTitle: 'The Dark Knight',
      year: 2008,
      overview: '高谭市迎来最危险的对手小丑。',
      tagline: 'Why so serious?',
      rating: 8.5,
      voteCount: 32000,
      runtimeMin: 152,
      releaseDate: '2008-07-16',
      genres: ['剧情', '动作', '犯罪'],
      directors: ['Christopher Nolan'],
      cast: [{ id: 1, name: 'Christian Bale', character: 'Bruce Wayne' }],
      collectionName: '黑暗骑士三部曲',
      tmdbId: 155,
      tmdbMediaType: 'movie',
      imdbId: 'tt0468569',
      posterPath: '/dk-poster.jpg',
      posterCacheKey: 'w500/dk/dk-poster.jpg',
      backdropPath: '/dk-bg.jpg',
      backdropCacheKey: 'w1280/dk/dk-bg.jpg',
      matchStatus: 'matched',
      matchScore: 0.99,
      candidates: [
        {
          tmdbId: 155,
          mediaType: 'movie',
          title: '蝙蝠侠：黑暗骑士',
          originalTitle: 'The Dark Knight',
          year: 2008,
          overview: '高谭市迎来最危险的对手小丑。',
          voteAverage: 8.5,
          voteCount: 32000,
          score: 0.99,
        },
      ],
      metadataSource: 'tmdb',
    });
  }
  const friendsRow = server.folio.repo.listCinemaTitles({
    seriesId: 'tv',
    q: '老友记',
  }).items[0];
  if (friendsRow) {
    server.folio.repo.applyTitleMetadata(friendsRow.id, {
      title: '老友记',
      originalTitle: 'Friends',
      year: 1994,
      overview: '纽约六位好友的经典日常。',
      rating: 8.4,
      voteCount: 8000,
      runtimeMin: 22,
      genres: ['喜剧'],
      directors: ['David Crane'],
      tmdbId: 1668,
      tmdbMediaType: 'tv',
      posterPath: '/dk-poster.jpg',
      posterCacheKey: 'w500/dk/dk-poster.jpg',
      backdropPath: '/dk-bg.jpg',
      backdropCacheKey: 'w1280/dk/dk-bg.jpg',
      matchStatus: 'matched',
      matchScore: 0.97,
      metadataSource: 'tmdb',
    });
    server.folio.repo.applyEpisodeMetadata(friendsRow.id, 1, 1, {
      name: '一切的开始',
      overview: '瑞秋走进中央公园咖啡馆。',
      airDate: '1994-09-22',
      runtimeMin: 22,
      voteAverage: 8.1,
      stillPath: '/fr-ep1.jpg',
      stillCacheKey: 'w300/fr/fr-ep1.jpg',
    });
  }
}
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
await fs.mkdir(screenshots, { recursive: true });
const results = [];

async function checkLayout(page, label, width) {
  const metrics = await page.evaluate(() => {
    const island = document.querySelector('.folio-island');
    const actions = document.querySelector('.folio-header-actions');
    const islandRect = island?.getBoundingClientRect();
    const actionsRect = actions?.getBoundingClientRect();
    return {
      innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      h1Count: document.querySelectorAll('h1').length,
      actionsOverflow: Boolean(
        islandRect &&
        actionsRect &&
        actionsRect.width > 0 &&
        actionsRect.right > islandRect.right + 2,
      ),
    };
  });
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${width} ${label} horizontal overflow: ${JSON.stringify(metrics)}`,
  );
  assert.ok(
    metrics.h1Count <= 1,
    `${width} ${label} has multiple h1 elements: ${metrics.h1Count}`,
  );
  assert.equal(
    metrics.actionsOverflow,
    false,
    `${width} ${label} right header actions overflow island bounds: ${JSON.stringify(metrics)}`,
  );
  results.push({ viewport: width, page: label, ...metrics });
  await page.screenshot({
    path: path.join(screenshots, `${width}-${label}.png`),
    fullPage: false,
  });
}

try {
  for (const [width, height] of sizes) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 768,
      hasTouch: width <= 768,
      deviceScaleFactor: 1,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/api/video/'))
        errors.push(`HTTP ${res.status()} ${res.url()}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto(url);
    await page.getByRole('heading', { name: 'Enter PIN' }).waitFor();
    const pinCheck = await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="PIN"]');
      const stage = document.querySelector('.pin-stage');
      const rect = input?.getBoundingClientRect();
      const stageRect = stage?.getBoundingClientRect();
      const style = input ? getComputedStyle(input) : null;
      return {
        focused: document.activeElement === input,
        hasBadge: Boolean(document.querySelector('.pin-badge')),
        hasKeypad: Boolean(document.querySelector('.keypad')),
        inputMode: input?.getAttribute('inputmode') || '',
        fontSize: style ? parseFloat(style.fontSize) : 0,
        inputHeight: rect?.height ?? 0,
        stageCenterOffset: stageRect
          ? Math.abs(
              stageRect.left + stageRect.width / 2 - window.innerWidth / 2,
            )
          : 999,
      };
    });
    assert.equal(
      pinCheck.focused,
      true,
      `${width} PIN input should be auto-focused`,
    );
    assert.equal(
      pinCheck.hasBadge,
      false,
      `${width} PIN view must be cardless (no .pin-badge)`,
    );
    assert.equal(
      pinCheck.hasKeypad,
      false,
      `${width} PIN view must omit the on-screen keypad`,
    );
    assert.equal(
      pinCheck.inputMode,
      'numeric',
      `${width} PIN input must request numeric mobile keyboard`,
    );
    assert.ok(
      pinCheck.fontSize >= (width <= 640 ? 20 : 18),
      `${width} PIN input font-size must be >= 18px (>= 20px mobile to prevent iOS zoom), got ${pinCheck.fontSize}px`,
    );
    assert.ok(
      pinCheck.inputHeight >= (width <= 640 ? 50 : 46),
      `${width} PIN input must have comfortable touch height, got ${pinCheck.inputHeight}px`,
    );
    assert.ok(
      pinCheck.stageCenterOffset <= 4,
      `${width} PIN stage must be centered horizontally (offset ${pinCheck.stageCenterOffset}px)`,
    );
    await checkLayout(page, 'pin', width);

    await page.getByRole('textbox', { name: 'PIN' }).fill('0000');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();

    // Cinema is on top and opens by default on Movies — verify cached poster <img> renders cleanly!
    await page.getByRole('heading', { name: 'Movies', level: 1 }).waitFor();
    await page.locator('[data-cinema-card="true"]').first().waitFor();
    await page.waitForFunction(() => {
      const imgs = [
        ...document.querySelectorAll(
          '[data-cinema-card="true"] img.cinema-poster-img',
        ),
      ];
      return (
        imgs.length >= 1 &&
        imgs.every(
          (img) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0,
        )
      );
    });

    // Navigate into Galleries (defaulting to Studio Archive) to run all visual archive layout & pagination checks
    if (width >= 768) {
      await page
        .getByRole('button', { name: /Galleries/ })
        .first()
        .click();
    } else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /Galleries/ })
        .click();
    }
    await page.getByRole('heading', { name: 'Studio Archive' }).waitFor();
    await page.locator('.model-card').first().waitFor();

    // Verify single-line horizontally scrollable AlphabetBar with dual-edge fade (never wraps)
    const alphaMetrics = await page.evaluate(() => {
      const wrap = document.querySelector('.alphabet-wrap');
      const track = document.querySelector('.alphabet');
      const rect = track?.getBoundingClientRect();
      return {
        height: rect?.height ?? 0,
        scrollWidth: track?.scrollWidth ?? 0,
        clientWidth: track?.clientWidth ?? 0,
        fadeLeft: wrap?.getAttribute('data-fade-left'),
        fadeRight: wrap?.getAttribute('data-fade-right'),
      };
    });
    assert.ok(
      alphaMetrics.height > 0 && alphaMetrics.height <= 46,
      `${width} AlphabetBar must stay single-line without wrapping (got ${alphaMetrics.height}px)`,
    );
    if (alphaMetrics.scrollWidth > alphaMetrics.clientWidth + 4) {
      assert.equal(
        alphaMetrics.fadeRight,
        'true',
        `${width} Overflowing AlphabetBar should fade right edge initially`,
      );
      const midFade = await page.evaluate(async () => {
        const track = document.querySelector('.alphabet');
        const wrap = document.querySelector('.alphabet-wrap');
        if (!track) return null;
        track.scrollLeft = Math.round(
          (track.scrollWidth - track.clientWidth) / 2,
        );
        track.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 60));
        return {
          left: wrap?.getAttribute('data-fade-left'),
          right: wrap?.getAttribute('data-fade-right'),
        };
      });
      assert.deepEqual(
        midFade,
        { left: 'true', right: 'true' },
        `${width} Mid-scrolled AlphabetBar must fade both left and right edges`,
      );
      await page.evaluate(() => {
        const track = document.querySelector('.alphabet');
        if (track) {
          track.scrollLeft = 0;
          track.dispatchEvent(new Event('scroll'));
        }
      });
    }

    // Verify dynamic ~100/page grid-aligned pagination with full bottom row on EVERY viewport
    const verifyAlignedGrid = async (selector, label) => {
      const metrics = await page.evaluate((sel) => {
        const cards = [...document.querySelectorAll(sel)];
        const rows = [];
        for (const card of cards) {
          const top = Math.round(card.offsetTop);
          const row = rows.find((r) => Math.abs(r.top - top) <= 4);
          if (row) row.count += 1;
          else rows.push({ top, count: 1 });
        }
        rows.sort((a, b) => a.top - b.top);
        return {
          total: cards.length,
          rowCount: rows.length,
          firstRowCols: rows[0]?.count ?? 0,
          lastRowCols: rows[rows.length - 1]?.count ?? 0,
        };
      }, selector);
      assert.ok(
        metrics.total >= 96 && metrics.total <= 104,
        `${label}: expected ~100 aligned cards, got ${JSON.stringify(metrics)}`,
      );
      assert.ok(
        metrics.firstRowCols >= 2,
        `${label}: expected >=2 grid columns, got ${JSON.stringify(metrics)}`,
      );
      assert.equal(
        metrics.total % metrics.firstRowCols,
        0,
        `${label}: page count must divide column count cleanly: ${JSON.stringify(metrics)}`,
      );
      assert.equal(
        metrics.lastRowCols,
        metrics.firstRowCols,
        `${label}: bottom row must be completely full: ${JSON.stringify(metrics)}`,
      );
      return metrics;
    };

    const initialGrid = await verifyAlignedGrid(
      '.model-card',
      `series-models@${width}`,
    );

    await checkLayout(page, 'series-models', width);

    if (width === 1440) {
      // Verify v0.8 sidebar collapses into clean Media + Personal groups (no fragmented Studio/Photos/Models groups)
      const sidebarGroups = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'aside [data-slot="sidebar-group-label"]',
          ),
        ].map((el) => el.textContent?.trim() || ''),
      );
      assert.equal(
        /^Media(?:\s|\d|$)/i.test(sidebarGroups[0] || ''),
        true,
        `Expected Media sidebar group first, got ${JSON.stringify(sidebarGroups)}`,
      );
      assert.equal(
        /^Personal(?:\s|\d|$)/i.test(
          sidebarGroups[sidebarGroups.length - 1] || '',
        ),
        true,
        `Expected Personal sidebar group last, got ${JSON.stringify(sidebarGroups)}`,
      );
      assert.equal(
        sidebarGroups.some((g) => /^Studio$/i.test(g) || /^Models$/i.test(g)),
        false,
        `Sidebar must not expose legacy Studio or standalone Models groups: ${JSON.stringify(sidebarGroups)}`,
      );

      const page1Count = initialGrid.total;
      const page2Count = SUBJECT_COUNT - page1Count;

      const topPag = page.getByRole('navigation', { name: 'Top pagination' });
      const bottomPag = page.getByRole('navigation', {
        name: 'Bottom pagination',
      });
      await topPag.waitFor();
      await bottomPag.waitFor();

      // Scroll to bottom and verify ScrollTopFab does not overlap Bottom pagination
      await page.evaluate(() => {
        const island = document.querySelector('.folio-island');
        if (island) island.scrollTop = island.scrollHeight;
      });
      await page.waitForTimeout(120);
      const overlapCheck = await page.evaluate(() => {
        const fab = document
          .querySelector('.scroll-top-btn')
          ?.getBoundingClientRect();
        const pag = document
          .querySelector('[aria-label="Bottom pagination"]')
          ?.getBoundingClientRect();
        if (!fab || !pag) return { ok: false, fab, pag };
        const overlaps = !(
          fab.right <= pag.left ||
          fab.left >= pag.right ||
          fab.bottom <= pag.top ||
          fab.top >= pag.bottom
        );
        return { ok: !overlaps, fab, pag };
      });
      assert.equal(
        overlapCheck.ok,
        true,
        `ScrollTopFab must not cover Bottom pagination: ${JSON.stringify(overlapCheck)}`,
      );
      await checkLayout(page, 'series-models-bottom', width);

      // Navigate via Bottom pagination -> page 2 -> then back via Top pagination -> page 1
      await bottomPag.getByRole('button', { name: 'Next page' }).click();
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('.model-card').length === expected,
        page2Count,
      );
      await topPag.getByRole('button', { name: 'Previous page' }).click();
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('.model-card').length === expected,
        page1Count,
      );

      // Verify live resize dynamically realigns pageSize so bottom row stays full (1440 -> 1680 -> 1440)
      await page.setViewportSize({ width: 1680, height });
      await page.waitForFunction((prevCount) => {
        const cards = [...document.querySelectorAll('.model-card')];
        if (cards.length === prevCount || cards.length < 96) return false;
        const top0 = Math.round(cards[0].getBoundingClientRect().top);
        const firstRow = cards.filter(
          (c) =>
            Math.abs(Math.round(c.getBoundingClientRect().top) - top0) <= 4,
        ).length;
        return firstRow >= 6 && cards.length % firstRow === 0;
      }, page1Count);
      await verifyAlignedGrid('.model-card', 'series-models@1680-resized');
      await page.setViewportSize({ width, height });
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('.model-card').length === expected,
        page1Count,
      );
      await verifyAlignedGrid('.model-card', 'series-models@1440-restored');

      // Verify Pinyin alphabet filtering (L -> 林晚, C -> 陈美玲 + Clara Lin)
      await page
        .getByRole('group', { name: 'Filter by letter' })
        .getByRole('button', { name: 'L', exact: true })
        .click();
      await page.waitForFunction(() => {
        const titles = [...document.querySelectorAll('.model-card h2')].map(
          (h) => h.textContent?.trim(),
        );
        return titles.length === 1 && titles[0] === '林晚';
      });
      await page
        .getByRole('group', { name: 'Filter by letter' })
        .getByRole('button', { name: 'C', exact: true })
        .click();
      await page.waitForFunction(() => {
        const titles = [...document.querySelectorAll('.model-card h2')].map(
          (h) => h.textContent?.trim(),
        );
        return titles.includes('Clara Lin') && titles.includes('陈美玲');
      });
      await page
        .getByRole('group', { name: 'Filter by letter' })
        .getByRole('button', { name: 'All', exact: true })
        .click();
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('.model-card').length === expected,
        page1Count,
      );

      // #18 Selecting Films in By Model then switching to By Album resets incompatible kind filter
      await page.getByRole('combobox', { name: 'Filter type' }).click();
      await page.getByRole('option', { name: 'Films' }).click();
      await page.locator('.model-card').first().waitFor();

      // Switch to By Album mode on Series page — should show grid-aligned page of sets!
      await page.getByRole('tab', { name: /By Album/ }).click();
      await page.locator('.album-card').first().waitFor();
      await verifyAlignedGrid('.album-card', `series-albums@${width}`);
      await checkLayout(page, 'series-albums', width);

      // Favorite series itself
      await page
        .getByRole('button', { name: 'Add Studio Archive to Favorites' })
        .click();
      assert.equal(
        await page
          .getByRole('button', {
            name: 'Remove Studio Archive from Favorites',
          })
          .getAttribute('aria-pressed'),
        'true',
      );

      // Switch back to By Model and test model Favorite
      await page.getByRole('tab', { name: /By Model/ }).click();
      await page.locator('.model-card').first().waitFor();
      await page
        .locator('.model-card')
        .filter({ hasText: 'Clara Lin' })
        .getByRole('button', { name: 'Add Clara Lin to Favorites' })
        .click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Remove Clara Lin from Favorites' })
          .getAttribute('aria-pressed'),
        'true',
      );

      // Open cross-series Models view via in-page Galleries ModuleBar
      await page
        .getByRole('tab', { name: /All Models/ })
        .first()
        .click();
      await page.getByRole('heading', { name: 'Models', level: 1 }).waitFor();
      await page.locator('.model-card').first().waitFor();
      const modelsStatsCheck = await page.evaluate(() => {
        const h1 = document.querySelector('h1');
        const strip = document.querySelector('.stats-strip');
        const h1Rect = h1?.getBoundingClientRect();
        const stripRect = strip?.getBoundingClientRect();
        const filters = document.querySelector('.filters-row');
        return {
          text: strip?.textContent || '',
          entries: strip?.querySelectorAll('.stats-strip-entry').length || 0,
          icons: strip?.querySelectorAll('.stats-strip-icon svg').length || 0,
          inlineRightOfTitle:
            !!h1Rect &&
            !!stripRect &&
            stripRect.left >= h1Rect.right - 2 &&
            Math.abs(stripRect.top - h1Rect.top) < 20,
          filtersHeight: filters?.getBoundingClientRect().height ?? 0,
        };
      });
      assert.match(
        modelsStatsCheck.text,
        /\b\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)\b/,
        `Models inline core stats should include storage size, got "${modelsStatsCheck.text}"`,
      );
      assert.ok(
        modelsStatsCheck.entries >= 2 && modelsStatsCheck.entries <= 3,
        `Models inline stats should show 2-3 core items, got ${modelsStatsCheck.entries}`,
      );
      assert.equal(
        modelsStatsCheck.inlineRightOfTitle,
        true,
        `Models stats must sit inline to the right of h1: ${JSON.stringify(modelsStatsCheck)}`,
      );
      assert.ok(
        modelsStatsCheck.filtersHeight > 0 &&
          modelsStatsCheck.filtersHeight <= 44,
        `Filter bar must stay single-line without wrapping (got ${modelsStatsCheck.filtersHeight}px)`,
      );

      // Clicking the inline stats pill opens the orderly full-stats popover
      await page.locator('.stats-strip-trigger').click();
      await page.locator('.stats-popover').waitFor();
      const statsPopoverCheck = await page.evaluate(() => {
        const pop = document.querySelector('.stats-popover');
        const rect = pop?.getBoundingClientRect();
        const cells = pop?.querySelectorAll('.stats-popover-cell').length || 0;
        const icons =
          pop?.querySelectorAll('.stats-popover-icon svg').length || 0;
        return {
          withinViewport:
            !!rect && rect.left >= 0 && rect.right <= window.innerWidth,
          cells,
          icons,
        };
      });
      assert.equal(
        statsPopoverCheck.withinViewport,
        true,
        'Stats popover must fit cleanly inside viewport',
      );
      assert.ok(
        statsPopoverCheck.cells >= 5 && statsPopoverCheck.icons >= 5,
        `Stats popover should display all >=5 metrics with icons, got ${JSON.stringify(statsPopoverCheck)}`,
      );
      await page.waitForTimeout(220);
      await checkLayout(page, 'models-stats-popover', width);
      await page.keyboard.press('Escape');
      await page
        .locator('.stats-popover')
        .waitFor({ state: 'hidden', timeout: 3000 });

      // Verify Select popup fits longest option on a single line without wrapping/overflow
      await page.getByRole('combobox', { name: 'Sort models' }).click();
      const selectMetrics = await page.evaluate(() => {
        const content = document.querySelector('.choice-content');
        const rect = content?.getBoundingClientRect();
        const options = [
          ...document.querySelectorAll('.choice-content [role="option"]'),
        ];
        return {
          withinViewport:
            !!rect && rect.left >= 0 && rect.right <= window.innerWidth,
          maxOptionHeight: Math.max(
            ...options.map((el) => el.getBoundingClientRect().height),
          ),
          count: options.length,
        };
      });
      assert.equal(
        selectMetrics.withinViewport,
        true,
        'Select popup should fit inside viewport',
      );
      assert.ok(selectMetrics.count >= 4, 'Sort models should list options');
      assert.ok(
        selectMetrics.maxOptionHeight < 44,
        `Select options should not wrap onto 2 lines (got ${selectMetrics.maxOptionHeight}px)`,
      );
      await page.keyboard.press('Escape');

      // Verify searchable MultiFilter checkbox popover for series + Cross-series toggle
      await page.getByRole('button', { name: 'Filter series' }).click();
      const filterSearch = page.getByRole('searchbox', {
        name: 'Filter series keyword filter',
      });
      await filterSearch.waitFor();
      const popoverOk = await page.evaluate(() => {
        const pop = document.querySelector('.multi-filter-popover');
        const rect = pop?.getBoundingClientRect();
        return !!rect && rect.width >= 260 && rect.right <= window.innerWidth;
      });
      assert.equal(
        popoverOk,
        true,
        'MultiFilter popover should be wide and within viewport',
      );
      await filterSearch.fill('Portfolio');
      await page
        .locator('.multi-filter-item', { hasText: 'Portfolio Series' })
        .click();
      await page.waitForTimeout(250);
      await checkLayout(page, 'models-multifilter', width);
      await page.keyboard.press('Escape');
      await page
        .locator('.multi-filter-popover')
        .waitFor({ state: 'hidden', timeout: 3000 });
      await page.getByRole('button', { name: 'Remove Series' }).waitFor();
      await page.getByRole('button', { name: 'Cross-series (2+)' }).click();
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('.model-card').length === expected,
        page1Count,
      );

      // Verify set-count filter popover (preset 5+ & custom 1-1) + reverse sort toggle
      await page.getByRole('button', { name: 'Filter by set count' }).click();
      await page
        .locator('.set-filter-popover')
        .getByRole('button', { name: '5+', exact: true })
        .click();
      await page.waitForFunction(() => {
        const cards = [...document.querySelectorAll('.model-card h2')].map(
          (h) => h.textContent?.trim(),
        );
        return cards.length === 1 && cards[0] === 'Clara Lin';
      });
      await page.waitForTimeout(250);
      await checkLayout(page, 'models-setfilter', width);
      await page
        .locator('.set-filter-popover')
        .getByRole('spinbutton', { name: 'Minimum sets' })
        .fill('1');
      await page
        .locator('.set-filter-popover')
        .getByRole('spinbutton', { name: 'Maximum sets' })
        .fill('1');
      await page.waitForFunction((expected) => {
        const cards = [...document.querySelectorAll('.model-card h2')].map(
          (h) => h.textContent?.trim(),
        );
        return cards.length === expected && !cards.includes('Clara Lin');
      }, page1Count);
      await page
        .locator('.set-filter-popover')
        .getByRole('button', { name: 'Clear', exact: true })
        .click();
      await page.keyboard.press('Escape');
      await page
        .locator('.set-filter-popover')
        .waitFor({ state: 'hidden', timeout: 3000 });
      await page.waitForFunction(
        () =>
          document.querySelector('.model-card h2')?.textContent?.trim() ===
          'Clara Lin',
      );

      // Reverse sort order (Most sets -> Fewest sets -> back to Most sets)
      await page
        .getByRole('button', { name: 'Descending — switch to ascending' })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector('.model-card h2')?.textContent?.trim() !==
          'Clara Lin',
      );
      const sortTextAsc = await page
        .getByRole('combobox', { name: 'Sort models' })
        .textContent();
      assert.equal(
        sortTextAsc?.trim(),
        'Fewest sets',
        `Reversed sets sort should display "Fewest sets", got "${sortTextAsc}"`,
      );
      await page
        .getByRole('button', { name: 'Ascending — switch to descending' })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector('.model-card h2')?.textContent?.trim() ===
          'Clara Lin',
      );

      // Verify History API clean URLs (no hash) + scroll & zero-refresh state restoration
      const modelsLoc = await page.evaluate(() => ({
        pathname: window.location.pathname,
        hash: window.location.hash,
      }));
      assert.equal(modelsLoc.pathname, '/models');
      assert.equal(modelsLoc.hash, '');
      const targetCard = page
        .locator('.model-card')
        .nth(10)
        .locator('.card-media');
      await targetCard.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        window.__folioSpaMarker = 'alive';
      });
      const beforeScroll = await page.evaluate(
        () => document.querySelector('.folio-island')?.scrollTop ?? 0,
      );
      assert.ok(
        beforeScroll >= 200,
        `Expected scrolled Models view, got ${beforeScroll}`,
      );
      let modelsRequestsAfterBack = 0;
      const trackModelsReq = (req) => {
        if (new URL(req.url()).pathname === '/api/models') {
          modelsRequestsAfterBack += 1;
        }
      };
      await targetCard.click();
      await page.getByRole('button', { name: 'Back', exact: true }).waitFor();
      const modelLoc = await page.evaluate(() => ({
        pathname: window.location.pathname,
        hash: window.location.hash,
      }));
      assert.match(modelLoc.pathname, /^\/models\/[^/]+$/);
      assert.equal(modelLoc.hash, '');

      // 1) Title-left Back button -> pops History API, zero refetch, exact scroll
      page.on('request', trackModelsReq);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByRole('heading', { name: 'Models', level: 1 }).waitFor();
      await page.waitForTimeout(150);
      const restoredScroll = await page.evaluate(
        () => document.querySelector('.folio-island')?.scrollTop ?? 0,
      );
      assert.equal(
        modelsRequestsAfterBack,
        0,
        'Back navigation to cached Models view must not refetch /api/models',
      );
      assert.ok(
        Math.abs(restoredScroll - beforeScroll) <= 2,
        `Expected scrollTop ~${beforeScroll}, got ${restoredScroll}`,
      );

      // 2) Browser Forward -> Breadcrumb click -> zero reload (SPA marker intact), zero refetch, exact scroll
      await page.goForward();
      await page.getByRole('button', { name: 'Back', exact: true }).waitFor();
      await page
        .getByRole('navigation', { name: 'Archive navigation' })
        .getByRole('link', { name: 'Galleries' })
        .click();
      await page.getByRole('heading', { name: 'Models', level: 1 }).waitFor();
      await page.waitForTimeout(150);
      page.off('request', trackModelsReq);
      const afterBreadcrumb = await page.evaluate(() => ({
        marker: window.__folioSpaMarker,
        pathname: window.location.pathname,
        hash: window.location.hash,
        scrollTop: document.querySelector('.folio-island')?.scrollTop ?? 0,
      }));
      assert.equal(
        afterBreadcrumb.marker,
        'alive',
        'Breadcrumb must navigate via History API without reloading',
      );
      assert.equal(afterBreadcrumb.pathname, '/models');
      assert.equal(afterBreadcrumb.hash, '');
      assert.equal(
        modelsRequestsAfterBack,
        0,
        'Breadcrumb return must not refetch /api/models',
      );
      assert.ok(
        Math.abs(afterBreadcrumb.scrollTop - beforeScroll) <= 2,
        `Expected breadcrumb scrollTop ~${beforeScroll}, got ${afterBreadcrumb.scrollTop}`,
      );
      await page.evaluate(() => {
        const island = document.querySelector('.folio-island');
        if (island) island.scrollTop = 0;
      });

      await checkLayout(page, 'models', width);

      // Test Global Search palette via keyboard shortcut '/'
      await page.keyboard.press('/');
      const searchBox = page.getByPlaceholder(
        'Search Cinema, Moments, Galleries, Books, Courses & Radio…',
      );
      await searchBox.waitFor();
      await searchBox.fill('Clara');
      await page
        .getByText(/View all .* results for “Clara”/)
        .waitFor({ timeout: 5000 });
      // R2-10: Changing query immediately clears prior palette rows before next query settles
      await searchBox.fill('Subject999DoesNotExist');
      await page
        .getByText(/View all .* results for “Clara”/)
        .waitFor({ state: 'hidden', timeout: 3000 });
      await searchBox.fill('Clara');
      await page
        .getByText(/View all .* results for “Clara”/)
        .waitFor({ timeout: 5000 });
      await checkLayout(page, 'search-palette', width);
      // #20 & R2-09: Navigate to full Search page, verify results render and survive refresh
      await page.getByText(/View all .* results for “Clara”/).click();
      await page.getByRole('heading', { name: 'Search', level: 1 }).waitFor();
      await page.locator('.model-card').first().waitFor();
      await checkLayout(page, 'search-page', width);
      await page
        .getByRole('button', { name: /Galleries/ })
        .first()
        .click();
      await page
        .getByRole('tab', { name: /All Models/ })
        .first()
        .click();
      await page.getByRole('heading', { name: 'Models', level: 1 }).waitFor();

      // Theme check
      await page.getByRole('button', { name: 'Switch to light theme' }).click();
      await page.waitForFunction(() =>
        document.documentElement.classList.contains('light'),
      );
      await page.waitForTimeout(300);
      await checkLayout(page, 'models-light', width);
      await page.getByRole('button', { name: 'Switch to dark theme' }).click();

      // Open Clara Lin from cross-series Models view -> verify multi-series scope chips & storage size stat with icons
      await page
        .locator('.model-card')
        .filter({ hasText: 'Clara Lin' })
        .locator('.card-media')
        .click();
      await page.getByRole('heading', { name: 'Clara Lin' }).waitFor();
      await page.getByRole('button', { name: /All series/ }).waitFor();
      const profileStats = await page.evaluate(() =>
        [...document.querySelectorAll('.profile-stat')].map((el) => ({
          label:
            el.querySelector('.profile-stat-label')?.textContent?.trim() || '',
          value:
            el.querySelector('.profile-stat-value')?.textContent?.trim() || '',
          hasIcon: !!el.querySelector('.profile-stat-icon svg'),
        })),
      );
      assert.equal(
        profileStats.length,
        5,
        `Expected 5 profile stats including Size, got ${JSON.stringify(profileStats)}`,
      );
      assert.equal(
        profileStats.every((s) => s.hasIcon),
        true,
        `Every profile stat should have a decorative icon: ${JSON.stringify(profileStats)}`,
      );
      const sizeStat = profileStats.find((s) => s.label === 'Size');
      assert.ok(sizeStat, 'Profile stats must include Size');
      assert.match(
        sizeStat.value,
        /^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)$/,
        `Size stat should display formatted bytes, got "${sizeStat.value}"`,
      );
      await page.waitForTimeout(280);
      await checkLayout(page, 'model', width);
    } else {
      await page
        .locator('.model-card')
        .filter({ hasText: 'Clara Lin' })
        .locator('.card-media')
        .click();
      await page.getByRole('heading', { name: 'Clara Lin' }).waitFor();
      await page.waitForTimeout(280);
      await checkLayout(page, 'model', width);
    }

    // Films tab + unified Folio Stage video player
    await page.getByRole('tab', { name: /Films/ }).click();
    await page.locator('.video-card .card-media').first().waitFor();
    await page
      .locator('.video-card')
      .filter({ hasText: 'No.1300' })
      .locator('.card-media')
      .click();
    await page.locator('[data-cinema-player="true"]').waitFor();
    await page.getByRole('button', { name: 'Close player' }).waitFor();
    await page.keyboard.press('Escape');
    await page
      .locator('[data-cinema-player="true"]')
      .waitFor({ state: 'hidden' });

    // Album page + masonry + Lightbox + image-level Like (shortcut L)
    await page.getByRole('tab', { name: /Photo sets/ }).click();
    await page.locator('.album-card .card-media').first().click();
    await page.locator('.masonry-tile').first().waitFor();
    await checkLayout(page, 'album', width);

    // R2-11: On touch viewports (390px), first-use masonry curation button is directly clickable
    if (width === 390) {
      const firstTileLike = page
        .locator('.masonry-tile')
        .nth(2)
        .locator('.photo-curation-overlay button.curation-like')
        .first();
      await firstTileLike.click();
      assert.equal(await firstTileLike.getAttribute('aria-pressed'), 'true');
      await firstTileLike.click();
      assert.equal(await firstTileLike.getAttribute('aria-pressed'), 'false');
    }

    // R3-08: Closing Lightbox restores keyboard focus to the exact opener (Escape + Close button)
    const openerBtn = page.getByRole('button', {
      name: 'Open image 1',
      exact: true,
    });
    if (width === 1440) {
      await openerBtn.focus();
      await page.keyboard.press('Enter');
    } else {
      await openerBtn.click();
    }
    await page.getByRole('dialog', { name: 'Image viewer' }).waitFor();
    if (width === 1440) {
      // R2-11: Immediate Shift+Tab from dialog container stays trapped inside the viewer
      await page.keyboard.press('Shift+Tab');
      const stayedInside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return !!dlg && dlg.contains(document.activeElement);
      });
      assert.equal(
        stayedInside,
        true,
        'Shift+Tab on Lightbox open must stay inside dialog',
      );
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/curations/like/image/') &&
            res.request().method() === 'PUT' &&
            res.status() === 200,
        ),
        page.keyboard.press('l'),
      ]);
      await page.getByRole('button', { name: 'Unlike image' }).waitFor();
      // R3-08: Escape closes viewer and restores focus to exact tile opener
      await page.keyboard.press('Escape');
      await page
        .getByRole('dialog', { name: 'Image viewer' })
        .waitFor({ state: 'hidden' });
      const focusedAfterEsc = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') || '',
      );
      assert.equal(
        focusedAfterEsc,
        'Open image 1',
        'Escape must restore focus to exact masonry tile opener',
      );
      // Re-open with Enter to test Close button restoration too
      await page.keyboard.press('Enter');
      await page.getByRole('dialog', { name: 'Image viewer' }).waitFor();
    }
    await checkLayout(page, 'lightbox', width);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Image viewer' })
      .waitFor({ state: 'hidden' });
    if (width === 1440) {
      const focusedAfterClose = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') || '',
      );
      assert.equal(
        focusedAfterClose,
        'Open image 1',
        'Close button must restore focus to exact masonry tile opener',
      );
    }

    if (width === 1440) {
      // Favorites page verifies domain tabs + sub-type filter pills (Galleries -> Photos)
      await page
        .getByRole('button', { name: /Favorites/ })
        .first()
        .click();
      await page.getByRole('heading', { name: 'Favorites' }).waitFor();
      await page.getByRole('tab', { name: /Galleries/ }).click();
      await page.getByRole('button', { name: /Photos/ }).click();
      await page.locator('.curated-photo-card').first().waitFor();
      await checkLayout(page, 'likes-photos', width);

      // R3-05: In Favorites Lightbox, pressing M bookmarks and survives list refresh, and second M unmarks cleanly
      await page.locator('.curated-photo-btn').first().click();
      await page.getByRole('dialog', { name: 'Image viewer' }).waitFor();
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/curations/mark/image/') &&
            res.request().method() === 'PUT' &&
            res.status() === 200,
        ),
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/curations/like') &&
            res.request().method() === 'GET' &&
            res.status() === 200,
        ),
        page.keyboard.press('m'),
      ]);
      assert.equal(
        await page
          .getByRole('button', { name: 'Unmark image' })
          .getAttribute('aria-pressed'),
        'true',
        'Mark button must stay pressed after Favorites list refresh',
      );
      assert.equal(server.folio.repo.getCurationSummary().marks.image, 1);
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/curations/mark/image/') &&
            res.request().method() === 'DELETE' &&
            res.status() === 200,
        ),
        page.keyboard.press('m'),
      ]);
      assert.equal(
        await page
          .getByRole('button', { name: 'Mark image' })
          .getAttribute('aria-pressed'),
        'false',
        'Second M must unmark cleanly',
      );
      assert.equal(server.folio.repo.getCurationSummary().marks.image, 0);
      await page.keyboard.press('Escape');
      await page
        .getByRole('dialog', { name: 'Image viewer' })
        .waitFor({ state: 'hidden' });
    }

    if (width >= 768) {
      await page
        .getByRole('button', { name: /Cinema/ })
        .first()
        .click();
    } else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /Cinema/ })
        .click();
    }
    await page.getByRole('heading', { name: 'Movies', level: 1 }).waitFor();
    await page.locator('[data-cinema-card="true"]').first().waitFor();
    await verifyAlignedGrid(
      '[data-cinema-card="true"]',
      `cinema-movies@${width}`,
    );
    const cinemaHeaderMetrics = await page.evaluate(() => {
      const filters = document.querySelector('.filters-row');
      const alpha = document.querySelector('.alphabet');
      const header = document.querySelector('[data-slot="page-header"]');
      return {
        filtersHeight: filters?.getBoundingClientRect().height ?? 0,
        alphaHeight: alpha?.getBoundingClientRect().height ?? 0,
        headerHeight: header?.getBoundingClientRect().height ?? 0,
      };
    });
    assert.ok(
      cinemaHeaderMetrics.filtersHeight > 0 &&
        cinemaHeaderMetrics.filtersHeight <= 44,
      `${width} Cinema filters must stay single-line horizontal scroll (got ${cinemaHeaderMetrics.filtersHeight}px)`,
    );
    assert.ok(
      cinemaHeaderMetrics.alphaHeight > 0 &&
        cinemaHeaderMetrics.alphaHeight <= 42,
      `${width} Cinema A-Z bar must stay compact single-line (got ${cinemaHeaderMetrics.alphaHeight}px)`,
    );
    await page.waitForTimeout(260);
    await checkLayout(page, 'cinema-movies', width);

    // Open The Dark Knight -> verify cached poster, backdrop, rating, Fix Match dialog & Glisse CinemaPlayer!
    const dkCard = page
      .locator('[data-cinema-card="true"]')
      .filter({ hasText: '蝙蝠侠：黑暗骑士' });
    await dkCard.locator('img.cinema-poster-img').waitFor();
    await page.waitForFunction(() => {
      const img = document.querySelector(
        '[data-cinema-card="true"] img.cinema-poster-img',
      );
      return (
        img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0
      );
    });
    await dkCard.locator('.cinema-card-trigger').click();
    await page
      .getByRole('heading', { name: '蝙蝠侠：黑暗骑士', level: 1 })
      .waitFor();
    await page.locator('.cinema-hero-backdrop').waitFor();
    if (width === 1440) {
      await page.getByRole('button', { name: 'Fix Match' }).click();
      await page.getByRole('heading', { name: 'Fix Metadata Match' }).waitFor();
      await page.waitForTimeout(280);
      await checkLayout(page, 'cinema-fix-match', width);
      await page.keyboard.press('Escape');
      await page
        .getByRole('heading', { name: 'Fix Metadata Match' })
        .waitFor({ state: 'hidden' });
    }
    await page
      .getByRole('button', { name: 'Play', exact: true })
      .first()
      .click();
    await page.locator('[data-cinema-player="true"]').waitFor();
    await page.locator('video[data-glisse-backdrop]').waitFor();
    await page.waitForTimeout(550);
    if (width === 1440) {
      await page.getByRole('button', { name: 'Stream stats' }).click();
      await page.locator('.cp-stats-card').waitFor();
    }
    await checkLayout(page, 'cinema-player', width);
    await page.getByRole('button', { name: 'Close player' }).click();
    await page
      .locator('[data-cinema-player="true"]')
      .waitFor({ state: 'hidden' });

    if (width === 1440) {
      // Return to Cinema hub then switch to TV library via in-page ModuleBar -> open Friends -> verify Season 1 & Season 2 tabs + MKV HLS remux playback
      await page
        .getByRole('button', { name: /Cinema/ })
        .first()
        .click();
      await page.getByRole('tab', { name: /TV/ }).first().click();
      await page.getByRole('heading', { name: 'TV', level: 1 }).waitFor();
      await page
        .locator('[data-cinema-card="true"]')
        .filter({ hasText: '老友记' })
        .locator('.cinema-card-trigger')
        .click();
      await page.getByRole('heading', { name: '老友记', level: 1 }).waitFor();
      await page.getByRole('tab', { name: /Season 1/ }).waitFor();
      await page.getByRole('tab', { name: /Season 2/ }).waitFor();
      await page.waitForTimeout(260);
      await checkLayout(page, 'cinema-tv-detail', width);

      // Launch MKV TV episode in Glisse CinemaPlayer -> verifies HLS-fMP4 zero-copy remux + Episodes sheet!
      await page
        .getByRole('button', { name: 'Play', exact: true })
        .first()
        .click();
      await page.locator('[data-cinema-player="true"]').waitFor();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-cinema-player="true"]');
          const mode = el?.getAttribute('data-playback-mode');
          const v = el?.querySelector('video');
          return (
            mode &&
            mode !== 'loading' &&
            v instanceof HTMLVideoElement &&
            v.readyState >= 2
          );
        },
        undefined,
        { timeout: 12000 },
      );
      await checkLayout(page, 'cinema-player-hls', width);
      await page.getByRole('button', { name: 'Close player' }).click();
      await page
        .locator('[data-cinema-player="true"]')
        .waitFor({ state: 'hidden' });
    }

    // Verify independent Moments module: default Waterfall + Live Photo/RAW Stage + Events Grid + Event Detail
    if (width >= 768) {
      await page
        .getByRole('button', { name: /Moments/ })
        .first()
        .click();
    } else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /Moments/ })
        .click();
    }
    await page
      .getByRole('heading', { name: 'Photo Timeline', level: 1 })
      .waitFor();
    await page.locator('.timeline-tile').first().waitFor();
    await page.waitForFunction(
      () => {
        const imgs = [
          ...document.querySelectorAll('.timeline-tile img.natural-photo'),
        ];
        return (
          imgs.length >= 3 &&
          imgs.every((img) => img.complete && img.naturalWidth > 0)
        );
      },
      undefined,
      { timeout: 10000 },
    );
    const tlBadges = await page.evaluate(() =>
      [...document.querySelectorAll('.timeline-tile .tl-badge')].map((el) =>
        el.textContent?.trim(),
      ),
    );
    assert.ok(
      tlBadges.some((b) => b?.includes('LIVE')),
      `${width} Timeline waterfall should show LIVE badge`,
    );
    assert.ok(
      tlBadges.some((b) => b?.includes('CR3')),
      `${width} Timeline waterfall should show CR3 RAW badge`,
    );
    await checkLayout(page, 'timeline-waterfall', width);

    // Open Live Photo in Folio Stage and verify LIVE toggle + CR3 download controls
    if (width === 1440) {
      await page
        .getByRole('button', { name: 'Open IMG_0001.JPG' })
        .first()
        .click();
      await page.getByRole('dialog', { name: 'Image viewer' }).waitFor();
      await page
        .getByRole('button', { name: 'Play Live Photo motion' })
        .waitFor();
      await page.getByRole('link', { name: 'Download CR3 original' }).waitFor();
      await checkLayout(page, 'timeline-stage-live', width);
      await page.keyboard.press('Escape');
      await page
        .getByRole('dialog', { name: 'Image viewer' })
        .waitFor({ state: 'hidden' });
    }

    // Switch to Events Grid view -> Year-grouped event cover cards -> drill into City Museum event waterfall
    await page.getByRole('button', { name: 'Events', exact: true }).click();
    await page.locator('.timeline-event-card').first().waitFor();
    await checkLayout(page, 'timeline-grid', width);

    await page
      .locator('.timeline-event-card')
      .filter({ hasText: 'City Museum' })
      .locator('.card-media')
      .click();
    await page
      .getByRole('heading', { name: 'City Museum', level: 1 })
      .waitFor();
    await page.locator('.timeline-tile').first().waitFor();
    await page.waitForFunction(
      () => {
        const imgs = [
          ...document.querySelectorAll('.timeline-tile img.natural-photo'),
        ];
        return (
          imgs.length >= 2 &&
          imgs.every((img) => img.complete && img.naturalWidth > 0)
        );
      },
      undefined,
      { timeout: 10000 },
    );
    await page.waitForTimeout(300);
    await checkLayout(page, 'timeline-event', width);

    // Verify Knowledge modules (Books, Courses, Radio) headers, grids, detail heroes, and mobile ergonomics
    const navModule = async (pattern) => {
      if (width >= 768) {
        await page.getByRole('button', { name: pattern }).first().click();
      } else {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await page
          .getByRole('dialog')
          .getByRole('button', { name: pattern })
          .click();
      }
    };

    const verifyCompactHeader = async (label, expectCategoryRail = false) => {
      const m = await page.evaluate(() => {
        const filters = document.querySelector('.filters-row');
        const alpha = document.querySelector('.alphabet');
        const rail = document.querySelector('.timeline-year-rail');
        return {
          filtersHeight: filters?.getBoundingClientRect().height ?? 0,
          alphaHeight: alpha?.getBoundingClientRect().height ?? 0,
          railHeight: rail?.getBoundingClientRect().height ?? 0,
          skeletons: document.querySelectorAll('.skeleton-grid').length,
        };
      });
      assert.equal(
        m.skeletons,
        0,
        `${width} ${label} must finish loading without stuck skeleton`,
      );
      assert.ok(
        m.filtersHeight > 0 && m.filtersHeight <= 44,
        `${width} ${label} filters must stay single-line (got ${m.filtersHeight}px)`,
      );
      assert.ok(
        m.alphaHeight > 0 && m.alphaHeight <= 42,
        `${width} ${label} A-Z bar must stay single-line (got ${m.alphaHeight}px)`,
      );
      if (expectCategoryRail) {
        assert.ok(
          m.railHeight > 0 && m.railHeight <= 42,
          `${width} ${label} category rail must stay single-line (got ${m.railHeight}px)`,
        );
      }
    };

    // 1. Books module: direct click-to-read stage reader + Info sidebar metadata + EPUB/PDF
    await navModule(/^Books\b/);
    await page.getByRole('heading', { name: 'Books', level: 1 }).waitFor();
    await page.locator('.book-card').first().waitFor({ timeout: 6000 });
    await page.waitForFunction(() => {
      const imgs = [
        ...document.querySelectorAll('.book-cover img.book-cover-img'),
      ];
      return (
        imgs.length >= 1 &&
        imgs.every(
          (img) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0 &&
            img.classList.contains('loaded'),
        )
      );
    });
    const booksPerf = await page.evaluate(() => {
      const pills = [
        ...document.querySelectorAll('.book-format-pill, .book-vols-pill'),
      ];
      const imgs = [
        ...document.querySelectorAll('.book-cover img.book-cover-img'),
      ];
      return {
        blurredPills: pills.filter((el) => {
          const cs = getComputedStyle(el);
          const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
          return bf !== 'none';
        }).length,
        thumbUrlsOk: imgs.every((img) =>
          (img.getAttribute('src') || '').includes('w=560'),
        ),
      };
    });
    assert.equal(
      booksPerf.blurredPills,
      0,
      `${width} book cover pills must not use per-card backdrop-filter (causes GPU coil whine/flicker)`,
    );
    assert.equal(
      booksPerf.thumbUrlsOk,
      true,
      `${width} book card covers must request downscaled w=560 thumbnails`,
    );
    await verifyCompactHeader('books', true);
    await checkLayout(page, 'books', width);
    await page
      .locator('.book-card')
      .filter({ hasText: 'Ancient Rome' })
      .locator('.book-card-media')
      .click();

    // Direct open into unified Folio Stage EPUB reader (no intermediate modal!)
    await page.locator('.folio-stage.reader').waitFor({ timeout: 10000 });
    await page
      .locator('.folio-stage.reader .fs-epub-host.ready')
      .waitFor({ timeout: 10000 });

    // Verify EPUB reading container fills vertical viewport (> 70% height), clears topbar, & dock has clean inset
    const epubGeometry = await page.evaluate(() => {
      const host = document.querySelector('.folio-stage.reader .fs-epub-host');
      const view = host?.querySelector('foliate-view');
      const iframe =
        view?.renderer?.getContents?.()[0]?.doc?.defaultView?.frameElement;
      const topbar = document.querySelector('.folio-stage.reader .fs-topbar');
      const dock = document.querySelector(
        '.folio-stage.reader .fs-reader-dock',
      );
      const pill = document.querySelector(
        '.folio-stage.reader .fs-reader-dock .fs-time-pill',
      );
      const hr = host?.getBoundingClientRect();
      const ir = iframe?.getBoundingClientRect();
      const tr = topbar?.getBoundingClientRect();
      const dr = dock?.getBoundingClientRect();
      const pr = pill?.getBoundingClientRect();
      return {
        hostH: hr?.height ?? 0,
        iframeH: ir?.height ?? 0,
        iframeTop: ir?.top ?? 0,
        topbarBottom: tr?.bottom ?? 0,
        marginAttr: view?.renderer?.getAttribute('margin') ?? '',
        dockLeftInset: dr && pr ? Math.round(pr.left - dr.left) : 0,
        dockTopInset: dr && pr ? Math.round(pr.top - dr.top) : 0,
      };
    });
    assert.ok(
      epubGeometry.marginAttr.endsWith('px') &&
        epubGeometry.hostH > 0 &&
        epubGeometry.iframeH >= epubGeometry.hostH * 0.7 &&
        epubGeometry.iframeTop >= epubGeometry.topbarBottom - 4,
      `${width} EPUB content iframe must fill viewport height and clear topbar (got ${JSON.stringify(epubGeometry)})`,
    );
    assert.ok(
      epubGeometry.dockLeftInset >= 20 && epubGeometry.dockTopInset >= 10,
      `${width} Reader dock rail pill must keep comfortable inset inside rounded pill (got ${JSON.stringify(epubGeometry)})`,
    );
    await page
      .locator('.folio-stage.reader')
      .getByRole('button', { name: 'Book info' })
      .click();
    await page.locator('.folio-stage.reader .fs-sheet').waitFor();
    await page
      .locator('.folio-stage.reader .fs-reader-info')
      .waitFor({ timeout: 5000 });
    await checkLayout(page, 'book-reader-info', width);
    await page
      .locator('.folio-stage.reader .fs-sheet')
      .getByRole('button', { name: 'Contents' })
      .click();
    await page
      .locator('.folio-stage.reader .fs-toc-btn', {
        hasText: 'Chapter 2: Empire',
      })
      .click();
    await page
      .locator('.folio-stage.reader')
      .getByRole('button', { name: 'Typography and display' })
      .click();
    await page
      .locator('.folio-stage.reader .fs-menu')
      .getByRole('button', { name: 'Night' })
      .click();
    assert.ok(
      await page.locator('.folio-stage.reader.reader-theme-dark').isVisible(),
      `${width} EPUB reader switches to Night theme`,
    );
    await page
      .locator('.folio-stage.reader .fs-menu')
      .getByRole('button', { name: 'Paper' })
      .click();
    await page
      .locator('.folio-stage.reader')
      .getByRole('button', { name: 'Close reader' })
      .click();
    await page
      .locator('.folio-stage.reader')
      .waitFor({ state: 'hidden', timeout: 6000 });

    // Launch unified Folio Stage PDF reader directly on desktop viewport
    if (width >= 1024) {
      await page
        .locator('.book-card')
        .filter({ hasText: 'Quantum Primer' })
        .locator('.book-card-media')
        .click();
      await page.locator('.folio-stage.reader').waitFor({ timeout: 10000 });
      await page
        .locator(
          '.folio-stage.reader [data-reader-engine="pdf"] canvas.fs-pdf-canvas',
        )
        .first()
        .waitFor({ timeout: 12000 });
      const canvasSize = await page.evaluate(() => {
        const c = document.querySelector(
          '.folio-stage.reader canvas.fs-pdf-canvas',
        );
        return c ? { w: c.width, h: c.height } : null;
      });
      assert.ok(
        canvasSize && canvasSize.w > 100 && canvasSize.h > 100,
        `${width} PDF reader rendered crisp canvas (${JSON.stringify(canvasSize)})`,
      );
      await page
        .locator('.folio-stage.reader')
        .getByRole('button', { name: 'Close reader' })
        .click();
      await page
        .locator('.folio-stage.reader')
        .waitFor({ state: 'hidden', timeout: 6000 });
    }

    // 2. Courses module: grid + 2-chapter CourseTitleView hero & lesson cards
    await navModule(/^Courses\b/);
    await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
    await page.locator('[data-cinema-card="true"]').first().waitFor({
      timeout: 6000,
    });
    await verifyCompactHeader('courses');
    await checkLayout(page, 'courses', width);
    await page
      .locator('[data-cinema-card="true"]')
      .filter({ hasText: 'Video Editing Workshop' })
      .locator('.cinema-card-trigger')
      .click();
    await page
      .getByRole('heading', { name: 'Video Editing Workshop', level: 1 })
      .waitFor();
    await page.locator('.cinema-ep-card').first().waitFor();
    const courseHeroPosterW = await page.evaluate(
      () =>
        document
          .querySelector('.cinema-hero-poster-col')
          ?.getBoundingClientRect().width ?? 0,
    );
    assert.ok(
      courseHeroPosterW > 120 && courseHeroPosterW <= 240,
      `${width} Course hero poster must stay bounded (got ${courseHeroPosterW}px)`,
    );
    await checkLayout(page, 'course-detail', width);

    // 3. Radio module: grid + RadioTitleView episodes + persistent MiniAudioPlayer
    await navModule(/^Radio\b/);
    await page.getByRole('heading', { name: 'Radio', level: 1 }).waitFor();
    await page.locator('[data-cinema-card="true"]').first().waitFor({
      timeout: 6000,
    });
    await verifyCompactHeader('radio');
    await checkLayout(page, 'radio', width);
    await page
      .locator('[data-cinema-card="true"]')
      .filter({ hasText: 'Classic Reading Club' })
      .locator('.cinema-card-trigger')
      .click();
    await page
      .getByRole('heading', { name: 'Classic Reading Club', level: 1 })
      .waitFor();
    await page.locator('.radio-episode-row').first().waitFor();
    await page.locator('.radio-episode-play-btn').first().click();
    await page.locator('[data-testid="mini-audio-player"]').waitFor();
    const radioEpTitleW = await page.evaluate(
      () =>
        document.querySelector('.radio-episode-title')?.getBoundingClientRect()
          .width ?? 0,
    );
    assert.ok(
      radioEpTitleW >= 40,
      `${width} Radio episode title must remain visible alongside badges (got ${radioEpTitleW}px)`,
    );
    await checkLayout(page, 'radio-detail', width);
    await page.getByRole('button', { name: 'Close audio player' }).click();
    await page
      .locator('[data-testid="mini-audio-player"]')
      .waitFor({ state: 'hidden' });

    if (width >= 768) {
      await page.getByRole('button', { name: 'Settings' }).first().click();
    } else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Settings' })
        .click();
    }
    await page.getByRole('heading', { name: 'Settings' }).waitFor();
    await checkLayout(page, 'settings', width);

    assert.deepEqual(
      errors,
      [],
      `${width} console errors: ${errors.join(', ')}`,
    );
    await context.close();
  }

  // R2-06 & R2-08: Delayed cold scan auto-populates archive, and Lightbox stays pinned on 1.png across refresh
  const coldDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cold-'));
  const coldMedia = path.join(coldDir, 'media');
  const coldData = path.join(coldDir, 'data');
  const coldAlbumDir = path.join(
    coldMedia,
    'Studio-Editorial',
    'No.001 Cold Clara',
  );
  await fs.mkdir(coldAlbumDir, { recursive: true });
  await fs.writeFile(path.join(coldAlbumDir, 'cover.png'), fixturePng(64));
  await fs.writeFile(path.join(coldAlbumDir, '1.png'), fixturePng(64));
  const coldServer = await createApp({
    mediaRoot: coldMedia,
    dataDir: coldData,
    dist: path.join(root, 'dist'),
    scanDelay: 400,
    settings: { pinEnabled: false },
  });
  try {
    await new Promise((resolve) => coldServer.listen(0, '127.0.0.1', resolve));
    const coldUrl = `http://127.0.0.1:${coldServer.address().port}`;
    const coldCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'dark',
    });
    const coldPage = await coldCtx.newPage();
    await coldPage.goto(coldUrl);
    await coldPage.getByRole('heading', { name: 'Studio Archive' }).waitFor();
    // Wait for cold scan to finish and populate model cards without manual refresh or reload
    await coldPage
      .locator('.model-card')
      .filter({ hasText: 'Cold Clara' })
      .waitFor({ timeout: 6000 });

    // Open album -> trigger delayed scan after writing 0.png -> open Lightbox on 1.png BEFORE scan finishes
    await coldPage
      .locator('.model-card')
      .filter({ hasText: 'Cold Clara' })
      .locator('.card-media')
      .click();
    await coldPage.locator('.album-card .card-media').first().click();
    await coldPage.locator('.masonry-tile').first().waitFor();
    await fs.writeFile(path.join(coldAlbumDir, '0.png'), fixturePng(32));
    // Trigger Refresh index (takes ~400ms), then immediately open Lightbox on 1.png (image 1)
    await coldPage.getByRole('button', { name: 'Refresh index' }).click();
    await coldPage
      .getByRole('button', { name: 'Open image 1', exact: true })
      .click();
    await coldPage.getByRole('dialog', { name: 'Image viewer' }).waitFor();
    assert.equal(
      await coldPage.locator('.light-photo').getAttribute('alt'),
      '1.png',
    );
    // Once the in-flight scan finishes, album now has 3 images (0.png, 1.png, cover.png) -> counter becomes 2 / 3
    await coldPage.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Album position"]')
          ?.getAttribute('aria-valuetext') === 'Image 2 of 3',
      undefined,
      { timeout: 6000 },
    );
    assert.equal(
      await coldPage.locator('.light-photo').getAttribute('alt'),
      '1.png',
      'Lightbox must stay pinned to 1.png after 0.png insertion',
    );
    // R3-09: Await the matching PUT response before inspecting SQLite
    await Promise.all([
      coldPage.waitForResponse(
        (res) =>
          res.url().includes('/api/curations/like/image/') &&
          res.request().method() === 'PUT' &&
          res.status() === 200,
      ),
      coldPage.keyboard.press('l'),
    ]);
    await coldPage.getByRole('button', { name: 'Unlike image' }).waitFor();
    const likedImgs = coldServer.folio.repo.listCurations('like', 'image');
    assert.equal(likedImgs.items.length, 1);
    assert.equal(likedImgs.items[0].filename, '1.png');
    await coldPage.keyboard.press('Escape');
    await coldPage
      .getByRole('dialog', { name: 'Image viewer' })
      .waitFor({ state: 'hidden' });

    // R3-09: Active SearchView updates live in place when index refreshes with new file
    await coldPage.goto(`${coldUrl}/search?q=Cold%20Clara&type=image`);
    await coldPage.getByRole('heading', { name: 'Search', level: 1 }).waitFor();
    await coldPage.waitForFunction(
      () => document.querySelectorAll('.curated-photo-card').length === 3,
      undefined,
      { timeout: 6000 },
    );
    await fs.writeFile(path.join(coldAlbumDir, '2.png'), fixturePng(32));
    await coldPage.getByRole('button', { name: 'Refresh index' }).click();
    await coldPage.waitForFunction(
      () => document.querySelectorAll('.curated-photo-card').length === 4,
      undefined,
      { timeout: 6000 },
    );

    await coldCtx.close();
  } finally {
    await new Promise((resolve) => coldServer.close(resolve));
    await fs.rm(coldDir, { recursive: true, force: true });
  }

  // Scoped PIN partial-protection + inline PIN unlock + Bookmark note E2E verification
  server.folio.repo.applySettingsPatch({
    pinEnabled: true,
    pin: '0000',
    pinScopes: { domains: ['visual'], seriesIds: [] },
  });
  const scopedCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
  });
  const scopedPage = await scopedCtx.newPage();
  const scopedErrors = [];
  scopedPage.on('pageerror', (e) => scopedErrors.push(e.message));
  try {
    // 1. Fresh unauthenticated visit lands directly on public Movies (no full-screen PIN wall)
    await scopedPage.goto(url);
    await scopedPage
      .getByRole('heading', { name: 'Movies', level: 1 })
      .waitFor();
    await scopedPage
      .locator('[aria-label="Galleries is PIN protected"]')
      .waitFor();
    await scopedPage
      .locator('[aria-label="Settings is PIN protected"]')
      .waitFor();

    // 2. Clicking locked Galleries renders inline PIN card while Sidebar stays interactive
    await scopedPage
      .getByRole('button', { name: /Galleries/ })
      .first()
      .click();
    await scopedPage.getByText(/Unlock Studio Archive/).waitFor();
    await checkLayout(scopedPage, 'scoped-pin-inline', 1440);

    // Switching away from inline PIN gate to public Moments works without unlocking
    await scopedPage
      .getByRole('button', { name: /Moments/ })
      .first()
      .click();
    await scopedPage
      .getByRole('heading', { name: 'Photo Timeline', level: 1 })
      .waitFor();

    // 3. Return to Galleries and unlock inline -> Studio Archive loads immediately
    await scopedPage
      .getByRole('button', { name: /Galleries/ })
      .first()
      .click();
    await scopedPage.getByRole('textbox', { name: 'PIN' }).fill('0000');
    await scopedPage
      .getByRole('button', { name: 'Unlock', exact: true })
      .click();
    await scopedPage
      .getByRole('heading', { name: 'Studio Archive', level: 1 })
      .waitFor();
    await scopedPage.locator('.model-card').first().waitFor();

    // 4. Bookmark Clara Lin + attach a short reminder note -> verify it appears in Bookmarks
    const claraCard = scopedPage
      .locator('.model-card')
      .filter({ hasText: 'Clara Lin' })
      .first();
    await claraCard.getByRole('button', { name: 'Bookmark Clara Lin' }).click();
    await claraCard
      .getByRole('button', { name: 'Add bookmark note for Clara Lin' })
      .click();
    await scopedPage
      .getByPlaceholder('Add a short reminder…')
      .fill('Top portrait pick');
    await Promise.all([
      scopedPage.waitForResponse(
        (res) =>
          res.url().includes('/api/curations/mark/model/') &&
          res.request().method() === 'PUT' &&
          res.status() === 200,
      ),
      scopedPage.getByRole('button', { name: 'Save', exact: true }).click(),
    ]);
    await scopedPage
      .getByRole('button', { name: /Bookmarks/ })
      .first()
      .click();
    await scopedPage
      .getByRole('heading', { name: 'Bookmarks', level: 1 })
      .waitFor();
    await scopedPage.getByText('Top portrait pick').waitFor();
    await checkLayout(scopedPage, 'bookmarks-notes', 1440);

    // 5. Settings Access & Privacy card -> Lock now returns to public Movies
    await scopedPage
      .getByRole('button', { name: /Settings/ })
      .first()
      .click();
    await scopedPage.getByText('Access & Privacy').waitFor();
    await scopedPage
      .getByRole('checkbox', { name: 'Protect Galleries' })
      .waitFor();
    await scopedPage.getByRole('button', { name: 'Lock now' }).click();
    await scopedPage
      .getByRole('heading', { name: 'Movies', level: 1 })
      .waitFor();
    assert.deepEqual(
      scopedErrors,
      [],
      `Scoped PIN browser errors: ${scopedErrors.join('; ')}`,
    );
  } finally {
    await scopedCtx.close();
  }

  console.log(JSON.stringify({ screenshots, results }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(fixture, { recursive: true, force: true });
}
