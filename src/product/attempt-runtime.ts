import {
  EMPTY_ATTEMPT_LOCAL_START,
  hideIncompleteAttemptRecord,
  isOpenAttempt,
  restoreIncompleteAttemptRecord,
  type Attempt,
  type AttemptCheckpointCrossing,
} from '../domain/attempt';
import { attachAttemptLocalStart } from '../domain/attempt-local-time';
import { checkpointCrossingsForWindow, replayAttemptTrace } from '../domain/attempt-timing';
import {
  EMPTY_ATTEMPT_LIVE_MAP,
  liveMapFix,
  liveMapPlaces,
  liveMapRadiusRole,
  type AttemptLiveMapData,
} from '../domain/attempt-live-map';
import { createId } from '../domain/ids';
import type { LocationSample } from '../domain/location-sample';
import type { Place } from '../domain/place';
import {
  presentArmedAttemptStatus,
  WAITING_GPS_READINESS,
  type AttemptCaptureHealth,
  type GpsReadiness,
} from '../domain/gps-readiness';
import { replayPlaceTrace, type PlaceEngineState, type PlaceStartZoneStatus } from '../domain/place-timing';
import { partialTimingPlaces, replayPartialTrace } from '../domain/partial-timing';
import type { CompetitiveCheckpointPool } from '../domain/competitive-checkpoint';
import type { CompetitiveCheckpointStore } from '../persistence/competitive-checkpoint-store';
import type { JourneyPoolId } from '../domain/journey';
import { attemptJourneyPool } from '../domain/journey-analysis';
import { PATH_VARIANT_CLASSIFICATION_VERSION, planPathVariantRecompute } from '../domain/path-variant-discovery';
import type { TransportationMode } from '../domain/route';
import { timingCourseFromRoute } from '../domain/attempt-analysis';
import type { AttemptListOptions, AttemptStore } from '../persistence/attempt-store';
import type { CompleteSessionInput, LocationSampleStore } from '../persistence/location-sample-store';
import type { PlaceStore } from '../persistence/place-store';
import type { RouteStore } from '../persistence/route-store';
import { PATH_VARIANT_RECOMPUTE_FINGERPRINT_KEY, type SettingsStore } from '../persistence/settings-store';
import type { LocationPlatform, LocationTracker } from '../tracking/location-tracker';
import { pathVariantRecomputeInputKey } from './derived-view-cache';
import { yieldToEventLoop, type IdleYield } from './idle-yield';
import {
  CURRENT_ATTEMPT_RECONCILIATION_VERSION,
  emptyAttemptReconciliationReport,
  withAttemptReconciliation,
  type AttemptReconciliationReport,
} from '../domain/attempt-reconciliation';
import { findCompatiblePathVariant } from '../domain/path-variant';

/** Arms a PARTIAL attempt at a competitive checkpoint of `pool` (#81) instead of the plain START. */
export type PartialStartRequest = { pool: CompetitiveCheckpointPool; startCheckpointId: string };

export type ArmAttemptResult =
  | { ok: true; attempt: Attempt }
  /**
   * `code: 'already-open'` means another attempt is already armed or active (for example a
   * concurrent START won the race), so callers can open that ride instead of reporting a failure.
   */
  | { ok: false; reason: string; code?: 'already-open' };

/**
 * Observer of committed attempt-lifecycle changes (arm, activate, finish, cancel, DNS/DNF,
 * abandon, reconcile, acknowledge). It runs in headless background-task JS as well as in the UI,
 * must re-read canonical state itself, and can never fail or delay the transition it observes.
 */
export type AttemptLifecycleObserver = (reason: string) => void | Promise<void>;

export type ProcessActiveAttemptResult = {
  attempt: Attempt | null;
  startZoneStatus: PlaceStartZoneStatus;
  gpsReadiness: GpsReadiness;
  /** Read-only snapshot of the engine's own inputs for the passive attempt map. */
  liveMap: AttemptLiveMapData;
};

export type PathVariantRecomputeResult = {
  skipped: boolean;
  poolsProcessed: number;
  listSamplesCalls: number;
};

export type PathVariantRecomputeOptions = {
  skipIfUnchanged?: boolean;
  yieldToIdle?: IdleYield;
};

export type HideIncompleteAttemptResult =
  | { ok: true; attempt: Attempt }
  | { ok: false; reason: string };

const LOCATING_START_ZONE: PlaceStartZoneStatus = {
  status: 'locating',
  placeId: null,
  placeName: null,
  distanceMeters: null,
  overlapTieBreak: null,
};

function crossingId(attemptId: string, checkpointId: string): string {
  return `${attemptId}:${checkpointId}`;
}

