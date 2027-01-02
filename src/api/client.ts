import type {
  AlbumDetail,
  AlbumPreviewsResponse,
  AlbumSummary,
  Auth,
  BookDetailResponse,
  BookEpubManifest,
  BookProgress,
  BooksListResponse,
  BooksStatsResponse,
  CinemaItem,
  CinemaTitle,
  CinemaTitleDetailResponse,
  ClientMediaCapabilities,
  CuratedDomainPage,
  CurationAction,
  CurationMutationResponse,
  CurationSummary,
  EntityType,
  MediaRoot,
  MetadataScrapeResponse,
  MetadataSearchResponse,
  MetadataStatusResponse,
  MetadataTestResponse,
  Model,
  ModelDetailResponse,
  PageResult,
  PlaybackSessionResponse,
  SearchResponse,
  Series,
  SeriesAlbumsResponse,
  SeriesDomain,
  SeriesModelsResponse,
  SeriesPayload,
  SeriesTitlesResponse,
  SeriesUiPreset,
  Settings,
  TimelineAssetsResponse,
  TimelineEventDetailResponse,
  TimelineEventPreviewsResponse,
  TimelineEventsResponse,
  TimelineYearsResponse,
  WatchProgress,
} from './types';

export const THUMB_SMALL = 160;
export const THUMB_MEDIUM = 560;
export const THUMB_HD = 1600;

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public locked = false,
    public scope?: string,
    public domain?: SeriesDomain | null,
    public seriesId?: string | null,
  ) {
    super(message);
  }
}

export type QueryParams = Record<
  string,
  string | number | boolean | readonly string[] | null | undefined
>;

export function buildQuery(params?: QueryParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (
      value === undefined ||
      value === null ||
      value === '' ||
      value === false
    )
      continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null && item !== '') {
          search.append(key, String(item));
        }
      }
    } else if (value === true) {
      search.set(key, '1');
    } else {
      search.set(key, String(value));
    }
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

