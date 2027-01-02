import { expect, test } from 'bun:test';
import { ApiError, createClient } from '../../src/api/client';
import type { Auth, Series } from '../../src/api/types';
import {
  CANONICAL_MODULES,
  CURATION_DOMAINS,
  DOMAIN_SUBTYPES,
  buildSidebarModel,
  curationViewModel,
  defaultRouteForSeries,
  emptyCurationCounts,
  emptyCurationSummary,
  emptyDomainCounts,
  emptySearchResponse,
  findFirstPublicRoute,
  firstNonEmptyCurationDomain,
  firstNonEmptySearchDomain,
  getRouteLockState,
  isDomainLockedByAuth,
  isDomainPartiallyLocked,
  isRouteInDomain,
  isSeriesLockedByAuth,
  moduleLabel,
  noteKey,
  searchViewModel,
} from '../../src/viewmodels';

const ok = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

function makeSeries(
  id: string,
  name: string,
  domain: Series['domain'],
  extra: Partial<Series> = {},
): Series {
  return {
    id,
    name,
    domain,
    enabled: true,
    sources: [],
    groups: {},
    models: 0,
    albums: 0,
    images: 0,
    videos: 0,
    cover: null,
    coverIndex: 0,
    liked: false,
    marked: false,
    ...extra,
  };
}