export function terminalSessionInput(
  attempt: Pick<Attempt, 'lifecycle'>,
  stoppedAtMs: number,
): CompleteSessionInput {
  if (attempt.lifecycle === 'completed') {
    return { stoppedAtMs, captureOutcome: 'finished', reviewDisposition: 'saved' };
  }
  if (attempt.lifecycle === 'cancelled') {
    return { stoppedAtMs, captureOutcome: 'cancelled', reviewDisposition: 'discarded' };
  }
  if (attempt.lifecycle === 'ended') {
    return { stoppedAtMs, captureOutcome: 'interrupted', reviewDisposition: 'saved' };
  }
  return { stoppedAtMs, captureOutcome: 'interrupted', reviewDisposition: 'discarded' };
}

export class AttemptRuntime {
  constructor(
    private readonly tracker: LocationTracker,
    private readonly platform: LocationPlatform,
    private readonly sessions: LocationSampleStore,
    private readonly routes: RouteStore,
    private readonly attempts: AttemptStore,
    private readonly places: PlaceStore,
    private readonly settings: SettingsStore,
    private readonly now: () => number = () => Date.now(),
    private readonly createAttemptId: () => string = createId,
    private readonly createRouteId: () => string = createId,
  ) {}

  private onAttemptCompleted: ((attempt: Attempt) => void | Promise<void>) | null = null;

  /**
   * Registers a hook run AFTER a run finishes as a completed official result (competitive segment
   * derivation, #81). It is scheduled on a later tick and its failures are swallowed, so it can
   * never delay the result, back/done, or change the official attempt.
   */
  setOnAttemptCompleted(callback: ((attempt: Attempt) => void | Promise<void>) | null): void {
    this.onAttemptCompleted = callback;
  }

  private notifyCompleted<T extends Attempt | null>(attempt: T): T {
    const callback = this.onAttemptCompleted;
    if (callback && attempt && attempt.lifecycle === 'completed') {
      setTimeout(() => {
        void Promise.resolve()
          .then(() => callback(attempt))
          .catch(() => {});
      }, 0);
    }
    return attempt;
  }

  private lifecycleObserver: AttemptLifecycleObserver | null = null;

  /**
   * Registers the (single) lifecycle observer used to publish the Android widget state (#87).
   * Unlike `setOnAttemptCompleted` it also covers arming, activation, cancel, DNS/DNF, abandon,
   * reconcile and result acknowledgement, and it is invoked after the change is committed.
   */
  setLifecycleObserver(observer: AttemptLifecycleObserver | null): void {
    this.lifecycleObserver = observer;
  }

  /** Tells the observer that committed lifecycle state changed. Never throws and is never awaited. */
  notifyLifecycleChanged(reason: string): void {
    const observer = this.lifecycleObserver;
    if (!observer) {
      return;
    }
    void Promise.resolve()
      .then(() => observer(reason))
      .catch(() => {});
  }

  private checkpoints: CompetitiveCheckpointStore | null = null;

  /** Competitive checkpoint configurations, needed only to arm and time partial attempts. */
  setCompetitiveCheckpoints(store: CompetitiveCheckpointStore | null): void {
    this.checkpoints = store;
  }

  private startQueue: Promise<unknown> = Promise.resolve();

  /**
   * Arms an attempt. Starts are serialized in-process (the foreground UI, the Android widget START
   * and the headless background task share one JS runtime), so concurrent STARTs can never both
   * pass the open-attempt check and call `tracker.startTracking`: the loser re-checks canonical
   * state after the winner finished, finds the open attempt and never touches tracking.
   */
  start(options: { partial?: PartialStartRequest } = {}): Promise<ArmAttemptResult> {
    const run = this.startQueue.then(
      () => this.startExclusive(options),
      () => this.startExclusive(options),
    );
    this.startQueue = run.catch(() => {});
    return run;
  }

