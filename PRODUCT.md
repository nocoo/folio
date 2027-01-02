# Product

<!-- impeccable:product-schema 1 -->

## Platform

web + cli

## Stack

Vite, React, TypeScript, and `@nocoo/basalt` for the UI; native Node.js v26 ESM + built-in `node:sqlite` for the NAS runtime and CLI.

## Users

A personal NAS archive owner browsing, curating, and reviewing films, family moments, photo galleries, e-books, video courses, and spoken-word radio stored on a local NAS, plus NAS automation bots managing scans, metadata, and curations via CLI.

## Product Purpose

Folio provides a unified SQLite-backed personal media and knowledge archive spanning six canonical modules (`Cinema`, `Moments`, `Galleries`, `Books`, `Courses`, `Radio`), with scoped PIN privacy protection, domain-unified Favorites & Bookmarks (with optional notes), global `⌘K` search across every entity and episode, full-screen media viewers, a persistent mini audio player, and a zero-dependency CLI.

## Operating Context

Synology DSM 7, Node.js v26 in user space, strictly read-only media root, single WAL-mode SQLite database (`DATA_DIR/folio.db`); real NAS access is never used during local development or automated testing.

## Capabilities and Constraints

Scoped PIN protection defaults on at `0000` (30-day persisted sessions in SQLite; configurable per module or per library via `pinScopes`); strictly read-only media; incremental SQLite indexing with cached dimensions; cross-series model deduplication and alias locks; server-persisted Favorites & Bookmarks (with notes); global search (`⌘K` / `/`); HTTP Range video/audio streaming; pure DSM shortcut SPK + separate user-space runtime tarball with bundled `bin/folio.mjs` CLI.

## Brand Commitments

Folio — Personal Media & Knowledge Archive. Built on `@nocoo/basalt` matte surface hierarchy (L0–L3) with a restrained crimson accent and calm, content-first framing.

## Product Principles

- Prioritize imagery, clear hierarchy, and readable metadata.
- Keep archive expansion decoupled from core scanning and UI layers.
- Make browsing, curation, and automation reversible and safe.

## Accessibility & Inclusion

Keyboard and touch navigation, global `⌘K`/`/` search palette, Lightbox `L`/`M` curation shortcuts, skip link, semantic landmarks, responsive sidebar drawer, and a recoverable locked state.
