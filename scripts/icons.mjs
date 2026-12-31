import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
export async function craneIcon(size, base = root, rounded = false) {
  const source = path.join(base, 'assets/logo-crane-original.png');
  await fs.access(source);
  const result = spawnSync(
    'ffmpeg',
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      source,
      '-vf',
      `scale=${size}:${size}:flags=lanczos,format=rgba`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      'pipe:1',
    ],
    { maxBuffer: size * size * 4 + 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString());
  const pixels = result.stdout;
  if (pixels.length !== size * size * 4)
    throw new Error(`Invalid icon raster: ${size}`);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const alpha = pixels[i + 3] / 255;
      for (let c = 0; c < 3; c++)
        pixels[i + c] = Math.round(
          pixels[i + c] * alpha + background[c] * (1 - alpha),
        );
      let coverage = 1;
      if (rounded) {
        let inside = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++)
            if (roundedCoverage(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4, size))
              inside++;
        coverage = inside / 16;
      }
      pixels[i + 3] = Math.round(coverage * 255);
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
      await craneIcon(size, base),
    );
  for (const [name, size] of Object.entries(webSizes))
    await fs.writeFile(
      path.join(publicDir, name),
      await craneIcon(size, base, name !== 'apple-touch-icon.png'),
    );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await writeIcons();
