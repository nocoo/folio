import fs from 'node:fs/promises';
import path from 'node:path';
import {
  albumIdFor,
  artworkIdFor,
  attachmentIdFor,
  bookFileIdFor,
  bookIdFor,
  hashId,
  imageIdFor,
  mediaItemIdFor,
  seasonIdFor,
  subtitleIdFor,
  timelineAssetIdFor,
  timelineEventIdFor,
  titleIdFor,
  videoIdFor,
} from './db.mjs';
import {
  bookFormatOf,
  formatBookIndexFields,
  isIgnoredBookEntry,
  parseBookFileTitle,
  parseEpubMetadataAndCover,
  validBookFile,
  writeCachedBookCover,
} from './books.mjs';
import {
  isPortraitDimensions,
  pickBestExactCover,
  readImageDimensionsHeader,
  selectCoverCandidate,
} from './cover.mjs';
import {
  TIMELINE_IGNORED_SUBDIRS,
  TIMELINE_RAW_SUBDIRS,
  TIMELINE_SHALLOW_VIDEO_SUBDIRS,
  fileStem,
  isIgnoredEntry,
  isTimelinePhoto,
  isTimelineRaw,
  isTimelineSidecar,
  isTimelineVideo,
  isYearDirName,
  pairTimelineEventFiles,
  parseTimelineEventName,
  pickTimelineCover,
} from './timeline.mjs';
import {
  classifyAttachmentKind,
  classifyLocalArtwork,
  matchAttachmentToItem,
  matchSubtitleToItem,
  parseCinemaName,
  parseEpisodeFile,
  parseLocalNfo,
  parseSeasonFolder,
  parseSubtitleMeta,
  pickBestHdr,
  pickBestResolution,
  validAttachment,
  validCinemaVideo,
  validRadioAudio,
  validSubtitle,
} from './cinema.mjs';
import { initialLetter, pinyinSortKey } from './pinyin.mjs';
import {
  displayName,
  naturalSort,
  orderImages,
  validImage,
  validVideo,
} from './series/index.mjs';

export const hash = hashId;
export const ARCHIVE_ID_FILENAME = '.folio-archive-id';

export const ignore = (name) =>
  name.startsWith('._') || name === '.DS_Store' || name === '@eaDir';

function isContained(baseReal, targetReal) {
  const prefix = baseReal.endsWith(path.sep) ? baseReal : baseReal + path.sep;
  return targetReal === baseReal || targetReal.startsWith(prefix);
}

function isAbsentOrNonTargetError(error) {
  return !!error && ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code);
}

async function readArchiveId(baseReal) {
  try {
    const markerPath = path.join(baseReal, ARCHIVE_ID_FILENAME);
    const real = await fs.realpath(markerPath);
    if (!isContained(baseReal, real)) return null;
    const text = (await fs.readFile(real, 'utf8')).trim();
    return text || null;
  } catch (error) {
    if (isAbsentOrNonTargetError(error)) return null;
    throw error;
  }
}

export async function verifyArchiveRoot({
  repo,
  mediaRoot,
  persistedMediaRoot = null,
  indexedRoot = null,
  indexedArchiveId = null,
  hasIndexedData = null,
  mediaRootConfigured = null,
  seriesId = null,
  readOnly = false,
}) {
  const root = mediaRoot || repo.getSetting('mediaRoot');
  let baseReal;
  try {
    baseReal = await fs.realpath(root);
    const rootStat = await fs.stat(baseReal);
    if (!rootStat.isDirectory()) {
      throw Object.assign(new Error(`Media root is not a directory: ${root}`), {
        status: 503,
      });
    }
    await fs.readdir(baseReal);
  } catch (error) {
    if (error.status) throw error;
    throw Object.assign(new Error(`Media root is unavailable: ${root}`), {
      status: 503,
      cause: error,
    });
  }

  const expectedIndexed =
    indexedRoot !== null ? indexedRoot : repo.getMeta('indexed_root');
  const expectedArchiveId =
    indexedArchiveId !== null
      ? indexedArchiveId
      : repo.getMeta('indexed_archive_id');
  const configuredRoot =
    persistedMediaRoot !== null
      ? persistedMediaRoot
      : repo.getSetting('mediaRoot');
  const configuredReal = configuredRoot
    ? await fs.realpath(configuredRoot).catch(() => null)
    : null;
  const currentArchiveId = await readArchiveId(baseReal);
  const hasData =
    hasIndexedData !== null ? hasIndexedData : repo.hasIndexedData();
  const rootConfigured =
    mediaRootConfigured !== null
      ? mediaRootConfigured
      : repo.getMeta('media_root_configured') === '1';

  let switchingArchive = false;
  let preserveIndexedRoot = false;

  if (expectedIndexed) {
    if (baseReal === expectedIndexed) {
      // Validate archive identity marker even when the path itself did not change.
      if (expectedArchiveId && currentArchiveId !== expectedArchiveId) {
        throw Object.assign(
          new Error(
            `Archive identity mismatch at "${baseReal}": expected "${expectedArchiveId}", found "${currentArchiveId ?? 'none'}". Use an isolated --data-dir for a different archive.`,
          ),
          { status: 409 },
        );
      }
    } else {
      const sameArchiveIdentity =
        !!expectedArchiveId &&
        !!currentArchiveId &&
        currentArchiveId === expectedArchiveId;
      if (sameArchiveIdentity) {
        preserveIndexedRoot = !(configuredReal && baseReal === configuredReal);
      } else if (readOnly) {
        throw Object.assign(
          new Error(
            `Media root "${baseReal}" does not match indexed archive root "${expectedIndexed}".`,
          ),
          { status: 409 },
        );
      } else {
        const explicitRootSwitch =
          !!configuredReal && baseReal === configuredReal;
        if (!explicitRootSwitch) {
          throw Object.assign(
            new Error(
              `Media root "${baseReal}" does not match indexed archive root "${expectedIndexed}". Switch archives explicitly via config mediaRoot, use an isolated --data-dir, or mount an archive with matching ${ARCHIVE_ID_FILENAME}.`,
            ),
            { status: 409 },
          );
        }
        if (seriesId !== null) {
          throw Object.assign(
            new Error(
              `Cannot switch archive root with a scoped scan ("${seriesId}"); run a full scan to replace the archive index cleanly.`,
            ),
            { status: 409 },
          );
        }
        switchingArchive = true;
      }
    }
  } else if (hasData) {
    // Populated legacy database upgraded without indexed_root: require verified configured archive.
    if (!configuredReal) {
      throw Object.assign(
        new Error(
          'Populated archive has no verifiable root binding; configure mediaRoot to the existing archive or use an isolated --data-dir.',
        ),
        { status: 409 },
      );
    }
    if (baseReal !== configuredReal) {
      const configuredArchiveId = await readArchiveId(configuredReal).catch(
        () => null,
      );
      const sameAsConfigured =
        !!configuredArchiveId &&
        !!currentArchiveId &&
        configuredArchiveId === currentArchiveId;
      if (!sameAsConfigured) {
        throw Object.assign(
          new Error(
            `Media root "${baseReal}" does not match configured archive root "${configuredReal}" for this populated database.`,
          ),
          { status: 409 },
        );
      }
      preserveIndexedRoot = true;
    }
  } else if (rootConfigured && configuredReal && baseReal !== configuredReal) {
    // Empty DB with an explicitly configured existing mediaRoot must not bind to a different root.
    const configuredArchiveId = await readArchiveId(configuredReal).catch(
      () => null,
    );
    const sameAsConfigured =
      !!configuredArchiveId &&
      !!currentArchiveId &&
      configuredArchiveId === currentArchiveId;
    if (!sameAsConfigured) {
      throw Object.assign(
        new Error(
          `Media root "${baseReal}" does not match configured mediaRoot "${configuredReal}". Update mediaRoot via config or use an isolated --data-dir.`,
        ),
        { status: 409 },
      );
    }
    preserveIndexedRoot = true;
  }

  return {
    baseReal,
    archiveId: currentArchiveId,
    switchingArchive,
    preserveIndexedRoot,
  };
}

async function containedDirDetailed(baseReal, absDir) {
  try {
    const real = await fs.realpath(absDir);
    if (!isContained(baseReal, real)) return { ok: false, reason: 'outside' };
    const stat = await fs.stat(real);
    return stat.isDirectory()
      ? { ok: true, path: real }
      : { ok: false, reason: 'not-dir' };
  } catch (error) {
    if (isAbsentOrNonTargetError(error)) {
      return { ok: false, reason: 'missing' };
    }
    return { ok: false, reason: 'io', error };
  }
}

async function containedFileStatDetailed(baseReal, absFile) {
  try {
    const real = await fs.realpath(absFile);
    if (!isContained(baseReal, real)) return { ok: false, reason: 'outside' };
    const stat = await fs.stat(real);
    return stat.isFile()
      ? {
          ok: true,
          realPath: real,
          sizeBytes: stat.size,
          mtimeMs: Math.floor(stat.mtimeMs),
        }
      : { ok: false, reason: 'not-file' };
  } catch (error) {
    if (isAbsentOrNonTargetError(error)) {
      return { ok: false, reason: 'missing' };
    }
    return { ok: false, reason: 'io', error };
  }
}

async function resolveSourceDetailed(baseReal, source) {
  if (source.dir === '.' || source.dir === './') {
    return { status: 'found', name: '', path: baseReal };
  }
  let entries;
  try {
    entries = await fs.readdir(baseReal, { withFileTypes: true });
  } catch (error) {
    if (isAbsentOrNonTargetError(error)) return { status: 'missing' };
    return { status: 'io', error };
  }
  const candidates = entries.filter(
    (entry) => entry.isDirectory() || entry.isSymbolicLink(),
  );
  const exact = candidates.find((entry) => entry.name === source.dir);
  const matching =
    exact ||
    candidates.find(
      (entry) =>
        entry.name.toLocaleLowerCase('en-US') ===
        source.dir.toLocaleLowerCase('en-US'),
    );
  if (!matching) return { status: 'missing' };
  const full = path.join(baseReal, matching.name);
  const res = await containedDirDetailed(baseReal, full);
  if (res.ok) return { status: 'found', name: matching.name, path: res.path };
  if (res.reason === 'io') return { status: 'io', error: res.error };
  return { status: 'missing' };
}

export async function resolveSource(root, source) {
  const baseReal = await fs.realpath(root).catch(() => null);
  if (!baseReal) return null;
  const res = await resolveSourceDetailed(baseReal, source);
  return res.status === 'found' ? { name: res.name, path: res.path } : null;
}

export async function safePath(root, relative) {
  if (
    typeof relative !== 'string' ||
    relative.includes('\0') ||
    relative.split(/[\\/]/).includes('..') ||
    path.isAbsolute(relative)
  )
    throw Object.assign(new Error('Invalid media path'), { status: 403 });
  const base = await fs.realpath(root);
  const target = await fs.realpath(path.join(base, relative));
  if (!isContained(base, target))
    throw Object.assign(new Error('Media path outside root'), { status: 403 });
  return target;
}

