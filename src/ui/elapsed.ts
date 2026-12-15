import type { Attempt } from '../domain/attempt';
import { formatElapsed } from '../domain/duration';

/**
 * Presentation-only elapsed time and foreground ticker gating (redesign 2.0 stage 4).
 *
 * Nothing in this module may influence tracking, timing, start detection or the attempt poll.
 * The elapsed value is derived from the canonical `startedAtMs` and a local clock; the official
 * result is always the one the engine computes at the finish. The ticker is separate from the 1 s
 * `processActiveAttemptWithStartZoneStatus` poll in AppRoot (which drives the transition to the
 * result) and nothing may depend on it.
 */

export const ELAPSED_TICK_MS = 1000;

/** Only a foreground (`active`) app may run presentation timers. */
export function isForegroundAppState(state: string | null | undefined): boolean {
  return state === 'active';
}

/**
 * Elapsed time of a run that has actually started: now minus the canonical official start.
 * Null while armed (nothing has started), for any attempt without a start, and for attempts that
 * are no longer open (their time is the official result, shown elsewhere). Clock skew clamps to 0.
 */
export function activeElapsedMs(
  attempt: Pick<Attempt, 'lifecycle' | 'startedAtMs'>,
  nowMs: number,
): number | null {
  if (attempt.lifecycle !== 'active' || attempt.startedAtMs == null) {
    return null;
  }
  return Math.max(0, nowMs - attempt.startedAtMs);
}

export function formatActiveElapsed(ms: number): string {
  return formatElapsed(ms);
}

export type ForegroundTickerDeps<Handle = unknown> = {
  getAppState: () => string | null | undefined;
  /** Subscribes to app-state changes; returns the unsubscribe function. */
  subscribe: (listener: (state: string) => void) => () => void;
  setInterval: (callback: () => void, ms: number) => Handle;
  clearInterval: (handle: Handle) => void;
  now: () => number;
  onTick: (nowMs: number) => void;
  intervalMs?: number;
};

/**
 * Ticks `onTick` every `intervalMs` only while the app is in the foreground. Leaving the
 * foreground clears the interval (no work while backgrounded or locked); returning ticks once at
 * once, so the display is correct immediately, and restarts the interval. Returns a disposer.
 */
export function createForegroundTicker<Handle>(deps: ForegroundTickerDeps<Handle>): { dispose: () => void } {
  const intervalMs = deps.intervalMs ?? ELAPSED_TICK_MS;
  let handle: Handle | null = null;
  let disposed = false;

  const stop = () => {
    if (handle != null) {
      deps.clearInterval(handle);
      handle = null;
    }
  };
  const start = () => {
    if (disposed || handle != null) {
      return;
    }
    deps.onTick(deps.now());
    handle = deps.setInterval(() => deps.onTick(deps.now()), intervalMs);
  };
  const apply = (state: string | null | undefined) => {
    if (isForegroundAppState(state)) {
      start();
    } else {
      stop();
    }
  };

  const unsubscribe = deps.subscribe((state) => apply(state));
  apply(deps.getAppState());

  return {
    dispose() {
      disposed = true;
      stop();
      unsubscribe();
    },
  };
}
