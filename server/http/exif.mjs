import fsSync from 'node:fs';
import path from 'node:path';

const JPEG_EXTS = new Set(['.jpg', '.jpeg']);
const INITIAL_READ_BYTES = 20480;
const FALLBACK_READ_BYTES = 65536;
const sharedSmallBuf = Buffer.allocUnsafe(INITIAL_READ_BYTES);
const sharedLargeBuf = Buffer.allocUnsafe(FALLBACK_READ_BYTES);

export function isJpegPath(filePath) {
  return JPEG_EXTS.has(path.extname(String(filePath || '')).toLowerCase());
}

function hasApp1Exif(jpeg) {
  let off = 2;
  while (off + 4 < jpeg.length) {
    if (jpeg[off] !== 0xff) {
      off++;
      continue;
    }
    while (off < jpeg.length && jpeg[off] === 0xff) off++;
    if (off >= jpeg.length) break;
    const marker = jpeg[off++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (off + 2 > jpeg.length) break;
    const size = jpeg.readUInt16BE(off);
    if (size < 2 || off + size > jpeg.length) break;
    if (
      marker === 0xe1 &&
      size >= 10 &&
      jpeg.toString('ascii', off + 2, off + 8) === 'Exif\0\0'
    ) {
      return true;
    }
    off += size;
  }
  return false;
}

// Build a minimal 32-byte APP1 Exif segment carrying only IFD0 Orientation so browsers
// render rotated EXIF thumbnails upright without decoding/re-encoding the JPEG payload.
function buildOrientationApp1(orientation) {
  const seg = Buffer.alloc(32);
  // Marker FFE1 + length 30 (0x001E)
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg.writeUInt16BE(30, 2);
  // "Exif\0\0"
  seg.write('Exif\0\0', 4, 'ascii');
  // TIFF header (big-endian "MM", magic 42, IFD0 offset = 8)
  seg.write('MM', 10, 'ascii');
  seg.writeUInt16BE(42, 12);
  seg.writeUInt32BE(8, 14);
  // IFD0: 1 entry -> tag 0x0112 (Orientation), type 3 (SHORT), count 1, value = orientation
  seg.writeUInt16BE(1, 18);
  seg.writeUInt16BE(0x0112, 20);
  seg.writeUInt16BE(3, 22);
  seg.writeUInt32BE(1, 24);
  seg.writeUInt16BE(orientation, 28);
  seg.writeUInt16BE(0, 30);
  return seg;
}

export function ensureExifOrientation(jpeg, orientation) {
  if (
    !orientation ||
    orientation <= 1 ||
    orientation > 8 ||
    jpeg.length < 4 ||
    jpeg[0] !== 0xff ||
    jpeg[1] !== 0xd8
  ) {
    return jpeg;
  }
  if (hasApp1Exif(jpeg)) return jpeg;
  const app1 = buildOrientationApp1(orientation);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

// Parse APP1 EXIF orientation (IFD0) and optional embedded JPEG thumbnail (IFD1)
// from a JPEG header slice. Returns:
//   - { jpeg: Buffer, orientation: number } on hit
//   - { needMore: number } if APP1 extends beyond provided buffer
//   - null if no embedded JPEG thumbnail exists
export function parseExifThumb(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let off = 2;
  while (off + 4 < buf.length) {
    if (buf[off] !== 0xff) {
      off++;
      continue;
    }
    while (off < buf.length && buf[off] === 0xff) off++;
    if (off >= buf.length) break;
    const marker = buf[off++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (off + 2 > buf.length) break;
    const size = buf.readUInt16BE(off);
    if (size < 2) break;
    if (off + size > buf.length) {
      if (marker === 0xe1) return { needMore: off + size };
      return null;
    }
    if (
      marker === 0xe1 &&
      size >= 16 &&
      buf.toString('ascii', off + 2, off + 8) === 'Exif\0\0'
    ) {
      const tiffStart = off + 8;
      const tiffEnd = off + size;
      const le = buf[tiffStart] === 0x49 && buf[tiffStart + 1] === 0x49;
      const be = buf[tiffStart] === 0x4d && buf[tiffStart + 1] === 0x4d;
      if (!le && !be) return null;
      const u16 = (p) => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
      const u32 = (p) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
      const ifd0Off = u32(tiffStart + 4);
      const ifd0 = tiffStart + ifd0Off;
      if (ifd0 < tiffStart || ifd0 + 2 > tiffEnd) return null;
      const n0 = u16(ifd0);
      let orientation = 1;
      for (let i = 0; i < n0; i++) {
        const e = ifd0 + 2 + i * 12;
        if (e + 12 > tiffEnd) break;
        if (u16(e) === 0x0112) {
          const val = u16(e + 8);
          if (val >= 1 && val <= 8) orientation = val;
        }
      }
      const nextPtr = ifd0 + 2 + n0 * 12;
      if (nextPtr + 4 > tiffEnd) return null;
      const ifd1Off = u32(nextPtr);
      if (!ifd1Off) return null;
      const ifd1 = tiffStart + ifd1Off;
      if (ifd1 < tiffStart || ifd1 + 2 > tiffEnd) return null;
      const n1 = u16(ifd1);
      let thumbOff = 0;
      let thumbLen = 0;
      let compression = 6;
      let thumbOrient = null;
      for (let i = 0; i < n1; i++) {
        const e = ifd1 + 2 + i * 12;
        if (e + 12 > tiffEnd) break;
        const tag = u16(e);
        if (tag === 0x0201) thumbOff = u32(e + 8);
        else if (tag === 0x0202) thumbLen = u32(e + 8);
        else if (tag === 0x0103) compression = u16(e + 8);
        else if (tag === 0x0112) {
          const val = u16(e + 8);
          if (val >= 1 && val <= 8) thumbOrient = val;
        }
      }
      if (
        compression === 6 &&
        thumbOff > 0 &&
        thumbLen >= 64 &&
        tiffStart + thumbOff + thumbLen <= tiffEnd
      ) {
        const raw = buf.subarray(
          tiffStart + thumbOff,
          tiffStart + thumbOff + thumbLen,
        );
        if (raw.length >= 4 && raw[0] === 0xff && raw[1] === 0xd8) {
          const effectiveOrient = thumbOrient ?? orientation;
          const jpeg = ensureExifOrientation(Buffer.from(raw), effectiveOrient);
          return { jpeg, orientation: effectiveOrient };
        }
      }
      return null;
    }
    off += size;
  }
  return null;
}

export function readExifThumbSync(filePath) {
  if (!isJpegPath(filePath)) return null;
  let fd;
  try {
    fd = fsSync.openSync(filePath, 'r');
    const bytesRead = fsSync.readSync(
      fd,
      sharedSmallBuf,
      0,
      INITIAL_READ_BYTES,
      0,
    );
    let parsed = parseExifThumb(sharedSmallBuf.subarray(0, bytesRead));
    if (parsed && parsed.needMore && parsed.needMore <= FALLBACK_READ_BYTES) {
      const targetLen = Math.min(FALLBACK_READ_BYTES, parsed.needMore);
      const secondRead = fsSync.readSync(fd, sharedLargeBuf, 0, targetLen, 0);
      parsed = parseExifThumb(sharedLargeBuf.subarray(0, secondRead));
    }
    return parsed && parsed.jpeg ? parsed : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fsSync.closeSync(fd);
      } catch {
        // Ignore close error.
      }
    }
  }
}

export async function readExifThumb(filePath) {
  return readExifThumbSync(filePath);
}

export class ExifThumbCache {
  constructor(maxEntries = 512) {
    this.maxEntries = maxEntries;
    this.map = new Map();
  }

  get(key) {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  clear() {
    this.map.clear();
  }
}

const RAW_EXTS = new Set([
  '.cr3',
  '.cr2',
  '.dng',
  '.nef',
  '.arw',
  '.raf',
  '.orf',
  '.rw2',
]);

export function isRawPath(filePath) {
  return RAW_EXTS.has(path.extname(String(filePath || '')).toLowerCase());
}

function parseExifDateString(str) {
  if (!str || typeof str !== 'string') return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(
    str.trim(),
  );
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6]);
  if (y < 1900 || y > 2199 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  return Number.isFinite(ms) ? ms : null;
}

function readTiffAscii(buf, tiffStart, tiffEnd, entryOff, count, u32) {
  if (count <= 0 || count > 64) return null;
  const strOff = count <= 4 ? entryOff + 8 : tiffStart + u32(entryOff + 8);
  if (strOff < tiffStart || strOff + count > tiffEnd) return null;
  return buf.toString('ascii', strOff, strOff + count).replace(/\0+$/, '');
}

function parseTiffExifMeta(buf, tiffStart, tiffEnd) {
  if (tiffEnd - tiffStart < 8) return { orientation: 1, capturedAt: null };
  const le = buf[tiffStart] === 0x49 && buf[tiffStart + 1] === 0x49;
  const be = buf[tiffStart] === 0x4d && buf[tiffStart + 1] === 0x4d;
  if (!le && !be) return { orientation: 1, capturedAt: null };
  const u16 = (p) => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
  const u32 = (p) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
  const ifd0Off = u32(tiffStart + 4);
  const ifd0 = tiffStart + ifd0Off;
  if (ifd0 < tiffStart || ifd0 + 2 > tiffEnd) {
    return { orientation: 1, capturedAt: null };
  }
  const n0 = u16(ifd0);
  let orientation = 1;
  let exifIfdOff = 0;
  let fallbackDate = null;
  for (let i = 0; i < n0; i++) {
    const e = ifd0 + 2 + i * 12;
    if (e + 12 > tiffEnd) break;
    const tag = u16(e);
    if (tag === 0x0112) {
      const val = u16(e + 8);
      if (val >= 1 && val <= 8) orientation = val;
    } else if (tag === 0x8769) {
      exifIfdOff = u32(e + 8);
    } else if (tag === 0x0132) {
      fallbackDate = parseExifDateString(
        readTiffAscii(buf, tiffStart, tiffEnd, e, u32(e + 4), u32),
      );
    }
  }
  let capturedAt = null;
  if (exifIfdOff > 0) {
    const exifIfd = tiffStart + exifIfdOff;
    if (exifIfd >= tiffStart && exifIfd + 2 <= tiffEnd) {
      const nExif = u16(exifIfd);
      let digitized = null;
      for (let i = 0; i < nExif; i++) {
        const e = exifIfd + 2 + i * 12;
        if (e + 12 > tiffEnd) break;
        const tag = u16(e);
        if (tag === 0x9003) {
          capturedAt = parseExifDateString(
            readTiffAscii(buf, tiffStart, tiffEnd, e, u32(e + 4), u32),
          );
        } else if (tag === 0x9004) {
          digitized = parseExifDateString(
            readTiffAscii(buf, tiffStart, tiffEnd, e, u32(e + 4), u32),
          );
        }
      }
      if (!capturedAt) capturedAt = digitized;
    }
  }
  return { orientation, capturedAt: capturedAt ?? fallbackDate };
}

/**
 * Extracts EXIF orientation (1..8) and DateTimeOriginal (UTC ms) from a JPEG buffer slice.
 */
export function parseExifMeta(buf) {
  if (!buf || buf.length < 4) return { orientation: 1, capturedAt: null };
  // Direct TIFF header (CR2 / DNG / NEF / ARW)
  if (
    (buf[0] === 0x49 && buf[1] === 0x49) ||
    (buf[0] === 0x4d && buf[1] === 0x4d)
  ) {
    return parseTiffExifMeta(buf, 0, buf.length);
  }
  if (buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { orientation: 1, capturedAt: null };
  }
  let off = 2;
  while (off + 4 < buf.length) {
    if (buf[off] !== 0xff) {
      off++;
      continue;
    }
    while (off < buf.length && buf[off] === 0xff) off++;
    if (off >= buf.length) break;
    const marker = buf[off++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (off + 2 > buf.length) break;
    const size = buf.readUInt16BE(off);
    if (size < 2 || off + size > buf.length) break;
    if (
      marker === 0xe1 &&
      size >= 16 &&
      buf.toString('ascii', off + 2, off + 8) === 'Exif\0\0'
    ) {
      return parseTiffExifMeta(buf, off + 8, off + size);
    }
    off += size;
  }
  return { orientation: 1, capturedAt: null };
}

export function readExifMetaSync(filePath) {
  let fd;
  try {
    fd = fsSync.openSync(filePath, 'r');
    const bytesRead = fsSync.readSync(
      fd,
      sharedLargeBuf,
      0,
      FALLBACK_READ_BYTES,
      0,
    );
    return parseExifMeta(sharedLargeBuf.subarray(0, bytesRead));
  } catch {
    return { orientation: 1, capturedAt: null };
  } finally {
    if (fd !== undefined) {
      try {
        fsSync.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

function readExact(fd, pos, len) {
  if (pos < 0 || len <= 0) return null;
  const buf = Buffer.allocUnsafe(len);
  const n = fsSync.readSync(fd, buf, 0, len, pos);
  return n > 0 ? buf.subarray(0, n) : null;
}

function isJpegSoi(buf) {
  return (
    buf &&
    buf.length >= 4 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  );
}

/**
 * Extracts the largest embedded JPEG preview from a TIFF-based RAW file
 * (.cr2, .dng, .nef, .arw, .orf, .rw2) with zero external dependencies.
 */
function extractTiffRawPreview(fd, fileSize) {
  const hdr = readExact(fd, 0, Math.min(fileSize, 65536));
  if (!hdr || hdr.length < 8) return null;
  const le = hdr[0] === 0x49 && hdr[1] === 0x49;
  const be = hdr[0] === 0x4d && hdr[1] === 0x4d;
  if (!le && !be) return null;
  const u16At = (b, p) => (le ? b.readUInt16LE(p) : b.readUInt16BE(p));
  const u32At = (b, p) => (le ? b.readUInt32LE(p) : b.readUInt32BE(p));
  const magic = u16At(hdr, 2);
  if (magic !== 42 && magic !== 0x0055) return null;

  const visited = new Set();
  const queue = [u32At(hdr, 4)];
  const candidates = [];
  let orientation = 1;

  while (queue.length && visited.size < 24) {
    const ifdOff = queue.shift();
    if (!ifdOff || ifdOff < 8 || ifdOff >= fileSize || visited.has(ifdOff)) {
      continue;
    }
    visited.add(ifdOff);
    const countBuf = readExact(fd, ifdOff, 2);
    if (!countBuf || countBuf.length < 2) continue;
    const count = u16At(countBuf, 0);
    if (count === 0 || count > 256) continue;
    const entriesLen = count * 12 + 4;
    const entriesBuf = readExact(fd, ifdOff + 2, entriesLen);
    if (!entriesBuf || entriesBuf.length < count * 12) continue;

    let jpegOff = 0;
    let jpegLen = 0;
    let stripOff = 0;
    let stripLen = 0;
    let compression = 0;

    for (let i = 0; i < count; i++) {
      const e = i * 12;
      const tag = u16At(entriesBuf, e);
      const type = u16At(entriesBuf, e + 2);
      const cnt = u32At(entriesBuf, e + 4);
      const val32 = u32At(entriesBuf, e + 8);
      const val16 = u16At(entriesBuf, e + 8);

      if (tag === 0x0112 && visited.size === 1 && val16 >= 1 && val16 <= 8) {
        orientation = val16;
      } else if (tag === 0x0201) {
        jpegOff = val32;
      } else if (tag === 0x0202) {
        jpegLen = val32;
      } else if (tag === 0x0111 && cnt === 1) {
        stripOff = val32;
      } else if (tag === 0x0117 && cnt === 1) {
        stripLen = val32;
      } else if (tag === 0x0103) {
        compression = val16;
      } else if (tag === 0x014a && (type === 4 || type === 13)) {
        // SubIFDs pointer(s)
        if (cnt === 1) {
          queue.push(val32);
        } else if (cnt > 1 && cnt <= 8) {
          const subPtrs = readExact(fd, val32, cnt * 4);
          if (subPtrs) {
            for (let k = 0; k < cnt && k * 4 + 4 <= subPtrs.length; k++) {
              queue.push(u32At(subPtrs, k * 4));
            }
          }
        }
      }
    }

    if (
      jpegOff > 0 &&
      jpegLen >= 128 &&
      jpegOff + jpegLen <= fileSize &&
      jpegLen <= 16 * 1024 * 1024
    ) {
      candidates.push({ offset: jpegOff, length: jpegLen });
    }
    if (
      (compression === 6 || compression === 7) &&
      stripOff > 0 &&
      stripLen >= 128 &&
      stripOff + stripLen <= fileSize &&
      stripLen <= 16 * 1024 * 1024
    ) {
      candidates.push({ offset: stripOff, length: stripLen });
    }

    if (entriesBuf.length >= count * 12 + 4) {
      const nextIfd = u32At(entriesBuf, count * 12);
      if (nextIfd > 0) queue.push(nextIfd);
    }
  }

  candidates.sort((a, b) => b.length - a.length);
  for (const cand of candidates) {
    const probe = readExact(fd, cand.offset, 4);
    if (!isJpegSoi(probe)) continue;
    const raw = readExact(fd, cand.offset, cand.length);
    if (raw && raw.length >= 128 && isJpegSoi(raw)) {
      return { jpeg: ensureExifOrientation(raw, orientation), orientation };
    }
  }
  return null;
}

/**
 * Extracts embedded JPEG preview from Canon ISOBMFF .CR3 containers
 * (locates PRVW / THMB boxes inside top-level uuid or moov/uuid boxes, plus CMT1 orientation).
 */
function extractCr3Preview(fd, fileSize) {
  const MAX_PREVIEW = 16 * 1024 * 1024;
  const candidates = [];
  let orientation = 1;

  const walkBoxes = (start, end, depth) => {
    if (depth > 4) return;
    let pos = start;
    let count = 0;
    while (pos + 8 <= end && count < 64) {
      count++;
      const hdr = readExact(fd, pos, 16);
      if (!hdr || hdr.length < 8) break;
      let size = hdr.readUInt32BE(0);
      const type = hdr.toString('ascii', 4, 8);
      let headerLen = 8;
      if (size === 1) {
        if (hdr.length < 16) break;
        const big = Number(hdr.readBigUInt64BE(8));
        if (!Number.isSafeInteger(big) || big < 16) break;
        size = big;
        headerLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerLen || pos + size > end) break;
      const boxStart = pos + headerLen;
      const boxEnd = pos + size;

      if (type === 'moov') {
        walkBoxes(boxStart, boxEnd, depth + 1);
      } else if (type === 'uuid' && boxEnd - boxStart > 24) {
        // Canon UUID boxes contain nested child boxes right after the 16-byte UUID
        // (and sometimes 8-byte header before PRVW). Check both +16 and +24.
        const innerProbe = readExact(fd, boxStart + 16, 16);
        if (innerProbe && innerProbe.length >= 8) {
          const childType = innerProbe.toString('ascii', 4, 8);
          if (
            /^[A-Za-z0-9_ ]{4}$/.test(childType) &&
            (childType === 'PRVW' ||
              childType === 'THMB' ||
              childType === 'CNCV' ||
              childType === 'CMT1' ||
              childType === 'CCTP')
          ) {
            walkBoxes(boxStart + 16, boxEnd, depth + 1);
          } else if (innerProbe.length >= 16) {
            const shiftedType = innerProbe.toString('ascii', 12, 16);
            if (shiftedType === 'PRVW' || shiftedType === 'THMB') {
              walkBoxes(boxStart + 24, boxEnd, depth + 1);
            }
          }
        }
      } else if (type === 'CMT1') {
        const cmt = readExact(fd, boxStart, Math.min(4096, boxEnd - boxStart));
        if (cmt) {
          const meta = parseTiffExifMeta(cmt, 0, cmt.length);
          if (meta.orientation >= 1 && meta.orientation <= 8) {
            orientation = meta.orientation;
          }
        }
      } else if (type === 'PRVW' || type === 'THMB') {
        // PRVW payload has a 16-byte header before SOI; THMB has a 16-byte header too.
        // Scan first 64 bytes inside payload for JPEG SOI (FF D8 FF).
        const scanLen = Math.min(64, boxEnd - boxStart);
        const head = readExact(fd, boxStart, scanLen);
        if (head) {
          for (let i = 0; i + 3 <= head.length; i++) {
            if (
              head[i] === 0xff &&
              head[i + 1] === 0xd8 &&
              head[i + 2] === 0xff
            ) {
              const jpegStart = boxStart + i;
              const jpegLen = boxEnd - jpegStart;
              if (jpegLen >= 128 && jpegLen <= MAX_PREVIEW) {
                candidates.push({
                  offset: jpegStart,
                  length: jpegLen,
                  priority: type === 'PRVW' ? 2 : 1,
                });
              }
              break;
            }
          }
        }
      }
      pos = boxEnd;
    }
  };

  walkBoxes(0, fileSize, 0);
  candidates.sort((a, b) => b.priority - a.priority || b.length - a.length);
  for (const cand of candidates) {
    const raw = readExact(fd, cand.offset, cand.length);
    if (raw && raw.length >= 128 && isJpegSoi(raw)) {
      return { jpeg: ensureExifOrientation(raw, orientation), orientation };
    }
  }
  return null;
}

/**
 * Extracts an embedded JPEG preview from a RAW negative (.CR3, .CR2, .DNG, .NEF, .ARW, etc.)
 * purely in JS with zero native libraries. Returns `{ jpeg: Buffer, orientation: number }` or null.
 */
export function readRawPreviewSync(filePath) {
  if (!isRawPath(filePath)) return null;
  let fd;
  try {
    const st = fsSync.statSync(filePath);
    if (!st.isFile() || st.size < 64) return null;
    fd = fsSync.openSync(filePath, 'r');
    const head = readExact(fd, 0, Math.min(st.size, 16));
    if (!head || head.length < 12) return null;
    if (head.toString('ascii', 4, 8) === 'ftyp') {
      return extractCr3Preview(fd, st.size);
    }
    return extractTiffRawPreview(fd, st.size);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fsSync.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}
