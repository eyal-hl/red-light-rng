import { useState } from 'react';
import { Text, View } from 'react-native';

import { nearestDebugSample } from '../domain/attempt-debug';
import type { Attempt } from '../domain/attempt';
import type { Route } from '../domain/route';
import { RouteMap } from '../map/RouteMap';
import type { CombinedAttemptDebug } from '../product/route-workspace';
import { DebugTracePanel, PlaceDebugPanel } from './DiagnosticsPanels';
import { DeferredMapSlot } from './DeferredMapSlot';
import { ErrorState, LoadingState, Screen, ScreenHeader } from './primitives';
import { styles } from './styles';
import { colors, spacing, typography } from './theme';

export type DiagnosticsScreenProps = {
  attempt: Attempt;
  route: Route | null;
  debug: CombinedAttemptDebug | null;
  debugPending: boolean;
  debugError: string | null;
  /** Back is always actionable; diagnostics never block it. */
  onBack: () => void;
};

/**
 * Technical diagnostics (redesign 2.0 stage 2): every measurement/diagnostic value the old result
 * screen showed inline (raw / accepted / rejected sample counts, radii and eligibility margins,
 * timing reconstruction, end reasons, engine lifecycle, per-sample inspection with PREV / NEXT and
 * the debug-sample map overlay) moved here intact. Nothing was deleted; the daily result no longer
 * shows any of it. The baseline has no copy/export of debug info, so none is offered.
 */
export function DiagnosticsScreen({ attempt, route, debug, debugPending, debugError, onBack }: DiagnosticsScreenProps) {
  const [selected, setSelected] = useState<{ attemptId: string; sampleId: string } | null>(null);
  const selectedSampleId = selected?.attemptId === attempt.id ? selected.sampleId : null;
  const setSelectedSampleId = (sampleId: string) => setSelected({ attemptId: attempt.id, sampleId });
  const inspectedPlaceDebugSample =
    debug?.place.samples.find((entry) => entry.sample.id === selectedSampleId) ?? debug?.place.samples[0] ?? null;
  const debugSamples = (debug?.place.samples ?? []).map((entry) => ({
    id: entry.sample.id,
    point: { latitude: entry.sample.latitude, longitude: entry.sample.longitude },
    accepted: entry.accepted,
  }));

  return (
    <Screen
      header={
        <ScreenHeader title="Technical diagnostics" subtitle="Measurement details for support and debugging." onBack={onBack} />
      }
    >
      {debugPending ? <LoadingState label="Loading debug trace…" /> : null}
      {!debugPending && debugError ? <ErrorState title="Trace could not be loaded" message={debugError} /> : null}
      {!debugPending && !debugError && !debug ? <Text style={note}>No diagnostic trace is available for this attempt.</Text> : null}

      {route || debug?.place.recordedPath.length ? (
        <View style={styles.attemptMapPane} collapsable={false}>
          <DeferredMapSlot style={styles.attemptMap} label="Loading map…">
            <RouteMap
              path={route?.referencePath ?? []}
              startZone={route?.startZone}
              finishZone={route?.finishZone}
              recordedPath={debug?.place.recordedPath ?? []}
              debugSamples={debugSamples}
              selectedSampleId={selectedSampleId}
              officialStartPoint={debug?.place.officialStartPoint ?? null}
              officialFinishPoint={debug?.place.officialFinishPoint ?? null}
              onMapPress={(point) => {
                if (debug?.variant) {
                  const tappedSample = nearestDebugSample(debug.variant.samples, point);
                  if (tappedSample) {
                    setSelectedSampleId(tappedSample.sample.id);
                    return;
                  }
                }
                const nearestPlace = debug
                  ? debug.place.samples.reduce<{ id: string; distance: number } | null>((best, entry) => {
                      const distance =
                        Math.abs(entry.sample.latitude - point.latitude) +
                        Math.abs(entry.sample.longitude - point.longitude);
                      if (!best || distance < best.distance) {
                        return { id: entry.sample.id, distance };
                      }
                      return best;
                    }, null)
                  : null;
                if (nearestPlace) {
                  setSelectedSampleId(nearestPlace.id);
                }
              }}
              cameraGesturesEnabled={false}
              style={styles.attemptMap}
            />
          </DeferredMapSlot>
        </View>
      ) : null}

      {debug ? (
        <PlaceDebugPanel
          debug={debug.place}
          selectedSample={inspectedPlaceDebugSample}
          onSelectSample={setSelectedSampleId}
        />
      ) : null}
      {debug?.variant ? (
        <DebugTracePanel
          debug={debug.variant}
          selectedSample={debug.variant.samples.find((entry) => entry.sample.id === selectedSampleId) ?? null}
          onSelectSample={setSelectedSampleId}
        />
      ) : null}
    </Screen>
  );
}

const note = { color: colors.textMuted, ...typography.caption, marginTop: spacing.sm } as const;
