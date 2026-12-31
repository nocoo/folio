# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite, React, TypeScript, and `@nocoo/basalt` for the UI; native Node ESM for the NAS runtime.

## Users

A personal photography studio operator browsing, curating, and reviewing portrait shoots, editorial sessions, and studio reels stored on a local NAS.

## Product Purpose

Folio provides a structured three-tier archive (subjects -> shoots/videos -> frames) with fast filtering, full-screen lightbox review, and extensible series adapters.

## Operating Context

Synology DSM 7, Node.js v26 in user space, read-only media root; real NAS access is never used during local development or automated testing.

## Capabilities and Constraints

PIN defaults on at `0000`; strictly read-only media; persistent index; natural cover selection; video range streaming; pure DSM shortcut SPK + separate user-space runtime tarball; extensible via `DATA_DIR/series.json`.

## Brand Commitments

Folio — Personal Photography Studio Archive. Built on `@nocoo/basalt` matte surface hierarchy (L0–L3) with a restrained crown-red accent drawn from the Red-crowned Crane mark and top-aligned portrait framing.

## Product Principles

- Prioritize imagery, clear hierarchy, and readable metadata.
- Keep archive expansion decoupled from core scanning and UI layers.
- Make browsing and access reversible and safe.

## Accessibility & Inclusion

Keyboard and touch navigation, skip link, semantic landmarks, responsive sidebar drawer, and a recoverable locked state.
