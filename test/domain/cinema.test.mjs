import { expect, test } from 'bun:test';
import {
  classifyLocalArtwork,
  extractTechTags,
  matchSubtitleToItem,
  parseCinemaName,
  parseEpisodeFile,
  parseLocalNfo,
  parseSeasonFolder,
  parseSubtitleMeta,
  pickBestHdr,
  pickBestResolution,
  validArtwork,
  validCinemaVideo,
  validSubtitle,
} from '../../server/domain/cinema.mjs';
import {
  CinemaSeriesAdapter,
  SeriesRegistry,
} from '../../server/domain/series/index.mjs';

test('file extension predicates accept cinema media, subtitles, and artwork while ignoring hidden files', () => {
  expect(validCinemaVideo('Movie.2024.mkv')).toBe(true);
  expect(validCinemaVideo('Clip.RMVB')).toBe(true);
  expect(validCinemaVideo('._Movie.mkv')).toBe(false);
  expect(validCinemaVideo('.hidden.mp4')).toBe(false);
  expect(validCinemaVideo('poster.jpg')).toBe(false);

  expect(validSubtitle('movie.chs.eng.srt')).toBe(true);
  expect(validSubtitle('movie.ass')).toBe(true);
  expect(validSubtitle('movie.sup')).toBe(true);
  expect(validSubtitle('.DS_Store')).toBe(false);
  expect(validSubtitle('movie.mkv')).toBe(false);

  expect(validArtwork('poster.jpg')).toBe(true);
  expect(validArtwork('fanart.webp')).toBe(true);
  expect(validArtwork('@eaDir')).toBe(false);
  expect(validArtwork('movie.nfo')).toBe(false);
});

test('tech tag extraction and best-resolution/HDR pickers cover all codecs and tiers', () => {
  expect(extractTechTags('Dune.2024.2160p.DoVi.HEVC.TrueHD.Atmos.mkv')).toEqual(
    {
      resolution: '4K',
      hdrTag: 'DoVi',
      videoCodecTag: 'HEVC',
      audioTag: 'Atmos',
    },
  );
  expect(extractTechTags('Film.1440p.HDR10+.x264.TrueHD.mkv')).toEqual({
    resolution: '2K',
    hdrTag: 'HDR10',
    videoCodecTag: 'H.264',
    audioTag: 'TrueHD',
  });
  expect(extractTechTags('Show.1080p.HDR.AV1.DTS-HD.mkv')).toEqual({
    resolution: '1080p',
    hdrTag: 'HDR',
    videoCodecTag: 'AV1',
    audioTag: 'DTS',
  });
  expect(extractTechTags('Clip.720p.EAC3.mkv')).toEqual({
    resolution: '720p',
    hdrTag: null,
    videoCodecTag: null,
    audioTag: 'EAC3',
  });
  expect(extractTechTags('Classic.DVDRip.AC3.avi')).toEqual({
    resolution: 'SD',
    hdrTag: null,
    videoCodecTag: null,
    audioTag: 'AC3',
  });
  expect(extractTechTags('Web.AAC.mp4')).toEqual({
    resolution: null,
    hdrTag: null,
    videoCodecTag: null,
    audioTag: 'AAC',
  });

  expect(pickBestResolution([null, '720p', '4K', '1080p'])).toBe('4K');
  expect(pickBestResolution([null, undefined])).toBeNull();
  expect(pickBestHdr([null, 'HDR', 'DoVi', 'HDR10'])).toBe('DoVi');
  expect(pickBestHdr([])).toBeNull();
});

