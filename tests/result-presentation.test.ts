import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { Attempt } from '../src/domain/attempt';
import type { JourneyFocusAnalysis } from '../src/domain/journey-analysis';
import type { AttemptStartCorrection } from '../src/domain/start-correction';
import type { AttemptSegmentRow, AttemptSegmentsView } from '../src/product/competitive-segments-view';
import {
  COMPETITIVE_RESULT_PENDING_MESSAGE,
  COMPETITIVE_RESULT_UNAVAILABLE_MESSAGE,
  CORRECTION_PENDING_MESSAGE,
  CORRECTION_UNAVAILABLE_MESSAGE,
  COMPARISON_PENDING_MESSAGE,
  COMPARISON_UNAVAILABLE_MESSAGE,
  SEGMENT_RESULT_PENDING_MESSAGE,
  analysisHeaderSummary,
  competitiveSegmentRow,
  selectResultPresentation,
  spokenDuration,
  type ResultPresentationInput,
} from '../src/ui/result-presentation';
import { fullAttempt, partialAttempt, T0 } from './helpers/segments';

// Synthetic fixtures only: Work -> Home, 440 s full run (07:20), checkpoint "Junction".
const FULL = fullAttempt({ id: 'a1', startedAtMs: T0, finishedAtMs: T0 + 440_000 });

function journey(overrides: Partial<JourneyFocusAnalysis> = {}): JourneyFocusAnalysis {
  return {
    summary: {
      originPlaceId: 'a',
      destinationPlaceId: 'c',
      originName: 'Work',
      destinationName: 'Home',
      title: 'Work → Home',
      transportationMode: 'scooter',
      rankedAttemptCount: 28,
      pbAttemptId: 'a1',
      pbTimeMs: 440_000,
      lastAttemptId: 'a1',
      lastTimeMs: 440_000,
      lastFinishedAtMs: T0 + 440_000,
    },
    officialTimeMs: 440_000,
    rank: 1,
    isPb: true,
    previousAttemptId: 'a0',
    previousTimeMs: 470_000,
    deltaVsPreviousMs: -30_000,
    pbBeforeThisTimeMs: 464_000,
    deltaVsPbMs: -24_000,
    comparisonAttemptId: 'a0',
    resultExplanation: {} as JourneyFocusAnalysis['resultExplanation'],
    pathAnalytics: null,
    pathUnavailable: false,
    ...overrides,
  };
}

function correction(overrides: Partial<AttemptStartCorrection> = {}): AttemptStartCorrection {
  return {
    attemptId: 'a1',
    checkpointId: 'j',
    checkpointName: 'Junction',
    checkpointLatitude: 1,
    checkpointLongitude: 1,
    checkpointRadiusMeters: 20,
    configVersion: 1,
    derivationVersion: 1,
    crossingAtMs: T0 + 100_000,
    createdAtMs: T0,
    ...overrides,
  };
}

function row(overrides: Partial<AttemptSegmentRow> = {}): AttemptSegmentRow {
  return {
    key: 'C:j>F',
    label: 'Junction → Home',
    status: 'valid',
    durationMs: 342_000,
    startedAtMs: T0 + 100_000,
    endedAtMs: T0 + 442_000,
    reason: null,
    rank: 2,
    eligibleCount: 5,
    pbMs: 330_000,
    pbStatus: null,
    ...overrides,
  };
}

function segmentsView(overrides: Partial<AttemptSegmentsView> = {}): AttemptSegmentsView {
  return {
    state: 'ready',
    message: null,
    attemptKind: 'partial',
    startCheckpointName: 'Junction',
    correction: null,
    rows: [row()],
    ...overrides,
  };
}

function input(attempt: Attempt, overrides: Partial<ResultPresentationInput> = {}): ResultPresentationInput {
  return {
    attempt,
    title: 'Work → Home',
    originName: 'Work',
    destinationName: 'Home',
    journey: null,
    segments: null,
    ...overrides,
  };
}

const CHECKPOINT_PARTIAL = partialAttempt('j', T0 + 100_000, T0 + 442_000, { id: 'p1' });
const CORRECTED = fullAttempt({
  id: 'a1',
  startedAtMs: T0,
  finishedAtMs: T0 + 442_000,
  startCorrection: correction(),
});

