import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { schemaVersion, validateArchive } from './schema.mjs';
import {
  SeriesRegistry,
  naturalSort,
  chooseCover,
  orderImages,
  validImage,
  validVideo,
  normalizeModel,
  displayName,
} from './series/index.mjs';

export const indexVersion = schemaVersion;
export const hash = (value) =>
  createHash('sha256').update(value).digest('hex').slice(0, 20);
export const ignore = (name) =>
  name.startsWith('._') || name === '.DS_Store' || name === '@eaDir';
async function fileEntry(entry, dir) {
  if (entry.isFile()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    return (await fs.stat(path.join(dir, entry.name))).isFile();
  } catch {
    return false;
  }
}
export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}
export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n');
  await fs.rename(temp, file);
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
export async function scan({ mediaRoot, dataDir, registry }) {
  const started = Date.now();
  const data = {
    schemaVersion: indexVersion,
    version: indexVersion,
    scannedAt: new Date().toISOString(),
    duration: 0,
    series: {},
    models: {},
    albums: {},
    videos: {},
    sources: {},
  };
  if (!registry) registry = await SeriesRegistry.load(dataDir);
  for (const adapter of registry.list()) {
    const series = {
      id: adapter.id,
      name: adapter.name,
      enabled: adapter.enabled,
      sources: [],
      groups: {},
      models: 0,
      albums: 0,
      images: 0,
      videos: 0,
    };
    data.series[adapter.id] = series;
    if (!adapter.enabled) continue;
    for (const source of adapter.sources) {
      const located = await resolveSource(mediaRoot, source);
      const status = {
        ...source,
        found: !!located,
        path: located?.name || null,
      };
      series.sources.push(status);
      data.sources[`${adapter.id}:${source.dir}`] = status;
      if (!located) continue;
      const entries = await fs.readdir(located.path, { withFileTypes: true });
      for (const entry of entries) {
        if (ignore(entry.name)) continue;
        if (source.kind === 'video') {
          if (
            !(await fileEntry(entry, located.path)) ||
            !validVideo(entry.name)
          )
            continue;
          const parsed = adapter.parseVideoFile(source, entry.name);
          if (!parsed) continue;
          const model = ensureModel(data, adapter.id, parsed);
          const relative = path.join(located.name, entry.name);
          const id = hash(`${adapter.id}/${relative}`);
          const video = {
            id,
            series: adapter.id,
            model: model.id,
            group: source.group,
            kind: 'video',
            name: entry.name,
            title: parsed.title || entry.name,
            number: parsed.number ?? null,
            path: relative,
          };
          data.videos[id] = video;
          model.videos.push(id);
          series.videos++;
          series.groups[source.group] = (series.groups[source.group] || 0) + 1;
          continue;
        }
        if (!entry.isDirectory()) continue;
        const parsed = adapter.parsePhotoSet(source, entry.name);
        if (!parsed) continue;
        const albumPath = path.join(located.name, entry.name);
        const children = await fs.readdir(path.join(mediaRoot, albumPath), {
          withFileTypes: true,
        });
        const images = orderImages(
          (
            await Promise.all(
              children.map(async (child) =>
                (await fileEntry(child, path.join(mediaRoot, albumPath))) &&
                validImage(child.name)
                  ? child.name
                  : null,
              ),
            )
          ).filter(Boolean),
        );
        const model = ensureModel(data, adapter.id, parsed);
        const id = hash(`${adapter.id}/${albumPath}`);
        const cover = chooseCover(images);
        const album = {
          id,
          series: adapter.id,
          model: model.id,
          group: source.group,
          kind: source.kind,
          name: entry.name,
          title: parsed.title || entry.name,
          number: parsed.number ?? null,
          date: parsed.date || null,
          free: !!parsed.free,
          path: albumPath,
          images,
          cover,
          coverIndex: cover ? images.indexOf(cover) : 0,
          count: images.length,
        };
        data.albums[id] = album;
        model.albums.push(id);
        series.albums++;
        series.images += images.length;
        series.groups[source.group] = (series.groups[source.group] || 0) + 1;
      }
    }
    for (const model of Object.values(data.models).filter(
      (model) => model.series === adapter.id,
    )) {
      model.albums.sort(
        (a, b) =>
          (data.albums[b].number ?? -1) - (data.albums[a].number ?? -1) ||
          naturalSort(data.albums[a].name, data.albums[b].name),
      );
      model.videos.sort(
        (a, b) =>
          (data.videos[b].number ?? -1) - (data.videos[a].number ?? -1) ||
          naturalSort(data.videos[a].name, data.videos[b].name),
      );
      model.images = model.albums.reduce(
        (sum, id) => sum + data.albums[id].count,
        0,
      );
      model.cover = model.albums.find((id) => data.albums[id].cover) || null;
      model.coverIndex = model.cover ? data.albums[model.cover].coverIndex : 0;
      model.latest =
        model.albums
          .map((id) => data.albums[id].number)
          .filter((n) => n !== null)
          .sort((a, b) => b - a)[0] ?? null;
      model.first =
        model.albums
          .map((id) => data.albums[id].number)
          .filter((n) => n !== null)
          .sort((a, b) => a - b)[0] ?? null;
      const counts = model.names;
      model.name =
        [...counts.entries()].sort(
          (a, b) => b[1] - a[1] || naturalSort(a[0], b[0]),
        )[0]?.[0] || model.name;
      delete model.names;
      model.groups = [
        ...new Set([
          ...model.albums.map((id) => data.albums[id].group),
          ...model.videos.map((id) => data.videos[id].group),
        ]),
      ];
      model.issues = [
        ...new Set(
          [
            ...model.albums.map((id) => data.albums[id].number),
            ...model.videos.map((id) => data.videos[id].number),
          ].filter((n) => n !== null),
        ),
      ];
    }
    series.models = Object.values(data.models).filter(
      (model) => model.series === adapter.id && !model.free,
    ).length;
    if (series.groups)
      for (const group of adapter.sources.map((source) => source.group))
        series.groups[group] ??= 0;
  }
  data.duration = Date.now() - started;
  if (dataDir) await writeJson(path.join(dataDir, 'index.json'), data);
  return validateArchive(data);
}
function ensureModel(data, series, parsed) {
  const normalized = parsed.key
    ? { key: parsed.key, name: parsed.model }
    : normalizeModel(parsed.model);
  if (!normalized) throw new Error('Invalid model');
  const id = hash(`${series}:${normalized.key}`);
  if (!data.models[id])
    data.models[id] = {
      id,
      series,
      key: normalized.key,
      name: normalized.name,
      names: new Map(),
      albums: [],
      videos: [],
      images: 0,
      free: !!parsed.free,
      latest: null,
      first: null,
      cover: null,
      coverIndex: 0,
      groups: [],
    };
  const model = data.models[id];
  const name = displayName(parsed.model);
  model.names.set(name, (model.names.get(name) || 0) + 1);
  return model;
}
export function publicIndex(data) {
  return {
    schemaVersion: data.schemaVersion,
    scannedAt: data.scannedAt,
    duration: data.duration,
    series: data.series,
    models: Object.values(data.models),
  };
}
