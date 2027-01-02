import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { DEFAULT_PAGE_SIZE, openRepository } from '../../server/domain/db.mjs';
import { scan } from '../../server/domain/scanner.mjs';

async function createMultiSeriesFixture() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-db-'));
  const media = path.join(temp, 'media');
  const dbPath = path.join(temp, 'data', 'folio.db');
  const repo = openRepository(dbPath, { settings: { mediaRoot: media } });

  // Enable portfolio alongside studio for cross-series testing
  repo.setSeriesEnabled('portfolio', true);

  // Studio-Editorial albums (Clara Lin appears in both studio and portfolio)
  const studioAlbums = [
    ['No.101 Clara Lin', ['cover.jpg', '01.jpg', '02.jpg']],
    ['No.105 Clara Lin', ['01.jpg', '02.jpg']],
    ['No.102 Hannah Park', ['cover.jpg', '01.jpg', '02.jpg', '03.jpg']],
    ['No.103 Clara', ['01.jpg']], // alias candidate to merge into Clara Lin
    ['No.104 Zara Bell', ['01.jpg']],
  ];
  for (const [dir, files] of studioAlbums) {
    const full = path.join(media, 'Studio-Editorial', dir);
    await fs.mkdir(full, { recursive: true });
    for (const f of files) await fs.writeFile(path.join(full, f), f);
  }
  await fs.mkdir(path.join(media, 'Studio-Film'), { recursive: true });
  await fs.writeFile(
    path.join(media, 'Studio-Film', 'HD105 Clara Lin.mp4'),
    'mp4',
  );
  await fs.writeFile(
    path.join(media, 'Studio-Film', 'HD200 VideoOnly.mp4'),
    'mp4',
  );

  // Portfolio-A albums (Clara Lin + Iris Moon)
  const portfolioAlbums = [
    ['No.010 Clara Lin', ['01.jpg', '02.jpg', '03.jpg']],
    ['No.011 Iris Moon', ['cover.jpg', '01.jpg']],
  ];
  for (const [dir, files] of portfolioAlbums) {
    const full = path.join(media, 'Portfolio-A', dir);
    await fs.mkdir(full, { recursive: true });
    for (const f of files) await fs.writeFile(path.join(full, f), f);
  }

  await scan({
    repo,
    mediaRoot: media,
    readDimensions: async () => [600, 800],
  });

  return {
    temp,
    media,
    dbPath,
    repo,
    async cleanup() {
      repo.close();
      await fs.rm(temp, { recursive: true, force: true });
    },
  };
}

test('settings, sessions and series CRUD persist in SQLite', async () => {
  const repo = openRepository(':memory:');
  try {
    expect(repo.getSettings().pin).toBe('0000');
    const updated = repo.updateSettings({ pin: '1234', gridColumns: 5 });
    expect(updated.pin).toBe('1234');
    expect(updated.gridColumns).toBe(5);
    expect(repo.getSetting('gridColumns')).toBe(5);

    repo.createSession('tok-a', 60_000);
    repo.createSession('tok-b', 60_000);
    repo.createSession('tok-expired', -10);
    expect(repo.hasSession('tok-a')).toBe(true);
    expect(repo.hasSession('tok-expired')).toBe(false);
    repo.clearOtherSessions(['tok-a']);
    expect(repo.hasSession('tok-a')).toBe(true);
    expect(repo.hasSession('tok-b')).toBe(false);
    repo.deleteSession('tok-a');
    expect(repo.hasSession('tok-a')).toBe(false);
    repo.createSession('tok-c', 60_000);
    repo.clearAllSessions();
    expect(repo.hasSession('tok-c')).toBe(false);

    const added = repo.upsertSeries({
      id: 'editorial-x',
      name: 'Editorial X',
      adapter: 'generic',
      enabled: true,
      sources: [{ dir: 'EdX', kind: 'photo', group: 'EdX' }],
      photoPattern: '^No\\.(?<number>\\d+)\\s+(?<model>.+)$',
    });
    expect(added.id).toBe('editorial-x');
    repo.addSeriesSource('editorial-x', {
      dir: 'EdX-Film',
      kind: 'video',
      group: 'Film',
    });
    expect(repo.getSeries('editorial-x').sources).toHaveLength(2);
    repo.removeSeriesSource('editorial-x', 'EdX-Film');
    expect(repo.getSeries('editorial-x').sources).toHaveLength(1);
    repo.setSeriesEnabled('editorial-x', false);
    expect(repo.getSeries('editorial-x').enabled).toBe(false);
    expect(repo.deleteSeries('editorial-x')).toEqual({
      deleted: 'editorial-x',
    });
    expect(repo.getSeries('editorial-x')).toBeNull();
    expect(() => repo.setSeriesEnabled('nope', true)).toThrow('not found');
    expect(() => repo.deleteSeries('nope')).toThrow('not found');
    expect(() =>
      repo.addSeriesSource('nope', { dir: 'x', kind: 'photo', group: 'x' }),
    ).toThrow('not found');
    expect(() =>
      repo.addSeriesSource('studio', { dir: 'x', kind: 'bad', group: 'x' }),
    ).toThrow('Invalid source kind');
    expect(() => repo.removeSeriesSource('studio', 'nope')).toThrow(
      'not found',
    );
  } finally {
    repo.close();
  }
});

test('cross-series models, series albums, sorting and pagination work via SQL', async () => {
  const f = await createMultiSeriesFixture();
  try {
    expect(DEFAULT_PAGE_SIZE).toBe(100);

    // Cross-series aggregation: Clara Lin appears in both studio and portfolio
    const cross = f.repo.listModels({ crossSeries: true });
    expect(cross.items).toHaveLength(1);
    expect(cross.items[0].name).toBe('Clara Lin');
    expect(cross.items[0].seriesCount).toBe(2);
    expect(cross.items[0].albumCount).toBe(3);
    expect(cross.items[0].videoCount).toBe(1);
    expect(cross.items[0].imageCount).toBe(8);
    expect(cross.items[0].seriesList.map((s) => s.id)).toEqual([
      'studio',
      'portfolio',
    ]);

    // Per-series model listing scopes counts and cover to that series
    const studioModels = f.repo.listModels({
      seriesId: 'studio',
      sort: 'name',
      order: 'asc',
    });
    const studioClara = studioModels.items.find((m) => m.key === 'clara lin');
    expect(studioClara.albumCount).toBe(2);
    expect(studioClara.imageCount).toBe(5);
    expect(studioModels.items.map((m) => m.name)[0]).toBe('Clara');

    // Sort variants for models
    expect(f.repo.listModels({ sort: 'series' }).items[0].name).toBe(
      'Clara Lin',
    );
    expect(
      f.repo
        .listModels({ sort: 'videos' })
        .items.slice(0, 2)
        .map((m) => m.videoCount),
    ).toEqual([1, 1]);
    expect(f.repo.listModels({ sort: 'images' }).items[0].name).toBe(
      'Clara Lin',
    );
    const bySize = f.repo.listModels({ sort: 'size' });
    expect(bySize.items[0].sizeBytes).toBeGreaterThan(0);
    expect(bySize.items[0].sizeBytes).toBeGreaterThanOrEqual(
      bySize.items[1].sizeBytes,
    );
    const claraAll = f.repo.getModel(cross.items[0].id);
    const claraStudio = f.repo.getModel(cross.items[0].id, {
      seriesId: 'studio',
    });
    expect(claraAll.sizeBytes).toBeGreaterThan(claraStudio.sizeBytes);
    expect(claraStudio.sizeBytes).toBeGreaterThan(0);
    expect(f.repo.stats().sizeBytes).toBeGreaterThanOrEqual(claraAll.sizeBytes);
    const studioSeries = f.repo.getSeries('studio');
    expect(studioSeries.sizeBytes).toBeGreaterThan(0);
    expect(f.repo.listModels({ sort: 'latest' }).items[0].latest).toBe(105);
    expect(f.repo.listModels({ sort: 'first' }).items[0].first).toBe(10);
    expect(f.repo.listModels({ letter: 'H' }).items.map((m) => m.name)).toEqual(
      ['Hannah Park'],
    );
    expect(f.repo.listModels({ kind: 'video' }).total).toBe(2);
    expect(f.repo.listModels({ group: 'Series A' }).total).toBe(2);
    expect(
      f.repo.listModels({ minAlbums: 2 }).items.map((m) => m.name),
    ).toEqual(['Clara Lin']);
    expect(f.repo.listModels({ minAlbums: 1, maxAlbums: 1 }).total).toBe(4);
    expect(
      f.repo
        .listModels({ minAlbums: 0, maxAlbums: 0 })
        .items.map((m) => m.name),
    ).toEqual(['VideoOnly']);
    const fewestFirst = f.repo.listModels({ sort: 'albums', order: 'asc' });
    expect(fewestFirst.items[0].albumCount).toBe(0);
    expect(fewestFirst.items.at(-1).albumCount).toBe(3);
    expect(
      f.repo.listModels({ seriesIds: ['studio', 'portfolio'] }).total,
    ).toBe(6);
    expect(
      f.repo.listModels({
        seriesIds: ['studio', 'portfolio'],
        crossSeries: true,
      }).total,
    ).toBe(1);
    expect(f.repo.listModels({ groups: ['Editorial', 'Series A'] }).total).toBe(
      5,
    );
    expect(
      f.repo.listAlbums({
        seriesIds: ['studio', 'portfolio'],
        groups: ['Editorial', 'Series A'],
      }).total,
    ).toBe(7);
    expect(
      f.repo.listVideos({
        seriesIds: ['studio'],
        groups: ['Film'],
      }).total,
    ).toBe(2);

    // Series album flat listing & sorting
    const byLatest = f.repo.listAlbums({ seriesId: 'studio', sort: 'latest' });
    expect(byLatest.total).toBe(5);
    expect(byLatest.items[0].number).toBe(105);
    const byOldest = f.repo.listAlbums({ seriesId: 'studio', sort: 'oldest' });
    expect(byOldest.items[0].number).toBe(101);
    const byCount = f.repo.listAlbums({ seriesId: 'studio', sort: 'count' });
    expect(byCount.items[0].modelName).toBe('Hannah Park');
    expect(byCount.items[0].count).toBe(4);
    const byModel = f.repo.listAlbums({
      seriesId: 'studio',
      sort: 'model',
      order: 'desc',
    });
    expect(byModel.items[0].modelName).toBe('Zara Bell');
    const byName = f.repo.listAlbums({ seriesId: 'studio', sort: 'name' });
    expect(byName.items[0].title).toBe('No.101 Clara Lin');

    // Pagination slicing
    const page1 = f.repo.listAlbums({
      seriesId: 'studio',
      sort: 'latest',
      page: 1,
      pageSize: 2,
    });
    const page2 = f.repo.listAlbums({
      seriesId: 'studio',
      sort: 'latest',
      page: 2,
      pageSize: 2,
    });
    expect(page1.pages).toBe(3);
    expect(page1.items).toHaveLength(2);
    expect(page2.items).toHaveLength(2);
    expect(page1.items[0].id).not.toBe(page2.items[0].id);

    // Album detail carries cached image dimensions
    const detail = f.repo.getAlbum(byLatest.items[0].id);
    expect(detail.images[0].width).toBe(600);
    expect(detail.images[0].height).toBe(800);
    expect(detail.dimensions[0]).toEqual([600, 800]);
    expect(f.repo.getAlbumImageByIndex(detail.id, 0).filename).toBe('01.jpg');
    f.repo.updateImageDimensions([
      { id: detail.images[0].id, width: 1200, height: 1600 },
    ]);
    expect(f.repo.getImage(detail.images[0].id).width).toBe(1200);
  } finally {
    await f.cleanup();
  }
});

