import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { initialLetter, pinyinSortKey } from './pinyin.mjs';

export const BOOK_EXT = /\.(epub|pdf)$/i;
export const BOOK_COVER_FILE_RE = /^cover\.(png|jpe?g|webp|avif|gif)$/i;

export function isIgnoredBookEntry(name) {
  return (
    !name ||
    name.startsWith('.') ||
    name.startsWith('._') ||
    name === '@eaDir' ||
    name === '#recycle' ||
    name.endsWith('.part')
  );
}

export function validBookFile(name) {
  return !isIgnoredBookEntry(name) && BOOK_EXT.test(name);
}

export function validBookCover(name) {
  return !isIgnoredBookEntry(name) && BOOK_COVER_FILE_RE.test(name);
}

export function bookFormatOf(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.epub') return 'epub';
  if (ext === '.pdf') return 'pdf';
  return null;
}

export function parseBookFileTitle(filename) {
  const ext = path.extname(String(filename || ''));
  return ext ? filename.slice(0, -ext.length) : filename;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : '';
    })
    .trim();
}

function parseXmlAttributes(tagText) {
  const attrs = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(tagText)) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function extractDcTagValues(xml, localName) {
  const re = new RegExp(
    `<(?:[A-Za-z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?${localName}>`,
    'gi',
  );
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    const val = decodeXmlEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(
      /\s+/g,
      ' ',
    );
    if (val) out.push(val);
  }
  return out;
}

function detectImageExtension(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp';
  }
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38
  ) {
    return 'gif';
  }
  return null;
}

