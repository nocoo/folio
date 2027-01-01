export const SLIDESHOW_INTERVALS = [2, 3, 5, 8] as const;
export type SlideshowTransition = 'drift' | 'fade' | 'slide';

export type LightboxState = {
  index: number | null;
  playing: boolean;
  zoom: number;
  pan: { x: number; y: number };
  progress: number;
  film: boolean;
  interval: number;
};

export const lightboxState = (interval = 3): LightboxState => ({
  index: null,
  playing: false,
  zoom: 1,
  pan: { x: 0, y: 0 },
  progress: 0,
  film: true,
  interval,
});

export function clampStageValue(
  value: number,
  min: number,
  max: number,
): number {
  return Math.min(max, Math.max(min, value));
}

export function computeContainBox(
  photoWidth: number,
  photoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { dw: number; dh: number } {
  const safeW = photoWidth > 0 ? photoWidth : 1200;
  const safeH = photoHeight > 0 ? photoHeight : 1600;
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);
  const ar = safeW / safeH;
  const dw = Math.min(vw, vh * ar);
  return { dw, dh: dw / ar };
}

export function computeRotationFit(
  photoWidth: number,
  photoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  rotationDeg: number,
): { scale: number; bw: number; bh: number } {
  const { dw, dh } = computeContainBox(
    photoWidth,
    photoHeight,
    viewportWidth,
    viewportHeight,
  );
  const steps = Math.abs(Math.round(rotationDeg / 90));
  if (steps % 2 === 0) {
    return { scale: 1, bw: dw, bh: dh };
  }
  const scale = Math.min(
    Math.max(1, viewportWidth) / dh,
    Math.max(1, viewportHeight) / dw,
  );
  return { scale, bw: dh * scale, bh: dw * scale };
}

export function clampPanOffset(
  pan: { x: number; y: number },
  zoom: number,
  boxWidth: number,
  boxHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const mx = Math.max(0, (boxWidth * zoom - viewportWidth) / 2);
  const my = Math.max(0, (boxHeight * zoom - viewportHeight) / 2);
  return {
    x: clampStageValue(pan.x, -mx, mx),
    y: clampStageValue(pan.y, -my, my),
  };
}

export function computeZoomAtPoint({
  zoom,
  nextZoom,
  pan,
  cx,
  cy,
  viewportWidth,
  viewportHeight,
  boxWidth,
  boxHeight,
}: {
  zoom: number;
  nextZoom: number;
  pan: { x: number; y: number };
  cx: number;
  cy: number;
  viewportWidth: number;
  viewportHeight: number;
  boxWidth: number;
  boxHeight: number;
}): { zoom: number; pan: { x: number; y: number } } {
  const clampedZoom = clampStageValue(nextZoom, 1, 4);
  if (clampedZoom <= 1.001) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }
  const qx = (cx - viewportWidth / 2 - pan.x) / zoom;
  const qy = (cy - viewportHeight / 2 - pan.y) / zoom;
  const rawPan = {
    x: cx - viewportWidth / 2 - clampedZoom * qx,
    y: cy - viewportHeight / 2 - clampedZoom * qy,
  };
  return {
    zoom: clampedZoom,
    pan: clampPanOffset(
      rawPan,
      clampedZoom,
      boxWidth,
      boxHeight,
      viewportWidth,
      viewportHeight,
    ),
  };
}

export function computeMinimapRect({
  pan,
  zoom,
  boxWidth,
  boxHeight,
  viewportWidth,
  viewportHeight,
}: {
  pan: { x: number; y: number };
  zoom: number;
  boxWidth: number;
  boxHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}): { leftPct: number; topPct: number; widthPct: number; heightPct: number } {
  const safeBw = Math.max(1, boxWidth);
  const safeBh = Math.max(1, boxHeight);
  const vx = -pan.x / zoom - viewportWidth / (2 * zoom);
  const vy = -pan.y / zoom - viewportHeight / (2 * zoom);
  const left = clampStageValue((vx + safeBw / 2) / safeBw, 0, 1);
  const top = clampStageValue((vy + safeBh / 2) / safeBh, 0, 1);
  const width = clampStageValue(viewportWidth / zoom / safeBw, 0, 1 - left);
  const height = clampStageValue(viewportHeight / zoom / safeBh, 0, 1 - top);
  return {
    leftPct: left * 100,
    topPct: top * 100,
    widthPct: width * 100,
    heightPct: height * 100,
  };
}

export function buildShuffleOrder(
  count: number,
  currentIndex: number,
  rand: () => number = Math.random,
): number[] {
  if (count <= 0) return [];
  const rest: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i !== currentIndex) rest.push(i);
  }
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return currentIndex >= 0 && currentIndex < count
    ? [currentIndex, ...rest]
    : rest;
}

export function formatMegapixels(
  width?: number | null,
  height?: number | null,
): string | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  return `${((width * height) / 1_000_000).toFixed(1)} MP`;
}

export function formatStageBytes(bytes?: number | null): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} KB`;
  return `${bytes} B`;
}

export function lightboxViewModel(initial = lightboxState()) {
  let state = initial;
  const set = (patch: Partial<LightboxState>) => {
    state = { ...state, ...patch };
    return state;
  };
  const reset = () => ({ zoom: 1, pan: { x: 0, y: 0 }, progress: 0 });
  return {
    get state() {
      return state;
    },
    open(index = 0, playing = false) {
      return set({ index, playing, ...reset() });
    },
    syncIndex(index: number) {
      return set({ index });
    },
    close() {
      return set({ index: null, playing: false, ...reset() });
    },
    move(delta: number, count: number) {
      return state.index === null || !count
        ? state
        : set({ index: (state.index + delta + count) % count, ...reset() });
    },
    zoom(delta: number) {
      return set({
        zoom: Math.max(1, Math.min(4, state.zoom + delta)),
        ...(state.zoom + delta <= 1 ? { pan: { x: 0, y: 0 } } : {}),
      });
    },
    fit() {
      return set({ zoom: 1, pan: { x: 0, y: 0 } });
    },
    pan(x: number, y: number) {
      return state.zoom > 1 ? set({ pan: { x, y } }) : state;
    },
    toggle() {
      return set({ playing: !state.playing });
    },
    film() {
      return set({ film: !state.film });
    },
    interval(value: number) {
      return (SLIDESHOW_INTERVALS as readonly number[]).includes(value)
        ? set({ interval: value })
        : state;
    },
    tick(count: number) {
      if (!state.playing || state.index === null) return state;
      const progress = state.progress + 100 / (state.interval * 10);
      return progress >= 100 ? this.move(1, count) : set({ progress });
    },
    key(key: string, count: number) {
      if (key === 'ArrowRight') return this.move(1, count);
      if (key === 'ArrowLeft') return this.move(-1, count);
      if (key === 'Escape') return this.close();
      if (key === ' ') return this.toggle();
      if (key === '+' || key === '=') return this.zoom(0.25);
      if (key === '-') return this.zoom(-0.25);
      return state;
    },
    swipe(start: number, end: number, count: number) {
      return Math.abs(end - start) > 55
        ? this.move(end < start ? 1 : -1, count)
        : state;
    },
  };
}