test('model rename, merge with alias + curation migration and incremental rescan preserve invariants', async () => {
  const f = await createMultiSeriesFixture();
  try {
    const claraShort = f.repo.getModel('clara');
    const claraFull = f.repo.getModel('clara lin');
    expect(claraShort.albumCount).toBe(1);
    expect(claraFull.albumCount).toBe(3);

    // Like the source model before merge
    f.repo.setCuration('like', 'model', claraShort.id, 'merge-note');

    // Dry run does not mutate
    const plan = f.repo.mergeModels('clara', 'clara lin', { dryRun: true });
    expect(plan.dryRun).toBe(true);
    expect(plan.albumsMoved).toBe(1);
    expect(plan.curationsMigrated).toEqual(['like']);
    expect(f.repo.getModel('clara').id).toBe(claraShort.id);

    // Execute merge
    const merged = f.repo.mergeModels('clara', 'clara lin');
    expect(merged.model.albumCount).toBe(4);
    expect(merged.model.liked).toBe(true);
    expect(f.repo.resolveModelRow('clara').id).toBe(claraFull.id);

    // Rename locks display name against subsequent rescans
    const renamed = f.repo.renameModel(claraFull.id, 'Clara L.');
    expect(renamed.name).toBe('Clara L.');
    expect(renamed.nameLocked).toBe(true);

    // Alias CRUD
    f.repo.addAlias(claraFull.id, 'CL');
    expect(f.repo.listAliases(claraFull.id).map((a) => a.alias)).toContain(
      'cl',
    );
    expect(f.repo.listAliases().length).toBeGreaterThan(0);

    // Incremental rescan respects alias & name_locked and prunes deleted albums
    await fs.rm(path.join(f.media, 'Studio-Editorial', 'No.104 Zara Bell'), {
      recursive: true,
      force: true,
    });
    const rescan = await scan({ repo: f.repo, mediaRoot: f.media });
    expect(rescan.summary.removedAlbums).toBe(1);
    expect(f.repo.getModel('zara bell')).toBeNull();
    const afterRescan = f.repo.getModel(claraFull.id);
    expect(afterRescan.name).toBe('Clara L.');
    expect(afterRescan.albumCount).toBe(4); // No.103 Clara stayed merged!

    // Remove alias
    expect(f.repo.removeAlias('CL')).toEqual({ removed: 'cl' });
    expect(() => f.repo.removeAlias('missing-alias')).toThrow('not found');
  } finally {
    await f.cleanup();
  }
});

test('all 5 entity curations, global search across all layers and doctor diagnostics work', async () => {
  const f = await createMultiSeriesFixture();
  try {
    const clara = f.repo.getModel('clara lin');
    const album = f.repo.listAlbums({ seriesId: 'studio' }).items[0];
    const video = f.repo.listVideos({ seriesId: 'studio' }).items[0];
    const image = f.repo.getAlbum(album.id).images[0];

    f.repo.setCuration('like', 'series', 'studio');
    f.repo.setCuration('like', 'model', clara.id);
    f.repo.setCuration('like', 'album', album.id);
    f.repo.setCuration('like', 'video', video.id);
    f.repo.setCuration('like', 'image', image.id);
    f.repo.setCuration('mark', 'image', image.id, 'hero shot');

    const summary = f.repo.getCurationSummary();
    expect(summary.likes).toEqual({
      series: 1,
      model: 1,
      album: 1,
      video: 1,
      image: 1,
      title: 0,
      media_item: 0,
      timeline_event: 0,
      timeline_asset: 0,
      book: 0,
      total: 5,
      byDomain: {
        visual: 5,
        cinema: 0,
        timeline: 0,
        books: 0,
        courses: 0,
        radio: 0,
      },
    });
    expect(summary.marks.image).toBe(1);
    expect(summary.marks.total).toBe(1);

    expect(f.repo.listCurations('like', 'series').items[0].id).toBe('studio');
    expect(f.repo.listCurations('like', 'model').items[0].id).toBe(clara.id);
    expect(
      f.repo.listCurations('like', 'model', { sort: 'name' }).items[0].id,
    ).toBe(clara.id);
    expect(f.repo.listCurations('like', 'album').items[0].id).toBe(album.id);
    expect(
      f.repo.listCurations('like', 'album', { sort: 'name' }).items[0].id,
    ).toBe(album.id);
    expect(f.repo.listCurations('like', 'video').items[0].id).toBe(video.id);
    expect(
      f.repo.listCurations('like', 'video', { sort: 'name' }).items[0].id,
    ).toBe(video.id);
    expect(f.repo.listCurations('like', 'image').items[0].id).toBe(image.id);
    expect(f.repo.listCurations('mark', 'image').items[0].note).toBe(
      'hero shot',
    );

    // Validation errors
    expect(() => f.repo.setCuration('star', 'model', clara.id)).toThrow(
      'Invalid curation action',
    );
    expect(() => f.repo.setCuration('like', 'bogus', clara.id)).toThrow(
      'Invalid entity type',
    );
    expect(() => f.repo.setCuration('like', 'album', 'nonexistent')).toThrow(
      'not found',
    );

    // Global search in palette mode matches across all 5 entity layers
    const palette = f.repo.search('Clara', { mode: 'palette', limit: 6 });
    expect(palette.counts.model).toBeGreaterThanOrEqual(1);
    expect(palette.counts.album).toBeGreaterThanOrEqual(3);
    expect(palette.counts.video).toBe(1);
    expect(palette.counts.image).toBeGreaterThanOrEqual(5);

    const seriesHit = f.repo.search('Studio');
    expect(seriesHit.series[0].id).toBe('studio');

    // Alias match in global search
    f.repo.addAlias(clara.id, 'SuperstarAlias');
    const aliasHit = f.repo.search('SuperstarAlias');
    expect(aliasHit.models.map((m) => m.id)).toContain(clara.id);

    // Page mode for single type
    const albumPage = f.repo.search('105', {
      types: ['album'],
      mode: 'page',
      page: 1,
      pageSize: 50,
    });
    expect(albumPage.albums).toHaveLength(1);
    expect(albumPage.pagination.total).toBe(1);

    // Empty query
    expect(f.repo.search('   ').counts.total).toBe(0);

    // Remove curation
    f.repo.removeCuration('like', 'series', 'studio');
    expect(f.repo.getCurationSummary().likes.series).toBe(0);

    // Doctor detects orphan curation and prunes it
    f.repo.db
      .prepare(
        "INSERT INTO curations (entity_type, entity_id, action, created_at) VALUES ('album', 'ghost-id', 'like', ?)",
      )
      .run(Date.now());
    const diag = f.repo.doctor();
    expect(diag.orphanCurations).toHaveLength(1);
    const cleaned = f.repo.doctor({ pruneOrphans: true });
    expect(cleaned.prunedOrphans).toBe(1);
    expect(f.repo.doctor().orphanCurations).toHaveLength(0);

    // Global stats
    const st = f.repo.stats();
    expect(st.series).toBe(2);
    expect(st.albums).toBe(7);
    expect(st.videos).toBe(2);
  } finally {
    await f.cleanup();
  }
});