  private async startExclusive(options: { partial?: PartialStartRequest }): Promise<ArmAttemptResult> {
    const partialSetup = options.partial ? await this.resolvePartialStart(options.partial) : null;
    if (partialSetup && 'reason' in partialSetup) {
      return { ok: false, reason: partialSetup.reason };
    }
    const active = await this.sessions.getActiveSession();
    if (active) {
      const alreadyOpen = active.purpose === 'attempt' && (await this.attempts.getOpenAttempt()) != null;
      return {
        ok: false,
        reason: 'Finish or cancel the current recording before starting a run.',
        ...(alreadyOpen ? { code: 'already-open' as const } : {}),
      };
    }
    const pending = await this.sessions.findPendingRouteCreation();
    if (pending) {
      return { ok: false, reason: 'Save or discard the unsaved route recording first.' };
    }
    const open = await this.attempts.getOpenAttempt();
    if (open) {
      return { ok: false, reason: 'An attempt is already armed or active.', code: 'already-open' };
    }

    await this.tracker.startTracking('attempt');
    const session = await this.sessions.getActiveSession();
    if (!session || session.purpose !== 'attempt') {
      return { ok: false, reason: 'Could not start attempt tracking.' };
    }

    const transportationMode = partialSetup
      ? partialSetup.pool.transportationMode
      : await this.settings.getActiveTransportationMode();
    const attempt: Attempt = {
      id: this.createAttemptId(),
      routeId: null,
      // A partial attempt carries its journey identity from arming (so even a partial DNF belongs to
      // the journey's partial list); a full attempt learns its endpoints from the timing engine.
      originPlaceId: partialSetup ? partialSetup.pool.originPlaceId : null,
      destinationPlaceId: partialSetup ? partialSetup.pool.destinationPlaceId : null,
      transportationMode,
      sessionId: session.id,
      lifecycle: 'armed',
      validity: 'pending',
      armedAtMs: this.now(),
      startedAtMs: null,
      finishedAtMs: null,
      ...EMPTY_ATTEMPT_LOCAL_START,
      resultAcknowledged: false,
      hiddenIncomplete: false,
      crossings: [],
      reconciliationStatus: 'pending',
      reconciliationVersion: 0,
      ...(partialSetup
        ? {
            kind: 'partial' as const,
            startCheckpointId: partialSetup.startCheckpointId,
            checkpointConfigVersion: partialSetup.configVersion,
          }
        : {}),
    };
    try {
      await this.attempts.createAttempt(attempt);
    } catch (error) {
      await this.tracker.cancelTracking();
      throw error;
    }
    this.notifyLifecycleChanged('armed');
    return { ok: true, attempt };
  }

  private async resolvePartialStart(
    request: PartialStartRequest,
  ): Promise<
    | { pool: CompetitiveCheckpointPool; startCheckpointId: string; configVersion: number }
    | { reason: string }
  > {
    const config = this.checkpoints ? await this.checkpoints.getCurrentConfig(request.pool) : null;
    const checkpoint = config?.checkpoints.find((item) => item.id === request.startCheckpointId);
    if (!config || !checkpoint) {
      return { reason: 'This checkpoint is no longer available. Pick a start again.' };
    }
    const [origin, destination] = await Promise.all([
      this.places.getPlace(request.pool.originPlaceId),
      this.places.getPlace(request.pool.destinationPlaceId),
    ]);
    if (!origin || !destination || origin.status !== 'active' || destination.status !== 'active') {
      return { reason: 'This journey is no longer available.' };
    }
    return { pool: request.pool, startCheckpointId: checkpoint.id, configVersion: config.version };
  }

  /**
   * Timing context of a partial attempt: [checkpoint as origin, journey destination], resolved from
   * the immutable configuration version stored on the attempt, so a replay never depends on later
   * edits. Null when the configuration or destination no longer exists.
   */
  private async partialTimingContext(attempt: Attempt): Promise<{ places: Place[]; destination: Place } | null> {
    const pool = attemptJourneyPool(attempt);
    if (!pool || !this.checkpoints || attempt.startCheckpointId == null || attempt.checkpointConfigVersion == null) {
      return null;
    }
    const config = await this.checkpoints.getConfig(pool, attempt.checkpointConfigVersion);
    const checkpoint = config?.checkpoints.find((item) => item.id === attempt.startCheckpointId);
    const destination = await this.places.getPlace(pool.destinationPlaceId);
    if (!checkpoint || !destination) {
      return null;
    }
    return { places: partialTimingPlaces(checkpoint, destination), destination };
  }

  /** Debug/inspection replay of a partial attempt with the exact timing context live timing used. */
  async inspectPartialEngine(
    attempt: Attempt,
    samples: LocationSample[],
    nowMs: number,
  ): Promise<{ places: Place[]; engine: PlaceEngineState } | null> {
    if (attempt.kind !== 'partial') {
      return null;
    }
    const context = await this.partialTimingContext(attempt);
    if (!context) {
      return null;
    }
    return { places: context.places, engine: this.replayEngine(attempt, context.places, samples, nowMs) };
  }

  /** Same replay as live timing: the plain place engine, or the partial (checkpoint start) engine. */
  private replayEngine(
    attempt: Attempt,
    places: Place[],
    samples: LocationSample[],
    nowMs: number,
  ): PlaceEngineState {
    const context = { armedAtMs: attempt.armedAtMs, nowMs };
    if (attempt.kind === 'partial') {
      const destination = places.find((place) => place.id === attempt.destinationPlaceId);
      return destination
        ? replayPartialTrace(places, destination.center, samples, context)
        : replayPlaceTrace(places, samples, context);
    }
    return replayPlaceTrace(places, samples, context);
  }

