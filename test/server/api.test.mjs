import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/http/app.mjs';
import {
  AUTHOR_PROFILE_URL,
  createAuthorProfileClient,
  hashEmail,
  normalizeEmail,
  parseAuthorProfile,
  sanitizeAvatarUrl,
} from '../../server/http/author-profile.mjs';
import { fixturePng } from '../../scripts/icons.mjs';
import { safePath } from '../../server/domain/scanner.mjs';

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-api-'));
  const media = path.join(root, 'media');
  const data = path.join(root, 'data');
  await fs.mkdir(path.join(media, 'Studio-Editorial', 'No.1300 Clara'), {
    recursive: true,
  });
  await fs.mkdir(path.join(media, 'Portfolio-A', 'No.010 Clara'), {
    recursive: true,
  });
  await fs.mkdir(path.join(media, 'Studio-Film'), { recursive: true });
  await fs.writeFile(
    path.join(media, 'Studio-Editorial', 'No.1300 Clara', '1.png'),
    fixturePng(48),
  );
  await fs.writeFile(
    path.join(media, 'Studio-Editorial', 'No.1300 Clara', 'cover.png'),
    fixturePng(64),
  );
  await fs.writeFile(
    path.join(media, 'Portfolio-A', 'No.010 Clara', '1.png'),
    fixturePng(64),
  );
  await fs.writeFile(
    path.join(media, 'Studio-Film', 'HD001 Iris0909.mp4'),
    Buffer.from('0123456789abcdef'),
  );
  return { root, media, data };
}

async function start(options = {}) {
  const f = await fixture();
  const server = await createApp({
    dataDir: f.data,
    mediaRoot: f.media,
    ...options,
  });
  if (options.enablePortfolio) {
    server.folio.repo.setSeriesEnabled('portfolio', true);
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  if (!options.scanDelay) await server.folio.refresh();
  return {
    ...f,
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(f.root, { recursive: true, force: true });
    },
  };
}

async function unlock(url, pin = '0000') {
  return fetch(`${url}/api/auth/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
}

function headers(token) {
  return { Authorization: `Bearer ${token}` };
}

test('PIN protects data and media, supports sessions and persists settings in SQLite', async () => {
  const f = await start();
  try {
    expect((await fetch(`${f.url}/api/health`)).status).toBe(200);
    expect((await fetch(`${f.url}/api/series`)).status).toBe(401);
    expect((await fetch(`${f.url}/api/thumb/nope/0`)).status).toBe(401);
    expect((await unlock(f.url, '1111')).status).toBe(401);

    const response = await unlock(f.url);
    expect(response.status).toBe(200);
    const token = (await response.json()).token;
    const other = (await (await unlock(f.url)).json()).token;
    const seriesPayload = await (
      await fetch(`${f.url}/api/series`, { headers: headers(token) })
    ).json();
    expect(seriesPayload.series.find((s) => s.id === 'studio').albums).toBe(1);

    const settings = await fetch(`${f.url}/api/settings`, {
      method: 'PATCH',
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '123456', slideInterval: 5, gridColumns: 6 }),
    });
    expect(settings.status).toBe(200);
    expect(
      (await fetch(`${f.url}/api/series`, { headers: headers(token) })).status,
    ).toBe(200);
    expect(
      (await fetch(`${f.url}/api/series`, { headers: headers(other) })).status,
    ).toBe(401);
    expect((await unlock(f.url, '0000')).status).toBe(401);
    expect(f.server.folio.settings.pin).toBe('123456');

    const again = await unlock(f.url, '123456');
    const cookie = again.headers.get('set-cookie').split(';')[0];
    expect(
      (await fetch(`${f.url}/api/series`, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(200);
    await fetch(`${f.url}/api/auth/lock`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(
      (await fetch(`${f.url}/api/series`, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(401);
    expect(
      (
        await fetch(`${f.url}/api/settings`, {
          method: 'PATCH',
          headers: {
            ...headers((await (await unlock(f.url, '123456')).json()).token),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ pin: '12' }),
        })
      ).status,
    ).toBe(400);
  } finally {
    await f.close();
  }
});

test('disabling and enabling PIN preserves the current session and establishes one when needed', async () => {
  const f = await start();
  try {
    const unlocked = await unlock(f.url);
    const cookie = unlocked.headers.get('set-cookie').split(';')[0];
    const patch = (body, requestCookie) =>
      fetch(`${f.url}/api/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(requestCookie ? { Cookie: requestCookie } : {}),
        },
        body: JSON.stringify(body),
      });
    expect((await patch({ pinEnabled: false }, cookie)).status).toBe(200);
    expect(
      await (
        await fetch(`${f.url}/api/auth/status`, { headers: { Cookie: cookie } })
      ).json(),
    ).toMatchObject({
      enabled: false,
      unlocked: true,
      hasProtection: false,
      allProtected: false,
      protectedDomains: [],
      protectedSeriesIds: [],
      lockedDomains: [],
      lockedSeriesIds: [],
      preferences: { slideInterval: 3, gridColumns: 4 },
      user: null,
    });
    expect((await patch({ pinEnabled: true }, cookie)).status).toBe(200);
    expect(
      (await fetch(`${f.url}/api/series`, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(200);
    expect((await patch({ pin: '4567' }, cookie)).status).toBe(200);
    expect(
      (await fetch(`${f.url}/api/settings`, { headers: { Cookie: cookie } }))
        .status,
    ).toBe(200);
    await patch({ pinEnabled: false }, cookie);
    const enabled = await patch({ pinEnabled: true });
    const newCookie = enabled.headers.get('set-cookie').split(';')[0];
    expect(newCookie).toBeTruthy();
    expect(
      (await fetch(`${f.url}/api/series`, { headers: { Cookie: newCookie } }))
        .status,
    ).toBe(200);
  } finally {
    await f.close();
  }
});

