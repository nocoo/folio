import { SeriesAdapter } from './adapter.mjs';

export class CinemaSeriesAdapter extends SeriesAdapter {
  constructor(config) {
    super(config);
    this.domain = 'cinema';
    this.uiPreset = config.uiPreset || 'movie';
    this.rootId = config.rootId || null;
  }
}
