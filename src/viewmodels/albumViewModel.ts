import type { Client } from '../api/client';
import type { AlbumDetail, ImageItem, LightboxPhoto } from '../api/types';

export function albumViewModel(client: Client) {
  return { load: (id: string) => client.album(id) };
}

export function albumColumns(value: number, width: number) {
  return Math.max(1, Math.min(value, width < 480 ? 2 : width < 760 ? 3 : 6));
}

export function adjacentIndices(total: number, index: number) {
  return [index - 1, index + 1].filter((i) => i >= 0 && i < total);
}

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
    liked: img.liked,
    marked: img.marked,
  }));
}
