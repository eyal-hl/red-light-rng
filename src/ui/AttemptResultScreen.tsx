import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { segmentEndpointLabel } from '../domain/attempt-analysis';
import {
  canHideIncompleteAttempt,
  canRestoreIncompleteAttempt,
  incompleteAttemptLabel,
  isJourneyCompetitive,
  isPartialAttempt,
  officialTimeMs,
  type Attempt,
} from '../domain/attempt';
import { PATH_ANALYTICS_UNAVAILABLE_MESSAGE, type JourneyFocusAnalysis } from '../domain/journey-analysis';
import {
  formatExplanationDelta,
  type ExplanationRow,
  type ResultExplanation,
} from '../domain/result-explanation';
import type { CombinedAttemptDebug } from '../product/route-workspace';
import { checkpointMapPoints } from '../domain/course-layout';
import {
  nearestDebugSample,
  type AttemptDebugReport,
  type AttemptDebugSample,
} from '../domain/attempt-debug';
import type { PlaceAttemptDebugReport, PlaceDebugSample } from '../domain/place-debug';
import { PLACE_DESTINATION_ELIGIBILITY_MARGIN_METERS } from '../domain/place-timing';
import { formatElapsed, formatPercent, formatRankAmong, formatSignedDelta, formatTimeOfDay } from '../domain/duration';
import { type GhostChartSelection } from '../domain/ghost-chart';
import { isMovementDisplayable, type MovementBreakdown } from '../domain/movement-analysis';
import { pointAtProgress } from '../domain/path-projection';
import {
  TRANSPORTATION_MODES,
  transportationModeLabel,
  type Route,
  type TransportationMode,
} from '../domain/route';
import {
  formatWaitEventDuration,
  formatWaitEventLocation,
  waitEventIdNearPoint,
  type WaitEvent,
} from '../domain/wait-events';
import {
  describeWaitComparisonUnavailable,
  formatWaitComparisonDelta,
  formatWaitComparisonLocation,
  waitComparisonLocationIdNearPoint,
  type WaitComparison,
  type WaitComparisonLocationEntry,
} from '../domain/wait-comparison';
import { RouteMap, type RouteMapWaitMarkerTone } from '../map/RouteMap';
import { DeferredMapSlot } from './DeferredMapSlot';
import { AttemptSegmentsPanel } from './AttemptSegmentsPanel';
import { PotentialRecordPanel } from './PotentialRecordPanel';
import { StartCorrectionPanel } from './StartCorrectionPanel';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import { segmentHighlightPath, type AttemptSegmentsView } from '../product/competitive-segments-view';
import { GhostDeltaChart } from './GhostDeltaChart';
import { ShareCardPanel } from './ShareCardPanel';
import { canShareAttempt, shareRoutePath } from '../product/share-card';
import { competitiveStartedAtMs } from '../domain/attempt';
import { styles } from './styles';

type AttemptResultScreenProps = {
  title: string;
  route: Route | null;
  attempt: Attempt;
  journey: JourneyFocusAnalysis | null;
  debug?: CombinedAttemptDebug | null;
  debugPending?: boolean;
  pathAnalyticsPending?: boolean;
  debugError?: string | null;
  pathAnalyticsError?: string | null;
  pathAnalyticsUnavailable?: boolean;
  busy: boolean;
  error: string | null;
  doneLabel?: string;
  onDone: () => void;
  onRetryPathAnalytics?: () => void;
  onHideIncomplete?: () => void;
  onRestoreIncomplete?: () => void;
  onChangeMode?: (mode: TransportationMode) => void;
  /** Competitive segment times (#81); omitted for callers without the feature. */
  segments?: CompetitiveSegmentsService;
  /** True only on the just-finished result screen: derive this run's segments if not stored yet. */
  deriveSegmentsIfMissing?: boolean;
  /** Segment to highlight on the map when opened from a segment board entry. */
  initialSegmentKey?: string | null;
  /** Post-run competitive start correction (#81); omitted for callers without the feature. */
  onApplyStartCorrection?: (attemptId: string, checkpointId: string) => void;
  onRevertStartCorrection?: (attemptId: string) => void;
  /** Saved place names, to name the journey on a partial / corrected result's share card. */
  originName?: string | null;
  destinationName?: string | null;
};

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