test('missing storage, out-of-root symlinks, concurrent scan conflict and unchanged rescan are safe', async () => {
  const f = await createMultiSeriesFixture();
  try {
    const clara = f.repo.getModel('clara lin');
    f.repo.renameModel(clara.id, 'Clara Locked');
    f.repo.addAlias(clara.id, 'clara-manual');
    f.repo.setCuration('like', 'model', clara.id, 'keep-me');

    // Unchanged rescan reports 0 updatedAlbums and counts unchangedAlbums
    const noop = await scan({ repo: f.repo, mediaRoot: f.media });
    expect(noop.summary.addedAlbums).toBe(0);
    expect(noop.summary.updatedAlbums).toBe(0);
    expect(noop.summary.unchangedAlbums).toBe(7);

    // Unavailable mediaRoot fails fast without wiping albums or manual models
    await expect(
      scan({ repo: f.repo, mediaRoot: path.join(f.temp, 'unmounted') }),
    ).rejects.toThrow('unavailable');
    expect(f.repo.listAlbums().total).toBe(7);
    expect(f.repo.getModel(clara.id).nameLocked).toBe(true);

    // Missing single source dir preserves its albums instead of deleting them
    const movedDir = path.join(f.temp, 'Portfolio-A-offline');
    await fs.rename(path.join(f.media, 'Portfolio-A'), movedDir);
    await scan({ repo: f.repo, mediaRoot: f.media });
    expect(f.repo.listAlbums({ seriesId: 'portfolio' }).total).toBe(2);
    await fs.rename(movedDir, path.join(f.media, 'Portfolio-A'));

    // Out-of-root symlink inside album dir is ignored by scanner and dimension reader
    const outside = path.join(f.temp, 'secret.jpg');
    await fs.writeFile(outside, 'secret');
    await fs.symlink(
      outside,
      path.join(f.media, 'Studio-Editorial', 'No.105 Clara Lin', '99.jpg'),
    );
    const seenDimPaths = [];
    await scan({
      repo: f.repo,
      mediaRoot: f.media,
      readDimensions: async (p) => {
        seenDimPaths.push(p);
        return [600, 800];
      },
    });
    expect(seenDimPaths.some((p) => p.includes('secret.jpg'))).toBe(false);
    const alb105 = f.repo
      .listAlbums({ seriesId: 'studio' })
      .items.find((a) => a.number === 105);
    expect(
      f.repo.getAlbum(alb105.id).images.some((i) => i.filename === '99.jpg'),
    ).toBe(false);

    // Older concurrent scan is rejected with 409 instead of overwriting newer scan
    const repo2 = openRepository(f.dbPath);
    try {
      let releasePause;
      let hitPause;
      const paused = new Promise((r) => {
        hitPause = r;
      });
      const gate = new Promise((r) => {
        releasePause = r;
      });
      await fs.writeFile(
        path.join(f.media, 'Portfolio-A', 'No.010 Clara Lin', '03b.jpg'),
        '03b',
      );
      const slowScan = scan({
        repo: f.repo,
        mediaRoot: f.media,
        seriesId: 'portfolio',
        readDimensions: async () => {
          hitPause();
          await gate;
          return [600, 800];
        },
      });
      await paused;
      // Add new file and complete newer scan on connection 2
      await fs.writeFile(
        path.join(f.media, 'Portfolio-A', 'No.010 Clara Lin', '04.jpg'),
        '04',
      );
      await scan({
        repo: repo2,
        mediaRoot: f.media,
        seriesId: 'portfolio',
      });
      releasePause();
      await expect(slowScan).rejects.toThrow('superseded');
      const portAlb = f.repo
        .listAlbums({ seriesId: 'portfolio' })
        .items.find((a) => a.number === 10);
      expect(f.repo.getAlbum(portAlb.id).images).toHaveLength(5);
    } finally {
      repo2.close();
    }
  } finally {
    await f.cleanup();
  }
});

test('alias conflicts, batch curations, search accuracy, curation consistency and cross-series covers hold', async () => {
  const f = await createMultiSeriesFixture();
  try {
    const clara = f.repo.getModel('clara lin');

    // #3 Alias & rename reject cross-model hijacking with 409
    expect(() => f.repo.addAlias(clara.id, 'Hannah Park')).toThrow(
      'already belongs',
    );
    expect(() => f.repo.renameModel(clara.id, 'Hannah Park')).toThrow(
      'conflicts with existing model',
    );

    // #4 Merge retains note when both models share same action
    const claraShort = f.repo.getModel('clara');
    f.repo.setCuration('like', 'model', claraShort.id, 'from-source');
    f.repo.setCuration('like', 'model', clara.id, null);
    f.repo.mergeModels(claraShort.id, clara.id);
    const likedModels = f.repo.listCurations('like', 'model');
    expect(likedModels.items[0].note).toBe('from-source');

    // #12 Batch curation rolls back atomically on invalid middle ID
    expect(() =>
      f.repo.setCurationBatch('mark', 'model', [clara.id, 'nonexistent']),
    ).toThrow('not found');
    expect(f.repo.getCurationSummary().marks.model).toBe(0);

    // #10 Invalid series config & unknown/disabled scan target rejected
    expect(() =>
      f.repo.upsertSeries({
        id: 'bad',
        name: 'Bad',
        adapter: 'unknown-adapter',
        sources: [],
      }),
    ).toThrow('adapter');
    await expect(
      scan({ repo: f.repo, mediaRoot: f.media, seriesId: 'missing-series' }),
    ).rejects.toThrow('not found');

    // #19 Bare '#' does not match unrelated records; scoped search respects series
    expect(f.repo.search('#').counts.total).toBe(0);
    expect(f.repo.listModels({ seriesId: 'studio', q: 'No.010' }).total).toBe(
      0,
    );
    expect(
      f.repo.listModels({ seriesId: 'studio', q: 'HD200' }).items[0].name,
    ).toBe('VideoOnly');

    // #20 Series search clamps out-of-range page and rejects invalid type
    const clamped = f.repo.search('Studio', {
      types: ['series'],
      mode: 'page',
      page: 5,
      pageSize: 50,
    });
    expect(clamped.series).toHaveLength(1);
    expect(clamped.pagination.page).toBe(1);
    expect(() => f.repo.search('Studio', { types: ['bogus'] })).toThrow(
      'Invalid search entity type',
    );

    // #21 & #23 Disabling a series hides its curations consistently and refreshes cross-series cover
    const portAlb = f.repo
      .listAlbums({ seriesId: 'portfolio' })
      .items.find((a) => a.number === 10);
    f.repo.setCuration('like', 'album', portAlb.id, 'port-note');
    expect(
      f.repo.listCurations('like', 'album', { sort: 'name' }).items[0].note,
    ).toBe('port-note');
    f.repo.setSeriesEnabled('portfolio', false);
    expect(f.repo.getCurationSummary().likes.album).toBe(0);
    expect(
      f.repo.listCurations('like', 'album', { sort: 'recent' }).total,
    ).toBe(0);
    expect(f.repo.listCurations('like', 'album', { sort: 'name' }).total).toBe(
      0,
    );
    expect(f.repo.getModel(clara.id).cover).not.toBe(portAlb.id);

    // #22 Conditional dimension update ignores mismatched size/mtime
    const studioAlb = f.repo.listAlbums({ seriesId: 'studio' }).items[0];
    const img = f.repo.getAlbum(studioAlb.id).images[0];
    f.repo.updateImageDimensions([
      { id: img.id, width: 999, height: 999, sizeBytes: -1, mtimeMs: -1 },
    ]);
    expect(f.repo.getImage(img.id).width).toBe(600);
  } finally {
    await f.cleanup();
  }
});

