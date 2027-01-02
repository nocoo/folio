import path from 'node:path';
import { isPortraitDimensions, pickBestExactCover } from './cover.mjs';
import { pinyinSortKey } from './pinyin.mjs';

export const YEAR_DIR_RE = /^\d{4}$/;

export const TIMELINE_PHOTO_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.heic',
  '.heif',
]);

export const TIMELINE_VIDEO_EXTS = new Set([
  '.mp4',
  '.mov',
  '.m4v',
  '.mkv',
  '.avi',
  '.webm',
]);

export const TIMELINE_RAW_EXTS = new Set([
  '.cr3',
  '.cr2',
  '.dng',
  '.nef',
  '.arw',
  '.raf',
  '.orf',
  '.rw2',
]);

export const TIMELINE_IGNORED_SUBDIRS = new Set([
  'originals',
  'original',
  '@eadir',
  '.thumbnails',
  '.thumbs',
  '__macosx',
]);

export const TIMELINE_RAW_SUBDIRS = new Set(['raw', 'raws', 'negatives']);

export const TIMELINE_SHALLOW_VIDEO_SUBDIRS = new Set([
  'gopro',
  'movs',
  'mov',
  'videos',
  'video',
  'clips',
  'mp4',
  'mp4s',
]);

export const collator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

export function isIgnoredEntry(name) {
  if (!name || typeof name !== 'string') return true;
  if (name.startsWith('.') || name.startsWith('._')) return true;
  if (name === '@eaDir' || name === 'Thumbs.db' || name === 'desktop.ini')
    return true;
  return false;
}

export function isYearDirName(name) {
  if (isIgnoredEntry(name)) return false;
  if (!YEAR_DIR_RE.test(name)) return false;
  const year = Number(name);
  return year >= 1900 && year <= 2199;
}

export function isTimelinePhoto(filename) {
  if (isIgnoredEntry(filename)) return false;
  return TIMELINE_PHOTO_EXTS.has(path.extname(filename).toLowerCase());
}

export function isTimelineVideo(filename) {
  if (isIgnoredEntry(filename)) return false;
  return TIMELINE_VIDEO_EXTS.has(path.extname(filename).toLowerCase());
}

export function isTimelineRaw(filename) {
  if (isIgnoredEntry(filename)) return false;
  return TIMELINE_RAW_EXTS.has(path.extname(filename).toLowerCase());
}

export function isTimelineSidecar(filename) {
  if (isIgnoredEntry(filename)) return false;
  return path.extname(filename).toLowerCase() === '.xmp';
}

export function fileStem(filename) {
  const base = path.basename(String(filename || ''));
  const ext = path.extname(base);
  return (ext ? base.slice(0, -ext.length) : base).toLowerCase();
}

export function fileExt(filename) {
  return path
    .extname(String(filename || ''))
    .replace(/^\./, '')
    .toLowerCase();
}

/**
 * Parses a timeline event folder under a 4-digit year directory:
 * - "2003-06-13"                  -> { eventDate: '2003-06-13', title: '2003-06-13', hasDatePrefix: true }
 * - "2021-01-24 City Museum"      -> { eventDate: '2021-01-24', title: 'City Museum', hasDatePrefix: true }
 * - "2021-01-24_26 Mountain Trip" -> { eventDate: '2021-01-24', title: 'Mountain Trip', hasDatePrefix: true }
 * - "iPhone"                      -> { eventDate: null, title: 'iPhone', hasDatePrefix: false }
 */
