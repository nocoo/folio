import type { BookFile, BookFormat, BookProgress } from '../api/types';

export type ReaderThemeId = 'paper' | 'sepia' | 'sage' | 'dark';
export type ReaderFontId = 'serif' | 'sans' | 'publisher';
export type ReaderFlowMode = 'paginated' | 'scrolled';
export type ReaderSpreadMode = 'auto' | 'single';
export type PdfFitMode = 'width' | 'page' | 'spread';
export type PdfDarkFilterMode = 'auto' | 'invert' | 'none';

export type ReaderTheme = {
  id: ReaderThemeId;
  label: string;
  bg: string;
  fg: string;
  muted: string;
  link: string;
  isDark: boolean;
};

export const READER_THEMES: Record<ReaderThemeId, ReaderTheme> = {
  paper: {
    id: 'paper',
    label: 'Paper',
    bg: '#FAF9F6',
    fg: '#1D1B18',
    muted: '#6A645B',
    link: '#B5353B',
    isDark: false,
  },
  sepia: {
    id: 'sepia',
    label: 'Sepia',
    bg: '#F4EDE0',
    fg: '#2D241B',
    muted: '#776756',
    link: '#9C3724',
    isDark: false,
  },
  sage: {
    id: 'sage',
    label: 'Sage',
    bg: '#EBF2EC',
    fg: '#1E2D24',
    muted: '#586D60',
    link: '#24684B',
    isDark: false,
  },
  dark: {
    id: 'dark',
    label: 'Night',
    bg: '#141413',
    fg: '#DEDBD6',
    muted: '#8F8B84',
    link: '#F28A8E',
    isDark: true,
  },
};

export const READER_THEME_LIST: readonly ReaderTheme[] = [
  READER_THEMES.paper,
  READER_THEMES.sepia,
  READER_THEMES.sage,
  READER_THEMES.dark,
];

export const READER_FONT_STACKS: Record<ReaderFontId, string> = {
  serif:
    '"Noto Serif SC", "Songti SC", "Source Han Serif SC", "STSong", Georgia, serif',
  sans: '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  publisher: '',
};

export type ReaderPreferences = {
  theme: ReaderThemeId;
  fontFamily: ReaderFontId;
  fontSize: number;
  lineHeight: number;
  flow: ReaderFlowMode;
  spread: ReaderSpreadMode;
  maxInlineSize: number;
  justify: boolean;
  pdfFit: PdfFitMode;
  pdfZoom: number;
  pdfDarkFilter: PdfDarkFilterMode;
  pdfCropMargin: number;
  wakeLock: boolean;
};

export const DEFAULT_READER_PREFS: ReaderPreferences = {
  theme: 'paper',
  fontFamily: 'serif',
  fontSize: 18,
  lineHeight: 1.75,
  flow: 'paginated',
  spread: 'auto',
  maxInlineSize: 740,
  justify: true,
  pdfFit: 'width',
  pdfZoom: 1,
  pdfDarkFilter: 'auto',
  pdfCropMargin: 0,
  wakeLock: true,
};

export const READER_PREFS_STORAGE_KEY = 'folio.reader.prefs.v1';

export const READER_SHORTCUTS: readonly [string, string][] = [
  ['← →', 'Previous / next page'],
  ['Space', 'Next page'],
  ['Shift Space', 'Previous page'],
  ['+ −', 'Font size / PDF zoom'],
  ['0', 'Reset size / zoom'],
  ['T', 'Table of contents'],
  ['/', 'Search in book'],
  ['I', 'Book info & files'],
  ['A', 'Typography & display'],
  ['L', 'Favorite book'],
  ['M', 'Bookmark book'],
  ['F', 'Fullscreen'],
  ['?', 'Shortcuts'],
  ['Esc', 'Close panel / reader'],
];

export type FlatTocEntry = {
  id: string;
  label: string;
  href: string;
  depth: number;
  pageNumber?: number;
};

