import type { Client } from '../api/client';
import type { AlbumDetail, ImageItem, LightboxPhoto } from '../api/types';

export function albumViewModel(client: Client) {
  return {
    load: (id: string) => client.album(id),
    loadPreviews: (id: string, offset = 0, limit = 48) =>
      client.albumPreviews(id, { offset, limit }),
  };
}

export function albumColumns(value: number, width: number) {
  return Math.max(1, Math.min(value, width < 480 ? 2 : width < 760 ? 3 : 6));
}

export function adjacentIndices(total: number, index: number) {
  return [index - 1, index + 1].filter((i) => i >= 0 && i < total);
}

// Reading-order preload window: next 2 frames first, then previous 1 frame.
export function preloadIndices(total: number, index: number) {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const i of [index + 1, index + 2, index - 1]) {
    if (i >= 0 && i < total && i !== index && !seen.has(i)) {
      seen.add(i);
      out.push(i);
    }
  }
  return out;
}

export function shouldUseHdPreview(
  photo: Pick<LightboxPhoto, 'width' | 'height' | 'sizeBytes'> | undefined,
): boolean {
  if (!photo) return false;
  if (photo.width && photo.width > 1800) return true;
  if (photo.height && photo.height > 1800) return true;
  if (photo.sizeBytes && photo.sizeBytes > 1_500_000) return true;
  return false;
}

type QueueEntry = {
  id: string;
  priority: number;
  grant: () => void;
};

// Bounded viewport-priority concurrency limiter for medium thumbnail loading.
// Prevents a newly opened 80-photo album from flooding a 4-core NAS all at once.
export function createImageLoadQueue(maxConcurrent = 6) {
  const active = new Set<string>();
  const waiting: QueueEntry[] = [];

  const pump = () => {
    while (active.size < maxConcurrent && waiting.length > 0) {
      let bestIdx = 0;
      for (let i = 1; i < waiting.length; i++) {
        if (waiting[i].priority < waiting[bestIdx].priority) bestIdx = i;
      }
      const next = waiting.splice(bestIdx, 1)[0];
      active.add(next.id);
      next.grant();
    }
  };

  return {
    get activeCount() {
      return active.size;
    },
    get waitingCount() {
      return waiting.length;
    },
    acquire(id: string, priority: number, grant: () => void) {
      if (active.has(id)) {
        grant();
        return;
      }
      const existingIdx = waiting.findIndex((e) => e.id === id);
      if (existingIdx !== -1) {
        waiting[existingIdx].priority = Math.min(
          waiting[existingIdx].priority,
          priority,
        );
        return;
      }
      waiting.push({ id, priority, grant });
      pump();
    },
    cancel(id: string) {
      const idx = waiting.findIndex((e) => e.id === id);
      if (idx !== -1) waiting.splice(idx, 1);
    },
    release(id: string) {
      if (active.delete(id)) pump();
    },
    clear() {
      active.clear();
      waiting.length = 0;
    },
  };
}

export type ImageLoadQueue = ReturnType<typeof createImageLoadQueue>;

export function albumToLightboxPhotos(album: AlbumDetail): LightboxPhoto[] {
  const title =
    album.number === null
      ? album.title
      : `No.${String(album.number).padStart(3, '0')}`;
  return album.images.map((img) => ({
    id: img.id,
    albumId: album.id,
    idx: img.idx,
    filename: img.filename,
    title,
    subtitle: album.modelName,
    width: img.width,
    height: img.height,
    sizeBytes: img.sizeBytes ?? null,
    mtimeMs: img.mtimeMs ?? null,
    liked: img.liked,
    marked: img.marked,
  }));
}

export function imagesToLightboxPhotos(images: ImageItem[]): LightboxPhoto[] {
  return images.map((img) => ({
    id: img.id,
    albumId: img.albumId,
    idx: img.idx,
    filename: img.filename,
    title:
      img.albumNumber === null
        ? img.albumTitle
        : `No.${String(img.albumNumber).padStart(3, '0')}`,
    subtitle: `${img.modelName} · ${img.seriesName}`,
    width: img.width,
    height: img.height,
    liked: img.liked,
    marked: img.marked,
  }));
}
