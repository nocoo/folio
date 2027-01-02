export const schemaVersion = 10;

export const ENTITY_TYPES = Object.freeze([
  'series',
  'model',
  'album',
  'video',
  'image',
  'title',
  'media_item',
  'timeline_event',
  'timeline_asset',
  'book',
]);

export const CURATION_ACTIONS = Object.freeze(['like', 'mark']);

export const VALID_DOMAINS = Object.freeze([
  'visual',
  'cinema',
  'timeline',
  'books',
  'courses',
  'radio',
]);

export const VALID_UI_PRESETS = Object.freeze([
  'visual',
  'movie',
  'tv',
  'education',
  'children',
  'timeline',
  'books',
  'courses',
  'radio',
]);

export const VALID_SOURCE_KINDS = Object.freeze([
  'photo',
  'free',
  'video',
  'cinema_folder',
  'cinema_tv',
  'timeline_year',
  'books',
  'courses',
  'radio',
]);

export const VALID_ADAPTERS = Object.freeze([
  'studio',
  'generic',
  'cinema',
  'timeline',
  'books',
  'courses',
  'radio',
]);

export const VALID_TITLE_KINDS = Object.freeze(['movie', 'collection', 'show']);

export const VALID_TIMELINE_ASSET_KINDS = Object.freeze([
  'photo',
  'live_photo',
  'raw_photo',
  'video',
]);

export const VALID_ATTACHMENT_KINDS = Object.freeze([
  'pdf',
  'image',
  'archive',
  'document',
  'other',
]);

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

export function MediaRootConfig(value) {
  requireValue(
    object(value) &&
      text(value.id) &&
      /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value.id.trim()) &&
      text(value.name) &&
      value.name.trim().length > 0 &&
      text(value.path) &&
      value.path.trim().length > 0,
    'media root',
  );
  return value;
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
  const domain = value.domain ?? 'visual';
  requireValue(VALID_DOMAINS.includes(domain), 'domain');
  const uiPreset =
    value.uiPreset ??
    (domain === 'cinema'
      ? 'movie'
      : domain === 'timeline'
        ? 'timeline'
        : domain === 'books'
          ? 'books'
          : domain === 'courses'
            ? 'courses'
            : domain === 'radio'
              ? 'radio'
              : 'visual');
  requireValue(VALID_UI_PRESETS.includes(uiPreset), 'uiPreset');
  const adapter =
    value.adapter ??
    (domain === 'cinema'
      ? 'cinema'
      : domain === 'timeline'
        ? 'timeline'
        : domain === 'books'
          ? 'books'
          : domain === 'courses'
            ? 'courses'
            : domain === 'radio'
              ? 'radio'
              : 'generic');
  requireValue(VALID_ADAPTERS.includes(adapter), 'adapter');
  if (
    value.rootId !== undefined &&
    value.rootId !== null &&
    value.rootId !== ''
  ) {
    requireValue(text(value.rootId), 'rootId');
  }
  validateRegex(value.photoPattern, 'photoPattern');
  validateRegex(value.videoPattern, 'videoPattern');
  for (const source of value.sources) {
    requireValue(
      object(source) &&
        text(source.dir) &&
        source.dir.trim().length > 0 &&
        VALID_SOURCE_KINDS.includes(source.kind) &&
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
