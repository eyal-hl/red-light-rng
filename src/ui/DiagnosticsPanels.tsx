import { Pressable, Text, View } from 'react-native';

import type { AttemptDebugReport, AttemptDebugSample } from '../domain/attempt-debug';
import { formatTimeOfDay } from '../domain/duration';
import type { PlaceAttemptDebugReport, PlaceDebugSample } from '../domain/place-debug';
import { PLACE_DESTINATION_ELIGIBILITY_MARGIN_METERS } from '../domain/place-timing';
import { styles } from './styles';

/**
 * Technical diagnostics panels (redesign 2.0 stage 2): PLACE TIMING DEBUG and TRACE DEBUG, moved
 * unchanged (every field kept) from the old result screen to the Technical diagnostics screen.
 */

function qualityLabel(quality: AttemptDebugSample['match']['quality']): string {
  switch (quality) {
    case 'accepted':
      return 'accepted';
    case 'poor_accuracy':
      return 'poor accuracy';
    case 'off_course':
      return 'off course';
    case 'out_of_window':
      return 'out of window';
    case 'unprojected':
      return 'unprojected';
  }
}

function formatMeters(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  return `${Math.round(value)} m`;
}

function formatCoordinate(value: number): string {
  return value.toFixed(5);
}

export function PlaceDebugPanel({
  debug,
  selectedSample,
  onSelectSample,
}: {
  debug: PlaceAttemptDebugReport;
  selectedSample: PlaceDebugSample | null;
  onSelectSample: (sampleId: string) => void;
}) {
  const selectedIndex = selectedSample
    ? debug.samples.findIndex((entry) => entry.sample.id === selectedSample.sample.id)
    : -1;
  const previous = selectedIndex > 0 ? debug.samples[selectedIndex - 1] : null;
  const next =
    selectedIndex >= 0 && selectedIndex < debug.samples.length - 1 ? debug.samples[selectedIndex + 1] : null;

  return (
    <View style={styles.debugPanel}>
      <Text style={styles.sectionLabel}>PLACE TIMING DEBUG</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Raw samples</Text>
        <Text style={styles.statValue}>{debug.rawSampleCount}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Accepted</Text>
        <Text style={styles.statValue}>{debug.acceptedCount}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Poor accuracy</Text>
        <Text style={styles.statValue}>{debug.rejectedPoorAccuracy}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Origin candidate</Text>
        <Text style={styles.statValue}>
          {debug.originCandidateName ?? '—'}
          {debug.overlapTieBreak ? ` · ${debug.overlapTieBreak}` : ''}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Departure samples / radial (departure radius + 18 m)</Text>
        <Text style={styles.statValue}>
          {debug.samplesAfterDeparture}/{debug.departureMinSamples}
          {' · '}
          {formatMeters(debug.maxRadialFromOriginMeters)}/{formatMeters(debug.requiredRadialMeters)}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Qualifying departure</Text>
        <Text style={styles.statValue}>{debug.qualifyingDeparture ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Reconstructed start</Text>
        <Text style={styles.statValue}>
          {debug.reconstructedStartAtMs == null ? '—' : formatTimeOfDay(debug.reconstructedStartAtMs)}
        </Text>
      </View>
      {debug.destinations.map((destination) => (
        <View key={destination.placeId}>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>{destination.name} eligible (arrival radius + {PLACE_DESTINATION_ELIGIBILITY_MARGIN_METERS} m = {formatMeters(destination.requiredEligibleMeters)})</Text>
            <Text style={styles.statValue}>{destination.eligible ? 'yes' : 'no'}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>{destination.name} arrival</Text>
            <Text style={styles.statValue}>
              {destination.insideSampleCount} inside · {destination.confirmationSpanMs ?? '—'} ms
            </Text>
          </View>
        </View>
      ))}
      <Text style={styles.mutedText}>
        This replay uses the current departure and arrival radii of each place. Official start and finish times are stored with the run and do not change when a radius is edited.
      </Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Armed timeout</Text>
        <Text style={styles.statValue}>{debug.armedTimeout ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Active timeout</Text>
        <Text style={styles.statValue}>{debug.activeTimeout ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>End reason</Text>
        <Text style={styles.statValue}>{debug.endReason ?? '—'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Engine lifecycle</Text>
        <Text style={styles.statValue}>{debug.engine.lifecycle}</Text>
      </View>
      {selectedSample ? (
        <View style={styles.debugSampleCard}>
          <Text style={styles.sectionLabel}>
            SAMPLE {selectedIndex + 1} / {debug.samples.length}
          </Text>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Time</Text>
            <Text style={styles.statValue}>{formatTimeOfDay(selectedSample.sample.recordedAtMs)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Accepted</Text>
            <Text style={styles.statValue}>{selectedSample.accepted ? 'yes' : 'poor accuracy'}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Nearest place</Text>
            <Text style={styles.statValue}>
              {selectedSample.nearestPlaceId ?? '—'} · {formatMeters(selectedSample.nearestDistanceMeters)}
            </Text>
          </View>
          <View style={styles.debugSampleNav}>
            <Pressable
              accessibilityRole="button"
              disabled={!previous}
              onPress={() => {
                if (previous) {
                  onSelectSample(previous.sample.id);
                }
              }}
              style={[styles.button, styles.secondaryButton, !previous ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>PREV</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!next}
              onPress={() => {
                if (next) {
                  onSelectSample(next.sample.id);
                }
              }}
              style={[styles.button, styles.secondaryButton, !next ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>NEXT</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function DebugTracePanel({
  debug,
  selectedSample,
  onSelectSample,
}: {
  debug: AttemptDebugReport;
  selectedSample: AttemptDebugSample | null;
  onSelectSample: (sampleId: string) => void;
}) {
  const selectedIndex = selectedSample
    ? debug.samples.findIndex((entry) => entry.sample.id === selectedSample.sample.id)
    : -1;
  const previous = selectedIndex > 0 ? debug.samples[selectedIndex - 1] : null;
  const next =
    selectedIndex >= 0 && selectedIndex < debug.samples.length - 1 ? debug.samples[selectedIndex + 1] : null;
  const rejectedTotal =
    debug.rejectedByQuality.poor_accuracy +
    debug.rejectedByQuality.off_course +
    debug.rejectedByQuality.out_of_window +
    debug.rejectedByQuality.unprojected;

  return (
    <View style={styles.debugPanel}>
      <Text style={styles.sectionLabel}>TRACE DEBUG</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Raw samples</Text>
        <Text style={styles.statValue}>{debug.rawSampleCount}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Accepted</Text>
        <Text style={styles.statValue}>{debug.acceptedCount}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Rejected</Text>
        <Text style={styles.statValue}>{rejectedTotal}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Poor accuracy</Text>
        <Text style={styles.statValue}>{debug.rejectedByQuality.poor_accuracy}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Off course</Text>
        <Text style={styles.statValue}>{debug.rejectedByQuality.off_course}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Out of window</Text>
        <Text style={styles.statValue}>{debug.rejectedByQuality.out_of_window}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Unprojected</Text>
        <Text style={styles.statValue}>{debug.rejectedByQuality.unprojected}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>First / last</Text>
        <Text style={styles.statValue}>
          {debug.firstRecordedAtMs == null ? '—' : formatTimeOfDay(debug.firstRecordedAtMs)}
          {' → '}
          {debug.lastRecordedAtMs == null ? '—' : formatTimeOfDay(debug.lastRecordedAtMs)}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Accepted progress</Text>
        <Text style={styles.statValue}>
          {formatMeters(debug.acceptedProgressMinMeters)} – {formatMeters(debug.acceptedProgressMaxMeters)}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Start-zone evidence</Text>
        <Text style={styles.statValue}>{debug.anyAcceptedInStartZone ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>sawPreStart</Text>
        <Text style={styles.statValue}>
          {debug.sawPreStart ? 'yes' : 'no'}
          {debug.preStartRequired ? ' (required)' : ' (not required)'}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Qualifying departure</Text>
        <Text style={styles.statValue}>{debug.qualifyingDepartureFound ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Latest departure window</Text>
        <Text style={styles.statValue}>
          {debug.departure.windowSampleCount}/{debug.departure.minSamples} samples,{' '}
          {formatMeters(debug.departure.advanceMeters)}/{debug.departure.minAdvanceMeters} m,{' '}
          {debug.departure.windowMs / 1000}s
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Reconstructed start</Text>
        <Text style={styles.statValue}>
          {debug.reconstructedStartAtMs == null ? '—' : formatTimeOfDay(debug.reconstructedStartAtMs)}
        </Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Finish trigger after start</Text>
        <Text style={styles.statValue}>{debug.finishTriggerReachedAfterStart ? 'yes' : 'no'}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Engine lifecycle</Text>
        <Text style={styles.statValue}>{debug.engine.lifecycle}</Text>
      </View>
      {selectedSample ? (
        <View style={styles.debugSampleCard}>
          <Text style={styles.sectionLabel}>
            SAMPLE {selectedIndex + 1} / {debug.samples.length}
          </Text>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Time</Text>
            <Text style={styles.statValue}>{formatTimeOfDay(selectedSample.sample.recordedAtMs)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Accuracy</Text>
            <Text style={styles.statValue}>
              {selectedSample.sample.horizontalAccuracyMeters == null
                ? '—'
                : `${Math.round(selectedSample.sample.horizontalAccuracyMeters)} m`}
            </Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Location</Text>
            <Text style={styles.statValue}>
              {formatCoordinate(selectedSample.sample.latitude)}, {formatCoordinate(selectedSample.sample.longitude)}
            </Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Match</Text>
            <Text style={styles.statValue}>
              {selectedSample.match.accepted ? 'accepted' : 'rejected'} · {qualityLabel(selectedSample.match.quality)}
            </Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Progress</Text>
            <Text style={styles.statValue}>{formatMeters(selectedSample.match.progressMeters)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Distance from path</Text>
            <Text style={styles.statValue}>{formatMeters(selectedSample.match.distanceFromPathMeters)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Zones</Text>
            <Text style={styles.statValue}>
              {selectedSample.inStartZone ? 'start' : '—'} / {selectedSample.inFinishZone ? 'finish' : '—'}
            </Text>
          </View>
          <View style={styles.debugSampleNav}>
            <Pressable
              accessibilityRole="button"
              disabled={!previous}
              onPress={() => {
                if (previous) {
                  onSelectSample(previous.sample.id);
                }
              }}
              style={[styles.button, styles.secondaryButton, !previous ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>PREV</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!next}
              onPress={() => {
                if (next) {
                  onSelectSample(next.sample.id);
                }
              }}
              style={[styles.button, styles.secondaryButton, !next ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>NEXT</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}