describe('result presentation: full route', () => {
  it('genuine PB: large official time, trophy, delta vs previous PB, rank, share eligible', () => {
    const p = selectResultPresentation(input(FULL, { journey: journey() }));
    assert.equal(p.mode, 'full');
    assert.deepEqual(p.status, { tone: 'success', label: 'Completed' });
    assert.equal(p.scopeLabel, null, 'a plain full run needs no full/partial label');
    assert.equal(p.routeName, 'Work → Home');
    assert.equal(p.hero.state, 'time');
    assert.equal(p.hero.state === 'time' ? p.hero.text : null, '7:20');
    assert.equal(p.hero.state === 'time' ? p.hero.caption : null, 'Official time');
    assert.equal(p.record.kind, 'personal_best');
    assert.equal(p.record.trophy, true);
    assert.equal(p.record.comparison, '0:24 faster than previous PB');
    assert.equal(p.record.rankText, 'Rank 1 of 28');
    assert.deepEqual(p.share, { shareable: true, reason: null });
  });

  it('non-PB: neutral comparison, no trophy and no celebration', () => {
    const p = selectResultPresentation(
      input(FULL, { journey: journey({ isPb: false, rank: 7, deltaVsPbMs: 12_000, deltaVsPreviousMs: 5_000 }) }),
    );
    assert.equal(p.record.kind, 'not_pb');
    assert.equal(p.record.trophy, false);
    assert.equal(p.record.headline, null);
    assert.equal(p.record.comparison, '+0:12 vs PB');
    assert.equal(p.record.comparisonTone, 'neutral');
    assert.equal(p.record.rankText, 'Rank 7 of 28');
    assert.equal(p.record.previousText, '+0:05 vs previous run');
  });

  it('first attempt: first-run text only, no PB delta, no trophy', () => {
    const p = selectResultPresentation(
      input(FULL, {
        journey: journey({
          pbBeforeThisTimeMs: null,
          deltaVsPbMs: null,
          deltaVsPreviousMs: null,
          previousTimeMs: null,
          previousAttemptId: null,
          summary: { ...journey().summary, rankedAttemptCount: 1 },
        }),
      }),
    );
    assert.equal(p.record.kind, 'first_run');
    assert.equal(p.record.trophy, false);
    assert.equal(p.record.comparison, null);
    assert.equal(p.hero.state, 'time');
  });

  it('unranked: no rank, no delta, says so', () => {
    const p = selectResultPresentation(
      input(FULL, { journey: journey({ isPb: false, rank: null, deltaVsPbMs: null, deltaVsPreviousMs: null }) }),
    );
    assert.equal(p.record.kind, 'unranked');
    assert.equal(p.record.rankText, null);
    assert.equal(p.record.comparison, null);
    assert.equal(p.record.statusLine, 'Unranked');
  });

  it('analysis pending: the official time is shown immediately from the attempt, comparison says loading, share absent', () => {
    const p = selectResultPresentation(input(FULL, { journey: null, pathAnalyticsPending: true }));
    assert.equal(p.hero.state === 'time' ? p.hero.text : null, '7:20');
    assert.equal(p.record.kind, 'pending');
    assert.equal(p.record.statusLine, COMPARISON_PENDING_MESSAGE);
    assert.equal(p.record.trophy, false);
    assert.equal(p.record.rankText, null);
    assert.deepEqual(p.share, { shareable: false, reason: 'analysis_pending' });
  });

  it('path analytics states never reach the primary result presentation (they live on the Analysis screen)', () => {
    const errored = selectResultPresentation(input(FULL, { journey: journey() }));
    assert.equal('analysisStatus' in errored, false);
    assert.equal(errored.hero.state, 'time');
    const unavailable = selectResultPresentation(input(FULL, { journey: journey({ pathUnavailable: true }) }));
    assert.equal(unavailable.record.kind, 'personal_best');
    assert.equal(unavailable.status.label, 'Completed');
  });

  it('prefers the journey official time but falls back to the attempt (no journey yet)', () => {
    const withJourney = selectResultPresentation(input(FULL, { journey: journey({ officialTimeMs: 441_000 }) }));
    assert.equal(withJourney.hero.state === 'time' ? withJourney.hero.ms : null, 441_000);
    const without = selectResultPresentation(input(FULL));
    assert.equal(without.hero.state === 'time' ? without.hero.ms : null, 440_000);
  });

  it('a long time keeps its hours and exposes a spoken form', () => {
    const long = fullAttempt({ startedAtMs: T0, finishedAtMs: T0 + 4_041_000 });
    const p = selectResultPresentation(input(long, { journey: journey({ officialTimeMs: 4_041_000 }) }));
    assert.equal(p.hero.state === 'time' ? p.hero.text : null, '1:07:21');
    assert.equal(spokenDuration(4_041_000), '1 hour 7 minutes 21 seconds');
    assert.equal(spokenDuration(61_000), '1 minute 1 second');
  });
});

