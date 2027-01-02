export type EntityType =
  | 'series'
  | 'model'
  | 'album'
  | 'video'
  | 'image'
  | 'title'
  | 'media_item'
  | 'timeline_event'
  | 'timeline_asset'
  | 'book';
export type CurationAction = 'like' | 'mark';
export type SeriesDomain =
  'visual' | 'cinema' | 'timeline' | 'books' | 'courses' | 'radio';
export type SeriesUiPreset =
  | 'visual'
  | 'movie'
  | 'tv'
  | 'education'
  | 'children'
  | 'timeline'
  | 'books'
  | 'courses'
  | 'radio';
export type SeriesSourceKind =
  | 'photo'
  | 'free'
  | 'video'
  | 'cinema_folder'
  | 'cinema_tv'
  | 'timeline_year'
  | 'books'
  | 'courses'
  | 'radio';
export type CinemaTitleKind = 'movie' | 'collection' | 'show';
export type TimelineAssetKind = 'photo' | 'live_photo' | 'raw_photo' | 'video';
export type BookFormat = 'epub' | 'pdf';
export type AttachmentKind = 'pdf' | 'image' | 'archive' | 'document' | 'other';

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

export type PinScopes = {
  domains: SeriesDomain[];
  seriesIds: string[];
};

export type DomainCounts = Record<SeriesDomain, number>;

export type CurationCounts = {
  series: number;
  model: number;
  album: number;
  video: number;
  image: number;
  title?: number;
  media_item?: number;
  timeline_event?: number;
  timeline_asset?: number;
  book?: number;
  total: number;
  byDomain?: DomainCounts;
};

export type CurationSummary = {
  likes: CurationCounts;
  marks: CurationCounts;
  revision?: number;
};

export type CuratedEntry = {
  entityType: EntityType;
  domain: SeriesDomain;
  id: string;
  curatedAt: number;
  note: string | null;
  item: Record<string, unknown>;
};

