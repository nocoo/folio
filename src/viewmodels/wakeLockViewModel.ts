export interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
  removeEventListener?(type: 'release', listener: () => void): void;
}

export interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export interface WakeLockDocumentLike {
  visibilityState?: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export type WakeLockController = {
  setActive(active: boolean): void;
  isLocked(): boolean;
  dispose(): void;
};

export function createWakeLockController({
  wakeLock,
  doc,
}: {
  wakeLock?: WakeLockLike | null;
  doc?: WakeLockDocumentLike | null;
} = {}): WakeLockController {
  let wantActive = false;
  let disposed = false;
  let inFlight = false;
  let listeningVisibility = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let boundSentinel: WakeLockSentinelLike | null = null;

  const onSentinelRelease = () => {
    sentinel = null;
    boundSentinel = null;
  };

  const clearSentinel = () => {
    const active = sentinel;
    sentinel = null;
    if (boundSentinel && boundSentinel === active) {
      boundSentinel.removeEventListener?.('release', onSentinelRelease);
      boundSentinel = null;
    }
    if (active) {
      void Promise.resolve(active.release()).catch(() => {});
    }
  };

  const acquire = () => {
    if (!wantActive || disposed || inFlight || sentinel) return;
    if (!wakeLock || typeof wakeLock.request !== 'function') return;
    if (doc && doc.visibilityState === 'hidden') return;

    inFlight = true;
    void Promise.resolve(wakeLock.request('screen')).then(
      (next) => {
        inFlight = false;
        if (!next) return;
        if (!wantActive || disposed) {
          void Promise.resolve(next.release()).catch(() => {});
          return;
        }
        sentinel = next;
        boundSentinel = next;
        next.addEventListener?.('release', onSentinelRelease);
      },
      () => {
        inFlight = false;
      },
    );
  };

  const onVisibilityChange = () => {
    if (!wantActive || disposed) return;
    if (!doc || doc.visibilityState !== 'hidden') {
      acquire();
    }
  };

  const attachVisibility = () => {
    if (listeningVisibility || !doc) return;
    doc.addEventListener('visibilitychange', onVisibilityChange);
    listeningVisibility = true;
  };

  const detachVisibility = () => {
    if (!listeningVisibility || !doc) return;
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    listeningVisibility = false;
  };

  return {
    setActive(next: boolean) {
      if (disposed) return;
      wantActive = Boolean(next);
      if (wantActive) {
        attachVisibility();
        acquire();
      } else {
        detachVisibility();
        clearSentinel();
      }
    },
    isLocked() {
      return Boolean(sentinel && !sentinel.released);
    },
    dispose() {
      disposed = true;
      wantActive = false;
      detachVisibility();
      clearSentinel();
    },
  };
}
