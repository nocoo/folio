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
export const playback = (video: Video, capability?: boolean) => ({
  native: /\.mp4$/i.test(video.name),
  unavailable: !/\.mp4$/i.test(video.name) && capability === false,
});
