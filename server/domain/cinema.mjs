import path from 'node:path';
import { initialLetter, pinyinSortKey } from './pinyin.mjs';

export const CINEMA_VIDEO_EXT =
  /\.(mkv|mp4|m4v|avi|rmvb|rm|mov|wmv|flv|ts|m2ts|webm|mpg|mpeg)$/i;
export const RADIO_AUDIO_EXT = /\.(mp3|m4a|aac|flac|ogg|wav)$/i;
export const SUBTITLE_EXT = /\.(srt|ass|ssa|vtt|sub|idx|sup)$/i;
export const ARTWORK_EXT = /\.(jpe?g|png|webp|avif)$/i;
export const ATTACHMENT_EXT = /\.(pdf|png|jpe?g|webp|zip|docx?)$/i;

const IGNORED_NAME = (name) =>
  !name ||
  name.startsWith('._') ||
  name === '.DS_Store' ||
  name === '@eaDir' ||
  name === '#recycle' ||
  name.endsWith('.part') ||
  name.startsWith('.');

export const validCinemaVideo = (name) =>
  !IGNORED_NAME(name) && CINEMA_VIDEO_EXT.test(name);

export const validRadioAudio = (name) =>
  !IGNORED_NAME(name) && RADIO_AUDIO_EXT.test(name);

export const validSubtitle = (name) =>
  !IGNORED_NAME(name) && SUBTITLE_EXT.test(name);

export const validArtwork = (name) =>
  !IGNORED_NAME(name) && ARTWORK_EXT.test(name);

export const validAttachment = (name) =>
  !IGNORED_NAME(name) && ATTACHMENT_EXT.test(name);

export function classifyAttachmentKind(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
    return 'image';
  }
  if (ext === '.zip') return 'archive';
  if (ext === '.doc' || ext === '.docx') return 'document';
  return 'other';
}

export const RESOLUTION_RANK = Object.freeze({
  '4K': 5,
  '2K': 4,
  '1080p': 3,
  '720p': 2,
  SD: 1,
});

export const HDR_RANK = Object.freeze({
  DoVi: 3,
  HDR10: 2,
  HDR: 1,
});

export function pickBestResolution(values) {
  let best = null;
  let rank = 0;
  for (const val of values) {
    if (!val) continue;
    const r = RESOLUTION_RANK[val] || 0;
    if (r > rank) {
      rank = r;
      best = val;
    }
  }
  return best;
}

export function pickBestHdr(values) {
  let best = null;
  let rank = 0;
  for (const val of values) {
    if (!val) continue;
    const r = HDR_RANK[val] || 0;
    if (r > rank) {
      rank = r;
      best = val;
    }
  }
  return best;
}