describe('result presentation: partial and corrected', () => {
  it('checkpoint start: hero is the measured segment time, labeled partial, never full-route PB or rank', () => {
    const p = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, {
        // A journey headline must be ignored for a partial: it is never a full-route result.
        journey: journey(),
        segments: segmentsView({ rows: [row({ pbStatus: null })] }),
      }),
    );
    assert.equal(p.mode, 'partial');
    assert.equal(p.scopeLabel, 'Partial run');
    assert.equal(p.routeName, 'Junction → Home');
    assert.equal(p.hero.state === 'time' ? p.hero.ms : null, 342_000);
    assert.equal(p.hero.state === 'time' ? p.hero.text : null, '5:42');
    assert.equal(p.hero.state === 'time' ? p.hero.caption : null, 'Partial time');
    assert.equal(p.record.kind, 'segment_other');
    assert.equal(p.record.trophy, false);
    assert.equal(p.record.comparison, 'Segment best 5:30');
    assert.equal(p.record.rankText, 'Segment rank 2 of 5');
    assert.doesNotMatch(JSON.stringify(p.record), /Rank 1 of 28|Personal best|vs PB/);
    assert.equal(p.provenanceSummary, 'Started at Junction');
    assert.deepEqual(p.share, { shareable: true, reason: null });
  });

  it('partial genuine segment PB gets the trophy only when the canonical row says new_pb', () => {
    const pb = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, { segments: segmentsView({ rows: [row({ pbStatus: 'new_pb', rank: 1 })] }) }),
    );
    assert.equal(pb.record.kind, 'segment_pb');
    assert.equal(pb.record.trophy, true);
    assert.equal(pb.record.headline, 'Segment PB');
    const first = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, { segments: segmentsView({ rows: [row({ pbStatus: 'first_result', rank: 1, eligibleCount: 1 })] }) }),
    );
    assert.equal(first.record.kind, 'segment_first');
    assert.equal(first.record.trophy, false);
    assert.equal(first.record.rankText, null, 'a rank among a single run is not shown');
    const ties = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, { segments: segmentsView({ rows: [row({ pbStatus: 'ties_pb' })] }) }),
    );
    assert.equal(ties.record.kind, 'segment_ties');
    assert.equal(ties.record.trophy, false);
  });

  it('partial while segments load: the measured time shows, the record says loading, share waits', () => {
    const p = selectResultPresentation(input(CHECKPOINT_PARTIAL));
    assert.equal(p.hero.state === 'time' ? p.hero.ms : null, 342_000);
    assert.equal(p.record.kind, 'pending');
    assert.equal(p.record.statusLine, SEGMENT_RESULT_PENDING_MESSAGE);
    assert.equal(p.share.reason, 'analysis_pending');
  });

  it('partial with stale segments: no segment record is claimed, the existing message is shown', () => {
    const stale = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, {
        segments: segmentsView({ state: 'stale', rows: [], message: 'Segment times for this run are out of date.' }),
      }),
    );
    assert.equal(stale.record.kind, 'unavailable');
    assert.equal(stale.record.statusLine, 'Segment times for this run are out of date.');
    assert.equal(stale.hero.state, 'time', 'the official partial time is unaffected by stale segment rows');
    assert.equal(stale.record.trophy, false);
  });

  it('partial on a journey with no checkpoint config: time stays, ranking unavailable', () => {
    const p = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, { segments: segmentsView({ state: 'unconfigured', rows: [], startCheckpointName: null }) }),
    );
    assert.equal(p.hero.state, 'time');
    assert.equal(p.record.kind, 'unavailable');
    assert.equal(p.routeName, 'Work → Home', 'falls back to the title when the checkpoint name is unknown');
  });

  it('corrected: hero is the effective competitive time, recorded full time only in provenance', () => {
    const p = selectResultPresentation(
      input(CORRECTED, {
        journey: null,
        segments: segmentsView({
          attemptKind: 'partial',
          correction: {
            checkpointName: 'Junction',
            competitiveMs: 342_000,
            recordedMs: 442_000,
            state: 'applied',
            unavailableMessage: null,
          },
          rows: [row({ pbStatus: 'new_pb', rank: 1 })],
        }),
      }),
    );
    assert.equal(p.mode, 'corrected');
    assert.equal(p.scopeLabel, 'Corrected start');
    assert.equal(p.hero.state === 'time' ? p.hero.ms : null, 342_000);
    assert.equal(p.hero.state === 'time' ? p.hero.caption : null, 'Corrected time');
    assert.notEqual(p.hero.state === 'time' ? p.hero.text : null, '7:22', 'never the original full duration');
    assert.equal(p.provenanceSummary, 'Corrected from Junction');
    assert.ok(p.provenanceDetails.some((line) => line.includes('Recorded full run: 7:22')));
    assert.equal(p.record.kind, 'segment_pb');
    assert.deepEqual(p.share, { shareable: true, reason: null });
  });

  it('corrected while its evidence loads: no time claim yet (pending), no share', () => {
    const p = selectResultPresentation(input(CORRECTED));
    assert.equal(p.hero.state, 'pending');
    assert.equal(p.hero.state === 'pending' ? p.hero.message : null, CORRECTION_PENDING_MESSAGE);
    assert.equal(p.record.kind, 'pending');
    assert.equal(p.share.shareable, false);
  });

  it('corrected whose evidence is unavailable or failed to load: no time, no rank, revert stays an action elsewhere', () => {
    const unavailable = selectResultPresentation(
      input(CORRECTED, {
        segments: segmentsView({
          rows: [],
          correction: {
            checkpointName: 'Junction',
            competitiveMs: 342_000,
            recordedMs: 442_000,
            state: 'unavailable',
            unavailableMessage: 'Correction evidence unavailable. The checkpoint was removed.',
          },
        }),
      }),
    );
    assert.equal(unavailable.hero.state, 'none');
    assert.equal(
      unavailable.hero.state === 'none' ? unavailable.hero.message : null,
      'Correction evidence unavailable. The checkpoint was removed.',
    );
    assert.equal(unavailable.record.kind, 'unavailable');
    assert.equal(unavailable.share.reason, 'correction_evidence_unavailable');

    const failed = selectResultPresentation(input(CORRECTED, { segmentsFailed: true }));
    assert.equal(failed.hero.state, 'none');
    assert.equal(failed.hero.state === 'none' ? failed.hero.message : null, CORRECTION_UNAVAILABLE_MESSAGE);

    // Configuration removed entirely: the view has no correction summary at all.
    const unconfigured = selectResultPresentation(
      input(CORRECTED, { segments: segmentsView({ state: 'unconfigured', rows: [], correction: null }) }),
    );
    assert.equal(unconfigured.hero.state, 'none');
  });

  it('apply then revert refreshes hero, record, scope and share (presentation of the refreshed attempt)', () => {
    const view = segmentsView({
      correction: { checkpointName: 'Junction', competitiveMs: 342_000, recordedMs: 440_000, state: 'applied', unavailableMessage: null },
    });
    const before = selectResultPresentation(input(FULL, { journey: journey() }));
    const afterApply = selectResultPresentation(
      input({ ...FULL, startCorrection: correction({ attemptId: 'a1' }), finishedAtMs: T0 + 442_000 }, { journey: null, segments: view }),
    );
    const afterRevert = selectResultPresentation(input(FULL, { journey: journey() }));

    assert.equal(before.mode, 'full');
    assert.equal(before.hero.state === 'time' ? before.hero.ms : null, 440_000);
    assert.equal(before.record.kind, 'personal_best');

    assert.equal(afterApply.mode, 'corrected');
    assert.equal(afterApply.hero.state === 'time' ? afterApply.hero.ms : null, 342_000);
    assert.equal(afterApply.record.trophy, false, 'no trophy unless the canonical segment row says new_pb');
    assert.notEqual(afterApply.record.kind, 'personal_best', 'a corrected run is never a full-route PB');
    assert.equal(afterApply.record.rankText?.startsWith('Rank '), false, 'no full-route rank on a corrected run');

    assert.deepEqual(afterRevert, before);
  });

  it('competitiveSegmentRow finds the row ending at the finish for the start checkpoint only', () => {
    const view = segmentsView({
      rows: [row({ key: 'S>C:j', label: 'Work → Junction' }), row({ key: 'C:j>F' })],
    });
    assert.equal(competitiveSegmentRow(CHECKPOINT_PARTIAL, view)?.key, 'C:j>F');
    assert.equal(competitiveSegmentRow(CORRECTED, view)?.key, 'C:j>F');
    assert.equal(competitiveSegmentRow(FULL, view), null);
    assert.equal(competitiveSegmentRow(CHECKPOINT_PARTIAL, null), null);
  });

  it('no-checkpoint journey (full run): nothing about segments leaks into the full result', () => {
    const p = selectResultPresentation(
      input(FULL, { journey: journey(), segments: segmentsView({ state: 'unconfigured', rows: [], attemptKind: 'full' }) }),
    );
    assert.equal(p.mode, 'full');
    assert.equal(p.record.kind, 'personal_best');
    assert.deepEqual(p.provenanceDetails, []);
    assert.equal(p.provenanceSummary, null);
  });
});

