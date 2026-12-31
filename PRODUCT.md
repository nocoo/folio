# Product

<!-- impeccable:product-schema 1 -->

## Platform

web + cli

## Stack

Vite, React, TypeScript, and `@nocoo/basalt` for the UI; native Node.js v26 ESM + built-in `node:sqlite` for the NAS runtime and CLI.

## Users

A personal photography studio operator browsing, curating, and reviewing portrait shoots, editorial sessions, and studio reels stored on a local NAS, plus NAS automation bots managing scans, model aliases, and curations via CLI.

## Product Purpose

Folio provides a SQLite-backed four-tier archive (`series -> global cross-series models -> albums/videos -> images`) with switchable display modes (`By Model` / `By Album`), 50-item SQL pagination, full sorting, 5-layer Like/Mark curation, global `⌘K` search across all entities, full-screen lightbox review, and a zero-dependency CLI.

## Operating Context

Synology DSM 7, Node.js v26 in user space, strictly read-only media root, single WAL-mode SQLite database (`DATA_DIR/folio.db`); real NAS access is never used during local development or automated testing.

## Capabilities and Constraints

PIN defaults on at `0000` (30-day persisted sessions in SQLite); strictly read-only media; incremental SQLite indexing with cached image dimensions; cross-series model deduplication and alias locks; 5-layer server-persisted Like/Mark; global search (`⌘K` / `/`); natural cover selection; video range streaming; pure DSM shortcut SPK + separate user-space runtime tarball with bundled `bin/folio.mjs` CLI.

## Brand Commitments

Folio — Personal Photography Studio Archive. Built on `@nocoo/basalt` matte surface hierarchy (L0–L3) with a restrained crimson/copper accent and top-aligned portrait framing.

## Product Principles

- Prioritize imagery, clear hierarchy, and readable metadata.
- Keep archive expansion decoupled from core scanning and UI layers.
- Make browsing, curation, and automation reversible and safe.

## Accessibility & Inclusion

Keyboard and touch navigation, global `⌘K`/`/` search palette, Lightbox `L`/`M` curation shortcuts, skip link, semantic landmarks, responsive sidebar drawer, and a recoverable locked state.
