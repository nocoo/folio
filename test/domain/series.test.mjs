import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import {
  StudioSeriesAdapter,
  GenericSeriesAdapter,
  SeriesRegistry,
  chooseCover,
  naturalSort,
  orderImages,
} from '../../server/domain/series/index.mjs';
import { openRepository } from '../../server/domain/db.mjs';
import { scan, safePath } from '../../server/domain/scanner.mjs';

const adapter = new StudioSeriesAdapter({
  id: 'studio',
  name: 'Studio Archive',
});
const source = { dir: 'Studio-Editorial', kind: 'photo', group: 'Editorial' };
const free = { dir: 'Studio-Lookbook', kind: 'free', group: 'Lookbook' };
const video = { dir: 'Studio-Film', kind: 'video', group: 'Film' };

for (const [name, model, number] of [
  ['No.1300 Clara Lin', 'Clara Lin', 1300],
  ['No.2363 Hannah Park', 'Hannah Park', 2363],
  ['No.406_Nora', 'Nora', 406],
  ['No.001 Fei 中國上海', 'Fei', 1],
  ['No.004 Audrey 第一期 台灣台北', 'Audrey', 4],
  ['No.008 林晚 台灣高雄', '林晚', 8],
  ['No.012 Elena 香港', 'Elena', 12],
  ['No.078 Maya 第四期', 'Maya', 78],
  ['No.697 Grace Wu', 'Grace Wu', 697],
  ['Atelier Sora Outdoor', 'Sora', null],
  ['Editorial Chloe Kim - Daylight Garden', 'Chloe Kim', null],
])
  test(`photo ${name}`, () => {
    const parsed = adapter.parsePhotoSet(source, name);
    expect(parsed.model).toBe(model);
    expect(parsed.number).toBe(number);
  });

for (const [name, model, number] of [
  ['HD001 Iris0909.wmv', 'Iris', 1],
  ['HD892 Hannah.mp4', 'Hannah', 892],
  ['HD624 Elena 4K.mp4', 'Elena', 624],
  ['HD625 Audrey_4k.mp4', 'Audrey', 625],
  ['Maya09024.wmv', 'Maya', null],
  ['Nora090526.wmv', 'Nora', null],
  ['Nora09.wmv', 'Nora', null],
  ['Nora09*.wmv', 'Nora', null],
  ['BTS No.001 Clara.mp4', 'Clara', 1],
  ['花絮 No.11 Grace.mp4', 'Grace', 11],
  ['Sora 1004.wmv', 'Sora', null],
])
  test(`video ${name}`, () => {
    const parsed = adapter.parseVideoFile(video, name);
    expect(parsed.model).toBe(model);
    expect(parsed.number).toBe(number);
  });

test('4K remains in titles but does not split subject identities', () => {
  const first = adapter.parseVideoFile(video, 'HD624 Elena 4K.mp4');
  const second = adapter.parseVideoFile(video, 'HD638 Elena.mp4');
  expect(first.model).toBe('Elena');
  expect(second.model).toBe('Elena');
  expect(first.title).toContain('4K');
});

for (const [name, number] of [
  ['2024-03-11 Lookbook Vol.001 13Pics', 1],
  ['2025-08-05 Free download Vol.118 25pics', 118],
])
  test(`lookbook ${name}`, () => {
    const parsed = adapter.parsePhotoSet(free, name);
    expect(parsed.model).toBe('Lookbook Sampler');
    expect(parsed.number).toBe(number);
    expect(parsed.free).toBe(true);
    expect(adapter.parsePhotoSet(source, name)).toBeNull();
  });

test('natural sorting and cover precedence', () => {
  const names = [
    '10.jpg',
    '2.jpg',
    '1.jpg',
    'cover.jpg',
    'cover_extra.png',
    '3.jpg',
    '._cover.jpg',
    '@eaDir',
    '.DS_Store',
    'bad.txt',
  ];
  expect(['10.jpg', '2.jpg', '1.jpg'].sort(naturalSort)).toEqual([
    '1.jpg',
    '2.jpg',
    '10.jpg',
  ]);
  expect(chooseCover(names)).toBe('cover.jpg');
  expect(chooseCover(names.filter((n) => n !== 'cover.jpg'))).toBe(
    'cover_extra.png',
  );
  expect(chooseCover(['10.jpg', '2.jpg', '1.jpg'])).toBe('1.jpg');
  expect(orderImages(['10.jpg', '2.jpg', '1.jpg', 'cover.jpg'])).toEqual([
    '1.jpg',
    '2.jpg',
    '10.jpg',
    'cover.jpg',
  ]);
  expect(chooseCover(['bad.txt'])).toBeNull();
});

