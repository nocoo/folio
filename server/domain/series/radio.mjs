import { SeriesAdapter } from './adapter.mjs';

export class RadioSeriesAdapter extends SeriesAdapter {
  constructor(config) {
    super(config);
    this.domain = 'radio';
    this.uiPreset = config.uiPreset || 'radio';
    this.rootId = config.rootId || null;
    this.adapter = 'radio';
  }
}
