---
name: folio
description: 'Operate a Folio SQLite visual archive on Synology DSM 7 / Node.js v26 using the bundled `folio` CLI (`bin/folio.mjs`): incremental scans, diagnostics, multi-series source configuration, cross-series model renaming/merging/aliasing, full-layer search, 5-layer like/mark curation, and read-only path export.'
---

# Folio CLI Skill

Use this skill when an agent or NAS automation bot needs to inspect, scan, curate, or administer a Folio archive via its SQLite database (`DATA_DIR/folio.db`).

## Runtime & Invocation

Folio uses Node.js v26 built-in `node:sqlite` (WAL mode) with zero external runtime dependencies. Web requests and CLI commands share the same database safely without stopping the HTTP server.

```sh
# From an extracted folio-runtime directory or repo checkout:
node bin/folio.mjs <command> [subcommand] [args...] --data-dir "$DATA_DIR" --json
```

- Always pass `--json` for machine-readable stdout (errors go to stderr).
- Exit codes: `0` success, `1` runtime error, `2` usage/validation error, `3` entity not found.
- See [CLI Reference](references/cli-reference.md) for every command, flag, and JSON payload shape.

## Four-Tier Entity Model

```text
series (L1: slug id, e.g. "studio")
 └── models (L2: global cross-series identity, id = hash("model:" + canonical_key))
      ├── albums (L3a: id = hash(series + "/" + rel_path))
      │    └── images (L4: id = hash(albumId + "/" + filename), cached width/height)
      └── videos (L3b: id = hash(series + "/" + rel_path))
```

- **Curations (`like` / `mark`)** apply uniformly to all entity types: `series`, `model`, `album`, `video`, `image`, `title`, `media_item`, `timeline_event`, `timeline_asset`, and `book`.
- **Cinema Libraries (`domain = "cinema"`)** attach to any registered physical `media_roots` volume and index either **Contract A** (`cinema_folder`: 1-level `<dir>/<FolderName>/<1..N videos + subtitles>`) or **Contract B** (`cinema_tv`: 3-level `<dir>/<ShowName>/<S01..Sxx|Specials>/<episodes + subtitles>`).
- **Timeline Archives (`domain = "timeline"`)** attach to any registered read-only `media_roots` volume and index **Contract C** (`timeline_year`: strict `^\d{4}$` year directories -> event folders -> photos, Live Photos `.jpg/.heic+.mov`, companion `raw/*` + `.xmp`, pure RAW `.CR3/.CR2/.DNG/...`, and standalone videos).
- **Books Libraries (`domain = "books"`)** attach to a `media_roots` volume and index **Contract D** (`books`: strict 2-level `<Category>/<WorkFolder>/<*.epub|*.pdf + cover.*>`), extracting EPUB OPF metadata & embedded covers into `DATA_DIR/cache/book-covers/`.
- **Courses Libraries (`domain = "courses"`)** attach to a `media_roots` volume and index **Contract E1** (`courses`: <=2-level `<CourseFolder>/[<ChapterDir>/]<videos + subtitles + companion attachments>`), skipping TMDB scraping.
- **Radio Libraries (`domain = "radio"`)** attach to a `media_roots` volume and index **Contract E2** (`radio`: <=2-level `<ShowFolder>/[<SeasonOrYearDir>/]<audio + same-stem transcript PDF / mindmap images>`), skipping TMDB scraping.
- **Aliases (`model_aliases`)** map normalized alternate names to a target `model.id`. Future scans resolve aliases automatically so merged models never split again.

## Core Bot Workflows

### 1. Incremental Scan & Health Audit

```sh
node bin/folio.mjs scan --data-dir "$DATA_DIR" --json
node bin/folio.mjs doctor --data-dir "$DATA_DIR" --json
```

- Add `--dimensions` to backfill cached image widths/heights into SQLite during off-peak scans.
- Add `--series <id>` to rescan a single series.
- Review `unparsed` entries from `scan` output and `missingSources` / `orphanCurations` from `doctor`.

### 2. Configure Series & Physical Directory Mappings

```sh
node bin/folio.mjs series add portfolio --name "Portfolio Series" --adapter generic \
  --photo-pattern '^No\.?(?<number>\d+)\s*[_ -]?\s*(?<model>.+)$' \
  --data-dir "$DATA_DIR" --json
node bin/folio.mjs series source add portfolio --dir Portfolio-A --kind photo --group "Series A" \
  --data-dir "$DATA_DIR" --json
node bin/folio.mjs scan --series portfolio --data-dir "$DATA_DIR" --json
```

### 2b. Onboard Multi-Root Cinema Libraries (Contract A / Contract B)

Register a read-only media root volume, then attach any number of Contract A (`cinema_folder`) or Contract B (`cinema_tv`) directories:

```sh
node bin/folio.mjs root add movies --name "Cinema Volume" --path "$CINEMA_ROOT" --data-dir "$DATA_DIR" --json

# Contract A (1-level folder -> movie / collection): Movies, Education, Children, etc.
node bin/folio.mjs series add movies --name "Movies" --domain cinema --preset movie --root movies --adapter cinema --data-dir "$DATA_DIR" --json
node bin/folio.mjs series source add movies --dir movie --kind cinema_folder --group "Movies" --data-dir "$DATA_DIR" --json

# Contract B (3-level <Show>/<Season>/<Episodes>): TV, Anime, etc.
node bin/folio.mjs series add tv --name "TV" --domain cinema --preset tv --root movies --adapter cinema --data-dir "$DATA_DIR" --json
node bin/folio.mjs series source add tv --dir tv --kind cinema_tv --group "TV" --data-dir "$DATA_DIR" --json

# Scan and query cinema titles with facets
node bin/folio.mjs scan --series movies --data-dir "$DATA_DIR" --json
node bin/folio.mjs titles list --series movies --resolution 4K --subtitles bilingual --data-dir "$DATA_DIR" --json
node bin/folio.mjs titles show <titleId> --data-dir "$DATA_DIR" --json
```

