export type Album = {
  id: string;
  name: string;
  title: string;
  number: number | null;
  date?: string | null;
  group: string;
  kind: string;
  count: number;
  images: string[];
  dimensions?: ([number, number] | null)[];
  cover: string | null;
  coverIndex?: number;
  free?: boolean;
};
export type Video = {
  id: string;
  name: string;
  title: string;
  number: number | null;
  date?: string | null;
  group: string;
};
export type Model = {
  id: string;
  name: string;
  series: string;
  albums: string[] | Album[];
  videos: string[] | Video[];
  images: number;
  latest: number | null;
  first: number | null;
  cover: string | null;
  coverIndex?: number;
  groups: string[];
  issues?: number[];
  free?: boolean;
};
export type Series = {
  id: string;
  name: string;
  enabled: boolean;
  sources: { dir: string; kind: string; group: string; found?: boolean }[];
  groups: Record<string, number>;
  models: number;
  albums: number;
  images: number;
  videos: number;
};
export type Index = {
  scannedAt: string | null;
  duration: number;
  series: Record<string, Series>;
  models: Model[];
  capabilities?: { videoTranscode: boolean };
  scanning?: boolean;
  ready?: boolean;
};
export type Settings = {
  pinEnabled: boolean;
  pin: string;
  mediaRoot: string;
  slideInterval: number;
  gridColumns: number;
  series?: Series[];
  capabilities?: { videoTranscode: boolean };
};
export type AuthUser = {
  name: string;
  email: string;
  avatar?: string | null;
  source?: 'cloudflare-access' | 'local';
};
export type Auth = {
  enabled: boolean;
  unlocked: boolean;
  user?: AuthUser | null;
};
