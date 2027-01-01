import type { Client } from '../api/client';
import type {
  CurationAction,
  CurationCounts,
  CurationMutationResponse,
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

type KeyState = {
  desired: boolean;
  baseline: boolean;
  inFlight: boolean;
  promise: Promise<CurationMutationResponse>;
};

export type CurationController = ReturnType<typeof curationViewModel>;

export function curationViewModel(client: Client) {
  let summary = emptyCurationSummary();
  let summaryVersion = 0;
  let appliedSummaryVersion = 0;
  const overrides = new Map<string, boolean>();
  const workers = new Map<string, KeyState>();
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
      if (workers.size > 0) return;
      summary = next;
      appliedSummaryVersion = ++summaryVersion;
      notify();
    },
    async loadSummary() {
      const reqVersion = ++summaryVersion;
      const next = await client.curations();
      if (reqVersion >= appliedSummaryVersion && workers.size === 0) {
        summary = next;
        appliedSummaryVersion = reqVersion;
        notify();
      }
      return next;
    },
    reconcileFromServer(nextSummary?: CurationSummary) {
      // Clear settled overrides so fresh server reads reflect cross-device edits,
      // while keeping active in-flight optimistic states intact.
      for (const key of [...overrides.keys()]) {
        if (!workers.has(key)) overrides.delete(key);
      }
      if (nextSummary && workers.size === 0) {
        summary = nextSummary;
        appliedSummaryVersion = ++summaryVersion;
      }
      notify();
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
    toggle(
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
      currentValue: boolean,
    ): Promise<CurationMutationResponse> {
      const key = curationKey(action, entityType, entityId);
      const effectiveCurrent = overrides.has(key)
        ? (overrides.get(key) as boolean)
        : currentValue;
      const nextDesired = !effectiveCurrent;
      overrides.set(key, nextDesired);

      const existing = workers.get(key);
      if (existing) {
        existing.desired = nextDesired;
        notify();
        return existing.promise;
      }

      const state: KeyState = {
        desired: nextDesired,
        baseline: effectiveCurrent,
        inFlight: true,
        promise:
          Promise.resolve() as unknown as Promise<CurationMutationResponse>,
      };
      notify();

      const run = (async () => {
        let lastResponse: CurationMutationResponse | null = null;
        try {
          while (true) {
            const target = state.desired;
            const reqVersion = ++summaryVersion;
            const res = target
              ? await client.setCuration(action, entityType, entityId)
              : await client.removeCuration(action, entityType, entityId);
            lastResponse = res;
            state.baseline = res.active;
            if (reqVersion >= appliedSummaryVersion) {
              summary = res.summary;
              appliedSummaryVersion = reqVersion;
            }
            if (state.desired === target) {
              overrides.set(key, res.active);
              notify();
              return res;
            }
          }
        } catch (error) {
          overrides.set(key, state.baseline);
          notify();
          throw error;
        } finally {
          state.inFlight = false;
          workers.delete(key);
          if (lastResponse && workers.size === 0) {
            // Refresh authoritative summary if multiple keys raced in parallel.
            summary = lastResponse.summary;
            notify();
          }
        }
      })();

      state.promise = run;
      workers.set(key, state);
      return run;
    },
    clearOverrides() {
      this.reconcileFromServer();
    },
  };
}
