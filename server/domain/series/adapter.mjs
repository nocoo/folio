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
export function chooseCover(images) {
  const sorted = images.filter(validImage).sort(naturalSort);
  return (
    sorted.find((name) => /^cover\.(jpe?g|png|webp|avif|gif)$/i.test(name)) ||
    sorted.find((name) => /cover/i.test(name)) ||
    sorted[0] ||
    null
  );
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
