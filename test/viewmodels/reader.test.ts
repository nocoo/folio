import { expect, test } from 'bun:test';
import { createClient } from '../../src/api/client';
import type { BookFile, BookProgress } from '../../src/api/types';
import {
  DEFAULT_READER_PREFS,
  READER_PREFS_STORAGE_KEY,
  READER_SHORTCUTS,
  READER_THEMES,
  READER_THEME_LIST,
  bookInlineFileUrl,
  buildEpubStylesheet,
  computePdfPageScale,
  computePdfVirtualWindow,
  epubEntryUrl,
  flattenEpubToc,
  formatReaderLocationLabel,
  formatReaderProgressPct,
  loadReaderPreferences,
  normalizeReaderPreferences,
  resolveInitialBookFile,
  resolvePdfFilterClass,
  saveReaderPreferences,
  shouldPersistReaderProgress,
} from '../../src/viewmodels';

test('readerViewModel normalizes, loads, and persists preferences safely', () => {
  expect(READER_THEME_LIST.length).toBe(4);
  expect(READER_SHORTCUTS.length).toBeGreaterThan(8);

  expect(normalizeReaderPreferences(null, false)).toEqual(DEFAULT_READER_PREFS);
  expect(normalizeReaderPreferences(null, true).theme).toBe('dark');

  const clamped = normalizeReaderPreferences({
    theme: 'sepia',
    fontFamily: 'sans',
    fontSize: 99,
    lineHeight: 0.5,
    flow: 'scrolled',
    spread: 'single',
    maxInlineSize: 1200,
    justify: false,
    pdfFit: 'spread',
    pdfZoom: 10,
    pdfDarkFilter: 'invert',
    pdfCropMargin: 45,
    wakeLock: false,
  });
  expect(clamped).toEqual({
    theme: 'sepia',
    fontFamily: 'sans',
    fontSize: 30,
    lineHeight: 1.35,
    flow: 'scrolled',
    spread: 'single',
    maxInlineSize: 920,
    justify: false,
    pdfFit: 'spread',
    pdfZoom: 2.5,
    pdfDarkFilter: 'invert',
    pdfCropMargin: 18,
    wakeLock: false,
  });

  const invalid = normalizeReaderPreferences({
    theme: 'unknown',
    fontFamily: 'comic',
    fontSize: 'bad',
    lineHeight: Number.NaN,
    flow: 'grid',
    spread: 'quad',
    pdfFit: 'weird',
    pdfDarkFilter: 'neon',
  });
  expect(invalid).toEqual(DEFAULT_READER_PREFS);

  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  expect(loadReaderPreferences(null, true).theme).toBe('dark');
  expect(loadReaderPreferences(storage, false).theme).toBe('paper');

  saveReaderPreferences(clamped, storage);
  expect(mem.has(READER_PREFS_STORAGE_KEY)).toBe(true);
  expect(loadReaderPreferences(storage)).toEqual(clamped);

  mem.set(READER_PREFS_STORAGE_KEY, '{invalid-json');
  expect(loadReaderPreferences(storage, true).theme).toBe('dark');

  saveReaderPreferences(clamped, null);
  saveReaderPreferences(clamped, {
    setItem() {
      throw new Error('QuotaExceededError');
    },
  });
});

test('buildEpubStylesheet generates theme-aware CLREQ typography rules', () => {
  const darkCss = buildEpubStylesheet({
    ...DEFAULT_READER_PREFS,
    theme: 'dark',
    fontFamily: 'serif',
    fontSize: 20,
    lineHeight: 1.8,
    justify: true,
  });
  expect(darkCss).toContain('color-scheme: dark');
  expect(darkCss).toContain(READER_THEMES.dark.bg);
  expect(darkCss).toContain('font-size: 20px');
  expect(darkCss).toContain('Noto Serif SC');
  expect(darkCss).toContain(
    'text-autospace: ideograph-alpha ideograph-numeric',
  );
  expect(darkCss).toContain('text-align: justify');

  const publisherCss = buildEpubStylesheet({
    ...DEFAULT_READER_PREFS,
    theme: 'sage',
    fontFamily: 'publisher',
    justify: false,
  });
  expect(publisherCss).toContain('color-scheme: light');
  expect(publisherCss).toContain('text-align: start');
  expect(publisherCss).not.toContain('Noto Serif SC');
});

