import {
  attemptKind,
  isOpenAttempt,
  storedAttemptKind,
  type Attempt,
  type AttemptCheckpointCrossing,
} from '../domain/attempt';
import {
  attemptNeedsReconciliation,
  parseAttemptReconciliationStatus,
} from '../domain/attempt-reconciliation';
import type { AttemptStartCorrection } from '../domain/start-correction';
import {
  OpenAttemptExistsError,
  StartCorrectionConflictError,
  type AttemptKindFilter,
  type AttemptListOptions,
  type AttemptStore,
} from './attempt-store';
import type { CompleteSessionInput, LocationSampleStore } from './location-sample-store';

/** Stored form of an attempt: the correction overlay is held separately and never written by `saveAttempt`. */
function cloneAttempt(attempt: Attempt): Attempt {
  const { startCorrection: _overlay, ...stored } = attempt;
  return {
    ...stored,
    hiddenIncomplete: attempt.hiddenIncomplete === true,
    reconciliationStatus: parseAttemptReconciliationStatus(attempt.reconciliationStatus),
    reconciliationVersion: attempt.reconciliationVersion ?? 0,
    kind: storedAttemptKind(attempt),
    startCheckpointId: attempt.startCheckpointId ?? null,
    checkpointConfigVersion: attempt.checkpointConfigVersion ?? null,
    crossings: attempt.crossings.map((crossing) => ({ ...crossing })),
  };
}

function matchesKind(attempt: Attempt, options: AttemptListOptions | undefined): boolean {
  const kind: AttemptKindFilter = options?.kind ?? 'full';
  if (kind === 'all') {
    return true;
  }
  if (kind === 'recorded_full') {
    return storedAttemptKind(attempt) === 'full';
  }
  // `attemptKind` is the effective kind: stored partial or start-corrected is `partial`.
  return attemptKind(attempt) === kind;
}

export class MemoryAttemptStore implements AttemptStore {
  private readonly attempts = new Map<string, Attempt>();
  private readonly corrections = new Map<string, AttemptStartCorrection>();
  private readonly deleteListeners = new Set<(attemptId: string) => void>();

  /** Lets the memory segment-result store drop rows with their attempt (SQLite uses FK cascade). */
  onAttemptDeleted(listener: (attemptId: string) => void): void {
    this.deleteListeners.add(listener);
  }

  constructor(private readonly sessions?: LocationSampleStore) {}

  /** A copy of the stored attempt with its correction overlay attached. */
  private view(attempt: Attempt): Attempt {
    const copy = cloneAttempt(attempt);
    const correction = this.corrections.get(attempt.id);
    if (correction) {
      copy.startCorrection = { ...correction };
    }
    return copy;
  }

  async createAttempt(attempt: Attempt): Promise<void> {
    for (const existing of this.attempts.values()) {
      if (isOpenAttempt(existing)) {
        throw new OpenAttemptExistsError(existing.id);
      }
    }
    this.attempts.set(attempt.id, cloneAttempt(attempt));
  }

  async saveAttempt(attempt: Attempt): Promise<void> {
    this.attempts.set(attempt.id, cloneAttempt(attempt));
  }

  /**
   * All-or-nothing bulk write: the whole batch is built first and swapped into the map in one
   * synchronous step, the in-memory equivalent of a single SQL transaction.
   */
  async saveAttemptsAtomically(attempts: Attempt[]): Promise<void> {
    const staged = new Map(this.attempts);
    for (const attempt of attempts) {
      staged.set(attempt.id, cloneAttempt(attempt));
    }
    this.attempts.clear();
    for (const [id, attempt] of staged) {
      this.attempts.set(id, attempt);
    }
  }

  async finalizeAttempt(attempt: Attempt, session: CompleteSessionInput): Promise<void> {
    this.attempts.set(attempt.id, cloneAttempt(attempt));
    if (this.sessions) {
      await this.sessions.completeSession(attempt.sessionId, session);
    }
  }

  async getAttempt(attemptId: string): Promise<Attempt | null> {
    const attempt = this.attempts.get(attemptId);
    return attempt ? this.view(attempt) : null;
  }

  async getAttemptBySessionId(sessionId: string): Promise<Attempt | null> {
    for (const attempt of this.attempts.values()) {
      if (attempt.sessionId === sessionId) {
        return this.view(attempt);
      }
    }
    return null;
  }

  async getOpenAttempt(): Promise<Attempt | null> {
    for (const attempt of this.attempts.values()) {
      if (isOpenAttempt(attempt)) {
        return this.view(attempt);
      }
    }
    return null;
  }