export function extractTechTags(raw) {
  const text = String(raw || '');

  let resolution = null;
  if (/(?:^|[\s._\-[(\]])(2160p|4k|uhd|muhd)(?:$|[\s._\-\])])/iu.test(text)) {
    resolution = '4K';
  } else if (/(?:^|[\s._\-[(\]])(1440p|2k)(?:$|[\s._\-\])])/iu.test(text)) {
    resolution = '2K';
  } else if (
    /(?:^|[\s._\-[(\]])(1080p|1080i|fhd)(?:$|[\s._\-\])])/iu.test(text) ||
    /1080[Pp]/u.test(text)
  ) {
    resolution = '1080p';
  } else if (
    /(?:^|[\s._\-[(\]])720p(?:$|[\s._\-\])])/iu.test(text) ||
    /720[Pp]/u.test(text)
  ) {
    resolution = '720p';
  } else if (
    /(?:^|[\s._\-[(\]])(576p|480p|1024x576|dvdrip|vcd)(?:$|[\s._\-\])])/iu.test(
      text,
    )
  ) {
    resolution = 'SD';
  }

  let hdrTag = null;
  if (
    /(?:^|[\s._\-[(\]])(dovi|dolby[\s._-]?vision|dv)(?:$|[\s._\-\])])/iu.test(
      text,
    )
  ) {
    hdrTag = 'DoVi';
  } else if (/(?:^|[\s._\-[(\]])hdr10\+?(?:$|[\s._\-\])])/iu.test(text)) {
    hdrTag = 'HDR10';
  } else if (/(?:^|[\s._\-[(\]])hdr(?:$|[\s._\-\])])/iu.test(text)) {
    hdrTag = 'HDR';
  }

  let videoCodecTag = null;
  if (/(?:^|[\s._\-[(\]])(hevc|x265|h\.?265)(?:$|[\s._\-\])])/iu.test(text)) {
    videoCodecTag = 'HEVC';
  } else if (
    /(?:^|[\s._\-[(\]])(x264|h\.?264|avc)(?:$|[\s._\-\])])/iu.test(text)
  ) {
    videoCodecTag = 'H.264';
  } else if (/(?:^|[\s._\-[(\]])av1(?:$|[\s._\-\])])/iu.test(text)) {
    videoCodecTag = 'AV1';
  }

  let audioTag = null;
  if (/(?:^|[\s._\-[(\]])atmos(?:$|[\s._\-\])])/iu.test(text)) {
    audioTag = 'Atmos';
  } else if (/(?:^|[\s._\-[(\]])truehd(?:$|[\s._\-\])])/iu.test(text)) {
    audioTag = 'TrueHD';
  } else if (
    /(?:^|[\s._\-[(\]])dts(?:[-._\s]?(?:hd|ma|x))?(?:$|[\s._\-\])])/iu.test(
      text,
    )
  ) {
    audioTag = 'DTS';
  } else if (
    /(?:^|[\s._\-[(\]])(e-?ac-?3|ddp\d?\.?\d?)(?:$|[\s._\-\])])/iu.test(text)
  ) {
    audioTag = 'EAC3';
  } else if (/(?:^|[\s._\-[(\]])(ac3|dd5\.1)(?:$|[\s._\-\])])/iu.test(text)) {
    audioTag = 'AC3';
  } else if (/(?:^|[\s._\-[(\]])aac(?:$|[\s._\-\])])/iu.test(text)) {
    audioTag = 'AAC';
  }

  return { resolution, hdrTag, videoCodecTag, audioTag };
}

const TECH_CUTOFF_RE =
  /(?:(?:^|[\s._\-([【])(?:2160p|1440p|1080p|1080i|720p|576p|480p|4k|2k|uhd|muhd|bluray|blu-ray|bdrip|remux|web-?dl|webrip|hr-?hdtv|hdtv(?:rip)?|dvdrip|hdrip|x264|x265|h\.?264|h\.?265|hevc|avc|av1|10bit|hdr10\+?|hdr|dovi|dv|dolby[\s._-]?vision|aac|ac3|e-?ac-?3|dts|truehd|atmos|flac|60fps|120fps|complete|extended|unrated|remastered|limited|rerip|proper|repack|internal|imax|french|german|japanese|korean|chinese|multi|dual|国语|粤语|未删减版?|导演剪辑版|蓝光|原盘|高码|全?\d+集)(?:$|[\s._\-)\]】])|(?:人人影视|双语字幕|特效中英双字|中英双字|中文字幕|内封简英双字|内封简繁|国粤双语|国粤音轨|国语中字|可切音频))/iu;

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const LATIN_WORD_RE = /[A-Za-z]/;