test('partial I/O errors preserve subtrees, source detach/reassign works cleanly, archive identity guards roots, config edits abort stale scans and concurrent upgrades serialize', async () => {
  const f = await createMultiSeriesFixture();
  try {
    // R2-01: EIO at album, image and video levels preserves indexed rows & curations (0 orphans in doctor)
    const studioAlb = f.repo
      .listAlbums({ seriesId: 'studio' })
      .items.find((a) => a.number === 101);
    const likedImg = f.repo.getAlbum(studioAlb.id).images[0];
    const studioVid = f.repo.listVideos({ seriesId: 'studio' }).items[0];
    f.repo.setCuration('like', 'image', likedImg.id);
    f.repo.setCuration('like', 'video', studioVid.id);

    const origReaddir = fs.readdir;
    const origStat = fs.stat;
    try {
      // Album directory readdir EIO
      fs.readdir = async (p, opts) => {
        if (String(p).endsWith('No.101 Clara Lin')) {
          throw Object.assign(new Error('Input/output error'), { code: 'EIO' });
        }
        return origReaddir.call(fs, p, opts);
      };
      const albumIoRes = await scan({
        repo: f.repo,
        mediaRoot: f.media,
        seriesId: 'studio',
      });
      expect(albumIoRes.status).toBe('partial');
      expect(albumIoRes.summary.incomplete).toBe(true);
      expect(albumIoRes.summary.removedAlbums).toBe(0);
      expect(f.repo.getAlbum(studioAlb.id)).not.toBeNull();
      expect(f.repo.getImage(likedImg.id)).not.toBeNull();
      expect(f.repo.doctor().orphanCurations).toEqual([]);
      fs.readdir = origReaddir;

      // Single image stat EIO
      fs.stat = async (p, opts) => {
        if (String(p).endsWith(path.join('No.101 Clara Lin', '01.jpg'))) {
          throw Object.assign(new Error('Input/output error'), { code: 'EIO' });
        }
        return origStat.call(fs, p, opts);
      };
      const imgIoRes = await scan({
        repo: f.repo,
        mediaRoot: f.media,
        seriesId: 'studio',
      });
      expect(imgIoRes.status).toBe('partial');
      expect(imgIoRes.summary.incomplete).toBe(true);
      expect(f.repo.getImage(likedImg.id)).not.toBeNull();
      expect(f.repo.doctor().orphanCurations).toEqual([]);

      // Video stat EIO
      fs.stat = async (p, opts) => {
        if (String(p).endsWith('HD200 VideoOnly.mp4')) {
          throw Object.assign(new Error('Input/output error'), { code: 'EIO' });
        }
        return origStat.call(fs, p, opts);
      };
      const vidIoRes = await scan({
        repo: f.repo,
        mediaRoot: f.media,
        seriesId: 'studio',
      });
      expect(vidIoRes.status).toBe('partial');
      expect(vidIoRes.summary.removedVideos).toBe(0);
      expect(f.repo.getVideo(studioVid.id)).not.toBeNull();
      expect(f.repo.doctor().orphanCurations).toEqual([]);
    } finally {
      fs.readdir = origReaddir;
      fs.stat = origStat;
    }

    // R2-02: Removing a source retires its rows immediately and lets another series claim that directory cleanly
    f.repo.removeSeriesSource('studio', 'Studio-Editorial');
    expect(f.repo.getImage(likedImg.id)).toBeNull();
    expect(
      f.repo
        .listAlbums({ seriesId: 'studio' })
        .items.some((a) => a.path.startsWith('Studio-Editorial/')),
    ).toBe(false);

    // Reassign Studio-Editorial to portfolio -> scans with zero UNIQUE constraint collision
    f.repo.addSeriesSource('portfolio', {
      dir: 'Studio-Editorial',
      kind: 'photo',
      group: 'Editorial',
    });
    const reassignRes = await scan({ repo: f.repo, mediaRoot: f.media });
    expect(reassignRes.status).toBe('ok');
    expect(
      f.repo
        .listAlbums({ seriesId: 'portfolio' })
        .items.some((a) => a.path.startsWith('Studio-Editorial/')),
    ).toBe(true);

    // Reassign back from portfolio to studio (reverse series order!) and also test kind change photo -> video -> photo
    f.repo.removeSeriesSource('portfolio', 'Studio-Editorial');
    f.repo.addSeriesSource('studio', {
      dir: 'Studio-Editorial',
      kind: 'photo',
      group: 'Editorial',
    });
    await scan({ repo: f.repo, mediaRoot: f.media });
    expect(
      f.repo
        .listAlbums({ seriesId: 'studio' })
        .items.some((a) => a.path.startsWith('Studio-Editorial/')),
    ).toBe(true);
    // Changing kind from photo to video retires stale album rows cleanly
    f.repo.addSeriesSource('studio', {
      dir: 'Studio-Editorial',
      kind: 'video',
      group: 'Editorial',
    });
    expect(
      f.repo
        .listAlbums({ seriesId: 'studio' })
        .items.some((a) => a.path.startsWith('Studio-Editorial/')),
    ).toBe(false);
    // Restore photo kind and rescan
    f.repo.addSeriesSource('studio', {
      dir: 'Studio-Editorial',
      kind: 'photo',
      group: 'Editorial',
    });
    await scan({ repo: f.repo, mediaRoot: f.media });

    // R2-05: Mid-scan config mutation through a second connection aborts stale scan with 409
    const repo2 = openRepository(f.dbPath);
    try {
      await fs.writeFile(
        path.join(f.media, 'Portfolio-A', 'No.010 Clara Lin', '04-r2.jpg'),
        '04',
      );
      let releasePause;
      const gate = new Promise((resolve) => {
        releasePause = resolve;
      });
      let hitPause;
      const paused = new Promise((resolve) => {
        hitPause = resolve;
      });
      const cfgScan = scan({
        repo: f.repo,
        mediaRoot: f.media,
        seriesId: 'portfolio',
        readDimensions: async () => {
          hitPause();
          await gate;
          return [600, 800];
        },
      });
      await paused;
      repo2.addSeriesSource('portfolio', {
        dir: 'Portfolio-A',
        kind: 'photo',
        group: 'RenamedGroup',
      });
      releasePause();
      await expect(cfgScan).rejects.toThrow('superseded');
      // Fresh scan commits the updated group cleanly
      await scan({ repo: f.repo, mediaRoot: f.media, seriesId: 'portfolio' });
      expect(f.repo.listAlbums({ seriesId: 'portfolio' }).items[0].group).toBe(
        'RenamedGroup',
      );
    } finally {
      repo2.close();
    }

    // R2-03: Archive root binding rejects mismatched temporary scan roots (both differing & identical relative paths)
    const altRootDiff = path.join(f.temp, 'alt-root-diff');
    await fs.mkdir(path.join(altRootDiff, 'Studio-Editorial', 'No.999 Bob'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(altRootDiff, 'Studio-Editorial', 'No.999 Bob', '01.jpg'),
      'bob',
    );
    await expect(
      scan({ repo: f.repo, mediaRoot: altRootDiff }),
    ).rejects.toThrow('does not match indexed archive root');
    // Original archive intact
    expect(f.repo.getModel('clara lin')).not.toBeNull();
    expect(f.repo.getModel('bob')).toBeNull();

    const altRootSameName = path.join(f.temp, 'alt-root-same');
    await fs.mkdir(
      path.join(altRootSameName, 'Studio-Editorial', 'No.101 Clara Lin'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(
        altRootSameName,
        'Studio-Editorial',
        'No.101 Clara Lin',
        '01.jpg',
      ),
      'impostor-bytes',
    );
    await expect(
      scan({ repo: f.repo, mediaRoot: altRootSameName }),
    ).rejects.toThrow('does not match indexed archive root');

    // Verified alternate mount via matching read-only .folio-archive-id succeeds and keeps primary indexed_root
    await fs.writeFile(
      path.join(f.media, '.folio-archive-id'),
      'archive-uuid-1\n',
    );
    await scan({ repo: f.repo, mediaRoot: f.media });
    const primaryIndexed = f.repo.getMeta('indexed_root');
    await fs.writeFile(
      path.join(altRootSameName, '.folio-archive-id'),
      'archive-uuid-1\n',
    );
    const altMountRes = await scan({
      repo: f.repo,
      mediaRoot: altRootSameName,
    });
    expect(altMountRes.status).toBe('ok');
    expect(f.repo.getMeta('indexed_root')).toBe(primaryIndexed);

    // Explicit archive root switch via settings:
    // R3-02: Scoped scan MUST be rejected when switching archive root
    const markedAlbBeforeSwitch = f.repo
      .listAlbums({ seriesId: 'studio' })
      .items.find((a) => a.number === 101);
    const markedImgBeforeSwitch = f.repo.getAlbum(markedAlbBeforeSwitch.id)
      .images[0];
    f.repo.setCuration('mark', 'image', markedImgBeforeSwitch.id);
    // Add colliding relative filename into altRootDiff so we prove curations do NOT transfer across archives
    await fs.mkdir(
      path.join(altRootDiff, 'Studio-Editorial', 'No.101 Clara Lin'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(altRootDiff, 'Studio-Editorial', 'No.101 Clara Lin', '01.jpg'),
      'different-archive-bytes',
    );
    await fs.writeFile(
      path.join(altRootDiff, '.folio-archive-id'),
      'archive-uuid-2\n',
    );

    f.repo.updateSettings({ mediaRoot: altRootDiff });
    await expect(
      scan({ repo: f.repo, mediaRoot: altRootDiff, seriesId: 'studio' }),
    ).rejects.toThrow('Cannot switch archive root with a scoped scan');
    // Previous archive (including portfolio Iris Moon) stays intact before full switch
    expect(f.repo.getModel('iris moon')).not.toBeNull();

    // Full scan atomically replaces archive A with archive B (clears Carol/Iris and does NOT inherit A's Mark)
    const switchedRes = await scan({ repo: f.repo, mediaRoot: altRootDiff });
    expect(switchedRes.status).toBe('ok');
    expect(f.repo.getMeta('indexed_root')).toBe(await fs.realpath(altRootDiff));
    expect(f.repo.getModel('bob')).not.toBeNull();
    expect(f.repo.getModel('iris moon')).toBeNull();
    expect(f.repo.getCurationSummary().marks.total).toBe(0);

    // R3-02: In-place .folio-archive-id swap at the exact same path is rejected with 409
    await fs.writeFile(
      path.join(altRootDiff, '.folio-archive-id'),
      'archive-uuid-tampered\n',
    );
    await expect(
      scan({ repo: f.repo, mediaRoot: altRootDiff }),
    ).rejects.toThrow('Archive identity mismatch');
    await fs.writeFile(
      path.join(altRootDiff, '.folio-archive-id'),
      'archive-uuid-2\n',
    );

    // R3-06: Deleting a liked image and rescanning advances curation_revision alongside count drop
    const bobAlb = f.repo
      .listAlbums({ seriesId: 'studio' })
      .items.find((a) => a.number === 999);
    const bobImg = f.repo.getAlbum(bobAlb.id).images[0];
    f.repo.setCuration('like', 'image', bobImg.id);
    const beforeDeleteSummary = f.repo.getCurationSummary();
    expect(beforeDeleteSummary.likes.image).toBe(1);
    await fs.rm(path.join(altRootDiff, 'Studio-Editorial', 'No.999 Bob'), {
      recursive: true,
      force: true,
    });
    await scan({ repo: f.repo, mediaRoot: altRootDiff, seriesId: 'studio' });
    const afterDeleteSummary = f.repo.getCurationSummary();
    expect(afterDeleteSummary.likes.image).toBe(0);
    expect(afterDeleteSummary.revision).toBeGreaterThan(
      beforeDeleteSummary.revision,
    );

    // R3-03: Deleting and recreating a series mid-scan is rejected via config_revision even if scan_gen resets to 0
    const repoDel = openRepository(f.dbPath);
    try {
      await fs.writeFile(
        path.join(
          altRootDiff,
          'Studio-Editorial',
          'No.101 Clara Lin',
          '02-r3.jpg',
        ),
        '02',
      );
      let releaseDel;
      const delGate = new Promise((resolve) => {
        releaseDel = resolve;
      });
      let hitDel;
      const delPaused = new Promise((resolve) => {
        hitDel = resolve;
      });
      const staleDelScan = scan({
        repo: f.repo,
        mediaRoot: altRootDiff,
        seriesId: 'studio',
        readDimensions: async () => {
          hitDel();
          await delGate;
          return [600, 800];
        },
      });
      await delPaused;
      repoDel.deleteSeries('studio');
      repoDel.upsertSeries({
        id: 'studio',
        name: 'Studio Empty Replacement',
        adapter: 'generic',
        enabled: true,
        sources: [],
      });
      releaseDel();
      await expect(staleDelScan).rejects.toThrow('superseded');
      expect(f.repo.listAlbums({ seriesId: 'studio' }).total).toBe(0);
    } finally {
      repoDel.close();
    }

    // R3-01: Upgraded populated legacy DB without indexed_root rejects conflicting --media-root override
    const upgradedDir = path.join(f.temp, 'upgraded-legacy');
    const upgradedMediaA = path.join(upgradedDir, 'root-a');
    const upgradedMediaB = path.join(upgradedDir, 'root-b');
    await fs.mkdir(
      path.join(upgradedMediaA, 'Studio-Editorial', 'No.001 Alice'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(upgradedMediaA, 'Studio-Editorial', 'No.001 Alice', '01.jpg'),
      'alice',
    );
    await fs.mkdir(
      path.join(upgradedMediaB, 'Studio-Editorial', 'No.002 Bob'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(upgradedMediaB, 'Studio-Editorial', 'No.002 Bob', '01.jpg'),
      'bob',
    );
    const upgradedDbPath = path.join(upgradedDir, 'folio.db');
    const upgradedRepo = openRepository(upgradedDbPath, {
      settings: { mediaRoot: upgradedMediaA },
    });
    try {
      await scan({ repo: upgradedRepo, mediaRoot: upgradedMediaA });
      // Simulate pre-indexed_root legacy database by removing archive_meta rows
      upgradedRepo.db.exec('DELETE FROM archive_meta;');
      await expect(
        scan({ repo: upgradedRepo, mediaRoot: upgradedMediaB }),
      ).rejects.toThrow('does not match configured archive root');
      expect(upgradedRepo.getModel('alice')).not.toBeNull();
      expect(upgradedRepo.getModel('bob')).toBeNull();
    } finally {
      upgradedRepo.close();
    }

    // R2-14 & R3-09: Six independent Node processes opening one pre-upgrade DB simultaneously serialize cleanly
    const legacyDbPath = path.join(f.temp, 'legacy-upgrade.db');
    const { DatabaseSync } = await import('node:sqlite');
    const { spawn } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const dbModuleUrl = new URL('../../server/domain/db.mjs', import.meta.url)
      .href;
    const rawDb = new DatabaseSync(legacyDbPath);
    rawDb.exec(`
      CREATE TABLE series (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, adapter TEXT NOT NULL DEFAULT 'generic',
        enabled INTEGER NOT NULL DEFAULT 1, photo_pattern TEXT, video_pattern TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE albums (
        id TEXT PRIMARY KEY, series_id TEXT NOT NULL, model_id TEXT NOT NULL,
        group_name TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL,
        issue_number INTEGER, release_date TEXT, is_free INTEGER NOT NULL DEFAULT 0,
        rel_path TEXT NOT NULL UNIQUE, cover_image_id TEXT, cover_index INTEGER NOT NULL DEFAULT 0,
        image_count INTEGER NOT NULL DEFAULT 0, present INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE videos (
        id TEXT PRIMARY KEY, series_id TEXT NOT NULL, model_id TEXT NOT NULL,
        group_name TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL,
        issue_number INTEGER, release_date TEXT, rel_path TEXT NOT NULL UNIQUE,
        size_bytes INTEGER, mtime_ms INTEGER, present INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
    `);
    rawDb.close();
    const workerCode = `import { openRepository } from ${JSON.stringify(dbModuleUrl)}; const r = openRepository(${JSON.stringify(legacyDbPath)}); if (r.getSeriesScanGen('studio') !== 0) process.exit(2); r.close();`;
    const runWorker = () =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath === 'bun' ? 'node' : 'node',
          ['--input-type=module', '-e', workerCode],
          {
            cwd: fileURLToPath(new URL('../../', import.meta.url)),
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
        let stderr = '';
        child.stderr.on('data', (d) => {
          stderr += d.toString();
        });
        child.on('error', reject);
        child.on('exit', (code) => resolve({ code, stderr }));
      });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => runWorker()),
    );
    for (const res of results) {
      expect(res.stderr).toBe('');
      expect(res.code).toBe(0);
    }
    const verifyRepo = openRepository(legacyDbPath);
    try {
      const albumCols = verifyRepo.db
        .prepare('PRAGMA table_info(albums)')
        .all()
        .map((c) => c.name);
      expect(albumCols.filter((n) => n === 'source_dir')).toHaveLength(1);
      expect(albumCols.filter((n) => n === 'size_bytes')).toHaveLength(1);
      expect(albumCols.filter((n) => n === 'initial_letter')).toHaveLength(1);
      expect(albumCols.filter((n) => n === 'sort_key')).toHaveLength(1);
    } finally {
      verifyRepo.close();
    }
  } finally {
    await f.cleanup();
  }
});

test('alphabet letter filter and name sorting support Chinese Pinyin interleaved with English', async () => {
  const f = await createMultiSeriesFixture();
  try {
    // Add Chinese-named sets across multiple Pinyin initials (Simplified & Traditional)
    for (const [no, name] of [
      [120, '安妮'],
      [121, '陳美玲'],
      [122, '林晚'],
      [123, '张若曦'],
    ]) {
      const dir = path.join(f.media, 'Studio-Editorial', `No.${no} ${name}`);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'cover.jpg'), Buffer.alloc(128, 1));
    }
    await scan({ repo: f.repo, mediaRoot: f.media });

    // Letter filtering matches Chinese Pinyin initials alongside English
    expect(f.repo.listModels({ letter: 'L' }).items.map((m) => m.name)).toEqual(
      ['林晚'],
    );
    expect(
      f.repo
        .listModels({ letter: 'C', sort: 'name', order: 'asc' })
        .items.map((m) => m.name),
    ).toEqual(['陳美玲', 'Clara', 'Clara Lin']);
    expect(
      f.repo
        .listModels({ letter: 'Z', sort: 'name', order: 'asc' })
        .items.map((m) => m.name),
    ).toEqual(['Zara Bell', '张若曦']);
    expect(
      f.repo.listAlbums({ letter: 'L' }).items.map((a) => a.modelName),
    ).toEqual(['林晚']);

    // Name A-Z interleaves Pinyin and English accurately
    const allSorted = f.repo
      .listModels({ sort: 'name', order: 'asc' })
      .items.map((m) => m.name);
    expect(allSorted.indexOf('安妮')).toBeLessThan(allSorted.indexOf('陳美玲'));
    expect(allSorted.indexOf('陳美玲')).toBeLessThan(
      allSorted.indexOf('Clara Lin'),
    );
    expect(allSorted.indexOf('Clara Lin')).toBeLessThan(
      allSorted.indexOf('林晚'),
    );
    expect(allSorted.indexOf('林晚')).toBeLessThan(
      allSorted.indexOf('Zara Bell'),
    );
    expect(allSorted.indexOf('Zara Bell')).toBeLessThan(
      allSorted.indexOf('张若曦'),
    );

    // Renaming a model updates its Pinyin initial and sort key
    const lin = f.repo.resolveModelRow('林晚');
    f.repo.renameModel(lin.id, '白鹿');
    expect(f.repo.listModels({ letter: 'B' }).items.map((m) => m.name)).toEqual(
      ['白鹿'],
    );
    expect(f.repo.listModels({ letter: 'L' }).items).toEqual([]);
  } finally {
    await f.cleanup();
  }
});

