import { type Attempt } from '../domain/attempt';

/**
 * Latest completed result for the Start tab's "Last attempt" card (PR #86 review). Read-only
 * presentation adapter: it only SELECTS an existing attempt and carries names/verification state
 * for it. No ranking, PB or storage is touched; canonical effective-kind and competitive-time
 * selectors (`attemptKind`, `competitiveElapsedMs`) are applied by the presentation layer.
 */

export type LatestResultSource = {
  attempt: Attempt;
  originName: string | null;
  destinationName: string | null;
  /** Start checkpoint name of a partial / corrected run (snapshot name for corrected runs). */
  checkpointName: string | null;
  /**
   * Correction overlay verdict for a start-corrected run: `applied` is verified evidence,
   * `unavailable` covers every unverifiable case (also a failed verification read).
   * Null when the run is not corrected.
   */
  correction: 'applied' | 'unavailable' | null;
};

/** `loading` and `empty` are distinct so the card never flashes a stale full-route result. */
export type LatestResultLoad =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error' }
  | { status: 'ready'; source: LatestResultSource };

/** A completed, valid attempt with both endpoints and official start/finish (full OR partial). */
export function isLatestResultEligible(attempt: Attempt): boolean {
  return (
    attempt.lifecycle === 'completed' &&
    attempt.validity === 'valid' &&
    attempt.originPlaceId != null &&
    attempt.destinationPlaceId != null &&
    attempt.startedAtMs != null &&
    attempt.finishedAtMs != null
  );
}

/** Most recently finished eligible attempt; ties break on id so the choice is deterministic. */
export function selectLatestResultAttempt(attempts: readonly Attempt[]): Attempt | null {
  let latest: Attempt | null = null;
  for (const attempt of attempts) {
    if (!isLatestResultEligible(attempt)) {
      continue;
    }
    if (
      latest == null ||
      attempt.finishedAtMs! > latest.finishedAtMs! ||
      (attempt.finishedAtMs === latest.finishedAtMs && attempt.id.localeCompare(latest.id) > 0)
    ) {
      latest = attempt;
    }
  }
  return latest;
}
