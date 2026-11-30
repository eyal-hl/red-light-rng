import type { Attempt } from './attempt';
import type { CompetitiveCheckpointConfig } from './competitive-checkpoint';
import {
  expectedFullSegmentPairs,
  expectedPartialSegmentPairs,
  isSegmentResultStale,
  segmentKey,
  type AttemptSegmentResult,
  type SegmentDerivation,
} from './segment-derivation';

/**
 * Post-run competitive start correction (DEC-016 addendum, issue #81).
 *
 * A correction is a USER-CONFIRMED CLASSIFICATION OVERLAY on one completed full attempt: the rider
 * says "my competitive start was checkpoint B". It never rewrites the attempt: raw GPS, the
 * observed start/finish and the official full elapsed time are untouched, and the attempt keeps its
 * stored `kind = 'full'`. The overlay lives in its own durable record, anchored to the outbound
 * crossing evidence the segment derivation produced at selection time (never a user-entered time).
 *
 * Effective classification (the one canonical selector is `attemptKind` in `attempt.ts`): a
 * corrected attempt is `partial` from the selected checkpoint onward. It leaves the full-route
 * board and every full-route statistic, prefix reference sample and potential-record PB, and it
 * leaves the boards of segments that start before the selected checkpoint.
 */

export type AttemptStartCorrection = {
  attemptId: string;
  checkpointId: string;
  /** Snapshot of the checkpoint at selection time, so the correction stays readable if it is later edited or removed. */
  checkpointName: string;
  checkpointLatitude: number;
  checkpointLongitude: number;
  checkpointRadiusMeters: number;
  /** The configuration version the evidence was derived under. */
  configVersion: number;
  derivationVersion: number;
  /** Evidence: the derived outbound crossing of the checkpoint (epoch ms), as found at selection time. */
  crossingAtMs: number;
  createdAtMs: number;
};

export type StartCorrectionUnavailableReason =
  | 'no_configuration'
  | 'checkpoint_removed'
  | 'checkpoint_changed'
  | 'not_recalculated'
  | 'evidence_changed';

export type StartCorrectionVerdict =
  | { state: 'applied'; checkpointIndex: number }
  | { state: 'unavailable'; reason: StartCorrectionUnavailableReason };

export const START_CORRECTION_UNAVAILABLE_TITLE = 'Correction evidence unavailable';

export const START_CORRECTION_UNAVAILABLE_MESSAGES: Record<StartCorrectionUnavailableReason, string> = {
  no_configuration: 'This journey no longer has competitive checkpoints.',
  checkpoint_removed: 'The checkpoint was removed after the correction.',
  checkpoint_changed: 'The checkpoint was moved or resized after the correction.',
  not_recalculated:
    'Segment times were not recalculated after a checkpoint change. Run Recalculate segments to re-check the evidence.',
  evidence_changed: 'The checkpoint crossing can no longer be confirmed from the recorded GPS.',
};

export const START_CORRECTION_OPEN_ATTEMPT_REASON =
  'Finish or cancel the current run before changing a competitive start.';
export const START_CORRECTION_RECALC_JOB_REASON =
  'A recalculation job exists. Finish or cancel it before changing a competitive start.';
export const START_CORRECTION_NOT_ELIGIBLE_REASON =
  'Only a completed, valid full run on a journey with competitive checkpoints can start from a checkpoint.';

export function startCorrectionEditBlockReason(input: {
  openAttempt: boolean;
  recalculationJobExists: boolean;
}): string | null {
  if (input.openAttempt) {
    return START_CORRECTION_OPEN_ATTEMPT_REASON;
  }
  if (input.recalculationJobExists) {
    return START_CORRECTION_RECALC_JOB_REASON;
  }
  return null;
}

/**
 * Re-checks a stored correction against the CURRENT configuration and the attempt's derived rows.
 * The evidence holds only when the checkpoint still exists with the same geometry AND the current
 * derivation still finds a valid `checkpoint -> finish` segment starting at exactly the stored
 * crossing. Anything else is `unavailable`: the attempt is excluded from every board, and it is
 * never silently reverted or requalified as full.
 */
export function verifyStartCorrection(
  correction: AttemptStartCorrection,
  config: CompetitiveCheckpointConfig | null,
  attemptResults: readonly AttemptSegmentResult[],
): StartCorrectionVerdict {
  if (!config || config.checkpoints.length === 0) {
    return { state: 'unavailable', reason: 'no_configuration' };
  }
  const index = config.checkpoints.findIndex((item) => item.id === correction.checkpointId);
  if (index < 0) {
    return { state: 'unavailable', reason: 'checkpoint_removed' };
  }
  const checkpoint = config.checkpoints[index]!;
  if (
    checkpoint.center.latitude !== correction.checkpointLatitude ||
    checkpoint.center.longitude !== correction.checkpointLongitude ||
    checkpoint.radiusMeters !== correction.checkpointRadiusMeters
  ) {
    return { state: 'unavailable', reason: 'checkpoint_changed' };
  }
  const wanted = segmentKey(correction.checkpointId, null);
  const row = attemptResults.find(
    (result) =>
      result.attemptId === correction.attemptId &&
      segmentKey(result.fromCheckpointId, result.toCheckpointId) === wanted &&
      !isSegmentResultStale(result, config.version),
  );
  if (!row) {
    return { state: 'unavailable', reason: 'not_recalculated' };
  }
  if (row.status !== 'valid' || row.startedAtMs !== correction.crossingAtMs) {
    return { state: 'unavailable', reason: 'evidence_changed' };
  }
  return { state: 'applied', checkpointIndex: index };
}