export type CuratedDomainPage = PageResult<CuratedEntry> & {
  domainCounts: DomainCounts & { all: number };
  subTypeCounts: Partial<Record<EntityType, number>>;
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
  locked?: boolean;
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
  timelineEvents?: number;
  timelineYears?: number;
  timelineAssets?: number;
  timelinePhotos?: number;
  timelineLivePhotos?: number;
  timelineVideos?: number;
  timelineRaws?: number;
  timelineRawOnly?: number;
  books?: number;
  bookCategories?: number;
  bookFiles?: number;
  sizeBytes?: number;
  cover: string | null;
  coverIndex: number;
  coverAssetId?: string | null;
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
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

export type CinemaMatchStatus =
  'pending' | 'matched' | 'needs_review' | 'unmatched' | 'manual';

export type CinemaCastMember = {
  id: number;
  name: string;
  character: string;
  profilePath?: string | null;
};

export type MetadataCandidate = {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle: string;
  year: number | null;
  releaseDate?: string | null;
  overview: string;
  posterPath?: string | null;
  posterPreviewUrl?: string | null;
  voteAverage: number | null;
  voteCount: number;
  score?: number;
  yearConflict?: boolean;
  conflictNote?: string;
};

export type MetadataJobState = {
  running: boolean;
  seriesId: string | null;
  mode: string | null;
  total: number;
  processed: number;
  matched: number;
  needsReview: number;
  unmatched: number;
  failed: number;
  artworkDownloaded: number;
  currentTitle: string;
  startedAt: number | null;
  finishedAt: number | null;
  lastError: string | null;
};

export type MetadataSummary = {
  total: number;
  locked: number;
  pending: number;
  matched: number;
  autoMatched: number;
  manual: number;
  needsReview: number;
  unmatched: number;
  withPoster: number;
  withBackdrop: number;
};

export type MetadataStatusResponse = {
  configured: boolean;
  tokenMask: string;
  authMode: 'bearer' | 'api_key' | 'none';
  proxyConfigured: boolean;
  apiBase: string;
  imageBase: string;
  autoScrape: boolean;
  summary: MetadataSummary;
  cache: { files: number; bytes: number };
  job: MetadataJobState;
};

export type MetadataTestResponse = {
  ok: boolean;
  status: number;
  latencyMs?: number;
  authMode?: string;
  apiBase?: string;
  imageBase?: string;
  proxyConfigured?: boolean;
  error?: string;
};

export type MetadataSearchResponse = {
  query: string;
  items: MetadataCandidate[];
};

export type MetadataScrapeResponse = {
  started: boolean;
  alreadyRunning?: boolean;
  empty?: boolean;
  job: MetadataJobState;
};

export type MediaAttachment = {
  id: string;
  seriesId: string;
  titleId: string;
  seasonId: string | null;
  itemId: string | null;
  filename: string;
  ext: string;
  kind: AttachmentKind;
  relPath: string;
  sizeBytes: number;
  mtimeMs: number;
  url: string;
  downloadUrl: string;
};

export type CinemaItem = {
  id: string;
  series: string;
  seriesName: string;
  domain?: SeriesDomain;
  titleId: string;
  titleName: string;
  seasonId: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  partIndex: number;
  filename: string;
  title: string;
  episodeName?: string;
  episodeOverview?: string;
  stillUrl?: string | null;
  posterUrl?: string | null;
  voteAverage?: number | null;
  runtimeMin?: number | null;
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
  attachments?: MediaAttachment[];
  progress?: WatchProgress | null;
  sizeBytes: number;
  mtimeMs: number;
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
  curatedAt?: number;
  note?: string | null;
};

export type CinemaSeason = {
  id: string;
  titleId: string;
  seasonNumber: number;
  name: string;
  title: string;
  overview?: string;
  airDate?: string | null;
  posterUrl?: string | null;
  relDir: string;
  itemCount: number;
  sizeBytes: number;
};

export type CinemaTitle = {
  id: string;
  series: string;
  seriesName: string;
  domain?: SeriesDomain;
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
  attachmentCount?: number;
  sizeBytes: number;
  latestMtimeMs: number;
  overview: string;
  tagline?: string;
  rating: number | null;
  voteCount?: number | null;
  runtimeMin?: number | null;
  releaseDate?: string | null;
  originalLang?: string | null;
  genres: string[];
  directors?: string[];
  cast?: CinemaCastMember[];
  collectionId?: number | null;
  collectionName: string | null;
  tmdbId: number | null;
  tmdbMediaType?: 'movie' | 'tv' | null;
  imdbId: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  posterSource?: 'tmdb' | 'local' | null;
  matchStatus?: CinemaMatchStatus;
  matchScore?: number | null;
  matchReason?: { code?: string; conflictNote?: string } | null;
  metadataSource: string;
  metadataLocked?: boolean;
  metadataFetchedAt?: number | null;
  metadataExpiresAt?: number | null;
  candidatesCount?: number;
  candidates?: MetadataCandidate[];
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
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
  matchStatuses?: Record<string, number>;
  withPoster?: number;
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
  attachments?: MediaAttachment[];
  items: CinemaItem[];
};

export type BookProgress = {
  fileId: string;
  bookId: string;
  locator: string;
  fraction: number;
  pageNum: number | null;
  totalPages: number | null;
  label: string;
  updatedAt: number;
};

export type BookEpubManifest = {
  bookId: string;
  fileId: string;
  sizeBytes: number;
  mtimeMs: number;
  entries: Record<string, number>;
};

export type Book = {
  id: string;
  series: string;
  seriesName: string;
  sourceDir: string;
  category: string;
  folderName: string;
  title: string;
  opfTitle: string;
  initialLetter: string;
  author: string;
  publisher: string;
  language: string;
  primaryFormat: BookFormat;
  formats: BookFormat[];
  volumeCount: number;
  isMultiVolume: boolean;
  sizeBytes: number;
  latestMtimeMs: number;
  hasCover: boolean;
  coverSource: 'local' | 'epub' | null;
  coverUrl: string | null;
  relDir: string;
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
  curatedAt?: number;
  note?: string | null;
  progress?: BookProgress | null;
};

export type BookFile = {
  id: string;
  bookId: string;
  seriesId: string;
  idx: number;
  filename: string;
  title: string;
  format: BookFormat;
  relPath: string;
  sizeBytes: number;
  mtimeMs: number;
  downloadUrl: string;
  progress?: BookProgress | null;
};

export type BookDetailResponse = {
  book: Book;
  files: BookFile[];
  series: Series;
};

export type BooksStatsResponse = {
  series?: Series;
  totalWorks: number;
  totalFiles: number;
  totalSizeBytes: number;
  formats: {
    epub: { works: number; files: number; sizeBytes: number };
    pdf: { works: number; files: number; sizeBytes: number };
  };
  coverCoverage: { withCover: number; withoutCover: number; pct: number };
  volumes: { single: number; multi: number };
  categories: {
    name: string;
    works: number;
    files: number;
    sizeBytes: number;
    pct: number;
  }[];
  authors: { name: string; works: number }[];
};

export type BooksListResponse = PageResult<Book> & {
  series?: Series;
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
  markNote?: string | null;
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
  markNote?: string | null;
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
  markNote?: string | null;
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
  markNote?: string | null;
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
  markNote?: string | null;
  curatedAt?: number;
  note?: string | null;
};

export type TimelineYearSummary = {
  year: number;
  events: number;
  assets: number;
  photos: number;
  livePhotos: number;
  videos: number;
  raws: number;
  rawOnly: number;
  sizeBytes: number;
  coverAssetId: string | null;
  firstDate: string | null;
  lastDate: string | null;
};

export type TimelineYearsResponse = {
  series: Series | null;
  totals: {
    years: number;
    events: number;
    assets: number;
    photos: number;
    livePhotos: number;
    videos: number;
    raws: number;
    rawOnly: number;
    sizeBytes: number;
  };
  years: TimelineYearSummary[];
};

export type TimelineEvent = {
  id: string;
  series: string;
  seriesName: string;
  sourceDir: string;
  year: number;
  eventDate: string | null;
  effectiveDate: string;
  folderName: string;
  title: string;
  relDir: string;
  coverAssetId: string | null;
  photoCount: number;
  liveCount: number;
  videoCount: number;
  rawCount: number;
  rawOnlyCount: number;
  assetCount: number;
  sizeBytes: number;
  latestMtimeMs: number;
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
  curatedAt?: number;
  note?: string | null;
};

export type TimelineAsset = {
  id: string;
  series: string;
  seriesName: string;
  eventId: string;
  eventTitle: string;
  eventDate: string | null;
  effectiveDate: string | null;
  year: number;
  idx: number;
  kind: TimelineAssetKind;
  filename: string;
  stem: string;
  relPath: string;
  ext: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sizeBytes: number;
  totalBytes: number;
  mtimeMs: number;
  capturedAt: number;
  hasLiveVideo: boolean;
  liveVideoRelPath: string | null;
  liveVideoSizeBytes: number;
  hasRaw: boolean;
  rawRelPath: string | null;
  rawFormat: string | null;
  rawSizeBytes: number;
  xmpRelPath: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  liked: boolean;
  marked: boolean;
  markNote?: string | null;
  curatedAt?: number;
  note?: string | null;
};

export type TimelineEventsResponse = PageResult<TimelineEvent> & {
  series: Series;
};

export type TimelineAssetsResponse = PageResult<TimelineAsset> & {
  series: Series;
};

export type TimelineAdjacentEvent = {
  id: string;
  title: string;
  effectiveDate: string;
  year: number;
};

export type TimelineEventDetailResponse = {
  event: TimelineEvent;
  series: Series;
  prevEvent: TimelineAdjacentEvent | null;
  nextEvent: TimelineAdjacentEvent | null;
};

export type TimelineEventPreviewsResponse = {
  eventId: string;
  previews: Record<string, string>;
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
  entityType?: 'image' | 'timeline_asset';
  viewUrl?: string;
  thumbUrl?: string;
  downloadUrl?: string;
  liveVideoUrl?: string | null;
  rawDownloadUrl?: string | null;
  rawFormat?: string | null;
  rawSizeBytes?: number;
  isRawOnly?: boolean;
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
  timelineEvents?: number;
  timelineYears?: number;
  timelineAssets?: number;
  books?: number;
  bookFiles?: number;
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
  note?: string | null;
  summary: CurationSummary;
};

export type SearchResponse = {
  query: string;
  counts: CurationCounts;
  domainCounts?: DomainCounts;
  excludedLockedCount?: number;
  series: Series[];
  models: Model[];
  albums: AlbumSummary[];
  videos: Video[];
  images: ImageItem[];
  titles?: CinemaTitle[];
  mediaItems?: CinemaItem[];
  timelineEvents?: TimelineEvent[];
  timelineAssets?: TimelineAsset[];
  books?: Book[];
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
  pinScopes?: PinScopes;
  mediaRoot: string;
  slideInterval: number;
  gridColumns: number;
  tmdbToken?: string;
  tmdbTokenConfigured?: boolean;
  tmdbTokenMask?: string;
  tmdbAuthMode?: 'bearer' | 'api_key' | 'none';
  tmdbProxyUrl?: string;
  tmdbApiBase?: string;
  tmdbImageBase?: string;
  tmdbAutoScrape?: boolean;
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
  hasProtection?: boolean;
  allProtected?: boolean;
  protectedDomains?: SeriesDomain[];
  protectedSeriesIds?: string[];
  lockedDomains?: SeriesDomain[];
  lockedSeriesIds?: string[];
  preferences?: {
    slideInterval: number;
    gridColumns: number;
  };
  user?: AuthUser | null;
};
