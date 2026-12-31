import { expect, test } from 'bun:test';
import {
  AlbumRecord,
  CurationRecord,
  ImageRecord,
  ModelRecord,
  SeriesConfig,
  VideoRecord,
  schemaVersion,
} from '../../server/domain/schema.mjs';

const series = {
  id: 'x',
  name: 'X',
  sources: [{ dir: 'X', kind: 'photo', group: 'A' }],
};
const model = {
  id: 'm',
  key: 'm',
  name: 'M',
  albumCount: 1,
  videoCount: 0,
  imageCount: 1,
};
const album = {
  id: 'a',
  series: 'x',
  model: 'm',
  path: 'X/A',
  count: 1,
  coverIndex: 0,
};
const video = { id: 'v', series: 'x', model: 'm', path: 'X/v.mp4' };
const image = { id: 'i', albumId: 'a', idx: 0, filename: 'cover.jpg' };
const curation = { entityType: 'image', entityId: 'i', action: 'like' };

test('schema accepts valid records across all four tiers and curations', () => {
  expect(schemaVersion).toBe(4);
  expect(SeriesConfig(series)).toBe(series);
  expect(ModelRecord(model)).toBe(model);
  expect(AlbumRecord(album)).toBe(album);
  expect(VideoRecord(video)).toBe(video);
  expect(ImageRecord(image)).toBe(image);
  expect(CurationRecord(curation)).toBe(curation);
});

test('schema rejects invalid entities and curation targets', () => {
  expect(() =>
    SeriesConfig({
      id: 'x',
      name: 'X',
      sources: [{ dir: 'X', kind: 'bad', group: 'A' }],
    }),
  ).toThrow('source');
  expect(() => ModelRecord({ ...model, albumCount: -1 })).toThrow('model');
  expect(() => AlbumRecord({ ...album, count: -1 })).toThrow('album');
  expect(() => VideoRecord({ id: 'v' })).toThrow('video');
  expect(() => ImageRecord({ ...image, idx: -1 })).toThrow('image');
  expect(() =>
    CurationRecord({ entityType: 'unknown', entityId: 'i', action: 'like' }),
  ).toThrow('curation');
  expect(() =>
    CurationRecord({ entityType: 'image', entityId: 'i', action: 'star' }),
  ).toThrow('curation');
});
