import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { createApp } from '../../server/http/app.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

function makeStoredZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const l = Buffer.alloc(30 + name.length);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(20, 4);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(name.length, 26);
    name.copy(l, 30);

    const c = Buffer.alloc(46 + name.length);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    name.copy(c, 46);

    locals.push(l, data);
    centrals.push(c);
    offset += l.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function makeEpub(coverBytes) {
  return makeStoredZip([
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    },
    {
      name: 'OEBPS/content.opf',
      data: '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Cosmic Guide</dc:title><dc:creator>Ada</dc:creator></metadata><manifest><item id="c" href="cover.png" media-type="image/png" properties="cover-image"/></manifest></package>',
    },
    { name: 'OEBPS/cover.png', data: coverBytes },
  ]);
}

test('HTTP API serves Books, Courses, and Radio endpoints, attachments, downloads, Range audio, and search', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-learn-api-'));
  const media = path.join(root, 'media');
  const books = path.join(root, 'books');
  const learning = path.join(root, 'learning');
  const data = path.join(root, 'data');

  try {
    await fs.mkdir(media, { recursive: true });
    await fs.mkdir(path.join(books, 'Science', 'Cosmic Guide'), {
      recursive: true,
    });
    const epubCover = fixturePng(72);
    const epubBuf = makeEpub(epubCover);
    await fs.writeFile(
      path.join(books, 'Science', 'Cosmic Guide', 'Cosmic Guide.epub'),
      epubBuf,
    );

    const courseDir = path.join(learning, 'courses', 'Systems Design');
    await fs.mkdir(path.join(courseDir, '01_Intro'), { recursive: true });
    await fs.writeFile(
      path.join(courseDir, '01_Intro', '01_Architecture.mp4'),
      '0123456789abcdef',
    );
    await fs.writeFile(
      path.join(courseDir, '01_Intro', 'Slides.pdf'),
      '%PDF-1.4\nslides',
    );

    const radioDir = path.join(learning, 'audio', 'Daily Dispatch');
    await fs.mkdir(radioDir, { recursive: true });
    await fs.writeFile(
      path.join(radioDir, '01_Opening.mp3'),
      Buffer.from('ID3-AUDIO-0123456789'),
    );
    await fs.writeFile(path.join(radioDir, '01_Opening.png'), fixturePng(40));

    const server = await createApp({ dataDir: data, mediaRoot: media });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    try {
      // PIN gate
      expect((await fetch(`${url}/api/books`)).status).toBe(401);
      expect((await fetch(`${url}/api/books/stats`)).status).toBe(401);
      expect((await fetch(`${url}/api/radio/continue`)).status).toBe(401);

      const unlockRes = await fetch(`${url}/api/auth/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '0000' }),
      });
      const { token } = await unlockRes.json();
      const auth = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };

      // Configure roots & series via HTTP API
      expect(
        (
          await fetch(`${url}/api/roots`, {
            method: 'POST',
            headers: auth,
            body: JSON.stringify({ id: 'books', name: 'Books', path: books }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${url}/api/roots`, {
            method: 'POST',
            headers: auth,
            body: JSON.stringify({
              id: 'learning',
              name: 'Learning',
              path: learning,
            }),
          })
        ).status,
      ).toBe(200);

      expect(
        (
          await fetch(`${url}/api/series`, {
            method: 'POST',
            headers: auth,
            body: JSON.stringify({
              id: 'books',
              name: 'Books',
              domain: 'books',
              uiPreset: 'books',
              rootId: 'books',
              adapter: 'books',
              enabled: true,
            }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${url}/api/series`, {
            method: 'POST',
            headers: auth,
            body: JSON.stringify({
              id: 'courses',
              name: 'Courses',
              domain: 'courses',
              uiPreset: 'courses',
              rootId: 'learning',
              adapter: 'courses',
              enabled: true,
              sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
            }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${url}/api/series`, {
            method: 'POST',
            headers: auth,
            body: JSON.stringify({
              id: 'radio',
              name: 'Radio',
              domain: 'radio',
              uiPreset: 'radio',
              rootId: 'learning',
              adapter: 'radio',
              enabled: true,
              sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
            }),
          })
        ).status,
      ).toBe(200);

      await server.folio.refresh();

      // Books API
      const booksStats = await (
        await fetch(`${url}/api/series/books/books/stats`, { headers: auth })
      ).json();
      expect(booksStats.totalWorks).toBe(1);
      expect(booksStats.coverCoverage.withCover).toBe(1);

      const booksPage = await (
        await fetch(`${url}/api/series/books/books`, { headers: auth })
      ).json();
      expect(booksPage.items.length).toBe(1);
      const bookId = booksPage.items[0].id;

      const bookDetail = await (
        await fetch(`${url}/api/books/${bookId}`, { headers: auth })
      ).json();
      expect(bookDetail.book.author).toBe('Ada');
      const fileId = bookDetail.files[0].id;

      const coverRes = await fetch(`${url}/api/books/${bookId}/cover`, {
        headers: auth,
      });
      expect(coverRes.status).toBe(200);
      expect(coverRes.headers.get('content-type')).toBe('image/png');
      const coverBytes = Buffer.from(await coverRes.arrayBuffer());
      expect(Buffer.compare(coverBytes, epubCover)).toBe(0);

      const coverThumbRes = await fetch(
        `${url}/api/books/${bookId}/cover?w=560`,
        { headers: auth },
      );
      expect(coverThumbRes.status).toBe(200);
      expect(coverThumbRes.headers.get('x-folio-thumb')).toBeTruthy();

      const dlRes = await fetch(
        `${url}/api/books/${bookId}/files/${fileId}/download`,
        { headers: auth },
      );
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers.get('content-disposition')).toContain(
        'Cosmic%20Guide.epub',
      );
      expect(
        Buffer.compare(Buffer.from(await dlRes.arrayBuffer()), epubBuf),
      ).toBe(0);

      // Book curation + Global Search
      await fetch(`${url}/api/curations/like/book/${bookId}`, {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({}),
      });
      const searchRes = await (
        await fetch(`${url}/api/search?q=Cosmic`, { headers: auth })
      ).json();
      expect(searchRes.counts.book).toBe(1);
      expect(searchRes.books[0].liked).toBe(true);

      // Courses attachments
      const coursesList = await (
        await fetch(`${url}/api/series/courses/titles`, { headers: auth })
      ).json();
      const courseId = coursesList.items[0].id;
      const courseDetail = await (
        await fetch(`${url}/api/titles/${courseId}`, { headers: auth })
      ).json();
      expect(courseDetail.attachments.length).toBe(1);
      const pdfAttId = courseDetail.attachments[0].id;
      const pdfRes = await fetch(`${url}/api/cinema/attachments/${pdfAttId}`, {
        headers: auth,
      });
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
      const pdfDl = await fetch(
        `${url}/api/cinema/attachments/${pdfAttId}?download=1`,
        { headers: auth },
      );
      expect(pdfDl.headers.get('content-disposition')).toContain('Slides.pdf');

      // Radio streaming + Range + Continue Listening
      const radioList = await (
        await fetch(`${url}/api/series/radio/titles`, { headers: auth })
      ).json();
      const showId = radioList.items[0].id;
      const showDetail = await (
        await fetch(`${url}/api/titles/${showId}`, { headers: auth })
      ).json();
      const epId = showDetail.items[0].id;
      expect(showDetail.items[0].attachments.length).toBe(1);

      const rangeRes = await fetch(`${url}/api/cinema/items/${epId}/stream`, {
        headers: { ...auth, Range: 'bytes=0-3' },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-type')).toBe('audio/mpeg');
      expect(await rangeRes.text()).toBe('ID3-');

      await fetch(`${url}/api/cinema/items/${epId}/progress`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          positionSec: 18,
          durationSec: 100,
          completed: false,
        }),
      });
      const contRes = await (
        await fetch(`${url}/api/radio/continue?series=radio`, { headers: auth })
      ).json();
      expect(contRes.items.length).toBe(1);
      expect(contRes.items[0].id).toBe(epId);

      // TMDB metadata endpoints never process courses/radio
      const metaEnrich = await fetch(
        `${url}/api/cinema/titles/${courseId}/match`,
        {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ action: 'auto' }),
        },
      );
      const metaBody = await metaEnrich.json();
      expect(metaBody.artworkDownloaded ?? 0).toBe(0);

      // Book Reader APIs: EPUB manifest, single-entry streaming + ETag/304, traversal guard, Range inline, and progress persistence
      const booksList = await (
        await fetch(`${url}/api/books`, { headers: auth })
      ).json();
      const cosmicBook = booksList.items[0];
      const cosmicDetail = await (
        await fetch(`${url}/api/books/${cosmicBook.id}`, { headers: auth })
      ).json();
      const epubFileId = cosmicDetail.files[0].id;

      // Unauthenticated requests are rejected by PIN guard
      expect(
        (
          await fetch(
            `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub-manifest`,
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await fetch(
            `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub/META-INF/container.xml`,
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await fetch(
            `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/progress`,
          )
        ).status,
      ).toBe(401);

      const manifestRes = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub-manifest`,
        { headers: auth },
      );
      expect(manifestRes.status).toBe(200);
      const manifestBody = await manifestRes.json();
      expect(manifestBody.entries['META-INF/container.xml']).toBeGreaterThan(0);
      expect(manifestBody.entries['OEBPS/content.opf']).toBeGreaterThan(0);

      const entryRes = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub/META-INF/container.xml`,
        { headers: auth },
      );
      expect(entryRes.status).toBe(200);
      expect(entryRes.headers.get('content-type')).toContain('application/xml');
      const etag = entryRes.headers.get('etag');
      expect(etag).toBeTruthy();
      expect(await entryRes.text()).toContain('OEBPS/content.opf');

      const notMod = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub/META-INF/container.xml`,
        { headers: { ...auth, 'If-None-Match': etag } },
      );
      expect(notMod.status).toBe(304);

      const badEntry = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/epub/..%2Fsecret.txt`,
        { headers: auth },
      );
      expect(badEntry.status).toBe(400);

      const inlineRange = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/download?inline=1`,
        { headers: { ...auth, Range: 'bytes=0-3' } },
      );
      expect(inlineRange.status).toBe(206);
      expect(inlineRange.headers.get('accept-ranges')).toBe('bytes');
      expect(
        Buffer.from(await inlineRange.arrayBuffer()).toString('latin1'),
      ).toBe('PK\x03\x04');

      // Book progress GET / PUT / DELETE
      expect(
        (
          await (
            await fetch(
              `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/progress`,
              { headers: auth },
            )
          ).json()
        ).progress,
      ).toBeNull();

      const putProg = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/progress`,
        {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            locator: 'epubcfi(/6/2!/4/2)',
            fraction: 0.35,
            pageNum: 1,
            totalPages: 3,
            label: 'Intro',
          }),
        },
      );
      expect(putProg.status).toBe(200);
      expect((await putProg.json()).progress.fraction).toBe(0.35);

      const detailAfterProg = await (
        await fetch(`${url}/api/books/${cosmicBook.id}`, { headers: auth })
      ).json();
      expect(detailAfterProg.book.progress.locator).toBe('epubcfi(/6/2!/4/2)');
      expect(detailAfterProg.files[0].progress.label).toBe('Intro');

      const delProg = await fetch(
        `${url}/api/books/${cosmicBook.id}/files/${epubFileId}/progress`,
        { method: 'DELETE', headers: auth },
      );
      expect(delProg.status).toBe(200);
      expect((await delProg.json()).deleted).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
