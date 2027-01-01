import fs from 'node:fs/promises';
import path from 'node:path';
import { albumIdFor, hashId, imageIdFor, videoIdFor } from './db.mjs';
import {
  chooseCover,
  displayName,
  naturalSort,
  orderImages,
  validImage,
  validVideo,
} from './series/index.mjs';

export const hash = hashId;

export const ignore = (name) =>
  name.startsWith('._') || name === '.DS_Store' || name === '@eaDir';

function isContained(baseReal, targetReal) {
  const prefix = baseReal.endsWith(path.sep) ? baseReal : baseReal + path.sep;
  return targetReal === baseReal || targetReal.startsWith(prefix);
}

async function containedDir(baseReal, absDir) {
  try {
    const real = await fs.realpath(absDir);
    if (!isContained(baseReal, real)) return null;
    const stat = await fs.stat(real);
    return stat.isDirectory() ? real : null;
  } catch {
    return null;
  }
}

async function containedFileStat(baseReal, absFile) {
  try {
    const real = await fs.realpath(absFile);
    if (!isContained(baseReal, real)) return null;
    const stat = await fs.stat(real);
    return stat.isFile()
      ? {
          realPath: real,
          sizeBytes: stat.size,
          mtimeMs: Math.floor(stat.mtimeMs),
        }
      : null;
  } catch {
    return null;
  }
}

export async function resolveSource(root, source) {
  const baseReal = await fs.realpath(root).catch(() => null);
  if (!baseReal) return null;
  const entries = await fs
    .readdir(baseReal, { withFileTypes: true })
    .catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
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
  if (!matching) return null;
  const full = path.join(baseReal, matching.name);
  const safe = await containedDir(baseReal, full);
  return safe ? { name: matching.name, path: safe } : null;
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

  for (const source of adapter.sources) {
    const located = await resolveSource(baseReal, source);
    if (!located) {
      sourceStatus.push({ dir: source.dir, found: false });
      continue;
    }

    let entries;
    try {
      entries = await fs.readdir(located.path, { withFileTypes: true });
    } catch {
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
        const stat = await containedFileStat(
          baseReal,
          path.join(located.path, entry.name),
        );
        if (!stat) continue;
        const parsed = adapter.parseVideoFile(source, entry.name);
        if (!parsed) {
          unparsed.push({
            seriesId: adapter.id,
            dir: located.name,
            entry: entry.name,
          });
          continue;
        }
        const relPath = path.posix.join(located.name, entry.name);
        videos.push({
          id: videoIdFor(adapter.id, relPath),
          seriesId: adapter.id,
          parsed,
          group: source.group,
          name: entry.name,
          title: parsed.title || entry.name,
          number: parsed.number ?? null,
          date: parsed.date || null,
          relPath,
          sizeBytes: stat.sizeBytes,
          mtimeMs: stat.mtimeMs,
        });
        continue;
      }

      const fullAlbumDir = await containedDir(
        baseReal,
        path.join(located.path, entry.name),
      );
      if (!fullAlbumDir) continue;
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
      } catch {
        continue;
      }

      const fileEntries = (
        await Promise.all(
          children.map(async (child) => {
            if (!validImage(child.name)) return null;
            const stat = await containedFileStat(
              baseReal,
              path.join(fullAlbumDir, child.name),
            );
            return stat ? { filename: child.name, ...stat } : null;
          }),
        )
      ).filter(Boolean);

      const orderedNames = orderImages(fileEntries.map((f) => f.filename));
      const statMap = new Map(fileEntries.map((f) => [f.filename, f]));
      const relPath = path.posix.join(located.name, entry.name);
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
        parsed,
        group: source.group,
        kind: source.kind,
        name: entry.name,
        title: parsed.title || entry.name,
        number: parsed.number ?? null,
        date: parsed.date || null,
        free: !!parsed.free,
        relPath,
        coverImageId,
        coverIndex,
        images,
      });
    }
  }

  return { sourceStatus, readableSources, albums, videos, unparsed };
}

