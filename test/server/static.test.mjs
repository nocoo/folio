import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createApp } from '../../server/http/app.mjs';

const etag = (data) => `"${createHash('sha256').update(data).digest('hex')}"`;

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-static-'));
  const dist = path.join(root, 'dist');
  const media = path.join(root, 'media');
  const data = path.join(root, 'data');
  await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
  await fs.mkdir(media);
  await fs.writeFile(path.join(dist, 'index.html'), '<h1>Folio</h1>');
  await fs.writeFile(
    path.join(dist, 'assets/index-Ab12_cd34.js'),
    'window.folio = true;',
  );
  await fs.writeFile(path.join(dist, 'assets/inter-Ab12_cd34.woff2'), 'font');
  for (const name of ['favicon.png', 'logo-mark.png', 'apple-touch-icon.png'])
    await fs.writeFile(path.join(dist, name), 'first icon');
  const server = await createApp({ dist, dataDir: data, mediaRoot: media });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    dist,
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(root, { recursive: true, force: true });
    },
  };
}

test('HTML and SPA fallbacks never cache and ignore stale conditional requests', async () => {
  const f = await fixture();
  try {
    for (const route of [
      '/',
      '/index.html',
      '/models/example',
      '/nested/spa/route',
    ]) {
      const response = await fetch(`${f.url}${route}`, {
        headers: {
          'If-None-Match': '"d-0"',
          'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT',
        },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe(
        'no-cache, no-store, must-revalidate',
      );
      expect(response.headers.get('etag')).toBeNull();
      expect(response.headers.get('last-modified')).toBeNull();
      expect(await response.text()).toBe('<h1>Folio</h1>');
    }
    const head = await fetch(f.url, {
      method: 'HEAD',
      headers: { 'If-None-Match': '*' },
    });
    expect(head.status).toBe(200);
    expect(head.headers.get('cache-control')).toBe(
      'no-cache, no-store, must-revalidate',
    );
    expect(head.headers.get('content-length')).toBe('14');
    expect(await head.text()).toBe('');
    expect((await fetch(`${f.url}/missing.js`)).status).toBe(404);
  } finally {
    await f.close();
  }
});

test('hashed Vite assets are immutable and other static files use content ETags', async () => {
  const f = await fixture();
  try {
    const js = await fetch(`${f.url}/assets/index-Ab12_cd34.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(js.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    );
    expect(js.headers.get('etag')).toBe(etag('window.folio = true;'));
    expect(await js.text()).toBe('window.folio = true;');
    const cached = await fetch(`${f.url}/assets/index-Ab12_cd34.js`, {
      headers: { 'If-None-Match': js.headers.get('etag') },
    });
    expect(cached.status).toBe(304);
    expect(cached.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    const font = await fetch(`${f.url}/assets/inter-Ab12_cd34.woff2`);
    expect(font.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(font.headers.get('content-type')).toBe('font/woff2');
    for (const name of [
      'logo-mark.png',
      'favicon.png',
      'apple-touch-icon.png',
    ]) {
      const file = path.join(f.dist, name);
      await fs.utimes(file, 0, 0);
      const first = await fetch(`${f.url}/${name}?v=0.4.3`);
      expect(first.status).toBe(200);
      expect(first.headers.get('cache-control')).toBe('no-cache');
      expect(first.headers.get('etag')).toBe(etag('first icon'));
      expect(first.headers.get('last-modified')).toBeNull();
      expect(await first.text()).toBe('first icon');
      const head = await fetch(`${f.url}/${name}`, {
        method: 'HEAD',
        headers: { 'If-None-Match': `W/${first.headers.get('etag')}` },
      });
      expect(head.status).toBe(304);
      expect(head.headers.get('cache-control')).toBe('no-cache');
      expect(head.headers.get('etag')).toBe(etag('first icon'));
      expect(await head.text()).toBe('');
      await fs.writeFile(file, 'other icon');
      await fs.utimes(file, 0, 0);
      const changed = await fetch(`${f.url}/${name}`, {
        headers: {
          'If-None-Match': first.headers.get('etag'),
          'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT',
        },
      });
      expect(changed.status).toBe(200);
      expect(changed.headers.get('cache-control')).toBe('no-cache');
      expect(changed.headers.get('etag')).toBe(etag('other icon'));
      expect(changed.headers.get('etag')).not.toBe(first.headers.get('etag'));
      expect(await changed.text()).toBe('other icon');
      const dateOnly = await fetch(`${f.url}/${name}`, {
        headers: { 'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' },
      });
      expect(dateOnly.status).toBe(200);
    }
  } finally {
    await f.close();
  }
});