test('accessViewModel maps canonical modules, sidebar groups, and Scoped PIN locks', () => {
  expect(CANONICAL_MODULES.map((m) => m.label)).toEqual([
    'Cinema',
    'Moments',
    'Galleries',
    'Books',
    'Courses',
    'Radio',
  ]);
  expect(moduleLabel('visual')).toBe('Galleries');
  expect(moduleLabel('timeline')).toBe('Moments');
  expect(moduleLabel(null)).toBe('Galleries');

  const allSeries: Series[] = [
    makeSeries('movies', 'Movies', 'cinema', { titles: 10 }),
    makeSeries('tv', 'TV Shows', 'cinema', { titles: 4 }),
    makeSeries('timeline', 'Family Moments', 'timeline', { timelineEvents: 6 }),
    makeSeries('studio', 'Studio', 'visual', { models: 3, albums: 12 }),
    makeSeries('portfolio', 'Portfolio', 'visual', { models: 2, albums: 5 }),
    makeSeries('books', 'Books', 'books', { books: 8 }),
    makeSeries('courses', 'Courses', 'courses', { titles: 3 }),
    makeSeries('radio', 'Radio', 'radio', { titles: 5 }),
  ];

  expect(defaultRouteForSeries(allSeries[0])).toEqual({
    page: 'cinema',
    id: 'movies',
  });
  expect(defaultRouteForSeries(allSeries[2])).toEqual({
    page: 'timeline',
    id: 'timeline',
    view: 'waterfall',
  });
  expect(defaultRouteForSeries(allSeries[3])).toEqual({
    page: 'series',
    id: 'studio',
    view: 'models',
  });
  expect(defaultRouteForSeries(allSeries[5])).toEqual({
    page: 'books',
    id: 'books',
  });
  expect(defaultRouteForSeries(allSeries[6])).toEqual({
    page: 'courses',
    id: 'courses',
  });
  expect(defaultRouteForSeries(allSeries[7])).toEqual({
    page: 'radio',
    id: 'radio',
  });

  // Partial lock: visual domain + one cinema library ("tv") locked
  const partialAuth: Auth = {
    enabled: true,
    unlocked: false,
    hasProtection: true,
    allProtected: false,
    protectedDomains: ['visual'],
    protectedSeriesIds: ['tv'],
    lockedDomains: ['visual'],
    lockedSeriesIds: ['studio', 'portfolio', 'tv'],
  };

  expect(isSeriesLockedByAuth(partialAuth, allSeries[0])).toBe(false);
  expect(isSeriesLockedByAuth(partialAuth, allSeries[1])).toBe(true);
  expect(isSeriesLockedByAuth(partialAuth, allSeries[3])).toBe(true);
  expect(
    isSeriesLockedByAuth({ enabled: false, unlocked: true }, allSeries[3]),
  ).toBe(false);
  expect(
    isSeriesLockedByAuth(partialAuth, {
      id: 'custom',
      domain: 'books',
      locked: true,
    }),
  ).toBe(true);

  expect(isDomainLockedByAuth(partialAuth, 'visual', allSeries)).toBe(true);
  expect(isDomainLockedByAuth(partialAuth, 'cinema', allSeries)).toBe(false);
  expect(isDomainPartiallyLocked(partialAuth, 'cinema', allSeries)).toBe(true);
  expect(isDomainPartiallyLocked(partialAuth, 'books', allSeries)).toBe(false);
  expect(isDomainLockedByAuth(partialAuth, 'books', [])).toBe(false);

  const sidebar = buildSidebarModel(allSeries, partialAuth);
  expect(sidebar.media.map((e) => e.label)).toEqual([
    'Cinema',
    'Moments',
    'Galleries',
  ]);
  expect(sidebar.knowledge.map((e) => e.label)).toEqual([
    'Books',
    'Courses',
    'Radio',
  ]);
  expect(sidebar.media[0]).toMatchObject({
    domain: 'cinema',
    locked: false,
    partialLock: true,
    count: 10,
  });
  expect(sidebar.media[2]).toMatchObject({
    domain: 'visual',
    locked: true,
    count: 0,
  });

  // First public route picks Cinema -> movies (unlocked)
  expect(findFirstPublicRoute(partialAuth, allSeries)).toEqual({
    page: 'cinema',
    id: 'movies',
  });

  // When cinema & timeline & visual are all locked, lands on books
  const booksPublicAuth: Auth = {
    enabled: true,
    unlocked: false,
    hasProtection: true,
    allProtected: false,
    lockedDomains: ['cinema', 'timeline', 'visual'],
    lockedSeriesIds: ['movies', 'tv', 'timeline', 'studio', 'portfolio'],
  };
  expect(findFirstPublicRoute(booksPublicAuth, allSeries)).toEqual({
    page: 'books',
    id: 'books',
  });
  expect(findFirstPublicRoute(booksPublicAuth, [])).toEqual({
    page: 'series',
    id: '',
    view: 'models',
  });

  // Route lock checks across all route variants
  expect(
    getRouteLockState({ page: 'settings' }, partialAuth, allSeries),
  ).toEqual({
    locked: true,
    label: 'Settings',
  });
  expect(getRouteLockState({ page: 'models' }, partialAuth, allSeries)).toEqual(
    {
      locked: true,
      label: 'Galleries',
      domain: 'visual',
    },
  );
  expect(
    getRouteLockState(
      { page: 'model', id: 'm1', series: 'studio' },
      partialAuth,
      allSeries,
    ),
  ).toMatchObject({ locked: true, seriesId: 'studio' });
  expect(
    getRouteLockState({ page: 'model', id: 'm1' }, partialAuth, allSeries),
  ).toMatchObject({ locked: true, domain: 'visual' });
  expect(
    getRouteLockState({ page: 'cinema', id: 'tv' }, partialAuth, allSeries),
  ).toMatchObject({ locked: true, seriesId: 'tv' });
  expect(
    getRouteLockState({ page: 'cinema', id: 'movies' }, partialAuth, allSeries),
  ).toEqual({ locked: false, label: '' });
  expect(
    getRouteLockState({ page: 'album', id: 'a1' }, partialAuth, allSeries),
  ).toMatchObject({ locked: true, domain: 'visual' });
  expect(
    getRouteLockState({ page: 'title', id: 't1' }, booksPublicAuth, allSeries),
  ).toMatchObject({ locked: true, domain: 'cinema' });
  expect(
    getRouteLockState(
      { page: 'timeline_event', id: 'e1' },
      booksPublicAuth,
      allSeries,
    ),
  ).toMatchObject({ locked: true, domain: 'timeline' });
  expect(
    getRouteLockState(
      { page: 'course_title', id: 'c1' },
      partialAuth,
      allSeries,
    ),
  ).toEqual({ locked: false, label: '' });
  expect(
    getRouteLockState(
      { page: 'radio_title', id: 'r1' },
      partialAuth,
      allSeries,
    ),
  ).toEqual({ locked: false, label: '' });
  expect(getRouteLockState({ page: 'likes' }, partialAuth, allSeries)).toEqual({
    locked: false,
    label: '',
  });
  expect(
    getRouteLockState(
      { page: 'books', id: 'books' },
      {
        enabled: true,
        unlocked: false,
        hasProtection: true,
        allProtected: true,
      },
      allSeries,
    ),
  ).toEqual({ locked: true, label: 'Folio' });
  expect(
    getRouteLockState(
      { page: 'settings' },
      {
        enabled: true,
        unlocked: true,
        hasProtection: true,
        allProtected: false,
      },
      allSeries,
    ),
  ).toEqual({ locked: false, label: '' });

  // Active domain highlighting helper
  expect(
    isRouteInDomain({ page: 'cinema', id: 'movies' }, 'cinema', allSeries),
  ).toBe(true);
  expect(
    isRouteInDomain({ page: 'title', id: 't1' }, 'cinema', allSeries),
  ).toBe(true);
  expect(
    isRouteInDomain(
      { page: 'timeline', id: 'timeline', view: 'waterfall' },
      'timeline',
      allSeries,
    ),
  ).toBe(true);
  expect(
    isRouteInDomain(
      { page: 'timeline_event', id: 'e1' },
      'timeline',
      allSeries,
    ),
  ).toBe(true);
  expect(
    isRouteInDomain({ page: 'books', id: 'books' }, 'books', allSeries),
  ).toBe(true);
  expect(
    isRouteInDomain({ page: 'course_title', id: 'c1' }, 'courses', allSeries),
  ).toBe(true);
  expect(
    isRouteInDomain({ page: 'radio_title', id: 'r1' }, 'radio', allSeries),
  ).toBe(true);
  expect(isRouteInDomain({ page: 'models' }, 'visual', allSeries)).toBe(true);
  expect(
    isRouteInDomain({ page: 'album', id: 'a1' }, 'visual', allSeries),
  ).toBe(true);
  expect(
    isRouteInDomain(
      { page: 'series', id: 'studio', view: 'models' },
      'visual',
      allSeries,
    ),
  ).toBe(true);
  expect(isRouteInDomain({ page: 'likes' }, 'visual', allSeries)).toBe(false);
});

