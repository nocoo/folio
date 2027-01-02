import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { expect, test } from 'bun:test';
import { openRepository } from '../../server/domain/db.mjs';
import { scan } from '../../server/domain/scanner.mjs';
import {
  createEpubArchiveCache,
  epubEntryContentType,
  parseEpubMetadataAndCover,
  writeCachedBookCover,
} from '../../server/domain/books.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries, { deflate = false } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data, 'utf8');
    const method = deflate ? 8 : 0;
    const payload = deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    locals.push(local, payload);
    centrals.push(central);
    offset += local.length + payload.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

function makeEpub({
  title = 'Sample Book',
  author = 'Jane Doe',
  publisher = 'Neutral Press',
  language = 'en',
  coverBytes = null,
  epub2Meta = false,
  deflate = false,
} = {}) {
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
  const metaTag = epub2Meta ? '<meta name="cover" content="cover-item"/>' : '';
  const manifestItem = coverBytes
    ? `<item id="cover-item" href="images/cover.png" media-type="image/png" ${
        epub2Meta ? '' : 'properties="cover-image"'
      }/>`
    : '';
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:publisher>${publisher}</dc:publisher>
    <dc:language>${language}</dc:language>
    ${metaTag}
  </metadata>
  <manifest>${manifestItem}</manifest>
</package>`;
  const entries = [
    { name: 'META-INF/container.xml', data: container },
    { name: 'OEBPS/content.opf', data: opf },
  ];
  if (coverBytes) {
    entries.push({ name: 'OEBPS/images/cover.png', data: coverBytes });
  }
  return makeZip(entries, { deflate });
}

test('parseEpubMetadataAndCover extracts deflated OPF metadata and EPUB2/EPUB3 covers', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-epub-'));
  try {
    const coverPng = fixturePng(90);
    const epub3Path = path.join(temp, 'book3.epub');
    await fs.writeFile(
      epub3Path,
      makeEpub({
        title: 'Stars &amp; Cosmos',
        author: 'Ada Lovelace',
        publisher: 'Archive &amp; Co',
        language: 'en-US',
        coverBytes: coverPng,
        deflate: true,
      }),
    );

    const parsed3 = await parseEpubMetadataAndCover(epub3Path);
    expect(parsed3.opfTitle).toBe('Stars & Cosmos');
    expect(parsed3.author).toBe('Ada Lovelace');
    expect(parsed3.publisher).toBe('Archive & Co');
    expect(parsed3.language).toBe('en-US');
    expect(parsed3.coverExt).toBe('png');
    expect(Buffer.compare(parsed3.coverBuffer, coverPng)).toBe(0);

    const epub2Path = path.join(temp, 'book2.epub');
    await fs.writeFile(
      epub2Path,
      makeEpub({
        title: 'Old Standard',
        author: 'Alan Turing',
        coverBytes: coverPng,
        epub2Meta: true,
        deflate: false,
      }),
    );
    const parsed2 = await parseEpubMetadataAndCover(epub2Path);
    expect(parsed2.opfTitle).toBe('Old Standard');
    expect(parsed2.author).toBe('Alan Turing');
    expect(parsed2.coverExt).toBe('png');

    const badPath = path.join(temp, 'corrupt.epub');
    await fs.writeFile(badPath, 'not a zip archive');
    const bad = await parseEpubMetadataAndCover(badPath);
    expect(bad).toEqual({
      opfTitle: '',
      author: '',
      publisher: '',
      language: '',
      coverBuffer: null,
      coverExt: null,
    });

    const cachedRel = await writeCachedBookCover(
      temp,
      'book-123',
      coverPng,
      'png',
    );
    expect(cachedRel).toBe('book-covers/book-123.png');
    const written = await fs.readFile(path.join(temp, 'cache', cachedRel));
    expect(Buffer.compare(written, coverPng)).toBe(0);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('Contract D Books scanner handles CJK categories, multi-vol sort, cover precedence, stats, curations, and incremental rescans', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-books-scan-'));
  const mediaRoot = path.join(temp, 'default-media');
  const booksRoot = path.join(temp, 'books');
  const dataDir = path.join(temp, 'data');

  try {
    await fs.mkdir(mediaRoot, { recursive: true });
    await fs.mkdir(dataDir, { recursive: true });

    // Root README & ignored hidden dirs
    await fs.mkdir(booksRoot, { recursive: true });
    await fs.writeFile(path.join(booksRoot, 'README.md'), 'ignore me');
    await fs.mkdir(path.join(booksRoot, '#recycle', 'Junk'), {
      recursive: true,
    });

    // History/Ancient Rome (external cover overrides embedded OPF cover)
    const romeDir = path.join(booksRoot, 'History', 'Ancient Rome');
    await fs.mkdir(romeDir, { recursive: true });
    await fs.writeFile(
      path.join(romeDir, 'Ancient Rome.epub'),
      makeEpub({
        title: 'Rise of Ancient Rome',
        author: 'Marcus Aurelius',
        publisher: 'Roman Press',
        language: 'en',
        coverBytes: fixturePng(40),
      }),
    );
    await fs.writeFile(path.join(romeDir, 'cover.jpg'), fixturePng(120));
    await fs.writeFile(path.join(romeDir, 'notes.txt'), 'ignored');
    await fs.writeFile(path.join(romeDir, 'partial.pdf.part'), 'ignored');

    // 历史与传记/World Chronicles (multi-vol natural sort, no cover)
    const worldDir = path.join(
      booksRoot,
      '历史与传记',
      'World Chronicles (3 Vols)',
    );
    await fs.mkdir(worldDir, { recursive: true });
    await fs.writeFile(path.join(worldDir, 'Vol.10 Future.pdf'), '%PDF-1.4\n');
    await fs.writeFile(path.join(worldDir, 'Vol.01 Early.pdf'), '%PDF-1.4\n');
    await fs.writeFile(path.join(worldDir, 'Vol.02 Middle.pdf'), '%PDF-1.4\n');
    await fs.mkdir(path.join(worldDir, '@eaDir'), { recursive: true });

    // Science/Quantum Primer (EPUB without external cover -> extracts cached OPF cover)
    const quantumDir = path.join(booksRoot, 'Science', 'Quantum Primer');
    await fs.mkdir(quantumDir, { recursive: true });
    const embeddedCover = fixturePng(96);
    await fs.writeFile(
      path.join(quantumDir, 'Quantum Primer.epub'),
      makeEpub({
        title: 'Quantum Primer Vol.1',
        author: 'Clara Lin',
        publisher: 'Science Lab',
        language: 'zh',
        coverBytes: embeddedCover,
        deflate: true,
      }),
    );

    const repo = openRepository(path.join(dataDir, 'folio.db'));
    try {
      repo.upsertRoot({ id: 'books', name: 'Books', path: booksRoot });
      repo.upsertSeries({
        id: 'books',
        name: 'Library Books',
        domain: 'books',
        uiPreset: 'books',
        rootId: 'books',
        adapter: 'books',
        enabled: true,
        sources: [{ dir: '.', kind: 'books', group: 'Books' }],
      });

      await scan({ repo, mediaRoot, dataDir });

      const stats = repo.getBooksStats('books');
      expect(stats.totalWorks).toBe(3);
      expect(stats.totalFiles).toBe(5);
      expect(stats.formats.epub.works).toBe(2);
      expect(stats.formats.pdf.works).toBe(1);
      expect(stats.volumes.single).toBe(2);
      expect(stats.volumes.multi).toBe(1);
      expect(stats.coverCoverage.withCover).toBe(2);
      expect(stats.coverCoverage.pct).toBe(66.7);
      expect(stats.categories.map((c) => c.name).sort()).toEqual([
        'History',
        'Science',
        '历史与传记',
      ]);

      const allBooks = repo.listBooks({
        seriesId: 'books',
        sort: 'name',
        order: 'asc',
      });
      expect(allBooks.items.map((b) => b.title)).toEqual([
        'Ancient Rome',
        'Quantum Primer',
        'World Chronicles (3 Vols)',
      ]);

      const quantum = allBooks.items.find((b) => b.title === 'Quantum Primer');
      expect(quantum.coverSource).toBe('epub');
      const quantumDetail = repo.getBook(quantum.id);
      expect(quantumDetail.book.coverCacheRel).toBe(
        `book-covers/${quantum.id}.png`,
      );
      expect(quantum.author).toBe('Clara Lin');
      expect(
        await fs
          .readFile(
            path.join(dataDir, 'cache', quantumDetail.book.coverCacheRel),
          )
          .then((b) => Buffer.compare(b, embeddedCover)),
      ).toBe(0);

      const rome = allBooks.items.find((b) => b.title === 'Ancient Rome');
      expect(rome.coverSource).toBe('local');
      expect(repo.getBook(rome.id).book.coverRelPath).toBe(
        'History/Ancient Rome/cover.jpg',
      );

      const world = allBooks.items.find((b) =>
        b.title.startsWith('World Chronicles'),
      );
      const worldDetail = repo.getBook(world.id);
      expect(worldDetail.files.map((f) => f.filename)).toEqual([
        'Vol.01 Early.pdf',
        'Vol.02 Middle.pdf',
        'Vol.10 Future.pdf',
      ]);
      expect(world.coverUrl).toBeNull();
      expect(world.hasCover).toBe(false);

      // Filtering & sorting
      expect(repo.listBooks({ format: 'pdf' }).total).toBe(1);
      expect(repo.listBooks({ multiVolume: true }).total).toBe(1);
      expect(repo.listBooks({ category: '历史与传记' }).total).toBe(1);
      expect(repo.listBooks({ author: 'Clara Lin' }).total).toBe(1);
      expect(repo.listBooks({ q: 'Marcus' }).total).toBe(1);
      expect(repo.listBooks({ letter: 'Q' }).total).toBe(1);

      // Curation + Search
      repo.setCuration('like', 'book', quantum.id);
      repo.setCuration('mark', 'book', rome.id);
      expect(repo.getCurationSummary().likes.book).toBe(1);
      expect(repo.getCurationSummary().marks.book).toBe(1);
      expect(repo.listCurations('like', 'book').items[0].id).toBe(quantum.id);
      expect(repo.listBooks({ liked: true }).total).toBe(1);
      expect(repo.listBooks({ marked: true }).total).toBe(1);

      const searched = repo.search('Quantum');
      expect(searched.counts.book).toBe(1);
      expect(searched.books[0].id).toBe(quantum.id);

      // Book reading progress persistence & enriched listBooks/getBook
      const romeDetail = repo.getBook(rome.id);
      const romeFile = romeDetail.files[0];
      expect(repo.getBookProgress(rome.id, romeFile.id)).toBeNull();
      const saved = repo.upsertBookProgress(rome.id, romeFile.id, {
        locator: 'epubcfi(/6/4!/4/2)',
        fraction: 0.625,
        pageNum: 2,
        totalPages: 4,
        label: 'Chapter 2',
      });
      expect(saved.locator).toBe('epubcfi(/6/4!/4/2)');
      expect(saved.fraction).toBe(0.625);
      expect(saved.pageNum).toBe(2);
      expect(saved.totalPages).toBe(4);
      expect(saved.label).toBe('Chapter 2');

      const romeWithProg = repo.getBook(rome.id);
      expect(romeWithProg.book.progress?.fraction).toBe(0.625);
      expect(romeWithProg.files[0].progress?.locator).toBe(
        'epubcfi(/6/4!/4/2)',
      );
      const listWithProg = repo.listBooks({ q: 'Ancient Rome' });
      expect(listWithProg.items[0].progress?.fileId).toBe(romeFile.id);

      expect(repo.deleteBookProgress(rome.id, romeFile.id)).toEqual({
        deleted: true,
      });
      expect(repo.getBookProgress(rome.id, romeFile.id)).toBeNull();

      // Incremental rescan reuses cached EPUB extraction and picks up removals
      await scan({ repo, mediaRoot, dataDir });
      expect(repo.getBooksStats('books').totalWorks).toBe(3);

      await fs.rm(worldDir, { recursive: true, force: true });
      await scan({ repo, mediaRoot, dataDir });
      expect(repo.getBooksStats('books').totalWorks).toBe(2);
    } finally {
      repo.close();
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('createEpubArchiveCache serves manifest and entries with LRU cache, deflate support, and path safety', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-epub-cache-'));
  try {
    expect(epubEntryContentType('OEBPS/ch1.xhtml')).toContain(
      'application/xhtml+xml',
    );
    expect(epubEntryContentType('OEBPS/style.css')).toContain('text/css');
    expect(epubEntryContentType('OEBPS/font.woff2')).toBe('font/woff2');
    expect(epubEntryContentType('OEBPS/unknown.xyz')).toBe(
      'application/octet-stream',
    );

    const epub1 = path.join(temp, 'book1.epub');
    const epub2 = path.join(temp, 'book2.epub');
    const chapterHtml =
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p>Hello EPUB</p></body></html>';
    await fs.writeFile(
      epub1,
      makeZip(
        [
          { name: 'META-INF/container.xml', data: '<container/>' },
          { name: 'OEBPS/Text/Chapter 1.xhtml', data: chapterHtml },
        ],
        { deflate: true },
      ),
    );
    await fs.writeFile(
      epub2,
      makeZip([{ name: 'META-INF/container.xml', data: '<container2/>' }]),
    );

    const cache = createEpubArchiveCache({ maxArchives: 1 });
    const manifest = await cache.getManifest(epub1);
    expect(manifest.entries['META-INF/container.xml']).toBe(12);
    expect(manifest.entries['OEBPS/Text/Chapter 1.xhtml']).toBe(
      Buffer.byteLength(chapterHtml),
    );

    const hit = await cache.readEntry(epub1, 'OEBPS/Text/Chapter%201.xhtml');
    expect(hit.buffer.toString('utf8')).toBe(chapterHtml);
    expect(hit.contentType).toContain('application/xhtml+xml');

    // LRU hit + eviction
    expect((await cache.getManifest(epub1)).entries).toBeTruthy();
    expect(
      (await cache.getManifest(epub2)).entries['META-INF/container.xml'],
    ).toBe(13);

    // Path traversal & missing entry rejected
    expect(await cache.readEntry(epub1, '../etc/passwd')).toBeNull();
    expect(await cache.readEntry(epub1, 'OEBPS/missing.xhtml')).toBeNull();
    expect(await cache.readEntry(epub1, 'bad\0path')).toBeNull();

    cache.clear();
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
