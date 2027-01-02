import { expect, test } from 'bun:test';
import {
  AlbumRecord,
  CurationRecord,
  ImageRecord,
  MediaRootConfig,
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
const cinemaSeries = {
  id: 'movies',
  name: 'Movies',
  domain: 'cinema',
  uiPreset: 'movie',
  rootId: 'movies-vol',
  adapter: 'cinema',
  sources: [
    { dir: 'movie', kind: 'cinema_folder', group: 'Movies' },
    { dir: 'tv', kind: 'cinema_tv', group: 'TV' },
  ],
};
const mediaRoot = { id: 'movies-vol', name: 'Movies Volume', path: '/media/m' };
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

test('schema accepts valid records across visual and cinema entities, roots, and curations', () => {
  expect(schemaVersion).toBe(10);
  expect(SeriesConfig(series)).toBe(series);
  expect(SeriesConfig(cinemaSeries)).toBe(cinemaSeries);
  expect(MediaRootConfig(mediaRoot)).toBe(mediaRoot);
  expect(ModelRecord(model)).toBe(model);
  expect(AlbumRecord(album)).toBe(album);
  expect(VideoRecord(video)).toBe(video);
  expect(ImageRecord(image)).toBe(image);
  expect(CurationRecord(curation)).toBe(curation);
  expect(
    CurationRecord({ entityType: 'title', entityId: 't1', action: 'like' })
      .entityType,
  ).toBe('title');
  expect(
    CurationRecord({ entityType: 'media_item', entityId: 'm1', action: 'mark' })
      .entityType,
  ).toBe('media_item');
});

test('schema rejects invalid entities, roots, domains, and curation targets', () => {
  expect(() =>
    SeriesConfig({
      id: 'x',
      name: 'X',
      sources: [{ dir: 'X', kind: 'bad', group: 'A' }],
    }),
  ).toThrow('source');
  expect(() => SeriesConfig({ ...cinemaSeries, domain: 'invalid' })).toThrow(
    'domain',
  );
  expect(() => SeriesConfig({ ...cinemaSeries, uiPreset: 'invalid' })).toThrow(
    'uiPreset',
  );
  expect(() => MediaRootConfig({ id: 'bad/id', path: '/tmp' })).toThrow('root');
  expect(() => MediaRootConfig({ id: 'ok', path: '' })).toThrow('root');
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
