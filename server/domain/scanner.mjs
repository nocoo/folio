import fs from 'node:fs/promises';
import path from 'node:path';
import { albumIdFor, hashId, imageIdFor, videoIdFor } from './db.mjs';
import { initialLetter, pinyinSortKey } from './pinyin.mjs';
import {
  chooseCover,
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

async function scanSeriesDisk({ adapter, baseReal, repo, readDimensions }) {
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
      const coverName = chooseCover(orderedNames);
      const coverIndex = coverName ? orderedNames.indexOf(coverName) : 0;
      const coverImageId = coverName ? imageIdFor(id, coverName) : null;

      const existingMeta = new Map();
      if (readDimensions && !repo.closed) {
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
          if (readDimensions) {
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
            } else {
              const dims = await readDimensions(stat.realPath);
              if (dims) {
                width = dims[0];
                height = dims[1];
              }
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

export async function scan({
  repo,
  mediaRoot,
  seriesId = null,
  readDimensions = null,
}) {
  // Validate requested series before starting a scan run.
  if (seriesId) {
    const targetSeries = repo.getSeries(seriesId);
    if (!targetSeries) {
      throw Object.assign(new Error(`Series not found: ${seriesId}`), {
        status: 404,
      });
    }
    if (!targetSeries.enabled) {
      throw Object.assign(new Error(`Series is disabled: ${seriesId}`), {
        status: 400,
      });
    }
  }

  // Capture consistent config, scan generations and archive binding in one read snapshot.
  const plan = repo.getScanPlan(seriesId);
  const { baseReal, archiveId, switchingArchive, preserveIndexedRoot } =
    await verifyArchiveRoot({
      repo,
      mediaRoot: mediaRoot || plan.persistedMediaRoot,
      persistedMediaRoot: plan.persistedMediaRoot,
      indexedRoot: plan.indexedRoot,
      indexedArchiveId: plan.indexedArchiveId,
      hasIndexedData: plan.hasIndexedData,
      mediaRootConfigured: plan.mediaRootConfigured,
      seriesId,
    });

  const runId = repo.recordScanStart();

  try {
    const targets = plan.registry
      .list()
      .filter((a) => !seriesId || a.id === seriesId);

    const diskSnapshots = [];
    for (const adapter of targets) {
      const scanned = await scanSeriesDisk({
        adapter,
        baseReal,
        repo,
        readDimensions,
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
        perSeriesState.set(adapter.id, { existingAlbumMap, existingVideos });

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

      for (const { adapter, scanned } of diskSnapshots) {
        const { existingAlbumMap, existingVideos } = perSeriesState.get(
          adapter.id,
        );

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
      if (!preserveIndexedRoot) {
        repo.setMeta('indexed_root', baseReal);
      }
      if (archiveId) repo.setMeta('indexed_archive_id', archiveId);
      else if (!preserveIndexedRoot) repo.deleteMeta('indexed_archive_id');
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
