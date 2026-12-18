import type { Attempt } from '../domain/attempt';
import type { Place } from '../domain/place';
import type { WidgetProjectionInput } from '../domain/widget-state';
import type { AttemptStore } from '../persistence/attempt-store';
import type { LocationSampleStore } from '../persistence/location-sample-store';
import type { SettingsStore } from '../persistence/settings-store';

export type WidgetStateReaderDeps = {
  settings: Pick<SettingsStore, 'getActiveTransportationMode'>;
  attempts: Pick<AttemptStore, 'getOpenAttempt' | 'getUnacknowledgedResult'>;
  sessions: Pick<LocationSampleStore, 'getActiveSession' | 'findPendingRouteCreation'>;
  getPlace: (placeId: string) => Promise<Pick<Place, 'name'> | null>;
  resolveStartCheckpointName: (attempt: Attempt) => Promise<string | null>;
};

/**
 * Reads ONLY committed lifecycle state for the widget projection: the open/finished attempt, the
 * persisted mode, whether a route recording is in flight and the start place/checkpoint NAME. It
 * never loads samples, coordinates or timings beyond the attempt's own start time.
 */
export function createWidgetStateReader(
  deps: WidgetStateReaderDeps,
): () => Promise<Omit<WidgetProjectionInput, 'nowMs'>> {
  return async () => {
    const [activeMode, openAttempt, unacknowledgedResult, activeSession, pendingRecording] = await Promise.all([
      deps.settings.getActiveTransportationMode(),
      deps.attempts.getOpenAttempt(),
      deps.attempts.getUnacknowledgedResult(),
      deps.sessions.getActiveSession(),
      deps.sessions.findPendingRouteCreation(),
    ]);
    let originName: string | null = null;
    if (openAttempt?.lifecycle === 'active') {
      if (openAttempt.kind === 'partial') {
        originName = await deps.resolveStartCheckpointName(openAttempt);
      } else if (openAttempt.originPlaceId) {
        originName = (await deps.getPlace(openAttempt.originPlaceId))?.name ?? null;
      }
    }
    return {
      activeMode,
      openAttempt,
      unacknowledgedResult,
      originName,
      recording:
        activeSession?.purpose === 'route_creation' ? 'recording' : pendingRecording ? 'unsaved' : 'none',
    };
  };
}
