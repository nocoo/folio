import { expect, test } from 'bun:test';
import {
  fileExt,
  fileStem,
  formatIsoDate,
  isIgnoredEntry,
  isTimelinePhoto,
  isTimelineRaw,
  isTimelineSidecar,
  isTimelineVideo,
  isYearDirName,
  pairTimelineEventFiles,
  parseEventDateToMs,
  parseTimelineEventName,
} from '../../server/domain/timeline.mjs';
import {
  SeriesRegistry,
  TimelineSeriesAdapter,
} from '../../server/domain/series/index.mjs';

test('timeline pure classifiers and event folder parsing cover Contract C rules', () => {
  expect(isIgnoredEntry('')).toBe(true);
  expect(isIgnoredEntry('.DS_Store')).toBe(true);
  expect(isIgnoredEntry('._IMG_0001.JPG')).toBe(true);
  expect(isIgnoredEntry('@eaDir')).toBe(true);
  expect(isIgnoredEntry('Thumbs.db')).toBe(true);
  expect(isIgnoredEntry('2024')).toBe(false);

  expect(isYearDirName('2003')).toBe(true);
  expect(isYearDirName('2024')).toBe(true);
  expect(isYearDirName('Lightroom')).toBe(false);
  expect(isYearDirName('_archive')).toBe(false);
  expect(isYearDirName('1899')).toBe(false);
  expect(isYearDirName('20240')).toBe(false);

  expect(isTimelinePhoto('IMG_0001.JPG')).toBe(true);
  expect(isTimelinePhoto('IMG_0002.HEIC')).toBe(true);
  expect(isTimelinePhoto('._IMG_0001.JPG')).toBe(false);
  expect(isTimelineVideo('IMG_0001.MOV')).toBe(true);
  expect(isTimelineVideo('clip.mp4')).toBe(true);
  expect(isTimelineRaw('IMG_0001.CR3')).toBe(true);
  expect(isTimelineRaw('DSC_0001.NEF')).toBe(true);
  expect(isTimelineRaw('IMG_0001.jpg')).toBe(false);
  expect(isTimelineSidecar('IMG_0001.xmp')).toBe(true);
  expect(isTimelineSidecar('IMG_0001.txt')).toBe(false);

  expect(fileStem('IMG_0001.JPG')).toBe('img_0001');
  expect(fileStem('README')).toBe('readme');
  expect(fileExt('IMG_0001.CR3')).toBe('cr3');

  expect(parseTimelineEventName(2003, '2003-06-13')).toMatchObject({
    year: 2003,
    eventDate: '2003-06-13',
    title: '2003-06-13',
    hasDatePrefix: true,
  });
  expect(parseTimelineEventName(2021, '2021-01-24 City Museum')).toMatchObject({
    year: 2021,
    eventDate: '2021-01-24',
    title: 'City Museum',
    hasDatePrefix: true,
  });
  expect(
    parseTimelineEventName(2021, '2021-05-01_03 Mountain Trip'),
  ).toMatchObject({
    year: 2021,
    eventDate: '2021-05-01',
    title: 'Mountain Trip',
    hasDatePrefix: true,
  });
  expect(parseTimelineEventName(2019, '2019-07 Summer')).toMatchObject({
    year: 2019,
    eventDate: '2019-07-01',
    title: 'Summer',
    hasDatePrefix: true,
  });
  expect(parseTimelineEventName(2016, 'iPhone')).toMatchObject({
    year: 2016,
    eventDate: null,
    title: 'iPhone',
    hasDatePrefix: false,
  });
  expect(parseTimelineEventName(null, '')).toMatchObject({
    year: null,
    title: 'Untitled',
  });

  expect(formatIsoDate(Date.UTC(2024, 5, 26, 12, 0, 0))).toBe('2024-06-26');
  expect(formatIsoDate(0)).toBeNull();
  expect(parseEventDateToMs('2024-06-26')).toBe(
    Date.UTC(2024, 5, 26, 12, 0, 0),
  );
  expect(parseEventDateToMs('bad')).toBeNull();
});

