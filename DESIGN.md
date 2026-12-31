---
name: Folio
description: Visual Archive
colors:
  warm-black: '#131110'
  panel: '#1b1816'
  line: '#332c27'
  muted: '#a99b8d'
  accent: '#e8c29b'
  text: '#eee8df'
  status: '#9ca88e'
  overlay: '#000b'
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
    backgroundColor: '{colors.accent}'
    textColor: '#211914'
    rounded: '{rounded.md}'
    padding: '11px 15px'
---

# Design System: Folio

## Overview

**Creative North Star: “The private photographic archive”**
Warm black surrounds imagery without competing with it. The archive is deliberately restrained and editorial: a broad title, a compact statistics strip, and portrait covers are the primary reading order. The supplied brief pins the dark gallery/editorial world and its archive-first experience.

## Colors

The warm-black field is the canvas; the pale copper accent indicates actions and selected states. Basalt semantic tokens define the gallery surfaces: light background `35 25% 97%` and card `35 25% 99%`; dark background `25 13% 8%` and card `25 11% 11%`. The accent remains restrained copper (`23 43% 38%` light, `28 57% 73%` dark), with muted and border tokens for each theme.

- **Warm black** (#131110): page ground and immersive lightbox surround.
- **Panel** (#1b1816): input and secondary surfaces.
- **Line** (#332c27): quiet dividers, not decorative borders.
- **Muted** (#a99b8d): metadata and secondary actions.
- **Copper** (#e8c29b): primary actions, selected states and brand punctuation.
- **Paper** (#eee8df): primary foreground text.

## Typography

The interface uses a system sans stack for predictable offline rendering; Inter is used when already installed. The display is 42–78px, 500 weight, 1.02 line height and -0.04em tracking. Titles are 15px and metadata 10–13px. Keep text in the product's own language.

## Layout

The shell uses the full viewport with 16–48px safe gutters. Model and album grids auto-fill at 170px minimum on desktop, 170px below 1100px, 150px below 760px, and two columns below 480px. The photo wall keeps user-selected density, caps it at three columns on tablets and two on phones, and expands it to at least six columns at 1600px and eight at 2200px. The alphabet scrolls horizontally on phones and controls have 44px targets. The lightbox has separate top/stage/control/filmstrip rows and honors safe-area insets. Portrait images use `object-fit: cover` and `object-position: top`.

## Elevation & Depth

Surfaces are flat and divided by hairlines. The lightbox uses an immersive near-black field. The transient toast uses a copper border and darker tinted ground, never a decorative glow.

## Shapes

Inputs, controls and covers use 5–6px radii; small badges use 3–4px. The Red-crowned Crane brand mark uses a 23% rounded gallery off-white tile (`#F5F5F7`) for web assets and a solid matching tile for DSM's own framing. The untouched C2PA original is preserved in `assets/`.

## Components

Buttons name their action and show visible focus. Selected filters use a darker copper-tinted surface and copper text. Basalt LayerCard presents top-aligned covers, model titles and metadata, structured footers and a local favorite action; profile albums and videos share the same card vocabulary. Basalt Pagination presents 100 items per page, resets with search and filters, and provides a visible range summary. Skeleton card grids preserve cover aspect ratios while loading; reduced motion disables lift and fades. The lightbox exposes navigation, fit/zoom, playback and filmstrip controls without obstructing the image.

## Do's and Don'ts

### Do:

- **Do** preserve warm black, copper accents and top-aligned portrait imagery.
- **Do** retain keyboard focus and readable metadata.

### Don't:

- **Don't** use sensitive branding or replace actual portraits with fabricated imagery.
- **Don't** obscure imagery with decorative overlays.