function stripBracketNoise(value) {
  let out = String(value || '');
  // Strip bracketed blocks containing tech/subtitle/release tokens.
  out = out
    .replace(
      /\[[^\]]*(?:720p|1080p|2160p|4k|hdr|hevc|10bit|60fps|aac|chs|cht|jpn|bluray|hdtv|rmvb|双字|字幕|蓝光|国语|粤语|掌上设备)[^\]]*\]/giu,
      ' ',
    )
    .replace(
      /【[^】]*(?:720p|1080p|2160p|4k|hdr|hevc|10bit|60fps|aac|chs|cht|jpn|bluray|hdtv|rmvb|双字|字幕|蓝光|国语|粤语|掌上设备)[^】]*】/giu,
      ' ',
    );
  // Strip leading fansub/release group brackets like "[Sakurato] " when followed by another title.
  out = out.replace(/^\[([A-Za-z0-9._&-]{2,24})\]\s+(?=\S)/u, '');
  // Unwrap bracketed CJK title like "[血色黑金].There.Will.Be.Blood" -> "血色黑金 There.Will.Be.Blood".
  out = out.replace(/^\[([^\]]*[\u3400-\u9fff][^\]]*)\]/u, '$1 ');
  // Strip stray unmatched opening brackets left before CJK title like "[霸王别姬".
  out = out.replace(/\[(?=[^\]]*$)/g, ' ');
  return out;
}

