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
      return [2, 3, 5].includes(value) ? set({ interval: value }) : state;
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
