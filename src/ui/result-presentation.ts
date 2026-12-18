import {
  attemptKind,
  canHideIncompleteAttempt,
  canRestoreIncompleteAttempt,
  competitiveElapsedMs,
  incompleteAttemptLabel,
  isJourneyCompetitive,
  officialTimeMs,
  type Attempt,
} from '../domain/attempt';
import { formatElapsed, formatSignedDelta } from '../domain/duration';
import type { JourneyFocusAnalysis } from '../domain/journey-analysis';
import { segmentKey } from '../domain/segment-derivation';
import type { AttemptSegmentRow, AttemptSegmentsView } from '../product/competitive-segments-view';
import { shareCardEligibility, type ShareCardNotShareableReason } from '../product/share-card';
import type { StatusTone } from './theme';

/**
 * Red Light RNG 2.0 result presentation selector (issue #85, stage 2).
 *
 * A pure, render-free mapping from outputs the app already computes (the attempt, the journey
 * headline analysis, the attempt's segment view, the share eligibility) to what the first
 * viewport of the result screen shows. It performs no ranking, no PB logic, no timing and no
 * segment derivation: every number it formats comes from those existing outputs, and the only
 * arithmetic is formatting. When the canonical data does not establish a PB, a rank or a time,
 * the selector says so in a concise state instead of inferring one.
 */

export type ResultMode = 'full' | 'partial' | 'corrected' | 'incomplete';

export type ResultHero =
  /** A measured time to show large and tabular. */
  | { state: 'time'; ms: number; text: string; spoken: string; caption: string }
  /** The time exists but is not yet verified (a corrected start whose evidence has not loaded). */
  | { state: 'pending'; text: string; message: string }
  /** No time claim: DNF, DNS, pending validation, evidence unavailable. */
  | { state: 'none'; message: string | null };

export type ResultRecordKind =
  | 'personal_best'
  | 'first_run'
  | 'not_pb'
  | 'unranked'
  | 'segment_pb'
  | 'segment_first'
  | 'segment_ties'
  | 'segment_other'
  | 'pending'
  | 'unavailable'
  | 'none';

export type ResultRecord = {
  kind: ResultRecordKind;
  /** Restrained trophy only for a genuine PB (full route or segment) established by canonical data. */
  trophy: boolean;
  headline: string | null;
  comparison: string | null;
  comparisonTone: StatusTone;
  rankText: string | null;
  previousText: string | null;
  /** Concise honest state (first run excluded): loading, unranked, unavailable. */
  statusLine: string | null;
};

/**
 * Whether the run's competitive (board-eligible) result is established. Only a corrected start can
 * be `pending` / `unavailable` while the measured recording itself stays valid; every other mode
 * is `confirmed` (the hero/record states carry any loading or unavailability).
 */
export type ResultCompetitiveStatus = 'confirmed' | 'pending' | 'unavailable';

export type ResultPresentation = {
  mode: ResultMode;
  status: { tone: StatusTone; label: string };
  /** `Partial run` / `Corrected start`; null for a plain full run (no label needed). */
  scopeLabel: string | null;
  routeName: string;
  hero: ResultHero;
  record: ResultRecord;
  /** One concise provenance line shown near the hero (partial / corrected only). */
  provenanceSummary: string | null;
  /** Recorded-vs-effective provenance for the secondary details block. */
  provenanceDetails: string[];
  /** DNF / DNS / cancelled / abandoned / not-official explanation. */
  incompleteMessage: string | null;
  competitiveStatus: ResultCompetitiveStatus;
  share: { shareable: boolean; reason: ShareCardNotShareableReason | null };
  canHide: boolean;
  canRestore: boolean;
};

export type ResultPresentationInput = {
  attempt: Attempt;
  /** The title AppRoot already derived (journey title, else origin name); the last-resort route name. */
  title: string;
  originName: string | null;
  destinationName: string | null;
  /** Journey headline analysis; null while it loads. */
  journey: JourneyFocusAnalysis | null;
  /** The attempt's segment view; null while it loads or when the service is absent. */
  segments: AttemptSegmentsView | null;
  /** True when loading the segment view failed. */
  segmentsFailed?: boolean;
  /** True when no segment source exists at all (service absent): the view will never arrive. */
  segmentsAbsent?: boolean;
  /**
   * True once the journey headline load has settled (no longer pending) while `journey` is still
   * null: the comparison will never arrive, so it must not read "Loading comparison…" forever.
   */
  journeySettled?: boolean;
  /** Debug-derived DNS/DNF label, when the debug trace has loaded (otherwise derived from the attempt). */
  incompleteLabelOverride?: string | null;
};

