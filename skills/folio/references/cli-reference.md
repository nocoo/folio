# Folio CLI Reference

Invocation:

```sh
node bin/folio.mjs <command> [subcommand] [args...] [options]
```

## Global Options

| Flag                  | Default                                  | Description                                                                                                                                                                                                                                                                        |
| :-------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--data-dir <path>`   | `$DATA_DIR` or `./data`                  | Directory holding `folio.db`                                                                                                                                                                                                                                                       |
| `--media-root <path>` | `$MEDIA_ROOT` or DB `settings.mediaRoot` | Command-scoped media root override (never mutates DB `settings`; `scan` and `--abs-path` verify archive identity against the indexed root unless switching `mediaRoot` via `config set`, using an isolated `--data-dir`, or mounting an archive with matching `.folio-archive-id`) |
| `--json`              | `false`                                  | Emit compact single-line JSON to stdout                                                                                                                                                                                                                                            |
| `-h`, `--help`        | —                                        | Print usage summary                                                                                                                                                                                                                                                                |

## Exit Codes

| Code | Meaning                                                         |
| :--- | :-------------------------------------------------------------- |
| `0`  | Success                                                         |
| `1`  | Unexpected runtime or I/O error                                 |
| `2`  | Invalid arguments, unknown command, or validation error (`400`) |
| `3`  | Target entity not found (`404`)                                 |

## Commands

### Status, Scan & Diagnostics

- `folio status [--json]`
  Returns `{ dbPath, mediaRoot, persistedMediaRoot, indexedRoot, stats: { series, models, albums, videos, images, curations, lastScan, indexRevision } }`.
- `folio scan [--series <id>] [--dimensions] [--json]`
  Runs incremental scan against `MEDIA_ROOT`, updating `folio.db` via atomic `UPSERT` transactions while preserving `model_aliases`, `name_locked`, cached image dimensions, and `curations`.
- `folio doctor [--prune-orphans[=true|false]] [--json]`
  Reports `missingSources`, `orphanCurations`, `uncachedDimensions`, and `lastScan`. Pass `--prune-orphans` (or `--prune-orphans=true`) to delete orphan curation rows; boolean flags only accept explicit `=true|false` values (not space-separated arguments).

### Global Search

- `folio search <query> [--domain <visual|cinema|timeline|books|courses|radio>] [--type <series|model|album|video|image|title|media_item|timeline_event|timeline_asset|book>] [--limit <n>] [--page <n>] [--json]`
  Matches tokens across all entity layers (including `model_aliases`, episodes/lessons `media_item`, books, courses, radio, cinema, and timeline). Omit `--type`/`--domain` for grouped top matches; pass `--domain` or `--type` for filtered/paginated results.

### Series & Source Mappings

- `folio series list [--all] [--json]`
- `folio series show <seriesId> [--json]`
- `folio series add <seriesId> --name <name> [--domain visual|cinema|timeline|books|courses|radio] [--preset <preset>] [--root <rootId>] [--dir <relDir>] [--group <groupName>] [--adapter studio|generic|cinema|timeline|books|courses|radio] [--enabled|--disabled] [--photo-pattern <regex>] [--video-pattern <regex>] [--json]`
- `folio series enable <seriesId> [--json]`
- `folio series disable <seriesId> [--json]`
- `folio series rm <seriesId> [--json]`
- `folio series source add <seriesId> --dir <relDir> --kind <photo|free|video|cinema_folder|cinema_tv|timeline_year|books|courses|radio> --group <groupName> [--json]`
- `folio series source rm <seriesId> --dir <relDir> [--json]`

### Books (Contract D)

- `folio books stats [--series <id>] [--json]`
- `folio books list [--series <id>] [--category <name>] [--format <epub|pdf>] [--multi-volume] [--author <name>] [--q <text>] [--letter <A-Z>] [--liked] [--marked] [--sort <name|latest|size|volumes|category>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio books show <bookId> [--json]`

### Models (Global Cross-Series)

- `folio models list [--series <id>] [--cross-series] [--q <text>] [--group <g>] [--kind <photo|video|free>] [--letter <A-Z>] [--liked] [--marked] [--include-free] [--sort <albums|series|images|videos|latest|first|name>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio models show <id|key> [--series <id>] [--page <n>] [--limit <n>] [--json]`
- `folio models rename <id|key> "<newName>" [--json]`
- `folio models merge <fromId|key> <intoId|key> [--dry-run] [--json]`
- `folio models alias list [id|key] [--json]`
- `folio models alias add <id|key> "<alias>" [--json]`
- `folio models alias rm "<alias>" [--json]`

### Albums, Videos & Images

- `folio albums list [--series <id>] [--model <id|key>] [--group <g>] [--q <text>] [--letter <A-Z>] [--liked] [--marked] [--sort <latest|oldest|name|model|count|date|added>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio albums show <albumId> [--with-images] [--json]`
- `folio videos list [--series <id>] [--model <id|key>] [--group <g>] [--q <text>] [--liked] [--marked] [--sort <latest|oldest|name|model>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio images list [--album <id>] [--series <id>] [--model <id|key>] [--q <text>] [--liked] [--marked] [--abs-path] [--sort <idx|name|latest>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`

### Curations (`like` & `mark`)

`entityType` is one of `series`, `model`, `album`, `video`, `image`, `title`, `media_item`, `timeline_event`, `timeline_asset`, `book`.

- `folio like list [entityType] [--sort <recent|name>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio like add <entityType> <id...> [--note "<text>"] [--json]`
- `folio like rm <entityType> <id...> [--json]`
- `folio mark list [entityType] [--sort <recent|name>] [--order <asc|desc>] [--page <n>] [--limit <n>] [--json]`
- `folio mark add <entityType> <id...> [--note "<text>"] [--json]`
- `folio mark rm <entityType> <id...> [--json]`

### Config & Sessions

- `folio config get [key] [--json]`
- `folio config set <pin|pinEnabled|pinScopes|mediaRoot|slideInterval|gridColumns> <value> [--json]`
  For `pinScopes`, pass JSON (`'{"domains":["visual"],"seriesIds":[]}'`) or a comma-separated list of domains (`visual,timeline`).
- `folio session clear [--json]`