test('parseCinemaName handles bilingual folders, ranking prefixes, 007/1917/127 protection, and dot releases', () => {
  const darkKnight = parseCinemaName(
    '004 蝙蝠侠：黑暗骑士 The Dark Knight (2008) 4K HDR',
  );
  expect(darkKnight.title).toBe('蝙蝠侠：黑暗骑士');
  expect(darkKnight.originalTitle).toBe('The Dark Knight');
  expect(darkKnight.year).toBe(2008);
  expect(darkKnight.resolution).toBe('4K');
  expect(darkKnight.hdrTag).toBe('HDR');
  expect(darkKnight.initialLetter).toBe('B');

  const django = parseCinemaName('Django Unchained 被解救的姜戈 (2012) 1080p');
  expect(django.title).toBe('被解救的姜戈');
  expect(django.originalTitle).toBe('Django Unchained');
  expect(django.year).toBe(2012);

  // Protect 007 prefix!
  const bond = parseCinemaName('007.Casino.Royale.2006.2160p.DV.HEVC');
  expect(bond.title).toBe('007 Casino Royale');
  expect(bond.year).toBe(2006);
  expect(bond.hdrTag).toBe('DoVi');

  // Protect leading year title 1917
  const war1917 = parseCinemaName('1917 (2019) 4K HDR10');
  expect(war1917.title).toBe('1917');
  expect(war1917.year).toBe(2019);

  // Protect mixed CJK + numeric title 127小时 & copy prefix 副本.
  const hours = parseCinemaName('副本.《127小时》 127 Hours [2010] [1080p]');
  expect(hours.title).toContain('127小时');
  expect(hours.originalTitle).toBe('127 Hours');
  expect(hours.year).toBe(2010);

  // Mixed numbers attached to English vs Chinese tokens + 2-char Chinese titles split cleanly
  const mixed = parseCinemaName('沙丘2 Dune Part 2 (2024)');
  expect(mixed.title).toBe('沙丘2');
  expect(mixed.originalTitle).toBe('Dune Part 2');
  expect(mixed.year).toBe(2024);

  const twoChar = parseCinemaName('龙猫 My Neighbor Totoro (1988)');
  expect(twoChar.title).toBe('龙猫');
  expect(twoChar.originalTitle).toBe('My Neighbor Totoro');
  expect(twoChar.year).toBe(1988);

  // Single stray character split keeps full context intact
  const shortMixed = parseCinemaName('X 战警 X-Men (2000)');
  expect(shortMixed.title).toBeTruthy();

  // Chinese-only and English-only names
  const zhOnly = parseCinemaName('何以中国 (2023)');
  expect(zhOnly.title).toBe('何以中国');
  expect(zhOnly.originalTitle).toBe('');
  expect(zhOnly.year).toBe(2023);

  const enOnly = parseCinemaName('Ans.d.Ecart.2015.1080p.BluRay');
  expect(enOnly.title).toBe('Ans d Ecart');
  expect(enOnly.originalTitle).toBe('');
  expect(enOnly.year).toBe(2015);

  // Leading-only 4-digit year with no other text does not turn title empty
  const bareYear = parseCinemaName('2012');
  expect(bareYear.title).toBe('2012');
  expect(bareYear.year).toBeNull();
});

test('parseSeasonFolder and parseEpisodeFile handle standard, Chinese, SE dot, air-date, and leading-number conventions', () => {
  expect(parseSeasonFolder('Specials')).toEqual({
    seasonNumber: 0,
    name: 'Specials',
    title: 'Specials',
  });
  expect(parseSeasonFolder('S00')).toEqual({
    seasonNumber: 0,
    name: 'S00',
    title: 'Specials',
  });
  expect(parseSeasonFolder('S01')).toEqual({
    seasonNumber: 1,
    name: 'S01',
    title: 'Season 1',
  });
  expect(parseSeasonFolder('Season 2 - Return')).toEqual({
    seasonNumber: 2,
    name: 'Season 2 - Return',
    title: 'S02 · Return',
  });
  expect(parseSeasonFolder('第3季')).toEqual({
    seasonNumber: 3,
    name: '第3季',
    title: 'Season 3',
  });
  expect(parseSeasonFolder('第4部 终章')).toEqual({
    seasonNumber: 4,
    name: '第4部 终章',
    title: 'S04 · 终章',
  });
  expect(parseSeasonFolder('Extras')).toBeNull();
  expect(parseSeasonFolder('.hidden')).toBeNull();

  const sxe = parseEpisodeFile('Friends.S01E05.The.Pilot.1080p.mp4');
  expect(sxe.seasonNumber).toBe(1);
  expect(sxe.episodeNumber).toBe(5);
  expect(sxe.container).toBe('mp4');
  expect(sxe.webPlayable).toBe(true);
  expect(sxe.resolution).toBe('1080p');

  const seDot = parseEpisodeFile('Friends.SE02.12.mkv');
  expect(seDot.seasonNumber).toBe(2);
  expect(seDot.episodeNumber).toBe(12);
  expect(seDot.webPlayable).toBe(false);

  const ep = parseEpisodeFile('Planet.Earth.Ep03.Jungles.2160p.HDR.mkv');
  expect(ep.episodeNumber).toBe(3);
  expect(ep.resolution).toBe('4K');

  const zhEp = parseEpisodeFile('何以中国.第08集.秦汉.2160p.mp4');
  expect(zhEp.episodeNumber).toBe(8);

  const dated = parseEpisodeFile('10-2024-08-03-Special-Talk.mp4');
  expect(dated.episodeNumber).toBe(10);
  expect(dated.airDate).toBe('2024-08-03');
});