function cleanFragment(value) {
  let out = stripBracketNoise(value)
    .replace(/[《「『]+([^》」』]+)[》」』]+/gu, ' $1 ')
    .replace(/[《》「」『』]/gu, ' ');

  const cutoff = TECH_CUTOFF_RE.exec(out);
  if (cutoff) {
    if (cutoff.index === 0) return '';
    out = out.slice(0, cutoff.index);
  }

  // Convert dot-separated release stems (e.g., Ans.d.Ecart) into spaces.
  if (!out.includes(' ') && (out.match(/\./g) || []).length >= 2) {
    out = out.replace(/\.+/g, ' ');
  } else {
    out = out.replace(/[._]+/g, ' ');
  }

  return out
    .replace(/\(\s*\)|\[\s*\]|（\s*）/g, ' ')
    .replace(/[(（]([^()（）]*)[)）]/g, ' $1 ')
    .replace(/^[\s\-–—·,:;]+|[\s\-–—·,:;]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitBilingual(cleaned) {
  if (!cleaned) return { zh: '', en: '' };
  const hasCjk = CJK_RE.test(cleaned);
  const hasLatin = LATIN_WORD_RE.test(cleaned);
  if (!hasCjk) return { zh: '', en: cleaned };
  if (!hasLatin) return { zh: cleaned, en: '' };

  // Split tokens while keeping numbers attached to the surrounding script.
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const zhTokens = [];
  const enTokens = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const tokCjk = CJK_RE.test(tok);
    const tokLatin = LATIN_WORD_RE.test(tok);
    if (tokCjk && !tokLatin) {
      zhTokens.push(tok);
    } else if (tokLatin && !tokCjk) {
      enTokens.push(tok);
    } else if (tokCjk && tokLatin) {
      // Mixed token like "127小时" or "007外传" or "《简而言之"
      zhTokens.push(tok);
    } else {
      // Numeric/punctuation token: attach to neighboring script
      const next = tokens[i + 1] || '';
      const prev = tokens[i - 1] || '';
      if (LATIN_WORD_RE.test(next) && !CJK_RE.test(next)) {
        enTokens.push(tok);
      } else if (CJK_RE.test(next)) {
        zhTokens.push(tok);
      } else if (LATIN_WORD_RE.test(prev) && !CJK_RE.test(prev)) {
        enTokens.push(tok);
      } else {
        zhTokens.push(tok);
      }
    }
  }
  const zh = zhTokens
    .join(' ')
    .replace(/^[\s\-–—·,:;，《》]+|[\s\-–—·,:;，《》]+$/g, '')
    .trim();
  const en = enTokens
    .join(' ')
    .replace(/^[\s\-–—·,:;，《》]+|[\s\-–—·,:;，《》]+$/g, '')
    .trim();
  return { zh, en };
}

function extractYear(raw) {
  const maxYear = new Date().getFullYear() + 1;
  const isValidYear = (y) => y >= 1900 && y <= maxYear;

  // Priority 1: Parenthesized or bracketed year like (2012) or (2001)
  const parenRe = /[(（[](19\d{2}|20\d{2})[)）\]]/g;
  let match;
  let found = null;
  while ((match = parenRe.exec(raw)) !== null) {
    const y = Number(match[1]);
    if (isValidYear(y)) {
      found = { year: y, index: match.index, length: match[0].length };
    }
  }
  if (found) return found;

  // Priority 2: Delimited 4-digit year not at index 0 (protect titles like "1917" / "2012")
  const delimRe = /(?:^|[\s._-])(19\d{2}|20\d{2})(?=$|[\s._-])/g;
  while ((match = delimRe.exec(raw)) !== null) {
    const y = Number(match[1]);
    if (!isValidYear(y)) continue;
    const digitStart = match.index + (match[0].length - 4);
    if (digitStart === 0) continue;
    found = { year: y, index: digitStart, length: 4 };
    break;
  }
  if (found) return found;

  // Priority 3: Leading year followed by bracketed/CJK/title separator like "1993 [霸王别姬..."
  const leadRe = /^(19\d{2}|20\d{2})(?:[\s._-]+\[|[\s._-]+[\u3400-\u9fff])/u;
  const leadHit = leadRe.exec(raw);
  if (leadHit) {
    const y = Number(leadHit[1]);
    const rest = raw.slice(4).trim();
    if (
      isValidYear(y) &&
      rest.length >= 2 &&
      !/^(?:太空漫游|2001|4k|2160p|1080p)/iu.test(rest)
    ) {
      return { year: y, index: 0, length: 4 };
    }
  }
  return null;
}

export function parseCinemaName(rawName) {
  const raw = String(rawName || '').trim();
  const tech = extractTechTags(raw);

  // Strip leading copy prefix ("副本.") and ranking/list prefixes ("004 ", "01、", "14."), protecting "007".
  let working = raw.replace(/^副本[.\s_-]+/u, '');
  const rankMatch = /^(0\d{2}|[12]\d{2})([\s._-]+)(.+)$/u.exec(working);
  if (rankMatch && rankMatch[1] !== '007') {
    const num = Number(rankMatch[1]);
    if (num < 1900) working = rankMatch[3];
  } else {
    const listMatch = /^(\d{1,2})(?:[、.]\s*)(.+)$/u.exec(working);
    if (listMatch && CJK_RE.test(listMatch[2])) {
      working = listMatch[2];
    }
  }

  // Handle quoted Chinese + parenthesized English pattern: "《127小时》(127 Hours)..."
  const yearHit = extractYear(working);
  let year = null;
  let left = working;
  let right = '';
  if (yearHit) {
    const before = working.slice(0, yearHit.index).trim();
    const after = working.slice(yearHit.index + yearHit.length).trim();
    if (before.length > 0 || after.length > 0) {
      year = yearHit.year;
      left = before;
      right = after;
    }
  }

  const leftClean = cleanFragment(left);
  const rightClean = cleanFragment(right);
  const leftSplit = splitBilingual(leftClean);
  const rightSplit = splitBilingual(rightClean);

  const zh = leftSplit.zh || rightSplit.zh || '';
  const en = leftSplit.en || rightSplit.en || '';

  let title = zh || en || leftClean || raw;
  let originalTitle =
    zh && en && en.toLowerCase() !== zh.toLowerCase() ? en : '';

  // Keep mixed brand/subject names intact if splitting left a single stray character.
  if (title.length <= 1 && leftClean.length > title.length) {
    title = leftClean;
    originalTitle = '';
  }

  return {
    rawName: raw,
    title,
    originalTitle,
    year,
    initialLetter: initialLetter(title),
    sortKey: pinyinSortKey(title),
    ...tech,
  };
}

export function parseSeasonFolder(name) {
  const raw = String(name || '').trim();
  if (!raw || IGNORED_NAME(raw)) return null;

  if (/^(?:specials?|sp|s0?0|season\s*0?0)$/iu.test(raw)) {
    return { seasonNumber: 0, name: raw, title: 'Specials' };
  }

  const sMatch = /^(?:s|season[\s._-]*)(\d{1,3})(?:[\s._\-–—]+(.+))?$/iu.exec(
    raw,
  );
  if (sMatch) {
    const num = Number(sMatch[1]);
    const suffix = sMatch[2]?.trim();
    return {
      seasonNumber: num,
      name: raw,
      title: suffix
        ? `S${String(num).padStart(2, '0')} · ${suffix}`
        : `Season ${num}`,
    };
  }

  const zhMatch = /^第\s*(\d{1,3})\s*[季部](?:[\s._\-–—]+(.+))?$/u.exec(raw);
  if (zhMatch) {
    const num = Number(zhMatch[1]);
    const suffix = zhMatch[2]?.trim();
    return {
      seasonNumber: num,
      name: raw,
      title: suffix
        ? `S${String(num).padStart(2, '0')} · ${suffix}`
        : `Season ${num}`,
    };
  }

  return null;
}

export function parseEpisodeFile(filename) {
  const raw = String(filename || '').trim();
  const ext = path.extname(raw).toLowerCase();
  const container = ext.replace(/^\./, '');
  const stem = ext ? raw.slice(0, -ext.length) : raw;
  const tech = extractTechTags(stem);

  let working = stem.replace(/^副本[.\s_-]+/u, '');
  let seasonNumber = null;
  let episodeNumber = null;
  let airDate = null;

  // 1. S01E05 / s01e05 / S01.E05
  const sxe = /S(\d{1,2})[._\s-]?E(\d{1,4})/iu.exec(working);
  if (sxe) {
    seasonNumber = Number(sxe[1]);
    episodeNumber = Number(sxe[2]);
  }
  // 2. SE01.05 (e.g. Friends)
  if (episodeNumber === null) {
    const seDot = /SE(\d{1,2})\.(\d{1,4})/iu.exec(working);
    if (seDot) {
      seasonNumber = Number(seDot[1]);
      episodeNumber = Number(seDot[2]);
    }
  }
  // 3. Ep01 / EP.01 / E01
  if (episodeNumber === null) {
    const ep = /(?:^|[\s._-])(?:Ep|E)\.?(\d{1,4})(?=$|[\s._-])/iu.exec(working);
    if (ep) episodeNumber = Number(ep[1]);
  }
  // 4. Chinese 第01话 / 第01集 / 第01期
  if (episodeNumber === null) {
    const zhEp = /第\s*(\d{1,4})\s*[话話集期回课講]/u.exec(working);
    if (zhEp) episodeNumber = Number(zhEp[1]);
  }
  // 5. Air date YYYY-MM-DD
  const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(working);
  if (dateMatch) airDate = dateMatch[1];

  // 6. Leading index like "001.小红帽" or "10-2024-08-03-..."
  if (episodeNumber === null) {
    const lead = /^(\d{1,4})(?:[.\s_、-]+)(.+)$/u.exec(working);
    if (lead) {
      const n = Number(lead[1]);
      if (n < 1900 || n > 2100) episodeNumber = n;
    }
  }

  // Clean display title
  const cleaned = cleanFragment(
    working
      .replace(/S\d{1,2}[._\s-]?E\d{1,4}(?:-E?\d{1,4})?/giu, ' ')
      .replace(/SE\d{1,2}\.\d{1,4}/giu, ' ')
      .replace(/(?:^|[\s._-])Ep\.?\d{1,4}(?=$|[\s._-])/giu, ' ')
      .replace(/^\d{1,4}[.\s_、-]+(?=\D)/u, ''),
  );

  const title = cleaned || stem;
  return {
    filename: raw,
    stem,
    container,
    webPlayable:
      container === 'mp4' ||
      container === 'm4v' ||
      container === 'webm' ||
      container === 'mp3' ||
      container === 'm4a' ||
      container === 'aac' ||
      container === 'flac' ||
      container === 'ogg' ||
      container === 'wav',
    seasonNumber,
    episodeNumber,
    airDate,
    title,
    sortKey: pinyinSortKey(title),
    ...tech,
  };
}

export function parseSubtitleMeta(filename) {
  const raw = String(filename || '').trim();
  const ext = path.extname(raw).toLowerCase().replace(/^\./, '');
  const format =
    ext === 'sub' || ext === 'idx'
      ? 'vobsub'
      : ext === 'sup'
        ? 'pgs'
        : ext || 'srt';
  const webReady =
    format === 'srt' ||
    format === 'ass' ||
    format === 'ssa' ||
    format === 'vtt';

  const lower = raw.toLowerCase();
  const isBilingual =
    /双语|简英|繁英|繁英雙字|简英双字|中英|chs[.&_-]?eng|cht[.&_-]?eng|zh[.&_-]?en|bilingual|\bze\b/iu.test(
      raw,
    );

  let lang = '';
  if (isBilingual) {
    lang = /繁|cht|zh-tw|zh-hant/iu.test(raw) ? 'zh-Hant-en' : 'zh-en';
  } else if (/简|chs|gb|zh-cn|zh-hans|\.sc\b|简体/iu.test(raw)) {
    lang = 'zh-Hans';
  } else if (/繁|cht|big5|zh-tw|zh-hant|\.tc\b|繁体/iu.test(raw)) {
    lang = 'zh-Hant';
  } else if (/\.zh\b|中文|中字/iu.test(raw)) {
    lang = 'zh';
  } else if (/\.eng?\b|english|英文/iu.test(lower)) {
    lang = 'en';
  } else if (/\.jpn?\b|\.ja\b|日文|日语/iu.test(lower)) {
    lang = 'ja';
  }

  return { format, lang, isBilingual, webReady };
}

export function matchSubtitleToItem(subtitleFilename, items) {
  if (!items.length) return null;
  if (items.length === 1) return items[0];

  const subExt = path.extname(subtitleFilename);
  const subStem = (
    subExt ? subtitleFilename.slice(0, -subExt.length) : subtitleFilename
  )
    .replace(/\.+$/, '')
    .toLowerCase();

  // Exact or prefix match by video stem (longest stem wins).
  let best = null;
  let bestLen = -1;
  for (const item of items) {
    const vStem = item.stem.toLowerCase();
    if (
      subStem === vStem ||
      subStem.startsWith(`${vStem}.`) ||
      subStem.startsWith(`${vStem}_`) ||
      subStem.startsWith(`${vStem}-`) ||
      subStem.startsWith(`${vStem} `)
    ) {
      if (vStem.length > bestLen) {
        best = item;
        bestLen = vStem.length;
      }
    }
  }
  if (best) return best;

  // Fallback 1: Strip trailing language tags from subtitle stem and match as a prefix of video stem
  // (e.g. "LOTR.Part1.zh.ass" -> "lotr.part1" matches "lotr.part1.1080p.mkv").
  const strippedSub = subStem.replace(
    /(?:[._\s-]+(?:chs|cht|zh|zh-cn|zh-tw|zh-hans|zh-hant|en|eng|jp|jpn|ja|sc|tc|ze|bilingual|dual|简英|繁英|中英|双语|简体|繁体|中文|英文))+$/iu,
    '',
  );
  if (strippedSub.length >= 4) {
    const prefixHits = items.filter((item) => {
      const vStem = item.stem.toLowerCase();
      return (
        vStem === strippedSub ||
        vStem.startsWith(`${strippedSub}.`) ||
        vStem.startsWith(`${strippedSub}_`) ||
        vStem.startsWith(`${strippedSub}-`) ||
        vStem.startsWith(`${strippedSub} `)
      );
    });
    if (prefixHits.length === 1) return prefixHits[0];
  }

  // Fallback 2: match by SxxExx / SE01.01 / EpXX episode code inside subtitle filename
  const subEp = parseEpisodeFile(subtitleFilename);
  if (subEp.episodeNumber !== null) {
    const match = items.find(
      (item) =>
        item.episodeNumber === subEp.episodeNumber &&
        (subEp.seasonNumber === null ||
          item.seasonNumber === null ||
          item.seasonNumber === subEp.seasonNumber),
    );
    if (match) return match;
  }
  return null;
}

export function classifyLocalArtwork(filename) {
  if (!validArtwork(filename)) return null;
  const lower = filename.toLowerCase();
  if (/(?:^|[-_])(poster|front|folder|cover)\.[a-z0-9]+$/i.test(lower)) {
    return 'poster';
  }
  if (/(?:^|[-_])(fanart|backdrop)\.[a-z0-9]+$/i.test(lower)) {
    return 'backdrop';
  }
  if (/(?:^|[-_])landscape\.[a-z0-9]+$/i.test(lower)) {
    return 'landscape';
  }
  if (/-thumb\.[a-z0-9]+$/i.test(lower)) {
    return 'still';
  }
  return null;
}

export function matchAttachmentToItem(attachmentFilename, items) {
  if (!items.length) return null;
  const attExt = path.extname(attachmentFilename);
  const attStem = (
    attExt ? attachmentFilename.slice(0, -attExt.length) : attachmentFilename
  )
    .replace(/\.+$/, '')
    .toLowerCase();
  if (!attStem) return null;

  let best = null;
  let bestLen = -1;
  for (const item of items) {
    const itemStem = item.stem.toLowerCase();
    if (
      attStem === itemStem ||
      attStem.startsWith(`${itemStem}.`) ||
      attStem.startsWith(`${itemStem}_`) ||
      attStem.startsWith(`${itemStem}-`) ||
      attStem.startsWith(`${itemStem} `)
    ) {
      if (itemStem.length > bestLen) {
        best = item;
        bestLen = itemStem.length;
      }
    }
  }
  return best;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function xmlTag(xml, tag) {
  const match = new RegExp(
    `<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`,
    'i',
  ).exec(xml);
  return match ? decodeXmlEntities(match[1]) : '';
}

function xmlTags(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  const out = [];
  let match;
  while ((match = re.exec(xml)) !== null) {
    const val = decodeXmlEntities(match[1]);
    if (val) out.push(val);
  }
  return out;
}

export function parseLocalNfo(xmlText) {
  const xml = String(xmlText || '');
  if (!xml.includes('<')) return null;

  const title = xmlTag(xml, 'title');
  const originalTitle = xmlTag(xml, 'originaltitle');
  const yearRaw = xmlTag(xml, 'year');
  const yearNum = /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;
  const overview = xmlTag(xml, 'plot') || xmlTag(xml, 'outline');
  const ratingRaw = xmlTag(xml, 'rating') || xmlTag(xml, 'value');
  const ratingNum =
    ratingRaw && Number.isFinite(Number(ratingRaw)) ? Number(ratingRaw) : null;
  const genres = [...new Set(xmlTags(xml, 'genre'))];
  const setBlock = xmlTag(xml, 'set');
  const collectionName =
    (setBlock.includes('<name>') ? xmlTag(setBlock, 'name') : setBlock) || null;

  let tmdbId = null;
  const tmdbUnique =
    /<uniqueid[^>]*type=["']tmdb["'][^>]*>(\d+)<\/uniqueid>/i.exec(xml);
  const tmdbLegacy = xmlTag(xml, 'tmdbid');
  if (tmdbUnique) tmdbId = Number(tmdbUnique[1]);
  else if (/^\d+$/.test(tmdbLegacy)) tmdbId = Number(tmdbLegacy);

  let imdbId = null;
  const imdbUnique =
    /<uniqueid[^>]*type=["']imdb["'][^>]*>(tt\d+)<\/uniqueid>/i.exec(xml);
  const imdbLegacy = xmlTag(xml, 'imdbid');
  if (imdbUnique) imdbId = imdbUnique[1];
  else if (/^tt\d+$/i.test(imdbLegacy)) imdbId = imdbLegacy;

  if (
    !title &&
    !originalTitle &&
    !yearNum &&
    !overview &&
    !genres.length &&
    !tmdbId &&
    !imdbId
  ) {
    return null;
  }

  return {
    title: title || null,
    originalTitle: originalTitle || null,
    year: yearNum,
    overview: overview || '',
    rating: ratingNum,
    genres,
    collectionName,
    tmdbId,
    imdbId,
  };
}
