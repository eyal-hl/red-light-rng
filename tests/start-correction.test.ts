import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { attemptKind, isJourneyCompetitive, officialTimeMs, type Attempt } from '../src/domain/attempt';
import type { LocationSample } from '../src/domain/location-sample';
import { segmentKey, type AttemptSegmentResult } from '../src/domain/segment-derivation';
import { buildSegmentBoards } from '../src/domain/segment-leaderboard';
import {
  buildStartCorrectionOptions,
  correctionAllowsResult,
  verifyStartCorrection,
  type AttemptStartCorrection,
} from '../src/domain/start-correction';
import { exportBackup } from '../src/persistence/backup-snapshot';
import { parseBackup } from '../src/persistence/backup-format';
import { applyMigrations } from '../src/persistence/migrations';
import type { SqlExecutor } from '../src/persistence/sql-executor';
import { restoreBackupPayload } from '../src/product/backup-restore';
import { baseAttempt } from './helpers/backup-fixtures';
import { createMemorySqlExecutor } from './helpers/node-sql-executor';
import { checkpoint, config as makeConfig, DESTINATION, fullAttempt, ORIGIN, POOL, T0, track } from './helpers/segments';
import { createMemoryWorkspace, createSqliteWorkspace } from './helpers/workspace';

const B = 'b';
const D = 'd';
const DAY = 86_400_000;
const KEY_B_F = segmentKey(B, null);
const KEY_A_B = segmentKey(null, B);
const KEY_B_D = segmentKey(B, D);

type Ctx = ReturnType<typeof createMemoryWorkspace> & { sql: SqlExecutor | null };

async function makeCtx(kind: 'memory' | 'sqlite'): Promise<Ctx> {
  if (kind === 'memory') {
    const ws = createMemoryWorkspace();
    await ws.places.createPlace(ORIGIN);
    await ws.places.createPlace(DESTINATION);
    return { ...ws, sql: null };
  }
  const sql = createMemorySqlExecutor();
  await applyMigrations(sql, T0);
  const ws = createSqliteWorkspace(sql) as unknown as ReturnType<typeof createMemoryWorkspace>;
  await ws.places.createPlace(ORIGIN);
  await ws.places.createPlace(DESTINATION);
  return { ...ws, sql };
}

type Leg = { until: number; speed: number };

/**
 * 1 Hz track heading north from 0 m. Each leg moves at `speed` until `until` metres; official
 * start/finish mirror the place timing of the stored attempt (leave A at 30 m, arrive C at 420 m).
 */
function legTrack(legs: Leg[], options: { shift?: number; east?: number } = {}) {
  const points: Array<[number, number, number?]> = [];
  let north = 0;
  let t = 0;
  let li = 0;
  const timeAt = new Map<number, number>();
  while (north < 480) {
    const leg = legs[Math.min(li, legs.length - 1)]!;
    points.push([t, north, options.east ?? 0]);
    for (const mark of [30, 420]) {
      if (!timeAt.has(mark) && north >= mark) {
        timeAt.set(mark, t);
      }
    }
    north += leg.speed;
    t += 1;
    if (north >= leg.until && li < legs.length - 1) {
      north = leg.until + (north - leg.until) * 0; // snap to the leg boundary, then ride the next leg
      li += 1;
    }
  }
  points.push([t, 480, options.east ?? 0]);
  // Interpolated crossings for the official window (exact for constant speed within a leg).
  const crossing = (mark: number) => {
    const idx = points.findIndex((p) => p[1] >= mark);
    const [t1, n1] = points[idx]!;
    const [t0, n0] = points[idx - 1]!;
    return t0 + ((mark - n0) / (n1 - n0)) * (t1 - t0);
  };
  return {
    points,
    start: T0 + (options.shift ?? 0) + crossing(30) * 1000,
    finish: T0 + (options.shift ?? 0) + crossing(420) * 1000,
  };
}

async function seedRun(
  ctx: Ctx,
  id: string,
  legs: Leg[],
  options: { shift?: number; east?: number; lifecycle?: 'completed' | 'ended'; validity?: 'valid' | 'unranked'; gapAround?: [number, number] } = {},
): Promise<Attempt> {
  const shift = options.shift ?? 0;
  const built = legTrack(legs, { shift, east: options.east });
  const sessionId = `session-${id}`;
  const samples: LocationSample[] = track(
    built.points.filter((p) => !options.gapAround || p[0] < options.gapAround[0] || p[0] > options.gapAround[1]),
    sessionId,
  ).map((s, i) => ({ ...s, id: `${sessionId}-${i}`, recordedAtMs: s.recordedAtMs + shift }));
  await ctx.sessions.createSession(sessionId, T0 + shift, 'attempt');
  await ctx.sessions.appendSamples(samples);
  await ctx.sessions.completeSession(sessionId, { stoppedAtMs: T0 + shift + 400_000, captureOutcome: 'finished', reviewDisposition: 'saved' });
  const ended = options.lifecycle === 'ended';
  const attempt = baseAttempt({
    id,
    sessionId,
    originPlaceId: 'a',
    destinationPlaceId: 'c',
    armedAtMs: T0 + shift - 1000,
    lifecycle: ended ? 'ended' : 'completed',
    validity: ended ? 'unranked' : (options.validity ?? 'valid'),
    startedAtMs: built.start,
    finishedAtMs: ended ? null : built.finish,
    startedUtcOffsetMinutes: 0,
    startedTimezoneId: 'UTC',
    startedLocalTimeSource: 'captured',
  });
  await ctx.attempts.saveAttempt(attempt);
  return attempt;
}