export function parseTimelineEventName(year, folderName) {
  const raw = String(folderName || '').trim();
  const safeYear =
    year !== null &&
    year !== undefined &&
    year !== '' &&
    Number.isInteger(Number(year)) &&
    Number(year) >= 1900
      ? Number(year)
      : null;

  const dateMatch =
    /^(\d{4})[-._](\d{1,2})[-._](\d{1,2})(?:[-_~]\d{1,2})?(?:[\s._-]+(.*))?$/.exec(
      raw,
    );
  if (dateMatch) {
    const y = Number(dateMatch[1]);
    const m = Number(dateMatch[2]);
    const d = Number(dateMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const eventDate = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const rest = (dateMatch[4] || '').trim();
      const title = rest || eventDate;
      return {
        year: safeYear ?? y,
        folderName: raw,
        eventDate,
        title,
        hasDatePrefix: true,
        sortKey: `${eventDate} ${pinyinSortKey(title)}`,
      };
    }
  }

  // Fallback for YYYY-MM or YYYY-MM <Title>
  const ymMatch = /^(\d{4})[-._](\d{1,2})(?:[\s._-]+(.*))?$/.exec(raw);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    if (m >= 1 && m <= 12) {
      const eventDate = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
      const rest = (ymMatch[3] || '').trim();
      const title = rest || `${y}-${String(m).padStart(2, '0')}`;
      return {
        year: safeYear ?? y,
        folderName: raw,
        eventDate,
        title,
        hasDatePrefix: true,
        sortKey: `${eventDate} ${pinyinSortKey(title)}`,
      };
    }
  }

  const title = raw || (safeYear ? String(safeYear) : 'Untitled');
  return {
    year: safeYear,
    folderName: raw,
    eventDate: null,
    title,
    hasDatePrefix: false,
    sortKey: `${safeYear || '0000'}-00-00 ${pinyinSortKey(title)}`,
  };
}

const PHOTO_EXT_PRIORITY = {
  jpg: 1,
  jpeg: 1,
  webp: 2,
  png: 3,
  heic: 4,
  heif: 5,
};

const RAW_EXT_PRIORITY = {
  cr3: 1,
  cr2: 2,
  dng: 3,
  nef: 4,
  arw: 5,
  raf: 6,
  orf: 7,
  rw2: 8,
};

function photoExtRank(ext) {
  return PHOTO_EXT_PRIORITY[ext] ?? 99;
}

function rawExtRank(ext) {
  return RAW_EXT_PRIORITY[ext] ?? 99;
}