  async cancel(): Promise<Attempt | null> {
    const open = await this.attempts.getOpenAttempt();
    if (!open) {
      return null;
    }
    const cancelled: Attempt = {
      ...open,
      lifecycle: 'cancelled',
      validity: 'unranked',
      resultAcknowledged: true,
      reconciliationStatus: 'reconciled',
      reconciliationVersion: CURRENT_ATTEMPT_RECONCILIATION_VERSION,
    };
    await this.tracker.stopLocationUpdates();
    await this.attempts.finalizeAttempt(cancelled, terminalSessionInput(cancelled, this.now()));
    this.notifyLifecycleChanged('cancelled');
    return cancelled;
  }

  async endAndInspect(): Promise<Attempt | null> {
    const open = await this.attempts.getOpenAttempt();
    if (!open) {
      return null;
    }
    const samples = await this.sessions.listSamples(open.sessionId);
    let next = await this.applyPlaceEngine(open, samples);
    if (!isOpenAttempt(next)) {
      await this.tracker.stopLocationUpdates();
      const pending = withAttemptReconciliation(next, 'pending', 0);
      await this.attempts.finalizeAttempt(pending, terminalSessionInput(pending, this.now()));
      try {
        return this.notifyCompleted(await this.reconcileDerivedAttempt(pending, samples));
      } catch {
        const failed = withAttemptReconciliation(pending, 'failed', 0);
        await this.attempts.saveAttempt(failed);
        return this.notifyCompleted(failed);
      } finally {
        this.notifyLifecycleChanged('ended');
      }
    }
    const ended: Attempt = {
      ...next,
      lifecycle: 'ended',
      validity: 'unranked',
      resultAcknowledged: false,
      reconciliationStatus: 'reconciled',
      reconciliationVersion: CURRENT_ATTEMPT_RECONCILIATION_VERSION,
    };
    await this.tracker.stopLocationUpdates();
    await this.attempts.finalizeAttempt(ended, terminalSessionInput(ended, this.now()));
    this.notifyLifecycleChanged('ended');
    return ended;
  }

  async processActiveWithStartZoneStatus(): Promise<ProcessActiveAttemptResult> {
    const open = await this.attempts.getOpenAttempt();
    if (!open) {
      return {
        attempt: await this.attempts.getUnacknowledgedResult(),
        startZoneStatus: LOCATING_START_ZONE,
        gpsReadiness: WAITING_GPS_READINESS,
        liveMap: EMPTY_ATTEMPT_LIVE_MAP,
      };
    }
    const samples = await this.sessions.listSamples(open.sessionId);
    const places = await this.placesForAttempt(open);
    const next = await this.applyPlaceEngine(open, samples, places);
    const engine = this.replayEngine(open, places, samples, this.now());
    const presented = presentArmedAttemptStatus(places, samples, engine, await this.readAttemptCaptureHealth());
    const armedStatus = next.lifecycle === 'armed' ? presented.startZoneStatus : LOCATING_START_ZONE;
    const gpsReadiness = next.lifecycle === 'armed' ? presented.gpsReadiness : WAITING_GPS_READINESS;
    // Same samples and exact place set the engine just evaluated: no extra query.
    const liveMap: AttemptLiveMapData = {
      places: liveMapPlaces(places, liveMapRadiusRole(next.lifecycle)),
      latestFix: liveMapFix(samples[samples.length - 1]),
      observedAtMs: this.now(),
    };

    if (!isOpenAttempt(next)) {
      await this.tracker.stopLocationUpdates();
      const pending = withAttemptReconciliation(next, 'pending', 0);
      await this.attempts.finalizeAttempt(pending, terminalSessionInput(pending, this.now()));
      try {
        const derived = this.notifyCompleted(await this.reconcileDerivedAttempt(pending, samples));
        return { attempt: derived, startZoneStatus: armedStatus, gpsReadiness, liveMap };
      } catch {
        const failed = withAttemptReconciliation(pending, 'failed', 0);
        await this.attempts.saveAttempt(failed);
        return { attempt: this.notifyCompleted(failed), startZoneStatus: armedStatus, gpsReadiness, liveMap };
      } finally {
        this.notifyLifecycleChanged('finished');
      }
    }
    await this.attempts.saveAttempt(next);
    // Only a status change publishes: armed -> active, or the origin becoming known. Plain GPS
    // samples that leave the lifecycle unchanged never reach the widget.
    if (next.lifecycle !== open.lifecycle || next.originPlaceId !== open.originPlaceId) {
      this.notifyLifecycleChanged(next.lifecycle === 'active' ? 'activated' : 'updated');
    }
    return { attempt: next, startZoneStatus: armedStatus, gpsReadiness, liveMap };
  }

  async processActive(): Promise<Attempt | null> {
    return (await this.processActiveWithStartZoneStatus()).attempt;
  }

