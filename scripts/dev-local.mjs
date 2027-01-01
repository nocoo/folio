import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createApp } from '../server/http/app.mjs';
import { fixturePng } from './icons.mjs';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const fixtureRoot = path.resolve(
  process.env.FOLIO_LOCAL_ROOT || path.join(root, '.local/dev-fixture'),
);
const photoCacheDir = path.resolve(
  process.env.FOLIO_PHOTO_CACHE || path.join(root, '.local/photo-cache'),
);
const mediaRoot = path.join(fixtureRoot, 'media');
const dataDir = path.join(fixtureRoot, 'data');
const markerFile = path.join(fixtureRoot, '.ready-studio-sqlite-v5');
const port = Number(process.env.PORT || 7074);
const host = process.env.HOST || '127.0.0.1';
const shouldReset = process.argv.includes('--reset');
const seedOnly = process.argv.includes('--seed-only');

// Curated free photography IDs from Lorem Picsum with mixed portrait, landscape, and square ratios.
const PHOTO_SPECS = [
  [64, 600, 800],
  [65, 800, 533],
  [91, 600, 800],
  [129, 800, 533],
  [177, 640, 640],
  [219, 600, 800],
  [237, 800, 533],
  [250, 600, 800],
  [274, 840, 500],
  [319, 600, 800],
  [325, 800, 533],
  [331, 640, 640],
  [338, 600, 800],
  [342, 800, 533],
  [349, 600, 800],
  [366, 840, 500],
  [375, 600, 800],
  [399, 800, 533],
  [433, 600, 800],
  [447, 640, 640],
  [453, 800, 533],
  [473, 600, 800],
  [513, 800, 533],
  [531, 600, 800],
  [550, 840, 500],
  [582, 600, 800],
  [602, 800, 533],
  [628, 640, 640],
  [659, 600, 800],
  [669, 800, 533],
  [684, 600, 800],
  [718, 840, 500],
  [766, 600, 800],
  [823, 800, 533],
  [836, 600, 800],
  [883, 640, 640],
];

async function fetchFreePhotos() {
  await fs.mkdir(photoCacheDir, { recursive: true });
  const results = [];
  const queue = [...PHOTO_SPECS];
  const workers = Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const [id, w, h] = queue.shift();
      const cached = path.join(photoCacheDir, `picsum-${id}-${w}x${h}.jpg`);
      try {
        const stat = await fs.stat(cached);
        if (stat.size > 4096) {
          results.push(await fs.readFile(cached));
          continue;
        }
      } catch {
        // Not cached yet.
      }
      try {
        const res = await fetch(`https://picsum.photos/id/${id}/${w}/${h}`, {
          redirect: 'follow',
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 4096) {
            await fs.writeFile(cached, buf);
            results.push(buf);
            continue;
          }
        }
      } catch {
        // Fall through to deterministic placeholder if offline.
      }
    }
  });
  await Promise.all(workers);
  if (!results.length) results.push(fixturePng(120));
  return results;
}

async function createSampleMp4(filePath) {
  try {
    await execFileAsync(process.env.FFMPEG_BIN || 'ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=2:size=480x270:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-movflags',
      '+faststart',
      filePath,
    ]);
  } catch {
    await fs.writeFile(filePath, 'mock-mp4-fallback');
  }
}

