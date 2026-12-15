import { formatAttemptStamp, formatElapsed, formatSignedDelta } from '../domain/duration';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import { transportationModeIcon, transportationModeLabel } from '../domain/route';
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
};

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
  };
}