function incompleteSubtitle(attempt: Attempt, debug: CombinedAttemptDebug | null | undefined): string {
  if (attempt.lifecycle === 'abandoned') {
    return 'This attempt was interrupted and is not an official run.';
  }
  if (attempt.lifecycle === 'cancelled') {
    return 'This attempt was cancelled and is not an official run.';
  }
  const label = debug?.place.incompleteLabel ?? incompleteAttemptLabel(attempt);
  if (label === 'DID NOT START') {
    return 'DID NOT START — automatic start was never recognized.';
  }
  if (label === 'DID NOT FINISH') {
    return 'DID NOT FINISH — automatic finish was never recognized.';
  }
  return 'This attempt is not an official journey.';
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

function deltaStyle(deltaMs: number | null) {
  if (deltaMs == null || deltaMs === 0) {
    return styles.deltaNeutral;
  }
  return deltaMs < 0 ? styles.deltaFaster : styles.deltaSlower;
}

function stopCountLabel(count: number): string {
  return count === 1 ? '1 stop' : `${count} stops`;
}

function comparisonTone(deltaMs: number): RouteMapWaitMarkerTone {
  if (deltaMs > 0) {
    return 'more';
  }
  if (deltaMs < 0) {
    return 'less';
  }
  return 'wait';
}

function ResultExplanationBlock({
  explanation,
  displayedComparisonLocations,
  selectedComparisonId,
  onSelectLocation,
}: {
  explanation: ResultExplanation;
  displayedComparisonLocations: WaitComparisonLocationEntry[];
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  if (explanation.availability === 'no_comparison_target') {
    return null;
  }

  if (explanation.availability === 'headline_only') {
    return (
      <View style={styles.explanationSection}>
        <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
        <Text style={styles.mutedText}>No trustworthy waiting or moving breakdown versus this PB.</Text>
      </View>
    );
  }

  if (explanation.rows.length === 0) {
    return (
      <View style={styles.explanationSection}>
        <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
        <Text style={styles.mutedText}>No large enough waiting or moving difference to highlight.</Text>
      </View>
    );
  }

  return (
    <View style={styles.explanationSection}>
      <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
      {explanation.headlineDeltaMs != null ? (
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>vs PB</Text>
          <Text style={deltaStyle(explanation.headlineDeltaMs)}>
            {formatExplanationDelta(explanation.headlineDeltaMs)}
          </Text>
        </View>
      ) : null}
      {explanation.rows.map((row) => (
        <ExplanationRowView
          key={row.id}
          row={row}
          displayedComparisonLocations={displayedComparisonLocations}
          selectedComparisonId={selectedComparisonId}
          onSelectLocation={onSelectLocation}
        />
      ))}
    </View>
  );
}

function ExplanationRowView({
  row,
  displayedComparisonLocations,
  selectedComparisonId,
  onSelectLocation,
}: {
  row: ExplanationRow;
  displayedComparisonLocations: WaitComparisonLocationEntry[];
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  const linkedLocation =
    row.waitLocationId == null
      ? null
      : (displayedComparisonLocations.find((location) => location.id === row.waitLocationId) ?? null);
  const selected = linkedLocation != null && selectedComparisonId === linkedLocation.id;
  const deltaText = (
    <Text
      style={[
        row.role === 'detail' ? styles.explanationChildDuration : styles.explanationDuration,
        row.deltaMs > 0 ? styles.waitComparisonMore : null,
        row.deltaMs < 0 ? styles.waitComparisonLess : null,
      ]}
    >
      {formatExplanationDelta(row.deltaMs)}
    </Text>
  );
  const labelText = (
    <Text style={row.role === 'detail' ? styles.explanationChildLabel : styles.explanationLabel}>{row.label}</Text>
  );

  if (linkedLocation) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${formatExplanationDelta(row.deltaMs)} ${row.label}`}
        onPress={() => onSelectLocation(linkedLocation)}
        style={[
          styles.explanationRow,
          row.role === 'detail' ? styles.explanationChildRow : null,
          selected ? styles.selectedCard : null,
        ]}
      >
        {deltaText}
        {labelText}
      </Pressable>
    );
  }

  return (
    <View style={[styles.explanationRow, row.role === 'detail' ? styles.explanationChildRow : null]}>
      {deltaText}
      {labelText}
    </View>
  );
}

function WaitingVsPbBlock({
  comparison,
  selectedComparisonId,
  onSelectLocation,
}: {
  comparison: WaitComparison;
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  if (!comparison.available) {
    return (
      <View style={styles.movementSection}>
        <Text style={styles.sectionLabel}>WAITING VS PB</Text>
        <Text style={styles.mutedText}>
          {comparison.unavailableReason
            ? describeWaitComparisonUnavailable(comparison.unavailableReason)
            : 'Waiting comparison is unavailable.'}
        </Text>
      </View>
    );
  }

  const equal = comparison.waitingDeltaMs === 0;

  return (
    <View style={styles.movementSection}>
      <Text style={styles.sectionLabel}>WAITING VS PB</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Waiting vs PB</Text>
        <Text style={deltaStyle(comparison.waitingDeltaMs)}>
          {formatWaitComparisonDelta(comparison.waitingDeltaMs)}
        </Text>
      </View>
      {equal && comparison.displayedLocations.length === 0 ? (
        <Text style={styles.mutedText}>About the same confirmed waiting as the PB run.</Text>
      ) : null}
      {comparison.displayedLocations.map((location) => {
        const selected = selectedComparisonId === location.id;
        return (
          <Pressable
            key={location.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Waiting versus PB ${formatWaitComparisonDelta(location.deltaMs)}, ${formatWaitComparisonLocation(location)}`}
            onPress={() => onSelectLocation(location)}
            style={[styles.waitRow, selected ? styles.selectedCard : null]}
          >
            <Text
              style={[
                styles.waitDuration,
                location.deltaMs > 0 ? styles.waitComparisonMore : null,
                location.deltaMs < 0 ? styles.waitComparisonLess : null,
              ]}
            >
              {formatWaitComparisonDelta(location.deltaMs)}
            </Text>
            <Text style={styles.waitLocation}>{formatWaitComparisonLocation(location)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function MovementBreakdownBlock({
  breakdown,
  waitEvents,
  selectedWaitId,
  onSelectWait,
}: {
  breakdown: MovementBreakdown;
  waitEvents: WaitEvent[];
  selectedWaitId: string | null;
  onSelectWait: (waitId: string) => void;
}) {
  if (!isMovementDisplayable(breakdown)) {
    return (
      <View style={styles.movementSection}>
        <Text style={styles.sectionLabel}>MOVEMENT</Text>
        <Text style={styles.mutedText}>
          Not enough trustworthy telemetry to classify moving vs waiting.
        </Text>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>Coverage</Text>
          <Text style={styles.statValue}>{formatPercent(breakdown.coverageRatio)}</Text>
        </View>
      </View>
    );
  }

  const waitingShare =
    breakdown.officialTimeMs > 0 ? breakdown.waitingMs / breakdown.officialTimeMs : null;

  return (
    <View style={styles.movementSection}>
      <Text style={styles.sectionLabel}>MOVEMENT</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Moving</Text>
        <Text style={styles.statValue}>{formatElapsed(breakdown.movingMs)}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Waiting</Text>
        <Text style={styles.statValue}>
          {formatElapsed(breakdown.waitingMs)}
          {waitingShare == null ? '' : ` · ${formatPercent(waitingShare)}`}
          {` · ${stopCountLabel(waitEvents.length)}`}
        </Text>
      </View>
      {waitEvents.map((event, index) => {
        const selected = selectedWaitId === event.id;
        return (
          <Pressable
            key={event.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Wait ${index + 1}, ${formatWaitEventDuration(event.durationMs)}, ${formatWaitEventLocation(event)}`}
            onPress={() => onSelectWait(event.id)}
            style={[styles.waitRow, selected ? styles.selectedCard : null]}
          >
            <Text style={styles.waitDuration}>
              {index + 1}. {formatWaitEventDuration(event.durationMs)}
            </Text>
            <Text style={styles.waitLocation}>{formatWaitEventLocation(event)}</Text>
          </Pressable>
        );
      })}
      {breakdown.trust === 'partial' ? (
        <View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Uncertain</Text>
            <Text style={styles.statValue}>{formatElapsed(breakdown.unknownMs)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Coverage</Text>
            <Text style={styles.statValue}>{formatPercent(breakdown.coverageRatio)}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function PlaceDebugPanel({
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

function DebugTracePanel({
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

export function AttemptResultScreen({
  title,
  route,
  attempt,
  journey,
  debug = null,
  debugPending = false,
  pathAnalyticsPending = false,
  debugError = null,
  pathAnalyticsError = null,
  pathAnalyticsUnavailable = false,
  busy,
  error,
  doneLabel = 'DONE',
  onDone,
  onRetryPathAnalytics,
  onHideIncomplete,
  onRestoreIncomplete,
  onChangeMode,
  segments,
  deriveSegmentsIfMissing = false,
  initialSegmentKey = null,
  onApplyStartCorrection,
  onRevertStartCorrection,
  originName = null,
  destinationName = null,
}: AttemptResultScreenProps) {
  const completed = attempt.lifecycle === 'completed';
  const canHide = onHideIncomplete != null && canHideIncompleteAttempt(attempt);
  const canRestore = onRestoreIncomplete != null && canRestoreIncompleteAttempt(attempt);
  const analysis = journey?.pathAnalytics ?? null;
  const focus = analysis?.focus;
  const competitive = isJourneyCompetitive(attempt);
  const official = competitive ? (journey?.officialTimeMs ?? officialTimeMs(attempt)) : null;
  const waitEvents = focus?.eligible === true ? focus.waitEvents : [];
  const displayableMovement = focus?.movement != null && isMovementDisplayable(focus.movement);
  const visibleWaitEvents = displayableMovement ? waitEvents : [];
  const locatedWaits = visibleWaitEvents.filter(
    (event) => event.locationState === 'located' && event.coordinate != null,
  );
  const [selection, setSelection] = useState<{
    attemptId: string;
    markerId: string;
    comparisonId: string | null;
  } | null>(null);
  const [ghostSelection, setGhostSelection] = useState<{
    attemptId: string;
    point: GhostChartSelection;
  } | null>(null);
  const [pageScrollEnabled, setPageScrollEnabled] = useState(true);
  const [segmentKeyState, setSegmentKeyState] = useState<{ attemptId: string; key: string | null } | null>(null);
  const [segmentLoad, setSegmentLoad] = useState<{ attemptId: string; view: AttemptSegmentsView } | null>(null);
  const segmentView = segmentLoad?.attemptId === attempt.id ? segmentLoad.view : null;
  const onSegmentsLoaded = useCallback(
    (attemptId: string, view: AttemptSegmentsView) => setSegmentLoad({ attemptId, view }),
    [],
  );
  const highlightedSegmentKey =
    segmentKeyState?.attemptId === attempt.id ? segmentKeyState.key : initialSegmentKey;
  const highlightedRow = segmentView?.rows.find((row) => row.key === highlightedSegmentKey) ?? null;
  const segmentHighlight = segmentHighlightPath(
    debug?.place.samples.map((entry) => entry.sample) ?? [],
    highlightedRow?.startedAtMs ?? null,
    highlightedRow?.endedAtMs ?? null,
  );
  const segmentHighlightLines =
    segmentHighlight.length >= 2 && highlightedRow
      ? [{ id: 'segment-highlight', name: highlightedRow.label, path: segmentHighlight, color: '#ffb300' }]
      : [];
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState<string | null>(null);
  const shareInput = { attempt, journey, segments: segmentView, originName, destinationName };
  const shareable = completed && canShareAttempt(shareInput);
  const shareRoute = shareOpen === attempt.id && shareable
    ? shareRoutePath({
        samples: debug?.place.samples.map((entry) => entry.sample) ?? [],
        startMs: competitiveStartedAtMs(attempt),
        endMs: attempt.finishedAtMs,
        fallbackPath: route?.referencePath ?? [],
      })
    : [];
  const selectedWaitId = selection?.attemptId === attempt.id ? selection.markerId : null;
  const selectedComparisonId = selection?.attemptId === attempt.id ? selection.comparisonId : null;
  const activeGhostSelection = ghostSelection?.attemptId === attempt.id ? ghostSelection.point : null;
  const ghostMapPoint =
    competitive && route && activeGhostSelection
      ? pointAtProgress(route.referencePath, activeGhostSelection.progressMeters)
      : null;
  const waitingComparison = focus?.eligible === true ? analysis?.waitingComparison : null;
  const ghostComparison = focus?.eligible === true ? analysis?.ghostComparison : null;
  const displayedComparisonLocations =
    waitingComparison?.available === true ? waitingComparison.displayedLocations : [];
  const waitToneById = new Map<string, RouteMapWaitMarkerTone>();
  for (const location of displayedComparisonLocations) {
    const tone = comparisonTone(location.deltaMs);
    if (tone === 'wait') {
      continue;
    }
    for (const waitId of location.currentEventIds) {
      waitToneById.set(waitId, tone);
    }
  }
  const selectMarker = (markerId: string, comparisonId: string | null = null) => {
    setSelection({ attemptId: attempt.id, markerId, comparisonId });
  };
  const selectWait = (waitId: string) => {
    const location = displayedComparisonLocations.find((entry) => entry.currentEventIds.includes(waitId));
    selectMarker(waitId, location?.id ?? null);
  };
  const selectComparison = (location: WaitComparisonLocationEntry) => {
    const currentWaitId = location.currentEventIds.find((waitId) =>
      locatedWaits.some((event) => event.id === waitId),
    );
    selectMarker(currentWaitId ?? location.id, location.id);
  };

  const checkpoints = route ? checkpointMapPoints(route.referencePath, route.checkpoints) : [];
  const waitMarkers = [
    ...locatedWaits.flatMap((event) =>
      event.coordinate
        ? [
            {
              id: event.id,
              point: event.coordinate,
              label: formatWaitEventDuration(event.durationMs),
              tone: waitToneById.get(event.id) ?? 'wait',
            },
          ]
        : [],
    ),
    ...displayedComparisonLocations.flatMap((location) => {
      if (location.matchState !== 'reference-only' || location.coordinate == null) {
        return [];
      }
      return [
        {
          id: location.id,
          point: location.coordinate,
          label: formatWaitComparisonDelta(location.deltaMs),
          tone: comparisonTone(location.deltaMs),
        },
      ];
    }),
  ];
  const inspectedPlaceDebugSample =
    debug?.place.samples.find((entry) => entry.sample.id === selectedSampleId) ??
    debug?.place.samples[0] ??
    null;
  const debugSamples = (debug?.place.samples ?? []).map((entry) => ({
    id: entry.sample.id,
    point: { latitude: entry.sample.latitude, longitude: entry.sample.longitude },
    accepted: entry.accepted,
  }));

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.attemptResultScroll}
        contentContainerStyle={competitive ? styles.attemptResultScrollContent : styles.content}
        scrollEnabled={pageScrollEnabled}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
      {competitive ? (
        <View style={styles.attemptResultHeader}>
          <Text style={styles.kicker}>{completed ? 'ATTEMPT COMPLETE' : 'ATTEMPT ENDED'}</Text>
          <Text style={styles.title}>{title}</Text>
          {official != null ? <Text style={styles.title}>{formatElapsed(official)}</Text> : null}
          {journey?.isPb ? <Text style={styles.pbBadge}>PB</Text> : null}
          {journey?.deltaVsPbMs != null ? (
            <Text style={deltaStyle(journey.deltaVsPbMs)}>
              {formatSignedDelta(journey.deltaVsPbMs)} vs PB
            </Text>
          ) : null}
          {journey?.deltaVsPreviousMs != null ? (
            <Text style={deltaStyle(journey.deltaVsPreviousMs)}>
              {formatSignedDelta(journey.deltaVsPreviousMs)} vs previous
            </Text>
          ) : null}
          {journey?.rank != null ? (
            <Text style={styles.subtitle}>{formatRankAmong(journey.rank, journey.summary.rankedAttemptCount)}</Text>
          ) : null}
          {journey ? (
            <ResultExplanationBlock
              explanation={journey.resultExplanation}
              displayedComparisonLocations={displayedComparisonLocations}
              selectedComparisonId={selectedComparisonId}
              onSelectLocation={selectComparison}
            />
          ) : null}
          {pathAnalyticsPending ? (
            <Text style={styles.mutedText}>Loading path analytics…</Text>
          ) : pathAnalyticsError ? (
            <View>
              <Text style={styles.errorText}>{pathAnalyticsError}</Text>
              {onRetryPathAnalytics ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retry path analytics"
                  onPress={onRetryPathAnalytics}
                  style={[styles.button, styles.secondaryButton, styles.pathAnalyticsRetry]}
                >
                  <Text style={styles.buttonText}>RETRY</Text>
                </Pressable>
              ) : null}
            </View>
          ) : pathAnalyticsUnavailable || journey?.pathUnavailable ? (
            <Text style={styles.warningText}>{PATH_ANALYTICS_UNAVAILABLE_MESSAGE}</Text>
          ) : null}
        </View>
      ) : null}

      {segments && onApplyStartCorrection && onRevertStartCorrection && completed ? (
        <StartCorrectionPanel
          key={`correction-${attempt.id}-${attempt.startCorrection?.crossingAtMs ?? 'none'}`}
          service={segments}
          attempt={attempt}
          busy={busy}
          onApply={onApplyStartCorrection}
          onRevert={onRevertStartCorrection}
        />
      ) : null}

      {route || debug?.place.recordedPath.length || debugPending ? (
        <View style={styles.attemptMapPane} collapsable={false}>
          {route || debug?.place.recordedPath.length ? (
            <DeferredMapSlot style={styles.attemptMap} label="Loading map…">
              <RouteMap
            path={route?.referencePath ?? []}
            pathVariants={segmentHighlightLines}
            startZone={route?.startZone}
            finishZone={route?.finishZone}
            checkpoints={checkpoints}
            waitMarkers={waitMarkers}
            selectedMarkerId={selectedWaitId}
            previewPoint={ghostMapPoint}
            recordedPath={debug?.place.recordedPath ?? []}
            debugSamples={debugSamples}
            selectedSampleId={selectedSampleId}
            officialStartPoint={debug?.place.officialStartPoint ?? null}
            officialFinishPoint={debug?.place.officialFinishPoint ?? null}
            onWaitMarkerPress={(markerId) => {
              const location = displayedComparisonLocations.find((entry) => entry.id === markerId);
              if (location) {
                selectComparison(location);
                return;
              }
              selectWait(markerId);
            }}
            onMapPress={(point) => {
              if (debug?.variant) {
                const tappedSample = nearestDebugSample(debug.variant.samples, point);
                if (tappedSample) {
                  setSelectedSampleId(tappedSample.sample.id);
                  return;
                }
              }
              const tappedPlace = debug?.place.samples.find((entry) => entry.sample.id === selectedSampleId);
              if (tappedPlace) {
                setSelectedSampleId(tappedPlace.sample.id);
              }
              const nearestPlace = debug
                ? debug.place.samples.reduce<{ id: string; distance: number } | null>((best, entry) => {
                    const distance = Math.abs(entry.sample.latitude - point.latitude) + Math.abs(entry.sample.longitude - point.longitude);
                    if (!best || distance < best.distance) {
                      return { id: entry.sample.id, distance };
                    }
                    return best;
                  }, null)
                : null;
              if (nearestPlace) {
                setSelectedSampleId(nearestPlace.id);
                return;
              }
              const tappedWaitId = waitEventIdNearPoint(visibleWaitEvents, point);
              if (tappedWaitId) {
                selectWait(tappedWaitId);
                return;
              }
              const tappedComparisonId = waitComparisonLocationIdNearPoint(displayedComparisonLocations, point);
              const location = displayedComparisonLocations.find((entry) => entry.id === tappedComparisonId);
              if (location) {
                selectComparison(location);
                return;
              }
              setGhostSelection(null);
            }}
            cameraGesturesEnabled={false}
            style={styles.attemptMap}
          />
            </DeferredMapSlot>
          ) : (
            <Text style={styles.mutedText}>Loading map…</Text>
          )}
        </View>
      ) : null}

      {focus?.eligible === true && ghostComparison ? (
        <View style={styles.ghostChartPane} collapsable={false}>
          <GhostDeltaChart
            comparison={ghostComparison}
            isCurrentPb={journey?.isPb === true}
            selection={activeGhostSelection}
            onSelect={(point) => {
              setGhostSelection(point ? { attemptId: attempt.id, point } : null);
            }}
            onScrubChange={(active) => setPageScrollEnabled(!active)}
          />
        </View>
      ) : null}

        {!competitive && isPartialAttempt(attempt) && completed ? (
          <View>
            <Text style={styles.kicker}>{attempt.startCorrection ? 'CORRECTED START' : 'PARTIAL RUN'}</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>
              {attempt.startCorrection
                ? `Started from ${attempt.startCorrection.checkpointName} (corrected after the run). The walking prefix is excluded; it counts on segment boards from there on, never on the full-route board or personal best.`
                : 'This run started at a checkpoint. It counts on segment boards only, never on the full-route board or personal best.'}
            </Text>
          </View>
        ) : !competitive ? (
          <View>
            <Text style={styles.kicker}>{completed ? 'ATTEMPT COMPLETE' : 'ATTEMPT ENDED'}</Text>
            <Text style={styles.title}>
              {debug?.place.incompleteLabel ?? incompleteAttemptLabel(attempt) ?? title}
            </Text>
            <Text style={styles.subtitle}>{incompleteSubtitle(attempt, debug)}</Text>
          </View>
        ) : null}
        {debug ? (
          <PlaceDebugPanel
            debug={debug.place}
            selectedSample={inspectedPlaceDebugSample}
            onSelectSample={setSelectedSampleId}
          />
        ) : debugPending ? (
          <Text style={styles.mutedText}>Loading debug trace…</Text>
        ) : debugError ? (
          <Text style={styles.errorText}>{debugError}</Text>
        ) : null}
        {debug?.variant ? (
          <DebugTracePanel
            debug={debug.variant}
            selectedSample={
              debug.variant.samples.find((entry) => entry.sample.id === selectedSampleId) ?? null
            }
            onSelectSample={setSelectedSampleId}
          />
        ) : null}
        {focus?.eligible === true && focus.movement ? (
          <MovementBreakdownBlock
            breakdown={focus.movement}
            waitEvents={visibleWaitEvents}
            selectedWaitId={selectedWaitId}
            onSelectWait={selectWait}
          />
        ) : null}
        {focus?.eligible === true && waitingComparison ? (
          <WaitingVsPbBlock
            comparison={waitingComparison}
            selectedComparisonId={selectedComparisonId}
            onSelectLocation={selectComparison}
          />
        ) : null}
        {segments ? (
          <AttemptSegmentsPanel
            key={`${attempt.id}-${attempt.startCorrection?.crossingAtMs ?? 'none'}`}
            service={segments}
            attempt={attempt}
            deriveIfMissing={deriveSegmentsIfMissing}
            highlightKey={highlightedSegmentKey}
            onSelectSegment={(key) => setSegmentKeyState({ attemptId: attempt.id, key })}
            onLoaded={onSegmentsLoaded}
          />
        ) : null}
        {segments && isPartialAttempt(attempt) && completed ? (
          <PotentialRecordPanel
            key={`potential-${attempt.id}-${attempt.startCorrection?.crossingAtMs ?? 'none'}`}
            service={segments}
            attempt={attempt}
          />
        ) : null}
        {onChangeMode ? (
          <View>
            <Text style={styles.sectionLabel}>TRANSPORTATION MODE</Text>
            <View style={styles.modeRow}>
              {TRANSPORTATION_MODES.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => onChangeMode(item.id)}
                  style={[
                    styles.modeChip,
                    item.id === attempt.transportationMode ? styles.modeChipSelected : null,
                  ]}
                >
                  <Text style={styles.modeChipText}>{transportationModeLabel(item.id)}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {focus?.eligible === true ? (
          <View>
            <Text style={styles.sectionLabel}>SPLITS</Text>
            <View style={styles.splitHeader}>
              <Text style={styles.splitHeaderText}>SEGMENT</Text>
              <Text style={styles.splitHeaderText}>TIME    Δ PB</Text>
            </View>
            {analysis?.segments.map((segment) => (
              <View key={segment.spec.id} style={styles.splitBlock}>
                <Text style={styles.splitConnector}>{segmentEndpointLabel(segment.spec.from)}</Text>
                <Text style={styles.splitConnector}>↓</Text>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>{segmentEndpointLabel(segment.spec.to)}</Text>
                  <Text style={styles.statValue}>
                    {segment.durationMs == null ? '—' : formatElapsed(segment.durationMs)}
                    {segment.deltaVsPbRunMs == null
                      ? ''
                      : `   ${formatSignedDelta(segment.deltaVsPbRunMs)}`}
                  </Text>
                </View>
                {segment.durationMs == null ? (
                  <Text style={styles.mutedText}>Unavailable for this layout</Text>
                ) : null}
                {segment.isNewGold ? <Text style={styles.goldText}>GOLD</Text> : null}
              </View>
            ))}
            <View style={styles.statRow}>
              <Text style={styles.statLabel}>PB</Text>
              <Text style={styles.statValue}>
                {journey?.summary.pbTimeMs == null ? '—' : formatElapsed(journey.summary.pbTimeMs)}
              </Text>
            </View>
            <View style={styles.statRow}>
              <Text style={styles.statLabel}>This run</Text>
              <Text style={styles.statValue}>{official == null ? '—' : formatElapsed(official)}</Text>
            </View>
            <View style={styles.statRow}>
              <Text style={styles.statLabel}>Sum of Best</Text>
              <Text style={styles.statValue}>
                {analysis?.sumOfBestMs == null ? '—' : formatElapsed(analysis.sumOfBestMs)}
              </Text>
            </View>
          </View>
        ) : competitive ? (
          <View>
            <View style={styles.statRow}>
              <Text style={styles.statLabel}>PB</Text>
              <Text style={styles.statValue}>
                {journey?.summary.pbTimeMs == null ? '—' : formatElapsed(journey.summary.pbTimeMs)}
              </Text>
            </View>
            <View style={styles.statRow}>
              <Text style={styles.statLabel}>This run</Text>
              <Text style={styles.statValue}>{official == null ? '—' : formatElapsed(official)}</Text>
            </View>
          </View>
        ) : null}

        {attempt.startedAtMs != null ? (
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Started</Text>
            <Text style={styles.statValue}>{formatTimeOfDay(attempt.startedAtMs)}</Text>
          </View>
        ) : null}
        {attempt.finishedAtMs != null ? (
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Finished</Text>
            <Text style={styles.statValue}>{formatTimeOfDay(attempt.finishedAtMs)}</Text>
          </View>
        ) : null}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        {shareable && shareOpen === attempt.id ? (
          <ShareCardPanel
            key={`share-${attempt.id}`}
            input={shareInput}
            routePath={shareRoute}
            onClose={() => setShareOpen(null)}
          />
        ) : null}
        <View style={styles.actions}>
          {shareable && shareOpen !== attempt.id ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share this result"
              disabled={busy}
              onPress={() => setShareOpen(attempt.id)}
              style={[styles.button, styles.secondaryButton, busy ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>SHARE</Text>
            </Pressable>
          ) : null}
          {canHide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hide this incomplete attempt"
              disabled={busy}
              onPress={() => onHideIncomplete?.()}
              style={[styles.button, styles.secondaryButton, busy ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>HIDE INCOMPLETE</Text>
            </Pressable>
          ) : null}
          {canRestore ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Restore this incomplete attempt"
              disabled={busy}
              onPress={() => onRestoreIncomplete?.()}
              style={[styles.button, styles.secondaryButton, busy ? styles.disabledButton : null]}
            >
              <Text style={styles.buttonText}>RESTORE INCOMPLETE</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={doneLabel}
            onPress={onDone}
            style={[styles.button, styles.primaryButton]}
          >
            <Text style={styles.buttonText}>{doneLabel}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
