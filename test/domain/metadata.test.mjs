import { expect, test } from 'bun:test';
import {
  DEFAULT_TMDB_API_BASE,
  DEFAULT_TMDB_IMAGE_BASE,
  METADATA_FRESH_RELEASE_SWR_MS,
  METADATA_SWR_MS,
  artworkCacheHash,
  artworkCacheRelPath,
  buildTmdbImageUrl,
  classifyMatchCandidates,
  computeMetadataExpiry,
  extractExplicitIds,
  isMetadataStale,
  isTmdbV3ApiKey,
  jaroWinkler,
  maskSecretToken,
  normLevenshtein,
  normalizeBaseUrl,
  normalizeTitleForMatch,
  normalizeTmdbDetail,
  parseDirectMatchInput,
  parseMediaQuery,
  pickBestTmdbBackdrop,
  pickBestTmdbPoster,
  resolveLocalizedDetail,
  scoreTmdbCandidate,
  stripLeadingArticle,
  titleSimilarity,
  tokenBigramDice,
} from '../../server/domain/metadata.mjs';

test('parseMediaQuery accurately parses real NAS bilingual, fansub, bracket, year, and non-TMDB titles', () => {
  // Leading fansub bracket
  const eva = parseMediaQuery({
    rawName:
      '[Sakurato] シン・エヴァンゲリオン劇場版：│▌ [HEVC-10bit 1920x816@60FPS AAC][CHS&CHT&JPN]',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(eva.zhTitle).toContain('シン・エヴァンゲリオン劇場版');
  expect(eva.enTitle).toBe('');

  // Leading bracketed Chinese title + English dots
  const blood = parseMediaQuery({
    rawName: '[血色黑金].There.Will.Be.Blood.720p.Bluray.x264-SEPTiC',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(blood.zhTitle).toBe('血色黑金');
  expect(blood.enTitle).toBe('There Will Be Blood');

  // Quoted Chinese + parenthesized English
  const tf3 = parseMediaQuery({
    rawName:
      '《变形金刚3：月黑之时》(Transformers Dark Of The Moon)人人影视出品中英双语字幕[HR-HDTV,RMVB,720P,1080P,掌上设备]',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(tf3.zhTitle).toBe('变形金刚3：月黑之时');
  expect(tf3.enTitle).toBe('Transformers Dark Of The Moon');

  // Leading year before bracketed Chinese title
  const farewell = parseMediaQuery({
    rawName: '1993 [霸王别姬(完整版) 国语中字 BluRay1080P',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(farewell.year).toBe(1993);
  expect(farewell.zhTitle).toContain('霸王别姬');

  // Tech cutoff at index 0 after year does not swallow Chinese tech words into zhTitle
  const oscars = parseMediaQuery({
    rawName:
      'The.90th.Annual.Academy.Awards.2018.中文字幕.HDTVrip.720P-人人影视',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(oscars.year).toBe(2018);
  expect(oscars.enTitle).toBe('The 90th Annual Academy Awards');
  expect(oscars.zhTitle).toBe('');

  // Year sandwiched between English and Chinese + 007 protection
  const bond = parseMediaQuery({
    rawName:
      '007.Casino.Royale.1967.007外传之皇家夜总会.双语字幕.HR-HDTV.AC3.1024X576.X264',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(bond.year).toBe(1967);
  expect(bond.enTitle).toBe('007 Casino Royale');
  expect(bond.zhTitle).toBe('007外传之皇家夜总会');
  expect(bond.altTitles).toContain('Casino Royale');

  // French release with language hint
  const fr = parseMediaQuery({
    rawName: 'Ans.d.Ecart.2013.FRENCH.720p.BluRay.x264.-.ULSHD',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(fr.year).toBe(2013);
  expect(fr.langHint).toBe('fr');
  expect(fr.enTitle).toBe('Ans d Ecart');

  // Ranking prefix 004 stripped; 127小时 preserved; sequel part extracted
  const dk = parseMediaQuery({
    rawName: '004 蝙蝠侠：黑暗骑士 The Dark Knight',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(dk.zhTitle).toBe('蝙蝠侠：黑暗骑士');
  expect(dk.enTitle).toBe('The Dark Knight');
  expect(dk.altTitles).toContain('蝙蝠侠');

  const lotr = parseMediaQuery({
    rawName: '指环王1 60FPS',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(lotr.zhTitle).toBe('指环王1');
  expect(lotr.partInfo).toEqual({ base: '指环王', part: 1 });
  expect(lotr.altTitles).toContain('指环王');

  const lotrZh = parseMediaQuery({
    rawName: '哈利波特第二部',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(lotrZh.partInfo).toEqual({ base: '哈利波特', part: 2 });

  // Children & education 2-digit list prefixes + season stripping + media type routing
  const bears = parseMediaQuery({
    rawName: '05、熊熊乐园第1季.52集',
    uiPreset: 'children',
    kind: 'collection',
    itemCount: 52,
  });
  expect(bears.zhTitle).toBe('熊熊乐园第1季');
  expect(bears.altTitles).toContain('熊熊乐园');
  expect(bears.mediaTypes).toEqual(['tv', 'movie']);

  const doc = parseMediaQuery({
    rawName: '28.世界自然奇观',
    uiPreset: 'education',
    kind: 'movie',
    itemCount: 1,
  });
  expect(doc.zhTitle).toBe('世界自然奇观');
  expect(doc.mediaTypes).toEqual(['movie', 'tv']);

  // Romaji J-drama
  const romaji = parseMediaQuery({
    rawName: 'Takane no Hana',
    uiPreset: 'tv',
    kind: 'show',
    seasonCount: 1,
    itemCount: 10,
  });
  expect(romaji.isLikelyRomaji).toBe(true);
  expect(romaji.mediaTypes).toEqual(['tv', 'movie']);

  // Non-TMDB content guard
  const course = parseMediaQuery({
    rawName: '剪映专业版剪辑课',
    uiPreset: 'education',
    kind: 'collection',
    itemCount: 20,
  });
  expect(course.nonTmdbScore).toBeGreaterThanOrEqual(0.7);

  const demo = parseMediaQuery({
    rawName: '4K Stunning Aurora Borealis from Space in Ultra-High Definition',
    uiPreset: 'movie',
    kind: 'movie',
  });
  expect(demo.nonTmdbScore).toBeGreaterThanOrEqual(0.7);

  // Explicit IDs from folder tag or row
  expect(extractExplicitIds('The Dark Knight {tmdb-155} [tt0468569]')).toEqual({
    tmdbId: 155,
    imdbId: 'tt0468569',
  });
  expect(
    extractExplicitIds('Plain', { tmdbId: 42, imdbId: 'tt0000042' }),
  ).toEqual({
    tmdbId: 42,
    imdbId: 'tt0000042',
  });
});

test('similarity, scoring, year conflict guard, and match classification handle real corpus cases', () => {
  expect(normalizeTitleForMatch('WALL·E: 机器人总动员')).toBe(
    'wall e 机器人总动员',
  );
  expect(stripLeadingArticle('the dark knight')).toBe('dark knight');
  expect(jaroWinkler('', '')).toBe(1);
  expect(jaroWinkler('abc', '')).toBe(0);
  expect(jaroWinkler('dark knight', 'dark knight')).toBe(1);
  expect(normLevenshtein('', '')).toBe(1);
  expect(normLevenshtein('abc', '')).toBe(0);
  expect(tokenBigramDice('蝙蝠侠黑暗骑士', '蝙蝠侠：黑暗骑士')).toBeGreaterThan(
    0.7,
  );
  expect(
    titleSimilarity('Ans d Ecart', "20 ans d'écart"),
  ).toBeGreaterThanOrEqual(0.84);
  expect(titleSimilarity('The Dark Knight', 'Dark Knight')).toBe(1);

  // Bilingual cross-verification hits high confidence without year
  const dkQuery = parseMediaQuery({
    rawName: '004 蝙蝠侠：黑暗骑士 The Dark Knight',
    uiPreset: 'movie',
    kind: 'movie',
  });
  const dkScored = scoreTmdbCandidate(dkQuery, {
    id: 155,
    title: '蝙蝠侠：黑暗骑士',
    original_title: 'The Dark Knight',
    release_date: '2008-07-16',
    vote_count: 32000,
    vote_average: 8.5,
    poster_path: '/dk.jpg',
  });
  expect(dkScored.score).toBeGreaterThanOrEqual(0.95);
  expect(classifyMatchCandidates([dkScored], dkQuery).status).toBe('matched');

  // Tomb Raider (2001) vs 2018 reboot -> hard year conflict forces needs_review!
  const trQuery = parseMediaQuery({
    rawName: '古墓丽影：源起之战(2001) 4K DV',
    uiPreset: 'movie',
    kind: 'movie',
  });
  const tr2018 = scoreTmdbCandidate(trQuery, {
    id: 338970,
    title: '古墓丽影：源起之战',
    original_title: 'Tomb Raider',
    release_date: '2018-03-08',
    vote_count: 7800,
  });
  expect(tr2018.yearConflict).toBe(true);
  expect(tr2018.score).toBeLessThanOrEqual(0.74);
  expect(tr2018.conflictNote).toContain('2001');
  expect(classifyMatchCandidates([tr2018], trQuery).status).toBe(
    'needs_review',
  );

  // Festival vs theatrical ±1 year tolerance succeeds cleanly
  const plusOne = scoreTmdbCandidate(
    parseMediaQuery({ rawName: 'Parasite (2018)', uiPreset: 'movie' }),
    {
      id: 496243,
      title: '寄生虫',
      original_title: 'Parasite',
      release_date: '2019-05-30',
      vote_count: 18000,
    },
  );
  expect(plusOne.yearDelta).toBe(1);
  expect(plusOne.yearConflict).toBe(false);
  expect(plusOne.score).toBeGreaterThanOrEqual(0.88);

  // French langHint + year exact match resolves truncated "Ans d Ecart"
  const frQuery = parseMediaQuery({
    rawName: 'Ans.d.Ecart.2013.FRENCH.720p.BluRay.x264.-.ULSHD',
    uiPreset: 'movie',
  });
  const frCand = scoreTmdbCandidate(frQuery, {
    id: 175574,
    title: '20岁差距',
    original_title: "20 ans d'écart",
    release_date: '2013-03-06',
    original_language: 'fr',
    vote_count: 900,
  });
  expect(frCand.score).toBeGreaterThanOrEqual(0.9);

  // Education & children genre bonuses + non-TMDB rejection + ambiguous tie
  const eduQuery = parseMediaQuery({
    rawName: '蓝色星球',
    uiPreset: 'education',
    kind: 'collection',
    itemCount: 8,
  });
  const eduCand = scoreTmdbCandidate(eduQuery, {
    id: 100,
    media_type: 'tv',
    name: '蓝色星球',
    original_name: 'The Blue Planet',
    first_air_date: '2001-09-12',
    genre_ids: [99],
    vote_count: 400,
  });
  expect(eduCand.score).toBeGreaterThanOrEqual(0.88);

  const courseQuery = parseMediaQuery({
    rawName: '格林童话故事合集 (动画版)',
    uiPreset: 'children',
    kind: 'collection',
    itemCount: 200,
  });
  const grimmFalse = scoreTmdbCandidate(courseQuery, {
    id: 39351,
    media_type: 'tv',
    name: '格林',
    original_name: 'Grimm',
    first_air_date: '2011-10-28',
    genre_ids: [18],
    vote_count: 3000,
  });
  expect(classifyMatchCandidates([grimmFalse], courseQuery).status).toBe(
    'unmatched',
  );

  // Empty & ambiguous candidates
  expect(classifyMatchCandidates([], dkQuery).status).toBe('unmatched');
  const ambigQuery = parseMediaQuery({
    rawName: 'Suspiria',
    uiPreset: 'movie',
  });
  const c1 = scoreTmdbCandidate(ambigQuery, {
    id: 1,
    title: 'Suspiria',
    original_title: 'Suspiria',
    release_date: '1977-02-01',
    vote_count: 20,
  });
  const c2 = scoreTmdbCandidate(ambigQuery, {
    id: 2,
    title: 'Suspiria',
    original_title: 'Suspiria',
    release_date: '2018-10-26',
    vote_count: 20,
  });
  expect(classifyMatchCandidates([c1, c2], ambigQuery).status).toBe(
    'needs_review',
  );
});

test('parseDirectMatchInput, TMDB detail localization, artwork picking, and helpers work', () => {
  expect(parseDirectMatchInput('')).toEqual({ kind: 'empty' });
  expect(
    parseDirectMatchInput(
      'https://www.themoviedb.org/movie/155-the-dark-knight',
    ),
  ).toEqual({ kind: 'tmdb', mediaType: 'movie', tmdbId: 155 });
  expect(parseDirectMatchInput('tv/1399')).toEqual({
    kind: 'tmdb',
    mediaType: 'tv',
    tmdbId: 1399,
  });
  expect(parseDirectMatchInput('tmdb:155')).toEqual({
    kind: 'tmdb',
    mediaType: null,
    tmdbId: 155,
  });
  expect(parseDirectMatchInput('tmdb:tv:1668')).toEqual({
    kind: 'tmdb',
    mediaType: 'tv',
    tmdbId: 1668,
  });
  expect(parseDirectMatchInput('tt0468569')).toEqual({
    kind: 'imdb',
    imdbId: 'tt0468569',
  });
  expect(parseDirectMatchInput('Django Unchained (2012)')).toEqual({
    kind: 'search',
    query: 'Django Unchained',
    year: 2012,
  });

  // Translation fallback zh-CN -> zh-TW -> en-US + artwork bucket priorities
  const detail = {
    id: 155,
    title: 'The Dark Knight',
    original_title: 'The Dark Knight',
    overview: '',
    tagline: '',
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
      crew: [
        { job: 'Director', name: 'Christopher Nolan' },
        { job: 'Producer', name: 'Emma Thomas' },
      ],
      cast: [
        {
          id: 1,
          name: 'Christian Bale',
          character: 'Bruce Wayne',
          profile_path: '/bale.jpg',
        },
      ],
    },
    translations: {
      translations: [
        {
          iso_639_1: 'zh',
          iso_3166_1: 'CN',
          data: {
            title: '蝙蝠侠：黑暗骑士',
            overview: '',
            tagline: '欢迎来到混乱的世界',
          },
        },
        {
          iso_639_1: 'zh',
          iso_3166_1: 'TW',
          data: { title: '黑暗騎士', overview: '高譚市面臨小丑威脅。' },
        },
      ],
    },
    images: {
      posters: [
        {
          iso_639_1: 'en',
          file_path: '/en-top.jpg',
          aspect_ratio: 0.667,
          vote_count: 99,
          vote_average: 9.0,
          width: 1000,
        },
        {
          iso_639_1: 'zh',
          file_path: '/zh-poster.jpg',
          aspect_ratio: 0.667,
          vote_count: 5,
          vote_average: 7.0,
          width: 1000,
        },
      ],
      backdrops: [
        {
          iso_639_1: 'en',
          file_path: '/en-bd.jpg',
          aspect_ratio: 1.778,
          vote_count: 99,
          vote_average: 9.0,
          width: 1920,
        },
        {
          iso_639_1: null,
          file_path: '/clean-bd.jpg',
          aspect_ratio: 1.778,
          vote_count: 10,
          vote_average: 8.0,
          width: 1920,
        },
      ],
    },
  };

  expect(resolveLocalizedDetail(detail)).toEqual({
    title: '蝙蝠侠：黑暗骑士',
    originalTitle: 'The Dark Knight',
    overview: '高譚市面臨小丑威脅。',
    tagline: '欢迎来到混乱的世界',
  });
  expect(pickBestTmdbPoster(detail)).toBe('/zh-poster.jpg');
  expect(pickBestTmdbBackdrop(detail)).toBe('/clean-bd.jpg');

  const normalized = normalizeTmdbDetail(detail, 'movie');
  expect(normalized.tmdbId).toBe(155);
  expect(normalized.imdbId).toBe('tt0468569');
  expect(normalized.year).toBe(2008);
  expect(normalized.runtimeMin).toBe(152);
  expect(normalized.rating).toBe(8.5);
  expect(normalized.directors).toEqual(['Christopher Nolan']);
  expect(normalized.collectionName).toBe('黑暗骑士三部曲');
  expect(normalized.posterPath).toBe('/zh-poster.jpg');
  expect(normalized.backdropPath).toBe('/clean-bd.jpg');

  // Helper utilities
  expect(
    normalizeBaseUrl('https://tmdb.example.com/', DEFAULT_TMDB_API_BASE),
  ).toBe('https://tmdb.example.com');
  expect(normalizeBaseUrl('ftp://invalid', DEFAULT_TMDB_API_BASE)).toBe(
    DEFAULT_TMDB_API_BASE,
  );
  expect(maskSecretToken('')).toBe('');
  expect(maskSecretToken('123456')).toBe('12***');
  expect(maskSecretToken('eyJhbGciOiJIUzI1NiJ9.abcdef')).toBe('eyJh…cdef');
  expect(isTmdbV3ApiKey('0123456789abcdef0123456789abcdef')).toBe(true);
  expect(isTmdbV3ApiKey('eyJhbGciOiJIUzI1NiJ9.jwt')).toBe(false);

  const hash = artworkCacheHash('/zh-poster.jpg');
  expect(hash).toHaveLength(32);
  expect(artworkCacheRelPath('w500', '/zh-poster.jpg')).toBe(
    `w500/${hash.slice(0, 2)}/${hash}.jpg`,
  );
  expect(
    buildTmdbImageUrl(DEFAULT_TMDB_IMAGE_BASE, 'w500', '/zh-poster.jpg'),
  ).toBe('https://image.tmdb.org/t/p/w500/zh-poster.jpg');
  expect(buildTmdbImageUrl(DEFAULT_TMDB_IMAGE_BASE, 'w500', '')).toBeNull();

  const now = Date.parse('2027-01-01T00:00:00Z');
  expect(computeMetadataExpiry('2026-12-20', now)).toBe(
    now + METADATA_FRESH_RELEASE_SWR_MS,
  );
  expect(computeMetadataExpiry('2008-07-16', now)).toBe(now + METADATA_SWR_MS);
  expect(
    isMetadataStale({ metadataLocked: true, metadataExpiresAt: 0 }, now),
  ).toBe(false);
  expect(
    isMetadataStale({ metadataLocked: false, metadataExpiresAt: now - 1 }, now),
  ).toBe(true);
  expect(
    isMetadataStale(
      { metadataLocked: false, metadataExpiresAt: now + 1000 },
      now,
    ),
  ).toBe(false);
});
