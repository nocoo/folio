import { expect, test } from 'bun:test';
import {
  ApiError,
  THUMB_HD,
  THUMB_MEDIUM,
  THUMB_SMALL,
  buildQuery,
  cinemaStreamUrl,
  createClient,
  full,
  fullById,
  thumb,
  thumbById,
} from '../../src/api/client';
import type {
  AlbumDetail,
  ImageItem,
  SeriesPayload,
} from '../../src/api/types';
import {
  ALBUM_SORTS,
  ALBUM_SORT_FIELDS,
  CINEMA_POSTER_PALETTES,
  CINEMA_SORT_FIELDS,
  CINEMA_TV_SORT_FIELDS,
  CURATION_TABS,
  GLOBAL_MODEL_SORT_FIELDS,
  ITEM_COUNT_PRESETS,
  MAX_PAGE_SIZE,
  PAGE_SIZE,
  SERIES_MODEL_SORT_FIELDS,
  SET_COUNT_PRESETS,
  VIDEO_SORTS,
  YEAR_PRESETS,
  adjacentIndices,
  albumCaption,
  albumColumns,
  albumToLightboxPhotos,
  albumViewModel,
  alignPageSize,
  archiveViewModel,
  authViewModel,
  buildContainerOptions,
  buildHlsConfig,
  buildKindOptions,
  buildPosterTheme,
  buildResolutionOptions,
  buildShuffleOrder,
  cinemaItemToStageSource,
  cinemaSortFields,
  clampPanOffset,
  clampStageValue,
  clampSubtitleOffset,
  clearVisibleValues,
  computeContainBox,
  computeContiguousBufferAhead,
  computeFabDodgeOffset,
  computeMasonryAspect,
  computeMasonryPositions,
  computeMinimapRect,
  computeProgressRatio,
  computeRotationFit,
  computeScrollFade,
  computeZoomAtPoint,
  createBrowserHistoryAdapter,
  createHistoryRouter,
  createImageLoadQueue,
  createPageStateCache,
  curationKey,
  curationViewModel,
  decideHlsRecovery,
  detectClientMediaCapabilities,
  emptyArchive,
  emptyCurationSummary,
  emptyPage,
  emptySearchResponse,
  evaluateBufferGate,
  extractPosterMonogram,
  filterMultiOptions,
  findActiveCues,
  firstNonEmptyCurationTab,
  firstNonEmptySearchTab,
  formatBitrate,
  formatBytes,
  formatClock,
  formatEpisodeCode,
  formatEpisodeDisplay,
  formatMegapixels,
  formatMultiTriggerLabel,
  formatPlaybackModeBadge,
  formatRemainingClock,
  formatRoute,
  formatSetCountLabel,
  formatSortFieldLabel,
  formatStageBytes,
  formatSubtitleSummary,
  formatTitleKindLabel,
  formatYearRangeLabel,
  hasSetCountFilter,
  hasYearRangeFilter,
  imagesToLightboxPhotos,
  isEditableTarget,
  isFolioHistoryState,
  isGlobalSearchShortcut,
  isSameSetCountRange,
  isSameYearRange,
  issueRange,
  lightboxState,
  lightboxViewModel,
  normalizeAppPath,
  parseNonNegativeInt,
  parseWebVtt,
  PLAYER_SPEEDS,
  resolveFallbackBackRoute,
  resolveHlsEngineOrder,
  resolveInternalHref,
  resolveResumeCandidate,
  resolveSeekStrategy,
  selectSortField,
  splitBilingualLines,
  studioVideoToStageSource,
  SUBTITLE_SIZES,
  toggleSortOrder,
  selectVisibleValues,
  toggleMultiValue,
  modelDetailViewModel,
  paginate,
  paginationKey,
  paginationPage,
  parseRoute,
  parseSortValue,
  playback,
  plural,
  preloadIndices,
  remapPageForSize,
  resolveGridColumns,
  resolveMasonryColumns,
  searchViewModel,
  seriesGroups,
  settingsViewModel,
  shouldUseHdPreview,
} from '../../src/viewmodels';