test('flattenEpubToc, PDF windowing, scaling, filters, labels, and URL helpers work', () => {
  expect(flattenEpubToc(null)).toEqual([]);
  const flat = flattenEpubToc([
    {
      label: 'Part I',
      href: 'ch1.xhtml',
      subitems: [
        { label: 'Chapter 1', href: 'ch1.xhtml#s1' },
        { label: '', href: 'ch1.xhtml#s2' },
      ],
    },
    { label: 'Part II', href: 'ch2.xhtml' },
  ]);
  expect(flat.map((e) => [e.label, e.depth, e.href])).toEqual([
    ['Part I', 0, 'ch1.xhtml'],
    ['Chapter 1', 1, 'ch1.xhtml#s1'],
    ['ch1.xhtml#s2', 1, 'ch1.xhtml#s2'],
    ['Part II', 0, 'ch2.xhtml'],
  ]);

  expect(computePdfVirtualWindow(1, 0)).toEqual({
    start: 0,
    end: 0,
    pages: [],
  });
  expect(computePdfVirtualWindow(1, 10, 2)).toEqual({
    start: 1,
    end: 3,
    pages: [1, 2, 3],
  });
  expect(computePdfVirtualWindow(5, 10, 2)).toEqual({
    start: 3,
    end: 7,
    pages: [3, 4, 5, 6, 7],
  });
  expect(computePdfVirtualWindow(99, 10, 2)).toEqual({
    start: 8,
    end: 10,
    pages: [8, 9, 10],
  });

  const widthFit = computePdfPageScale({
    containerWidth: 1200,
    containerHeight: 800,
    pageWidth: 600,
    pageHeight: 800,
    fit: 'width',
    zoom: 1,
  });
  expect(widthFit.displayWidth).toBe(920);
  expect(widthFit.scale).toBeGreaterThan(1.5);

  const pageFit = computePdfPageScale({
    containerWidth: 1200,
    containerHeight: 800,
    pageWidth: 600,
    pageHeight: 800,
    fit: 'page',
    zoom: 1,
  });
  expect(pageFit.displayHeight).toBeLessThanOrEqual(700);

  const spreadFit = computePdfPageScale({
    containerWidth: 1200,
    containerHeight: 800,
    pageWidth: 600,
    pageHeight: 800,
    fit: 'spread',
    zoom: 1,
    cropMarginPct: 10,
  });
  expect(spreadFit.displayWidth).toBeLessThan(600);

  const mobileSpread = computePdfPageScale({
    containerWidth: 390,
    containerHeight: 700,
    pageWidth: 600,
    pageHeight: 800,
    fit: 'spread',
    zoom: 1,
  });
  expect(mobileSpread.displayWidth).toBeLessThanOrEqual(370);

  expect(resolvePdfFilterClass('paper', 'auto')).toBe('none');
  expect(resolvePdfFilterClass('dark', 'auto')).toBe('invert');
  expect(resolvePdfFilterClass('sepia', 'auto')).toBe('sepia');
  expect(resolvePdfFilterClass('sage', 'auto')).toBe('sage');
  expect(resolvePdfFilterClass('paper', 'invert')).toBe('invert');
  expect(resolvePdfFilterClass('dark', 'none')).toBe('none');

  expect(formatReaderProgressPct(0)).toBe('0%');
  expect(formatReaderProgressPct(-0.2)).toBe('0%');
  expect(formatReaderProgressPct(0.426)).toBe('43%');
  expect(formatReaderProgressPct(1.5)).toBe('100%');

  expect(
    formatReaderLocationLabel('pdf', {
      fraction: 0.5,
      pageNum: 10,
      totalPages: 20,
    }),
  ).toBe('Page 10 / 20 · 50%');
  expect(
    formatReaderLocationLabel('epub', {
      fraction: 0.25,
      chapterLabel: 'Chapter 2',
    }),
  ).toBe('Chapter 2 · 25%');
  expect(formatReaderLocationLabel('epub', { fraction: 0.1 })).toBe('10%');

  expect(epubEntryUrl('book1', 'file1', 'OEBPS/Text/Chapter 1.xhtml')).toBe(
    '/api/books/book1/files/file1/epub/OEBPS/Text/Chapter%201.xhtml',
  );
  expect(bookInlineFileUrl('book1', 'file1')).toBe(
    '/api/books/book1/files/file1/download?inline=1',
  );
});

