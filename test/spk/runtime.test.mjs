import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildRuntime } from '../../scripts/build-runtime.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
function tar(args) {
  const out = spawnSync('tar', args, {
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  if (out.status !== 0) throw new Error(out.stderr);
  return out.stdout.trim().split('\n');
}
async function listening(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(
      () => reject(new Error(`Runtime timed out: ${output}`)),
      10000,
    );
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/Folio listening on (\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Runtime exited ${code}: ${output}`));
    });
  });
}

test('runtime bundle builds Vite and runs standalone in user space', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-runtime-test-'));
  let child;
  try {
    const bundle = await buildRuntime(root);
    const members = tar(['-tzf', bundle]);
    const top = new Set(members.map((name) => name.split('/')[0]));
    expect([...top].sort()).toEqual(['bin', 'dist', 'package.json', 'server']);
    for (const name of [
      'bin/folio.mjs',
      'server/index.mjs',
      'server/cli/index.mjs',
      'server/domain/db.mjs',
      'server/http/app.mjs',
      'server/http/author-profile.mjs',
      'server/http/exif.mjs',
      'server/http/media.mjs',
      'server/http/static.mjs',
      'server/http/turbo-worker.py',
      'server/domain/series/defaults.json',
      'dist/index.html',
      'dist/favicon.png',
      'dist/apple-touch-icon.png',
      'dist/logo-mark.png',
    ])
      expect(members).toContain(name);
    expect(
      members.some((name) =>
        /node_modules|\.node$|\.DS_Store|\._|\.map$|logo\.svg/.test(name),
      ),
    ).toBe(false);
    expect(
      members
        .filter((name) => name.startsWith('server/') && !name.endsWith('/'))
        .every((name) => /\.(mjs|json|py)$/.test(name)),
    ).toBe(true);
    const extract = path.join(temp, 'extract');
    await fs.mkdir(extract);
    tar(['-xzf', bundle, '-C', extract]);
    const manifest = JSON.parse(
      await fs.readFile(path.join(extract, 'package.json'), 'utf8'),
    );
    expect(manifest).toEqual({
      name: 'folio',
      version: '0.7.0',
      private: true,
      type: 'module',
      bin: { folio: './bin/folio.mjs' },
      scripts: { start: 'node server/index.mjs' },
    });
    const html = await fs.readFile(
      path.join(extract, 'dist/index.html'),
      'utf8',
    );
    expect(html).toContain('/favicon.png?v=0.7.0');
    expect(html).toContain('/apple-touch-icon.png?v=0.7.0');
    const media = path.join(temp, 'media');
    const data = path.join(temp, 'data');
    await fs.mkdir(media);
    child = spawn('node', ['server/index.mjs'], {
      cwd: extract,
      env: {
        ...process.env,
        PORT: '0',
        HOST: '127.0.0.1',
        DATA_DIR: data,
        MEDIA_ROOT: media,
      },
    });
    const port = await listening(child);
    const base = `http://127.0.0.1:${port}`;
    const health = await (await fetch(`${base}/api/health`)).json();
    expect(health.version).toBe('0.7.0');
    const login = await (
      await fetch(`${base}/api/auth/unlock`, {
        method: 'POST',
        body: JSON.stringify({ pin: '0000' }),
      })
    ).json();
    const seriesPayload = await (
      await fetch(`${base}/api/series?all=1`, {
        headers: { Authorization: `Bearer ${login.token}` },
      })
    ).json();
    expect(seriesPayload.series.find((s) => s.id === 'studio').name).toBe(
      'Studio Archive',
    );
    expect(seriesPayload.series.find((s) => s.id === 'portfolio').enabled).toBe(
      false,
    );
    expect(
      await fs.access(path.join(data, 'folio.db')).then(
        () => true,
        () => false,
      ),
    ).toBe(true);
    const cliOut = spawnSync(
      'node',
      ['bin/folio.mjs', 'status', '--data-dir', data, '--json'],
      { cwd: extract, encoding: 'utf8' },
    );
    expect(cliOut.status).toBe(0);
    expect(JSON.parse(cliOut.stdout).mediaRoot).toBe(media);
    const cliStat = await fs.stat(path.join(extract, 'bin/folio.mjs'));
    expect(cliStat.mode & 0o777).toBe(0o755);
    const directHelp = spawnSync(
      path.join(extract, 'bin/folio.mjs'),
      ['--help', '--json'],
      { cwd: extract, encoding: 'utf8' },
    );
    expect(directHelp.status).toBe(0);
    expect(Array.isArray(JSON.parse(directHelp.stdout).commands)).toBe(true);
    const image = await fetch(`${base}/logo-mark.png?v=0.7.0`);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(image.headers.get('cache-control')).toBe('no-cache');
    expect(image.headers.get('etag')).toMatch(/^"[a-f0-9]{64}"$/);
    expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    const page = await fetch(base);
    expect(page.headers.get('cache-control')).toBe(
      'no-cache, no-store, must-revalidate',
    );
    expect((await page.text()).includes('favicon.png?v=0.7.0')).toBe(true);
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
    child = null;
    const first = await fs.readFile(bundle);
    await buildRuntime(root, { frontend: false });
    expect((await fs.readFile(bundle)).equals(first)).toBe(true);
  } finally {
    if (child) child.kill('SIGKILL');
    await fs.rm(temp, { recursive: true, force: true });
  }
}, 30000);
