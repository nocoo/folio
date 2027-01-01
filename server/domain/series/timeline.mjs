import { SeriesAdapter } from './adapter.mjs';

export class TimelineSeriesAdapter extends SeriesAdapter {
  constructor(config) {
    super(config);
    this.domain = 'timeline';
    this.uiPreset = config.uiPreset || 'timeline';
    this.rootId = config.rootId || null;
    this.adapter = 'timeline';
  }
}
