import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
const root = fileURLToPath(new URL('../', import.meta.url));
export const dsmSizes = [16, 24, 32, 48, 64, 72, 256];
export const webSizes = {
  'favicon.png': 64,
  'apple-touch-icon.png': 180,
  'logo-mark.png': 256,
};
const background = [245, 245, 247];
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type);
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  t.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc(Buffer.concat([t, data])), out.length - 4);
  return out;
}
function deflate(data) {
  const gzip = spawnSync('gzip', ['-n', '-9'], {
    input: data,
    maxBuffer: data.length + 1024,
  });
  if (gzip.error) throw gzip.error;
  if (gzip.status !== 0) throw new Error(gzip.stderr.toString());
  let a = 1,
    b = 0;
  for (const value of data) {
    a = (a + value) % 65521;
    b = (b + a) % 65521;
  }
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE(((b << 16) | a) >>> 0);
  return Buffer.concat([
    Buffer.from([0x78, 0xda]),
    gzip.stdout.subarray(10, -8),
    adler,
  ]);
}
function encode(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const rows = [];
  for (let y = 0; y < size; y++)
    rows.push(
      Buffer.concat([
        Buffer.from([0]),
        pixels.subarray(y * size * 4, (y + 1) * size * 4),
      ]),
    );
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflate(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export function fixturePng(size) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      pixels[i] = x < size / 2 ? 40 : 220;
      pixels[i + 1] = y < size / 2 ? 40 : 220;
      pixels[i + 2] = 80;
      pixels[i + 3] = 255;
    }
  }
  return encode(size, pixels);
}
function roundedCoverage(x, y, size) {
  const radius = size * 0.23;
  const edge = size - radius;
  const dx = Math.max(radius - x, 0, x - edge);
  const dy = Math.max(radius - y, 0, y - edge);
  return dx * dx + dy * dy <= radius * radius;
}
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}
function decodePng(data) {
  if (
    data.length < 8 ||
    data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
  )
    throw new Error('Invalid PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let headerSeen = false;
  const idats = [];
  while (offset < data.length) {
    if (offset + 12 > data.length) throw new Error('Truncated PNG chunk');
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    const bodyStart = offset + 8;
    const bodyEnd = bodyStart + length;
    if (bodyEnd + 4 > data.length) throw new Error('Truncated PNG chunk body');
    const body = data.subarray(bodyStart, bodyEnd);
    if (type === 'IHDR') {
      if (length !== 13) throw new Error('Invalid PNG IHDR chunk');
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const bitDepth = body[8];
      const colorType = body[9];
      const compression = body[10];
      const filter = body[11];
      const interlace = body[12];
      if (
        width === 0 ||
        height === 0 ||
        bitDepth !== 8 ||
        colorType !== 6 ||
        compression !== 0 ||
        filter !== 0 ||
        interlace !== 0
      )
        throw new Error('Unsupported PNG format (expected 8-bit RGBA)');
      headerSeen = true;
    } else if (type === 'IDAT') {
      idats.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset = bodyEnd + 4;
  }
  if (!headerSeen || idats.length === 0) throw new Error('Incomplete PNG data');
  const stride = width * 4;
  const raw = inflateSync(Buffer.concat(idats));
  if (raw.length !== height * (stride + 1))
    throw new Error('Invalid PNG raster length');
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const outRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[rowStart + 1 + x];
      const a = x >= 4 ? pixels[outRow + x - 4] : 0;
      const b = y > 0 ? pixels[outRow - stride + x] : 0;
      const c = y > 0 && x >= 4 ? pixels[outRow - stride + x - 4] : 0;
      let decoded = value;
      if (filter === 1) decoded = (value + a) & 255;
      else if (filter === 2) decoded = (value + b) & 255;
      else if (filter === 3) decoded = (value + ((a + b) >> 1)) & 255;
      else if (filter === 4) decoded = (value + paeth(a, b, c)) & 255;
      else if (filter !== 0)
        throw new Error(`Unsupported PNG filter: ${filter}`);
      pixels[outRow + x] = decoded;
    }
  }
  return { width, height, pixels };
}
function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}
function lanczos(x, lobes = 3) {
  if (Math.abs(x) >= lobes) return 0;
  return sinc(x) * sinc(x / lobes);
}
function buildLanczosFilters(srcSize, dstSize, lobes = 3) {
  const scale = Math.max(1, srcSize / dstSize);
  const radius = lobes * scale;
  const filters = new Array(dstSize);
  for (let d = 0; d < dstSize; d++) {
    const center = ((d + 0.5) * srcSize) / dstSize - 0.5;
    const start = Math.max(0, Math.floor(center - radius));
    const end = Math.min(srcSize - 1, Math.ceil(center + radius));
    const weights = new Float64Array(end - start + 1);
    let sum = 0;
    for (let s = start; s <= end; s++) {
      const weight = lanczos((s - center) / scale, lobes);
      weights[s - start] = weight;
      sum += weight;
    }
    for (let i = 0; i < weights.length; i++) weights[i] /= sum;
    filters[d] = { start, weights };
  }
  return filters;
}
function compositeBackground(pixels, width, height) {
  const rgb = new Float64Array(width * height * 3);
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    const alpha = pixels[i + 3] / 255;
    const inv = 1 - alpha;
    rgb[j] = pixels[i] * alpha + background[0] * inv;
    rgb[j + 1] = pixels[i + 1] * alpha + background[1] * inv;
    rgb[j + 2] = pixels[i + 2] * alpha + background[2] * inv;
  }
  return rgb;
}
function resizeRgbLanczos(rgb, srcW, srcH, dstW, dstH) {
  const xFilters = buildLanczosFilters(srcW, dstW);
  const yFilters =
    srcW === srcH && dstW === dstH ? xFilters : buildLanczosFilters(srcH, dstH);
  const horizontal = new Float64Array(srcH * dstW * 3);
  for (let y = 0; y < srcH; y++) {
    const srcRow = y * srcW * 3;
    const tmpRow = y * dstW * 3;
    for (let x = 0; x < dstW; x++) {
      const { start, weights } = xFilters[x];
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < weights.length; k++) {
        const w = weights[k];
        const idx = srcRow + (start + k) * 3;
        r += rgb[idx] * w;
        g += rgb[idx + 1] * w;
        b += rgb[idx + 2] * w;
      }
      const out = tmpRow + x * 3;
      horizontal[out] = r;
      horizontal[out + 1] = g;
      horizontal[out + 2] = b;
    }
  }
  const pixels = Buffer.alloc(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const { start, weights } = yFilters[y];
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < weights.length; k++) {
        const w = weights[k];
        const idx = ((start + k) * dstW + x) * 3;
        r += horizontal[idx] * w;
        g += horizontal[idx + 1] * w;
        b += horizontal[idx + 2] * w;
      }
      const out = (y * dstW + x) * 4;
      pixels[out] = Math.max(0, Math.min(255, Math.round(r)));
      pixels[out + 1] = Math.max(0, Math.min(255, Math.round(g)));
      pixels[out + 2] = Math.max(0, Math.min(255, Math.round(b)));
      pixels[out + 3] = 255;
    }
  }
  return pixels;
}
function cleanExteriorHaze(pixels, width, height, threshold = 24) {
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const enqueue = (idx) => {
    if (visited[idx]) return;
    if (pixels[idx * 4 + 3] <= threshold) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    const o = idx * 4;
    pixels[o] = 0;
    pixels[o + 1] = 0;
    pixels[o + 2] = 0;
    pixels[o + 3] = 0;
    if (x > 0) enqueue(idx - 1);
    if (x + 1 < width) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y + 1 < height) enqueue(idx + width);
  }
}
function resizeRgbaPremulLanczos(pixels, srcW, srcH, dstW, dstH) {
  const premul = new Float64Array(srcW * srcH * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const rawAlpha = pixels[i + 3] >= 252 ? 255 : pixels[i + 3];
    const alpha = rawAlpha / 255;
    premul[i] = pixels[i] * alpha;
    premul[i + 1] = pixels[i + 1] * alpha;
    premul[i + 2] = pixels[i + 2] * alpha;
    premul[i + 3] = rawAlpha;
  }
  const xFilters = buildLanczosFilters(srcW, dstW);
  const yFilters =
    srcW === srcH && dstW === dstH ? xFilters : buildLanczosFilters(srcH, dstH);
  const horizontal = new Float64Array(srcH * dstW * 4);
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < dstW; x++) {
      const { start, weights } = xFilters[x];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < weights.length; k++) {
        const w = weights[k];
        const idx = (y * srcW + start + k) * 4;
        r += premul[idx] * w;
        g += premul[idx + 1] * w;
        b += premul[idx + 2] * w;
        a += premul[idx + 3] * w;
      }
      const out = (y * dstW + x) * 4;
      horizontal[out] = r;
      horizontal[out + 1] = g;
      horizontal[out + 2] = b;
      horizontal[out + 3] = a;
    }
  }
  const out = Buffer.alloc(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const { start, weights } = yFilters[y];
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < weights.length; k++) {
        const w = weights[k];
        const idx = ((start + k) * dstW + x) * 4;
        r += horizontal[idx] * w;
        g += horizontal[idx + 1] * w;
        b += horizontal[idx + 2] * w;
        a += horizontal[idx + 3] * w;
      }
      const o = (y * dstW + x) * 4;
      const alpha = Math.max(0, Math.min(255, Math.round(a)));
      if (alpha === 0) {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
      } else {
        const inv = 255 / alpha;
        out[o] = Math.max(0, Math.min(255, Math.round(r * inv)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round(g * inv)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round(b * inv)));
        out[o + 3] = alpha;
      }
    }
  }
  return out;
}
export async function spkIcon(size, base = root) {
  const source = path.join(base, 'assets/logo-spk-aperture.png');
  const decoded = decodePng(await fs.readFile(source));
  const { width, height, pixels } = decoded;
  cleanExteriorHaze(pixels, width, height, 24);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const side = Math.max(bw, bh);
  const pad = Math.round(side * 0.04);
  const square = side + pad * 2;
  const canvas = Buffer.alloc(square * square * 4);
  const offsetX = Math.floor((square - bw) / 2);
  const offsetY = Math.floor((square - bh) / 2);
  for (let y = 0; y < bh; y++) {
    const srcOff = ((minY + y) * width + minX) * 4;
    const dstOff = ((offsetY + y) * square + offsetX) * 4;
    pixels.copy(canvas, dstOff, srcOff, srcOff + bw * 4);
  }
  return encode(
    size,
    resizeRgbaPremulLanczos(canvas, square, square, size, size),
  );
}
export async function craneIcon(size, base = root, rounded = false) {
  const source = path.join(base, 'assets/logo-crane-original.png');
  const decoded = decodePng(await fs.readFile(source));
  const composited = compositeBackground(
    decoded.pixels,
    decoded.width,
    decoded.height,
  );
  const pixels = resizeRgbLanczos(
    composited,
    decoded.width,
    decoded.height,
    size,
    size,
  );
  if (rounded) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let inside = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++)
            if (roundedCoverage(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4, size))
              inside++;
        pixels[(y * size + x) * 4 + 3] = Math.round((inside / 16) * 255);
      }
    }
  }
  return encode(size, pixels);
}
export async function writeIcons(base = root) {
  const ui = path.join(base, 'ui/images');
  const publicDir = path.join(base, 'public');
  await fs.mkdir(ui, { recursive: true });
  await fs.mkdir(publicDir, { recursive: true });
  for (const size of dsmSizes)
    await fs.writeFile(
      path.join(ui, `folio_${size}.png`),
      await spkIcon(size, base),
    );
  for (const [name, size] of Object.entries(webSizes))
    await fs.writeFile(
      path.join(publicDir, name),
      await craneIcon(size, base, name !== 'apple-touch-icon.png'),
    );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await writeIcons();