  async reconcile(): Promise<Attempt | null> {
    const processed = await this.processActive();
    const open = await this.attempts.getOpenAttempt();
    if (!open) {
      return processed ?? this.attempts.getUnacknowledgedResult();
    }

    const osUpdating = await this.platform.isUpdating();
    const servicesEnabled = await this.platform.hasServicesEnabled();
    const foregroundGranted = await this.platform.hasForegroundPermission();
    if (osUpdating && servicesEnabled && foregroundGranted) {
      return open;
    }
    return this.abandon(open, 'unranked');
  }

  async acknowledgeResult(attemptId: string): Promise<void> {
    await this.attempts.acknowledgeResult(attemptId);
    this.notifyLifecycleChanged('acknowledged');
  }

  async hideIncompleteAttempt(attemptId: string): Promise<HideIncompleteAttemptResult> {
    const attempt = await this.attempts.getAttempt(attemptId);
    if (!attempt) {
      return { ok: false, reason: 'This attempt is no longer available.' };
    }
    const next = hideIncompleteAttemptRecord(attempt);
    if (!next) {
      return { ok: false, reason: 'Only incomplete attempts can be hidden.' };
    }
    await this.attempts.saveAttempt(next);
    return { ok: true, attempt: next };
  }

  async restoreIncompleteAttempt(attemptId: string): Promise<HideIncompleteAttemptResult> {
    const attempt = await this.attempts.getAttempt(attemptId);
    if (!attempt) {
      return { ok: false, reason: 'This attempt is no longer available.' };
    }
    const next = restoreIncompleteAttemptRecord(attempt);
    if (!next) {
      return { ok: false, reason: 'Only hidden incomplete attempts can be restored.' };
    }
    await this.attempts.saveAttempt(next);
    return { ok: true, attempt: next };
  }

  async getOpenAttempt(): Promise<Attempt | null> {
    return this.attempts.getOpenAttempt();
  }

  async getUnacknowledgedResult(): Promise<Attempt | null> {
    return this.attempts.getUnacknowledgedResult();
  }

  async getAttempt(attemptId: string): Promise<Attempt | null> {
    return this.attempts.getAttempt(attemptId);
  }

  /** Defaults to full attempts only (DEC-016); pass `{ kind: 'all' }` for history that includes partials. */
  async listAttempts(options?: AttemptListOptions): Promise<Attempt[]> {
    return this.attempts.listAttempts(options);
  }

  async peekFailedReconciliationAttemptId(): Promise<string | null> {
    return this.attempts.peekFailedReconciliationAttemptId();
  }

  async listAttemptsNeedingReconciliation(
    currentVersion: number = CURRENT_ATTEMPT_RECONCILIATION_VERSION,
  ): Promise<Attempt[]> {
    return this.attempts.listAttemptsNeedingReconciliation(currentVersion);
  }

  async listAttemptsForRoute(routeId: string, options?: AttemptListOptions): Promise<Attempt[]> {
    return this.attempts.listAttemptsForRoute(routeId, options);
  }

  async listAttemptsForJourney(
    originPlaceId: string,
    destinationPlaceId: string,
    transportationMode: TransportationMode,
    options?: AttemptListOptions,
  ): Promise<Attempt[]> {
    return this.attempts.listAttemptsForJourney(
      originPlaceId,
      destinationPlaceId,
      transportationMode,
      options,
    );
  }

  async countAttemptsReferencingPlace(placeId: string): Promise<number> {
    return this.attempts.countAttemptsReferencingPlace(placeId);
  }

  async deleteAttempt(attemptId: string): Promise<void> {
    await this.attempts.deleteAttempt(attemptId);
    this.notifyLifecycleChanged('deleted');
  }

  async setAttemptTransportationMode(
    attemptId: string,
    transportationMode: TransportationMode,
  ): Promise<Attempt | null> {
    const attempt = await this.attempts.getAttempt(attemptId);
    if (!attempt) {
      return null;
    }
    const next: Attempt = { ...attempt, transportationMode, routeId: null, crossings: [] };
    await this.attempts.saveAttempt(withAttemptReconciliation(next, 'pending', 0));
    const report = await this.reconcileSelectedAttempts(
      [(await this.attempts.getAttempt(attemptId)) ?? withAttemptReconciliation(next, 'pending', 0)],
    );
    if (report.perAttempt[0]?.status === 'failed') {
      return this.attempts.getAttempt(attemptId);
    }
    return this.attempts.getAttempt(attemptId);
  }

  async reconcilePendingAttempts(options: PathVariantRecomputeOptions = {}): Promise<AttemptReconciliationReport> {
    const selected = await this.attempts.listAttemptsNeedingReconciliation(CURRENT_ATTEMPT_RECONCILIATION_VERSION);
    return this.reconcileSelectedAttempts(selected, options);
  }

