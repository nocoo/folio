import crypto from 'node:crypto';
import { parseCinemaName } from './cinema.mjs';

export const DEFAULT_TMDB_API_BASE = 'https://api.themoviedb.org';
export const DEFAULT_TMDB_IMAGE_BASE = 'https://image.tmdb.org';
export const ARTWORK_SIZES = Object.freeze({
  poster: 'w500',
  backdrop: 'w1280',
  still: 'w300',
});

export const VALID_MATCH_STATUSES = Object.freeze([
  'pending',
  'matched',
  'needs_review',
  'unmatched',
  'manual',
]);

export const METADATA_SWR_MS = 90 * 24 * 60 * 60 * 1000;
export const METADATA_FRESH_RELEASE_SWR_MS = 14 * 24 * 60 * 60 * 1000;
export const QUERY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const CJK_CHAR_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const LATIN_CHAR_RE = /[A-Za-z]/;

const LANG_HINTS = [
  { re: /(?:^|[\s._\-([【])french(?:$|[\s._\-)\]】])/iu, lang: 'fr' },
  { re: /(?:^|[\s._\-([【])german(?:$|[\s._\-)\]】])/iu, lang: 'de' },
  { re: /(?:^|[\s._\-([【])japanese(?:$|[\s._\-)\]】])/iu, lang: 'ja' },
  { re: /(?:^|[\s._\-([【])korean(?:$|[\s._\-)\]】])/iu, lang: 'ko' },
  { re: /(?:^|[\s._\-([【])spanish(?:$|[\s._\-)\]】])/iu, lang: 'es' },
  { re: /(?:^|[\s._\-([【])italian(?:$|[\s._\-)\]】])/iu, lang: 'it' },
  { re: /(?:^|[\s._\-([【])russian(?:$|[\s._\-)\]】])/iu, lang: 'ru' },
  {
    re: /(?:^|[\s._\-([【])(?:chinese|mandarin|cantonese)(?:$|[\s._\-)\]】])/iu,
    lang: 'zh',
  },
];

const NON_TMDB_PATTERNS = [
  /(?:剪辑课|教程|教学|入门到精通|实战课|培训|公开课|讲座|网课)/u,
  /(?:故事合集|儿歌合集|精选合集|全系列合集|系列大电影\d+部)/u,
  /(?:木鱼水心|UP主|B站|频道合集|科普动画全系列)/iu,
  /(?:stunning\s+.*\s+ultra-high\s+definition|4k\s+demo|hdr\s+demo|dolby\s+atmos\s+demo)/iu,
];

const CHINESE_NUMERALS = Object.freeze({
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
});

export function normalizeBaseUrl(raw, fallback) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    return trimmed.replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

export function maskSecretToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  if (raw.length <= 8) return `${raw.slice(0, 2)}***`;
  return `${raw.slice(0, 4)}…${raw.slice(-4)}`;
}

export function isTmdbV3ApiKey(token) {
  return /^[a-f0-9]{32}$/i.test(String(token || '').trim());
}