const NO_RECORD: ResultRecord = {
  kind: 'none',
  trophy: false,
  headline: null,
  comparison: null,
  comparisonTone: 'neutral',
  rankText: null,
  previousText: null,
  statusLine: null,
};

export const CORRECTION_PENDING_MESSAGE = 'Checking the corrected start…';
export const CORRECTION_UNAVAILABLE_MESSAGE = 'Correction evidence unavailable';
export const COMPARISON_PENDING_MESSAGE = 'Loading comparison…';
export const SEGMENT_RESULT_PENDING_MESSAGE = 'Loading segment result…';
export const COMPARISON_UNAVAILABLE_MESSAGE = 'Comparison unavailable';
export const SEGMENT_RESULT_UNAVAILABLE_MESSAGE = 'Segment ranking unavailable for this run';
export const UNRANKED_MESSAGE = 'Unranked';
export const FIRST_RUN_MESSAGE = 'First run on this journey';
export const COMPETITIVE_RESULT_PENDING_MESSAGE = 'Competitive result pending';
export const COMPETITIVE_RESULT_UNAVAILABLE_MESSAGE = 'Competitive result unavailable';
export const TIME_UNAVAILABLE_MESSAGE = 'Official time unavailable';

/** `7 minutes 21 seconds`, for the hero's accessibility label. */
export function spokenDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const part = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (hours > 0) parts.push(part(hours, 'hour'));
  if (hours > 0 || minutes > 0) parts.push(part(minutes, 'minute'));
  parts.push(part(seconds, 'second'));
  return parts.join(' ');
}

function timeHero(ms: number, caption: string): ResultHero {
  return { state: 'time', ms, text: formatElapsed(ms), spoken: spokenDuration(ms), caption };
}

