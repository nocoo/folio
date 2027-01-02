import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildSpk } from '../../scripts/build-spk.mjs';
import {
  craneIcon,
  dsmSizes,
  spkIcon,
  webSizes,
} from '../../scripts/icons.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const lifecycle = [
  'preinst',
  'postinst',
  'preuninst',
  'postuninst',
  'preupgrade',
  'postupgrade',
  'start-stop-status',
];
function tar(args) {
  const result = spawnSync('tar', args, {
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout;
}
function png(data, size) {
  expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(data.readUInt32BE(16)).toBe(size);
  expect(data.readUInt32BE(20)).toBe(size);
  let i = 8;
  const compressed = [];
  while (i < data.length) {
    const length = data.readUInt32BE(i);
    if (data.toString('ascii', i + 4, i + 8) === 'IDAT')
      compressed.push(data.subarray(i + 8, i + 8 + length));
    i += 12 + length;
  }
  return inflateSync(Buffer.concat(compressed));
}
function pixel(raw, size, x, y) {
  const i = y * (size * 4 + 1) + 1 + x * 4;
  return [...raw.subarray(i, i + 4)];
}
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
async function fixture() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-package-'));
  for (const name of ['assets', 'scripts', 'ui', 'conf'])
    await fs.cp(path.join(root, name), path.join(temp, name), {
      recursive: true,
    });
  for (const name of ['server', 'dist']) {
    await fs.mkdir(path.join(temp, name), { recursive: true });
    await fs.writeFile(path.join(temp, name, 'must-not-leak'), 'fixture');
  }
  return temp;
}
test('original crane PNG is untouched and web branding uses derived assets', async () => {
  const original = await fs.readFile(
    path.join(root, 'assets/logo-crane-original.png'),
  );
  expect(hash(original)).toBe(
    'bf942afe773215a52142f121d34c62617837d12771d1333ecf6db304bc764c48',
  );
  expect(original.readUInt32BE(16)).toBe(1024);
  expect(original.readUInt32BE(20)).toBe(1024);
  expect(original.includes(Buffer.from('caBX'))).toBe(true);
  const html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  expect(html).toMatch(
    /rel="icon"\s+type="image\/png"\s+sizes="64x64"\s+href="\/favicon\.png\?v=0\.8\.1"/,
  );
  expect(html).toMatch(
    /rel="apple-touch-icon"\s+sizes="180x180"\s+href="\/apple-touch-icon\.png\?v=0\.8\.1"/,
  );
  expect(html).not.toContain('logo.svg');
  for (const name of ['src/main.tsx', 'src/views/PinView.tsx']) {
    const source = await fs.readFile(path.join(root, name), 'utf8');
    expect(source).toContain('src="/logo-mark.png?v=0.8.1"');
    expect(source).not.toContain('logo.svg');
  }
  for (const [name, size] of Object.entries(webSizes)) {
    const data = await fs.readFile(path.join(root, 'public', name));
    const raw = png(data, size);
    expect(
      raw.equals(
        png(await craneIcon(size, root, name !== 'apple-touch-icon.png'), size),
      ),
    ).toBe(true);
    expect(pixel(raw, size, 0, 0)[3]).toBe(
      name === 'apple-touch-icon.png' ? 255 : 0,
    );
    expect(pixel(raw, size, size - 1, size - 1)[3]).toBe(
      name === 'apple-touch-icon.png' ? 255 : 0,
    );
    expect(pixel(raw, size, Math.floor(size / 2), 0)).toEqual([
      245, 245, 247, 255,
    ]);
  }
  const aperture = await fs.readFile(
    path.join(root, 'assets/logo-spk-aperture.png'),
  );
  expect(hash(aperture)).toBe(
    '7b7e4aae4e73a2411c6ab087003c532fafff0f6ad6745f31e70f7fe291b3b0b8',
  );
  expect(aperture.readUInt32BE(16)).toBe(1024);
  expect(aperture.readUInt32BE(20)).toBe(1024);
  for (const size of dsmSizes) {
    const data = await fs.readFile(
      path.join(root, 'ui/images', `folio_${size}.png`),
    );
    const raw = png(data, size);
    expect(raw.equals(png(await spkIcon(size, root), size))).toBe(true);
    expect(pixel(raw, size, 0, 0)[3]).toBe(0);
    expect(pixel(raw, size, size - 1, 0)[3]).toBe(0);
    expect(pixel(raw, size, 0, size - 1)[3]).toBe(0);
    expect(pixel(raw, size, size - 1, size - 1)[3]).toBe(0);
    expect(
      pixel(raw, size, Math.floor(size * 0.45), Math.floor(size * 0.28))[3],
    ).toBeGreaterThan(200);
    if (size >= 64) {
      expect(
        pixel(raw, size, Math.floor(size * 0.55), Math.floor(size * 0.58))[3],
      ).toBe(0);
    }
  }
}, 30000);

test('SPK is a deterministic pure DSM desktop-entry shell', async () => {
  const temp = await fixture();
  try {
    const spk = await buildSpk(temp);
    const members = tar(['-tf', spk]).trim().split('\n');
    expect(members).toEqual([
      'INFO',
      'PACKAGE_ICON.PNG',
      'PACKAGE_ICON_256.PNG',
      'conf/',
      'conf/privilege',
      'package.tgz',
      'scripts/',
      ...lifecycle
        .slice()
        .sort()
        .map((script) => `scripts/${script}`),
    ]);
    const extract = path.join(temp, 'extract');
    await fs.mkdir(extract);
    tar(['-xf', spk, '-C', extract]);
    const info = await fs.readFile(path.join(extract, 'INFO'), 'utf8');
    for (const line of [
      'package="folio"',
      'version="0.2.2-0001"',
      'displayname="Folio"',
      'description="Folio — Visual Archive desktop launcher"',
      'arch="noarch"',
      'os_min_ver="7.0-40000"',
      'dsmuidir="ui"',
      'dsmappname="SYNO.SDS.Folio"',
    ])
      expect(info).toContain(line);
    expect(info).not.toMatch(/install_dep_packages|adminport|Node\.js/);
    const packageFile = path.join(extract, 'package.tgz');
    const checksum = createHash('md5')
      .update(await fs.readFile(packageFile))
      .digest('hex');
    expect(info).toContain(`checksum="${checksum}"`);
    const inner = tar(['-tzf', packageFile]).trim().split('\n');
    expect(inner).toEqual(
      [
        './',
        './ui/',
        './ui/config',
        './ui/images/',
        ...dsmSizes.map((size) => `./ui/images/folio_${size}.png`),
      ].sort(),
    );
    for (const size of [64, 256]) {
      const name = size === 64 ? 'PACKAGE_ICON.PNG' : 'PACKAGE_ICON_256.PNG';
      const data = await fs.readFile(path.join(extract, name));
      const raw = png(data, size);
      expect(data.equals(await spkIcon(size, temp))).toBe(true);
      expect(pixel(raw, size, 0, 0)[3]).toBe(0);
      expect(pixel(raw, size, size - 1, size - 1)[3]).toBe(0);
      expect(
        pixel(raw, size, Math.floor(size * 0.45), Math.floor(size * 0.28))[3],
      ).toBeGreaterThan(200);
      expect(
        pixel(raw, size, Math.floor(size * 0.55), Math.floor(size * 0.58))[3],
      ).toBe(0);
    }
    const ui = path.join(temp, 'ui-extract');
    await fs.mkdir(ui);
    tar(['-xzf', packageFile, '-C', ui]);
    for (const size of dsmSizes) {
      const data = await fs.readFile(
        path.join(ui, 'ui/images', `folio_${size}.png`),
      );
      const raw = png(data, size);
      expect(data.equals(await spkIcon(size, temp))).toBe(true);
      expect(pixel(raw, size, 0, 0)[3]).toBe(0);
      expect(pixel(raw, size, size - 1, size - 1)[3]).toBe(0);
    }
    expect(JSON.parse(await fs.readFile(path.join(ui, 'ui/config')))).toEqual({
      '.url': {
        'SYNO.SDS.Folio': {
          title: 'Folio',
          desc: 'Visual Archive',
          icon: 'images/folio_{0}.png',
          type: 'url',
          url: 'https://folio.lizheng.me/',
          allUsers: true,
          allowMultiInstance: true,
        },
      },
    });
    expect(
      JSON.parse(await fs.readFile(path.join(extract, 'conf/privilege'))),
    ).toEqual({ defaults: { 'run-as': 'package' } });
    for (const script of lifecycle) {
      const file = path.join(extract, 'scripts', script);
      expect((await fs.stat(file)).mode & 0o777).toBe(0o755);
      const source = await fs.readFile(file, 'utf8');
      expect(source).toMatch(/^#!\/bin\/sh\n/);
      expect(source).not.toMatch(/node|8868|mkdir|nohup|kill|SYNOPKG/);
      expect(spawnSync('sh', ['-n', file]).status).toBe(0);
      const args =
        script === 'start-stop-status'
          ? ['start', 'stop', 'status', 'log', 'unknown']
          : [''];
      for (const arg of args)
        expect(spawnSync('sh', [file, arg]).status).toBe(0);
    }
    const first = await fs.readFile(spk);
    await buildSpk(temp);
    expect((await fs.readFile(spk)).equals(first)).toBe(true);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}, 30000);
