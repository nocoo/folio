import { expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCli } from '../../server/cli/index.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

async function invoke(args, env = {}) {
  const out = [];
  const err = [];
  const code = await runCli(args, {
    env: { ...process.env, ...env },
    stdout: (s) => out.push(s),
    stderr: (s) => err.push(s),
  });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

test('folio CLI manages series, scanning, cross-series models, merge, curations, search and config', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cli-'));
  const media = path.join(temp, 'media');
  const data = path.join(temp, 'data');
  try {
    await fs.mkdir(path.join(media, 'Studio-Editorial', 'No.100 Clara Lin'), {
      recursive: true,
    });
    await fs.mkdir(path.join(media, 'Studio-Editorial', 'No.101 Clara'), {
      recursive: true,
    });
    await fs.mkdir(path.join(media, 'Portfolio-A', 'No.005 Clara Lin'), {
      recursive: true,
    });
    await fs.mkdir(path.join(media, 'Studio-Film'), { recursive: true });
    await fs.writeFile(
      path.join(media, 'Studio-Editorial', 'No.100 Clara Lin', 'cover.png'),
      fixturePng(64),
    );
    await fs.writeFile(
      path.join(media, 'Studio-Editorial', 'No.101 Clara', '01.png'),
      fixturePng(48),
    );
    await fs.writeFile(
      path.join(media, 'Portfolio-A', 'No.005 Clara Lin', '01.png'),
      fixturePng(64),
    );
    await fs.writeFile(
      path.join(media, 'Studio-Film', 'HD100 Clara Lin.mp4'),
      'mp4',
    );

    const common = ['--data-dir', data, '--media-root', media, '--json'];

    // Help & usage errors
    expect((await invoke(['--help'])).code).toBe(0);
    expect((await invoke(['unknown-cmd', ...common])).code).toBe(2);
    expect((await invoke(['series', 'show', 'missing', ...common])).code).toBe(
      3,
    );

    // Enable portfolio & add custom series + source
    expect(
      (await invoke(['series', 'enable', 'portfolio', ...common])).code,
    ).toBe(0);
    const addedSeries = await invoke([
      'series',
      'add',
      'custom',
      '--name',
      'Custom Lab',
      '--adapter',
      'generic',
      '--photo-pattern',
      '^No\\.(?<number>\\d+)\\s+(?<model>.+)$',
      ...common,
    ]);
    expect(addedSeries.code).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'source',
          'add',
          'custom',
          '--dir',
          'Custom-A',
          '--kind',
          'photo',
          '--group',
          'Lab',
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'source',
          'rm',
          'custom',
          '--dir',
          'Custom-A',
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect((await invoke(['series', 'rm', 'custom', ...common])).code).toBe(0);

    // Scan with --dimensions
    const scanRes = await invoke(['scan', '--dimensions', ...common]);
    expect(scanRes.code).toBe(0);
    const scanned = JSON.parse(scanRes.stdout);
    expect(scanned.stats.albums).toBe(3);

    // Models list + cross-series filter
    const crossRes = await invoke([
      'models',
      'list',
      '--cross-series',
      ...common,
    ]);
    expect(crossRes.code).toBe(0);
    const cross = JSON.parse(crossRes.stdout);
    expect(cross.total).toBe(1);
    expect(cross.items[0].name).toBe('Clara Lin');

    // Merge dry-run + real merge + rename + alias
    const dry = await invoke([
      'models',
      'merge',
      'clara',
      'clara lin',
      '--dry-run',
      ...common,
    ]);
    expect(JSON.parse(dry.stdout).albumsMoved).toBe(1);
    const merged = await invoke([
      'models',
      'merge',
      'clara',
      'clara lin',
      ...common,
    ]);
    expect(merged.code).toBe(0);
    expect(JSON.parse(merged.stdout).model.albumCount).toBe(3);

    const renamed = await invoke([
      'models',
      'rename',
      'clara lin',
      'Clara Lin Studio',
      ...common,
    ]);
    expect(JSON.parse(renamed.stdout).name).toBe('Clara Lin Studio');
    expect(
      (
        await invoke([
          'models',
          'alias',
          'add',
          'clara lin',
          'clara-alt',
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      JSON.parse(
        (await invoke(['models', 'alias', 'list', 'clara lin', ...common]))
          .stdout,
      ).some((a) => a.alias === 'clara-alt'),
    ).toBe(true);
    expect(
      (await invoke(['models', 'alias', 'rm', 'clara-alt', ...common])).code,
    ).toBe(0);

    // Albums, videos, images with --abs-path
    const albums = JSON.parse(
      (await invoke(['albums', 'list', '--series', 'studio', ...common]))
        .stdout,
    );
    expect(albums.total).toBe(2);
    const albumDetail = JSON.parse(
      (
        await invoke([
          'albums',
          'show',
          albums.items[0].id,
          '--with-images',
          ...common,
        ])
      ).stdout,
    );
    expect(albumDetail.images[0].width).toBeGreaterThan(0);

    const videos = JSON.parse(
      (await invoke(['videos', 'list', ...common])).stdout,
    );
    expect(videos.total).toBe(1);

    // Like & Mark across entities
    const imgId = albumDetail.images[0].id;
    expect(
      (
        await invoke([
          'like',
          'add',
          'image',
          imgId,
          '--note',
          'favorite frame',
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      (await invoke(['mark', 'add', 'series', 'studio', ...common])).code,
    ).toBe(0);

    const likedImages = JSON.parse(
      (await invoke(['images', 'list', '--liked', '--abs-path', ...common]))
        .stdout,
    );
    expect(likedImages.total).toBe(1);
    const realMedia = await fs.realpath(media);
    expect(likedImages.items[0].absPath.startsWith(realMedia)).toBe(true);

    const likeSummary = JSON.parse(
      (await invoke(['like', 'list', ...common])).stdout,
    );
    expect(likeSummary.likes.image).toBe(1);
    expect(likeSummary.marks.series).toBe(1);

    expect((await invoke(['like', 'rm', 'image', imgId, ...common])).code).toBe(
      0,
    );

    // Global search via CLI
    const searched = JSON.parse(
      (await invoke(['search', 'Clara', ...common])).stdout,
    );
    expect(searched.counts.album).toBe(3);

    // Doctor, config and session clear
    expect((await invoke(['doctor', ...common])).code).toBe(0);
    expect(
      (await invoke(['config', 'set', 'gridColumns', '5', ...common])).code,
    ).toBe(0);
    expect(
      JSON.parse(
        (await invoke(['config', 'get', 'gridColumns', ...common])).stdout,
      ).gridColumns,
    ).toBe(5);
    expect((await invoke(['session', 'clear', ...common])).code).toBe(0);

    // Real Node subprocess check via bin/folio.mjs
    const proc = spawnSync(
      'node',
      [
        path.join(root, 'bin/folio.mjs'),
        'status',
        '--data-dir',
        data,
        '--json',
      ],
      { encoding: 'utf8' },
    );
    expect(proc.status).toBe(0);
    expect(JSON.parse(proc.stdout).stats.albums).toBe(3);

    // #5 Command-scoped --media-root does NOT mutate persisted DB mediaRoot
    const beforeRoot = JSON.parse(
      (
        await invoke([
          'config',
          'get',
          'mediaRoot',
          '--data-dir',
          data,
          '--json',
        ])
      ).stdout,
    ).mediaRoot;
    const altRoot = path.join(temp, 'other-root');
    const statusWithOverride = await invoke([
      'status',
      '--data-dir',
      data,
      '--media-root',
      altRoot,
      '--json',
    ]);
    expect(statusWithOverride.code).toBe(0);
    expect(JSON.parse(statusWithOverride.stdout).mediaRoot).toBe(altRoot);
    const afterRoot = JSON.parse(
      (
        await invoke([
          'config',
          'get',
          'mediaRoot',
          '--data-dir',
          data,
          '--json',
        ])
      ).stdout,
    ).mediaRoot;
    expect(afterRoot).toBe(beforeRoot);

    // #9 CLI config set validates values and revokes sessions on PIN change
    expect(
      (await invoke(['config', 'set', 'gridColumns', '99', ...common])).code,
    ).toBe(2);
    expect(
      (await invoke(['config', 'set', 'pin', '2468', ...common])).code,
    ).toBe(0);

    // #12 Multi-ID like batch rolls back atomically on invalid ID
    const claraModel = JSON.parse(
      (await invoke(['models', 'show', 'clara lin', ...common])).stdout,
    ).model;
    const batchFail = await invoke([
      'like',
      'add',
      'model',
      claraModel.id,
      'nonexistent-id',
      ...common,
    ]);
    expect(batchFail.code).toBe(3);
    expect(
      JSON.parse((await invoke(['like', 'list', ...common])).stdout).likes
        .model,
    ).toBe(0);

    // #13 Strict flag parsing: --prune-orphans=false, unknown flags, --help --json
    expect(
      (await invoke(['doctor', '--prune-orphans=false', ...common])).code,
    ).toBe(0);
    expect((await invoke(['status', '--bogus-flag', ...common])).code).toBe(2);
    expect(
      (
        await invoke([
          'like',
          'add',
          'series',
          'studio',
          '--dry-run',
          ...common,
        ])
      ).code,
    ).toBe(2);
    const jsonHelp = await invoke(['--help', '--json']);
    expect(jsonHelp.code).toBe(0);
    expect(Array.isArray(JSON.parse(jsonHelp.stdout).commands)).toBe(true);

    // R2-04: Spaced boolean, empty scope, and --enabled=false handling
    // Create a real orphan curation by liking an image then deleting its file and scanning
    const tempImgId = albumDetail.images[0].id;
    expect(
      (await invoke(['like', 'add', 'image', tempImgId, ...common])).code,
    ).toBe(0);
    await fs.rm(
      path.join(media, albumDetail.path, albumDetail.images[0].filename),
    );
    expect((await invoke(['scan', ...common])).code).toBe(0);
    expect(
      JSON.parse((await invoke(['doctor', ...common])).stdout).orphanCurations
        .length,
    ).toBe(1);
    // `doctor --prune-orphans false` must exit 2 and MUST NOT prune the orphan!
    const badPrune = await invoke([
      'doctor',
      '--prune-orphans',
      'false',
      ...common,
    ]);
    expect(badPrune.code).toBe(2);
    expect(
      JSON.parse((await invoke(['doctor', ...common])).stdout).orphanCurations
        .length,
    ).toBe(1);
    // `doctor --prune-orphans=false` exits 0 and preserves orphan
    expect(
      (await invoke(['doctor', '--prune-orphans=false', ...common])).code,
    ).toBe(0);
    expect(
      JSON.parse((await invoke(['doctor', ...common])).stdout).orphanCurations
        .length,
    ).toBe(1);
    // `series add --enabled=false` creates a disabled series; combining --enabled & --disabled exits 2
    const disabledAdd = await invoke([
      'series',
      'add',
      'extra',
      '--name',
      'Extra',
      '--enabled=false',
      ...common,
    ]);
    expect(disabledAdd.code).toBe(0);
    expect(JSON.parse(disabledAdd.stdout).enabled).toBe(false);
    expect(
      (
        await invoke([
          'series',
          'add',
          'extra2',
          '--name',
          'Extra2',
          '--enabled=false',
          '--disabled=false',
          ...common,
        ])
      ).code,
    ).toBe(2);
    // `scan --series=` rejects empty scope without creating a scan run
    const lastScanId = JSON.parse((await invoke(['status', ...common])).stdout)
      .stats.lastScan.id;
    const emptyScope = await invoke(['scan', '--series=', ...common]);
    expect(emptyScope.code).toBe(2);
    expect(
      JSON.parse((await invoke(['status', ...common])).stdout).stats.lastScan
        .id,
    ).toBe(lastScanId);

    // R2-03: CLI rejects temporary --media-root mismatch on populated DB (both differing & identical filenames)
    const rogueRoot = path.join(temp, 'rogue-root');
    await fs.mkdir(path.join(rogueRoot, 'Studio-Editorial', 'No.101 Clara'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(rogueRoot, 'Studio-Editorial', 'No.101 Clara', '01.png'),
      fixturePng(32),
    );
    const rogueScan = await invoke([
      'scan',
      '--data-dir',
      data,
      '--media-root',
      rogueRoot,
      '--json',
    ]);
    expect(rogueScan.code).toBe(2);
    const rogueAbs = await invoke([
      'images',
      'list',
      '--abs-path',
      '--data-dir',
      data,
      '--media-root',
      rogueRoot,
      '--json',
    ]);
    expect(rogueAbs.code).toBe(2);

    // R2-13: Setup failures (e.g. --data-dir pointing at regular file) stay inside JSON error contract
    const fileAsDir = path.join(temp, 'not-a-directory');
    await fs.writeFile(fileAsDir, 'regular-file');
    const badDirRes = await invoke([
      'status',
      '--data-dir',
      fileAsDir,
      '--json=true',
    ]);
    expect(badDirRes.code).toBe(1);
    expect(badDirRes.stdout).toBe('');
    expect(JSON.parse(badDirRes.stderr).exitCode).toBe(1);

    const parseErrJson = await invoke(['status', '--bogus', '--json=true']);
    expect(parseErrJson.code).toBe(2);
    expect(parseErrJson.stdout).toBe('');
    expect(JSON.parse(parseErrJson.stderr).exitCode).toBe(2);

    // R3-04: CLI name-only `series add` edit preserves concurrent source & enablement updates
    const { openRepository } = await import('../../server/domain/db.mjs');
    const sideRepo = openRepository(path.join(data, 'folio.db'));
    try {
      const beforeCount = sideRepo.getSeries('studio').sources.length;
      sideRepo.addSeriesSource('studio', {
        dir: 'Studio-Extra',
        kind: 'photo',
        group: 'Extra',
      });
      sideRepo.setSeriesEnabled('studio', false);
      const renameRes = await invoke([
        'series',
        'add',
        'studio',
        '--name',
        'Studio Renamed',
        '--data-dir',
        data,
        '--json',
      ]);
      expect(renameRes.code).toBe(0);
      const updated = JSON.parse(renameRes.stdout);
      expect(updated.name).toBe('Studio Renamed');
      expect(updated.enabled).toBe(false);
      expect(updated.sources.length).toBe(beforeCount + 1);
    } finally {
      sideRepo.close();
    }

    // Cinema CLI workflow: root add/list/rm, series add --domain cinema, titles list/show
    const moviesVol = path.join(temp, 'movies-vol');
    await fs.mkdir(
      path.join(moviesVol, 'movie', '星际穿越 Interstellar (2014) 4K HDR'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(
        moviesVol,
        'movie',
        '星际穿越 Interstellar (2014) 4K HDR',
        'Interstellar.2014.2160p.HDR.mp4',
      ),
      'mp4',
    );
    await fs.writeFile(
      path.join(
        moviesVol,
        'movie',
        '星际穿越 Interstellar (2014) 4K HDR',
        'Interstellar.2014.chs.eng.srt',
      ),
      'sub',
    );
    await fs.mkdir(path.join(moviesVol, 'tv', 'Friends 老友记 (1994)', 'S01'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(
        moviesVol,
        'tv',
        'Friends 老友记 (1994)',
        'S01',
        'Friends.S01E01.1080p.mkv',
      ),
      'mkv',
    );

    const cliCommon = ['--data-dir', data, '--json'];
    expect(
      (
        await invoke([
          'root',
          'add',
          'movies',
          '--name',
          'Cinema Volume',
          '--path',
          moviesVol,
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    const rootsOut = JSON.parse(
      (await invoke(['root', 'list', ...cliCommon])).stdout,
    );
    expect(rootsOut.map((r) => r.id)).toContain('movies');

    expect(
      (
        await invoke([
          'series',
          'add',
          'movies',
          '--name',
          'Movies',
          '--domain',
          'cinema',
          '--preset',
          'movie',
          '--root',
          'movies',
          '--adapter',
          'cinema',
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'source',
          'add',
          'movies',
          '--dir',
          'movie',
          '--kind',
          'cinema_folder',
          '--group',
          'Movies',
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'add',
          'tv',
          '--name',
          'TV',
          '--domain',
          'cinema',
          '--preset',
          'tv',
          '--root',
          'movies',
          '--adapter',
          'cinema',
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'source',
          'add',
          'tv',
          '--dir',
          'tv',
          '--kind',
          'cinema_tv',
          '--group',
          'TV',
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);

    expect(
      (await invoke(['scan', '--series', 'movies', ...cliCommon])).code,
    ).toBe(0);
    expect((await invoke(['scan', '--series', 'tv', ...cliCommon])).code).toBe(
      0,
    );

    const titlesList = JSON.parse(
      (
        await invoke([
          'titles',
          'list',
          '--series',
          'movies',
          '--resolution',
          '4K',
          '--subtitles',
          'bilingual',
          ...cliCommon,
        ])
      ).stdout,
    );
    expect(titlesList.total).toBe(1);
    const titleId = titlesList.items[0].id;
    const titleDetail = JSON.parse(
      (await invoke(['titles', 'show', titleId, ...cliCommon])).stdout,
    );
    expect(titleDetail.title.title).toBe('星际穿越');
    expect(titleDetail.items).toHaveLength(1);

    expect((await invoke(['series', 'rm', 'movies', ...cliCommon])).code).toBe(
      0,
    );
    expect((await invoke(['series', 'rm', 'tv', ...cliCommon])).code).toBe(0);
    expect((await invoke(['root', 'rm', 'movies', ...cliCommon])).code).toBe(0);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('CLI supports Timeline root onboarding, scanning, years/events/assets queries, and curations', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cli-tl-'));
  const tlVol = path.join(temp, 'timeline');
  const data = path.join(temp, 'data');
  try {
    const evDir = path.join(tlVol, '2024', '2024-06-26 Studio Session');
    await fs.mkdir(path.join(evDir, 'raw'), { recursive: true });
    await fs.writeFile(path.join(evDir, 'IMG_0001.JPG'), 'jpg-bytes');
    await fs.writeFile(path.join(evDir, 'IMG_0001.MOV'), 'mov-bytes');
    await fs.writeFile(path.join(evDir, 'raw', 'IMG_0002.CR3'), 'raw-bytes');

    const cliCommon = ['--data-dir', data, '--json'];
    expect(
      (
        await invoke([
          'root',
          'add',
          'timeline',
          '--name',
          'Photo Timeline',
          '--path',
          tlVol,
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'add',
          'timeline',
          '--name',
          'Photo Timeline',
          '--domain',
          'timeline',
          '--root',
          'timeline',
          ...cliCommon,
        ])
      ).code,
    ).toBe(0);
    expect(
      (await invoke(['scan', '--series', 'timeline', ...cliCommon])).code,
    ).toBe(0);

    const yearsOut = JSON.parse(
      (
        await invoke([
          'timeline',
          'years',
          '--series',
          'timeline',
          ...cliCommon,
        ])
      ).stdout,
    );
    expect(yearsOut.totals).toMatchObject({
      years: 1,
      events: 1,
      assets: 2,
      livePhotos: 1,
      rawOnly: 1,
    });

    const eventsOut = JSON.parse(
      (
        await invoke([
          'timeline',
          'events',
          '--series',
          'timeline',
          '--year',
          '2024',
          '--raw-only',
          ...cliCommon,
        ])
      ).stdout,
    );
    expect(eventsOut.total).toBe(1);
    const eventId = eventsOut.items[0].id;

    const eventDetail = JSON.parse(
      (await invoke(['timeline', 'event', eventId, ...cliCommon])).stdout,
    );
    expect(eventDetail.event.title).toBe('Studio Session');

    const assetsOut = JSON.parse(
      (
        await invoke([
          'timeline',
          'assets',
          '--event',
          eventId,
          '--kind',
          'live_photo',
          ...cliCommon,
        ])
      ).stdout,
    );
    expect(assetsOut.total).toBe(1);

    expect(
      (await invoke(['like', 'add', 'timeline_event', eventId, ...cliCommon]))
        .code,
    ).toBe(0);
    expect(
      JSON.parse((await invoke(['doctor', ...cliCommon])).stdout)
        .orphanCurations,
    ).toEqual([]);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