test('multi-root Cinema Contract A/B scanning, faceted filtering, sorting, curations, search, and v6->v7 migration', async () => {
  const f = await createMultiSeriesFixture();
  const moviesRoot = path.join(f.temp, 'movies');
  const extraRoot = path.join(f.temp, 'extra-cinema');
  try {
    // 1. Seed Contract A (movie, education, children) & Contract B (tv) + extra custom root
    const dkDir = path.join(
      moviesRoot,
      'movie',
      '004 蝙蝠侠：黑暗骑士 The Dark Knight (2008) 4K HDR',
    );
    await fs.mkdir(path.join(dkDir, 'Subs'), { recursive: true });
    await fs.writeFile(
      path.join(dkDir, 'The.Dark.Knight.2008.2160p.HDR.x265.Atmos.mp4'),
      Buffer.alloc(4096, 1),
    );
    await fs.writeFile(
      path.join(dkDir, 'Subs', 'The.Dark.Knight.2008.chs.eng.srt'),
      '1\n00:00:01,000 --> 00:00:02,000\nHi\n',
    );
    await fs.writeFile(path.join(dkDir, 'poster.jpg'), Buffer.alloc(128, 2));
    await fs.writeFile(
      path.join(dkDir, 'movie.nfo'),
      '<movie><title>蝙蝠侠：黑暗骑士</title><originaltitle>The Dark Knight</originaltitle><year>2008</year><plot>Gotham plot</plot><genre>Action</genre><uniqueid type="tmdb">155</uniqueid></movie>',
    );

    const lotrDir = path.join(moviesRoot, 'movie', '指环王1 60FPS (2001)');
    await fs.mkdir(lotrDir, { recursive: true });
    await fs.writeFile(
      path.join(lotrDir, 'LOTR.Part1.1080p.mkv'),
      Buffer.alloc(2048, 3),
    );
    await fs.writeFile(
      path.join(lotrDir, 'LOTR.Part2.1080p.mkv'),
      Buffer.alloc(2048, 4),
    );
    await fs.writeFile(path.join(lotrDir, 'LOTR.Part1.zh.ass'), 'ass-sub');

    const duneDir = path.join(
      moviesRoot,
      'movie',
      '沙丘2 Dune Part Two (2024) 4K DoVi',
    );
    await fs.mkdir(duneDir, { recursive: true });
    await fs.writeFile(
      path.join(duneDir, 'Dune.2.2024.2160p.DoVi.HEVC.mkv'),
      Buffer.alloc(8192, 5),
    );

    // Empty / subtitle-only folder and orphan .srt at movie/ root must be skipped cleanly
    await fs.mkdir(path.join(moviesRoot, 'movie', 'EmptyFolder'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(moviesRoot, 'movie', 'EmptyFolder', 'only.srt'),
      'sub',
    );
    await fs.writeFile(path.join(moviesRoot, 'movie', 'orphan.srt'), 'orphan');

    // Contract B: tv/
    const friendsS1 = path.join(
      moviesRoot,
      'tv',
      'Friends 老友记 (1994)',
      'S01',
    );
    const friendsS2 = path.join(
      moviesRoot,
      'tv',
      'Friends 老友记 (1994)',
      'S02',
    );
    const friendsSp = path.join(
      moviesRoot,
      'tv',
      'Friends 老友记 (1994)',
      'Specials',
    );
    await Promise.all([
      fs.mkdir(friendsS1, { recursive: true }),
      fs.mkdir(friendsS2, { recursive: true }),
      fs.mkdir(friendsSp, { recursive: true }),
    ]);
    await fs.writeFile(
      path.join(friendsS1, 'Friends.S01E01.1080p.mkv'),
      Buffer.alloc(3000, 6),
    );
    await fs.writeFile(
      path.join(friendsS1, 'Friends.S01E01.chs.eng.srt'),
      'sub',
    );
    await fs.writeFile(
      path.join(friendsS1, 'Friends.S01E02.1080p.mkv'),
      Buffer.alloc(3000, 7),
    );
    await fs.writeFile(
      path.join(friendsS2, 'Friends.S02E01.1080p.mkv'),
      Buffer.alloc(3000, 8),
    );
    await fs.writeFile(
      path.join(friendsSp, 'Friends.S00E01.Reunion.1080p.mp4'),
      Buffer.alloc(1000, 9),
    );

    // Extra custom root using dir: '.' (directly pointing at a Contract A folder)
    await fs.mkdir(path.join(extraRoot, '木鱼水心 史记精讲'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(extraRoot, '木鱼水心 史记精讲', '01.项羽本纪.1080p.mp4'),
      Buffer.alloc(1024, 10),
    );
    await fs.writeFile(
      path.join(extraRoot, '木鱼水心 史记精讲', '02.高祖本纪.1080p.mp4'),
      Buffer.alloc(1024, 11),
    );

    // 2. Register roots and Cinema series
    const rootRec = f.repo.upsertRoot({
      id: 'movies',
      name: 'Cinema Volume',
      path: moviesRoot,
    });
    expect(rootRec.id).toBe('movies');
    expect(f.repo.listRoots()).toHaveLength(1);
    f.repo.upsertRoot({
      id: 'extra',
      name: 'Extra Docs',
      path: extraRoot,
    });

    f.repo.upsertSeries({
      id: 'movies',
      name: 'Movies',
      domain: 'cinema',
      uiPreset: 'movie',
      rootId: 'movies',
      adapter: 'cinema',
      enabled: true,
      sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
    });
    f.repo.upsertSeries({
      id: 'tv',
      name: 'TV',
      domain: 'cinema',
      uiPreset: 'tv',
      rootId: 'movies',
      adapter: 'cinema',
      enabled: true,
      sources: [{ dir: 'tv', kind: 'cinema_tv', group: 'TV' }],
    });
    f.repo.upsertSeries({
      id: 'docs',
      name: 'Docs',
      domain: 'cinema',
      uiPreset: 'education',
      rootId: 'extra',
      adapter: 'cinema',
      enabled: true,
      sources: [{ dir: '.', kind: 'cinema_folder', group: 'Docs' }],
    });

    // Cannot delete a root while referenced by a series
    expect(() => f.repo.deleteRoot('movies')).toThrow('referenced by');

    // 3. Scan everything across default + external roots
    await scan({ repo: f.repo, mediaRoot: f.media });

    // Visual archive stays intact & unpolluted
    expect(f.repo.listModels().total).toBeGreaterThan(0);
    expect(f.repo.listCinemaTitles({ seriesId: 'movies' }).total).toBe(3);
    expect(f.repo.listCinemaTitles({ seriesId: 'tv' }).total).toBe(1);
    expect(f.repo.listCinemaTitles({ seriesId: 'docs' }).total).toBe(1);

    // 4. Verify faceted filters & sorts on Movies
    const allMovies = f.repo.listCinemaTitles({ seriesId: 'movies' });
    const movieFacets = f.repo.getCinemaFacets('movies');
    expect(movieFacets.resolutions['4K']).toBe(2);
    expect(movieFacets.resolutions['1080p']).toBe(1);
    expect(movieFacets.kinds.movie).toBe(2);
    expect(movieFacets.kinds.collection).toBe(1);
    expect(movieFacets.yearRange).toEqual({ min: 2001, max: 2024 });

    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', resolution: ['4K'] }).total,
    ).toBe(2);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', container: ['mp4'] }).total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', kind: ['collection'] })
        .total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', group: ['Movies'] }).total,
    ).toBe(3);
    expect(
      f.repo.listCinemaTitles({
        seriesId: 'movies',
        minYear: 2010,
        maxYear: 2025,
      }).total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', minItems: 2, maxItems: 5 })
        .total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', subtitles: 'bilingual' })
        .total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', subtitles: 'with' }).total,
    ).toBe(2);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', subtitles: 'without' })
        .total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', hdr: 'any' }).total,
    ).toBe(2);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', hdr: 'DoVi' }).total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', hdr: 'sdr' }).total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', playable: 'direct' }).total,
    ).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', playable: 'external' })
        .total,
    ).toBe(2);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', letter: 'B' }).items[0]
        .title,
    ).toBe('蝙蝠侠：黑暗骑士');
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', q: 'Dark Knight' }).total,
    ).toBe(1);

    // Sorts
    const byYearDesc = f.repo.listCinemaTitles({
      seriesId: 'movies',
      sort: 'year',
      order: 'desc',
    });
    expect(byYearDesc.items[0].year).toBe(2024);
    const bySizeDesc = f.repo.listCinemaTitles({
      seriesId: 'movies',
      sort: 'size',
      order: 'desc',
    });
    expect(bySizeDesc.items[0].title).toBe('沙丘2');
    const byItemsDesc = f.repo.listCinemaTitles({
      seriesId: 'movies',
      sort: 'items',
      order: 'desc',
    });
    expect(byItemsDesc.items[0].kind).toBe('collection');
    const byAdded = f.repo.listCinemaTitles({
      seriesId: 'movies',
      sort: 'added',
      order: 'desc',
    });
    expect(byAdded.total).toBe(3);

    // 5. Inspect TV detail (seasons ordered S01, S02, Specials) + items + subtitles + NFO on movie
    const tvTitle = f.repo.listCinemaTitles({
      seriesId: 'tv',
      sort: 'seasons',
      order: 'desc',
    }).items[0];
    const tvDetail = f.repo.getCinemaTitle(tvTitle.id);
    expect(tvDetail.seasons.map((s) => s.seasonNumber)).toEqual([1, 2, 0]);
    expect(tvDetail.items).toHaveLength(4);
    expect(tvDetail.items[0].subtitles).toHaveLength(1);
    expect(f.repo.getCinemaItem(tvDetail.items[0].id).filename).toBe(
      'Friends.S01E01.1080p.mkv',
    );

    const dkTitle = allMovies.items.find((t) => t.year === 2008);
    const dkDetail = f.repo.getCinemaTitle(dkTitle.id);
    expect(dkDetail.title.overview).toBe('Gotham plot');
    expect(dkDetail.title.genres).toEqual(['Action']);
    expect(dkDetail.title.tmdbId).toBe(155);
    expect(
      Number(
        f.repo.db
          .prepare(
            'SELECT COUNT(*) AS c FROM media_artworks WHERE entity_id = ?',
          )
          .get(dkTitle.id).c,
      ),
    ).toBe(1);

    // Watch progress, probe caching, subtitle lookup, and playback secret
    const dkItem = dkDetail.items[0];
    f.repo.updateCinemaItemProbe(dkItem.id, {
      durationSec: 9120,
      bitrate: 35000000,
      video: {
        codec: 'hevc',
        profile: 'Main 10',
        tag: 'hvc1',
        width: 3840,
        height: 2160,
      },
      audioTracks: [{ index: 0, codec: 'aac', channels: 6 }],
    });
    const probedItem = f.repo.getCinemaItem(dkItem.id);
    expect(probedItem.durationSec).toBe(9120);
    expect(probedItem.videoTag).toBe('hvc1');
    expect(probedItem.streams.video.codec).toBe('hevc');

    const savedProg = f.repo.setWatchProgress(dkItem.id, {
      positionSec: 420,
      durationSec: 9120,
    });
    expect(savedProg.positionSec).toBe(420);
    expect(savedProg.completed).toBe(false);
    const doneProg = f.repo.setWatchProgress(dkItem.id, {
      positionSec: 8900,
      durationSec: 9120,
    });
    expect(doneProg.completed).toBe(true);
    expect(f.repo.getWatchProgress(dkItem.id).completed).toBe(true);
    expect(f.repo.getCinemaTitle(dkTitle.id).items[0].progress.completed).toBe(
      true,
    );
    expect(() => f.repo.setWatchProgress('missing-item', {})).toThrow(
      'not found',
    );

    const subRec = f.repo.getCinemaSubtitle(dkItem.subtitles[0].id);
    expect(subRec.series).toBe('movies');
    expect(f.repo.getCinemaSubtitle('missing-sub')).toBeNull();
    const secret1 = f.repo.getPlaybackSecret();
    expect(secret1.length).toBeGreaterThanOrEqual(32);
    expect(f.repo.getPlaybackSecret()).toBe(secret1);

    // 6. Curations (title & media_item) + global search
    f.repo.setCuration('like', 'title', dkTitle.id);
    f.repo.setCuration('mark', 'media_item', dkDetail.items[0].id);
    expect(f.repo.getCurationSummary().likes.title).toBe(1);
    expect(f.repo.getCurationSummary().marks.media_item).toBe(1);
    expect(
      f.repo.listCinemaTitles({ seriesId: 'movies', liked: true }).total,
    ).toBe(1);
    expect(f.repo.listCurations('like', 'title').items[0].id).toBe(dkTitle.id);
    expect(f.repo.listCurations('mark', 'media_item').items[0].id).toBe(
      dkDetail.items[0].id,
    );
    expect(f.repo.search('蝙蝠侠').counts.title).toBe(1);
    expect(
      f.repo.search('蝙蝠侠', { types: ['title'], mode: 'page' }).titles,
    ).toHaveLength(1);

    // 7. metadata_locked = 1 preserves manual edits across rescan; pruning works; clearArchiveIndex preserves independent roots
    f.repo.db
      .prepare(
        'UPDATE media_titles SET title = ?, metadata_locked = 1 WHERE id = ?',
      )
      .run('Manual Dark Knight', dkTitle.id);
    await fs.rm(duneDir, { recursive: true, force: true });
    await scan({ repo: f.repo, mediaRoot: f.media, seriesId: 'movies' });
    expect(f.repo.getCinemaTitle(dkTitle.id).title.title).toBe(
      'Manual Dark Knight',
    );
    expect(f.repo.listCinemaTitles({ seriesId: 'movies' }).total).toBe(2);

    // clearArchiveIndex only clears default visual root, preserving root_id IS NOT NULL Cinema series!
    f.repo.clearArchiveIndex();
    expect(f.repo.listCinemaTitles({ seriesId: 'movies' }).total).toBe(2);
    expect(f.repo.listCinemaTitles({ seriesId: 'tv' }).total).toBe(1);

    // Delete docs series then delete now-unused extra root
    f.repo.deleteSeries('docs');
    expect(f.repo.deleteRoot('extra')).toEqual({ deleted: 'extra' });
    expect(() => f.repo.deleteRoot('nonexistent')).toThrow('not found');

    // 8. Verify live v6 -> v7 SQLite migration upgrades CHECK constraints cleanly
    const v6Path = path.join(f.temp, 'legacy-v6.db');
    const { DatabaseSync } = await import('node:sqlite');
    const rawDb = new DatabaseSync(v6Path);
    rawDb.exec(`
      CREATE TABLE archive_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO archive_meta (key, value) VALUES ('schema_version', '6');
      CREATE TABLE series (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, adapter TEXT NOT NULL DEFAULT 'generic',
        enabled INTEGER NOT NULL DEFAULT 1, photo_pattern TEXT, video_pattern TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO series (id, name, adapter, enabled, created_at, updated_at)
      VALUES ('studio', 'Studio', 'studio', 1, 1, 1);
      CREATE TABLE series_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
        dir TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('photo', 'free', 'video')),
        group_name TEXT NOT NULL,
        found INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        UNIQUE(series_id, dir)
      );
      INSERT INTO series_sources (series_id, dir, kind, group_name, found, sort_order)
      VALUES ('studio', 'Studio-Editorial', 'photo', 'Editorial', 1, 0);
      CREATE TABLE curations (
        entity_type TEXT NOT NULL CHECK (entity_type IN ('series', 'model', 'album', 'video', 'image')),
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('like', 'mark')),
        note TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (entity_type, entity_id, action)
      );
      INSERT INTO curations (entity_type, entity_id, action, note, created_at)
      VALUES ('series', 'studio', 'like', '', 1);
    `);
    rawDb.close();

    const migrated = openRepository(v6Path);
    try {
      expect(
        migrated.db.prepare('PRAGMA user_version').get().user_version,
      ).toBe(10);
      expect(migrated.getSeries('studio').domain).toBe('visual');
      // Upgraded CHECK constraint accepts cinema_folder, timeline_year, and timeline curations!
      migrated.upsertSeries({
        id: 'm1',
        name: 'M1',
        domain: 'cinema',
        uiPreset: 'movie',
        adapter: 'cinema',
        sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
      });
      migrated.upsertSeries({
        id: 'tl',
        name: 'Timeline',
        domain: 'timeline',
        uiPreset: 'timeline',
        adapter: 'timeline',
        sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
      });
      expect(migrated.getSeries('m1').sources[0].kind).toBe('cinema_folder');
      expect(migrated.getSeries('tl').sources[0].kind).toBe('timeline_year');
      expect(migrated.getCurationSummary().likes.series).toBe(1);
    } finally {
      migrated.close();
    }
  } finally {
    await f.cleanup();
  }
});

