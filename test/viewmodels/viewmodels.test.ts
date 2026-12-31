import { expect, test } from 'bun:test';
import { createClient, ApiError, thumb, full } from '../../src/api/client';
import type { Album, Index, Model, Settings } from '../../src/api/types';
import {
  albumCaption,
  albumViewModel,
  archiveState,
  archiveViewModel,
  authViewModel,
  adjacent,
  albumColumns,
  computeMasonryAspect,
  computeMasonryPositions,
  countBucket,
  detailItems,
  emptyCuration,
  emptyIndex,
  firstNonEmptyTab,
  formatRoute,
  hasCuration,
  issueRange,
  plural,
  lightboxState,
  lightboxViewModel,
  modelDetailViewModel,
  modelSummary,
  parseRoute,
  playback,
  readCuration,
  resolveMasonryColumns,
  seriesGroups,
  settingsViewModel,
  toggleCuration,
  PAGE_SIZE,
  paginate,
  paginationKey,
  paginationPage,
} from '../../src/viewmodels';

const album = {
  id: 'a',
  name: 'set',
  title: 'set',
  number: 12,
  group: 'Editorial',
  kind: 'photo',
  count: 3,
  images: ['1.jpg', '2.jpg', '3.jpg'],
  cover: '1.jpg',
} as Album;

const model = {
  id: 'm',
  series: 'studio',
  name: 'Maya',
  albums: [album],
  videos: [{ id: 'v', name: 'x.wmv', title: 'x', number: 2, group: 'Film' }],
  images: 3,
  latest: 12,
  first: 1,
  cover: 'a',
  groups: ['Editorial', 'Film'],
  issues: [1, 12],
} as Model;

const index = {
  scannedAt: 'now',
  duration: 1,
  series: {
    studio: {
      id: 'studio',
      name: 'Studio Archive',
      enabled: true,
      sources: [
        { dir: 'Studio-Editorial', kind: 'photo', group: 'Editorial' },
        { dir: 'Studio-Lookbook', kind: 'free', group: 'Lookbook' },
        { dir: 'Studio-Film', kind: 'video', group: 'Film' },
      ],
      groups: { Editorial: 1, Film: 1 },
      models: 1,
      albums: 1,
      images: 3,
      videos: 1,
    },
  },
  models: [model],
} as Index;

const client = (responses: Record<string, unknown> = {}) =>
  createClient(async (url) => {
    const value = responses[url];
    return new Response(
      JSON.stringify(
        value ??
          (url.includes('auth') ? { unlocked: true, enabled: true } : {}),
      ),
      { status: value instanceof Error ? 401 : 200 },
    );
  });

test('client injects fetch and exposes typed routes and errors', async () => {
  const seen: string[] = [];
  const api = createClient(async (url, init) => {
    seen.push(`${url}:${init?.method || 'GET'}`);
    return new Response(JSON.stringify({ error: 'bad' }), { status: 401 });
  });
  try {
    await api.index();
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(401);
  }
  expect(seen).toEqual(['/api/index:GET']);
  expect(await client({ '/api/index': index }).index()).toEqual(index);
});

test('router parses and formats hash routes cleanly', () => {
  expect(parseRoute('')).toEqual({ page: 'list' });
  expect(parseRoute('#/')).toEqual({ page: 'list' });
  expect(parseRoute('#/likes')).toEqual({ page: 'likes' });
  expect(parseRoute('#/favorites')).toEqual({ page: 'likes' });
  expect(parseRoute('#/marks')).toEqual({ page: 'marks' });
  expect(parseRoute('#/settings')).toEqual({ page: 'settings' });
  expect(parseRoute('#/models/abc%201')).toEqual({
    page: 'model',
    id: 'abc 1',
  });
  expect(parseRoute('#/albums/xyz')).toEqual({ page: 'album', id: 'xyz' });
  expect(parseRoute('#/unknown/path')).toEqual({ page: 'list' });
  expect(formatRoute({ page: 'list' })).toBe('#/');
  expect(formatRoute({ page: 'likes' })).toBe('#/likes');
  expect(formatRoute({ page: 'marks' })).toBe('#/marks');
  expect(formatRoute({ page: 'settings' })).toBe('#/settings');
  expect(formatRoute({ page: 'model', id: 'm1' })).toBe('#/models/m1');
  expect(formatRoute({ page: 'album', id: 'a1' })).toBe('#/albums/a1');
});

