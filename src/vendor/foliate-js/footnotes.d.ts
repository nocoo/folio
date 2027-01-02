import type { EPUB } from './epub.js';

export class FootnoteHandler extends EventTarget {
  detectFootnotes: boolean;
  handle(
    book: EPUB,
    e: CustomEvent<{ a: HTMLAnchorElement; href: string }>,
  ): Promise<void> | undefined;
}