function sentenceCase(label: string): string {
  const lower = label.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Same copy the result screen has always used for a non-official attempt (moved, not reworded). */
export function incompleteResultMessage(attempt: Attempt, labelOverride?: string | null): string {
  if (attempt.lifecycle === 'abandoned') {
    return 'This attempt was interrupted and is not an official run.';
  }
  if (attempt.lifecycle === 'cancelled') {
    return 'This attempt was cancelled and is not an official run.';
  }
  const label = labelOverride ?? incompleteAttemptLabel(attempt);
  if (label === 'DID NOT START') {
    return 'DID NOT START — automatic start was never recognized.';
  }
  if (label === 'DID NOT FINISH') {
    return 'DID NOT FINISH — automatic finish was never recognized.';
  }
  return 'This attempt is not an official journey.';
}

function incompleteStatus(attempt: Attempt, labelOverride?: string | null): { tone: StatusTone; label: string } {
  if (attempt.lifecycle === 'abandoned') {
    return { tone: 'caution', label: 'Interrupted' };
  }
  if (attempt.lifecycle === 'cancelled') {
    return { tone: 'neutral', label: 'Cancelled' };
  }
  const label = labelOverride ?? incompleteAttemptLabel(attempt);
  if (label != null) {
    return { tone: 'danger', label: sentenceCase(label) };
  }
  return { tone: 'neutral', label: 'Not an official run' };
}

function journeyRouteName(input: ResultPresentationInput): string {
  const summaryTitle = input.journey?.summary.title;
  if (summaryTitle) return summaryTitle;
  if (input.originName && input.destinationName) return `${input.originName} → ${input.destinationName}`;
  return input.title;
}

function startCheckpointNameOf(input: ResultPresentationInput): string | null {
  return input.attempt.startCorrection?.checkpointName ?? input.segments?.startCheckpointName ?? null;
}

function partialRouteName(input: ResultPresentationInput): string {
  const checkpoint = startCheckpointNameOf(input);
  const destination = input.journey?.summary.destinationName ?? input.destinationName;
  if (checkpoint && destination) return `${checkpoint} → ${destination}`;
  if (checkpoint) return checkpoint;
  return input.title;
}

function fullRecord(journey: JourneyFocusAnalysis | null, settled: boolean): ResultRecord {
  if (!journey) {
    return settled
      ? { ...NO_RECORD, kind: 'unavailable', statusLine: COMPARISON_UNAVAILABLE_MESSAGE }
      : { ...NO_RECORD, kind: 'pending', statusLine: COMPARISON_PENDING_MESSAGE };
  }
  const total = journey.summary.rankedAttemptCount;
  const rankText = journey.rank != null && total > 0 ? `Rank ${journey.rank} of ${total}` : null;
  const previousText =
    journey.deltaVsPreviousMs != null ? `${formatSignedDelta(journey.deltaVsPreviousMs)} vs previous run` : null;

  if (journey.isPb) {
    if (journey.pbBeforeThisTimeMs == null) {
      // The only ranked run: nothing earlier to beat, so no PB delta and no trophy.
      return { ...NO_RECORD, kind: 'first_run', headline: FIRST_RUN_MESSAGE, rankText, statusLine: null };
    }
    const delta = journey.deltaVsPbMs;
    const comparison =
      delta == null
        ? null
        : delta < 0
          ? `${formatElapsed(Math.abs(delta))} faster than previous PB`
          : delta === 0
            ? 'Ties previous PB'
            : `${formatSignedDelta(delta)} vs previous PB`;
    return {
      kind: 'personal_best',
      trophy: true,
      headline: 'Personal best',
      comparison,
      comparisonTone: 'success',
      rankText,
      previousText,
      statusLine: null,
    };
  }

  const comparison = journey.deltaVsPbMs != null ? `${formatSignedDelta(journey.deltaVsPbMs)} vs PB` : null;
  if (journey.rank == null && comparison == null) {
    return { ...NO_RECORD, kind: 'unranked', statusLine: UNRANKED_MESSAGE, previousText };
  }
  return {
    kind: 'not_pb',
    trophy: false,
    headline: null,
    comparison,
    comparisonTone: 'neutral',
    rankText: rankText ?? (journey.rank == null ? UNRANKED_MESSAGE : null),
    previousText,
    statusLine: null,
  };
}

/** The segment row the run's own competitive time belongs to: `<start checkpoint> > finish`. */
export function competitiveSegmentRow(attempt: Attempt, segments: AttemptSegmentsView | null): AttemptSegmentRow | null {
  const startCheckpointId = attempt.startCorrection?.checkpointId ?? attempt.startCheckpointId ?? null;
  if (!segments || startCheckpointId == null) {
    return null;
  }
  const key = segmentKey(startCheckpointId, null);
  return segments.rows.find((row) => row.key === key) ?? null;
}

function partialRecord(input: ResultPresentationInput): ResultRecord {
  const { segments, attempt } = input;
  if (!segments) {
    if (input.segmentsFailed) {
      return { ...NO_RECORD, kind: 'unavailable', statusLine: SEGMENT_RESULT_UNAVAILABLE_MESSAGE };
    }
    // No source at all: nothing will ever load, so claim nothing instead of loading forever.
    return input.segmentsAbsent
      ? { ...NO_RECORD, kind: 'unavailable' }
      : { ...NO_RECORD, kind: 'pending', statusLine: SEGMENT_RESULT_PENDING_MESSAGE };
  }
  if (segments.state === 'pending') {
    return { ...NO_RECORD, kind: 'pending', statusLine: SEGMENT_RESULT_PENDING_MESSAGE };
  }
  const row = competitiveSegmentRow(attempt, segments);
  if (!row || row.status !== 'valid') {
    return { ...NO_RECORD, kind: 'unavailable', statusLine: segments.message ?? SEGMENT_RESULT_UNAVAILABLE_MESSAGE };
  }
  const rankText =
    row.rank != null && row.eligibleCount >= 2 ? `Segment rank ${row.rank} of ${row.eligibleCount}` : null;
  switch (row.pbStatus) {
    case 'new_pb':
      return { ...NO_RECORD, kind: 'segment_pb', trophy: true, headline: 'Segment PB', comparisonTone: 'success', rankText };
    case 'first_result':
      return { ...NO_RECORD, kind: 'segment_first', headline: 'First time on this segment', rankText };
    case 'ties_pb':
      return { ...NO_RECORD, kind: 'segment_ties', headline: 'Ties segment PB', rankText };
    default:
      return {
        ...NO_RECORD,
        kind: 'segment_other',
        comparison: row.pbMs != null ? `Segment best ${formatElapsed(row.pbMs)}` : null,
        rankText,
      };
  }
}

function recordedMsOf(input: ResultPresentationInput): number | null {
  return input.segments?.correction?.recordedMs ?? officialTimeMs(input.attempt);
}

/**
 * The first-viewport presentation of one attempt. Pure: depends only on its argument.
 *
 * Hero rules (spec section 4.1):
 * - full competitive: the official time (available immediately from the attempt);
 * - checkpoint start: the measured competitive time (checkpoint -> finish), never a full duration;
 * - corrected start: the effective competitive time once its evidence is confirmed, never the
 *   recorded full time (which moves to the provenance details);
 * - anything else: no time claim.
 */
export function selectResultPresentation(input: ResultPresentationInput): ResultPresentation {
  const { attempt } = input;
  const share = shareCardEligibility({
    attempt,
    journey: input.journey,
    segments: input.segments,
  });
  const shareResult = {
    shareable: share.shareable,
    reason: share.shareable ? null : share.reason,
  };
  const canHide = canHideIncompleteAttempt(attempt);
  const canRestore = canRestoreIncompleteAttempt(attempt);

  const base = {
    share: shareResult,
    canHide,
    canRestore,
    competitiveStatus: 'confirmed' as ResultCompetitiveStatus,
    provenanceSummary: null as string | null,
    provenanceDetails: [] as string[],
    incompleteMessage: null as string | null,
  };

  if (attempt.lifecycle !== 'completed') {
    return {
      ...base,
      mode: 'incomplete',
      status: incompleteStatus(attempt, input.incompleteLabelOverride),
      scopeLabel: attemptKind(attempt) === 'partial' ? 'Partial run' : null,
      routeName: attemptKind(attempt) === 'partial' ? partialRouteName(input) : input.title,
      hero: { state: 'none', message: null },
      record: NO_RECORD,
      incompleteMessage: incompleteResultMessage(attempt, input.incompleteLabelOverride),
    };
  }

  if (attemptKind(attempt) === 'full') {
    if (!isJourneyCompetitive(attempt)) {
      // Completed but not an official ranked result (validity pending / unranked, or no places).
      const pending = attempt.validity === 'pending';
      return {
        ...base,
        mode: 'incomplete',
        status: pending
          ? { tone: 'caution', label: 'Result pending' }
          : { tone: 'neutral', label: 'Not an official run' },
        scopeLabel: null,
        routeName: input.title,
        hero: { state: 'none', message: null },
        record: NO_RECORD,
        incompleteMessage: incompleteResultMessage(attempt, input.incompleteLabelOverride),
      };
    }
    const ms = input.journey?.officialTimeMs ?? officialTimeMs(attempt);
    return {
      ...base,
      mode: 'full',
      status: { tone: 'success', label: 'Completed' },
      scopeLabel: null,
      routeName: journeyRouteName(input),
      hero: ms == null ? { state: 'none', message: TIME_UNAVAILABLE_MESSAGE } : timeHero(ms, 'Official time'),
      record: fullRecord(input.journey, input.journeySettled === true),
    };
  }

  // Effective partial: a checkpoint start or a corrected full run.
  const corrected = attempt.startCorrection != null;
  if (attempt.validity !== 'valid') {
    // Completed but not an official result (validity pending / unranked): same honest, time-less
    // state as a non-competitive full run. No Completed badge, no hero, no record, no potential.
    const pending = attempt.validity === 'pending';
    return {
      ...base,
      mode: 'incomplete',
      status: pending
        ? { tone: 'caution', label: 'Result pending' }
        : { tone: 'neutral', label: 'Not an official run' },
      scopeLabel: corrected ? 'Corrected start' : 'Partial run',
      routeName: partialRouteName(input),
      hero: { state: 'none', message: null },
      record: NO_RECORD,
      incompleteMessage: incompleteResultMessage(attempt, input.incompleteLabelOverride),
    };
  }
  const effectiveMs = competitiveElapsedMs(attempt);
  const checkpoint = startCheckpointNameOf(input);
  const recordedMs = recordedMsOf(input);

  let hero: ResultHero;
  if (effectiveMs == null) {
    hero = { state: 'none', message: TIME_UNAVAILABLE_MESSAGE };
  } else if (!corrected) {
    hero = timeHero(effectiveMs, 'Partial time');
  } else if (!input.segments && !input.segmentsFailed && !input.segmentsAbsent) {
    hero = { state: 'pending', text: '—:—', message: CORRECTION_PENDING_MESSAGE };
  } else if (input.segments?.correction?.state === 'applied') {
    hero = timeHero(effectiveMs, 'Corrected time');
  } else {
    hero = {
      state: 'none',
      message: input.segments?.correction?.unavailableMessage ?? CORRECTION_UNAVAILABLE_MESSAGE,
    };
  }

  let record: ResultRecord;
  if (hero.state === 'time') {
    record = partialRecord(input);
  } else if (hero.state === 'pending') {
    record = { ...NO_RECORD, kind: 'pending', statusLine: COMPETITIVE_RESULT_PENDING_MESSAGE };
  } else {
    record = corrected
      ? { ...NO_RECORD, kind: 'unavailable', statusLine: COMPETITIVE_RESULT_UNAVAILABLE_MESSAGE }
      : NO_RECORD;
  }
  // A corrected start is only a competitive result once its evidence is confirmed. Until then the
  // measured recording is still a completed run, but it is on no board, so it claims no time, rank,
  // PB or potential and never reads as a success (conservative exclusion, DEC-016 addendum).
  const competitiveStatus: ResultCompetitiveStatus =
    !corrected || hero.state === 'time' ? 'confirmed' : hero.state === 'pending' ? 'pending' : 'unavailable';
  const onSegmentBoard = record.kind.startsWith('segment_');

  const provenanceDetails: string[] = [];
  if (corrected) {
    if (competitiveStatus === 'confirmed') {
      provenanceDetails.push(`Counted from ${checkpoint ?? 'the corrected checkpoint'} (corrected after the run).`);
    }
    if (recordedMs != null) {
      provenanceDetails.push(`Recorded full run: ${formatElapsed(recordedMs)}. The recorded GPS and official time are kept.`);
    }
    if (competitiveStatus === 'confirmed') {
      provenanceDetails.push(
        onSegmentBoard
          ? 'The walking prefix is excluded; this run counts on segment boards, not the full-route board or personal best.'
          : 'The walking prefix is excluded; this run is not on the full-route board or personal best.',
      );
    } else {
      provenanceDetails.push(
        competitiveStatus === 'pending'
          ? 'Checking the corrected start. Until it is confirmed this run is not counted on any board.'
          : 'The corrected start is not confirmed, so this run is on no board (full route or segment). Revert the correction to restore the recorded start.',
      );
    }
  } else {
    provenanceDetails.push(checkpoint ? `Started at ${checkpoint}.` : 'Started at a checkpoint.');
    provenanceDetails.push(
      onSegmentBoard
        ? 'Counts on segment boards only, never on the full-route board or personal best.'
        : 'Never counts on the full-route board or personal best.',
    );
  }

  const provenanceSummary = corrected
    ? competitiveStatus === 'confirmed'
      ? `Corrected from ${checkpoint ?? 'a checkpoint'}`
      : competitiveStatus === 'pending'
        ? `Checking corrected start from ${checkpoint ?? 'a checkpoint'}`
        : `Corrected start from ${checkpoint ?? 'a checkpoint'} not confirmed`
    : checkpoint
      ? `Started at ${checkpoint}`
      : null;

  return {
    ...base,
    mode: corrected ? 'corrected' : 'partial',
    status:
      competitiveStatus === 'confirmed'
        ? { tone: 'success', label: 'Completed' }
        : { tone: 'neutral', label: 'Recorded' },
    competitiveStatus,
    scopeLabel: corrected ? 'Corrected start' : 'Partial run',
    routeName: partialRouteName(input),
    hero,
    record,
    provenanceSummary,
    provenanceDetails,
  };
}

/** Compact one-line header for the Analysis screen: `Work → Home · 7:21 · Personal best`. */
export function analysisHeaderSummary(presentation: ResultPresentation): string {
  const parts: string[] = [presentation.routeName];
  if (presentation.hero.state === 'time') {
    parts.push(presentation.hero.text);
  }
  if (presentation.record.headline) {
    parts.push(presentation.record.headline);
  } else if (presentation.scopeLabel) {
    parts.push(presentation.scopeLabel);
  } else if (presentation.mode === 'incomplete') {
    parts.push(presentation.status.label);
  }
  return parts.join(' · ');
}
