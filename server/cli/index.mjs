import path from 'node:path';
import { DEFAULT_PAGE_SIZE, openRepository } from '../domain/db.mjs';
import { ENTITY_TYPES } from '../domain/schema.mjs';
import { safePath, scan, verifyArchiveRoot } from '../domain/scanner.mjs';
import { readImageDimensions } from '../http/dimensions.mjs';
import { readExifMetaSync } from '../http/exif.mjs';
import { MetadataService } from '../http/metadata.mjs';
import { maskSecretToken } from '../domain/metadata.mjs';

const BOOL_FLAGS = new Set([
  'json',
  'help',
  'all',
  'dimensions',
  'prune-orphans',
  'cross-series',
  'liked',
  'marked',
  'dry-run',
  'with-images',
  'abs-path',
  'enabled',
  'disabled',
  'include-free',
  'has-raw',
  'has-live',
  'has-video',
  'raw-only',
  'multi-volume',
]);

const VALUE_FLAGS = new Set([
  'data-dir',
  'media-root',
  'series',
  'type',
  'limit',
  'page',
  'name',
  'domain',
  'preset',
  'root',
  'path',
  'adapter',
  'photo-pattern',
  'video-pattern',
  'dir',
  'kind',
  'group',
  'resolution',
  'container',
  'hdr',
  'subtitles',
  'playable',
  'min-year',
  'max-year',
  'min-items',
  'max-items',
  'year',
  'event',
  'q',
  'letter',
  'sort',
  'order',
  'model',
  'album',
  'note',
  'tmdb',
  'mode',
  'match-status',
  'category',
  'format',
  'author',
]);

const GLOBAL_FLAGS = new Set(['data-dir', 'media-root', 'json', 'help']);
const ALLOW_EMPTY_VALUE_FLAGS = new Set([
  'photo-pattern',
  'video-pattern',
  'note',
]);

const COMMAND_ARITY = {
  status: [1, 1],
  scan: [1, 1],
  doctor: [1, 1],
  search: [2, Infinity],
  'series:list': [2, 2],
  'series:show': [3, 3],
  'series:add': [3, 3],
  'series:enable': [3, 3],
  'series:disable': [3, 3],
  'series:rm': [3, 3],
  'series:source:add': [4, 4],
  'series:source:rm': [4, 4],
  'root:list': [2, 2],
  'root:add': [3, 3],
  'root:rm': [3, 3],
  'titles:list': [2, 2],
  'titles:show': [3, 3],
  'metadata:status': [2, 2],
  'metadata:test': [2, 2],
  'metadata:scrape': [2, 2],
  'metadata:review': [2, 2],
  'metadata:match': [3, 3],
  'metadata:unmatch': [3, 3],
  'metadata:unlock': [3, 3],
  'metadata:clear-cache': [2, 2],
  'timeline:years': [2, 2],
  'timeline:events': [2, 2],
  'timeline:event': [3, 3],
  'timeline:assets': [2, 2],
  'books:list': [2, 2],
  'books:stats': [2, 2],
  'books:show': [3, 3],
  'models:list': [2, 2],
  'models:show': [3, 3],
  'models:rename': [4, 4],
  'models:merge': [4, 4],
  'models:alias:list': [3, 4],
  'models:alias:add': [5, 5],
  'models:alias:rm': [4, 4],
  'albums:list': [2, 2],
  'albums:show': [3, 3],
  'videos:list': [2, 2],
  'images:list': [2, 2],
  'like:list': [2, 3],
  'like:add': [4, Infinity],
  'like:rm': [4, Infinity],
  'mark:list': [2, 3],
  'mark:add': [4, Infinity],
  'mark:rm': [4, Infinity],
  'config:get': [2, 3],
  'config:set': [4, 4],
  'session:clear': [2, 2],
};

