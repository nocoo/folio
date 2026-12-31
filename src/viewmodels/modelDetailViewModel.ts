import type { Client } from '../api/client';
import type { Album, Video } from '../api/types';
export function modelDetailViewModel(client: Client) {
  return { load: (id: string) => client.model(id) };
}
export function detailItems<T extends Album | Video>(
  items: T[],
  group: string,
  sort: string,
): T[] {
  return items
    .filter((item) => group === 'all' || item.group === group)
    .sort((a, b) =>
      sort === 'group'
        ? a.group.localeCompare(b.group)
        : sort === 'oldest'
          ? (a.number ?? -1) - (b.number ?? -1)
          : (b.number ?? -1) - (a.number ?? -1),
    );
}
export const plural = (count: number, word: string) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? word : `${word}s`}`;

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
