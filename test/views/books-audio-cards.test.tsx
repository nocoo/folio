import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@nocoo/basalt';
import { createClient } from '../../src/api/client';
import type { Book, CinemaItem } from '../../src/api/types';
import { BookCard, BookCover } from '../../src/components/books-ui';
import { MiniAudioPlayer } from '../../src/components/MiniAudioPlayer';
import { createMiniAudioState } from '../../src/viewmodels';

test('BookCover and BookCard render cover images, PDF spine fallbacks, and accessible curations', () => {
  const epubBook: Book = {
    id: 'b1',
    series: 'books',
    seriesName: 'Books',
    category: 'History',
    title: 'Ancient Rome',
    opfTitle: 'Rise of Ancient Rome',
    author: 'Marcus',
    publisher: 'Press',
    language: 'en',
    primaryFormat: 'epub',
    formats: ['epub'],
    volumeCount: 1,
    isMultiVolume: false,
    sizeBytes: 2048,
    latestMtimeMs: 100,
    hasCover: true,
    coverSource: 'local',
    coverUrl: '/api/books/b1/cover',
    liked: false,
    marked: false,
  };
  const pdfBook: Book = {
    ...epubBook,
    id: 'b2',
    title: 'World Chronicles',
    primaryFormat: 'pdf',
    formats: ['pdf'],
    volumeCount: 3,
    isMultiVolume: true,
    hasCover: false,
    coverSource: 'none',
    coverUrl: null,
  };

  const cardHtml = renderToStaticMarkup(
    <TooltipProvider>
      <BookCard book={epubBook} onClick={() => {}} />
    </TooltipProvider>,
  );
  expect(cardHtml).toContain('aria-label="Open book Ancient Rome"');
  expect(cardHtml).toContain('aria-label="Like Ancient Rome"');
  expect(cardHtml).toContain('aria-label="Mark Ancient Rome"');
  expect(cardHtml).toContain('EPUB');

  const spineHtml = renderToStaticMarkup(
    <BookCover book={pdfBook} size="card" />,
  );
  expect(spineHtml).toContain('book-spine-card');
  expect(spineHtml).toContain('World Chronicles');
  expect(spineHtml).toContain('3 vols');
});

test('MiniAudioPlayer renders global playback controls, speed badge, and attachment trigger', () => {
  const item: CinemaItem = {
    id: 'ep1',
    series: 'radio',
    seriesName: 'Radio',
    titleId: 'show1',
    titleName: 'Tech Weekly',
    seasonId: null,
    seasonNumber: null,
    episodeNumber: 1,
    partIndex: 1,
    title: 'AI Chips',
    filename: '01_AI_Chips.mp3',
    container: 'mp3',
    sizeBytes: 5120,
    durationSec: 180,
    videoCodec: '',
    audioCodec: 'mp3',
    width: 0,
    height: 0,
    resolution: '',
    hdrTag: '',
    directPlayable: true,
    webPlayable: true,
    subtitles: [],
    attachments: [
      {
        id: 'att1',
        titleId: 'show1',
        itemId: 'ep1',
        filename: '01_AI_Chips.pdf',
        ext: 'pdf',
        kind: 'pdf',
        sizeBytes: 1024,
        url: '/api/cinema/attachments/att1',
        downloadUrl: '/api/cinema/attachments/att1?download=1',
      },
    ],
    liked: false,
    marked: false,
  };
  const client = createClient();
  const state = createMiniAudioState(item, [item], null);

  const html = renderToStaticMarkup(
    <MiniAudioPlayer
      client={client}
      state={state}
      onChangeIndex={() => {}}
      onOpenShow={() => {}}
      onOpenAttachmentImage={() => {}}
      onClose={() => {}}
    />,
  );

  expect(html).toContain('data-testid="mini-audio-player"');
  expect(html).toContain('AI Chips');
  expect(html).toContain('1.0x');
  expect(html).toContain('aria-label="Episode attachments"');
  expect(html).toContain('aria-label="Playback speed"');
});
