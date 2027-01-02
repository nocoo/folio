import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import {
  normalizePinScopes,
  openRepository,
  validateSettingsPatch,
} from '../../server/domain/db.mjs';
import { scan } from '../../server/domain/scanner.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

test('Scoped PIN state, excludeSeriesIds filtering, domain curations with media_item & notes, and domain search work in SQLite', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-scoped-db-'));
  const media = path.join(dir, 'media');
  const booksRoot = path.join(dir, 'books');
  const learningRoot = path.join(dir, 'learning');
  const timelineRoot = path.join(dir, 'timeline');
  const dataDir = path.join(dir, 'data');

  try {
    // Visual series: studio + portfolio (with overlapping model Clara Lin)
    const studioAlb = path.join(media, 'Studio-Editorial', 'No.001 Clara Lin');
    const studioVid = path.join(media, 'Studio-Film');
    const portAlb = path.join(media, 'Portfolio-A', 'No.002 Clara Lin');
    await fs.mkdir(studioAlb, { recursive: true });
    await fs.mkdir(studioVid, { recursive: true });
    await fs.mkdir(portAlb, { recursive: true });
    await fs.writeFile(path.join(studioAlb, '01.png'), fixturePng(32));
    await fs.writeFile(path.join(portAlb, '01.png'), fixturePng(32));
    await fs.writeFile(path.join(studioVid, 'HD001 Clara Lin.mp4'), 'mp4');

    // Books series
    const bookDir = path.join(booksRoot, 'History', 'Ancient Rome');
    await fs.mkdir(bookDir, { recursive: true });
    await fs.writeFile(path.join(bookDir, 'Ancient Rome.pdf'), '%PDF-1.4\n');
    await fs.writeFile(path.join(bookDir, 'cover.png'), fixturePng(32));

    // Courses & Radio series
    const courseDir = path.join(learningRoot, 'courses', 'Typography 101');
    const radioDir = path.join(learningRoot, 'audio', 'Rome Podcast');
    await fs.mkdir(courseDir, { recursive: true });
    await fs.mkdir(radioDir, { recursive: true });
    await fs.writeFile(path.join(courseDir, '01_Rome_Type.mp4'), 'mp4');
    await fs.writeFile(path.join(radioDir, '01_Rome_Episode.mp3'), 'ID3');
    await fs.writeFile(
      path.join(radioDir, '01_Rome_Episode.pdf'),
      '%PDF-1.4\n',
    );

    // Timeline series
    const tlDir = path.join(timelineRoot, '2024', '2024-05-01 Rome Trip');
    await fs.mkdir(tlDir, { recursive: true });
    await fs.writeFile(path.join(tlDir, 'IMG_001.JPG'), fixturePng(32));

    const repo = openRepository(path.join(dataDir, 'folio.db'));
    repo.updateSettings({ mediaRoot: media });
    repo.setSeriesEnabled('portfolio', true);
    repo.upsertRoot({ id: 'books', name: 'Books', path: booksRoot });
    repo.upsertRoot({ id: 'learning', name: 'Learning', path: learningRoot });
    repo.upsertRoot({ id: 'timeline', name: 'Timeline', path: timelineRoot });
    repo.upsertSeries({
      id: 'books',
      name: 'Books',
      domain: 'books',
      rootId: 'books',
      adapter: 'books',
      sources: [{ dir: '.', kind: 'books', group: 'Books' }],
    });
    repo.upsertSeries({
      id: 'courses',
      name: 'Courses',
      domain: 'courses',
      rootId: 'learning',
      adapter: 'courses',
      sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
    });
    repo.upsertSeries({
      id: 'radio',
      name: 'Radio',
      domain: 'radio',
      rootId: 'learning',
      adapter: 'radio',
      sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
    });
    repo.upsertSeries({
      id: 'timeline',
      name: 'Moments',
      domain: 'timeline',
      rootId: 'timeline',
      adapter: 'timeline',
      sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
    });

    await scan({ repo, mediaRoot: media, dataDir });

    // normalizePinScopes & validateSettingsPatch validation checks
    expect(normalizePinScopes(null).domains).toHaveLength(6);
    expect(() => validateSettingsPatch({ pinScopes: 'bad' })).toThrow();
    expect(() =>
      validateSettingsPatch({ pinScopes: { domains: 'bad' } }),
    ).toThrow();
    expect(() =>
      validateSettingsPatch({ pinScopes: { domains: ['unknown'] } }),
    ).toThrow();
    expect(() =>
      validateSettingsPatch({ pinScopes: { seriesIds: 'bad' } }),
    ).toThrow();
    expect(() =>
      validateSettingsPatch({ pinScopes: { seriesIds: [''] } }),
    ).toThrow();

    // Default state: all domains protected -> allProtected = true
    const defaultPin = repo.getPinState({ unlocked: false });
    expect(defaultPin.allProtected).toBe(true);
    expect(defaultPin.hasProtection).toBe(true);

    // Restrict PIN to visual domain + timeline series
    const patched = repo.applySettingsPatch({
      pinScopes: { domains: ['visual'], seriesIds: ['timeline'] },
    });
    expect(patched.securityChanged).toBe(true);
    const partial = repo.getPinState({ unlocked: false });
    expect(partial.hasProtection).toBe(true);
    expect(partial.allProtected).toBe(false);
    expect(partial.lockedDomains).toEqual(['visual']);
    expect(partial.lockedSeriesIds.sort()).toEqual([
      'portfolio',
      'studio',
      'timeline',
    ]);
    expect(repo.isDomainLocked('visual', false)).toBe(true);
    expect(repo.isDomainLocked('books', false)).toBe(false);
    expect(repo.isDomainLocked('visual', true)).toBe(false);
    expect(repo.isSeriesLocked('studio', false)).toBe(true);
    expect(repo.isSeriesLocked('timeline', false)).toBe(true);
    expect(repo.isSeriesLocked('books', false)).toBe(false);
    expect(repo.isSeriesLocked('nonexistent', false)).toBe(false);

    // Entity series resolution & sanitization
    const model = repo.listModels().items[0];
    const album = repo.listAlbums({ seriesId: 'studio' }).items[0];
    const video = repo.listVideos({ seriesId: 'studio' }).items[0];
    const image = repo.getAlbum(album.id).images[0];
    const book = repo.listBooks().items[0];
    const radioTitle = repo.listCinemaTitles({ seriesId: 'radio' }).items[0];
    const radioEp = repo.getCinemaTitle(radioTitle.id).items[0];
    const courseTitle = repo.listCinemaTitles({ seriesId: 'courses' }).items[0];
    const courseLesson = repo.getCinemaTitle(courseTitle.id).items[0];
    const tlEvent = repo.listTimelineEvents({ seriesId: 'timeline' }).items[0];
    const tlAsset = repo.listTimelineAssets({ seriesId: 'timeline' }).items[0];

    expect(repo.getModelSeriesIds(model.id).sort()).toEqual([
      'portfolio',
      'studio',
    ]);
    expect(repo.getEntitySeriesId('series', 'studio')).toBe('studio');
    expect(repo.getEntitySeriesId('album', album.id)).toBe('studio');
    expect(repo.getEntitySeriesId('video', video.id)).toBe('studio');
    expect(repo.getEntitySeriesId('image', image.id)).toBe('studio');
    expect(repo.getEntitySeriesId('book', book.id)).toBe('books');
    expect(repo.getEntitySeriesId('title', radioTitle.id)).toBe('radio');
    expect(repo.getEntitySeriesId('media_item', radioEp.id)).toBe('radio');
    expect(repo.getEntitySeriesId('timeline_event', tlEvent.id)).toBe(
      'timeline',
    );
    expect(repo.getEntitySeriesId('timeline_asset', tlAsset.id)).toBe(
      'timeline',
    );
    expect(repo.getEntitySeriesId('unknown', 'x')).toBeNull();

    const sanitized = repo.sanitizeLockedSeries(repo.getSeries('studio'));
    expect(sanitized.locked).toBe(true);
    expect(sanitized.albums).toBe(0);
    expect(sanitized.sources).toEqual([]);
    expect(sanitized.cover).toBeNull();

    // Watch progress for continue listening + exclusion test
    repo.setWatchProgress(radioEp.id, { positionSec: 42, durationSec: 300 });
    expect(repo.listContinueListening().length).toBe(1);
    expect(
      repo.listContinueListening({ excludeSeriesIds: ['radio'] }).length,
    ).toBe(0);

    // Curations across domains including media_item + Bookmark notes (set / update / clear)
    repo.setCuration('mark', 'book', book.id, 'Start chapter 2');
    repo.setCuration('mark', 'media_item', radioEp.id, 'Listen on commute');
    repo.setCuration('mark', 'media_item', courseLesson.id, 'Practice grid');
    repo.setCuration('mark', 'album', album.id, 'Locked note');
    repo.setCuration('mark', 'model', model.id);
    repo.setCuration('mark', 'video', video.id);
    repo.setCuration('mark', 'image', image.id);
    repo.setCuration('mark', 'series', 'books');
    repo.setCuration('mark', 'title', radioTitle.id);
    repo.setCuration('mark', 'timeline_event', tlEvent.id);
    repo.setCuration('mark', 'timeline_asset', tlAsset.id);

    // Updating without note preserves existing note; passing empty string clears it
    const preserved = repo.setCuration('mark', 'book', book.id);
    expect(preserved.note).toBe('Start chapter 2');
    const cleared = repo.setCuration('mark', 'book', book.id, '   ');
    expect(cleared.note).toBeNull();
    repo.setCuration('mark', 'book', book.id, 'Re-added note');

    const fullSummary = repo.getCurationSummary();
    expect(fullSummary.marks.byDomain).toEqual({
      visual: 4,
      cinema: 0,
      timeline: 2,
      books: 2,
      courses: 1,
      radio: 2,
    });

    // Exclude locked series -> visual & timeline curations disappear cleanly!
    const excl = partial.lockedSeriesIds;
    const publicSummary = repo.getCurationSummary({ excludeSeriesIds: excl });
    expect(publicSummary.marks.byDomain).toEqual({
      visual: 0,
      cinema: 0,
      timeline: 0,
      books: 2,
      courses: 1,
      radio: 2,
    });
    expect(publicSummary.marks.total).toBe(5);

    // listCurationsByDomain returns media_item under radio/courses with notes!
    const radioMarks = repo.listCurationsByDomain('mark', {
      domain: 'radio',
      excludeSeriesIds: excl,
    });
    expect(radioMarks.total).toBe(2);
    expect(radioMarks.subTypeCounts).toEqual({ title: 1, media_item: 1 });
    const epEntry = radioMarks.items.find((e) => e.entityType === 'media_item');
    expect(epEntry?.note).toBe('Listen on commute');

    const allUnlockedMarks = repo.listCurationsByDomain('mark', {
      domain: 'all',
      sort: 'name',
      excludeSeriesIds: excl,
    });
    expect(allUnlockedMarks.total).toBe(5);
    expect(allUnlockedMarks.domainCounts.visual).toBe(0);
    expect(allUnlockedMarks.domainCounts.books).toBe(2);

    // Hydrate all entity types via full listCurationsByDomain (unlocked)
    const allMarks = repo.listCurationsByDomain('mark', { domain: 'all' });
    expect(allMarks.total).toBe(11);

    // Validation errors on invalid args
    expect(() => repo.listCurationsByDomain('bad', {})).toThrow();
    expect(() =>
      repo.listCurationsByDomain('mark', { domain: 'bogus' }),
    ).toThrow();
    expect(() =>
      repo.listCurationsByDomain('mark', { subType: 'bogus' }),
    ).toThrow();

    // Global search with media_items, domainCounts, domain filter, and excludeSeriesIds
    const fullSearch = repo.search('Rome', { mode: 'page' });
    expect(fullSearch.counts.book).toBe(1);
    expect(fullSearch.counts.media_item).toBe(2);
    expect(fullSearch.counts.timeline_event).toBe(1);
    expect(fullSearch.domainCounts).toEqual({
      visual: 0,
      cinema: 0,
      timeline: 2, // event + asset matching event title Rome
      books: 1,
      courses: 2, // title (via item filename) + media_item
      radio: 2, // title + media_item
    });

    const filteredSearch = repo.search('Rome', {
      excludeSeriesIds: excl,
      mode: 'page',
    });
    expect(filteredSearch.excludedLockedCount).toBe(3);
    expect(filteredSearch.counts.timeline_event).toBe(0);
    expect(filteredSearch.domainCounts.timeline).toBe(0);
    expect(filteredSearch.domainCounts.books).toBe(1);

    const radioOnlySearch = repo.search('Rome', {
      domain: 'radio',
      types: ['media_item'],
      mode: 'page',
      excludeSeriesIds: excl,
    });
    expect(radioOnlySearch.mediaItems.length).toBe(1);
    expect(radioOnlySearch.books.length).toBe(0);
    expect(radioOnlySearch.pagination?.total).toBe(1);

    // Partial visual lock (only studio locked, portfolio unlocked) filters model stats
    const partialModel = repo.getModel(model.id, {
      excludeSeriesIds: ['studio'],
    });
    expect(partialModel.albumCount).toBe(1);
    expect(partialModel.seriesList.map((s) => s.id)).toEqual(['portfolio']);
    const partialStats = repo.stats({ excludeSeriesIds: excl });
    expect(partialStats.albums).toBe(0);
    expect(partialStats.books).toBe(1);
    expect(partialStats.timelineEvents).toBe(0);

    repo.close();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
