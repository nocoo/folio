---
name: Folio
description: Visual Archive
colors:
  ink-ground: '#101116'
  ink-panel: '#16171d'
  ink-line: '#2c2d35'
  snow-ground: '#f0f1f4'
  snow-panel: '#fafbfc'
  snow-line: '#dedfe5'
  plume: '#edeae8'
  ink-text: '#171826'
  crown: '#cc1e24'
  crown-dark: '#f25f64'
  beak: '#7e6425'
  beak-dark: '#d3b973'
  lightbox: '#08090c'
typography:
  display:
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: 'clamp(42px, 6vw, 78px)'
    fontWeight: 500
    lineHeight: 1.02
    letterSpacing: '-0.04em'
rounded:
  badge: '3px'
  sm: '4px'
  input: '5px'
  md: '6px'
  modal: '8px'
spacing:
  sm: '8px'
  md: '15px'
  lg: '25px'
components:
  button-primary:
    backgroundColor: '{colors.crown}'
    textColor: '#ffffff'
    rounded: '{rounded.md}'
    padding: '11px 15px'
---

# Design System: Folio

## Overview

**Creative North Star: “The private photographic archive”**
Ink-black plumage surrounds imagery without competing with it. The archive is deliberately restrained and editorial: a broad title, a compact statistics strip, and portrait covers are the primary reading order. The supplied brief pins the dark gallery/editorial world and its archive-first experience.

## Colors

The palette is sampled from the Red-crowned Crane mark: snow plumage (`#ddd9d8`), indigo-ink neck (`#232337`), crown red (`#e83538`) and olive-gold beak (`#baa66f`). Neutrals carry a faint ink-indigo hue (232–236) so both themes read as one bird; the crown red is the only loud colour and is kept to punctuation.

Basalt semantic tokens are overridden in `src/style.css` (`:root:not(.dark)` / `:root.dark`) while keeping Basalt's L0–L3 lightness ladder: light background `232 14% 95%`, card `232 22% 98.5%`, L2+ white; dark background `234 14% 7.5%`, card `234 13% 10%`, secondary `234 12% 12.5%`, popover `234 11% 16.5%`. Primary is set through `AccentProvider` as crown red (`358 74% 46%` light, `358 85% 66%` dark; Basalt derives contrast-safe fills and links).

- **Snow** (#f0f1f4 / #fafbfc): light ground and island, matching the `#F5F5F7` logo tile.
- **Ink** (#101116 / #16171d): dark ground and island.
- **Ink text** (#171826) and **Plume** (#edeae8): primary foreground in light and dark.
- **Crown** (#cc1e24 / #f25f64): primary actions, selected states, focus and the like action.
- **Beak** (#7e6425 / #d3b973): the mark (bookmark) action, exposed as `--folio-beak`.
- **Lightbox ink** (#08090c, `--folio-ink`): immersive surround; HUD text uses `--folio-plume`.

## Typography

The interface uses a system sans stack for predictable offline rendering; Inter is used when already installed. The display is 42–78px, 500 weight, 1.02 line height and -0.04em tracking. Titles are 15px and metadata 10–13px. Keep text in the product's own language.

## Layout

The shell uses the full viewport with 16–48px safe gutters. Model and album grids auto-fill at 170px minimum on desktop, 170px below 1100px, 150px below 760px, and two columns below 480px. The photo wall keeps user-selected density, caps it at three columns on tablets and two on phones, and expands it to at least six columns at 1600px and eight at 2200px. The alphabet scrolls horizontally on phones and controls have 44px targets. The lightbox has separate top/stage/control/filmstrip rows and honors safe-area insets. Portrait images use `object-fit: cover` and `object-position: top`.

## Elevation & Depth

Surfaces are flat and divided by hairlines. The lightbox uses an immersive near-black field. The transient toast uses a crown-red border and darker tinted ground, never a decorative glow.

## Shapes

Inputs, controls and covers use 5–6px radii; small badges use 3–4px. The Red-crowned Crane brand mark uses a 23% rounded gallery off-white tile (`#F5F5F7`) for web assets and a solid matching tile for DSM's own framing. The untouched C2PA original is preserved in `assets/`.

## Components

Buttons name their action and show visible focus. Selected filters use a crown-tinted surface and crown text. Basalt LayerCard presents top-aligned covers, model titles and metadata, structured footers and a local favorite action; profile albums and videos share the same card vocabulary. Basalt Pagination presents 100 items per page, resets with search and filters, and provides a visible range summary. Skeleton card grids preserve cover aspect ratios while loading; reduced motion disables lift and fades. The lightbox exposes navigation, fit/zoom, playback and filmstrip controls without obstructing the image.

## Do's and Don'ts

### Do:

- **Do** preserve ink/snow surfaces, sparse crown-red accents and top-aligned portrait imagery.
- **Do** retain keyboard focus and readable metadata.

### Don't:

- **Don't** use sensitive branding or replace actual portraits with fabricated imagery.
- **Don't** obscure imagery with decorative overlays.
