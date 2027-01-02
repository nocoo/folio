import fs from 'node:fs/promises';
import path from 'node:path';
import { naturalSort } from './series/adapter.mjs';

export const COVER_EXT_ORDER = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'];
export const EXACT_COVER_RE = /^cover\.(png|jpe?g|webp|avif|gif)$/i;
export const EXACT_COVER_TIMELINE_RE =
  /^cover\.(png|jpe?g|webp|avif|gif|heic|heif)$/i;

const EXT_RANK = new Map([
  ['png', 0],
  ['jpg', 1],
  ['jpeg', 2],
  ['webp', 3],
  ['avif', 4],
  ['gif', 5],
  ['heic', 6],
  ['heif', 7],
]);

export function isPortraitDimensions(width, height) {
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0 &&
    height > width
  );
}

function extRank(filename) {
  const ext = path
    .extname(String(filename || ''))
    .replace(/^\./, '')
    .toLowerCase();
  return EXT_RANK.get(ext) ?? 99;
}

export function isExactCoverFilename(filename, { allowHeic = false } = {}) {
  const re = allowHeic ? EXACT_COVER_TIMELINE_RE : EXACT_COVER_RE;
  return re.test(String(filename || ''));
}

export function posterAliasRank(filename) {
  const lower = String(filename || '').toLowerCase();
  if (/^cover\.(png|jpe?g|webp|avif|gif)$/i.test(lower)) return 0;
  if (/^poster\.(png|jpe?g|webp|avif|gif)$/i.test(lower)) return 1;
  if (/[-_]cover\.(png|jpe?g|webp|avif|gif)$/i.test(lower)) return 2;
  if (/[-_]poster\.(png|jpe?g|webp|avif|gif)$/i.test(lower)) return 3;
  if (/(?:^|[-_])(front|folder)\.(png|jpe?g|webp|avif|gif)$/i.test(lower)) {
    return 4;
  }
  return -1;
}

function parsePng(buf) {
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    return w > 0 && h > 0 ? [w, h] : null;
  }
  return null;
}

function parseGif(buf) {
  if (
    buf.length >= 10 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46
  ) {
    const w = buf.readUInt16LE(6);
    const h = buf.readUInt16LE(8);
    return w > 0 && h > 0 ? [w, h] : null;
  }
  return null;
}

function parseWebp(buf) {
  if (
    buf.length < 25 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const w = 1 + buf.readUIntLE(24, 3);
    const h = 1 + buf.readUIntLE(27, 3);
    return w > 0 && h > 0 ? [w, h] : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const w = buf.readUInt16LE(26) & 0x3fff;
    const h = buf.readUInt16LE(28) & 0x3fff;
    return w > 0 && h > 0 ? [w, h] : null;
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const w = (bits & 0x3fff) + 1;
    const h = ((bits >> 14) & 0x3fff) + 1;
    return w > 0 && h > 0 ? [w, h] : null;
  }
  return null;
}

function readExifOrientation(buf) {
  if (buf.length < 14 || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    if (
      marker === 0xe1 &&
      segLen >= 16 &&
      buf.toString('ascii', offset + 2, offset + 8) === 'Exif\0\0'
    ) {
      const tiffStart = offset + 8;
      const byteOrder = buf.toString('ascii', tiffStart, tiffStart + 2);
      const le = byteOrder === 'II';
      if (!le && byteOrder !== 'MM') return 1;
      const u16 = (pos) => (le ? buf.readUInt16LE(pos) : buf.readUInt16BE(pos));
      const u32 = (pos) => (le ? buf.readUInt32LE(pos) : buf.readUInt32BE(pos));
      if (tiffStart + 8 > buf.length) return 1;
      const ifdOffset = u32(tiffStart + 4);
      const ifdPos = tiffStart + ifdOffset;
      if (ifdPos + 2 > buf.length) return 1;
      const count = u16(ifdPos);
      for (let i = 0; i < count; i++) {
        const entryPos = ifdPos + 2 + i * 12;
        if (entryPos + 12 > buf.length) break;
        if (u16(entryPos) === 0x0112) {
          return u16(entryPos + 8);
        }
      }
      return 1;
    }
    offset += segLen;
  }
  return 1;
}

function parseJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buf.length) break;
    const size = buf.readUInt16BE(offset);
    if (size < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 <= buf.length) {
      const h = buf.readUInt16BE(offset + 3);
      const w = buf.readUInt16BE(offset + 5);
      if (w > 0 && h > 0) {
        const orientation = readExifOrientation(buf);
        return orientation >= 5 && orientation <= 8 ? [h, w] : [w, h];
      }
      return null;
    }
    offset += size;
  }
  return null;
}

export function parseImageDimensionsHeader(buf) {
  if (!buf || buf.length < 10) return null;
  return parsePng(buf) || parseJpeg(buf) || parseWebp(buf) || parseGif(buf);
}

export async function readImageDimensionsHeader(filePath) {
  if (!filePath) return null;
  let fh;
  try {
    fh = await fs.open(filePath, 'r');
    const buf = Buffer.allocUnsafe(65536);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return parseImageDimensionsHeader(buf.subarray(0, bytesRead));
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

export function pickBestExactCover(
  candidates,
  { getName = (c) => c.filename, allowHeic = false } = {},
) {
  const exact = candidates.filter((c) =>
    isExactCoverFilename(getName(c), { allowHeic }),
  );
  if (!exact.length) return null;
  exact.sort(
    (a, b) =>
      extRank(getName(a)) - extRank(getName(b)) ||
      naturalSort(getName(a), getName(b)),
  );
  return exact[0];
}

export function pickBestPosterAlias(
  candidates,
  { getName = (c) => c.filename } = {},
) {
  const matches = candidates
    .map((c) => ({ item: c, rank: posterAliasRank(getName(c)) }))
    .filter((x) => x.rank >= 0);
  if (!matches.length) return null;
  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      extRank(getName(a.item)) - extRank(getName(b.item)) ||
      naturalSort(getName(a.item), getName(b.item)),
  );
  return matches[0].item;
}

/**
 * Unified cover selector across all Folio modules:
 * 1. Explicit `cover.(png|jpg|jpeg|webp|avif|gif)` (png > jpg > jpeg > webp > avif > gif)
 * 2. Optional domain aliases (`poster/front/folder.*` or loose `*cover*`)
 * 3. First portrait image (`height > width`), lazily probing dimensions and stopping on first hit
 * 4. Optional fallback to first eligible candidate when no portrait exists
 */
export async function selectCoverCandidate(
  candidates,
  {
    getName = (c) => c.filename,
    allowHeic = false,
    allowPosterAliases = false,
    allowLooseCover = false,
    isPortraitCandidate = () => true,
    getCachedDimensions = (c) =>
      c && c.width > 0 && c.height > 0 ? [c.width, c.height] : null,
    probeDimensions = null,
    onDimensions = null,
    fallbackToFirst = true,
  } = {},
) {
  if (!candidates || !candidates.length) return null;

  const exact = pickBestExactCover(candidates, { getName, allowHeic });
  if (exact) return exact;

  if (allowPosterAliases) {
    const alias = pickBestPosterAlias(candidates, { getName });
    if (alias) return alias;
  }

  if (allowLooseCover) {
    const loose = candidates.find((c) =>
      /cover/i.test(String(getName(c) || '')),
    );
    if (loose) return loose;
  }

  const eligible = candidates.filter(isPortraitCandidate);
  for (const item of eligible) {
    let dims = getCachedDimensions(item);
    if (!dims && probeDimensions) {
      dims = await probeDimensions(item);
      if (dims && dims[0] > 0 && dims[1] > 0 && onDimensions) {
        onDimensions(item, dims[0], dims[1]);
      }
    }
    if (dims && isPortraitDimensions(dims[0], dims[1])) {
      return item;
    }
  }

  if (!fallbackToFirst) return null;
  return eligible[0] || candidates[0] || null;
}
