# Folio

Read-only, multi-series visual archive (models -> albums/videos -> images) running on Node.js v26 with a DSM 7 desktop-entry SPK shell.
Docs: [README](README.md) · [Product](PRODUCT.md) · [Design](DESIGN.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Local dev runs at `https://folio.dev.hexly.ai` (`127.0.0.1:7074`) via `bun run dev:local` with synthetic fixtures under `.local/`.
- Run `bun run check`, `bun run test:unit:coverage && bun run check:coverage`, `bun run test:integration`, `bun run test:browser`, and `bun run test:package`.
- `bun run build` runs `scripts/icons.mjs` (requires `ffmpeg`) before `vite build`; `vite dev` alone does not proxy the API.
- Activate repo hooks once per clone via `git config core.hooksPath .githooks`.

## Invariants

- Never point local dev or tests at a real NAS; keep `MEDIA_ROOT` strictly read-only and enforce realpath prefix checks against escapes.
- Preserve the three-tier domain mapping (`server/domain/`: series -> model -> album/video -> image) when refactoring views or viewmodels.
- All data and media routes require an unlocked PIN session when `pinEnabled` is true (default PIN `0000`).
- Ship runtime updates via `bun run build:runtime`; only rebuild the pure DSM SPK shell (`bun run build:spk`) if app name or URL changes.

## Quality Exceptions

For quality gate changes, use `system1-quality` and check [the CI workflow](.github/workflows/quality-slots.yml).

- `L2 Runtime` is `na` because Folio runs as a standalone Node.js v26 process on DSM 7 rather than a Cloudflare Worker.
- L1 coverage (>= 90% lines/functions) covers `server/domain/**/*.mjs`, `src/api/client.ts`, and `src/viewmodels/**/*.ts`.

## Skills

- For Basalt UI changes, use `system1-design-basalt`.

## Resources & Isolation

| Lane | Endpoint / State                                      | Boundary                                         |
| ---- | ----------------------------------------------------- | ------------------------------------------------ |
| Dev  | `127.0.0.1:7074` (`https://folio.dev.hexly.ai`)       | Persistent synthetic fixtures under `.local/`    |
| Test | Ephemeral loopback (`127.0.0.1:0`, `os.tmpdir()`)     | Synthetic per-run fixtures cleaned up on exit    |
| Prod | `https://folio.lizheng.me` (NAS `LZNAS`, port `8868`) | Read-only checks unless deployment is authorized |
