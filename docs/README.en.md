<p align="center"><img src="../public/logo-mark.png" width="128" alt="Folio logo" /></p>
<h1 align="center">Folio</h1>
<p align="center">Read-only, multi-domain SQLite personal media &amp; knowledge archive for Synology DSM 7 and Node.js v26.</p>
<p align="center"><a href="../README.md">简体中文</a></p>

## What it does

Folio is a read-only personal media and knowledge archive web application and CLI built for Synology DSM 7 running Node.js v26 in user space. Backed by built-in `node:sqlite`, it organizes six canonical modules—**Cinema**, **Moments**, **Galleries**, **Books**, **Courses**, and **Radio**—with scoped PIN privacy, domain-unified Favorites & Bookmarks (with optional notes), global search, and bot-friendly CLI automation. No real media is bundled in this repository; local development and automated tests run against isolated synthetic fixtures.

## Features

- **Clean 3-group Sidebar & in-page library switching**: Sidebar collapses into `Media` (Cinema, Moments, Galleries), `Knowledge` (Books, Courses, Radio), and `Personal` (Favorites, Bookmarks, Settings), with in-page sub-library bars for multi-library modules.
- **Scoped PIN privacy (`pinScopes`)**: Single PIN protecting your chosen modules or individual libraries. Public modules open immediately; protected modules show an inline unlock card and are strictly excluded server-side from search, curations, thumbnails, streams, and admin routes until unlocked.
- **Domain-organized Favorites & Bookmarks with notes**: Favorites (♥) and Bookmarks (🔖 with optional reminder notes) span all 6 domains including individual episodes, lessons, and radio programs.
- **Global Search (`⌘K` / `/`)**: Search across all unlocked modules, including episodes, lessons, books, events, models, sets, and filenames.
- **Zero-dependency SQLite core**: Uses Node.js v26 built-in `node:sqlite` (WAL mode) in `DATA_DIR/folio.db`, shared live between the HTTP server and `bin/folio.mjs`.
- **Read-only media & NAS Bot CLI**: Strictly read-only `MEDIA_ROOT` with `realpath` prefix checks, Range video/audio streaming, persistent Mini Audio Player, and [skills/folio/SKILL.md](../skills/folio/SKILL.md).

## Usage

Folio ships as a pure DSM 7 desktop-entry shell plus a standalone user-space runtime bundle:

- **Build the user-space runtime tarball** (includes server, frontend, and `bin/folio.mjs`):

```sh
bun run build:runtime
```

Extract `dist-spk/folio-runtime-0.8.0.tar.gz` and start directly with Node.js v26 (no `node_modules` or native addons required):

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
