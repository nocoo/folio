export type EntityType =
  'series' | 'model' | 'album' | 'video' | 'image' | 'title' | 'media_item';
export type CurationAction = 'like' | 'mark';
export type SeriesDomain = 'visual' | 'cinema';
export type SeriesUiPreset =
  'visual' | 'movie' | 'tv' | 'education' | 'children';
export type SeriesSourceKind =
  'photo' | 'free' | 'video' | 'cinema_folder' | 'cinema_tv';
export type CinemaTitleKind = 'movie' | 'collection' | 'show';

export type MediaRoot = {
  id: string;
  name: string;
  path: string;
  archiveId?: string | null;
  enabled: boolean;
};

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
  title?: number;
  media_item?: number;
  total: number;
};

export type CurationSummary = {
  likes: CurationCounts;
  marks: CurationCounts;
  revision?: number;
};

export type SeriesSource = {
  dir: string;
  kind: SeriesSourceKind;
  group: string;
  found?: boolean;
};

export type Series = {
  id: string;
  name: string;
  domain?: SeriesDomain;
  uiPreset?: SeriesUiPreset;
  rootId?: string | null;
  rootPath?: string;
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
  titles?: number;
  seasons?: number;
  mediaItems?: number;
  subtitles?: number;
  sizeBytes?: number;
  cover: string | null;
  coverIndex: number;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type WatchProgress = {
  itemId?: string;
  titleId?: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: number;
};

export type PlaybackMode =
  'direct' | 'remux' | 'audio_transcode' | 'transcode' | 'external_only';

export type PlaybackAudioTrack = {
  index: number;
  streamIndex: number;
  codec: string;
  channels: number;
  channelLayout: string;
  sampleRate: number;
  bitrate: number;
  lang: string;
  title: string;
  isDefault: boolean;
};

export type PlaybackSubtitleTrack = {
  id: string;
  source: 'sidecar' | 'embedded';
  label: string;
  lang: string;
  format: string;
  isBilingual: boolean;
  filename: string;
  url: string;
};

export type PlaybackVideoInfo = {
  codec: string;
  profile: string;
  tag: string;
  width: number;
  height: number;
  bitDepth: number;
  fps: number | null;
  isHdr: boolean;
  isDolbyVision: boolean;
};

export type PlaybackSessionResponse = {
  itemId: string;
  sessionId: string | null;
  mode: PlaybackMode;
  protocol: 'progressive' | 'hls' | 'external';
  streamUrl: string;
  downloadUrl: string;
  externalUrl: string;
  externalPlayers: {
    iina: string;
    infuse: string;
    vlc: string;
  };
  startOffset: number;
  durationSec: number;
  bitrate: number;
  resolution: string | null;
  nasCpuHint: string;
  quality: string;
  reasons: string[];
  video: PlaybackVideoInfo;
  audioTracks: PlaybackAudioTrack[];
  selectedAudioIndex: number | null;
  subtitles: PlaybackSubtitleTrack[];
  bitmapSubtitles: { label: string; format: string }[];
  qualityOptions: { id: string; label: string }[];
  progress: WatchProgress | null;
};

export type ClientMediaCapabilities = {
  hevc: boolean;
  hevc10: boolean;
  hdr: boolean;
  dolbyVision: boolean;
  vp9: boolean;
  av1: boolean;
  ac3: boolean;
  eac3: boolean;
  opus: boolean;
  hlsNative: boolean;
};

export type CinemaSubtitle = {
  id: string;
  itemId: string;
  filename: string;
  relPath: string;
  format: string;
  lang: string;
  isBilingual: boolean;
  webReady: boolean;
  sizeBytes: number;
};

export type CinemaItem = {
  id: string;
  series: string;
  seriesName: string;
  titleId: string;
  titleName: string;
  seasonId: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  partIndex: number;
  filename: string;
  title: string;
  airDate: string | null;
  relPath: string;
  container: string;
  resolution: string | null;
  hdrTag: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  webPlayable: boolean;
  subtitleCount: number;
  subtitles: CinemaSubtitle[];
  progress?: WatchProgress | null;
  sizeBytes: number;
  mtimeMs: number;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type CinemaSeason = {
  id: string;
  titleId: string;
  seasonNumber: number;
  name: string;
  title: string;
  relDir: string;
  itemCount: number;
  sizeBytes: number;
};

export type CinemaTitle = {
  id: string;
  series: string;
  seriesName: string;
  uiPreset: SeriesUiPreset;
  kind: CinemaTitleKind;
  group: string;
  relDir: string;
  rawName: string;
  title: string;
  originalTitle: string;
  initialLetter: string;
  year: number | null;
  resolution: string | null;
  hdrTag: string | null;
  primaryContainer: string;
  containers: string[];
  videoCodecTag: string | null;
  audioTag: string | null;
  hasSubtitles: boolean;
  subtitleCount: number;
  subtitleLangs: string[];
  hasBilingualSub: boolean;
  webPlayable: boolean;
  seasonCount: number;
  itemCount: number;
  sizeBytes: number;
  latestMtimeMs: number;
  overview: string;
  rating: number | null;
  genres: string[];
  collectionName: string | null;
  tmdbId: number | null;
  imdbId: string | null;
  metadataSource: string;
  liked: boolean;
  marked: boolean;
  curatedAt?: number;
  note?: string | null;
};

export type CinemaFacets = {
  total: number;
  resolutions: Record<string, number>;
  containers: Record<string, number>;
  kinds: Record<string, number>;
  hdrTags: Record<string, number>;
  groups: Record<string, number>;
  yearRange: { min: number; max: number } | null;
  withSubtitles: number;
  bilingualSubtitles: number;
  directPlayable: number;
  hdrCount: number;
};

export type SeriesTitlesResponse = PageResult<CinemaTitle> & {
  series: Series;
  facets?: CinemaFacets;
};

export type CinemaTitleDetailResponse = {
  title: CinemaTitle;
  series: Series;
  seasons: CinemaSeason[];
  items: CinemaItem[];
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
  titles?: number;
  seasons?: number;
  mediaItems?: number;
  subtitles?: number;
  sizeBytes?: number;
  curations: CurationSummary;
  lastScan: ScanRun | null;
  indexRevision?: number;
};

export type SeriesPayload = {
  series: Series[];
  roots?: MediaRoot[];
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
  titles?: CinemaTitle[];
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
  roots?: MediaRoot[];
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