  async retryAttemptReconciliation(
    attemptId: string,
    options: PathVariantRecomputeOptions = {},
  ): Promise<AttemptReconciliationReport> {
    const attempt = await this.attempts.getAttempt(attemptId);
    if (!attempt || isOpenAttempt(attempt)) {
      return emptyAttemptReconciliationReport();
    }
    const pending = withAttemptReconciliation(attempt, 'pending', 0);
    await this.attempts.saveAttempt(pending);
    return this.reconcileSelectedAttempts([pending], options);
  }

  private async reconcileSelectedAttempts(
    selected: Attempt[],
    options: PathVariantRecomputeOptions = {},
  ): Promise<AttemptReconciliationReport> {
    try {
      return await this.reconcileSelectedAttemptsUnobserved(selected, options);
    } finally {
      if (selected.length > 0) {
        // A pending result can become reconciled (or fail) here, which changes the widget status.
        this.notifyLifecycleChanged('reconciled');
      }
    }
  }

  private async reconcileSelectedAttemptsUnobserved(
    selected: Attempt[],
    options: PathVariantRecomputeOptions,
  ): Promise<AttemptReconciliationReport> {
    const yieldToIdle = options.yieldToIdle ?? yieldToEventLoop;
    const startedAt = performance.now();
    const report: AttemptReconciliationReport = {
      selectedAttemptIds: selected.map((attempt) => attempt.id),
      selectedCount: selected.length,
      listSamplesCalls: 0,
      perAttempt: [],
      totalDurationMs: 0,
    };
    if (selected.length === 0) {
      report.totalDurationMs = performance.now() - startedAt;
      return report;
    }
    await yieldToIdle();
    for (const attempt of selected) {
      await yieldToIdle();
      const attemptStartedAt = performance.now();
      let listSamplesCalls = 0;
      try {
        const derived = await this.reconcileDerivedAttempt(attempt, undefined, {
          yieldToIdle,
          onListSamples: () => {
            listSamplesCalls += 1;
            report.listSamplesCalls += 1;
          },
        });
        report.perAttempt.push({
          attemptId: attempt.id,
          durationMs: performance.now() - attemptStartedAt,
          listSamplesCalls,
          status: derived.reconciliationStatus ?? 'reconciled',
          error: null,
        });
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'Attempt reconciliation failed.';
        await this.attempts.saveAttempt(withAttemptReconciliation(attempt, 'failed', attempt.reconciliationVersion ?? 0));
        report.perAttempt.push({
          attemptId: attempt.id,
          durationMs: performance.now() - attemptStartedAt,
          listSamplesCalls,
          status: 'failed',
          error: message,
        });
      }
    }
    report.totalDurationMs = performance.now() - startedAt;
    return report;
  }

  async recomputeAllPathVariants(options: PathVariantRecomputeOptions = {}): Promise<PathVariantRecomputeResult> {
    const yieldToIdle = options.yieldToIdle ?? yieldToEventLoop;
    await yieldToIdle();
    const currentKey = await this.pathVariantRecomputeFingerprint();
    if (options.skipIfUnchanged) {
      const stored = await this.settings.getValue(PATH_VARIANT_RECOMPUTE_FINGERPRINT_KEY);
      if (stored === currentKey) {
        return { skipped: true, poolsProcessed: 0, listSamplesCalls: 0 };
      }
    }

    const attempts = await this.attempts.listAttempts();
    const keys = new Map<string, JourneyPoolId>();
    for (const attempt of attempts) {
      const pool = attemptJourneyPool(attempt);
      if (!pool) {
        continue;
      }
      keys.set(`${pool.originPlaceId}|${pool.destinationPlaceId}|${pool.transportationMode}`, pool);
    }
    let listSamplesCalls = 0;
    let poolsProcessed = 0;
    for (const pool of keys.values()) {
      await yieldToIdle();
      await this.recomputePathVariantsForPool(pool, undefined, {
        yieldToIdle,
        onListSamples: () => {
          listSamplesCalls += 1;
        },
      });
      poolsProcessed += 1;
    }
    const afterKey = await this.pathVariantRecomputeFingerprint();
    await this.settings.setValue(PATH_VARIANT_RECOMPUTE_FINGERPRINT_KEY, afterKey);
    const leftovers = await this.attempts.listAttemptsNeedingReconciliation(CURRENT_ATTEMPT_RECONCILIATION_VERSION);
    for (const leftover of leftovers) {
      await this.attempts.saveAttempt(withAttemptReconciliation(leftover, 'reconciled'));
    }
    return { skipped: false, poolsProcessed, listSamplesCalls };
  }

