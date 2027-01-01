export type EntityType = 'series' | 'model' | 'album' | 'video' | 'image';
export type CurationAction = 'like' | 'mark';

export type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  start: number;
  end: number;
};

export type CurationCounts = {
  series: number;
  model: number;
  album: number;
  video: number;
  image: number;
  total: number;
};

export type CurationSummary = {
  likes: CurationCounts;
  marks: CurationCounts;
  revision?: number;
};

export type SeriesSource = {
  dir: string;
  kind: 'photo' | 'free' | 'video';
  group: string;
  found?: boolean;
};

export type Series = {
  id: string;
  name: string;
  adapter?: string;
  enabled: boolean;
  photoPattern?: string;
  videoPattern?: string;
  sources: SeriesSource[];
  groups: Record<string, number>;
  models: number;
  albums: number;
  images: number;
  videos: number;
  sizeBytes?: number;
  cover: string | null;
  coverIndex: number;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type ModelSeriesStat = {
  id: string;
  name: string;
  albums: number;
  videos: number;
  images: number;
  sizeBytes?: number;
};

export type Model = {
  id: string;
  key: string;
  name: string;
  nameLocked?: boolean;
  free?: boolean;
  albumCount: number;
  videoCount: number;
  imageCount: number;
  sizeBytes?: number;
  seriesCount: number;
  seriesList: ModelSeriesStat[];
  first: number | null;
  latest: number | null;
  cover: string | null;
  coverIndex: number;
  groups: string[];
  aliases?: { alias: string; source: string }[];
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type AlbumSummary = {
  id: string;
  series: string;
  seriesName: string;
  model: string;
  modelName: string;
  modelKey: string;
  group: string;
  kind: string;
  name: string;
  title: string;
  number: number | null;
  date?: string | null;
  free?: boolean;
  path: string;
  cover: string | null;
  coverImageId?: string | null;
  coverIndex: number;
  count: number;
  sizeBytes?: number;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type AlbumImage = {
  id: string;
  albumId: string;
  idx: number;
  filename: string;
  width: number | null;
  height: number | null;
  sizeBytes?: number | null;
  mtimeMs?: number | null;
  liked: boolean;
  marked: boolean;
};

export type AlbumDetail = AlbumSummary & {
  images: AlbumImage[];
  dimensions: ([number, number] | null)[];
};

export type Video = {
  id: string;
  series: string;
  seriesName?: string;
  model: string;
  modelName?: string;
  modelKey?: string;
  group: string;
  name: string;
  title: string;
  number: number | null;
  date?: string | null;
  path?: string;
  sizeBytes?: number;
  liked?: boolean;
  marked?: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type ImageItem = {
  id: string;
  albumId: string;
  idx: number;
  filename: string;
  width: number | null;
  height: number | null;
  relPath: string;
  albumTitle: string;
  albumNumber: number | null;
  albumGroup: string;
  modelId: string;
  modelName: string;
  seriesId: string;
  seriesName: string;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type LightboxPhoto = {
  id: string;
  albumId: string;
  idx: number;
  filename: string;
  title: string;
  subtitle?: string;
  width?: number | null;
  height?: number | null;
  sizeBytes?: number | null;
  mtimeMs?: number | null;
  liked: boolean;
  marked: boolean;
};

export type AlbumPreviewsResponse = {
  albumId: string;
  previews: Record<string, string>;
};

export type ScanRun = {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  duration: number;
  status: string;
  summary: Record<string, unknown> | null;
};

export type ArchiveStats = {
  series: number;
  models: number;
  albums: number;
  videos: number;
  images: number;
  sizeBytes?: number;
  curations: CurationSummary;
  lastScan: ScanRun | null;
  indexRevision?: number;
};

export type SeriesPayload = {
  series: Series[];
  stats: ArchiveStats;
  scanning: boolean;
  ready: boolean;
  status?: string;
  summary?: {
    incomplete?: boolean;
    readErrorCount?: number;
    [key: string]: unknown;
  } | null;
  capabilities?: { videoTranscode: boolean };
};

export type SeriesModelsResponse = PageResult<Model> & {
  series: Series;
};

export type SeriesAlbumsResponse = PageResult<AlbumSummary> & {
  series: Series;
};

export type ModelDetailResponse = {
  model: Model;
  albums: PageResult<AlbumSummary>;
  videos: PageResult<Video>;
};

export type CurationMutationResponse = {
  action: CurationAction;
  entityType: EntityType;
  entityId: string;
  active: boolean;
  summary: CurationSummary;
};

export type SearchResponse = {
  query: string;
  counts: CurationCounts;
  series: Series[];
  models: Model[];
  albums: AlbumSummary[];
  videos: Video[];
  images: ImageItem[];
  pagination?: {
    total: number;
    page: number;
    pageSize: number;
    pages: number;
    start: number;
    end: number;
  };
};

export type Settings = {
  pinEnabled: boolean;
  pin: string;
  mediaRoot: string;
  slideInterval: number;
  gridColumns: number;
  series?: Series[];
  stats?: ArchiveStats;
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