test('resolveInitialBookFile and shouldPersistReaderProgress prioritize active reading state', () => {
  const mkProgress = (fileId: string, updatedAt: number): BookProgress => ({
    fileId,
    bookId: 'b1',
    locator: 'epubcfi(/6/2)',
    fraction: 0.3,
    pageNum: 3,
    totalPages: 10,
    label: 'Ch 3',
    updatedAt,
  });
  const files: BookFile[] = [
    {
      id: 'f1',
      bookId: 'b1',
      seriesId: 'books',
      idx: 0,
      filename: 'Vol.01.epub',
      title: 'Vol.01',
      format: 'epub',
      relPath: 'a/Vol.01.epub',
      sizeBytes: 100,
      mtimeMs: 1,
      downloadUrl: '/dl/1',
      progress: mkProgress('f1', 100),
    },
    {
      id: 'f2',
      bookId: 'b1',
      seriesId: 'books',
      idx: 1,
      filename: 'Vol.02.epub',
      title: 'Vol.02',
      format: 'epub',
      relPath: 'a/Vol.02.epub',
      sizeBytes: 100,
      mtimeMs: 2,
      downloadUrl: '/dl/2',
      progress: mkProgress('f2', 500),
    },
  ];

  expect(resolveInitialBookFile([])).toBeNull();
  expect(resolveInitialBookFile(files, 'f1', mkProgress('f2', 900))?.id).toBe(
    'f1',
  );
  expect(resolveInitialBookFile(files, null, mkProgress('f1', 900))?.id).toBe(
    'f1',
  );
  expect(resolveInitialBookFile(files)?.id).toBe('f2');
  expect(resolveInitialBookFile([{ ...files[0], progress: null }])?.id).toBe(
    'f1',
  );

  expect(
    shouldPersistReaderProgress(
      null,
      { locator: '', fraction: 0, pageNum: null },
      1000,
      0,
    ),
  ).toBe(false);
  expect(
    shouldPersistReaderProgress(
      null,
      { locator: 'epubcfi(/6/2)', fraction: 0.1, pageNum: 1 },
      1000,
      0,
    ),
  ).toBe(true);
  expect(
    shouldPersistReaderProgress(
      { locator: 'epubcfi(/6/2)', fraction: 0.1, pageNum: 1 },
      { locator: 'epubcfi(/6/2)', fraction: 0.101, pageNum: 1 },
      5000,
      1000,
    ),
  ).toBe(false);
  expect(
    shouldPersistReaderProgress(
      { locator: 'epubcfi(/6/2)', fraction: 0.1, pageNum: 1 },
      { locator: 'epubcfi(/6/4)', fraction: 0.11, pageNum: 2 },
      1500,
      1000,
    ),
  ).toBe(false);
  expect(
    shouldPersistReaderProgress(
      { locator: 'epubcfi(/6/2)', fraction: 0.1, pageNum: 1 },
      { locator: 'epubcfi(/6/4)', fraction: 0.11, pageNum: 2 },
      3500,
      1000,
    ),
  ).toBe(true);
  expect(
    shouldPersistReaderProgress(
      { locator: 'epubcfi(/6/2)', fraction: 0.1, pageNum: 1 },
      { locator: 'epubcfi(/6/8)', fraction: 0.2, pageNum: 4 },
      1100,
      1000,
    ),
  ).toBe(true);
});

test('client exposes book EPUB manifest and progress persistence routes', async () => {
  const calls: { url: string; method: string; body?: string }[] = [];
  const mockFetch = (async (input: string, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method || 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(
      JSON.stringify({
        ok: true,
        entries: { 'META-INF/container.xml': 120 },
        progress: null,
        deleted: true,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as unknown as typeof fetch;

  const client = createClient(mockFetch);
  await client.bookEpubManifest('b1', 'f1');
  await client.bookProgress('b1', 'f1');
  await client.saveBookProgress('b1', 'f1', {
    locator: 'epubcfi(/6/2)',
    fraction: 0.45,
    pageNum: 2,
    totalPages: 5,
    label: 'Ch 2',
  });
  await client.deleteBookProgress('b1', 'f1');

  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'GET /api/books/b1/files/f1/epub-manifest',
    'GET /api/books/b1/files/f1/progress',
    'PUT /api/books/b1/files/f1/progress',
    'DELETE /api/books/b1/files/f1/progress',
  ]);
  expect(JSON.parse(calls[2].body || '{}').fraction).toBe(0.45);
});
