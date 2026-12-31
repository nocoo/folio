export const schemaVersion = 3;
const integer = (value) => Number.isInteger(value) && value >= 0;
const text = (value) => typeof value === 'string';
const list = (value) => Array.isArray(value);
const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function requireValue(condition, field) {
  if (!condition) throw new TypeError(`Invalid archive ${field}`);
}
export function SeriesConfig(value) {
  requireValue(
    object(value) && text(value.id) && text(value.name) && list(value.sources),
    'series',
  );
  for (const source of value.sources)
    requireValue(
      object(source) &&
        text(source.dir) &&
        text(source.kind) &&
        text(source.group),
      'source',
    );
  return value;
}
export function ModelRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.series) &&
      text(value.name) &&
      list(value.albums) &&
      list(value.videos) &&
      integer(value.images),
    'model',
  );
  return value;
}
export function AlbumRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.model) &&
      text(value.path) &&
      list(value.images) &&
      integer(value.count) &&
      integer(value.coverIndex) &&
      value.coverIndex <= value.images.length,
    'album',
  );
  requireValue(
    value.count === value.images.length &&
      (value.cover === null || value.images[value.coverIndex] === value.cover),
    'album cover',
  );
  return value;
}
export function VideoRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.model) &&
      text(value.path) &&
      value.kind === 'video',
    'video',
  );
  return value;
}
export function ScanStats(value) {
  requireValue(
    object(value) &&
      integer(value.models) &&
      integer(value.albums) &&
      integer(value.images) &&
      integer(value.videos) &&
      object(value.groups),
    'statistics',
  );
  return value;
}
export function ArchiveIndex(value) {
  requireValue(
    object(value) &&
      value.schemaVersion === schemaVersion &&
      object(value.series) &&
      object(value.models) &&
      object(value.albums) &&
      object(value.videos),
    'index',
  );
  for (const series of Object.values(value.series)) ScanStats(series);
  for (const model of Object.values(value.models)) ModelRecord(model);
  for (const album of Object.values(value.albums)) AlbumRecord(album);
  for (const video of Object.values(value.videos)) VideoRecord(video);
  return value;
}
export const validateArchive = ArchiveIndex;
