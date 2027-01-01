const COMMON_CJK_CHARS = new Set(
  '的一是不了人我在有他这为之大来以个中上们到说国和地也子时道出而要于就下得可你年生自会那后能对着事其里所去行过家十用发天如然作方成者多日都三小军二无同么经法当起与好看学进种将还分此心前面又定见只主没公从個這們來說時國對著裡過發經當與學種還見沒點動實問機長開關體應現問什嗎啊呢吧啦哦喔哈嗯'.split(
    '',
  ),
);

function scoreChineseText(text) {
  const sample = text.slice(0, 4000);
  let score = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code >= 0xe000 && code <= 0xf8ff) {
      // Private Use Area characters are strong mojibake signal (e.g., Big5 decoded as GB18030)
      score -= 20;
    } else if (
      (code >= 0x0400 && code <= 0x04ff) ||
      (code >= 0x3100 && code <= 0x312f) ||
      (code >= 0xff61 && code <= 0xff9f)
    ) {
      score -= 10;
    } else if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      score -= 15;
    } else if (COMMON_CJK_CHARS.has(sample[i])) {
      score += 3;
    }
  }
  return score;
}

export function decodeSubtitleBuffer(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input || '');
  if (!buf.length) return { text: '', encoding: 'utf-8' };

  const normalize = (s) =>
    s
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n');

  // 1. BOM checks
  if (
    buf.length >= 3 &&
    buf[0] === 0xef &&
    buf[1] === 0xbb &&
    buf[2] === 0xbf
  ) {
    return {
      text: normalize(new TextDecoder('utf-8').decode(buf.subarray(3))),
      encoding: 'utf-8',
    };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return {
      text: normalize(new TextDecoder('utf-16le').decode(buf.subarray(2))),
      encoding: 'utf-16le',
    };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return {
      text: normalize(new TextDecoder('utf-16be').decode(buf.subarray(2))),
      encoding: 'utf-16be',
    };
  }

  // 2. BOM-less UTF-16 heuristic (zero byte ratio on even vs odd positions)
  const probeLen = Math.min(buf.length, 1024);
  let evenNulls = 0;
  let oddNulls = 0;
  for (let i = 0; i < probeLen; i++) {
    if (buf[i] === 0) {
      if (i % 2 === 0) evenNulls++;
      else oddNulls++;
    }
  }
  if (oddNulls > probeLen * 0.25 && evenNulls < probeLen * 0.05) {
    return {
      text: normalize(new TextDecoder('utf-16le').decode(buf)),
      encoding: 'utf-16le',
    };
  }
  if (evenNulls > probeLen * 0.25 && oddNulls < probeLen * 0.05) {
    return {
      text: normalize(new TextDecoder('utf-16be').decode(buf)),
      encoding: 'utf-16be',
    };
  }

  // 3. Strict UTF-8 validation
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text: normalize(utf8), encoding: 'utf-8' };
  } catch {
    // Non-UTF-8 legacy CJK encoding
  }

  // 4. Dual GB18030 vs Big5 scoring (GB18030 byte space overlaps Big5, so score both!)
  let gbText = null;
  let big5Text = null;
  try {
    gbText = new TextDecoder('gb18030', { fatal: true }).decode(buf);
  } catch {
    // Not valid GB18030
  }
  try {
    big5Text = new TextDecoder('big5', { fatal: true }).decode(buf);
  } catch {
    // Not valid Big5
  }

  if (gbText && big5Text) {
    const gbScore = scoreChineseText(gbText);
    const big5Score = scoreChineseText(big5Text);
    if (big5Score > gbScore) {
      return { text: normalize(big5Text), encoding: 'big5' };
    }
    return { text: normalize(gbText), encoding: 'gb18030' };
  }
  if (gbText) return { text: normalize(gbText), encoding: 'gb18030' };
  if (big5Text) return { text: normalize(big5Text), encoding: 'big5' };

  return {
    text: normalize(new TextDecoder('utf-8', { fatal: false }).decode(buf)),
    encoding: 'utf-8-lossy',
  };
}

