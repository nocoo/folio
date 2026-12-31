import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioSeriesAdapter } from './studio.mjs';
import { GenericSeriesAdapter } from './generic.mjs';

export { StudioSeriesAdapter, GenericSeriesAdapter };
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

export class SeriesRegistry {
  constructor(adapters = {}) {
    this.adapters = {
      studio: StudioSeriesAdapter,
      generic: GenericSeriesAdapter,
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
  static async load(
    dataDir,
    defaults = fileURLToPath(new URL('./defaults.json', import.meta.url)),
  ) {
    const base = JSON.parse(await fs.readFile(defaults, 'utf8'));
    let override = {};
    if (dataDir) {
      try {
        override = JSON.parse(
          await fs.readFile(path.join(dataDir, 'series.json'), 'utf8'),
        );
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const registry = new SeriesRegistry();
    const items = override.series || base.series || [];
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const item of base.series || [])
      if (!byId.has(item.id)) byId.set(item.id, item);
    for (const item of byId.values()) registry.register(item);
    return registry;
  }
}
