import type { Client, QueryParams } from '../api/client';
import type { Video } from '../api/types';

export function modelDetailViewModel(client: Client) {
  return {
    load: (id: string, params?: QueryParams) => client.model(id, params),
  };
}

export const plural = (count: number, word: string, pluralWord?: string) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? word : (pluralWord ?? (word.endsWith('s') ? word : `${word}s`))}`;

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

export function formatBytes(bytes: number | null | undefined): string {
  if (
    bytes === null ||
    bytes === undefined ||
    !Number.isFinite(bytes) ||
    bytes <= 0
  ) {
    return '0 B';
  }
  let value = Math.round(bytes);
  if (value < 1024) return `${value} B`;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  let rounded = Number(value.toFixed(decimals));
  if (rounded >= 1024 && unit < BYTE_UNITS.length - 1) {
    rounded = Number((rounded / 1024).toFixed(2));
    unit += 1;
  }
  return `${rounded} ${BYTE_UNITS[unit]}`;
}

const pad = (value: number) => String(value).padStart(3, '0');

export const issueRange = (first: number | null, latest: number | null) => {
  if (first === null && latest === null) return null;
  if (first === null || latest === null || first === latest)
    return `No.${pad((first ?? latest) as number)}`;
  const [low, high] = first < latest ? [first, latest] : [latest, first];
  return `No.${pad(low)}–${pad(high)}`;
};

export function albumCaption(title: string, subject: string) {
  const escaped = subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return title
    .replace(/\b(?:No|HD|MD)\.?\s*\d+\*?/gi, '')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(subject ? new RegExp(escaped, 'gi') : /$^/, '')
    .replace(/\s*\[.*?\]\s*/g, ' ')
    .replace(/^[\s\-–—·_.,]+|[\s\-–—·_.,]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const playback = (video: Video, capability?: boolean) => ({
  native: /\.mp4$/i.test(video.name),
  unavailable: !/\.mp4$/i.test(video.name) && capability === false,
});