test('registry loads defaults and supports dynamic series configs', async () => {
  const defaults = await SeriesRegistry.loadDefaults();
  expect(defaults.get('studio')).toBeInstanceOf(StudioSeriesAdapter);
  expect(defaults.get('portfolio').enabled).toBe(false);

  const custom = SeriesRegistry.fromConfigs([
    {
      id: 'custom',
      name: 'Custom Studio',
      enabled: true,
      adapter: 'generic',
      sources: [{ dir: 'Custom', kind: 'photo', group: 'P' }],
      photoPattern: '^Set (?<number>\\d+) (?<model>.+)$',
    },
  ]);
  expect(custom.get('custom')).toBeInstanceOf(GenericSeriesAdapter);
  expect(custom.get('custom').parsePhotoSet({}, 'Set 42 New Subject')).toEqual({
    model: 'New Subject',
    number: 42,
    title: 'Set 42 New Subject',
  });
});

test('scan populates SQLite with merged case, latest cover, lookbook statistics and source casing', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-scan-'));
  const repo = openRepository(path.join(temp, 'data', 'folio.db'));
  try {
    const media = path.join(temp, 'media');
    await fs.mkdir(path.join(media, 'Studio-Editorial'), { recursive: true });
    await fs.mkdir(
      path.join(media, 'Studio-Lookbook', '2024-03-11 Lookbook Vol.001 13Pics'),
      { recursive: true },
    );
    for (const [dir, files] of [
      ['No.001 maya', ['2.jpg', '10.jpg']],
      ['No.002 MAYA', ['1.jpg', 'cover.jpg']],
      ['No.003 Maya', ['cover_alt.png', '1.jpg', '2.jpg']],
      ['No.004 Maya 第四期', ['3.jpg', 'cover.jpg', '._cover.jpg']],
      ['No.005 Clara', ['1.jpg']],
      ['Unrecognized Folder', ['1.jpg']],
    ]) {
      const full = path.join(media, 'Studio-Editorial', dir);
      await fs.mkdir(full, { recursive: true });
      for (const file of files) await fs.writeFile(path.join(full, file), file);
    }
    await fs.mkdir(path.join(media, 'Studio-Film'), { recursive: true });
    await fs.writeFile(
      path.join(media, 'Studio-Film', 'HD001 Maya.mp4'),
      'video',
    );
    await fs.writeFile(
      path.join(
        media,
        'Studio-Lookbook',
        '2024-03-11 Lookbook Vol.001 13Pics',
        '1.jpg',
      ),
      'free',
    );

    const run = await scan({ repo, mediaRoot: media });
    expect(run.status).toBe('ok');
    expect(run.summary.unparsedCount).toBe(1);

    const maya = repo.getModel('maya');
    expect(maya.name).toBe('Maya');
    expect(maya.albumCount).toBe(4);
    expect(maya.videoCount).toBe(1);
    expect(maya.imageCount).toBe(9);
    expect(maya.latest).toBe(4);
    expect(maya.first).toBe(1);

    const mayaAlbums = repo.listAlbums({ modelId: maya.id, sort: 'latest' });
    expect(mayaAlbums.items).toHaveLength(4);
    expect(mayaAlbums.items[0].id).toBe(maya.cover);
    const firstAlbum = repo.getAlbum(mayaAlbums.items[0].id);
    expect(firstAlbum.images[firstAlbum.coverIndex].filename).toBe('cover.jpg');
    const thirdAlbum = repo.getAlbum(mayaAlbums.items[1].id);
    expect(thirdAlbum.images[thirdAlbum.coverIndex].filename).toBe(
      'cover_alt.png',
    );
    const oldestAlbum = repo.getAlbum(mayaAlbums.items[3].id);
    expect(oldestAlbum.images[oldestAlbum.coverIndex].filename).toBe('2.jpg');

    const studio = repo.getSeries('studio');
    expect(studio.groups.Lookbook).toBe(1);
    expect(studio.models).toBe(2);
    expect(studio.albums).toBe(6);
    expect(repo.getModel('lookbook-sampler').name).toBe('Lookbook Sampler');
  } finally {
    repo.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('generic adapter parses videos and scanner helpers enforce path safety', async () => {
  const generic = new GenericSeriesAdapter({
    id: 'portfolio',
    name: 'Portfolio Series',
    enabled: true,
    photoPattern: '^No\\.(?<number>\\d+)\\s+(?<model>.+)$',
    videoPattern: '^(?<model>\\S+)\\s+Vol\\.(?<number>\\d+)$',
  });
  expect(generic.parsePhotoSet({}, 'unmatched')).toBeNull();
  expect(generic.parseVideoFile({}, 'readme.txt')).toBeNull();
  expect(generic.parseVideoFile({}, 'Sora Vol.12.mp4')).toEqual({
    model: 'Sora',
    number: 12,
    title: 'Sora Vol.12',
  });
  expect(generic.parseVideoFile({}, 'BonusClip.mp4')).toEqual({
    model: 'BonusClip',
    number: null,
    title: 'BonusClip',
  });

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-safe-'));
  try {
    await fs.writeFile(path.join(temp, 'a.jpg'), 'img');
    const resolved = await safePath(temp, 'a.jpg');
    expect(resolved.endsWith('a.jpg')).toBe(true);
    await expect(safePath(temp, '../etc/passwd')).rejects.toThrow(
      'Invalid media path',
    );
    await expect(safePath(temp, '/etc/passwd')).rejects.toThrow(
      'Invalid media path',
    );
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
