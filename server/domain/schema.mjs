export const schemaVersion = 4;

export const ENTITY_TYPES = Object.freeze([
  'series',
  'model',
  'album',
  'video',
  'image',
]);

export const CURATION_ACTIONS = Object.freeze(['like', 'mark']);

export const VALID_ADAPTERS = Object.freeze(['studio', 'generic']);

const integer = (value) => Number.isInteger(value) && value >= 0;
const text = (value) => typeof value === 'string';
const list = (value) => Array.isArray(value);
const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function requireValue(condition, field) {
  if (!condition) throw new TypeError(`Invalid archive ${field}`);
}

function validateRegex(pattern, field) {
  if (pattern === undefined || pattern === null || pattern === '') return;
  requireValue(text(pattern), field);
  try {
    new RegExp(pattern, 'iu');
  } catch {
    throw new TypeError(`Invalid archive ${field}`);
  }
}

export function SeriesConfig(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      value.id.trim().length > 0 &&
      text(value.name) &&
      value.name.trim().length > 0 &&
      list(value.sources),
    'series',
  );
  const adapter = value.adapter ?? 'generic';
  requireValue(VALID_ADAPTERS.includes(adapter), 'adapter');
  validateRegex(value.photoPattern, 'photoPattern');
  validateRegex(value.videoPattern, 'videoPattern');
  for (const source of value.sources) {
    requireValue(
      object(source) &&
        text(source.dir) &&
        source.dir.trim().length > 0 &&
        ['photo', 'free', 'video'].includes(source.kind) &&
        text(source.group) &&
        source.group.trim().length > 0,
      'source',
    );
  }
  return value;
}

export function ModelRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.key) &&
      text(value.name) &&
      integer(value.albumCount) &&
      integer(value.videoCount) &&
      integer(value.imageCount),
    'model',
  );
  return value;
}

export function AlbumRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.series) &&
      text(value.model) &&
      text(value.path) &&
      integer(value.count) &&
      integer(value.coverIndex),
    'album',
  );
  return value;
}

export function VideoRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.series) &&
      text(value.model) &&
      text(value.path),
    'video',
  );
  return value;
}

export function ImageRecord(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      text(value.albumId) &&
      integer(value.idx) &&
      text(value.filename),
    'image',
  );
  return value;
}

export function CurationRecord(value) {
  requireValue(
    object(value) &&
      ENTITY_TYPES.includes(value.entityType) &&
      text(value.entityId) &&
      value.entityId.length > 0 &&
      CURATION_ACTIONS.includes(value.action),
    'curation',
  );
  return value;
}