test('Timeline domain scanning, Contract C rules, queries, curations, search, and incremental cache reuse work', async () => {
  const f = await createMultiSeriesFixture();
  const tlRoot = path.join(f.temp, 'timeline-vol');
  try {
    // Non-year dirs MUST be strictly ignored
    await fs.mkdir(path.join(tlRoot, 'Lightroom', 'Previews'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tlRoot, 'Lightroom', 'Previews', 'ignored.jpg'),
      'x',
    );
    await fs.mkdir(path.join(tlRoot, '_archive', 'Old'), { recursive: true });
    await fs.writeFile(path.join(tlRoot, '_archive', 'Old', 'nope.jpg'), 'x');

    // 2021 event with photo, Live Photo (.jpg + .mov), companion RAW + XMP, Originals backup (ignored), GoPro video
    const ev2021 = path.join(tlRoot, '2021', '2021-01-24 City Museum');
    await fs.mkdir(path.join(ev2021, 'raw'), { recursive: true });
    await fs.mkdir(path.join(ev2021, 'Originals'), { recursive: true });
    await fs.mkdir(path.join(ev2021, 'GoPro'), { recursive: true });
    await fs.writeFile(path.join(ev2021, 'IMG_0001.JPG'), 'jpg-1');
    await fs.writeFile(path.join(ev2021, 'IMG_0001.MOV'), 'live-mov-1');
    await fs.writeFile(path.join(ev2021, 'IMG_0002.JPG'), 'jpg-2');
    await fs.writeFile(path.join(ev2021, 'raw', 'IMG_0002.CR3'), 'raw-2');
    await fs.writeFile(path.join(ev2021, 'raw', 'IMG_0002.xmp'), '<xmp/>');
    await fs.writeFile(path.join(ev2021, 'Originals', 'IMG_0002.JPG'), 'orig');
    await fs.writeFile(path.join(ev2021, 'GoPro', 'GX01.MP4'), 'gopro-mp4');

    // 2024 pure-RAW event (only raw/*.CR3)
    const ev2024 = path.join(tlRoot, '2024', '2024-06-26 Studio Session');
    await fs.mkdir(path.join(ev2024, 'raw'), { recursive: true });
    await fs.writeFile(path.join(ev2024, 'raw', 'RAW_001.CR3'), 'pure-raw-1');
    await fs.writeFile(path.join(ev2024, 'raw', 'RAW_002.CR3'), 'pure-raw-2');

    // 2016 non-date folder
    const ev2016 = path.join(tlRoot, '2016', 'iPhone');
    await fs.mkdir(ev2016, { recursive: true });
    await fs.writeFile(path.join(ev2016, 'IMG_1001.JPG'), 'iphone-1');

    f.repo.upsertRoot({ id: 'timeline', name: 'Timeline Root', path: tlRoot });
    f.repo.upsertSeries({
      id: 'timeline',
      name: 'Photo Timeline',
      domain: 'timeline',
      uiPreset: 'timeline',
      rootId: 'timeline',
      adapter: 'timeline',
      enabled: true,
      sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
    });

    const scan1 = await scan({
      repo: f.repo,
      mediaRoot: f.media,
      seriesId: 'timeline',
      readDimensions: async () => [1600, 1200],
    });
    expect(scan1.status).toBe('ok');
    expect(scan1.summary.addedTimelineEvents).toBe(3);
    expect(scan1.summary.totalTimelineAssets).toBe(6);

    const years = f.repo.getTimelineYears('timeline');
    expect(years.totals).toMatchObject({
      years: 3,
      events: 3,
      assets: 6,
      photos: 3,
      livePhotos: 1,
      videos: 1,
      raws: 3,
      rawOnly: 2,
    });
    expect(years.years.map((y) => y.year)).toEqual([2024, 2021, 2016]);

    // Events listing & filters
    const eventsAll = f.repo.listTimelineEvents({ seriesId: 'timeline' });
    expect(eventsAll.total).toBe(3);
    expect(eventsAll.items[0].title).toBe('Studio Session');
    expect(eventsAll.items[1].title).toBe('City Museum');
    expect(
      f.repo.listTimelineEvents({ seriesId: 'timeline', rawOnly: true }).total,
    ).toBe(1);
    expect(
      f.repo.listTimelineEvents({ seriesId: 'timeline', hasLive: true }).total,
    ).toBe(1);
    expect(
      f.repo.listTimelineEvents({ seriesId: 'timeline', hasVideo: true }).total,
    ).toBe(1);
    expect(
      f.repo.listTimelineEvents({ seriesId: 'timeline', year: 2021 }).total,
    ).toBe(1);

    // Event detail with prev/next navigation
    const museumId = eventsAll.items[1].id;
    const museumDetail = f.repo.getTimelineEvent(museumId);
    expect(museumDetail.prevEvent.title).toBe('Studio Session');
    expect(museumDetail.nextEvent.title).toBe('iPhone');

    // Assets listing & filters
    const allAssets = f.repo.listTimelineAssets({ seriesId: 'timeline' });
    expect(allAssets.total).toBe(6);
    expect(
      f.repo.listTimelineAssets({ seriesId: 'timeline', kind: 'live_photo' })
        .total,
    ).toBe(1);
    expect(
      f.repo.listTimelineAssets({ seriesId: 'timeline', kind: 'raw_photo' })
        .total,
    ).toBe(2);
    expect(
      f.repo.listTimelineAssets({ seriesId: 'timeline', hasRaw: true }).total,
    ).toBe(3);
    expect(
      f.repo
        .listTimelineAssets({ eventId: museumId, sort: 'idx' })
        .items.map((a) => a.filename),
    ).toEqual(['GX01.MP4', 'IMG_0001.JPG', 'IMG_0002.JPG']);

    // Dimensions & probe update
    const videoAsset = f.repo.listTimelineAssets({
      seriesId: 'timeline',
      kind: 'video',
    }).items[0];
    f.repo.updateTimelineAssetDimensions(videoAsset.id, 1920, 1080);
    f.repo.updateTimelineAssetProbe(videoAsset.id, {
      durationSec: 12,
      bitrate: 8000000,
      video: { codec: 'h264', width: 1920, height: 1080 },
      audioTracks: [{ codec: 'aac', channels: 2 }],
    });
    const probed = f.repo.getTimelineAsset(videoAsset.id);
    expect(probed.durationSec).toBe(12);
    expect(probed.videoCodec).toBe('h264');

    // Incremental rescan reuses cached dimensions without re-reading unchanged files
    let dimCalls = 0;
    const scan2 = await scan({
      repo: f.repo,
      mediaRoot: f.media,
      seriesId: 'timeline',
      readDimensions: async () => {
        dimCalls++;
        return [1600, 1200];
      },
    });
    expect(scan2.summary.addedTimelineEvents).toBe(0);
    expect(dimCalls).toBe(0);

    // Curations + Global search + Stats + Doctor
    const liveAsset = f.repo.listTimelineAssets({
      seriesId: 'timeline',
      kind: 'live_photo',
    }).items[0];
    f.repo.setCuration('like', 'timeline_event', museumId);
    f.repo.setCuration('mark', 'timeline_asset', liveAsset.id);
    expect(f.repo.getCurationSummary().likes.timeline_event).toBe(1);
    expect(f.repo.getCurationSummary().marks.timeline_asset).toBe(1);
    expect(f.repo.listCurations('like', 'timeline_event').items[0].id).toBe(
      museumId,
    );
    expect(f.repo.listCurations('mark', 'timeline_asset').items[0].id).toBe(
      liveAsset.id,
    );
    const searchRes = f.repo.search('Museum');
    expect(searchRes.counts.timeline_event).toBe(1);
    expect(searchRes.counts.timeline_asset).toBe(3);
    expect(f.repo.stats().timelineEvents).toBe(3);
    expect(f.repo.stats().timelineAssets).toBe(6);
    expect(f.repo.doctor().orphanCurations).toEqual([]);

    // Removing an event folder on disk removes it cleanly on rescan
    await fs.rm(ev2016, { recursive: true, force: true });
    const scan3 = await scan({
      repo: f.repo,
      mediaRoot: f.media,
      seriesId: 'timeline',
    });
    expect(scan3.summary.removedTimelineEvents).toBe(1);
    expect(f.repo.listTimelineEvents({ seriesId: 'timeline' }).total).toBe(2);
  } finally {
    await f.cleanup();
  }
});

