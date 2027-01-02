import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { StudioSeriesAdapter } from './studio.mjs';
import { GenericSeriesAdapter } from './generic.mjs';
import { CinemaSeriesAdapter } from './cinema.mjs';
import { TimelineSeriesAdapter } from './timeline.mjs';
import { BooksSeriesAdapter } from './books.mjs';
import { CoursesSeriesAdapter } from './courses.mjs';
import { RadioSeriesAdapter } from './radio.mjs';

export {
  StudioSeriesAdapter,
  GenericSeriesAdapter,
  CinemaSeriesAdapter,
  TimelineSeriesAdapter,
  BooksSeriesAdapter,
  CoursesSeriesAdapter,
  RadioSeriesAdapter,
};
export {
  SeriesAdapter,
  collator,
  naturalSort,
  imageExtension,
  videoExtension,
  normalized,
  cleanModel,
  chooseCover,
  orderImages,
  validImage,
  validVideo,
  normalizeModel,
  displayName,
} from './adapter.mjs';

export const DEFAULT_SERIES_PATH = fileURLToPath(
  new URL('./defaults.json', import.meta.url),
);

export class SeriesRegistry {
  constructor(adapters = {}) {
    this.adapters = {
      studio: StudioSeriesAdapter,
      generic: GenericSeriesAdapter,
      cinema: CinemaSeriesAdapter,
      timeline: TimelineSeriesAdapter,
      books: BooksSeriesAdapter,
      courses: CoursesSeriesAdapter,
      radio: RadioSeriesAdapter,
      ...adapters,
    };
    this.series = new Map();
  }
  register(config) {
    if (!config.id || !config.name)
      throw new Error('Series requires id and name');
    const Adapter = this.adapters[config.adapter || 'generic'];
    if (!Adapter) throw new Error(`Unknown adapter: ${config.adapter}`);
    const adapter = new Adapter(config);
    this.series.set(adapter.id, adapter);
    return adapter;
  }
  get(id) {
    return this.series.get(id);
  }
  list() {
    return [...this.series.values()];
  }
  static fromConfigs(items = [], adapters = {}) {
    const registry = new SeriesRegistry(adapters);
    for (const item of items) registry.register(item);
    return registry;
  }
  static async loadDefaults(defaults = DEFAULT_SERIES_PATH) {
    const base = JSON.parse(await fs.readFile(defaults, 'utf8'));
    return SeriesRegistry.fromConfigs(base.series || []);
  }
}