test('pairTimelineEventFiles pairs Live Photos, deduplicates JPG/HEIC, attaches companion RAW/XMP, and promotes pure RAWs', () => {
  const paired = pairTimelineEventFiles({
    year: 2024,
    eventDate: '2024-06-26',
    topFiles: [
      {
        filename: 'IMG_0001.HEIC',
        relPath: '2024/2024-06-26 Shoot/IMG_0001.HEIC',
        sizeBytes: 1500,
        mtimeMs: 1000,
      },
      {
        filename: 'IMG_0001.JPG',
        relPath: '2024/2024-06-26 Shoot/IMG_0001.JPG',
        sizeBytes: 2500,
        mtimeMs: 1000,
      },
      {
        filename: 'IMG_0001.MOV',
        relPath: '2024/2024-06-26 Shoot/IMG_0001.MOV',
        sizeBytes: 8000,
        mtimeMs: 1000,
      },
      {
        filename: 'IMG_0002.JPG',
        relPath: '2024/2024-06-26 Shoot/IMG_0002.JPG',
        sizeBytes: 3000,
        mtimeMs: 2000,
      },
      {
        filename: 'IMG_0002.PNG',
        relPath: '2024/2024-06-26 Shoot/IMG_0002.PNG',
        sizeBytes: 4000,
        mtimeMs: 2000,
      },
      {
        filename: 'CLIP_0009.MOV',
        relPath: '2024/2024-06-26 Shoot/CLIP_0009.MOV',
        sizeBytes: 12000,
        mtimeMs: 3000,
      },
      {
        filename: 'TOP_RAW.DNG',
        relPath: '2024/2024-06-26 Shoot/TOP_RAW.DNG',
        sizeBytes: 18000,
        mtimeMs: 3500,
      },
      {
        filename: 'TOP_RAW.xmp',
        relPath: '2024/2024-06-26 Shoot/TOP_RAW.xmp',
        sizeBytes: 300,
        mtimeMs: 3500,
      },
    ],
    rawFiles: [
      {
        filename: 'IMG_0002.DNG',
        relPath: '2024/2024-06-26 Shoot/raw/IMG_0002.DNG',
        sizeBytes: 24000,
        mtimeMs: 2000,
      },
      {
        filename: 'IMG_0002.CR3',
        relPath: '2024/2024-06-26 Shoot/raw/IMG_0002.CR3',
        sizeBytes: 25000,
        mtimeMs: 2000,
      },
      {
        filename: 'IMG_0002.xmp',
        relPath: '2024/2024-06-26 Shoot/raw/IMG_0002.xmp',
        sizeBytes: 400,
        mtimeMs: 2000,
      },
      {
        filename: 'IMG_0003.CR3',
        relPath: '2024/2024-06-26 Shoot/raw/IMG_0003.CR3',
        sizeBytes: 28000,
        mtimeMs: 4000,
      },
    ],
    extraVideoFiles: [
      {
        filename: 'GX010001.MP4',
        relPath: '2024/2024-06-26 Shoot/GoPro/GX010001.MP4',
        sizeBytes: 50000,
        mtimeMs: 5000,
      },
    ],
  });

  expect(paired.assetCount).toBe(6);
  expect(paired.photoCount).toBe(2);
  expect(paired.liveCount).toBe(1);
  expect(paired.videoCount).toBe(2);
  expect(paired.rawCount).toBe(3);
  expect(paired.rawOnlyCount).toBe(2);
  expect(paired.effectiveDate).toBe('2024-06-26');

  const live = paired.assets.find((a) => a.stem === 'img_0001');
  expect(live.kind).toBe('live_photo');
  expect(live.filename).toBe('IMG_0001.JPG');
  expect(live.liveVideoRelPath).toBe('2024/2024-06-26 Shoot/IMG_0001.MOV');

  const companion = paired.assets.find((a) => a.stem === 'img_0002');
  expect(companion.kind).toBe('photo');
  expect(companion.rawFormat).toBe('CR3');
  expect(companion.rawRelPath).toBe('2024/2024-06-26 Shoot/raw/IMG_0002.CR3');
  expect(companion.xmpRelPath).toBe('2024/2024-06-26 Shoot/raw/IMG_0002.xmp');

  const pureRaw = paired.assets.find((a) => a.stem === 'img_0003');
  expect(pureRaw.kind).toBe('raw_photo');
  expect(pureRaw.rawFormat).toBe('CR3');

  // Non-date folder infers effectiveDate from earliest capturedAt within the year
  const inferred = pairTimelineEventFiles({
    year: 2016,
    eventDate: null,
    topFiles: [
      {
        filename: 'B.jpg',
        relPath: '2016/iPhone/B.jpg',
        sizeBytes: 1000,
        mtimeMs: Date.UTC(2016, 7, 15, 10, 0, 0),
        capturedAt: Date.UTC(2016, 7, 15, 10, 0, 0),
      },
      {
        filename: 'A.jpg',
        relPath: '2016/iPhone/A.jpg',
        sizeBytes: 1000,
        mtimeMs: Date.UTC(2016, 2, 10, 9, 0, 0),
        capturedAt: Date.UTC(2016, 2, 10, 9, 0, 0),
      },
    ],
  });
  expect(inferred.effectiveDate).toBe('2016-03-10');
  expect(inferred.assets[0].filename).toBe('A.jpg');

  // Out-of-year mtime falls back to YYYY-01-01; missing year falls back cleanly
  const outOfYear = pairTimelineEventFiles({
    year: 2005,
    eventDate: null,
    topFiles: [
      {
        filename: 'OLD.JPG',
        relPath: '2005/Misc/OLD.JPG',
        sizeBytes: 500,
        mtimeMs: Date.UTC(2024, 0, 2, 0, 0, 0),
      },
    ],
  });
  expect(outOfYear.effectiveDate).toBe('2005-01-01');

  const noDateNoYear = pairTimelineEventFiles({
    year: null,
    eventDate: null,
    topFiles: [
      {
        filename: 'CLIP.MP4',
        relPath: 'CLIP.MP4',
        sizeBytes: 500,
        mtimeMs: 0,
      },
    ],
  });
  expect(noDateNoYear.effectiveDate).toBe('1970-01-01');
  expect(noDateNoYear.coverAsset.kind).toBe('video');
});

test('TimelineSeriesAdapter registers cleanly in SeriesRegistry', () => {
  const adapter = new TimelineSeriesAdapter({
    id: 'timeline',
    name: 'Photo Timeline',
    rootId: 'tl-root',
    sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
  });
  expect(adapter.domain).toBe('timeline');
  expect(adapter.uiPreset).toBe('timeline');
  expect(adapter.rootId).toBe('tl-root');
  expect(adapter.adapter).toBe('timeline');
  expect(adapter.parsePhotoSet()).toBeNull();
  expect(adapter.parseVideoFile()).toBeNull();

  const reg = SeriesRegistry.fromConfigs([
    {
      id: 'timeline',
      name: 'Photo Timeline',
      domain: 'timeline',
      uiPreset: 'timeline',
      adapter: 'timeline',
      sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
    },
  ]);
  expect(reg.get('timeline')).toBeInstanceOf(TimelineSeriesAdapter);
});