async function scanSeriesDisk({
  adapter,
  baseReal,
  repo,
  readDimensions,
  coverProbe = readImageDimensionsHeader,
}) {
  const sourceStatus = [];
  const readableSources = [];
  const albums = [];
  const videos = [];
  const unparsed = [];
  const readErrors = [];
  const failedAlbumPaths = new Set();
  const failedVideoPaths = new Set();

  for (const source of adapter.sources) {
    const located = await resolveSourceDetailed(baseReal, source);
    if (located.status !== 'found') {
      if (located.status === 'io') {
        readErrors.push({
          seriesId: adapter.id,
          path: source.dir,
          code: located.error?.code || 'EIO',
          message: located.error?.message || 'Read error',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }

    let entries;
    try {
      entries = await fs.readdir(located.path, { withFileTypes: true });
    } catch (error) {
      if (!isAbsentOrNonTargetError(error)) {
        readErrors.push({
          seriesId: adapter.id,
          path: located.name,
          code: error?.code || 'EIO',
          message: error?.message || 'Read error',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }

    sourceStatus.push({ dir: source.dir, found: true });
    readableSources.push({
      dir: source.dir,
      locatedName: located.name,
      kind: source.kind,
      group: source.group,
    });

    for (const entry of entries) {
      if (ignore(entry.name)) continue;

      if (source.kind === 'video') {
        if (!validVideo(entry.name)) continue;
        const relPath = path.posix.join(located.name, entry.name);
        const statRes = await containedFileStatDetailed(
          baseReal,
          path.join(located.path, entry.name),
        );
        if (!statRes.ok) {
          if (statRes.reason === 'io') {
            failedVideoPaths.add(relPath);
            readErrors.push({
              seriesId: adapter.id,
              path: relPath,
              code: statRes.error?.code || 'EIO',
              message: statRes.error?.message || 'Read error',
            });
          }
          continue;
        }
        const parsed = adapter.parseVideoFile(source, entry.name);
        if (!parsed) {
          unparsed.push({
            seriesId: adapter.id,
            dir: located.name,
            entry: entry.name,
          });
          continue;
        }
        videos.push({
          id: videoIdFor(adapter.id, relPath),
          seriesId: adapter.id,
          sourceDir: source.dir,
          parsed,
          group: source.group,
          name: entry.name,
          title: parsed.title || entry.name,
          sortKey: pinyinSortKey(parsed.title || entry.name),
          number: parsed.number ?? null,
          date: parsed.date || null,
          relPath,
          sizeBytes: statRes.sizeBytes,
          mtimeMs: statRes.mtimeMs,
        });
        continue;
      }

      const relPath = path.posix.join(located.name, entry.name);
      const dirRes = await containedDirDetailed(
        baseReal,
        path.join(located.path, entry.name),
      );
      if (!dirRes.ok) {
        if (dirRes.reason === 'io') {
          failedAlbumPaths.add(relPath);
          readErrors.push({
            seriesId: adapter.id,
            path: relPath,
            code: dirRes.error?.code || 'EIO',
            message: dirRes.error?.message || 'Read error',
          });
        }
        continue;
      }
      const fullAlbumDir = dirRes.path;
      const parsed = adapter.parsePhotoSet(source, entry.name);
      if (!parsed) {
        unparsed.push({
          seriesId: adapter.id,
          dir: located.name,
          entry: entry.name,
        });
        continue;
      }

      let children;
      try {
        children = await fs.readdir(fullAlbumDir, { withFileTypes: true });
      } catch (error) {
        if (!isAbsentOrNonTargetError(error)) {
          failedAlbumPaths.add(relPath);
          readErrors.push({
            seriesId: adapter.id,
            path: relPath,
            code: error?.code || 'EIO',
            message: error?.message || 'Read error',
          });
        }
        continue;
      }

      let albumHadIoError = false;
      const fileEntries = (
        await Promise.all(
          children.map(async (child) => {
            if (!validImage(child.name)) return null;
            const statRes = await containedFileStatDetailed(
              baseReal,
              path.join(fullAlbumDir, child.name),
            );
            if (!statRes.ok) {
              if (statRes.reason === 'io') {
                albumHadIoError = true;
                readErrors.push({
                  seriesId: adapter.id,
                  path: path.posix.join(relPath, child.name),
                  code: statRes.error?.code || 'EIO',
                  message: statRes.error?.message || 'Read error',
                });
              }
              return null;
            }
            return {
              filename: child.name,
              realPath: statRes.realPath,
              sizeBytes: statRes.sizeBytes,
              mtimeMs: statRes.mtimeMs,
            };
          }),
        )
      ).filter(Boolean);

      if (albumHadIoError) {
        // Preserve existing album and image rows instead of treating unreadable files as deleted.
        failedAlbumPaths.add(relPath);
        continue;
      }

      const orderedNames = orderImages(fileEntries.map((f) => f.filename));
      const statMap = new Map(fileEntries.map((f) => [f.filename, f]));
      const id = albumIdFor(adapter.id, relPath);

      const existingMeta = new Map();
      if (!repo.closed) {
        for (const r of repo.db
          .prepare(
            'SELECT filename, width, height, size_bytes, mtime_ms FROM images WHERE album_id = ?',
          )
          .all(id)) {
          existingMeta.set(r.filename, r);
        }
      }

      const images = await Promise.all(
        orderedNames.map(async (filename, idx) => {
          const stat = statMap.get(filename);
          const imgId = imageIdFor(id, filename);
          let width = null;
          let height = null;
          const cached = existingMeta.get(filename);
          if (
            cached &&
            cached.width &&
            cached.height &&
            cached.size_bytes === stat.sizeBytes &&
            cached.mtime_ms === stat.mtimeMs
          ) {
            width = cached.width;
            height = cached.height;
          } else if (readDimensions) {
            const dims = await readDimensions(stat.realPath);
            if (dims) {
              width = dims[0];
              height = dims[1];
            }
          }
          return {
            id: imgId,
            idx,
            filename,
            sizeBytes: stat.sizeBytes,
            mtimeMs: stat.mtimeMs,
            width,
            height,
          };
        }),
      );

      const pickedCover = await selectCoverCandidate(images, {
        allowLooseCover: true,
        probeDimensions:
          !readDimensions && coverProbe
            ? (img) => coverProbe(statMap.get(img.filename)?.realPath)
            : null,
        onDimensions: (img, w, h) => {
          img.width = w;
          img.height = h;
        },
        fallbackToFirst: true,
      });
      const coverIndex = pickedCover ? pickedCover.idx : 0;
      const coverImageId = pickedCover ? pickedCover.id : null;

      albums.push({
        id,
        seriesId: adapter.id,
        sourceDir: source.dir,
        parsed,
        group: source.group,
        kind: source.kind,
        name: entry.name,
        title: parsed.title || entry.name,
        initialLetter: initialLetter(parsed.title || entry.name),
        sortKey: pinyinSortKey(parsed.title || entry.name),
        number: parsed.number ?? null,
        date: parsed.date || null,
        free: !!parsed.free,
        relPath,
        coverImageId,
        coverIndex,
        sizeBytes: images.reduce(
          (sum, img) => sum + (Number(img.sizeBytes) || 0),
          0,
        ),
        images,
      });
    }
  }

  return {
    sourceStatus,
    readableSources,
    albums,
    videos,
    unparsed,
    readErrors,
    failedAlbumPaths,
    failedVideoPaths,
  };
}

function albumChanged(existing, next, modelId, existingImages) {
  if (!existing) return true;
  if (
    existing.model_id !== modelId ||
    existing.group_name !== next.group ||
    existing.kind !== next.kind ||
    existing.name !== next.name ||
    existing.title !== next.title ||
    (existing.initial_letter ?? '') !== next.initialLetter ||
    (existing.sort_key ?? '') !== next.sortKey ||
    (existing.issue_number ?? null) !== next.number ||
    (existing.release_date ?? null) !== next.date ||
    !!existing.is_free !== next.free ||
    (existing.source_dir ?? null) !== next.sourceDir ||
    (existing.cover_image_id ?? null) !== next.coverImageId ||
    existing.cover_index !== next.coverIndex ||
    existing.image_count !== next.images.length ||
    (existing.size_bytes ?? 0) !== next.sizeBytes
  ) {
    return true;
  }
  if (existingImages.length !== next.images.length) return true;
  for (let i = 0; i < next.images.length; i++) {
    const a = existingImages[i];
    const b = next.images[i];
    if (
      a.id !== b.id ||
      a.idx !== b.idx ||
      a.size_bytes !== b.sizeBytes ||
      a.mtime_ms !== b.mtimeMs
    ) {
      return true;
    }
  }
  return false;
}

function sourceOwnerDir(row) {
  return (
    row.source_dir ||
    String(row.rel_path || '').split('/')[0] ||
    ''
  ).toLocaleLowerCase('en-US');
}

async function readOptionalNfo(baseReal, absPath) {
  try {
    const stat = await containedFileStatDetailed(baseReal, absPath);
    if (!stat.ok || stat.sizeBytes > 256 * 1024) return null;
    const text = await fs.readFile(stat.realPath, 'utf8');
    return parseLocalNfo(text);
  } catch {
    return null;
  }
}

async function readSubtitleSubdir(baseReal, parentAbs, relPrefix) {
  const subs = [];
  let entries;
  try {
    entries = await fs.readdir(parentAbs, { withFileTypes: true });
  } catch {
    return subs;
  }
  for (const entry of entries) {
    if (ignore(entry.name) || !validSubtitle(entry.name)) continue;
    const stat = await containedFileStatDetailed(
      baseReal,
      path.join(parentAbs, entry.name),
    );
    if (!stat.ok) continue;
    subs.push({
      filename: entry.name,
      relPath: `${relPrefix}/${entry.name}`,
      sizeBytes: stat.sizeBytes,
      mtimeMs: stat.mtimeMs,
      ...parseSubtitleMeta(entry.name),
    });
  }
  return subs;
}

function summarizeCinemaItems(items, folderParsed) {
  const containerCounts = new Map();
  const containers = [];
  const resolutions = [folderParsed.resolution];
  const hdrs = [folderParsed.hdrTag];
  let videoCodecTag = folderParsed.videoCodecTag;
  let audioTag = folderParsed.audioTag;
  let sizeBytes = 0;
  let latestMtimeMs = 0;
  let subtitleCount = 0;
  let hasBilingualSub = false;
  const subLangSet = new Set();
  let directCount = 0;

  for (const item of items) {
    sizeBytes += item.sizeBytes;
    if (item.mtimeMs > latestMtimeMs) latestMtimeMs = item.mtimeMs;
    if (item.container) {
      const c = item.container.toLowerCase();
      containerCounts.set(c, (containerCounts.get(c) || 0) + 1);
      if (!containers.includes(c)) containers.push(c);
    }
    if (item.resolution) resolutions.push(item.resolution);
    if (item.hdrTag) hdrs.push(item.hdrTag);
    if (!videoCodecTag && item.videoCodec) videoCodecTag = item.videoCodec;
    if (!audioTag && item.audioCodec) audioTag = item.audioCodec;
    if (item.webPlayable) directCount++;
    subtitleCount += item.subtitles.length;
    for (const sub of item.subtitles) {
      if (sub.isBilingual) hasBilingualSub = true;
      if (sub.lang) subLangSet.add(sub.lang);
    }
  }

  let primaryContainer = '';
  let maxCount = 0;
  for (const [c, cnt] of containerCounts) {
    if (cnt > maxCount) {
      maxCount = cnt;
      primaryContainer = c;
    }
  }

  return {
    resolution: pickBestResolution(resolutions),
    hdrTag: pickBestHdr(hdrs),
    primaryContainer,
    containers,
    videoCodecTag: videoCodecTag || null,
    audioTag: audioTag || null,
    hasSubtitles: subtitleCount > 0,
    subtitleCount,
    subtitleLangs: [...subLangSet].sort(),
    hasBilingualSub,
    webPlayable: items.length > 0 && directCount === items.length,
    sizeBytes,
    latestMtimeMs,
  };
}

function joinRel(prefix, part) {
  return prefix ? `${prefix}/${part}` : part;
}

async function resolveLocalPosterArtwork(candidates, coverProbe) {
  if (!candidates.length) return null;
  candidates.sort((a, b) => naturalSort(a.filename, b.filename));
  return selectCoverCandidate(candidates, {
    allowPosterAliases: true,
    probeDimensions: coverProbe ? (c) => coverProbe(c.absPath) : null,
    fallbackToFirst: false,
  });
}

async function scanCinemaSeriesDisk({
  adapter,
  baseReal,
  coverProbe = readImageDimensionsHeader,
}) {
  const sourceStatus = [];
  const readableSources = [];
  const titles = [];
  const readErrors = [];
  const failedTitleDirs = new Set();

  for (const source of adapter.sources) {
    if (source.kind !== 'cinema_folder' && source.kind !== 'cinema_tv') {
      continue;
    }
    const located = await resolveSourceDetailed(baseReal, source);
    if (located.status !== 'found') {
      if (located.status === 'io') {
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: source.dir,
          code: located.error?.code || 'IO_ERROR',
          message: located.error?.message || 'Unable to read source directory',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }
    sourceStatus.push({ dir: source.dir, found: true });

    let topEntries;
    try {
      topEntries = await fs.readdir(located.path, { withFileTypes: true });
    } catch (error) {
      readErrors.push({
        seriesId: adapter.id,
        sourceDir: source.dir,
        relPath: located.name || source.dir,
        code: error?.code || 'IO_ERROR',
        message: error?.message || 'Unable to list source directory',
      });
      continue;
    }

    readableSources.push({
      dir: source.dir,
      locatedName: located.name,
      kind: source.kind,
    });

    const folderEntries = topEntries
      .filter((e) => !ignore(e.name) && (e.isDirectory() || e.isSymbolicLink()))
      .sort((a, b) => naturalSort(a.name, b.name));

    for (const folder of folderEntries) {
      const folderRel = joinRel(located.name, folder.name);
      const folderCheck = await containedDirDetailed(
        baseReal,
        path.join(located.path, folder.name),
      );
      if (!folderCheck.ok) {
        if (folderCheck.reason === 'io') {
          failedTitleDirs.add(folderRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: folderRel,
            code: folderCheck.error?.code || 'IO_ERROR',
            message: folderCheck.error?.message || 'Unable to inspect folder',
          });
        }
        continue;
      }

      if (source.kind === 'cinema_folder') {
        let entries;
        try {
          entries = await fs.readdir(folderCheck.path, { withFileTypes: true });
        } catch (error) {
          failedTitleDirs.add(folderRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: folderRel,
            code: error?.code || 'IO_ERROR',
            message: error?.message || 'Unable to read cinema folder',
          });
          continue;
        }

        const rawItems = [];
        const rawSubtitles = [];
        const artworks = [];
        const posterCandidates = [];
        const nfoCandidates = [];

        for (const entry of entries) {
          if (ignore(entry.name)) continue;
          const abs = path.join(folderCheck.path, entry.name);
          if (
            (entry.isDirectory() || entry.isSymbolicLink()) &&
            /^(?:subs?|subtitles?|字幕)$/iu.test(entry.name)
          ) {
            const subDir = await containedDirDetailed(baseReal, abs);
            if (subDir.ok) {
              const nested = await readSubtitleSubdir(
                baseReal,
                subDir.path,
                `${folderRel}/${entry.name}`,
              );
              rawSubtitles.push(...nested);
            }
            continue;
          }
          if (!entry.isFile() && !entry.isSymbolicLink()) continue;

          if (validCinemaVideo(entry.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (!stat.ok) continue;
            const parsedEp = parseEpisodeFile(entry.name);
            rawItems.push({
              ...parsedEp,
              relPath: `${folderRel}/${entry.name}`,
              sizeBytes: stat.sizeBytes,
              mtimeMs: stat.mtimeMs,
              subtitles: [],
            });
          } else if (validSubtitle(entry.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (!stat.ok) continue;
            rawSubtitles.push({
              filename: entry.name,
              relPath: `${folderRel}/${entry.name}`,
              sizeBytes: stat.sizeBytes,
              mtimeMs: stat.mtimeMs,
              ...parseSubtitleMeta(entry.name),
            });
          } else if (/\.nfo$/i.test(entry.name)) {
            nfoCandidates.push(abs);
          } else {
            const role = classifyLocalArtwork(entry.name);
            if (role === 'poster') {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (stat.ok) {
                posterCandidates.push({
                  filename: entry.name,
                  absPath: stat.realPath,
                  relPath: `${folderRel}/${entry.name}`,
                  mtimeMs: stat.mtimeMs,
                });
              }
            } else if (role) {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (stat.ok) {
                artworks.push({
                  role,
                  relPath: `${folderRel}/${entry.name}`,
                  mtimeMs: stat.mtimeMs,
                });
              }
            } else if (validImage(entry.name)) {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (stat.ok) {
                posterCandidates.push({
                  filename: entry.name,
                  absPath: stat.realPath,
                  relPath: `${folderRel}/${entry.name}`,
                  mtimeMs: stat.mtimeMs,
                });
              }
            }
          }
        }

        if (rawItems.length === 0) continue;

        const chosenPoster = await resolveLocalPosterArtwork(
          posterCandidates,
          coverProbe,
        );
        if (chosenPoster) {
          artworks.push({
            role: 'poster',
            relPath: chosenPoster.relPath,
            mtimeMs: chosenPoster.mtimeMs,
          });
        }

        rawItems.sort(
          (a, b) =>
            (a.episodeNumber ?? Number.MAX_SAFE_INTEGER) -
              (b.episodeNumber ?? Number.MAX_SAFE_INTEGER) ||
            (a.airDate || '').localeCompare(b.airDate || '') ||
            naturalSort(a.filename, b.filename),
        );

        for (const sub of rawSubtitles) {
          const owner = matchSubtitleToItem(sub.filename, rawItems);
          if (owner) owner.subtitles.push(sub);
        }

        let nfo = null;
        if (nfoCandidates.length > 0) {
          const preferred =
            nfoCandidates.find((p) => /(?:^|[/\\])movie\.nfo$/i.test(p)) ||
            nfoCandidates[0];
          nfo = await readOptionalNfo(baseReal, preferred);
        }

        const parsed = parseCinemaName(folder.name);
        const titleText = nfo?.title || parsed.title;
        const originalTitle = nfo?.originalTitle || parsed.originalTitle;
        const year = nfo?.year ?? parsed.year;
        const summary = summarizeCinemaItems(rawItems, parsed);
        const titleId = titleIdFor(adapter.id, folderRel);

        const items = rawItems.map((it, idx) => {
          const itemId = mediaItemIdFor(adapter.id, it.relPath);
          return {
            id: itemId,
            seriesId: adapter.id,
            titleId,
            seasonId: null,
            episodeNumber: it.episodeNumber,
            partIndex: idx + 1,
            filename: it.filename,
            title: rawItems.length === 1 ? titleText : it.title,
            sortKey: pinyinSortKey(
              rawItems.length === 1 ? titleText : it.title,
            ),
            airDate: it.airDate,
            relPath: it.relPath,
            container: it.container,
            resolution: it.resolution || summary.resolution,
            hdrTag: it.hdrTag || summary.hdrTag,
            videoCodec: it.videoCodecTag,
            audioCodec: it.audioTag,
            webPlayable: it.webPlayable,
            sizeBytes: it.sizeBytes,
            mtimeMs: it.mtimeMs,
            subtitles: it.subtitles.map((sub) => ({
              id: subtitleIdFor(itemId, sub.relPath),
              itemId,
              titleId,
              ...sub,
            })),
          };
        });

        titles.push({
          id: titleId,
          seriesId: adapter.id,
          kind: items.length === 1 ? 'movie' : 'collection',
          group: source.group,
          sourceDir: source.dir,
          relDir: folderRel,
          rawName: folder.name,
          title: titleText,
          originalTitle,
          initialLetter: initialLetter(titleText),
          sortKey: pinyinSortKey(titleText),
          year,
          ...summary,
          seasonCount: 0,
          itemCount: items.length,
          overview: nfo?.overview || '',
          rating: nfo?.rating ?? null,
          genres: nfo?.genres || [],
          collectionName: nfo?.collectionName || null,
          tmdbId: nfo?.tmdbId ?? null,
          imdbId: nfo?.imdbId || null,
          metadataSource: nfo ? 'nfo' : 'folder',
          seasons: [],
          items,
          artworks,
        });
      } else if (source.kind === 'cinema_tv') {
        let showEntries;
        try {
          showEntries = await fs.readdir(folderCheck.path, {
            withFileTypes: true,
          });
        } catch (error) {
          failedTitleDirs.add(folderRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: folderRel,
            code: error?.code || 'IO_ERROR',
            message: error?.message || 'Unable to read TV show folder',
          });
          continue;
        }

        const titleId = titleIdFor(adapter.id, folderRel);
        const showArtworks = [];
        const showPosterCandidates = [];
        let showNfo = null;
        const seasonDirs = [];

        for (const entry of showEntries) {
          if (ignore(entry.name)) continue;
          const abs = path.join(folderCheck.path, entry.name);
          if (entry.isDirectory() || entry.isSymbolicLink()) {
            const seasonParsed = parseSeasonFolder(entry.name);
            if (seasonParsed) {
              seasonDirs.push({ ...seasonParsed, abs });
            }
          } else if (entry.isFile() || entry.isSymbolicLink()) {
            if (/^tvshow\.nfo$/i.test(entry.name)) {
              showNfo = await readOptionalNfo(baseReal, abs);
            } else {
              const role = classifyLocalArtwork(entry.name);
              if (role === 'poster') {
                const stat = await containedFileStatDetailed(baseReal, abs);
                if (stat.ok) {
                  showPosterCandidates.push({
                    filename: entry.name,
                    absPath: stat.realPath,
                    relPath: `${folderRel}/${entry.name}`,
                    mtimeMs: stat.mtimeMs,
                  });
                }
              } else if (role) {
                const stat = await containedFileStatDetailed(baseReal, abs);
                if (stat.ok) {
                  showArtworks.push({
                    role,
                    relPath: `${folderRel}/${entry.name}`,
                    mtimeMs: stat.mtimeMs,
                  });
                }
              } else if (validImage(entry.name)) {
                const stat = await containedFileStatDetailed(baseReal, abs);
                if (stat.ok) {
                  showPosterCandidates.push({
                    filename: entry.name,
                    absPath: stat.realPath,
                    relPath: `${folderRel}/${entry.name}`,
                    mtimeMs: stat.mtimeMs,
                  });
                }
              }
            }
          }
        }

        seasonDirs.sort(
          (a, b) =>
            Number(a.seasonNumber === 0) - Number(b.seasonNumber === 0) ||
            a.seasonNumber - b.seasonNumber,
        );

        const seasons = [];
        const allItems = [];

        for (const sDir of seasonDirs) {
          const seasonRel = `${folderRel}/${sDir.name}`;
          const seasonCheck = await containedDirDetailed(baseReal, sDir.abs);
          if (!seasonCheck.ok) continue;

          let sEntries;
          try {
            sEntries = await fs.readdir(seasonCheck.path, {
              withFileTypes: true,
            });
          } catch (error) {
            failedTitleDirs.add(folderRel);
            readErrors.push({
              seriesId: adapter.id,
              sourceDir: source.dir,
              relPath: seasonRel,
              code: error?.code || 'IO_ERROR',
              message: error?.message || 'Unable to read season directory',
            });
            continue;
          }

          const rawItems = [];
          const rawSubs = [];
          for (const entry of sEntries) {
            if (ignore(entry.name)) continue;
            const abs = path.join(seasonCheck.path, entry.name);
            if (
              (entry.isDirectory() || entry.isSymbolicLink()) &&
              /^(?:subs?|subtitles?|字幕)$/iu.test(entry.name)
            ) {
              const subDir = await containedDirDetailed(baseReal, abs);
              if (subDir.ok) {
                rawSubs.push(
                  ...(await readSubtitleSubdir(
                    baseReal,
                    subDir.path,
                    `${seasonRel}/${entry.name}`,
                  )),
                );
              }
              continue;
            }
            if (!entry.isFile() && !entry.isSymbolicLink()) continue;
            if (validCinemaVideo(entry.name)) {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (!stat.ok) continue;
              const parsedEp = parseEpisodeFile(entry.name);
              rawItems.push({
                ...parsedEp,
                relPath: `${seasonRel}/${entry.name}`,
                sizeBytes: stat.sizeBytes,
                mtimeMs: stat.mtimeMs,
                subtitles: [],
              });
            } else if (validSubtitle(entry.name)) {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (!stat.ok) continue;
              rawSubs.push({
                filename: entry.name,
                relPath: `${seasonRel}/${entry.name}`,
                sizeBytes: stat.sizeBytes,
                mtimeMs: stat.mtimeMs,
                ...parseSubtitleMeta(entry.name),
              });
            }
          }

          if (rawItems.length === 0) continue;

          rawItems.sort(
            (a, b) =>
              (a.episodeNumber ?? Number.MAX_SAFE_INTEGER) -
                (b.episodeNumber ?? Number.MAX_SAFE_INTEGER) ||
              (a.airDate || '').localeCompare(b.airDate || '') ||
              naturalSort(a.filename, b.filename),
          );

          for (const sub of rawSubs) {
            const owner = matchSubtitleToItem(sub.filename, rawItems);
            if (owner) owner.subtitles.push(sub);
          }

          const seasonId = seasonIdFor(titleId, sDir.seasonNumber);
          let seasonSize = 0;
          for (let idx = 0; idx < rawItems.length; idx++) {
            const it = rawItems[idx];
            seasonSize += it.sizeBytes;
            const itemId = mediaItemIdFor(adapter.id, it.relPath);
            allItems.push({
              id: itemId,
              seriesId: adapter.id,
              titleId,
              seasonId,
              episodeNumber: it.episodeNumber ?? idx + 1,
              partIndex: idx + 1,
              filename: it.filename,
              title: it.title,
              sortKey: pinyinSortKey(it.title),
              airDate: it.airDate,
              relPath: it.relPath,
              container: it.container,
              resolution: it.resolution,
              hdrTag: it.hdrTag,
              videoCodec: it.videoCodecTag,
              audioCodec: it.audioTag,
              webPlayable: it.webPlayable,
              sizeBytes: it.sizeBytes,
              mtimeMs: it.mtimeMs,
              subtitles: it.subtitles.map((sub) => ({
                id: subtitleIdFor(itemId, sub.relPath),
                itemId,
                titleId,
                ...sub,
              })),
            });
          }

          seasons.push({
            id: seasonId,
            titleId,
            seasonNumber: sDir.seasonNumber,
            name: sDir.name,
            title: sDir.title,
            relDir: seasonRel,
            itemCount: rawItems.length,
            sizeBytes: seasonSize,
          });
        }

        if (allItems.length === 0) continue;

        const chosenShowPoster = await resolveLocalPosterArtwork(
          showPosterCandidates,
          coverProbe,
        );
        if (chosenShowPoster) {
          showArtworks.push({
            role: 'poster',
            relPath: chosenShowPoster.relPath,
            mtimeMs: chosenShowPoster.mtimeMs,
          });
        }

        const parsed = parseCinemaName(folder.name);
        const titleText = showNfo?.title || parsed.title;
        const originalTitle = showNfo?.originalTitle || parsed.originalTitle;
        const year = showNfo?.year ?? parsed.year;
        const summary = summarizeCinemaItems(allItems, parsed);

        titles.push({
          id: titleId,
          seriesId: adapter.id,
          kind: 'show',
          group: source.group,
          sourceDir: source.dir,
          relDir: folderRel,
          rawName: folder.name,
          title: titleText,
          originalTitle,
          initialLetter: initialLetter(titleText),
          sortKey: pinyinSortKey(titleText),
          year,
          ...summary,
          seasonCount: seasons.length,
          itemCount: allItems.length,
          overview: showNfo?.overview || '',
          rating: showNfo?.rating ?? null,
          genres: showNfo?.genres || [],
          collectionName: showNfo?.collectionName || null,
          tmdbId: showNfo?.tmdbId ?? null,
          imdbId: showNfo?.imdbId || null,
          metadataSource: showNfo ? 'nfo' : 'folder',
          seasons,
          items: allItems,
          artworks: showArtworks,
        });
      }
    }
  }

  return {
    isCinema: true,
    sourceStatus,
    readableSources,
    titles,
    albums: [],
    videos: [],
    unparsed: [],
    readErrors,
    failedAlbumPaths: new Set(),
    failedVideoPaths: new Set(),
    failedTitleDirs,
  };
}

async function scanLearningSeriesDisk({
  adapter,
  baseReal,
  mode,
  coverProbe = readImageDimensionsHeader,
}) {
  const isRadio = mode === 'radio';
  const isItemFile = isRadio ? validRadioAudio : validCinemaVideo;
  const acceptedKinds = isRadio
    ? new Set(['radio', 'cinema_folder', 'cinema_tv'])
    : new Set(['courses', 'cinema_folder', 'cinema_tv']);

  const sourceStatus = [];
  const readableSources = [];
  const titles = [];
  const readErrors = [];
  const failedTitleDirs = new Set();

  const sources = adapter.sources?.length
    ? adapter.sources
    : [
        {
          dir: '.',
          kind: isRadio ? 'radio' : 'courses',
          group: adapter.name || (isRadio ? 'Radio' : 'Courses'),
        },
      ];

  for (const source of sources) {
    if (!acceptedKinds.has(source.kind)) continue;
    const located = await resolveSourceDetailed(baseReal, source);
    if (located.status !== 'found') {
      if (located.status === 'io') {
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: source.dir,
          code: located.error?.code || 'IO_ERROR',
          message: located.error?.message || 'Unable to read source directory',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }
    sourceStatus.push({ dir: source.dir, found: true });

    let topEntries;
    try {
      topEntries = await fs.readdir(located.path, { withFileTypes: true });
    } catch (error) {
      readErrors.push({
        seriesId: adapter.id,
        sourceDir: source.dir,
        relPath: located.name || source.dir,
        code: error?.code || 'IO_ERROR',
        message: error?.message || 'Unable to list source directory',
      });
      continue;
    }

    readableSources.push({
      dir: source.dir,
      locatedName: located.name,
      kind: source.kind,
    });

    const folderEntries = topEntries
      .filter(
        (e) =>
          !ignore(e.name) &&
          !e.name.startsWith('.') &&
          e.name !== '#recycle' &&
          (e.isDirectory() || e.isSymbolicLink()),
      )
      .sort((a, b) => naturalSort(a.name, b.name));

    for (const folder of folderEntries) {
      const folderRel = joinRel(located.name, folder.name);
      const folderCheck = await containedDirDetailed(
        baseReal,
        path.join(located.path, folder.name),
      );
      if (!folderCheck.ok) {
        if (folderCheck.reason === 'io') {
          failedTitleDirs.add(folderRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: folderRel,
            code: folderCheck.error?.code || 'IO_ERROR',
            message: folderCheck.error?.message || 'Unable to inspect folder',
          });
        }
        continue;
      }

      let entries;
      try {
        entries = await fs.readdir(folderCheck.path, { withFileTypes: true });
      } catch (error) {
        failedTitleDirs.add(folderRel);
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: folderRel,
          code: error?.code || 'IO_ERROR',
          message: error?.message || 'Unable to read folder',
        });
        continue;
      }

      const titleId = titleIdFor(adapter.id, folderRel);
      const rootItems = [];
      const rootSubs = [];
      const rootAttachments = [];
      const artworks = [];
      const explicitPosterCandidates = [];
      const looseRootImages = [];
      const chapterDirs = [];

      for (const entry of entries) {
        if (
          ignore(entry.name) ||
          entry.name.startsWith('.') ||
          entry.name === '#recycle' ||
          entry.name.endsWith('.part')
        ) {
          continue;
        }
        const abs = path.join(folderCheck.path, entry.name);
        if (entry.isDirectory() || entry.isSymbolicLink()) {
          if (/^(?:subs?|subtitles?|字幕)$/iu.test(entry.name)) {
            if (!isRadio) {
              const subDir = await containedDirDetailed(baseReal, abs);
              if (subDir.ok) {
                const nested = await readSubtitleSubdir(
                  baseReal,
                  subDir.path,
                  `${folderRel}/${entry.name}`,
                );
                rootSubs.push(...nested);
              }
            }
          } else {
            const subDir = await containedDirDetailed(baseReal, abs);
            if (subDir.ok) {
              chapterDirs.push({ name: entry.name, abs: subDir.path });
            }
          }
          continue;
        }
        if (!entry.isFile() && !entry.isSymbolicLink()) continue;

        if (isItemFile(entry.name)) {
          const stat = await containedFileStatDetailed(baseReal, abs);
          if (!stat.ok) continue;
          const parsedEp = parseEpisodeFile(entry.name);
          rootItems.push({
            ...parsedEp,
            relPath: `${folderRel}/${entry.name}`,
            sizeBytes: stat.sizeBytes,
            mtimeMs: stat.mtimeMs,
            subtitles: [],
          });
        } else if (!isRadio && validSubtitle(entry.name)) {
          const stat = await containedFileStatDetailed(baseReal, abs);
          if (!stat.ok) continue;
          rootSubs.push({
            filename: entry.name,
            relPath: `${folderRel}/${entry.name}`,
            sizeBytes: stat.sizeBytes,
            mtimeMs: stat.mtimeMs,
            ...parseSubtitleMeta(entry.name),
          });
        } else {
          const role = classifyLocalArtwork(entry.name);
          if (role === 'poster') {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (stat.ok) {
              explicitPosterCandidates.push({
                filename: entry.name,
                absPath: stat.realPath,
                relPath: `${folderRel}/${entry.name}`,
                mtimeMs: stat.mtimeMs,
              });
            }
          } else if (role) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (stat.ok) {
              artworks.push({
                role,
                relPath: `${folderRel}/${entry.name}`,
                mtimeMs: stat.mtimeMs,
              });
            }
          } else {
            const isImg = validImage(entry.name);
            const isAtt = validAttachment(entry.name);
            if (isImg || isAtt) {
              const stat = await containedFileStatDetailed(baseReal, abs);
              if (stat.ok) {
                if (isImg) {
                  looseRootImages.push({
                    filename: entry.name,
                    absPath: stat.realPath,
                    relPath: `${folderRel}/${entry.name}`,
                    sizeBytes: stat.sizeBytes,
                    mtimeMs: stat.mtimeMs,
                  });
                }
                if (isAtt) {
                  rootAttachments.push({
                    filename: entry.name,
                    ext: path
                      .extname(entry.name)
                      .replace(/^\./, '')
                      .toLowerCase(),
                    kind: classifyAttachmentKind(entry.name),
                    relPath: `${folderRel}/${entry.name}`,
                    sizeBytes: stat.sizeBytes,
                    mtimeMs: stat.mtimeMs,
                  });
                }
              }
            }
          }
        }
      }

      chapterDirs.sort((a, b) => naturalSort(a.name, b.name));

      const seasons = [];
      const allItems = [];
      const allAttachments = [];

      for (let cIdx = 0; cIdx < chapterDirs.length; cIdx++) {
        const ch = chapterDirs[cIdx];
        const seasonRel = `${folderRel}/${ch.name}`;
        let cEntries;
        try {
          cEntries = await fs.readdir(ch.abs, { withFileTypes: true });
        } catch (error) {
          failedTitleDirs.add(folderRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: seasonRel,
            code: error?.code || 'IO_ERROR',
            message: error?.message || 'Unable to read chapter directory',
          });
          continue;
        }

        const rawItems = [];
        const rawSubs = [];
        const rawAtts = [];

        for (const entry of cEntries) {
          if (
            ignore(entry.name) ||
            entry.name.startsWith('.') ||
            entry.name === '#recycle' ||
            entry.name.endsWith('.part')
          ) {
            continue;
          }
          const abs = path.join(ch.abs, entry.name);
          if (
            !isRadio &&
            (entry.isDirectory() || entry.isSymbolicLink()) &&
            /^(?:subs?|subtitles?|字幕)$/iu.test(entry.name)
          ) {
            const subDir = await containedDirDetailed(baseReal, abs);
            if (subDir.ok) {
              rawSubs.push(
                ...(await readSubtitleSubdir(
                  baseReal,
                  subDir.path,
                  `${seasonRel}/${entry.name}`,
                )),
              );
            }
            continue;
          }
          if (!entry.isFile() && !entry.isSymbolicLink()) continue;

          if (isItemFile(entry.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (!stat.ok) continue;
            const parsedEp = parseEpisodeFile(entry.name);
            rawItems.push({
              ...parsedEp,
              relPath: `${seasonRel}/${entry.name}`,
              sizeBytes: stat.sizeBytes,
              mtimeMs: stat.mtimeMs,
              subtitles: [],
            });
          } else if (!isRadio && validSubtitle(entry.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (!stat.ok) continue;
            rawSubs.push({
              filename: entry.name,
              relPath: `${seasonRel}/${entry.name}`,
              sizeBytes: stat.sizeBytes,
              mtimeMs: stat.mtimeMs,
              ...parseSubtitleMeta(entry.name),
            });
          } else if (
            validAttachment(entry.name) &&
            !classifyLocalArtwork(entry.name)
          ) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (stat.ok) {
              rawAtts.push({
                filename: entry.name,
                ext: path.extname(entry.name).replace(/^\./, '').toLowerCase(),
                kind: classifyAttachmentKind(entry.name),
                relPath: `${seasonRel}/${entry.name}`,
                sizeBytes: stat.sizeBytes,
                mtimeMs: stat.mtimeMs,
              });
            }
          }
        }

        if (rawItems.length === 0) continue;

        rawItems.sort(
          (a, b) =>
            (a.episodeNumber ?? Number.MAX_SAFE_INTEGER) -
              (b.episodeNumber ?? Number.MAX_SAFE_INTEGER) ||
            (a.airDate || '').localeCompare(b.airDate || '') ||
            naturalSort(a.filename, b.filename),
        );

        for (const sub of rawSubs) {
          const owner = matchSubtitleToItem(sub.filename, rawItems);
          if (owner) owner.subtitles.push(sub);
        }

        const seasonNumber = seasons.length + 1;
        const seasonId = seasonIdFor(titleId, seasonNumber);
        let seasonSize = 0;

        const mappedChapterItems = rawItems.map((it, idx) => {
          seasonSize += it.sizeBytes;
          const itemId = mediaItemIdFor(adapter.id, it.relPath);
          return {
            raw: it,
            item: {
              id: itemId,
              seriesId: adapter.id,
              titleId,
              seasonId,
              episodeNumber: it.episodeNumber ?? idx + 1,
              partIndex: idx + 1,
              filename: it.filename,
              title: it.title,
              sortKey: pinyinSortKey(it.title),
              airDate: it.airDate,
              relPath: it.relPath,
              container: it.container,
              resolution: it.resolution,
              hdrTag: it.hdrTag,
              videoCodec: it.videoCodecTag,
              audioCodec: it.audioTag,
              webPlayable: it.webPlayable,
              sizeBytes: it.sizeBytes,
              mtimeMs: it.mtimeMs,
              subtitles: it.subtitles.map((sub) => ({
                id: subtitleIdFor(itemId, sub.relPath),
                itemId,
                titleId,
                ...sub,
              })),
            },
          };
        });

        for (const { item } of mappedChapterItems) {
          allItems.push(item);
        }

        for (const att of rawAtts) {
          const ownerRaw = matchAttachmentToItem(att.filename, rawItems);
          const ownerItemId = ownerRaw
            ? mappedChapterItems.find((x) => x.raw === ownerRaw)?.item.id ||
              null
            : null;
          allAttachments.push({
            id: attachmentIdFor(titleId, att.relPath),
            seriesId: adapter.id,
            titleId,
            seasonId,
            itemId: ownerItemId,
            ...att,
          });
        }

        seasons.push({
          id: seasonId,
          titleId,
          seasonNumber,
          name: ch.name,
          title: ch.name,
          relDir: seasonRel,
          itemCount: rawItems.length,
          sizeBytes: seasonSize,
        });
      }

      if (rootItems.length > 0) {
        rootItems.sort(
          (a, b) =>
            (a.episodeNumber ?? Number.MAX_SAFE_INTEGER) -
              (b.episodeNumber ?? Number.MAX_SAFE_INTEGER) ||
            (a.airDate || '').localeCompare(b.airDate || '') ||
            naturalSort(a.filename, b.filename),
        );
        for (const sub of rootSubs) {
          const owner = matchSubtitleToItem(sub.filename, rootItems);
          if (owner) owner.subtitles.push(sub);
        }
      }

      if (allItems.length === 0 && rootItems.length === 0) continue;

      const standaloneRootImages = looseRootImages.filter(
        (img) => !matchAttachmentToItem(img.filename, rootItems),
      );
      const chosenPoster = await resolveLocalPosterArtwork(
        [...explicitPosterCandidates, ...standaloneRootImages],
        coverProbe,
      );
      if (chosenPoster) {
        artworks.push({
          role: 'poster',
          relPath: chosenPoster.relPath,
          mtimeMs: chosenPoster.mtimeMs,
        });
      }
      const chosenPosterRel = chosenPoster ? chosenPoster.relPath : null;

      const parsed = parseCinemaName(folder.name);
      const titleText = parsed.title || folder.name;
      const mappedRootItems = rootItems.map((it, idx) => {
        const itemId = mediaItemIdFor(adapter.id, it.relPath);
        return {
          raw: it,
          item: {
            id: itemId,
            seriesId: adapter.id,
            titleId,
            seasonId: null,
            episodeNumber: it.episodeNumber ?? idx + 1,
            partIndex: idx + 1,
            filename: it.filename,
            title:
              seasons.length === 0 && rootItems.length === 1
                ? titleText
                : it.title,
            sortKey: pinyinSortKey(
              seasons.length === 0 && rootItems.length === 1
                ? titleText
                : it.title,
            ),
            airDate: it.airDate,
            relPath: it.relPath,
            container: it.container,
            resolution: it.resolution,
            hdrTag: it.hdrTag,
            videoCodec: it.videoCodecTag,
            audioCodec: it.audioTag,
            webPlayable: it.webPlayable,
            sizeBytes: it.sizeBytes,
            mtimeMs: it.mtimeMs,
            subtitles: it.subtitles.map((sub) => ({
              id: subtitleIdFor(itemId, sub.relPath),
              itemId,
              titleId,
              ...sub,
            })),
          },
        };
      });

      for (const { item } of mappedRootItems) {
        allItems.push(item);
      }

      for (const att of rootAttachments) {
        if (chosenPosterRel && att.relPath === chosenPosterRel) continue;
        const ownerRaw = matchAttachmentToItem(att.filename, rootItems);
        const ownerItemId = ownerRaw
          ? mappedRootItems.find((x) => x.raw === ownerRaw)?.item.id || null
          : null;
        allAttachments.push({
          id: attachmentIdFor(titleId, att.relPath),
          seriesId: adapter.id,
          titleId,
          seasonId: null,
          itemId: ownerItemId,
          ...att,
        });
      }

      const summary = summarizeCinemaItems(allItems, parsed);
      const kind =
        seasons.length > 0
          ? 'show'
          : allItems.length === 1
            ? 'movie'
            : 'collection';

      titles.push({
        id: titleId,
        seriesId: adapter.id,
        kind,
        group: source.group,
        sourceDir: source.dir,
        relDir: folderRel,
        rawName: folder.name,
        title: titleText,
        originalTitle: parsed.originalTitle,
        initialLetter: initialLetter(titleText),
        sortKey: pinyinSortKey(titleText),
        year: parsed.year,
        ...summary,
        seasonCount: seasons.length,
        itemCount: allItems.length,
        overview: '',
        rating: null,
        genres: [],
        collectionName: null,
        tmdbId: null,
        imdbId: null,
        metadataSource: 'folder',
        seasons,
        items: allItems,
        attachments: allAttachments,
        artworks,
      });
    }
  }

  return {
    isCinema: true,
    sourceStatus,
    readableSources,
    titles,
    albums: [],
    videos: [],
    unparsed: [],
    readErrors,
    failedAlbumPaths: new Set(),
    failedVideoPaths: new Set(),
    failedTitleDirs,
  };
}

async function scanBooksSeriesDisk({
  adapter,
  baseReal,
  repo,
  dataDir,
  coverProbe = readImageDimensionsHeader,
}) {
  const sourceStatus = [];
  const readableSources = [];
  const books = [];
  const readErrors = [];
  const failedBookDirs = new Set();
  const bookCache = repo ? repo.getBookCache(adapter.id) : new Map();

  const sources = adapter.sources?.length
    ? adapter.sources
    : [{ dir: '.', kind: 'books', group: adapter.name || 'Books' }];

  for (const source of sources) {
    if (source.kind !== 'books') continue;
    const located = await resolveSourceDetailed(baseReal, source);
    if (located.status !== 'found') {
      if (located.status === 'io') {
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: source.dir,
          code: located.error?.code || 'IO_ERROR',
          message: located.error?.message || 'Unable to read books root',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }
    sourceStatus.push({ dir: source.dir, found: true });

    let categoryEntries;
    try {
      categoryEntries = await fs.readdir(located.path, { withFileTypes: true });
    } catch (error) {
      readErrors.push({
        seriesId: adapter.id,
        sourceDir: source.dir,
        relPath: located.name || source.dir,
        code: error?.code || 'IO_ERROR',
        message: error?.message || 'Unable to list books directory',
      });
      continue;
    }

    readableSources.push({
      dir: source.dir,
      locatedName: located.name,
      kind: source.kind,
    });

    const categories = categoryEntries
      .filter(
        (e) =>
          !isIgnoredBookEntry(e.name) &&
          (e.isDirectory() || e.isSymbolicLink()),
      )
      .sort((a, b) => naturalSort(a.name, b.name));

    for (const catEntry of categories) {
      const catRel = joinRel(located.name, catEntry.name);
      const catCheck = await containedDirDetailed(
        baseReal,
        path.join(located.path, catEntry.name),
      );
      if (!catCheck.ok) {
        if (catCheck.reason === 'io') {
          failedBookDirs.add(catRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: catRel,
            code: catCheck.error?.code || 'IO_ERROR',
            message: catCheck.error?.message || 'Unable to inspect category',
          });
        }
        continue;
      }

      let workEntries;
      try {
        workEntries = await fs.readdir(catCheck.path, { withFileTypes: true });
      } catch (error) {
        failedBookDirs.add(catRel);
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: catRel,
          code: error?.code || 'IO_ERROR',
          message: error?.message || 'Unable to read category directory',
        });
        continue;
      }

      const works = workEntries
        .filter(
          (e) =>
            !isIgnoredBookEntry(e.name) &&
            (e.isDirectory() || e.isSymbolicLink()),
        )
        .sort((a, b) => naturalSort(a.name, b.name));

      for (const workEntry of works) {
        const workRel = joinRel(catRel, workEntry.name);
        const workCheck = await containedDirDetailed(
          baseReal,
          path.join(catCheck.path, workEntry.name),
        );
        if (!workCheck.ok) {
          if (workCheck.reason === 'io') {
            failedBookDirs.add(workRel);
            readErrors.push({
              seriesId: adapter.id,
              sourceDir: source.dir,
              relPath: workRel,
              code: workCheck.error?.code || 'IO_ERROR',
              message:
                workCheck.error?.message || 'Unable to inspect book folder',
            });
          }
          continue;
        }

        let files;
        try {
          files = await fs.readdir(workCheck.path, { withFileTypes: true });
        } catch (error) {
          failedBookDirs.add(workRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: workRel,
            code: error?.code || 'IO_ERROR',
            message: error?.message || 'Unable to read book directory',
          });
          continue;
        }

        const rawBookFiles = [];
        const localImages = [];

        for (const f of files) {
          if (isIgnoredBookEntry(f.name)) continue;
          if (!f.isFile() && !f.isSymbolicLink()) continue;
          const abs = path.join(workCheck.path, f.name);
          if (validBookFile(f.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (!stat.ok) continue;
            rawBookFiles.push({
              filename: f.name,
              title: parseBookFileTitle(f.name),
              format: bookFormatOf(f.name),
              relPath: `${workRel}/${f.name}`,
              absPath: stat.realPath,
              sizeBytes: stat.sizeBytes,
              mtimeMs: stat.mtimeMs,
            });
          } else if (validImage(f.name)) {
            const stat = await containedFileStatDetailed(baseReal, abs);
            if (stat.ok) {
              localImages.push({
                filename: f.name,
                absPath: stat.realPath,
                relPath: `${workRel}/${f.name}`,
                mtimeMs: stat.mtimeMs,
              });
            }
          }
        }

        if (rawBookFiles.length === 0) continue;

        rawBookFiles.sort((a, b) => naturalSort(a.filename, b.filename));
        localImages.sort((a, b) => naturalSort(a.filename, b.filename));

        const bookId = bookIdFor(adapter.id, workRel);
        const formats = [...new Set(rawBookFiles.map((f) => f.format))];
        const primaryFormat = formats.includes('epub') ? 'epub' : 'pdf';
        const sizeBytes = rawBookFiles.reduce((s, f) => s + f.sizeBytes, 0);
        let latestMtimeMs = rawBookFiles.reduce(
          (m, f) => Math.max(m, f.mtimeMs),
          0,
        );
        const localCover = await selectCoverCandidate(localImages, {
          allowLooseCover: false,
          probeDimensions: coverProbe ? (img) => coverProbe(img.absPath) : null,
          fallbackToFirst: false,
        });
        if (localCover && localCover.mtimeMs > latestMtimeMs) {
          latestMtimeMs = localCover.mtimeMs;
        }

        const cached = bookCache.get(workRel);
        let opfTitle = '';
        let author = '';
        let publisher = '';
        let language = '';
        let hasCover = Boolean(localCover);
        let coverSource = localCover ? 'local' : null;
        let coverRelPath = localCover ? localCover.relPath : null;
        let coverCacheRel = null;
        let coverMtimeMs = localCover ? localCover.mtimeMs : 0;

        const firstEpub = rawBookFiles.find((f) => f.format === 'epub') || null;
        const canReuseCached =
          cached &&
          cached.sizeBytes === sizeBytes &&
          cached.latestMtimeMs === latestMtimeMs &&
          (!firstEpub ||
            localCover ||
            cached.coverSource !== 'epub' ||
            (cached.coverCacheRel &&
              dataDir &&
              (await fs
                .stat(path.join(dataDir, 'cache', cached.coverCacheRel))
                .then((s) => s.isFile() && s.size > 0)
                .catch(() => false))));

        if (canReuseCached) {
          opfTitle = cached.opfTitle;
          author = cached.author;
          publisher = cached.publisher;
          language = cached.language;
          if (
            !localCover &&
            cached.coverSource === 'epub' &&
            cached.coverCacheRel
          ) {
            hasCover = true;
            coverSource = 'epub';
            coverCacheRel = cached.coverCacheRel;
            coverMtimeMs = cached.coverMtimeMs || latestMtimeMs;
          }
        } else if (firstEpub) {
          const epubMeta = await parseEpubMetadataAndCover(firstEpub.absPath, {
            extractCover: !localCover && Boolean(dataDir),
          });
          opfTitle = epubMeta.opfTitle || '';
          author = epubMeta.author || '';
          publisher = epubMeta.publisher || '';
          language = epubMeta.language || '';
          if (
            !localCover &&
            epubMeta.coverBuffer &&
            epubMeta.coverExt &&
            dataDir
          ) {
            const relKey = await writeCachedBookCover(
              dataDir,
              bookId,
              epubMeta.coverBuffer,
              epubMeta.coverExt,
            );
            if (relKey) {
              hasCover = true;
              coverSource = 'epub';
              coverCacheRel = relKey;
              coverMtimeMs = firstEpub.mtimeMs;
            }
          }
        }

        const idxFields = formatBookIndexFields(workEntry.name, catEntry.name);
        books.push({
          id: bookId,
          seriesId: adapter.id,
          sourceDir: source.dir || '.',
          category: catEntry.name,
          categorySort: idxFields.categorySort,
          folderName: workEntry.name,
          title: workEntry.name,
          opfTitle,
          initialLetter: idxFields.initialLetter,
          sortKey: idxFields.sortKey,
          author,
          publisher,
          language,
          primaryFormat,
          formats,
          volumeCount: rawBookFiles.length,
          isMultiVolume: rawBookFiles.length > 1,
          sizeBytes,
          latestMtimeMs,
          hasCover,
          coverSource,
          coverRelPath,
          coverCacheRel,
          coverMtimeMs,
          relDir: workRel,
          files: rawBookFiles.map((f, idx) => ({
            id: bookFileIdFor(bookId, f.relPath),
            bookId,
            seriesId: adapter.id,
            idx: idx + 1,
            filename: f.filename,
            title: f.title,
            format: f.format,
            relPath: f.relPath,
            sizeBytes: f.sizeBytes,
            mtimeMs: f.mtimeMs,
          })),
        });
      }
    }
  }

  return {
    isBooks: true,
    sourceStatus,
    readableSources,
    books,
    titles: [],
    albums: [],
    videos: [],
    unparsed: [],
    readErrors,
    failedAlbumPaths: new Set(),
    failedVideoPaths: new Set(),
    failedTitleDirs: new Set(),
    failedBookDirs,
  };
}

async function scanTimelineSeriesDisk({
  adapter,
  baseReal,
  repo,
  readDimensions,
  coverProbe = readImageDimensionsHeader,
  readExifMeta = null,
}) {
  const sourceStatus = [];
  const readableSources = [];
  const events = [];
  const readErrors = [];
  const failedEventDirs = new Set();

  const timelineSources = adapter.sources.filter(
    (s) => s.kind === 'timeline_year',
  );
  const activeSources = timelineSources.length
    ? timelineSources
    : [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }];

  const assetCache = !repo.closed
    ? repo.getTimelineAssetCache(adapter.id)
    : new Map();

  const enrichFileEntry = async (
    entry,
    { allowExifSample = false, exifSamplesRef },
  ) => {
    const cached = assetCache.get(entry.relPath);
    if (
      cached &&
      cached.sizeBytes === entry.sizeBytes &&
      cached.mtimeMs === entry.mtimeMs
    ) {
      entry.width = cached.width;
      entry.height = cached.height;
      entry.capturedAt = cached.capturedAt;
      return entry;
    }
    const isVisual =
      isTimelinePhoto(entry.filename) || isTimelineRaw(entry.filename);
    if (!isVisual) return entry;

    if (readDimensions) {
      try {
        const dims = await readDimensions(entry.realPath);
        if (dims) {
          entry.width = dims[0];
          entry.height = dims[1];
        }
      } catch {
        // Ignore corrupt image header during scan.
      }
      if (readExifMeta) {
        try {
          const exif = readExifMeta(entry.realPath);
          if (exif?.capturedAt) entry.capturedAt = exif.capturedAt;
        } catch {
          // Ignore EXIF read failures.
        }
      }
    } else if (readExifMeta && allowExifSample && exifSamplesRef.count < 16) {
      exifSamplesRef.count++;
      try {
        const exif = readExifMeta(entry.realPath);
        if (exif?.capturedAt) entry.capturedAt = exif.capturedAt;
      } catch {
        // Ignore EXIF read failures.
      }
    }
    return entry;
  };

  for (const source of activeSources) {
    const located = await resolveSourceDetailed(baseReal, source);
    if (located.status !== 'found') {
      if (located.status === 'io') {
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: source.dir,
          code: located.error?.code || 'IO_ERROR',
          message: located.error?.message || 'Unable to read timeline source',
        });
      }
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }
    sourceStatus.push({ dir: source.dir, found: true });

    let topEntries;
    try {
      topEntries = await fs.readdir(located.path, { withFileTypes: true });
    } catch (error) {
      readErrors.push({
        seriesId: adapter.id,
        sourceDir: source.dir,
        relPath: located.name || source.dir,
        code: error?.code || 'IO_ERROR',
        message: error?.message || 'Unable to list timeline root',
      });
      continue;
    }

    readableSources.push({
      dir: source.dir,
      locatedName: located.name,
      kind: source.kind,
    });

    // Strictly scan only 4-digit year directories (e.g. 2003..2024).
    const yearEntries = topEntries
      .filter(
        (e) => (e.isDirectory() || e.isSymbolicLink()) && isYearDirName(e.name),
      )
      .sort((a, b) => Number(b.name) - Number(a.name));

    for (const yearEntry of yearEntries) {
      const year = Number(yearEntry.name);
      const yearRel = joinRel(located.name, yearEntry.name);
      const yearCheck = await containedDirDetailed(
        baseReal,
        path.join(located.path, yearEntry.name),
      );
      if (!yearCheck.ok) {
        if (yearCheck.reason === 'io') {
          failedEventDirs.add(yearRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: yearRel,
            code: yearCheck.error?.code || 'IO_ERROR',
            message: yearCheck.error?.message || 'Unable to inspect year dir',
          });
        }
        continue;
      }

      let yearChildren;
      try {
        yearChildren = await fs.readdir(yearCheck.path, {
          withFileTypes: true,
        });
      } catch (error) {
        failedEventDirs.add(yearRel);
        readErrors.push({
          seriesId: adapter.id,
          sourceDir: source.dir,
          relPath: yearRel,
          code: error?.code || 'IO_ERROR',
          message: error?.message || 'Unable to read year directory',
        });
        continue;
      }

      const looseYearTopFiles = [];
      const eventFolders = [];
      for (const child of yearChildren) {
        if (isIgnoredEntry(child.name)) continue;
        const lower = child.name.toLowerCase();
        if (child.isDirectory() || child.isSymbolicLink()) {
          if (TIMELINE_IGNORED_SUBDIRS.has(lower)) continue;
          eventFolders.push(child);
        } else if (child.isFile()) {
          if (
            isTimelinePhoto(child.name) ||
            isTimelineVideo(child.name) ||
            isTimelineRaw(child.name) ||
            isTimelineSidecar(child.name)
          ) {
            const stat = await containedFileStatDetailed(
              baseReal,
              path.join(yearCheck.path, child.name),
            );
            if (stat.ok) {
              looseYearTopFiles.push({
                filename: child.name,
                relPath: `${yearRel}/${child.name}`,
                realPath: stat.realPath,
                sizeBytes: stat.sizeBytes,
                mtimeMs: stat.mtimeMs,
              });
            }
          }
        }
      }

      eventFolders.sort((a, b) => naturalSort(a.name, b.name));

      const buildEventRecord = async ({
        eventRel,
        folderName,
        parsedEvent,
        topFiles,
        rawFiles,
        extraVideoFiles,
      }) => {
        const exifSamplesRef = { count: 0 };
        const allowExifSample = !parsedEvent.hasDatePrefix;
        const topPhotoStems = new Set(
          topFiles
            .filter((f) => isTimelinePhoto(f.filename))
            .map((f) => fileStem(f.filename)),
        );
        for (const f of topFiles) {
          await enrichFileEntry(f, { allowExifSample, exifSamplesRef });
        }
        for (const f of rawFiles) {
          if (!topPhotoStems.has(fileStem(f.filename))) {
            await enrichFileEntry(f, { allowExifSample, exifSamplesRef });
          }
        }

        const paired = pairTimelineEventFiles({
          topFiles,
          rawFiles,
          extraVideoFiles,
          eventDate: parsedEvent.eventDate,
          year,
        });
        if (!paired.assets.length) return;

        let chosenCover = paired.coverAsset;
        if (!readDimensions && coverProbe) {
          const photos = paired.assets.filter(
            (a) => a.kind === 'photo' || a.kind === 'live_photo',
          );
          const hasExactCover = Boolean(
            pickBestExactCover(photos, { allowHeic: true }),
          );
          const alreadyPortrait =
            chosenCover &&
            (chosenCover.kind === 'photo' ||
              chosenCover.kind === 'live_photo') &&
            isPortraitDimensions(chosenCover.width, chosenCover.height);
          if (!hasExactCover && !alreadyPortrait) {
            const realPathByRel = new Map();
            for (const f of topFiles) realPathByRel.set(f.relPath, f.realPath);
            for (const f of rawFiles) realPathByRel.set(f.relPath, f.realPath);
            const orderedVisual = [
              ...photos,
              ...paired.assets.filter((a) => a.kind === 'raw_photo'),
            ];
            for (const asset of orderedVisual) {
              if (!asset.width || !asset.height) {
                const realPath = realPathByRel.get(asset.relPath);
                if (realPath) {
                  const dims = await coverProbe(realPath);
                  if (dims && dims[0] > 0 && dims[1] > 0) {
                    asset.width = dims[0];
                    asset.height = dims[1];
                  }
                }
              }
              if (isPortraitDimensions(asset.width, asset.height)) {
                break;
              }
            }
            chosenCover = pickTimelineCover(paired.assets);
          }
        }

        const eventId = timelineEventIdFor(adapter.id, eventRel);
        const assets = paired.assets.map((a) => ({
          ...a,
          id: timelineAssetIdFor(adapter.id, a.relPath),
          seriesId: adapter.id,
          eventId,
          year,
        }));
        const coverAssetId = chosenCover
          ? timelineAssetIdFor(adapter.id, chosenCover.relPath)
          : null;

        events.push({
          id: eventId,
          seriesId: adapter.id,
          sourceDir: source.dir,
          year,
          eventDate: parsedEvent.eventDate,
          effectiveDate: paired.effectiveDate,
          folderName,
          title: parsedEvent.title,
          sortKey: `${paired.effectiveDate} ${pinyinSortKey(parsedEvent.title)}`,
          relDir: eventRel,
          coverAssetId,
          photoCount: paired.photoCount,
          liveCount: paired.liveCount,
          videoCount: paired.videoCount,
          rawCount: paired.rawCount,
          rawOnlyCount: paired.rawOnlyCount,
          assetCount: paired.assetCount,
          sizeBytes: paired.sizeBytes,
          latestMtimeMs: paired.latestMtimeMs,
          assets,
        });
      };

      if (looseYearTopFiles.length > 0) {
        const parsedLoose = parseTimelineEventName(year, String(year));
        await buildEventRecord({
          eventRel: yearRel,
          folderName: String(year),
          parsedEvent: parsedLoose,
          topFiles: looseYearTopFiles,
          rawFiles: [],
          extraVideoFiles: [],
        });
      }

      for (const folder of eventFolders) {
        const eventRel = `${yearRel}/${folder.name}`;
        const eventCheck = await containedDirDetailed(
          baseReal,
          path.join(yearCheck.path, folder.name),
        );
        if (!eventCheck.ok) {
          if (eventCheck.reason === 'io') {
            failedEventDirs.add(eventRel);
            readErrors.push({
              seriesId: adapter.id,
              sourceDir: source.dir,
              relPath: eventRel,
              code: eventCheck.error?.code || 'IO_ERROR',
              message:
                eventCheck.error?.message || 'Unable to inspect event folder',
            });
          }
          continue;
        }

        let entries;
        try {
          entries = await fs.readdir(eventCheck.path, { withFileTypes: true });
        } catch (error) {
          failedEventDirs.add(eventRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: eventRel,
            code: error?.code || 'IO_ERROR',
            message: error?.message || 'Unable to read event folder',
          });
          continue;
        }

        const topFiles = [];
        const rawFiles = [];
        const extraVideoFiles = [];
        let eventIoError = false;

        for (const entry of entries) {
          if (isIgnoredEntry(entry.name)) continue;
          const abs = path.join(eventCheck.path, entry.name);
          const lower = entry.name.toLowerCase();

          if (entry.isDirectory() || entry.isSymbolicLink()) {
            if (TIMELINE_IGNORED_SUBDIRS.has(lower)) continue;
            if (TIMELINE_RAW_SUBDIRS.has(lower)) {
              const rawDirCheck = await containedDirDetailed(baseReal, abs);
              if (!rawDirCheck.ok) {
                if (rawDirCheck.reason === 'io') eventIoError = true;
                continue;
              }
              try {
                const rawEntries = await fs.readdir(rawDirCheck.path, {
                  withFileTypes: true,
                });
                for (const re of rawEntries) {
                  if (isIgnoredEntry(re.name)) continue;
                  if (!isTimelineRaw(re.name) && !isTimelineSidecar(re.name))
                    continue;
                  const st = await containedFileStatDetailed(
                    baseReal,
                    path.join(rawDirCheck.path, re.name),
                  );
                  if (st.ok) {
                    rawFiles.push({
                      filename: re.name,
                      relPath: `${eventRel}/${entry.name}/${re.name}`,
                      realPath: st.realPath,
                      sizeBytes: st.sizeBytes,
                      mtimeMs: st.mtimeMs,
                    });
                  } else if (st.reason === 'io') {
                    eventIoError = true;
                  }
                }
              } catch {
                eventIoError = true;
              }
              continue;
            }
            if (TIMELINE_SHALLOW_VIDEO_SUBDIRS.has(lower)) {
              const vidDirCheck = await containedDirDetailed(baseReal, abs);
              if (!vidDirCheck.ok) {
                if (vidDirCheck.reason === 'io') eventIoError = true;
                continue;
              }
              try {
                const vidEntries = await fs.readdir(vidDirCheck.path, {
                  withFileTypes: true,
                });
                for (const ve of vidEntries) {
                  if (isIgnoredEntry(ve.name) || !isTimelineVideo(ve.name))
                    continue;
                  const st = await containedFileStatDetailed(
                    baseReal,
                    path.join(vidDirCheck.path, ve.name),
                  );
                  if (st.ok) {
                    extraVideoFiles.push({
                      filename: ve.name,
                      relPath: `${eventRel}/${entry.name}/${ve.name}`,
                      realPath: st.realPath,
                      sizeBytes: st.sizeBytes,
                      mtimeMs: st.mtimeMs,
                    });
                  } else if (st.reason === 'io') {
                    eventIoError = true;
                  }
                }
              } catch {
                eventIoError = true;
              }
            }
            continue;
          }

          if (!entry.isFile() && !entry.isSymbolicLink()) continue;
          if (
            !isTimelinePhoto(entry.name) &&
            !isTimelineVideo(entry.name) &&
            !isTimelineRaw(entry.name) &&
            !isTimelineSidecar(entry.name)
          ) {
            continue;
          }
          const st = await containedFileStatDetailed(baseReal, abs);
          if (!st.ok) {
            if (st.reason === 'io') eventIoError = true;
            continue;
          }
          topFiles.push({
            filename: entry.name,
            relPath: `${eventRel}/${entry.name}`,
            realPath: st.realPath,
            sizeBytes: st.sizeBytes,
            mtimeMs: st.mtimeMs,
          });
        }

        if (eventIoError) {
          failedEventDirs.add(eventRel);
          readErrors.push({
            seriesId: adapter.id,
            sourceDir: source.dir,
            relPath: eventRel,
            code: 'EIO',
            message: 'I/O error while reading timeline event directory',
          });
          continue;
        }

        const parsedEvent = parseTimelineEventName(year, folder.name);
        await buildEventRecord({
          eventRel,
          folderName: folder.name,
          parsedEvent,
          topFiles,
          rawFiles,
          extraVideoFiles,
        });
      }
    }
  }

  return {
    isCinema: false,
    isTimeline: true,
    sourceStatus,
    readableSources,
    events,
    titles: [],
    albums: [],
    videos: [],
    unparsed: [],
    readErrors,
    failedAlbumPaths: new Set(),
    failedVideoPaths: new Set(),
    failedTitleDirs: new Set(),
    failedEventDirs,
  };
}