describe('result presentation: incomplete and ineligible', () => {
  it('DNF: honest state, no time, no rank/PB, no share, hide offered', () => {
    const dnf = fullAttempt({ lifecycle: 'ended', validity: 'unranked', finishedAtMs: null });
    const p = selectResultPresentation(input(dnf, { journey: journey() }));
    assert.equal(p.mode, 'incomplete');
    assert.deepEqual(p.status, { tone: 'danger', label: 'Did not finish' });
    assert.equal(p.hero.state, 'none');
    assert.equal(p.record.kind, 'none');
    assert.equal(p.record.rankText, null);
    assert.equal(p.incompleteMessage, 'DID NOT FINISH — automatic finish was never recognized.');
    assert.equal(p.share.shareable, false);
    assert.equal(p.share.reason, 'not_completed');
    assert.equal(p.canHide, true);
    assert.equal(p.canRestore, false);
  });

  it('DNS: did-not-start copy; a debug label can refine it; hidden DNF offers restore', () => {
    const dns = fullAttempt({ lifecycle: 'ended', validity: 'unranked', startedAtMs: null, finishedAtMs: null });
    const p = selectResultPresentation(input(dns));
    assert.equal(p.status.label, 'Did not start');
    assert.equal(p.incompleteMessage, 'DID NOT START — automatic start was never recognized.');
    const hidden = selectResultPresentation(input({ ...dns, hiddenIncomplete: true }));
    assert.equal(hidden.canHide, false);
    assert.equal(hidden.canRestore, true);
    const refined = selectResultPresentation(input(dns, { incompleteLabelOverride: 'DID NOT FINISH' }));
    assert.equal(refined.status.label, 'Did not finish');
  });

  it('cancelled and abandoned are neutral / caution, never red failures, with no time', () => {
    const cancelled = selectResultPresentation(input(fullAttempt({ lifecycle: 'cancelled', finishedAtMs: null })));
    assert.deepEqual(cancelled.status, { tone: 'neutral', label: 'Cancelled' });
    assert.match(cancelled.incompleteMessage ?? '', /cancelled and is not an official run/);
    const abandoned = selectResultPresentation(input(fullAttempt({ lifecycle: 'abandoned', finishedAtMs: null })));
    assert.deepEqual(abandoned.status, { tone: 'caution', label: 'Interrupted' });
    assert.equal(abandoned.hero.state, 'none');
  });

  it('a partial DNF is labeled partial and never shown as a full-route DNF', () => {
    const attempt = partialAttempt('j', T0 + 100_000, T0 + 100_000, { lifecycle: 'ended', validity: 'unranked', finishedAtMs: null });
    const p = selectResultPresentation(input(attempt, { segments: segmentsView() }));
    assert.equal(p.mode, 'incomplete');
    assert.equal(p.status.label, 'Partial did not finish');
    assert.equal(p.scopeLabel, 'Partial run');
    assert.equal(p.share.shareable, false);
  });

  it('completed but pending validation: no time claim, no rank, no share', () => {
    const pending = fullAttempt({ validity: 'pending' });
    const p = selectResultPresentation(input(pending, { journey: journey() }));
    assert.deepEqual(p.status, { tone: 'caution', label: 'Result pending' });
    assert.equal(p.hero.state, 'none');
    assert.equal(p.record.kind, 'none');
    assert.equal(p.share.shareable, false);
    const unranked = selectResultPresentation(input(fullAttempt({ validity: 'unranked' })));
    assert.deepEqual(unranked.status, { tone: 'neutral', label: 'Not an official run' });
    assert.equal(unranked.hero.state, 'none');
  });

  it('completed run without saved places is not a competitive result: no hero, no share', () => {
    const p = selectResultPresentation(input(fullAttempt({ originPlaceId: null })));
    assert.equal(p.hero.state, 'none');
    assert.equal(p.share.reason, 'not_competitive');
  });

  it('missing finish time: time unavailable, never a made-up value', () => {
    const noFinish = fullAttempt({ finishedAtMs: null });
    const p = selectResultPresentation(input(noFinish));
    assert.equal(p.hero.state, 'none', 'a completed attempt without a finish is not competitive');
  });
});

