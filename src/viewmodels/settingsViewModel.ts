import type { Client } from '../api/client';
import type { Settings } from '../api/types';
export function settingsViewModel(client: Client) {
  return {
    load: () => client.settings(),
    async save(patch: Partial<Settings>) {
      if (patch.pin !== undefined && !/^\d{4,8}$/.test(patch.pin))
        throw new Error('PIN must contain 4–8 digits');
      if (
        patch.slideInterval !== undefined &&
        ![2, 3, 5].includes(patch.slideInterval)
      )
        throw new Error('Invalid slide interval');
      if (
        patch.gridColumns !== undefined &&
        ![2, 3, 4, 5, 6].includes(patch.gridColumns)
      )
        throw new Error('Invalid grid columns');
      return client.saveSettings(patch);
    },
    scan: () => client.scan(),
  };
}
