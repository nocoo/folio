import fs from 'node:fs/promises';
import { isRawPath, parseExifMeta, readRawPreviewSync } from './exif.mjs';

const cache = new Map();
const MAX_CACHE = 5000;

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
    buf.length < 30 ||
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
    const marker = buf[offset];
    offset += 1;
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
      return w > 0 && h > 0 ? [w, h] : null;
    }
    offset += size;
  }
  return null;
}

export function parseImageDimensions(buf) {
  const png = parsePng(buf);
  if (png) return png;
  const jpeg = parseJpeg(buf);
  if (jpeg) {
    const { orientation } = parseExifMeta(buf);
    if (orientation >= 5 && orientation <= 8) {
      return [jpeg[1], jpeg[0]];
    }
    return jpeg;
  }
  return parseWebp(buf) || parseGif(buf);
}

export async function readImageDimensions(filePath) {
  if (cache.has(filePath)) return cache.get(filePath);
  if (isRawPath(filePath)) {
    const preview = readRawPreviewSync(filePath);
    const dims = preview?.jpeg ? parseImageDimensions(preview.jpeg) : null;
    if (cache.size >= MAX_CACHE) cache.clear();
    cache.set(filePath, dims);
    return dims;
  }
  let handle;
  try {
    handle = await fs.open(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const dims = parseImageDimensions(buf.subarray(0, bytesRead));
    if (cache.size >= MAX_CACHE) cache.clear();
    cache.set(filePath, dims);
    return dims;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function readAlbumDimensions(files, concurrency = 12) {
  const results = new Array(files.length).fill(null);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, files.length) },
    async () => {
      while (cursor < files.length) {
        const index = cursor++;
        results[index] = await readImageDimensions(files[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}
