import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  CURATION_ACTIONS,
  ENTITY_TYPES,
  MediaRootConfig,
  SeriesConfig,
  VALID_DOMAINS,
  VALID_SOURCE_KINDS,
  schemaVersion,
} from './schema.mjs';
import {
  DEFAULT_SERIES_PATH,
  SeriesRegistry,
  normalizeModel,
} from './series/index.mjs';
import { initialLetter, pinyinSortKey } from './pinyin.mjs';
import { parseCinemaName } from './cinema.mjs';
import {
  DEFAULT_TMDB_API_BASE,
  DEFAULT_TMDB_IMAGE_BASE,
  VALID_MATCH_STATUSES,
  normalizeBaseUrl,
} from './metadata.mjs';

export const DEFAULT_PAGE_SIZE = 100;
export const DEFAULT_PIN_SCOPES = Object.freeze({
  domains: Object.freeze([...VALID_DOMAINS]),
  seriesIds: Object.freeze([]),
});
export const DEFAULT_SETTINGS = Object.freeze({
  pinEnabled: true,
  pin: '0000',
  pinScopes: DEFAULT_PIN_SCOPES,
  mediaRoot: '/volume1/archive',
  slideInterval: 3,
  gridColumns: 4,
  tmdbToken: '',
  tmdbProxyUrl: '',
  tmdbApiBase: DEFAULT_TMDB_API_BASE,
  tmdbImageBase: DEFAULT_TMDB_IMAGE_BASE,
  tmdbAutoScrape: true,
});

export function normalizePinScopes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { domains: [...VALID_DOMAINS], seriesIds: [] };
  }
  const domainSet = new Set();
  const rawDomains = Array.isArray(raw.domains) ? raw.domains : [];
  for (const d of rawDomains) {
    if (typeof d === 'string' && VALID_DOMAINS.includes(d)) {
      domainSet.add(d);
    }
  }
  const seriesSet = new Set();
  const rawSeries = Array.isArray(raw.seriesIds) ? raw.seriesIds : [];
  for (const s of rawSeries) {
    const trimmed = typeof s === 'string' ? s.trim() : '';
    if (trimmed) seriesSet.add(trimmed);
  }
  return {
    domains: VALID_DOMAINS.filter((d) => domainSet.has(d)),
    seriesIds: [...seriesSet],
  };
}

