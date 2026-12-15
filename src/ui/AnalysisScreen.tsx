import { useState } from 'react';
import { Text, View } from 'react-native';

import { segmentEndpointLabel } from '../domain/attempt-analysis';
import { isJourneyCompetitive, officialTimeMs, type Attempt } from '../domain/attempt';
import { checkpointMapPoints } from '../domain/course-layout';
import { formatElapsed, formatSignedDelta } from '../domain/duration';
import { type GhostChartSelection } from '../domain/ghost-chart';
import { PATH_ANALYTICS_UNAVAILABLE_MESSAGE, type JourneyFocusAnalysis } from '../domain/journey-analysis';
import { isMovementDisplayable } from '../domain/movement-analysis';
import { pointAtProgress } from '../domain/path-projection';
import type { Route } from '../domain/route';
import { formatWaitEventDuration, waitEventIdNearPoint } from '../domain/wait-events';
import {
  formatWaitComparisonDelta,
  waitComparisonLocationIdNearPoint,
  type WaitComparisonLocationEntry,
} from '../domain/wait-comparison';
import { RouteMap, type RouteMapWaitMarkerTone } from '../map/RouteMap';
import type { CombinedAttemptDebug } from '../product/route-workspace';
import { segmentHighlightPath } from '../product/competitive-segments-view';
import { AttemptSegmentsPanel, type AttemptSegmentsLoad } from './AttemptSegmentsPanel';
import { MovementBreakdownBlock, ResultExplanationBlock, WaitingVsPbBlock } from './AnalysisBlocks';
import { DeferredMapSlot } from './DeferredMapSlot';
import { GhostDeltaChart } from './GhostDeltaChart';
import { Card, ErrorState, LoadingState, Row, Screen, ScreenHeader, SecondaryButton, SectionHeader } from './primitives';
import { analysisHeaderSummary, type ResultPresentation } from './result-presentation';
import { colors, spacing, typography } from './theme';
import { styles } from './styles';

export type AnalysisScreenProps = {
  presentation: ResultPresentation;
  attempt: Attempt;
  route: Route | null;
  journey: JourneyFocusAnalysis | null;
  debug: CombinedAttemptDebug | null;
  debugPending: boolean;
  debugError: string | null;
  pathAnalyticsPending: boolean;
  pathAnalyticsError: string | null;
  pathAnalyticsUnavailable: boolean;
  onRetryPathAnalytics?: () => void;
  segmentsLoad: AttemptSegmentsLoad | null;
  onRetrySegments: () => void;
  highlightedSegmentKey: string | null;
  onSelectSegment: (key: string | null) => void;
  /** Back is always actionable: it never waits on any of the analysis sections. */
  onBack: () => void;
  onOpenDiagnostics: () => void;
};

function comparisonTone(deltaMs: number): RouteMapWaitMarkerTone {
  if (deltaMs > 0) {
    return 'more';
  }
  if (deltaMs < 0) {
    return 'less';
  }
  return 'wait';
}

/**
 * Run analysis (redesign 2.0 stage 2): the deliberate second step after the result. The existing
 * interactive-as-before map, ghost chart, WHERE TIME WENT, movement/wait breakdown, waiting vs PB,
 * segment times and splits are moved here unchanged from the old single-scroll result screen. No
 * new calculation. Heavy parts mount only when this screen opens, and each section has its own
 * loading / error / retry state, so Back is never blocked. Raw debug/diagnostic values live on the
 * Technical diagnostics screen.
 */
export function AnalysisScreen({
  presentation,
  attempt,
  route,
  journey,
  debug,
  debugPending,
  debugError,
  pathAnalyticsPending,
  pathAnalyticsError,
  pathAnalyticsUnavailable,
  onRetryPathAnalytics,
  segmentsLoad,
  onRetrySegments,
  highlightedSegmentKey,
  onSelectSegment,
  onBack,
  onOpenDiagnostics,
}: AnalysisScreenProps) {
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

  const segmentView = segmentsLoad?.view ?? null;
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

  return (
    <Screen
      scrollEnabled={pageScrollEnabled}
      header={
        <ScreenHeader
          title="Analysis"
          subtitle={analysisHeaderSummary(presentation)}
          onBack={onBack}
          trailing={
            <SecondaryButton
              label="Diagnostics"
              accessibilityLabel="Open technical diagnostics"
              width="inline"
              onPress={onOpenDiagnostics}
            />
          }
        />
      }
    >
      {pathAnalyticsPending ? <LoadingState label="Loading path analytics…" /> : null}
      {!pathAnalyticsPending && pathAnalyticsError ? (
        <ErrorState
          title="Path analytics failed"
          message={pathAnalyticsError}
          onRetry={onRetryPathAnalytics}
          retryLabel="Retry"
        />
      ) : null}
      {!pathAnalyticsPending && !pathAnalyticsError && (pathAnalyticsUnavailable || journey?.pathUnavailable) ? (
        <Text style={cautionNote}>{PATH_ANALYTICS_UNAVAILABLE_MESSAGE}</Text>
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
            <LoadingState label="Loading map…" />
          )}
        </View>
      ) : null}
      {!debugPending && debugError ? (
        <ErrorState title="Trace could not be loaded" message={debugError} />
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

      {journey ? (
        <ResultExplanationBlock
          explanation={journey.resultExplanation}
          displayedComparisonLocations={displayedComparisonLocations}
          selectedComparisonId={selectedComparisonId}
          onSelectLocation={selectComparison}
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
      {segmentsLoad ? (
        <AttemptSegmentsPanel
          load={segmentsLoad}
          onRetry={onRetrySegments}
          highlightKey={highlightedSegmentKey}
          onSelectSegment={onSelectSegment}
        />
      ) : null}

      {focus?.eligible === true ? (
        <View>
          <SectionHeader title="Splits" />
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
                  {segment.deltaVsPbRunMs == null ? '' : `   ${formatSignedDelta(segment.deltaVsPbRunMs)}`}
                </Text>
              </View>
              {segment.durationMs == null ? <Text style={styles.mutedText}>Unavailable for this layout</Text> : null}
              {segment.isNewGold ? <Text style={styles.goldText}>GOLD</Text> : null}
            </View>
          ))}
          <Card>
            <Row label="PB" value={journey?.summary.pbTimeMs == null ? '—' : formatElapsed(journey.summary.pbTimeMs)} separator />
            <Row label="This run" value={official == null ? '—' : formatElapsed(official)} separator />
            <Row label="Sum of Best" value={analysis?.sumOfBestMs == null ? '—' : formatElapsed(analysis.sumOfBestMs)} />
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}

const cautionNote = { color: colors.caution, ...typography.caption, marginTop: spacing.sm } as const;
