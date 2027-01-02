import type { CinemaItem } from '../api/types';

export const AUDIO_PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2] as const;
export type AudioPlaybackSpeed = (typeof AUDIO_PLAYBACK_SPEEDS)[number];

export type AudioQueueItem = {
  item: CinemaItem;
  posterUrl?: string | null;
};

export type MiniAudioState = {
  queue: AudioQueueItem[];
  currentIndex: number;
  autoPlay?: boolean;
};

export function createMiniAudioState(
  item: CinemaItem,
  playlist: CinemaItem[],
  posterUrl?: string | null,
): MiniAudioState {
  const list = playlist.length ? playlist : [item];
  const idx = Math.max(
    0,
    list.findIndex((p) => p.id === item.id),
  );
  return {
    queue: list.map((p) => ({
      item: p,
      posterUrl: posterUrl ?? p.posterUrl ?? null,
    })),
    currentIndex: idx,
    autoPlay: true,
  };
}

export function nextAudioSpeed(current: number): AudioPlaybackSpeed {
  const idx = AUDIO_PLAYBACK_SPEEDS.findIndex((s) => s === current);
  if (idx === -1) return 1;
  return AUDIO_PLAYBACK_SPEEDS[(idx + 1) % AUDIO_PLAYBACK_SPEEDS.length];
}

export function formatAudioSpeed(speed: number): string {
  return Number.isInteger(speed) ? `${speed}.0x` : `${speed}x`;
}

export function clampAudioSeek(targetSec: number, durationSec: number): number {
  const max = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (!Number.isFinite(targetSec) || targetSec <= 0) return 0;
  return max > 0 ? Math.min(max, targetSec) : targetSec;
}

export function shouldMarkAudioCompleted(
  positionSec: number,
  durationSec: number,
): boolean {
  if (!(durationSec > 10)) return false;
  return positionSec >= Math.floor(durationSec * 0.92);
}

export function resolveAdjacentQueueIndex(
  queue: readonly AudioQueueItem[],
  currentItemId: string,
  delta: 1 | -1,
): number {
  if (!queue.length) return -1;
  const idx = queue.findIndex((q) => q.item.id === currentItemId);
  if (idx === -1) return -1;
  const next = idx + delta;
  return next >= 0 && next < queue.length ? next : -1;
}