test('series models/albums, cross-series models, curations, search and media routes work end-to-end', async () => {
  const f = await start({
    settings: { pinEnabled: false },
    enablePortfolio: true,
  });
  try {
    // Global cross-series models & multi-series/multi-group query params
    const modelsRes = await (
      await fetch(`${f.url}/api/models?crossSeries=1`)
    ).json();
    expect(modelsRes.total).toBe(1);
    const clara = modelsRes.items[0];
    expect(clara.name).toBe('Clara');
    expect(clara.seriesCount).toBe(2);

    const multiSeriesModels = await (
      await fetch(`${f.url}/api/models?series=studio&series=portfolio`)
    ).json();
    expect(multiSeriesModels.total).toBe(2);
    const minTwoSets = await (
      await fetch(`${f.url}/api/models?minAlbums=2`)
    ).json();
    expect(minTwoSets.items.map((m) => m.name)).toEqual(['Clara']);
    const exactOneSet = await (
      await fetch(`${f.url}/api/models?minAlbums=1&maxAlbums=1`)
    ).json();
    expect(exactOneSet.total).toBe(0);
    const revSets = await (
      await fetch(`${f.url}/api/models?sort=albums&order=asc`)
    ).json();
    expect(revSets.items[0].albumCount).toBeLessThanOrEqual(
      revSets.items.at(-1).albumCount,
    );
    const commaSeriesModels = await (
      await fetch(`${f.url}/api/models?series=studio,portfolio&crossSeries=1`)
    ).json();
    expect(commaSeriesModels.total).toBe(1);
    const multiGroupAlbums = await (
      await fetch(
        `${f.url}/api/albums?series=studio&series=portfolio&group=Editorial&group=Series+A`,
      )
    ).json();
    expect(multiGroupAlbums.total).toBe(2);

    // Series models & flat albums modes
    const seriesModels = await (
      await fetch(`${f.url}/api/series/studio/models`)
    ).json();
    expect(seriesModels.series.id).toBe('studio');
    expect(seriesModels.total).toBe(2);

    const seriesAlbums = await (
      await fetch(`${f.url}/api/series/studio/albums?sort=name`)
    ).json();
    expect(seriesAlbums.total).toBe(1);
    const albumSummary = seriesAlbums.items[0];
    expect(albumSummary.coverIndex).toBe(1);

    // Model detail with optional series scope
    const detailAll = await (
      await fetch(`${f.url}/api/models/${clara.id}`)
    ).json();
    expect(detailAll.albums.total).toBe(2);
    expect(detailAll.model.sizeBytes).toBeGreaterThan(0);
    const detailStudio = await (
      await fetch(`${f.url}/api/models/${clara.id}?series=studio`)
    ).json();
    expect(detailStudio.albums.total).toBe(1);
    expect(detailStudio.model.sizeBytes).toBeGreaterThan(0);
    expect(detailAll.model.sizeBytes).toBeGreaterThan(
      detailStudio.model.sizeBytes,
    );

    // Album detail lazily reads and caches image dimensions into SQLite
    const album = await (
      await fetch(`${f.url}/api/albums/${albumSummary.id}`)
    ).json();
    expect(album.images.map((i) => i.filename)).toEqual(['1.png', 'cover.png']);
    expect(album.dimensions).toEqual([
      [48, 48],
      [64, 64],
    ]);
    // Verify persisted back into SQLite
    expect(f.server.folio.repo.getImage(album.images[0].id).width).toBe(48);

    // Curations across all 5 layers
    const video = f.server.folio.repo.listVideos().items[0];
    for (const [type, id] of [
      ['series', 'studio'],
      ['model', clara.id],
      ['album', album.id],
      ['video', video.id],
      ['image', album.images[0].id],
    ]) {
      const put = await fetch(`${f.url}/api/curations/like/${type}/${id}`, {
        method: 'PUT',
      });
      expect(put.status).toBe(200);
    }
    const summary = await (await fetch(`${f.url}/api/curations`)).json();
    expect(summary.likes.total).toBe(5);
    const likedImages = await (
      await fetch(`${f.url}/api/curations/like/image`)
    ).json();
    expect(likedImages.items[0].id).toBe(album.images[0].id);
    const del = await fetch(
      `${f.url}/api/curations/like/image/${album.images[0].id}`,
      { method: 'DELETE' },
    );
    expect(del.status).toBe(200);
    expect((await del.json()).summary.likes.image).toBe(0);

    // Global search across layers
    const search = await (
      await fetch(`${f.url}/api/search?q=Clara&limit=5`)
    ).json();
    expect(search.counts.model).toBe(1);
    expect(search.counts.album).toBe(2);
    expect(search.counts.image).toBe(3);

    // Thumb, image ETag, and video Range streaming
    const thumb = await fetch(`${f.url}/api/thumb/${album.id}/0?w=32`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('content-type')).toMatch(/image\//);
    const original = await fetch(`${f.url}/api/image/${album.id}/0`);
    const etag = original.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(
      (
        await fetch(`${f.url}/api/image/${album.id}/0`, {
          headers: { 'If-None-Match': etag },
        })
      ).status,
    ).toBe(304);

    const range = await fetch(`${f.url}/api/video/${video.id}`, {
      headers: { Range: 'bytes=2-5' },
    });
    expect(range.status).toBe(206);
    expect(range.headers.get('content-range')).toBe('bytes 2-5/16');
    expect(await range.text()).toBe('2345');
    const suffix = await fetch(`${f.url}/api/video/${video.id}`, {
      headers: { Range: 'bytes=-4' },
    });
    expect(await suffix.text()).toBe('cdef');
    expect(
      (
        await fetch(`${f.url}/api/video/${video.id}`, {
          headers: { Range: 'bytes=99-' },
        })
      ).status,
    ).toBe(416);
    expect(
      (await fetch(`${f.url}/api/image/..%2f..%2fetc%2fpasswd/0`)).status,
    ).toBe(404);
    expect((await fetch(`${f.url}/api/image/${album.id}/99`)).status).toBe(404);
  } finally {
    await f.close();
  }
});

test('realpath blocks symlink traversal and ffmpeg absence falls back', async () => {
  const f = await start({ settings: { pinEnabled: false } });
  try {
    const outside = path.join(f.root, 'outside.png');
    await fs.writeFile(outside, fixturePng(32));
    const link = path.join(
      f.media,
      'Studio-Editorial',
      'No.1300 Clara',
      '2.png',
    );
    await fs.symlink(outside, link);
    await f.server.folio.refresh();
    const albumSummary = f.server.folio.repo.listAlbums({
      seriesId: 'studio',
    }).items[0];
    const album = f.server.folio.repo.getAlbum(albumSummary.id);
    // #7 Scanner excludes out-of-root symlinks before indexing
    expect(album.images.some((i) => i.filename === '2.png')).toBe(false);
    // Post-scan symlink swap is still blocked by HTTP safePath with 403
    const existingImg = album.images.find((i) => i.filename === '1.png');
    const existingPath = path.join(
      f.media,
      'Studio-Editorial',
      'No.1300 Clara',
      '1.png',
    );
    await fs.rm(existingPath);
    await fs.symlink(outside, existingPath);
    expect(
      (await fetch(`${f.url}/api/image/${album.id}/${existingImg.idx}`)).status,
    ).toBe(403);
    expect(
      (await fetch(`${f.url}/api/thumb/${album.id}/${existingImg.idx}`)).status,
    ).toBe(403);
    expect(
      (await fetch(`${f.url}/api/media/image/${existingImg.id}`)).status,
    ).toBe(403);
    // Restore valid 1.png for fallback thumbnail test below
    await fs.rm(existingPath);
    await fs.writeFile(existingPath, fixturePng(48));
    try {
      await safePath(f.media, 'Studio-Editorial/../inside.png');
      throw new Error('expected failure');
    } catch (e) {
      expect(e.status).toBe(403);
    }
    try {
      await safePath(f.media, '../outside.png');
      throw new Error('expected failure');
    } catch (e) {
      expect(e.status).toBe(403);
    }
    const previous = process.env.FFMPEG_BIN;
    process.env.FFMPEG_BIN = '/nonexistent/ffmpeg';
    try {
      const response = await fetch(`${f.url}/api/thumb/${album.id}/0?w=32`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
    } finally {
      if (previous === undefined) delete process.env.FFMPEG_BIN;
      else process.env.FFMPEG_BIN = previous;
    }
  } finally {
    await f.close();
  }
});

test('auth status resolves Cloudflare Access identity and lizheng.blog author profile', async () => {
  expect(normalizeEmail('  Clara.Lin@Example.com  ')).toBe(
    'clara.lin@example.com',
  );
  const claraHash = hashEmail('clara.lin@example.com');
  expect(claraHash).toMatch(/^[0-9a-f]{64}$/);
  expect(hashEmail('  CLARA.LIN@EXAMPLE.COM ')).toBe(claraHash);
  expect(sanitizeAvatarUrl('https://cdn.example/avatar-80.jpg')).toBe(
    'https://cdn.example/avatar-80.jpg',
  );
  expect(sanitizeAvatarUrl('http://cdn.example/avatar.jpg')).toBeNull();
  expect(sanitizeAvatarUrl('https://user:pass@cdn.example/a.jpg')).toBeNull();
  expect(sanitizeAvatarUrl('javascript:alert(1)')).toBeNull();
  expect(
    parseAuthorProfile({
      name: '  Clara Studio  ',
      avatar: 'https://cdn.example/clara.jpg',
    }),
  ).toEqual({ name: 'Clara Studio', avatar: 'https://cdn.example/clara.jpg' });
  expect(parseAuthorProfile(null)).toEqual({ name: null, avatar: null });

  const calls = [];
  const profileFetcher = async (url, init) => {
    calls.push({ url, init });
    if (url === `${AUTHOR_PROFILE_URL}?hash=${claraHash}`) {
      return new Response(
        JSON.stringify({
          name: 'Clara Studio',
          avatar: 'https://cdn.example/clara-80.jpg',
        }),
        { status: 200 },
      );
    }
    if (
      url === `${AUTHOR_PROFILE_URL}?hash=${hashEmail('hannah@example.com')}`
    ) {
      return new Response('rate limited', { status: 429 });
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const f = await start({
    devUser: { name: 'Studio Owner', email: 'owner@folio.studio' },
    profileFetcher,
  });
  try {
    const fallback = await (await fetch(`${f.url}/api/auth/status`)).json();
    expect(fallback.user).toEqual({
      name: 'Studio Owner',
      email: 'owner@folio.studio',
      avatar: null,
      source: 'local',
    });

    const fromHeader = await (
      await fetch(`${f.url}/api/auth/status`, {
        headers: {
          'Cf-Access-Authenticated-User-Email': 'Clara.Lin@Example.com',
        },
      })
    ).json();
    expect(fromHeader.user).toEqual({
      name: 'Clara Studio',
      email: 'Clara.Lin@Example.com',
      avatar: 'https://cdn.example/clara-80.jpg',
      source: 'cloudflare-access',
    });
    const claraCall = calls.find((c) => c.url.includes(claraHash));
    expect(claraCall).toBeTruthy();
    expect(claraCall.url).toBe(`${AUTHOR_PROFILE_URL}?hash=${claraHash}`);
    expect(claraCall.url).not.toContain('@');
    expect(claraCall.url.toLowerCase()).not.toContain('clara');
    expect(claraCall.init.redirect).toBe('manual');
    expect(claraCall.init.signal).toBeInstanceOf(AbortSignal);

    // Repeat call hits in-memory cache without re-fetching.
    const countBefore = calls.length;
    const cached = await (
      await fetch(`${f.url}/api/auth/status`, {
        headers: {
          'Cf-Access-Authenticated-User-Email': 'clara.lin@example.com',
        },
      })
    ).json();
    expect(cached.user.avatar).toBe('https://cdn.example/clara-80.jpg');
    expect(calls.length).toBe(countBefore);

    // Non-OK (429) falls back to JWT name with null avatar and is not cached.
    const payload = Buffer.from(
      JSON.stringify({ email: 'hannah@example.com', name: 'Hannah Park' }),
    ).toString('base64url');
    const fromJwt = await (
      await fetch(`${f.url}/api/auth/status`, {
        headers: {
          'Cf-Access-Jwt-Assertion': `eyJhbGciOiJSUzI1NiJ9.${payload}.sig`,
        },
      })
    ).json();
    expect(fromJwt.user).toEqual({
      name: 'Hannah Park',
      email: 'hannah@example.com',
      avatar: null,
      source: 'cloudflare-access',
    });

    // Synthetic .test addresses skip outbound lookup completely.
    const directCalls = [];
    const direct = createAuthorProfileClient({
      fetcher: async (u) => {
        directCalls.push(u);
        throw new Error('offline');
      },
    });
    expect(await direct('skip@example.test')).toEqual({
      name: null,
      avatar: null,
    });
    expect(directCalls.length).toBe(0);
    expect(await direct('offline@example.com')).toEqual({
      name: null,
      avatar: null,
    });
    expect(directCalls.length).toBe(1);
  } finally {
    await f.close();
  }
});

test('PIN sessions persist across server restarts in SQLite and expire after TTL', async () => {
  const f = await fixture();
  const boot = async (extra = {}) => {
    const server = await createApp({
      dataDir: f.data,
      mediaRoot: f.media,
      ...extra,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await server.folio.refresh();
    return {
      server,
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  };
  try {
    const first = await boot();
    const res = await unlock(first.url);
    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Max-Age=2592000');
    const cookieHeader = setCookie.split(';')[0];
    await first.close();

    const second = await boot();
    expect(
      (
        await fetch(`${second.url}/api/series`, {
          headers: { Cookie: cookieHeader },
        })
      ).status,
    ).toBe(200);
    await second.close();

    const expiring = await boot({ sessionTtlMs: 30 });
    const shortRes = await unlock(expiring.url);
    const shortCookie = shortRes.headers.get('set-cookie').split(';')[0];
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      (
        await fetch(`${expiring.url}/api/series`, {
          headers: { Cookie: shortCookie },
        })
      ).status,
    ).toBe(401);
    await expiring.close();
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('public health omits private metadata, invalid JSON returns 400, imageId media stays stable, videoOrder is independent, and PATCH returns full settings', async () => {
  const f = await start({ enablePortfolio: true });
  try {
    // #6 Public /api/health returns only operational fields when locked
    const health = await (await fetch(`${f.url}/api/health`)).json();
    expect(Object.keys(health).sort()).toEqual([
      'name',
      'ok',
      'ready',
      'scanning',
      'version',
    ]);
    expect(health.stats).toBeUndefined();

    const token = (await (await unlock(f.url)).json()).token;
    const authHeaders = {
      ...headers(token),
      'Content-Type': 'application/json',
    };

    // #11 Invalid JSON and non-string note return 400 without side effects
    expect(
      (
        await fetch(`${f.url}/api/scan`, {
          method: 'POST',
          headers: authHeaders,
          body: '{broken',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await fetch(`${f.url}/api/curations/like/series/studio`, {
          method: 'PUT',
          headers: authHeaders,
          body: JSON.stringify({ note: 123 }),
        })
      ).status,
    ).toBe(400);
    expect(f.server.folio.repo.getCurationSummary().likes.total).toBe(0);

    // #15 Stable /api/media/image/:imageId stays pinned even after earlier filename inserted
    const albumSummary = f.server.folio.repo.listAlbums({
      seriesId: 'studio',
    }).items[0];
    const albumBefore = await (
      await fetch(`${f.url}/api/albums/${albumSummary.id}`, {
        headers: headers(token),
      })
    ).json();
    const origOne = albumBefore.images.find((i) => i.filename === '1.png');
    await fs.writeFile(
      path.join(f.media, 'Studio-Editorial', 'No.1300 Clara', '0.png'),
      fixturePng(32),
    );
    await f.server.folio.refresh('studio');
    const mediaRes = await fetch(`${f.url}/api/media/image/${origOne.id}`, {
      headers: headers(token),
    });
    expect(mediaRes.status).toBe(200);
    const thumbRes = await fetch(
      `${f.url}/api/media/thumb/${origOne.id}?w=32`,
      { headers: headers(token) },
    );
    expect(thumbRes.status).toBe(200);

    // #17 Separate videoOrder works independently from album order
    await fs.writeFile(
      path.join(f.media, 'Studio-Film', 'HD002 Iris.mp4'),
      Buffer.from('0123456789abcdef'),
    );
    await f.server.folio.refresh('studio');
    const iris = f.server.folio.repo.getModel('iris');
    const modelRes = await (
      await fetch(
        `${f.url}/api/models/${iris.id}?order=desc&videoSort=name&videoOrder=asc`,
        { headers: headers(token) },
      )
    ).json();
    expect(modelRes.videos.items.map((v) => v.number)).toEqual([1, 2]);

    // #25 PATCH /api/settings returns series & capabilities so UI keeps sources
    const patched = await (
      await fetch(`${f.url}/api/settings`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ gridColumns: 5 }),
      })
    ).json();
    expect(patched.gridColumns).toBe(5);
    expect(Array.isArray(patched.series)).toBe(true);
    expect(patched.capabilities).toBeDefined();

    // #2 Concurrent refreshes for different series both execute
    const [r1, r2] = await Promise.all([
      f.server.folio.refresh('studio'),
      f.server.folio.refresh('portfolio'),
    ]);
    expect(r1.summary.seriesScanned).toEqual(['studio']);
    expect(r2.summary.seriesScanned).toEqual(['portfolio']);

    // R2-12 Whitespace-only JSON body returns 400 and triggers zero side effects
    const lastRunBefore = f.server.folio.repo.lastScanRun()?.id;
    expect(
      (
        await fetch(`${f.url}/api/scan`, {
          method: 'POST',
          headers: authHeaders,
          body: '   ',
        })
      ).status,
    ).toBe(400);
    expect(f.server.folio.repo.lastScanRun()?.id).toBe(lastRunBefore);
    expect(
      (
        await fetch(`${f.url}/api/curations/like/series/studio`, {
          method: 'PUT',
          headers: authHeaders,
          body: '   ',
        })
      ).status,
    ).toBe(400);
    expect(f.server.folio.repo.getCurationSummary().likes.total).toBe(0);

    // R2-15 Literal '*' series ID does not collide with full-scan queue scope in either order
    f.server.folio.repo.upsertSeries({
      id: '*',
      name: 'Star Series',
      adapter: 'generic',
      enabled: true,
      sources: [],
    });
    const [fullFirst, starSecond] = await Promise.all([
      f.server.folio.refresh(null),
      f.server.folio.refresh('*'),
    ]);
    expect(fullFirst.summary.seriesScanned).toContain('studio');
    expect(fullFirst.summary.seriesScanned).toContain('*');
    expect(starSecond.summary.seriesScanned).toEqual(['*']);

    const [starFirst, fullSecond] = await Promise.all([
      f.server.folio.refresh('*'),
      f.server.folio.refresh(null),
    ]);
    expect(starFirst.summary.seriesScanned).toEqual(['*']);
    expect(fullSecond.summary.seriesScanned).toContain('studio');
    expect(fullSecond.summary.seriesScanned).toContain('*');
  } finally {
    await f.close();
  }
});

test('closing server during a failing background scan produces zero unhandled rejections', async () => {
  const f = await start();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    // Queue a scan targeting a non-existent series so the queued scan rejects
    const failing = f.server.folio.refresh('nonexistent-series-id');
    const closePromise = f.close();
    await expect(failing).rejects.toThrow('not found');
    await closePromise;
    await new Promise((r) => setTimeout(r, 20));
    expect(unhandled).toEqual([]);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('HTTP media stays bound to committed archive before scan, rejects tampered markers, and partial cold scan retries on restart', async () => {
  const f = await start();
  const dirB = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-root-b-'));
  try {
    const token = (await (await unlock(f.url)).json()).token;
    const authHeaders = {
      ...headers(token),
      'Content-Type': 'application/json',
    };

    // Place marker A on root A and rescan to bind archive ID
    await fs.writeFile(path.join(f.media, '.folio-archive-id'), 'archive-A\n');
    await f.server.folio.refresh();
    const albumA = f.server.folio.repo.listAlbums({ seriesId: 'studio' })
      .items[0];
    const imgA = f.server.folio.repo.getAlbum(albumA.id).images[0];
    const bytesA = Buffer.from(
      await (
        await fetch(`${f.url}/api/media/image/${imgA.id}`, {
          headers: headers(token),
        })
      ).arrayBuffer(),
    );

    // Prepare root B with IDENTICAL relative filename but different bytes and marker B
    const bAlbDir = path.join(dirB, albumA.path);
    await fs.mkdir(bAlbDir, { recursive: true });
    const bytesBExpected = fixturePng(96);
    await fs.writeFile(path.join(bAlbDir, imgA.filename), bytesBExpected);
    await fs.writeFile(path.join(dirB, '.folio-archive-id'), 'archive-B\n');

    // Mark image in Archive A, then switch configured mediaRoot to B WITHOUT scanning yet
    await fetch(`${f.url}/api/curations/mark/image/${imgA.id}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(
      (
        await fetch(`${f.url}/api/settings`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ mediaRoot: dirB }),
        })
      ).status,
    ).toBe(200);

    // R3-02: Before full scan, HTTP MUST still serve Archive A's bytes (NOT B's!)
    const preScanRes = await fetch(`${f.url}/api/media/image/${imgA.id}`, {
      headers: headers(token),
    });
    expect(preScanRes.status).toBe(200);
    expect(Buffer.from(await preScanRes.arrayBuffer()).equals(bytesA)).toBe(
      true,
    );

    // Full scan atomically replaces archive A with B and drops A's Mark
    const scanRes = await fetch(`${f.url}/api/scan`, {
      method: 'POST',
      headers: authHeaders,
    });
    expect(scanRes.status).toBe(200);
    const postScanRes = await fetch(`${f.url}/api/media/image/${imgA.id}`, {
      headers: headers(token),
    });
    expect(postScanRes.status).toBe(200);
    expect(
      Buffer.from(await postScanRes.arrayBuffer()).equals(bytesBExpected),
    ).toBe(true);
    expect(f.server.folio.repo.getCurationSummary().marks.total).toBe(0);

    // R3-02: Replacing .folio-archive-id in place causes HTTP media reads to reject with 409
    await fs.writeFile(
      path.join(dirB, '.folio-archive-id'),
      'archive-tampered\n',
    );
    expect(
      (
        await fetch(`${f.url}/api/media/image/${imgA.id}`, {
          headers: headers(token),
        })
      ).status,
    ).toBe(409);
  } finally {
    await f.close();
    await fs.rm(dirB, { recursive: true, force: true });
  }

  // R3-07: Partial first scan (EIO on only album) marks ready=false and automatically retries on restart
  const r3Dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-r3-cold-'));
  const r3Media = path.join(r3Dir, 'media');
  const r3Data = path.join(r3Dir, 'data');
  await fs.mkdir(path.join(r3Media, 'Studio-Editorial', 'No.001 Recover'), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(r3Media, 'Studio-Editorial', 'No.001 Recover', '01.png'),
    fixturePng(32),
  );
  const origReaddir = fs.readdir;
  try {
    fs.readdir = async (p, opts) => {
      if (String(p).endsWith('No.001 Recover')) {
        throw Object.assign(new Error('Input/output error'), { code: 'EIO' });
      }
      return origReaddir.call(fs, p, opts);
    };
    const srv1 = await createApp({
      mediaRoot: r3Media,
      dataDir: r3Data,
    });
    await new Promise((resolve) => srv1.listen(0, '127.0.0.1', resolve));
    await srv1.folio.refresh();
    const health1 = await (
      await fetch(`http://127.0.0.1:${srv1.address().port}/api/health`)
    ).json();
    expect(health1.ready).toBe(false);
    expect(srv1.folio.repo.lastScanRun().status).toBe('partial');
    expect(srv1.folio.repo.stats().albums).toBe(0);
    await new Promise((resolve) => srv1.close(resolve));

    // Restore disk reads and restart on the same dataDir -> startup scan recovers automatically!
    fs.readdir = origReaddir;
    const srv2 = await createApp({
      mediaRoot: r3Media,
      dataDir: r3Data,
    });
    try {
      await new Promise((resolve) => srv2.listen(0, '127.0.0.1', resolve));
      // Wait for automatic startup recovery scan to finish
      for (let i = 0; i < 40; i++) {
        if (srv2.folio.repo.lastScanRun()?.status === 'ok') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      const health2 = await (
        await fetch(`http://127.0.0.1:${srv2.address().port}/api/health`)
      ).json();
      expect(health2.ready).toBe(true);
      expect(srv2.folio.repo.lastScanRun().status).toBe('ok');
      expect(srv2.folio.repo.stats().albums).toBe(1);
    } finally {
      await new Promise((resolve) => srv2.close(resolve));
    }
  } finally {
    fs.readdir = origReaddir;
    await fs.rm(r3Dir, { recursive: true, force: true });
  }
});

test('Cinema roots, series CRUD, faceted titles API, detail, streaming, curations, and search work end-to-end', async () => {
  const f = await start({ settings: { pinEnabled: false } });
  const moviesVol = path.join(f.root, 'movies-vol');
  try {
    const mDir = path.join(
      moviesVol,
      'movie',
      '004 蝙蝠侠：黑暗骑士 The Dark Knight (2008) 4K HDR',
    );
    await fs.mkdir(mDir, { recursive: true });
    await fs.writeFile(
      path.join(mDir, 'The.Dark.Knight.2008.2160p.HDR.mp4'),
      Buffer.from('0123456789abcdef'),
    );
    await fs.writeFile(
      path.join(mDir, 'The.Dark.Knight.2008.chs.eng.srt'),
      '1\n00:00:01,000 --> 00:00:02,000\nSub\n',
    );

    const tvS1 = path.join(moviesVol, 'tv', 'Friends 老友记 (1994)', 'S01');
    await fs.mkdir(tvS1, { recursive: true });
    await fs.writeFile(
      path.join(tvS1, 'Friends.S01E01.1080p.mkv'),
      Buffer.from('mkv-episode-bytes'),
    );

    // 1. Add media root via POST /api/roots
    const addRootRes = await fetch(`${f.url}/api/roots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'movies',
        name: 'Cinema Volume',
        path: moviesVol,
      }),
    });
    expect(addRootRes.status).toBe(200);
    const rootsList = await (await fetch(`${f.url}/api/roots`)).json();
    expect(rootsList.roots.map((r) => r.id)).toContain('movies');

    // 2. Add Movies (Contract A) and TV (Contract B) libraries via POST /api/series
    const addMovies = await fetch(`${f.url}/api/series`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'movies',
        name: 'Movies',
        domain: 'cinema',
        uiPreset: 'movie',
        rootId: 'movies',
        adapter: 'cinema',
        enabled: true,
        sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
      }),
    });
    expect(addMovies.status).toBe(200);

    const addTv = await fetch(`${f.url}/api/series`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'tv',
        name: 'TV',
        domain: 'cinema',
        uiPreset: 'tv',
        rootId: 'movies',
        adapter: 'cinema',
        enabled: true,
        sources: [{ dir: 'tv', kind: 'cinema_tv', group: 'TV' }],
      }),
    });
    expect(addTv.status).toBe(200);

    // Cannot delete root while referenced
    expect(
      (await fetch(`${f.url}/api/roots/movies`, { method: 'DELETE' })).status,
    ).toBe(409);

    // 3. Scan via POST /api/scan
    const scanRes = await fetch(`${f.url}/api/scan`, { method: 'POST' });
    expect(scanRes.status).toBe(200);
    const scanBody = await scanRes.json();
    expect(scanBody.series.find((s) => s.id === 'movies').titles).toBe(1);
    expect(scanBody.series.find((s) => s.id === 'tv').titles).toBe(1);

    // 4. Query /api/series/movies/titles with facets & filters
    const moviesRes = await (
      await fetch(
        `${f.url}/api/series/movies/titles?resolution=4K&subtitles=bilingual&minYear=2000&maxYear=2010`,
      )
    ).json();
    expect(moviesRes.total).toBe(1);
    expect(moviesRes.facets.resolutions['4K']).toBe(1);
    const dk = moviesRes.items[0];
    expect(dk.title).toBe('蝙蝠侠：黑暗骑士');

    // Global /api/titles lists across all cinema libraries
    const allTitles = await (await fetch(`${f.url}/api/titles`)).json();
    expect(allTitles.total).toBe(2);

    // 5. Title detail & Range streaming via /api/cinema/items/:id/stream
    const detail = await (await fetch(`${f.url}/api/titles/${dk.id}`)).json();
    expect(detail.items).toHaveLength(1);
    expect(detail.items[0].subtitles).toHaveLength(1);
    const itemId = detail.items[0].id;

    const rangeRes = await fetch(`${f.url}/api/cinema/items/${itemId}/stream`, {
      headers: { Range: 'bytes=0-3' },
    });
    expect(rangeRes.status).toBe(206);
    expect(await rangeRes.text()).toBe('0123');

    const dlRes = await fetch(
      `${f.url}/api/cinema/items/${itemId}/stream?download=1`,
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment');

    // 6. Curations on title & media_item (including underscore entityType!) + Search
    expect(
      (
        await fetch(`${f.url}/api/curations/like/title/${dk.id}`, {
          method: 'PUT',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${f.url}/api/curations/mark/media_item/${itemId}`, {
          method: 'PUT',
        })
      ).status,
    ).toBe(200);
    const likedTitles = await (
      await fetch(`${f.url}/api/curations/like/title`)
    ).json();
    expect(likedTitles.items[0].id).toBe(dk.id);

    const searchHit = await (
      await fetch(`${f.url}/api/search?q=Dark+Knight`)
    ).json();
    expect(searchHit.counts.title).toBe(1);

    // 7. Adaptive playback engine: Direct Play, signed external token, WebVTT subtitles, HLS-fMP4 remux, watch progress
    const playRes = await fetch(`${f.url}/api/cinema/items/${itemId}/play`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client: { hevc: true, hevc10: true, ac3: true, hlsNative: false },
        quality: 'auto',
      }),
    });
    expect(playRes.status).toBe(200);
    const playBody = await playRes.json();
    expect(playBody.itemId).toBe(itemId);
    expect(playBody.externalUrl).toContain('pt=');
    expect(playBody.externalPlayers.iina).toStartWith('iina://');
    expect(playBody.subtitles).toHaveLength(1);

    // Sidecar subtitle converts cleanly to UTF-8 WebVTT
    const vttRes = await fetch(`${f.url}${playBody.subtitles[0].url}`);
    expect(vttRes.status).toBe(200);
    expect(vttRes.headers.get('content-type')).toContain('text/vtt');
    expect(await vttRes.text()).toContain('WEBVTT');

    // Watch progress persists and appears on GET /api/titles/:id
    const progRes = await fetch(
      `${f.url}/api/cinema/items/${itemId}/progress`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positionSec: 185, durationSec: 9000 }),
      },
    );
    expect(progRes.status).toBe(200);
    expect((await progRes.json()).progress.positionSec).toBe(185);
    const detailWithProg = await (
      await fetch(`${f.url}/api/titles/${dk.id}`)
    ).json();
    expect(detailWithProg.items[0].progress.positionSec).toBe(185);

    // Enable PIN and verify signed external playback token ?pt= bypasses PIN ONLY for that item!
    await fetch(`${f.url}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinEnabled: true }),
    });
    expect(
      (await fetch(`${f.url}/api/cinema/items/${itemId}/stream`)).status,
    ).toBe(401);
    const tokenStream = await fetch(playBody.externalUrl, {
      headers: { Range: 'bytes=0-3' },
    });
    expect(tokenStream.status).toBe(206);
    expect(await tokenStream.text()).toBe('0123');

    // Re-unlock with PIN for cleanup mutations
    const unlocked = await (await unlock(f.url)).json();
    const authHeaders = {
      ...headers(unlocked.token),
      'Content-Type': 'application/json',
    };

    // 8. PATCH & DELETE series, then DELETE root
    expect(
      (
        await fetch(`${f.url}/api/series/tv`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ enabled: false }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${f.url}/api/series/tv`, {
          method: 'DELETE',
          headers: headers(unlocked.token),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${f.url}/api/series/movies`, {
          method: 'DELETE',
          headers: headers(unlocked.token),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${f.url}/api/roots/movies`, {
          method: 'DELETE',
          headers: headers(unlocked.token),
        })
      ).status,
    ).toBe(200);
  } finally {
    await f.close();
  }
});

test('real FFmpeg HLS-fMP4 zero-copy remux streams segments and cleans up session cleanly', async () => {
  const { execFileSync } = await import('node:child_process');
  const { resolveMediaBinaries } =
    await import('../../server/http/playback.mjs');
  const { ffmpegBin } = resolveMediaBinaries();
  let hasFfmpeg = false;
  try {
    execFileSync(ffmpegBin, ['-version'], { stdio: 'ignore' });
    hasFfmpeg = true;
  } catch {
    // Keep false when ffmpeg is absent.
  }
  if (!hasFfmpeg) return;

  const f = await start({ settings: { pinEnabled: false } });
  const moviesVol = path.join(f.root, 'hls-vol');
  try {
    const mkvDir = path.join(
      moviesVol,
      'movie',
      '测试影片 Test Film (2025) 1080p',
    );
    await fs.mkdir(mkvDir, { recursive: true });
    const mkvPath = path.join(mkvDir, 'Test.Film.2025.1080p.mkv');
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=3:size=320x180:rate=24',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=3',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-f',
        'matroska',
        mkvPath,
      ],
      { stdio: 'ignore' },
    );

    f.server.folio.repo.upsertRoot({
      id: 'hls-vol',
      name: 'HLS Vol',
      path: moviesVol,
    });
    f.server.folio.repo.upsertSeries({
      id: 'hls-movies',
      name: 'HLS Movies',
      domain: 'cinema',
      uiPreset: 'movie',
      rootId: 'hls-vol',
      adapter: 'cinema',
      enabled: true,
      sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
    });
    await f.server.folio.refresh('hls-movies');

    const titles = f.server.folio.repo.listCinemaTitles({
      seriesId: 'hls-movies',
    });
    const detail = f.server.folio.repo.getCinemaTitle(titles.items[0].id);
    const itemId = detail.items[0].id;

    // Request playback -> MKV H.264+AAC remuxes with zero video transcoding (< 0.5% CPU)
    const play = await (
      await fetch(`${f.url}/api/cinema/items/${itemId}/play`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client: { hevc: true, ac3: false, hlsNative: false },
          quality: 'auto',
        }),
      })
    ).json();
    expect(play.mode).toBe('remux');
    expect(play.protocol).toBe('hls');
    expect(play.sessionId).toBeTruthy();

    const m3u8Res = await fetch(`${f.url}${play.streamUrl}`);
    expect(m3u8Res.status).toBe(200);
    const m3u8Text = await m3u8Res.text();
    expect(m3u8Text).toContain('#EXTM3U');
    expect(m3u8Text).toContain('#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES');
    expect(m3u8Text).toContain('init.mp4');
    expect(m3u8Text).toContain('seg-00000.m4s');

    const initRes = await fetch(
      `${f.url}/api/playback/sessions/${play.sessionId}/init.mp4`,
    );
    expect(initRes.status).toBe(200);
    expect((await initRes.arrayBuffer()).byteLength).toBeGreaterThan(100);

    const segRes = await fetch(
      `${f.url}/api/playback/sessions/${play.sessionId}/seg-00000.m4s`,
    );
    expect(segRes.status).toBe(200);
    expect((await segRes.arrayBuffer()).byteLength).toBeGreaterThan(100);

    // Close session cleanly
    const closeRes = await fetch(
      `${f.url}/api/playback/sessions/${play.sessionId}`,
      { method: 'DELETE' },
    );
    expect(closeRes.status).toBe(200);
    expect(
      (
        await fetch(
          `${f.url}/api/playback/sessions/${play.sessionId}/index.m3u8`,
        )
      ).status,
    ).toBe(404);
  } finally {
    await f.close();
  }
});