  async getUnacknowledgedResult(): Promise<Attempt | null> {
    let latest: Attempt | null = null;
    for (const attempt of this.attempts.values()) {
      if (isOpenAttempt(attempt) || attempt.resultAcknowledged || attempt.hiddenIncomplete === true) {
        continue;
      }
      if (!latest || attempt.armedAtMs > latest.armedAtMs) {
        latest = attempt;
      }
    }
    return latest ? this.view(latest) : null;
  }

  async listAttempts(options?: AttemptListOptions): Promise<Attempt[]> {
    return [...this.attempts.values()]
      .map((attempt) => this.view(attempt))
      .filter((attempt) => matchesKind(attempt, options))
      .sort((a, b) => b.armedAtMs - a.armedAtMs)
      .map((attempt) => this.view(attempt));
  }

  async listAttemptsForRoute(routeId: string, options?: AttemptListOptions): Promise<Attempt[]> {
    return [...this.attempts.values()]
      .map((attempt) => this.view(attempt))
      .filter((attempt) => attempt.routeId === routeId && matchesKind(attempt, options))
      .sort((a, b) => b.armedAtMs - a.armedAtMs)
      .map((attempt) => this.view(attempt));
  }

  async listAttemptsForJourney(
    originPlaceId: string,
    destinationPlaceId: string,
    transportationMode: string,
    options?: AttemptListOptions,
  ): Promise<Attempt[]> {
    return [...this.attempts.values()]
      .map((attempt) => this.view(attempt))
      .filter(
        (attempt) =>
          matchesKind(attempt, options) &&
          attempt.originPlaceId === originPlaceId &&
          attempt.destinationPlaceId === destinationPlaceId &&
          attempt.transportationMode === transportationMode,
      )
      .sort((a, b) => b.armedAtMs - a.armedAtMs)
      .map((attempt) => this.view(attempt));
  }

  async isPlaceReferenced(placeId: string): Promise<boolean> {
    return (await this.countAttemptsReferencingPlace(placeId)) > 0;
  }

  async countAttemptsReferencingPlace(placeId: string): Promise<number> {
    let count = 0;
    for (const attempt of this.attempts.values()) {
      if (attempt.originPlaceId === placeId || attempt.destinationPlaceId === placeId) {
        count += 1;
      }
    }
    return count;
  }

  async listAttemptsNeedingReconciliation(currentVersion: number): Promise<Attempt[]> {
    return [...this.attempts.values()]
      .filter(
        (attempt) => storedAttemptKind(attempt) === 'full' && attemptNeedsReconciliation(attempt, currentVersion),
      )
      .sort((a, b) => b.armedAtMs - a.armedAtMs)
      .map((attempt) => this.view(attempt));
  }

  async peekFailedReconciliationAttemptId(): Promise<string | null> {
    let latest: Attempt | null = null;
    for (const attempt of this.attempts.values()) {
      if (attempt.reconciliationStatus !== 'failed' || storedAttemptKind(attempt) !== 'full') {
        continue;
      }
      if (!latest || attempt.armedAtMs > latest.armedAtMs) {
        latest = attempt;
      }
    }
    return latest?.id ?? null;
  }

  async getStartCorrection(attemptId: string): Promise<AttemptStartCorrection | null> {
    const correction = this.corrections.get(attemptId);
    return correction ? { ...correction } : null;
  }

  async saveStartCorrection(correction: AttemptStartCorrection): Promise<void> {
    const attempt = this.attempts.get(correction.attemptId);
    if (!attempt) {
      throw new StartCorrectionConflictError('The run no longer exists.');
    }
    if (storedAttemptKind(attempt) !== 'full' || attempt.lifecycle !== 'completed' || attempt.validity !== 'valid') {
      throw new StartCorrectionConflictError('Only a completed, valid full run can start from a checkpoint.');
    }
    if (this.corrections.has(correction.attemptId)) {
      throw new StartCorrectionConflictError('This run already has a corrected start.');
    }
    this.corrections.set(correction.attemptId, { ...correction });
  }

  async clearStartCorrection(attemptId: string): Promise<boolean> {
    return this.corrections.delete(attemptId);
  }

  async deleteAttempt(attemptId: string): Promise<void> {
    this.corrections.delete(attemptId);
    this.attempts.delete(attemptId);
    for (const listener of this.deleteListeners) {
      listener(attemptId);
    }
  }

  async acknowledgeResult(attemptId: string): Promise<void> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) {
      return;
    }
    attempt.resultAcknowledged = true;
  }

  peekCrossings(attemptId: string): AttemptCheckpointCrossing[] {
    return this.attempts.get(attemptId)?.crossings.map((crossing) => ({ ...crossing })) ?? [];
  }
}