  async recomputePathVariantsForPool(
    pool: JourneyPoolId,
    extra?: { attempt: Attempt; samples: LocationSample[] },
    options: { yieldToIdle?: IdleYield; onListSamples?: () => void } = {},
  ): Promise<Attempt | null> {
    const yieldToIdle = options.yieldToIdle ?? yieldToEventLoop;
    const origin = await this.places.getPlace(pool.originPlaceId);
    const destination = await this.places.getPlace(pool.destinationPlaceId);
    if (!origin || !destination) {
      return extra?.attempt ?? null;
    }
    const poolAttempts = await this.attempts.listAttemptsForJourney(
      pool.originPlaceId,
      pool.destinationPlaceId,
      pool.transportationMode,
    );
    const traces = [];
    for (const attempt of poolAttempts) {
      if (extra && attempt.id === extra.attempt.id) {
        continue;
      }
      await yieldToIdle();
      options.onListSamples?.();
      traces.push({
        attempt,
        samples: await this.sessions.listSamples(attempt.sessionId),
      });
    }
    if (extra) {
      traces.push(extra);
    }
    const routes = await this.routes.listRoutes();
    await yieldToIdle();
    const plan = await planPathVariantRecompute({
      pool,
      origin,
      destination,
      traces,
      routes,
      nowMs: this.now(),
      createRouteId: this.createRouteId,
      yieldToIdle,
    });
    const idByPlanned = new Map<string, string>();
    for (const route of plan.newRoutes) {
      await this.routes.createRoute(route);
      const saved =
        (await this.routes.getRoute(route.id)) ??
        (await this.routes.listRoutes()).find((item) => item.sourceRecordingId === route.sourceRecordingId);
      idByPlanned.set(route.id, saved?.id ?? route.id);
    }
    const resolveRouteId = (routeId: string | null) => (routeId == null ? null : (idByPlanned.get(routeId) ?? routeId));
    let extraResult: Attempt | null = extra?.attempt ?? null;
    for (const assignment of plan.assignments) {
      await yieldToIdle();
      const routeId = resolveRouteId(assignment.routeId);
      const trace = traces.find((item) => item.attempt.id === assignment.attemptId);
      if (!trace) {
        continue;
      }
      const assigned = await this.applyAssignment(trace.attempt, trace.samples, routeId);
      const marked = withAttemptReconciliation(assigned, 'reconciled');
      if (extra && assignment.attemptId === extra.attempt.id) {
        extraResult = marked;
        continue;
      }
      await this.attempts.saveAttempt(marked);
    }
    return extraResult;
  }

  private async pathVariantRecomputeFingerprint(): Promise<string> {
    const [attempts, places, routes] = await Promise.all([
      this.attempts.listAttempts(),
      this.places.listPlaces(),
      this.routes.listRoutes(),
    ]);
    const sampleIdentities = [];
    const seenSessions = new Set<string>();
    for (const attempt of attempts) {
      if (seenSessions.has(attempt.sessionId)) {
        continue;
      }
      seenSessions.add(attempt.sessionId);
      const session = await this.sessions.getSession(attempt.sessionId);
      sampleIdentities.push({
        sessionId: attempt.sessionId,
        lastSampleAtMs: session?.lastSampleAtMs ?? null,
      });
    }
    return pathVariantRecomputeInputKey({
      classificationVersion: PATH_VARIANT_CLASSIFICATION_VERSION,
      attempts,
      places,
      routes,
      sampleIdentities,
    });
  }

  private async placesForAttempt(attempt: Attempt): Promise<Place[]> {
    if (attempt.kind === 'partial') {
      // Only the checkpoint (origin) and the journey destination: other places and checkpoints can
      // neither start nor finish a partial run.
      return (await this.partialTimingContext(attempt))?.places ?? [];
    }
    const active = await this.places.listActivePlaces();
    const extraIds = [attempt.originPlaceId, attempt.destinationPlaceId].filter(
      (id): id is string => id != null && !active.some((place) => place.id === id),
    );
    const extras: Place[] = [];
    for (const id of extraIds) {
      const place = await this.places.getPlace(id);
      if (place) {
        extras.push(place);
      }
    }
    return [...active, ...extras];
  }

  private async applyPlaceEngine(
    attempt: Attempt,
    samples: LocationSample[],
    places?: Place[],
  ): Promise<Attempt> {
    const resolvedPlaces = places ?? (await this.placesForAttempt(attempt));
    const engine = this.replayEngine(attempt, resolvedPlaces, samples, this.now());
    const isPartial = attempt.kind === 'partial';
    const next: Attempt = attachAttemptLocalStart(attempt, {
      ...attempt,
      lifecycle: engine.lifecycle,
      validity: engine.validity,
      // The engine's origin is the checkpoint for a partial attempt; the journey identity set at arming stays.
      originPlaceId: isPartial ? attempt.originPlaceId : engine.originPlaceId,
      destinationPlaceId: isPartial ? attempt.destinationPlaceId : engine.destinationPlaceId,
      startedAtMs: engine.startedAtMs,
      finishedAtMs: engine.finishedAtMs,
    });
    return next;
  }

