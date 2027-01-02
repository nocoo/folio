import { SeriesAdapter } from './adapter.mjs';

export class BooksSeriesAdapter extends SeriesAdapter {
  constructor(config) {
    super(config);
    this.domain = 'books';
    this.uiPreset = config.uiPreset || 'books';
    this.rootId = config.rootId || null;
    this.adapter = 'books';
  }
}
