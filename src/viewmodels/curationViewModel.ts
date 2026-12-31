import type { Client } from '../api/client';
import type {
  CurationAction,
  CurationCounts,
  CurationSummary,
  EntityType,
} from '../api/types';

export const CURATION_TABS: readonly { value: EntityType; label: string }[] = [
  { value: 'series', label: 'Series' },
  { value: 'model', label: 'Models' },
  { value: 'album', label: 'Albums' },
  { value: 'video', label: 'Films' },
  { value: 'image', label: 'Photos' },
];

export function emptyCurationCounts(): CurationCounts {
  return { series: 0, model: 0, album: 0, video: 0, image: 0, total: 0 };
}

export function emptyCurationSummary(): CurationSummary {
  return { likes: emptyCurationCounts(), marks: emptyCurationCounts() };
}

export function curationKey(
  action: CurationAction,
  entityType: EntityType,
  entityId: string,
): string {
  return `${action}:${entityType}:${entityId}`;
}

export function firstNonEmptyCurationTab(counts: CurationCounts): EntityType {
  for (const tab of CURATION_TABS) {
    if (counts[tab.value] > 0) return tab.value;
  }
  return 'model';
}

export type CurationController = ReturnType<typeof curationViewModel>;

export function curationViewModel(client: Client) {
  let summary = emptyCurationSummary();
  const overrides = new Map<string, boolean>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of listeners) fn();
  };

  return {
    get summary() {
      return summary;
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    setSummary(next: CurationSummary) {
      summary = next;
      notify();
    },
    async loadSummary() {
      const next = await client.curations();
      summary = next;
      notify();
      return next;
    },
    isActive(
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
      serverValue = false,
    ) {
      const key = curationKey(action, entityType, entityId);
      return overrides.has(key) ? (overrides.get(key) as boolean) : serverValue;
    },
    async toggle(
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
      currentValue: boolean,
    ) {
      const key = curationKey(action, entityType, entityId);
      const nextValue = !currentValue;
      const hadOverride = overrides.has(key);
      const prevOverride = overrides.get(key);
      overrides.set(key, nextValue);
      notify();
      try {
        const res = nextValue
          ? await client.setCuration(action, entityType, entityId)
          : await client.removeCuration(action, entityType, entityId);
        summary = res.summary;
        overrides.set(key, res.active);
        notify();
        return res;
      } catch (error) {
        if (hadOverride && prevOverride !== undefined)
          overrides.set(key, prevOverride);
        else overrides.delete(key);
        notify();
        throw error;
      }
    },
    clearOverrides() {
      overrides.clear();
      notify();
    },
  };
}
