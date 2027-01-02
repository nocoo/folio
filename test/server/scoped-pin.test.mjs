import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { createApp } from '../../server/http/app.mjs';
import { runCli } from '../../server/cli/index.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

test('Scoped PIN enforces zero-leak server boundaries across data, media, search, curations, settings, and CLI', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-scoped-http-'));
  const media = path.join(dir, 'media');
  const booksRoot = path.join(dir, 'books');
  const learningRoot = path.join(dir, 'learning');
  const dataDir = path.join(dir, 'data');

  const studioAlb = path.join(media, 'Studio-Editorial', 'No.001 Secret Clara');
  await fs.mkdir(studioAlb, { recursive: true });
  await fs.writeFile(path.join(studioAlb, '01.png'), fixturePng(32));

  const bookDir = path.join(booksRoot, 'History', 'Public Rome');
  await fs.mkdir(bookDir, { recursive: true });
  await fs.writeFile(path.join(bookDir, 'Public Rome.pdf'), '%PDF-1.4\n');
  await fs.writeFile(path.join(bookDir, 'cover.png'), fixturePng(32));

  const radioDir = path.join(learningRoot, 'audio', 'Public Radio');
  await fs.mkdir(radioDir, { recursive: true });
  await fs.writeFile(path.join(radioDir, '01_Public_Ep.mp3'), 'ID3\x03\x00');
  await fs.writeFile(path.join(radioDir, '01_Public_Ep.pdf'), '%PDF-1.4\n');

  const server = await createApp({
    mediaRoot: media,
    dataDir,
    disableAutoMetadata: true,
  });
  const repo = server.folio.repo;
  repo.upsertRoot({ id: 'books', name: 'Books', path: booksRoot });
  repo.upsertRoot({ id: 'learning', name: 'Learning', path: learningRoot });
  repo.upsertSeries({
    id: 'books',
    name: 'Books',
    domain: 'books',
    rootId: 'books',
    adapter: 'books',
    sources: [{ dir: '.', kind: 'books', group: 'Books' }],
  });
  repo.upsertSeries({
    id: 'radio',
    name: 'Radio',
    domain: 'radio',
    rootId: 'learning',
    adapter: 'radio',
    sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
  });
  await server.folio.refresh();

  // Protect ONLY Galleries (visual) with PIN 0000; Books & Radio remain public
  repo.applySettingsPatch({
    pinEnabled: true,
    pin: '0000',
    pinScopes: { domains: ['visual'], seriesIds: [] },
  });

  const model = repo.listModels().items[0];
  const album = repo.listAlbums({ seriesId: 'studio' }).items[0];
  const image = repo.getAlbum(album.id).images[0];
  const book = repo.listBooks().items[0];
  const radioTitle = repo.listCinemaTitles({ seriesId: 'radio' }).items[0];
  const radioEp = repo.getCinemaTitle(radioTitle.id).items[0];

  // Curate items in both locked (visual) and public (books, radio) modules
  repo.setCuration('mark', 'album', album.id, 'Private album note');
  repo.setCuration('mark', 'book', book.id, 'Read next');
  repo.setCuration('mark', 'media_item', radioEp.id, 'Great episode');

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /api/auth/status advertises partial lock without requiring PIN
    const statusRes = await fetch(`${base}/api/auth/status`);
    expect(statusRes.status).toBe(200);
    const status = await statusRes.json();
    expect(status).toMatchObject({
      enabled: true,
      unlocked: false,
      hasProtection: true,
      allProtected: false,
      protectedDomains: ['visual'],
      lockedDomains: ['visual'],
      lockedSeriesIds: ['studio'],
    });

    // 2. Public modules (Books, Radio) work WITHOUT PIN
    const booksRes = await fetch(`${base}/api/books`);
    expect(booksRes.status).toBe(200);
    expect((await booksRes.json()).items).toHaveLength(1);

    const bookCoverRes = await fetch(`${base}/api/books/${book.id}/cover`);
    expect(bookCoverRes.status).toBe(200);

    const radioStreamRes = await fetch(
      `${base}/api/cinema/items/${radioEp.id}/stream`,
    );
    expect(radioStreamRes.status).toBe(200);

    // 3. /api/series sanitizes locked studio series & omits roots when locked
    const seriesPayload = await (await fetch(`${base}/api/series`)).json();
    expect(seriesPayload.roots).toEqual([]);
    const studioEntry = seriesPayload.series.find((s) => s.id === 'studio');
    expect(studioEntry.locked).toBe(true);
    expect(studioEntry.albums).toBe(0);
    expect(studioEntry.cover).toBeNull();
    expect(studioEntry.sources).toEqual([]);
    expect(seriesPayload.stats.albums).toBe(0);
    expect(seriesPayload.stats.books).toBe(1);

    // 4. Locked visual module & media endpoints return 401 { locked: true }
    for (const lockedUrl of [
      '/api/models',
      `/api/models/${model.id}`,
      '/api/albums',
      `/api/albums/${album.id}`,
      '/api/series/studio/models',
      `/api/media/thumb/${image.id}`,
      `/api/media/image/${image.id}`,
      `/api/thumb/${album.id}/0`,
      `/api/image/${album.id}/0`,
      '/api/settings',
    ]) {
      const r = await fetch(`${base}${lockedUrl}`);
      expect(r.status).toBe(401);
      const body = await r.json();
      expect(body.locked).toBe(true);
    }

    // Admin write routes cannot bypass PIN
    expect(
      (
        await fetch(`${base}/api/settings`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pinEnabled: false }),
        })
      ).status,
    ).toBe(401);
    expect((await fetch(`${base}/api/scan`, { method: 'POST' })).status).toBe(
      401,
    );

    // Locked entity curation mutation is blocked, public entity note update works!
    expect(
      (
        await fetch(`${base}/api/curations/mark/album/${album.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'hacked' }),
        })
      ).status,
    ).toBe(401);

    const notePut = await fetch(`${base}/api/curations/mark/book/${book.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Updated public note' }),
    });
    expect(notePut.status).toBe(200);
    const noteBody = await notePut.json();
    expect(noteBody.note).toBe('Updated public note');
    expect(noteBody.summary.marks.byDomain.visual).toBe(0);
    expect(noteBody.summary.marks.total).toBe(2);

    // Clear note explicitly via empty string
    const noteClear = await fetch(
      `${base}/api/curations/mark/book/${book.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: '' }),
      },
    );
    expect((await noteClear.json()).note).toBeNull();

    // 5. Search & Curation endpoints NEVER leak locked items
    const searchLocked = await (
      await fetch(`${base}/api/search?q=Secret&mode=page`)
    ).json();
    expect(searchLocked.counts.total).toBe(0);
    expect(searchLocked.excludedLockedCount).toBe(1);

    const searchPublic = await (
      await fetch(`${base}/api/search?q=Public&mode=page`)
    ).json();
    expect(searchPublic.counts.book).toBe(1);
    expect(searchPublic.counts.media_item).toBe(1);
    expect(searchPublic.domainCounts.books).toBe(1);
    expect(searchPublic.domainCounts.radio).toBe(2);

    const lockedDomainCurations = await fetch(
      `${base}/api/curations/mark?domain=visual`,
    );
    expect(lockedDomainCurations.status).toBe(401);

    const publicMarks = await (
      await fetch(`${base}/api/curations/mark?domain=all`)
    ).json();
    expect(publicMarks.total).toBe(2);
    expect(publicMarks.domainCounts.visual).toBe(0);
    expect(publicMarks.items.some((e) => e.entityType === 'media_item')).toBe(
      true,
    );

    // 6. Unlock once -> opens visual module, settings, search, and curations
    const unlockRes = await fetch(`${base}/api/auth/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' }),
    });
    expect(unlockRes.status).toBe(200);
    const cookie = unlockRes.headers.get('set-cookie').split(';')[0];

    const unlockedModels = await fetch(`${base}/api/models`, {
      headers: { Cookie: cookie },
    });
    expect(unlockedModels.status).toBe(200);
    expect((await unlockedModels.json()).items).toHaveLength(1);

    const unlockedSearch = await (
      await fetch(`${base}/api/search?q=Secret&mode=page`, {
        headers: { Cookie: cookie },
      })
    ).json();
    expect(unlockedSearch.counts.album).toBe(1);
    expect(unlockedSearch.excludedLockedCount).toBe(0);

    const unlockedMarks = await (
      await fetch(`${base}/api/curations/mark?domain=all`, {
        headers: { Cookie: cookie },
      })
    ).json();
    expect(unlockedMarks.total).toBe(3);

    // 7. Re-lock -> immediately revokes access again
    await fetch(`${base}/api/auth/lock`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(
      (await fetch(`${base}/api/models`, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(401);

    // 8. CLI supports config set pinScopes & search --domain
    const chunks = [];
    const code = await runCli(
      [
        'config',
        'set',
        'pinScopes',
        'visual,timeline',
        '--data-dir',
        dataDir,
        '--json',
      ],
      { stdout: (s) => chunks.push(s), stderr: () => {} },
    );
    expect(code).toBe(0);
    const cliCfg = JSON.parse(chunks.join(''));
    expect(cliCfg.pinScopes).toEqual({
      domains: ['visual', 'timeline'],
      seriesIds: [],
    });

    const searchChunks = [];
    const searchCode = await runCli(
      [
        'search',
        'Public',
        '--domain',
        'books',
        '--data-dir',
        dataDir,
        '--json',
      ],
      {
        stdout: (s) => searchChunks.push(s),
        stderr: () => {},
      },
    );
    expect(searchCode).toBe(0);
    const cliSearch = JSON.parse(searchChunks.join(''));
    expect(cliSearch.books).toHaveLength(1);
    expect(cliSearch.titles).toHaveLength(0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