/** A real checkpoint-start attempt (armed at B), for reference-sample and board checks. */
async function seedPartial(ctx: Ctx, id: string, shift: number): Promise<void> {
  const sessionId = `session-${id}`;
  const samples = track(
    Array.from({ length: 60 }, (_, s): [number, number] => [s, Math.min(480, 140 + 6 * s)]),
    sessionId,
  ).map((s, i) => ({ ...s, id: `${sessionId}-${i}`, recordedAtMs: s.recordedAtMs + shift }));
  await ctx.sessions.createSession(sessionId, T0 + shift, 'attempt');
  await ctx.sessions.appendSamples(samples);
  await ctx.sessions.completeSession(sessionId, { stoppedAtMs: T0 + shift + 100_000, captureOutcome: 'finished', reviewDisposition: 'saved' });
  await ctx.attempts.saveAttempt(
    baseAttempt({
      id,
      sessionId,
      originPlaceId: 'a',
      destinationPlaceId: 'c',
      armedAtMs: T0 + shift - 1000,
      startedAtMs: T0 + shift + 5000,
      finishedAtMs: T0 + shift + 46_000,
      startedUtcOffsetMinutes: 0,
      startedTimezoneId: 'UTC',
      startedLocalTimeSource: 'captured',
      kind: 'partial',
      startCheckpointId: B,
      checkpointConfigVersion: 1,
    }),
  );
}

const SLOW: Leg[] = [{ until: 480, speed: 3 }];
const FAST: Leg[] = [{ until: 480, speed: 6 }];
// Walks with colleagues (1.5 m/s) up to B at 150 m, then rides at 8 m/s.
const WALK_THEN_RIDE: Leg[] = [
  { until: 150, speed: 1.5 },
  { until: 480, speed: 8 },
];

async function boardEntries(ctx: Ctx, key: string): Promise<Array<{ id: string; kind: string; durationMs: number }>> {
  const result = await ctx.segments!.loadSegmentBoards(POOL);
  const board = result.boards.find((item) => item.key === key)!;
  return board.entries.map((entry) => ({ id: entry.attemptId, kind: entry.attemptKind, durationMs: entry.durationMs }));
}

async function derive(ctx: Ctx, ...ids: string[]) {
  for (const id of ids) {
    assert.equal((await ctx.segments!.deriveForAttempt(id)).status, 'derived', id);
  }
}

