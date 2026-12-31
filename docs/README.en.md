<p align="center"><img src="../public/logo-mark.png" width="128" alt="Folio logo" /></p>
<h1 align="center">Folio</h1>
<p align="center">Read-only, multi-series visual archive for a personal photography studio on Synology DSM 7 and Node.js v26.</p>
<p align="center"><a href="../README.md">简体中文</a></p>

## What it does

Folio is a read-only photography and film archive web application built for Synology DSM 7 running Node.js v26 in user space. It organizes local studio media in a three-tier hierarchy (Subject -> Photo Set / Film -> Frame) while keeping series adapters decoupled from the UI. No real media is bundled in this repository; local development and automated tests run against isolated synthetic fixtures.

## Features

- **Read-only media isolation**: Treats `MEDIA_ROOT` as strictly read-only and enforces `realpath` prefix checks on every media route to block symlink and path traversal escapes.
- **Session & Cloudflare Access support**: Provides local PIN protection (default `0000`, HttpOnly cookie and Bearer token) and reads Cloudflare Access identity headers (`Cf-Access-Jwt-Assertion` / `Cf-Access-Authenticated-User-Email`) to display the operator avatar and profile in the sidebar.
- **Extensible multi-series registry**: Ships with `StudioSeriesAdapter` and regex-driven `GenericSeriesAdapter`; override or enable additional collections via `DATA_DIR/series.json` without changing scanner or UI code.
- **Persisted index & thumbnail cache**: Hot-loads `DATA_DIR/index.json` on startup, scans asynchronously only when missing or outdated, and caches JPEG thumbnails on demand (concurrency cap 2, falling back from `ffmpeg` to `convert` to the original image).
- **Range video streaming & darkroom viewer**: Streams MP4 natively with HTTP range support, transcodes WMV/AVI on demand when `libx264` and `aac` are present (returning 415 with original download fallback otherwise), and includes a full-screen lightbox with zoom, pan, touch swipe, slideshow, filmstrip, and download.
- **Basalt responsive interface**: Built on `@nocoo/basalt` L0–L3 matte surfaces with a responsive sidebar drawer, viewport-driven progressive image loading, and dark/light themes.

## Usage

Folio ships as a pure DSM 7 desktop-entry shell plus a standalone user-space runtime bundle:

- **Build the user-space runtime tarball** (for regular updates):

```sh
bun run build:runtime
```

Extract `dist-spk/folio-runtime-0.3.0.tar.gz` and start directly with Node.js v26 (no `node_modules` or native addons required):

```sh
PORT=8868 HOST=0.0.0.0 MEDIA_ROOT=/volume1/archive DATA_DIR=/absolute/user/data node server/index.mjs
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

`bun run dev:local` seeds an isolated personal photography studio fixture under `.local/dev-fixture` (caching free stock photography locally) and listens on `127.0.0.1:7074` (proxied locally via Caddy at `https://folio.dev.hexly.ai`, default PIN `0000`). Never point local development or tests at a real NAS.

## Tests

```sh
bun run check
bun run test:unit:coverage && bun run check:coverage
bun run test:integration
bun run test:browser
bun run test:package
```

- `test:unit:coverage`: Runs domain, ViewModel, and component unit tests (L1).
- `test:integration`: Runs live HTTP, PIN, hot/cold scan, thumbnail, and range streaming integration tests (L3).
- `test:browser`: Builds and runs Playwright responsive E2E verification (L4, requires Chromium).
- `test:package`: Verifies deterministic SPK packaging and standalone user-space runtime startup (P1).

## Stack

- **Frontend**: React 19, TypeScript 5.9, Vite 7, and `@nocoo/basalt` `3.10.0` with an MVVM architecture.
- **Backend**: Zero-dependency native Node.js v26 ESM HTTP server and domain scanner.
- **Tooling & CI**: Bun 1.5+ (dependencies, formatting, linting, typecheck, tests, LCOV), Playwright, and GitHub Actions (`nocoo/base-ci`).

## Documentation

- [简体中文 README](../README.md)
- [Product overview](../PRODUCT.md)
- [Design system](../DESIGN.md)
- [Agent handbook (AGENTS.md)](../AGENTS.md)
- [Retrospective](../Retrospective.md)

## License

No license file is currently included in this repository (all rights reserved).
