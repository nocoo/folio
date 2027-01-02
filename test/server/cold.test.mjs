import { expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/http/app.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

test('listen and health respond while cold scan is still in progress', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-cold-'));
  const media = path.join(root, 'media');
  const data = path.join(root, 'data');
  try {
    const dir = path.join(media, 'Studio-Editorial', 'No.1 Clara');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, '1.png'), fixturePng(32));
    const server = await createApp({
      mediaRoot: media,
      dataDir: data,
      scanDelay: 500,
      settings: { pinEnabled: false },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    const health = await (await fetch(`${url}/api/health`)).json();
    expect(health.version).toBe('0.8.3');
    expect(health.scanning).toBe(true);
    expect(health.ready).toBe(false);
    const live = await (await fetch(`${url}/api/live`)).json();
    expect(live).toEqual({
      status: 'ok',
      version: '0.8.3',
      checks: { db: 'ok' },
    });
    const series = await (await fetch(`${url}/api/series`)).json();
    expect(series.scanning).toBe(true);
    expect(series.ready).toBe(false);
    await server.folio.refresh();
    const ready = await (await fetch(`${url}/api/series`)).json();
    expect(ready.scanning).toBe(false);
    expect(ready.ready).toBe(true);
    const models = await (await fetch(`${url}/api/models`)).json();
    expect(models.items).toHaveLength(1);
    await new Promise((resolve) => server.close(resolve));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