test('GET /api/live enforces system1-live contract: no PIN, exact headers/schema, and 503 on DB error', async () => {
  const pkg = JSON.parse(
    await fs.readFile(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  // 1. Healthy 200 even with PIN enabled and zero cookies/auth headers!
  const f = await start({ settings: { pinEnabled: true, pin: '4321' } });
  try {
    const res = await fetch(`${f.url}/api/live`, { redirect: 'manual' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const raw = await res.text();
    expect(Buffer.byteLength(raw, 'utf8')).toBeLessThanOrEqual(4096);
    const body = JSON.parse(raw);
    expect(body).toEqual({
      status: 'ok',
      version: pkg.version,
      checks: { db: 'ok' },
    });
    expect(body.version).toMatch(/^\d+\.\d+\.\d+$/);

    // HEAD probe also returns 200 with required headers
    const headRes = await fetch(`${f.url}/api/live`, {
      method: 'HEAD',
      redirect: 'manual',
    });
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('x-robots-tag')).toContain('noindex');

    // Existing /api/health remains unaffected
    const health = await (await fetch(`${f.url}/api/health`)).json();
    expect(health.ok).toBe(true);
    expect(health.version).toBe(pkg.version);
  } finally {
    await f.close();
  }

  // 2. Degraded/Down 503 when DB check fails
  const origError = console.error;
  const errCalls = [];
  console.error = (...args) => errCalls.push(args);
  const fDown = await start({
    settings: { pinEnabled: true },
    liveDbCheck: () => {
      throw new Error('simulated_db_failure');
    },
  });
  try {
    const res = await fetch(`${fDown.url}/api/live`, { redirect: 'manual' });
    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await res.json();
    expect(body).toEqual({
      status: 'down',
      version: pkg.version,
      checks: { db: 'error' },
    });
    expect(errCalls.length).toBeGreaterThanOrEqual(1);
  } finally {
    console.error = origError;
    await fDown.close();
  }
});

test('Timeline API serves years, events, waterfall assets, Live Photo Range, pure RAW .CR3 preview/download, and video playback', async () => {
  const { execFileSync } = await import('node:child_process');
  const { resolveMediaBinaries } =
    await import('../../server/http/playback.mjs');
  const { ffmpegBin } = resolveMediaBinaries();

  const f = await start({ settings: { pinEnabled: false } });
  const tlVol = path.join(f.root, 'timeline-vol');
  try {
    let sampleJpg;
    try {
      const jpgPath = path.join(f.root, 'sample-tl.jpg');
      execFileSync(
        ffmpegBin,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'color=c=0x1e3a5f:s=320x240:d=1',
          '-frames:v',
          '1',
          jpgPath,
        ],
        { stdio: 'ignore' },
      );
      sampleJpg = await fs.readFile(jpgPath);
    } catch {
      const sof = Buffer.alloc(19);
      sof[0] = 0xff;
      sof[1] = 0xc0;
      sof.writeUInt16BE(17, 2);
      sof[4] = 8;
      sof.writeUInt16BE(240, 5);
      sof.writeUInt16BE(320, 7);
      sof[9] = 3;
      const pad = Buffer.alloc(1200, 0x42);
      const com = Buffer.alloc(4);
      com[0] = 0xff;
      com[1] = 0xfe;
      com.writeUInt16BE(pad.length + 2, 2);
      sampleJpg = Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        sof,
        com,
        pad,
        Buffer.from([0xff, 0xd9]),
      ]);
    }

    const box = (type, payload) => {
      const out = Buffer.alloc(8 + payload.length);
      out.writeUInt32BE(out.length, 0);
      out.write(type, 4, 4, 'ascii');
      payload.copy(out, 8);
      return out;
    };
    const sampleCr3 = Buffer.concat([
      box('ftyp', Buffer.from('crx \x00\x00\x00\x01crx isom', 'latin1')),
      box(
        'moov',
        box(
          'uuid',
          Buffer.concat([
            Buffer.from('85c0b687820f11e08111f4ce462b6a48', 'hex'),
            box('PRVW', Buffer.concat([Buffer.alloc(16), sampleJpg])),
          ]),
        ),
      ),
    ]);

    await fs.mkdir(path.join(tlVol, 'Lightroom'), { recursive: true });
    await fs.writeFile(path.join(tlVol, 'Lightroom', 'ignore.jpg'), sampleJpg);

    const ev2021 = path.join(tlVol, '2021', '2021-01-24 City Museum');
    await fs.mkdir(path.join(ev2021, 'raw'), { recursive: true });
    await fs.writeFile(path.join(ev2021, 'IMG_0001.JPG'), sampleJpg);
    await fs.writeFile(
      path.join(ev2021, 'IMG_0001.MOV'),
      Buffer.from('0123456789live'),
    );
    await fs.writeFile(path.join(ev2021, 'raw', 'IMG_0001.CR3'), sampleCr3);
    await fs.writeFile(
      path.join(ev2021, 'CLIP_0009.MP4'),
      Buffer.from('0123456789video'),
    );

    const ev2024 = path.join(tlVol, '2024', '2024-06-26 Studio Session');
    await fs.mkdir(path.join(ev2024, 'raw'), { recursive: true });
    await fs.writeFile(path.join(ev2024, 'raw', 'RAW_001.CR3'), sampleCr3);

    expect(
      (
        await fetch(`${f.url}/api/roots`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: 'timeline',
            name: 'Photo Timeline',
            path: tlVol,
          }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${f.url}/api/series`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: 'timeline',
            name: 'Photo Timeline',
            domain: 'timeline',
            rootId: 'timeline',
          }),
        })
      ).status,
    ).toBe(200);

    const scanRes = await (
      await fetch(`${f.url}/api/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId: 'timeline' }),
      })
    ).json();
    expect(scanRes.ok).toBe(true);

    const years = await (
      await fetch(`${f.url}/api/timeline/timeline/years`)
    ).json();
    expect(years.totals).toMatchObject({
      years: 2,
      events: 2,
      assets: 3,
      livePhotos: 1,
      videos: 1,
      raws: 2,
      rawOnly: 1,
    });

    const eventsRes = await (
      await fetch(`${f.url}/api/timeline/timeline/events`)
    ).json();
    expect(eventsRes.total).toBe(2);
    const evDetail = await (
      await fetch(`${f.url}/api/timeline/events/${eventsRes.items[0].id}`)
    ).json();
    expect(evDetail.event.title).toBe('Studio Session');
    expect(evDetail.nextEvent.title).toBe('City Museum');

    const assetsRes = await (
      await fetch(`${f.url}/api/timeline/timeline/assets`)
    ).json();
    expect(assetsRes.total).toBe(3);

    const liveAsset = assetsRes.items.find((a) => a.kind === 'live_photo');
    const rawAsset = assetsRes.items.find((a) => a.kind === 'raw_photo');
    const vidAsset = assetsRes.items.find((a) => a.kind === 'video');
    expect(liveAsset.hasRaw).toBe(true);
    expect(rawAsset.width).toBe(320);
    expect(rawAsset.height).toBe(240);

    const liveRes = await fetch(
      `${f.url}/api/timeline/assets/${liveAsset.id}/live`,
      { headers: { Range: 'bytes=0-3' } },
    );
    expect(liveRes.status).toBe(206);
    expect(await liveRes.text()).toBe('0123');

    const rawDl = await fetch(
      `${f.url}/api/timeline/assets/${liveAsset.id}/raw`,
    );
    expect(rawDl.status).toBe(200);
    expect(rawDl.headers.get('content-disposition')).toContain('attachment');

    const rawThumb = await fetch(
      `${f.url}/api/timeline/assets/${rawAsset.id}/thumb?w=560`,
    );
    expect(rawThumb.status).toBe(200);
    const rawThumbBytes = Buffer.from(await rawThumb.arrayBuffer());
    expect(rawThumbBytes[0]).toBe(0xff);
    expect(rawThumbBytes[1]).toBe(0xd8);

    const rawView = await fetch(
      `${f.url}/api/timeline/assets/${rawAsset.id}/view`,
    );
    expect(rawView.status).toBe(200);
    const rawViewBytes = Buffer.from(await rawView.arrayBuffer());
    expect(rawViewBytes[0]).toBe(0xff);
    expect(rawViewBytes[1]).toBe(0xd8);

    const prevRes = await fetch(
      `${f.url}/api/timeline/events/${evDetail.event.id}/previews`,
    );
    expect(prevRes.status).toBe(200);
    const prevBody = await prevRes.json();
    expect(prevBody.eventId).toBe(evDetail.event.id);

    const playRes = await fetch(
      `${f.url}/api/timeline/assets/${vidAsset.id}/play`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quality: 'auto' }),
      },
    );
    expect(playRes.status).toBe(200);
    const playBody = await playRes.json();
    expect(playBody.externalUrl).toContain('pt=');

    await fetch(`${f.url}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinEnabled: true }),
    });
    expect(
      (await fetch(`${f.url}/api/timeline/assets/${vidAsset.id}/stream`))
        .status,
    ).toBe(401);
    const signedStream = await fetch(playBody.externalUrl, {
      headers: { Range: 'bytes=0-3' },
    });
    expect(signedStream.status).toBe(206);
    expect(await signedStream.text()).toBe('0123');
  } finally {
    await f.close();
  }
});
