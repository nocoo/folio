# Folio — Personal Photography Studio Archive

Folio is a read-only, multi-series photography and video archive for a personal photography studio on Synology DSM 7. It organizes subjects, shoots/reels, and individual frames in a three-tier structure while keeping series adapters and frontend views completely decoupled. The application targets Synology DSM 7 (`x86_64`) and Node.js v26 in user space. No real studio media is bundled in this repository.

## Architecture

- `server/domain/`: stable schema factories, series adapters (`StudioSeriesAdapter`, `GenericSeriesAdapter`), and scanner; zero HTTP or UI imports.
- `server/http/`: PIN session auth, settings, REST API, static asset hosting, and media range streaming.
- `src/api/`: injectable typed client and independent DTOs.
- `src/viewmodels/`: pure archive, authentication, routing, subject detail, album, lightbox, pagination, favorites, and settings state/commands.
- `src/views/` and `src/components/`: thin `@nocoo/basalt` views (`AppShell`, `Sidebar`, `AppHeader`, `ContentIsland`, `LoginScreen`, `PageHeader`, `SectionRule`, `LayerCard`) and dedicated gallery/video controls.
- `test/domain/`, `test/server/`, `test/viewmodels/`, `test/views/`, `test/spk/`: independent layered test suites.

UI controls follow `@nocoo/basalt` 3.10.0 with standalone CSS and a copper accent override via `AccentProvider`.

## Development

```sh
bun install --frozen-lockfile --registry https://packagefeedproxy.microsoft.io/npm/
bun run check
bun run test:unit:coverage && bun run check:coverage
bun run test:integration
bun run test:browser
bun run test:package
bun run build
bun run dev:local
```

`bun run dev:local` seeds an isolated personal photography studio fixture under `.local/dev-fixture` (using free stock photography cached locally) and serves it at `http://127.0.0.1:7074` (`https://folio.dev.hexly.ai`). Never point local development or tests at a real NAS.

## DSM 7 package

`dist-spk/folio-0.2.1-0001.spk` (`bun run build:spk`) is a pure, architecture-independent desktop-entry shell. It opens the hosted URL without running a daemon or claiming a port, and rarely needs rebuilding unless the app name or URL changes.

`dist-spk/folio-runtime-0.3.0.tar.gz` (`bun run build:runtime`) is the user-space runtime bundle (`server/`, built `dist/`, and standalone `package.json`) with no native addons or `node_modules`. Run it with `PORT=8868 HOST=0.0.0.0 MEDIA_ROOT=/volume1/archive DATA_DIR=/absolute/user/data node server/index.mjs`. Runtime settings and index live in `DATA_DIR`; `MEDIA_ROOT` remains strictly read-only.

## Data and series

- `settings.json`: plaintext PIN (`0000` by default), protection flag, media root, and browsing defaults.
- `index.json`: persisted archive index; startup loads a current index without rescanning and triggers an async scan only when missing or outdated.
- `thumbs/`: generated JPEG thumbnail cache (max 2 concurrent conversions; `ffmpeg` -> `convert` -> original fallback).
- `series.json`: optional registry override in `DATA_DIR`. Bundled `server/domain/series/defaults.json` ships with `Studio Archive` enabled and additional disabled examples (`Portfolio Series`, `Monochrome Studies`, `Medium Format Film`, `Client Commissions`).

## API

- `GET /api/health`: public health status.
- `GET /api/auth/status`, `POST /api/auth/unlock`, `POST /api/auth/lock`: PIN state and session (HttpOnly cookie or `Authorization: Bearer <token>`).
- `GET /api/index`, `POST /api/scan`: archive summary and rescan, including `capabilities.videoTranscode`.
- `GET /api/models/:id`, `GET /api/albums/:id`: subject and shoot records.
- `GET /api/thumb/:albumId/:index?w=480`, `GET /api/image/:albumId/:index`: thumbnail and original image (`?download=1` for attachment).
- `GET /api/video/:id`: native MP4 range streaming or on-demand transcoding for WMV/AVI when `libx264` and `aac` are available (`?download=1` always downloads the original).
- `GET/PATCH /api/settings`: plaintext settings and series preview.
