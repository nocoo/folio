import path from 'node:path';
import { DEFAULT_PAGE_SIZE, openRepository } from '../domain/db.mjs';
import { ENTITY_TYPES } from '../domain/schema.mjs';
import { scan } from '../domain/scanner.mjs';
import { readImageDimensions } from '../http/dimensions.mjs';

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
]);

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
        flags[token.slice(2, eq)] = token.slice(eq + 1);
        continue;
      }
      const name = token.slice(2);
      if (BOOL_FLAGS.has(name)) {
        flags[name] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw Object.assign(new Error(`Missing value for --${name}`), {
          exitCode: 2,
        });
      }
      flags[name] = next;
      i++;
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function usageError(message) {
  return Object.assign(new Error(message), { exitCode: 2 });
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
  --media-root <path>    Override MEDIA_ROOT for scan/path resolution
  --json                 Emit machine-readable JSON to stdout
  -h, --help             Show this help

Commands:
  status                 Archive stats, DB path, curations summary and last scan
  scan                   Incremental scan of MEDIA_ROOT into SQLite
  doctor                 Inspect missing sources, orphan curations and uncached dimensions
  search <query>         Search across series, models, albums, videos and images
  series ...             list | show | add | enable | disable | rm | source add|rm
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

export async function runCli(
  argv,
  {
    env = process.env,
    stdout = (s) => process.stdout.write(`${s}\n`),
    stderr = (s) => process.stderr.write(`${s}\n`),
  } = {},
) {
  let parsed;
  try {
    parsed = parseArgv(argv);
  } catch (error) {
    stderr(error.message);
    return error.exitCode || 2;
  }

  const { positionals, flags } = parsed;
  const cmd = positionals[0];
  if (!cmd || flags.help || cmd === 'help') {
    stdout(HELP_TEXT.trimEnd());
    return 0;
  }

  const dataDir = path.resolve(
    String(flags['data-dir'] || env.DATA_DIR || path.resolve('data')),
  );
  const dbPath = path.join(dataDir, 'folio.db');
  const repo = openRepository(dbPath);
  const mediaRootOverride = flags['media-root'] || env.MEDIA_ROOT;
  if (mediaRootOverride) {
    repo.updateSettings({ mediaRoot: path.resolve(String(mediaRootOverride)) });
  }

  const emit = (payload) => {
    if (flags.json) stdout(JSON.stringify(payload));
    else stdout(formatHuman(payload));
  };

  try {
    const sub = positionals[1];

    if (cmd === 'status') {
      emit({
        dbPath,
        mediaRoot: repo.getSetting('mediaRoot'),
        stats: repo.stats(),
      });
      return 0;
    }

    if (cmd === 'scan') {
      const result = await scan({
        repo,
        mediaRoot: repo.getSetting('mediaRoot'),
        seriesId: flags.series ? String(flags.series) : null,
        readDimensions: flags.dimensions ? readImageDimensions : null,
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
      const result = repo.search(q, {
        types: type ? [type] : undefined,
        mode: type ? 'page' : 'palette',
        limit: Number(flags.limit || 10),
        page: Number(flags.page || 1),
        pageSize: Number(flags.limit || DEFAULT_PAGE_SIZE),
      });
      emit(result);
      return 0;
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
        const existing = repo.getSeries(id);
        const created = repo.upsertSeries({
          id,
          name: String(name),
          adapter: String(flags.adapter || existing?.adapter || 'generic'),
          enabled: flags.disabled ? false : true,
          photoPattern:
            flags['photo-pattern'] !== undefined
              ? String(flags['photo-pattern'])
              : existing?.photoPattern,
          videoPattern:
            flags['video-pattern'] !== undefined
              ? String(flags['video-pattern'])
              : existing?.videoPattern,
          sources: existing?.sources || [],
        });
        emit(created);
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
          const kind = requireArg(flags.kind, '--kind <photo|free|video>');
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
          const root = repo.getSetting('mediaRoot');
          result.items = result.items.map((img) => ({
            ...img,
            absPath: path.join(root, img.relPath),
          }));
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
        const results = [];
        for (const id of ids) {
          if (sub === 'add') {
            results.push(
              repo.setCuration(
                action,
                type,
                id,
                flags.note ? String(flags.note) : null,
              ),
            );
          } else {
            results.push(repo.removeCuration(action, type, id));
          }
        }
        emit(results.length === 1 ? results[0] : results);
        return 0;
      }
      throw usageError(`Usage: folio ${action} <list|add|rm> ...`);
    }

    if (cmd === 'config') {
      if (sub === 'get') {
        const key = positionals[2];
        const settings = repo.getSettings();
        emit(key ? { [key]: settings[key] } : settings);
        return 0;
      }
      if (sub === 'set') {
        const key = requireArg(positionals[2], '<key>');
        const raw = requireArg(positionals[3], '<value>');
        const allowed = new Set([
          'pin',
          'pinEnabled',
          'mediaRoot',
          'slideInterval',
          'gridColumns',
        ]);
        if (!allowed.has(key)) {
          throw usageError(`Unknown config key: ${key}`);
        }
        let value = raw;
        if (key === 'pinEnabled') {
          if (raw !== 'true' && raw !== 'false')
            throw usageError('pinEnabled must be true or false');
          value = raw === 'true';
        } else if (key === 'slideInterval' || key === 'gridColumns') {
          value = Number(raw);
          if (!Number.isFinite(value))
            throw usageError(`${key} must be a number`);
        } else if (key === 'pin') {
          if (!/^\d{4,8}$/.test(raw))
            throw usageError('PIN must contain 4–8 digits');
        } else if (key === 'mediaRoot' && !path.isAbsolute(raw)) {
          throw usageError('mediaRoot must be an absolute path');
        }
        emit(repo.updateSettings({ [key]: value }));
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
    stderr(error.message || String(error));
    if (error.exitCode) return error.exitCode;
    if (error.status === 404) return 3;
    if (error.status === 400) return 2;
    return 1;
  } finally {
    repo.close();
  }
}
