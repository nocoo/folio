import { expect, test } from 'bun:test';
import {
  type WakeLockDocumentLike,
  type WakeLockSentinelLike,
  createWakeLockController,
} from '../../src/viewmodels';

function makeDoc(initialState = 'visible'): WakeLockDocumentLike & {
  setVisibility(next: string): void;
  listenerCount(): number;
} {
  let state = initialState;
  const listeners = new Set<() => void>();
  return {
    get visibilityState() {
      return state;
    },
    addEventListener(type, fn) {
      if (type === 'visibilitychange') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'visibilitychange') listeners.delete(fn);
    },
    setVisibility(next: string) {
      state = next;
      for (const fn of [...listeners]) fn();
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

function makeSentinel() {
  let released = false;
  let releaseCalls = 0;
  const listeners = new Set<() => void>();
  const sentinel: WakeLockSentinelLike & {
    triggerRelease(): void;
    releaseCalls(): number;
  } = {
    get released() {
      return released;
    },
    async release() {
      releaseCalls += 1;
      released = true;
      for (const fn of [...listeners]) fn();
    },
    addEventListener(type, fn) {
      if (type === 'release') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'release') listeners.delete(fn);
    },
    triggerRelease() {
      released = true;
      for (const fn of [...listeners]) fn();
    },
    releaseCalls() {
      return releaseCalls;
    },
  };
  return sentinel;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('createWakeLockController acquires on active, releases on pause/stop, and re-acquires on visibilitychange', async () => {
  const doc = makeDoc('visible');
  const sentinels: ReturnType<typeof makeSentinel>[] = [];
  let requests = 0;

  const ctrl = createWakeLockController({
    doc,
    wakeLock: {
      async request(type) {
        expect(type).toBe('screen');
        requests += 1;
        const s = makeSentinel();
        sentinels.push(s);
        return s;
      },
    },
  });

  ctrl.setActive(true);
  await flush();
  expect(requests).toBe(1);
  expect(ctrl.isLocked()).toBe(true);
  expect(doc.listenerCount()).toBe(1);

  // Simulate OS releasing wake lock when tab goes hidden
  sentinels[0].triggerRelease();
  expect(ctrl.isLocked()).toBe(false);
  doc.setVisibility('hidden');
  await flush();
  expect(requests).toBe(1);

  // Tab returns to visible while playback is still active -> re-acquires
  doc.setVisibility('visible');
  await flush();
  expect(requests).toBe(2);
  expect(ctrl.isLocked()).toBe(true);

  // Pause / stop -> releases immediately & detaches listener
  ctrl.setActive(false);
  await flush();
  expect(sentinels[1].releaseCalls()).toBe(1);
  expect(ctrl.isLocked()).toBe(false);
  expect(doc.listenerCount()).toBe(0);

  ctrl.dispose();
});

test('createWakeLockController cancels pending in-flight requests cleanly and ignores missing/rejected wakeLock', async () => {
  const doc = makeDoc('visible');
  const pending = makeSentinel();
  let resolveReq!: (s: WakeLockSentinelLike) => void;

  const raceCtrl = createWakeLockController({
    doc,
    wakeLock: {
      request() {
        return new Promise((resolve) => {
          resolveReq = resolve;
        });
      },
    },
  });

  raceCtrl.setActive(true);
  // Paused before request resolves
  raceCtrl.setActive(false);
  resolveReq(pending);
  await flush();
  expect(pending.releaseCalls()).toBe(1);
  expect(raceCtrl.isLocked()).toBe(false);
  raceCtrl.dispose();
  raceCtrl.setActive(true);

  // Unsupported / rejecting environment never throws
  const unsupported = createWakeLockController({ wakeLock: null, doc: null });
  unsupported.setActive(true);
  unsupported.setActive(false);
  unsupported.dispose();

  const failing = createWakeLockController({
    doc,
    wakeLock: {
      async request() {
        throw new Error('NotAllowedError');
      },
    },
  });
  failing.setActive(true);
  await flush();
  expect(failing.isLocked()).toBe(false);
  failing.dispose();
});