test('parseSubtitleMeta, matchSubtitleToItem, classifyLocalArtwork, parseLocalNfo, and CinemaSeriesAdapter', () => {
  expect(parseSubtitleMeta('movie.chs.eng.srt')).toEqual({
    format: 'srt',
    lang: 'zh-en',
    isBilingual: true,
    webReady: true,
  });
  expect(parseSubtitleMeta('movie.繁英雙字.ass')).toEqual({
    format: 'ass',
    lang: 'zh-Hant-en',
    isBilingual: true,
    webReady: true,
  });
  expect(parseSubtitleMeta('movie.chs.srt')).toEqual({
    format: 'srt',
    lang: 'zh-Hans',
    isBilingual: false,
    webReady: true,
  });
  expect(parseSubtitleMeta('movie.cht.srt')).toEqual({
    format: 'srt',
    lang: 'zh-Hant',
    isBilingual: false,
    webReady: true,
  });
  expect(parseSubtitleMeta('movie.zh.vtt')).toEqual({
    format: 'vtt',
    lang: 'zh',
    isBilingual: false,
    webReady: true,
  });
  expect(parseSubtitleMeta('movie.eng.sub')).toEqual({
    format: 'vobsub',
    lang: 'en',
    isBilingual: false,
    webReady: false,
  });
  expect(parseSubtitleMeta('movie.jpn.sup')).toEqual({
    format: 'pgs',
    lang: 'ja',
    isBilingual: false,
    webReady: false,
  });

  // matchSubtitleToItem: empty, single, stem prefix, episode fallback, no match
  expect(matchSubtitleToItem('a.srt', [])).toBeNull();
  const item1 = {
    id: '1',
    stem: 'Show.S01E01.1080p',
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const item2 = {
    id: '2',
    stem: 'Show.S01E02.1080p',
    seasonNumber: 1,
    episodeNumber: 2,
  };
  expect(matchSubtitleToItem('anything.srt', [item1])).toBe(item1);
  expect(
    matchSubtitleToItem('Show.S01E02.1080p.chs.eng.srt', [item1, item2]),
  ).toBe(item2);
  expect(matchSubtitleToItem('S01E01.zh.ass', [item1, item2])).toBe(item1);
  expect(matchSubtitleToItem('unrelated.srt', [item1, item2])).toBeNull();

  // classifyLocalArtwork
  expect(classifyLocalArtwork('poster.jpg')).toBe('poster');
  expect(classifyLocalArtwork('movie-fanart.png')).toBe('backdrop');
  expect(classifyLocalArtwork('landscape.webp')).toBe('landscape');
  expect(classifyLocalArtwork('ep01-thumb.jpg')).toBe('still');
  expect(classifyLocalArtwork('random.jpg')).toBeNull();
  expect(classifyLocalArtwork('movie.mkv')).toBeNull();

  // parseLocalNfo
  expect(parseLocalNfo('plain text')).toBeNull();
  expect(parseLocalNfo('<movie></movie>')).toBeNull();
  const nfo = parseLocalNfo(`
    <movie>
      <title><![CDATA[蝙蝠侠：黑暗骑士]]></title>
      <originaltitle>The Dark &amp; Knight</originaltitle>
      <year>2008</year>
      <plot>Hero vs Joker &lt;epic&gt;</plot>
      <rating>9.0</rating>
      <genre>Action</genre>
      <genre>Crime</genre>
      <genre>Action</genre>
      <set><name>Dark Knight Collection</name></set>
      <uniqueid type="tmdb">155</uniqueid>
      <uniqueid type="imdb">tt0468569</uniqueid>
    </movie>
  `);
  expect(nfo).toEqual({
    title: '蝙蝠侠：黑暗骑士',
    originalTitle: 'The Dark & Knight',
    year: 2008,
    overview: 'Hero vs Joker <epic>',
    rating: 9,
    genres: ['Action', 'Crime'],
    collectionName: 'Dark Knight Collection',
    tmdbId: 155,
    imdbId: 'tt0468569',
  });
  const legacyNfo = parseLocalNfo(
    '<movie><title>Old</title><tmdbid>42</tmdbid><imdbid>tt0000042</imdbid><set>Box</set></movie>',
  );
  expect(legacyNfo.tmdbId).toBe(42);
  expect(legacyNfo.imdbId).toBe('tt0000042');
  expect(legacyNfo.collectionName).toBe('Box');

  // CinemaSeriesAdapter registration
  const reg = new SeriesRegistry();
  const adapter = reg.register({
    id: 'movies',
    name: 'Movies',
    domain: 'cinema',
    adapter: 'cinema',
    sources: [{ dir: 'movie', kind: 'cinema_folder', group: 'Movies' }],
  });
  expect(adapter).toBeInstanceOf(CinemaSeriesAdapter);
  expect(adapter.id).toBe('movies');
  expect(adapter.domain).toBe('cinema');
  expect(adapter.uiPreset).toBe('movie');
  expect(adapter.parsePhotoSet('x')).toBeNull();
  expect(adapter.parseVideoFile('x')).toBeNull();
});