test('archive filters issue, dimension, letter, favorites and sorting', () => {
  expect(seriesGroups(index.series.studio)).toEqual([
    'Editorial',
    'Lookbook',
    'Film',
  ]);
  expect(seriesGroups(undefined)).toEqual([]);
  expect(
    archiveState(index, 'studio', 'No.12', 'all', '', 'albums').filtered,
  ).toEqual([model]);
  expect(
    archiveState(index, 'studio', 'Maya', 'video', 'M', 'name').filtered,
  ).toEqual([model]);
  expect(
    archiveState(index, 'studio', 'Maya', 'Editorial', 'Z', 'latest').filtered,
  ).toEqual([]);
  expect(
    archiveState(index, 'studio', '', 'photo', '', 'images').active?.images,
  ).toBe(3);
  expect(
    archiveState(index, 'studio', '', 'all', '', 'albums', ['m']).filtered,
  ).toEqual([model]);
  expect(
    archiveState(index, 'studio', '', 'all', '', 'albums', []).filtered,
  ).toEqual([]);
});

test('pagination is 100 per page and resets for filter, search, series, tab and sort keys', () => {
  const items = Array.from({ length: 205 }, (_, i) => i);
  expect(PAGE_SIZE).toBe(100);
  expect(paginate(items, 1)).toMatchObject({
    page: 1,
    pages: 3,
    start: 1,
    end: 100,
    total: 205,
  });
  expect(paginate(items, 2)).toMatchObject({
    page: 2,
    start: 101,
    end: 200,
    total: 205,
  });
  expect(paginate(items, 3).items).toEqual([200, 201, 202, 203, 204]);
  expect(paginate(items, 3)).toMatchObject({ start: 201, end: 205 });
  expect(paginate(items, 99).page).toBe(3);
  expect(paginate([], 2)).toMatchObject({
    page: 1,
    pages: 1,
    start: 0,
    end: 0,
    total: 0,
  });
  const archive = paginationKey('studio', 'query', 'all', '', 'albums');
  expect(paginationKey('studio', 'changed', 'all', '', 'albums')).not.toBe(
    archive,
  );
  expect(
    paginationPage(
      archive,
      paginationKey('studio', 'changed', 'all', '', 'albums'),
      3,
    ),
  ).toBe(1);
  expect(
    paginationPage(
      archive,
      paginationKey('studio', 'query', 'photo', '', 'albums'),
      3,
    ),
  ).toBe(1);
  expect(paginationPage(archive, archive, 3)).toBe(3);
  expect(paginationKey('studio', 'query', 'photo', '', 'albums')).not.toBe(
    archive,
  );
  expect(paginationKey('portfolio', 'query', 'all', '', 'albums')).not.toBe(
    archive,
  );
  expect(paginationKey('model', 'albums', 'all', 'latest')).not.toBe(
    paginationKey('model', 'videos', 'all', 'latest'),
  );
  expect(paginationKey('model', 'albums', 'all', 'latest')).not.toBe(
    paginationKey('model', 'albums', 'Editorial', 'latest'),
  );
  expect(paginationKey('model', 'albums', 'all', 'latest')).not.toBe(
    paginationKey('model', 'albums', 'all', 'oldest'),
  );
});

test('curation separates likes and marks across model, album and video layers', () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) || null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  expect(readCuration(null)).toEqual(emptyCuration());
  expect(firstNonEmptyTab(emptyCuration().likes)).toBe('models');

  let store = toggleCuration('like', 'album', 'a1', storage);
  expect(hasCuration(store, 'like', 'album', 'a1')).toBe(true);
  expect(hasCuration(store, 'like', 'model', 'a1')).toBe(false);
  expect(hasCuration(store, 'mark', 'album', 'a1')).toBe(false);
  expect(firstNonEmptyTab(store.likes)).toBe('albums');
  expect(countBucket(store.likes)).toBe(1);

  store = toggleCuration('mark', 'video', 'v1', storage);
  expect(firstNonEmptyTab(store.marks)).toBe('videos');
  store = toggleCuration('like', 'model', 'm1', storage);
  expect(firstNonEmptyTab(store.likes)).toBe('models');
  expect(countBucket(store.likes)).toBe(2);

  store = toggleCuration('like', 'album', 'a1', storage);
  expect(hasCuration(store, 'like', 'album', 'a1')).toBe(false);

  // Legacy migration
  const legacyMap = new Map<string, string>([
    ['folio-favorites', JSON.stringify(['m9', 'm9'])],
  ]);
  const migrated = readCuration({
    getItem: (k) => legacyMap.get(k) || null,
  });
  expect(migrated.likes.models).toEqual(['m9']);
});

test('archive polling stops when ready and can be stopped', async () => {
  let calls = 0;
  const seen: Index[] = [];
  const api = createClient(
    async () =>
      new Response(
        JSON.stringify({ ...index, scanning: ++calls === 1, ready: calls > 1 }),
      ),
  );
  const vm = archiveViewModel(api, (i) => seen.push(i), 5);
  await vm.refresh();
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(calls).toBe(2);
  expect(seen[1].ready).toBe(true);
  vm.stop();
});