const ok = (value: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(value), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

test('client builds query strings, calls typed SQLite routes and surfaces ApiError', async () => {
  expect(
    buildQuery({ q: 'clara', liked: true, marked: false, empty: '', page: 2 }),
  ).toBe('?q=clara&liked=1&page=2');
  expect(buildQuery()).toBe('');

  const calls: [string, string][] = [];
  const client = createClient((input, init) => {
    calls.push([init?.method || 'GET', input]);
    if (input === '/api/fail') return ok({ error: 'Denied' }, 401);
    if (input === '/api/fail-empty') return ok({}, 500);
    return ok({ ok: true, id: '1' });
  });

  await client.auth();
  await client.unlock('0000');
  await client.lock();
  await client.health();
  await client.settings();
  await client.saveSettings({ gridColumns: 5 });
  await client.series(true);
  await client.saveSeries({
    id: 'movies',
    name: 'Movies',
    domain: 'cinema',
    uiPreset: 'movie',
    rootId: 'movies',
    adapter: 'cinema',
    sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
  });
  await client.updateSeries('movies', { enabled: false });
  await client.deleteSeries('movies');
  await client.roots();
  await client.saveRoot({ id: 'movies', name: 'Movies Vol', path: '/vol/m' });
  await client.deleteRoot('movies');
  await client.scan('studio');
  await client.scan();
  await client.seriesModels('studio', { page: 2, sort: 'name' });
  await client.seriesAlbums('studio', { page: 1, sort: 'latest' });
  await client.seriesTitles('movies', { resolution: ['4K'], page: 1 });
  await client.titles({ q: 'Dune' });
  await client.title('t1');
  await client.startPlayback('item1', { quality: 'auto', startSec: 12 });
  await client.startVideoPlayback('vid1', { quality: 'auto', startSec: 0 });
  await client.closePlaybackSession('sess1');
  await client.saveWatchProgress('item1', {
    positionSec: 45,
    durationSec: 120,
  });
  await client.models({ crossSeries: true, pageSize: 50 });
  await client.model('m1', { series: 'studio' });
  await client.albums({ series: 'studio' });
  await client.album('a1');
  await client.albumPreviews('a1', { offset: 0, limit: 24 });
  await client.curations();
  await client.curationList('like', 'image', { page: 1 });
  await client.setCuration('like', 'image', 'img1', 'hero');
  await client.setCuration('mark', 'series', 'studio');
  await client.removeCuration('like', 'image', 'img1');
  await client.search({ q: 'Clara', mode: 'palette', limit: 6 });

  expect(calls).toContainEqual(['GET', '/api/series?all=1']);
  expect(calls).toContainEqual(['POST', '/api/scan']);
  expect(calls).toContainEqual([
    'GET',
    '/api/series/studio/models?page=2&sort=name',
  ]);
  expect(calls).toContainEqual([
    'GET',
    '/api/series/studio/albums?page=1&sort=latest',
  ]);
  expect(calls).toContainEqual([
    'GET',
    '/api/models?crossSeries=1&pageSize=50',
  ]);
  expect(calls).toContainEqual(['GET', '/api/models/m1?series=studio']);
  expect(calls).toContainEqual(['PUT', '/api/curations/like/image/img1']);
  expect(calls).toContainEqual(['DELETE', '/api/curations/like/image/img1']);
  expect(calls).toContainEqual([
    'GET',
    '/api/search?q=Clara&mode=palette&limit=6',
  ]);

  expect(calls).toContainEqual([
    'GET',
    '/api/albums/a1/previews?offset=0&limit=24',
  ]);
  expect(thumb('a1')).toBe(`/api/thumb/a1/0?w=${THUMB_MEDIUM}`);
  expect(thumb('a1', 2, 640)).toBe('/api/thumb/a1/2?w=640');
  expect(full('a1', 3)).toBe('/api/image/a1/3');
  expect(thumbById('img-1', THUMB_SMALL)).toBe('/api/media/thumb/img-1?w=160');
  expect(thumbById('img-1', THUMB_HD, 12345)).toBe(
    '/api/media/thumb/img-1?w=1600&v=12345',
  );
  expect(fullById('img-1')).toBe('/api/media/image/img-1');
  expect(fullById('img-1', 999)).toBe('/api/media/image/img-1?v=999');
  expect(cinemaStreamUrl('item-1')).toBe('/api/cinema/items/item-1/stream');
  expect(cinemaStreamUrl('item-1', true)).toBe(
    '/api/cinema/items/item-1/stream?download=1',
  );

  const badClient = createClient(() => ok({ error: 'Denied' }, 401));
  await expect(badClient.auth()).rejects.toThrow(ApiError);
  const genericErr = createClient(() => ok({}, 500));
  await expect(genericErr.auth()).rejects.toThrow('Request failed');
});

test('router parses and formats clean History API paths without hash', () => {
  expect(normalizeAppPath('')).toBe('/');
  expect(normalizeAppPath('/models/')).toBe('/models');
  expect(normalizeAppPath('series/studio/?view=albums')).toBe(
    '/series/studio?view=albums',
  );
  expect(
    resolveInternalHref('/models/m1?series=studio', 'https://folio.test'),
  ).toBe('/models/m1?series=studio');
  expect(
    resolveInternalHref('https://folio.test/albums/a1', 'https://folio.test'),
  ).toBe('/albums/a1');
  expect(
    resolveInternalHref('https://other.test/models', 'https://folio.test'),
  ).toBeNull();
  expect(resolveInternalHref('/api/models', 'https://folio.test')).toBeNull();
  expect(resolveInternalHref('', 'https://folio.test')).toBeNull();
  expect(resolveInternalHref('http://[::1', 'https://folio.test')).toBeNull();
  expect(parseRoute('/series/%E0%A4%A')).toEqual({
    page: 'series',
    id: '%E0%A4%A',
    view: 'models',
  });

  expect(parseRoute('')).toEqual({ page: 'series', id: '', view: 'models' });
  expect(parseRoute('/')).toEqual({ page: 'series', id: '', view: 'models' });
  expect(parseRoute('/series/studio')).toEqual({
    page: 'series',
    id: 'studio',
    view: 'models',
  });
  expect(parseRoute('/series/studio?view=albums')).toEqual({
    page: 'series',
    id: 'studio',
    view: 'albums',
  });
  expect(parseRoute('/models')).toEqual({ page: 'models' });
  expect(parseRoute('/models/abc123?series=studio')).toEqual({
    page: 'model',
    id: 'abc123',
    series: 'studio',
  });
  expect(parseRoute('/albums/alb1?photo=4')).toEqual({
    page: 'album',
    id: 'alb1',
    photo: 4,
  });
  expect(parseRoute('/favorites')).toEqual({ page: 'likes' });
  expect(parseRoute('/bookmarks')).toEqual({ page: 'marks' });
  expect(parseRoute('/search?q=Clara&type=album')).toEqual({
    page: 'search',
    q: 'Clara',
    type: 'album',
  });
  expect(parseRoute('/search?q=Clara&domain=books')).toEqual({
    page: 'search',
    q: 'Clara',
    domain: 'books',
  });
  expect(parseRoute('/search?q=Clara&type=bogus')).toEqual({
    page: 'search',
    q: 'Clara',
  });
  expect(parseRoute('/settings')).toEqual({ page: 'settings' });
  expect(parseRoute('/cinema/movies')).toEqual({
    page: 'cinema',
    id: 'movies',
  });
  expect(parseRoute('/cinema/titles/t123')).toEqual({
    page: 'title',
    id: 't123',
  });
  expect(parseRoute('/unknown/path')).toEqual({
    page: 'series',
    id: '',
    view: 'models',
  });

  expect(formatRoute({ page: 'cinema', id: 'movies' })).toBe('/cinema/movies');
  expect(formatRoute({ page: 'title', id: 't123' })).toBe(
    '/cinema/titles/t123',
  );

  expect(formatRoute({ page: 'series', id: '', view: 'models' })).toBe('/');
  expect(formatRoute({ page: 'series', id: 'studio', view: 'models' })).toBe(
    '/series/studio',
  );
  expect(formatRoute({ page: 'series', id: 'studio', view: 'albums' })).toBe(
    '/series/studio?view=albums',
  );
  expect(formatRoute({ page: 'models' })).toBe('/models');
  expect(formatRoute({ page: 'model', id: 'm1' })).toBe('/models/m1');
  expect(formatRoute({ page: 'model', id: 'm1', series: 'studio' })).toBe(
    '/models/m1?series=studio',
  );
  expect(formatRoute({ page: 'album', id: 'a1' })).toBe('/albums/a1');
  expect(formatRoute({ page: 'album', id: 'a1', photo: 3 })).toBe(
    '/albums/a1?photo=3',
  );
  expect(formatRoute({ page: 'likes' })).toBe('/favorites');
  expect(formatRoute({ page: 'marks' })).toBe('/bookmarks');
  expect(formatRoute({ page: 'search', q: 'Rome', domain: 'books' })).toBe(
    '/search?q=Rome&domain=books',
  );
  expect(formatRoute({ page: 'search', q: '' })).toBe('/search');
  expect(formatRoute({ page: 'search', q: 'Clara', type: 'image' })).toBe(
    '/search?q=Clara&type=image',
  );
  expect(formatRoute({ page: 'settings' })).toBe('/settings');
});

test('pagination defaults to 100 per page and resets on key change', () => {
  expect(PAGE_SIZE).toBe(100);
  expect(MAX_PAGE_SIZE).toBe(200);
  const items = Array.from({ length: 220 }, (_, i) => i + 1);
  const first = paginate(items, 1);
  expect(first.items).toHaveLength(100);
  expect(first.pages).toBe(3);
  expect(first.start).toBe(1);
  expect(first.end).toBe(100);
  const third = paginate(items, 9);
  expect(third.page).toBe(3);
  expect(third.items).toHaveLength(20);
  expect(emptyPage().total).toBe(0);
  expect(paginate([], 1).start).toBe(0);
  expect(paginationPage(paginationKey('a'), paginationKey('a'), 3)).toBe(3);
  expect(paginationPage(paginationKey('a'), paginationKey('b'), 3)).toBe(1);
});

test('dynamic grid pagination resolves columns, aligns page size around 100, and preserves offset on resize', () => {
  // Mobile <= 480px always uses 2 columns for both gallery and photo grids
  expect(resolveGridColumns(360, 390, 'gallery')).toBe(2);
  expect(resolveGridColumns(360, 480, 'photo')).toBe(2);

  // Compact tablet (481..767px) uses 156px min + 12px gap for gallery
  expect(resolveGridColumns(700, 720, 'gallery')).toBe(4);
  expect(resolveGridColumns(520, 560, 'gallery')).toBe(3);

  // Desktop (>767px) uses 196px min + 16px gap for gallery
  expect(resolveGridColumns(620, 1440, 'gallery')).toBe(3);
  expect(resolveGridColumns(832, 1440, 'gallery')).toBe(4);
  expect(resolveGridColumns(1044, 1440, 'gallery')).toBe(5);
  expect(resolveGridColumns(1256, 1440, 'gallery')).toBe(6);
  expect(resolveGridColumns(1468, 1440, 'gallery')).toBe(7);
  expect(resolveGridColumns(1680, 1920, 'gallery')).toBe(8);

  // Photo grid (>480px) uses 180px min + 12px gap
  expect(resolveGridColumns(1140, 1440, 'photo')).toBe(6);
  expect(resolveGridColumns(948, 1440, 'photo')).toBe(5);

  // Fallbacks for unmeasured / invalid inputs
  expect(resolveGridColumns(0, 1440, 'gallery')).toBe(5);
  expect(resolveGridColumns(Number.NaN, 0, 'gallery')).toBe(5);
  expect(resolveGridColumns(120, 1024, 'gallery')).toBe(1);

  // Nearest multiple of columns around 100
  const expectedByCols: Record<number, number> = {
    1: 100,
    2: 100,
    3: 99,
    4: 100,
    5: 100,
    6: 102,
    7: 98,
    8: 104,
    9: 99,
    10: 100,
    11: 99,
    12: 96,
  };
  for (const [colsStr, expected] of Object.entries(expectedByCols)) {
    const cols = Number(colsStr);
    const aligned = alignPageSize(cols);
    expect(aligned).toBe(expected);
    expect(aligned % cols).toBe(0);
    expect(aligned).toBeLessThanOrEqual(MAX_PAGE_SIZE);
  }
  expect(alignPageSize(0)).toBe(100);
  expect(alignPageSize(150, 100, 200)).toBe(150);
  expect(alignPageSize(7, 180, 140)).toBe(140);

  // Page offset preservation across resize
  expect(remapPageForSize(1, 102, 98)).toBe(1);
  expect(remapPageForSize(3, 102, 98)).toBe(3); // firstIndex 204 -> floor(204/98)+1 = 3
  expect(remapPageForSize(4, 100, 104)).toBe(3); // firstIndex 300 -> floor(300/104)+1 = 3
  expect(remapPageForSize(2, 100, 100)).toBe(2);
  expect(remapPageForSize(2, 0, 100)).toBe(2);
  expect(remapPageForSize(2, 100, Number.NaN)).toBe(2);
});

test('archive viewmodel sorts, groups and polls while scanning', async () => {
  expect(SERIES_MODEL_SORT_FIELDS.length).toBeGreaterThanOrEqual(6);
  expect(GLOBAL_MODEL_SORT_FIELDS.length).toBeGreaterThanOrEqual(7);
  expect(ALBUM_SORT_FIELDS.length).toBeGreaterThanOrEqual(5);
  expect(ALBUM_SORTS.length).toBeGreaterThanOrEqual(6);
  expect(VIDEO_SORTS.length).toBeGreaterThanOrEqual(4);
  expect(selectSortField('name', GLOBAL_MODEL_SORT_FIELDS)).toBe('name:asc');
  expect(selectSortField('albums', GLOBAL_MODEL_SORT_FIELDS)).toBe(
    'albums:desc',
  );
  expect(selectSortField('unknown', GLOBAL_MODEL_SORT_FIELDS)).toBe(
    'unknown:desc',
  );
  expect(toggleSortOrder('albums:desc', GLOBAL_MODEL_SORT_FIELDS)).toBe(
    'albums:asc',
  );
  expect(toggleSortOrder('albums:asc', GLOBAL_MODEL_SORT_FIELDS)).toBe(
    'albums:desc',
  );
  expect(toggleSortOrder('', [])).toBe('albums:asc');
  expect(
    formatSortFieldLabel(GLOBAL_MODEL_SORT_FIELDS[0], 'albums', 'asc'),
  ).toBe('Fewest sets');
  expect(formatSortFieldLabel(GLOBAL_MODEL_SORT_FIELDS[0], 'name', 'asc')).toBe(
    'Most sets',
  );
  expect(parseSortValue('name:asc')).toEqual({ sort: 'name', order: 'asc' });
  expect(parseSortValue('latest')).toEqual({ sort: 'latest', order: 'desc' });
  expect(parseSortValue('')).toEqual({ sort: 'albums', order: 'desc' });
  expect(emptyArchive().series).toEqual([]);
  expect(
    seriesGroups({
      id: 'studio',
      name: 'Studio',
      enabled: true,
      sources: [{ dir: 'A', kind: 'photo', group: 'Editorial' }],
      groups: { Editorial: 2, Extra: 1 },
      models: 1,
      albums: 2,
      images: 10,
      videos: 0,
      cover: null,
      coverIndex: 0,
      liked: false,
      marked: false,
    }),
  ).toEqual(['Editorial', 'Extra']);
  expect(seriesGroups()).toEqual([]);

  let calls = 0;
  const snapshots: SeriesPayload[] = [];
  const client = createClient(() => {
    calls++;
    return ok({
      ...emptyArchive(),
      scanning: calls === 1,
      ready: calls > 1,
    });
  });
  const vm = archiveViewModel(client, (s) => snapshots.push(s), 10);
  await vm.refresh();
  await new Promise((r) => setTimeout(r, 30));
  await vm.scan('studio');
  vm.stop();
  expect(calls).toBeGreaterThanOrEqual(3);
  expect(snapshots[0].scanning).toBe(true);
});

test('server-backed 5-layer curation viewmodel handles optimistic toggle and error rollback', async () => {
  expect(CURATION_TABS.map((t) => t.value)).toEqual([
    'series',
    'model',
    'title',
    'media_item',
    'book',
    'timeline_event',
    'timeline_asset',
    'album',
    'video',
    'image',
  ]);
  expect(curationKey('like', 'image', 'i1')).toBe('like:image:i1');
  expect(
    firstNonEmptyCurationTab({
      series: 0,
      model: 0,
      album: 2,
      video: 0,
      image: 1,
      total: 3,
    }),
  ).toBe('album');
  expect(firstNonEmptyCurationTab(emptyCurationSummary().likes)).toBe('model');

  let failNext = false;
  const client = createClient((url, init) => {
    if (failNext) return ok({ error: 'Offline' }, 500);
    if (url === '/api/curations') {
      return ok({
        likes: { series: 1, model: 0, album: 0, video: 0, image: 0, total: 1 },
        marks: emptyCurationSummary().marks,
      });
    }
    const active = init?.method === 'PUT';
    return ok({
      action: 'like',
      entityType: 'image',
      entityId: 'img1',
      active,
      summary: {
        likes: {
          series: 1,
          model: 0,
          album: 0,
          video: 0,
          image: active ? 1 : 0,
          total: active ? 2 : 1,
        },
        marks: emptyCurationSummary().marks,
      },
    });
  });

  const vm = curationViewModel(client);
  let notifications = 0;
  const unsub = vm.subscribe(() => {
    notifications++;
  });
  await vm.loadSummary();
  expect(vm.summary.likes.total).toBe(1);

  await vm.toggle('like', 'image', 'img1', false);
  expect(vm.isActive('like', 'image', 'img1', false)).toBe(true);
  expect(vm.summary.likes.image).toBe(1);

  failNext = true;
  await expect(vm.toggle('like', 'image', 'img1', true)).rejects.toThrow(
    'Offline',
  );
  // Rolled back to true
  expect(vm.isActive('like', 'image', 'img1', false)).toBe(true);

  failNext = false;
  await vm.toggle('like', 'image', 'img1', true);
  expect(vm.isActive('like', 'image', 'img1', true)).toBe(false);

  vm.setSummary(emptyCurationSummary());
  vm.clearOverrides();
  expect(vm.isActive('like', 'image', 'img1', true)).toBe(true);
  unsub();
  expect(notifications).toBeGreaterThan(4);

  // #14 Coalescing & serialization: rapid Like -> Unlike converges cleanly to false
  const deferred: Array<{ resolve: () => void; method: string }> = [];
  const asyncClient = createClient((_url, init) => {
    const method = init?.method || 'GET';
    return new Promise<Response>((resolve) => {
      deferred.push({
        method,
        resolve: () =>
          resolve(
            new Response(
              JSON.stringify({
                action: 'like',
                entityType: 'image',
                entityId: 'img2',
                active: method === 'PUT',
                summary: {
                  likes: {
                    series: 0,
                    model: 0,
                    album: 0,
                    video: 0,
                    image: method === 'PUT' ? 1 : 0,
                    total: method === 'PUT' ? 1 : 0,
                  },
                  marks: emptyCurationSummary().marks,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
      });
    });
  });
  const qvm = curationViewModel(asyncClient);
  const firstToggle = qvm.toggle('like', 'image', 'img2', false);
  // Immediately flip back to false before PUT settles
  const secondToggle = qvm.toggle('like', 'image', 'img2', true);
  expect(qvm.isActive('like', 'image', 'img2', false)).toBe(false);
  expect(deferred).toHaveLength(1);
  expect(deferred[0].method).toBe('PUT');
  deferred[0].resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  expect(deferred).toHaveLength(2);
  expect(deferred[1].method).toBe('DELETE');
  deferred[1].resolve();
  await Promise.all([firstToggle, secondToggle]);
  expect(qvm.isActive('like', 'image', 'img2', false)).toBe(false);
  expect(qvm.summary.likes.image).toBe(0);
  // Fresh server reconciliation reflects external edits
  qvm.reconcileFromServer({
    likes: { series: 0, model: 0, album: 0, video: 0, image: 1, total: 1 },
    marks: emptyCurationSummary().marks,
  });
  expect(qvm.isActive('like', 'image', 'img2', true)).toBe(true);

  // R2-07: Overlapping cross-key reverse response order triggers guarded authoritative summary sync
  const overlapResolvers: Record<string, () => void> = {};
  let authoritativeTotal = 2;
  const overlapClient = createClient((url) => {
    if (url === '/api/curations') {
      return ok({
        likes: {
          series: 0,
          model: 0,
          album: 0,
          video: 0,
          image: authoritativeTotal,
          total: authoritativeTotal,
        },
        marks: emptyCurationSummary().marks,
      });
    }
    const id = url.endsWith('/imgA') ? 'imgA' : 'imgB';
    const returnedTotal = id === 'imgB' ? 2 : 1;
    return new Promise<Response>((resolve) => {
      overlapResolvers[id] = () =>
        resolve(
          new Response(
            JSON.stringify({
              action: 'like',
              entityType: 'image',
              entityId: id,
              active: true,
              summary: {
                likes: {
                  series: 0,
                  model: 0,
                  album: 0,
                  video: 0,
                  image: returnedTotal,
                  total: returnedTotal,
                },
                marks: emptyCurationSummary().marks,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
    });
  });
  const ovm = curationViewModel(overlapClient);
  const pA = ovm.toggle('like', 'image', 'imgA', false);
  const pB = ovm.toggle('like', 'image', 'imgB', false);
  // B returns first (total 2), then A returns second (stale total 1)
  overlapResolvers.imgB();
  await pB;
  overlapResolvers.imgA();
  await pA;
  expect(ovm.isActive('like', 'image', 'imgA', false)).toBe(true);
  expect(ovm.isActive('like', 'image', 'imgB', false)).toBe(true);
  expect(ovm.summary.likes.total).toBe(2);

  // R2-07: Retiring settled overrides on fresh entity read reflects external Unlike,
  // while preserving newer local mutations started after the read began.
  const readAfterSettle = ovm.beginRead();
  ovm.syncFromRead(readAfterSettle, [{ type: 'image', id: 'imgA' }]);
  // Settled override for imgA retired, so fresh serverValue=false takes effect
  expect(ovm.isActive('like', 'image', 'imgA', false)).toBe(false);
  // imgB not included in that entity read, still active
  expect(ovm.isActive('like', 'image', 'imgB', false)).toBe(true);

  // Delayed failure on imgA while imgB succeeds reconciles summary cleanly
  authoritativeTotal = 1;
  const failResolvers: Record<string, () => void> = {};
  const mixedClient = createClient((url) => {
    if (url === '/api/curations') {
      return ok({
        likes: { series: 0, model: 0, album: 0, video: 0, image: 1, total: 1 },
        marks: emptyCurationSummary().marks,
        revision: 5,
      });
    }
    const id = url.endsWith('/imgA') ? 'imgA' : 'imgB';
    return new Promise<Response>((resolve) => {
      failResolvers[id] = () =>
        resolve(
          id === 'imgA'
            ? new Response(JSON.stringify({ error: 'Boom' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
              })
            : new Response(
                JSON.stringify({
                  action: 'like',
                  entityType: 'image',
                  entityId: 'imgB',
                  active: true,
                  summary: {
                    likes: {
                      series: 0,
                      model: 0,
                      album: 0,
                      video: 0,
                      image: 1,
                      total: 1,
                    },
                    marks: emptyCurationSummary().marks,
                    revision: 4,
                  },
                }),
                {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' },
                },
              ),
        );
    });
  });
  const mvm = curationViewModel(mixedClient);
  const fA = mvm.toggle('like', 'image', 'imgA', false);
  const fB = mvm.toggle('like', 'image', 'imgB', false);
  failResolvers.imgB();
  await fB;
  failResolvers.imgA();
  await expect(fA).rejects.toThrow('Boom');
  expect(mvm.isActive('like', 'image', 'imgA', false)).toBe(false);
  expect(mvm.isActive('like', 'image', 'imgB', false)).toBe(true);
  expect(mvm.summary.likes.total).toBe(1);
  expect(mvm.summary.revision).toBe(5);

  // Stale read started BEFORE local toggle does NOT clobber the newer toggle
  const staleReadGen = mvm.beginRead();
  const newerToggle = mvm.toggle('like', 'image', 'imgB', true);
  failResolvers.imgB();
  await newerToggle;
  mvm.syncFromRead(staleReadGen, [
    { type: 'image', id: 'imgB', liked: false, marked: false },
  ]);
  expect(mvm.isActive('like', 'image', 'imgB', false)).toBe(true);

  // R3-05: After list refresh retires settled override, knownServer preserves fresh marked=true
  // even when an open Lightbox still passes stale prop marked=false, so a second toggle sends DELETE.
  const methods: string[] = [];
  const dialogClient = createClient((_url, init) => {
    const method = init?.method || 'GET';
    methods.push(method);
    const active = method === 'PUT';
    return ok({
      action: 'mark',
      entityType: 'image',
      entityId: 'imgD',
      active,
      summary: {
        likes: emptyCurationSummary().likes,
        marks: {
          series: 0,
          model: 0,
          album: 0,
          video: 0,
          image: active ? 1 : 0,
          total: active ? 1 : 0,
        },
        revision: methods.length + 10,
      },
    });
  });
  const dvm = curationViewModel(dialogClient);
  await dvm.toggle('mark', 'image', 'imgD', false);
  const refreshGen = dvm.beginRead();
  dvm.syncFromRead(refreshGen, [
    { type: 'image', id: 'imgD', liked: true, marked: true },
  ]);
  // Lightbox still passes stale prop marked=false -> isActive MUST still return true!
  expect(dvm.isActive('mark', 'image', 'imgD', false)).toBe(true);
  // Pressing M again MUST send DELETE (not PUT) and return to false
  await dvm.toggle('mark', 'image', 'imgD', false);
  expect(methods).toEqual(['PUT', 'DELETE']);
  expect(dvm.isActive('mark', 'image', 'imgD', false)).toBe(false);

  // R3-06: Reverse-order summary delivery (rev 20 then stale rev 15) keeps newer total
  dvm.setSummary({
    likes: emptyCurationSummary().likes,
    marks: emptyCurationSummary().marks,
    revision: 20,
  });
  dvm.setSummary({
    likes: { series: 0, model: 0, album: 0, video: 0, image: 9, total: 9 },
    marks: emptyCurationSummary().marks,
    revision: 15,
  });
  expect(dvm.summary.likes.total).toBe(0);
});

test('global search viewmodel handles shortcuts, stale query cancellation and tabs', async () => {
  expect(
    isGlobalSearchShortcut({ key: 'k', metaKey: true, target: null }),
  ).toBe(true);
  expect(
    isGlobalSearchShortcut({ key: 'K', ctrlKey: true, target: null }),
  ).toBe(true);
  expect(
    isGlobalSearchShortcut({
      key: '/',
      target: { tagName: 'DIV' } as unknown as EventTarget,
    }),
  ).toBe(true);
  expect(
    isGlobalSearchShortcut({
      key: '/',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    }),
  ).toBe(false);
  expect(
    isEditableTarget({ isContentEditable: true } as unknown as EventTarget),
  ).toBe(true);
  expect(
    isGlobalSearchShortcut({ key: 'k', metaKey: true, isComposing: true }),
  ).toBe(false);

  expect(
    firstNonEmptySearchTab({
      series: 0,
      model: 0,
      album: 0,
      video: 2,
      image: 0,
      total: 2,
    }),
  ).toBe('video');
  expect(firstNonEmptySearchTab(emptySearchResponse().counts)).toBe('model');

  const resolvers: Array<() => void> = [];
  const client = createClient(
    (url) =>
      new Promise<Response>((resolve) => {
        resolvers.push(() =>
          resolve(
            new Response(
              JSON.stringify({
                ...emptySearchResponse(url),
                counts: {
                  series: 0,
                  model: 1,
                  album: 0,
                  video: 0,
                  image: 0,
                  total: 1,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
        );
      }),
  );

  const vm = searchViewModel(client);
  expect((await vm.queryPalette('   '))?.query).toBe('');
  expect((await vm.queryPage('', 'album'))?.query).toBe('');

  const p1 = vm.queryPalette('old');
  const p2 = vm.queryPalette('new');
  resolvers[1]();
  resolvers[0]();
  expect(await p1).toBeNull();
  expect((await p2)?.counts.model).toBe(1);

  const p3 = vm.queryPage('clara', 'album', 2, 50);
  resolvers[2]();
  expect((await p3)?.counts.model).toBe(1);

  // #16 cancel() invalidates an in-flight search request
  const p4 = vm.queryPalette('cancel-me');
  const cancelSeq = vm.cancel();
  expect(vm.isCurrent(cancelSeq)).toBe(true);
  resolvers[3]();
  expect(await p4).toBeNull();
});

test('PIN auth, model detail, album lightbox mapping, slideshow, masonry and settings viewmodels work', async () => {
  const client = createClient((url) => {
    if (url === '/api/auth/unlock') return ok({ ok: true });
    if (url === '/api/auth/status')
      return ok({ enabled: true, unlocked: true });
    if (url === '/api/auth/lock') return ok({ ok: true });
    if (url === '/api/settings')
      return ok({
        pinEnabled: true,
        pin: '0000',
        mediaRoot: '/archive',
        slideInterval: 3,
        gridColumns: 4,
      });
    return ok({ ok: true });
  });

  const auth = authViewModel(client);
  auth.input('1');
  auth.input('2');
  auth.backspace();
  expect(auth.pin).toBe('1');
  await expect(auth.unlock()).rejects.toThrow('Enter at least 4 digits');
  auth.input('2');
  auth.input('3');
  auth.input('4');
  await auth.unlock();
  expect(auth.pin).toBe('');
  await auth.status();
  await auth.lock();
  expect(auth.clear()).toBe('');

  const detailVm = modelDetailViewModel(client);
  await detailVm.load('m1', { series: 'studio' });
  expect(plural(1, 'set')).toBe('1 set');
  expect(plural(5, 'set')).toBe('5 sets');
  expect(issueRange(null, null)).toBeNull();
  expect(issueRange(12, 12)).toBe('No.012');
  expect(issueRange(120, 12)).toBe('No.012–0120'.replace('0120', '120'));
  expect(albumCaption('No.1300 Clara Lin - Daylight', 'Clara Lin')).toBe(
    'Daylight',
  );
  expect(
    playback(
      {
        id: 'v1',
        series: 'studio',
        model: 'm1',
        group: 'Film',
        name: 'a.mp4',
        title: 'a',
        number: 1,
      },
      false,
    ),
  ).toEqual({ native: true, unavailable: false });
  expect(
    playback(
      {
        id: 'v2',
        series: 'studio',
        model: 'm1',
        group: 'Film',
        name: 'a.wmv',
        title: 'a',
        number: 1,
      },
      false,
    ),
  ).toEqual({ native: false, unavailable: true });

  const albumVm = albumViewModel(client);
  await albumVm.load('a1');
  expect(albumColumns(6, 400)).toBe(2);
  expect(albumColumns(6, 700)).toBe(3);
  expect(albumColumns(6, 1440)).toBe(6);
  expect(adjacentIndices(5, 0)).toEqual([1]);
  expect(adjacentIndices(5, 2)).toEqual([1, 3]);

  const sampleAlbum: AlbumDetail = {
    id: 'a1',
    series: 'studio',
    seriesName: 'Studio',
    model: 'm1',
    modelName: 'Clara Lin',
    modelKey: 'clara lin',
    group: 'Editorial',
    kind: 'photo',
    name: 'No.100 Clara Lin',
    title: 'No.100 Clara Lin',
    number: 100,
    path: 'Studio-Editorial/No.100 Clara Lin',
    cover: 'a1',
    coverIndex: 0,
    count: 1,
    liked: false,
    marked: false,
    images: [
      {
        id: 'img1',
        albumId: 'a1',
        idx: 0,
        filename: '01.jpg',
        width: 600,
        height: 800,
        liked: true,
        marked: false,
      },
    ],
    dimensions: [[600, 800]],
  };
  expect(albumToLightboxPhotos(sampleAlbum)[0]).toMatchObject({
    id: 'img1',
    title: 'No.100',
    subtitle: 'Clara Lin',
    width: 600,
    height: 800,
    liked: true,
  });

  // 3-tier Lightbox preload window, HD preview selection, album previews and viewport image load queue
  expect(adjacentIndices(5, 2)).toEqual([1, 3]);
  expect(preloadIndices(5, 1)).toEqual([2, 3, 0]);
  expect(preloadIndices(5, 0)).toEqual([1, 2]);
  expect(preloadIndices(5, 4)).toEqual([3]);
  expect(preloadIndices(1, 0)).toEqual([]);
  expect(shouldUseHdPreview(undefined)).toBe(false);
  expect(
    shouldUseHdPreview({ width: 1200, height: 1800, sizeBytes: 800000 }),
  ).toBe(false);
  expect(shouldUseHdPreview({ width: 4000, height: 6000 })).toBe(true);
  expect(shouldUseHdPreview({ width: 1200, height: 2400 })).toBe(true);
  expect(
    shouldUseHdPreview({ width: 1200, height: 1200, sizeBytes: 2_500_000 }),
  ).toBe(true);

  await albumVm.loadPreviews('a1', 0, 24);
  expect(albumColumns(6, 400)).toBe(2);
  expect(albumColumns(6, 600)).toBe(3);

  const queue = createImageLoadQueue(2);
  const grantedOrder: string[] = [];
  queue.acquire('a', 10, () => grantedOrder.push('a'));
  queue.acquire('b', 20, () => grantedOrder.push('b'));
  queue.acquire('c', 30, () => grantedOrder.push('c'));
  queue.acquire('d', 5, () => grantedOrder.push('d'));
  // Promote c, then cancel c before grant
  queue.acquire('c', 1, () => grantedOrder.push('c'));
  queue.cancel('c');
  // Re-acquiring active key calls grant immediately
  queue.acquire('a', 0, () => grantedOrder.push('a-again'));
  expect(queue.activeCount).toBe(2);
  expect(queue.waitingCount).toBe(1);
  queue.release('a');
  expect(grantedOrder).toEqual(['a', 'b', 'a-again', 'd']);
  queue.clear();
  expect(queue.activeCount).toBe(0);

  const sampleImg: ImageItem = {
    id: 'img1',
    albumId: 'a1',
    idx: 0,
    filename: '01.jpg',
    width: 600,
    height: 800,
    relPath: 'Studio-Editorial/No.100 Clara Lin/01.jpg',
    albumTitle: 'Editorial',
    albumNumber: null,
    albumGroup: 'Editorial',
    modelId: 'm1',
    modelName: 'Clara Lin',
    seriesId: 'studio',
    seriesName: 'Studio',
    liked: false,
    marked: true,
  };
  expect(imagesToLightboxPhotos([sampleImg])[0]).toMatchObject({
    id: 'img1',
    title: 'Editorial',
    subtitle: 'Clara Lin · Studio',
    marked: true,
  });

  const lb = lightboxViewModel(lightboxState(2));
  lb.open(0, true);
  lb.key('ArrowRight', 3);
  lb.key('ArrowLeft', 3);
  lb.key('+', 3);
  lb.pan(10, 20);
  lb.fit();
  lb.key('-', 3);
  lb.key(' ', 3);
  lb.film();
  lb.interval(5);
  lb.interval(8);
  expect(lb.state.interval).toBe(8);
  lb.swipe(200, 50, 3);
  lb.open(0, true);
  lb.syncIndex(2);
  expect(lb.state.index).toBe(2);
  expect(lb.state.playing).toBe(true);
  lb.open(0, true);
  for (let i = 0; i < 80; i++) lb.tick(3);
  expect(lb.state.index).toBe(1);
  lb.key('Escape', 3);
  expect(lb.state.index).toBeNull();

  // Stage geometry, zoom-at-point, rotation fit, minimap, shuffle, and source adapters
  expect(clampStageValue(15, 0, 10)).toBe(10);
  expect(clampPanOffset({ x: 999, y: -999 }, 2, 1200, 900, 1440, 900)).toEqual({
    x: 480,
    y: -450,
  });
  expect(computeContainBox(0, 0, 1440, 900).dh).toBeCloseTo(900);
  const rot0 = computeRotationFit(1200, 1600, 1440, 900, 0);
  expect(rot0.scale).toBe(1);
  const rot90 = computeRotationFit(1200, 1600, 1440, 900, 90);
  expect(rot90.scale).toBeGreaterThan(1);
  const zoomed = computeZoomAtPoint({
    zoom: 1,
    nextZoom: 2,
    pan: { x: 0, y: 0 },
    cx: 800,
    cy: 500,
    viewportWidth: 1440,
    viewportHeight: 900,
    boxWidth: 1200,
    boxHeight: 900,
  });
  expect(zoomed.zoom).toBe(2);
  expect(
    computeZoomAtPoint({
      zoom: 2,
      nextZoom: 1,
      pan: zoomed.pan,
      cx: 720,
      cy: 450,
      viewportWidth: 1440,
      viewportHeight: 900,
      boxWidth: 1200,
      boxHeight: 900,
    }),
  ).toEqual({ zoom: 1, pan: { x: 0, y: 0 } });
  const mm = computeMinimapRect({
    pan: zoomed.pan,
    zoom: zoomed.zoom,
    boxWidth: 1200,
    boxHeight: 900,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  expect(mm.widthPct).toBeLessThanOrEqual(100);
  expect(buildShuffleOrder(0, 0)).toEqual([]);
  const shuffled = buildShuffleOrder(4, 2, () => 0.1);
  expect(shuffled[0]).toBe(2);
  expect(shuffled.length).toBe(4);
  expect(formatMegapixels(1920, 1280)).toBe('2.5 MP');
  expect(formatMegapixels(0, 100)).toBeNull();
  expect(formatStageBytes(2_500_000)).toBe('2.50 MB');
  expect(formatStageBytes(45_000)).toBe('45 KB');
  expect(formatStageBytes(512)).toBe('512 B');
  expect(formatStageBytes(null)).toBeNull();

  const cinemaStage = cinemaItemToStageSource({
    id: 'c1',
    series: 'movies',
    seriesName: 'Movies',
    titleId: 't1',
    titleName: 'Sample Film',
    seasonId: null,
    seasonNumber: 1,
    episodeNumber: 3,
    partIndex: 0,
    filename: 'sample.mp4',
    title: 'Episode 3',
    airDate: null,
    relPath: 'sample.mp4',
    container: 'mp4',
    resolution: '1080p',
    hdrTag: null,
    videoCodec: 'h264',
    audioCodec: 'aac',
    width: 1920,
    height: 1080,
    durationSec: 120,
    webPlayable: true,
    subtitleCount: 0,
    subtitles: [],
    progress: null,
    sizeBytes: 1000,
    mtimeMs: 1,
    liked: true,
    marked: false,
  });
  expect(cinemaStage).toMatchObject({
    kind: 'cinema',
    curationKind: 'media_item',
    code: 'S01E03',
    supportsProgress: true,
  });
  const studioStage = studioVideoToStageSource({
    id: 'v1',
    series: 'studio',
    seriesName: 'Studio',
    model: 'm1',
    modelName: 'Clara Lin',
    group: 'Studio-Film',
    name: 'HD1300 Clara Lin.mp4',
    title: 'HD1300 Clara Lin',
    number: 1300,
    liked: false,
    marked: true,
  });
  expect(studioStage).toMatchObject({
    kind: 'video',
    curationKind: 'video',
    code: 'No.1300',
    container: 'mp4',
    supportsProgress: false,
  });

  expect(computeMasonryAspect(600, 800)).toBeCloseTo(0.75);
  expect(computeMasonryAspect(null, null)).toBe(0.75);
  expect(resolveMasonryColumns(1200, 4)).toBeGreaterThanOrEqual(2);
  expect(
    computeMasonryPositions(3, 2, 600, 12, (_i, w) => w).placements.length,
  ).toBe(3);

  const settingsVm = settingsViewModel(client);
  await settingsVm.load();
  await settingsVm.save({ gridColumns: 5 });
  await settingsVm.scan();
  await expect(settingsVm.save({ pin: '12' })).rejects.toThrow('4–8 digits');
  await expect(settingsVm.save({ slideInterval: 9 })).rejects.toThrow(
    'Invalid slide interval',
  );
  await expect(settingsVm.save({ gridColumns: 9 })).rejects.toThrow(
    'Invalid grid columns',
  );

  // Multi-select filter ViewModel & repeated query serialization
  expect(
    buildQuery({
      series: ['studio', 'portfolio', ''],
      group: ['Editorial'],
      crossSeries: true,
    }),
  ).toBe('?series=studio&series=portfolio&group=Editorial&crossSeries=1');

  const opts = [
    { value: 'studio', label: 'Studio Archive', meta: '12' },
    { value: 'portfolio', label: 'Portfolio Series', meta: '8' },
    { value: 'editorial', label: 'Editorial Light', keywords: 'outdoor' },
  ];
  expect(filterMultiOptions(opts, '').map((o) => o.value)).toEqual([
    'studio',
    'portfolio',
    'editorial',
  ]);
  expect(filterMultiOptions(opts, 'studio 12').map((o) => o.value)).toEqual([
    'studio',
  ]);
  expect(filterMultiOptions(opts, 'OUTDOOR').map((o) => o.value)).toEqual([
    'editorial',
  ]);
  expect(toggleMultiValue([], 'studio')).toEqual(['studio']);
  expect(toggleMultiValue(['studio', 'portfolio'], 'studio')).toEqual([
    'portfolio',
  ]);
  expect(selectVisibleValues(['studio'], opts.slice(1))).toEqual([
    'studio',
    'portfolio',
    'editorial',
  ]);
  expect(clearVisibleValues(['studio', 'portfolio'], [opts[0]], true)).toEqual([
    'portfolio',
  ]);
  expect(clearVisibleValues(['studio', 'portfolio'], [opts[0]], false)).toEqual(
    [],
  );
  expect(
    formatMultiTriggerLabel([], opts, {
      placeholder: 'All series',
      summaryLabel: 'Series',
    }),
  ).toBe('All series');
  expect(
    formatMultiTriggerLabel(['studio'], opts, {
      placeholder: 'All series',
      summaryLabel: 'Series',
    }),
  ).toBe('Studio Archive');
  expect(
    formatMultiTriggerLabel(['missing'], opts, {
      placeholder: 'All series',
      summaryLabel: 'Series',
    }),
  ).toBe('missing');
  expect(
    formatMultiTriggerLabel(['studio', 'portfolio'], opts, {
      placeholder: 'All series',
      summaryLabel: 'Series',
    }),
  ).toBe('Series (2)');

  // History API router, typed state, scroll restoration and bounded PageStateCache
  const cache = createPageStateCache(2);
  cache.set('a', { n: 1 });
  cache.set('b', { n: 2 });
  expect(cache.get<{ n: number }>('a')).toEqual({ n: 1 });
  cache.set('c', { n: 3 }); // evicts 'b' (LRU)
  expect(cache.size()).toBe(2);
  expect(cache.get('b')).toBeUndefined();
  expect(cache.get<{ n: number }>('a')).toEqual({ n: 1 });
  cache.delete('a');
  expect(cache.size()).toBe(1);
  cache.clear();
  expect(cache.size()).toBe(0);

  expect(isFolioHistoryState(null)).toBe(false);
  expect(isFolioHistoryState({ __folio: 1, idx: -1, key: 'k', depth: 0 })).toBe(
    false,
  );
  expect(isFolioHistoryState({ __folio: 1, idx: 0, key: 'k', depth: 0 })).toBe(
    true,
  );

  // Simulated browser History API stack
  const entries: { path: string; state: unknown }[] = [
    { path: '/models/', state: null },
  ];
  let cursor = 0;
  let manualScroll = false;
  const goLog: number[] = [];
  const adapter = {
    getPath: () => entries[cursor].path,
    getState: () => entries[cursor].state,
    pushState(state: unknown, nextPath: string) {
      entries.splice(cursor + 1);
      entries.push({ path: nextPath, state });
      cursor = entries.length - 1;
    },
    replaceState(state: unknown, nextPath: string) {
      entries[cursor] = { path: nextPath, state };
    },
    go(delta: number) {
      goLog.push(delta);
      cursor = Math.max(0, Math.min(entries.length - 1, cursor + delta));
    },
    setManualScrollRestoration() {
      manualScroll = true;
    },
  };

  const router = createHistoryRouter(adapter, { maxScrollEntries: 4 });
  expect(manualScroll).toBe(true);
  expect(router.current().path).toBe('/models');
  expect(router.canGoBack()).toBe(false);
  expect(router.back(100)).toBe(false);

  // Re-clicking same path scrolls to top without pushing duplicate history
  expect(router.navigate({ page: 'models' }, 'root', 120)).toMatchObject({
    path: '/models',
    restoreScroll: 0,
    canGoBack: false,
  });

  // Drill down: /models -> /models/m1 -> replace series scope -> /albums/a1
  const toModel = router.navigate({ page: 'model', id: 'm1' }, 'push', 640);
  expect(toModel).toMatchObject({
    path: '/models/m1',
    depth: 1,
    canGoBack: true,
    restoreScroll: 0,
  });
  router.navigate({ page: 'model', id: 'm1', series: 'studio' }, 'replace', 90);
  expect(entries[cursor].path).toBe('/models/m1?series=studio');
  const toAlbum = router.navigate({ page: 'album', id: 'a1' }, 'push', 320);
  expect(toAlbum).toMatchObject({
    path: '/albums/a1',
    depth: 2,
    canGoBack: true,
  });

  // Breadcrumb jump directly to ancestor /models uses history.go(-2)
  expect(router.navigatePath('/models', 150)).toBeNull();
  expect(goLog[goLog.length - 1]).toBe(-2);
  const popToModels = router.handlePopState(
    entries[cursor].path,
    entries[cursor].state,
    150,
  );
  expect(popToModels).toMatchObject({
    path: '/models',
    depth: 0,
    canGoBack: false,
    restoreScroll: 640,
    restored: true,
  });

  // Browser Forward back to /models/m1?series=studio restores its scroll
  adapter.go(1);
  expect(
    router.handlePopState(entries[cursor].path, entries[cursor].state, 640),
  ).toMatchObject({
    path: '/models/m1?series=studio',
    depth: 1,
    canGoBack: true,
    restoreScroll: 320,
    restored: true,
  });

  // Back button pops via history.go(-1)
  expect(router.back(210)).toBe(true);
  expect(goLog[goLog.length - 1]).toBe(-1);
  expect(
    router.handlePopState(entries[cursor].path, entries[cursor].state, 210),
  ).toMatchObject({
    path: '/models',
    restoreScroll: 640,
    restored: true,
  });

  // Non-ancestor navigatePath pushes cleanly; same-path returns top; sidebar root sets depth 0
  expect(router.navigatePath('/models', 40)).toMatchObject({
    path: '/models',
    restoreScroll: 0,
  });
  expect(router.navigatePath('/favorites', 40)).toMatchObject({
    path: '/favorites',
    depth: 1,
    canGoBack: true,
  });
  expect(
    router.navigate(
      { page: 'series', id: 'studio', view: 'models' },
      'root',
      20,
    ),
  ).toMatchObject({
    path: '/series/studio',
    depth: 0,
    canGoBack: false,
  });

  // Foreign/untagged popstate falls back cleanly to latest saved path scroll (40) and stamps state
  expect(router.handlePopState('/models', null, 15)).toMatchObject({
    path: '/models',
    depth: 0,
    restoreScroll: 40,
    restored: true,
  });

  // Browser adapter wires History API methods and manual scrollRestoration
  const histOps: string[] = [];
  const fakeHistory = {
    state: null as unknown,
    scrollRestoration: 'auto' as ScrollRestoration,
    pushState(s: unknown, _t: string, url?: string | URL | null) {
      this.state = s;
      histOps.push(`push:${String(url)}`);
    },
    replaceState(s: unknown, _t: string, url?: string | URL | null) {
      this.state = s;
      histOps.push(`replace:${String(url)}`);
    },
    go(delta?: number) {
      histOps.push(`go:${delta}`);
    },
  };
  const browserAdapter = createBrowserHistoryAdapter({
    location: { pathname: '/models', search: '' } as Location,
    history: fakeHistory as unknown as History,
  });
  browserAdapter.setManualScrollRestoration?.();
  expect(fakeHistory.scrollRestoration).toBe('manual');
  expect(browserAdapter.getPath()).toBe('/models');
  expect(browserAdapter.getState()).toBeNull();
  browserAdapter.pushState(
    { __folio: 1, idx: 1, key: 'k1', depth: 1 },
    '/likes',
  );
  browserAdapter.replaceState(
    { __folio: 1, idx: 1, key: 'k1', depth: 1 },
    '/marks',
  );
  browserAdapter.go(-1);
  expect(histOps).toEqual(['push:/likes', 'replace:/marks', 'go:-1']);

  // Boot adopting existing Folio history state
  const adopted = createHistoryRouter({
    ...adapter,
    getPath: () => '/models/m1/',
    getState: () => ({ __folio: 1, idx: 3, key: 'k-existing', depth: 1 }),
  });
  expect(adopted.current()).toMatchObject({
    path: '/models/m1',
    idx: 3,
    key: 'k-existing',
    depth: 1,
    canGoBack: true,
  });

  // Deep-link fallback back routes
  expect(
    resolveFallbackBackRoute(
      { page: 'album', id: 'a1' },
      { album: { model: 'm1', modelName: 'Clara Lin', series: 'studio' } },
    ),
  ).toEqual({
    route: { page: 'model', id: 'm1', series: 'studio' },
    label: 'Back to Clara Lin',
  });
  expect(
    resolveFallbackBackRoute(
      { page: 'model', id: 'm1', series: 'studio' },
      { seriesName: 'Studio Archive' },
    ),
  ).toEqual({
    route: { page: 'series', id: 'studio', view: 'models' },
    label: 'Back to Studio Archive',
  });
  expect(resolveFallbackBackRoute({ page: 'model', id: 'm1' })).toEqual({
    route: { page: 'models' },
    label: 'Back to Models',
  });
  expect(
    resolveFallbackBackRoute(
      { page: 'title', id: 't1' },
      { title: { series: 'movies', seriesName: 'Movies' } },
    ),
  ).toEqual({
    route: { page: 'cinema', id: 'movies' },
    label: 'Back to Movies',
  });
  expect(resolveFallbackBackRoute({ page: 'models' })).toBeNull();
});

test('cinema viewmodel helpers cover year presets, sorts, episode codes, facets, and subtitles', () => {
  expect(YEAR_PRESETS.length).toBeGreaterThanOrEqual(5);
  expect(ITEM_COUNT_PRESETS.length).toBeGreaterThanOrEqual(4);
  expect(cinemaSortFields('movie')).toBe(CINEMA_SORT_FIELDS);
  expect(cinemaSortFields('tv')).toBe(CINEMA_TV_SORT_FIELDS);
  expect(cinemaSortFields()).toBe(CINEMA_SORT_FIELDS);

  expect(hasYearRangeFilter({})).toBe(false);
  expect(hasYearRangeFilter({ min: 2020 })).toBe(true);
  expect(hasYearRangeFilter({ max: 1999 })).toBe(true);
  expect(isSameYearRange({ min: 2020 }, { min: 2020 })).toBe(true);
  expect(isSameYearRange({ min: 2020 }, { min: 2020, max: 2025 })).toBe(false);

  expect(formatYearRangeLabel({})).toBe('All years');
  expect(formatYearRangeLabel({ min: 2020 })).toBe('2020s');
  expect(formatYearRangeLabel({ min: 2010, max: 2019 })).toBe('2010s');
  expect(formatYearRangeLabel({ max: 1989 })).toBe('Classic (≤1989)');
  expect(formatYearRangeLabel({ min: 2005, max: 2005 })).toBe('2005');
  expect(formatYearRangeLabel({ min: 2001, max: 2015 })).toBe('2001–2015');
  expect(formatYearRangeLabel({ min: 2015 })).toBe('2015+');
  expect(formatYearRangeLabel({ max: 1975 })).toBe('≤1975');

  expect(formatTitleKindLabel('show')).toBe('Series');
  expect(formatTitleKindLabel('collection')).toBe('Collection');
  expect(formatTitleKindLabel('movie')).toBe('Film');

  expect(formatEpisodeCode(1, 5)).toBe('S01E05');
  expect(formatEpisodeCode(null, 3)).toBe('E03');
  expect(formatEpisodeCode(null, null, 2)).toBe('#02');
  expect(formatEpisodeCode(null, null)).toBe('#01');

  expect(buildResolutionOptions(null)).toEqual([]);
  expect(buildContainerOptions(null)).toEqual([]);
  expect(buildKindOptions(null)).toEqual([]);

  const facets = {
    resolutions: { '1080p': 10, '4K': 5, unknown: 2, '720p': 0 },
    containers: { mkv: 12, mp4: 5, avi: 0 },
    kinds: { movie: 14, collection: 3, show: 0 },
    groups: { Movies: 17 },
    hdr: { DoVi: 2, HDR: 3, sdr: 12 },
    subtitles: { with: 10, bilingual: 6, without: 7 },
    playable: { direct: 5, external: 12 },
    yearRange: { min: 1994, max: 2024 },
  };
  expect(buildResolutionOptions(facets).map((o) => o.value)).toEqual([
    '4K',
    '1080p',
    'unknown',
  ]);
  expect(buildResolutionOptions(facets)[2].label).toBe('Unspecified');
  expect(buildContainerOptions(facets).map((o) => o.label)).toEqual([
    'MKV',
    'MP4',
  ]);
  expect(buildKindOptions(facets).map((o) => o.label)).toEqual([
    'Film',
    'Collection',
  ]);

  expect(
    formatSubtitleSummary({
      hasSubtitles: false,
      subtitleCount: 0,
      hasBilingualSub: false,
    }),
  ).toBeNull();
  expect(
    formatSubtitleSummary({
      hasSubtitles: true,
      subtitleCount: 1,
      hasBilingualSub: true,
    }),
  ).toBe('Bilingual');
  expect(
    formatSubtitleSummary({
      hasSubtitles: true,
      subtitleCount: 3,
      hasBilingualSub: true,
    }),
  ).toBe('Bilingual · 3');
  expect(
    formatSubtitleSummary({
      hasSubtitles: true,
      subtitleCount: 1,
      hasBilingualSub: false,
    }),
  ).toBe('Sub');
  expect(
    formatSubtitleSummary({
      hasSubtitles: true,
      subtitleCount: 2,
      hasBilingualSub: false,
    }),
  ).toBe('2 subs');
});

test('formatBytes formats zero, invalid, byte, binary unit and rollover sizes cleanly', () => {
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(-12)).toBe('0 B');
  expect(formatBytes(null)).toBe('0 B');
  expect(formatBytes(undefined)).toBe('0 B');
  expect(formatBytes(Number.NaN)).toBe('0 B');
  expect(formatBytes(512)).toBe('512 B');
  expect(formatBytes(1023.4)).toBe('1023 B');
  expect(formatBytes(1023.6)).toBe('1 KB');
  expect(formatBytes(1024)).toBe('1 KB');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(25 * 1024 * 1024 + 614 * 1024)).toBe('25.6 MB');
  expect(formatBytes(512 * 1024 * 1024)).toBe('512 MB');
  expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB');
  expect(formatBytes(Math.round(1.42 * 1024 ** 3))).toBe('1.42 GB');
  expect(formatBytes(2 * 1024 ** 4)).toBe('2 TB');
});

test('computeScrollFade and computeFabDodgeOffset handle edges and overlap cleanly', () => {
  expect(computeScrollFade(0, 600, 800)).toEqual({ left: false, right: false });
  expect(computeScrollFade(0, 900, 400)).toEqual({ left: false, right: true });
  expect(computeScrollFade(200, 900, 400)).toEqual({ left: true, right: true });
  expect(computeScrollFade(500, 900, 400)).toEqual({
    left: true,
    right: false,
  });

  const fab = { left: 1364, right: 1404, top: 824, bottom: 864 };
  // Obstacle far away vertically -> no dodge
  expect(
    computeFabDodgeOffset(fab, {
      left: 1180,
      right: 1388,
      top: 720,
      bottom: 754,
    }),
  ).toBe(0);
  // Obstacle to the left (no horizontal overlap) -> no dodge
  expect(
    computeFabDodgeOffset(fab, {
      left: 100,
      right: 400,
      top: 820,
      bottom: 854,
    }),
  ).toBe(0);
  // Obstacle overlapping bottom-right pagination -> lifts FAB cleanly above obstacle
  expect(
    computeFabDodgeOffset(fab, {
      left: 1180,
      right: 1388,
      top: 820,
      bottom: 854,
    }),
  ).toBe(-56);
});

test('set-count range helpers parse, compare and format bounds cleanly', () => {
  expect(SET_COUNT_PRESETS.length).toBeGreaterThanOrEqual(5);
  expect(parseNonNegativeInt('')).toBeUndefined();
  expect(parseNonNegativeInt('  ')).toBeUndefined();
  expect(parseNonNegativeInt('-1')).toBeUndefined();
  expect(parseNonNegativeInt('3.5')).toBeUndefined();
  expect(parseNonNegativeInt('0')).toBe(0);
  expect(parseNonNegativeInt(' 12 ')).toBe(12);
  expect(hasSetCountFilter({})).toBe(false);
  expect(hasSetCountFilter({ min: 2 })).toBe(true);
  expect(hasSetCountFilter({ max: 5 })).toBe(true);
  expect(isSameSetCountRange({ min: 1, max: 1 }, { min: 1, max: 1 })).toBe(
    true,
  );
  expect(isSameSetCountRange({ min: 1 }, { min: 1, max: 1 })).toBe(false);
  expect(formatSetCountLabel({})).toBe('All sets');
  expect(formatSetCountLabel({ min: 1, max: 1 })).toBe('1 set');
  expect(formatSetCountLabel({ min: 3, max: 3 })).toBe('3 sets');
  expect(formatSetCountLabel({ min: 2, max: 8 })).toBe('2–8 sets');
  expect(formatSetCountLabel({ min: 5 })).toBe('5+ sets');
  expect(formatSetCountLabel({ max: 1 })).toBe('≤ 1 set');
  expect(formatSetCountLabel({ max: 4 })).toBe('≤ 4 sets');
});

test('player viewmodel detects capabilities, formats clocks/badges, parses WebVTT cues, and plans seeks', () => {
  expect(PLAYER_SPEEDS).toContain(1);
  expect(SUBTITLE_SIZES).toEqual(['sm', 'md', 'lg']);

  const caps = detectClientMediaCapabilities({
    mediaSource: {
      isTypeSupported: (m) => m.includes('hvc1') || m.includes('opus'),
    },
    video: {
      canPlayType: (m) =>
        m.includes('ac-3') || m.includes('mpegurl') ? 'probably' : '',
    },
    matchMedia: () => ({ matches: true }),
  });
  expect(caps.hevc).toBe(true);
  expect(caps.hevc10).toBe(true);
  expect(caps.ac3).toBe(true);
  expect(caps.hdr).toBe(true);
  expect(caps.hlsNative).toBe(true);

  const emptyCaps = detectClientMediaCapabilities({
    mediaSource: null,
    video: null,
    matchMedia: null,
  });
  expect(emptyCaps.hevc).toBe(false);

  expect(formatClock(0)).toBe('0:00');
  expect(formatClock(75)).toBe('1:15');
  expect(formatClock(3665)).toBe('1:01:05');
  expect(formatRemainingClock(100, 3600)).toBe('-58:20');
  expect(formatBitrate(0)).toBe('');
  expect(formatBitrate(500_000)).toBe('500 kbps');
  expect(formatBitrate(42_500_000)).toBe('42.5 Mbps');

  expect(formatPlaybackModeBadge('direct', '4K')).toBe('Direct Play · 4K');
  expect(formatPlaybackModeBadge('remux', '4K')).toBe('Zero-Copy Remux · 4K');
  expect(formatPlaybackModeBadge('audio_transcode')).toBe('Audio Transcode');
  expect(formatPlaybackModeBadge('transcode', '720p')).toBe('Transcode · 720p');
  expect(formatPlaybackModeBadge('external_only')).toBe('External Player');

  expect(computeProgressRatio(30, 120)).toBe(0.25);
  expect(computeProgressRatio(50, 0)).toBe(0);
  expect(clampSubtitleOffset(0.37)).toBe(0.25);
  expect(clampSubtitleOffset(99)).toBe(30);
  expect(clampSubtitleOffset(Number.NaN)).toBe(0);

  const vtt = `WEBVTT

00:00:01.000 --> 00:00:04.000 line:8%
顶部标题

00:05.000 --> 00:09.000
你好世界
Hello World
`;
  const cues = parseWebVtt(vtt);
  expect(cues).toHaveLength(2);
  expect(cues[0].topAligned).toBe(true);
  expect(findActiveCues(cues, 2.5)).toHaveLength(1);
  expect(findActiveCues(cues, 6.0, 0.5)).toHaveLength(1);
  expect(findActiveCues([], 2)).toEqual([]);

  expect(splitBilingualLines('你好世界\nHello World')).toEqual({
    primary: '你好世界',
    secondary: 'Hello World',
  });
  expect(splitBilingualLines('Hello World\n你好世界')).toEqual({
    primary: '你好世界',
    secondary: 'Hello World',
  });
  expect(splitBilingualLines('Single line')).toEqual({
    primary: 'Single line',
    secondary: null,
  });

  // Progressive seek is always native
  expect(
    resolveSeekStrategy({
      targetSec: 120,
      startOffset: 0,
      bufferedRanges: [],
      protocol: 'progressive',
    }),
  ).toEqual({ type: 'native', videoTime: 120 });

  // HLS seek inside buffer -> instant 0ms native seek; outside -> restart HLS
  expect(
    resolveSeekStrategy({
      targetSec: 112,
      startOffset: 100,
      bufferedRanges: [[0, 24]],
      protocol: 'hls',
    }),
  ).toEqual({ type: 'native', videoTime: 12 });
  expect(
    resolveSeekStrategy({
      targetSec: 500,
      startOffset: 100,
      bufferedRanges: [[0, 24]],
      protocol: 'hls',
    }),
  ).toEqual({ type: 'restart_hls', startSec: 500 });

  // Resume candidate picks most recently watched unfinished episode
  const mockItem = (
    id: string,
    pos?: number,
    updatedAt = 0,
    completed = false,
  ) =>
    ({
      id,
      progress:
        pos !== undefined
          ? { positionSec: pos, durationSec: 1000, completed, updatedAt }
          : null,
    }) as unknown as import('../../src/api/types').CinemaItem;
  expect(resolveResumeCandidate([])).toBeNull();
  expect(
    resolveResumeCandidate([
      mockItem('e1', 990, 200, true),
      mockItem('e2', 120, 300, false),
      mockItem('e3', 40, 100, false),
    ])?.id,
  ).toBe('e2');
  expect(resolveResumeCandidate([mockItem('e1')])?.id).toBe('e1');
});

test('cinema poster themes, monograms, episode display, and cinema grid columns', () => {
  expect(CINEMA_POSTER_PALETTES.length).toBeGreaterThanOrEqual(10);
  const t1 = buildPosterTheme('title-dark-knight');
  const t2 = buildPosterTheme('title-dark-knight');
  const t3 = buildPosterTheme('');
  expect(t1).toEqual(t2);
  expect(t1.glowAX).toBeGreaterThanOrEqual(16);
  expect(t1.glowAY).toBeGreaterThanOrEqual(10);
  expect(t3.id).toBeTruthy();

  expect(
    extractPosterMonogram('蝙蝠侠：黑暗骑士', 'The Dark Knight', 2008),
  ).toBe('蝙');
  expect(extractPosterMonogram('The Dark Knight', null, 2008)).toBe('TD');
  expect(extractPosterMonogram('Dune', null, 2024)).toBe('DU');
  expect(extractPosterMonogram('   ', null, 1994)).toBe('94');
  expect(extractPosterMonogram('   ', null, null)).toBe('F');

  expect(formatEpisodeDisplay(1, 3, 0)).toEqual({
    code: 'S01E03',
    badge: 'EP 03',
    shortNumber: '03',
    zhLabel: '第 3 集',
    seasonLabel: 'S01',
  });
  expect(formatEpisodeDisplay(null, 5, 0)).toEqual({
    code: 'E05',
    badge: 'EP 05',
    shortNumber: '05',
    zhLabel: '第 5 集',
    seasonLabel: null,
  });
  expect(formatEpisodeDisplay(null, null, 2)).toEqual({
    code: '#02',
    badge: 'PT 02',
    shortNumber: '02',
    zhLabel: '第 2 部分',
    seasonLabel: null,
  });
  expect(formatEpisodeDisplay(null, null, 0)).toEqual({
    code: '#01',
    badge: 'PT 01',
    shortNumber: '01',
    zhLabel: '正片',
    seasonLabel: null,
  });

  // Cinema and books grids align to their CSS breakpoints
  expect(resolveGridColumns(1140, 1440, 'cinema')).toBe(4);
  expect(resolveGridColumns(1140, 1440, 'books')).toBe(4);
  expect(resolveGridColumns(1200, 1440, 'books')).toBe(5);
  expect(resolveGridColumns(1140, 1440, 'gallery')).toBe(5);
  expect(resolveGridColumns(600, 720, 'cinema')).toBe(3);
  expect(resolveGridColumns(600, 720, 'books')).toBe(3);
  expect(resolveGridColumns(360, 390, 'cinema')).toBe(2);
  expect(resolveGridColumns(360, 390, 'books')).toBe(2);
});

test('buffer hysteresis gate, contiguous buffer calculation, hls.js config and 3-tier recovery', () => {
  // Contiguous buffer ignores disjoint future ranges separated by holes > 0.5s
  expect(computeContiguousBufferAhead([], 10)).toBe(0);
  expect(
    computeContiguousBufferAhead(
      [
        [0, 12],
        [12.3, 25],
        [40, 60],
      ],
      10,
    ),
  ).toBeCloseTo(15, 3);
  expect(computeContiguousBufferAhead([[20, 40]], 10)).toBe(0);

  // Startup & rebuffer hysteresis gates
  const startWait = evaluateBufferGate({
    phase: 'startup',
    bufferAheadSec: 1.25,
    durationSec: 3600,
    currentTime: 0,
  });
  expect(startWait.ready).toBe(false);
  expect(startWait.pct).toBe(50);

  const startReady = evaluateBufferGate({
    phase: 'startup',
    bufferAheadSec: 3.0,
    durationSec: 3600,
    currentTime: 0,
  });
  expect(startReady.ready).toBe(true);
  expect(startReady.pct).toBe(100);

  const rebufWait = evaluateBufferGate({
    phase: 'rebuffering',
    bufferAheadSec: 2.0,
    durationSec: 3600,
    currentTime: 100,
  });
  expect(rebufWait.ready).toBe(false);
  expect(rebufWait.targetSec).toBe(4.0);

  const rebufReady = evaluateBufferGate({
    phase: 'rebuffering',
    bufferAheadSec: 4.2,
    durationSec: 3600,
    currentTime: 100,
  });
  expect(rebufReady.ready).toBe(true);

  // Short clips (<12s) and near-end release immediately without hanging
  expect(
    evaluateBufferGate({
      phase: 'startup',
      bufferAheadSec: 1.1,
      durationSec: 6,
      currentTime: 0,
    }).ready,
  ).toBe(true);
  expect(
    evaluateBufferGate({
      phase: 'rebuffering',
      bufferAheadSec: 0.2,
      durationSec: 100,
      currentTime: 99.4,
    }).ready,
  ).toBe(true);

  // 3-tier recovery state machine
  expect(
    decideHlsRecovery({
      type: 'mediaError',
      fatal: false,
      networkRetries: 0,
      mediaRetries: 0,
    }),
  ).toEqual({ action: 'ignore' });
  expect(
    decideHlsRecovery({
      type: 'networkError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 0,
    }),
  ).toEqual({ action: 'retry_network', delayMs: 400, nextRetries: 1 });
  expect(
    decideHlsRecovery({
      type: 'networkError',
      fatal: true,
      details: 'fragLoadError',
      networkRetries: 6,
      mediaRetries: 0,
    }).action,
  ).toBe('fatal');
  expect(
    decideHlsRecovery({
      type: 'mediaError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 0,
      nowMs: 1000,
      lastMediaRecoveryMs: 0,
    }),
  ).toEqual({ action: 'recover_media', swapAudio: false, nextRetries: 1 });
  expect(
    decideHlsRecovery({
      type: 'mediaError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 1,
      nowMs: 5000,
      lastMediaRecoveryMs: 1000,
    }),
  ).toEqual({ action: 'recover_media', swapAudio: true, nextRetries: 2 });
  // Resets media retry budget after 30s healthy playback window
  expect(
    decideHlsRecovery({
      type: 'mediaError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 3,
      nowMs: 50_000,
      lastMediaRecoveryMs: 10_000,
    }),
  ).toEqual({ action: 'recover_media', swapAudio: false, nextRetries: 1 });
  expect(
    decideHlsRecovery({
      type: 'mediaError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 3,
      nowMs: 15_000,
      lastMediaRecoveryMs: 10_000,
    }).action,
  ).toBe('fatal');
  expect(
    decideHlsRecovery({
      type: 'otherError',
      fatal: true,
      networkRetries: 0,
      mediaRetries: 0,
    }).action,
  ).toBe('fatal');

  // Engine priority always prefers hls.js (MSE/MMS) over native black-box HLS
  expect(resolveHlsEngineOrder({ hlsJsSupported: true, hlsNative: true })).toBe(
    'hls.js',
  );
  expect(
    resolveHlsEngineOrder({ hlsJsSupported: false, hlsNative: true }),
  ).toBe('native');
  expect(
    resolveHlsEngineOrder({ hlsJsSupported: false, hlsNative: false }),
  ).toBe('unsupported');

  // Tuned hls.js config prevents live-edge jumps and allocates deep 4K buffers
  const cfg = buildHlsConfig();
  expect(cfg.startPosition).toBe(0);
  expect(cfg.liveSyncDurationCount).toBe(3);
  expect(cfg.liveMaxLatencyDurationCount).toBe(Number.POSITIVE_INFINITY);
  expect(cfg.liveMaxLatencyDurationCount).toBeGreaterThan(
    cfg.liveSyncDurationCount,
  );
  expect(cfg.maxLiveSyncPlaybackRate).toBe(1);
  expect(cfg.maxBufferLength).toBeGreaterThanOrEqual(60);
  expect(cfg.maxBufferSize).toBeGreaterThanOrEqual(200_000_000);
  expect(cfg.backBufferLength).toBe(45);
});

test('Timeline viewmodel, routing, navigation fallback, and client URLs work', async () => {
  const {
    formatTimelineDate,
    formatTimelineYearChipMeta,
    groupTimelineEventsByYear,
    resolveTimelineViewMode,
    timelineAssetToLightboxPhoto,
    timelineAssetToStageSource,
    timelineEventMetaLine,
    timelineTotalsSummary,
  } = await import('../../src/viewmodels/timelineViewModel');
  const {
    timelineLiveUrl,
    timelineRawUrl,
    timelineStreamUrl,
    timelineThumbUrl,
    timelineViewUrl,
  } = await import('../../src/api/client');

  expect(resolveTimelineViewMode('grid')).toBe('grid');
  expect(resolveTimelineViewMode('waterfall')).toBe('waterfall');
  expect(resolveTimelineViewMode(null)).toBe('waterfall');

  expect(parseRoute('/timeline/photos')).toEqual({
    page: 'timeline',
    id: 'photos',
    view: 'waterfall',
  });
  expect(parseRoute('/timeline/photos?view=grid&year=2024')).toEqual({
    page: 'timeline',
    id: 'photos',
    view: 'grid',
    year: 2024,
  });
  expect(parseRoute('/timeline/events/ev123')).toEqual({
    page: 'timeline_event',
    id: 'ev123',
  });
  expect(
    formatRoute({ page: 'timeline', id: 'photos', view: 'grid', year: 2024 }),
  ).toBe('/timeline/photos?view=grid&year=2024');
  expect(
    formatRoute({ page: 'timeline', id: 'photos', view: 'waterfall' }),
  ).toBe('/timeline/photos');
  expect(formatRoute({ page: 'timeline_event', id: 'ev123' })).toBe(
    '/timeline/events/ev123',
  );
  expect(
    resolveFallbackBackRoute(
      { page: 'timeline_event', id: 'ev123' },
      {
        timelineEvent: {
          series: 'photos',
          seriesName: 'Photo Timeline',
          year: 2024,
        },
      },
    ),
  ).toEqual({
    route: { page: 'timeline', id: 'photos', view: 'grid', year: 2024 },
    label: 'Back to Photo Timeline',
  });

  const sampleEvent = {
    id: 'ev1',
    series: 'tl',
    seriesName: 'Timeline',
    sourceDir: '.',
    year: 2024,
    eventDate: '2024-06-26',
    effectiveDate: '2024-06-26',
    folderName: '2024-06-26 Studio Session',
    title: 'Studio Session',
    relDir: '2024/2024-06-26 Studio Session',
    coverAssetId: 'a1',
    photoCount: 2,
    liveCount: 1,
    videoCount: 1,
    rawCount: 2,
    rawOnlyCount: 1,
    assetCount: 4,
    sizeBytes: 1024 * 1024 * 50,
    latestMtimeMs: 123456,
    liked: false,
    marked: false,
  };
  const grouped = groupTimelineEventsByYear([
    sampleEvent,
    { ...sampleEvent, id: 'ev2', year: 2021, eventDate: '2021-01-24' },
  ]);
  expect(grouped.map((g) => g.year)).toEqual([2024, 2021]);
  expect(formatTimelineDate('2024-06-26')).toBe('2024-06-26');
  expect(formatTimelineDate(null, '2016-05-01', 2016)).toBe('2016-05-01');
  expect(formatTimelineDate(null, null, 2016)).toBe('2016');
  expect(timelineEventMetaLine(sampleEvent)).toContain('2 photos');
  expect(timelineEventMetaLine(sampleEvent)).toContain('1 RAW');
  expect(timelineEventMetaLine(sampleEvent)).toContain('1 video');
  expect(
    timelineTotalsSummary({
      years: 10,
      events: 50,
      assets: 1200,
      photos: 1000,
      livePhotos: 40,
      videos: 100,
      raws: 300,
      rawOnly: 50,
      sizeBytes: 1024 * 1024 * 1024,
    }).length,
  ).toBeGreaterThanOrEqual(5);
  expect(
    formatTimelineYearChipMeta({
      year: 2024,
      events: 12,
      assets: 450,
      photos: 400,
      livePhotos: 10,
      videos: 40,
      raws: 100,
      rawOnly: 10,
      sizeBytes: 1000,
      coverAssetId: 'a1',
      firstDate: '2024-01-01',
      lastDate: '2024-12-31',
    }),
  ).toBe('12 events · 450');

  const liveAsset = {
    id: 'a1',
    series: 'tl',
    seriesName: 'Timeline',
    eventId: 'ev1',
    eventTitle: 'Studio Session',
    eventDate: '2024-06-26',
    effectiveDate: '2024-06-26',
    year: 2024,
    idx: 0,
    kind: 'live_photo' as const,
    filename: 'IMG_0001.JPG',
    stem: 'img_0001',
    relPath: '2024/2024-06-26 Studio Session/IMG_0001.JPG',
    ext: 'jpg',
    width: 1600,
    height: 1200,
    durationSec: null,
    sizeBytes: 250000,
    totalBytes: 5000000,
    mtimeMs: 999,
    capturedAt: 999,
    hasLiveVideo: true,
    liveVideoRelPath: '2024/2024-06-26 Studio Session/IMG_0001.MOV',
    liveVideoSizeBytes: 2000000,
    hasRaw: true,
    rawRelPath: '2024/2024-06-26 Studio Session/raw/IMG_0001.CR3',
    rawFormat: 'CR3',
    rawSizeBytes: 25000000,
    xmpRelPath: null,
    videoCodec: null,
    audioCodec: null,
    liked: true,
    marked: false,
  };
  const lbPhoto = timelineAssetToLightboxPhoto(liveAsset);
  expect(lbPhoto).toMatchObject({
    id: 'a1',
    entityType: 'timeline_asset',
    viewUrl: '/api/timeline/assets/a1/view?v=999',
    liveVideoUrl: '/api/timeline/assets/a1/live?v=999',
    rawDownloadUrl: '/api/timeline/assets/a1/raw',
    rawFormat: 'CR3',
    isRawOnly: false,
  });

  const rawOnlyPhoto = timelineAssetToLightboxPhoto({
    ...liveAsset,
    id: 'a2',
    kind: 'raw_photo',
    hasLiveVideo: false,
    liveVideoRelPath: null,
  });
  expect(rawOnlyPhoto.isRawOnly).toBe(true);
  expect(rawOnlyPhoto.downloadUrl).toBe('/api/timeline/assets/a2/raw');

  const stageVideo = timelineAssetToStageSource({
    ...liveAsset,
    id: 'v1',
    kind: 'video',
    filename: 'CLIP_01.MOV',
    ext: 'mov',
    durationSec: 18,
  });
  expect(stageVideo).toMatchObject({
    kind: 'timeline',
    id: 'v1',
    curationKind: 'timeline_asset',
    container: 'mov',
    fallbackDownloadUrl: '/api/timeline/assets/v1/stream?download=1',
  });

  expect(timelineThumbUrl('a1', 560, 42)).toBe(
    '/api/timeline/assets/a1/thumb?w=560&v=42',
  );
  expect(timelineViewUrl('a1', 42, true)).toBe(
    '/api/timeline/assets/a1/view?v=42&download=1',
  );
  expect(timelineLiveUrl('a1', 42)).toBe('/api/timeline/assets/a1/live?v=42');
  expect(timelineRawUrl('a1')).toBe('/api/timeline/assets/a1/raw');
  expect(timelineStreamUrl('a1', true)).toBe(
    '/api/timeline/assets/a1/stream?download=1',
  );

  // Client Timeline endpoints
  const seenUrls: string[] = [];
  const tlClient = createClient(async (url) => {
    seenUrls.push(url);
    return ok({ ok: true, items: [], years: [], totals: {} });
  });
  await tlClient.timelineYears('tl');
  await tlClient.timelineEvents('tl', { year: 2024, hasRaw: true });
  await tlClient.timelineAssets('tl', { kind: 'live_photo', page: 1 });
  await tlClient.timelineEvent('ev1');
  await tlClient.timelineEventPreviews('ev1', { page: 1, limit: 24 });
  await tlClient.startTimelinePlayback('v1', { quality: 'auto' });
  expect(seenUrls).toEqual([
    '/api/timeline/tl/years',
    '/api/timeline/tl/events?year=2024&hasRaw=1',
    '/api/timeline/tl/assets?kind=live_photo&page=1',
    '/api/timeline/events/ev1',
    '/api/timeline/events/ev1/previews?page=1&limit=24',
    '/api/timeline/assets/v1/play',
  ]);
});

test('Cinema metadata viewmodel formatters and client metadata endpoints work', async () => {
  const {
    buildMatchStatusOptions,
    formatMatchStatusLabel,
    formatRating,
    formatRuntime,
  } = await import('../../src/viewmodels/cinemaViewModel');

  expect(formatRating(8.54)).toBe('8.5');
  expect(formatRating(0)).toBeNull();
  expect(formatRating(null)).toBeNull();

  expect(formatRuntime(152)).toBe('2h 32m');
  expect(formatRuntime(120)).toBe('2h');
  expect(formatRuntime(45)).toBe('45m');
  expect(formatRuntime(0)).toBeNull();

  expect(formatMatchStatusLabel('matched')).toBe('Matched');
  expect(formatMatchStatusLabel('manual')).toBe('Locked match');
  expect(formatMatchStatusLabel('needs_review')).toBe('Needs review');
  expect(formatMatchStatusLabel('unmatched')).toBe('Local only');
  expect(formatMatchStatusLabel('pending')).toBe('Pending');

  const opts = buildMatchStatusOptions({
    total: 10,
    resolutions: {},
    containers: {},
    kinds: {},
    hdrTags: {},
    groups: {},
    matchStatuses: {
      matched: 5,
      manual: 1,
      needs_review: 2,
      unmatched: 1,
      pending: 1,
    },
    yearRange: null,
    withSubtitles: 0,
    bilingualSubtitles: 0,
    directPlayable: 0,
    hdrCount: 0,
  });
  expect(opts.map((o) => o.label)).toEqual([
    'All metadata',
    'Matched (6)',
    'Needs review (2)',
    'Local only (1)',
    'Pending (1)',
  ]);

  const seen: string[] = [];
  const mc = createClient(async (url, init) => {
    seen.push(`${init?.method || 'GET'} ${url}`);
    return ok({ ok: true, items: [], cache: { files: 0, bytes: 0 } });
  });
  await mc.metadataStatus('movies');
  await mc.testMetadataConnection({ tmdbProxyUrl: 'http://127.0.0.1:7890' });
  await mc.startMetadataScrape({ seriesId: 'movies', mode: 'missing' });
  await mc.stopMetadataScrape();
  await mc.clearArtworkCache();
  await mc.searchMetadata('Dark Knight', { type: 'movie', year: 2008 });
  await mc.matchTitle('t1', { tmdbId: 155, mediaType: 'movie' });
  expect(seen).toEqual([
    'GET /api/cinema/metadata/status?series=movies',
    'POST /api/cinema/metadata/test',
    'POST /api/cinema/metadata/scrape',
    'POST /api/cinema/metadata/stop',
    'POST /api/cinema/metadata/clear-cache',
    'GET /api/cinema/metadata/search?q=Dark+Knight&type=movie&year=2008',
    'POST /api/cinema/titles/t1/match',
  ]);
});