export type RawTocNode = {
  label?: string;
  href?: string;
  subitems?: RawTocNode[] | null;
};

function clampNum(v: unknown, min: number, max: number, fallback: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeReaderPreferences(
  raw: unknown,
  fallbackDark = false,
): ReaderPreferences {
  const base: ReaderPreferences = {
    ...DEFAULT_READER_PREFS,
    theme: fallbackDark ? 'dark' : 'paper',
  };
  if (!raw || typeof raw !== 'object') return base;
  const src = raw as Record<string, unknown>;
  const theme =
    typeof src.theme === 'string' && src.theme in READER_THEMES
      ? (src.theme as ReaderThemeId)
      : base.theme;
  const fontFamily =
    src.fontFamily === 'serif' ||
    src.fontFamily === 'sans' ||
    src.fontFamily === 'publisher'
      ? src.fontFamily
      : base.fontFamily;
  const flow =
    src.flow === 'paginated' || src.flow === 'scrolled' ? src.flow : base.flow;
  const spread =
    src.spread === 'auto' || src.spread === 'single' ? src.spread : base.spread;
  const pdfFit =
    src.pdfFit === 'width' || src.pdfFit === 'page' || src.pdfFit === 'spread'
      ? src.pdfFit
      : base.pdfFit;
  const pdfDarkFilter =
    src.pdfDarkFilter === 'auto' ||
    src.pdfDarkFilter === 'invert' ||
    src.pdfDarkFilter === 'none'
      ? src.pdfDarkFilter
      : base.pdfDarkFilter;

  return {
    theme,
    fontFamily,
    fontSize: Math.round(clampNum(src.fontSize, 13, 30, base.fontSize)),
    lineHeight:
      Math.round(clampNum(src.lineHeight, 1.35, 2.2, base.lineHeight) * 20) /
      20,
    flow,
    spread,
    maxInlineSize: Math.round(
      clampNum(src.maxInlineSize, 560, 920, base.maxInlineSize),
    ),
    justify: typeof src.justify === 'boolean' ? src.justify : base.justify,
    pdfFit,
    pdfZoom:
      Math.round(clampNum(src.pdfZoom, 0.5, 2.5, base.pdfZoom) * 20) / 20,
    pdfDarkFilter,
    pdfCropMargin: Math.round(
      clampNum(src.pdfCropMargin, 0, 18, base.pdfCropMargin),
    ),
    wakeLock: typeof src.wakeLock === 'boolean' ? src.wakeLock : base.wakeLock,
  };
}

export function loadReaderPreferences(
  storage?: Pick<Storage, 'getItem'> | null,
  fallbackDark = false,
): ReaderPreferences {
  if (!storage) return normalizeReaderPreferences(null, fallbackDark);
  try {
    const text = storage.getItem(READER_PREFS_STORAGE_KEY);
    if (!text) return normalizeReaderPreferences(null, fallbackDark);
    return normalizeReaderPreferences(JSON.parse(text), fallbackDark);
  } catch {
    return normalizeReaderPreferences(null, fallbackDark);
  }
}

export function saveReaderPreferences(
  prefs: ReaderPreferences,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  if (!storage) return;
  try {
    storage.setItem(READER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function buildEpubStylesheet(prefs: ReaderPreferences): string {
  const theme = READER_THEMES[prefs.theme] || READER_THEMES.paper;
  const fontStack = READER_FONT_STACKS[prefs.fontFamily];
  const fontRule = fontStack ? `font-family: ${fontStack} !important;` : '';
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html {
      color-scheme: ${theme.isDark ? 'dark' : 'light'};
      background-color: ${theme.bg} !important;
      color: ${theme.fg} !important;
      font-size: ${prefs.fontSize}px !important;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    body {
      background-color: ${theme.bg} !important;
      color: ${theme.fg} !important;
      ${fontRule}
      line-height: ${prefs.lineHeight} !important;
    }
    p, li, blockquote, dd, dt {
      ${fontRule}
      line-height: ${prefs.lineHeight} !important;
      text-align: ${prefs.justify ? 'justify' : 'start'};
      text-autospace: ideograph-alpha ideograph-numeric;
      line-break: strict;
      overflow-wrap: break-word;
      hanging-punctuation: allow-end last;
      -webkit-hyphens: auto;
      hyphens: auto;
      widows: 2;
      orphans: 2;
    }
    p {
      margin-block-end: 0.72em;
    }
    h1, h2, h3, h4, h5, h6 {
      ${fontRule}
      color: ${theme.fg} !important;
      line-height: 1.35 !important;
      break-after: avoid;
      page-break-after: avoid;
    }
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    [align="justify"] { text-align: justify; }
    a:link, a:visited {
      color: ${theme.link} !important;
    }
    blockquote {
      color: ${theme.muted} !important;
      border-inline-start: 2px solid ${theme.muted};
      padding-inline-start: 1em;
      margin-inline: 0.4em;
    }
    img, svg, figure {
      max-width: 100% !important;
      height: auto;
      break-inside: avoid;
    }
    pre, code {
      white-space: pre-wrap !important;
      overflow-wrap: anywhere;
    }
    ::selection {
      background: rgba(242, 95, 100, 0.3);
    }
    aside[epub|type~="endnote"],
    aside[epub|type~="footnote"],
    aside[epub|type~="note"],
    aside[epub|type~="rearnote"] {
      display: none;
    }
  `;
}

export function flattenEpubToc(
  nodes: readonly RawTocNode[] | null | undefined,
  depth = 0,
  prefix = 'toc',
): FlatTocEntry[] {
  if (!nodes?.length) return [];
  const out: FlatTocEntry[] = [];
  nodes.forEach((node, idx) => {
    const label = String(node.label || '').trim();
    const href = String(node.href || '').trim();
    const id = `${prefix}-${idx}`;
    if (label || href) {
      out.push({
        id,
        label: label || href,
        href,
        depth,
      });
    }
    if (node.subitems?.length) {
      out.push(...flattenEpubToc(node.subitems, depth + 1, id));
    }
  });
  return out;
}

export function computePdfVirtualWindow(
  currentPage: number,
  totalPages: number,
  radius = 2,
): { start: number; end: number; pages: number[] } {
  if (!Number.isFinite(totalPages) || totalPages <= 0) {
    return { start: 0, end: 0, pages: [] };
  }
  const safeTotal = Math.trunc(totalPages);
  const clamped = Math.max(
    1,
    Math.min(safeTotal, Math.trunc(Number(currentPage) || 1)),
  );
  const safeRadius = Math.max(0, Math.trunc(radius));
  const start = Math.max(1, clamped - safeRadius);
  const end = Math.min(safeTotal, clamped + safeRadius);
  const pages: number[] = [];
  for (let p = start; p <= end; p++) pages.push(p);
  return { start, end, pages };
}

export function computePdfPageScale({
  containerWidth,
  containerHeight,
  pageWidth,
  pageHeight,
  fit,
  zoom,
  cropMarginPct = 0,
}: {
  containerWidth: number;
  containerHeight: number;
  pageWidth: number;
  pageHeight: number;
  fit: PdfFitMode;
  zoom: number;
  cropMarginPct?: number;
}): { scale: number; displayWidth: number; displayHeight: number } {
  const safePW = Math.max(1, pageWidth);
  const safePH = Math.max(1, pageHeight);
  const cropRatio = Math.max(
    0.6,
    1 - (Math.max(0, Math.min(18, cropMarginPct)) * 2) / 100,
  );
  const effW = safePW * cropRatio;
  const effH = safePH * cropRatio;
  const padX = containerWidth < 640 ? 20 : 64;
  const padY = containerWidth < 640 ? 96 : 132;
  const availW = Math.max(220, containerWidth - padX);
  const availH = Math.max(260, containerHeight - padY);

  let baseScale: number;
  if (fit === 'page') {
    baseScale = Math.min(availW / effW, availH / effH);
  } else if (fit === 'spread') {
    const colW = containerWidth >= 900 ? (availW - 18) / 2 : availW;
    baseScale = Math.min(colW / effW, availH / effH);
  } else {
    baseScale = Math.min(availW, 920) / effW;
  }

  const safeZoom = Math.max(0.5, Math.min(2.5, Number(zoom) || 1));
  const scale = Math.max(0.25, Math.min(4, baseScale * safeZoom));
  return {
    scale,
    displayWidth: Math.round(effW * scale),
    displayHeight: Math.round(effH * scale),
  };
}

export function resolvePdfFilterClass(
  theme: ReaderThemeId,
  mode: PdfDarkFilterMode,
): 'none' | 'invert' | 'sepia' | 'sage' {
  if (mode === 'none') return 'none';
  if (mode === 'invert') return 'invert';
  if (theme === 'dark') return 'invert';
  if (theme === 'sepia') return 'sepia';
  if (theme === 'sage') return 'sage';
  return 'none';
}

export function formatReaderProgressPct(fraction: number): string {
  const n = Number(fraction);
  if (!Number.isFinite(n) || n <= 0) return '0%';
  if (n >= 1) return '100%';
  return `${Math.round(n * 100)}%`;
}

export function formatReaderLocationLabel(
  format: BookFormat,
  {
    fraction = 0,
    pageNum = null,
    totalPages = null,
    chapterLabel = '',
  }: {
    fraction?: number;
    pageNum?: number | null;
    totalPages?: number | null;
    chapterLabel?: string;
  },
): string {
  const pct = formatReaderProgressPct(fraction);
  if (format === 'pdf' && pageNum && totalPages) {
    return `Page ${pageNum} / ${totalPages} · ${pct}`;
  }
  if (chapterLabel) {
    return `${chapterLabel} · ${pct}`;
  }
  return pct;
}

export function resolveInitialBookFile(
  files: readonly BookFile[],
  requestedFileId?: string | null,
  bookProgress?: BookProgress | null,
): BookFile | null {
  if (!files.length) return null;
  if (requestedFileId) {
    const exact = files.find((f) => f.id === requestedFileId);
    if (exact) return exact;
  }
  if (bookProgress?.fileId) {
    const resumed = files.find((f) => f.id === bookProgress.fileId);
    if (resumed) return resumed;
  }
  const withProgress = files
    .filter((f) => f.progress?.updatedAt)
    .sort(
      (a, b) => (b.progress?.updatedAt ?? 0) - (a.progress?.updatedAt ?? 0),
    );
  if (withProgress.length) return withProgress[0];
  return files[0];
}

export function epubEntryUrl(
  bookId: string,
  fileId: string,
  entryPath: string,
): string {
  const encodedPath = String(entryPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/epub/${encodedPath}`;
}

export function bookInlineFileUrl(bookId: string, fileId: string): string {
  return `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/download?inline=1`;
}

export function shouldPersistReaderProgress(
  prev: { locator: string; fraction: number; pageNum: number | null } | null,
  next: { locator: string; fraction: number; pageNum: number | null },
  nowMs: number,
  lastSavedAtMs: number,
  minIntervalMs = 2000,
): boolean {
  if (!next.locator && !next.pageNum && next.fraction <= 0) return false;
  if (!prev) return true;
  if (
    prev.locator === next.locator &&
    prev.pageNum === next.pageNum &&
    Math.abs(prev.fraction - next.fraction) < 0.002
  ) {
    return false;
  }
  if (nowMs - lastSavedAtMs >= minIntervalMs) return true;
  if (Math.abs(prev.fraction - next.fraction) >= 0.05) return true;
  return false;
}