test('PIN buffers digits, validates, clears and locks', async () => {
  const vm = authViewModel(client());
  expect(vm.input('1')).toBe('1');
  expect(vm.backspace()).toBe('');
  vm.input('0');
  vm.input('0');
  expect(vm.pin).toBe('00');
  try {
    await vm.unlock();
  } catch (e) {
    expect((e as Error).message).toContain('4');
  }
  vm.input('0');
  vm.input('0');
  await vm.unlock();
  expect(vm.pin).toBe('');
  await vm.lock();
  expect(vm.pin).toBe('');
  expect((await vm.status()).unlocked).toBe(true);
});

test('detail sorting, playback fallback and album columns', () => {
  const older = { ...album, id: 'b', number: 1, group: 'Portrait' };
  expect(detailItems([album, older], 'all', 'oldest')[0].id).toBe('b');
  expect(detailItems([album, older], 'Editorial', 'group')).toEqual([album]);
  expect(
    playback(
      { id: 'v', name: 'x.wmv', title: '', number: null, group: 'Film' },
      false,
    ).unavailable,
  ).toBe(true);
  expect(
    playback(
      { id: 'v', name: 'x.mp4', title: '', number: null, group: 'Film' },
      false,
    ).native,
  ).toBe(true);
  expect(albumColumns(6, 390)).toBe(2);
  expect(albumColumns(6, 700)).toBe(3);
  expect(adjacent(album, 0)).toEqual([1]);
});

test('lightbox navigation, zoom, pan, swipe, playback and filmstrip', () => {
  const vm = lightboxViewModel(lightboxState());
  expect(vm.open(1, true).index).toBe(1);
  expect(vm.move(1, 3).index).toBe(2);
  expect(vm.move(1, 3).index).toBe(0);
  expect(vm.zoom(5).zoom).toBe(4);
  expect(vm.pan(8, 9).pan).toEqual({ x: 8, y: 9 });
  expect(vm.fit().pan).toEqual({ x: 0, y: 0 });
  expect(vm.swipe(200, 20, 3).index).toBe(1);
  expect(vm.key('ArrowLeft', 3).index).toBe(0);
  expect(vm.film().film).toBe(false);
  expect(vm.interval(5).interval).toBe(5);
  expect(vm.interval(9).interval).toBe(5);
  expect(vm.close().index).toBeNull();
});

test('slideshow advances exactly at interval and respects pause', () => {
  const vm = lightboxViewModel();
  vm.open(0, true);
  vm.interval(2);
  for (let i = 0; i < 20; i++) vm.tick(3);
  expect(vm.state.index).toBe(1);
  vm.toggle();
  vm.tick(3);
  expect(vm.state.progress).toBe(0);
});

test('settings save and validation preserve session', async () => {
  const patches: unknown[] = [];
  const api = createClient(async (url, init) => {
    if (init?.method === 'PATCH') patches.push(JSON.parse(String(init.body)));
    return new Response(
      JSON.stringify({
        pinEnabled: true,
        pin: '1234',
        slideInterval: 5,
        gridColumns: 6,
      }),
    );
  });
  const vm = settingsViewModel(api);
  expect(
    (
      await vm.save({
        pin: '1234',
        slideInterval: 5,
        gridColumns: 6,
      } as Partial<Settings>)
    ).gridColumns,
  ).toBe(6);
  expect(patches).toHaveLength(1);
  await expect(vm.save({ pin: '1' })).rejects.toThrow('4–8');
  await expect(vm.save({ slideInterval: 9 })).rejects.toThrow('interval');
  await expect(vm.save({ gridColumns: 9 })).rejects.toThrow('columns');
  expect((await vm.load()).pin).toBe('1234');
  expect(await vm.scan()).toBeDefined();
});