const COMMAND_FLAGS = {
  status: [],
  scan: ['series', 'dimensions'],
  doctor: ['prune-orphans'],
  search: ['type', 'domain', 'limit', 'page'],
  'series:list': ['all'],
  'series:show': [],
  'series:add': [
    'name',
    'domain',
    'preset',
    'root',
    'adapter',
    'enabled',
    'disabled',
    'photo-pattern',
    'video-pattern',
    'dir',
    'group',
  ],
  'root:list': [],
  'root:add': ['name', 'path'],
  'root:rm': [],
  'titles:list': [
    'series',
    'q',
    'kind',
    'group',
    'resolution',
    'container',
    'hdr',
    'subtitles',
    'playable',
    'match-status',
    'min-year',
    'max-year',
    'min-items',
    'max-items',
    'letter',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'titles:show': [],
  'metadata:status': ['series'],
  'metadata:test': [],
  'metadata:scrape': ['series', 'mode', 'limit'],
  'metadata:review': ['series', 'limit'],
  'metadata:match': ['tmdb', 'type'],
  'metadata:unmatch': [],
  'metadata:unlock': [],
  'metadata:clear-cache': [],
  'timeline:years': ['series'],
  'timeline:events': [
    'series',
    'year',
    'q',
    'has-raw',
    'has-live',
    'has-video',
    'raw-only',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'timeline:event': [],
  'timeline:assets': [
    'series',
    'event',
    'year',
    'q',
    'kind',
    'has-raw',
    'has-live',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'books:list': [
    'series',
    'category',
    'format',
    'multi-volume',
    'author',
    'q',
    'letter',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'books:stats': ['series'],
  'books:show': [],
  'series:enable': [],
  'series:disable': [],
  'series:rm': [],
  'series:source:add': ['dir', 'kind', 'group'],
  'series:source:rm': ['dir'],
  'models:list': [
    'series',
    'cross-series',
    'q',
    'group',
    'kind',
    'letter',
    'liked',
    'marked',
    'include-free',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'models:show': ['series', 'page', 'limit'],
  'models:rename': [],
  'models:merge': ['dry-run'],
  'models:alias:list': [],
  'models:alias:add': [],
  'models:alias:rm': [],
  'albums:list': [
    'series',
    'model',
    'group',
    'q',
    'letter',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'albums:show': ['with-images'],
  'videos:list': [
    'series',
    'model',
    'group',
    'q',
    'liked',
    'marked',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'images:list': [
    'album',
    'series',
    'model',
    'q',
    'liked',
    'marked',
    'abs-path',
    'sort',
    'order',
    'page',
    'limit',
  ],
  'like:list': ['sort', 'order', 'page', 'limit'],
  'like:add': ['note'],
  'like:rm': [],
  'mark:list': ['sort', 'order', 'page', 'limit'],
  'mark:add': ['note'],
  'mark:rm': [],
  'config:get': [],
  'config:set': [],
  'session:clear': [],
};

function usageError(message) {
  return Object.assign(new Error(message), { exitCode: 2 });
}

function detectJsonFlag(argv) {
  let wantsJson = false;
  for (const token of argv) {
    if (token === '--') break;
    if (token === '--json' || token === '--json=true' || token === '--json=1') {
      wantsJson = true;
    } else if (token === '--json=false' || token === '--json=0') {
      wantsJson = false;
    }
  }
  return wantsJson;
}

function parseBoolValue(name, raw) {
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw usageError(`Invalid boolean value for --${name}: ${raw}`);
}

function parseFlagValue(name, rawVal) {
  if (!ALLOW_EMPTY_VALUE_FLAGS.has(name) && !String(rawVal).trim()) {
    throw usageError(`Empty value for --${name}`);
  }
  return rawVal;
}

function parsePositiveInt(name, raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw usageError(`Invalid integer for --${name}: ${raw}`);
  }
  return n;
}

export function parseArgv(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h') {
      flags.help = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const name = token.slice(2, eq);
        const rawVal = token.slice(eq + 1);
        if (BOOL_FLAGS.has(name)) {
          flags[name] = parseBoolValue(name, rawVal);
          continue;
        }
        if (VALUE_FLAGS.has(name)) {
          flags[name] = parseFlagValue(name, rawVal);
          continue;
        }
        throw usageError(`Unknown option: --${name}`);
      }
      const name = token.slice(2);
      if (BOOL_FLAGS.has(name)) {
        flags[name] = true;
        continue;
      }
      if (!VALUE_FLAGS.has(name)) {
        throw usageError(`Unknown option: --${name}`);
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw usageError(`Missing value for --${name}`);
      }
      flags[name] = parseFlagValue(name, next);
      i++;
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function resolveCommandKey(positionals) {
  const [cmd, sub, sub2] = positionals;
  if (!cmd) return null;
  if (['status', 'scan', 'doctor', 'search'].includes(cmd)) return cmd;
  if (cmd === 'series' && sub === 'source' && sub2)
    return `series:source:${sub2}`;
  if (cmd === 'models' && sub === 'alias' && sub2)
    return `models:alias:${sub2}`;
  if (sub) return `${cmd}:${sub}`;
  return cmd;
}

function validateCommand(key, positionals, flags) {
  const allowed = COMMAND_FLAGS[key];
  if (!allowed) {
    throw usageError(`Unknown command: ${positionals.slice(0, 2).join(' ')}`);
  }
  const cmdLabel = key.replace(/:/g, ' ');
  const permitted = new Set([...GLOBAL_FLAGS, ...allowed]);
  for (const name of Object.keys(flags)) {
    if (!permitted.has(name)) {
      throw usageError(`Unsupported option --${name} for ${cmdLabel}`);
    }
  }
  if (flags.enabled !== undefined && flags.disabled !== undefined) {
    throw usageError('Cannot pass both --enabled and --disabled');
  }
  if (flags.page !== undefined) parsePositiveInt('page', flags.page);
  if (flags.limit !== undefined) parsePositiveInt('limit', flags.limit);
  const [minPos, maxPos] = COMMAND_ARITY[key] || [1, Infinity];
  if (positionals.length < minPos) {
    throw usageError(`Missing required argument for ${cmdLabel}`);
  }
  if (positionals.length > maxPos) {
    const extra = positionals[maxPos];
    const hasBool = Object.keys(flags).some((name) => BOOL_FLAGS.has(name));
    const hint = hasBool ? ' (pass boolean values as --flag=true|false)' : '';
    throw usageError(`Unexpected argument "${extra}" for ${cmdLabel}${hint}`);
  }
}

function requireArg(value, label) {
  if (!value) throw usageError(`Missing required argument: ${label}`);
  return value;
}

const HELP_TEXT = `Folio CLI — SQLite archive & curation tool for NAS automation

Usage:
  folio <command> [subcommand] [args...] [options]

Global Options:
  --data-dir <path>      Data directory holding folio.db (default: $DATA_DIR or ./data)
  --media-root <path>    Command-scoped MEDIA_ROOT override (does not mutate DB settings)
  --json                 Emit machine-readable JSON to stdout
  -h, --help             Show this help

Commands:
  status                 Archive stats, DB path, curations summary and last scan
  scan                   Incremental scan of MEDIA_ROOT into SQLite
  doctor                 Inspect missing sources, orphan curations and uncached dimensions
  search <query>         Search across series, models, albums, videos and images
  series ...             list | show | add | enable | disable | rm | source add|rm
  root ...               list | add | rm
  titles ...             list | show
  metadata ...           status | test | scrape | review | match | unmatch | unlock | clear-cache
  timeline ...           years | events | event | assets
  books ...              list | stats | show
  models ...             list | show | rename | merge | alias list|add|rm
  albums ...             list | show
  videos ...             list
  images ...             list
  like ...               list | add | rm
  mark ...               list | add | rm
  config ...             get | set
  session clear          Revoke all active PIN sessions
`;

function formatHuman(data) {
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) {
    if (!data.length) return '(empty)';
    return JSON.stringify(data, null, 2);
  }
  return JSON.stringify(data, null, 2);
}

export async function runCli(argv, options = {}) {
  const {
    env = process.env,
    stdout = (s) => process.stdout.write(`${s}\n`),
    stderr = (s) => process.stderr.write(`${s}\n`),
  } = options;
  let parsed;
  try {
    parsed = parseArgv(argv);
  } catch (error) {
    const wantsJson = detectJsonFlag(argv);
    stderr(
      wantsJson
        ? JSON.stringify({
            error: error.message,
            exitCode: error.exitCode || 2,
          })
        : error.message,
    );
    return error.exitCode || 2;
  }

  const { positionals, flags } = parsed;
  const cmd = positionals[0];
  const emit = (payload) => {
    if (flags.json) stdout(JSON.stringify(payload));
    else stdout(formatHuman(payload));
  };
  const fail = (error) => {
    const exitCode =
      error.exitCode ||
      (error.status === 404
        ? 3
        : error.status === 400 || error.status === 409
          ? 2
          : 1);
    const message = error.message || String(error);
    stderr(flags.json ? JSON.stringify({ error: message, exitCode }) : message);
    return exitCode;
  };

  if (flags.help || cmd === 'help') {
    if (flags.json) {
      stdout(
        JSON.stringify({
          usage: 'folio <command> [subcommand] [args...] [options]',
          commands: Object.keys(COMMAND_FLAGS).map((k) => k.replace(/:/g, ' ')),
        }),
      );
    } else {
      stdout(HELP_TEXT.trimEnd());
    }
    return 0;
  }

  if (!cmd) {
    if (flags.json) {
      return fail(usageError('Missing command; pass --help for usage'));
    }
    stdout(HELP_TEXT.trimEnd());
    return 2;
  }

  const cmdKey = resolveCommandKey(positionals);
  try {
    validateCommand(cmdKey, positionals, flags);
  } catch (error) {
    return fail(error);
  }

  let repo = null;
  try {
    const dataDir = path.resolve(
      String(flags['data-dir'] || env.DATA_DIR || path.resolve('data')),
    );
    const dbPath = path.join(dataDir, 'folio.db');
    repo = openRepository(dbPath);
    // Command-scoped media root override NEVER mutates persisted DB settings.
    const effectiveMediaRoot = flags['media-root']
      ? path.resolve(String(flags['media-root']))
      : env.MEDIA_ROOT
        ? path.resolve(String(env.MEDIA_ROOT))
        : repo.getSetting('mediaRoot');

    const sub = positionals[1];

    if (cmd === 'status') {
      emit({
        dbPath,
        mediaRoot: effectiveMediaRoot,
        persistedMediaRoot: repo.getSetting('mediaRoot'),
        indexedRoot: repo.getMeta('indexed_root'),
        stats: repo.stats(),
      });
      return 0;
    }

    if (cmd === 'scan') {
      const result = await scan({
        repo,
        mediaRoot: effectiveMediaRoot,
        seriesId: flags.series ? String(flags.series) : null,
        readDimensions: flags.dimensions ? readImageDimensions : null,
        probeCoverDimensions: readImageDimensions,
        readExifMeta: readExifMetaSync,
        dataDir,
      });
      emit(result);
      return 0;
    }

    if (cmd === 'doctor') {
      emit(repo.doctor({ pruneOrphans: !!flags['prune-orphans'] }));
      return 0;
    }

    if (cmd === 'search') {
      const q = positionals.slice(1).join(' ').trim();
      if (!q) throw usageError('Usage: folio search <query>');
      const type = flags.type ? String(flags.type) : null;
      const domain = flags.domain ? String(flags.domain) : null;
      const result = repo.search(q, {
        types: type ? [type] : null,
        domain,
        mode: type || domain ? 'page' : 'palette',
        limit: Number(flags.limit || 10),
        page: Number(flags.page || 1),
        pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
      });
      emit(result);
      return 0;
    }

    if (cmd === 'root') {
      if (sub === 'list') {
        emit(repo.listRoots());
        return 0;
      }
      if (sub === 'add') {
        const id = requireArg(positionals[2], '<rootId>');
        const rootPath = requireArg(flags.path, '--path <dir>');
        emit(
          repo.upsertRoot({
            id,
            name: flags.name ? String(flags.name) : id,
            path: path.resolve(String(rootPath)),
          }),
        );
        return 0;
      }
      if (sub === 'rm') {
        const id = requireArg(positionals[2], '<rootId>');
        emit(repo.deleteRoot(id));
        return 0;
      }
    }

    if (cmd === 'titles') {
      if (sub === 'list') {
        const optInt = (v) =>
          v !== undefined && v !== '' && Number.isFinite(Number(v))
            ? Math.trunc(Number(v))
            : null;
        emit(
          repo.listCinemaTitles({
            seriesId: flags.series ? String(flags.series) : null,
            q: flags.q ? String(flags.q) : '',
            kind: flags.kind ? String(flags.kind) : null,
            group: flags.group ? String(flags.group) : null,
            resolution: flags.resolution ? String(flags.resolution) : null,
            container: flags.container ? String(flags.container) : null,
            hdr: flags.hdr ? String(flags.hdr) : null,
            subtitles: flags.subtitles ? String(flags.subtitles) : null,
            playable: flags.playable ? String(flags.playable) : null,
            matchStatus: flags['match-status']
              ? String(flags['match-status'])
              : null,
            minYear: optInt(flags['min-year']),
            maxYear: optInt(flags['max-year']),
            minItems: optInt(flags['min-items']),
            maxItems: optInt(flags['max-items']),
            letter: flags.letter ? String(flags.letter) : null,
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : 'title',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
            includeFacets: true,
          }),
        );
        return 0;
      }
      if (sub === 'show') {
        const id = requireArg(positionals[2], '<titleId>');
        const detail = repo.getCinemaTitle(id);
        if (!detail)
          throw Object.assign(new Error(`Title not found: ${id}`), {
            status: 404,
          });
        emit(detail);
        return 0;
      }
    }

    if (cmd === 'timeline') {
      if (sub === 'years') {
        const data = repo.getTimelineYears(
          flags.series ? String(flags.series) : null,
        );
        if (!data)
          throw Object.assign(
            new Error(`Timeline series not found: ${flags.series}`),
            { status: 404 },
          );
        emit(data);
        return 0;
      }
      if (sub === 'events') {
        emit(
          repo.listTimelineEvents({
            seriesId: flags.series ? String(flags.series) : null,
            year: flags.year !== undefined ? Number(flags.year) : null,
            q: flags.q ? String(flags.q) : '',
            hasRaw: !!flags['has-raw'],
            hasLive: !!flags['has-live'],
            hasVideo: !!flags['has-video'],
            rawOnly: !!flags['raw-only'],
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : 'date',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      if (sub === 'event') {
        const id = requireArg(positionals[2], '<eventId>');
        const detail = repo.getTimelineEvent(id);
        if (!detail)
          throw Object.assign(new Error(`Timeline event not found: ${id}`), {
            status: 404,
          });
        emit(detail);
        return 0;
      }
      if (sub === 'assets') {
        emit(
          repo.listTimelineAssets({
            seriesId: flags.series ? String(flags.series) : null,
            eventId: flags.event ? String(flags.event) : null,
            year: flags.year !== undefined ? Number(flags.year) : null,
            q: flags.q ? String(flags.q) : '',
            kind: flags.kind ? String(flags.kind) : 'all',
            hasRaw: !!flags['has-raw'],
            hasLive: !!flags['has-live'],
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : null,
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      throw usageError('Usage: folio timeline <years|events|event|assets>');
    }

    if (cmd === 'books') {
      if (sub === 'stats') {
        emit(
          repo.getBooksStats({
            seriesId: flags.series ? String(flags.series) : null,
          }),
        );
        return 0;
      }
      if (sub === 'list') {
        emit(
          repo.listBooks({
            seriesId: flags.series ? String(flags.series) : null,
            category: flags.category ? String(flags.category) : null,
            format: flags.format ? String(flags.format) : null,
            multiVolume: flags['multi-volume'] ? true : null,
            author: flags.author ? String(flags.author) : null,
            q: flags.q ? String(flags.q) : '',
            letter: flags.letter ? String(flags.letter) : '',
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : 'name',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      if (sub === 'show') {
        const id = requireArg(positionals[2], '<bookId>');
        const detail = repo.getBook(id);
        if (!detail)
          throw Object.assign(new Error(`Book not found: ${id}`), {
            status: 404,
          });
        emit(detail);
        return 0;
      }
      throw usageError('Usage: folio books <list|stats|show>');
    }

    if (cmd === 'series') {
      if (sub === 'list') {
        emit(repo.listSeries({ includeDisabled: !!flags.all }));
        return 0;
      }
      if (sub === 'show') {
        const id = requireArg(positionals[2], '<seriesId>');
        const item = repo.getSeries(id);
        if (!item)
          throw Object.assign(new Error(`Series not found: ${id}`), {
            status: 404,
          });
        emit(item);
        return 0;
      }
      if (sub === 'add') {
        const id = requireArg(positionals[2], '<seriesId>');
        const name = requireArg(flags.name, '--name <name>');
        const existingSeries = repo.getSeries(id);
        const patch = { id, name: String(name) };
        if (flags.domain !== undefined) patch.domain = String(flags.domain);
        if (flags.preset !== undefined) patch.uiPreset = String(flags.preset);
        if (flags.root !== undefined) patch.rootId = String(flags.root);
        if (flags.adapter !== undefined) patch.adapter = String(flags.adapter);
        if (flags.enabled !== undefined) patch.enabled = Boolean(flags.enabled);
        else if (flags.disabled !== undefined) patch.enabled = !flags.disabled;
        if (flags['photo-pattern'] !== undefined)
          patch.photoPattern = String(flags['photo-pattern']);
        if (flags['video-pattern'] !== undefined)
          patch.videoPattern = String(flags['video-pattern']);
        if (flags.dir !== undefined) {
          const defaultKind =
            patch.domain === 'books' || patch.adapter === 'books'
              ? 'books'
              : patch.domain === 'courses' || patch.adapter === 'courses'
                ? 'courses'
                : patch.domain === 'radio' || patch.adapter === 'radio'
                  ? 'radio'
                  : patch.domain === 'timeline' || patch.adapter === 'timeline'
                    ? 'timeline_year'
                    : 'cinema_folder';
          patch.sources = [
            {
              dir: String(flags.dir),
              kind: defaultKind,
              group: flags.group ? String(flags.group) : String(name),
            },
          ];
        } else if (!existingSeries) {
          if (patch.domain === 'timeline' || patch.adapter === 'timeline') {
            patch.sources = [
              { dir: '.', kind: 'timeline_year', group: 'Timeline' },
            ];
          } else if (patch.domain === 'books' || patch.adapter === 'books') {
            patch.sources = [{ dir: '.', kind: 'books', group: 'Books' }];
          }
        }
        emit(repo.upsertSeries(patch));
        return 0;
      }
      if (sub === 'enable' || sub === 'disable') {
        const id = requireArg(positionals[2], '<seriesId>');
        emit(repo.setSeriesEnabled(id, sub === 'enable'));
        return 0;
      }
      if (sub === 'rm') {
        const id = requireArg(positionals[2], '<seriesId>');
        emit(repo.deleteSeries(id));
        return 0;
      }
      if (sub === 'source') {
        const op = positionals[2];
        const seriesId = requireArg(positionals[3], '<seriesId>');
        if (op === 'add') {
          const dir = requireArg(flags.dir, '--dir <relDir>');
          const kind = requireArg(
            flags.kind,
            '--kind <photo|free|video|cinema_folder|cinema_tv|timeline_year|books|courses|radio>',
          );
          const group = requireArg(flags.group, '--group <groupName>');
          emit(
            repo.addSeriesSource(seriesId, {
              dir: String(dir),
              kind: String(kind),
              group: String(group),
            }),
          );
          return 0;
        }
        if (op === 'rm') {
          const dir = requireArg(flags.dir, '--dir <relDir>');
          emit(repo.removeSeriesSource(seriesId, String(dir)));
          return 0;
        }
      }
      throw usageError(
        'Usage: folio series <list|show|add|enable|disable|rm|source>',
      );
    }

    if (cmd === 'models') {
      if (sub === 'list') {
        emit(
          repo.listModels({
            seriesId: flags.series ? String(flags.series) : null,
            crossSeries: !!flags['cross-series'],
            q: flags.q ? String(flags.q) : '',
            group: flags.group ? String(flags.group) : 'all',
            kind: flags.kind ? String(flags.kind) : 'all',
            letter: flags.letter ? String(flags.letter) : '',
            liked: !!flags.liked,
            marked: !!flags.marked,
            includeFree: !!flags['include-free'],
            minAlbums:
              flags['min-albums'] !== undefined
                ? Number(flags['min-albums'])
                : null,
            maxAlbums:
              flags['max-albums'] !== undefined
                ? Number(flags['max-albums'])
                : null,
            sort: flags.sort ? String(flags.sort) : 'albums',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      if (sub === 'show') {
        const target = requireArg(positionals[2], '<modelId|key>');
        const seriesId = flags.series ? String(flags.series) : null;
        const model = repo.getModel(target, { seriesId });
        if (!model)
          throw Object.assign(new Error(`Model not found: ${target}`), {
            status: 404,
          });
        emit({
          model,
          albums: repo.listAlbums({
            modelId: model.id,
            seriesId,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
          videos: repo.listVideos({
            modelId: model.id,
            seriesId,
            page: 1,
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        });
        return 0;
      }
      if (sub === 'rename') {
        const target = requireArg(positionals[2], '<modelId|key>');
        const newName = requireArg(positionals[3], '<newName>');
        emit(repo.renameModel(target, newName));
        return 0;
      }
      if (sub === 'merge') {
        const from = requireArg(positionals[2], '<fromModel>');
        const into = requireArg(positionals[3], '<intoModel>');
        emit(repo.mergeModels(from, into, { dryRun: !!flags['dry-run'] }));
        return 0;
      }
      if (sub === 'alias') {
        const op = positionals[2];
        if (op === 'list') {
          emit(repo.listAliases(positionals[3] || null));
          return 0;
        }
        if (op === 'add') {
          const target = requireArg(positionals[3], '<modelId|key>');
          const alias = requireArg(positionals[4], '<alias>');
          emit(repo.addAlias(target, alias));
          return 0;
        }
        if (op === 'rm') {
          const alias = requireArg(positionals[3], '<alias>');
          emit(repo.removeAlias(alias));
          return 0;
        }
      }
      throw usageError('Usage: folio models <list|show|rename|merge|alias>');
    }

    if (cmd === 'albums') {
      if (sub === 'list') {
        emit(
          repo.listAlbums({
            seriesId: flags.series ? String(flags.series) : null,
            modelId: flags.model ? String(flags.model) : null,
            group: flags.group ? String(flags.group) : 'all',
            q: flags.q ? String(flags.q) : '',
            letter: flags.letter ? String(flags.letter) : '',
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : 'latest',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      if (sub === 'show') {
        const id = requireArg(positionals[2], '<albumId>');
        const album = repo.getAlbum(id);
        if (!album)
          throw Object.assign(new Error(`Album not found: ${id}`), {
            status: 404,
          });
        if (!flags['with-images']) {
          const { images: _images, dimensions: _dims, ...summary } = album;
          emit(summary);
        } else {
          emit(album);
        }
        return 0;
      }
      throw usageError('Usage: folio albums <list|show>');
    }

    if (cmd === 'videos') {
      if (sub === 'list') {
        emit(
          repo.listVideos({
            seriesId: flags.series ? String(flags.series) : null,
            modelId: flags.model ? String(flags.model) : null,
            group: flags.group ? String(flags.group) : 'all',
            q: flags.q ? String(flags.q) : '',
            liked: !!flags.liked,
            marked: !!flags.marked,
            sort: flags.sort ? String(flags.sort) : 'latest',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      throw usageError('Usage: folio videos list');
    }

    if (cmd === 'images') {
      if (sub === 'list') {
        const result = repo.listImages({
          albumId: flags.album ? String(flags.album) : null,
          seriesId: flags.series ? String(flags.series) : null,
          modelId: flags.model ? String(flags.model) : null,
          q: flags.q ? String(flags.q) : '',
          liked: !!flags.liked,
          marked: !!flags.marked,
          sort: flags.sort ? String(flags.sort) : 'idx',
          order: flags.order ? String(flags.order) : null,
          page: Number(flags.page || 1),
          pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
        });
        if (flags['abs-path']) {
          const absRoot = flags['media-root']
            ? path.resolve(String(flags['media-root']))
            : env.MEDIA_ROOT
              ? path.resolve(String(env.MEDIA_ROOT))
              : repo.getActiveMediaRoot();
          const { baseReal } = await verifyArchiveRoot({
            repo,
            mediaRoot: absRoot,
            readOnly: true,
          });
          const resolvedItems = [];
          for (const img of result.items) {
            const absPath = await safePath(baseReal, img.relPath);
            resolvedItems.push({ ...img, absPath });
          }
          result.items = resolvedItems;
        }
        emit(result);
        return 0;
      }
      throw usageError('Usage: folio images list');
    }

    if (cmd === 'like' || cmd === 'mark') {
      const action = cmd;
      if (sub === 'list') {
        const type = positionals[2];
        if (!type) {
          emit(repo.getCurationSummary());
          return 0;
        }
        if (!ENTITY_TYPES.includes(type)) {
          throw usageError(
            `Entity type must be one of: ${ENTITY_TYPES.join(', ')}`,
          );
        }
        emit(
          repo.listCurations(action, type, {
            sort: flags.sort ? String(flags.sort) : 'recent',
            order: flags.order ? String(flags.order) : null,
            page: Number(flags.page || 1),
            pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
          }),
        );
        return 0;
      }
      if (sub === 'add' || sub === 'rm') {
        const type = requireArg(positionals[2], `<${ENTITY_TYPES.join('|')}>`);
        const ids = positionals.slice(3);
        if (!ids.length) throw usageError('Provide at least one entity ID');
        const results =
          sub === 'add'
            ? repo.setCurationBatch(
                action,
                type,
                ids,
                flags.note ? String(flags.note) : null,
              )
            : repo.removeCurationBatch(action, type, ids);
        emit(results.length === 1 ? results[0] : results);
        return 0;
      }
      throw usageError(`Usage: folio ${action} <list|add|rm> ...`);
    }

    if (cmd === 'metadata') {
      const metadata = new MetadataService({
        repo,
        dataDir,
        ...(options.metadataFetch ? { fetchImpl: options.metadataFetch } : {}),
        ...(options.metadataRatePerSec
          ? { ratePerSec: options.metadataRatePerSec }
          : {}),
        ...(options.metadataRetryBaseMs
          ? { retryBaseMs: options.metadataRetryBaseMs }
          : {}),
        ...(options.bangumiEnabled !== undefined
          ? { bangumiEnabled: options.bangumiEnabled }
          : {}),
      });
      if (sub === 'status') {
        emit(
          await metadata.getStatus(flags.series ? String(flags.series) : null),
        );
        return 0;
      }
      if (sub === 'test') {
        const res = await metadata.testConnection();
        emit(res);
        return res.ok ? 0 : 1;
      }
      if (sub === 'scrape') {
        const mode = flags.mode ? String(flags.mode) : 'missing';
        if (!['missing', 'review', 'stale', 'all'].includes(mode)) {
          throw usageError('--mode must be missing, review, stale, or all');
        }
        const limit = flags.limit ? parsePositiveInt('limit', flags.limit) : 0;
        const started = metadata.startBatch({
          seriesId: flags.series ? String(flags.series) : null,
          mode,
          limit,
        });
        const job = started.promise
          ? await metadata.waitForBatch()
          : started.job;
        emit({
          ...job,
          summary: repo.getMetadataSummary(
            flags.series ? String(flags.series) : null,
          ),
          cache: await metadata.artworkCache.stats(),
        });
        return job.lastError && job.matched === 0 && job.processed === 0
          ? 1
          : 0;
      }
      if (sub === 'review') {
        const limit = flags.limit ? parsePositiveInt('limit', flags.limit) : 50;
        const page = repo.listCinemaTitles({
          seriesId: flags.series ? String(flags.series) : null,
          matchStatus: 'needs_review',
          page: 1,
          pageSize: limit,
        });
        emit({
          total: page.total,
          items: page.items.map((t) => {
            const detail = repo.getCinemaTitle(t.id);
            return {
              id: t.id,
              series: t.series,
              rawName: t.rawName,
              title: t.title,
              year: t.year,
              matchScore: t.matchScore,
              matchReason: t.matchReason,
              candidates: detail?.title.candidates || [],
            };
          }),
        });
        return 0;
      }
      if (sub === 'match') {
        const titleId = requireArg(positionals[2], '<titleId>');
        const tmdbId = requireArg(flags.tmdb, '--tmdb <id>');
        const mediaType = flags.type ? String(flags.type) : 'movie';
        if (mediaType !== 'movie' && mediaType !== 'tv') {
          throw usageError('--type must be movie or tv');
        }
        emit(await metadata.applyManualMatch(titleId, { tmdbId, mediaType }));
        return 0;
      }
      if (sub === 'unmatch') {
        const titleId = requireArg(positionals[2], '<titleId>');
        emit(metadata.markUnmatched(titleId));
        return 0;
      }
      if (sub === 'unlock') {
        const titleId = requireArg(positionals[2], '<titleId>');
        emit(metadata.unlockTitle(titleId));
        return 0;
      }
      if (sub === 'clear-cache') {
        emit(await metadata.clearArtworkCache());
        return 0;
      }
      throw usageError(
        'Usage: folio metadata <status|test|scrape|review|match|unmatch|unlock|clear-cache>',
      );
    }

    if (cmd === 'config') {
      if (sub === 'get') {
        const key = positionals[2];
        const settings = repo.getSettings();
        const safeSettings = {
          ...settings,
          tmdbToken: maskSecretToken(settings.tmdbToken),
        };
        emit(key ? { [key]: safeSettings[key] } : safeSettings);
        return 0;
      }
      if (sub === 'set') {
        const key = requireArg(positionals[2], '<key>');
        const raw = requireArg(positionals[3], '<value>');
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
        if (!allowed.has(key)) {
          throw usageError(`Unknown config key: ${key}`);
        }
        let value = raw;
        if (key === 'pinEnabled' || key === 'tmdbAutoScrape') {
          if (raw !== 'true' && raw !== 'false')
            throw usageError(`${key} must be true or false`);
          value = raw === 'true';
        } else if (key === 'pinScopes') {
          const trimmed = String(raw).trim();
          if (trimmed.startsWith('{')) {
            try {
              value = JSON.parse(trimmed);
            } catch {
              throw usageError(
                'pinScopes must be valid JSON or comma-separated domains',
              );
            }
          } else {
            const domains = trimmed
              ? trimmed
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [];
            value = { domains, seriesIds: [] };
          }
        } else if (key === 'slideInterval' || key === 'gridColumns') {
          value = Number(raw);
        } else if (raw === '""' || raw === "''") {
          value = '';
        }
        const { settings } = repo.applySettingsPatch(
          { [key]: value },
          { keepTokens: [] },
        );
        emit({
          ...settings,
          tmdbToken: maskSecretToken(settings.tmdbToken),
        });
        return 0;
      }
      throw usageError('Usage: folio config <get|set>');
    }

    if (cmd === 'session' && sub === 'clear') {
      repo.clearAllSessions();
      emit({ ok: true, cleared: true });
      return 0;
    }

    throw usageError(`Unknown command: ${cmd}`);
  } catch (error) {
    return fail(error);
  } finally {
    repo?.close();
  }
}
