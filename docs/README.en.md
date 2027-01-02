<p align="center"><img src="../public/logo-mark.png" width="128" alt="Folio logo" /></p>
<h1 align="center">Folio</h1>
<p align="center">Read-only, multi-series SQLite visual archive for a personal photography studio on Synology DSM 7 and Node.js v26.</p>
<p align="center"><a href="../README.md">简体中文</a></p>

## What it does

Folio is a read-only photography and film archive web application and CLI built for Synology DSM 7 running Node.js v26 in user space. Backed by built-in `node:sqlite`, it models a four-tier hierarchy (`Series -> Global Cross-Series Model -> Album / Film -> Image`) with 5-layer curation, global search, and bot-friendly CLI automation. No real media is bundled in this repository; local development and automated tests run against isolated synthetic fixtures.

## Features

- **Zero-dependency SQLite core**: Uses Node.js v26 built-in `node:sqlite` (WAL mode) in `DATA_DIR/folio.db` for series/source mappings, global cross-series models, model aliases, albums, videos, images (with cached header dimensions), 5-layer curations, settings, and 30-day persisted PIN sessions.
- **Switchable series views & cross-series Models**: Toggle any series between **`By Model`** and **`By Album`** layouts with full sorting and 50-item SQL pagination, or browse the dedicated **`Models`** view to inspect cross-series works with one-click series filtering.
- **5-layer Like & Mark curation**: Like (red heart) and Mark (bookmark) across Series, Models, Albums, Films, and individual Photos—persisted in SQLite, synced across devices, accessible via Lightbox `L`/`M` shortcuts and 5-tab `Likes`/`Marks` views.
- **Global Search (`⌘K` / `/`)**: Standard sidebar search trigger and keyboard shortcut opening a command palette matching all 5 entity layers (including model aliases, issues, and filenames), plus a dedicated paginated search results page.
- **Read-only media & access isolation**: Strictly read-only `MEDIA_ROOT` with `realpath` prefix enforcement, local PIN sessions, Cloudflare Access identity headers, and HTTP range video streaming / on-demand transcoding.
- **NAS Bot CLI & Companion Skill**: Ships `bin/folio.mjs` (`--json` machine output, incremental scan, doctor, series management, model merge/alias, 5-layer curations, and read-only path export) paired with [skills/folio/SKILL.md](../skills/folio/SKILL.md).

## Usage

Folio ships as a pure DSM 7 desktop-entry shell plus a standalone user-space runtime bundle:

- **Build the user-space runtime tarball** (includes server, frontend, and `bin/folio.mjs`):

```sh
bun run build:runtime
```

Extract `dist-spk/folio-runtime-0.7.0.tar.gz` and start directly with Node.js v26 (no `node_modules` or native addons required):

```sh
PORT=8868 HOST=0.0.0.0 MEDIA_ROOT=/volume1/archive DATA_DIR=/absolute/user/data node server/index.mjs
```

> **Upgrading from legacy JSON versions**: Folio now stores all state exclusively in `DATA_DIR/folio.db` and does not read legacy `index.json`, `settings.json`, `series.json`, or browser `localStorage` curations. Before exposing a fresh upgrade, configure your PIN (`folio config set pin <PIN>`), `mediaRoot`, and series sources via `folio series`, then run `folio scan`.

- **Run the `folio` CLI (for SSH ops or NAS bots)**:

```sh
node bin/folio.mjs status --data-dir /absolute/user/data --json
node bin/folio.mjs scan --data-dir /absolute/user/data --json
node bin/folio.mjs models merge "clara" "clara lin" --dry-run --data-dir /absolute/user/data --json
node bin/folio.mjs search "Clara" --data-dir /absolute/user/data --json
```

- **Build the DSM 7 desktop-entry SPK shell** (only needed when the app name or entry URL changes):

```sh
bun run build:spk
```

## Development

Prerequisites: Bun `1.5.0`, Node.js `v26`, and `ffmpeg` (for icon derivation and local sample video generation).

```sh
bun install --frozen-lockfile
git config core.hooksPath .githooks
bun run build
bun run dev:local
```

`bun run dev:local` seeds an isolated multi-series studio fixture under `.local/dev-fixture` (with overlapping cross-series models and 50+/page pagination) and listens on `127.0.0.1:7074` (proxied locally via Caddy at `https://folio.dev.hexly.ai`, default PIN `0000`). Never point local development or tests at a real NAS.

## Tests

```sh
bun run check
bun run test:unit:coverage && bun run check:coverage
bun run test:integration
bun run test:browser
bun run test:package
```

- `test:unit:coverage`: Runs SQLite domain, ViewModel, and component unit tests (L1).
- `test:integration`: Runs HTTP API, CLI, PIN session, hot/cold scan, thumbnail, and range streaming integration tests (L3).
- `test:browser`: Builds and runs Playwright responsive E2E verification (L4, requires Chromium).
- `test:package`: Verifies deterministic SPK packaging and standalone runtime + CLI smoke tests (P1).

## Stack

- **Frontend**: React 19, TypeScript 5.9, Vite 8, and `@nocoo/basalt` `3.10.0` with an MVVM architecture.
- **Backend & CLI**: Zero-dependency native Node.js v26 ESM + `node:sqlite` (WAL).
- **Tooling & CI**: Bun 1.5+ (dependencies, formatting, linting, typecheck, tests, LCOV), Playwright, and GitHub Actions (`nocoo/base-ci`).

## Documentation

- [简体中文 README](../README.md)
- [NAS Bot CLI Skill](../skills/folio/SKILL.md) · [CLI Reference](../skills/folio/references/cli-reference.md)
- [Product overview](../PRODUCT.md)
- [Design system](../DESIGN.md)
- [Synology DS918+ hardware & benchmark profile](synology-ds918-platform-profile.md)
- [Agent handbook (AGENTS.md)](../AGENTS.md)
- [Retrospective](../Retrospective.md)

## License

No license file is currently included in this repository (all rights reserved).