test('curationViewModel bookmark notes, domain helpers, searchViewModel domain query, and client locked ApiError work', async () => {
  expect(CURATION_DOMAINS).toHaveLength(6);
  expect(DOMAIN_SUBTYPES.radio.map((s) => s.value)).toEqual([
    'title',
    'media_item',
    'series',
  ]);
  expect(noteKey('book', 'b1')).toBe('book:b1');

  const counts = emptyCurationCounts();
  expect(firstNonEmptyCurationDomain(counts)).toBe('all');
  expect(
    firstNonEmptyCurationDomain({
      ...counts,
      total: 2,
      byDomain: { ...emptyDomainCounts(), books: 2 },
    }),
  ).toBe('books');
  expect(
    firstNonEmptyCurationDomain({
      ...counts,
      total: 3,
      byDomain: { ...emptyDomainCounts(), books: 2, radio: 1 },
    }),
  ).toBe('all');

  const emptySearch = emptySearchResponse('test');
  expect(firstNonEmptySearchDomain(emptySearch)).toBe('all');
  expect(
    firstNonEmptySearchDomain({
      ...emptySearch,
      domainCounts: { ...emptyDomainCounts(), radio: 4 },
    }),
  ).toBe('radio');

  const seen: { url: string; method?: string; body?: string }[] = [];
  let failSave = false;
  const client = createClient((url, init) => {
    seen.push({ url, method: init?.method, body: init?.body as string });
    if (url === '/api/locked-test') {
      return ok(
        {
          error: 'Unlock Folio to access this protected module',
          locked: true,
          scope: 'domain',
          domain: 'visual',
          seriesId: 'studio',
        },
        401,
      );
    }
    if (
      url.startsWith('/api/curations/mark/book/b1') &&
      init?.method === 'PUT'
    ) {
      if (failSave) return ok({ error: 'Failed' }, 500);
      const parsed = init.body ? JSON.parse(String(init.body)) : {};
      return ok({
        action: 'mark',
        entityType: 'book',
        entityId: 'b1',
        active: true,
        note: parsed.note ?? null,
        summary: {
          ...emptyCurationSummary(),
          marks: {
            ...emptyCurationCounts(),
            book: 1,
            total: 1,
            byDomain: { ...emptyDomainCounts(), books: 1 },
          },
          revision: 5,
        },
      });
    }
    if (url.startsWith('/api/curations/mark?')) {
      return ok({
        items: [],
        total: 0,
        page: 1,
        pageSize: 100,
        pages: 1,
        start: 0,
        end: 0,
        domainCounts: { all: 0, ...emptyDomainCounts() },
        subTypeCounts: {},
      });
    }
    if (url.startsWith('/api/search?')) {
      return ok({
        ...emptySearchResponse('rome'),
        domainCounts: { ...emptyDomainCounts(), books: 1 },
      });
    }
    return ok({});
  });

  // ApiError preserves locked/domain/seriesId metadata
  let caught: unknown;
  try {
    await client.seriesModels('locked-test').catch(() => {});
    const lockedClient = createClient(() =>
      ok(
        {
          error: 'Locked',
          locked: true,
          scope: 'domain',
          domain: 'visual',
          seriesId: 'studio',
        },
        401,
      ),
    );
    await lockedClient.models();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(ApiError);
  expect((caught as ApiError).locked).toBe(true);
  expect((caught as ApiError).domain).toBe('visual');
  expect((caught as ApiError).seriesId).toBe('studio');

  // client.curationByDomain & search with domain
  await client.curationByDomain('mark', { domain: 'books', subType: 'book' });
  expect(
    seen.some((s) => s.url.includes('/api/curations/mark?domain=books')),
  ).toBe(true);

  const svm = searchViewModel(client);
  const searchRes = await svm.queryPage('rome', {
    domain: 'books',
    page: 1,
    pageSize: 20,
  });
  expect(searchRes?.domainCounts?.books).toBe(1);
  expect(seen.some((s) => s.url.includes('domain=books'))).toBe(true);

  // curationViewModel bookmark note save, clear, and rollback
  const cvm = curationViewModel(client);
  expect(cvm.getNote('book', 'b1', 'initial')).toBe('initial');
  await cvm.saveNote('book', 'b1', '  Chapter 4 highlights  ');
  expect(cvm.getNote('book', 'b1', null)).toBe('Chapter 4 highlights');
  expect(cvm.isActive('mark', 'book', 'b1', false)).toBe(true);

  await cvm.saveNote('book', 'b1', '');
  expect(cvm.getNote('book', 'b1', 'old')).toBeNull();

  failSave = true;
  await expect(cvm.saveNote('book', 'b1', 'Will fail')).rejects.toThrow(
    'Failed',
  );
  expect(cvm.getNote('book', 'b1', null)).toBeNull();
});