export function normalizeTitleForMatch(str) {
  return String(str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/[《》「」『』【】[\]()（）:：·•・—–\-_,.;!?'"“”‘’/\\|│▌]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripLeadingArticle(normalized) {
  return String(normalized || '')
    .replace(/^(?:the|a|an|le|la|les|l|der|die|das)\s+/i, '')
    .trim();
}

export function jaroWinkler(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  const s1 = Array.from(a);
  const s2 = Array.from(b);
  const len1 = s1.length;
  const len2 = s2.length;
  const matchDist = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);

  const m1 = new Array(len1).fill(false);
  const m2 = new Array(len2).fill(false);
  let matches = 0;

  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, len2);
    for (let j = start; j < end; j++) {
      if (m2[j] || s1[i] !== s2[j]) continue;
      m1[i] = true;
      m2[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) t++;
    k++;
  }
  t /= 2;

  const jaro = (matches / len1 + matches / len2 + (matches - t) / matches) / 3;
  let prefix = 0;
  const maxPrefix = Math.min(4, len1, len2);
  while (prefix < maxPrefix && s1[prefix] === s2[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function normLevenshtein(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  const s1 = Array.from(a);
  const s2 = Array.from(b);
  const m = s1.length;
  const n = s2.length;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return 1 - prev[n] / Math.max(m, n);
}

function charBigrams(str) {
  const compact = Array.from(str.replace(/\s+/g, ''));
  if (compact.length <= 1) return compact;
  const grams = [];
  for (let i = 0; i < compact.length - 1; i++) {
    grams.push(compact[i] + compact[i + 1]);
  }
  return grams;
}

export function tokenBigramDice(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  const isCjk = CJK_CHAR_RE.test(a) || CJK_CHAR_RE.test(b);
  const listA = isCjk ? charBigrams(a) : a.split(/\s+/).filter(Boolean);
  const listB = isCjk ? charBigrams(b) : b.split(/\s+/).filter(Boolean);
  if (!listA.length || !listB.length) return 0;

  const counts = new Map();
  for (const tok of listA) counts.set(tok, (counts.get(tok) || 0) + 1);
  let overlap = 0;
  for (const tok of listB) {
    const c = counts.get(tok) || 0;
    if (c > 0) {
      overlap++;
      counts.set(tok, c - 1);
    }
  }
  return (2 * overlap) / (listA.length + listB.length);
}

export function titleSimilarity(rawA, rawB) {
  const a = normalizeTitleForMatch(rawA);
  const b = normalizeTitleForMatch(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const calc = (x, y) => {
    if (!x || !y) return 0;
    if (x === y) return 1;
    const base =
      0.5 * jaroWinkler(x, y) +
      0.3 * normLevenshtein(x, y) +
      0.2 * tokenBigramDice(x, y);
    // Boost clean suffix/substring match (e.g., "ans d ecart" inside "20 ans d ecart")
    if (x.length >= 6 && y.endsWith(` ${x}`)) {
      return Math.max(base, 0.86);
    }
    if (y.length >= 6 && x.endsWith(` ${y}`)) {
      return Math.max(base, 0.86);
    }
    return base;
  };

  let best = calc(a, b);
  const aNoArt = stripLeadingArticle(a);
  const bNoArt = stripLeadingArticle(b);
  if (aNoArt !== a || bNoArt !== b) {
    best = Math.max(best, calc(aNoArt, bNoArt));
  }
  return Math.min(1, best);
}

export function extractExplicitIds(rawName, row = null) {
  const text = String(rawName || '');
  let tmdbId = row?.tmdbId ? Number(row.tmdbId) : null;
  let imdbId = row?.imdbId ? String(row.imdbId) : null;

  if (!tmdbId) {
    const m = /(?:\{|\[|\b)tmdb(?:id)?[-=:]\s*(\d{1,9})(?:\}|\]|\b)/i.exec(
      text,
    );
    if (m) tmdbId = Number(m[1]);
  }
  if (!imdbId) {
    const m = /(?:\{|\[|\b)(?:imdb[-=:]\s*)?(tt\d{7,9})(?:\}|\]|\b)/i.exec(
      text,
    );
    if (m) imdbId = m[1].toLowerCase();
  }
  return { tmdbId: tmdbId || null, imdbId: imdbId || null };
}

export function parseDirectMatchInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { kind: 'empty' };

  // TMDB URL: https://www.themoviedb.org/movie/155-the-dark-knight or /tv/1399
  const urlMatch =
    /themoviedb\.org\/(movie|tv)\/(\d+)(?:[-/?#]|$)/i.exec(raw) ||
    /^(movie|tv)\/(\d+)$/i.exec(raw);
  if (urlMatch) {
    return {
      kind: 'tmdb',
      mediaType: urlMatch[1].toLowerCase(),
      tmdbId: Number(urlMatch[2]),
    };
  }

  // Explicit tmdb:155 or tmdb:tv:1399 or tmdb-155
  const tmdbTag = /^(?:tmdb(?:id)?[:=-])(?:(movie|tv)[:/])?(\d+)$/i.exec(raw);
  if (tmdbTag) {
    return {
      kind: 'tmdb',
      mediaType: tmdbTag[1] ? tmdbTag[1].toLowerCase() : null,
      tmdbId: Number(tmdbTag[2]),
    };
  }

  // IMDb ID: tt0468569 or imdb:tt0468569
  const imdbTag = /^(?:imdb[:=-])?(tt\d{7,9})$/i.exec(raw);
  if (imdbTag) {
    return { kind: 'imdb', imdbId: imdbTag[1].toLowerCase() };
  }

  // Plain search query with optional trailing year "(2012)" or " 2012"
  let query = raw;
  let year = null;
  const parenYear = /^(.*?)\s*[(（[](19\d{2}|20\d{2})[)）\]]\s*$/.exec(raw);
  if (parenYear && parenYear[1].trim()) {
    query = parenYear[1].trim();
    year = Number(parenYear[2]);
  }
  return { kind: 'search', query, year };
}

function detectNonTmdbScore(rawName) {
  const raw = String(rawName || '');
  let score = 0;
  for (const re of NON_TMDB_PATTERNS) {
    if (re.test(raw)) score = Math.max(score, 0.85);
  }
  return score;
}

function extractPartInfo(title) {
  const trimmed = String(title || '').trim();
  const numHit = /^(.+?[\u3400-\u9fff])\s*([1-9])$/u.exec(trimmed);
  if (numHit && numHit[1].length >= 2) {
    return { base: numHit[1].trim(), part: Number(numHit[2]) };
  }
  const zhHit = /^(.+?[\u3400-\u9fff])第?([一二三四五六七八九十])部?$/u.exec(
    trimmed,
  );
  if (zhHit && zhHit[1].length >= 2 && CHINESE_NUMERALS[zhHit[2]]) {
    return { base: zhHit[1].trim(), part: CHINESE_NUMERALS[zhHit[2]] };
  }
  return null;
}

function extractSeasonSuffix(zhTitle) {
  return String(zhTitle || '')
    .replace(/\s*第\s*\d+\s*季\s*$/u, '')
    .replace(/\s*[(（]\d+[)）]\s*$/u, '')
    .trim();
}

export function parseMediaQuery(titleRow) {
  const rawName = String(titleRow?.rawName || titleRow?.title || '').trim();
  const parsed = parseCinemaName(rawName);
  const explicitIds = extractExplicitIds(rawName, titleRow);

  // Extract language hint from raw release tags (e.g. FRENCH, JAPANESE)
  let langHint = null;
  for (const h of LANG_HINTS) {
    if (h.re.test(rawName)) {
      langHint = h.lang;
      break;
    }
  }

  let zhTitle = '';
  let enTitle = '';
  if (CJK_CHAR_RE.test(parsed.title)) {
    zhTitle = parsed.title;
    enTitle = parsed.originalTitle || '';
  } else {
    enTitle = parsed.title;
    zhTitle = CJK_CHAR_RE.test(parsed.originalTitle)
      ? parsed.originalTitle
      : '';
  }

  // Strip trailing scene release group from pure English title if present (e.g. "Movie-GROUP")
  if (enTitle && /\s/.test(enTitle)) {
    enTitle = enTitle.replace(/-[A-Za-z0-9]{2,12}$/, '').trim();
  }

  const altTitles = [];
  const addAlt = (val) => {
    const clean = String(val || '').trim();
    if (
      clean.length >= 2 &&
      clean !== zhTitle &&
      clean !== enTitle &&
      !altTitles.includes(clean)
    ) {
      altTitles.push(clean);
    }
  };

  if (enTitle && /^007\s+/i.test(enTitle)) {
    addAlt(enTitle.replace(/^007\s+/i, ''));
  }
  if (zhTitle) {
    // Split colon / middle-dot subtitle (e.g., "古墓丽影：源起之战" -> "古墓丽影")
    const subParts = zhTitle
      .split(/[:：·•]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (subParts.length >= 2) {
      addAlt(subParts[0]);
      addAlt(subParts[1]);
    }
    const noSeason = extractSeasonSuffix(zhTitle);
    if (noSeason && noSeason !== zhTitle) addAlt(noSeason);
  }
  if (enTitle && /[:–—]/.test(enTitle)) {
    const head = enTitle.split(/[:–—]/)[0].trim();
    if (head.length >= 3) addAlt(head);
  }

  const partInfo = extractPartInfo(zhTitle);
  if (partInfo) addAlt(partInfo.base);

  // Determine preferred media type search order from series preset + file structure
  const uiPreset = titleRow?.uiPreset || 'movie';
  const kind = titleRow?.kind || 'movie';
  const seasonCount = Number(titleRow?.seasonCount || 0);
  const itemCount = Number(titleRow?.itemCount || 1);

  let mediaTypes;
  if (uiPreset === 'tv' || kind === 'show' || seasonCount > 0) {
    mediaTypes = ['tv', 'movie'];
  } else if (uiPreset === 'education' || uiPreset === 'children') {
    mediaTypes = itemCount >= 2 ? ['tv', 'movie'] : ['movie', 'tv'];
  } else if (itemCount >= 4) {
    mediaTypes = ['tv', 'movie'];
  } else {
    mediaTypes = ['movie', 'tv'];
  }

  const year = parsed.year ?? titleRow?.year ?? null;
  const nonTmdbScore = detectNonTmdbScore(rawName);

  // Detect pure romaji candidate (Latin words, no CJK, TV/children/anime hint)
  const isLikelyRomaji =
    !zhTitle &&
    !!enTitle &&
    LATIN_CHAR_RE.test(enTitle) &&
    (mediaTypes[0] === 'tv' ||
      /\b(?:no|wa|ga|wo|ni|san|kun|chan|monogatari|shoujo|shounen)\b/i.test(
        enTitle,
      ));

  return {
    rawName,
    title: parsed.title,
    zhTitle,
    enTitle,
    altTitles,
    year,
    langHint,
    partInfo,
    explicitIds,
    mediaTypes,
    uiPreset,
    kind,
    nonTmdbScore,
    isLikelyRomaji,
  };
}

function candidateYear(cand) {
  const raw = cand?.release_date || cand?.first_air_date || cand?.year || '';
  const m = /^(\d{4})/.exec(String(raw));
  return m ? Number(m[1]) : null;
}

export function scoreTmdbCandidate(parsed, cand, context = {}) {
  const candTitle = String(cand?.title || cand?.name || '').trim();
  const candOriginal = String(
    cand?.original_title || cand?.original_name || '',
  ).trim();
  const candEn = String(cand?.en_title || '').trim();
  const candYear = candidateYear(cand);
  const mediaType =
    cand?.media_type || context.mediaType || parsed.mediaTypes[0] || 'movie';

  const candNames = [candTitle, candOriginal, candEn].filter(Boolean);
  let zhSim = 0;
  let enSim = 0;

  if (parsed.zhTitle) {
    for (const name of candNames) {
      zhSim = Math.max(zhSim, titleSimilarity(parsed.zhTitle, name));
    }
  }
  if (parsed.enTitle) {
    for (const name of candNames) {
      enSim = Math.max(enSim, titleSimilarity(parsed.enTitle, name));
    }
  }

  let altSim = 0;
  for (const alt of parsed.altTitles || []) {
    for (const name of candNames) {
      altSim = Math.max(altSim, titleSimilarity(alt, name) * 0.94);
    }
  }

  const baseSim = Math.max(zhSim, enSim, altSim);

  // Bilingual cross-verification bonus when BOTH zh and en hit cleanly
  const bilingualBonus =
    parsed.zhTitle && parsed.enTitle && zhSim >= 0.78 && enSim >= 0.78
      ? 0.15
      : 0;

  // Year alignment and hard conflict guard
  let yearScore = 0;
  let yearDelta = null;
  let yearConflict = false;
  if (parsed.year && candYear) {
    yearDelta = Math.abs(parsed.year - candYear);
    if (yearDelta === 0) yearScore = 0.2;
    else if (yearDelta === 1) yearScore = 0.08;
    else if (yearDelta === 2) yearScore = -0.15;
    else {
      yearScore = -0.45;
      yearConflict = true;
    }
  }

  // Popularity/vote tie-break (strictly capped so weak titles cannot win on fame alone)
  const voteCount = Number(cand?.vote_count || 0);
  const popPrior =
    baseSim >= 0.6
      ? Math.min(0.06, Math.log10(Math.max(0, voteCount) + 1) * 0.015)
      : 0;

  // Language hint bonus
  const langBonus =
    parsed.langHint &&
    cand?.original_language &&
    parsed.langHint === String(cand.original_language).toLowerCase()
      ? 0.06
      : 0;

  // Genre alignment for education / children libraries
  const genreIds = Array.isArray(cand?.genre_ids) ? cand.genre_ids : [];
  let genreBonus = 0;
  if (parsed.uiPreset === 'education' && genreIds.includes(99)) {
    genreBonus = 0.05;
  } else if (
    parsed.uiPreset === 'children' &&
    (genreIds.includes(16) || genreIds.includes(10751))
  ) {
    genreBonus = 0.05;
  }

  // Media type alignment with primary hint
  const typePenalty =
    parsed.mediaTypes[0] && mediaType !== parsed.mediaTypes[0] ? -0.04 : 0;

  // Weighted base: title similarity scaled to 0.80 so title + year hits 1.0 cleanly,
  // and high-sim title without year + vote/bilingual crosses 0.84.
  let score =
    baseSim * 0.85 +
    bilingualBonus +
    yearScore +
    popPrior +
    langBonus +
    genreBonus +
    typePenalty;

  // Exact match without year on a well-known title (e.g. "Friends", "The Dark Knight")
  if (!parsed.year && baseSim >= 0.96 && voteCount >= 50) {
    score = Math.max(score, 0.9);
  }

  // Hard conflict guard: year mismatch >= 3 NEVER auto-accepts!
  if (yearConflict) {
    score = Math.min(score, 0.74);
  }

  score = Math.max(0, Math.min(1, Number(score.toFixed(4))));

  let conflictNote = '';
  if (yearConflict) {
    conflictNote = `Year mismatch: folder ${parsed.year} vs TMDB ${candYear}`;
  }

  return {
    tmdbId: Number(cand.id),
    mediaType,
    title: candTitle || candOriginal,
    originalTitle: candOriginal,
    year: candYear,
    releaseDate: cand?.release_date || cand?.first_air_date || null,
    overview: String(cand?.overview || '').slice(0, 260),
    posterPath: cand?.poster_path || null,
    voteAverage:
      cand?.vote_average !== undefined && cand?.vote_average !== null
        ? Number(cand.vote_average)
        : null,
    voteCount,
    originalLanguage: cand?.original_language || null,
    score,
    baseSim: Number(baseSim.toFixed(3)),
    zhSim: Number(zhSim.toFixed(3)),
    enSim: Number(enSim.toFixed(3)),
    yearDelta,
    yearConflict,
    conflictNote,
  };
}

export function classifyMatchCandidates(scoredCandidates, parsed) {
  const dedup = new Map();
  for (const c of scoredCandidates || []) {
    const key = `${c.mediaType}:${c.tmdbId}`;
    const prev = dedup.get(key);
    if (!prev || c.score > prev.score) dedup.set(key, c);
  }

  const ranked = [...dedup.values()].sort(
    (a, b) =>
      b.score - a.score ||
      Number(Boolean(b.posterPath)) - Number(Boolean(a.posterPath)) ||
      (b.voteCount || 0) - (a.voteCount || 0) ||
      a.tmdbId - b.tmdbId,
  );

  const top5 = ranked.slice(0, 5);
  const top1 = top5[0] || null;
  const top2 = top5[1] || null;

  if (!top1) {
    return {
      status: 'unmatched',
      best: null,
      candidates: [],
      reason: { code: 'no_candidates' },
    };
  }

  const nonTmdb = Number(parsed?.nonTmdbScore || 0);
  if (nonTmdb >= 0.7 && top1.score < 0.94) {
    return {
      status: 'unmatched',
      best: null,
      candidates: top5,
      reason: {
        code: 'non_tmdb_content',
        topScore: top1.score,
        nonTmdbScore: nonTmdb,
      },
    };
  }

  if (top1.yearConflict) {
    return {
      status: top1.baseSim >= 0.72 ? 'needs_review' : 'unmatched',
      best: null,
      candidates: top5,
      reason: {
        code: 'year_conflict',
        topScore: top1.score,
        conflictNote: top1.conflictNote,
      },
    };
  }

  const gap = top2 ? top1.score - top2.score : 1;
  const ambiguous = !parsed?.year && top2 && gap < 0.05 && top1.score < 0.92;

  if (top1.score >= 0.84 && !ambiguous) {
    return {
      status: 'matched',
      best: top1,
      candidates: top5,
      reason: {
        code: 'auto_matched',
        score: top1.score,
        zhSim: top1.zhSim,
        enSim: top1.enSim,
        yearDelta: top1.yearDelta,
      },
    };
  }

  if (top1.score >= 0.55) {
    return {
      status: 'needs_review',
      best: null,
      candidates: top5,
      reason: {
        code: ambiguous ? 'ambiguous_candidates' : 'low_confidence',
        topScore: top1.score,
        gap: Number(gap.toFixed(3)),
      },
    };
  }

  return {
    status: 'unmatched',
    best: null,
    candidates: top5,
    reason: { code: 'below_threshold', topScore: top1.score },
  };
}

const LOCALE_PRIORITY = ['zh-CN', 'zh-SG', 'zh-HK', 'zh-TW', 'en-US', 'en-GB'];

export function resolveLocalizedDetail(detail) {
  const rawTitle = String(detail?.title || detail?.name || '').trim();
  const originalTitle = String(
    detail?.original_title || detail?.original_name || '',
  ).trim();
  let title = rawTitle;
  let overview = String(detail?.overview || '').trim();
  let tagline = String(detail?.tagline || '').trim();

  const translations = Array.isArray(detail?.translations?.translations)
    ? detail.translations.translations
    : [];

  if (translations.length) {
    const byLocale = new Map();
    for (const tr of translations) {
      const iso639 = String(tr?.iso_639_1 || '').toLowerCase();
      const iso3166 = String(tr?.iso_3166_1 || '').toUpperCase();
      const key = iso3166 ? `${iso639}-${iso3166}` : iso639;
      if (key && tr?.data) byLocale.set(key, tr.data);
    }

    const pickField = (keys, current) => {
      if (current) return current;
      for (const locale of LOCALE_PRIORITY) {
        const data = byLocale.get(locale);
        if (!data) continue;
        for (const k of keys) {
          const val = String(data[k] || '').trim();
          if (val) return val;
        }
      }
      return '';
    };

    if (!title || (!CJK_CHAR_RE.test(title) && byLocale.has('zh-CN'))) {
      const zhTitle = pickField(['title', 'name'], '');
      if (zhTitle) title = zhTitle;
    }
    overview = pickField(['overview'], overview);
    tagline = pickField(['tagline'], tagline);
  }

  return {
    title: title || originalTitle,
    originalTitle:
      originalTitle &&
      originalTitle.toLowerCase() !== (title || '').toLowerCase()
        ? originalTitle
        : '',
    overview,
    tagline,
  };
}

function posterBucketRank(iso639) {
  const lang = iso639 ? String(iso639).toLowerCase() : '';
  if (lang === 'zh') return 0;
  if (lang === 'en') return 1;
  if (!lang) return 2;
  return 3;
}

function backdropBucketRank(iso639) {
  // Prefer clean textless (null) backdrops for UI hero banners
  const lang = iso639 ? String(iso639).toLowerCase() : '';
  if (!lang) return 0;
  if (lang === 'zh') return 1;
  if (lang === 'en') return 2;
  return 3;
}

export function pickBestTmdbPoster(detail) {
  const list = Array.isArray(detail?.images?.posters)
    ? detail.images.posters.filter((img) => img?.file_path)
    : [];
  if (!list.length) return detail?.poster_path || null;

  const sorted = [...list].sort((a, b) => {
    const ba = posterBucketRank(a.iso_639_1);
    const bb = posterBucketRank(b.iso_639_1);
    if (ba !== bb) return ba - bb;

    const aRatioOk = a.aspect_ratio >= 0.62 && a.aspect_ratio <= 0.72 ? 0 : 1;
    const bRatioOk = b.aspect_ratio >= 0.62 && b.aspect_ratio <= 0.72 ? 0 : 1;
    if (aRatioOk !== bRatioOk) return aRatioOk - bRatioOk;

    const vc = Number(b.vote_count || 0) - Number(a.vote_count || 0);
    if (vc !== 0) return vc;
    const va = Number(b.vote_average || 0) - Number(a.vote_average || 0);
    if (va !== 0) return va;
    return Number(b.width || 0) - Number(a.width || 0);
  });
  return sorted[0]?.file_path || detail?.poster_path || null;
}

export function pickBestTmdbBackdrop(detail) {
  const list = Array.isArray(detail?.images?.backdrops)
    ? detail.images.backdrops.filter((img) => img?.file_path)
    : [];
  if (!list.length) return detail?.backdrop_path || null;

  const sorted = [...list].sort((a, b) => {
    const ba = backdropBucketRank(a.iso_639_1);
    const bb = backdropBucketRank(b.iso_639_1);
    if (ba !== bb) return ba - bb;

    const aWide = a.aspect_ratio >= 1.65 && a.aspect_ratio <= 1.9 ? 0 : 1;
    const bWide = b.aspect_ratio >= 1.65 && b.aspect_ratio <= 1.9 ? 0 : 1;
    if (aWide !== bWide) return aWide - bWide;

    const vc = Number(b.vote_count || 0) - Number(a.vote_count || 0);
    if (vc !== 0) return vc;
    const va = Number(b.vote_average || 0) - Number(a.vote_average || 0);
    if (va !== 0) return va;
    return Number(b.width || 0) - Number(a.width || 0);
  });
  return sorted[0]?.file_path || detail?.backdrop_path || null;
}

export function normalizeTmdbDetail(detail, mediaType) {
  const localized = resolveLocalizedDetail(detail);
  const releaseDate = detail?.release_date || detail?.first_air_date || null;
  const yearMatch = /^(\d{4})/.exec(String(releaseDate || ''));
  const year = yearMatch ? Number(yearMatch[1]) : null;

  const genres = Array.isArray(detail?.genres)
    ? detail.genres.map((g) => String(g?.name || '').trim()).filter(Boolean)
    : [];

  const crew = Array.isArray(detail?.credits?.crew) ? detail.credits.crew : [];
  let directors = crew
    .filter((c) => c?.job === 'Director' && c?.name)
    .map((c) => String(c.name).trim());
  if (!directors.length && Array.isArray(detail?.created_by)) {
    directors = detail.created_by
      .map((c) => String(c?.name || '').trim())
      .filter(Boolean);
  }
  directors = [...new Set(directors)].slice(0, 4);

  const cast = (Array.isArray(detail?.credits?.cast) ? detail.credits.cast : [])
    .filter((c) => c?.name)
    .slice(0, 10)
    .map((c) => ({
      id: Number(c.id || 0),
      name: String(c.name).trim(),
      character: String(c.character || '').trim(),
      profilePath: c.profile_path || null,
    }));

  const runtimeRaw =
    typeof detail?.runtime === 'number' && detail.runtime > 0
      ? detail.runtime
      : Array.isArray(detail?.episode_run_time) && detail.episode_run_time[0]
        ? Number(detail.episode_run_time[0])
        : null;

  const voteAverage =
    typeof detail?.vote_average === 'number' && detail.vote_average > 0
      ? Number(detail.vote_average.toFixed(1))
      : null;

  return {
    tmdbId: Number(detail.id),
    tmdbMediaType: mediaType === 'tv' ? 'tv' : 'movie',
    imdbId: detail?.external_ids?.imdb_id || detail?.imdb_id || null,
    title: localized.title,
    originalTitle: localized.originalTitle,
    overview: localized.overview,
    tagline: localized.tagline,
    year,
    releaseDate,
    runtimeMin: runtimeRaw ? Math.round(runtimeRaw) : null,
    rating: voteAverage,
    voteCount: Number(detail?.vote_count || 0),
    originalLang: detail?.original_language || null,
    genres,
    directors,
    cast,
    collectionId: detail?.belongs_to_collection?.id
      ? Number(detail.belongs_to_collection.id)
      : null,
    collectionName: detail?.belongs_to_collection?.name
      ? String(detail.belongs_to_collection.name).trim()
      : null,
    posterPath: pickBestTmdbPoster(detail),
    backdropPath: pickBestTmdbBackdrop(detail),
    seasons: Array.isArray(detail?.seasons)
      ? detail.seasons.map((s) => ({
          seasonNumber: Number(s.season_number),
          name: String(s.name || '').trim(),
          overview: String(s.overview || '').trim(),
          airDate: s.air_date || null,
          posterPath: s.poster_path || null,
        }))
      : [],
  };
}

export function artworkCacheHash(filePath) {
  return crypto
    .createHash('sha256')
    .update(String(filePath || ''))
    .digest('hex')
    .slice(0, 32);
}

export function artworkCacheRelPath(size, filePath) {
  const safeSize = /^[a-z0-9_]+$/i.test(String(size || '')) ? size : 'w500';
  const hash = artworkCacheHash(filePath);
  return `${safeSize}/${hash.slice(0, 2)}/${hash}.jpg`;
}

export function buildTmdbImageUrl(imageBase, size, filePath) {
  if (!filePath) return null;
  const base = normalizeBaseUrl(imageBase, DEFAULT_TMDB_IMAGE_BASE);
  const cleanPath = String(filePath).startsWith('/')
    ? filePath
    : `/${filePath}`;
  return `${base}/t/p/${size}${cleanPath}`;
}

export function computeMetadataExpiry(releaseDate, now = Date.now()) {
  if (releaseDate) {
    const released = Date.parse(releaseDate);
    if (Number.isFinite(released) && now - released < METADATA_SWR_MS) {
      return now + METADATA_FRESH_RELEASE_SWR_MS;
    }
  }
  return now + METADATA_SWR_MS;
}

export function isMetadataStale(row, now = Date.now()) {
  if (!row || row.metadataLocked) return false;
  if (!row.metadataExpiresAt) return true;
  return now >= Number(row.metadataExpiresAt);
}
