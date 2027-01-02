import { SeriesAdapter } from './adapter.mjs';

export class CoursesSeriesAdapter extends SeriesAdapter {
  constructor(config) {
    super(config);
    this.domain = 'courses';
    this.uiPreset = config.uiPreset || 'courses';
    this.rootId = config.rootId || null;
    this.adapter = 'courses';
  }
}
