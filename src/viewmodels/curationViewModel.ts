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
  { value: 'title', label: 'Media' },
  { value: 'book', label: 'Books' },
  { value: 'timeline_event', label: 'Events' },
  { value: 'timeline_asset', label: 'Timeline' },
  { value: 'album', label: 'Albums' },
  { value: 'video', label: 'Films' },
  { value: 'image', label: 'Photos' },
];

export function emptyCurationCounts(): CurationCounts {
  return {
    series: 0,
    model: 0,
    album: 0,
    video: 0,
    image: 0,
    title: 0,
    media_item: 0,
    timeline_event: 0,
    timeline_asset: 0,
    book: 0,
    total: 0,
  };
}

export function emptyCurationSummary(): CurationSummary {
  return {
    likes: emptyCurationCounts(),
    marks: emptyCurationCounts(),
    revision: 0,
  };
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
    if ((counts[tab.value] ?? 0) > 0) return tab.value;
  }
  return 'model';
}

export type CurationReadEntity = {
  type: EntityType;
  id: string;
  liked?: boolean;
  marked?: boolean;
};

type OverrideEntry = {
  value: boolean;
  gen: number;
};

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
  let appliedLocalVersion = 0;
  let appliedServerRevision = -1;
  let mutationGen = 0;
  let waveOverlapped = false;
  let waveHadFailure = false;
  const overrides = new Map<string, OverrideEntry>();
  const knownServer = new Map<string, OverrideEntry>();
  const workers = new Map<string, KeyState>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of listeners) fn();
  };

  const applySummary = (next: CurationSummary, reqVersion: number): boolean => {
    if (typeof next.revision === 'number') {
      if (next.revision < appliedServerRevision) return false;
      appliedServerRevision = next.revision;
      appliedLocalVersion = Math.max(appliedLocalVersion, reqVersion);
      summary = next;
      return true;
    }
    if (reqVersion < appliedLocalVersion) return false;
    appliedLocalVersion = reqVersion;
    summary = next;
    return true;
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
    beginRead() {
      return mutationGen;
    },
    syncFromRead(
      readStartGen: number,
      entities?: ReadonlyArray<CurationReadEntity>,
    ) {
      let changed = false;
      if (entities) {
        for (const entity of entities) {
          for (const action of ['like', 'mark'] as const) {
            const key = curationKey(action, entity.type, entity.id);
            const serverFlag = action === 'like' ? entity.liked : entity.marked;
            if (typeof serverFlag === 'boolean') {
              const prevKnown = knownServer.get(key);
              if (!prevKnown || readStartGen >= prevKnown.gen) {
                if (!prevKnown || prevKnown.value !== serverFlag) {
                  changed = true;
                }
                knownServer.set(key, { value: serverFlag, gen: readStartGen });
              }
            }
            const entry = overrides.get(key);
            if (entry && !workers.has(key) && entry.gen <= readStartGen) {
              overrides.delete(key);
              changed = true;
            }
          }
        }
      } else {
        for (const [key, entry] of [...overrides.entries()]) {
          if (!workers.has(key) && entry.gen <= readStartGen) {
            overrides.delete(key);
            changed = true;
          }
        }
      }
      if (changed) notify();
    },
    setSummary(next: CurationSummary) {
      if (workers.size > 0) return;
      const reqVersion = ++summaryVersion;
      if (applySummary(next, reqVersion)) notify();
    },
    async loadSummary() {
      const reqVersion = ++summaryVersion;
      const startGen = mutationGen;
      const next = await client.curations();
      if (startGen === mutationGen && workers.size === 0) {
        if (applySummary(next, reqVersion)) notify();
      }
      return next;
    },
    reconcileFromServer(nextSummary?: CurationSummary, readStartGen?: number) {
      const cutoff = readStartGen ?? mutationGen;
      for (const [key, entry] of [...overrides.entries()]) {
        if (!workers.has(key) && entry.gen <= cutoff) overrides.delete(key);
      }
      for (const [key, entry] of [...knownServer.entries()]) {
        if (!workers.has(key) && entry.gen <= cutoff) knownServer.delete(key);
      }
      if (nextSummary && workers.size === 0) {
        const reqVersion = ++summaryVersion;
        applySummary(nextSummary, reqVersion);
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
      const entry = overrides.get(key);
      if (entry !== undefined) return entry.value;
      const known = knownServer.get(key);
      if (known !== undefined) return known.value;
      return serverValue;
    },
    toggle(
      action: CurationAction,
      entityType: EntityType,
      entityId: string,
      currentValue: boolean,
    ): Promise<CurationMutationResponse> {
      const key = curationKey(action, entityType, entityId);
      const existingOverride = overrides.get(key);
      const existingKnown = knownServer.get(key);
      const effectiveCurrent =
        existingOverride !== undefined
          ? existingOverride.value
          : existingKnown !== undefined
            ? existingKnown.value
            : currentValue;
      const nextDesired = !effectiveCurrent;
      const startGen = ++mutationGen;
      overrides.set(key, { value: nextDesired, gen: startGen });

      const existing = workers.get(key);
      if (existing) {
        existing.desired = nextDesired;
        notify();
        return existing.promise;
      }

      if (workers.size > 0) {
        waveOverlapped = true;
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
        let finalRes!: CurationMutationResponse;
        try {
          while (true) {
            const target = state.desired;
            const reqVersion = ++summaryVersion;
            const res = target
              ? await client.setCuration(action, entityType, entityId)
              : await client.removeCuration(action, entityType, entityId);
            finalRes = res;
            state.baseline = res.active;
            if (!waveOverlapped || typeof res.summary.revision === 'number') {
              applySummary(res.summary, reqVersion);
            }
            if (state.desired === target) {
              const settleGen = ++mutationGen;
              overrides.set(key, { value: res.active, gen: settleGen });
              notify();
              break;
            }
          }
        } catch (error) {
          waveHadFailure = true;
          const rollbackGen = ++mutationGen;
          overrides.set(key, { value: state.baseline, gen: rollbackGen });
          notify();
          throw error;
        } finally {
          state.inFlight = false;
          workers.delete(key);
          if (workers.size === 0) {
            const shouldSync = waveOverlapped || waveHadFailure;
            waveOverlapped = false;
            waveHadFailure = false;
            if (shouldSync) {
              const syncGen = mutationGen;
              const reqVersion = ++summaryVersion;
              try {
                const fresh = await client.curations();
                if (syncGen === mutationGen && workers.size === 0) {
                  applySummary(fresh, reqVersion);
                  notify();
                }
              } catch {
                // Keep last applied summary if authoritative refresh fails.
              }
            }
          }
        }
        return finalRes;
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