export function formatIsoDate(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseEventDateToMs(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pairs top-level photos/videos, raw/ negatives, xmp sidecars, and Live Photo .mov clips
 * into a deduplicated, naturally ordered list of timeline assets.
 *
 * Pairing rules:
 * 1. Multiple finished photos with the same stem (e.g., IMG_0001.jpg + IMG_0001.heic)
 *    prefer the web-native JPG/JPEG as primary display frame so browsers render zero-cost.
 * 2. A .mov in the same folder with matching stem to a finished photo pairs as a Live Photo
 *    (kind = 'live_photo'), removing the .mov from standalone videos.
 * 3. A RAW file in raw/ (or same folder) with matching stem to a finished photo attaches
 *    as companion RAW metadata (rawRelPath / rawFormat / rawSizeBytes).
 * 4. An unmatched RAW file becomes a first-class browsable asset (kind = 'raw_photo').
 * 5. XMP sidecars attach to any asset with matching stem.
 */
export function pairTimelineEventFiles({
  topFiles = [],
  rawFiles = [],
  extraVideoFiles = [],
  eventDate = null,
  year = null,
}) {
  const photosByStem = new Map();
  const topVideos = [];
  const rawByStem = new Map();
  const xmpByStem = new Map();

  const registerRaw = (entry) => {
    const stem = fileStem(entry.filename);
    const ext = fileExt(entry.filename);
    const existing = rawByStem.get(stem);
    if (!existing || rawExtRank(ext) < rawExtRank(existing.ext)) {
      rawByStem.set(stem, { ...entry, stem, ext });
    }
  };

  const registerXmp = (entry) => {
    const stem = fileStem(entry.filename);
    if (!xmpByStem.has(stem)) {
      xmpByStem.set(stem, entry);
    }
  };

  for (const entry of topFiles) {
    if (isTimelinePhoto(entry.filename)) {
      const stem = fileStem(entry.filename);
      const ext = fileExt(entry.filename);
      const existing = photosByStem.get(stem);
      if (!existing) {
        photosByStem.set(stem, { primary: { ...entry, stem, ext }, alts: [] });
      } else if (photoExtRank(ext) < photoExtRank(existing.primary.ext)) {
        existing.alts.push(existing.primary);
        existing.primary = { ...entry, stem, ext };
      } else {
        existing.alts.push({ ...entry, stem, ext });
      }
    } else if (isTimelineVideo(entry.filename)) {
      topVideos.push({
        ...entry,
        stem: fileStem(entry.filename),
        ext: fileExt(entry.filename),
      });
    } else if (isTimelineRaw(entry.filename)) {
      registerRaw(entry);
    } else if (isTimelineSidecar(entry.filename)) {
      registerXmp(entry);
    }
  }

  for (const entry of rawFiles) {
    if (isTimelineRaw(entry.filename)) {
      registerRaw(entry);
    } else if (isTimelineSidecar(entry.filename)) {
      registerXmp(entry);
    }
  }

  // Pair same-folder .mov files with matching photo stems as Live Photos.
  const liveMovByStem = new Map();
  const standaloneVideos = [];
  for (const v of topVideos) {
    if (
      v.ext === 'mov' &&
      photosByStem.has(v.stem) &&
      !liveMovByStem.has(v.stem)
    ) {
      liveMovByStem.set(v.stem, v);
    } else {
      standaloneVideos.push(v);
    }
  }
  for (const extra of extraVideoFiles) {
    if (isTimelineVideo(extra.filename)) {
      standaloneVideos.push({
        ...extra,
        stem: fileStem(extra.filename),
        ext: fileExt(extra.filename),
      });
    }
  }

  const assets = [];
  const pairedRawStems = new Set();

  for (const [stem, group] of photosByStem.entries()) {
    const p = group.primary;
    const live = liveMovByStem.get(stem) || null;
    const raw = rawByStem.get(stem) || null;
    const xmp = xmpByStem.get(stem) || null;
    if (raw) pairedRawStems.add(stem);

    const extraBytes =
      group.alts.reduce((sum, a) => sum + (Number(a.sizeBytes) || 0), 0) +
      (live ? Number(live.sizeBytes) || 0 : 0) +
      (raw ? Number(raw.sizeBytes) || 0 : 0) +
      (xmp ? Number(xmp.sizeBytes) || 0 : 0);

    assets.push({
      kind: live ? 'live_photo' : 'photo',
      filename: p.filename,
      stem,
      relPath: p.relPath,
      ext: p.ext,
      width: p.width ?? null,
      height: p.height ?? null,
      durationSec: null,
      sizeBytes: Number(p.sizeBytes) || 0,
      totalBytes: (Number(p.sizeBytes) || 0) + extraBytes,
      mtimeMs: Number(p.mtimeMs) || 0,
      capturedAt: p.capturedAt ?? null,
      liveVideoRelPath: live ? live.relPath : null,
      liveVideoSizeBytes: live ? Number(live.sizeBytes) || 0 : 0,
      rawRelPath: raw ? raw.relPath : null,
      rawFormat: raw ? raw.ext.toUpperCase() : null,
      rawSizeBytes: raw ? Number(raw.sizeBytes) || 0 : 0,
      xmpRelPath: xmp ? xmp.relPath : null,
    });
  }

  // Unmatched RAW files become pure-RAW assets so RAW-only shoots stay fully browsable.
  for (const [stem, raw] of rawByStem.entries()) {
    if (pairedRawStems.has(stem)) continue;
    const xmp = xmpByStem.get(stem) || null;
    assets.push({
      kind: 'raw_photo',
      filename: raw.filename,
      stem,
      relPath: raw.relPath,
      ext: raw.ext,
      width: raw.width ?? null,
      height: raw.height ?? null,
      durationSec: null,
      sizeBytes: Number(raw.sizeBytes) || 0,
      totalBytes:
        (Number(raw.sizeBytes) || 0) + (xmp ? Number(xmp.sizeBytes) || 0 : 0),
      mtimeMs: Number(raw.mtimeMs) || 0,
      capturedAt: raw.capturedAt ?? null,
      liveVideoRelPath: null,
      liveVideoSizeBytes: 0,
      rawRelPath: raw.relPath,
      rawFormat: raw.ext.toUpperCase(),
      rawSizeBytes: Number(raw.sizeBytes) || 0,
      xmpRelPath: xmp ? xmp.relPath : null,
    });
  }

  for (const v of standaloneVideos) {
    assets.push({
      kind: 'video',
      filename: v.filename,
      stem: v.stem,
      relPath: v.relPath,
      ext: v.ext,
      width: v.width ?? null,
      height: v.height ?? null,
      durationSec: v.durationSec ?? null,
      sizeBytes: Number(v.sizeBytes) || 0,
      totalBytes: Number(v.sizeBytes) || 0,
      mtimeMs: Number(v.mtimeMs) || 0,
      capturedAt: v.capturedAt ?? null,
      liveVideoRelPath: null,
      liveVideoSizeBytes: 0,
      rawRelPath: null,
      rawFormat: null,
      rawSizeBytes: 0,
      xmpRelPath: null,
    });
  }

  const eventDateMs = parseEventDateToMs(eventDate);
  const yearFallbackMs =
    Number.isInteger(Number(year)) && Number(year) >= 1900
      ? Date.UTC(Number(year), 0, 1, 12, 0, 0)
      : 0;

  // Fill capturedAt deterministically: EXIF DateTimeOriginal -> eventDate -> file mtime -> year fallback.
  for (const asset of assets) {
    if (!asset.capturedAt) {
      if (eventDateMs) {
        asset.capturedAt = eventDateMs;
      } else if (asset.mtimeMs > 0) {
        asset.capturedAt = asset.mtimeMs;
      } else {
        asset.capturedAt = yearFallbackMs;
      }
    }
  }

  // Natural chronological ordering within an event: capturedAt (when real EXIF/mtime differs) then natural filename.
  assets.sort((a, b) => {
    const aHasRealTime = !eventDateMs && a.capturedAt > 0;
    const bHasRealTime = !eventDateMs && b.capturedAt > 0;
    if (aHasRealTime && bHasRealTime && a.capturedAt !== b.capturedAt) {
      return a.capturedAt - b.capturedAt;
    }
    return (
      collator.compare(a.filename, b.filename) ||
      a.relPath.localeCompare(b.relPath)
    );
  });

  let photoCount = 0;
  let liveCount = 0;
  let videoCount = 0;
  let rawCount = 0;
  let rawOnlyCount = 0;
  let sizeBytes = 0;
  let latestMtimeMs = 0;
  let earliestCaptured = Infinity;

  for (let i = 0; i < assets.length; i++) {
    const a = assets[i];
    a.idx = i;
    if (a.kind === 'photo') photoCount++;
    else if (a.kind === 'live_photo') {
      photoCount++;
      liveCount++;
    } else if (a.kind === 'raw_photo') {
      rawOnlyCount++;
      rawCount++;
    } else if (a.kind === 'video') {
      videoCount++;
    }
    if (a.kind !== 'raw_photo' && a.rawRelPath) {
      rawCount++;
    }
    sizeBytes += a.totalBytes;
    if (a.mtimeMs > latestMtimeMs) latestMtimeMs = a.mtimeMs;
    if (a.capturedAt > 0 && a.capturedAt < earliestCaptured) {
      earliestCaptured = a.capturedAt;
    }
  }

  const coverAsset = pickTimelineCover(assets);

  // Determine effective event date for chronological sorting (directory YYYY-MM-DD wins;
  // otherwise derive from earliest asset EXIF/mtime date clamped to that year when available).
  let effectiveDate = eventDate;
  if (!effectiveDate) {
    const inferred =
      Number.isFinite(earliestCaptured) && earliestCaptured > 0
        ? formatIsoDate(earliestCaptured)
        : formatIsoDate(latestMtimeMs);
    if (inferred && year && inferred.startsWith(`${year}-`)) {
      effectiveDate = inferred;
    } else if (year) {
      effectiveDate = `${year}-01-01`;
    } else {
      effectiveDate = inferred || '1970-01-01';
    }
  }

  return {
    assets,
    coverAsset,
    effectiveDate,
    photoCount,
    liveCount,
    videoCount,
    rawCount,
    rawOnlyCount,
    assetCount: assets.length,
    sizeBytes,
    latestMtimeMs,
  };
}

export function pickTimelineCover(assets) {
  if (!assets || !assets.length) return null;
  const photos = assets.filter(
    (a) => a.kind === 'photo' || a.kind === 'live_photo',
  );
  const exactPhoto = pickBestExactCover(photos, { allowHeic: true });
  if (exactPhoto) return exactPhoto;

  const portraitPhoto = photos.find((a) =>
    isPortraitDimensions(a.width, a.height),
  );
  if (portraitPhoto) return portraitPhoto;

  const raws = assets.filter((a) => a.kind === 'raw_photo');
  const portraitRaw = raws.find((a) => isPortraitDimensions(a.width, a.height));
  if (portraitRaw) return portraitRaw;

  return photos[0] || raws[0] || assets[0] || null;
}