test('Cinema metadata persistence, TMDB settings validation, artwork resolution, and rescan preservation work', async () => {
  const f = await createMultiSeriesFixture();
  try {
    // TMDB settings validation (valid + invalid)
    const updated = f.repo.updateSettings({
      tmdbToken: 'eyJ-sample-token',
      tmdbProxyUrl: 'http://127.0.0.1:7890',
      tmdbApiBase: 'https://tmdb.example.com/',
      tmdbImageBase: 'https://img.example.com/',
      tmdbAutoScrape: false,
    });
    expect(updated.tmdbToken).toBe('eyJ-sample-token');
    expect(updated.tmdbProxyUrl).toBe('http://127.0.0.1:7890');
    expect(updated.tmdbApiBase).toBe('https://tmdb.example.com');
    expect(updated.tmdbImageBase).toBe('https://img.example.com');
    expect(updated.tmdbAutoScrape).toBe(false);
    expect(() =>
      f.repo.updateSettings({ tmdbProxyUrl: 'ftp://bad' }),
    ).toThrow();
    expect(() =>
      f.repo.updateSettings({ tmdbProxyUrl: 'not a url' }),
    ).toThrow();
    expect(() => f.repo.updateSettings({ tmdbApiBase: 'ftp://bad' })).toThrow();
    expect(() => f.repo.updateSettings({ tmdbAutoScrape: 'yes' })).toThrow();

    // Seed a Cinema movie and TV show
    const cinemaRoot = path.join(f.temp, 'cinema-meta');
    const movieDir = path.join(
      cinemaRoot,
      'movie',
      'The.Dark.Knight.2008.2160p',
    );
    const tvDir = path.join(cinemaRoot, 'tv', 'Friends', 'Season 1');
    await fs.mkdir(movieDir, { recursive: true });
    await fs.mkdir(tvDir, { recursive: true });
    await fs.writeFile(path.join(movieDir, 'The.Dark.Knight.2008.mkv'), 'vid');
    await fs.writeFile(path.join(movieDir, 'poster.jpg'), 'local-poster');
    await fs.writeFile(path.join(tvDir, 'Friends.S01E01.mp4'), 'ep1');

    f.repo.upsertRoot({ id: 'cine', name: 'Cinema', path: cinemaRoot });
    f.repo.upsertSeries({
      id: 'movies',
      name: 'Movies',
      domain: 'cinema',
      uiPreset: 'movie',
      rootId: 'cine',
      adapter: 'cinema',
      sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
    });
    f.repo.upsertSeries({
      id: 'tv',
      name: 'TV',
      domain: 'cinema',
      uiPreset: 'tv',
      rootId: 'cine',
      adapter: 'cinema',
      sources: [{ dir: 'tv', kind: 'cinema_tv', group: 'TV' }],
    });

    await scan({ repo: f.repo, mediaRoot: f.media });

    // Local poster.jpg is immediately surfaced even before TMDB runs
    const initialMovies = f.repo.listCinemaTitles({
      seriesId: 'movies',
      includeFacets: true,
    });
    expect(initialMovies.total).toBe(1);
    const dk = initialMovies.items[0];
    expect(dk.posterUrl).toContain('/api/cinema/artwork/');
    expect(dk.posterSource).toBe('local');
    expect(dk.matchStatus).toBe('pending');
    expect(initialMovies.facets.withPoster).toBe(1);

    // Apply TMDB metadata + remote poster/backdrop -> TMDB poster supersedes local
    const enriched = f.repo.applyTitleMetadata(dk.id, {
      title: '蝙蝠侠：黑暗骑士',
      originalTitle: 'The Dark Knight',
      year: 2008,
      overview: '小丑降临高谭市。',
      tagline: 'Why so serious?',
      rating: 8.5,
      voteCount: 32000,
      runtimeMin: 152,
      releaseDate: '2008-07-16',
      originalLang: 'en',
      genres: ['剧情', '动作', '犯罪'],
      directors: ['Christopher Nolan'],
      cast: [{ id: 1, name: 'Christian Bale', character: 'Bruce Wayne' }],
      collectionId: 263,
      collectionName: '黑暗骑士三部曲',
      tmdbId: 155,
      tmdbMediaType: 'movie',
      imdbId: 'tt0468569',
      posterPath: '/dk-poster.jpg',
      posterCacheKey: 'w500/ab/abcdef.jpg',
      backdropPath: '/dk-backdrop.jpg',
      backdropCacheKey: 'w1280/cd/cdef01.jpg',
      matchStatus: 'matched',
      matchScore: 0.99,
      matchReason: { code: 'auto_matched' },
      metadataSource: 'tmdb',
      expiresAt: Date.now() + 86400_000,
    });
    expect(enriched.title.title).toBe('蝙蝠侠：黑暗骑士');
    expect(enriched.title.posterSource).toBe('tmdb');
    expect(enriched.title.backdropUrl).toContain('/api/cinema/artwork/');
    expect(enriched.title.directors).toEqual(['Christopher Nolan']);

    // Rescanning disk preserves TMDB metadata even when not explicitly locked!
    await scan({ repo: f.repo, mediaRoot: f.media, seriesId: 'movies' });
    const afterRescan = f.repo.getCinemaTitle(dk.id);
    expect(afterRescan.title.title).toBe('蝙蝠侠：黑暗骑士');
    expect(afterRescan.title.tmdbId).toBe(155);
    expect(afterRescan.title.posterSource).toBe('tmdb');

    // Match status filter, rating sort, and metadata text search (director/genre)
    const byDirector = f.repo.listCinemaTitles({
      seriesId: 'movies',
      q: 'Nolan',
      matchStatus: 'matched',
      sort: 'rating',
    });
    expect(byDirector.total).toBe(1);
    expect(byDirector.items[0].rating).toBe(8.5);

    // Season & episode metadata + still artwork
    const tvShow = f.repo.listCinemaTitles({ seriesId: 'tv' }).items[0];
    f.repo.recordTitleMatchAttempt(tvShow.id, {
      matchStatus: 'needs_review',
      matchScore: 0.72,
      matchReason: { code: 'ambiguous_candidates' },
      candidates: [
        { tmdbId: 1668, mediaType: 'tv', title: '老友记', score: 0.72 },
      ],
    });
    expect(f.repo.getMetadataSummary().needsReview).toBe(1);
    expect(
      f.repo.getCinemaTitlesForMetadata({ mode: 'review' }).map((t) => t.id),
    ).toContain(tvShow.id);

    const seasonId = f.repo.applySeasonMetadata(tvShow.id, 1, {
      overview: '第一季简介',
      airDate: '1994-09-22',
      posterPath: '/s1.jpg',
      posterCacheKey: 'w500/11/1111.jpg',
    });
    expect(seasonId).toBeTruthy();
    const updatedEps = f.repo.applyEpisodeMetadata(tvShow.id, 1, 1, {
      name: '一切的开始',
      overview: '瑞秋逃婚来到中央公园咖啡馆。',
      airDate: '1994-09-22',
      runtimeMin: 22,
      voteAverage: 8.1,
      stillPath: '/ep1.jpg',
      stillCacheKey: 'w300/22/2222.jpg',
    });
    expect(updatedEps).toBe(1);
    const tvDetail = f.repo.getCinemaTitle(tvShow.id);
    expect(tvDetail.seasons[0].posterUrl).toContain('/api/cinema/artwork/');
    expect(tvDetail.items[0].episodeName).toBe('一切的开始');
    expect(tvDetail.items[0].stillUrl).toContain('/api/cinema/artwork/');

    // getMediaArtwork resolves title, season, and item artworks cleanly
    const artId = tvDetail.items[0].stillUrl
      .split('/api/cinema/artwork/')[1]
      .split('?')[0];
    const artRow = f.repo.getMediaArtwork(artId);
    expect(artRow.entityType).toBe('item');
    expect(artRow.seriesId).toBe('tv');
    expect(artRow.cacheKey).toBe('w300/22/2222.jpg');

    // Mark unmatched locks and restores folder name, unlock re-queues as pending
    const unmatched = f.repo.markTitleUnmatched(dk.id);
    expect(unmatched.title.matchStatus).toBe('unmatched');
    expect(unmatched.title.metadataLocked).toBe(true);
    expect(unmatched.title.posterSource).toBe('local');
    const unlocked = f.repo.unlockTitleMetadata(dk.id);
    expect(unlocked.title.metadataLocked).toBe(false);
    expect(unlocked.title.matchStatus).toBe('pending');

    // Query cache set/get/expiry/prune
    const now = Date.now();
    f.repo.setMetadataQueryCache('k1', { results: [1] }, 60_000, now);
    f.repo.setMetadataQueryCache('k2', { results: [2] }, -10, now);
    expect(f.repo.getMetadataQueryCache('k1', now)).toEqual({ results: [1] });
    expect(f.repo.getMetadataQueryCache('k2', now)).toBeNull();
    f.repo.setMetadataQueryCache('k3', { results: [3] }, -10, now);
    expect(f.repo.pruneMetadataQueryCache(now)).toBe(1);
  } finally {
    await f.cleanup();
  }
});
