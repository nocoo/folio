export interface EpubLoader {
  loadText(name: string): Promise<string | null>;
  loadBlob(name: string): Promise<Blob | null>;
  getSize(name: string): number;
  sha1?: (data: Uint8Array) => Promise<Uint8Array>;
}

export interface EpubTocItem {
  label: string;
  href?: string;
  subitems?: EpubTocItem[] | null;
}

export interface EpubSection {
  id: string;
  load: () => Promise<string>;
  unload: () => void;
  createDocument: () => Promise<Document>;
  size: number;
  cfi?: string;
  linear?: string;
  resolveHref?: (href: string) => string;
}

export class EPUB {
  constructor(loader: EpubLoader);
  init(): Promise<EPUB>;
  destroy(): void;
  sections: EpubSection[];
  toc?: EpubTocItem[];
  pageList?: EpubTocItem[];
  landmarks?: { href: string; type: string[]; label?: string }[];
  metadata?: {
    title?: string | Record<string, string>;
    language?: string;
    author?: unknown;
  };
  rendition?: { layout?: string };
  dir?: string;
  transformTarget?: EventTarget;
  resolveHref(
    href: string,
  ): { index: number; anchor: (doc: Document) => unknown } | null;
  resolveCFI(
    cfi: string,
  ): { index: number; anchor: (doc: Document) => unknown };
  splitTOCHref(href: string): [string, string?];
  getTOCFragment(doc: Document, id: string): Element | null;
  isExternal(uri: string): boolean;
}