describe('result presentation: share eligibility passthrough', () => {
  it('mirrors shareCardEligibility exactly for every state', () => {
    const cases: Array<[string, ResultPresentationInput]> = [
      ['full', input(FULL, { journey: journey() })],
      ['full pending', input(FULL)],
      ['partial', input(CHECKPOINT_PARTIAL, { segments: segmentsView() })],
      ['partial pending', input(CHECKPOINT_PARTIAL)],
      ['corrected', input(CORRECTED, { segments: segmentsView({ correction: { checkpointName: 'Junction', competitiveMs: 1, recordedMs: 2, state: 'applied', unavailableMessage: null } }) })],
      ['corrected unavailable', input(CORRECTED, { segments: segmentsView({ rows: [] }) })],
      ['dnf', input(fullAttempt({ lifecycle: 'ended', validity: 'unranked' }))],
    ];
    const expected = [true, false, true, false, true, false, false];
    cases.forEach(([name, value], index) => {
      assert.equal(selectResultPresentation(value).share.shareable, expected[index], name);
    });
  });
});

describe('result presentation: analysis header and wiring', () => {
  it('builds a compact one-line header', () => {
    assert.equal(
      analysisHeaderSummary(selectResultPresentation(input(FULL, { journey: journey() }))),
      'Work → Home · 7:20 · Personal best',
    );
    assert.equal(
      analysisHeaderSummary(selectResultPresentation(input(CHECKPOINT_PARTIAL, { segments: segmentsView() }))),
      'Junction → Home · 5:42 · Partial run',
    );
    assert.equal(
      analysisHeaderSummary(selectResultPresentation(input(fullAttempt({ lifecycle: 'ended', validity: 'unranked' })))),
      'Work → Home · Did not finish',
    );
  });

  it('the selector is pure presentation: no domain computation, storage or platform imports', () => {
    const source = readFileSync('src/ui/result-presentation.ts', 'utf8');
    assert.doesNotMatch(source, /react-native|expo-|sqlite|workspace|persistence|tracking\//);
    assert.doesNotMatch(source, /rankAttempts|computeRank|\.sort\(|reduce\(/);
  });
});

describe('result presentation: non-valid partials and never-loading sources (stage 6)', () => {
  it('a completed checkpoint partial that is not valid gets an honest status, no time, no record, no share', () => {
    for (const validity of ['pending', 'unranked'] as const) {
      const attempt = partialAttempt('j', T0 + 100_000, T0 + 442_000, { id: 'p2', validity });
      const p = selectResultPresentation(input(attempt, { segments: segmentsView({ rows: [row({ pbStatus: 'new_pb', rank: 1 })] }) }));
      assert.equal(p.mode, 'incomplete', validity);
      assert.notEqual(p.status.label, 'Completed', validity);
      assert.equal(p.status.label, validity === 'pending' ? 'Result pending' : 'Not an official run');
      assert.equal(p.scopeLabel, 'Partial run');
      assert.equal(p.hero.state, 'none');
      assert.equal(p.hero.state === 'none' ? p.hero.message : 'x', null, 'no official time claim');
      assert.equal(p.record.kind, 'none');
      assert.equal(p.record.trophy, false);
      assert.ok(p.incompleteMessage);
      assert.equal(p.share.shareable, false);
    }
  });

  it('a corrected full run that is not valid shows no corrected time either', () => {
    const attempt = fullAttempt({
      id: 'a1',
      startedAtMs: T0,
      finishedAtMs: T0 + 442_000,
      startCorrection: correction(),
      validity: 'unranked',
    });
    const p = selectResultPresentation(
      input(attempt, {
        segments: segmentsView({
          correction: { checkpointName: 'Junction', competitiveMs: 342_000, recordedMs: 442_000, state: 'applied', unavailableMessage: null },
        }),
      }),
    );
    assert.equal(p.mode, 'incomplete');
    assert.equal(p.scopeLabel, 'Corrected start');
    assert.equal(p.hero.state, 'none');
    assert.equal(p.record.kind, 'none');
  });

  it('a valid partial is unchanged (still Completed with the measured time)', () => {
    const p = selectResultPresentation(input(CHECKPOINT_PARTIAL, { segments: segmentsView() }));
    assert.equal(p.mode, 'partial');
    assert.equal(p.status.label, 'Completed');
    assert.equal(p.hero.state === 'time' ? p.hero.ms : null, 342_000);
  });

  it('full run: comparison says loading while the headline load is pending, unavailable once it settled without a journey', () => {
    const pending = selectResultPresentation(input(FULL, { journey: null }));
    assert.equal(pending.record.statusLine, COMPARISON_PENDING_MESSAGE);
    const settled = selectResultPresentation(input(FULL, { journey: null, journeySettled: true }));
    assert.equal(settled.record.kind, 'unavailable');
    assert.equal(settled.record.statusLine, COMPARISON_UNAVAILABLE_MESSAGE);
    assert.notEqual(settled.record.statusLine, COMPARISON_PENDING_MESSAGE);
    assert.equal(settled.hero.state, 'time', 'the official time never waits on the comparison');
  });

  it('partial without any segment source never loads forever: nothing claimed, time kept', () => {
    const p = selectResultPresentation(input(CHECKPOINT_PARTIAL, { segmentsAbsent: true }));
    assert.equal(p.hero.state, 'time');
    assert.equal(p.record.kind, 'unavailable');
    assert.equal(p.record.statusLine, null);
    assert.notEqual(p.record.statusLine, SEGMENT_RESULT_PENDING_MESSAGE);
  });

  it('corrected without any segment source fails closed instead of "Checking the corrected start…" forever', () => {
    const p = selectResultPresentation(input(CORRECTED, { segmentsAbsent: true }));
    assert.equal(p.hero.state, 'none');
    assert.equal(p.hero.state === 'none' ? p.hero.message : null, CORRECTION_UNAVAILABLE_MESSAGE);
    assert.equal(p.record.kind, 'unavailable');
  });
});

describe('result presentation: corrected evidence is not a competitive result until confirmed', () => {
  const unavailableView = (message: string) =>
    segmentsView({
      rows: [],
      correction: {
        checkpointName: 'Junction',
        competitiveMs: 342_000,
        recordedMs: 442_000,
        state: 'unavailable',
        unavailableMessage: message,
      },
    });
  const appliedView = (rows = [row({ pbStatus: 'new_pb', rank: 1 })]) =>
    segmentsView({
      rows,
      correction: { checkpointName: 'Junction', competitiveMs: 342_000, recordedMs: 442_000, state: 'applied', unavailableMessage: null },
    });
  const claimsMembership = (lines: string[]) => lines.some((line) => /counts on|Counted from/i.test(line));

  function assertNoCompetitiveClaim(p: ReturnType<typeof selectResultPresentation>) {
    assert.equal(p.mode, 'corrected');
    assert.equal(p.status.label, 'Recorded', 'a neutral recording badge, never the success Completed');
    assert.equal(p.status.tone, 'neutral');
    assert.notEqual(p.hero.state, 'time');
    assert.equal(p.record.trophy, false);
    assert.equal(p.record.headline, null);
    assert.equal(p.record.rankText, null);
    assert.equal(p.record.comparison, null);
    assert.equal(claimsMembership(p.provenanceDetails), false, 'no board-membership claim');
    assert.equal(p.provenanceSummary?.startsWith('Corrected from'), false);
    assert.equal(p.share.shareable, false);
  }

  it('pending: neutral Recorded badge, competitive result pending, recorded provenance kept', () => {
    const p = selectResultPresentation(input(CORRECTED));
    assertNoCompetitiveClaim(p);
    assert.equal(p.competitiveStatus, 'pending');
    assert.equal(p.record.statusLine, COMPETITIVE_RESULT_PENDING_MESSAGE);
    assert.ok(p.provenanceDetails.some((line) => line.includes('Recorded full run:') || line.includes('not counted on any board')));
  });

  it('evidence unavailable (stale config / removed or changed checkpoint): recorded, on no board, recorded time stays in provenance', () => {
    const p = selectResultPresentation(
      input(CORRECTED, { segments: unavailableView('Correction evidence unavailable. The checkpoint was removed.') }),
    );
    assertNoCompetitiveClaim(p);
    assert.equal(p.competitiveStatus, 'unavailable');
    assert.equal(p.record.statusLine, COMPETITIVE_RESULT_UNAVAILABLE_MESSAGE);
    assert.ok(p.provenanceDetails.some((line) => line.includes('Recorded full run: 7:22')));
    assert.ok(p.provenanceDetails.some((line) => /no board/.test(line) && /Revert/.test(line)));
    assert.equal(p.share.reason, 'correction_evidence_unavailable');
  });

  it('load failure and absent service fail closed the same way', () => {
    for (const extra of [{ segmentsFailed: true }, { segmentsAbsent: true }] as const) {
      const p = selectResultPresentation(input(CORRECTED, extra));
      assertNoCompetitiveClaim(p);
      assert.equal(p.competitiveStatus, 'unavailable');
      assert.equal(p.record.statusLine, COMPETITIVE_RESULT_UNAVAILABLE_MESSAGE);
    }
  });

  it('stale segment config on the view (unconfigured) never reads as completed or counted', () => {
    const p = selectResultPresentation(
      input(CORRECTED, { segments: segmentsView({ state: 'unconfigured', rows: [], correction: null }) }),
    );
    assertNoCompetitiveClaim(p);
  });

  it('recovery to valid: confirmed Completed badge, counted provenance, hero and share return', () => {
    const before = selectResultPresentation(input(CORRECTED, { segments: unavailableView('Correction evidence unavailable.') }));
    const after = selectResultPresentation(input(CORRECTED, { segments: appliedView() }));
    assert.equal(before.status.label, 'Recorded');
    assert.equal(after.status.label, 'Completed');
    assert.equal(after.status.tone, 'success');
    assert.equal(after.competitiveStatus, 'confirmed');
    assert.equal(after.hero.state, 'time');
    assert.equal(after.record.kind, 'segment_pb');
    assert.ok(after.provenanceDetails.some((line) => line.includes('counts on segment boards, not the full-route board')));
    assert.ok(after.provenanceDetails.some((line) => line.includes('Recorded full run: 7:22')));
    assert.deepEqual(after.share, { shareable: true, reason: null });
  });

  it('applied but segment rows not (yet) usable: time kept, still no board-membership claim', () => {
    const p = selectResultPresentation(input(CORRECTED, { segments: appliedView([]) }));
    assert.equal(p.hero.state, 'time');
    assert.equal(p.record.kind, 'unavailable');
    assert.equal(p.provenanceDetails.some((line) => /counts on segment boards/i.test(line)), false);
  });

  it('a plain checkpoint partial whose segment row is unusable no longer claims board membership', () => {
    const p = selectResultPresentation(
      input(CHECKPOINT_PARTIAL, { segments: segmentsView({ rows: [] }) }),
    );
    assert.equal(p.provenanceDetails.some((line) => /Counts on segment boards/i.test(line)), false);
  });
});
