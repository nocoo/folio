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
