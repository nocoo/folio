import type { Client } from '../api/client';
import type { Album } from '../api/types';
export function albumViewModel(client: Client) {
  return { load: (id: string) => client.album(id) };
}
export function albumColumns(value: number, width: number) {
  return Math.max(1, Math.min(value, width < 480 ? 2 : width < 760 ? 3 : 6));
}
export function adjacent(album: Album, index: number) {
  return [index - 1, index + 1].filter(
    (i) => i >= 0 && i < album.images.length,
  );
}
