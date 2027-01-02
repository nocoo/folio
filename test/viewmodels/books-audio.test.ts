import { expect, test } from 'bun:test';
import {
  attachmentUrl,
  bookCoverUrl,
  bookFileDownloadUrl,
  createClient,
} from '../../src/api/client';
import type { CinemaItem } from '../../src/api/types';
import {
  BOOK_SORT_FIELDS,
  CURATION_TABS,
  clampAudioSeek,
  createMiniAudioState,
  emptyBooksStats,
  emptySearchResponse,
  formatAudioSpeed,
  formatBookFormatLabel,
  formatBookVolumeSummary,
  formatRoute,
  nextAudioSpeed,
  parseRoute,
  resolveAdjacentQueueIndex,
  resolveFallbackBackRoute,
  shouldMarkAudioCompleted,
} from '../../src/viewmodels';

test('booksViewModel helpers format stats, formats, and volumes', () => {
  const empty = emptyBooksStats();
  expect(empty.totalWorks).toBe(0);
  expect(empty.formats.epub.works).toBe(0);
  expect(BOOK_SORT_FIELDS.map((f) => f.sort)).toContain('volumes');
  expect(formatBookFormatLabel('epub')).toBe('EPUB');
  expect(formatBookFormatLabel('pdf')).toBe('PDF');
  expect(
    formatBookVolumeSummary({ volumeCount: 1, isMultiVolume: false }),
  ).toBe('1 vol');
  expect(formatBookVolumeSummary({ volumeCount: 3, isMultiVolume: true })).toBe(
    '3 vols',
  );
  expect(CURATION_TABS.some((t) => t.value === 'book')).toBe(true);
  expect(emptySearchResponse('q').books).toEqual([]);
});

test('audioPlayerViewModel manages queue state, seek clamping, speed cycling, and completion', () => {
  const ep1: CinemaItem = {
    id: 'ep1',
    series: 'radio',
    seriesName: 'Radio',
    titleId: 'show1',
    titleName: 'Show 1',
    seasonId: null,
    seasonNumber: null,
    episodeNumber: 1,
    partIndex: 1,
    title: 'Episode 1',
    filename: '01.mp3',
    container: 'mp3',
    sizeBytes: 1024,
    durationSec: 120,
    videoCodec: '',
    audioCodec: 'mp3',
    width: 0,
    height: 0,
    resolution: '',
    hdrTag: '',
    directPlayable: true,
    webPlayable: true,
    subtitles: [],
    liked: false,
    marked: false,
  };
  const ep2: CinemaItem = {
    ...ep1,
    id: 'ep2',
    title: 'Episode 2',
    partIndex: 2,
  };

  const mini = createMiniAudioState(ep1, [ep1, ep2], '/poster.jpg');
  expect(mini.currentIndex).toBe(0);
  expect(mini.queue).toHaveLength(2);
  expect(mini.queue[0].posterUrl).toBe('/poster.jpg');

  expect(nextAudioSpeed(1)).toBe(1.25);
  expect(nextAudioSpeed(2)).toBe(1);
  expect(nextAudioSpeed(99)).toBe(1);
  expect(formatAudioSpeed(1)).toBe('1.0x');
  expect(formatAudioSpeed(1.25)).toBe('1.25x');

  expect(clampAudioSeek(-10, 100)).toBe(0);
  expect(clampAudioSeek(500, 100)).toBe(100);
  expect(clampAudioSeek(25, 0)).toBe(25);

  expect(shouldMarkAudioCompleted(5, 8)).toBe(false);
  expect(shouldMarkAudioCompleted(111, 120)).toBe(true);

  expect(resolveAdjacentQueueIndex(mini.queue, 'ep1', 1)).toBe(1);
  expect(resolveAdjacentQueueIndex(mini.queue, 'ep1', -1)).toBe(-1);
  expect(resolveAdjacentQueueIndex([], 'ep1', 1)).toBe(-1);
});

test('router and navigation handle books, courses, and radio routes', () => {
  expect(parseRoute('/books/b1')).toEqual({ page: 'books', id: 'b1' });
  expect(parseRoute('/courses/c1')).toEqual({ page: 'courses', id: 'c1' });
  expect(parseRoute('/courses/titles/t1')).toEqual({
    page: 'course_title',
    id: 't1',
  });
  expect(parseRoute('/radio/r1')).toEqual({ page: 'radio', id: 'r1' });
  expect(parseRoute('/radio/titles/rt1')).toEqual({
    page: 'radio_title',
    id: 'rt1',
  });

  expect(formatRoute({ page: 'books', id: 'b1' })).toBe('/books/b1');
  expect(formatRoute({ page: 'courses', id: 'c1' })).toBe('/courses/c1');
  expect(formatRoute({ page: 'course_title', id: 't1' })).toBe(
    '/courses/titles/t1',
  );
  expect(formatRoute({ page: 'radio', id: 'r1' })).toBe('/radio/r1');
  expect(formatRoute({ page: 'radio_title', id: 'rt1' })).toBe(
    '/radio/titles/rt1',
  );

  expect(
    resolveFallbackBackRoute(
      { page: 'course_title', id: 't1' },
      { title: { series: 'courses', seriesName: 'Courses' } },
    ),
  ).toEqual({
    route: { page: 'courses', id: 'courses' },
    label: 'Back to Courses',
  });

  expect(
    resolveFallbackBackRoute(
      { page: 'radio_title', id: 'rt1' },
      { title: { series: 'radio', seriesName: 'Radio' } },
    ),
  ).toEqual({
    route: { page: 'radio', id: 'radio' },
    label: 'Back to Radio',
  });
});

test('API client exposes books, attachments, and continue-listening endpoints', async () => {
  const calls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push(url);
    return new Response(JSON.stringify({ ok: true, items: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const client = createClient();
    await client.books({ q: 'rome', format: 'epub' });
    await client.seriesBooks('books', { category: 'History' });
    await client.booksStats('books');
    await client.booksStats();
    await client.book('b1');
    await client.radioContinue('radio', 5);
    await client.radioContinue();

    expect(calls[0]).toContain('/api/books?');
    expect(calls[1]).toContain('/api/series/books/books?');
    expect(calls[2]).toBe('/api/series/books/books/stats');
    expect(calls[3]).toBe('/api/books/stats');
    expect(calls[4]).toBe('/api/books/b1');
    expect(calls[5]).toBe('/api/radio/continue?series=radio&limit=5');
    expect(calls[6]).toBe('/api/radio/continue?limit=12');

    expect(bookCoverUrl('b 1', 123)).toBe('/api/books/b%201/cover?v=123');
    expect(bookCoverUrl('b 1')).toBe('/api/books/b%201/cover');
    expect(bookFileDownloadUrl('b1', 'f1')).toBe(
      '/api/books/b1/files/f1/download',
    );
    expect(bookFileDownloadUrl('b1', 'f1', true)).toBe(
      '/api/books/b1/files/f1/download?inline=1',
    );
    expect(attachmentUrl('a1', true)).toBe(
      '/api/cinema/attachments/a1?download=1',
    );
    expect(attachmentUrl('a1')).toBe('/api/cinema/attachments/a1');
  } finally {
    globalThis.fetch = origFetch;
  }
});
