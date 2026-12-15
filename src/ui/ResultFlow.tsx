import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { competitiveStartedAtMs, type Attempt } from '../domain/attempt';
import type { JourneyFocusAnalysis } from '../domain/journey-analysis';
import type { Route, TransportationMode } from '../domain/route';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import { shareRoutePath } from '../product/share-card';
import type { CombinedAttemptDebug } from '../product/route-workspace';
import { AnalysisScreen } from './AnalysisScreen';
import type { AttemptSegmentsLoad } from './AttemptSegmentsPanel';
import { DiagnosticsScreen } from './DiagnosticsScreen';
import { ResultScreen } from './ResultScreen';
import { ShareCardPanel } from './ShareCardPanel';
import { selectResultPresentation } from './result-presentation';

/** The three views of one result: the daily result, the deliberate analysis, the diagnostics. */
export type ResultView = 'result' | 'analysis' | 'diagnostics';

export type ResultFlowProps = {
  /** Which of the three screens to show; owned by AppRoot navigation so system back can walk it. */
  view: ResultView;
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
  /** DONE for the just-finished result, BACK in history context. */
  doneLabel?: string;
  onDone: () => void;
  onViewAnalysis: () => void;
  onViewDiagnostics: () => void;
  onBackToResult: () => void;
  onBackToAnalysis: () => void;
  onRetryPathAnalytics?: () => void;
  onHideIncomplete?: () => void;
  onRestoreIncomplete?: () => void;
  onChangeMode?: (mode: TransportationMode) => void;
  /** Competitive segment times (#81); omitted for callers without the feature. */
  segments?: CompetitiveSegmentsService;
  /** True only on the just-finished result: derive this run's segments if not stored yet. */
  deriveSegmentsIfMissing?: boolean;
  /** Segment to highlight on the map when opened from a segment board entry. */
  initialSegmentKey?: string | null;
  onApplyStartCorrection?: (attemptId: string, checkpointId: string) => void;
  onRevertStartCorrection?: (attemptId: string) => void;
  /** Saved place names, to name the journey on a partial / corrected result's share card. */
  originName?: string | null;
  destinationName?: string | null;
};

type SegmentsState = { key: string; load: AttemptSegmentsLoad };

/**
 * Owner of everything the three result views share for one attempt: the single segment-view load
 * (the hero of a partial/corrected run, share eligibility and the Analysis segments list all read
 * it, so there is exactly one fetch), the share preview and the highlighted segment. AppRoot mounts
 * it with `key={attempt.id}`, so every piece of per-attempt UI state resets when the attempt
 * changes (risk 10 in the redesign spec) while a correction/revert on the same attempt reloads the
 * segment view through the correction key.
 */
