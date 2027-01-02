export const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});
export const naturalSort = (a, b) => collator.compare(a, b);
export const imageExtension = /\.(jpe?g|png|webp|avif|gif)$/i;
export const videoExtension = /\.(mp4|wmv|avi)$/i;
export const validImage = (name) =>
  imageExtension.test(name) &&
  !name.startsWith('._') &&
  name !== '.DS_Store' &&
  name !== '@eaDir';
export const validVideo = (name) =>
  videoExtension.test(name) &&
  !name.startsWith('._') &&
  name !== '.DS_Store' &&
  name !== '@eaDir';
export const normalized = (name) => name.trim().toLocaleLowerCase('en-US');
export const cleanModel = (name) => name.trim().replace(/\s+/g, ' ');
export function displayName(name) {
  return name === name.toLowerCase()
    ? name.charAt(0).toUpperCase() + name.slice(1)
    : name;
}
const COVER_EXT_PRIORITY = new Map([
  ['png', 0],
  ['jpg', 1],
  ['jpeg', 2],
  ['webp', 3],
  ['avif', 4],
  ['gif', 5],
]);

function coverExtRank(name) {
  const dot = String(name || '').lastIndexOf('.');
  if (dot < 0) return 99;
  return COVER_EXT_PRIORITY.get(name.slice(dot + 1).toLowerCase()) ?? 99;
}

export function chooseCover(images) {
  const entries = images
    .map((item) =>
      typeof item === 'string'
        ? { filename: item, width: null, height: null }
        : item,
    )
    .filter((item) => item && validImage(item.filename))
    .sort((a, b) => naturalSort(a.filename, b.filename));
  if (!entries.length) return null;

  const exact = entries.filter((e) =>
    /^cover\.(png|jpe?g|webp|avif|gif)$/i.test(e.filename),
  );
  if (exact.length) {
    exact.sort(
      (a, b) =>
        coverExtRank(a.filename) - coverExtRank(b.filename) ||
        naturalSort(a.filename, b.filename),
    );
    return exact[0].filename;
  }

  const loose = entries.find((e) => /cover/i.test(e.filename));
  if (loose) return loose.filename;

  const portrait = entries.find(
    (e) =>
      Number.isFinite(e.width) &&
      Number.isFinite(e.height) &&
      e.width > 0 &&
      e.height > 0 &&
      e.height > e.width,
  );
  if (portrait) return portrait.filename;

  return entries[0].filename;
}
export function orderImages(images) {
  const sorted = images.filter(validImage).sort(naturalSort);
  return sorted;
}
export function normalizeModel(name) {
  const value = cleanModel(name).replace(/\s+/g, ' ');
  if (!value) return null;
  return { key: normalized(value), name: displayName(value) };
}
export class SeriesAdapter {
  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
    this.enabled = config.enabled !== false;
    this.sources = config.sources || [];
  }
  parsePhotoSet() {
    return null;
  }
  parseVideoFile() {
    return null;
  }
}
