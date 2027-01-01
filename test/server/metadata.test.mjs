import { expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runCli } from '../../server/cli/index.mjs';
import { createApp } from '../../server/http/app.mjs';

// Minimal valid 1x1 JPEG bytes
const TINY_JPEG = Buffer.from(
  'ffd8ffe000104a46494600010101004800480000ffdb0043000302020302020303030304030304050805050404050a070706080c0a0c0c0b0a0b0b0d0e12100d0e110e0b0b1016101113141515150c0f171816141812141514ffc0000b080001000101011100ffc40014000100000000000000000000000000000009ffc40014100100000000000000000000000000000000ffda0008010100003f00d2cf20ffd9',
  'hex',
);

async function startMockTmdbServer() {
  let reqCount = 0;
  let rateLimitedOnce = false;
  const server = http.createServer((req, res) => {
    reqCount++;
    const u = new URL(req.url, 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    const apiKey = u.searchParams.get('api_key') || '';
    const validToken =
      auth === 'Bearer valid-tmdb-bearer' || apiKey === 'a0'.repeat(16);

    if (u.pathname.startsWith('/t/p/')) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(TINY_JPEG);
      return;
    }

    if (!validToken) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status_message: 'Invalid API key' }));
      return;
    }

    if (u.pathname === '/3/configuration') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          images: { secure_base_url: 'https://image.tmdb.org/t/p/' },
        }),
      );
      return;
    }

    // Trigger one 429 retry to prove backoff & Retry-After handling
    if (u.pathname === '/3/search/movie' && !rateLimitedOnce) {
      rateLimitedOnce = true;
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '0',
      });
      res.end(JSON.stringify({ status_message: 'Rate limited' }));
      return;
    }

    if (u.pathname === '/3/search/movie') {
      const q = (u.searchParams.get('query') || '').toLowerCase();
      const results = [];
      if (q.includes('dark knight') || q.includes('蝙蝠侠')) {
        results.push({
          id: 155,
          title: '蝙蝠侠：黑暗骑士',
          original_title: 'The Dark Knight',
          release_date: '2008-07-16',
          overview: '小丑降临高谭市。',
          poster_path: '/dk-en.jpg',
          vote_average: 8.5,
          vote_count: 32000,
          original_language: 'en',
        });
      } else if (q.includes('古墓丽影') || q.includes('tomb raider')) {
        results.push({
          id: 338970,
          title: '古墓丽影：源起之战',
          original_title: 'Tomb Raider',
          release_date: '2018-03-08',
          overview: '劳拉踏上探险之旅。',
          poster_path: '/tr2018.jpg',
          vote_average: 6.4,
          vote_count: 7800,
          original_language: 'en',
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ results }));
      return;
    }

    if (u.pathname === '/3/search/tv') {
      const q = (u.searchParams.get('query') || '').toLowerCase();
      const results = [];
      if (q.includes('friends') || q.includes('老友记')) {
        results.push({
          id: 1668,
          name: '老友记',
          original_name: 'Friends',
          first_air_date: '1994-09-22',
          overview: '纽约六位好友的日常。',
          poster_path: '/friends.jpg',
          vote_average: 8.4,
          vote_count: 8000,
          original_language: 'en',
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ results }));
      return;
    }

    if (u.pathname === '/3/find/tt0468569') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          movie_results: [
            {
              id: 155,
              title: '蝙蝠侠：黑暗骑士',
              original_title: 'The Dark Knight',
              release_date: '2008-07-16',
              poster_path: '/dk-zh.jpg',
              vote_average: 8.5,
              vote_count: 32000,
            },
          ],
          tv_results: [],
        }),
      );
      return;
    }

    if (u.pathname === '/3/movie/155') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 155,
          title: '蝙蝠侠：黑暗骑士',
          original_title: 'The Dark Knight',
          overview: '小丑降临高谭市。',
          tagline: 'Why so serious?',
          release_date: '2008-07-16',
          runtime: 152,
          vote_average: 8.52,
          vote_count: 32000,
          original_language: 'en',
          genres: [
            { id: 18, name: '剧情' },
            { id: 28, name: '动作' },
          ],
          belongs_to_collection: { id: 263, name: '黑暗骑士三部曲' },
          external_ids: { imdb_id: 'tt0468569' },
          credits: {
            crew: [{ job: 'Director', name: 'Christopher Nolan' }],
            cast: [
              {
                id: 1,
                name: 'Christian Bale',
                character: 'Bruce Wayne',
                profile_path: '/bale.jpg',
              },
            ],
          },
          images: {
            posters: [
              {
                iso_639_1: 'en',
                file_path: '/dk-en.jpg',
                aspect_ratio: 0.667,
                vote_count: 90,
                vote_average: 8.5,
                width: 1000,
              },
              {
                iso_639_1: 'zh',
                file_path: '/dk-zh.jpg',
                aspect_ratio: 0.667,
                vote_count: 10,
                vote_average: 8.0,
                width: 1000,
              },
            ],
            backdrops: [
              {
                iso_639_1: null,
                file_path: '/dk-bg.jpg',
                aspect_ratio: 1.778,
                vote_count: 50,
                vote_average: 8.5,
                width: 1920,
              },
            ],
          },
          translations: { translations: [] },
        }),
      );
      return;
    }

    if (u.pathname === '/3/movie/1995') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 1995,
          title: '古墓丽影',
          original_title: 'Lara Croft: Tomb Raider',
          overview: '劳拉寻找光明会三角。',
          release_date: '2001-06-11',
          runtime: 100,
          vote_average: 5.9,
          vote_count: 6100,
          original_language: 'en',
          genres: [{ id: 12, name: '冒险' }],
          external_ids: { imdb_id: 'tt0146316' },
          credits: { crew: [], cast: [] },
          poster_path: '/tr2001.jpg',
          backdrop_path: '/tr2001-bg.jpg',
          images: { posters: [], backdrops: [] },
          translations: { translations: [] },
        }),
      );
      return;
    }

    if (u.pathname === '/3/tv/1668') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 1668,
          name: '老友记',
          original_name: 'Friends',
          overview: '纽约六位好友的日常。',
          first_air_date: '1994-09-22',
          episode_run_time: [22],
          vote_average: 8.4,
          vote_count: 8000,
          original_language: 'en',
          genres: [{ id: 35, name: '喜剧' }],
          created_by: [{ name: 'David Crane' }],
          external_ids: { imdb_id: 'tt0108778' },
          credits: {
            crew: [],
            cast: [{ id: 10, name: 'Jennifer Aniston', character: 'Rachel' }],
          },
          poster_path: '/friends.jpg',
          backdrop_path: '/friends-bg.jpg',
          seasons: [
            {
              season_number: 1,
              name: '第 1 季',
              overview: '初遇中央公园咖啡馆',
              air_date: '1994-09-22',
              poster_path: '/friends-s1.jpg',
            },
          ],
          images: { posters: [], backdrops: [] },
          translations: { translations: [] },
        }),
      );
      return;
    }

    if (u.pathname === '/3/tv/1668/season/1') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          season_number: 1,
          episodes: [
            {
              episode_number: 1,
              name: '一切的开始',
              overview: '瑞秋穿着婚纱跑进咖啡馆。',
              air_date: '1994-09-22',
              runtime: 22,
              vote_average: 8.1,
              still_path: '/friends-s1e1.jpg',
            },
          ],
        }),
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status_message: 'Not found' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    getRequestCount: () => reqCount,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('Cinema TMDB enrichment, disk artwork caching, local poster fallback, Fix Match, and CLI work end-to-end', async () => {
  const tmdb = await startMockTmdbServer();
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-meta-e2e-'));
  const mediaRoot = path.join(temp, 'media');
  const cinemaRoot = path.join(temp, 'cinema');
  const dataDir = path.join(temp, 'data');

  const dkDir = path.join(
    cinemaRoot,
    'movie',
    '004 蝙蝠侠：黑暗骑士 The Dark Knight',
  );
  const trDir = path.join(
    cinemaRoot,
    'movie',
    '古墓丽影：源起之战(2001) 4K DV',
  );
  const localOnlyDir = path.join(cinemaRoot, 'movie', '剪映专业版剪辑课');
  const tvDir = path.join(cinemaRoot, 'tv', 'Friends', 'S01');
  await fs.mkdir(mediaRoot, { recursive: true });
  await fs.mkdir(dkDir, { recursive: true });
  await fs.mkdir(trDir, { recursive: true });
  await fs.mkdir(localOnlyDir, { recursive: true });
  await fs.mkdir(tvDir, { recursive: true });
  await fs.writeFile(path.join(dkDir, 'The.Dark.Knight.2008.mp4'), 'dk');
  await fs.writeFile(path.join(trDir, 'Tomb.Raider.2001.mp4'), 'tr');
  await fs.writeFile(path.join(localOnlyDir, 'Lesson01.mp4'), 'lesson');
  await fs.writeFile(path.join(localOnlyDir, 'poster.jpg'), TINY_JPEG);
  await fs.writeFile(path.join(tvDir, 'Friends.S01E01.mp4'), 'ep1');

  const server = await createApp({
    dataDir,
    mediaRoot,
    settings: { pinEnabled: false },
    metadataRatePerSec: 200,
    metadataRetryBaseMs: 5,
    bangumiEnabled: false,
    disableAutoMetadata: true,
  });

  try {
    server.folio.repo.upsertRoot({
      id: 'cine',
      name: 'Cinema',
      path: cinemaRoot,
    });
    server.folio.repo.upsertSeries({
      id: 'movies',
      name: 'Movies',
      domain: 'cinema',
      uiPreset: 'movie',
      rootId: 'cine',
      adapter: 'cinema',
      sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
    });
    server.folio.repo.upsertSeries({
      id: 'tv',
      name: 'TV',
      domain: 'cinema',
      uiPreset: 'tv',
      rootId: 'cine',
      adapter: 'cinema',
      sources: [{ dir: 'tv', kind: 'cinema_tv', group: 'TV' }],
    });
    await server.folio.refresh();

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    // 1. Local read-only poster.jpg works immediately before any TMDB token is configured
    const preMovies = await (
      await fetch(`${url}/api/series/movies/titles`)
    ).json();
    const localCourse = preMovies.items.find((t) => t.rawName.includes('剪映'));
    expect(localCourse.posterUrl).toContain('/api/cinema/artwork/');
    expect(localCourse.posterSource).toBe('local');
    const localArtRes = await fetch(`${url}${localCourse.posterUrl}`);
    expect(localArtRes.status).toBe(200);
    expect(localArtRes.headers.get('content-type')).toBe('image/jpeg');

    // 2. Test TMDB connectivity: invalid token fails fast with 401; valid Bearer & v3 key succeed
    const badTest = await fetch(`${url}/api/cinema/metadata/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tmdbToken: 'wrong-token',
        tmdbApiBase: tmdb.baseUrl,
        tmdbImageBase: tmdb.baseUrl,
      }),
    });
    expect(badTest.status).toBe(401);

    const v3Test = await fetch(`${url}/api/cinema/metadata/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tmdbToken: 'a0'.repeat(16),
        tmdbApiBase: tmdb.baseUrl,
        tmdbImageBase: tmdb.baseUrl,
      }),
    });
    expect(v3Test.status).toBe(200);
    expect((await v3Test.json()).authMode).toBe('api_key');

    // 3. Save settings -> token stays masked in GET /api/settings
    const saved = await (
      await fetch(`${url}/api/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tmdbToken: 'valid-tmdb-bearer',
          tmdbApiBase: tmdb.baseUrl,
          tmdbImageBase: tmdb.baseUrl,
          tmdbAutoScrape: true,
        }),
      })
    ).json();
    expect(saved.tmdbToken).toBe('');
    expect(saved.tmdbTokenConfigured).toBe(true);
    expect(saved.tmdbTokenMask).toBe('vali…arer');

    // 4. Trigger batch scrape across movies + tv
    const startRes = await (
      await fetch(`${url}/api/cinema/metadata/scrape`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'missing' }),
      })
    ).json();
    expect(startRes.started).toBe(true);
    await server.folio.metadata.waitForBatch();

    const status = await (
      await fetch(`${url}/api/cinema/metadata/status`)
    ).json();
    expect(status.summary.matched).toBe(2); // Dark Knight + Friends
    expect(status.summary.needsReview).toBe(1); // Tomb Raider 2001 vs 2018 conflict!
    expect(status.summary.unmatched).toBe(1); // Jianying tutorial!
    expect(status.cache.files).toBeGreaterThanOrEqual(5); // 2 posters + 2 backdrops + 1 season poster + 1 ep still

    // 5. Verify Dark Knight enriched metadata + immutable disk-cached poster & backdrop
    const moviesAfter = await (
      await fetch(`${url}/api/series/movies/titles?sort=rating`)
    ).json();
    const dk = moviesAfter.items.find((t) => t.tmdbId === 155);
    expect(dk.title).toBe('蝙蝠侠：黑暗骑士');
    expect(dk.rating).toBe(8.5);
    expect(dk.posterSource).toBe('tmdb');
    expect(dk.backdropUrl).toContain('/api/cinema/artwork/');

    const posterRes = await fetch(`${url}${dk.posterUrl}`);
    expect(posterRes.status).toBe(200);
    expect(posterRes.headers.get('cache-control')).toContain('immutable');
    const posterBuf = Buffer.from(await posterRes.arrayBuffer());
    expect(posterBuf.equals(TINY_JPEG)).toBe(true);

    // 6. Verify Friends TV show hydrated season + episode name, overview & stillUrl!
    const tvList = await (await fetch(`${url}/api/series/tv/titles`)).json();
    const friendsDetail = await (
      await fetch(`${url}/api/titles/${tvList.items[0].id}`)
    ).json();
    expect(friendsDetail.title.title).toBe('老友记');
    expect(friendsDetail.seasons[0].posterUrl).toContain(
      '/api/cinema/artwork/',
    );
    expect(friendsDetail.items[0].episodeName).toBe('一切的开始');
    expect(friendsDetail.items[0].stillUrl).toContain('/api/cinema/artwork/');

    // 7. Verify clear-cache + lazy transparent re-fetch on GET /api/cinema/artwork/:id!
    const cleared = await (
      await fetch(`${url}/api/cinema/metadata/clear-cache`, { method: 'POST' })
    ).json();
    expect(cleared.cache.files).toBe(0);
    const refetched = await fetch(`${url}${dk.posterUrl}`);
    expect(refetched.status).toBe(200);
    expect((await server.folio.metadata.artworkCache.stats()).files).toBe(1);

    // 8. Verify Fix Match flow on conflicted Tomb Raider (needs_review -> manual match -> lock -> unmatch -> unlock)
    const tr = moviesAfter.items.find((t) => t.matchStatus === 'needs_review');
    expect(tr).toBeTruthy();
    const trDetail = await (await fetch(`${url}/api/titles/${tr.id}`)).json();
    expect(trDetail.title.candidates.length).toBeGreaterThanOrEqual(1);
    expect(trDetail.title.candidates[0].yearConflict).toBe(true);

    // Live search with direct IMDb ID and direct TMDB URL
    const imdbSearch = await (
      await fetch(`${url}/api/cinema/metadata/search?q=tt0468569`)
    ).json();
    expect(imdbSearch.items[0].tmdbId).toBe(155);
    const tmdbUrlSearch = await (
      await fetch(
        `${url}/api/cinema/metadata/search?q=${encodeURIComponent('https://www.themoviedb.org/movie/1995')}`,
      )
    ).json();
    expect(tmdbUrlSearch.items[0].tmdbId).toBe(1995);

    // Apply manual Fix Match -> binds #1995 (2001) and locks metadata!
    const fixed = await (
      await fetch(`${url}/api/cinema/titles/${tr.id}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tmdbId: 1995, mediaType: 'movie' }),
      })
    ).json();
    expect(fixed.title.tmdbId).toBe(1995);
    expect(fixed.title.year).toBe(2001);
    expect(fixed.title.matchStatus).toBe('manual');
    expect(fixed.title.metadataLocked).toBe(true);

    // Unmatch + Unlock via match endpoint
    const unmarked = await (
      await fetch(`${url}/api/cinema/titles/${tr.id}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unmatch' }),
      })
    ).json();
    expect(unmarked.title.matchStatus).toBe('unmatched');
    expect(unmarked.title.metadataLocked).toBe(true);

    const unlocked = await (
      await fetch(`${url}/api/cinema/titles/${tr.id}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlock' }),
      })
    ).json();
    expect(unlocked.title.matchStatus).toBe('pending');
    expect(unlocked.title.metadataLocked).toBe(false);

    // 9. CLI metadata commands work against live WAL SQLite DB!
    const run = async (args) => {
      let out = '';
      let err = '';
      const code = await runCli(['--data-dir', dataDir, '--json', ...args], {
        stdout: (s) => {
          out += s;
        },
        stderr: (s) => {
          err += s;
        },
        metadataRatePerSec: 200,
        metadataRetryBaseMs: 5,
        bangumiEnabled: false,
      });
      return { code, json: out ? JSON.parse(out) : null, err };
    };

    const cliStatus = await run(['metadata', 'status']);
    expect(cliStatus.code).toBe(0);
    expect(cliStatus.json.configured).toBe(true);

    const cliTest = await run(['metadata', 'test']);
    expect(cliTest.code).toBe(0);
    expect(cliTest.json.ok).toBe(true);

    const cliMatch = await run([
      'metadata',
      'match',
      tr.id,
      '--tmdb',
      '1995',
      '--type',
      'movie',
    ]);
    expect(cliMatch.code).toBe(0);
    expect(cliMatch.json.title.tmdbId).toBe(1995);

    const cliReview = await run(['metadata', 'review']);
    expect(cliReview.code).toBe(0);
    expect(cliReview.json.total).toBe(0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await tmdb.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