function normalizeExcludeIds(excludeSeriesIds) {
  if (!Array.isArray(excludeSeriesIds) || !excludeSeriesIds.length) return [];
  const seen = new Set();
  const out = [];
  for (const id of excludeSeriesIds) {
    const trimmed = typeof id === 'string' ? id.trim() : '';
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export const hashId = (value) =>
  createHash('sha256').update(value).digest('hex').slice(0, 20);
export const modelIdFor = (canonicalKey) => hashId(`model:${canonicalKey}`);
export const albumIdFor = (seriesId, relPath) =>
  hashId(`${seriesId}/${relPath}`);
export const videoIdFor = (seriesId, relPath) =>
  hashId(`${seriesId}/${relPath}`);
export const imageIdFor = (albumId, filename) =>
  hashId(`${albumId}/${filename}`);
export const titleIdFor = (seriesId, relDir) =>
  hashId(`title:${seriesId}/${relDir}`);
export const seasonIdFor = (titleId, seasonNumber) =>
  hashId(`season:${titleId}:${seasonNumber}`);
export const mediaItemIdFor = (seriesId, relPath) =>
  hashId(`media:${seriesId}/${relPath}`);
export const subtitleIdFor = (itemId, relPath) =>
  hashId(`sub:${itemId}/${relPath}`);
export const artworkIdFor = (entityType, entityId, role, source) =>
  hashId(`art:${entityType}:${entityId}:${role}:${source}`);
export const timelineEventIdFor = (seriesId, relDir) =>
  hashId(`tl-event:${seriesId}/${relDir}`);
export const timelineAssetIdFor = (seriesId, relPath) =>
  hashId(`tl-asset:${seriesId}/${relPath}`);
export const bookIdFor = (seriesId, relDir) =>
  hashId(`book:${seriesId}/${relDir}`);
export const bookFileIdFor = (bookId, relPath) =>
  hashId(`bookfile:${bookId}/${relPath}`);
export const attachmentIdFor = (titleId, relPath) =>
  hashId(`att:${titleId}/${relPath}`);

function normalizeFilterList(list, single) {
  const out = [];
  const seen = new Set();
  const push = (value) => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed === 'all' || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  for (const source of [list, single]) {
    if (Array.isArray(source)) {
      for (const item of source) push(item);
    } else {
      push(source);
    }
  }
  return out;
}

const sqlPlaceholders = (items) => items.map(() => '?').join(', ');

const DDL = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS archive_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media_roots (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  path       TEXT NOT NULL UNIQUE,
  archive_id TEXT,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS series (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  sort_key      TEXT NOT NULL DEFAULT '',
  domain        TEXT NOT NULL DEFAULT 'visual',
  ui_preset     TEXT NOT NULL DEFAULT 'visual',
  root_id       TEXT,
  adapter       TEXT NOT NULL DEFAULT 'generic',
  enabled       INTEGER NOT NULL DEFAULT 1,
  photo_pattern TEXT,
  video_pattern TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  scan_gen      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS series_sources (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id  TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  dir        TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('photo', 'free', 'video', 'cinema_folder', 'cinema_tv', 'timeline_year', 'books', 'courses', 'radio')),
  group_name TEXT NOT NULL,
  found      INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(series_id, dir)
);

CREATE TABLE IF NOT EXISTS models (
  id             TEXT PRIMARY KEY,
  canonical_key  TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  initial_letter TEXT NOT NULL DEFAULT '',
  sort_key       TEXT NOT NULL DEFAULT '',
  name_locked    INTEGER NOT NULL DEFAULT 0,
  is_free        INTEGER NOT NULL DEFAULT 0,
  cover_album_id TEXT,
  cover_index    INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS model_aliases (
  alias_key  TEXT PRIMARY KEY,
  model_id   TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  source     TEXT NOT NULL DEFAULT 'auto',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
  id             TEXT PRIMARY KEY,
  series_id      TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  model_id       TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  group_name     TEXT NOT NULL,
  kind           TEXT NOT NULL,
  name           TEXT NOT NULL,
  title          TEXT NOT NULL,
  initial_letter TEXT NOT NULL DEFAULT '',
  sort_key       TEXT NOT NULL DEFAULT '',
  issue_number   INTEGER,
  release_date   TEXT,
  is_free        INTEGER NOT NULL DEFAULT 0,
  source_dir     TEXT,
  rel_path       TEXT NOT NULL UNIQUE,
  cover_image_id TEXT,
  cover_index    INTEGER NOT NULL DEFAULT 0,
  image_count    INTEGER NOT NULL DEFAULT 0,
  size_bytes     INTEGER NOT NULL DEFAULT 0,
  present        INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  id           TEXT PRIMARY KEY,
  series_id    TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  model_id     TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  group_name   TEXT NOT NULL,
  name         TEXT NOT NULL,
  title        TEXT NOT NULL,
  sort_key     TEXT NOT NULL DEFAULT '',
  issue_number INTEGER,
  release_date TEXT,
  source_dir   TEXT,
  rel_path     TEXT NOT NULL UNIQUE,
  size_bytes   INTEGER,
  mtime_ms     INTEGER,
  present      INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
  id         TEXT PRIMARY KEY,
  album_id   TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  filename   TEXT NOT NULL,
  width      INTEGER,
  height     INTEGER,
  size_bytes INTEGER,
  mtime_ms   INTEGER,
  UNIQUE(album_id, filename)
);

CREATE TABLE IF NOT EXISTS media_titles (
  id                  TEXT PRIMARY KEY,
  series_id           TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL CHECK (kind IN ('movie', 'collection', 'show')),
  group_name          TEXT NOT NULL,
  source_dir          TEXT,
  rel_dir             TEXT NOT NULL,
  raw_name            TEXT NOT NULL,
  title               TEXT NOT NULL,
  original_title      TEXT NOT NULL DEFAULT '',
  initial_letter      TEXT NOT NULL DEFAULT '',
  sort_key            TEXT NOT NULL DEFAULT '',
  year                INTEGER,
  resolution          TEXT,
  hdr_tag             TEXT,
  primary_container   TEXT NOT NULL DEFAULT '',
  containers_json     TEXT NOT NULL DEFAULT '[]',
  video_codec_tag     TEXT,
  audio_tag           TEXT,
  has_subtitles       INTEGER NOT NULL DEFAULT 0,
  subtitle_count      INTEGER NOT NULL DEFAULT 0,
  subtitle_langs_json TEXT NOT NULL DEFAULT '[]',
  has_bilingual_sub   INTEGER NOT NULL DEFAULT 0,
  web_playable        INTEGER NOT NULL DEFAULT 0,
  season_count        INTEGER NOT NULL DEFAULT 0,
  item_count          INTEGER NOT NULL DEFAULT 0,
  size_bytes          INTEGER NOT NULL DEFAULT 0,
  latest_mtime_ms     INTEGER NOT NULL DEFAULT 0,
  overview            TEXT NOT NULL DEFAULT '',
  tagline             TEXT NOT NULL DEFAULT '',
  rating              REAL,
  vote_count          INTEGER,
  runtime_min         INTEGER,
  release_date        TEXT,
  original_lang       TEXT,
  genres_json         TEXT NOT NULL DEFAULT '[]',
  directors_json      TEXT NOT NULL DEFAULT '[]',
  cast_json           TEXT NOT NULL DEFAULT '[]',
  collection_id       INTEGER,
  collection_name     TEXT,
  tmdb_id             INTEGER,
  tmdb_media_type     TEXT,
  imdb_id             TEXT,
  poster_path         TEXT,
  backdrop_path       TEXT,
  match_status        TEXT NOT NULL DEFAULT 'pending',
  match_score         REAL,
  match_reason        TEXT,
  candidates_json     TEXT,
  metadata_source     TEXT NOT NULL DEFAULT 'folder',
  metadata_locked     INTEGER NOT NULL DEFAULT 0,
  metadata_fetched_at INTEGER,
  metadata_expires_at INTEGER,
  metadata_raw_json   TEXT,
  present             INTEGER NOT NULL DEFAULT 1,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  UNIQUE(series_id, rel_dir)
);

CREATE TABLE IF NOT EXISTS media_seasons (
  id            TEXT PRIMARY KEY,
  title_id      TEXT NOT NULL REFERENCES media_titles(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  name          TEXT NOT NULL,
  title         TEXT NOT NULL,
  overview      TEXT NOT NULL DEFAULT '',
  air_date      TEXT,
  poster_path   TEXT,
  rel_dir       TEXT NOT NULL,
  item_count    INTEGER NOT NULL DEFAULT 0,
  size_bytes    INTEGER NOT NULL DEFAULT 0,
  present       INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE(title_id, season_number)
);

CREATE TABLE IF NOT EXISTS media_items (
  id               TEXT PRIMARY KEY,
  series_id        TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  title_id         TEXT NOT NULL REFERENCES media_titles(id) ON DELETE CASCADE,
  season_id        TEXT REFERENCES media_seasons(id) ON DELETE CASCADE,
  episode_number   INTEGER,
  part_index       INTEGER NOT NULL DEFAULT 0,
  filename         TEXT NOT NULL,
  title            TEXT NOT NULL,
  episode_name     TEXT NOT NULL DEFAULT '',
  episode_overview TEXT NOT NULL DEFAULT '',
  still_path       TEXT,
  vote_average     REAL,
  runtime_min      INTEGER,
  sort_key         TEXT NOT NULL DEFAULT '',
  air_date         TEXT,
  rel_path         TEXT NOT NULL,
  container        TEXT NOT NULL DEFAULT '',
  resolution       TEXT,
  hdr_tag          TEXT,
  video_codec      TEXT,
  audio_codec      TEXT,
  width            INTEGER,
  height           INTEGER,
  duration_sec     INTEGER,
  web_playable     INTEGER NOT NULL DEFAULT 0,
  subtitle_count   INTEGER NOT NULL DEFAULT 0,
  size_bytes       INTEGER NOT NULL DEFAULT 0,
  mtime_ms         INTEGER NOT NULL DEFAULT 0,
  present          INTEGER NOT NULL DEFAULT 1,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  UNIQUE(series_id, rel_path)
);

CREATE TABLE IF NOT EXISTS media_subtitles (
  id           TEXT PRIMARY KEY,
  item_id      TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  title_id     TEXT NOT NULL REFERENCES media_titles(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL,
  rel_path     TEXT NOT NULL,
  format       TEXT NOT NULL,
  lang         TEXT NOT NULL DEFAULT '',
  is_bilingual INTEGER NOT NULL DEFAULT 0,
  web_ready    INTEGER NOT NULL DEFAULT 0,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  mtime_ms     INTEGER NOT NULL DEFAULT 0,
  UNIQUE(item_id, rel_path)
);

CREATE TABLE IF NOT EXISTS media_artworks (
  id          TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('title', 'season', 'item')),
  entity_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('poster', 'backdrop', 'landscape', 'still')),
  source      TEXT NOT NULL CHECK (source IN ('local', 'tmdb', 'frame')),
  rel_path    TEXT,
  cache_key   TEXT,
  width       INTEGER,
  height      INTEGER,
  mtime_ms    INTEGER,
  UNIQUE(entity_type, entity_id, role, source)
);

CREATE TABLE IF NOT EXISTS watch_progress (
  item_id      TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
  title_id     TEXT NOT NULL REFERENCES media_titles(id) ON DELETE CASCADE,
  position_sec INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  completed    INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS timeline_events (
  id              TEXT PRIMARY KEY,
  series_id       TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  source_dir      TEXT,
  year            INTEGER NOT NULL,
  event_date      TEXT,
  effective_date  TEXT NOT NULL,
  folder_name     TEXT NOT NULL,
  title           TEXT NOT NULL,
  sort_key        TEXT NOT NULL DEFAULT '',
  rel_dir         TEXT NOT NULL,
  cover_asset_id  TEXT,
  photo_count     INTEGER NOT NULL DEFAULT 0,
  live_count      INTEGER NOT NULL DEFAULT 0,
  video_count     INTEGER NOT NULL DEFAULT 0,
  raw_count       INTEGER NOT NULL DEFAULT 0,
  raw_only_count  INTEGER NOT NULL DEFAULT 0,
  asset_count     INTEGER NOT NULL DEFAULT 0,
  size_bytes      INTEGER NOT NULL DEFAULT 0,
  latest_mtime_ms INTEGER NOT NULL DEFAULT 0,
  present         INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE(series_id, rel_dir)
);

CREATE TABLE IF NOT EXISTS timeline_assets (
  id                    TEXT PRIMARY KEY,
  series_id             TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  event_id              TEXT NOT NULL REFERENCES timeline_events(id) ON DELETE CASCADE,
  year                  INTEGER NOT NULL,
  idx                   INTEGER NOT NULL,
  kind                  TEXT NOT NULL CHECK (kind IN ('photo', 'live_photo', 'raw_photo', 'video')),
  filename              TEXT NOT NULL,
  stem                  TEXT NOT NULL,
  rel_path              TEXT NOT NULL,
  ext                   TEXT NOT NULL DEFAULT '',
  width                 INTEGER,
  height                INTEGER,
  duration_sec          INTEGER,
  size_bytes            INTEGER NOT NULL DEFAULT 0,
  total_bytes           INTEGER NOT NULL DEFAULT 0,
  mtime_ms              INTEGER NOT NULL DEFAULT 0,
  captured_at           INTEGER NOT NULL DEFAULT 0,
  live_video_rel_path   TEXT,
  live_video_size_bytes INTEGER NOT NULL DEFAULT 0,
  raw_rel_path          TEXT,
  raw_format            TEXT,
  raw_size_bytes        INTEGER NOT NULL DEFAULT 0,
  xmp_rel_path          TEXT,
  video_codec           TEXT,
  video_profile         TEXT,
  video_tag             TEXT,
  audio_codec           TEXT,
  audio_channels        INTEGER,
  bitrate               INTEGER,
  streams_json          TEXT,
  probed_at             INTEGER,
  present               INTEGER NOT NULL DEFAULT 1,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL,
  UNIQUE(series_id, rel_path)
);

CREATE TABLE IF NOT EXISTS media_attachments (
  id         TEXT PRIMARY KEY,
  series_id  TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  title_id   TEXT NOT NULL REFERENCES media_titles(id) ON DELETE CASCADE,
  season_id  TEXT REFERENCES media_seasons(id) ON DELETE CASCADE,
  item_id    TEXT REFERENCES media_items(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,
  ext        TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL CHECK (kind IN ('pdf', 'image', 'archive', 'document', 'other')),
  rel_path   TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  mtime_ms   INTEGER NOT NULL DEFAULT 0,
  UNIQUE(title_id, rel_path)
);

CREATE TABLE IF NOT EXISTS books (
  id              TEXT PRIMARY KEY,
  series_id       TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  source_dir      TEXT,
  category        TEXT NOT NULL,
  category_sort   TEXT NOT NULL DEFAULT '',
  folder_name     TEXT NOT NULL,
  title           TEXT NOT NULL,
  opf_title       TEXT NOT NULL DEFAULT '',
  initial_letter  TEXT NOT NULL DEFAULT '',
  sort_key        TEXT NOT NULL DEFAULT '',
  author          TEXT NOT NULL DEFAULT '',
  publisher       TEXT NOT NULL DEFAULT '',
  language        TEXT NOT NULL DEFAULT '',
  primary_format  TEXT NOT NULL CHECK (primary_format IN ('epub', 'pdf')),
  formats_json    TEXT NOT NULL DEFAULT '[]',
  volume_count    INTEGER NOT NULL DEFAULT 0,
  is_multi_volume INTEGER NOT NULL DEFAULT 0,
  size_bytes      INTEGER NOT NULL DEFAULT 0,
  latest_mtime_ms INTEGER NOT NULL DEFAULT 0,
  has_cover       INTEGER NOT NULL DEFAULT 0,
  cover_source    TEXT,
  cover_rel_path  TEXT,
  cover_cache_rel TEXT,
  cover_mtime_ms  INTEGER,
  rel_dir         TEXT NOT NULL,
  present         INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE(series_id, rel_dir)
);

CREATE TABLE IF NOT EXISTS book_files (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  series_id  TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  filename   TEXT NOT NULL,
  title      TEXT NOT NULL,
  format     TEXT NOT NULL CHECK (format IN ('epub', 'pdf')),
  rel_path   TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  mtime_ms   INTEGER NOT NULL DEFAULT 0,
  UNIQUE(book_id, rel_path)
);

CREATE TABLE IF NOT EXISTS book_progress (
  file_id     TEXT PRIMARY KEY REFERENCES book_files(id) ON DELETE CASCADE,
  book_id     TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  locator     TEXT NOT NULL DEFAULT '',
  fraction    REAL NOT NULL DEFAULT 0,
  page_num    INTEGER,
  total_pages INTEGER,
  label       TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS curations (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('series', 'model', 'album', 'video', 'image', 'title', 'media_item', 'timeline_event', 'timeline_asset', 'book')),
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('like', 'mark')),
  note        TEXT,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (entity_type, entity_id, action)
);

CREATE TABLE IF NOT EXISTS metadata_query_cache (
  cache_key     TEXT PRIMARY KEY,
  response_json TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scan_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at   INTEGER NOT NULL,
  finished_at  INTEGER,
  duration_ms  INTEGER,
  status       TEXT NOT NULL,
  summary_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_sources_series ON series_sources(series_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_aliases_model ON model_aliases(model_id);
CREATE INDEX IF NOT EXISTS idx_albums_series_model ON albums(series_id, model_id);
CREATE INDEX IF NOT EXISTS idx_albums_series_group ON albums(series_id, group_name);
CREATE INDEX IF NOT EXISTS idx_albums_series_issue ON albums(series_id, issue_number DESC);
CREATE INDEX IF NOT EXISTS idx_albums_series_title ON albums(series_id, title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_albums_model ON albums(model_id);
CREATE INDEX IF NOT EXISTS idx_videos_series_model ON videos(series_id, model_id);
CREATE INDEX IF NOT EXISTS idx_videos_model ON videos(model_id);
CREATE INDEX IF NOT EXISTS idx_images_album_idx ON images(album_id, idx);
CREATE INDEX IF NOT EXISTS idx_images_filename ON images(filename COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_curations_action_type ON curations(action, entity_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_titles_series_sort ON media_titles(series_id, sort_key);
CREATE INDEX IF NOT EXISTS idx_titles_series_year ON media_titles(series_id, year DESC);
CREATE INDEX IF NOT EXISTS idx_titles_series_size ON media_titles(series_id, size_bytes DESC);
CREATE INDEX IF NOT EXISTS idx_titles_series_items ON media_titles(series_id, item_count DESC);
CREATE INDEX IF NOT EXISTS idx_titles_series_mtime ON media_titles(series_id, latest_mtime_ms DESC);
CREATE INDEX IF NOT EXISTS idx_titles_series_res ON media_titles(series_id, resolution);
CREATE INDEX IF NOT EXISTS idx_titles_series_container ON media_titles(series_id, primary_container);
CREATE INDEX IF NOT EXISTS idx_titles_series_initial ON media_titles(series_id, initial_letter);
CREATE INDEX IF NOT EXISTS idx_artworks_entity ON media_artworks(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_seasons_title ON media_seasons(title_id, season_number);
CREATE INDEX IF NOT EXISTS idx_media_items_title ON media_items(title_id, season_id, episode_number, part_index);
CREATE INDEX IF NOT EXISTS idx_media_subtitles_item ON media_subtitles(item_id);
CREATE INDEX IF NOT EXISTS idx_media_subtitles_title ON media_subtitles(title_id);
CREATE INDEX IF NOT EXISTS idx_tl_events_series_date ON timeline_events(series_id, effective_date DESC, sort_key DESC);
CREATE INDEX IF NOT EXISTS idx_tl_events_series_year ON timeline_events(series_id, year DESC, effective_date DESC);
CREATE INDEX IF NOT EXISTS idx_tl_assets_series_captured ON timeline_assets(series_id, captured_at DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_tl_assets_series_year ON timeline_assets(series_id, year DESC, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_tl_assets_event_idx ON timeline_assets(event_id, idx ASC);
CREATE INDEX IF NOT EXISTS idx_tl_assets_series_kind ON timeline_assets(series_id, kind);
CREATE INDEX IF NOT EXISTS idx_tl_assets_filename ON timeline_assets(filename COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_media_attachments_title ON media_attachments(title_id);
CREATE INDEX IF NOT EXISTS idx_media_attachments_item ON media_attachments(item_id);
CREATE INDEX IF NOT EXISTS idx_books_series_cat ON books(series_id, category_sort);
CREATE INDEX IF NOT EXISTS idx_books_series_sort ON books(series_id, sort_key);
CREATE INDEX IF NOT EXISTS idx_books_series_format ON books(series_id, primary_format);
CREATE INDEX IF NOT EXISTS idx_books_series_mtime ON books(series_id, latest_mtime_ms DESC);
CREATE INDEX IF NOT EXISTS idx_books_series_size ON books(series_id, size_bytes DESC);
CREATE INDEX IF NOT EXISTS idx_book_files_book ON book_files(book_id, idx);
CREATE INDEX IF NOT EXISTS idx_book_progress_book ON book_progress(book_id, updated_at DESC);
`;

const ORPHAN_CURATION_PREDICATE = `
  (entity_type = 'series' AND NOT EXISTS (SELECT 1 FROM series s WHERE s.id = curations.entity_id))
  OR (entity_type = 'model' AND NOT EXISTS (SELECT 1 FROM models m WHERE m.id = curations.entity_id))
  OR (entity_type = 'album' AND NOT EXISTS (SELECT 1 FROM albums a WHERE a.id = curations.entity_id AND a.present = 1))
  OR (entity_type = 'video' AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.id = curations.entity_id AND v.present = 1))
  OR (entity_type = 'image' AND NOT EXISTS (SELECT 1 FROM images i JOIN albums a ON a.id = i.album_id WHERE i.id = curations.entity_id AND a.present = 1))
  OR (entity_type = 'title' AND NOT EXISTS (SELECT 1 FROM media_titles t WHERE t.id = curations.entity_id AND t.present = 1))
  OR (entity_type = 'media_item' AND NOT EXISTS (SELECT 1 FROM media_items mi WHERE mi.id = curations.entity_id AND mi.present = 1))
  OR (entity_type = 'timeline_event' AND NOT EXISTS (SELECT 1 FROM timeline_events te WHERE te.id = curations.entity_id AND te.present = 1))
  OR (entity_type = 'timeline_asset' AND NOT EXISTS (SELECT 1 FROM timeline_assets ta WHERE ta.id = curations.entity_id AND ta.present = 1))
  OR (entity_type = 'book' AND NOT EXISTS (SELECT 1 FROM books b WHERE b.id = curations.entity_id AND b.present = 1))
`;

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function queryTokens(raw) {
  return String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function extractIssueDigits(token) {
  const m = /^(?:no\.?\s*|#)?(\d+)$/i.exec(token);
  return m ? m[1] : null;
}

function clampPage(page, pageSize) {
  const limit = Math.min(
    200,
    Math.max(1, Math.trunc(Number(pageSize) || DEFAULT_PAGE_SIZE)),
  );
  const current = Math.max(1, Math.trunc(Number(page) || 1));
  return { page: current, pageSize: limit };
}

function pageMeta(total, page, pageSize) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(pages, Math.max(1, page));
  const offset = (safePage - 1) * pageSize;
  return {
    total,
    page: safePage,
    pageSize,
    pages,
    offset,
    start: total ? offset + 1 : 0,
    end: Math.min(offset + pageSize, total),
  };
}

function tokenWhere(columns, tokens, params) {
  if (!tokens.length) return '';
  const parts = [];
  for (const token of tokens) {
    const issueDigits = extractIssueDigits(token);
    const pattern = `%${escapeLike(token)}%`;
    const issuePattern = issueDigits ? `%${escapeLike(issueDigits)}%` : null;
    const group = [];
    for (const col of columns) {
      if (typeof col === 'string' && col.startsWith('ISSUE:')) {
        if (issuePattern !== null) {
          group.push(`CAST(${col.slice(6)} AS TEXT) LIKE ? ESCAPE '\\'`);
          params.push(issuePattern);
        }
      } else if (typeof col === 'object' && col.sql) {
        if (col.issueOnly) {
          if (issuePattern !== null) {
            group.push(col.sql);
            params.push(...(col.bind || []), issuePattern);
          }
        } else {
          group.push(col.sql);
          params.push(...(col.bind || []), pattern);
        }
      } else {
        group.push(`${col} LIKE ? ESCAPE '\\'`);
        params.push(pattern);
      }
    }
    if (group.length) parts.push(`(${group.join(' OR ')})`);
  }
  return parts.join(' AND ');
}

function curationExistsSql(entityType, idExpr, action) {
  return `EXISTS (SELECT 1 FROM curations c WHERE c.entity_type = '${entityType}' AND c.entity_id = ${idExpr} AND c.action = '${action}')`;
}

function curationNoteSql(entityType, idExpr, action = 'mark') {
  return `(SELECT c.note FROM curations c WHERE c.entity_type = '${entityType}' AND c.entity_id = ${idExpr} AND c.action = '${action}' LIMIT 1)`;
}

function validateCurationArgs(action, entityType) {
  if (!CURATION_ACTIONS.includes(action))
    throw Object.assign(new Error(`Invalid curation action: ${action}`), {
      status: 400,
    });
  if (!ENTITY_TYPES.includes(entityType))
    throw Object.assign(new Error(`Invalid entity type: ${entityType}`), {
      status: 400,
    });
}

function validateNote(note) {
  if (note === undefined) return undefined;
  if (note !== null && typeof note !== 'string') {
    throw Object.assign(new Error('Note must be a string'), { status: 400 });
  }
  if (note === null) return null;
  const trimmed = note.trim();
  return trimmed.length ? trimmed : null;
}

export function validateSettingsPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('Settings payload must be an object'), {
      status: 400,
    });
  }
  const allowed = new Set([
    'pin',
    'pinEnabled',
    'pinScopes',
    'mediaRoot',
    'slideInterval',
    'gridColumns',
    'tmdbToken',
    'tmdbProxyUrl',
    'tmdbApiBase',
    'tmdbImageBase',
    'tmdbAutoScrape',
  ]);
  const patch = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (!allowed.has(key)) continue;
    if (key === 'pin') {
      if (typeof value !== 'string' || !/^\d{4,8}$/.test(value))
        throw Object.assign(new Error('PIN must contain 4–8 digits'), {
          status: 400,
        });
      patch.pin = value;
    } else if (key === 'pinEnabled') {
      if (typeof value !== 'boolean')
        throw Object.assign(new Error('Invalid PIN setting'), { status: 400 });
      patch.pinEnabled = value;
    } else if (key === 'pinScopes') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw Object.assign(new Error('pinScopes must be an object'), {
          status: 400,
        });
      }
      if (value.domains !== undefined) {
        if (!Array.isArray(value.domains)) {
          throw Object.assign(new Error('pinScopes.domains must be an array'), {
            status: 400,
          });
        }
        for (const d of value.domains) {
          if (typeof d !== 'string' || !VALID_DOMAINS.includes(d)) {
            throw Object.assign(
              new Error(`Invalid domain in pinScopes: ${String(d)}`),
              { status: 400 },
            );
          }
        }
      }
      if (value.seriesIds !== undefined) {
        if (!Array.isArray(value.seriesIds)) {
          throw Object.assign(
            new Error('pinScopes.seriesIds must be an array'),
            { status: 400 },
          );
        }
        for (const s of value.seriesIds) {
          if (typeof s !== 'string' || !s.trim()) {
            throw Object.assign(
              new Error('pinScopes.seriesIds must contain non-empty strings'),
              { status: 400 },
            );
          }
        }
      }
      patch.pinScopes = normalizePinScopes({
        domains: value.domains ?? [],
        seriesIds: value.seriesIds ?? [],
      });
    } else if (key === 'mediaRoot') {
      if (typeof value !== 'string' || !path.isAbsolute(value))
        throw Object.assign(new Error('Media root must be an absolute path'), {
          status: 400,
        });
      patch.mediaRoot = value;
    } else if (key === 'slideInterval') {
      const n = Number(value);
      if (![2, 3, 5].includes(n))
        throw Object.assign(new Error('Invalid slide interval'), {
          status: 400,
        });
      patch.slideInterval = n;
    } else if (key === 'gridColumns') {
      const n = Number(value);
      if (![2, 3, 4, 5, 6].includes(n))
        throw Object.assign(new Error('Invalid grid columns'), { status: 400 });
      patch.gridColumns = n;
    } else if (key === 'tmdbToken') {
      if (typeof value !== 'string')
        throw Object.assign(new Error('TMDB token must be a string'), {
          status: 400,
        });
      patch.tmdbToken = value.trim();
    } else if (key === 'tmdbProxyUrl') {
      if (typeof value !== 'string')
        throw Object.assign(new Error('Proxy URL must be a string'), {
          status: 400,
        });
      const trimmed = value.trim();
      if (trimmed) {
        let parsed;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw Object.assign(
            new Error('Proxy URL must be a valid http(s) URL'),
            { status: 400 },
          );
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw Object.assign(
            new Error('Proxy URL must use http:// or https://'),
            { status: 400 },
          );
        }
      }
      patch.tmdbProxyUrl = trimmed;
    } else if (key === 'tmdbApiBase' || key === 'tmdbImageBase') {
      if (typeof value !== 'string')
        throw Object.assign(new Error(`Invalid ${key}`), { status: 400 });
      const trimmed = value.trim();
      const fallback =
        key === 'tmdbApiBase' ? DEFAULT_TMDB_API_BASE : DEFAULT_TMDB_IMAGE_BASE;
      if (trimmed) {
        let parsed;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw Object.assign(new Error(`${key} must be a valid http(s) URL`), {
            status: 400,
          });
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw Object.assign(
            new Error(`${key} must use http:// or https://`),
            {
              status: 400,
            },
          );
        }
        patch[key] = normalizeBaseUrl(trimmed, fallback);
      } else {
        patch[key] = fallback;
      }
    } else if (key === 'tmdbAutoScrape') {
      if (typeof value !== 'boolean')
        throw Object.assign(new Error('Invalid tmdbAutoScrape setting'), {
          status: 400,
        });
      patch.tmdbAutoScrape = value;
    }
  }
  return patch;
}

export class FolioRepository {
  #txDepth = 0;

  constructor(dbPath, options = {}) {
    this.dbPath = dbPath;
    this.closed = false;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    // Set busy_timeout BEFORE journal_mode and schema writes so concurrent opens wait cleanly.
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') {
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          const mode = this.db.prepare('PRAGMA journal_mode;').get();
          if (String(mode?.journal_mode || '').toLowerCase() === 'wal') break;
          this.db.exec('PRAGMA journal_mode = WAL;');
          break;
        } catch (error) {
          if (error?.errcode !== 5 || attempt === 19) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
        }
      }
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.transaction(() => {
      this.db.exec(DDL);
      this.#ensureSchemaColumns();
      this.db.exec(`PRAGMA user_version = ${schemaVersion};`);
    });

    this.#seedSettings(options.settings);
    if (options.seedDefaults !== false) {
      this.#seedSeries(options.defaultsFile || DEFAULT_SERIES_PATH);
    }
  }

  #ensureSchemaColumns() {
    const seriesCols = this.db.prepare('PRAGMA table_info(series)').all();
    if (!seriesCols.some((c) => c.name === 'scan_gen')) {
      this.db.exec(
        'ALTER TABLE series ADD COLUMN scan_gen INTEGER NOT NULL DEFAULT 0;',
      );
    }
    if (!seriesCols.some((c) => c.name === 'sort_key')) {
      this.db.exec(
        "ALTER TABLE series ADD COLUMN sort_key TEXT NOT NULL DEFAULT '';",
      );
    }
    if (!seriesCols.some((c) => c.name === 'domain')) {
      this.db.exec(
        "ALTER TABLE series ADD COLUMN domain TEXT NOT NULL DEFAULT 'visual';",
      );
    }
    if (!seriesCols.some((c) => c.name === 'ui_preset')) {
      this.db.exec(
        "ALTER TABLE series ADD COLUMN ui_preset TEXT NOT NULL DEFAULT 'visual';",
      );
    }
    if (!seriesCols.some((c) => c.name === 'root_id')) {
      this.db.exec('ALTER TABLE series ADD COLUMN root_id TEXT;');
    }

    // Upgrade legacy CHECK constraints on series_sources and curations when migrating from v6/v7/v8/v9 -> v10.
    const sourcesSql =
      this.db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'series_sources'",
        )
        .get()?.sql || '';
    if (sourcesSql && !sourcesSql.includes("'books'")) {
      this.db.exec(`
        CREATE TABLE series_sources_v10 (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          series_id  TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
          dir        TEXT NOT NULL,
          kind       TEXT NOT NULL CHECK (kind IN ('photo', 'free', 'video', 'cinema_folder', 'cinema_tv', 'timeline_year', 'books', 'courses', 'radio')),
          group_name TEXT NOT NULL,
          found      INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          UNIQUE(series_id, dir)
        );
        INSERT INTO series_sources_v10 (id, series_id, dir, kind, group_name, found, sort_order)
        SELECT id, series_id, dir, kind, group_name, found, sort_order FROM series_sources;
        DROP TABLE series_sources;
        ALTER TABLE series_sources_v10 RENAME TO series_sources;
        CREATE INDEX IF NOT EXISTS idx_sources_series ON series_sources(series_id, sort_order);
      `);
    }

    const curationsSql =
      this.db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'curations'",
        )
        .get()?.sql || '';
    if (curationsSql && !curationsSql.includes("'book'")) {
      this.db.exec(`
        CREATE TABLE curations_v10 (
          entity_type TEXT NOT NULL CHECK (entity_type IN ('series', 'model', 'album', 'video', 'image', 'title', 'media_item', 'timeline_event', 'timeline_asset', 'book')),
          entity_id   TEXT NOT NULL,
          action      TEXT NOT NULL CHECK (action IN ('like', 'mark')),
          note        TEXT,
          created_at  INTEGER NOT NULL,
          PRIMARY KEY (entity_type, entity_id, action)
        );
        INSERT INTO curations_v10 (entity_type, entity_id, action, note, created_at)
        SELECT entity_type, entity_id, action, note, created_at FROM curations;
        DROP TABLE curations;
        ALTER TABLE curations_v10 RENAME TO curations;
        CREATE INDEX IF NOT EXISTS idx_curations_action_type ON curations(action, entity_type, created_at DESC);
      `);
    }
    const modelCols = this.db.prepare('PRAGMA table_info(models)').all();
    if (!modelCols.some((c) => c.name === 'initial_letter')) {
      this.db.exec(
        "ALTER TABLE models ADD COLUMN initial_letter TEXT NOT NULL DEFAULT '';",
      );
    }
    if (!modelCols.some((c) => c.name === 'sort_key')) {
      this.db.exec(
        "ALTER TABLE models ADD COLUMN sort_key TEXT NOT NULL DEFAULT '';",
      );
    }
    const albumCols = this.db.prepare('PRAGMA table_info(albums)').all();
    if (!albumCols.some((c) => c.name === 'source_dir')) {
      this.db.exec('ALTER TABLE albums ADD COLUMN source_dir TEXT;');
    }
    this.db.exec(
      "UPDATE albums SET source_dir = substr(rel_path, 1, instr(rel_path, '/') - 1) WHERE source_dir IS NULL AND instr(rel_path, '/') > 0;",
    );
    if (!albumCols.some((c) => c.name === 'size_bytes')) {
      this.db.exec(
        'ALTER TABLE albums ADD COLUMN size_bytes INTEGER NOT NULL DEFAULT 0;',
      );
      this.db.exec(
        'UPDATE albums SET size_bytes = COALESCE((SELECT SUM(COALESCE(i.size_bytes, 0)) FROM images i WHERE i.album_id = albums.id), 0);',
      );
    }
    if (!albumCols.some((c) => c.name === 'initial_letter')) {
      this.db.exec(
        "ALTER TABLE albums ADD COLUMN initial_letter TEXT NOT NULL DEFAULT '';",
      );
    }
    if (!albumCols.some((c) => c.name === 'sort_key')) {
      this.db.exec(
        "ALTER TABLE albums ADD COLUMN sort_key TEXT NOT NULL DEFAULT '';",
      );
    }
    const videoCols = this.db.prepare('PRAGMA table_info(videos)').all();
    if (!videoCols.some((c) => c.name === 'source_dir')) {
      this.db.exec('ALTER TABLE videos ADD COLUMN source_dir TEXT;');
    }
    this.db.exec(
      "UPDATE videos SET source_dir = substr(rel_path, 1, instr(rel_path, '/') - 1) WHERE source_dir IS NULL AND instr(rel_path, '/') > 0;",
    );
    if (!videoCols.some((c) => c.name === 'sort_key')) {
      this.db.exec(
        "ALTER TABLE videos ADD COLUMN sort_key TEXT NOT NULL DEFAULT '';",
      );
    }

    const itemCols = this.db.prepare('PRAGMA table_info(media_items)').all();
    for (const [col, def] of [
      ['video_profile', 'TEXT'],
      ['video_tag', 'TEXT'],
      ['audio_channels', 'INTEGER'],
      ['bitrate', 'INTEGER'],
      ['streams_json', 'TEXT'],
      ['probed_at', 'INTEGER'],
      ['episode_name', "TEXT NOT NULL DEFAULT ''"],
      ['episode_overview', "TEXT NOT NULL DEFAULT ''"],
      ['still_path', 'TEXT'],
      ['vote_average', 'REAL'],
      ['runtime_min', 'INTEGER'],
    ]) {
      if (!itemCols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE media_items ADD COLUMN ${col} ${def};`);
      }
    }

    const titleCols = this.db.prepare('PRAGMA table_info(media_titles)').all();
    for (const [col, def] of [
      ['tagline', "TEXT NOT NULL DEFAULT ''"],
      ['vote_count', 'INTEGER'],
      ['runtime_min', 'INTEGER'],
      ['release_date', 'TEXT'],
      ['original_lang', 'TEXT'],
      ['directors_json', "TEXT NOT NULL DEFAULT '[]'"],
      ['cast_json', "TEXT NOT NULL DEFAULT '[]'"],
      ['collection_id', 'INTEGER'],
      ['tmdb_media_type', 'TEXT'],
      ['poster_path', 'TEXT'],
      ['backdrop_path', 'TEXT'],
      ['match_status', "TEXT NOT NULL DEFAULT 'pending'"],
      ['match_score', 'REAL'],
      ['match_reason', 'TEXT'],
      ['candidates_json', 'TEXT'],
      ['metadata_fetched_at', 'INTEGER'],
      ['metadata_expires_at', 'INTEGER'],
      ['metadata_raw_json', 'TEXT'],
    ]) {
      if (!titleCols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE media_titles ADD COLUMN ${col} ${def};`);
      }
    }

    const seasonCols = this.db
      .prepare('PRAGMA table_info(media_seasons)')
      .all();
    for (const [col, def] of [
      ['overview', "TEXT NOT NULL DEFAULT ''"],
      ['air_date', 'TEXT'],
      ['poster_path', 'TEXT'],
    ]) {
      if (!seasonCols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE media_seasons ADD COLUMN ${col} ${def};`);
      }
    }

    this.#backfillPinyinKeys();
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_models_initial ON models(initial_letter);
      CREATE INDEX IF NOT EXISTS idx_models_sort_key ON models(sort_key);
      CREATE INDEX IF NOT EXISTS idx_albums_series_sort_key ON albums(series_id, sort_key);
      CREATE INDEX IF NOT EXISTS idx_titles_series_match ON media_titles(series_id, match_status);
      CREATE INDEX IF NOT EXISTS idx_titles_series_rating ON media_titles(series_id, rating DESC);
      CREATE INDEX IF NOT EXISTS idx_titles_tmdb ON media_titles(tmdb_id);
      CREATE INDEX IF NOT EXISTS idx_artworks_entity ON media_artworks(entity_type, entity_id);
    `);
  }

  #backfillPinyinKeys() {
    const updSeries = this.db.prepare(
      'UPDATE series SET sort_key = ? WHERE id = ?',
    );
    for (const r of this.db
      .prepare("SELECT id, name FROM series WHERE sort_key = '' AND name != ''")
      .all()) {
      updSeries.run(pinyinSortKey(r.name), r.id);
    }
    const updModel = this.db.prepare(
      'UPDATE models SET initial_letter = ?, sort_key = ? WHERE id = ?',
    );
    for (const r of this.db
      .prepare("SELECT id, name FROM models WHERE sort_key = '' AND name != ''")
      .all()) {
      updModel.run(initialLetter(r.name), pinyinSortKey(r.name), r.id);
    }
    const updAlbum = this.db.prepare(
      'UPDATE albums SET initial_letter = ?, sort_key = ? WHERE id = ?',
    );
    for (const r of this.db
      .prepare(
        "SELECT id, title FROM albums WHERE sort_key = '' AND title != ''",
      )
      .all()) {
      updAlbum.run(initialLetter(r.title), pinyinSortKey(r.title), r.id);
    }
    const updVideo = this.db.prepare(
      'UPDATE videos SET sort_key = ? WHERE id = ?',
    );
    for (const r of this.db
      .prepare(
        "SELECT id, title FROM videos WHERE sort_key = '' AND title != ''",
      )
      .all()) {
      updVideo.run(pinyinSortKey(r.title), r.id);
    }
  }

  #seedSettings(overrides = {}) {
    const stmt = this.db.prepare(
      'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
    );
    const merged = { ...DEFAULT_SETTINGS, ...(overrides || {}) };
    this.transaction(() => {
      for (const [key, value] of Object.entries(merged)) {
        stmt.run(key, JSON.stringify(value));
      }
      if (
        overrides?.mediaRoot &&
        overrides.mediaRoot !== DEFAULT_SETTINGS.mediaRoot
      ) {
        this.setMeta('media_root_configured', '1');
      }
    });
  }

  #seedSeries(defaultsFile) {
    this.transaction(() => {
      const count = this.db.prepare('SELECT COUNT(*) AS c FROM series').get().c;
      if (count > 0) return;
      const raw = JSON.parse(fs.readFileSync(defaultsFile, 'utf8'));
      const items = raw.series || [];
      items.forEach((item, idx) => {
        this.upsertSeries({ ...item, sortOrder: idx });
      });
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  transaction(fn) {
    const depth = this.#txDepth;
    if (depth === 0) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT sp_${depth}`);
    }
    this.#txDepth = depth + 1;
    try {
      const result = fn();
      this.#txDepth = depth;
      if (depth === 0) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT sp_${depth}`);
      }
      return result;
    } catch (error) {
      this.#txDepth = depth;
      try {
        if (depth === 0) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT sp_${depth}`);
          this.db.exec(`RELEASE SAVEPOINT sp_${depth}`);
        }
      } catch {
        // Already rolled back by SQLite.
      }
      throw error;
    }
  }

  #readSnapshot(fn) {
    if (this.#txDepth > 0) return fn();
    this.db.exec('BEGIN');
    this.#txDepth++;
    try {
      const result = fn();
      this.#txDepth--;
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#txDepth--;
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure.
      }
      throw error;
    }
  }

  // ── Archive Metadata & Revisions ─────────────────────────────────────────

  getMeta(key) {
    const row = this.db
      .prepare('SELECT value FROM archive_meta WHERE key = ?')
      .get(key);
    return row ? row.value : null;
  }

  setMeta(key, value) {
    if (value === null || value === undefined) {
      this.deleteMeta(key);
      return;
    }
    this.db
      .prepare(
        'INSERT INTO archive_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, String(value));
  }

  deleteMeta(key) {
    this.db.prepare('DELETE FROM archive_meta WHERE key = ?').run(key);
  }

  getConfigRevision() {
    return Number(this.getMeta('config_revision') || 0);
  }

  bumpConfigRevision() {
    const next = this.getConfigRevision() + 1;
    this.setMeta('config_revision', String(next));
    return next;
  }

  getIndexRevision() {
    return Number(this.getMeta('index_revision') || 0);
  }

  bumpIndexRevision() {
    const next = this.getIndexRevision() + 1;
    this.setMeta('index_revision', String(next));
    return next;
  }

  getCurationRevision() {
    return Number(this.getMeta('curation_revision') || 0);
  }

  bumpCurationRevision() {
    const next = this.getCurationRevision() + 1;
    this.setMeta('curation_revision', String(next));
    return next;
  }

  hasIndexedMedia() {
    const row = this.db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM albums WHERE present = 1)
             OR EXISTS (SELECT 1 FROM videos WHERE present = 1)
             OR EXISTS (SELECT 1 FROM media_titles WHERE present = 1)
             OR EXISTS (SELECT 1 FROM timeline_events WHERE present = 1)
             OR EXISTS (SELECT 1 FROM books WHERE present = 1) AS has_media`,
      )
      .get();
    return !!row.has_media;
  }

  hasIndexedData() {
    const row = this.db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM albums)
             OR EXISTS (SELECT 1 FROM videos)
             OR EXISTS (SELECT 1 FROM media_titles)
             OR EXISTS (SELECT 1 FROM timeline_events)
             OR EXISTS (SELECT 1 FROM books)
             OR EXISTS (SELECT 1 FROM scan_runs WHERE status IN ('ok', 'partial')) AS has_data`,
      )
      .get();
    return !!row.has_data;
  }

  getActiveMediaRoot() {
    return this.getMeta('indexed_root') || this.getSetting('mediaRoot');
  }

  // ── Media Roots (Multi-Root Read-Only Isolation) ─────────────────────────

  listRoots() {
    return this.db
      .prepare('SELECT * FROM media_roots ORDER BY name COLLATE NOCASE, id ASC')
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        path: r.path,
        archiveId: r.archive_id || null,
        enabled: !!r.enabled,
      }));
  }

  getRoot(id) {
    if (!id) return null;
    const r = this.db.prepare('SELECT * FROM media_roots WHERE id = ?').get(id);
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      path: r.path,
      archiveId: r.archive_id || null,
      enabled: !!r.enabled,
    };
  }

  upsertRoot(config) {
    let valid;
    try {
      valid = MediaRootConfig({
        ...config,
        id: typeof config?.id === 'string' ? config.id.trim() : '',
        name:
          typeof config?.name === 'string' && config.name.trim()
            ? config.name.trim()
            : typeof config?.id === 'string'
              ? config.id.trim()
              : '',
        path: typeof config?.path === 'string' ? config.path.trim() : '',
      });
    } catch (error) {
      throw Object.assign(error, { status: 400 });
    }
    const now = Date.now();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO media_roots (id, name, path, archive_id, enabled, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             path = excluded.path,
             enabled = excluded.enabled,
             updated_at = excluded.updated_at`,
        )
        .run(
          valid.id,
          valid.name,
          valid.path,
          valid.archiveId || null,
          valid.enabled === false ? 0 : 1,
          now,
          now,
        );
      this.bumpConfigRevision();
    });
    return this.getRoot(valid.id);
  }

  setRootArchiveId(id, archiveId) {
    this.db
      .prepare(
        'UPDATE media_roots SET archive_id = ?, updated_at = ? WHERE id = ?',
      )
      .run(archiveId || null, Date.now(), id);
  }

  deleteRoot(id) {
    this.transaction(() => {
      const refs = this.db
        .prepare('SELECT id FROM series WHERE root_id = ?')
        .all(id);
      if (refs.length > 0) {
        throw Object.assign(
          new Error(
            `Cannot remove root "${id}": referenced by series ${refs.map((r) => r.id).join(', ')}`,
          ),
          { status: 409 },
        );
      }
      const info = this.db
        .prepare('DELETE FROM media_roots WHERE id = ?')
        .run(id);
      if (!info.changes) {
        throw Object.assign(new Error(`Media root not found: ${id}`), {
          status: 404,
        });
      }
      this.bumpConfigRevision();
    });
    return { deleted: id };
  }

  resolveSeriesRootPath(seriesId, fallbackRoot = null) {
    const row = this.db
      .prepare('SELECT root_id FROM series WHERE id = ?')
      .get(seriesId);
    if (row?.root_id) {
      const root = this.getRoot(row.root_id);
      if (root) return root.path;
    }
    return fallbackRoot || this.getActiveMediaRoot();
  }

  clearArchiveIndex() {
    this.db.exec(`
      DELETE FROM curations
      WHERE entity_type IN ('model', 'album', 'video', 'image')
         OR (entity_type = 'series' AND entity_id IN (SELECT id FROM series WHERE root_id IS NULL))
         OR (entity_type = 'title' AND entity_id IN (SELECT id FROM media_titles WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL)))
         OR (entity_type = 'media_item' AND entity_id IN (SELECT id FROM media_items WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL)))
         OR (entity_type = 'timeline_event' AND entity_id IN (SELECT id FROM timeline_events WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL)))
         OR (entity_type = 'timeline_asset' AND entity_id IN (SELECT id FROM timeline_assets WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL)))
         OR (entity_type = 'book' AND entity_id IN (SELECT id FROM books WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL)));
      DELETE FROM images;
      DELETE FROM albums;
      DELETE FROM videos;
      DELETE FROM model_aliases;
      DELETE FROM models;
      DELETE FROM media_titles WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL);
      DELETE FROM timeline_events WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL);
      DELETE FROM books WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL);
      UPDATE series_sources SET found = 0 WHERE series_id IN (SELECT id FROM series WHERE root_id IS NULL);
    `);
    this.bumpCurationRevision();
  }

  // ── Settings ─────────────────────────────────────────────────────────────

  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const out = {
      ...DEFAULT_SETTINGS,
      pinScopes: { domains: [...VALID_DOMAINS], seriesIds: [] },
    };
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        out[row.key] = row.value;
      }
    }
    out.pinScopes = normalizePinScopes(out.pinScopes);
    return out;
  }

  getSetting(key) {
    return this.getSettings()[key];
  }

  updateSettings(patch) {
    const valid = validateSettingsPatch(patch);
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    this.transaction(() => {
      for (const [key, value] of Object.entries(valid)) {
        stmt.run(key, JSON.stringify(value));
      }
      if (valid.mediaRoot !== undefined) {
        this.setMeta('media_root_configured', '1');
        this.bumpConfigRevision();
      }
    });
    return this.getSettings();
  }

  applySettingsPatch(input, { keepTokens = [] } = {}) {
    const valid = validateSettingsPatch(input);
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    let securityChanged = false;
    let kept = [];
    this.transaction(() => {
      const current = this.getSettings();
      securityChanged =
        (valid.pin !== undefined && valid.pin !== current.pin) ||
        (valid.pinEnabled !== undefined &&
          valid.pinEnabled !== current.pinEnabled) ||
        (valid.pinScopes !== undefined &&
          JSON.stringify(valid.pinScopes) !==
            JSON.stringify(current.pinScopes));
      for (const [key, value] of Object.entries(valid)) {
        stmt.run(key, JSON.stringify(value));
      }
      if (valid.mediaRoot !== undefined) {
        this.setMeta('media_root_configured', '1');
        this.bumpConfigRevision();
      }
      if (securityChanged) {
        const now = Date.now();
        this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
        kept = keepTokens.filter(
          (token) =>
            token &&
            !!this.db
              .prepare(
                'SELECT 1 FROM sessions WHERE token = ? AND expires_at > ?',
              )
              .get(token, now),
        );
        if (!kept.length) {
          this.db.exec('DELETE FROM sessions');
        } else {
          const ph = kept.map(() => '?').join(', ');
          this.db
            .prepare(`DELETE FROM sessions WHERE token NOT IN (${ph})`)
            .run(...kept);
        }
      }
    });
    return {
      settings: this.getSettings(),
      securityChanged,
      keptSessionCount: kept.length,
    };
  }

  // ── Scoped PIN Access Evaluation ─────────────────────────────────────────

  getPinState({ unlocked = false } = {}) {
    const settings = this.getSettings();
    const enabled = !!settings.pinEnabled;
    const scopes = normalizePinScopes(settings.pinScopes);
    const protectedDomains = enabled ? scopes.domains : [];
    const protectedSeriesIds = enabled ? scopes.seriesIds : [];
    const hasProtection =
      enabled && (protectedDomains.length > 0 || protectedSeriesIds.length > 0);
    const domainSet = new Set(protectedDomains);
    const seriesSet = new Set(protectedSeriesIds);

    const enabledSeries = this.db
      .prepare('SELECT id, domain FROM series WHERE enabled = 1')
      .all();
    const protectedEnabledIds = enabled
      ? enabledSeries
          .filter((s) => domainSet.has(s.domain) || seriesSet.has(s.id))
          .map((s) => s.id)
      : [];

    const allProtected = hasProtection
      ? enabledSeries.length === 0
        ? protectedDomains.length >= VALID_DOMAINS.length
        : protectedEnabledIds.length === enabledSeries.length
      : false;
    const effectiveUnlocked = !hasProtection || unlocked;

    return {
      enabled,
      unlocked: effectiveUnlocked,
      hasProtection,
      allProtected,
      protectedDomains,
      protectedSeriesIds,
      lockedDomains: effectiveUnlocked ? [] : protectedDomains,
      lockedSeriesIds: effectiveUnlocked ? [] : protectedEnabledIds,
    };
  }

  isDomainLocked(domain, unlocked = false) {
    if (!domain || unlocked) return false;
    const settings = this.getSettings();
    if (!settings.pinEnabled) return false;
    return settings.pinScopes.domains.includes(domain);
  }

  isSeriesLocked(seriesId, unlocked = false) {
    if (!seriesId || unlocked) return false;
    const settings = this.getSettings();
    if (!settings.pinEnabled) return false;
    const scopes = settings.pinScopes;
    if (scopes.seriesIds.includes(seriesId)) return true;
    const row = this.db
      .prepare('SELECT domain FROM series WHERE id = ?')
      .get(seriesId);
    if (!row) return false;
    return scopes.domains.includes(row.domain);
  }

  getModelSeriesIds(idOrKey) {
    const model = this.resolveModelRow(idOrKey);
    if (!model) return [];
    const rows = this.db
      .prepare(
        `SELECT DISTINCT sid FROM (
           SELECT a.series_id AS sid FROM albums a JOIN series s ON s.id = a.series_id
           WHERE a.model_id = ? AND a.present = 1 AND s.enabled = 1
           UNION
           SELECT v.series_id AS sid FROM videos v JOIN series s ON s.id = v.series_id
           WHERE v.model_id = ? AND v.present = 1 AND s.enabled = 1
         )`,
      )
      .all(model.id, model.id);
    return rows.map((r) => r.sid);
  }

  getEntitySeriesId(entityType, entityId) {
    if (!entityId) return null;
    if (entityType === 'series') return entityId;
    if (entityType === 'album') {
      return (
        this.db
          .prepare('SELECT series_id FROM albums WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'video') {
      return (
        this.db
          .prepare('SELECT series_id FROM videos WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'image') {
      return (
        this.db
          .prepare(
            'SELECT a.series_id FROM images i JOIN albums a ON a.id = i.album_id WHERE i.id = ?',
          )
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'title') {
      return (
        this.db
          .prepare('SELECT series_id FROM media_titles WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'media_item') {
      return (
        this.db
          .prepare('SELECT series_id FROM media_items WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'timeline_event') {
      return (
        this.db
          .prepare('SELECT series_id FROM timeline_events WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'timeline_asset') {
      return (
        this.db
          .prepare('SELECT series_id FROM timeline_assets WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    if (entityType === 'book') {
      return (
        this.db
          .prepare('SELECT series_id FROM books WHERE id = ?')
          .get(entityId)?.series_id || null
      );
    }
    return null;
  }

  sanitizeLockedSeries(series) {
    if (!series) return series;
    const { rootPath: _omitRootPath, ...rest } = series;
    return {
      ...rest,
      locked: true,
      sources: [],
      groups: {},
      models: 0,
      albums: 0,
      images: 0,
      videos: 0,
      titles: 0,
      seasons: 0,
      mediaItems: 0,
      subtitles: 0,
      timelineEvents: 0,
      timelineYears: 0,
      timelineAssets: 0,
      timelinePhotos: 0,
      timelineLivePhotos: 0,
      timelineVideos: 0,
      timelineRaws: 0,
      timelineRawOnly: 0,
      books: 0,
      bookCategories: 0,
      bookFiles: 0,
      sizeBytes: 0,
      cover: null,
      coverIndex: 0,
      coverAssetId: null,
      liked: false,
      marked: false,
    };
  }

  // ── Sessions ─────────────────────────────────────────────────────────────

  createSession(token, ttlMs) {
    const now = Date.now();
    this.pruneExpiredSessions(now);
    this.db
      .prepare(
        'INSERT INTO sessions (token, expires_at, created_at) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET expires_at = excluded.expires_at',
      )
      .run(token, now + ttlMs, now);
    return token;
  }

  hasSession(token) {
    if (!token) return false;
    const row = this.db
      .prepare('SELECT expires_at FROM sessions WHERE token = ?')
      .get(token);
    if (!row) return false;
    if (row.expires_at <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return false;
    }
    return true;
  }

  deleteSession(token) {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  clearOtherSessions(keepTokens = []) {
    const valid = keepTokens.filter(Boolean);
    if (!valid.length) {
      this.db.exec('DELETE FROM sessions');
      return;
    }
    const placeholders = valid.map(() => '?').join(', ');
    this.db
      .prepare(`DELETE FROM sessions WHERE token NOT IN (${placeholders})`)
      .run(...valid);
  }

  clearAllSessions() {
    this.db.exec('DELETE FROM sessions');
  }

  pruneExpiredSessions(now = Date.now()) {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  }

  // ── Scan Runs ────────────────────────────────────────────────────────────

  recordScanStart() {
    const info = this.db
      .prepare('INSERT INTO scan_runs (started_at, status) VALUES (?, ?)')
      .run(Date.now(), 'running');
    return Number(info.lastInsertRowid);
  }

  recordScanFinish(id, status, summary) {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT started_at FROM scan_runs WHERE id = ?')
      .get(id);
    const duration = row ? Math.max(0, now - row.started_at) : 0;
    this.db
      .prepare(
        'UPDATE scan_runs SET finished_at = ?, duration_ms = ?, status = ?, summary_json = ? WHERE id = ?',
      )
      .run(now, duration, status, JSON.stringify(summary ?? {}), id);
    return { id, status, duration, summary };
  }

  #formatScanRun(row) {
    if (!row) return null;
    return {
      id: row.id,
      startedAt: new Date(row.started_at).toISOString(),
      finishedAt: row.finished_at
        ? new Date(row.finished_at).toISOString()
        : null,
      duration: row.duration_ms ?? 0,
      status: row.status,
      summary: row.summary_json ? JSON.parse(row.summary_json) : null,
    };
  }

  lastScanRun() {
    const row = this.db
      .prepare(
        `SELECT id, started_at, finished_at, duration_ms, status, summary_json
         FROM scan_runs
         ORDER BY (finished_at IS NULL) ASC, finished_at DESC, id DESC
         LIMIT 1`,
      )
      .get();
    return this.#formatScanRun(row);
  }

  lastSuccessfulScan() {
    const row = this.db
      .prepare(
        `SELECT id, started_at, finished_at, duration_ms, status, summary_json
         FROM scan_runs
         WHERE status = 'ok' AND finished_at IS NOT NULL
         ORDER BY finished_at DESC, id DESC
         LIMIT 1`,
      )
      .get();
    return this.#formatScanRun(row);
  }

  isReady() {
    return this.#readSnapshot(
      () => !!this.lastSuccessfulScan() || this.hasIndexedMedia(),
    );
  }

  needsStartupScan() {
    return this.#readSnapshot(() => {
      const complete = this.lastSuccessfulScan();
      if (!complete) return true;
      const latest = this.lastScanRun();
      return latest?.status === 'partial';
    });
  }

  getSeriesScanGen(seriesId) {
    const row = this.db
      .prepare('SELECT scan_gen FROM series WHERE id = ?')
      .get(seriesId);
    return row ? Number(row.scan_gen) : null;
  }

  getSeriesScanState(seriesId) {
    const row = this.db
      .prepare('SELECT enabled, scan_gen FROM series WHERE id = ?')
      .get(seriesId);
    return row
      ? { enabled: !!row.enabled, scanGen: Number(row.scan_gen) }
      : null;
  }

  getScanPlan(seriesId = null) {
    // Capture series configs, generations, configRevision and archive metadata from one read snapshot.
    return this.#readSnapshot(() => {
      const rows = seriesId
        ? this.db
            .prepare('SELECT * FROM series WHERE id = ? AND enabled = 1')
            .all(seriesId)
        : this.db
            .prepare(
              'SELECT * FROM series WHERE enabled = 1 ORDER BY sort_order, name COLLATE NOCASE',
            )
            .all();
      const gens = new Map();
      const configs = rows.map((row) => {
        gens.set(row.id, Number(row.scan_gen));
        return this.#hydrateSeries(row);
      });
      return {
        registry: SeriesRegistry.fromConfigs(configs),
        gens,
        configRevision: this.getConfigRevision(),
        persistedMediaRoot: this.getSetting('mediaRoot'),
        indexedRoot: this.getMeta('indexed_root'),
        indexedArchiveId: this.getMeta('indexed_archive_id'),
        hasIndexedData: this.hasIndexedData(),
        mediaRootConfigured: this.getMeta('media_root_configured') === '1',
      };
    });
  }

  bumpSeriesScanGen(seriesId) {
    this.db
      .prepare('UPDATE series SET scan_gen = scan_gen + 1 WHERE id = ?')
      .run(seriesId);
  }

  // ── Series & Sources ─────────────────────────────────────────────────────

  #reconcileRemovedSeriesSources(seriesId) {
    const configured = this.db
      .prepare('SELECT dir, kind FROM series_sources WHERE series_id = ?')
      .all(seriesId);
    const photoDirs = new Set(
      configured
        .filter((s) => s.kind === 'photo' || s.kind === 'free')
        .map((s) => s.dir.toLocaleLowerCase('en-US')),
    );
    const videoDirs = new Set(
      configured
        .filter((s) => s.kind === 'video')
        .map((s) => s.dir.toLocaleLowerCase('en-US')),
    );
    const cinemaDirs = new Set(
      configured
        .filter(
          (s) =>
            s.kind === 'cinema_folder' ||
            s.kind === 'cinema_tv' ||
            s.kind === 'courses' ||
            s.kind === 'radio',
        )
        .map((s) => s.dir.toLocaleLowerCase('en-US')),
    );
    const timelineDirs = new Set(
      configured
        .filter((s) => s.kind === 'timeline_year')
        .map((s) => s.dir.toLocaleLowerCase('en-US')),
    );
    const bookDirs = new Set(
      configured
        .filter((s) => s.kind === 'books')
        .map((s) => s.dir.toLocaleLowerCase('en-US')),
    );
    const affectedModels = new Set();
    let changed = false;

    const delAlbum = this.db.prepare('DELETE FROM albums WHERE id = ?');
    for (const row of this.db
      .prepare(
        'SELECT id, model_id, source_dir, rel_path FROM albums WHERE series_id = ?',
      )
      .all(seriesId)) {
      const owner = (
        row.source_dir ||
        row.rel_path.split('/')[0] ||
        ''
      ).toLocaleLowerCase('en-US');
      if (!photoDirs.has(owner)) {
        delAlbum.run(row.id);
        affectedModels.add(row.model_id);
        changed = true;
      }
    }

    const delVideo = this.db.prepare('DELETE FROM videos WHERE id = ?');
    for (const row of this.db
      .prepare(
        'SELECT id, model_id, source_dir, rel_path FROM videos WHERE series_id = ?',
      )
      .all(seriesId)) {
      const owner = (
        row.source_dir ||
        row.rel_path.split('/')[0] ||
        ''
      ).toLocaleLowerCase('en-US');
      if (!videoDirs.has(owner)) {
        delVideo.run(row.id);
        affectedModels.add(row.model_id);
        changed = true;
      }
    }

    const delTitle = this.db.prepare('DELETE FROM media_titles WHERE id = ?');
    for (const row of this.db
      .prepare(
        'SELECT id, source_dir, rel_dir FROM media_titles WHERE series_id = ?',
      )
      .all(seriesId)) {
      const owner = (
        row.source_dir ||
        row.rel_dir.split('/')[0] ||
        ''
      ).toLocaleLowerCase('en-US');
      if (!cinemaDirs.has(owner)) {
        delTitle.run(row.id);
        changed = true;
      }
    }

    const delTlEvent = this.db.prepare(
      'DELETE FROM timeline_events WHERE id = ?',
    );
    for (const row of this.db
      .prepare(
        'SELECT id, source_dir, rel_dir FROM timeline_events WHERE series_id = ?',
      )
      .all(seriesId)) {
      const owner = (row.source_dir || '.').toLocaleLowerCase('en-US');
      if (!timelineDirs.has(owner)) {
        delTlEvent.run(row.id);
        changed = true;
      }
    }

    const delBook = this.db.prepare('DELETE FROM books WHERE id = ?');
    for (const row of this.db
      .prepare('SELECT id, source_dir, rel_dir FROM books WHERE series_id = ?')
      .all(seriesId)) {
      const owner = (row.source_dir || '.').toLocaleLowerCase('en-US');
      if (!bookDirs.has(owner)) {
        delBook.run(row.id);
        changed = true;
      }
    }

    if (changed) {
      this.pruneUnmanagedEmptyModels();
      for (const modelId of affectedModels) {
        if (this.db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
          this.refreshModelCover(modelId);
        }
      }
    }
    return changed;
  }

  upsertSeries(config) {
    let validId;
    this.transaction(() => {
      const now = Date.now();
      const existing =
        typeof config?.id === 'string'
          ? this.db.prepare('SELECT * FROM series WHERE id = ?').get(config.id)
          : null;
      const defaultDomainForAdapter = (a) =>
        a === 'cinema'
          ? 'cinema'
          : a === 'timeline'
            ? 'timeline'
            : a === 'books'
              ? 'books'
              : a === 'courses'
                ? 'courses'
                : a === 'radio'
                  ? 'radio'
                  : 'visual';
      const defaultPresetForDomain = (d) =>
        d === 'cinema'
          ? 'movie'
          : d === 'timeline'
            ? 'timeline'
            : d === 'books'
              ? 'books'
              : d === 'courses'
                ? 'courses'
                : d === 'radio'
                  ? 'radio'
                  : 'visual';
      const defaultAdapterForDomain = (d) =>
        d === 'cinema'
          ? 'cinema'
          : d === 'timeline'
            ? 'timeline'
            : d === 'books'
              ? 'books'
              : d === 'courses'
                ? 'courses'
                : d === 'radio'
                  ? 'radio'
                  : 'generic';

      const domain =
        config.domain !== undefined
          ? config.domain
          : existing?.domain || defaultDomainForAdapter(config.adapter);
      const uiPreset =
        config.uiPreset !== undefined
          ? config.uiPreset
          : existing?.ui_preset || defaultPresetForDomain(domain);
      const rootId =
        config.rootId !== undefined
          ? config.rootId || null
          : (existing?.root_id ?? null);
      const merged = {
        ...config,
        domain,
        uiPreset,
        rootId,
        adapter:
          config.adapter !== undefined
            ? config.adapter
            : existing?.adapter || defaultAdapterForDomain(domain),
        enabled:
          config.enabled !== undefined
            ? config.enabled
            : existing
              ? !!existing.enabled
              : true,
        photoPattern:
          config.photoPattern !== undefined
            ? config.photoPattern
            : existing?.photo_pattern || undefined,
        videoPattern:
          config.videoPattern !== undefined
            ? config.videoPattern
            : existing?.video_pattern || undefined,
        sources: Array.isArray(config.sources) ? config.sources : [],
      };
      let valid;
      try {
        valid = SeriesConfig(merged);
      } catch (error) {
        throw Object.assign(error, { status: 400 });
      }
      if (rootId && !this.getRoot(rootId)) {
        throw Object.assign(new Error(`Media root not found: ${rootId}`), {
          status: 400,
        });
      }
      validId = valid.id;
      const sortOrder =
        valid.sortOrder ??
        existing?.sort_order ??
        this.db.prepare('SELECT COUNT(*) AS c FROM series').get().c;
      this.db
        .prepare(
          `INSERT INTO series (id, name, sort_key, domain, ui_preset, root_id, adapter, enabled, photo_pattern, video_pattern, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             sort_key = excluded.sort_key,
             domain = excluded.domain,
             ui_preset = excluded.ui_preset,
             root_id = excluded.root_id,
             adapter = excluded.adapter,
             enabled = excluded.enabled,
             photo_pattern = excluded.photo_pattern,
             video_pattern = excluded.video_pattern,
             sort_order = excluded.sort_order,
             scan_gen = series.scan_gen + 1,
             updated_at = excluded.updated_at`,
        )
        .run(
          valid.id,
          valid.name,
          pinyinSortKey(valid.name),
          domain,
          uiPreset,
          rootId,
          valid.adapter || defaultAdapterForDomain(domain),
          valid.enabled === false ? 0 : 1,
          valid.photoPattern || null,
          valid.videoPattern || null,
          sortOrder,
          now,
          now,
        );
      if (Array.isArray(config.sources)) {
        this.db
          .prepare('DELETE FROM series_sources WHERE series_id = ?')
          .run(valid.id);
        const insertSrc = this.db.prepare(
          'INSERT INTO series_sources (series_id, dir, kind, group_name, found, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        );
        config.sources.forEach((src, idx) => {
          insertSrc.run(
            valid.id,
            src.dir,
            src.kind,
            src.group,
            src.found ? 1 : 0,
            idx,
          );
        });
        this.#reconcileRemovedSeriesSources(valid.id);
      }
      this.bumpConfigRevision();
      if (existing) {
        for (const modelId of this.#seriesModelIds(valid.id)) {
          this.refreshModelCover(modelId);
        }
        this.bumpIndexRevision();
        this.bumpCurationRevision();
      }
    });
    return this.getSeries(validId);
  }

  #seriesModelIds(seriesId) {
    return this.db
      .prepare(
        `SELECT DISTINCT model_id FROM albums WHERE series_id = ?
         UNION
         SELECT DISTINCT model_id FROM videos WHERE series_id = ?`,
      )
      .all(seriesId, seriesId)
      .map((r) => r.model_id);
  }

  setSeriesEnabled(id, enabled) {
    this.transaction(() => {
      const info = this.db
        .prepare(
          'UPDATE series SET enabled = ?, scan_gen = scan_gen + 1, updated_at = ? WHERE id = ?',
        )
        .run(enabled ? 1 : 0, Date.now(), id);
      if (!info.changes)
        throw Object.assign(new Error(`Series not found: ${id}`), {
          status: 404,
        });
      for (const modelId of this.#seriesModelIds(id)) {
        this.refreshModelCover(modelId);
      }
      this.bumpConfigRevision();
      this.bumpIndexRevision();
      this.bumpCurationRevision();
    });
    return this.getSeries(id);
  }

  deleteSeries(id) {
    this.transaction(() => {
      const affected = this.#seriesModelIds(id);
      const info = this.db.prepare('DELETE FROM series WHERE id = ?').run(id);
      if (!info.changes)
        throw Object.assign(new Error(`Series not found: ${id}`), {
          status: 404,
        });
      this.db
        .prepare(
          "DELETE FROM curations WHERE entity_type = 'series' AND entity_id = ?",
        )
        .run(id);
      this.pruneUnmanagedEmptyModels();
      for (const modelId of affected) {
        if (this.db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
          this.refreshModelCover(modelId);
        }
      }
      this.bumpConfigRevision();
      this.bumpIndexRevision();
      this.bumpCurationRevision();
    });
    return { deleted: id };
  }

  addSeriesSource(seriesId, { dir, kind, group }) {
    if (!VALID_SOURCE_KINDS.includes(kind)) {
      throw Object.assign(new Error(`Invalid source kind: ${kind}`), {
        status: 400,
      });
    }
    this.transaction(() => {
      if (!this.db.prepare('SELECT 1 FROM series WHERE id = ?').get(seriesId)) {
        throw Object.assign(new Error(`Series not found: ${seriesId}`), {
          status: 404,
        });
      }
      const order = this.db
        .prepare('SELECT COUNT(*) AS c FROM series_sources WHERE series_id = ?')
        .get(seriesId).c;
      this.db
        .prepare(
          `INSERT INTO series_sources (series_id, dir, kind, group_name, found, sort_order)
           VALUES (?, ?, ?, ?, 0, ?)
           ON CONFLICT(series_id, dir) DO UPDATE SET kind = excluded.kind, group_name = excluded.group_name`,
        )
        .run(seriesId, dir, kind, group, order);
      const changed = this.#reconcileRemovedSeriesSources(seriesId);
      this.bumpSeriesScanGen(seriesId);
      this.bumpConfigRevision();
      this.bumpIndexRevision();
      if (changed) this.bumpCurationRevision();
    });
    return this.getSeries(seriesId);
  }

  removeSeriesSource(seriesId, dir) {
    this.transaction(() => {
      const info = this.db
        .prepare('DELETE FROM series_sources WHERE series_id = ? AND dir = ?')
        .run(seriesId, dir);
      if (!info.changes)
        throw Object.assign(new Error(`Source not found: ${seriesId}/${dir}`), {
          status: 404,
        });
      this.#reconcileRemovedSeriesSources(seriesId);
      this.bumpSeriesScanGen(seriesId);
      this.bumpConfigRevision();
      this.bumpIndexRevision();
      this.bumpCurationRevision();
    });
    return this.getSeries(seriesId);
  }

  setSourceFound(seriesId, dir, found) {
    this.db
      .prepare(
        'UPDATE series_sources SET found = ? WHERE series_id = ? AND dir = ?',
      )
      .run(found ? 1 : 0, seriesId, dir);
  }

  #hydrateSeries(row) {
    const sources = this.db
      .prepare(
        'SELECT dir, kind, group_name, found FROM series_sources WHERE series_id = ? ORDER BY sort_order, id',
      )
      .all(row.id)
      .map((s) => ({
        dir: s.dir,
        kind: s.kind,
        group: s.group_name,
        found: !!s.found,
      }));
    const albumStats = this.db
      .prepare(
        `SELECT
           COUNT(*) AS albums,
           COALESCE(SUM(image_count), 0) AS images,
           COALESCE(SUM(size_bytes), 0) AS album_bytes,
           COUNT(DISTINCT CASE WHEN is_free = 0 THEN model_id END) AS models
         FROM albums WHERE series_id = ? AND present = 1`,
      )
      .get(row.id);
    const videoStats = this.db
      .prepare(
        `SELECT COUNT(*) AS videos,
                COALESCE(SUM(COALESCE(size_bytes, 0)), 0) AS video_bytes
         FROM videos WHERE series_id = ? AND present = 1`,
      )
      .get(row.id);
    const videoOnlyModels = this.db
      .prepare(
        `SELECT COUNT(DISTINCT v.model_id) AS c
         FROM videos v
         JOIN models m ON m.id = v.model_id
         WHERE v.series_id = ? AND v.present = 1 AND m.is_free = 0
           AND NOT EXISTS (SELECT 1 FROM albums a WHERE a.series_id = v.series_id AND a.model_id = v.model_id AND a.present = 1)`,
      )
      .get(row.id).c;
    const groups = {};
    for (const s of sources) groups[s.group] = 0;
    for (const g of this.db
      .prepare(
        'SELECT group_name, COUNT(*) AS c FROM albums WHERE series_id = ? AND present = 1 GROUP BY group_name',
      )
      .all(row.id)) {
      groups[g.group_name] = (groups[g.group_name] || 0) + g.c;
    }
    for (const g of this.db
      .prepare(
        'SELECT group_name, COUNT(*) AS c FROM videos WHERE series_id = ? AND present = 1 GROUP BY group_name',
      )
      .all(row.id)) {
      groups[g.group_name] = (groups[g.group_name] || 0) + g.c;
    }
    const cinemaStats = this.db
      .prepare(
        `SELECT COUNT(*) AS titles,
                COALESCE(SUM(season_count), 0) AS seasons,
                COALESCE(SUM(item_count), 0) AS media_items,
                COALESCE(SUM(subtitle_count), 0) AS subtitles,
                COALESCE(SUM(size_bytes), 0) AS cinema_bytes
         FROM media_titles WHERE series_id = ? AND present = 1`,
      )
      .get(row.id);
    for (const g of this.db
      .prepare(
        'SELECT group_name, COUNT(*) AS c FROM media_titles WHERE series_id = ? AND present = 1 GROUP BY group_name',
      )
      .all(row.id)) {
      groups[g.group_name] = (groups[g.group_name] || 0) + g.c;
    }
    const timelineStats = this.db
      .prepare(
        `SELECT COUNT(*) AS events,
                COUNT(DISTINCT year) AS years,
                COALESCE(SUM(photo_count), 0) AS photos,
                COALESCE(SUM(live_count), 0) AS live_photos,
                COALESCE(SUM(video_count), 0) AS tl_videos,
                COALESCE(SUM(raw_count), 0) AS raws,
                COALESCE(SUM(raw_only_count), 0) AS raw_only,
                COALESCE(SUM(asset_count), 0) AS assets,
                COALESCE(SUM(size_bytes), 0) AS tl_bytes
         FROM timeline_events WHERE series_id = ? AND present = 1`,
      )
      .get(row.id);
    const bookStats = this.db
      .prepare(
        `SELECT COUNT(*) AS books,
                COUNT(DISTINCT category) AS categories,
                COALESCE(SUM(volume_count), 0) AS book_files,
                COALESCE(SUM(size_bytes), 0) AS book_bytes
         FROM books WHERE series_id = ? AND present = 1`,
      )
      .get(row.id);
    const rootInfo = row.root_id ? this.getRoot(row.root_id) : null;
    const coverRow = this.db
      .prepare(
        `SELECT id, cover_index FROM albums
         WHERE series_id = ? AND present = 1 AND cover_image_id IS NOT NULL
         ORDER BY (issue_number IS NULL) ASC, issue_number DESC, name COLLATE NOCASE ASC
         LIMIT 1`,
      )
      .get(row.id);
    const tlCoverRow =
      row.domain === 'timeline'
        ? this.db
            .prepare(
              `SELECT cover_asset_id FROM timeline_events
               WHERE series_id = ? AND present = 1 AND cover_asset_id IS NOT NULL
               ORDER BY effective_date DESC, sort_key DESC
               LIMIT 1`,
            )
            .get(row.id)
        : null;
    const liked = !!this.db
      .prepare(
        "SELECT 1 FROM curations WHERE entity_type = 'series' AND entity_id = ? AND action = 'like'",
      )
      .get(row.id);
    const marked = !!this.db
      .prepare(
        "SELECT 1 FROM curations WHERE entity_type = 'series' AND entity_id = ? AND action = 'mark'",
      )
      .get(row.id);
    return {
      id: row.id,
      name: row.name,
      domain: row.domain || 'visual',
      uiPreset: row.ui_preset || 'visual',
      rootId: row.root_id || null,
      ...(rootInfo ? { rootPath: rootInfo.path } : {}),
      adapter: row.adapter,
      enabled: !!row.enabled,
      ...(row.photo_pattern ? { photoPattern: row.photo_pattern } : {}),
      ...(row.video_pattern ? { videoPattern: row.video_pattern } : {}),
      sources,
      groups,
      models: Number(albumStats.models) + Number(videoOnlyModels),
      albums: Number(albumStats.albums),
      images: Number(albumStats.images),
      videos: Number(videoStats.videos),
      titles: Number(cinemaStats.titles),
      seasons: Number(cinemaStats.seasons),
      mediaItems: Number(cinemaStats.media_items),
      subtitles: Number(cinemaStats.subtitles),
      timelineEvents: Number(timelineStats.events),
      timelineYears: Number(timelineStats.years),
      timelineAssets: Number(timelineStats.assets),
      timelinePhotos: Number(timelineStats.photos),
      timelineLivePhotos: Number(timelineStats.live_photos),
      timelineVideos: Number(timelineStats.tl_videos),
      timelineRaws: Number(timelineStats.raws),
      timelineRawOnly: Number(timelineStats.raw_only),
      books: Number(bookStats.books),
      bookCategories: Number(bookStats.categories),
      bookFiles: Number(bookStats.book_files),
      sizeBytes:
        Number(albumStats.album_bytes) +
        Number(videoStats.video_bytes) +
        Number(cinemaStats.cinema_bytes) +
        Number(timelineStats.tl_bytes) +
        Number(bookStats.book_bytes),
      cover: coverRow ? coverRow.id : null,
      coverIndex: coverRow ? coverRow.cover_index : 0,
      ...(tlCoverRow ? { coverAssetId: tlCoverRow.cover_asset_id } : {}),
      liked,
      marked,
    };
  }

  getSeries(id) {
    const row = this.db.prepare('SELECT * FROM series WHERE id = ?').get(id);
    return row ? this.#hydrateSeries(row) : null;
  }

  listSeries({ includeDisabled = true } = {}) {
    const sql = includeDisabled
      ? 'SELECT * FROM series ORDER BY sort_order, name COLLATE NOCASE'
      : 'SELECT * FROM series WHERE enabled = 1 ORDER BY sort_order, name COLLATE NOCASE';
    return this.db
      .prepare(sql)
      .all()
      .map((row) => this.#hydrateSeries(row));
  }

  buildRegistry(adapters = {}, { enabledOnly = false } = {}) {
    const configs = this.listSeries({ includeDisabled: !enabledOnly });
    return SeriesRegistry.fromConfigs(configs, adapters);
  }

  // ── Models (Global Cross-Series + Per-Series) ────────────────────────────

  resolveModelRow(idOrKey) {
    if (!idOrKey) return null;
    const direct = this.db
      .prepare('SELECT * FROM models WHERE id = ?')
      .get(idOrKey);
    if (direct) return direct;
    const norm = normalizeModel(idOrKey);
    const key = norm ? norm.key : String(idOrKey).trim().toLowerCase();
    const alias = this.db
      .prepare(
        'SELECT m.* FROM model_aliases a JOIN models m ON m.id = a.model_id WHERE a.alias_key = ?',
      )
      .get(key);
    if (alias) return alias;
    const byKey = this.db
      .prepare('SELECT * FROM models WHERE canonical_key = ?')
      .get(key);
    return byKey || null;
  }

  #findKeyOwner(key) {
    const byCanonical = this.db
      .prepare('SELECT id, name FROM models WHERE canonical_key = ?')
      .get(key);
    if (byCanonical) return byCanonical;
    const byAlias = this.db
      .prepare(
        'SELECT m.id, m.name FROM model_aliases a JOIN models m ON m.id = a.model_id WHERE a.alias_key = ?',
      )
      .get(key);
    return byAlias || null;
  }

  ensureModel(parsed) {
    const norm = parsed.key
      ? { key: parsed.key, name: parsed.model }
      : normalizeModel(parsed.model);
    if (!norm) throw new Error('Invalid model');
    const existingAlias = this.db
      .prepare(
        'SELECT m.* FROM model_aliases a JOIN models m ON m.id = a.model_id WHERE a.alias_key = ?',
      )
      .get(norm.key);
    if (existingAlias) return { ...existingAlias };
    const id = modelIdFor(norm.key);
    const existing = this.db
      .prepare('SELECT * FROM models WHERE id = ?')
      .get(id);
    if (existing) return { ...existing };
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO models (id, canonical_key, name, initial_letter, sort_key, name_locked, is_free, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(
        id,
        norm.key,
        norm.name,
        initialLetter(norm.name),
        pinyinSortKey(norm.name),
        parsed.free ? 1 : 0,
        now,
        now,
      );
    this.db
      .prepare(
        'INSERT OR IGNORE INTO model_aliases (alias_key, model_id, source, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(norm.key, id, 'auto', now);
    return { ...this.db.prepare('SELECT * FROM models WHERE id = ?').get(id) };
  }

  refreshModelCover(modelId) {
    const coverRow = this.db
      .prepare(
        `SELECT a.id, a.cover_index
         FROM albums a
         JOIN series s ON s.id = a.series_id
         WHERE a.model_id = ? AND a.present = 1 AND s.enabled = 1 AND a.cover_image_id IS NOT NULL
         ORDER BY (a.issue_number IS NULL) ASC, a.issue_number DESC, a.name COLLATE NOCASE ASC
         LIMIT 1`,
      )
      .get(modelId);
    this.db
      .prepare(
        'UPDATE models SET cover_album_id = ?, cover_index = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        coverRow ? coverRow.id : null,
        coverRow ? coverRow.cover_index : 0,
        Date.now(),
        modelId,
      );
  }

  // Retain models that carry manual work (locked name, manual aliases, or curations).
  pruneUnmanagedEmptyModels() {
    this.db.exec(`
      DELETE FROM models
      WHERE name_locked = 0
        AND NOT EXISTS (SELECT 1 FROM albums a WHERE a.model_id = models.id AND a.present = 1)
        AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.model_id = models.id AND v.present = 1)
        AND NOT EXISTS (SELECT 1 FROM model_aliases ma WHERE ma.model_id = models.id AND ma.source = 'manual')
        AND NOT EXISTS (SELECT 1 FROM curations c WHERE c.entity_type = 'model' AND c.entity_id = models.id)
    `);
  }

  #hydrateModelCards(
    rows,
    { seriesId = null, seriesIds = [], excludeSeriesIds = [] } = {},
  ) {
    if (!rows.length) return [];
    const modelIds = rows.map((r) => r.id);
    const ph = sqlPlaceholders(modelIds);
    const scopeIds = normalizeFilterList(seriesIds, seriesId);
    const scopePh = scopeIds.length ? sqlPlaceholders(scopeIds) : '';
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const exclA = exclIds.length ? `AND a.series_id NOT IN (${exclPh})` : '';
    const exclV = exclIds.length ? `AND v.series_id NOT IN (${exclPh})` : '';

    const seriesBreakdown = new Map();
    const albumCounts = this.db
      .prepare(
        `SELECT a.model_id, a.series_id, s.name AS series_name,
                COUNT(*) AS albums,
                COALESCE(SUM(a.image_count), 0) AS images,
                COALESCE(SUM(a.size_bytes), 0) AS size_bytes
         FROM albums a
         JOIN series s ON s.id = a.series_id
         WHERE a.model_id IN (${ph}) AND a.present = 1 AND s.enabled = 1 ${exclA}
         GROUP BY a.model_id, a.series_id
         ORDER BY s.sort_order, s.name COLLATE NOCASE`,
      )
      .all(...modelIds, ...exclIds);
    for (const r of albumCounts) {
      let map = seriesBreakdown.get(r.model_id);
      if (!map) {
        map = new Map();
        seriesBreakdown.set(r.model_id, map);
      }
      map.set(r.series_id, {
        id: r.series_id,
        name: r.series_name,
        albums: Number(r.albums),
        videos: 0,
        images: Number(r.images),
        sizeBytes: Number(r.size_bytes),
      });
    }
    const videoCounts = this.db
      .prepare(
        `SELECT v.model_id, v.series_id, s.name AS series_name,
                COUNT(*) AS videos,
                COALESCE(SUM(COALESCE(v.size_bytes, 0)), 0) AS size_bytes
         FROM videos v
         JOIN series s ON s.id = v.series_id
         WHERE v.model_id IN (${ph}) AND v.present = 1 AND s.enabled = 1 ${exclV}
         GROUP BY v.model_id, v.series_id`,
      )
      .all(...modelIds, ...exclIds);
    for (const r of videoCounts) {
      let map = seriesBreakdown.get(r.model_id);
      if (!map) {
        map = new Map();
        seriesBreakdown.set(r.model_id, map);
      }
      const prev = map.get(r.series_id) || {
        id: r.series_id,
        name: r.series_name,
        albums: 0,
        videos: 0,
        images: 0,
        sizeBytes: 0,
      };
      prev.videos = Number(r.videos);
      prev.sizeBytes = (prev.sizeBytes || 0) + Number(r.size_bytes);
      map.set(r.series_id, prev);
    }

    const groupsByModel = new Map();
    const groupSql = scopeIds.length
      ? `SELECT a.model_id, a.group_name FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id IN (${ph}) AND a.series_id IN (${scopePh}) AND a.present = 1 AND s.enabled = 1 ${exclA}
         UNION
         SELECT v.model_id, v.group_name FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id IN (${ph}) AND v.series_id IN (${scopePh}) AND v.present = 1 AND s.enabled = 1 ${exclV}`
      : `SELECT a.model_id, a.group_name FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id IN (${ph}) AND a.present = 1 AND s.enabled = 1 ${exclA}
         UNION
         SELECT v.model_id, v.group_name FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id IN (${ph}) AND v.present = 1 AND s.enabled = 1 ${exclV}`;
    const groupParams = scopeIds.length
      ? [
          ...modelIds,
          ...scopeIds,
          ...exclIds,
          ...modelIds,
          ...scopeIds,
          ...exclIds,
        ]
      : [...modelIds, ...exclIds, ...modelIds, ...exclIds];
    for (const r of this.db.prepare(groupSql).all(...groupParams)) {
      let list = groupsByModel.get(r.model_id);
      if (!list) {
        list = [];
        groupsByModel.set(r.model_id, list);
      }
      list.push(r.group_name);
    }

    const covers = new Map();
    const coverStmt = scopeIds.length
      ? this.db.prepare(
          `SELECT a.id, a.cover_index FROM albums a
           JOIN series s ON s.id = a.series_id
           WHERE a.model_id = ? AND a.series_id IN (${scopePh}) AND a.present = 1 AND s.enabled = 1 ${exclA} AND a.cover_image_id IS NOT NULL
           ORDER BY (a.issue_number IS NULL) ASC, a.issue_number DESC, a.name COLLATE NOCASE ASC
           LIMIT 1`,
        )
      : this.db.prepare(
          `SELECT a.id, a.cover_index FROM albums a
           JOIN series s ON s.id = a.series_id
           WHERE a.model_id = ? AND a.present = 1 AND s.enabled = 1 ${exclA} AND a.cover_image_id IS NOT NULL
           ORDER BY (a.issue_number IS NULL) ASC, a.issue_number DESC, a.name COLLATE NOCASE ASC
           LIMIT 1`,
        );
    for (const id of modelIds) {
      const c = scopeIds.length
        ? coverStmt.get(id, ...scopeIds, ...exclIds)
        : coverStmt.get(id, ...exclIds);
      if (c) covers.set(id, { id: c.id, index: c.cover_index });
    }

    return rows.map((r) => {
      const seriesList = [...(seriesBreakdown.get(r.id)?.values() || [])];
      const resolvedCover = covers.get(r.id) || null;
      return {
        id: r.id,
        key: r.canonical_key,
        name: r.name,
        nameLocked: !!r.name_locked,
        free: !!r.is_free,
        albumCount: Number(r.album_count),
        videoCount: Number(r.video_count),
        imageCount: Number(r.image_count),
        sizeBytes: Number(r.size_bytes || 0),
        seriesCount: seriesList.length,
        seriesList,
        first: r.first_issue ?? null,
        latest: r.latest_issue ?? null,
        cover: resolvedCover?.id ?? null,
        coverIndex: resolvedCover?.index ?? 0,
        groups: groupsByModel.get(r.id) || [],
        liked: !!r.liked,
        marked: !!r.marked,
        ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
      };
    });
  }

  listModels({
    seriesId = null,
    seriesIds = [],
    excludeSeriesIds = [],
    crossSeries = false,
    q = '',
    group = 'all',
    groups = [],
    kind = 'all',
    letter = '',
    liked = false,
    marked = false,
    includeFree = false,
    minAlbums = null,
    maxAlbums = null,
    sort = 'albums',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const scopeIds = normalizeFilterList(seriesIds, seriesId);
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const groupList = normalizeFilterList(groups, group);
    const scopePh = scopeIds.length ? sqlPlaceholders(scopeIds) : '';
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const scopeJoin = scopeIds.length ? `AND a.series_id IN (${scopePh})` : '';
    const vScopeJoin = scopeIds.length ? `AND v.series_id IN (${scopePh})` : '';
    const exclJoinA = exclIds.length
      ? `AND a.series_id NOT IN (${exclPh})`
      : '';
    const exclJoinV = exclIds.length
      ? `AND v.series_id NOT IN (${exclPh})`
      : '';
    const exclJoinA2 = exclIds.length
      ? `AND a2.series_id NOT IN (${exclPh})`
      : '';
    const exclJoinV2 = exclIds.length
      ? `AND v2.series_id NOT IN (${exclPh})`
      : '';
    const aScopeParams = [...scopeIds, ...exclIds];
    const vScopeParams = [...scopeIds, ...exclIds];

    const cte = `
      WITH model_stats AS (
        SELECT
          m.id,
          m.canonical_key,
          m.name,
          m.initial_letter,
          m.sort_key,
          m.name_locked,
          m.is_free,
          m.cover_album_id,
          m.cover_index,
          COALESCE(a_agg.album_count, 0) AS album_count,
          COALESCE(a_agg.image_count, 0) AS image_count,
          COALESCE(v_agg.video_count, 0) AS video_count,
          COALESCE(a_agg.album_bytes, 0) + COALESCE(v_agg.video_bytes, 0) AS size_bytes,
          a_agg.first_issue,
          a_agg.latest_issue,
          (
            SELECT COUNT(DISTINCT sid) FROM (
              SELECT a2.series_id AS sid FROM albums a2 JOIN series s2 ON s2.id = a2.series_id
              WHERE a2.model_id = m.id AND a2.present = 1 AND s2.enabled = 1 ${exclJoinA2}
              UNION
              SELECT v2.series_id AS sid FROM videos v2 JOIN series s2 ON s2.id = v2.series_id
              WHERE v2.model_id = m.id AND v2.present = 1 AND s2.enabled = 1 ${exclJoinV2}
            )
          ) AS series_count,
          ${curationExistsSql('model', 'm.id', 'like')} AS liked,
          ${curationExistsSql('model', 'm.id', 'mark')} AS marked,
          ${curationNoteSql('model', 'm.id', 'mark')} AS mark_note
        FROM models m
        LEFT JOIN (
          SELECT a.model_id,
                 COUNT(*) AS album_count,
                 COALESCE(SUM(a.image_count), 0) AS image_count,
                 COALESCE(SUM(a.size_bytes), 0) AS album_bytes,
                 MIN(a.issue_number) AS first_issue,
                 MAX(a.issue_number) AS latest_issue
          FROM albums a
          JOIN series s ON s.id = a.series_id
          WHERE a.present = 1 AND s.enabled = 1 ${scopeJoin} ${exclJoinA}
          GROUP BY a.model_id
        ) a_agg ON a_agg.model_id = m.id
        LEFT JOIN (
          SELECT v.model_id,
                 COUNT(*) AS video_count,
                 COALESCE(SUM(COALESCE(v.size_bytes, 0)), 0) AS video_bytes
          FROM videos v
          JOIN series s ON s.id = v.series_id
          WHERE v.present = 1 AND s.enabled = 1 ${vScopeJoin} ${exclJoinV}
          GROUP BY v.model_id
        ) v_agg ON v_agg.model_id = m.id
      )
    `;
    params.push(...exclIds, ...exclIds, ...aScopeParams, ...vScopeParams);

    const where = ['(album_count > 0 OR video_count > 0)'];
    const wantsFree =
      includeFree ||
      liked ||
      marked ||
      kind === 'free' ||
      (groupList.length > 0 &&
        !!this.db
          .prepare(
            `SELECT 1 FROM series_sources WHERE kind = 'free' AND group_name IN (${sqlPlaceholders(groupList)})`,
          )
          .get(...groupList));
    if (!wantsFree) where.push('is_free = 0');
    if (crossSeries) where.push('series_count >= 2');
    if (liked) where.push('liked = 1');
    if (marked) where.push('marked = 1');
    if (kind === 'photo') where.push('album_count > 0');
    else if (kind === 'video') where.push('video_count > 0');
    else if (kind === 'free') where.push('is_free = 1');

    if (minAlbums !== null && minAlbums !== undefined && minAlbums !== '') {
      const min = Number(minAlbums);
      if (Number.isFinite(min) && min >= 0) {
        where.push('album_count >= ?');
        params.push(Math.trunc(min));
      }
    }
    if (maxAlbums !== null && maxAlbums !== undefined && maxAlbums !== '') {
      const max = Number(maxAlbums);
      if (Number.isFinite(max) && max >= 0) {
        where.push('album_count <= ?');
        params.push(Math.trunc(max));
      }
    }

    if (groupList.length > 0) {
      const groupPh = sqlPlaceholders(groupList);
      const seriesFilterA = `${scopeIds.length ? `AND a.series_id IN (${scopePh})` : ''} ${exclJoinA}`;
      const seriesFilterV = `${scopeIds.length ? `AND v.series_id IN (${scopePh})` : ''} ${exclJoinV}`;
      where.push(
        `(EXISTS (SELECT 1 FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = model_stats.id AND a.present = 1 AND s.enabled = 1 AND a.group_name IN (${groupPh}) ${seriesFilterA})
          OR EXISTS (SELECT 1 FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id = model_stats.id AND v.present = 1 AND s.enabled = 1 AND v.group_name IN (${groupPh}) ${seriesFilterV}))`,
      );
      params.push(...groupList, ...aScopeParams, ...groupList, ...vScopeParams);
    }

    if (letter) {
      where.push('initial_letter = ?');
      params.push(letter.toUpperCase());
    }

    const tokens = queryTokens(q);
    if (tokens.length) {
      const albumScopeSql = `${scopeIds.length ? `AND al.series_id IN (${scopePh})` : ''} ${exclIds.length ? `AND al.series_id NOT IN (${exclPh})` : ''}`;
      const videoScopeSql = `${scopeIds.length ? `AND vi.series_id IN (${scopePh})` : ''} ${exclIds.length ? `AND vi.series_id NOT IN (${exclPh})` : ''}`;
      const searchCond = tokenWhere(
        [
          'name',
          'canonical_key',
          {
            sql: "EXISTS (SELECT 1 FROM model_aliases ma WHERE ma.model_id = model_stats.id AND ma.alias_key LIKE ? ESCAPE '\\')",
          },
          {
            sql: `EXISTS (SELECT 1 FROM albums al JOIN series sl ON sl.id = al.series_id WHERE al.model_id = model_stats.id AND al.present = 1 AND sl.enabled = 1 ${albumScopeSql} AND al.title LIKE ? ESCAPE '\\')`,
            bind: aScopeParams,
          },
          {
            sql: `EXISTS (SELECT 1 FROM albums al JOIN series sl ON sl.id = al.series_id WHERE al.model_id = model_stats.id AND al.present = 1 AND sl.enabled = 1 ${albumScopeSql} AND CAST(al.issue_number AS TEXT) LIKE ? ESCAPE '\\')`,
            bind: aScopeParams,
            issueOnly: true,
          },
          {
            sql: `EXISTS (SELECT 1 FROM videos vi JOIN series sv ON sv.id = vi.series_id WHERE vi.model_id = model_stats.id AND vi.present = 1 AND sv.enabled = 1 ${videoScopeSql} AND vi.title LIKE ? ESCAPE '\\')`,
            bind: vScopeParams,
          },
          {
            sql: `EXISTS (SELECT 1 FROM videos vi JOIN series sv ON sv.id = vi.series_id WHERE vi.model_id = model_stats.id AND vi.present = 1 AND sv.enabled = 1 ${videoScopeSql} AND CAST(vi.issue_number AS TEXT) LIKE ? ESCAPE '\\')`,
            bind: vScopeParams,
            issueOnly: true,
          },
        ],
        tokens,
        params,
      );
      where.push(searchCond);
    }

    const whereClause = `WHERE ${where.join(' AND ')}`;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'name'
        ? `sort_key ${dir('ASC')}, id ASC`
        : sort === 'series'
          ? `series_count ${dir('DESC')}, album_count DESC, sort_key ASC, id ASC`
          : sort === 'images'
            ? `image_count ${dir('DESC')}, album_count DESC, sort_key ASC, id ASC`
            : sort === 'size'
              ? `size_bytes ${dir('DESC')}, album_count DESC, sort_key ASC, id ASC`
              : sort === 'videos'
                ? `video_count ${dir('DESC')}, album_count DESC, sort_key ASC, id ASC`
                : sort === 'latest'
                  ? `(latest_issue IS NULL) ASC, latest_issue ${dir('DESC')}, album_count DESC, sort_key ASC, id ASC`
                  : sort === 'first'
                    ? `(first_issue IS NULL) ASC, first_issue ${dir('ASC')}, sort_key ASC, id ASC`
                    : `album_count ${dir('DESC')}, (latest_issue IS NULL) ASC, latest_issue DESC, sort_key ASC, id ASC`;

    const total = this.db
      .prepare(`${cte} SELECT COUNT(*) AS c FROM model_stats ${whereClause}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `${cte} SELECT * FROM model_stats ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    return {
      items: this.#hydrateModelCards(rows, {
        seriesIds: scopeIds,
        excludeSeriesIds: exclIds,
      }),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getModel(idOrKey, { seriesId = null, excludeSeriesIds = [] } = {}) {
    const row = this.resolveModelRow(idOrKey);
    if (!row) return null;
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const exclA = exclIds.length ? `AND a.series_id NOT IN (${exclPh})` : '';
    const exclV = exclIds.length ? `AND v.series_id NOT IN (${exclPh})` : '';
    const albumParams = [row.id, ...(seriesId ? [seriesId] : []), ...exclIds];
    const videoParams = [row.id, ...(seriesId ? [seriesId] : []), ...exclIds];
    const albumAgg = this.db
      .prepare(
        `SELECT COUNT(*) AS album_count,
                COALESCE(SUM(a.image_count), 0) AS image_count,
                COALESCE(SUM(a.size_bytes), 0) AS album_bytes,
                MIN(a.issue_number) AS first_issue,
                MAX(a.issue_number) AS latest_issue
         FROM albums a
         JOIN series s ON s.id = a.series_id
         WHERE a.model_id = ? AND a.present = 1 AND s.enabled = 1 ${seriesId ? 'AND a.series_id = ?' : ''} ${exclA}`,
      )
      .get(...albumParams);
    const videoAgg = this.db
      .prepare(
        `SELECT COUNT(*) AS video_count,
                COALESCE(SUM(COALESCE(v.size_bytes, 0)), 0) AS video_bytes
         FROM videos v
         JOIN series s ON s.id = v.series_id
         WHERE v.model_id = ? AND v.present = 1 AND s.enabled = 1 ${seriesId ? 'AND v.series_id = ?' : ''} ${exclV}`,
      )
      .get(...videoParams);
    const curationFlags = this.db
      .prepare(
        `SELECT ${curationExistsSql('model', '?', 'like')} AS liked,
                ${curationExistsSql('model', '?', 'mark')} AS marked,
                ${curationNoteSql('model', '?', 'mark')} AS mark_note`,
      )
      .get(row.id, row.id, row.id);
    const agg = {
      album_count: albumAgg.album_count,
      image_count: albumAgg.image_count,
      video_count: videoAgg.video_count,
      size_bytes: Number(albumAgg.album_bytes) + Number(videoAgg.video_bytes),
      first_issue: albumAgg.first_issue,
      latest_issue: albumAgg.latest_issue,
      liked: curationFlags.liked,
      marked: curationFlags.marked,
      mark_note: curationFlags.mark_note ?? null,
    };
    const [card] = this.#hydrateModelCards([{ ...row, ...agg }], {
      seriesId,
      excludeSeriesIds: exclIds,
    });
    const aliases = this.db
      .prepare(
        'SELECT alias_key, source FROM model_aliases WHERE model_id = ? ORDER BY alias_key',
      )
      .all(row.id)
      .map((a) => ({ alias: a.alias_key, source: a.source }));
    return { ...card, aliases };
  }

  renameModel(idOrKey, newName) {
    const clean = String(newName || '').trim();
    if (!clean)
      throw Object.assign(new Error('Model name is required'), { status: 400 });
    const norm = normalizeModel(clean);
    let targetId;
    this.transaction(() => {
      const row = this.resolveModelRow(idOrKey);
      if (!row)
        throw Object.assign(new Error(`Model not found: ${idOrKey}`), {
          status: 404,
        });
      targetId = row.id;
      if (norm) {
        const owner = this.#findKeyOwner(norm.key);
        if (owner && owner.id !== row.id) {
          throw Object.assign(
            new Error(
              `Name "${clean}" conflicts with existing model "${owner.name}"; use models merge instead`,
            ),
            { status: 409 },
          );
        }
      }
      const now = Date.now();
      this.db
        .prepare(
          'UPDATE models SET name = ?, initial_letter = ?, sort_key = ?, name_locked = 1, updated_at = ? WHERE id = ?',
        )
        .run(clean, initialLetter(clean), pinyinSortKey(clean), now, row.id);
      if (norm) {
        this.db
          .prepare(
            `INSERT INTO model_aliases (alias_key, model_id, source, created_at)
             VALUES (?, ?, 'manual', ?)
             ON CONFLICT(alias_key) DO UPDATE SET source = 'manual'`,
          )
          .run(norm.key, row.id, now);
      }
      this.bumpIndexRevision();
    });
    return this.getModel(targetId);
  }

  mergeModels(fromIdOrKey, intoIdOrKey, { dryRun = false } = {}) {
    const computePlan = () => {
      const from = this.resolveModelRow(fromIdOrKey);
      const into = this.resolveModelRow(intoIdOrKey);
      if (!from)
        throw Object.assign(
          new Error(`Source model not found: ${fromIdOrKey}`),
          { status: 404 },
        );
      if (!into)
        throw Object.assign(
          new Error(`Target model not found: ${intoIdOrKey}`),
          { status: 404 },
        );
      if (from.id === into.id)
        throw Object.assign(new Error('Cannot merge a model into itself'), {
          status: 400,
        });
      const albumsToMove = this.db
        .prepare('SELECT COUNT(*) AS c FROM albums WHERE model_id = ?')
        .get(from.id).c;
      const videosToMove = this.db
        .prepare('SELECT COUNT(*) AS c FROM videos WHERE model_id = ?')
        .get(from.id).c;
      const aliasesToMove = this.db
        .prepare('SELECT alias_key FROM model_aliases WHERE model_id = ?')
        .all(from.id)
        .map((a) => a.alias_key);
      const curationsToMove = this.db
        .prepare(
          "SELECT action, note, created_at FROM curations WHERE entity_type = 'model' AND entity_id = ?",
        )
        .all(from.id);
      return {
        from,
        into,
        curationsToMove,
        plan: {
          dryRun: !!dryRun,
          from: { id: from.id, key: from.canonical_key, name: from.name },
          into: { id: into.id, key: into.canonical_key, name: into.name },
          albumsMoved: Number(albumsToMove),
          videosMoved: Number(videosToMove),
          aliasesAdded: [
            ...new Set([from.canonical_key, ...aliasesToMove]),
          ].sort(),
          curationsMigrated: curationsToMove.map((c) => c.action),
        },
      };
    };

    if (dryRun) return computePlan().plan;

    let resultPlan;
    let targetId;
    this.transaction(() => {
      const { from, into, curationsToMove, plan } = computePlan();
      resultPlan = plan;
      targetId = into.id;
      const now = Date.now();
      this.db
        .prepare(
          'UPDATE albums SET model_id = ?, updated_at = ? WHERE model_id = ?',
        )
        .run(into.id, now, from.id);
      this.db
        .prepare(
          'UPDATE videos SET model_id = ?, updated_at = ? WHERE model_id = ?',
        )
        .run(into.id, now, from.id);
      this.db
        .prepare(
          "UPDATE model_aliases SET model_id = ?, source = 'manual' WHERE model_id = ?",
        )
        .run(into.id, from.id);
      this.db
        .prepare(
          `INSERT INTO model_aliases (alias_key, model_id, source, created_at)
           VALUES (?, ?, 'manual', ?)
           ON CONFLICT(alias_key) DO UPDATE SET model_id = excluded.model_id, source = 'manual'`,
        )
        .run(from.canonical_key, into.id, now);
      for (const cur of curationsToMove) {
        this.db
          .prepare(
            `INSERT INTO curations (entity_type, entity_id, action, note, created_at)
             VALUES ('model', ?, ?, ?, ?)
             ON CONFLICT(entity_type, entity_id, action)
             DO UPDATE SET note = COALESCE(curations.note, excluded.note)`,
          )
          .run(into.id, cur.action, cur.note, cur.created_at);
      }
      this.db
        .prepare(
          "DELETE FROM curations WHERE entity_type = 'model' AND entity_id = ?",
        )
        .run(from.id);
      this.db.prepare('DELETE FROM models WHERE id = ?').run(from.id);
      this.refreshModelCover(into.id);
      this.bumpIndexRevision();
      this.bumpCurationRevision();
    });
    return { ...resultPlan, model: this.getModel(targetId) };
  }

  listAliases(modelIdOrKey) {
    if (!modelIdOrKey) {
      return this.db
        .prepare(
          `SELECT a.alias_key, a.model_id, m.name AS model_name, a.source
           FROM model_aliases a JOIN models m ON m.id = a.model_id
           ORDER BY m.name COLLATE NOCASE, a.alias_key`,
        )
        .all()
        .map((r) => ({
          alias: r.alias_key,
          modelId: r.model_id,
          modelName: r.model_name,
          source: r.source,
        }));
    }
    const model = this.resolveModelRow(modelIdOrKey);
    if (!model)
      throw Object.assign(new Error(`Model not found: ${modelIdOrKey}`), {
        status: 404,
      });
    return this.db
      .prepare(
        'SELECT alias_key, source FROM model_aliases WHERE model_id = ? ORDER BY alias_key',
      )
      .all(model.id)
      .map((r) => ({
        alias: r.alias_key,
        modelId: model.id,
        modelName: model.name,
        source: r.source,
      }));
  }

  addAlias(modelIdOrKey, alias) {
    const norm = normalizeModel(alias);
    if (!norm) throw Object.assign(new Error('Invalid alias'), { status: 400 });
    let result;
    this.transaction(() => {
      const model = this.resolveModelRow(modelIdOrKey);
      if (!model)
        throw Object.assign(new Error(`Model not found: ${modelIdOrKey}`), {
          status: 404,
        });
      const owner = this.#findKeyOwner(norm.key);
      if (owner && owner.id !== model.id) {
        throw Object.assign(
          new Error(
            `Alias "${norm.key}" already belongs to "${owner.name}"; use models merge instead`,
          ),
          { status: 409 },
        );
      }
      this.db
        .prepare(
          `INSERT INTO model_aliases (alias_key, model_id, source, created_at)
           VALUES (?, ?, 'manual', ?)
           ON CONFLICT(alias_key) DO UPDATE SET source = 'manual'`,
        )
        .run(norm.key, model.id, Date.now());
      result = { alias: norm.key, modelId: model.id, modelName: model.name };
    });
    return result;
  }

  removeAlias(alias) {
    const norm = normalizeModel(alias);
    const key = norm
      ? norm.key
      : String(alias || '')
          .trim()
          .toLowerCase();
    const info = this.db
      .prepare('DELETE FROM model_aliases WHERE alias_key = ?')
      .run(key);
    if (!info.changes)
      throw Object.assign(new Error(`Alias not found: ${alias}`), {
        status: 404,
      });
    return { removed: key };
  }

  // ── Albums ───────────────────────────────────────────────────────────────

  #formatAlbumRow(r) {
    return {
      id: r.id,
      series: r.series_id,
      seriesName: r.series_name,
      model: r.model_id,
      modelName: r.model_name,
      modelKey: r.model_key,
      group: r.group_name,
      kind: r.kind,
      name: r.name,
      title: r.title,
      number: r.issue_number ?? null,
      date: r.release_date ?? null,
      free: !!r.is_free,
      path: r.rel_path,
      cover: r.cover_image_id ? r.id : null,
      coverImageId: r.cover_image_id ?? null,
      coverIndex: r.cover_index ?? 0,
      count: Number(r.image_count),
      sizeBytes: Number(r.size_bytes || 0),
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
    };
  }

  listAlbums({
    seriesId = null,
    seriesIds = [],
    excludeSeriesIds = [],
    modelId = null,
    group = 'all',
    groups = [],
    kind = 'all',
    q = '',
    letter = '',
    liked = false,
    marked = false,
    includeFree = true,
    sort = 'latest',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['a.present = 1', 's.enabled = 1'];
    const scopeIds = normalizeFilterList(seriesIds, seriesId);
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const groupList = normalizeFilterList(groups, group);

    if (scopeIds.length) {
      where.push(`a.series_id IN (${sqlPlaceholders(scopeIds)})`);
      params.push(...scopeIds);
    }
    if (exclIds.length) {
      where.push(`a.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (modelId) {
      const resolved = this.resolveModelRow(modelId);
      where.push('a.model_id = ?');
      params.push(resolved ? resolved.id : modelId);
    }
    if (!includeFree && !liked && !marked && kind !== 'free') {
      where.push('a.is_free = 0');
    }
    if (groupList.length) {
      where.push(`a.group_name IN (${sqlPlaceholders(groupList)})`);
      params.push(...groupList);
    }
    if (kind && kind !== 'all' && kind !== 'video') {
      where.push('a.kind = ?');
      params.push(kind);
    }
    if (kind === 'video') {
      where.push('1 = 0');
    }
    if (letter) {
      where.push('(m.initial_letter = ? OR a.initial_letter = ?)');
      params.push(letter.toUpperCase(), letter.toUpperCase());
    }
    if (liked) where.push(`${curationExistsSql('album', 'a.id', 'like')}`);
    if (marked) where.push(`${curationExistsSql('album', 'a.id', 'mark')}`);

    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'a.title',
            'a.name',
            'a.group_name',
            'ISSUE:a.issue_number',
            'm.name',
            'm.canonical_key',
          ],
          tokens,
          params,
        ),
      );
    }

    const from = `
      FROM albums a
      JOIN series s ON s.id = a.series_id
      JOIN models m ON m.id = a.model_id
      WHERE ${where.join(' AND ')}
    `;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'oldest'
        ? `(a.issue_number IS NULL) ASC, a.issue_number ${dir('ASC')}, a.sort_key ASC, a.id ASC`
        : sort === 'name'
          ? `a.sort_key ${dir('ASC')}, a.name COLLATE NOCASE ASC, a.id ASC`
          : sort === 'model'
            ? `m.sort_key ${dir('ASC')}, (a.issue_number IS NULL) ASC, a.issue_number DESC, a.id ASC`
            : sort === 'count'
              ? `a.image_count ${dir('DESC')}, (a.issue_number IS NULL) ASC, a.issue_number DESC, a.id ASC`
              : sort === 'date'
                ? `(a.release_date IS NULL) ASC, a.release_date ${dir('DESC')}, (a.issue_number IS NULL) ASC, a.issue_number DESC, a.id ASC`
                : sort === 'added'
                  ? `a.created_at ${dir('DESC')}, a.id ASC`
                  : `(a.issue_number IS NULL) ASC, a.issue_number ${dir('DESC')}, a.sort_key ASC, a.id ASC`;

    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${from}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT a.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                ${curationExistsSql('album', 'a.id', 'like')} AS liked,
                ${curationExistsSql('album', 'a.id', 'mark')} AS marked,
                ${curationNoteSql('album', 'a.id', 'mark')} AS mark_note
         ${from}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    return {
      items: rows.map((r) => this.#formatAlbumRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getAlbum(id) {
    const row = this.db
      .prepare(
        `SELECT a.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                ${curationExistsSql('album', 'a.id', 'like')} AS liked,
                ${curationExistsSql('album', 'a.id', 'mark')} AS marked,
                ${curationNoteSql('album', 'a.id', 'mark')} AS mark_note
         FROM albums a
         JOIN series s ON s.id = a.series_id
         JOIN models m ON m.id = a.model_id
         WHERE a.id = ? AND a.present = 1 AND s.enabled = 1`,
      )
      .get(id);
    if (!row) return null;
    const images = this.db
      .prepare(
        `SELECT i.id, i.idx, i.filename, i.width, i.height, i.size_bytes, i.mtime_ms,
                ${curationExistsSql('image', 'i.id', 'like')} AS liked,
                ${curationExistsSql('image', 'i.id', 'mark')} AS marked,
                ${curationNoteSql('image', 'i.id', 'mark')} AS mark_note
         FROM images i
         WHERE i.album_id = ?
         ORDER BY i.idx ASC`,
      )
      .all(id)
      .map((img) => ({
        id: img.id,
        albumId: id,
        idx: img.idx,
        filename: img.filename,
        width: img.width ?? null,
        height: img.height ?? null,
        sizeBytes: img.size_bytes ?? null,
        mtimeMs: img.mtime_ms ?? null,
        liked: !!img.liked,
        marked: !!img.marked,
        markNote: img.mark_note ?? null,
      }));
    return {
      ...this.#formatAlbumRow(row),
      images,
      dimensions: images.map((img) =>
        img.width && img.height ? [img.width, img.height] : null,
      ),
    };
  }

  getAlbumImageByIndex(albumId, idx) {
    const row = this.db
      .prepare(
        `SELECT i.id, i.idx, i.filename, a.rel_path, a.series_id
         FROM images i
         JOIN albums a ON a.id = i.album_id
         JOIN series s ON s.id = a.series_id
         WHERE i.album_id = ? AND i.idx = ? AND a.present = 1 AND s.enabled = 1`,
      )
      .get(albumId, idx);
    return row ? { ...row } : null;
  }

  updateImageDimensions(updates) {
    if (!updates.length) return;
    const conditional = this.db.prepare(
      'UPDATE images SET width = ?, height = ? WHERE id = ? AND size_bytes = ? AND mtime_ms = ?',
    );
    const unconditional = this.db.prepare(
      'UPDATE images SET width = ?, height = ? WHERE id = ?',
    );
    this.transaction(() => {
      for (const item of updates) {
        if (item.width > 0 && item.height > 0) {
          if (item.sizeBytes != null && item.mtimeMs != null) {
            conditional.run(
              item.width,
              item.height,
              item.id,
              item.sizeBytes,
              item.mtimeMs,
            );
          } else {
            unconditional.run(item.width, item.height, item.id);
          }
        }
      }
    });
  }

  // ── Videos ───────────────────────────────────────────────────────────────

  #formatVideoRow(r) {
    return {
      id: r.id,
      series: r.series_id,
      seriesName: r.series_name,
      model: r.model_id,
      modelName: r.model_name,
      modelKey: r.model_key,
      group: r.group_name,
      name: r.name,
      title: r.title,
      number: r.issue_number ?? null,
      date: r.release_date ?? null,
      path: r.rel_path,
      sizeBytes: Number(r.size_bytes || 0),
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
    };
  }

  listVideos({
    seriesId = null,
    seriesIds = [],
    excludeSeriesIds = [],
    modelId = null,
    group = 'all',
    groups = [],
    q = '',
    liked = false,
    marked = false,
    sort = 'latest',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['v.present = 1', 's.enabled = 1'];
    const scopeIds = normalizeFilterList(seriesIds, seriesId);
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const groupList = normalizeFilterList(groups, group);
    if (scopeIds.length) {
      where.push(`v.series_id IN (${sqlPlaceholders(scopeIds)})`);
      params.push(...scopeIds);
    }
    if (exclIds.length) {
      where.push(`v.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (modelId) {
      const resolved = this.resolveModelRow(modelId);
      where.push('v.model_id = ?');
      params.push(resolved ? resolved.id : modelId);
    }
    if (groupList.length) {
      where.push(`v.group_name IN (${sqlPlaceholders(groupList)})`);
      params.push(...groupList);
    }
    if (liked) where.push(`${curationExistsSql('video', 'v.id', 'like')}`);
    if (marked) where.push(`${curationExistsSql('video', 'v.id', 'mark')}`);
    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'v.title',
            'v.name',
            'v.group_name',
            'ISSUE:v.issue_number',
            'm.name',
            'm.canonical_key',
          ],
          tokens,
          params,
        ),
      );
    }
    const from = `
      FROM videos v
      JOIN series s ON s.id = v.series_id
      JOIN models m ON m.id = v.model_id
      WHERE ${where.join(' AND ')}
    `;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'oldest'
        ? `(v.issue_number IS NULL) ASC, v.issue_number ${dir('ASC')}, v.sort_key ASC, v.id ASC`
        : sort === 'name'
          ? `v.sort_key ${dir('ASC')}, v.id ASC`
          : sort === 'model'
            ? `m.sort_key ${dir('ASC')}, (v.issue_number IS NULL) ASC, v.issue_number DESC, v.id ASC`
            : `(v.issue_number IS NULL) ASC, v.issue_number ${dir('DESC')}, v.sort_key ASC, v.id ASC`;

    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${from}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT v.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                ${curationExistsSql('video', 'v.id', 'like')} AS liked,
                ${curationExistsSql('video', 'v.id', 'mark')} AS marked,
                ${curationNoteSql('video', 'v.id', 'mark')} AS mark_note
         ${from}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);
    return {
      items: rows.map((r) => this.#formatVideoRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getVideo(id) {
    const row = this.db
      .prepare(
        `SELECT v.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                ${curationExistsSql('video', 'v.id', 'like')} AS liked,
                ${curationExistsSql('video', 'v.id', 'mark')} AS marked,
                ${curationNoteSql('video', 'v.id', 'mark')} AS mark_note
         FROM videos v
         JOIN series s ON s.id = v.series_id
         JOIN models m ON m.id = v.model_id
         WHERE v.id = ? AND v.present = 1 AND s.enabled = 1`,
      )
      .get(id);
    return row ? this.#formatVideoRow(row) : null;
  }

  // ── Images ───────────────────────────────────────────────────────────────

  #formatImageRow(r) {
    return {
      id: r.id,
      albumId: r.album_id,
      idx: r.idx,
      filename: r.filename,
      width: r.width ?? null,
      height: r.height ?? null,
      relPath: `${r.album_path}/${r.filename}`,
      albumTitle: r.album_title,
      albumNumber: r.album_number ?? null,
      albumGroup: r.album_group,
      modelId: r.model_id,
      modelName: r.model_name,
      seriesId: r.series_id,
      seriesName: r.series_name,
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
    };
  }

  listImages({
    albumId = null,
    seriesId = null,
    excludeSeriesIds = [],
    modelId = null,
    q = '',
    liked = false,
    marked = false,
    sort = 'idx',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['a.present = 1', 's.enabled = 1'];
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    if (albumId) {
      where.push('i.album_id = ?');
      params.push(albumId);
    }
    if (seriesId) {
      where.push('a.series_id = ?');
      params.push(seriesId);
    }
    if (exclIds.length) {
      where.push(`a.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (modelId) {
      const resolved = this.resolveModelRow(modelId);
      where.push('a.model_id = ?');
      params.push(resolved ? resolved.id : modelId);
    }
    if (liked) where.push(`${curationExistsSql('image', 'i.id', 'like')}`);
    if (marked) where.push(`${curationExistsSql('image', 'i.id', 'mark')}`);
    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          ['i.filename', 'a.title', 'a.name', 'ISSUE:a.issue_number', 'm.name'],
          tokens,
          params,
        ),
      );
    }
    const from = `
      FROM images i
      JOIN albums a ON a.id = i.album_id
      JOIN series s ON s.id = a.series_id
      JOIN models m ON m.id = a.model_id
      WHERE ${where.join(' AND ')}
    `;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'name'
        ? `i.filename COLLATE NOCASE ${dir('ASC')}, a.id ASC, i.id ASC`
        : sort === 'latest'
          ? `(a.issue_number IS NULL) ASC, a.issue_number ${dir('DESC')}, i.idx ASC, i.id ASC`
          : `a.id ASC, i.idx ${dir('ASC')}, i.id ASC`;
    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${from}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT i.id, i.album_id, i.idx, i.filename, i.width, i.height,
                a.rel_path AS album_path, a.title AS album_title, a.issue_number AS album_number, a.group_name AS album_group,
                a.model_id, m.name AS model_name, a.series_id, s.name AS series_name,
                ${curationExistsSql('image', 'i.id', 'like')} AS liked,
                ${curationExistsSql('image', 'i.id', 'mark')} AS marked,
                ${curationNoteSql('image', 'i.id', 'mark')} AS mark_note
         ${from}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);
    return {
      items: rows.map((r) => this.#formatImageRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getImage(id) {
    const row = this.db
      .prepare(
        `SELECT i.id, i.album_id, i.idx, i.filename, i.width, i.height,
                a.rel_path AS album_path, a.title AS album_title, a.issue_number AS album_number, a.group_name AS album_group,
                a.model_id, m.name AS model_name, a.series_id, s.name AS series_name,
                ${curationExistsSql('image', 'i.id', 'like')} AS liked,
                ${curationExistsSql('image', 'i.id', 'mark')} AS marked,
                ${curationNoteSql('image', 'i.id', 'mark')} AS mark_note
         FROM images i
         JOIN albums a ON a.id = i.album_id
         JOIN series s ON s.id = a.series_id
         JOIN models m ON m.id = a.model_id
         WHERE i.id = ? AND a.present = 1 AND s.enabled = 1`,
      )
      .get(id);
    return row ? this.#formatImageRow(row) : null;
  }

  // ── Curations (All 5 Layers) ─────────────────────────────────────────────

  entityExists(entityType, entityId) {
    if (entityType === 'series')
      return !!this.db
        .prepare('SELECT 1 FROM series WHERE id = ?')
        .get(entityId);
    if (entityType === 'model')
      return !!this.db
        .prepare('SELECT 1 FROM models WHERE id = ?')
        .get(entityId);
    if (entityType === 'album')
      return !!this.db
        .prepare('SELECT 1 FROM albums WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'video')
      return !!this.db
        .prepare('SELECT 1 FROM videos WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'image')
      return !!this.db
        .prepare(
          'SELECT 1 FROM images i JOIN albums a ON a.id = i.album_id WHERE i.id = ? AND a.present = 1',
        )
        .get(entityId);
    if (entityType === 'title')
      return !!this.db
        .prepare('SELECT 1 FROM media_titles WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'media_item')
      return !!this.db
        .prepare('SELECT 1 FROM media_items WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'timeline_event')
      return !!this.db
        .prepare('SELECT 1 FROM timeline_events WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'timeline_asset')
      return !!this.db
        .prepare('SELECT 1 FROM timeline_assets WHERE id = ? AND present = 1')
        .get(entityId);
    if (entityType === 'book')
      return !!this.db
        .prepare('SELECT 1 FROM books WHERE id = ? AND present = 1')
        .get(entityId);
    return false;
  }

  // ── Timeline Events & Assets (Contract C) ────────────────────────────────

  #formatTimelineEventRow(r) {
    return {
      id: r.id,
      series: r.series_id,
      seriesName: r.series_name || r.series_id,
      sourceDir: r.source_dir || '.',
      year: Number(r.year),
      eventDate: r.event_date || null,
      effectiveDate: r.effective_date,
      folderName: r.folder_name,
      title: r.title,
      relDir: r.rel_dir,
      coverAssetId: r.cover_asset_id || null,
      photoCount: Number(r.photo_count || 0),
      liveCount: Number(r.live_count || 0),
      videoCount: Number(r.video_count || 0),
      rawCount: Number(r.raw_count || 0),
      rawOnlyCount: Number(r.raw_only_count || 0),
      assetCount: Number(r.asset_count || 0),
      sizeBytes: Number(r.size_bytes || 0),
      latestMtimeMs: Number(r.latest_mtime_ms || 0),
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
    };
  }

  #formatTimelineAssetRow(r) {
    let streams = null;
    if (r.streams_json) {
      try {
        streams = JSON.parse(r.streams_json);
      } catch {
        streams = null;
      }
    }
    return {
      id: r.id,
      series: r.series_id,
      seriesName: r.series_name || r.series_id,
      eventId: r.event_id,
      eventTitle: r.event_title || '',
      eventDate: r.event_date || null,
      effectiveDate: r.effective_date || null,
      year: Number(r.year),
      idx: Number(r.idx),
      kind: r.kind,
      filename: r.filename,
      stem: r.stem,
      relPath: r.rel_path,
      ext: r.ext || '',
      width: r.width ?? null,
      height: r.height ?? null,
      durationSec: r.duration_sec ?? null,
      sizeBytes: Number(r.size_bytes || 0),
      totalBytes: Number(r.total_bytes || 0),
      mtimeMs: Number(r.mtime_ms || 0),
      capturedAt: Number(r.captured_at || 0),
      hasLiveVideo: !!r.live_video_rel_path,
      liveVideoRelPath: r.live_video_rel_path || null,
      liveVideoSizeBytes: Number(r.live_video_size_bytes || 0),
      hasRaw: !!r.raw_rel_path,
      rawRelPath: r.raw_rel_path || null,
      rawFormat: r.raw_format || null,
      rawSizeBytes: Number(r.raw_size_bytes || 0),
      xmpRelPath: r.xmp_rel_path || null,
      videoCodec: r.video_codec || null,
      videoProfile: r.video_profile || null,
      videoTag: r.video_tag || null,
      audioCodec: r.audio_codec || null,
      audioChannels: r.audio_channels ?? null,
      bitrate: r.bitrate ?? null,
      streams,
      probedAt: r.probed_at ?? null,
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
    };
  }

  getTimelineAssetCache(seriesId) {
    const map = new Map();
    const rows = this.db
      .prepare(
        `SELECT rel_path, size_bytes, mtime_ms, width, height, captured_at
         FROM timeline_assets
         WHERE series_id = ?`,
      )
      .all(seriesId);
    for (const r of rows) {
      map.set(r.rel_path, {
        sizeBytes: Number(r.size_bytes || 0),
        mtimeMs: Number(r.mtime_ms || 0),
        width: r.width ?? null,
        height: r.height ?? null,
        capturedAt: Number(r.captured_at || 0) || null,
      });
    }
    return map;
  }

  getTimelineYears(seriesId) {
    const series = seriesId ? this.getSeries(seriesId) : null;
    if (seriesId && (!series || !series.enabled)) return null;
    const scopeWhere = seriesId
      ? 'e.present = 1 AND e.series_id = ?'
      : 'e.present = 1 AND s.enabled = 1';
    const scopeParams = seriesId ? [seriesId] : [];
    const rows = this.db
      .prepare(
        `SELECT e.year,
                COUNT(*) AS events,
                COALESCE(SUM(e.asset_count), 0) AS assets,
                COALESCE(SUM(e.photo_count), 0) AS photos,
                COALESCE(SUM(e.live_count), 0) AS live_photos,
                COALESCE(SUM(e.video_count), 0) AS videos,
                COALESCE(SUM(e.raw_count), 0) AS raws,
                COALESCE(SUM(e.raw_only_count), 0) AS raw_only,
                COALESCE(SUM(e.size_bytes), 0) AS size_bytes,
                MIN(e.effective_date) AS first_date,
                MAX(e.effective_date) AS last_date
         FROM timeline_events e
         JOIN series s ON s.id = e.series_id
         WHERE ${scopeWhere}
         GROUP BY e.year
         ORDER BY e.year DESC`,
      )
      .all(...scopeParams);

    const coverStmt = seriesId
      ? this.db.prepare(
          `SELECT cover_asset_id FROM timeline_events
           WHERE series_id = ? AND year = ? AND present = 1 AND cover_asset_id IS NOT NULL
           ORDER BY effective_date DESC, sort_key DESC
           LIMIT 1`,
        )
      : this.db.prepare(
          `SELECT e.cover_asset_id FROM timeline_events e
           JOIN series s ON s.id = e.series_id
           WHERE e.year = ? AND e.present = 1 AND s.enabled = 1 AND e.cover_asset_id IS NOT NULL
           ORDER BY e.effective_date DESC, e.sort_key DESC
           LIMIT 1`,
        );

    const totals = {
      years: rows.length,
      events: 0,
      assets: 0,
      photos: 0,
      livePhotos: 0,
      videos: 0,
      raws: 0,
      rawOnly: 0,
      sizeBytes: 0,
    };

    const years = rows.map((r) => {
      const y = Number(r.year);
      const cover = seriesId ? coverStmt.get(seriesId, y) : coverStmt.get(y);
      const entry = {
        year: y,
        events: Number(r.events),
        assets: Number(r.assets),
        photos: Number(r.photos),
        livePhotos: Number(r.live_photos),
        videos: Number(r.videos),
        raws: Number(r.raws),
        rawOnly: Number(r.raw_only),
        sizeBytes: Number(r.size_bytes),
        coverAssetId: cover?.cover_asset_id || null,
        firstDate: r.first_date || null,
        lastDate: r.last_date || null,
      };
      totals.events += entry.events;
      totals.assets += entry.assets;
      totals.photos += entry.photos;
      totals.livePhotos += entry.livePhotos;
      totals.videos += entry.videos;
      totals.raws += entry.raws;
      totals.rawOnly += entry.rawOnly;
      totals.sizeBytes += entry.sizeBytes;
      return entry;
    });

    return { series, totals, years };
  }

  listTimelineEvents({
    seriesId = null,
    excludeSeriesIds = [],
    year = null,
    q = '',
    hasRaw = false,
    hasLive = false,
    hasVideo = false,
    rawOnly = false,
    liked = false,
    marked = false,
    sort = 'date',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['e.present = 1', 's.enabled = 1'];
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    if (seriesId) {
      where.push('e.series_id = ?');
      params.push(seriesId);
    }
    if (exclIds.length) {
      where.push(`e.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (year !== null && year !== undefined && year !== '') {
      const y = Number(year);
      if (Number.isInteger(y)) {
        where.push('e.year = ?');
        params.push(y);
      }
    }
    if (hasRaw) where.push('e.raw_count > 0');
    if (hasLive) where.push('e.live_count > 0');
    if (hasVideo) where.push('e.video_count > 0');
    if (rawOnly) where.push('e.raw_only_count > 0');
    if (liked) where.push(curationExistsSql('timeline_event', 'e.id', 'like'));
    if (marked) where.push(curationExistsSql('timeline_event', 'e.id', 'mark'));

    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'e.title',
            'e.folder_name',
            'e.effective_date',
            'CAST(e.year AS TEXT)',
          ],
          tokens,
          params,
        ),
      );
    }

    const from = `
      FROM timeline_events e
      JOIN series s ON s.id = e.series_id
      WHERE ${where.join(' AND ')}
    `;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'oldest'
        ? `e.effective_date ${dir('ASC')}, e.sort_key ASC, e.id ASC`
        : sort === 'assets'
          ? `e.asset_count ${dir('DESC')}, e.effective_date DESC, e.id ASC`
          : sort === 'size'
            ? `e.size_bytes ${dir('DESC')}, e.effective_date DESC, e.id ASC`
            : sort === 'title'
              ? `e.sort_key ${dir('ASC')}, e.id ASC`
              : `e.effective_date ${dir('DESC')}, e.sort_key DESC, e.id ASC`;

    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${from}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT e.*, s.name AS series_name,
                ${curationExistsSql('timeline_event', 'e.id', 'like')} AS liked,
                ${curationExistsSql('timeline_event', 'e.id', 'mark')} AS marked,
                ${curationNoteSql('timeline_event', 'e.id', 'mark')} AS mark_note
         ${from}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    return {
      items: rows.map((r) => this.#formatTimelineEventRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getTimelineEvent(eventId) {
    const row = this.db
      .prepare(
        `SELECT e.*, s.name AS series_name,
                ${curationExistsSql('timeline_event', 'e.id', 'like')} AS liked,
                ${curationExistsSql('timeline_event', 'e.id', 'mark')} AS marked,
                ${curationNoteSql('timeline_event', 'e.id', 'mark')} AS mark_note
         FROM timeline_events e
         JOIN series s ON s.id = e.series_id
         WHERE e.id = ? AND e.present = 1 AND s.enabled = 1`,
      )
      .get(eventId);
    if (!row) return null;
    const series = this.getSeries(row.series_id);
    const ordered = this.db
      .prepare(
        `SELECT id, title, effective_date, year
         FROM timeline_events
         WHERE series_id = ? AND present = 1
         ORDER BY effective_date DESC, sort_key DESC, id ASC`,
      )
      .all(row.series_id);
    const idx = ordered.findIndex((o) => o.id === row.id);
    const prevRow = idx > 0 ? ordered[idx - 1] : null;
    const nextRow =
      idx >= 0 && idx + 1 < ordered.length ? ordered[idx + 1] : null;
    const pickAdj = (adj) =>
      adj
        ? {
            id: adj.id,
            title: adj.title,
            effectiveDate: adj.effective_date,
            year: Number(adj.year),
          }
        : null;
    return {
      event: this.#formatTimelineEventRow(row),
      series,
      prevEvent: pickAdj(prevRow),
      nextEvent: pickAdj(nextRow),
    };
  }

  listTimelineAssets({
    seriesId = null,
    excludeSeriesIds = [],
    eventId = null,
    year = null,
    q = '',
    kind = 'all',
    hasRaw = false,
    hasLive = false,
    liked = false,
    marked = false,
    sort = null,
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['a.present = 1', 'e.present = 1', 's.enabled = 1'];
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    if (seriesId) {
      where.push('a.series_id = ?');
      params.push(seriesId);
    }
    if (exclIds.length) {
      where.push(`a.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (eventId) {
      where.push('a.event_id = ?');
      params.push(eventId);
    }
    if (year !== null && year !== undefined && year !== '') {
      const y = Number(year);
      if (Number.isInteger(y)) {
        where.push('a.year = ?');
        params.push(y);
      }
    }
    if (kind === 'photos') {
      where.push("a.kind IN ('photo', 'live_photo', 'raw_photo')");
    } else if (
      kind === 'photo' ||
      kind === 'live_photo' ||
      kind === 'raw_photo' ||
      kind === 'video'
    ) {
      where.push('a.kind = ?');
      params.push(kind);
    }
    if (hasRaw) where.push('a.raw_rel_path IS NOT NULL');
    if (hasLive) where.push("a.kind = 'live_photo'");
    if (liked) where.push(curationExistsSql('timeline_asset', 'a.id', 'like'));
    if (marked) where.push(curationExistsSql('timeline_asset', 'a.id', 'mark'));

    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'a.filename',
            'e.title',
            'e.folder_name',
            'e.effective_date',
            'CAST(a.year AS TEXT)',
          ],
          tokens,
          params,
        ),
      );
    }

    const from = `
      FROM timeline_assets a
      JOIN timeline_events e ON e.id = a.event_id
      JOIN series s ON s.id = a.series_id
      WHERE ${where.join(' AND ')}
    `;
    const effectiveSort = sort || (eventId ? 'idx' : 'date');
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      effectiveSort === 'idx'
        ? `a.idx ${dir('ASC')}, a.id ASC`
        : effectiveSort === 'oldest'
          ? `e.effective_date ${dir('ASC')}, a.captured_at ASC, a.idx ASC, a.id ASC`
          : effectiveSort === 'name'
            ? `a.filename COLLATE NOCASE ${dir('ASC')}, a.id ASC`
            : effectiveSort === 'size'
              ? `a.total_bytes ${dir('DESC')}, a.id ASC`
              : `e.effective_date ${dir('DESC')}, a.captured_at DESC, a.idx ASC, a.id ASC`;

    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${from}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT a.*, s.name AS series_name,
                e.title AS event_title, e.event_date, e.effective_date,
                ${curationExistsSql('timeline_asset', 'a.id', 'like')} AS liked,
                ${curationExistsSql('timeline_asset', 'a.id', 'mark')} AS marked,
                ${curationNoteSql('timeline_asset', 'a.id', 'mark')} AS mark_note
         ${from}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    return {
      items: rows.map((r) => this.#formatTimelineAssetRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getTimelineAsset(assetId) {
    const row = this.db
      .prepare(
        `SELECT a.*, s.name AS series_name,
                e.title AS event_title, e.event_date, e.effective_date,
                ${curationExistsSql('timeline_asset', 'a.id', 'like')} AS liked,
                ${curationExistsSql('timeline_asset', 'a.id', 'mark')} AS marked,
                ${curationNoteSql('timeline_asset', 'a.id', 'mark')} AS mark_note
         FROM timeline_assets a
         JOIN timeline_events e ON e.id = a.event_id
         JOIN series s ON s.id = a.series_id
         WHERE a.id = ? AND a.present = 1 AND e.present = 1 AND s.enabled = 1`,
      )
      .get(assetId);
    return row ? this.#formatTimelineAssetRow(row) : null;
  }

  updateTimelineAssetDimensions(assetId, width, height) {
    if (!(width > 0 && height > 0)) return;
    this.db
      .prepare(
        'UPDATE timeline_assets SET width = ?, height = ?, updated_at = ? WHERE id = ?',
      )
      .run(Math.trunc(width), Math.trunc(height), Date.now(), assetId);
  }

  updateTimelineAssetProbe(assetId, probe) {
    const video = probe?.video || null;
    const primaryAudio = probe?.audioTracks?.[0] || null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE timeline_assets SET
           width = COALESCE(?, width),
           height = COALESCE(?, height),
           duration_sec = COALESCE(?, duration_sec),
           video_codec = COALESCE(?, video_codec),
           video_profile = ?,
           video_tag = ?,
           audio_codec = COALESCE(?, audio_codec),
           audio_channels = ?,
           bitrate = ?,
           streams_json = ?,
           probed_at = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        video?.width || null,
        video?.height || null,
        probe?.durationSec ? Math.round(probe.durationSec) : null,
        video?.codec || null,
        video?.profile || null,
        video?.tag || null,
        primaryAudio?.codec || null,
        primaryAudio?.channels || null,
        probe?.bitrate || null,
        JSON.stringify(probe),
        now,
        now,
        assetId,
      );
  }

  // ── Cinema Titles, Seasons, Items, Metadata & Artwork ───────────────────

  #loadArtworkMap(entityType, entityIds) {
    const map = new Map();
    if (!entityIds.length) return map;
    const rows = this.db
      .prepare(
        `SELECT id, entity_id, role, source, cache_key, mtime_ms
         FROM media_artworks
         WHERE entity_type = ? AND entity_id IN (${sqlPlaceholders(entityIds)})`,
      )
      .all(entityType, ...entityIds);
    const sourceRank = (s) => (s === 'tmdb' ? 0 : s === 'local' ? 1 : 2);
    for (const r of rows) {
      let bucket = map.get(r.entity_id);
      if (!bucket) {
        bucket = {};
        map.set(r.entity_id, bucket);
      }
      const role = r.role === 'landscape' ? 'backdrop' : r.role;
      const version = r.cache_key
        ? encodeURIComponent(String(r.cache_key).replace(/^.*\//, ''))
        : Math.floor(Number(r.mtime_ms || 0));
      const candidate = {
        id: r.id,
        source: r.source,
        role: r.role,
        url: `/api/cinema/artwork/${encodeURIComponent(r.id)}?v=${version}`,
        rank: sourceRank(r.source) * 10 + (r.role === 'landscape' ? 1 : 0),
      };
      if (!bucket[role] || candidate.rank < bucket[role].rank) {
        bucket[role] = candidate;
      }
    }
    return map;
  }

  #formatCinemaTitleRow(row, artMap = null, includeCandidates = false) {
    const parseJson = (raw, fallback) => {
      if (!raw) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    };
    const parseArray = (raw) => {
      const v = parseJson(raw, []);
      return Array.isArray(v) ? v : [];
    };
    const containers = parseArray(row.containers_json);
    const subtitleLangs = parseArray(row.subtitle_langs_json);
    const genres = parseArray(row.genres_json);
    const directors = parseArray(row.directors_json);
    const cast = parseArray(row.cast_json);
    const candidates = parseArray(row.candidates_json);
    const art = artMap?.get(row.id) || {};
    return {
      id: row.id,
      series: row.series_id,
      seriesName: row.series_name || row.series_id,
      domain: row.series_domain || 'cinema',
      uiPreset: row.ui_preset || 'movie',
      kind: row.kind,
      group: row.group_name,
      relDir: row.rel_dir,
      rawName: row.raw_name,
      title: row.title,
      originalTitle: row.original_title || '',
      initialLetter: row.initial_letter || '',
      year: row.year ?? null,
      resolution: row.resolution || null,
      hdrTag: row.hdr_tag || null,
      primaryContainer: row.primary_container || '',
      containers,
      videoCodecTag: row.video_codec_tag || null,
      audioTag: row.audio_tag || null,
      hasSubtitles: !!row.has_subtitles,
      subtitleCount: Number(row.subtitle_count || 0),
      subtitleLangs,
      hasBilingualSub: !!row.has_bilingual_sub,
      webPlayable: !!row.web_playable,
      seasonCount: Number(row.season_count || 0),
      itemCount: Number(row.item_count || 0),
      sizeBytes: Number(row.size_bytes || 0),
      latestMtimeMs: Number(row.latest_mtime_ms || 0),
      overview: row.overview || '',
      tagline: row.tagline || '',
      rating: row.rating ?? null,
      voteCount: row.vote_count ?? null,
      runtimeMin: row.runtime_min ?? null,
      releaseDate: row.release_date || null,
      originalLang: row.original_lang || null,
      genres,
      directors,
      cast,
      collectionId: row.collection_id ?? null,
      collectionName: row.collection_name || null,
      tmdbId: row.tmdb_id ?? null,
      tmdbMediaType: row.tmdb_media_type || null,
      imdbId: row.imdb_id || null,
      posterPath: row.poster_path || null,
      backdropPath: row.backdrop_path || null,
      posterUrl: art.poster?.url || null,
      backdropUrl: art.backdrop?.url || null,
      posterSource: art.poster?.source || null,
      matchStatus: row.match_status || 'pending',
      matchScore: row.match_score ?? null,
      matchReason: parseJson(row.match_reason, null),
      metadataSource: row.metadata_source || 'folder',
      metadataLocked: !!row.metadata_locked,
      metadataFetchedAt: row.metadata_fetched_at ?? null,
      metadataExpiresAt: row.metadata_expires_at ?? null,
      candidatesCount: candidates.length,
      ...(includeCandidates ? { candidates } : {}),
      liked: !!row.liked,
      marked: !!row.marked,
      ...(row.mark_note !== undefined
        ? { markNote: row.mark_note ?? null }
        : {}),
    };
  }

  #formatCinemaItemRow(
    row,
    subtitles = [],
    progress = null,
    artMap = null,
    attachments = [],
  ) {
    let streams = null;
    if (row.streams_json) {
      try {
        streams = JSON.parse(row.streams_json);
      } catch {
        streams = null;
      }
    }
    const art = artMap?.get(row.id) || {};
    return {
      id: row.id,
      series: row.series_id,
      seriesName: row.series_name || row.series_id,
      domain: row.series_domain || 'cinema',
      titleId: row.title_id,
      titleName: row.title_name || '',
      seasonId: row.season_id || null,
      seasonNumber: row.season_number ?? null,
      episodeNumber: row.episode_number ?? null,
      partIndex: Number(row.part_index || 0),
      filename: row.filename,
      title: row.title,
      episodeName: row.episode_name || '',
      episodeOverview: row.episode_overview || '',
      stillUrl: art.still?.url || null,
      voteAverage: row.vote_average ?? null,
      runtimeMin: row.runtime_min ?? null,
      airDate: row.air_date || null,
      relPath: row.rel_path,
      container: row.container || '',
      resolution: row.resolution || null,
      hdrTag: row.hdr_tag || null,
      videoCodec: row.video_codec || null,
      videoProfile: row.video_profile || null,
      videoTag: row.video_tag || null,
      audioCodec: row.audio_codec || null,
      audioChannels: row.audio_channels ?? null,
      bitrate: row.bitrate ?? null,
      width: row.width ?? null,
      height: row.height ?? null,
      durationSec: row.duration_sec ?? null,
      probedAt: row.probed_at ?? null,
      streams,
      webPlayable: !!row.web_playable,
      subtitleCount: Number(row.subtitle_count || 0),
      subtitles,
      attachments,
      progress,
      sizeBytes: Number(row.size_bytes || 0),
      mtimeMs: Number(row.mtime_ms || 0),
      liked: !!row.liked,
      marked: !!row.marked,
      ...(row.mark_note !== undefined
        ? { markNote: row.mark_note ?? null }
        : {}),
    };
  }

  #formatMediaAttachmentRow(r) {
    return {
      id: r.id,
      seriesId: r.series_id,
      titleId: r.title_id,
      seasonId: r.season_id || null,
      itemId: r.item_id || null,
      filename: r.filename,
      ext: r.ext || '',
      kind: r.kind,
      relPath: r.rel_path,
      sizeBytes: Number(r.size_bytes || 0),
      mtimeMs: Number(r.mtime_ms || 0),
      url: `/api/cinema/attachments/${encodeURIComponent(r.id)}?v=${Math.floor(Number(r.mtime_ms || 0))}`,
      downloadUrl: `/api/cinema/attachments/${encodeURIComponent(r.id)}?download=1`,
    };
  }

  getCinemaFacets(
    seriesId = null,
    { excludeSeriesIds = [], domain = null } = {},
  ) {
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const where = ['t.present = 1'];
    const scopeParams = [];
    if (seriesId) {
      where.push('t.series_id = ?');
      scopeParams.push(seriesId);
    } else {
      where.push('s.enabled = 1');
    }
    if (domain && VALID_DOMAINS.includes(domain)) {
      where.push('s.domain = ?');
      scopeParams.push(domain);
    }
    if (exclIds.length) {
      where.push(`t.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      scopeParams.push(...exclIds);
    }
    const scopeWhere = where.join(' AND ');
    const fromClause =
      'FROM media_titles t JOIN series s ON s.id = t.series_id';

    const resolutions = {};
    for (const r of this.db
      .prepare(
        `SELECT COALESCE(t.resolution, 'unknown') AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} GROUP BY k`,
      )
      .all(...scopeParams)) {
      resolutions[r.k] = Number(r.c);
    }

    const containers = {};
    for (const r of this.db
      .prepare(
        `SELECT LOWER(t.primary_container) AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} AND t.primary_container != '' GROUP BY k`,
      )
      .all(...scopeParams)) {
      containers[r.k] = Number(r.c);
    }

    const kinds = {};
    for (const r of this.db
      .prepare(
        `SELECT t.kind AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} GROUP BY k`,
      )
      .all(...scopeParams)) {
      kinds[r.k] = Number(r.c);
    }

    const hdrTags = {};
    for (const r of this.db
      .prepare(
        `SELECT t.hdr_tag AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} AND t.hdr_tag IS NOT NULL GROUP BY k`,
      )
      .all(...scopeParams)) {
      hdrTags[r.k] = Number(r.c);
    }

    const groups = {};
    for (const r of this.db
      .prepare(
        `SELECT t.group_name AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} GROUP BY k`,
      )
      .all(...scopeParams)) {
      groups[r.k] = Number(r.c);
    }

    const matchStatuses = {};
    for (const r of this.db
      .prepare(
        `SELECT COALESCE(t.match_status, 'pending') AS k, COUNT(*) AS c ${fromClause} WHERE ${scopeWhere} GROUP BY k`,
      )
      .all(...scopeParams)) {
      matchStatuses[r.k] = Number(r.c);
    }

    const withPoster = Number(
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT t.id) AS c ${fromClause}
           JOIN media_artworks a ON a.entity_type = 'title' AND a.entity_id = t.id AND a.role = 'poster'
           WHERE ${scopeWhere}`,
        )
        .get(...scopeParams).c || 0,
    );

    const agg = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                MIN(t.year) AS min_year,
                MAX(t.year) AS max_year,
                COALESCE(SUM(t.has_subtitles), 0) AS with_subtitles,
                COALESCE(SUM(t.has_bilingual_sub), 0) AS bilingual_subtitles,
                COALESCE(SUM(t.web_playable), 0) AS direct_playable,
                COALESCE(SUM(CASE WHEN t.hdr_tag IS NOT NULL THEN 1 ELSE 0 END), 0) AS hdr_count
         ${fromClause} WHERE ${scopeWhere}`,
      )
      .get(...scopeParams);

    return {
      total: Number(agg.total || 0),
      resolutions,
      containers,
      kinds,
      hdrTags,
      groups,
      matchStatuses,
      withPoster,
      yearRange:
        agg.min_year !== null && agg.max_year !== null
          ? { min: Number(agg.min_year), max: Number(agg.max_year) }
          : null,
      withSubtitles: Number(agg.with_subtitles || 0),
      bilingualSubtitles: Number(agg.bilingual_subtitles || 0),
      directPlayable: Number(agg.direct_playable || 0),
      hdrCount: Number(agg.hdr_count || 0),
    };
  }

  listCinemaTitles({
    seriesId = null,
    domain = null,
    excludeSeriesIds = [],
    q = '',
    kind = null,
    kinds = null,
    group = null,
    groups = null,
    resolution = null,
    resolutions = null,
    container = null,
    containers = null,
    hdr = null,
    subtitles = null,
    playable = null,
    matchStatus = null,
    minYear = null,
    maxYear = null,
    minItems = null,
    maxItems = null,
    letter = null,
    liked = false,
    marked = false,
    sort = 'title',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
    includeFacets = false,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const where = ['t.present = 1'];
    const params = [];
    const exclIds = normalizeExcludeIds(excludeSeriesIds);

    if (seriesId) {
      where.push('t.series_id = ?');
      params.push(seriesId);
    } else {
      where.push('s.enabled = 1');
    }
    if (domain && VALID_DOMAINS.includes(domain)) {
      where.push('s.domain = ?');
      params.push(domain);
    }
    if (exclIds.length) {
      where.push(`t.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }

    const kindList = normalizeFilterList(kinds, kind);
    if (kindList.length) {
      where.push(`t.kind IN (${sqlPlaceholders(kindList)})`);
      params.push(...kindList);
    }

    const groupList = normalizeFilterList(groups, group);
    if (groupList.length) {
      where.push(`t.group_name IN (${sqlPlaceholders(groupList)})`);
      params.push(...groupList);
    }

    const resList = normalizeFilterList(resolutions, resolution);
    if (resList.length) {
      const hasUnknown = resList.includes('unknown');
      const known = resList.filter((r) => r !== 'unknown');
      const parts = [];
      if (known.length) {
        parts.push(`t.resolution IN (${sqlPlaceholders(known)})`);
        params.push(...known);
      }
      if (hasUnknown) parts.push('t.resolution IS NULL');
      if (parts.length) where.push(`(${parts.join(' OR ')})`);
    }

    const contList = normalizeFilterList(containers, container).map((c) =>
      c.toLowerCase(),
    );
    if (contList.length) {
      const parts = contList.map(
        () =>
          '(LOWER(t.primary_container) = ? OR LOWER(t.containers_json) LIKE ?)',
      );
      for (const c of contList) {
        params.push(c, `%"${escapeLike(c)}"%`);
      }
      where.push(`(${parts.join(' OR ')})`);
    }

    if (hdr && hdr !== 'all') {
      if (hdr === 'any' || hdr === 'hdr') where.push('t.hdr_tag IS NOT NULL');
      else if (hdr === 'sdr') where.push('t.hdr_tag IS NULL');
      else {
        where.push('t.hdr_tag = ?');
        params.push(hdr);
      }
    }

    if (subtitles === 'with') where.push('t.has_subtitles = 1');
    else if (subtitles === 'without') where.push('t.has_subtitles = 0');
    else if (subtitles === 'bilingual') where.push('t.has_bilingual_sub = 1');

    if (playable === 'direct') where.push('t.web_playable = 1');
    else if (playable === 'external') where.push('t.web_playable = 0');

    if (matchStatus && matchStatus !== 'all') {
      if (matchStatus === 'matched') {
        where.push("t.match_status IN ('matched', 'manual')");
      } else if (VALID_MATCH_STATUSES.includes(matchStatus)) {
        where.push('t.match_status = ?');
        params.push(matchStatus);
      }
    }

    const minY =
      minYear !== null && minYear !== undefined && minYear !== ''
        ? Number(minYear)
        : null;
    const maxY =
      maxYear !== null && maxYear !== undefined && maxYear !== ''
        ? Number(maxYear)
        : null;
    if (minY !== null && Number.isFinite(minY)) {
      where.push('t.year IS NOT NULL AND t.year >= ?');
      params.push(Math.trunc(minY));
    }
    if (maxY !== null && Number.isFinite(maxY)) {
      where.push('t.year IS NOT NULL AND t.year <= ?');
      params.push(Math.trunc(maxY));
    }

    const minI =
      minItems !== null && minItems !== undefined && minItems !== ''
        ? Number(minItems)
        : null;
    const maxI =
      maxItems !== null && maxItems !== undefined && maxItems !== ''
        ? Number(maxItems)
        : null;
    if (minI !== null && Number.isFinite(minI) && minI >= 0) {
      where.push('t.item_count >= ?');
      params.push(Math.trunc(minI));
    }
    if (maxI !== null && Number.isFinite(maxI) && maxI >= 0) {
      where.push('t.item_count <= ?');
      params.push(Math.trunc(maxI));
    }

    if (letter && letter !== 'all') {
      const upper = String(letter).toUpperCase();
      if (upper === '#') {
        where.push("t.initial_letter = '#'");
      } else if (/^[A-Z]$/.test(upper)) {
        where.push('t.initial_letter = ?');
        params.push(upper);
      }
    }

    if (liked) where.push(curationExistsSql('title', 't.id', 'like'));
    if (marked) where.push(curationExistsSql('title', 't.id', 'mark'));

    const tokens = queryTokens(q);
    if (tokens.length) {
      for (const token of tokens) {
        const pattern = `%${escapeLike(token)}%`;
        where.push(
          `(t.title LIKE ? ESCAPE '\\' OR t.original_title LIKE ? ESCAPE '\\' OR t.raw_name LIKE ? ESCAPE '\\' OR COALESCE(t.collection_name, '') LIKE ? ESCAPE '\\' OR COALESCE(t.genres_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.directors_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.cast_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.overview, '') LIKE ? ESCAPE '\\' OR CAST(COALESCE(t.year, '') AS TEXT) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM media_items mi WHERE mi.title_id = t.id AND mi.present = 1 AND (mi.filename LIKE ? ESCAPE '\\' OR mi.title LIKE ? ESCAPE '\\' OR mi.episode_name LIKE ? ESCAPE '\\')))`,
        );
        params.push(
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
        );
      }
    }

    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    let orderBy;
    switch (sort) {
      case 'year':
        orderBy = `(t.year IS NULL) ASC, t.year ${dir('DESC')}, t.sort_key ASC, t.id ASC`;
        break;
      case 'rating':
        orderBy = `(t.rating IS NULL) ASC, t.rating ${dir('DESC')}, COALESCE(t.vote_count, 0) DESC, t.sort_key ASC, t.id ASC`;
        break;
      case 'size':
        orderBy = `t.size_bytes ${dir('DESC')}, t.sort_key ASC, t.id ASC`;
        break;
      case 'items':
        orderBy = `t.item_count ${dir('DESC')}, t.sort_key ASC, t.id ASC`;
        break;
      case 'seasons':
        orderBy = `t.season_count ${dir('DESC')}, t.item_count ${dir('DESC')}, t.sort_key ASC, t.id ASC`;
        break;
      case 'added':
        orderBy = `t.latest_mtime_ms ${dir('DESC')}, t.sort_key ASC, t.id ASC`;
        break;
      default:
        orderBy = `t.sort_key ${dir('ASC')}, t.id ASC`;
        break;
    }

    const fromSql = 'FROM media_titles t JOIN series s ON s.id = t.series_id';
    const whereSql = where.join(' AND ');
    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${fromSql} WHERE ${whereSql}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT t.*, s.name AS series_name, s.domain AS series_domain, s.ui_preset,
                ${curationExistsSql('title', 't.id', 'like')} AS liked,
                ${curationExistsSql('title', 't.id', 'mark')} AS marked,
                ${curationNoteSql('title', 't.id', 'mark')} AS mark_note
         ${fromSql}
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);
    const artMap = this.#loadArtworkMap(
      'title',
      rows.map((r) => r.id),
    );
    const attCounts = new Map();
    if (rows.length) {
      const ids = rows.map((r) => r.id);
      for (const ac of this.db
        .prepare(
          `SELECT title_id, COUNT(*) AS c FROM media_attachments WHERE title_id IN (${sqlPlaceholders(ids)}) GROUP BY title_id`,
        )
        .all(...ids)) {
        attCounts.set(ac.title_id, Number(ac.c || 0));
      }
    }

    return {
      items: rows.map((r) => ({
        ...this.#formatCinemaTitleRow(r, artMap),
        attachmentCount: attCounts.get(r.id) || 0,
      })),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
      ...(includeFacets
        ? {
            facets: this.getCinemaFacets(seriesId, {
              excludeSeriesIds: exclIds,
              domain,
            }),
          }
        : {}),
    };
  }

  getCinemaTitle(titleId) {
    const row = this.db
      .prepare(
        `SELECT t.*, s.name AS series_name, s.domain AS series_domain, s.ui_preset,
                ${curationExistsSql('title', 't.id', 'like')} AS liked,
                ${curationExistsSql('title', 't.id', 'mark')} AS marked,
                ${curationNoteSql('title', 't.id', 'mark')} AS mark_note
         FROM media_titles t
         JOIN series s ON s.id = t.series_id
         WHERE t.id = ? AND t.present = 1`,
      )
      .get(titleId);
    if (!row) return null;

    const series = this.getSeries(row.series_id);
    const seasonRows = this.db
      .prepare(
        `SELECT * FROM media_seasons
         WHERE title_id = ? AND present = 1
         ORDER BY (season_number = 0) ASC, season_number ASC`,
      )
      .all(titleId);
    const seasonArtMap = this.#loadArtworkMap(
      'season',
      seasonRows.map((s) => s.id),
    );
    const seasons = seasonRows.map((s) => ({
      id: s.id,
      titleId: s.title_id,
      seasonNumber: Number(s.season_number),
      name: s.name,
      title: s.title,
      overview: s.overview || '',
      airDate: s.air_date || null,
      posterUrl: seasonArtMap.get(s.id)?.poster?.url || null,
      relDir: s.rel_dir,
      itemCount: Number(s.item_count || 0),
      sizeBytes: Number(s.size_bytes || 0),
    }));

    const subRows = this.db
      .prepare(
        `SELECT * FROM media_subtitles
         WHERE title_id = ?
         ORDER BY is_bilingual DESC, web_ready DESC, filename COLLATE NOCASE ASC`,
      )
      .all(titleId);
    const subsByItem = new Map();
    for (const sr of subRows) {
      const list = subsByItem.get(sr.item_id) || [];
      list.push({
        id: sr.id,
        itemId: sr.item_id,
        filename: sr.filename,
        relPath: sr.rel_path,
        format: sr.format,
        lang: sr.lang || '',
        isBilingual: !!sr.is_bilingual,
        webReady: !!sr.web_ready,
        sizeBytes: Number(sr.size_bytes || 0),
      });
      subsByItem.set(sr.item_id, list);
    }

    const attRows = this.db
      .prepare(
        `SELECT * FROM media_attachments
         WHERE title_id = ?
         ORDER BY filename COLLATE NOCASE ASC`,
      )
      .all(titleId);
    const allAttachments = attRows.map((ar) =>
      this.#formatMediaAttachmentRow(ar),
    );
    const attsByItem = new Map();
    for (const att of allAttachments) {
      if (att.itemId) {
        const list = attsByItem.get(att.itemId) || [];
        list.push(att);
        attsByItem.set(att.itemId, list);
      }
    }

    const itemRows = this.db
      .prepare(
        `SELECT mi.*, s.name AS series_name, s.domain AS series_domain, t.title AS title_name, ms.season_number,
                ${curationExistsSql('media_item', 'mi.id', 'like')} AS liked,
                ${curationExistsSql('media_item', 'mi.id', 'mark')} AS marked,
                ${curationNoteSql('media_item', 'mi.id', 'mark')} AS mark_note
         FROM media_items mi
         JOIN series s ON s.id = mi.series_id
         JOIN media_titles t ON t.id = mi.title_id
         LEFT JOIN media_seasons ms ON ms.id = mi.season_id
         WHERE mi.title_id = ? AND mi.present = 1
         ORDER BY (ms.season_number IS NULL) ASC, (ms.season_number = 0) ASC, ms.season_number ASC,
                  (mi.episode_number IS NULL) ASC, mi.episode_number ASC, mi.part_index ASC, mi.filename COLLATE NOCASE ASC`,
      )
      .all(titleId);

    const progressByItem = new Map();
    for (const pr of this.db
      .prepare('SELECT * FROM watch_progress WHERE title_id = ?')
      .all(titleId)) {
      progressByItem.set(pr.item_id, {
        positionSec: Number(pr.position_sec || 0),
        durationSec: Number(pr.duration_sec || 0),
        completed: !!pr.completed,
        updatedAt: Number(pr.updated_at || 0),
      });
    }

    const titleArtMap = this.#loadArtworkMap('title', [titleId]);
    const itemArtMap = this.#loadArtworkMap(
      'item',
      itemRows.map((ir) => ir.id),
    );

    return {
      title: {
        ...this.#formatCinemaTitleRow(row, titleArtMap, true),
        attachmentCount: allAttachments.length,
      },
      series,
      seasons,
      attachments: allAttachments,
      items: itemRows.map((ir) =>
        this.#formatCinemaItemRow(
          ir,
          subsByItem.get(ir.id) || [],
          progressByItem.get(ir.id) || null,
          itemArtMap,
          attsByItem.get(ir.id) || [],
        ),
      ),
    };
  }

  getCinemaItem(itemId) {
    const row = this.db
      .prepare(
        `SELECT mi.*, s.name AS series_name, s.domain AS series_domain, t.title AS title_name, ms.season_number,
                ${curationExistsSql('media_item', 'mi.id', 'like')} AS liked,
                ${curationExistsSql('media_item', 'mi.id', 'mark')} AS marked,
                ${curationNoteSql('media_item', 'mi.id', 'mark')} AS mark_note
         FROM media_items mi
         JOIN series s ON s.id = mi.series_id
         JOIN media_titles t ON t.id = mi.title_id
         LEFT JOIN media_seasons ms ON ms.id = mi.season_id
         WHERE mi.id = ? AND mi.present = 1`,
      )
      .get(itemId);
    if (!row) return null;
    const subRows = this.db
      .prepare(
        'SELECT * FROM media_subtitles WHERE item_id = ? ORDER BY filename COLLATE NOCASE ASC',
      )
      .all(itemId)
      .map((sr) => ({
        id: sr.id,
        itemId: sr.item_id,
        filename: sr.filename,
        relPath: sr.rel_path,
        format: sr.format,
        lang: sr.lang || '',
        isBilingual: !!sr.is_bilingual,
        webReady: !!sr.web_ready,
        sizeBytes: Number(sr.size_bytes || 0),
      }));
    const attRows = this.db
      .prepare(
        'SELECT * FROM media_attachments WHERE item_id = ? ORDER BY filename COLLATE NOCASE ASC',
      )
      .all(itemId)
      .map((ar) => this.#formatMediaAttachmentRow(ar));
    const pr = this.db
      .prepare('SELECT * FROM watch_progress WHERE item_id = ?')
      .get(itemId);
    const progress = pr
      ? {
          positionSec: Number(pr.position_sec || 0),
          durationSec: Number(pr.duration_sec || 0),
          completed: !!pr.completed,
          updatedAt: Number(pr.updated_at || 0),
        }
      : null;
    return this.#formatCinemaItemRow(row, subRows, progress, null, attRows);
  }

  getMediaAttachment(attId) {
    const row = this.db
      .prepare(
        `SELECT ma.*
         FROM media_attachments ma
         JOIN media_titles t ON t.id = ma.title_id
         WHERE ma.id = ? AND t.present = 1`,
      )
      .get(attId);
    return row ? this.#formatMediaAttachmentRow(row) : null;
  }

  listMediaItems({
    seriesId = null,
    domain = null,
    excludeSeriesIds = [],
    q = '',
    liked = false,
    marked = false,
    sort = 'name',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const where = ['mi.present = 1', 't.present = 1', 's.enabled = 1'];
    const params = [];
    if (seriesId) {
      where.push('mi.series_id = ?');
      params.push(seriesId);
    }
    if (domain && VALID_DOMAINS.includes(domain)) {
      where.push('s.domain = ?');
      params.push(domain);
    }
    if (exclIds.length) {
      where.push(`mi.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (liked) where.push(curationExistsSql('media_item', 'mi.id', 'like'));
    if (marked) where.push(curationExistsSql('media_item', 'mi.id', 'mark'));

    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'mi.title',
            'mi.episode_name',
            'mi.filename',
            't.title',
            't.original_title',
          ],
          tokens,
          params,
        ),
      );
    }

    const fromSql = `
      FROM media_items mi
      JOIN media_titles t ON t.id = mi.title_id
      JOIN series s ON s.id = mi.series_id
      LEFT JOIN media_seasons ms ON ms.id = mi.season_id
      WHERE ${where.join(' AND ')}
    `;
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const orderBy =
      sort === 'latest'
        ? `mi.mtime_ms ${dir('DESC')}, mi.id ASC`
        : `t.sort_key ${dir('ASC')}, (ms.season_number IS NULL) ASC, ms.season_number ASC, (mi.episode_number IS NULL) ASC, mi.episode_number ASC, mi.filename COLLATE NOCASE ASC`;

    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${fromSql}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT mi.*, s.name AS series_name, s.domain AS series_domain, t.title AS title_name, ms.season_number,
                wp.position_sec, wp.duration_sec AS wp_duration_sec, wp.completed, wp.updated_at AS wp_updated_at,
                ${curationExistsSql('media_item', 'mi.id', 'like')} AS liked,
                ${curationExistsSql('media_item', 'mi.id', 'mark')} AS marked,
                ${curationNoteSql('media_item', 'mi.id', 'mark')} AS mark_note
         ${fromSql.replace('WHERE ', 'LEFT JOIN watch_progress wp ON wp.item_id = mi.id WHERE ')}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    const titleArtMap = this.#loadArtworkMap('title', [
      ...new Set(rows.map((r) => r.title_id)),
    ]);
    const itemIds = rows.map((r) => r.id);
    const attsByItem = new Map();
    if (itemIds.length) {
      for (const ar of this.db
        .prepare(
          `SELECT * FROM media_attachments WHERE item_id IN (${sqlPlaceholders(itemIds)}) ORDER BY filename COLLATE NOCASE ASC`,
        )
        .all(...itemIds)) {
        const list = attsByItem.get(ar.item_id) || [];
        list.push(this.#formatMediaAttachmentRow(ar));
        attsByItem.set(ar.item_id, list);
      }
    }
    return {
      items: rows.map((r) => {
        const progress =
          r.position_sec !== null && r.position_sec !== undefined
            ? {
                positionSec: Number(r.position_sec || 0),
                durationSec: Number(r.wp_duration_sec || r.duration_sec || 0),
                completed: !!r.completed,
                updatedAt: Number(r.wp_updated_at || 0),
              }
            : null;
        return {
          ...this.#formatCinemaItemRow(
            r,
            [],
            progress,
            null,
            attsByItem.get(r.id) || [],
          ),
          posterUrl: titleArtMap.get(r.title_id)?.poster?.url || null,
        };
      }),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  listContinueListening({
    seriesId = null,
    excludeSeriesIds = [],
    limit = 12,
  } = {}) {
    const safeLimit = Math.min(
      40,
      Math.max(1, Math.trunc(Number(limit) || 12)),
    );
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const where = [
      "s.domain = 'radio'",
      's.enabled = 1',
      't.present = 1',
      'mi.present = 1',
      'wp.position_sec > 0',
      'wp.completed = 0',
    ];
    const params = [];
    if (seriesId) {
      where.push('mi.series_id = ?');
      params.push(seriesId);
    }
    if (exclIds.length) {
      where.push(`mi.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    const rows = this.db
      .prepare(
        `SELECT mi.*, s.name AS series_name, s.domain AS series_domain, t.title AS title_name, ms.season_number,
                wp.position_sec, wp.duration_sec AS wp_duration_sec, wp.completed, wp.updated_at AS wp_updated_at,
                ${curationExistsSql('media_item', 'mi.id', 'like')} AS liked,
                ${curationExistsSql('media_item', 'mi.id', 'mark')} AS marked,
                ${curationNoteSql('media_item', 'mi.id', 'mark')} AS mark_note
         FROM watch_progress wp
         JOIN media_items mi ON mi.id = wp.item_id
         JOIN media_titles t ON t.id = mi.title_id
         JOIN series s ON s.id = mi.series_id
         LEFT JOIN media_seasons ms ON ms.id = mi.season_id
         WHERE ${where.join(' AND ')}
         ORDER BY wp.updated_at DESC
         LIMIT ?`,
      )
      .all(...params, safeLimit);
    if (!rows.length) return [];
    const titleArtMap = this.#loadArtworkMap('title', [
      ...new Set(rows.map((r) => r.title_id)),
    ]);
    const itemIds = rows.map((r) => r.id);
    const attsByItem = new Map();
    for (const ar of this.db
      .prepare(
        `SELECT * FROM media_attachments WHERE item_id IN (${sqlPlaceholders(itemIds)}) ORDER BY filename COLLATE NOCASE ASC`,
      )
      .all(...itemIds)) {
      const list = attsByItem.get(ar.item_id) || [];
      list.push(this.#formatMediaAttachmentRow(ar));
      attsByItem.set(ar.item_id, list);
    }
    return rows.map((r) => {
      const progress = {
        positionSec: Number(r.position_sec || 0),
        durationSec: Number(r.wp_duration_sec || r.duration_sec || 0),
        completed: !!r.completed,
        updatedAt: Number(r.wp_updated_at || 0),
      };
      const item = this.#formatCinemaItemRow(
        r,
        [],
        progress,
        null,
        attsByItem.get(r.id) || [],
      );
      return {
        ...item,
        posterUrl: titleArtMap.get(r.title_id)?.poster?.url || null,
      };
    });
  }

  getCinemaSubtitle(subId) {
    const row = this.db
      .prepare(
        `SELECT ms.*, mi.series_id, mi.rel_path AS item_rel_path
         FROM media_subtitles ms
         JOIN media_items mi ON mi.id = ms.item_id
         WHERE ms.id = ? AND mi.present = 1`,
      )
      .get(subId);
    if (!row) return null;
    return {
      id: row.id,
      itemId: row.item_id,
      titleId: row.title_id,
      series: row.series_id,
      filename: row.filename,
      relPath: row.rel_path,
      format: row.format,
      lang: row.lang || '',
      isBilingual: !!row.is_bilingual,
      webReady: !!row.web_ready,
      sizeBytes: Number(row.size_bytes || 0),
      mtimeMs: Number(row.mtime_ms || 0),
    };
  }

  updateCinemaItemProbe(itemId, probe) {
    const video = probe?.video || null;
    const primaryAudio = probe?.audioTracks?.[0] || null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE media_items SET
           width = COALESCE(?, width),
           height = COALESCE(?, height),
           duration_sec = COALESCE(?, duration_sec),
           video_codec = COALESCE(?, video_codec),
           video_profile = ?,
           video_tag = ?,
           audio_codec = COALESCE(?, audio_codec),
           audio_channels = ?,
           bitrate = ?,
           streams_json = ?,
           probed_at = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        video?.width || null,
        video?.height || null,
        probe?.durationSec ? Math.round(probe.durationSec) : null,
        video?.codec || null,
        video?.profile || null,
        video?.tag || null,
        primaryAudio?.codec || null,
        primaryAudio?.channels || null,
        probe?.bitrate || null,
        JSON.stringify(probe),
        now,
        now,
        itemId,
      );
  }

  // ── Cinema Metadata, Artwork & Query Cache ───────────────────────────────

  getMediaArtwork(artworkId) {
    const row = this.db
      .prepare('SELECT * FROM media_artworks WHERE id = ?')
      .get(artworkId);
    if (!row) return null;
    let seriesId = null;
    if (row.entity_type === 'title') {
      seriesId =
        this.db
          .prepare('SELECT series_id FROM media_titles WHERE id = ?')
          .get(row.entity_id)?.series_id || null;
    } else if (row.entity_type === 'season') {
      seriesId =
        this.db
          .prepare(
            'SELECT t.series_id FROM media_seasons ms JOIN media_titles t ON t.id = ms.title_id WHERE ms.id = ?',
          )
          .get(row.entity_id)?.series_id || null;
    } else if (row.entity_type === 'item') {
      seriesId =
        this.db
          .prepare('SELECT series_id FROM media_items WHERE id = ?')
          .get(row.entity_id)?.series_id || null;
    }
    return {
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      seriesId,
      role: row.role,
      source: row.source,
      relPath: row.rel_path || null,
      cacheKey: row.cache_key || null,
      width: row.width ?? null,
      height: row.height ?? null,
      mtimeMs: row.mtime_ms ? Number(row.mtime_ms) : null,
    };
  }

  upsertMediaArtwork({
    entityType,
    entityId,
    role,
    source = 'tmdb',
    relPath = null,
    cacheKey = null,
    width = null,
    height = null,
    mtimeMs = Date.now(),
  }) {
    const id = artworkIdFor(entityType, entityId, role, source);
    this.db
      .prepare(
        `INSERT INTO media_artworks (id, entity_type, entity_id, role, source, rel_path, cache_key, width, height, mtime_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id, role, source) DO UPDATE SET
           rel_path = excluded.rel_path,
           cache_key = excluded.cache_key,
           width = COALESCE(excluded.width, media_artworks.width),
           height = COALESCE(excluded.height, media_artworks.height),
           mtime_ms = excluded.mtime_ms`,
      )
      .run(
        id,
        entityType,
        entityId,
        role,
        source,
        relPath,
        cacheKey,
        width,
        height,
        mtimeMs,
      );
    return id;
  }

  deleteEntityRemoteArtworks(entityType, entityId) {
    this.db
      .prepare(
        "DELETE FROM media_artworks WHERE entity_type = ? AND entity_id = ? AND source = 'tmdb'",
      )
      .run(entityType, entityId);
  }

  getCinemaTitlesForMetadata({
    seriesId = null,
    titleId = null,
    mode = 'missing',
    limit = 0,
    now = Date.now(),
  } = {}) {
    const where = ['t.present = 1', 's.enabled = 1', "s.domain = 'cinema'"];
    const params = [];
    if (titleId) {
      where.push('t.id = ?');
      params.push(titleId);
    } else if (seriesId) {
      where.push('t.series_id = ?');
      params.push(seriesId);
    }

    if (!titleId) {
      if (mode === 'missing') {
        where.push('t.metadata_locked = 0');
        where.push("COALESCE(t.match_status, 'pending') = 'pending'");
      } else if (mode === 'review') {
        where.push('t.metadata_locked = 0');
        where.push(
          "COALESCE(t.match_status, 'pending') IN ('pending', 'needs_review', 'unmatched')",
        );
      } else if (mode === 'stale') {
        where.push('t.metadata_locked = 0');
        where.push(
          "(COALESCE(t.match_status, 'pending') = 'pending' OR t.metadata_expires_at IS NULL OR t.metadata_expires_at <= ?)",
        );
        params.push(now);
      } else if (mode === 'all') {
        where.push('t.metadata_locked = 0');
      }
    }

    const limSql =
      Number(limit) > 0
        ? `LIMIT ${Math.max(1, Math.trunc(Number(limit)))}`
        : '';
    const rows = this.db
      .prepare(
        `SELECT t.*, s.name AS series_name, s.ui_preset,
                0 AS liked, 0 AS marked
         FROM media_titles t
         JOIN series s ON s.id = t.series_id
         WHERE ${where.join(' AND ')}
         ORDER BY CASE COALESCE(t.match_status, 'pending')
                    WHEN 'pending' THEN 0
                    WHEN 'needs_review' THEN 1
                    ELSE 2
                  END ASC,
                  t.latest_mtime_ms DESC, t.id ASC
         ${limSql}`,
      )
      .all(...params);
    return rows.map((r) => this.#formatCinemaTitleRow(r));
  }

  applyTitleMetadata(titleId, payload) {
    const now = Date.now();
    this.transaction(() => {
      const existing = this.db
        .prepare('SELECT id, title, year FROM media_titles WHERE id = ?')
        .get(titleId);
      if (!existing) {
        throw Object.assign(new Error(`Title not found: ${titleId}`), {
          status: 404,
        });
      }
      const nextTitle =
        payload.title && String(payload.title).trim()
          ? String(payload.title).trim()
          : existing.title;
      const nextOriginal = String(payload.originalTitle || '').trim();
      const nextYear = payload.year ?? existing.year ?? null;
      const matchStatus = VALID_MATCH_STATUSES.includes(payload.matchStatus)
        ? payload.matchStatus
        : 'matched';

      this.db
        .prepare(
          `UPDATE media_titles SET
             title = ?,
             original_title = ?,
             initial_letter = ?,
             sort_key = ?,
             year = ?,
             overview = ?,
             tagline = ?,
             rating = ?,
             vote_count = ?,
             runtime_min = ?,
             release_date = ?,
             original_lang = ?,
             genres_json = ?,
             directors_json = ?,
             cast_json = ?,
             collection_id = ?,
             collection_name = ?,
             tmdb_id = ?,
             tmdb_media_type = ?,
             imdb_id = ?,
             poster_path = ?,
             backdrop_path = ?,
             match_status = ?,
             match_score = ?,
             match_reason = ?,
             candidates_json = ?,
             metadata_source = ?,
             metadata_locked = ?,
             metadata_fetched_at = ?,
             metadata_expires_at = ?,
             metadata_raw_json = ?,
             updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextTitle,
          nextOriginal,
          initialLetter(nextTitle),
          pinyinSortKey(nextTitle),
          nextYear,
          String(payload.overview || ''),
          String(payload.tagline || ''),
          payload.rating ?? null,
          payload.voteCount ?? null,
          payload.runtimeMin ?? null,
          payload.releaseDate || null,
          payload.originalLang || null,
          JSON.stringify(Array.isArray(payload.genres) ? payload.genres : []),
          JSON.stringify(
            Array.isArray(payload.directors) ? payload.directors : [],
          ),
          JSON.stringify(Array.isArray(payload.cast) ? payload.cast : []),
          payload.collectionId ?? null,
          payload.collectionName || null,
          payload.tmdbId ?? null,
          payload.tmdbMediaType || null,
          payload.imdbId || null,
          payload.posterPath || null,
          payload.backdropPath || null,
          matchStatus,
          payload.matchScore ?? null,
          payload.matchReason ? JSON.stringify(payload.matchReason) : null,
          Array.isArray(payload.candidates)
            ? JSON.stringify(payload.candidates.slice(0, 5))
            : null,
          payload.metadataSource || 'tmdb',
          payload.lock ? 1 : 0,
          payload.fetchedAt ?? now,
          payload.expiresAt ?? null,
          payload.rawJson
            ? typeof payload.rawJson === 'string'
              ? payload.rawJson
              : JSON.stringify(payload.rawJson)
            : null,
          now,
          titleId,
        );

      this.deleteEntityRemoteArtworks('title', titleId);
      if (payload.posterPath && payload.posterCacheKey) {
        this.upsertMediaArtwork({
          entityType: 'title',
          entityId: titleId,
          role: 'poster',
          source: 'tmdb',
          relPath: payload.posterPath,
          cacheKey: payload.posterCacheKey,
          mtimeMs: now,
        });
      }
      if (payload.backdropPath && payload.backdropCacheKey) {
        this.upsertMediaArtwork({
          entityType: 'title',
          entityId: titleId,
          role: 'backdrop',
          source: 'tmdb',
          relPath: payload.backdropPath,
          cacheKey: payload.backdropCacheKey,
          mtimeMs: now,
        });
      }
      this.bumpIndexRevision();
    });
    return this.getCinemaTitle(titleId);
  }

  recordTitleMatchAttempt(
    titleId,
    {
      matchStatus = 'unmatched',
      matchScore = null,
      matchReason = null,
      candidates = [],
    } = {},
  ) {
    const now = Date.now();
    const status = VALID_MATCH_STATUSES.includes(matchStatus)
      ? matchStatus
      : 'unmatched';
    this.db
      .prepare(
        `UPDATE media_titles SET
           match_status = ?,
           match_score = ?,
           match_reason = ?,
           candidates_json = ?,
           metadata_fetched_at = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        status,
        matchScore,
        matchReason ? JSON.stringify(matchReason) : null,
        JSON.stringify(Array.isArray(candidates) ? candidates.slice(0, 5) : []),
        now,
        now,
        titleId,
      );
  }

  applySeasonMetadata(
    titleId,
    seasonNumber,
    {
      overview = '',
      airDate = null,
      posterPath = null,
      posterCacheKey = null,
    } = {},
  ) {
    const season = this.db
      .prepare(
        'SELECT id FROM media_seasons WHERE title_id = ? AND season_number = ?',
      )
      .get(titleId, seasonNumber);
    if (!season) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE media_seasons SET
           overview = ?,
           air_date = COALESCE(?, air_date),
           poster_path = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        String(overview || ''),
        airDate || null,
        posterPath || null,
        now,
        season.id,
      );
    if (posterPath && posterCacheKey) {
      this.upsertMediaArtwork({
        entityType: 'season',
        entityId: season.id,
        role: 'poster',
        source: 'tmdb',
        relPath: posterPath,
        cacheKey: posterCacheKey,
        mtimeMs: now,
      });
    }
    return season.id;
  }

  applyEpisodeMetadata(
    titleId,
    seasonNumber,
    episodeNumber,
    {
      name = '',
      overview = '',
      airDate = null,
      runtimeMin = null,
      voteAverage = null,
      stillPath = null,
      stillCacheKey = null,
    } = {},
  ) {
    const items = this.db
      .prepare(
        `SELECT mi.id FROM media_items mi
         LEFT JOIN media_seasons ms ON ms.id = mi.season_id
         WHERE mi.title_id = ? AND mi.present = 1
           AND mi.episode_number = ?
           AND (ms.season_number = ? OR (ms.season_number IS NULL AND ? = 1))`,
      )
      .all(titleId, episodeNumber, seasonNumber, seasonNumber);
    if (!items.length) return 0;
    const now = Date.now();
    const upd = this.db.prepare(
      `UPDATE media_items SET
         episode_name = ?,
         episode_overview = ?,
         air_date = COALESCE(?, air_date),
         runtime_min = COALESCE(?, runtime_min),
         vote_average = COALESCE(?, vote_average),
         still_path = ?,
         updated_at = ?
       WHERE id = ?`,
    );
    for (const item of items) {
      upd.run(
        String(name || ''),
        String(overview || ''),
        airDate || null,
        runtimeMin ?? null,
        voteAverage ?? null,
        stillPath || null,
        now,
        item.id,
      );
      if (stillPath && stillCacheKey) {
        this.upsertMediaArtwork({
          entityType: 'item',
          entityId: item.id,
          role: 'still',
          source: 'tmdb',
          relPath: stillPath,
          cacheKey: stillCacheKey,
          mtimeMs: now,
        });
      }
    }
    return items.length;
  }

  markTitleUnmatched(titleId, { lock = true } = {}) {
    const now = Date.now();
    this.transaction(() => {
      const row = this.db
        .prepare('SELECT id, raw_name FROM media_titles WHERE id = ?')
        .get(titleId);
      if (!row) {
        throw Object.assign(new Error(`Title not found: ${titleId}`), {
          status: 404,
        });
      }
      const parsed = parseCinemaName(row.raw_name);
      this.db
        .prepare(
          `UPDATE media_titles SET
             title = ?,
             original_title = ?,
             initial_letter = ?,
             sort_key = ?,
             year = ?,
             overview = '',
             tagline = '',
             rating = NULL,
             vote_count = NULL,
             runtime_min = NULL,
             release_date = NULL,
             original_lang = NULL,
             genres_json = '[]',
             directors_json = '[]',
             cast_json = '[]',
             collection_id = NULL,
             collection_name = NULL,
             tmdb_id = NULL,
             tmdb_media_type = NULL,
             imdb_id = NULL,
             poster_path = NULL,
             backdrop_path = NULL,
             match_status = 'unmatched',
             match_score = NULL,
             match_reason = '{"code":"marked_local"}',
             metadata_source = 'folder',
             metadata_locked = ?,
             metadata_fetched_at = ?,
             metadata_expires_at = NULL,
             metadata_raw_json = NULL,
             updated_at = ?
           WHERE id = ?`,
        )
        .run(
          parsed.title,
          parsed.originalTitle || '',
          parsed.initialLetter,
          parsed.sortKey,
          parsed.year ?? null,
          lock ? 1 : 0,
          now,
          now,
          titleId,
        );
      this.deleteEntityRemoteArtworks('title', titleId);
      for (const s of this.db
        .prepare('SELECT id FROM media_seasons WHERE title_id = ?')
        .all(titleId)) {
        this.deleteEntityRemoteArtworks('season', s.id);
      }
      for (const it of this.db
        .prepare('SELECT id FROM media_items WHERE title_id = ?')
        .all(titleId)) {
        this.deleteEntityRemoteArtworks('item', it.id);
      }
      this.db
        .prepare(
          "UPDATE media_items SET episode_name = '', episode_overview = '', still_path = NULL, vote_average = NULL, runtime_min = NULL WHERE title_id = ?",
        )
        .run(titleId);
      this.bumpIndexRevision();
    });
    return this.getCinemaTitle(titleId);
  }

  unlockTitleMetadata(titleId) {
    const now = Date.now();
    const res = this.db
      .prepare(
        "UPDATE media_titles SET metadata_locked = 0, match_status = 'pending', updated_at = ? WHERE id = ?",
      )
      .run(now, titleId);
    if (!res.changes) {
      throw Object.assign(new Error(`Title not found: ${titleId}`), {
        status: 404,
      });
    }
    this.bumpIndexRevision();
    return this.getCinemaTitle(titleId);
  }

  getMetadataSummary(seriesId = null) {
    const where = seriesId
      ? "t.present = 1 AND s.domain = 'cinema' AND t.series_id = ?"
      : "t.present = 1 AND s.enabled = 1 AND s.domain = 'cinema'";
    const params = seriesId ? [seriesId] : [];
    const byStatus = {
      pending: 0,
      matched: 0,
      needs_review: 0,
      unmatched: 0,
      manual: 0,
    };
    let total = 0;
    let locked = 0;
    for (const r of this.db
      .prepare(
        `SELECT COALESCE(t.match_status, 'pending') AS status,
                COUNT(*) AS c,
                SUM(t.metadata_locked) AS locked_c
         FROM media_titles t
         JOIN series s ON s.id = t.series_id
         WHERE ${where}
         GROUP BY status`,
      )
      .all(...params)) {
      const count = Number(r.c || 0);
      total += count;
      locked += Number(r.locked_c || 0);
      byStatus[r.status] = count;
    }
    const withPoster = Number(
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT t.id) AS c
           FROM media_titles t
           JOIN series s ON s.id = t.series_id
           JOIN media_artworks a ON a.entity_type = 'title' AND a.entity_id = t.id AND a.role = 'poster'
           WHERE ${where}`,
        )
        .get(...params).c || 0,
    );
    const withBackdrop = Number(
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT t.id) AS c
           FROM media_titles t
           JOIN series s ON s.id = t.series_id
           JOIN media_artworks a ON a.entity_type = 'title' AND a.entity_id = t.id AND a.role IN ('backdrop', 'landscape')
           WHERE ${where}`,
        )
        .get(...params).c || 0,
    );
    return {
      total,
      locked,
      pending: byStatus.pending,
      matched: byStatus.matched + byStatus.manual,
      autoMatched: byStatus.matched,
      manual: byStatus.manual,
      needsReview: byStatus.needs_review,
      unmatched: byStatus.unmatched,
      withPoster,
      withBackdrop,
    };
  }

  getMetadataQueryCache(cacheKey, now = Date.now()) {
    const row = this.db
      .prepare(
        'SELECT response_json, expires_at FROM metadata_query_cache WHERE cache_key = ?',
      )
      .get(cacheKey);
    if (!row) return null;
    if (Number(row.expires_at) <= now) {
      this.db
        .prepare('DELETE FROM metadata_query_cache WHERE cache_key = ?')
        .run(cacheKey);
      return null;
    }
    try {
      return JSON.parse(row.response_json);
    } catch {
      return null;
    }
  }

  setMetadataQueryCache(cacheKey, response, ttlMs, now = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO metadata_query_cache (cache_key, response_json, created_at, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           response_json = excluded.response_json,
           created_at = excluded.created_at,
           expires_at = excluded.expires_at`,
      )
      .run(cacheKey, JSON.stringify(response), now, now + ttlMs);
  }

  pruneMetadataQueryCache(now = Date.now()) {
    return Number(
      this.db
        .prepare('DELETE FROM metadata_query_cache WHERE expires_at <= ?')
        .run(now).changes || 0,
    );
  }

  getWatchProgress(itemId) {
    const pr = this.db
      .prepare('SELECT * FROM watch_progress WHERE item_id = ?')
      .get(itemId);
    if (!pr) return null;
    return {
      itemId: pr.item_id,
      titleId: pr.title_id,
      positionSec: Number(pr.position_sec || 0),
      durationSec: Number(pr.duration_sec || 0),
      completed: !!pr.completed,
      updatedAt: Number(pr.updated_at || 0),
    };
  }

  setWatchProgress(
    itemId,
    { positionSec = 0, durationSec = 0, completed = null } = {},
  ) {
    const item = this.db
      .prepare(
        'SELECT id, title_id, duration_sec FROM media_items WHERE id = ? AND present = 1',
      )
      .get(itemId);
    if (!item) {
      throw Object.assign(new Error(`Media item not found: ${itemId}`), {
        status: 404,
      });
    }
    const dur = Math.max(
      0,
      Math.round(Number(durationSec) || Number(item.duration_sec) || 0),
    );
    const pos = Math.max(0, Math.round(Number(positionSec) || 0));
    const isCompleted =
      completed !== null && completed !== undefined
        ? completed
          ? 1
          : 0
        : dur > 30 && pos >= Math.floor(dur * 0.92)
          ? 1
          : 0;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO watch_progress (item_id, title_id, position_sec, duration_sec, completed, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           position_sec = excluded.position_sec,
           duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE watch_progress.duration_sec END,
           completed = excluded.completed,
           updated_at = excluded.updated_at`,
      )
      .run(item.id, item.title_id, pos, dur, isCompleted, now);
    if (dur > 0 && !item.duration_sec) {
      this.db
        .prepare('UPDATE media_items SET duration_sec = ? WHERE id = ?')
        .run(dur, item.id);
    }
    return this.getWatchProgress(item.id);
  }

  // ── Books (Contract D) ────────────────────────────────────────────────────

  getBookCache(seriesId) {
    const map = new Map();
    const rows = this.db
      .prepare(
        `SELECT rel_dir, size_bytes, latest_mtime_ms, cover_source, cover_cache_rel, cover_mtime_ms,
                opf_title, author, publisher, language
         FROM books
         WHERE series_id = ?`,
      )
      .all(seriesId);
    for (const r of rows) {
      map.set(r.rel_dir, {
        sizeBytes: Number(r.size_bytes || 0),
        latestMtimeMs: Number(r.latest_mtime_ms || 0),
        coverSource: r.cover_source || null,
        coverCacheRel: r.cover_cache_rel || null,
        coverMtimeMs: Number(r.cover_mtime_ms || 0),
        opfTitle: r.opf_title || '',
        author: r.author || '',
        publisher: r.publisher || '',
        language: r.language || '',
      });
    }
    return map;
  }

  #formatBookRow(r) {
    let formats = [];
    if (r.formats_json) {
      try {
        const parsed = JSON.parse(r.formats_json);
        if (Array.isArray(parsed)) formats = parsed;
      } catch {
        formats = [];
      }
    }
    const hasCover = !!r.has_cover;
    const coverVersion = Math.floor(
      Number(r.cover_mtime_ms || r.latest_mtime_ms || 0),
    );
    return {
      id: r.id,
      series: r.series_id,
      seriesName: r.series_name || r.series_id,
      sourceDir: r.source_dir || '.',
      category: r.category,
      folderName: r.folder_name,
      title: r.title,
      opfTitle: r.opf_title || '',
      initialLetter: r.initial_letter || '',
      author: r.author || '',
      publisher: r.publisher || '',
      language: r.language || '',
      primaryFormat: r.primary_format,
      formats,
      volumeCount: Number(r.volume_count || 0),
      isMultiVolume: !!r.is_multi_volume,
      sizeBytes: Number(r.size_bytes || 0),
      latestMtimeMs: Number(r.latest_mtime_ms || 0),
      hasCover,
      coverSource: r.cover_source || null,
      coverUrl: hasCover
        ? `/api/books/${encodeURIComponent(r.id)}/cover?v=${coverVersion}`
        : null,
      relDir: r.rel_dir,
      liked: !!r.liked,
      marked: !!r.marked,
      ...(r.mark_note !== undefined ? { markNote: r.mark_note ?? null } : {}),
      ...(r.progress_file_id
        ? {
            progress: {
              fileId: r.progress_file_id,
              bookId: r.id,
              locator: r.progress_locator || '',
              fraction: Number(r.progress_fraction || 0),
              pageNum:
                r.progress_page_num !== null &&
                r.progress_page_num !== undefined
                  ? Number(r.progress_page_num)
                  : null,
              totalPages:
                r.progress_total_pages !== null &&
                r.progress_total_pages !== undefined
                  ? Number(r.progress_total_pages)
                  : null,
              label: r.progress_label || '',
              updatedAt: Number(r.progress_updated_at || 0),
            },
          }
        : { progress: null }),
    };
  }

  getBooksStats({ seriesId = null, excludeSeriesIds = [] } = {}) {
    return this.#readSnapshot(() => {
      const where = ['b.present = 1', 's.enabled = 1'];
      const params = [];
      const exclIds = normalizeExcludeIds(excludeSeriesIds);
      if (seriesId) {
        where.push('b.series_id = ?');
        params.push(seriesId);
      }
      if (exclIds.length) {
        where.push(`b.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
        params.push(...exclIds);
      }
      const whereSql = where.join(' AND ');
      const fromSql = 'FROM books b JOIN series s ON s.id = b.series_id';

      const agg = this.db
        .prepare(
          `SELECT COUNT(*) AS total_works,
                  COALESCE(SUM(b.volume_count), 0) AS total_files,
                  COALESCE(SUM(b.size_bytes), 0) AS total_bytes,
                  COALESCE(SUM(CASE WHEN b.has_cover = 1 THEN 1 ELSE 0 END), 0) AS with_cover,
                  COALESCE(SUM(CASE WHEN b.is_multi_volume = 1 THEN 1 ELSE 0 END), 0) AS multi_vol
           ${fromSql}
           WHERE ${whereSql}`,
        )
        .get(...params);

      const totalWorks = Number(agg.total_works || 0);
      const totalFiles = Number(agg.total_files || 0);
      const totalSizeBytes = Number(agg.total_bytes || 0);
      const withCover = Number(agg.with_cover || 0);
      const multi = Number(agg.multi_vol || 0);

      const formatRows = this.db
        .prepare(
          `SELECT bf.format,
                  COUNT(DISTINCT bf.book_id) AS works,
                  COUNT(*) AS files,
                  COALESCE(SUM(bf.size_bytes), 0) AS size_bytes
           FROM book_files bf
           JOIN books b ON b.id = bf.book_id
           JOIN series s ON s.id = b.series_id
           WHERE ${whereSql}
           GROUP BY bf.format`,
        )
        .all(...params);
      const formats = {
        epub: { works: 0, files: 0, sizeBytes: 0 },
        pdf: { works: 0, files: 0, sizeBytes: 0 },
      };
      for (const r of formatRows) {
        if (formats[r.format]) {
          formats[r.format] = {
            works: Number(r.works || 0),
            files: Number(r.files || 0),
            sizeBytes: Number(r.size_bytes || 0),
          };
        }
      }

      const categoryRows = this.db
        .prepare(
          `SELECT b.category AS name,
                  COUNT(*) AS works,
                  COALESCE(SUM(b.volume_count), 0) AS files,
                  COALESCE(SUM(b.size_bytes), 0) AS size_bytes
           ${fromSql}
           WHERE ${whereSql}
           GROUP BY b.category
           ORDER BY works DESC, b.category_sort ASC, b.category COLLATE NOCASE ASC`,
        )
        .all(...params);

      const categories = categoryRows.map((c) => ({
        name: c.name,
        works: Number(c.works || 0),
        files: Number(c.files || 0),
        sizeBytes: Number(c.size_bytes || 0),
        pct:
          totalWorks > 0
            ? Math.round((Number(c.works || 0) / totalWorks) * 1000) / 10
            : 0,
      }));

      const authorRows = this.db
        .prepare(
          `SELECT b.author AS name, COUNT(*) AS works
           ${fromSql}
           WHERE ${whereSql} AND b.author != ''
           GROUP BY b.author
           ORDER BY works DESC, b.author COLLATE NOCASE ASC
           LIMIT 50`,
        )
        .all(...params);

      return {
        totalWorks,
        totalFiles,
        totalSizeBytes,
        formats,
        coverCoverage: {
          withCover,
          withoutCover: Math.max(0, totalWorks - withCover),
          pct:
            totalWorks > 0
              ? Math.round((withCover / totalWorks) * 1000) / 10
              : 0,
        },
        volumes: {
          single: Math.max(0, totalWorks - multi),
          multi,
        },
        categories,
        authors: authorRows.map((a) => ({
          name: a.name,
          works: Number(a.works || 0),
        })),
      };
    });
  }

  listBooks({
    seriesId = null,
    excludeSeriesIds = [],
    category = null,
    format = null,
    multiVolume = null,
    author = null,
    q = '',
    letter = '',
    liked = false,
    marked = false,
    sort = 'name',
    order = null,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  } = {}) {
    const paging = clampPage(page, pageSize);
    const params = [];
    const where = ['b.present = 1', 's.enabled = 1'];
    const exclIds = normalizeExcludeIds(excludeSeriesIds);

    if (seriesId) {
      where.push('b.series_id = ?');
      params.push(seriesId);
    }
    if (exclIds.length) {
      where.push(`b.series_id NOT IN (${sqlPlaceholders(exclIds)})`);
      params.push(...exclIds);
    }
    if (category && category !== 'all') {
      where.push('b.category = ?');
      params.push(category);
    }
    if (format && (format === 'epub' || format === 'pdf')) {
      where.push('b.primary_format = ?');
      params.push(format);
    }
    if (multiVolume === true || multiVolume === 'true' || multiVolume === '1') {
      where.push('b.is_multi_volume = 1');
    } else if (
      multiVolume === false ||
      multiVolume === 'false' ||
      multiVolume === '0'
    ) {
      where.push('b.is_multi_volume = 0');
    }
    if (author && author !== 'all') {
      where.push('b.author = ?');
      params.push(author);
    }
    if (letter && letter !== 'all') {
      const upper = String(letter).toUpperCase();
      if (upper === '#') where.push("b.initial_letter = '#'");
      else if (/^[A-Z]$/.test(upper)) {
        where.push('b.initial_letter = ?');
        params.push(upper);
      }
    }
    if (liked) where.push(curationExistsSql('book', 'b.id', 'like'));
    if (marked) where.push(curationExistsSql('book', 'b.id', 'mark'));

    const tokens = queryTokens(q);
    if (tokens.length) {
      where.push(
        tokenWhere(
          [
            'b.title',
            'b.opf_title',
            'b.folder_name',
            'b.category',
            'b.author',
            'b.publisher',
            {
              sql: "EXISTS (SELECT 1 FROM book_files bf WHERE bf.book_id = b.id AND bf.filename LIKE ? ESCAPE '\\')",
            },
          ],
          tokens,
          params,
        ),
      );
    }

    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    let orderBy;
    switch (sort) {
      case 'latest':
        orderBy = `b.latest_mtime_ms ${dir('DESC')}, b.sort_key ASC, b.id ASC`;
        break;
      case 'size':
        orderBy = `b.size_bytes ${dir('DESC')}, b.sort_key ASC, b.id ASC`;
        break;
      case 'volumes':
        orderBy = `b.volume_count ${dir('DESC')}, b.sort_key ASC, b.id ASC`;
        break;
      case 'category':
        orderBy = `b.category_sort ${dir('ASC')}, b.sort_key ASC, b.id ASC`;
        break;
      default:
        orderBy = `b.sort_key ${dir('ASC')}, b.id ASC`;
        break;
    }

    const fromSql = 'FROM books b JOIN series s ON s.id = b.series_id';
    const whereSql = where.join(' AND ');
    const total = this.db
      .prepare(`SELECT COUNT(*) AS c ${fromSql} WHERE ${whereSql}`)
      .get(...params).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const rows = this.db
      .prepare(
        `SELECT b.*, s.name AS series_name,
                ${curationExistsSql('book', 'b.id', 'like')} AS liked,
                ${curationExistsSql('book', 'b.id', 'mark')} AS marked,
                ${curationNoteSql('book', 'b.id', 'mark')} AS mark_note,
                bp.file_id AS progress_file_id,
                bp.locator AS progress_locator,
                bp.fraction AS progress_fraction,
                bp.page_num AS progress_page_num,
                bp.total_pages AS progress_total_pages,
                bp.label AS progress_label,
                bp.updated_at AS progress_updated_at
         ${fromSql}
         LEFT JOIN book_progress bp ON bp.file_id = (
           SELECT bp2.file_id FROM book_progress bp2
           WHERE bp2.book_id = b.id
           ORDER BY bp2.updated_at DESC
           LIMIT 1
         )
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, meta.pageSize, meta.offset);

    return {
      items: rows.map((r) => this.#formatBookRow(r)),
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
    };
  }

  getBook(bookId) {
    const row = this.db
      .prepare(
        `SELECT b.*, s.name AS series_name,
                ${curationExistsSql('book', 'b.id', 'like')} AS liked,
                ${curationExistsSql('book', 'b.id', 'mark')} AS marked,
                ${curationNoteSql('book', 'b.id', 'mark')} AS mark_note,
                bp.file_id AS progress_file_id,
                bp.locator AS progress_locator,
                bp.fraction AS progress_fraction,
                bp.page_num AS progress_page_num,
                bp.total_pages AS progress_total_pages,
                bp.label AS progress_label,
                bp.updated_at AS progress_updated_at
         FROM books b
         JOIN series s ON s.id = b.series_id
         LEFT JOIN book_progress bp ON bp.file_id = (
           SELECT bp2.file_id FROM book_progress bp2
           WHERE bp2.book_id = b.id
           ORDER BY bp2.updated_at DESC
           LIMIT 1
         )
         WHERE b.id = ? AND b.present = 1 AND s.enabled = 1`,
      )
      .get(bookId);
    if (!row) return null;
    const series = this.getSeries(row.series_id);
    const files = this.db
      .prepare(
        `SELECT bf.*,
                bp.locator AS progress_locator,
                bp.fraction AS progress_fraction,
                bp.page_num AS progress_page_num,
                bp.total_pages AS progress_total_pages,
                bp.label AS progress_label,
                bp.updated_at AS progress_updated_at
         FROM book_files bf
         LEFT JOIN book_progress bp ON bp.file_id = bf.id
         WHERE bf.book_id = ?
         ORDER BY bf.idx ASC, bf.filename COLLATE NOCASE ASC`,
      )
      .all(bookId)
      .map((f) => ({
        id: f.id,
        bookId: f.book_id,
        seriesId: f.series_id,
        idx: Number(f.idx),
        filename: f.filename,
        title: f.title,
        format: f.format,
        relPath: f.rel_path,
        sizeBytes: Number(f.size_bytes || 0),
        mtimeMs: Number(f.mtime_ms || 0),
        downloadUrl: `/api/books/${encodeURIComponent(f.book_id)}/files/${encodeURIComponent(f.id)}/download`,
        progress:
          f.progress_updated_at !== null && f.progress_updated_at !== undefined
            ? {
                fileId: f.id,
                bookId: f.book_id,
                locator: f.progress_locator || '',
                fraction: Number(f.progress_fraction || 0),
                pageNum:
                  f.progress_page_num !== null &&
                  f.progress_page_num !== undefined
                    ? Number(f.progress_page_num)
                    : null,
                totalPages:
                  f.progress_total_pages !== null &&
                  f.progress_total_pages !== undefined
                    ? Number(f.progress_total_pages)
                    : null,
                label: f.progress_label || '',
                updatedAt: Number(f.progress_updated_at || 0),
              }
            : null,
      }));
    return {
      book: {
        ...this.#formatBookRow(row),
        coverRelPath: row.cover_rel_path || null,
        coverCacheRel: row.cover_cache_rel || null,
      },
      files,
      series,
    };
  }

  getBookProgress(bookId, fileId) {
    const row = this.db
      .prepare(
        `SELECT bp.*
         FROM book_progress bp
         JOIN book_files bf ON bf.id = bp.file_id
         JOIN books b ON b.id = bf.book_id
         JOIN series s ON s.id = b.series_id
         WHERE bp.book_id = ? AND bp.file_id = ? AND b.present = 1 AND s.enabled = 1`,
      )
      .get(bookId, fileId);
    if (!row) return null;
    return {
      fileId: row.file_id,
      bookId: row.book_id,
      locator: row.locator || '',
      fraction: Number(row.fraction || 0),
      pageNum:
        row.page_num !== null && row.page_num !== undefined
          ? Number(row.page_num)
          : null,
      totalPages:
        row.total_pages !== null && row.total_pages !== undefined
          ? Number(row.total_pages)
          : null,
      label: row.label || '',
      updatedAt: Number(row.updated_at || 0),
    };
  }

  upsertBookProgress(
    bookId,
    fileId,
    {
      locator = '',
      fraction = 0,
      pageNum = null,
      totalPages = null,
      label = '',
    } = {},
  ) {
    const bf = this.getBookFile(bookId, fileId);
    if (!bf) return null;
    const rawFrac = Number(fraction);
    const clampedFrac = Number.isFinite(rawFrac)
      ? Math.max(0, Math.min(1, rawFrac))
      : 0;
    const safePage =
      pageNum !== null &&
      pageNum !== undefined &&
      Number.isFinite(Number(pageNum)) &&
      Number(pageNum) > 0
        ? Math.trunc(Number(pageNum))
        : null;
    const safeTotal =
      totalPages !== null &&
      totalPages !== undefined &&
      Number.isFinite(Number(totalPages)) &&
      Number(totalPages) > 0
        ? Math.trunc(Number(totalPages))
        : null;
    const safeLocator = String(locator || '').slice(0, 2048);
    const safeLabel = String(label || '').slice(0, 512);
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO book_progress (file_id, book_id, locator, fraction, page_num, total_pages, label, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(file_id) DO UPDATE SET
           locator = excluded.locator,
           fraction = excluded.fraction,
           page_num = COALESCE(excluded.page_num, book_progress.page_num),
           total_pages = COALESCE(excluded.total_pages, book_progress.total_pages),
           label = excluded.label,
           updated_at = excluded.updated_at`,
      )
      .run(
        bf.id,
        bf.bookId,
        safeLocator,
        clampedFrac,
        safePage,
        safeTotal,
        safeLabel,
        now,
      );
    return this.getBookProgress(bf.bookId, bf.id);
  }

  deleteBookProgress(bookId, fileId) {
    const info = this.db
      .prepare('DELETE FROM book_progress WHERE book_id = ? AND file_id = ?')
      .run(bookId, fileId);
    return { deleted: info.changes > 0 };
  }

  getBookFile(bookId, fileId) {
    const row = this.db
      .prepare(
        `SELECT bf.*, b.series_id
         FROM book_files bf
         JOIN books b ON b.id = bf.book_id
         JOIN series s ON s.id = b.series_id
         WHERE bf.book_id = ? AND bf.id = ? AND b.present = 1 AND s.enabled = 1`,
      )
      .get(bookId, fileId);
    if (!row) return null;
    return {
      id: row.id,
      bookId: row.book_id,
      seriesId: row.series_id,
      idx: Number(row.idx),
      filename: row.filename,
      title: row.title,
      format: row.format,
      relPath: row.rel_path,
      sizeBytes: Number(row.size_bytes || 0),
      mtimeMs: Number(row.mtime_ms || 0),
    };
  }

  getPlaybackSecret() {
    let secret = this.getMeta('playback_hmac_secret');
    if (!secret) {
      secret = randomBytes(32).toString('hex');
      this.setMeta('playback_hmac_secret', secret);
    }
    return secret;
  }

  setCurationBatch(action, entityType, entityIds, note = undefined) {
    validateCurationArgs(action, entityType);
    const validNote = validateNote(note);
    const overwriteNote = validNote !== undefined;
    const ids = [...new Set(entityIds)];
    const results = [];
    this.transaction(() => {
      const now = Date.now();
      const stmt = this.db.prepare(
        overwriteNote
          ? `INSERT INTO curations (entity_type, entity_id, action, note, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(entity_type, entity_id, action) DO UPDATE SET note = excluded.note`
          : `INSERT INTO curations (entity_type, entity_id, action, note, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(entity_type, entity_id, action) DO UPDATE SET note = curations.note`,
      );
      for (const rawId of ids) {
        const resolvedId =
          entityType === 'model'
            ? (this.resolveModelRow(rawId)?.id ?? rawId)
            : rawId;
        if (!this.entityExists(entityType, resolvedId)) {
          throw Object.assign(new Error(`${entityType} not found: ${rawId}`), {
            status: 404,
          });
        }
        stmt.run(entityType, resolvedId, action, validNote ?? null, now);
        const saved = this.db
          .prepare(
            'SELECT note FROM curations WHERE entity_type = ? AND entity_id = ? AND action = ?',
          )
          .get(entityType, resolvedId, action);
        results.push({
          action,
          entityType,
          entityId: resolvedId,
          active: true,
          note: saved?.note ?? null,
        });
      }
      if (results.length) this.bumpCurationRevision();
    });
    const summary = this.getCurationSummary();
    return results.map((r) => ({ ...r, summary }));
  }

  removeCurationBatch(action, entityType, entityIds) {
    validateCurationArgs(action, entityType);
    const ids = [...new Set(entityIds)];
    const results = [];
    this.transaction(() => {
      const stmt = this.db.prepare(
        'DELETE FROM curations WHERE entity_type = ? AND entity_id = ? AND action = ?',
      );
      for (const rawId of ids) {
        const resolvedId =
          entityType === 'model'
            ? (this.resolveModelRow(rawId)?.id ?? rawId)
            : rawId;
        stmt.run(entityType, resolvedId, action);
        results.push({
          action,
          entityType,
          entityId: resolvedId,
          active: false,
          note: null,
        });
      }
      if (results.length) this.bumpCurationRevision();
    });
    const summary = this.getCurationSummary();
    return results.map((r) => ({ ...r, summary }));
  }

  setCuration(action, entityType, entityId, note = undefined) {
    return this.setCurationBatch(action, entityType, [entityId], note)[0];
  }

  removeCuration(action, entityType, entityId) {
    return this.removeCurationBatch(action, entityType, [entityId])[0];
  }

  #buildVisibleCurationsCte(excludeSeriesIds = []) {
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const excl = (col) =>
      exclIds.length ? `AND ${col} NOT IN (${exclPh})` : '';
    const modelFilter = exclIds.length
      ? `AND (
           EXISTS (SELECT 1 FROM albums ma JOIN series ms ON ms.id = ma.series_id WHERE ma.model_id = m.id AND ma.present = 1 AND ms.enabled = 1 AND ma.series_id NOT IN (${exclPh}))
           OR EXISTS (SELECT 1 FROM videos mv JOIN series ms ON ms.id = mv.series_id WHERE mv.model_id = m.id AND mv.present = 1 AND ms.enabled = 1 AND mv.series_id NOT IN (${exclPh}))
         )`
      : '';
    const sql = `
      WITH visible_curations AS (
        SELECT c.action, c.entity_type, c.entity_id, s.domain AS domain, c.created_at, c.note, s.sort_key AS sort_name
        FROM curations c
        JOIN series s ON s.id = c.entity_id
        WHERE c.entity_type = 'series' AND s.enabled = 1 ${excl('s.id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'visual' AS domain, c.created_at, c.note, m.sort_key AS sort_name
        FROM curations c
        JOIN models m ON m.id = c.entity_id
        WHERE c.entity_type = 'model' ${modelFilter}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'visual' AS domain, c.created_at, c.note, a.sort_key AS sort_name
        FROM curations c
        JOIN albums a ON a.id = c.entity_id
        JOIN series s ON s.id = a.series_id
        WHERE c.entity_type = 'album' AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'visual' AS domain, c.created_at, c.note, v.sort_key AS sort_name
        FROM curations c
        JOIN videos v ON v.id = c.entity_id
        JOIN series s ON s.id = v.series_id
        WHERE c.entity_type = 'video' AND v.present = 1 AND s.enabled = 1 ${excl('v.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'visual' AS domain, c.created_at, c.note, i.filename AS sort_name
        FROM curations c
        JOIN images i ON i.id = c.entity_id
        JOIN albums a ON a.id = i.album_id
        JOIN series s ON s.id = a.series_id
        WHERE c.entity_type = 'image' AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, s.domain AS domain, c.created_at, c.note, t.sort_key AS sort_name
        FROM curations c
        JOIN media_titles t ON t.id = c.entity_id
        JOIN series s ON s.id = t.series_id
        WHERE c.entity_type = 'title' AND t.present = 1 AND s.enabled = 1 ${excl('t.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, s.domain AS domain, c.created_at, c.note, mi.filename AS sort_name
        FROM curations c
        JOIN media_items mi ON mi.id = c.entity_id
        JOIN media_titles t ON t.id = mi.title_id
        JOIN series s ON s.id = mi.series_id
        WHERE c.entity_type = 'media_item' AND mi.present = 1 AND t.present = 1 AND s.enabled = 1 ${excl('mi.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'timeline' AS domain, c.created_at, c.note, e.sort_key AS sort_name
        FROM curations c
        JOIN timeline_events e ON e.id = c.entity_id
        JOIN series s ON s.id = e.series_id
        WHERE c.entity_type = 'timeline_event' AND e.present = 1 AND s.enabled = 1 ${excl('e.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'timeline' AS domain, c.created_at, c.note, ta.filename AS sort_name
        FROM curations c
        JOIN timeline_assets ta ON ta.id = c.entity_id
        JOIN timeline_events e ON e.id = ta.event_id
        JOIN series s ON s.id = ta.series_id
        WHERE c.entity_type = 'timeline_asset' AND ta.present = 1 AND e.present = 1 AND s.enabled = 1 ${excl('ta.series_id')}
        UNION ALL
        SELECT c.action, c.entity_type, c.entity_id, 'books' AS domain, c.created_at, c.note, b.sort_key AS sort_name
        FROM curations c
        JOIN books b ON b.id = c.entity_id
        JOIN series s ON s.id = b.series_id
        WHERE c.entity_type = 'book' AND b.present = 1 AND s.enabled = 1 ${excl('b.series_id')}
      )
    `;
    // 11 exclusion bind groups: series, model(album), model(video), album, video, image, title, media_item, timeline_event, timeline_asset, book
    const params = exclIds.length
      ? [
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
        ]
      : [];
    return { sql, params };
  }

  getCurationSummary({ excludeSeriesIds = [] } = {}) {
    return this.#readSnapshot(() => {
      const emptyDomains = () => ({
        visual: 0,
        cinema: 0,
        timeline: 0,
        books: 0,
        courses: 0,
        radio: 0,
      });
      const empty = () => ({
        series: 0,
        model: 0,
        album: 0,
        video: 0,
        image: 0,
        title: 0,
        media_item: 0,
        timeline_event: 0,
        timeline_asset: 0,
        book: 0,
        total: 0,
        byDomain: emptyDomains(),
      });
      const out = {
        likes: empty(),
        marks: empty(),
        revision: this.getCurationRevision(),
      };
      const cte = this.#buildVisibleCurationsCte(excludeSeriesIds);
      const rows = this.db
        .prepare(
          `${cte.sql}
           SELECT action, entity_type, domain, COUNT(*) AS c
           FROM visible_curations
           GROUP BY action, entity_type, domain`,
        )
        .all(...cte.params);
      for (const row of rows) {
        const count = Number(row.c);
        const bucket = row.action === 'like' ? out.likes : out.marks;
        bucket[row.entity_type] = (bucket[row.entity_type] || 0) + count;
        bucket.total += count;
        if (row.domain && row.domain in bucket.byDomain) {
          bucket.byDomain[row.domain] += count;
        }
      }
      return out;
    });
  }

  listCurationsByDomain(
    action,
    {
      domain = 'all',
      subType = 'all',
      sort = 'recent',
      order = null,
      page = 1,
      pageSize = DEFAULT_PAGE_SIZE,
      excludeSeriesIds = [],
    } = {},
  ) {
    if (!CURATION_ACTIONS.includes(action)) {
      throw Object.assign(new Error(`Invalid curation action: ${action}`), {
        status: 400,
      });
    }
    if (domain !== 'all' && !VALID_DOMAINS.includes(domain)) {
      throw Object.assign(new Error(`Invalid curation domain: ${domain}`), {
        status: 400,
      });
    }
    if (subType !== 'all' && !ENTITY_TYPES.includes(subType)) {
      throw Object.assign(new Error(`Invalid curation subType: ${subType}`), {
        status: 400,
      });
    }

    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const paging = clampPage(page, pageSize);
    const dir = (defaultDir) =>
      order === 'asc' ? 'ASC' : order === 'desc' ? 'DESC' : defaultDir;
    const cte = this.#buildVisibleCurationsCte(exclIds);

    const domainCounts = {
      all: 0,
      visual: 0,
      cinema: 0,
      timeline: 0,
      books: 0,
      courses: 0,
      radio: 0,
    };
    for (const r of this.db
      .prepare(
        `${cte.sql}
         SELECT domain, COUNT(*) AS c
         FROM visible_curations
         WHERE action = ?
         GROUP BY domain`,
      )
      .all(...cte.params, action)) {
      const c = Number(r.c);
      if (r.domain in domainCounts) domainCounts[r.domain] = c;
      domainCounts.all += c;
    }

    const subTypeCounts = {};
    const subWhere = ['action = ?'];
    const subParams = [action];
    if (domain !== 'all') {
      subWhere.push('domain = ?');
      subParams.push(domain);
    }
    for (const r of this.db
      .prepare(
        `${cte.sql}
         SELECT entity_type, COUNT(*) AS c
         FROM visible_curations
         WHERE ${subWhere.join(' AND ')}
         GROUP BY entity_type`,
      )
      .all(...cte.params, ...subParams)) {
      subTypeCounts[r.entity_type] = Number(r.c);
    }

    const listWhere = [...subWhere];
    const listParams = [...subParams];
    if (subType !== 'all') {
      listWhere.push('entity_type = ?');
      listParams.push(subType);
    }
    const orderBy =
      sort === 'name'
        ? `sort_name COLLATE NOCASE ${dir('ASC')}, entity_id ASC`
        : `created_at ${dir('DESC')}, entity_id ASC`;

    const total = this.db
      .prepare(
        `${cte.sql}
         SELECT COUNT(*) AS c
         FROM visible_curations
         WHERE ${listWhere.join(' AND ')}`,
      )
      .get(...cte.params, ...listParams).c;
    const meta = pageMeta(Number(total), paging.page, paging.pageSize);
    const pageRows = this.db
      .prepare(
        `${cte.sql}
         SELECT entity_type, entity_id, domain, created_at, note
         FROM visible_curations
         WHERE ${listWhere.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...cte.params, ...listParams, meta.pageSize, meta.offset);

    const hydratedMap = this.#hydrateCuratedEntities(pageRows, exclIds);
    const items = [];
    for (const r of pageRows) {
      const entity = hydratedMap.get(`${r.entity_type}:${r.entity_id}`);
      if (!entity) continue;
      items.push({
        entityType: r.entity_type,
        domain: r.domain,
        id: r.entity_id,
        curatedAt: Number(r.created_at),
        note: r.note ?? null,
        item: {
          ...entity,
          curatedAt: Number(r.created_at),
          note: r.note ?? null,
        },
      });
    }

    return {
      items,
      total: meta.total,
      page: meta.page,
      pageSize: meta.pageSize,
      pages: meta.pages,
      start: meta.start,
      end: meta.end,
      domainCounts,
      subTypeCounts,
    };
  }

  #hydrateCuratedEntities(rows, excludeSeriesIds = []) {
    const out = new Map();
    if (!rows.length) return out;
    const byType = new Map();
    for (const r of rows) {
      let set = byType.get(r.entity_type);
      if (!set) {
        set = new Set();
        byType.set(r.entity_type, set);
      }
      set.add(r.entity_id);
    }
    const exclIds = normalizeExcludeIds(excludeSeriesIds);
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const excl = (col) =>
      exclIds.length ? `AND ${col} NOT IN (${exclPh})` : '';

    if (byType.has('series')) {
      const ids = [...byType.get('series')];
      for (const r of this.db
        .prepare(`SELECT * FROM series WHERE id IN (${sqlPlaceholders(ids)})`)
        .all(...ids)) {
        out.set(`series:${r.id}`, this.#hydrateSeries(r));
      }
    }
    if (byType.has('model')) {
      const ids = [...byType.get('model')];
      const mRows = this.db
        .prepare(
          `SELECT m.*,
                  (SELECT COUNT(*) FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}) AS album_count,
                  (SELECT COALESCE(SUM(a.image_count), 0) FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}) AS image_count,
                  (SELECT COUNT(*) FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id = m.id AND v.present = 1 AND s.enabled = 1 ${excl('v.series_id')}) AS video_count,
                  (COALESCE((SELECT SUM(a.size_bytes) FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}), 0)
                   + COALESCE((SELECT SUM(COALESCE(v.size_bytes, 0)) FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id = m.id AND v.present = 1 AND s.enabled = 1 ${excl('v.series_id')}), 0)) AS size_bytes,
                  (SELECT MIN(a.issue_number) FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}) AS first_issue,
                  (SELECT MAX(a.issue_number) FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}) AS latest_issue,
                  ${curationExistsSql('model', 'm.id', 'like')} AS liked,
                  ${curationExistsSql('model', 'm.id', 'mark')} AS marked,
                  ${curationNoteSql('model', 'm.id', 'mark')} AS mark_note
           FROM models m
           WHERE m.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...exclIds,
          ...ids,
        );
      for (const card of this.#hydrateModelCards(mRows, {
        excludeSeriesIds: exclIds,
      })) {
        out.set(`model:${card.id}`, card);
      }
    }
    if (byType.has('album')) {
      const ids = [...byType.get('album')];
      for (const r of this.db
        .prepare(
          `SELECT a.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                  ${curationExistsSql('album', 'a.id', 'like')} AS liked,
                  ${curationExistsSql('album', 'a.id', 'mark')} AS marked,
                  ${curationNoteSql('album', 'a.id', 'mark')} AS mark_note
           FROM albums a
           JOIN series s ON s.id = a.series_id
           JOIN models m ON m.id = a.model_id
           WHERE a.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`album:${r.id}`, this.#formatAlbumRow(r));
      }
    }
    if (byType.has('video')) {
      const ids = [...byType.get('video')];
      for (const r of this.db
        .prepare(
          `SELECT v.*, s.name AS series_name, m.name AS model_name, m.canonical_key AS model_key,
                  ${curationExistsSql('video', 'v.id', 'like')} AS liked,
                  ${curationExistsSql('video', 'v.id', 'mark')} AS marked,
                  ${curationNoteSql('video', 'v.id', 'mark')} AS mark_note
           FROM videos v
           JOIN series s ON s.id = v.series_id
           JOIN models m ON m.id = v.model_id
           WHERE v.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`video:${r.id}`, this.#formatVideoRow(r));
      }
    }
    if (byType.has('image')) {
      const ids = [...byType.get('image')];
      for (const r of this.db
        .prepare(
          `SELECT i.id, i.album_id, i.idx, i.filename, i.width, i.height,
                  a.rel_path AS album_path, a.title AS album_title, a.issue_number AS album_number, a.group_name AS album_group,
                  a.model_id, m.name AS model_name, a.series_id, s.name AS series_name,
                  ${curationExistsSql('image', 'i.id', 'like')} AS liked,
                  ${curationExistsSql('image', 'i.id', 'mark')} AS marked,
                  ${curationNoteSql('image', 'i.id', 'mark')} AS mark_note
           FROM images i
           JOIN albums a ON a.id = i.album_id
           JOIN series s ON s.id = a.series_id
           JOIN models m ON m.id = a.model_id
           WHERE i.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`image:${r.id}`, this.#formatImageRow(r));
      }
    }
    if (byType.has('title')) {
      const ids = [...byType.get('title')];
      const tRows = this.db
        .prepare(
          `SELECT t.*, s.name AS series_name, s.domain AS series_domain, s.ui_preset,
                  ${curationExistsSql('title', 't.id', 'like')} AS liked,
                  ${curationExistsSql('title', 't.id', 'mark')} AS marked,
                  ${curationNoteSql('title', 't.id', 'mark')} AS mark_note
           FROM media_titles t
           JOIN series s ON s.id = t.series_id
           WHERE t.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids);
      const artMap = this.#loadArtworkMap('title', ids);
      for (const r of tRows) {
        out.set(`title:${r.id}`, this.#formatCinemaTitleRow(r, artMap));
      }
    }
    if (byType.has('media_item')) {
      const ids = [...byType.get('media_item')];
      const miRows = this.db
        .prepare(
          `SELECT mi.*, s.name AS series_name, s.domain AS series_domain, t.title AS title_name, ms.season_number,
                  wp.position_sec, wp.duration_sec AS wp_duration_sec, wp.completed, wp.updated_at AS wp_updated_at,
                  ${curationExistsSql('media_item', 'mi.id', 'like')} AS liked,
                  ${curationExistsSql('media_item', 'mi.id', 'mark')} AS marked,
                  ${curationNoteSql('media_item', 'mi.id', 'mark')} AS mark_note
           FROM media_items mi
           JOIN media_titles t ON t.id = mi.title_id
           JOIN series s ON s.id = mi.series_id
           LEFT JOIN media_seasons ms ON ms.id = mi.season_id
           LEFT JOIN watch_progress wp ON wp.item_id = mi.id
           WHERE mi.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids);
      const titleArtMap = this.#loadArtworkMap('title', [
        ...new Set(miRows.map((r) => r.title_id)),
      ]);
      const attsByItem = new Map();
      for (const ar of this.db
        .prepare(
          `SELECT * FROM media_attachments WHERE item_id IN (${sqlPlaceholders(ids)}) ORDER BY filename COLLATE NOCASE ASC`,
        )
        .all(...ids)) {
        const list = attsByItem.get(ar.item_id) || [];
        list.push(this.#formatMediaAttachmentRow(ar));
        attsByItem.set(ar.item_id, list);
      }
      for (const r of miRows) {
        const progress =
          r.position_sec !== null && r.position_sec !== undefined
            ? {
                positionSec: Number(r.position_sec || 0),
                durationSec: Number(r.wp_duration_sec || r.duration_sec || 0),
                completed: !!r.completed,
                updatedAt: Number(r.wp_updated_at || 0),
              }
            : null;
        out.set(`media_item:${r.id}`, {
          ...this.#formatCinemaItemRow(
            r,
            [],
            progress,
            null,
            attsByItem.get(r.id) || [],
          ),
          posterUrl: titleArtMap.get(r.title_id)?.poster?.url || null,
        });
      }
    }
    if (byType.has('timeline_event')) {
      const ids = [...byType.get('timeline_event')];
      for (const r of this.db
        .prepare(
          `SELECT e.*, s.name AS series_name,
                  ${curationExistsSql('timeline_event', 'e.id', 'like')} AS liked,
                  ${curationExistsSql('timeline_event', 'e.id', 'mark')} AS marked,
                  ${curationNoteSql('timeline_event', 'e.id', 'mark')} AS mark_note
           FROM timeline_events e
           JOIN series s ON s.id = e.series_id
           WHERE e.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`timeline_event:${r.id}`, this.#formatTimelineEventRow(r));
      }
    }
    if (byType.has('timeline_asset')) {
      const ids = [...byType.get('timeline_asset')];
      for (const r of this.db
        .prepare(
          `SELECT a.*, s.name AS series_name,
                  e.title AS event_title, e.event_date, e.effective_date,
                  ${curationExistsSql('timeline_asset', 'a.id', 'like')} AS liked,
                  ${curationExistsSql('timeline_asset', 'a.id', 'mark')} AS marked,
                  ${curationNoteSql('timeline_asset', 'a.id', 'mark')} AS mark_note
           FROM timeline_assets a
           JOIN timeline_events e ON e.id = a.event_id
           JOIN series s ON s.id = a.series_id
           WHERE a.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`timeline_asset:${r.id}`, this.#formatTimelineAssetRow(r));
      }
    }
    if (byType.has('book')) {
      const ids = [...byType.get('book')];
      for (const r of this.db
        .prepare(
          `SELECT b.*, s.name AS series_name,
                  ${curationExistsSql('book', 'b.id', 'like')} AS liked,
                  ${curationExistsSql('book', 'b.id', 'mark')} AS marked,
                  ${curationNoteSql('book', 'b.id', 'mark')} AS mark_note
           FROM books b
           JOIN series s ON s.id = b.series_id
           WHERE b.id IN (${sqlPlaceholders(ids)})`,
        )
        .all(...ids)) {
        out.set(`book:${r.id}`, this.#formatBookRow(r));
      }
    }
    return out;
  }

  listCurations(
    action,
    entityType,
    {
      domain = null,
      excludeSeriesIds = [],
      sort = 'recent',
      order = null,
      page = 1,
      pageSize = DEFAULT_PAGE_SIZE,
    } = {},
  ) {
    validateCurationArgs(action, entityType);
    const res = this.listCurationsByDomain(action, {
      domain: domain && domain !== 'all' ? domain : 'all',
      subType: entityType,
      sort,
      order,
      page,
      pageSize,
      excludeSeriesIds,
    });
    return {
      items: res.items.map((e) => e.item),
      total: res.total,
      page: res.page,
      pageSize: res.pageSize,
      pages: res.pages,
      start: res.start,
      end: res.end,
    };
  }

  // ── Global Search (All 5 Layers) ─────────────────────────────────────────

  search(
    q,
    {
      types = null,
      domain = null,
      excludeSeriesIds = [],
      limit = 6,
      page = 1,
      pageSize = DEFAULT_PAGE_SIZE,
      mode = 'palette',
    } = {},
  ) {
    let activeTypes = [...ENTITY_TYPES];
    if (types !== null && types !== undefined) {
      const requested = Array.isArray(types) ? types : [types];
      for (const t of requested) {
        if (!ENTITY_TYPES.includes(t)) {
          throw Object.assign(new Error(`Invalid search entity type: ${t}`), {
            status: 400,
          });
        }
      }
      if (requested.length) activeTypes = [...new Set(requested)];
    }
    const activeDomain =
      domain && domain !== 'all'
        ? VALID_DOMAINS.includes(domain)
          ? domain
          : (() => {
              throw Object.assign(
                new Error(`Invalid search domain: ${domain}`),
                { status: 400 },
              );
            })()
        : null;
    const exclIds = normalizeExcludeIds(excludeSeriesIds);

    const clean = String(q || '').trim();
    const emptyCounts = {
      series: 0,
      model: 0,
      album: 0,
      video: 0,
      image: 0,
      title: 0,
      media_item: 0,
      timeline_event: 0,
      timeline_asset: 0,
      book: 0,
      total: 0,
    };
    const emptyDomains = {
      visual: 0,
      cinema: 0,
      timeline: 0,
      books: 0,
      courses: 0,
      radio: 0,
    };
    if (!clean) {
      return {
        query: '',
        counts: emptyCounts,
        domainCounts: emptyDomains,
        excludedLockedCount: exclIds.length,
        series: [],
        models: [],
        albums: [],
        videos: [],
        images: [],
        titles: [],
        mediaItems: [],
        timelineEvents: [],
        timelineAssets: [],
        books: [],
      };
    }

    const tokens = queryTokens(clean);
    const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
    const exclCond = (col) =>
      exclIds.length ? `AND ${col} NOT IN (${exclPh})` : '';

    const allSeriesMatches = (() => {
      const p = [];
      const cond = tokenWhere(['id', 'name'], tokens, p);
      const rows = this.db
        .prepare(
          `SELECT * FROM series WHERE enabled = 1 ${exclCond('id')} AND ${cond} ORDER BY sort_order, name COLLATE NOCASE, id ASC`,
        )
        .all(...exclIds, ...p);
      return rows.map((r) => this.#hydrateSeries(r));
    })();
    const seriesMatches = activeDomain
      ? allSeriesMatches.filter((s) => s.domain === activeDomain)
      : allSeriesMatches;

    const paging =
      mode === 'palette'
        ? {
            page: 1,
            pageSize: Math.min(20, Math.max(1, Math.trunc(Number(limit) || 6))),
          }
        : clampPage(page, pageSize);

    const seriesMeta = pageMeta(
      seriesMatches.length,
      paging.page,
      paging.pageSize,
    );
    const pagedSeries = seriesMatches.slice(
      seriesMeta.offset,
      seriesMeta.offset + seriesMeta.pageSize,
    );

    const wantsVisual = !activeDomain || activeDomain === 'visual';
    const wantsTimeline = !activeDomain || activeDomain === 'timeline';
    const wantsBooks = !activeDomain || activeDomain === 'books';
    const wantsTitleDomain =
      !activeDomain ||
      activeDomain === 'cinema' ||
      activeDomain === 'courses' ||
      activeDomain === 'radio';

    const modelRes = this.listModels({
      q: clean,
      includeFree: true,
      excludeSeriesIds: exclIds,
      page: wantsVisual && activeTypes.includes('model') ? paging.page : 1,
      pageSize:
        wantsVisual && activeTypes.includes('model') ? paging.pageSize : 1,
    });
    const albumRes = this.listAlbums({
      q: clean,
      includeFree: true,
      excludeSeriesIds: exclIds,
      page: wantsVisual && activeTypes.includes('album') ? paging.page : 1,
      pageSize:
        wantsVisual && activeTypes.includes('album') ? paging.pageSize : 1,
    });
    const videoRes = this.listVideos({
      q: clean,
      excludeSeriesIds: exclIds,
      page: wantsVisual && activeTypes.includes('video') ? paging.page : 1,
      pageSize:
        wantsVisual && activeTypes.includes('video') ? paging.pageSize : 1,
    });
    const imageRes = this.listImages({
      q: clean,
      excludeSeriesIds: exclIds,
      page: wantsVisual && activeTypes.includes('image') ? paging.page : 1,
      pageSize:
        wantsVisual && activeTypes.includes('image') ? paging.pageSize : 1,
    });
    const titleRes = this.listCinemaTitles({
      q: clean,
      domain:
        activeDomain === 'cinema' ||
        activeDomain === 'courses' ||
        activeDomain === 'radio'
          ? activeDomain
          : null,
      excludeSeriesIds: exclIds,
      page: wantsTitleDomain && activeTypes.includes('title') ? paging.page : 1,
      pageSize:
        wantsTitleDomain && activeTypes.includes('title') ? paging.pageSize : 1,
    });
    const mediaItemRes = this.listMediaItems({
      q: clean,
      domain:
        activeDomain === 'cinema' ||
        activeDomain === 'courses' ||
        activeDomain === 'radio'
          ? activeDomain
          : null,
      excludeSeriesIds: exclIds,
      page:
        wantsTitleDomain && activeTypes.includes('media_item')
          ? paging.page
          : 1,
      pageSize:
        wantsTitleDomain && activeTypes.includes('media_item')
          ? paging.pageSize
          : 1,
    });
    const timelineEventRes = this.listTimelineEvents({
      q: clean,
      excludeSeriesIds: exclIds,
      page:
        wantsTimeline && activeTypes.includes('timeline_event')
          ? paging.page
          : 1,
      pageSize:
        wantsTimeline && activeTypes.includes('timeline_event')
          ? paging.pageSize
          : 1,
    });
    const timelineAssetRes = this.listTimelineAssets({
      q: clean,
      excludeSeriesIds: exclIds,
      page:
        wantsTimeline && activeTypes.includes('timeline_asset')
          ? paging.page
          : 1,
      pageSize:
        wantsTimeline && activeTypes.includes('timeline_asset')
          ? paging.pageSize
          : 1,
    });
    const bookRes = this.listBooks({
      q: clean,
      excludeSeriesIds: exclIds,
      page: wantsBooks && activeTypes.includes('book') ? paging.page : 1,
      pageSize:
        wantsBooks && activeTypes.includes('book') ? paging.pageSize : 1,
    });

    const domainCounts = { ...emptyDomains };
    for (const s of allSeriesMatches) {
      if (s.domain in domainCounts) domainCounts[s.domain] += 1;
    }
    domainCounts.visual +=
      modelRes.total + albumRes.total + videoRes.total + imageRes.total;
    domainCounts.timeline += timelineEventRes.total + timelineAssetRes.total;
    domainCounts.books += bookRes.total;

    // Cross-domain counts for media_titles and media_items (cinema / courses / radio).
    const titleWhere = ['t.present = 1', 's.enabled = 1'];
    const titleParams = [];
    if (exclIds.length) {
      titleWhere.push(`t.series_id NOT IN (${exclPh})`);
      titleParams.push(...exclIds);
    }
    for (const token of tokens) {
      const pattern = `%${escapeLike(token)}%`;
      titleWhere.push(
        `(t.title LIKE ? ESCAPE '\\' OR t.original_title LIKE ? ESCAPE '\\' OR t.raw_name LIKE ? ESCAPE '\\' OR COALESCE(t.collection_name, '') LIKE ? ESCAPE '\\' OR COALESCE(t.genres_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.directors_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.cast_json, '') LIKE ? ESCAPE '\\' OR COALESCE(t.overview, '') LIKE ? ESCAPE '\\' OR CAST(COALESCE(t.year, '') AS TEXT) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM media_items mi WHERE mi.title_id = t.id AND mi.present = 1 AND (mi.filename LIKE ? ESCAPE '\\' OR mi.title LIKE ? ESCAPE '\\' OR mi.episode_name LIKE ? ESCAPE '\\')))`,
      );
      titleParams.push(
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
      );
    }
    let totalTitlesAllDomains = 0;
    for (const r of this.db
      .prepare(
        `SELECT s.domain, COUNT(*) AS c FROM media_titles t JOIN series s ON s.id = t.series_id WHERE ${titleWhere.join(' AND ')} GROUP BY s.domain`,
      )
      .all(...titleParams)) {
      const c = Number(r.c);
      totalTitlesAllDomains += c;
      if (r.domain in domainCounts) domainCounts[r.domain] += c;
    }

    const miWhere = ['mi.present = 1', 't.present = 1', 's.enabled = 1'];
    const miParams = [];
    if (exclIds.length) {
      miWhere.push(`mi.series_id NOT IN (${exclPh})`);
      miParams.push(...exclIds);
    }
    miWhere.push(
      tokenWhere(
        [
          'mi.title',
          'mi.episode_name',
          'mi.filename',
          't.title',
          't.original_title',
        ],
        tokens,
        miParams,
      ),
    );
    let totalMediaItemsAllDomains = 0;
    for (const r of this.db
      .prepare(
        `SELECT s.domain, COUNT(*) AS c
         FROM media_items mi
         JOIN media_titles t ON t.id = mi.title_id
         JOIN series s ON s.id = mi.series_id
         WHERE ${miWhere.join(' AND ')}
         GROUP BY s.domain`,
      )
      .all(...miParams)) {
      const c = Number(r.c);
      totalMediaItemsAllDomains += c;
      if (r.domain in domainCounts) domainCounts[r.domain] += c;
    }

    const counts = {
      series: allSeriesMatches.length,
      model: modelRes.total,
      album: albumRes.total,
      video: videoRes.total,
      image: imageRes.total,
      title: totalTitlesAllDomains,
      media_item: totalMediaItemsAllDomains,
      timeline_event: timelineEventRes.total,
      timeline_asset: timelineAssetRes.total,
      book: bookRes.total,
      total:
        allSeriesMatches.length +
        modelRes.total +
        albumRes.total +
        videoRes.total +
        imageRes.total +
        totalTitlesAllDomains +
        totalMediaItemsAllDomains +
        timelineEventRes.total +
        timelineAssetRes.total +
        bookRes.total,
    };

    return {
      query: clean,
      counts,
      domainCounts,
      excludedLockedCount: exclIds.length,
      series: activeTypes.includes('series') ? pagedSeries : [],
      models:
        wantsVisual && activeTypes.includes('model') ? modelRes.items : [],
      albums:
        wantsVisual && activeTypes.includes('album') ? albumRes.items : [],
      videos:
        wantsVisual && activeTypes.includes('video') ? videoRes.items : [],
      images:
        wantsVisual && activeTypes.includes('image') ? imageRes.items : [],
      titles:
        wantsTitleDomain && activeTypes.includes('title') ? titleRes.items : [],
      mediaItems:
        wantsTitleDomain && activeTypes.includes('media_item')
          ? mediaItemRes.items
          : [],
      timelineEvents:
        wantsTimeline && activeTypes.includes('timeline_event')
          ? timelineEventRes.items
          : [],
      timelineAssets:
        wantsTimeline && activeTypes.includes('timeline_asset')
          ? timelineAssetRes.items
          : [],
      books: wantsBooks && activeTypes.includes('book') ? bookRes.items : [],
      ...(mode === 'page' && activeTypes.length === 1
        ? {
            pagination:
              activeTypes[0] === 'series'
                ? seriesMeta
                : activeTypes[0] === 'model'
                  ? pageMeta(modelRes.total, modelRes.page, modelRes.pageSize)
                  : activeTypes[0] === 'album'
                    ? pageMeta(albumRes.total, albumRes.page, albumRes.pageSize)
                    : activeTypes[0] === 'video'
                      ? pageMeta(
                          videoRes.total,
                          videoRes.page,
                          videoRes.pageSize,
                        )
                      : activeTypes[0] === 'title'
                        ? pageMeta(
                            titleRes.total,
                            titleRes.page,
                            titleRes.pageSize,
                          )
                        : activeTypes[0] === 'media_item'
                          ? pageMeta(
                              mediaItemRes.total,
                              mediaItemRes.page,
                              mediaItemRes.pageSize,
                            )
                          : activeTypes[0] === 'timeline_event'
                            ? pageMeta(
                                timelineEventRes.total,
                                timelineEventRes.page,
                                timelineEventRes.pageSize,
                              )
                            : activeTypes[0] === 'timeline_asset'
                              ? pageMeta(
                                  timelineAssetRes.total,
                                  timelineAssetRes.page,
                                  timelineAssetRes.pageSize,
                                )
                              : activeTypes[0] === 'book'
                                ? pageMeta(
                                    bookRes.total,
                                    bookRes.page,
                                    bookRes.pageSize,
                                  )
                                : pageMeta(
                                    imageRes.total,
                                    imageRes.page,
                                    imageRes.pageSize,
                                  ),
          }
        : {}),
    };
  }

  // ── Global Stats & Doctor ────────────────────────────────────────────────

  stats({ excludeSeriesIds = [] } = {}) {
    return this.#readSnapshot(() => {
      const exclIds = normalizeExcludeIds(excludeSeriesIds);
      const exclPh = exclIds.length ? sqlPlaceholders(exclIds) : '';
      const excl = (col) =>
        exclIds.length ? `AND ${col} NOT IN (${exclPh})` : '';

      const seriesCount = this.db
        .prepare(
          `SELECT COUNT(*) AS c FROM series WHERE enabled = 1 ${excl('id')}`,
        )
        .get(...exclIds).c;
      const modelCount = this.db
        .prepare(
          `SELECT COUNT(DISTINCT m.id) AS c
           FROM models m
           WHERE m.is_free = 0
             AND (EXISTS (SELECT 1 FROM albums a JOIN series s ON s.id = a.series_id WHERE a.model_id = m.id AND a.present = 1 AND s.enabled = 1 ${excl('a.series_id')})
               OR EXISTS (SELECT 1 FROM videos v JOIN series s ON s.id = v.series_id WHERE v.model_id = m.id AND v.present = 1 AND s.enabled = 1 ${excl('v.series_id')}))`,
        )
        .get(...exclIds, ...exclIds).c;
      const albumStats = this.db
        .prepare(
          `SELECT COUNT(*) AS albums,
                  COALESCE(SUM(a.image_count), 0) AS images,
                  COALESCE(SUM(a.size_bytes), 0) AS album_bytes
           FROM albums a JOIN series s ON s.id = a.series_id
           WHERE a.present = 1 AND s.enabled = 1 ${excl('a.series_id')}`,
        )
        .get(...exclIds);
      const videoStats = this.db
        .prepare(
          `SELECT COUNT(*) AS c,
                  COALESCE(SUM(COALESCE(v.size_bytes, 0)), 0) AS video_bytes
           FROM videos v JOIN series s ON s.id = v.series_id
           WHERE v.present = 1 AND s.enabled = 1 ${excl('v.series_id')}`,
        )
        .get(...exclIds);
      const cinemaStats = this.db
        .prepare(
          `SELECT COUNT(*) AS titles,
                  COALESCE(SUM(t.season_count), 0) AS seasons,
                  COALESCE(SUM(t.item_count), 0) AS media_items,
                  COALESCE(SUM(t.subtitle_count), 0) AS subtitles,
                  COALESCE(SUM(t.size_bytes), 0) AS cinema_bytes
           FROM media_titles t JOIN series s ON s.id = t.series_id
           WHERE t.present = 1 AND s.enabled = 1 ${excl('t.series_id')}`,
        )
        .get(...exclIds);
      const timelineStats = this.db
        .prepare(
          `SELECT COUNT(*) AS events,
                  COUNT(DISTINCT e.year) AS years,
                  COALESCE(SUM(e.asset_count), 0) AS assets,
                  COALESCE(SUM(e.size_bytes), 0) AS tl_bytes
           FROM timeline_events e JOIN series s ON s.id = e.series_id
           WHERE e.present = 1 AND s.enabled = 1 ${excl('e.series_id')}`,
        )
        .get(...exclIds);
      const bookStats = this.db
        .prepare(
          `SELECT COUNT(*) AS books,
                  COALESCE(SUM(b.volume_count), 0) AS book_files,
                  COALESCE(SUM(b.size_bytes), 0) AS book_bytes
           FROM books b JOIN series s ON s.id = b.series_id
           WHERE b.present = 1 AND s.enabled = 1 ${excl('b.series_id')}`,
        )
        .get(...exclIds);
      return {
        series: Number(seriesCount),
        models: Number(modelCount),
        albums: Number(albumStats.albums),
        videos: Number(videoStats.c),
        images: Number(albumStats.images),
        titles: Number(cinemaStats.titles),
        seasons: Number(cinemaStats.seasons),
        mediaItems: Number(cinemaStats.media_items),
        subtitles: Number(cinemaStats.subtitles),
        timelineEvents: Number(timelineStats.events),
        timelineYears: Number(timelineStats.years),
        timelineAssets: Number(timelineStats.assets),
        books: Number(bookStats.books),
        bookFiles: Number(bookStats.book_files),
        sizeBytes:
          Number(albumStats.album_bytes) +
          Number(videoStats.video_bytes) +
          Number(cinemaStats.cinema_bytes) +
          Number(timelineStats.tl_bytes) +
          Number(bookStats.book_bytes),
        curations: this.getCurationSummary({ excludeSeriesIds: exclIds }),
        lastScan: this.lastScanRun(),
        indexRevision: this.getIndexRevision(),
      };
    });
  }

  doctor({ pruneOrphans = false } = {}) {
    let report;
    this.transaction(() => {
      const missingSources = this.db
        .prepare(
          `SELECT s.id AS series_id, s.name AS series_name, ss.dir, ss.kind, ss.group_name
           FROM series_sources ss
           JOIN series s ON s.id = ss.series_id
           WHERE s.enabled = 1 AND ss.found = 0`,
        )
        .all()
        .map((r) => ({ ...r }));

      const orphanCurations = this.db
        .prepare(
          `SELECT entity_type, entity_id, action
           FROM curations
           WHERE ${ORPHAN_CURATION_PREDICATE}`,
        )
        .all()
        .map((r) => ({
          entityType: r.entity_type,
          entityId: r.entity_id,
          action: r.action,
        }));

      const uncachedDimensions = this.db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM images i JOIN albums a ON a.id = i.album_id
           WHERE a.present = 1 AND (i.width IS NULL OR i.height IS NULL)`,
        )
        .get().c;
      const uncachedTimelineDimensions = this.db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM timeline_assets a
           JOIN timeline_events e ON e.id = a.event_id
           WHERE a.present = 1 AND e.present = 1
             AND a.kind IN ('photo', 'live_photo', 'raw_photo')
             AND (a.width IS NULL OR a.height IS NULL)`,
        )
        .get().c;

      let pruned = 0;
      if (pruneOrphans) {
        pruned = Number(
          this.db
            .prepare(`DELETE FROM curations WHERE ${ORPHAN_CURATION_PREDICATE}`)
            .run().changes,
        );
        if (pruned > 0) this.bumpCurationRevision();
      }

      report = {
        ok: missingSources.length === 0 && orphanCurations.length === 0,
        missingSources,
        orphanCurations,
        prunedOrphans: pruned,
        uncachedDimensions: Number(uncachedDimensions),
        uncachedTimelineDimensions: Number(uncachedTimelineDimensions),
        lastScan: this.lastScanRun(),
      };
    });
    return report;
  }
}

export function openRepository(dbPath, options = {}) {
  return new FolioRepository(dbPath, options);
}
