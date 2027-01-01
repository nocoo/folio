import {
  THUMB_MEDIUM,
  timelineLiveUrl,
  timelineRawUrl,
  timelineStreamUrl,
  timelineThumbUrl,
  timelineViewUrl,
} from '../api/client';
import type {
  LightboxPhoto,
  TimelineAsset,
  TimelineEvent,
  TimelineYearSummary,
} from '../api/types';
import { formatBytes } from './modelDetailViewModel';
import type { StageVideoSource } from './playerViewModel';

export type TimelineViewMode = 'waterfall' | 'grid';

export type TimelineKindFilter =
  'all' | 'photos' | 'live_photo' | 'video' | 'raw_photo';

export const TIMELINE_KIND_FILTERS: readonly {
  value: TimelineKindFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All media' },
  { value: 'photos', label: 'Photos' },
  { value: 'live_photo', label: 'Live Photos' },
  { value: 'video', label: 'Videos' },
  { value: 'raw_photo', label: 'Pure RAW' },
];

export const TIMELINE_ASSET_SORTS: readonly {
  value: string;
  label: string;
}[] = [
  { value: 'date', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'size', label: 'Largest files' },
  { value: 'name', label: 'Filename' },
];

export const TIMELINE_EVENT_SORTS: readonly {
  value: string;
  label: string;
}[] = [
  { value: 'date', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'assets', label: 'Most items' },
  { value: 'size', label: 'Largest size' },
  { value: 'title', label: 'Title' },
];

export type TimelineYearGroup = {
  year: number;
  events: TimelineEvent[];
  assetCount: number;
  sizeBytes: number;
};

export function groupTimelineEventsByYear(
  events: readonly TimelineEvent[],
): TimelineYearGroup[] {
  const byYear = new Map<number, TimelineYearGroup>();
  const order: number[] = [];
  for (const ev of events) {
    let bucket = byYear.get(ev.year);
    if (!bucket) {
      bucket = {
        year: ev.year,
        events: [],
        assetCount: 0,
        sizeBytes: 0,
      };
      byYear.set(ev.year, bucket);
      order.push(ev.year);
    }
    bucket.events.push(ev);
    bucket.assetCount += ev.assetCount;
    bucket.sizeBytes += ev.sizeBytes;
  }
  return order.map((y) => byYear.get(y)!);
}

export function formatTimelineDate(
  eventDate: string | null | undefined,
  effectiveDate?: string | null,
  year?: number | null,
): string {
  if (eventDate) return eventDate;
  if (effectiveDate) return effectiveDate;
  return year ? String(year) : '';
}

export function timelineEventMetaLine(event: TimelineEvent): string {
  const parts: string[] = [];
  if (event.photoCount > 0) {
    parts.push(
      `${event.photoCount} ${event.photoCount === 1 ? 'photo' : 'photos'}`,
    );
  }
  if (event.rawOnlyCount > 0) {
    parts.push(`${event.rawOnlyCount} RAW`);
  }
  if (event.videoCount > 0) {
    parts.push(
      `${event.videoCount} ${event.videoCount === 1 ? 'video' : 'videos'}`,
    );
  }
  if (!parts.length) {
    parts.push(`${event.assetCount} items`);
  }
  if (event.sizeBytes > 0) {
    parts.push(formatBytes(event.sizeBytes));
  }
  return parts.join(' · ');
}

export function timelineTotalsSummary(totals: {
  years: number;
  events: number;
  assets: number;
  photos: number;
  livePhotos: number;
  videos: number;
  raws: number;
  rawOnly: number;
  sizeBytes: number;
}): string[] {
  const items: string[] = [];
  if (totals.years > 0)
    items.push(`${totals.years} ${totals.years === 1 ? 'yr' : 'yrs'}`);
  if (totals.events > 0)
    items.push(
      `${totals.events.toLocaleString()} ${totals.events === 1 ? 'event' : 'events'}`,
    );
  if (totals.assets > 0)
    items.push(
      `${totals.assets.toLocaleString()} ${totals.assets === 1 ? 'item' : 'items'}`,
    );
  if (totals.livePhotos > 0)
    items.push(`${totals.livePhotos.toLocaleString()} live`);
  if (totals.videos > 0)
    items.push(
      `${totals.videos.toLocaleString()} ${totals.videos === 1 ? 'video' : 'videos'}`,
    );
  if (totals.raws > 0) items.push(`${totals.raws.toLocaleString()} RAW`);
  if (totals.sizeBytes > 0) items.push(formatBytes(totals.sizeBytes));
  return items;
}

export function formatTimelineYearChipMeta(year: TimelineYearSummary): string {
  return `${year.events} events · ${year.assets.toLocaleString()}`;
}

export function timelineAssetToLightboxPhoto(
  asset: TimelineAsset,
): LightboxPhoto {
  const dateLabel = formatTimelineDate(
    asset.eventDate,
    asset.effectiveDate,
    asset.year,
  );
  const subtitleParts = [
    dateLabel,
    asset.eventTitle && asset.eventTitle !== dateLabel
      ? asset.eventTitle
      : null,
  ].filter(Boolean);

  return {
    id: asset.id,
    albumId: asset.eventId,
    idx: asset.idx,
    filename: asset.filename,
    title: asset.eventTitle || dateLabel || asset.filename,
    subtitle: subtitleParts.join(' · '),
    width: asset.width,
    height: asset.height,
    sizeBytes: asset.sizeBytes,
    mtimeMs: asset.mtimeMs,
    liked: asset.liked,
    marked: asset.marked,
    entityType: 'timeline_asset',
    viewUrl: timelineViewUrl(asset.id, asset.mtimeMs),
    thumbUrl: timelineThumbUrl(asset.id, THUMB_MEDIUM, asset.mtimeMs),
    downloadUrl:
      asset.kind === 'raw_photo'
        ? timelineRawUrl(asset.id)
        : timelineViewUrl(asset.id, asset.mtimeMs, true),
    liveVideoUrl: asset.hasLiveVideo
      ? timelineLiveUrl(asset.id, asset.mtimeMs)
      : null,
    rawDownloadUrl: asset.hasRaw ? timelineRawUrl(asset.id) : null,
    rawFormat: asset.rawFormat,
    rawSizeBytes: asset.rawSizeBytes,
    isRawOnly: asset.kind === 'raw_photo',
  };
}

export function timelineAssetToStageSource(
  asset: TimelineAsset,
): StageVideoSource {
  const dateLabel = formatTimelineDate(
    asset.eventDate,
    asset.effectiveDate,
    asset.year,
  );
  return {
    kind: 'timeline',
    id: asset.id,
    curationKind: 'timeline_asset',
    title: asset.filename,
    collectionTitle: asset.eventTitle || dateLabel || asset.seriesName,
    subtitle: [dateLabel, asset.eventTitle, asset.seriesName]
      .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
      .join(' · '),
    filename: asset.filename,
    container: asset.ext || 'mp4',
    code: dateLabel || String(asset.year),
    durationSec: asset.durationSec || 0,
    liked: asset.liked,
    marked: asset.marked,
    supportsProgress: false,
    progress: null,
    fallbackDownloadUrl: timelineStreamUrl(asset.id, true),
  };
}

export function resolveTimelineViewMode(
  raw: string | null | undefined,
): TimelineViewMode {
  return raw === 'grid' ? 'grid' : 'waterfall';
}