function formatVttTimestamp(totalMs) {
  const safe = Math.max(0, Math.round(totalMs));
  const ms = safe % 1000;
  const totalSec = Math.floor(safe / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.floor(totalMin / 60);
  return `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function parseSrtTime(raw) {
  const m = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(raw.trim());
  if (!m) return null;
  const ms = Number(m[4].padEnd(3, '0').slice(0, 3));
  return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + ms;
}

function parseAssTime(raw) {
  const m = /(\d{1,2}):(\d{2}):(\d{2})\.(\d{1,3})/.exec(raw.trim());
  if (!m) return null;
  const frac =
    m[4].length === 2
      ? Number(m[4]) * 10
      : Number(m[4].padEnd(3, '0').slice(0, 3));
  return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + frac;
}

function cleanSrtCueText(raw) {
  return raw
    .replace(/\{\\an([789])\}/gi, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?(?:font|u)[^>]*>/gi, '')
    .trim();
}

export function srtToWebVtt(srtText) {
  const blocks = String(srtText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
    .split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l, idx) => !(idx === 0 && /^\d+$/.test(l.trim())));
    if (lines.length < 2) continue;
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;
    const [startRaw, endRaw] = lines[timingIdx].split('-->');
    const startMs = parseSrtTime(startRaw || '');
    const endMs = parseSrtTime((endRaw || '').trim().split(/\s+/)[0] || '');
    if (startMs === null || endMs === null || endMs <= startMs) continue;

    const rawBody = lines.slice(timingIdx + 1).join('\n');
    const topAligned = /\{\\an[789]\}/i.test(rawBody);
    const body = cleanSrtCueText(rawBody);
    if (!body) continue;

    cues.push(
      `${formatVttTimestamp(startMs)} --> ${formatVttTimestamp(endMs)}${topAligned ? ' line:8%' : ''}\n${body}`,
    );
  }

  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

export function assToWebVtt(assText) {
  const lines = String(assText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  let formatCols = [
    'Layer',
    'Start',
    'End',
    'Style',
    'Name',
    'MarginL',
    'MarginR',
    'MarginV',
    'Effect',
    'Text',
  ];
  let inEvents = false;
  const parsed = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\[Events\]$/i.test(trimmed)) {
      inEvents = true;
      continue;
    }
    if (/^\[.+\]$/.test(trimmed)) {
      inEvents = false;
      continue;
    }
    if (!inEvents) continue;

    if (/^Format:/i.test(trimmed)) {
      formatCols = trimmed
        .slice(7)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(trimmed)) continue;

    const payload = trimmed.slice(9).trim();
    const textIdx = formatCols.indexOf('text');
    const startIdx = formatCols.indexOf('start');
    const endIdx = formatCols.indexOf('end');
    if (textIdx === -1 || startIdx === -1 || endIdx === -1) continue;

    // Split only up to the Text column so commas inside dialogue stay intact.
    const parts = [];
    let cursor = 0;
    for (let c = 0; c < textIdx; c++) {
      const comma = payload.indexOf(',', cursor);
      if (comma === -1) break;
      parts.push(payload.slice(cursor, comma).trim());
      cursor = comma + 1;
    }
    parts.push(payload.slice(cursor));
    if (parts.length <= textIdx) continue;

    const startMs = parseAssTime(parts[startIdx]);
    const endMs = parseAssTime(parts[endIdx]);
    if (startMs === null || endMs === null || endMs <= startMs) continue;

    const rawText = parts[textIdx] || '';
    // Skip ASS vector drawing commands (\p1 .. \p9) so raw coordinates never print on screen.
    if (/\\p[1-9]\b/.test(rawText)) continue;

    const topAligned = /\\an[789]\b/.test(rawText);
    let italic = false;
    let bold = false;
    const body = rawText
      .replace(/\\N|\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/\{([^}]*)\}/g, (_match, tags) => {
        let out = '';
        if (/\\i1\b/.test(tags) && !italic) {
          italic = true;
          out += '<i>';
        } else if (/\\i0\b/.test(tags) && italic) {
          italic = false;
          out += '</i>';
        }
        if (/\\b1\b/.test(tags) && !bold) {
          bold = true;
          out += '<b>';
        } else if (/\\b0\b/.test(tags) && bold) {
          bold = false;
          out += '</b>';
        }
        return out;
      })
      .trim();

    let closedBody = body;
    if (italic) closedBody += '</i>';
    if (bold) closedBody += '</b>';
    const strippedCheck = closedBody.replace(/<\/?[ib]>/g, '').trim();
    if (!strippedCheck) continue;

    parsed.push({ startMs, endMs, topAligned, body: closedBody });
  }

  parsed.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const cues = parsed.map(
    (c) =>
      `${formatVttTimestamp(c.startMs)} --> ${formatVttTimestamp(c.endMs)}${c.topAligned ? ' line:8%' : ''}\n${c.body}`,
  );
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

export function subtitleToWebVtt(input, format = 'srt') {
  const { text, encoding } = decodeSubtitleBuffer(input);
  const fmt = String(format || 'srt').toLowerCase();
  if (fmt === 'vtt' || fmt === 'webvtt' || /^WEBVTT\b/.test(text.trimStart())) {
    const clean = /^WEBVTT\b/.test(text.trimStart())
      ? text
      : `WEBVTT\n\n${text}`;
    return { vtt: clean, encoding };
  }
  if (fmt === 'ass' || fmt === 'ssa' || text.includes('[Events]')) {
    return { vtt: assToWebVtt(text), encoding };
  }
  return { vtt: srtToWebVtt(text), encoding };
}