function albumChanged(existing, next, modelId, existingImages) {
  if (!existing) return true;
  if (
    existing.model_id !== modelId ||
    existing.group_name !== next.group ||
    existing.kind !== next.kind ||
    existing.name !== next.name ||
    existing.title !== next.title ||
    (existing.issue_number ?? null) !== next.number ||
    (existing.release_date ?? null) !== next.date ||
    !!existing.is_free !== next.free ||
    (existing.cover_image_id ?? null) !== next.coverImageId ||
    existing.cover_index !== next.coverIndex ||
    existing.image_count !== next.images.length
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

export async function scan({
  repo,
  mediaRoot,
  seriesId = null,
  readDimensions = null,
}) {
  const root = mediaRoot || repo.getSetting('mediaRoot');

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

  // Fail fast if mediaRoot is unmounted or unreadable instead of wiping the archive.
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

  const runId = repo.recordScanStart();

  try {
    const registry = repo.buildRegistry({}, { enabledOnly: true });
    const targets = registry
      .list()
      .filter((a) => !seriesId || a.id === seriesId);

    const startGens = new Map(
      targets.map((a) => [a.id, repo.getSeriesScanGen(a.id)]),
    );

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

    let addedAlbums = 0;
    let updatedAlbums = 0;
    let unchangedAlbums = 0;
    let removedAlbums = 0;
    let addedVideos = 0;
    let removedVideos = 0;
    let totalImages = 0;
    const unparsed = [];

    const now = Date.now();
    repo.transaction(() => {
      // Optimistic concurrency guard: abort if a newer scan committed for any target series.
      for (const { adapter } of diskSnapshots) {
        const currentGen = repo.getSeriesScanGen(adapter.id);
        if (currentGen !== startGens.get(adapter.id)) {
          throw Object.assign(
            new Error(
              `Scan superseded by a newer scan for series "${adapter.id}"`,
            ),
            { status: 409 },
          );
        }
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
          issue_number, release_date, is_free, rel_path,
          cover_image_id, cover_index, image_count, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          model_id = excluded.model_id,
          group_name = excluded.group_name,
          kind = excluded.kind,
          name = excluded.name,
          title = excluded.title,
          issue_number = excluded.issue_number,
          release_date = excluded.release_date,
          is_free = excluded.is_free,
          rel_path = excluded.rel_path,
          cover_image_id = excluded.cover_image_id,
          cover_index = excluded.cover_index,
          image_count = excluded.image_count,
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
          id, series_id, model_id, group_name, name, title,
          issue_number, release_date, rel_path, size_bytes, mtime_ms, present, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          model_id = excluded.model_id,
          group_name = excluded.group_name,
          name = excluded.name,
          title = excluded.title,
          issue_number = excluded.issue_number,
          release_date = excluded.release_date,
          rel_path = excluded.rel_path,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          present = 1,
          updated_at = excluded.updated_at
      `);

      for (const { adapter, scanned } of diskSnapshots) {
        unparsed.push(...scanned.unparsed);

        // Remember prior owners in this series so cross-series covers always refresh on removal.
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
        const existingVideos = new Set(
          repo.db
            .prepare('SELECT id FROM videos WHERE series_id = ?')
            .all(adapter.id)
            .map((r) => r.id),
        );

        // Only mark albums/videos from sources that were actually readable as candidates for removal.
        const readablePhotoPrefixes = scanned.readableSources
          .filter((s) => s.kind !== 'video')
          .map((s) => `${s.locatedName}/`);
        const readableVideoPrefixes = scanned.readableSources
          .filter((s) => s.kind === 'video')
          .map((s) => `${s.locatedName}/`);

        const markAlbumAbsent = repo.db.prepare(
          'UPDATE albums SET present = 0 WHERE id = ?',
        );
        for (const [id, row] of existingAlbumMap) {
          if (readablePhotoPrefixes.some((p) => row.rel_path.startsWith(p))) {
            markAlbumAbsent.run(id);
          }
        }
        const markVideoAbsent = repo.db.prepare(
          'UPDATE videos SET present = 0 WHERE id = ?',
        );
        for (const row of repo.db
          .prepare('SELECT id, rel_path FROM videos WHERE series_id = ?')
          .all(adapter.id)) {
          if (readableVideoPrefixes.some((p) => row.rel_path.startsWith(p))) {
            markVideoAbsent.run(row.id);
          }
        }

        const existingImgStmt = repo.db.prepare(
          'SELECT id, idx, size_bytes, mtime_ms FROM images WHERE album_id = ? ORDER BY idx ASC',
        );
        const delImg = repo.db.prepare('DELETE FROM images WHERE id = ?');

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
            album.number,
            album.date,
            album.free ? 1 : 0,
            album.relPath,
            album.coverImageId,
            album.coverIndex,
            album.images.length,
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
            video.number,
            video.date,
            video.relPath,
            video.sizeBytes,
            video.mtimeMs,
            now,
            now,
          );
        }

        removedAlbums += Number(
          repo.db
            .prepare('DELETE FROM albums WHERE series_id = ? AND present = 0')
            .run(adapter.id).changes,
        );
        removedVideos += Number(
          repo.db
            .prepare('DELETE FROM videos WHERE series_id = ? AND present = 0')
            .run(adapter.id).changes,
        );

        repo.bumpSeriesScanGen(adapter.id);
      }

      // Apply display-name updates and prune unmanaged empty models AFTER reconciling all target series.
      const updateName = repo.db.prepare(
        'UPDATE models SET name = ?, updated_at = ? WHERE id = ? AND name_locked = 0',
      );
      for (const [modelId, votes] of nameVotes) {
        const winner = [...votes.entries()].sort(
          (a, b) => b[1] - a[1] || naturalSort(a[0], b[0]),
        )[0]?.[0];
        if (winner) updateName.run(winner, now, modelId);
      }

      repo.pruneUnmanagedEmptyModels();

      for (const modelId of touchedModels) {
        if (repo.db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
          repo.refreshModelCover(modelId);
        }
      }
    });

    const summary = {
      seriesScanned: targets.map((a) => a.id),
      addedAlbums,
      updatedAlbums,
      unchangedAlbums,
      removedAlbums,
      addedVideos,
      removedVideos,
      totalImages,
      unparsedCount: unparsed.length,
      unparsed: unparsed.slice(0, 50),
    };
    const finished = repo.recordScanFinish(runId, 'ok', summary);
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