async function seedFixture() {
  if (shouldReset) await fs.rm(fixtureRoot, { recursive: true, force: true });
  const exists = await fs
    .access(markerFile)
    .then(() => true)
    .catch(() => false);
  if (exists) return false;

  console.log('Fetching free studio stock photography into local cache…');
  const photoPool = await fetchFreePhotos();
  console.log(`Loaded ${photoPool.length} real stock photographs.`);

  await fs.mkdir(mediaRoot, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  // Enable a second neutral series (Portfolio Series) via DATA_DIR/series.json.
  await fs.writeFile(
    path.join(dataDir, 'series.json'),
    JSON.stringify(
      {
        series: [
          {
            id: 'portfolio',
            name: 'Portfolio Series',
            enabled: true,
            adapter: 'generic',
            sources: [
              { dir: 'Portfolio-A', kind: 'photo', group: 'Series A' },
              { dir: 'Portfolio-B', kind: 'photo', group: 'Series B' },
            ],
            photoPattern: '^No\\.?(?<number>\\d+)\\s*[_ -]?\\s*(?<model>.+)$',
            videoPattern: '^(?<model>.+?)(?:[ _-](?<number>\\d+))?$',
          },
        ],
      },
      null,
      2,
    ),
  );

  const featuredSubjects = [
    {
      name: 'Clara Lin',
      sets: 10,
      group: 'Studio-Editorial',
      base: 2300,
      images: 14,
    },
    {
      name: 'Hannah Park',
      sets: 8,
      group: 'Studio-Editorial',
      base: 2240,
      images: 12,
    },
    {
      name: 'Elena Vance',
      sets: 6,
      group: 'Studio-Portrait',
      base: 1980,
      images: 10,
    },
    {
      name: 'Sora Takahashi',
      sets: 7,
      group: 'Studio-Editorial',
      base: 2150,
      images: 10,
    },
    {
      name: 'Maya Sato',
      sets: 5,
      group: 'Studio-Outdoor',
      base: 1620,
      images: 8,
    },
    {
      name: 'Nora Chen',
      sets: 4,
      group: 'Studio-Portrait',
      base: 1410,
      images: 8,
    },
    {
      name: 'Audrey Bell',
      sets: 5,
      group: 'Studio-Editorial',
      base: 2050,
      images: 8,
    },
    {
      name: 'Grace Wu',
      sets: 4,
      group: 'Studio-Outdoor',
      base: 1120,
      images: 6,
    },
    {
      name: 'Iris Laurent',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1320,
      images: 6,
    },
    {
      name: 'Chloe Kim',
      sets: 4,
      group: 'Studio-Editorial',
      base: 1860,
      images: 8,
    },
    {
      name: '林晚',
      sets: 4,
      group: 'Studio-Outdoor',
      base: 1740,
      images: 8,
    },
    {
      name: '苏瑾',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1510,
      images: 6,
    },
    {
      name: '顾清',
      sets: 3,
      group: 'Studio-Editorial',
      base: 1920,
      images: 6,
    },
    {
      name: '沈念',
      sets: 3,
      group: 'Studio-Outdoor',
      base: 1280,
      images: 6,
    },
    {
      name: 'Alice Zhou',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1480,
      images: 6,
    },
    {
      name: 'Bella Ross',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2010,
      images: 6,
    },
    {
      name: 'Diana Cho',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1770,
      images: 6,
    },
    {
      name: 'Fiona Hale',
      sets: 2,
      group: 'Studio-Outdoor',
      base: 1390,
      images: 5,
    },
    {
      name: 'Julia Reed',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2110,
      images: 5,
    },
    {
      name: 'Kira Sato',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1690,
      images: 5,
    },
    {
      name: 'Luna Park',
      sets: 2,
      group: 'Studio-Outdoor',
      base: 1440,
      images: 5,
    },
    {
      name: 'Olivia Hart',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2190,
      images: 5,
    },
    {
      name: 'Zoe Lin',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1830,
      images: 5,
    },
  ];

  let photoIdx = 0;
  for (const subject of featuredSubjects) {
    for (let s = 0; s < subject.sets; s++) {
      const no = subject.base + s * 3;
      const folder = path.join(
        mediaRoot,
        subject.group,
        `No.${no} ${subject.name}`,
      );
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(
        path.join(folder, 'cover.jpg'),
        photoPool[photoIdx++ % photoPool.length],
      );
      for (let i = 1; i < subject.images; i++) {
        await fs.writeFile(
          path.join(folder, `${String(i).padStart(2, '0')}.jpg`),
          photoPool[(photoIdx + i) % photoPool.length],
        );
      }
    }
  }

  // Special editorial session + Lookbook samplers.
  const specialDir = path.join(
    mediaRoot,
    'Studio-Portrait',
    'Editorial Elena Vance - Daylight Garden',
  );
  await fs.mkdir(specialDir, { recursive: true });
  for (let i = 0; i < 6; i++)
    await fs.writeFile(
      path.join(
        specialDir,
        i === 0 ? 'cover.jpg' : `${String(i).padStart(2, '0')}.jpg`,
      ),
      photoPool[(photoIdx + i) % photoPool.length],
    );

  for (const [date, vol] of [
    ['2024-08-05', '118'],
    ['2025-03-14', '124'],
    ['2026-06-21', '132'],
  ]) {
    const freeDir = path.join(
      mediaRoot,
      'Studio-Lookbook',
      `${date} Lookbook Vol.${vol} 8Pics`,
    );
    await fs.mkdir(freeDir, { recursive: true });
    for (let i = 1; i <= 8; i++)
      await fs.writeFile(
        path.join(freeDir, `${String(i).padStart(2, '0')}.jpg`),
        photoPool[(photoIdx + i) % photoPool.length],
      );
  }

  // Extra studio sessions so total exceeds 100 and exercises pagination UI.
  const extraGroups = ['Studio-Editorial', 'Studio-Portrait', 'Studio-Outdoor'];
  for (let i = 1; i <= 85; i++) {
    const prefix = String.fromCharCode(65 + (i % 26));
    const folder = path.join(
      mediaRoot,
      extraGroups[i % extraGroups.length],
      `No.${300 + i} ${prefix}Session${String(i).padStart(2, '0')}`,
    );
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(
      path.join(folder, 'cover.jpg'),
      photoPool[i % photoPool.length],
    );
    await fs.writeFile(
      path.join(folder, '01.jpg'),
      photoPool[(i + 7) % photoPool.length],
    );
  }

  // Studio films (playable MP4 + WMV fallback).
  const videoDir = path.join(mediaRoot, 'Studio-Film');
  await fs.mkdir(videoDir, { recursive: true });
  const sampleMp4 = path.join(videoDir, 'HD892 Hannah Park.mp4');
  await createSampleMp4(sampleMp4);
  for (const name of [
    'HD901 Clara Lin 4K.mp4',
    'HD902 Clara Lin.mp4',
    'HD624 Audrey Bell 4K.mp4',
    'BTS No.001 Clara Lin.mp4',
  ]) {
    await fs.copyFile(sampleMp4, path.join(videoDir, name));
  }
  await fs.writeFile(
    path.join(videoDir, 'HD1301 Clara Lin.wmv'),
    'mock-wmv-data',
  );
  await fs.writeFile(path.join(videoDir, 'Maya09024.wmv'), 'mock-wmv-data');

  // Second series (Portfolio Series) sessions — overlapping cross-series models + dedicated studies.
  for (const [group, no, name] of [
    ['Portfolio-A', 5102, 'Clara Lin'],
    ['Portfolio-A', 5110, 'Clara Lin'],
    ['Portfolio-A', 5118, 'Hannah Park'],
    ['Portfolio-A', 5126, 'Audrey Bell'],
    ['Portfolio-B', 5134, 'Elena Vance'],
    ['Portfolio-B', 5144, 'Maya Chen'],
    ['Portfolio-B', 5152, 'Series Study 01'],
    ['Portfolio-B', 5162, 'Series Study 02'],
  ]) {
    const dir = path.join(mediaRoot, group, `No.${no} ${name}`);
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < 8; i++)
      await fs.writeFile(
        path.join(
          dir,
          i === 0 ? 'cover.jpg' : `${String(i).padStart(2, '0')}.jpg`,
        ),
        photoPool[(no + i) % photoPool.length],
      );
  }

  await fs.writeFile(markerFile, `${new Date().toISOString()}\n`);
  return true;
}

const seeded = await seedFixture();
if (seedOnly) {
  console.log(`Local fixture ready at ${fixtureRoot} (seeded=${seeded})`);
  process.exit(0);
}

const devEmail = process.env.DEV_USER_EMAIL || 'owner@folio.studio';
const server = await createApp({
  mediaRoot,
  dataDir,
  dist: path.join(root, 'dist'),
  devUser: {
    name:
      process.env.DEV_USER_NAME ||
      (process.env.DEV_USER_EMAIL ? undefined : 'Studio Owner'),
    email: devEmail,
    avatar:
      process.env.DEV_USER_AVATAR ||
      (process.env.DEV_USER_EMAIL
        ? undefined
        : 'https://picsum.photos/id/64/160/160'),
  },
});
server.folio.repo.setSeriesEnabled('portfolio', true);
if (seeded || server.folio.repo.listAlbums().total === 0) {
  await server.folio.refresh();
}
await new Promise((resolve) => server.listen(port, host, resolve));
console.log(
  `Folio local dev listening on http://${host}:${port} (Caddy: https://folio.dev.hexly.ai, fixture: ${fixtureRoot})`,
);
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => server.close(() => process.exit(0)));