for (const kind of ['memory', 'sqlite'] as const) {
  describe(`post-run competitive start correction [${kind}] (#81)`, () => {
    it('A->B->C full run: select B keeps one attempt, the B->C time, and moves boards, PB and reference stats', async () => {
      const ctx = await makeCtx(kind);
      assert.equal((await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)])).ok, true);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await seedPartial(ctx, 'real-partial', 2 * DAY);
      await derive(ctx, 'slow', 'walk', 'real-partial');

      // Before: the walking run is the full-route PB and counts on every board.
      let journey = (await ctx.workspace.loadJourney(POOL))!;
      assert.equal(journey.summary.rankedAttemptCount, 2);
      assert.equal(journey.summary.pbAttemptId, 'walk');
      assert.deepEqual((await boardEntries(ctx, KEY_A_B)).map((e) => e.id).sort(), ['slow', 'walk']);
      const suffixBefore = (await ctx.checkpoints.listSegmentResults('walk')).find((r) => segmentKey(r.fromCheckpointId, r.toCheckpointId) === KEY_B_F)!;
      assert.equal(suffixBefore.status, 'valid');
      const beforePotential = await ctx.segments!.loadPotentialRecord('real-partial');
      assert.equal(beforePotential.state === 'ready' && beforePotential.result.sampleCount, 2, 'both full runs are prefix samples');
      const beforeAttempt = (await ctx.attempts.getAttempt('walk'))!;
      const rawSamples = (await ctx.sessions.listSamples('session-walk')).length;

      // Offer: only the checkpoint with recorded outbound crossing evidence, with its preview.
      const offer = await ctx.segments!.loadStartCorrection('walk');
      assert.equal(offer.state, 'offer');
      assert.ok(offer.state === 'offer');
      assert.deepEqual(offer.options.map((o) => o.checkpointId), [B]);
      assert.equal(offer.options[0]!.suffixDurationMs, suffixBefore.durationMs);
      assert.deepEqual(offer.options[0]!.boards.map((b) => b.key), [KEY_B_F]);
      assert.ok(offer.options[0]!.leavesBoards.some((b) => b.key === 'full-route'));
      assert.ok(offer.options[0]!.leavesBoards.some((b) => b.key === KEY_A_B));
      assert.equal(offer.blockReason, null);
      // The default is untouched until the user confirms.
      assert.equal((await ctx.attempts.getAttempt('walk'))!.startCorrection ?? null, null);

      const applied = await ctx.segments!.applyStartCorrection('walk', B);
      assert.equal(applied.ok, true);
      assert.ok(applied.ok);
      assert.equal(attemptKind(applied.attempt), 'partial');
      assert.equal(applied.attempt.kind, 'full', 'the stored kind is never rewritten');
      assert.equal(isJourneyCompetitive(applied.attempt), false);

      // One attempt, provenance preserved.
      assert.equal((await ctx.attempts.listAttempts({ kind: 'all' })).filter((a) => a.id === 'walk').length, 1);
      assert.equal((await ctx.attempts.listAttempts({ kind: 'all' })).length, 3);
      const afterAttempt = (await ctx.attempts.getAttempt('walk'))!;
      assert.equal(afterAttempt.startedAtMs, beforeAttempt.startedAtMs);
      assert.equal(afterAttempt.finishedAtMs, beforeAttempt.finishedAtMs);
      assert.equal(officialTimeMs(afterAttempt), officialTimeMs(beforeAttempt), 'official full elapsed time kept');
      assert.equal((await ctx.sessions.listSamples('session-walk')).length, rawSamples, 'raw GPS kept');

      // B->C duration is identical (same derived outbound crossing, never a typed timestamp).
      const suffixAfter = (await ctx.checkpoints.listSegmentResults('walk')).find((r) => segmentKey(r.fromCheckpointId, r.toCheckpointId) === KEY_B_F)!;
      assert.equal(suffixAfter.durationMs, suffixBefore.durationMs);
      assert.equal(suffixAfter.startedAtMs, suffixBefore.startedAtMs);
      assert.equal(afterAttempt.startCorrection!.crossingAtMs, suffixBefore.startedAtMs);
      assert.deepEqual(
        (await boardEntries(ctx, KEY_B_F)).find((e) => e.id === 'walk'),
        { id: 'walk', kind: 'corrected', durationMs: suffixBefore.durationMs },
      );

      // Eligibility removed from the earlier boards; full-route PB/rank recomputed without it.
      assert.deepEqual((await boardEntries(ctx, KEY_A_B)).map((e) => e.id), ['slow']);
      journey = (await ctx.workspace.loadJourney(POOL))!;
      assert.equal(journey.summary.rankedAttemptCount, 1);
      assert.equal(journey.summary.pbAttemptId, 'slow', 'the previous PB is removed with the walking prefix');
      assert.deepEqual(journey.history.map((row) => row.attemptId), ['slow']);
      assert.equal(journey.statistics.validAttemptCount, 1);
      const walkRow = journey.partialRuns.find((row) => row.attemptId === 'walk')!;
      assert.equal(walkRow.corrected, true);
      assert.equal(walkRow.label, 'CORRECTED START');
      assert.equal(walkRow.officialTimeMs, suffixBefore.durationMs, 'history shows the competitive time, recorded time kept alongside');
      assert.equal(walkRow.recordedTimeMs, officialTimeMs(beforeAttempt));
      const home = await ctx.workspace.loadHome();
      assert.equal(home.journeys[0]!.pbTimeMs, officialTimeMs((await ctx.attempts.getAttempt('slow'))!));

      // Prefix reference samples and potential estimates recomputed from eligible FULL runs only.
      const afterPotential = await ctx.segments!.loadPotentialRecord('real-partial');
      assert.equal(afterPotential.state === 'ready' && afterPotential.result.sampleCount, 1);
      const own = await ctx.segments!.loadPotentialRecord('walk');
      assert.equal(own.state, 'ready', 'potential full-route estimates appear for the corrected run');
      assert.ok(own.state === 'ready');
      assert.equal(own.result.sampleCount, 1, 'only the eligible full run, never the walking prefix');
      assert.equal(own.result.best.status, 'ready');
      assert.equal(own.result.typical.status, 'insufficient');

      // The result view lists only competitive segments and says it was corrected.
      const view = await ctx.segments!.loadAttemptSegments('walk');
      assert.equal(view.state, 'ready');
      assert.equal(view.attemptKind, 'partial');
      assert.equal(view.correction!.state, 'applied');
      assert.equal(view.correction!.checkpointName, 'B');
      assert.deepEqual(view.rows.map((row) => row.key), [KEY_B_F]);

      // Revert restores the original eligible results, with no duplicates.
      const reverted = await ctx.segments!.revertStartCorrection('walk');
      assert.equal(reverted.ok, true);
      journey = (await ctx.workspace.loadJourney(POOL))!;
      assert.equal(journey.summary.rankedAttemptCount, 2);
      assert.equal(journey.summary.pbAttemptId, 'walk');
      assert.deepEqual(journey.partialRuns.map((row) => row.attemptId), ['real-partial']);
      assert.deepEqual((await boardEntries(ctx, KEY_A_B)).map((e) => e.id).sort(), ['slow', 'walk']);
      assert.equal((await boardEntries(ctx, KEY_B_F)).filter((e) => e.id === 'walk').length, 1);
      assert.equal((await ctx.attempts.listAttempts({ kind: 'all' })).length, 3);
      assert.equal((await ctx.segments!.loadStartCorrection('walk')).state, 'offer', 'can be corrected again');
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, false, 'second revert has nothing to do');
    });

    it('the corrected run opens cleanly: journey analysis neither ranks it nor throws, and the full board is unchanged by opening it', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await derive(ctx, 'slow', 'walk');
      await ctx.segments!.applyStartCorrection('walk', B);
      const headline = await ctx.workspace.analyzeJourneyHeadline(POOL, 'walk');
      assert.equal(headline?.focus?.rank ?? null, null, 'never ranked on the full-route board');
      assert.equal(headline?.focus?.isPb ?? false, false);
      const focus = await ctx.workspace.analyzeJourney(POOL, 'walk');
      assert.equal(focus?.focus?.rank ?? null, null);
      assert.equal(focus?.summary.pbAttemptId, 'slow');
      assert.equal((await ctx.workspace.loadHome()).incompleteAttempts.length, 0, 'a corrected run is not an incomplete attempt');
    });

    it('offers every checkpoint with evidence and a later selection keeps only segments from it onward', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 120), checkpoint(D, 270)]);
      await seedRun(ctx, 'plain', SLOW);
      await seedRun(ctx, 'walk', [{ until: 270, speed: 1.5 }, { until: 480, speed: 8 }], { shift: DAY });
      await derive(ctx, 'plain', 'walk');

      const offer = await ctx.segments!.loadStartCorrection('walk');
      assert.ok(offer.state === 'offer');
      assert.deepEqual(offer.options.map((o) => o.checkpointId), [B, D], 'every checkpoint with valid evidence, in route order');
      const pickD = offer.options.find((o) => o.checkpointId === D)!;
      assert.deepEqual(pickD.boards.map((b) => b.key), [segmentKey(D, null)]);
      assert.ok(pickD.leavesBoards.some((b) => b.key === KEY_B_F), 'B->finish is before D, so it leaves');
      const pickB = offer.options.find((o) => o.checkpointId === B)!;
      assert.deepEqual(pickB.boards.map((b) => b.key).sort(), [KEY_B_D, KEY_B_F, segmentKey(D, null)].sort());

      assert.equal((await ctx.segments!.applyStartCorrection('walk', B)).ok, true);
      assert.ok((await boardEntries(ctx, KEY_B_D)).some((e) => e.id === 'walk'), 'later segments still count from B');
      assert.ok((await boardEntries(ctx, segmentKey(D, null))).some((e) => e.id === 'walk'));
      assert.ok(!(await boardEntries(ctx, segmentKey(null, D))).some((e) => e.id === 'walk'));
      assert.ok(!(await boardEntries(ctx, KEY_A_B)).some((e) => e.id === 'walk'));
      assert.ok((await ctx.segments!.loadStartCorrection('walk')).state === 'applied', 'corrected runs show the revert, not a new offer');
      assert.equal((await ctx.segments!.applyStartCorrection('walk', D)).ok, false, 'one correction per attempt; revert first');
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, true);

      assert.equal((await ctx.segments!.applyStartCorrection('walk', D)).ok, true);
      assert.ok(!(await boardEntries(ctx, KEY_B_D)).some((e) => e.id === 'walk'), 'B->D starts before D, so it leaves');
      assert.ok(!(await boardEntries(ctx, KEY_B_F)).some((e) => e.id === 'walk'));
      assert.ok((await boardEntries(ctx, segmentKey(D, null))).some((e) => e.id === 'walk'));
    });

    it('does not offer a correction without valid recorded evidence, for DNF/invalid runs, partials or no checkpoints', async () => {
      const ctx = await makeCtx(kind);
      // No checkpoints at all: nothing is offered and the apply is refused.
      await seedRun(ctx, 'plain', FAST);
      assert.equal((await ctx.segments!.loadStartCorrection('plain')).state, 'hidden');
      assert.equal((await ctx.segments!.applyStartCorrection('plain', B)).ok, false);

      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'bypass', FAST, { shift: DAY, east: 90 }); // never enters B's circle
      await seedRun(ctx, 'gap', FAST, { shift: 2 * DAY, gapAround: [22, 36] }); // GPS gap swallows the crossing
      await seedRun(ctx, 'dnf', FAST, { shift: 3 * DAY, lifecycle: 'ended' });
      await seedRun(ctx, 'unranked', FAST, { shift: 4 * DAY, validity: 'unranked' });
      await seedPartial(ctx, 'real-partial', 5 * DAY);
      await derive(ctx, 'plain');
      for (const id of ['bypass', 'gap', 'dnf', 'unranked', 'real-partial']) {
        assert.equal((await ctx.segments!.loadStartCorrection(id)).state, 'hidden', id);
        const refused = await ctx.segments!.applyStartCorrection(id, B);
        assert.equal(refused.ok, false, id);
      }
      assert.equal((await ctx.segments!.loadStartCorrection('plain')).state, 'offer', 'a clean pass is offered');
      assert.equal((await ctx.segments!.applyStartCorrection('plain', 'nonexistent')).ok, false);
      // A refusal never changes any board or the full-route ranking.
      assert.equal((await ctx.workspace.loadJourney(POOL))!.summary.rankedAttemptCount, 3);
    });

    it('is blocked while a run is armed or any recalculation job exists, and says why', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE);
      await seedRun(ctx, 'other', FAST, { shift: DAY });
      await derive(ctx, 'walk', 'other');
      assert.equal((await ctx.segments!.applyStartCorrection('walk', B)).ok, true);

      // A segment recalculation job (running, not yet published) blocks apply and revert.
      assert.equal((await ctx.segmentRecalc!.start()).ok, true);
      const offerWhileJob = await ctx.segments!.loadStartCorrection('walk');
      assert.ok(offerWhileJob.state === 'applied' && offerWhileJob.blockReason?.includes('recalculation job'));
      const blockedRevert = await ctx.segments!.revertStartCorrection('walk');
      assert.equal(blockedRevert.ok, false);
      assert.match((blockedRevert as { reason: string }).reason, /recalculation job/);
      assert.ok((await ctx.attempts.getAttempt('walk'))!.startCorrection, 'a blocked revert changes nothing');
      const blockedApply = await ctx.segments!.applyStartCorrection('other', B);
      assert.equal(blockedApply.ok, false);
      assert.equal((await ctx.attempts.getAttempt('other'))!.startCorrection ?? null, null);

      // ... including one that finished its work and only waits to publish.
      const first = await ctx.segmentRecalc!.run({ shouldStop: () => false });
      assert.equal(first.status, 'published');
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, true, 'free again once the job is published');
      assert.equal((await ctx.segments!.applyStartCorrection('walk', B)).ok, true);

      // A #77 history job blocks too.
      assert.equal((await ctx.recalc.start()).ok, true);
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, false);
      await ctx.recalc.cancel();
      // An armed run blocks both.
      await ctx.sessions.createSession('session-armed', T0 + 9 * DAY, 'attempt');
      await ctx.attempts.createAttempt(
        baseAttempt({ id: 'armed', sessionId: 'session-armed', originPlaceId: 'a', destinationPlaceId: 'c', lifecycle: 'armed', validity: 'pending', startedAtMs: null, finishedAtMs: null, armedAtMs: T0 + 9 * DAY }),
      );
      assert.match((await ctx.segments!.getStartCorrectionBlockReason()) ?? '', /Finish or cancel the current run/);
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, false);
      assert.equal((await ctx.segments!.applyStartCorrection('other', B)).ok, false);
      assert.ok((await ctx.attempts.getAttempt('walk'))!.startCorrection);
    });

    it('survives manual segment recalculation, restart and keeps one durable record', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await derive(ctx, 'slow', 'walk');
      await ctx.segments!.applyStartCorrection('walk', B);
      const before = await boardEntries(ctx, KEY_B_F);

      assert.equal((await ctx.segmentRecalc!.start()).ok, true);
      assert.equal((await ctx.segmentRecalc!.run()).status, 'published');
      const afterRecalc = await ctx.attempts.getAttempt('walk');
      assert.ok(afterRecalc!.startCorrection, 'recalculation never deletes the correction');
      assert.deepEqual(await boardEntries(ctx, KEY_B_F), before);
      assert.equal((await ctx.segments!.loadStartCorrection('walk')).state, 'applied');
      assert.ok(!(await boardEntries(ctx, KEY_A_B)).some((e) => e.id === 'walk'));

      if (kind === 'sqlite') {
        // "Restart": a brand-new workspace over the same database sees the same classification.
        const restarted = createSqliteWorkspace(ctx.sql!) as unknown as ReturnType<typeof createMemoryWorkspace>;
        assert.equal(attemptKind((await restarted.attempts.getAttempt('walk'))!), 'partial');
        assert.equal((await restarted.segments!.loadStartCorrection('walk')).state, 'applied');
        assert.equal((await restarted.workspace.loadJourney(POOL))!.summary.pbAttemptId, 'slow');
      }
    });

    it('config changes make the evidence unavailable: excluded from every board, never silently full', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await derive(ctx, 'slow', 'walk');
      await ctx.segments!.applyStartCorrection('walk', B);

      const expectUnavailable = async (reason: RegExp) => {
        const panel = await ctx.segments!.loadStartCorrection('walk');
        assert.equal(panel.state, 'unavailable');
        assert.ok(panel.state === 'unavailable');
        assert.match(panel.message ?? '', reason);
        const journey = (await ctx.workspace.loadJourney(POOL))!;
        assert.equal(journey.summary.rankedAttemptCount, 1, 'never requalified as a full run');
        assert.equal(journey.summary.pbAttemptId, 'slow');
        const boards = (await ctx.segments!.loadSegmentBoards(POOL)).boards;
        assert.ok(boards.every((board) => board.entries.every((e) => e.attemptId !== 'walk')), 'on no board at all');
        const view = await ctx.segments!.loadAttemptSegments('walk');
        if (view.state === 'unconfigured') {
          // No checkpoints at all: the segments section is silent; the Competitive start panel carries the state.
          assert.equal(panel.state, 'unavailable');
        } else {
          assert.equal(view.correction!.state, 'unavailable');
          assert.match(view.message ?? '', /Correction evidence unavailable/);
        }
        assert.equal((await ctx.segments!.loadPotentialRecord('walk')).state, 'config_changed');
      };

      // A rename only makes results stale: unavailable until recalculated, then applied again.
      await ctx.segments!.saveCheckpoints(POOL, [{ ...checkpoint(B, 150), name: 'Junction' }]);
      await expectUnavailable(/not recalculated/i);
      assert.equal((await ctx.segmentRecalc!.start()).ok, true);
      assert.equal((await ctx.segmentRecalc!.run()).status, 'published');
      assert.equal((await ctx.segments!.loadStartCorrection('walk')).state, 'applied', 're-validated with the same evidence');
      assert.equal((await ctx.workspace.loadJourney(POOL))!.summary.rankedAttemptCount, 1);

      // Moving the checkpoint: the evidence can not be re-derived.
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 155)]);
      await expectUnavailable(/moved or resized/i);
      // Deleting it.
      await ctx.segments!.saveCheckpoints(POOL, []);
      await expectUnavailable(/no longer has competitive checkpoints/i);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint('other', 300)]);
      await expectUnavailable(/removed/i);

      // The user can still revert explicitly; nothing was lost.
      assert.equal((await ctx.segments!.revertStartCorrection('walk')).ok, true);
      assert.equal((await ctx.workspace.loadJourney(POOL))!.summary.rankedAttemptCount, 2);
    });

    it('#77 history re-timing keeps the correction and re-validates its evidence', async () => {
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await derive(ctx, 'slow', 'walk');
      await ctx.segments!.applyStartCorrection('walk', B);
      // Corrupt the stored official window so the #77 job has something to re-time.
      const stored = (await ctx.attempts.getAttempt('walk'))!;
      await ctx.attempts.saveAttempt({ ...stored, startedAtMs: stored.startedAtMs! + 2_000, finishedAtMs: stored.finishedAtMs! - 1_500 });
      assert.ok((await ctx.attempts.getAttempt('walk'))!.startCorrection, 'a stale save does not drop the correction');

      assert.equal((await ctx.recalc.start()).ok, true);
      await ctx.recalc.run();
      const retimed = (await ctx.attempts.getAttempt('walk'))!;
      assert.ok(retimed.startCorrection, 'the re-time keeps the correction');
      assert.notEqual(retimed.startedAtMs, stored.startedAtMs! + 2_000, 'the official window was re-timed');
      assert.ok(Math.abs(retimed.startedAtMs! - stored.startedAtMs!) < 1_000, 're-timed back to the engine start');
      // The derived rows of a re-timed run were dropped: unavailable (not full) until recalculated.
      const mid = await ctx.segments!.loadStartCorrection('walk');
      assert.equal(mid.state, 'unavailable');
      assert.equal((await ctx.workspace.loadJourney(POOL))!.summary.rankedAttemptCount, 1);
      assert.equal((await ctx.segmentRecalc!.start()).ok, true);
      assert.equal((await ctx.segmentRecalc!.run()).status, 'published');
      assert.equal((await ctx.segments!.loadStartCorrection('walk')).state, 'applied');
      assert.deepEqual((await boardEntries(ctx, KEY_A_B)).map((e) => e.id), ['slow']);
    });

    it('is part of backup export/import round trips and an old backup imports with no correction', async () => {
      if (kind !== 'sqlite') {
        return;
      }
      const ctx = await makeCtx(kind);
      await ctx.segments!.saveCheckpoints(POOL, [checkpoint(B, 150)]);
      await seedRun(ctx, 'slow', SLOW);
      await seedRun(ctx, 'walk', WALK_THEN_RIDE, { shift: DAY });
      await derive(ctx, 'slow', 'walk');
      await ctx.segments!.applyStartCorrection('walk', B);
      const exported = await exportBackup(ctx.sql!, { nowMs: T0 + 9 * DAY, appVersion: '0.1.0' });
      assert.equal(JSON.parse(exported.text).counts.attempt_start_corrections, 1);

      const target = createMemorySqlExecutor();
      await applyMigrations(target, T0);
      await restoreBackupPayload(target, parseBackup(exported.text).payload);
      const restored = createSqliteWorkspace(target) as unknown as ReturnType<typeof createMemoryWorkspace>;
      assert.equal((await restored.segments!.loadStartCorrection('walk')).state, 'applied');
      assert.equal((await restored.workspace.loadJourney(POOL))!.summary.pbAttemptId, 'slow');
      assert.deepEqual(
        (await restored.segments!.loadSegmentBoards(POOL)).boards.find((b) => b.key === KEY_A_B)!.entries.map((e) => e.attemptId),
        ['slow'],
      );
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Pure domain rules: ties, filters, evidence verdicts
// ---------------------------------------------------------------------------------------------

function row(attemptId: string, from: string | null, to: string | null, startedAtMs: number, durationMs: number, version = 1): AttemptSegmentResult {
  return {
    id: `${attemptId}:v${version}:${segmentKey(from, to)}`,
    attemptId,
    configVersion: version,
    derivationVersion: 1,
    fromCheckpointId: from,
    toCheckpointId: to,
    status: 'valid',
    unavailableReason: null,
    startedAtMs,
    endedAtMs: startedAtMs + durationMs,
    durationMs,
    derivedAtMs: T0,
  };
}

function correction(attemptId: string, crossingAtMs: number, overrides: Partial<AttemptStartCorrection> = {}): AttemptStartCorrection {
  const cp = checkpoint(B, 150);
  return {
    attemptId,
    checkpointId: B,
    checkpointName: 'B',
    checkpointLatitude: cp.center.latitude,
    checkpointLongitude: cp.center.longitude,
    checkpointRadiusMeters: cp.radiusMeters,
    configVersion: 1,
    derivationVersion: 1,
    crossingAtMs,
    createdAtMs: T0,
    ...overrides,
  };
}

describe('start correction domain rules (#81)', () => {
  const cfg = makeConfig([checkpoint(B, 150), checkpoint(D, 300)]);

  it('ties on a board break by the earlier COMPETITIVE start, then arming and id; ranks stay ordinal', () => {
    const a = fullAttempt({ id: 'a-run', startedAtMs: T0 + 1000, armedAtMs: T0, startedUtcOffsetMinutes: 0 });
    // Observed start is much EARLIER than a-run's, but its competitive start (the crossing) is LATER.
    const b = fullAttempt({
      id: 'b-run',
      startedAtMs: T0 - 500_000,
      armedAtMs: T0 - 501_000,
      startedUtcOffsetMinutes: 0,
      startCorrection: correction('b-run', T0 + 50_000),
    });
    const results = [
      row('a-run', B, null, T0 + 40_000, 30_000),
      row('b-run', B, null, T0 + 50_000, 30_000),
      row('b-run', null, B, T0 - 500_000, 10_000),
      row('b-run', B, null, T0 + 50_000, 30_000, 1),
    ].filter((r, i, all) => all.findIndex((o) => o.id === r.id) === i);
    // Add the verifying suffix row for b-run (key B>F) — present above — and a prefix row that must be ignored.
    const boards = buildSegmentBoards({ config: cfg, originName: 'A', destinationName: 'C', results, attempts: [a, b] });
    const suffix = boards.find((board) => board.key === KEY_B_F)!;
    assert.deepEqual(suffix.entries.map((e) => [e.attemptId, e.rank, e.tiedWithPb, e.attemptKind]), [
      ['a-run', 1, true, 'full'],
      ['b-run', 2, true, 'corrected'],
    ]);
    assert.equal(suffix.pb!.attemptId, 'a-run');
    assert.equal(boards.find((board) => board.key === KEY_A_B)!.entries.length, 0, 'the walking prefix is on no board');
  });

  it('weekday/time filters use the corrected start, not the recorded one', () => {
    const recordedAt = Date.UTC(2023, 10, 13, 6, 59, 50); // Monday 06:59:50 UTC
    const crossingAt = Date.UTC(2023, 10, 13, 7, 2, 0); // 07:02
    const attempt = fullAttempt({
      id: 'walker',
      startedAtMs: recordedAt,
      armedAtMs: recordedAt - 1000,
      finishedAtMs: crossingAt + 60_000,
      startedUtcOffsetMinutes: 0,
      startCorrection: correction('walker', crossingAt),
    });
    const results = [row('walker', B, null, crossingAt, 60_000)];
    const inHour = (hourBucket: number) =>
      buildSegmentBoards({ config: cfg, originName: 'A', destinationName: 'C', results, attempts: [attempt], filter: { hourBucket } })
        .find((board) => board.key === KEY_B_F)!.entries.length;
    assert.equal(inHour(7), 1, 'counts in the 07:00 bucket of the corrected start');
    assert.equal(inHour(6), 0, 'not in the recorded 06:00 bucket');
  });

  it('verifies evidence against the current configuration and rows, never optimistically', () => {
    const base = correction('x', T0 + 10_000);
    const rows = [row('x', B, null, T0 + 10_000, 20_000)];
    assert.deepEqual(verifyStartCorrection(base, cfg, rows), { state: 'applied', checkpointIndex: 0 });
    assert.deepEqual(verifyStartCorrection(base, null, rows), { state: 'unavailable', reason: 'no_configuration' });
    assert.deepEqual(verifyStartCorrection(base, makeConfig([]), rows), { state: 'unavailable', reason: 'no_configuration' });
    assert.deepEqual(verifyStartCorrection({ ...base, checkpointId: 'zz' }, cfg, rows), { state: 'unavailable', reason: 'checkpoint_removed' });
    assert.deepEqual(verifyStartCorrection({ ...base, checkpointRadiusMeters: 99 }, cfg, rows), { state: 'unavailable', reason: 'checkpoint_changed' });
    assert.deepEqual(verifyStartCorrection(base, cfg, []), { state: 'unavailable', reason: 'not_recalculated' });
    assert.deepEqual(verifyStartCorrection(base, cfg, [row('x', B, null, T0 + 10_000, 20_000, 2)]), { state: 'unavailable', reason: 'not_recalculated' }, 'rows of another version do not count');
    assert.deepEqual(verifyStartCorrection(base, cfg, [row('x', B, null, T0 + 11_000, 19_000)]), { state: 'unavailable', reason: 'evidence_changed' });
    assert.deepEqual(
      verifyStartCorrection(base, cfg, [{ ...rows[0]!, status: 'unavailable', unavailableReason: 'gap_too_large', startedAtMs: null, endedAtMs: null, durationMs: null }]),
      { state: 'unavailable', reason: 'evidence_changed' },
    );
    const second = makeConfig([checkpoint(B, 150), checkpoint(D, 300)]);
    const verdict = verifyStartCorrection({ ...base, checkpointId: D, checkpointLatitude: second.checkpoints[1]!.center.latitude, checkpointLongitude: second.checkpoints[1]!.center.longitude, checkpointRadiusMeters: 20 }, second, [row('x', D, null, T0 + 10_000, 20_000)]);
    assert.equal(verdict.state, 'applied');
    assert.equal(correctionAllowsResult(verdict, second, { fromCheckpointId: B }), false);
    assert.equal(correctionAllowsResult(verdict, second, { fromCheckpointId: D }), true);
    assert.equal(correctionAllowsResult(verdict, second, { fromCheckpointId: null }), false);
  });

  it('offers nothing for an already corrected run, a stored partial, or a non-derived result', () => {
    const attempt = fullAttempt({ id: 'x' });
    const derivation = { attemptId: 'x', configVersion: 1, derivationVersion: 1, status: 'not_eligible' as const, notEligibleReason: 'not_valid' as const, boundaries: [], segments: [] };
    assert.deepEqual(buildStartCorrectionOptions({ attempt, config: cfg, derivation, originName: 'A', destinationName: 'C' }), []);
    const derived = { ...derivation, status: 'derived' as const, notEligibleReason: null };
    assert.deepEqual(buildStartCorrectionOptions({ attempt: { ...attempt, startCorrection: correction('x', T0) }, config: cfg, derivation: derived, originName: 'A', destinationName: 'C' }), []);
    assert.deepEqual(buildStartCorrectionOptions({ attempt: { ...attempt, kind: 'partial' }, config: cfg, derivation: derived, originName: 'A', destinationName: 'C' }), []);
    assert.deepEqual(buildStartCorrectionOptions({ attempt, config: { ...cfg, version: 9 }, derivation: derived, originName: 'A', destinationName: 'C' }), [], 'a derivation of another version is never trusted');
  });
});