  private async reconcileDerivedAttempt(
    attempt: Attempt,
    samples?: LocationSample[],
    options: { yieldToIdle?: IdleYield; onListSamples?: () => void } = {},
  ): Promise<Attempt> {
    if (isOpenAttempt(attempt)) {
      return attempt;
    }
    let working = attempt;
    let loaded = samples;
    // A partial run starts mid-route, so it never matches a path variant (those are full-route paths).
    const needsPathAssignment =
      working.kind !== 'partial' &&
      working.lifecycle === 'completed' &&
      working.originPlaceId != null &&
      working.destinationPlaceId != null &&
      working.startedAtMs != null &&
      working.finishedAtMs != null;
    if (needsPathAssignment) {
      if (!loaded) {
        options.onListSamples?.();
        loaded = await this.sessions.listSamples(working.sessionId);
      }
      if (options.yieldToIdle) {
        await options.yieldToIdle();
      }
      working = await this.assignExistingVariant(working, loaded);
    }
    const reconciled = withAttemptReconciliation(working, 'reconciled');
    await this.attempts.saveAttempt(reconciled);
    return reconciled;
  }

  /**
   * Split/path-variant assignment for an attempt whose official window changed (history
   * recalculation). Same matcher as post-run reconciliation; returns the attempt with its new
   * routeId/crossings without saving it.
   */
  async reassignPathVariant(attempt: Attempt, samples: LocationSample[]): Promise<Attempt> {
    return this.assignExistingVariant(attempt, samples);
  }

  private async assignExistingVariant(attempt: Attempt, samples: LocationSample[]): Promise<Attempt> {
    if (
      attempt.originPlaceId == null ||
      attempt.destinationPlaceId == null ||
      attempt.startedAtMs == null ||
      attempt.finishedAtMs == null
    ) {
      return { ...attempt, routeId: null, crossings: [] };
    }
    const origin = await this.places.getPlace(attempt.originPlaceId);
    const destination = await this.places.getPlace(attempt.destinationPlaceId);
    if (!origin || !destination) {
      return { ...attempt, routeId: null, crossings: [] };
    }
    const routes = await this.routes.listRoutes();
    const match = findCompatiblePathVariant(
      routes,
      origin,
      destination,
      attempt.transportationMode,
      samples,
      { startedAtMs: attempt.startedAtMs, finishedAtMs: attempt.finishedAtMs },
      { includeArchived: false },
    );
    return this.applyAssignment(attempt, samples, match?.id ?? null);
  }

  private async applyAssignment(attempt: Attempt, samples: LocationSample[], routeId: string | null): Promise<Attempt> {
    if (routeId == null || attempt.startedAtMs == null || attempt.finishedAtMs == null) {
      return { ...attempt, routeId: null, crossings: [] };
    }
    const variant = await this.routes.getRoute(routeId);
    if (!variant) {
      return { ...attempt, routeId: null, crossings: [] };
    }
    const course = timingCourseFromRoute(variant);
    const engine = replayAttemptTrace(course, samples);
    const crossings: AttemptCheckpointCrossing[] = checkpointCrossingsForWindow(
      engine.accepted,
      course,
      attempt.startedAtMs,
      attempt.finishedAtMs,
    ).map((crossing) => ({
      id: crossingId(attempt.id, crossing.checkpointId),
      attemptId: attempt.id,
      checkpointId: crossing.checkpointId,
      checkpointName: crossing.checkpointName,
      checkpointProgressMeters: crossing.checkpointProgressMeters,
      crossedAtMs: crossing.crossedAtMs,
    }));
    return {
      ...attempt,
      routeId: variant.id,
      crossings,
    };
  }

  private async readAttemptCaptureHealth(): Promise<AttemptCaptureHealth> {
    const tracking = await this.tracker.getState();
    const [osUpdating, servicesEnabled, foregroundPermissionGranted] = await Promise.all([
      this.platform.isUpdating(),
      this.platform.hasServicesEnabled(),
      this.platform.hasForegroundPermission(),
    ]);
    return {
      sessionActive: tracking.status === 'tracking' && tracking.captureOutcome === 'active',
      osUpdating,
      servicesEnabled,
      foregroundPermissionGranted,
      lastError: tracking.lastError,
    };
  }

  private async abandon(open: Attempt, validity: 'unranked'): Promise<Attempt> {
    const abandoned: Attempt = {
      ...open,
      lifecycle: 'abandoned',
      validity,
      reconciliationStatus: 'reconciled',
      reconciliationVersion: CURRENT_ATTEMPT_RECONCILIATION_VERSION,
    };
    await this.tracker.stopLocationUpdates();
    await this.attempts.finalizeAttempt(abandoned, terminalSessionInput(abandoned, this.now()));
    this.notifyLifecycleChanged('abandoned');
    return abandoned;
  }
}