async function verifyExternalMediaRoot(rootConfig) {
  let baseReal;
  try {
    baseReal = await fs.realpath(rootConfig.path);
    const stat = await fs.stat(baseReal);
    if (!stat.isDirectory()) {
      throw Object.assign(
        new Error(
          `Media root "${rootConfig.id}" is not a directory: ${rootConfig.path}`,
        ),
        { status: 503 },
      );
    }
    await fs.readdir(baseReal);
  } catch (error) {
    if (error.status) throw error;
    throw Object.assign(
      new Error(
        `Media root "${rootConfig.id}" is unavailable: ${rootConfig.path}`,
      ),
      { status: 503, cause: error },
    );
  }
  const currentArchiveId = await readArchiveId(baseReal);
  if (rootConfig.archiveId && currentArchiveId !== rootConfig.archiveId) {
    throw Object.assign(
      new Error(
        `Media root "${rootConfig.id}" archive identity mismatch (expected ${rootConfig.archiveId}, found ${currentArchiveId || 'none'})`,
      ),
      { status: 409 },
    );
  }
  return { baseReal, archiveId: currentArchiveId };
}

export async function scan({
  repo,
  mediaRoot,
  seriesId = null,
  readDimensions = null,
  probeCoverDimensions = null,
  readExifMeta = null,
  dataDir = null,
}) {
  const coverProbe =
    readDimensions || probeCoverDimensions || readImageDimensionsHeader;
  const effectiveDataDir =
    dataDir ||
    (repo.dbPath && repo.dbPath !== ':memory:'
      ? path.dirname(repo.dbPath)
      : null);
  // Validate requested series before starting a scan run.
  const targetSeriesConfig = seriesId ? repo.getSeries(seriesId) : null;
  if (seriesId) {
    if (!targetSeriesConfig) {
      throw Object.assign(new Error(`Series not found: ${seriesId}`), {
        status: 404,
      });
    }
    if (!targetSeriesConfig.enabled) {
      throw Object.assign(new Error(`Series is disabled: ${seriesId}`), {
        status: 400,
      });
    }
  }

  // Capture consistent config, scan generations and archive binding in one read snapshot.
  const plan = repo.getScanPlan(seriesId);
  const targets = plan.registry
    .list()
    .filter((a) => !seriesId || a.id === seriesId);

  const needsDefaultRoot = targets.some((a) => !a.rootId);
  let defaultRootCheck = {
    baseReal: null,
    archiveId: null,
    switchingArchive: false,
    preserveIndexedRoot: true,
  };
  if (needsDefaultRoot || targets.length === 0) {
    defaultRootCheck = await verifyArchiveRoot({
      repo,
      mediaRoot: mediaRoot || plan.persistedMediaRoot,
      persistedMediaRoot: plan.persistedMediaRoot,
      indexedRoot: plan.indexedRoot,
      indexedArchiveId: plan.indexedArchiveId,
      hasIndexedData: plan.hasIndexedData,
      mediaRootConfigured: plan.mediaRootConfigured,
      seriesId,
    });
  }
  const { baseReal, archiveId, switchingArchive, preserveIndexedRoot } =
    defaultRootCheck;

  const verifiedExternalRoots = new Map();
  const rootArchiveIdsToBind = new Map();

  const runId = repo.recordScanStart();

  try {
    const diskSnapshots = [];
    for (const adapter of targets) {
      let effectiveBaseReal = baseReal;
      if (adapter.rootId) {
        let verified = verifiedExternalRoots.get(adapter.rootId);
        if (!verified) {
          const rootCfg = repo.getRoot(adapter.rootId);
          if (!rootCfg) {
            const err = Object.assign(
              new Error(`Media root not found: ${adapter.rootId}`),
              { status: 503 },
            );
            if (seriesId) throw err;
            diskSnapshots.push({
              adapter,
              scanned: {
                isCinema:
                  adapter.domain === 'cinema' ||
                  adapter.domain === 'courses' ||
                  adapter.domain === 'radio',
                isTimeline: adapter.domain === 'timeline',
                isBooks: adapter.domain === 'books',
                sourceStatus: adapter.sources.map((s) => ({
                  dir: s.dir,
                  found: false,
                })),
                readableSources: [],
                events: [],
                books: [],
                titles: [],
                albums: [],
                videos: [],
                unparsed: [],
                readErrors: [
                  {
                    seriesId: adapter.id,
                    sourceDir: adapter.rootId,
                    relPath: adapter.rootId,
                    code: 'ROOT_MISSING',
                    message: err.message,
                  },
                ],
                failedAlbumPaths: new Set(),
                failedVideoPaths: new Set(),
                failedTitleDirs: new Set(),
                failedEventDirs: new Set(),
                failedBookDirs: new Set(),
              },
            });
            continue;
          }
          try {
            verified = await verifyExternalMediaRoot(rootCfg);
            verifiedExternalRoots.set(adapter.rootId, verified);
            if (verified.archiveId && !rootCfg.archiveId) {
              rootArchiveIdsToBind.set(adapter.rootId, verified.archiveId);
            }
          } catch (error) {
            if (seriesId) throw error;
            diskSnapshots.push({
              adapter,
              scanned: {
                isCinema:
                  adapter.domain === 'cinema' ||
                  adapter.domain === 'courses' ||
                  adapter.domain === 'radio',
                isTimeline: adapter.domain === 'timeline',
                isBooks: adapter.domain === 'books',
                sourceStatus: adapter.sources.map((s) => ({
                  dir: s.dir,
                  found: false,
                })),
                readableSources: [],
                events: [],
                books: [],
                titles: [],
                albums: [],
                videos: [],
                unparsed: [],
                readErrors: [
                  {
                    seriesId: adapter.id,
                    sourceDir: rootCfg.path,
                    relPath: rootCfg.path,
                    code: error?.cause?.code || 'ROOT_UNAVAILABLE',
                    message: error.message,
                  },
                ],
                failedAlbumPaths: new Set(),
                failedVideoPaths: new Set(),
                failedTitleDirs: new Set(),
                failedEventDirs: new Set(),
                failedBookDirs: new Set(),
              },
            });
            continue;
          }
        }
        effectiveBaseReal = verified.baseReal;
      }

      const isTimeline =
        adapter.domain === 'timeline' ||
        adapter.sources.some((s) => s.kind === 'timeline_year');
      const isBooks =
        !isTimeline &&
        (adapter.domain === 'books' ||
          adapter.sources.some((s) => s.kind === 'books'));
      const isCourses =
        !isTimeline &&
        !isBooks &&
        (adapter.domain === 'courses' ||
          adapter.sources.some((s) => s.kind === 'courses'));
      const isRadio =
        !isTimeline &&
        !isBooks &&
        !isCourses &&
        (adapter.domain === 'radio' ||
          adapter.sources.some((s) => s.kind === 'radio'));
      const isCinema =
        !isTimeline &&
        !isBooks &&
        !isCourses &&
        !isRadio &&
        (adapter.domain === 'cinema' ||
          adapter.sources.some(
            (s) => s.kind === 'cinema_folder' || s.kind === 'cinema_tv',
          ));
      const scanned = isTimeline
        ? await scanTimelineSeriesDisk({
            adapter,
            baseReal: effectiveBaseReal,
            repo,
            readDimensions,
            coverProbe,
            readExifMeta,
          })
        : isBooks
          ? await scanBooksSeriesDisk({
              adapter,
              baseReal: effectiveBaseReal,
              repo,
              dataDir: effectiveDataDir,
              coverProbe,
            })
          : isCourses
            ? await scanLearningSeriesDisk({
                adapter,
                baseReal: effectiveBaseReal,
                mode: 'courses',
                coverProbe,
              })
            : isRadio
              ? await scanLearningSeriesDisk({
                  adapter,
                  baseReal: effectiveBaseReal,
                  mode: 'radio',
                  coverProbe,
                })
              : isCinema
                ? await scanCinemaSeriesDisk({
                    adapter,
                    baseReal: effectiveBaseReal,
                    coverProbe,
                  })
                : await scanSeriesDisk({
                    adapter,
                    baseReal: effectiveBaseReal,
                    repo,
                    readDimensions,
                    coverProbe,
                  });
      if (repo.closed) return null;
      diskSnapshots.push({ adapter, scanned });
    }

    // Refuse incomplete archive root replacement so the previous archive remains intact.
    if (
      switchingArchive &&
      diskSnapshots.some(({ scanned }) => scanned.readErrors.length > 0)
    ) {
      throw Object.assign(
        new Error(
          'Cannot switch archive root while source directories have read errors; previous archive preserved.',
        ),
        { status: 503 },
      );
    }

    let addedAlbums = 0;
    let updatedAlbums = 0;
    let unchangedAlbums = 0;
    let removedAlbums = 0;
    let addedVideos = 0;
    let removedVideos = 0;
    let totalImages = 0;
    let addedTitles = 0;
    let updatedTitles = 0;
    let removedTitles = 0;
    let totalMediaItems = 0;
    let totalSubtitles = 0;
    let addedTimelineEvents = 0;
    let updatedTimelineEvents = 0;
    let removedTimelineEvents = 0;
    let totalTimelineAssets = 0;
    let addedBooks = 0;
    let updatedBooks = 0;
    let removedBooks = 0;
    let totalBookFiles = 0;
    let totalAttachments = 0;
    const unparsed = [];
    const readErrors = [];

    const now = Date.now();
    repo.transaction(() => {
      // Optimistic concurrency guard: abort if series config, deletion+recreation, enabled state,
      // mediaRoot, or another scan superseded our start snapshot.
      if (
        repo.getConfigRevision() !== plan.configRevision ||
        repo.getSetting('mediaRoot') !== plan.persistedMediaRoot ||
        repo.getMeta('indexed_root') !== plan.indexedRoot
      ) {
        throw Object.assign(
          new Error('Scan superseded by a configuration or archive change'),
          { status: 409 },
        );
      }
      for (const { adapter } of diskSnapshots) {
        const state = repo.getSeriesScanState(adapter.id);
        if (
          !state ||
          !state.enabled ||
          state.scanGen !== plan.gens.get(adapter.id)
        ) {
          throw Object.assign(
            new Error(
              `Scan superseded by a configuration change or newer scan for series "${adapter.id}"`,
            ),
            { status: 409 },
          );
        }
      }

      if (switchingArchive) {
        // Atomically replace all prior archive entities and curations when switching to a distinct archive.
        repo.clearArchiveIndex();
      }

      const touchedModels = new Set();
      const nameVotes = new Map();
      const voteName = (modelRow, rawName) => {
        touchedModels.add(modelRow.id);
        if (modelRow.name_locked) return;
        const label = displayName(rawName);
        let map = nameVotes.get(modelRow.id);
        if (!map) {
          map = new Map();
          nameVotes.set(modelRow.id, map);
        }
        map.set(label, (map.get(label) || 0) + 1);
      };

      const upsertAlbum = repo.db.prepare(`
        INSERT INTO albums (
          id, series_id, model_id, group_name, kind, name, title,
          initial_letter, sort_key,
          issue_number, release_date, is_free, source_dir, rel_path,
          cover_image_id, cover_index, image_count, size_bytes, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          model_id = excluded.model_id,
          group_name = excluded.group_name,
          kind = excluded.kind,
          name = excluded.name,
          title = excluded.title,
          initial_letter = excluded.initial_letter,
          sort_key = excluded.sort_key,
          issue_number = excluded.issue_number,
          release_date = excluded.release_date,
          is_free = excluded.is_free,
          source_dir = excluded.source_dir,
          rel_path = excluded.rel_path,
          cover_image_id = excluded.cover_image_id,
          cover_index = excluded.cover_index,
          image_count = excluded.image_count,
          size_bytes = excluded.size_bytes,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const upsertImage = repo.db.prepare(`
        INSERT INTO images (id, album_id, idx, filename, width, height, size_bytes, mtime_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          idx = excluded.idx,
          width = CASE
            WHEN excluded.width IS NOT NULL THEN excluded.width
            WHEN images.size_bytes = excluded.size_bytes AND images.mtime_ms = excluded.mtime_ms THEN images.width
            ELSE NULL
          END,
          height = CASE
            WHEN excluded.height IS NOT NULL THEN excluded.height
            WHEN images.size_bytes = excluded.size_bytes AND images.mtime_ms = excluded.mtime_ms THEN images.height
            ELSE NULL
          END,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms
      `);

      const upsertVideo = repo.db.prepare(`
        INSERT INTO videos (
          id, series_id, model_id, group_name, name, title, sort_key,
          issue_number, release_date, source_dir, rel_path, size_bytes, mtime_ms, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          model_id = excluded.model_id,
          group_name = excluded.group_name,
          name = excluded.name,
          title = excluded.title,
          sort_key = excluded.sort_key,
          issue_number = excluded.issue_number,
          release_date = excluded.release_date,
          source_dir = excluded.source_dir,
          rel_path = excluded.rel_path,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const perSeriesState = new Map();

      // Pass 1: Retire obsolete/deleted rows across ALL target series before upserting,
      // so path reassignments across series succeed regardless of iteration order.
      for (const { adapter, scanned } of diskSnapshots) {
        unparsed.push(...scanned.unparsed);
        readErrors.push(...scanned.readErrors);

        for (const r of repo.db
          .prepare(
            `SELECT DISTINCT model_id FROM albums WHERE series_id = ?
             UNION
             SELECT DISTINCT model_id FROM videos WHERE series_id = ?`,
          )
          .all(adapter.id, adapter.id)) {
          touchedModels.add(r.model_id);
        }

        for (const src of scanned.sourceStatus) {
          repo.setSourceFound(adapter.id, src.dir, src.found);
        }

        const existingAlbumMap = new Map(
          repo.db
            .prepare('SELECT * FROM albums WHERE series_id = ?')
            .all(adapter.id)
            .map((r) => [r.id, r]),
        );
        const existingVideos = new Map(
          repo.db
            .prepare(
              'SELECT id, source_dir, rel_path FROM videos WHERE series_id = ?',
            )
            .all(adapter.id)
            .map((r) => [r.id, r]),
        );
        const existingTitles = new Map(
          repo.db
            .prepare(
              'SELECT id, source_dir, rel_dir, item_count, size_bytes, latest_mtime_ms, subtitle_count, metadata_locked FROM media_titles WHERE series_id = ?',
            )
            .all(adapter.id)
            .map((r) => [r.id, r]),
        );
        const existingTimelineEvents = new Map(
          repo.db
            .prepare(
              'SELECT id, source_dir, rel_dir, asset_count, size_bytes, latest_mtime_ms, effective_date FROM timeline_events WHERE series_id = ?',
            )
            .all(adapter.id)
            .map((r) => [r.id, r]),
        );
        const existingBooks = new Map(
          repo.db
            .prepare(
              'SELECT id, source_dir, rel_dir, volume_count, size_bytes, latest_mtime_ms, has_cover FROM books WHERE series_id = ?',
            )
            .all(adapter.id)
            .map((r) => [r.id, r]),
        );
        perSeriesState.set(adapter.id, {
          existingAlbumMap,
          existingVideos,
          existingTitles,
          existingTimelineEvents,
          existingBooks,
        });

        if (scanned.isBooks) {
          const configuredBookDirs = new Set(
            adapter.sources
              .filter((s) => s.kind === 'books')
              .map((s) => s.dir.toLocaleLowerCase('en-US')),
          );
          if (!configuredBookDirs.size) configuredBookDirs.add('.');
          const readableBookDirs = new Set(
            scanned.readableSources.map((s) =>
              s.dir.toLocaleLowerCase('en-US'),
            ),
          );
          const scannedBookIds = new Set(
            (scanned.books || []).map((b) => b.id),
          );
          const delBook = repo.db.prepare('DELETE FROM books WHERE id = ?');
          for (const [id, row] of existingBooks) {
            if (scannedBookIds.has(id)) continue;
            const owner = (row.source_dir || '.').toLocaleLowerCase('en-US');
            const detached = !configuredBookDirs.has(owner);
            const inReadable = readableBookDirs.has(owner);
            const catDir = row.rel_dir.split('/')[0];
            const failed =
              scanned.failedBookDirs?.has(row.rel_dir) ||
              scanned.failedBookDirs?.has(catDir);
            if (detached || (inReadable && !failed)) {
              removedBooks += Number(delBook.run(id).changes);
            }
          }
          continue;
        }

        if (scanned.isTimeline) {
          const configuredTimelineDirs = new Set(
            adapter.sources
              .filter((s) => s.kind === 'timeline_year')
              .map((s) => s.dir.toLocaleLowerCase('en-US')),
          );
          if (!configuredTimelineDirs.size) configuredTimelineDirs.add('.');
          const readableTimelineDirs = new Set(
            scanned.readableSources.map((s) =>
              s.dir.toLocaleLowerCase('en-US'),
            ),
          );
          const scannedEventIds = new Set(
            (scanned.events || []).map((e) => e.id),
          );
          const delTlEvent = repo.db.prepare(
            'DELETE FROM timeline_events WHERE id = ?',
          );
          for (const [id, row] of existingTimelineEvents) {
            if (scannedEventIds.has(id)) continue;
            const owner = (row.source_dir || '.').toLocaleLowerCase('en-US');
            const detached = !configuredTimelineDirs.has(owner);
            const inReadable = readableTimelineDirs.has(owner);
            const yearDir = row.rel_dir.split('/')[0];
            const failed =
              scanned.failedEventDirs?.has(row.rel_dir) ||
              scanned.failedEventDirs?.has(yearDir);
            if (detached || (inReadable && !failed)) {
              removedTimelineEvents += Number(delTlEvent.run(id).changes);
            }
          }
          continue;
        }

        if (scanned.isCinema) {
          const configuredCinemaDirs = new Set(
            adapter.sources
              .filter(
                (s) =>
                  s.kind === 'cinema_folder' ||
                  s.kind === 'cinema_tv' ||
                  s.kind === 'courses' ||
                  s.kind === 'radio',
              )
              .map((s) => s.dir.toLocaleLowerCase('en-US')),
          );
          if (
            !configuredCinemaDirs.size &&
            (adapter.domain === 'courses' || adapter.domain === 'radio')
          ) {
            configuredCinemaDirs.add('.');
          }
          const readableCinemaDirs = new Set(
            scanned.readableSources.map((s) =>
              s.dir.toLocaleLowerCase('en-US'),
            ),
          );
          const readableCinemaPrefixes = scanned.readableSources.map((s) =>
            s.locatedName ? `${s.locatedName}/` : '',
          );
          const scannedTitleIds = new Set(scanned.titles.map((t) => t.id));
          const delTitle = repo.db.prepare(
            'DELETE FROM media_titles WHERE id = ?',
          );
          for (const [id, row] of existingTitles) {
            if (scannedTitleIds.has(id)) continue;
            const owner = (
              row.source_dir ||
              row.rel_dir.split('/')[0] ||
              ''
            ).toLocaleLowerCase('en-US');
            const detached = !configuredCinemaDirs.has(owner);
            const inReadable =
              readableCinemaDirs.has(owner) ||
              readableCinemaPrefixes.some((p) =>
                p ? row.rel_dir.startsWith(p) : true,
              );
            if (
              detached ||
              (inReadable && !scanned.failedTitleDirs?.has(row.rel_dir))
            ) {
              removedTitles += Number(delTitle.run(id).changes);
            }
          }
          continue;
        }

        const configuredPhotoDirs = new Set(
          adapter.sources
            .filter((s) => s.kind !== 'video')
            .map((s) => s.dir.toLocaleLowerCase('en-US')),
        );
        const configuredVideoDirs = new Set(
          adapter.sources
            .filter((s) => s.kind === 'video')
            .map((s) => s.dir.toLocaleLowerCase('en-US')),
        );
        const readablePhotoDirs = new Set(
          scanned.readableSources
            .filter((s) => s.kind !== 'video')
            .map((s) => s.dir.toLocaleLowerCase('en-US')),
        );
        const readablePhotoPrefixes = scanned.readableSources
          .filter((s) => s.kind !== 'video')
          .map((s) => `${s.locatedName}/`);
        const readableVideoDirs = new Set(
          scanned.readableSources
            .filter((s) => s.kind === 'video')
            .map((s) => s.dir.toLocaleLowerCase('en-US')),
        );
        const readableVideoPrefixes = scanned.readableSources
          .filter((s) => s.kind === 'video')
          .map((s) => `${s.locatedName}/`);

        const scannedAlbumIds = new Set(scanned.albums.map((a) => a.id));
        const scannedVideoIds = new Set(scanned.videos.map((v) => v.id));

        const delAlbum = repo.db.prepare('DELETE FROM albums WHERE id = ?');
        for (const [id, row] of existingAlbumMap) {
          if (scannedAlbumIds.has(id)) continue;
          const owner = sourceOwnerDir(row);
          const detached = !configuredPhotoDirs.has(owner);
          const inReadable =
            readablePhotoDirs.has(owner) ||
            readablePhotoPrefixes.some((p) => row.rel_path.startsWith(p));
          if (
            detached ||
            (inReadable && !scanned.failedAlbumPaths.has(row.rel_path))
          ) {
            removedAlbums += Number(delAlbum.run(id).changes);
          }
        }

        const delVideo = repo.db.prepare('DELETE FROM videos WHERE id = ?');
        for (const [id, row] of existingVideos) {
          if (scannedVideoIds.has(id)) continue;
          const owner = sourceOwnerDir(row);
          const detached = !configuredVideoDirs.has(owner);
          const inReadable =
            readableVideoDirs.has(owner) ||
            readableVideoPrefixes.some((p) => row.rel_path.startsWith(p));
          if (
            detached ||
            (inReadable && !scanned.failedVideoPaths.has(row.rel_path))
          ) {
            removedVideos += Number(delVideo.run(id).changes);
          }
        }
      }

      // Pass 2: Upsert current albums, images and videos across all target series.
      const existingImgStmt = repo.db.prepare(
        'SELECT id, idx, size_bytes, mtime_ms FROM images WHERE album_id = ? ORDER BY idx ASC',
      );
      const delImg = repo.db.prepare('DELETE FROM images WHERE id = ?');

      const upsertTitle = repo.db.prepare(`
        INSERT INTO media_titles (
          id, series_id, kind, group_name, source_dir, rel_dir, raw_name,
          title, original_title, initial_letter, sort_key, year,
          resolution, hdr_tag, primary_container, containers_json,
          video_codec_tag, audio_tag,
          has_subtitles, subtitle_count, subtitle_langs_json, has_bilingual_sub,
          web_playable, season_count, item_count, size_bytes, latest_mtime_ms,
          overview, rating, genres_json, collection_name, tmdb_id, imdb_id,
          metadata_source, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          kind = excluded.kind,
          group_name = excluded.group_name,
          source_dir = excluded.source_dir,
          rel_dir = excluded.rel_dir,
          raw_name = excluded.raw_name,
          title = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.title ELSE excluded.title END,
          original_title = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.original_title ELSE excluded.original_title END,
          initial_letter = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.initial_letter ELSE excluded.initial_letter END,
          sort_key = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.sort_key ELSE excluded.sort_key END,
          year = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.year ELSE excluded.year END,
          resolution = excluded.resolution,
          hdr_tag = excluded.hdr_tag,
          primary_container = excluded.primary_container,
          containers_json = excluded.containers_json,
          video_codec_tag = excluded.video_codec_tag,
          audio_tag = excluded.audio_tag,
          has_subtitles = excluded.has_subtitles,
          subtitle_count = excluded.subtitle_count,
          subtitle_langs_json = excluded.subtitle_langs_json,
          has_bilingual_sub = excluded.has_bilingual_sub,
          web_playable = excluded.web_playable,
          season_count = excluded.season_count,
          item_count = excluded.item_count,
          size_bytes = excluded.size_bytes,
          latest_mtime_ms = excluded.latest_mtime_ms,
          overview = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.overview ELSE excluded.overview END,
          rating = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.rating ELSE excluded.rating END,
          genres_json = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.genres_json ELSE excluded.genres_json END,
          collection_name = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.collection_name ELSE excluded.collection_name END,
          tmdb_id = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.tmdb_id ELSE COALESCE(excluded.tmdb_id, media_titles.tmdb_id) END,
          imdb_id = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.imdb_id ELSE COALESCE(excluded.imdb_id, media_titles.imdb_id) END,
          metadata_source = CASE WHEN media_titles.metadata_locked = 1 OR media_titles.metadata_source = 'tmdb' THEN media_titles.metadata_source ELSE excluded.metadata_source END,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const upsertSeason = repo.db.prepare(`
        INSERT INTO media_seasons (id, title_id, season_number, name, title, rel_dir, item_count, size_bytes, present, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          title = excluded.title,
          rel_dir = excluded.rel_dir,
          item_count = excluded.item_count,
          size_bytes = excluded.size_bytes,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const upsertMediaItem = repo.db.prepare(`
        INSERT INTO media_items (
          id, series_id, title_id, season_id, episode_number, part_index,
          filename, title, sort_key, air_date, rel_path, container,
          resolution, hdr_tag, video_codec, audio_codec,
          web_playable, subtitle_count, size_bytes, mtime_ms, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          season_id = excluded.season_id,
          episode_number = excluded.episode_number,
          part_index = excluded.part_index,
          filename = excluded.filename,
          title = excluded.title,
          sort_key = excluded.sort_key,
          air_date = excluded.air_date,
          rel_path = excluded.rel_path,
          container = excluded.container,
          resolution = excluded.resolution,
          hdr_tag = excluded.hdr_tag,
          video_codec = COALESCE(media_items.video_codec, excluded.video_codec),
          audio_codec = COALESCE(media_items.audio_codec, excluded.audio_codec),
          web_playable = excluded.web_playable,
          subtitle_count = excluded.subtitle_count,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const upsertSubtitle = repo.db.prepare(`
        INSERT INTO media_subtitles (
          id, item_id, title_id, filename, rel_path, format, lang, is_bilingual, web_ready, size_bytes, mtime_ms
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          filename = excluded.filename,
          rel_path = excluded.rel_path,
          format = excluded.format,
          lang = excluded.lang,
          is_bilingual = excluded.is_bilingual,
          web_ready = excluded.web_ready,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms
      `);

      const upsertArtwork = repo.db.prepare(`
        INSERT INTO media_artworks (id, entity_type, entity_id, role, source, rel_path, mtime_ms)
        VALUES (?, 'title', ?, ?, 'local', ?, ?)
        ON CONFLICT(entity_type, entity_id, role, source) DO UPDATE SET
          rel_path = excluded.rel_path,
          mtime_ms = excluded.mtime_ms
      `);

      const delSeason = repo.db.prepare(
        'DELETE FROM media_seasons WHERE id = ?',
      );
      const delMediaItem = repo.db.prepare(
        'DELETE FROM media_items WHERE id = ?',
      );
      const delSub = repo.db.prepare(
        'DELETE FROM media_subtitles WHERE id = ?',
      );
      const upsertAttachment = repo.db.prepare(`
        INSERT INTO media_attachments (
          id, series_id, title_id, season_id, item_id, filename, ext, kind, rel_path, size_bytes, mtime_ms
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          season_id = excluded.season_id,
          item_id = excluded.item_id,
          filename = excluded.filename,
          ext = excluded.ext,
          kind = excluded.kind,
          rel_path = excluded.rel_path,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms
      `);
      const delAttachment = repo.db.prepare(
        'DELETE FROM media_attachments WHERE id = ?',
      );

      const upsertBook = repo.db.prepare(`
        INSERT INTO books (
          id, series_id, source_dir, category, category_sort, folder_name,
          title, opf_title, initial_letter, sort_key, author, publisher, language,
          primary_format, formats_json, volume_count, is_multi_volume,
          size_bytes, latest_mtime_ms, has_cover, cover_source, cover_rel_path,
          cover_cache_rel, cover_mtime_ms, rel_dir, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          source_dir = excluded.source_dir,
          category = excluded.category,
          category_sort = excluded.category_sort,
          folder_name = excluded.folder_name,
          title = excluded.title,
          opf_title = excluded.opf_title,
          initial_letter = excluded.initial_letter,
          sort_key = excluded.sort_key,
          author = excluded.author,
          publisher = excluded.publisher,
          language = excluded.language,
          primary_format = excluded.primary_format,
          formats_json = excluded.formats_json,
          volume_count = excluded.volume_count,
          is_multi_volume = excluded.is_multi_volume,
          size_bytes = excluded.size_bytes,
          latest_mtime_ms = excluded.latest_mtime_ms,
          has_cover = excluded.has_cover,
          cover_source = excluded.cover_source,
          cover_rel_path = excluded.cover_rel_path,
          cover_cache_rel = excluded.cover_cache_rel,
          cover_mtime_ms = excluded.cover_mtime_ms,
          rel_dir = excluded.rel_dir,
          present = 1,
          updated_at = excluded.updated_at
      `);
      const upsertBookFile = repo.db.prepare(`
        INSERT INTO book_files (
          id, book_id, series_id, idx, filename, title, format, rel_path, size_bytes, mtime_ms
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          idx = excluded.idx,
          filename = excluded.filename,
          title = excluded.title,
          format = excluded.format,
          rel_path = excluded.rel_path,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms
      `);
      const delBookFile = repo.db.prepare(
        'DELETE FROM book_files WHERE id = ?',
      );

      const upsertTimelineEvent = repo.db.prepare(`
        INSERT INTO timeline_events (
          id, series_id, source_dir, year, event_date, effective_date,
          folder_name, title, sort_key, rel_dir, cover_asset_id,
          photo_count, live_count, video_count, raw_count, raw_only_count,
          asset_count, size_bytes, latest_mtime_ms, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          source_dir = excluded.source_dir,
          year = excluded.year,
          event_date = excluded.event_date,
          effective_date = excluded.effective_date,
          folder_name = excluded.folder_name,
          title = excluded.title,
          sort_key = excluded.sort_key,
          rel_dir = excluded.rel_dir,
          cover_asset_id = excluded.cover_asset_id,
          photo_count = excluded.photo_count,
          live_count = excluded.live_count,
          video_count = excluded.video_count,
          raw_count = excluded.raw_count,
          raw_only_count = excluded.raw_only_count,
          asset_count = excluded.asset_count,
          size_bytes = excluded.size_bytes,
          latest_mtime_ms = excluded.latest_mtime_ms,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const upsertTimelineAsset = repo.db.prepare(`
        INSERT INTO timeline_assets (
          id, series_id, event_id, year, idx, kind, filename, stem,
          rel_path, ext, width, height, duration_sec, size_bytes, total_bytes,
          mtime_ms, captured_at, live_video_rel_path, live_video_size_bytes,
          raw_rel_path, raw_format, raw_size_bytes, xmp_rel_path,
          present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          event_id = excluded.event_id,
          year = excluded.year,
          idx = excluded.idx,
          kind = excluded.kind,
          filename = excluded.filename,
          stem = excluded.stem,
          rel_path = excluded.rel_path,
          ext = excluded.ext,
          width = CASE
            WHEN excluded.width IS NOT NULL THEN excluded.width
            WHEN timeline_assets.size_bytes = excluded.size_bytes AND timeline_assets.mtime_ms = excluded.mtime_ms THEN timeline_assets.width
            ELSE NULL
          END,
          height = CASE
            WHEN excluded.height IS NOT NULL THEN excluded.height
            WHEN timeline_assets.size_bytes = excluded.size_bytes AND timeline_assets.mtime_ms = excluded.mtime_ms THEN timeline_assets.height
            ELSE NULL
          END,
          duration_sec = COALESCE(excluded.duration_sec, timeline_assets.duration_sec),
          size_bytes = excluded.size_bytes,
          total_bytes = excluded.total_bytes,
          mtime_ms = excluded.mtime_ms,
          captured_at = excluded.captured_at,
          live_video_rel_path = excluded.live_video_rel_path,
          live_video_size_bytes = excluded.live_video_size_bytes,
          raw_rel_path = excluded.raw_rel_path,
          raw_format = excluded.raw_format,
          raw_size_bytes = excluded.raw_size_bytes,
          xmp_rel_path = excluded.xmp_rel_path,
          present = 1,
          updated_at = excluded.updated_at
      `);

      const delTimelineAsset = repo.db.prepare(
        'DELETE FROM timeline_assets WHERE id = ?',
      );

      for (const { adapter, scanned } of diskSnapshots) {
        const {
          existingAlbumMap,
          existingVideos,
          existingTitles,
          existingTimelineEvents,
          existingBooks,
        } = perSeriesState.get(adapter.id);

        if (scanned.isBooks) {
          for (const b of scanned.books || []) {
            const prev = existingBooks.get(b.id);
            if (!prev) addedBooks++;
            else if (
              prev.volume_count !== b.volumeCount ||
              prev.size_bytes !== b.sizeBytes ||
              prev.latest_mtime_ms !== b.latestMtimeMs ||
              Boolean(prev.has_cover) !== b.hasCover
            ) {
              updatedBooks++;
            }

            upsertBook.run(
              b.id,
              b.seriesId,
              b.sourceDir,
              b.category,
              b.categorySort,
              b.folderName,
              b.title,
              b.opfTitle,
              b.initialLetter,
              b.sortKey,
              b.author,
              b.publisher,
              b.language,
              b.primaryFormat,
              JSON.stringify(b.formats),
              b.volumeCount,
              b.isMultiVolume ? 1 : 0,
              b.sizeBytes,
              b.latestMtimeMs,
              b.hasCover ? 1 : 0,
              b.coverSource,
              b.coverRelPath,
              b.coverCacheRel,
              b.coverMtimeMs,
              b.relDir,
              now,
              now,
            );

            const seenFiles = new Set();
            for (const bf of b.files) {
              seenFiles.add(bf.id);
              upsertBookFile.run(
                bf.id,
                bf.bookId,
                bf.seriesId,
                bf.idx,
                bf.filename,
                bf.title,
                bf.format,
                bf.relPath,
                bf.sizeBytes,
                bf.mtimeMs,
              );
              totalBookFiles++;
            }
            for (const row of repo.db
              .prepare('SELECT id FROM book_files WHERE book_id = ?')
              .all(b.id)) {
              if (!seenFiles.has(row.id)) delBookFile.run(row.id);
            }
          }
          repo.bumpSeriesScanGen(adapter.id);
          continue;
        }

        if (scanned.isTimeline) {
          for (const ev of scanned.events || []) {
            const prev = existingTimelineEvents.get(ev.id);
            if (!prev) addedTimelineEvents++;
            else if (
              prev.asset_count !== ev.assetCount ||
              prev.size_bytes !== ev.sizeBytes ||
              prev.latest_mtime_ms !== ev.latestMtimeMs ||
              prev.effective_date !== ev.effectiveDate
            ) {
              updatedTimelineEvents++;
            }

            upsertTimelineEvent.run(
              ev.id,
              ev.seriesId,
              ev.sourceDir,
              ev.year,
              ev.eventDate,
              ev.effectiveDate,
              ev.folderName,
              ev.title,
              ev.sortKey,
              ev.relDir,
              ev.coverAssetId,
              ev.photoCount,
              ev.liveCount,
              ev.videoCount,
              ev.rawCount,
              ev.rawOnlyCount,
              ev.assetCount,
              ev.sizeBytes,
              ev.latestMtimeMs,
              now,
              now,
            );

            const seenAssets = new Set();
            for (const a of ev.assets) {
              seenAssets.add(a.id);
              upsertTimelineAsset.run(
                a.id,
                a.seriesId,
                a.eventId,
                a.year,
                a.idx,
                a.kind,
                a.filename,
                a.stem,
                a.relPath,
                a.ext,
                a.width,
                a.height,
                a.durationSec,
                a.sizeBytes,
                a.totalBytes,
                a.mtimeMs,
                a.capturedAt,
                a.liveVideoRelPath,
                a.liveVideoSizeBytes,
                a.rawRelPath,
                a.rawFormat,
                a.rawSizeBytes,
                a.xmpRelPath,
                now,
                now,
              );
              totalTimelineAssets++;
            }
            for (const row of repo.db
              .prepare('SELECT id FROM timeline_assets WHERE event_id = ?')
              .all(ev.id)) {
              if (!seenAssets.has(row.id)) delTimelineAsset.run(row.id);
            }
          }
          repo.bumpSeriesScanGen(adapter.id);
          continue;
        }

        if (scanned.isCinema) {
          for (const t of scanned.titles) {
            const prev = existingTitles.get(t.id);
            if (!prev) addedTitles++;
            else if (
              prev.item_count !== t.itemCount ||
              prev.size_bytes !== t.sizeBytes ||
              prev.latest_mtime_ms !== t.latestMtimeMs ||
              prev.subtitle_count !== t.subtitleCount
            ) {
              updatedTitles++;
            }

            upsertTitle.run(
              t.id,
              t.seriesId,
              t.kind,
              t.group,
              t.sourceDir,
              t.relDir,
              t.rawName,
              t.title,
              t.originalTitle,
              t.initialLetter,
              t.sortKey,
              t.year,
              t.resolution,
              t.hdrTag,
              t.primaryContainer,
              JSON.stringify(t.containers),
              t.videoCodecTag,
              t.audioTag,
              t.hasSubtitles ? 1 : 0,
              t.subtitleCount,
              JSON.stringify(t.subtitleLangs),
              t.hasBilingualSub ? 1 : 0,
              t.webPlayable ? 1 : 0,
              t.seasonCount,
              t.itemCount,
              t.sizeBytes,
              t.latestMtimeMs,
              t.overview,
              t.rating,
              JSON.stringify(t.genres),
              t.collectionName,
              t.tmdbId,
              t.imdbId,
              t.metadataSource,
              now,
              now,
            );

            const seenSeasons = new Set();
            for (const s of t.seasons) {
              seenSeasons.add(s.id);
              upsertSeason.run(
                s.id,
                t.id,
                s.seasonNumber,
                s.name,
                s.title,
                s.relDir,
                s.itemCount,
                s.sizeBytes,
                now,
                now,
              );
            }
            for (const row of repo.db
              .prepare('SELECT id FROM media_seasons WHERE title_id = ?')
              .all(t.id)) {
              if (!seenSeasons.has(row.id)) delSeason.run(row.id);
            }

            const seenItems = new Set();
            const seenSubs = new Set();
            for (const item of t.items) {
              seenItems.add(item.id);
              upsertMediaItem.run(
                item.id,
                item.seriesId,
                item.titleId,
                item.seasonId,
                item.episodeNumber,
                item.partIndex,
                item.filename,
                item.title,
                item.sortKey,
                item.airDate,
                item.relPath,
                item.container,
                item.resolution,
                item.hdrTag,
                item.videoCodec,
                item.audioCodec,
                item.webPlayable ? 1 : 0,
                item.subtitles.length,
                item.sizeBytes,
                item.mtimeMs,
                now,
                now,
              );
              totalMediaItems++;
              for (const sub of item.subtitles) {
                seenSubs.add(sub.id);
                upsertSubtitle.run(
                  sub.id,
                  sub.itemId,
                  sub.titleId,
                  sub.filename,
                  sub.relPath,
                  sub.format,
                  sub.lang,
                  sub.isBilingual ? 1 : 0,
                  sub.webReady ? 1 : 0,
                  sub.sizeBytes,
                  sub.mtimeMs,
                );
                totalSubtitles++;
              }
            }
            for (const row of repo.db
              .prepare('SELECT id FROM media_items WHERE title_id = ?')
              .all(t.id)) {
              if (!seenItems.has(row.id)) delMediaItem.run(row.id);
            }
            for (const row of repo.db
              .prepare('SELECT id FROM media_subtitles WHERE title_id = ?')
              .all(t.id)) {
              if (!seenSubs.has(row.id)) delSub.run(row.id);
            }

            const seenAttachments = new Set();
            for (const att of t.attachments || []) {
              seenAttachments.add(att.id);
              upsertAttachment.run(
                att.id,
                att.seriesId,
                att.titleId,
                att.seasonId,
                att.itemId,
                att.filename,
                att.ext,
                att.kind,
                att.relPath,
                att.sizeBytes,
                att.mtimeMs,
              );
              totalAttachments++;
            }
            for (const row of repo.db
              .prepare('SELECT id FROM media_attachments WHERE title_id = ?')
              .all(t.id)) {
              if (!seenAttachments.has(row.id)) delAttachment.run(row.id);
            }

            const seenLocalArt = new Set();
            for (const art of t.artworks) {
              const artId = artworkIdFor('title', t.id, art.role, 'local');
              seenLocalArt.add(artId);
              upsertArtwork.run(
                artId,
                t.id,
                art.role,
                art.relPath,
                art.mtimeMs,
              );
            }
            for (const row of repo.db
              .prepare(
                "SELECT id FROM media_artworks WHERE entity_type = 'title' AND entity_id = ? AND source = 'local'",
              )
              .all(t.id)) {
              if (!seenLocalArt.has(row.id)) {
                repo.db
                  .prepare('DELETE FROM media_artworks WHERE id = ?')
                  .run(row.id);
              }
            }
          }
          repo.bumpSeriesScanGen(adapter.id);
          continue;
        }

        for (const album of scanned.albums) {
          const model = repo.ensureModel(album.parsed);
          voteName(model, album.parsed.model);
          const prev = existingAlbumMap.get(album.id);
          const prevImgs = prev ? existingImgStmt.all(album.id) : [];
          if (!prev) addedAlbums++;
          else if (albumChanged(prev, album, model.id, prevImgs))
            updatedAlbums++;
          else unchangedAlbums++;

          upsertAlbum.run(
            album.id,
            album.seriesId,
            model.id,
            album.group,
            album.kind,
            album.name,
            album.title,
            album.initialLetter,
            album.sortKey,
            album.number,
            album.date,
            album.free ? 1 : 0,
            album.sourceDir,
            album.relPath,
            album.coverImageId,
            album.coverIndex,
            album.images.length,
            album.sizeBytes,
            now,
            now,
          );

          const seenImages = new Set();
          for (const img of album.images) {
            seenImages.add(img.id);
            upsertImage.run(
              img.id,
              album.id,
              img.idx,
              img.filename,
              img.width,
              img.height,
              img.sizeBytes,
              img.mtimeMs,
            );
          }
          totalImages += album.images.length;

          for (const row of prevImgs) {
            if (!seenImages.has(row.id)) delImg.run(row.id);
          }
        }

        for (const video of scanned.videos) {
          const model = repo.ensureModel(video.parsed);
          voteName(model, video.parsed.model);
          if (!existingVideos.has(video.id)) addedVideos++;
          upsertVideo.run(
            video.id,
            video.seriesId,
            model.id,
            video.group,
            video.name,
            video.title,
            video.sortKey,
            video.number,
            video.date,
            video.sourceDir,
            video.relPath,
            video.sizeBytes,
            video.mtimeMs,
            now,
            now,
          );
        }

        repo.bumpSeriesScanGen(adapter.id);
      }

      // Bind archive identity after the transaction succeeds.
      if (baseReal) {
        if (!preserveIndexedRoot) {
          repo.setMeta('indexed_root', baseReal);
        }
        if (archiveId) repo.setMeta('indexed_archive_id', archiveId);
        else if (!preserveIndexedRoot) repo.deleteMeta('indexed_archive_id');
      }
      for (const [rId, rArchiveId] of rootArchiveIdsToBind) {
        repo.setRootArchiveId(rId, rArchiveId);
      }
      repo.bumpIndexRevision();
      repo.bumpCurationRevision();

      // Apply display-name updates and prune unmanaged empty models AFTER reconciling all target series.
      const updateName = repo.db.prepare(
        'UPDATE models SET name = ?, initial_letter = ?, sort_key = ?, updated_at = ? WHERE id = ? AND name_locked = 0',
      );
      for (const [modelId, votes] of nameVotes) {
        const winner = [...votes.entries()].sort(
          (a, b) => b[1] - a[1] || naturalSort(a[0], b[0]),
        )[0]?.[0];
        if (winner) {
          updateName.run(
            winner,
            initialLetter(winner),
            pinyinSortKey(winner),
            now,
            modelId,
          );
        }
      }

      repo.pruneUnmanagedEmptyModels();

      for (const modelId of touchedModels) {
        if (repo.db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
          repo.refreshModelCover(modelId);
        }
      }
    });

    const incomplete = readErrors.length > 0;
    const summary = {
      seriesScanned: targets.map((a) => a.id),
      addedAlbums,
      updatedAlbums,
      unchangedAlbums,
      removedAlbums,
      addedVideos,
      removedVideos,
      totalImages,
      addedTitles,
      updatedTitles,
      removedTitles,
      totalMediaItems,
      totalSubtitles,
      addedTimelineEvents,
      updatedTimelineEvents,
      removedTimelineEvents,
      totalTimelineAssets,
      addedBooks,
      updatedBooks,
      removedBooks,
      totalBookFiles,
      totalAttachments,
      incomplete,
      readErrorCount: readErrors.length,
      readErrors: readErrors.slice(0, 50),
      unparsedCount: unparsed.length,
      unparsed: unparsed.slice(0, 50),
    };
    const finished = repo.recordScanFinish(
      runId,
      incomplete ? 'partial' : 'ok',
      summary,
    );
    return {
      ...finished,
      stats: repo.stats(),
    };
  } catch (error) {
    if (!repo.closed) {
      repo.recordScanFinish(runId, 'error', { error: error.message });
    }
    throw error;
  }
}