/** Whether a result row may count on a segment board for an attempt with this verdict. */
export function correctionAllowsResult(
  verdict: StartCorrectionVerdict,
  config: CompetitiveCheckpointConfig,
  result: Pick<AttemptSegmentResult, 'fromCheckpointId'>,
): boolean {
  if (verdict.state !== 'applied') {
    return false;
  }
  if (result.fromCheckpointId == null) {
    return false;
  }
  const fromIndex = config.checkpoints.findIndex((item) => item.id === result.fromCheckpointId);
  return fromIndex >= verdict.checkpointIndex;
}

export type StartCorrectionBoardPreview = { key: string; label: string };

export type StartCorrectionOption = {
  checkpointId: string;
  checkpointName: string;
  checkpointIndex: number;
  /** The derived outbound crossing this option is anchored to. */
  crossingAtMs: number;
  /** Competitive duration from the crossing to the official finish. */
  suffixDurationMs: number;
  /** Boards this attempt would count on after the correction (valid derived segments only). */
  boards: StartCorrectionBoardPreview[];
  /** Boards it counts on today and would leave (the full route and the earlier segments). */
  leavesBoards: StartCorrectionBoardPreview[];
};

export type StartCorrectionOptionsInput = {
  attempt: Pick<Attempt, 'kind' | 'startCorrection' | 'lifecycle' | 'validity' | 'finishedAtMs'>;
  config: CompetitiveCheckpointConfig;
  derivation: SegmentDerivation;
  originName: string;
  destinationName: string;
};

/**
 * Checkpoints this completed FULL attempt may honestly start from: only those with a valid recorded
 * OUTBOUND crossing in the correct order and direction (exactly the derivation the segment boards
 * use) and a valid positive `checkpoint -> finish` duration. Missing, ambiguous, wrong-direction,
 * unconfirmed or out-of-order crossings are never offered. Pure.
 */
export function buildStartCorrectionOptions(input: StartCorrectionOptionsInput): StartCorrectionOption[] {
  const { attempt, config, derivation } = input;
  if (
    attempt.kind === 'partial' ||
    attempt.startCorrection != null ||
    attempt.lifecycle !== 'completed' ||
    attempt.validity !== 'valid' ||
    derivation.status !== 'derived' ||
    derivation.configVersion !== config.version
  ) {
    return [];
  }
  const ids = config.checkpoints.map((checkpoint) => checkpoint.id);
  const nameOf = (id: string | null, fallback: string) =>
    id == null ? fallback : (config.checkpoints.find((item) => item.id === id)?.name ?? id);
  const label = (from: string | null, to: string | null) =>
    `${nameOf(from, input.originName)} → ${nameOf(to, input.destinationName)}`;
  const validKeys = new Set(
    derivation.segments.filter((segment) => segment.status === 'valid').map((segment) => segment.key),
  );
  const options: StartCorrectionOption[] = [];
  config.checkpoints.forEach((checkpoint, index) => {
    const boundary = derivation.boundaries.find((item) => item.checkpointId === checkpoint.id);
    const suffix = derivation.segments.find((segment) => segment.key === segmentKey(checkpoint.id, null));
    if (
      !boundary ||
      boundary.outbound.atMs == null ||
      !suffix ||
      suffix.status !== 'valid' ||
      suffix.durationMs == null ||
      suffix.startedAtMs !== boundary.outbound.atMs
    ) {
      return;
    }
    const boards = expectedPartialSegmentPairs(ids, index)
      .filter((pair) => validKeys.has(segmentKey(pair.from, pair.to)))
      .map((pair) => ({ key: segmentKey(pair.from, pair.to), label: label(pair.from, pair.to) }));
    const leaves = expectedFullSegmentPairs(ids)
      .filter((pair) => {
        const fromIndex = pair.from == null ? -1 : ids.indexOf(pair.from);
        return fromIndex < index && validKeys.has(segmentKey(pair.from, pair.to));
      })
      .map((pair) => ({ key: segmentKey(pair.from, pair.to), label: label(pair.from, pair.to) }));
    options.push({
      checkpointId: checkpoint.id,
      checkpointName: checkpoint.name,
      checkpointIndex: index,
      crossingAtMs: boundary.outbound.atMs,
      suffixDurationMs: suffix.durationMs,
      boards,
      leavesBoards: [
        { key: 'full-route', label: `${input.originName} → ${input.destinationName} (full route)` },
        ...leaves,
      ],
    });
  });
  return options;
}
