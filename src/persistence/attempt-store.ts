import type { Attempt } from '../domain/attempt';
import type { AttemptStartCorrection } from '../domain/start-correction';
import type { CompleteSessionInput } from './location-sample-store';

export class OpenAttemptExistsError extends Error {
  readonly existingAttemptId: string;

  constructor(existingAttemptId: string) {
    super(`An armed or active attempt already exists: ${existingAttemptId}`);
    this.name = 'OpenAttemptExistsError';
    this.existingAttemptId = existingAttemptId;
  }
}

/**
 * Which attempt kinds a list query returns. Every list that feeds full-route ranking, PB, median,
 * statistics or history DEFAULTS to `full` (DEC-016): a partial attempt only appears when a caller
 * asks for `partial` or `all` explicitly.
 */
export type AttemptKindFilter =
  /** Effective full-route attempts: stored `full` and NOT start-corrected. */
  | 'full'
  /** Effective partials: stored `partial` plus start-corrected attempts. */
  | 'partial'
  /** Stored `full` attempts including corrected ones (reconciliation, history re-timing). */
  | 'recorded_full'
  | 'all';

export type AttemptListOptions = {
  kind?: AttemptKindFilter;
};

/** Thrown when a start correction cannot be written for the attempt's current state. */
export class StartCorrectionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StartCorrectionConflictError';
  }
}

export interface AttemptStore {
  createAttempt(attempt: Attempt): Promise<void>;
  saveAttempt(attempt: Attempt): Promise<void>;
  finalizeAttempt(attempt: Attempt, session: CompleteSessionInput): Promise<void>;
  getAttempt(attemptId: string): Promise<Attempt | null>;
  getAttemptBySessionId(sessionId: string): Promise<Attempt | null>;
  getOpenAttempt(): Promise<Attempt | null>;
  getUnacknowledgedResult(): Promise<Attempt | null>;
  listAttempts(options?: AttemptListOptions): Promise<Attempt[]>;
  listAttemptsForRoute(routeId: string, options?: AttemptListOptions): Promise<Attempt[]>;
  listAttemptsForJourney(
    originPlaceId: string,
    destinationPlaceId: string,
    transportationMode: string,
    options?: AttemptListOptions,
  ): Promise<Attempt[]>;
  isPlaceReferenced(placeId: string): Promise<boolean>;
  countAttemptsReferencingPlace(placeId: string): Promise<number>;
  listAttemptsNeedingReconciliation(currentVersion: number): Promise<Attempt[]>;
  peekFailedReconciliationAttemptId(): Promise<string | null>;
  deleteAttempt(attemptId: string): Promise<void>;
  /** The durable post-run start correction overlay of one attempt, if any. */
  getStartCorrection(attemptId: string): Promise<AttemptStartCorrection | null>;
  /**
   * Atomically records ONE correction for a completed, valid, stored-full attempt that has none.
   * Throws `StartCorrectionConflictError` otherwise. `saveAttempt` never writes or clears it.
   */
  saveStartCorrection(correction: AttemptStartCorrection): Promise<void>;
  /** Removes the overlay (revert to the original full start); true when one existed. */
  clearStartCorrection(attemptId: string): Promise<boolean>;
  acknowledgeResult(attemptId: string): Promise<void>;
}