### 2c. Onboard Photo Timeline Archive (Contract C)

```sh
node bin/folio.mjs root add timeline --name "Photo Timeline" --path "$TIMELINE_ROOT" --data-dir "$DATA_DIR" --json
node bin/folio.mjs series add timeline --name "Photo Timeline" --domain timeline --root timeline --data-dir "$DATA_DIR" --json
node bin/folio.mjs scan --series timeline --data-dir "$DATA_DIR" --json

# Query years, events, and assets
node bin/folio.mjs timeline years --series timeline --data-dir "$DATA_DIR" --json
node bin/folio.mjs timeline events --series timeline --year 2024 --data-dir "$DATA_DIR" --json
node bin/folio.mjs timeline event <eventId> --data-dir "$DATA_DIR" --json
node bin/folio.mjs timeline assets --series timeline --kind live_photo --data-dir "$DATA_DIR" --json
```

### 2d. Onboard Books (Contract D), Courses (Contract E1), and Radio (Contract E2)

```sh
# Books (Contract D: 2-level <Category>/<Work>/<*.epub|*.pdf>)
node bin/folio.mjs root add books --name "Books" --path "$BOOKS_ROOT" --data-dir "$DATA_DIR" --json
node bin/folio.mjs series add books --name "Books" --domain books --root books --adapter books --data-dir "$DATA_DIR" --json
node bin/folio.mjs scan --series books --data-dir "$DATA_DIR" --json

node bin/folio.mjs books stats --series books --data-dir "$DATA_DIR" --json
node bin/folio.mjs books list --series books --format epub --data-dir "$DATA_DIR" --json
node bin/folio.mjs books show <bookId> --data-dir "$DATA_DIR" --json

# Courses & Radio sharing one Learning root (Contract E1 & E2)
node bin/folio.mjs root add learning --name "Learning" --path "$LEARNING_ROOT" --data-dir "$DATA_DIR" --json
node bin/folio.mjs series add courses --name "Courses" --domain courses --root learning --dir courses --group "Courses" --data-dir "$DATA_DIR" --json
node bin/folio.mjs series add radio --name "Radio" --domain radio --root learning --dir audio --group "Radio" --data-dir "$DATA_DIR" --json
node bin/folio.mjs scan --data-dir "$DATA_DIR" --json
```

### 2e. Cinema Metadata & Poster Cache (TMDB)

Configure a TMDB v4 Read Access Token (or v3 API Key) and optional HTTP proxy / reverse proxy, test connectivity, and run resumable metadata & poster caching into `DATA_DIR/cache/artwork/`:

```sh
node bin/folio.mjs config set tmdbToken "<token>" --data-dir "$DATA_DIR" --json
node bin/folio.mjs config set tmdbProxyUrl "http://127.0.0.1:7890" --data-dir "$DATA_DIR" --json
node bin/folio.mjs metadata test --data-dir "$DATA_DIR" --json
node bin/folio.mjs metadata scrape --mode missing --data-dir "$DATA_DIR" --json
node bin/folio.mjs metadata status --data-dir "$DATA_DIR" --json

# Review ambiguous matches and manually bind or lock as local-only
node bin/folio.mjs metadata review --limit 20 --data-dir "$DATA_DIR" --json
node bin/folio.mjs metadata match <titleId> --tmdb 155 --type movie --data-dir "$DATA_DIR" --json
node bin/folio.mjs metadata unmatch <titleId> --data-dir "$DATA_DIR" --json
```

### 3. Cross-Series Model Deduplication & Naming

Always preview a merge with `--dry-run` first:

```sh
node bin/folio.mjs models list --q "Clara" --data-dir "$DATA_DIR" --json
node bin/folio.mjs models merge "clara" "clara lin" --dry-run --data-dir "$DATA_DIR" --json
# Confirm impact (albumsMoved, videosMoved, aliasesAdded, curationsMigrated), then execute:
node bin/folio.mjs models merge "clara" "clara lin" --data-dir "$DATA_DIR" --json
```

- `models rename <id|key> "<Display Name>"` updates the display name and sets `name_locked = 1` so future scans preserve it.

### 4. Global Search, Curation & Read-Only Path Export

```sh
# Search across all 5 layers (including model aliases)
node bin/folio.mjs search "Clara 1300" --data-dir "$DATA_DIR" --json

# Like / mark any entity layer (optional --note)
node bin/folio.mjs like add image <imageId> --note "hero frame" --data-dir "$DATA_DIR" --json
node bin/folio.mjs mark add model "clara lin" --data-dir "$DATA_DIR" --json

# Export read-only absolute file paths of liked photos
node bin/folio.mjs images list --liked --abs-path --limit 200 --data-dir "$DATA_DIR" --json
```

## Safety Invariants

1. **Strict Read-Only `MEDIA_ROOT`**: Never delete, rename, move, or write files inside `MEDIA_ROOT`. Folio only indexes metadata into `DATA_DIR/folio.db`.
2. **Preview Destructive DB Mutations**: Always run `models merge --dry-run` before executing a merge; confirm before running `series rm`, `doctor --prune-orphans`, or `session clear`.
3. **Never Guess Entity IDs**: Look up IDs via `search`, `models list`, `albums list`, or `images list --json` first.
4. **Config Security**: Only modify `pin`, `pinEnabled`, or `mediaRoot` via `config set` when explicitly requested by the operator.
