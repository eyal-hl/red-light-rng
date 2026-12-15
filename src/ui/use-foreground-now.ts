import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { createForegroundTicker, ELAPSED_TICK_MS } from './elapsed';

/**
 * A `Date.now()` value refreshed once a second, but only while the app is in the foreground.
 * Presentation only: never use it to drive run control, and keep it separate from the AppRoot
 * attempt poll.
 */
export function useForegroundNow(intervalMs: number = ELAPSED_TICK_MS): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const ticker = createForegroundTicker({
      getAppState: () => AppState.currentState,
      subscribe: (listener) => {
        const subscription = AppState.addEventListener('change', listener);
        return () => subscription.remove();
      },
      setInterval: (callback, ms) => setInterval(callback, ms),
      clearInterval: (handle) => clearInterval(handle),
      now: () => Date.now(),
      onTick: setNowMs,
      intervalMs,
    });
    return () => ticker.dispose();
  }, [intervalMs]);
  return nowMs;
}
