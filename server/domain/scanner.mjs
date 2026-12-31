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

async function fileStat(entry, dir) {
  if (!entry.isFile() && !entry.isSymbolicLink()) return null;
  try {
    const stat = await fs.stat(path.join(dir, entry.name));
    return stat.isFile()
      ? { sizeBytes: stat.size, mtimeMs: Math.floor(stat.mtimeMs) }
      : null;
  } catch {
    return null;
  }
}

export async function resolveSource(root, source) {
  const entries = await fs
    .readdir(root, { withFileTypes: true })
    .catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
  const exact = entries.find(
    (entry) => entry.isDirectory() && entry.name === source.dir,
  );
  const matching =
    exact ||
    entries.find(
      (entry) =>
        entry.isDirectory() &&
        entry.name.toLocaleLowerCase('en-US') ===
          source.dir.toLocaleLowerCase('en-US'),
    );
  return matching
    ? { name: matching.name, path: path.join(root, matching.name) }
    : null;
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
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (target !== base && !target.startsWith(prefix))
    throw Object.assign(new Error('Media path outside root'), { status: 403 });
  return target;
}

async function scanSeriesDisk({ adapter, mediaRoot, repo, readDimensions }) {
  const sourceStatus = [];
  const albums = [];
  const videos = [];
  const unparsed = [];

  for (const source of adapter.sources) {
    const located = await resolveSource(mediaRoot, source);
    sourceStatus.push({ dir: source.dir, found: !!located });
    if (!located) continue;

    const entries = await fs.readdir(located.path, { withFileTypes: true });
    for (const entry of entries) {
      if (ignore(entry.name)) continue;

      if (source.kind === 'video') {
        if (!validVideo(entry.name)) continue;
        const stat = await fileStat(entry, located.path);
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

      if (!entry.isDirectory()) continue;
      const parsed = adapter.parsePhotoSet(source, entry.name);
      if (!parsed) {
        unparsed.push({
          seriesId: adapter.id,
          dir: located.name,
          entry: entry.name,
        });
        continue;
      }

      const relPath = path.posix.join(located.name, entry.name);
      const fullAlbumDir = path.join(mediaRoot, located.name, entry.name);
      const children = await fs.readdir(fullAlbumDir, { withFileTypes: true });
      const fileEntries = (
        await Promise.all(
          children.map(async (child) => {
            if (!validImage(child.name)) return null;
            const stat = await fileStat(child, fullAlbumDir);
            return stat ? { filename: child.name, ...stat } : null;
          }),
        )
      ).filter(Boolean);

      const orderedNames = orderImages(fileEntries.map((f) => f.filename));
      const statMap = new Map(fileEntries.map((f) => [f.filename, f]));
      const id = albumIdFor(adapter.id, relPath);
      const coverName = chooseCover(orderedNames);
      const coverIndex = coverName ? orderedNames.indexOf(coverName) : 0;
      const coverImageId = coverName ? imageIdFor(id, coverName) : null;

      const existingMeta = new Map();
      if (readDimensions) {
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
              const dims = await readDimensions(
                path.join(fullAlbumDir, filename),
              );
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

  return { sourceStatus, albums, videos, unparsed };
}

export async function scan({
  repo,
  mediaRoot,
  seriesId = null,
  readDimensions = null,
}) {
  const root = mediaRoot || repo.getSetting('mediaRoot');
  const runId = repo.recordScanStart();
  const registry = repo.buildRegistry();
  const targets = registry
    .list()
    .filter((a) => a.enabled && (!seriesId || a.id === seriesId));

  try {
    let addedAlbums = 0;
    let updatedAlbums = 0;
    let removedAlbums = 0;
    let addedVideos = 0;
    let removedVideos = 0;
    let totalImages = 0;
    const unparsed = [];

    for (const adapter of targets) {
      const scanned = await scanSeriesDisk({
        adapter,
        mediaRoot: root,
        repo,
        readDimensions,
      });
      if (repo.closed) return null;
      unparsed.push(...scanned.unparsed);

      const now = Date.now();
      repo.transaction(() => {
        for (const src of scanned.sourceStatus) {
          repo.setSourceFound(adapter.id, src.dir, src.found);
        }

        const existingAlbums = new Set(
          repo.db
            .prepare('SELECT id FROM albums WHERE series_id = ?')
            .all(adapter.id)
            .map((r) => r.id),
        );
        const existingVideos = new Set(
          repo.db
            .prepare('SELECT id FROM videos WHERE series_id = ?')
            .all(adapter.id)
            .map((r) => r.id),
        );

        repo.db
          .prepare('UPDATE albums SET present = 0 WHERE series_id = ?')
          .run(adapter.id);
        repo.db
          .prepare('UPDATE videos SET present = 0 WHERE series_id = ?')
          .run(adapter.id);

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

        for (const album of scanned.albums) {
          const model = repo.ensureModel(album.parsed);
          voteName(model, album.parsed.model);
          if (existingAlbums.has(album.id)) updatedAlbums++;
          else addedAlbums++;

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

          const existingImgs = repo.db
            .prepare('SELECT id FROM images WHERE album_id = ?')
            .all(album.id);
          const delImg = repo.db.prepare('DELETE FROM images WHERE id = ?');
          for (const row of existingImgs) {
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

        const updateName = repo.db.prepare(
          'UPDATE models SET name = ?, updated_at = ? WHERE id = ? AND name_locked = 0',
        );
        for (const [modelId, votes] of nameVotes) {
          const winner = [...votes.entries()].sort(
            (a, b) => b[1] - a[1] || naturalSort(a[0], b[0]),
          )[0]?.[0];
          if (winner) updateName.run(winner, now, modelId);
        }

        repo.db.exec(`
          DELETE FROM models
          WHERE NOT EXISTS (SELECT 1 FROM albums a WHERE a.model_id = models.id AND a.present = 1)
            AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.model_id = models.id AND v.present = 1)
        `);

        for (const modelId of touchedModels) {
          if (
            repo.db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)
          ) {
            repo.refreshModelCover(modelId);
          }
        }
      });
    }

    const summary = {
      seriesScanned: targets.map((a) => a.id),
      addedAlbums,
      updatedAlbums,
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