test('client routes, URL helpers, viewmodel loaders and error branches', async () => {
  const routes: string[] = [];
  const api = createClient(async (url, init) => {
    routes.push(`${init?.method || 'GET'} ${url}`);
    return new Response(
      JSON.stringify(
        url === '/api/health'
          ? { ok: true, version: '0.3.2', scanning: false, ready: true }
          : url.startsWith('/api/models/')
            ? model
            : url.startsWith('/api/albums/')
              ? album
              : { ok: true },
      ),
    );
  });
  expect((await api.health()).ok).toBe(true);
  expect((await modelDetailViewModel(api).load('m')).id).toBe('m');
  expect((await albumViewModel(api).load('a')).id).toBe('a');
  expect(routes).toEqual([
    'GET /api/health',
    'GET /api/models/m',
    'GET /api/albums/a',
  ]);
  expect(thumb('a', 2, 320)).toBe('/api/thumb/a/2?w=320');
  expect(thumb('a')).toBe('/api/thumb/a/0?w=480');
  expect(full('a', 1)).toBe('/api/image/a/1');

  const empty = emptyIndex();
  expect(empty.models).toEqual([]);
  expect(modelSummary(model)).toEqual({ albums: 1, videos: 1, images: 3 });

  const otherModel = {
    ...model,
    id: 'm2',
    name: 'Alice',
    albums: [album, { ...album, id: 'a2' }],
    images: 10,
    latest: 5,
    free: true,
    groups: ['Lookbook'],
  } as Model;
  const multiIndex = { ...index, models: [model, otherModel] };
  expect(
    archiveState(multiIndex, 'studio', '', 'Lookbook', '', 'albums').filtered,
  ).toEqual([otherModel]);
  expect(
    archiveState(multiIndex, 'studio', '', 'all', '', 'latest').filtered[0].id,
  ).toBe('m');

  const seen: Index[] = [];
  const scanVm = archiveViewModel(
    createClient(async () => new Response(JSON.stringify(index))),
    (d) => seen.push(d),
  );
  expect(await scanVm.scan()).toEqual(index);
  expect(seen).toHaveLength(1);

  const failingAuth = authViewModel(
    createClient(
      async () =>
        new Response(JSON.stringify({ error: 'Wrong PIN' }), { status: 401 }),
    ),
  );
  failingAuth.input('1');
  failingAuth.input('2');
  expect(failingAuth.clear()).toBe('');
  for (const d of '1234') failingAuth.input(d);
  await expect(failingAuth.unlock()).rejects.toThrow('Wrong PIN');
  expect(failingAuth.pin).toBe('');

  const badStorage = {
    getItem: () => '{broken',
    setItem: () => {
      throw new Error('quota');
    },
  };
  expect(readCuration(badStorage)).toEqual(emptyCuration());
  expect(toggleCuration('like', 'model', 'x', badStorage).likes.models).toEqual(
    ['x'],
  );

  const lb = lightboxViewModel();
  lb.open(0, false);
  expect(lb.key('ArrowRight', 3).index).toBe(1);
  expect(lb.key(' ', 3).playing).toBe(true);
  expect(lb.key('+', 3).zoom).toBe(1.25);
  expect(lb.key('-', 3).zoom).toBe(1);
  expect(lb.key('x', 3).index).toBe(1);
  expect(lb.swipe(100, 90, 3).index).toBe(1);
  expect(lb.key('Escape', 3).index).toBeNull();
  expect(
    detailItems([album, { ...album, id: 'c', number: 2 }], 'all', 'latest')[0]
      .id,
  ).toBe('a');
});

test('masonry aspect, column resolution and shortest-column placement', () => {
  expect(computeMasonryAspect(800, 400)).toBe(2);
  expect(computeMasonryAspect(100, 1000)).toBe(0.42);
  expect(computeMasonryAspect(1000, 100)).toBe(2.4);
  expect(computeMasonryAspect(null, undefined)).toBe(3 / 4);
  expect(resolveMasonryColumns(0, 4)).toBe(4);
  expect(resolveMasonryColumns(390, 4)).toBe(2);
  expect(resolveMasonryColumns(1200, 4)).toBe(4);
  expect(resolveMasonryColumns(400, 6, 170, 12)).toBe(2);

  const layout = computeMasonryPositions(4, 2, 412, 12, (idx) =>
    idx === 0 ? 300 : 100,
  );
  expect(layout.placements[0]).toEqual({ x: 0, y: 0, width: 200, column: 0 });
  expect(layout.placements[1]).toEqual({ x: 212, y: 0, width: 200, column: 1 });
  expect(layout.placements[2].column).toBe(1);
  expect(layout.placements[3].column).toBe(1);
  expect(layout.totalHeight).toBe(324);
});

test('display helpers pluralize, compact issue ranges and trim captions', () => {
  expect(plural(1, 'set')).toBe('1 set');
  expect(plural(1200, 'frame')).toBe('1,200 frames');
  expect(issueRange(null, null)).toBeNull();
  expect(issueRange(7, 7)).toBe('No.007');
  expect(issueRange(null, 1300)).toBe('No.1300');
  expect(issueRange(1000, 1300)).toBe('No.1000–1300');
  expect(issueRange(1300, 1000)).toBe('No.1000–1300');
  expect(albumCaption('No.1300 Clara Lin', 'Clara Lin')).toBe('');
  expect(albumCaption('No.1300 Clara Lin 2026-01-02 Beach', 'Clara Lin')).toBe(
    'Beach',
  );
  expect(albumCaption('HD1301 Clara Lin [4K] - Rooftop', 'Clara Lin')).toBe(
    'Rooftop',
  );
  expect(albumCaption('Outdoor Session', '')).toBe('Outdoor Session');
});
