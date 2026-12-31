import { expect, test } from 'bun:test';
import {
  ArchiveIndex,
  AlbumRecord,
  ModelRecord,
  ScanStats,
  SeriesConfig,
  VideoRecord,
} from '../../server/domain/schema.mjs';
const series = {
  id: 'x',
  name: 'X',
  sources: [{ dir: 'X', kind: 'photo', group: 'A' }],
};
const model = {
  id: 'm',
  series: 'x',
  name: 'M',
  albums: [],
  videos: [],
  images: 0,
};
const album = {
  id: 'a',
  model: 'm',
  path: 'X/A',
  images: ['cover.jpg'],
  count: 1,
  cover: 'cover.jpg',
  coverIndex: 0,
};
const video = { id: 'v', model: 'm', path: 'X/v.mp4', kind: 'video' };
test('schema accepts independent stable factories', () => {
  expect(SeriesConfig(series)).toBe(series);
  expect(ModelRecord(model)).toBe(model);
  expect(AlbumRecord(album)).toBe(album);
  expect(VideoRecord(video)).toBe(video);
  expect(
    ScanStats({ models: 1, albums: 1, images: 1, videos: 1, groups: { A: 1 } })
      .images,
  ).toBe(1);
});
test('schema rejects inconsistent cover and bad statistics', () => {
  expect(() => AlbumRecord({ ...album, coverIndex: 2 })).toThrow('album');
  expect(() => AlbumRecord({ ...album, count: 2 })).toThrow('cover');
  expect(() => ScanStats({ models: -1 })).toThrow('statistics');
  expect(() => ArchiveIndex({ schemaVersion: 1 })).toThrow('index');
});
test('schema validates full index records', () => {
  expect(
    ArchiveIndex({
      schemaVersion: 3,
      series: {
        x: { models: 1, albums: 1, images: 1, videos: 1, groups: { A: 1 } },
      },
      models: { m: model },
      albums: { a: album },
      videos: { v: video },
    }).schemaVersion,
  ).toBe(3);
});
