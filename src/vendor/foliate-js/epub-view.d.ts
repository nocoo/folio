import type { EPUB, EpubTocItem } from './epub.js';

export interface FoliateRelocateDetail {
  fraction: number;
  section?: { current: number; total: number };
  location?: { current: number; next: number; total: number };
  time?: { section: number; total: number };
  tocItem?: EpubTocItem | null;
  pageItem?: { label?: string } | null;
  cfi: string;
  range?: Range;
  index: number;
}

export interface FoliateRendererElement extends HTMLElement {
  setStyles?: (styles: string | [string, string]) => void;
  getContents?: () => { index: number; doc: Document; overlayer?: unknown }[];
  next: (distance?: number) => Promise<void>;
  prev: (distance?: number) => Promise<void>;
  goTo: (target: unknown) => Promise<void>;
  prevSection?: () => Promise<void>;
  nextSection?: () => Promise<void>;
  firstSection?: () => Promise<void>;
  lastSection?: () => Promise<void>;
  scrolled?: boolean;
  page?: number;
  pages?: number;
  destroy?: () => void;
}

export interface FoliateSearchExcerpt {
  pre: string;
  match: string;
  post: string;
}

export interface FoliateSearchResult {
  progress?: number;
  label?: string;
  subitems?: { cfi: string; excerpt: FoliateSearchExcerpt }[];
}

export interface FoliateViewElement extends HTMLElement {
  book: EPUB;
  renderer: FoliateRendererElement | null;
  isFixedLayout: boolean;
  lastLocation: FoliateRelocateDetail | null;
  history: EventTarget & {
    back(): void;
    forward(): void;
    canGoBack: boolean;
    canGoForward: boolean;
  };
  open(book: EPUB): Promise<void>;
  init(opts?: {
    lastLocation?: string | number | { fraction: number } | null;
    showTextStart?: boolean;
  }): Promise<void>;
  close(): void;
  goTo(target: string | number | { fraction: number }): Promise<unknown>;
  goToFraction(fraction: number): Promise<void>;
  getSectionFractions(): number[];
  prev(distance?: number): Promise<void>;
  next(distance?: number): Promise<void>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
  search(opts: {
    query: string;
    matchCase?: boolean;
    wholeWords?: boolean;
  }): AsyncGenerator<FoliateSearchResult | 'done'>;
  clearSearch(): void;
}

export class View extends HTMLElement {}