export function ResultFlow({
  view,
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
  onViewAnalysis,
  onViewDiagnostics,
  onBackToResult,
  onBackToAnalysis,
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
}: ResultFlowProps) {
  const correctionKey = attempt.startCorrection?.crossingAtMs ?? 'none';
  const [retryNonce, setRetryNonce] = useState(0);
  const loadKey = `${attempt.id}|${correctionKey}|${retryNonce}`;
  const [loaded, setLoaded] = useState<SegmentsState | null>(null);
  const [segmentKeyState, setSegmentKeyState] = useState<{ attemptId: string; key: string | null } | null>(null);
  const [shareOpen, setShareOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!segments) {
      return;
    }
    let cancelled = false;
    void segments
      .loadAttemptSegments(attempt.id, { deriveIfMissing: deriveSegmentsIfMissing })
      .then((next) => {
        if (!cancelled) setLoaded({ key: loadKey, load: { status: 'ready', view: next } });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: loadKey, load: { status: 'error', view: null } });
      });
    return () => {
      cancelled = true;
    };
    // loadKey already encodes attempt id, correction and retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, loadKey, deriveSegmentsIfMissing]);

  const segmentsLoad: AttemptSegmentsLoad | null = !segments
    ? null
    : loaded?.key === loadKey
      ? loaded.load
      : { status: 'loading', view: null };
  const segmentView = segmentsLoad?.view ?? null;
  const highlightedSegmentKey =
    segmentKeyState?.attemptId === attempt.id ? segmentKeyState.key : initialSegmentKey;

  const presentation = selectResultPresentation({
    attempt,
    title,
    originName,
    destinationName,
    journey,
    segments: segmentView,
    segmentsFailed: segmentsLoad?.status === 'error',
    segmentsAbsent: !segments,
    journeySettled: !pathAnalyticsPending,
    incompleteLabelOverride: debug?.place.incompleteLabel ?? null,
    pathAnalyticsPending,
    pathAnalyticsError,
    pathAnalyticsUnavailable,
  });

  const shareable = presentation.share.shareable;
  const shareInput = { attempt, journey, segments: segmentView, originName, destinationName };
  const sharePanel =
    shareable && shareOpen === attempt.id ? (
      <ShareCardPanel
        key={`share-${attempt.id}`}
        input={shareInput}
        routePath={shareRoutePath({
          samples: debug?.place.samples.map((entry) => entry.sample) ?? [],
          startMs: competitiveStartedAtMs(attempt),
          endMs: attempt.finishedAtMs,
          fallbackPath: route?.referencePath ?? [],
        })}
        onClose={() => setShareOpen(null)}
      />
    ) : null;

  // The result stays mounted (hidden) under Analysis / Diagnostics so coming back neither refetches
  // the correction / potential-record panels nor resets the scroll position.
  const resultScreen = (
    <View
      style={view === 'result' ? fillStyle : hiddenStyle}
      accessibilityElementsHidden={view !== 'result'}
      importantForAccessibility={view === 'result' ? 'auto' : 'no-hide-descendants'}
    >
      <ResultScreen
        presentation={presentation}
        attempt={attempt}
        pbTimeMs={journey?.summary.pbTimeMs ?? null}
        busy={busy}
        error={error}
        doneLabel={doneLabel}
        pathAnalyticsError={pathAnalyticsError}
        onDone={onDone}
        onViewAnalysis={onViewAnalysis}
        onRetryPathAnalytics={onRetryPathAnalytics}
        segments={segments}
        segmentsFailed={segmentsLoad?.status === 'error'}
        onRetrySegments={() => setRetryNonce((value) => value + 1)}
        onApplyStartCorrection={onApplyStartCorrection}
        onRevertStartCorrection={onRevertStartCorrection}
        onChangeMode={onChangeMode}
        onHideIncomplete={onHideIncomplete}
        onRestoreIncomplete={onRestoreIncomplete}
        onShare={shareable && shareOpen !== attempt.id ? () => setShareOpen(attempt.id) : null}
        sharePanel={sharePanel}
      />
    </View>
  );

  if (view === 'diagnostics') {
    return (
      <>
        {resultScreen}
        <DiagnosticsScreen
          attempt={attempt}
          route={route}
          debug={debug}
          debugPending={debugPending}
          debugError={debugError}
          onBack={onBackToAnalysis}
          />
      </>
    );
  }

  if (view === 'analysis') {
    return (
      <>
        {resultScreen}
        <AnalysisScreen
          presentation={presentation}
          attempt={attempt}
          route={route}
          journey={journey}
          debug={debug}
          debugPending={debugPending}
          debugError={debugError}
          pathAnalyticsPending={pathAnalyticsPending}
          pathAnalyticsError={pathAnalyticsError}
          pathAnalyticsUnavailable={pathAnalyticsUnavailable}
          onRetryPathAnalytics={onRetryPathAnalytics}
          segmentsLoad={segmentsLoad}
          onRetrySegments={() => setRetryNonce((value) => value + 1)}
          highlightedSegmentKey={highlightedSegmentKey}
          onSelectSegment={(key) => setSegmentKeyState({ attemptId: attempt.id, key })}
          onBack={onBackToResult}
          onOpenDiagnostics={onViewDiagnostics}
          />
      </>
    );
  }

  return resultScreen;
}

const fillStyle = { flex: 1 } as const;
const hiddenStyle = { display: 'none' } as const;