export function createClient(
  fetcher: Fetcher = (input, init) => fetch(input, init),
) {
  async function request<T>(
    url: string,
    options: RequestInit = {},
  ): Promise<T> {
    const response = await fetcher(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
    const data = await response.json();
    if (!response.ok)
      throw new ApiError(
        data.error || 'Request failed',
        response.status,
        Boolean(data.locked),
        typeof data.scope === 'string' ? data.scope : undefined,
        (data.domain as SeriesDomain | null | undefined) ?? null,
        (data.seriesId as string | null | undefined) ?? null,
      );
    return data as T;
  }

  const send = <T>(method: string, url: string, value?: unknown) =>
    request<T>(url, {
      method,
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
    });

  return {
    auth: () => request<Auth>('/api/auth/status'),
    unlock: (pin: string) =>
      send<{ ok: boolean }>('POST', '/api/auth/unlock', { pin }),
    lock: () => send<{ ok: boolean }>('POST', '/api/auth/lock'),
    health: () =>
      request<{
        ok: boolean;
        version: string;
        scanning: boolean;
        ready: boolean;
      }>('/api/health'),
    settings: () => request<Settings>('/api/settings'),
    saveSettings: (patch: Partial<Settings>) =>
      send<Settings>('PATCH', '/api/settings', patch),

    series: (all = false) =>
      request<SeriesPayload>(`/api/series${buildQuery({ all })}`),
    saveSeries: (config: {
      id: string;
      name: string;
      domain?: SeriesDomain;
      uiPreset?: SeriesUiPreset;
      rootId?: string | null;
      adapter?: string;
      enabled?: boolean;
      sources?: { dir: string; kind: string; group: string }[];
    }) =>
      send<{ series: Series; allSeries: Series[] }>(
        'POST',
        '/api/series',
        config,
      ),
    updateSeries: (id: string, patch: Record<string, unknown>) =>
      send<{ series: Series; allSeries: Series[] }>(
        'PATCH',
        `/api/series/${encodeURIComponent(id)}`,
        patch,
      ),
    deleteSeries: (id: string) =>
      send<{ deleted: string; allSeries: Series[] }>(
        'DELETE',
        `/api/series/${encodeURIComponent(id)}`,
      ),
    roots: () => request<{ roots: MediaRoot[] }>('/api/roots'),
    saveRoot: (root: { id: string; name?: string; path: string }) =>
      send<{ root: MediaRoot; roots: MediaRoot[] }>('POST', '/api/roots', root),
    deleteRoot: (id: string) =>
      send<{ deleted: string; roots: MediaRoot[] }>(
        'DELETE',
        `/api/roots/${encodeURIComponent(id)}`,
      ),
    scan: (seriesId?: string) =>
      send<SeriesPayload>(
        'POST',
        '/api/scan',
        seriesId ? { seriesId } : undefined,
      ),

    seriesModels: (seriesId: string, params?: QueryParams) =>
      request<SeriesModelsResponse>(
        `/api/series/${encodeURIComponent(seriesId)}/models${buildQuery(params)}`,
      ),
    seriesAlbums: (seriesId: string, params?: QueryParams) =>
      request<SeriesAlbumsResponse>(
        `/api/series/${encodeURIComponent(seriesId)}/albums${buildQuery(params)}`,
      ),
    seriesTitles: (seriesId: string, params?: QueryParams) =>
      request<SeriesTitlesResponse>(
        `/api/series/${encodeURIComponent(seriesId)}/titles${buildQuery(params)}`,
      ),
    titles: (params?: QueryParams) =>
      request<PageResult<CinemaTitle>>(`/api/titles${buildQuery(params)}`),
    title: (id: string) =>
      request<CinemaTitleDetailResponse>(
        `/api/titles/${encodeURIComponent(id)}`,
      ),
    metadataStatus: (seriesId?: string) =>
      request<MetadataStatusResponse>(
        `/api/cinema/metadata/status${buildQuery({ series: seriesId })}`,
      ),
    testMetadataConnection: (input?: {
      tmdbToken?: string;
      tmdbProxyUrl?: string;
      tmdbApiBase?: string;
      tmdbImageBase?: string;
    }) =>
      send<MetadataTestResponse>(
        'POST',
        '/api/cinema/metadata/test',
        input ?? {},
      ),
    startMetadataScrape: (input?: {
      seriesId?: string;
      mode?: 'missing' | 'review' | 'stale' | 'all';
      limit?: number;
    }) =>
      send<MetadataScrapeResponse>(
        'POST',
        '/api/cinema/metadata/scrape',
        input ?? {},
      ),
    stopMetadataScrape: () =>
      send<{ stopped: boolean }>('POST', '/api/cinema/metadata/stop', {}),
    clearArtworkCache: () =>
      send<{ cleared: boolean; cache: { files: number; bytes: number } }>(
        'POST',
        '/api/cinema/metadata/clear-cache',
        {},
      ),
    searchMetadata: (
      q: string,
      params?: { type?: 'multi' | 'movie' | 'tv'; year?: number },
    ) =>
      request<MetadataSearchResponse>(
        `/api/cinema/metadata/search${buildQuery({ q, ...params })}`,
      ),
    matchTitle: (
      titleId: string,
      input:
        | { tmdbId: number; mediaType: 'movie' | 'tv' }
        | { action: 'auto' | 'unmatch' | 'unlock' },
    ) =>
      send<CinemaTitleDetailResponse>(
        'POST',
        `/api/cinema/titles/${encodeURIComponent(titleId)}/match`,
        input,
      ),
    startPlayback: (
      itemId: string,
      options: {
        client?: ClientMediaCapabilities;
        quality?: string;
        audioIndex?: number | null;
        startSec?: number;
        previousSessionId?: string | null;
      } = {},
    ) =>
      send<PlaybackSessionResponse>(
        'POST',
        `/api/cinema/items/${encodeURIComponent(itemId)}/play`,
        options,
      ),
    startVideoPlayback: (
      videoId: string,
      options: {
        client?: ClientMediaCapabilities;
        quality?: string;
        audioIndex?: number | null;
        startSec?: number;
        previousSessionId?: string | null;
      } = {},
    ) =>
      send<PlaybackSessionResponse>(
        'POST',
        `/api/video/${encodeURIComponent(videoId)}/play`,
        options,
      ),
    timelineYears: (seriesId: string) =>
      request<TimelineYearsResponse>(
        `/api/timeline/${encodeURIComponent(seriesId)}/years`,
      ),
    timelineEvents: (seriesId: string, params?: QueryParams) =>
      request<TimelineEventsResponse>(
        `/api/timeline/${encodeURIComponent(seriesId)}/events${buildQuery(params)}`,
      ),
    timelineAssets: (seriesId: string, params?: QueryParams) =>
      request<TimelineAssetsResponse>(
        `/api/timeline/${encodeURIComponent(seriesId)}/assets${buildQuery(params)}`,
      ),
    timelineEvent: (eventId: string) =>
      request<TimelineEventDetailResponse>(
        `/api/timeline/events/${encodeURIComponent(eventId)}`,
      ),
    timelineEventPreviews: (
      eventId: string,
      params?: { page?: number; limit?: number },
    ) =>
      request<TimelineEventPreviewsResponse>(
        `/api/timeline/events/${encodeURIComponent(eventId)}/previews${buildQuery(params)}`,
      ),
    startTimelinePlayback: (
      assetId: string,
      options: {
        client?: ClientMediaCapabilities;
        quality?: string;
        audioIndex?: number | null;
        startSec?: number;
        previousSessionId?: string | null;
      } = {},
    ) =>
      send<PlaybackSessionResponse>(
        'POST',
        `/api/timeline/assets/${encodeURIComponent(assetId)}/play`,
        options,
      ),
    closePlaybackSession: (sessionId: string) =>
      send<{ closed: string }>(
        'DELETE',
        `/api/playback/sessions/${encodeURIComponent(sessionId)}`,
      ),
    saveWatchProgress: (
      itemId: string,
      progress: {
        positionSec: number;
        durationSec?: number;
        completed?: boolean;
      },
    ) =>
      send<{ progress: WatchProgress }>(
        'PATCH',
        `/api/cinema/items/${encodeURIComponent(itemId)}/progress`,
        progress,
      ),
    radioContinue: (seriesId?: string, limit = 12) =>
      request<{ items: CinemaItem[] }>(
        `/api/radio/continue${buildQuery({ series: seriesId, limit })}`,
      ),

    books: (params?: QueryParams) =>
      request<BooksListResponse>(`/api/books${buildQuery(params)}`),
    seriesBooks: (seriesId: string, params?: QueryParams) =>
      request<BooksListResponse>(
        `/api/series/${encodeURIComponent(seriesId)}/books${buildQuery(params)}`,
      ),
    booksStats: (seriesId?: string) =>
      request<BooksStatsResponse>(
        seriesId
          ? `/api/series/${encodeURIComponent(seriesId)}/books/stats`
          : '/api/books/stats',
      ),
    book: (id: string) =>
      request<BookDetailResponse>(`/api/books/${encodeURIComponent(id)}`),
    bookEpubManifest: (bookId: string, fileId: string) =>
      request<BookEpubManifest>(
        `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/epub-manifest`,
      ),
    bookProgress: (bookId: string, fileId: string) =>
      request<{ progress: BookProgress | null }>(
        `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/progress`,
      ),
    saveBookProgress: (
      bookId: string,
      fileId: string,
      progress: {
        locator?: string;
        fraction?: number;
        pageNum?: number | null;
        totalPages?: number | null;
        label?: string;
      },
    ) =>
      send<{ progress: BookProgress | null }>(
        'PUT',
        `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/progress`,
        progress,
      ),
    deleteBookProgress: (bookId: string, fileId: string) =>
      send<{ deleted: boolean }>(
        'DELETE',
        `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/progress`,
      ),

    models: (params?: QueryParams) =>
      request<PageResult<Model>>(`/api/models${buildQuery(params)}`),
    model: (id: string, params?: QueryParams) =>
      request<ModelDetailResponse>(
        `/api/models/${encodeURIComponent(id)}${buildQuery(params)}`,
      ),

    albums: (params?: QueryParams) =>
      request<PageResult<AlbumSummary>>(`/api/albums${buildQuery(params)}`),
    album: (id: string) =>
      request<AlbumDetail>(`/api/albums/${encodeURIComponent(id)}`),
    albumPreviews: (id: string, params?: { offset?: number; limit?: number }) =>
      request<AlbumPreviewsResponse>(
        `/api/albums/${encodeURIComponent(id)}/previews${buildQuery(params)}`,
      ),

    curations: () => request<CurationSummary>('/api/curations'),
    curationByDomain: (action: CurationAction, params?: QueryParams) =>
      request<CuratedDomainPage>(
        `/api/curations/${action}${buildQuery(params)}`,
      ),
    curationList: <T>(
      action: CurationAction,
      entityType: EntityType,
      params?: QueryParams,
    ) =>
      request<PageResult<T>>(
        `/api/curations/${action}/${entityType}${buildQuery(params)}`,
      ),
    setCuration: (
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
      note?: string | null,
    ) =>
      send<CurationMutationResponse>(
        'PUT',
        `/api/curations/${action}/${entityType}/${encodeURIComponent(entityId)}`,
        note !== undefined ? { note } : undefined,
      ),
    removeCuration: (
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
    ) =>
      send<CurationMutationResponse>(
        'DELETE',
        `/api/curations/${action}/${entityType}/${encodeURIComponent(entityId)}`,
      ),

    search: (params: {
      q: string;
      domain?: SeriesDomain | 'all';
      type?: EntityType;
      mode?: 'palette' | 'page';
      limit?: number;
      page?: number;
      pageSize?: number;
    }) => request<SearchResponse>(`/api/search${buildQuery(params)}`),
  };
}

export type Client = ReturnType<typeof createClient>;

export const thumb = (album: string, index = 0, width = THUMB_MEDIUM) =>
  `/api/thumb/${album}/${index}?w=${width}`;

export const full = (album: string, index: number) =>
  `/api/image/${album}/${index}`;

export const thumbById = (
  imageId: string,
  width = THUMB_MEDIUM,
  version?: number | null,
) =>
  `/api/media/thumb/${encodeURIComponent(imageId)}?w=${width}${version ? `&v=${version}` : ''}`;

export const fullById = (imageId: string, version?: number | null) =>
  `/api/media/image/${encodeURIComponent(imageId)}${version ? `?v=${version}` : ''}`;

export const cinemaStreamUrl = (itemId: string, download = false) =>
  `/api/cinema/items/${encodeURIComponent(itemId)}/stream${download ? '?download=1' : ''}`;

export const timelineThumbUrl = (
  assetId: string,
  width = THUMB_MEDIUM,
  version?: number | null,
) =>
  `/api/timeline/assets/${encodeURIComponent(assetId)}/thumb?w=${width}${version ? `&v=${version}` : ''}`;

export const timelineViewUrl = (
  assetId: string,
  version?: number | null,
  download = false,
) =>
  `/api/timeline/assets/${encodeURIComponent(assetId)}/view${buildQuery({
    v: version ?? undefined,
    download: download || undefined,
  })}`;

export const timelineLiveUrl = (assetId: string, version?: number | null) =>
  `/api/timeline/assets/${encodeURIComponent(assetId)}/live${version ? `?v=${version}` : ''}`;

export const timelineRawUrl = (assetId: string) =>
  `/api/timeline/assets/${encodeURIComponent(assetId)}/raw`;

export const timelineStreamUrl = (assetId: string, download = false) =>
  `/api/timeline/assets/${encodeURIComponent(assetId)}/stream${download ? '?download=1' : ''}`;

export const bookCoverUrl = (bookId: string, version?: number | null) =>
  `/api/books/${encodeURIComponent(bookId)}/cover${version ? `?v=${version}` : ''}`;

export const bookFileDownloadUrl = (
  bookId: string,
  fileId: string,
  inline = false,
) =>
  `/api/books/${encodeURIComponent(bookId)}/files/${encodeURIComponent(fileId)}/download${inline ? '?inline=1' : ''}`;

export const attachmentUrl = (attId: string, download = false) =>
  `/api/cinema/attachments/${encodeURIComponent(attId)}${download ? '?download=1' : ''}`;
