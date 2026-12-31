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

test('cross-series models, series albums, sorting and 50/page pagination work via SQL', async () => {
  const f = await createMultiSeriesFixture();
  try {
    expect(DEFAULT_PAGE_SIZE).toBe(50);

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
    expect(f.repo.listModels({ sort: 'latest' }).items[0].latest).toBe(105);
    expect(f.repo.listModels({ sort: 'first' }).items[0].first).toBe(10);
    expect(f.repo.listModels({ letter: 'H' }).items.map((m) => m.name)).toEqual(
      ['Hannah Park'],
    );
    expect(f.repo.listModels({ kind: 'video' }).total).toBe(2);
    expect(f.repo.listModels({ group: 'Series A' }).total).toBe(2);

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
      total: 5,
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
