import { attemptKind, competitiveElapsedMs, officialTimeMs } from '../domain/attempt';
import { formatAttemptStamp, formatElapsed, formatSignedDelta } from '../domain/duration';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import { transportationModeIcon, transportationModeLabel } from '../domain/route';
import type { LatestResultLoad } from '../product/latest-result';
import type { StatusTone } from './theme';

/**
 * Pure presentation selectors for the Start tab (redesign 2.0 stage 4). They read only what the
 * cheap home snapshot already holds. There is deliberately no live GPS reading here: Start has no
 * pre-START location watcher (a second tracking session is out of scope), so readiness reports
 * whether START can run, never a fabricated "GPS ready".
 */

export type StartReadiness = {
  tone: StatusTone;
  label: string;
  detail: string;
};

export function startReadiness(input: {
  activePlaceCount: number;
  canStartAttempt: boolean;
  pendingRecording: boolean;
}): StartReadiness {
  if (!input.canStartAttempt) {
    return input.pendingRecording
      ? {
          tone: 'caution',
          label: 'Finish your recording first',
          detail: 'Review the unsaved recording before starting another run.',
        }
      : {
          tone: 'caution',
          label: 'Start unavailable',
          detail: 'Another tracking session is still open.',
        };
  }
  if (input.activePlaceCount === 0) {
    return {
      tone: 'caution',
      label: 'Add a saved place',
      detail:
        'Create saved places such as Home and Work. START watches those places automatically — no route or destination picker.',
    };
  }
  return {
    tone: 'success',
    label: 'Ready to start',
    detail:
      'Put the phone away. Timing starts after you leave a saved place and finishes at the first other saved place you enter.',
  };
}

export type LastAttemptSummary = {
  attemptId: string;
  title: string;
  modeLabel: string;
  modeIcon: string;
  timeLabel: string;
  stampLabel: string | null;
  /** `First run`, `Personal best`, a `+m:ss vs PB` delta, or null when nothing truthful is known. */
  comparisonLabel: string | null;
  isPb: boolean;
  /** Card heading: `Last attempt`, or `Last full-route result` when partials could not be checked. */
  heading: string;
  /** `Partial` / `Corrected start` for non-full-route results, else null. */
  kindLabel: string | null;
  /** Caveat shown under the time, e.g. unavailable correction evidence; null otherwise. */
  note: string | null;
  /** Caption of the time when it is not the competitive result (`Recorded time`). */
  timeCaption: string | null;
};

export const LAST_ATTEMPT_HEADING = 'Last attempt';
export const LAST_FULL_ROUTE_HEADING = 'Last full-route result';
export const CORRECTION_UNAVAILABLE_NOTE = 'Correction evidence unavailable';

/**
 * The most recent ranked full-route result across the already-loaded journey pools. Pool
 * summaries are never merged: the time, PB and delta all come from the one pool that owns the
 * attempt. Rank is intentionally absent (it is not available without a heavier load).
 */
export function lastAttemptSummary(journeys: readonly JourneyPoolSummary[]): LastAttemptSummary | null {
  let latest: JourneyPoolSummary | null = null;
  for (const journey of journeys) {
    if (journey.lastAttemptId == null || journey.lastTimeMs == null) {
      continue;
    }
    if (latest == null || (journey.lastFinishedAtMs ?? -Infinity) > (latest.lastFinishedAtMs ?? -Infinity)) {
      latest = journey;
    }
  }
  if (!latest || latest.lastAttemptId == null || latest.lastTimeMs == null) {
    return null;
  }
  const isPb = latest.pbAttemptId != null && latest.pbAttemptId === latest.lastAttemptId;
  let comparisonLabel: string | null = null;
  if (latest.rankedAttemptCount === 1) {
    comparisonLabel = 'First run';
  } else if (isPb) {
    comparisonLabel = 'Personal best';
  } else if (latest.pbTimeMs != null) {
    comparisonLabel = `${formatSignedDelta(latest.lastTimeMs - latest.pbTimeMs)} vs PB`;
  }
  return {
    attemptId: latest.lastAttemptId,
    title: latest.title,
    modeLabel: transportationModeLabel(latest.transportationMode),
    modeIcon: transportationModeIcon(latest.transportationMode),
    timeLabel: formatElapsed(latest.lastTimeMs),
    stampLabel: latest.lastFinishedAtMs == null ? null : formatAttemptStamp(latest.lastFinishedAtMs),
    comparisonLabel,
    isPb,
    heading: LAST_FULL_ROUTE_HEADING,
    kindLabel: null,
    note: null,
    timeCaption: null,
  };
}

/**
 * The Start tab "Last attempt" card from the async latest-result load.
 *
 * - `loading`: no card (never flash an older full-route result while a newer partial is loading).
 * - `empty`: no card.
 * - `error`: falls back to the ranked full-route summary under the explicit heading
 *   "Last full-route result", so a card never claims to be the last attempt when it might not be.
 * - `ready`: the latest completed result. A full run uses its pool's PB comparison; a
 *   partial/corrected run shows the effective segment duration and route (`Checkpoint → Home`),
 *   never a full-route PB or rank. Unavailable correction evidence shows the recorded time with an
 *   explicit caveat and no comparison.
 */
export function lastResultCard(
  load: LatestResultLoad,
  journeys: readonly JourneyPoolSummary[],
): LastAttemptSummary | null {
  if (load.status === 'loading' || load.status === 'empty') {
    return null;
  }
  if (load.status === 'error') {
    return lastAttemptSummary(journeys);
  }
  const { attempt, originName, destinationName, checkpointName, correction } = load.source;
  const stampMs = attempt.finishedAtMs;
  const base = {
    attemptId: attempt.id,
    modeLabel: transportationModeLabel(attempt.transportationMode),
    modeIcon: transportationModeIcon(attempt.transportationMode),
    stampLabel: stampMs == null ? null : formatAttemptStamp(stampMs),
    heading: LAST_ATTEMPT_HEADING,
  };
  const destination = destinationName ?? 'Destination';
  if (attemptKind(attempt) === 'full') {
    const pool = journeys.find((journey) => journey.lastAttemptId === attempt.id);
    const summary = pool ? lastAttemptSummary([pool]) : null;
    if (summary) {
      return { ...summary, ...base, stampLabel: summary.stampLabel ?? base.stampLabel };
    }
    const elapsed = officialTimeMs(attempt);
    return {
      ...base,
      title: `${originName ?? 'Origin'} → ${destination}`,
      timeLabel: elapsed == null ? '—' : formatElapsed(elapsed),
      comparisonLabel: null,
      isPb: false,
      kindLabel: null,
      note: null,
      timeCaption: null,
    };
  }
  const corrected = attempt.startCorrection != null;
  const checkpoint = checkpointName ?? 'Checkpoint';
  if (corrected && correction !== 'applied') {
    const recorded = officialTimeMs(attempt);
    return {
      ...base,
      title: `${originName ?? 'Origin'} → ${destination}`,
      timeLabel: recorded == null ? '—' : formatElapsed(recorded),
      comparisonLabel: null,
      isPb: false,
      kindLabel: 'Corrected start',
      note: CORRECTION_UNAVAILABLE_NOTE,
      timeCaption: 'Recorded time',
    };
  }
  const effective = competitiveElapsedMs(attempt);
  return {
    ...base,
    title: `${checkpoint} → ${destination}`,
    timeLabel: effective == null ? '—' : formatElapsed(effective),
    comparisonLabel: null,
    isPb: false,
    kindLabel: corrected ? 'Corrected start' : 'Partial',
    note: null,
    timeCaption: null,
  };
}