async function readZipIndex(fh, fileSize) {
  if (fileSize < 22) return null;
  const tailLen = Math.min(fileSize, 65557);
  const tailBuf = Buffer.allocUnsafe(tailLen);
  await fh.read(tailBuf, 0, tailLen, fileSize - tailLen);

  let eocdOffset = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tailBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const cdSize = tailBuf.readUInt32LE(eocdOffset + 12);
  const cdOffset = tailBuf.readUInt32LE(eocdOffset + 16);
  if (
    cdSize === 0 ||
    cdSize > 16 * 1024 * 1024 ||
    cdOffset + cdSize > fileSize
  ) {
    return null;
  }

  const cdBuf = Buffer.allocUnsafe(cdSize);
  await fh.read(cdBuf, 0, cdSize, cdOffset);

  const entries = new Map();
  let pos = 0;
  while (pos + 46 <= cdBuf.length) {
    if (cdBuf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = cdBuf.readUInt16LE(pos + 10);
    const compressedSize = cdBuf.readUInt32LE(pos + 20);
    const uncompressedSize = cdBuf.readUInt32LE(pos + 24);
    const nameLen = cdBuf.readUInt16LE(pos + 28);
    const extraLen = cdBuf.readUInt16LE(pos + 30);
    const commentLen = cdBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = cdBuf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > cdBuf.length) break;
    const rawName = cdBuf
      .toString('utf8', nameStart, nameEnd)
      .replace(/\\/g, '/')
      .replace(/^\.\/+/, '')
      .replace(/^\/+/, '');
    entries.set(rawName, {
      name: rawName,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    pos = nameEnd + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntryBuffer(
  fh,
  fileSize,
  entry,
  maxBytes = 10 * 1024 * 1024,
) {
  if (!entry) return null;
  if (entry.compressedSize > maxBytes || entry.uncompressedSize > maxBytes) {
    return null;
  }
  if (entry.localHeaderOffset + 30 > fileSize) return null;
  const lfh = Buffer.allocUnsafe(30);
  await fh.read(lfh, 0, 30, entry.localHeaderOffset);
  if (lfh.readUInt32LE(0) !== 0x04034b50) return null;
  const nameLen = lfh.readUInt16LE(26);
  const extraLen = lfh.readUInt16LE(28);
  const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen;
  if (dataOffset + entry.compressedSize > fileSize) return null;
  const raw = Buffer.allocUnsafe(entry.compressedSize);
  await fh.read(raw, 0, entry.compressedSize, dataOffset);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateRawSync(raw);
  return null;
}

function findZipEntry(entries, targetRelPath) {
  if (!entries || !targetRelPath) return null;
  const normalized = path.posix
    .normalize(String(targetRelPath).replace(/\\/g, '/'))
    .replace(/^(\.\.\/)+/, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (entries.has(normalized)) return entries.get(normalized);
  const lower = normalized.toLowerCase();
  for (const [k, v] of entries) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

export async function parseEpubMetadataAndCover(
  epubPath,
  { extractCover = true } = {},
) {
  const empty = {
    opfTitle: '',
    author: '',
    publisher: '',
    language: '',
    coverBuffer: null,
    coverExt: null,
  };
  let fh = null;
  try {
    fh = await fs.open(epubPath, 'r');
    const stat = await fh.stat();
    const entries = await readZipIndex(fh, stat.size);
    if (!entries || entries.size === 0) return empty;

    const containerEntry = findZipEntry(entries, 'META-INF/container.xml');
    let opfPath = null;
    if (containerEntry) {
      const containerBuf = await readZipEntryBuffer(
        fh,
        stat.size,
        containerEntry,
        1024 * 1024,
      );
      if (containerBuf) {
        const containerXml = containerBuf.toString('utf8');
        const rootMatch = /<rootfile\b([^>]+)>/i.exec(containerXml);
        if (rootMatch) {
          const attrs = parseXmlAttributes(rootMatch[1]);
          if (attrs['full-path']) opfPath = attrs['full-path'];
        }
      }
    }
    if (!opfPath) {
      for (const key of entries.keys()) {
        if (/\.opf$/i.test(key)) {
          opfPath = key;
          break;
        }
      }
    }
    if (!opfPath) return empty;

    const opfEntry = findZipEntry(entries, opfPath);
    if (!opfEntry) return empty;
    const opfBuf = await readZipEntryBuffer(
      fh,
      stat.size,
      opfEntry,
      2 * 1024 * 1024,
    );
    if (!opfBuf) return empty;
    const opfXml = opfBuf.toString('utf8');

    const opfTitle = extractDcTagValues(opfXml, 'title')[0] || '';
    const author = extractDcTagValues(opfXml, 'creator').join(', ');
    const publisher = extractDcTagValues(opfXml, 'publisher')[0] || '';
    const language = extractDcTagValues(opfXml, 'language')[0] || '';

    let coverBuffer = null;
    let coverExt = null;

    if (extractCover) {
      const items = [];
      const itemRe = /<item\b([^>]+)\/?>/gi;
      let m;
      while ((m = itemRe.exec(opfXml)) !== null) {
        items.push(parseXmlAttributes(m[1]));
      }

      let coverIdFromMeta = '';
      const metaRe = /<meta\b([^>]+)\/?>/gi;
      while ((m = metaRe.exec(opfXml)) !== null) {
        const attrs = parseXmlAttributes(m[1]);
        if (attrs.name?.toLowerCase() === 'cover' && attrs.content) {
          coverIdFromMeta = attrs.content;
          break;
        }
      }

      const isImageItem = (it) =>
        typeof it['media-type'] === 'string' &&
        it['media-type'].toLowerCase().startsWith('image/');

      const coverItem =
        items.find(
          (it) =>
            isImageItem(it) &&
            typeof it.properties === 'string' &&
            it.properties.split(/\s+/).includes('cover-image'),
        ) ||
        (coverIdFromMeta
          ? items.find(
              (it) =>
                it.id === coverIdFromMeta &&
                it.href &&
                (isImageItem(it) || /\.(jpe?g|png|webp|gif)$/i.test(it.href)),
            )
          : null) ||
        items.find(
          (it) =>
            isImageItem(it) &&
            ((it.id && /^cover(?:-image)?$/i.test(it.id)) ||
              (it.href &&
                /(?:^|\/)cover\.(?:jpe?g|png|webp|gif)$/i.test(it.href))),
        ) ||
        null;

      if (coverItem?.href) {
        let decodedHref = coverItem.href;
        try {
          decodedHref = decodeURIComponent(coverItem.href);
        } catch {
          // Use raw href when malformed percent-encoding appears.
        }
        const opfDir = path.posix.dirname(opfPath.replace(/\\/g, '/'));
        const candidateRel =
          opfDir && opfDir !== '.'
            ? path.posix.join(opfDir, decodedHref)
            : decodedHref;
        const coverEntry =
          findZipEntry(entries, candidateRel) ||
          findZipEntry(entries, decodedHref);
        if (coverEntry) {
          const rawBuf = await readZipEntryBuffer(fh, stat.size, coverEntry);
          const detectedExt = detectImageExtension(rawBuf);
          if (rawBuf && detectedExt) {
            coverBuffer = rawBuf;
            coverExt = detectedExt;
          }
        }
      }
    }

    return {
      opfTitle,
      author,
      publisher,
      language,
      coverBuffer,
      coverExt,
    };
  } catch {
    return empty;
  } finally {
    await fh?.close().catch(() => {});
  }
}

export async function writeCachedBookCover(dataDir, bookId, buffer, ext) {
  if (!dataDir || !bookId || !buffer || !ext) return null;
  const relKey = path.posix.join('book-covers', `${bookId}.${ext}`);
  const cacheBase = path.resolve(dataDir, 'cache');
  const target = path.resolve(cacheBase, relKey);
  if (!target.startsWith(cacheBase + path.sep)) return null;
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, buffer);
  try {
    await fs.rename(tmp, target);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  return relKey;
}

export function formatBookIndexFields(title, category) {
  return {
    initialLetter: initialLetter(title),
    sortKey: pinyinSortKey(title),
    categorySort: pinyinSortKey(category),
  };
}

const EPUB_ENTRY_MIME = {
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.opf': 'application/oebps-package+xml; charset=utf-8',
  '.ncx': 'application/x-dtbncx+xml; charset=utf-8',
  '.smil': 'application/smil+xml; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
};

export function epubEntryContentType(entryPath) {
  const ext = path.posix.extname(String(entryPath || '')).toLowerCase();
  return EPUB_ENTRY_MIME[ext] || 'application/octet-stream';
}

function hasUnsafeRelSegment(rawPath) {
  if (!rawPath || rawPath.includes('\0')) return true;
  return String(rawPath)
    .replace(/\\/g, '/')
    .split('/')
    .some((seg) => seg === '..');
}

export function createEpubArchiveCache({ maxArchives = 24 } = {}) {
  const cache = new Map();

  async function loadIndex(epubPath) {
    const stat = await fs.stat(epubPath);
    if (!stat.isFile()) return null;
    const cached = cache.get(epubPath);
    if (
      cached &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size
    ) {
      cache.delete(epubPath);
      cache.set(epubPath, cached);
      return cached;
    }
    let fh = null;
    try {
      fh = await fs.open(epubPath, 'r');
      const entries = await readZipIndex(fh, stat.size);
      if (!entries) return null;
      const record = { mtimeMs: stat.mtimeMs, size: stat.size, entries };
      cache.delete(epubPath);
      cache.set(epubPath, record);
      while (cache.size > maxArchives) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }
      return record;
    } finally {
      await fh?.close().catch(() => {});
    }
  }

  return {
    async getManifest(epubPath) {
      const idx = await loadIndex(epubPath);
      if (!idx) return null;
      const entries = {};
      for (const [name, meta] of idx.entries) {
        entries[name] = meta.uncompressedSize;
      }
      return {
        size: idx.size,
        mtimeMs: idx.mtimeMs,
        entries,
      };
    },
    async readEntry(
      epubPath,
      rawRelPath,
      { maxBytes = 64 * 1024 * 1024 } = {},
    ) {
      if (hasUnsafeRelSegment(rawRelPath)) return null;
      const idx = await loadIndex(epubPath);
      if (!idx) return null;
      let entry = findZipEntry(idx.entries, rawRelPath);
      if (!entry) {
        try {
          const decoded = decodeURIComponent(rawRelPath);
          if (!hasUnsafeRelSegment(decoded)) {
            entry = findZipEntry(idx.entries, decoded);
          }
        } catch {
          // Malformed percent encoding; leave entry null.
        }
      }
      if (!entry) return null;
      let fh = null;
      try {
        fh = await fs.open(epubPath, 'r');
        const buffer = await readZipEntryBuffer(fh, idx.size, entry, maxBytes);
        if (!buffer) return null;
        return {
          entry,
          buffer,
          mtimeMs: idx.mtimeMs,
          fileSize: idx.size,
          contentType: epubEntryContentType(entry.name),
        };
      } finally {
        await fh?.close().catch(() => {});
      }
    },
    clear() {
      cache.clear();
    },
  };
}
