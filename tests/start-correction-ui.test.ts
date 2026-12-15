import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { StartCorrectionOption } from '../src/domain/start-correction';
import {
  partialRunRows,
  sourceLabel,
  startCorrectionConfirmMessage,
  startCorrectionOptionSummary,
  START_CORRECTION_ACTION_LABEL,
  START_CORRECTION_REVERT_LABEL,
} from '../src/product/competitive-segments-view';
import { fullAttempt, T0 } from './helpers/segments';

const read = (path: string) => readFileSync(path, 'utf8');
const panel = read('src/ui/StartCorrectionPanel.tsx');
const result = read('src/ui/ResultScreen.tsx');
const app = read('src/ui/AppRoot.tsx');
const history = read('src/ui/HistoryScreen.tsx');

const OPTION: StartCorrectionOption = {
  checkpointId: 'b',
  checkpointName: 'Junction',
  checkpointIndex: 0,
  crossingAtMs: T0,
  suffixDurationMs: 95_000,
  boards: [{ key: 'C:b>F', label: 'Junction → Home' }],
  leavesBoards: [
    { key: 'full-route', label: 'Work → Home (full route)' },
    { key: 'S>C:b', label: 'Work → Junction' },
  ],
};
const fmt = (ms: number) => `${Math.round(ms / 1000)}s`;

describe('start correction view model (#81)', () => {
  it('the confirmation explains the excluded prefix, the boards it leaves and joins, and that it is reversible', () => {
    const message = startCorrectionConfirmMessage(OPTION, 'Work', fmt);
    assert.match(message, /walking prefix is excluded/);
    assert.match(message, /Work → Junction/);
    assert.match(message, /no longer count on the full-route board/);
    assert.match(message, /boards of segments before Junction/);
    assert.match(message, /Junction → Home/);
    assert.match(message, /95s/);
    assert.match(message, /revert at any time/);
    assert.match(startCorrectionOptionSummary(OPTION, fmt), /95s · counts on Junction → Home/);
  });

  it('labels the action and the corrected source clearly', () => {
    assert.equal(START_CORRECTION_ACTION_LABEL, 'Change competitive start');
    assert.equal(START_CORRECTION_REVERT_LABEL, 'Revert to original start');
    assert.equal(sourceLabel('corrected'), 'CORRECTED START');
    assert.equal(sourceLabel('full'), 'FULL RUN');
  });

  it('history rows show the corrected competitive time next to the preserved recorded time', () => {
    const corrected = fullAttempt({
      id: 'x',
      startedAtMs: T0,
      finishedAtMs: T0 + 100_000,
      startCorrection: {
        attemptId: 'x',
        checkpointId: 'b',
        checkpointName: 'Junction',
        checkpointLatitude: 1,
        checkpointLongitude: 1,
        checkpointRadiusMeters: 20,
        configVersion: 1,
        derivationVersion: 1,
        crossingAtMs: T0 + 40_000,
        createdAtMs: T0,
      },
    });
    const [row] = partialRunRows([corrected, fullAttempt({ id: 'plain' })], () => 'Junction');
    assert.equal(partialRunRows([fullAttempt({ id: 'plain' })], () => null).length, 0, 'a normal run is never listed as partial');
    assert.deepEqual(
      [row!.attemptId, row!.label, row!.corrected, row!.officialTimeMs, row!.recordedTimeMs],
      ['x', 'CORRECTED START', true, 60_000, 100_000],
    );
  });
});

describe('start correction UI wiring (#81)', () => {
  it('the results screen shows the action only for completed runs and only when the feature is wired', () => {
    assert.match(result, /<StartCorrectionPanel/);
    assert.match(result, /segments && onApplyStartCorrection && onRevertStartCorrection && completed/);
    assert.match(result, /key=\{`correction-\$\{attempt\.id\}-/);
    assert.match(result, /onApplyStartCorrection\?: \(attemptId: string, checkpointId: string\) => void;/);
  });

  it('both the just-finished result and attempt details host the same handlers, so a missed action can be fixed later', () => {
    // One ResultFlow hosts both the just-finished result and the history detail (redesign 2.0 stage 2).
    const start = app.indexOf("(screen.kind === 'attempt-result' || screen.kind === 'attempt-detail') && attemptResult");
    assert.ok(start >= 0);
    const block = app.slice(start, app.indexOf("screen.kind === 'history'", start));
    assert.match(block, /onApplyStartCorrection=\{onApplyStartCorrection\}/);
    assert.match(block, /onRevertStartCorrection=\{onRevertStartCorrection\}/);
    assert.match(block, /doneLabel=\{screen\.kind === 'attempt-detail' \? 'BACK' : 'DONE'\}/);
  });

  it('the panel renders nothing unless a correction is possible or applied, and loads asynchronously', () => {
    assert.match(panel, /\.loadStartCorrection\(attempt\.id\)/);
    assert.match(panel, /useEffect\(/);
    assert.match(panel, /if \(!view \|\| view\.state === 'hidden'\) \{\s*return null;/);
    assert.match(panel, /label=\{START_CORRECTION_ACTION_LABEL\}/);
    assert.match(panel, /label=\{START_CORRECTION_REVERT_LABEL\}/);
  });

  it('a failed load renders a retry card instead of nothing, and a corrected run keeps its Revert action', () => {
    const failure = panel.slice(panel.indexOf('if (failed) {'), panel.indexOf('if (!view || view.state'));
    assert.ok(failure.length > 0, 'failure branch comes before the hidden/loading early return');
    assert.match(failure, /accessibilityLabel="Competitive start"/);
    assert.match(failure, /tone="caution"/);
    assert.match(failure, /Couldn't load the competitive start details\./);
    assert.match(failure, /label="Retry" onPress=\{retry\}/);
    assert.match(failure, /attempt\.startCorrection != null/);
    assert.match(failure, /label=\{START_CORRECTION_REVERT_LABEL\} onPress=\{confirmRevert\} disabled=\{busy\}/);
    assert.doesNotMatch(failure, /onApply|confirmApply/, 'a failed load offers no apply options');
    // The Retry re-runs the load: it clears the failure and bumps a dependency of the load effect.
    assert.match(panel, /const retry = \(\) => \{\s*setFailed\(false\);\s*setRetryCount\(\(count\) => count \+ 1\);/);
    assert.match(panel, /\}, \[service, attempt\.id, correctionKey, retryCount\]\);/);
    // Revert's confirmation is declared before the early returns, so the failure branch can use it.
    assert.ok(panel.indexOf('const confirmRevert') < panel.indexOf('if (failed) {'));
    assert.match(panel, /Alert\.alert\(START_CORRECTION_REVERT_LABEL, START_CORRECTION_REVERT_MESSAGE/);
  });

  it('applying asks for confirmation first, and the default path needs no extra step', () => {
    assert.match(panel, /Alert\.alert\(\s*`Start from \$\{option\.checkpointName\}\?`/);
    assert.match(panel, /startCorrectionConfirmMessage\(option, originName, formatElapsed\)/);
    assert.match(panel, /onPress: \(\) => onApply\(attempt\.id, option\.checkpointId\)/);
    assert.match(panel, /Alert\.alert\(START_CORRECTION_REVERT_LABEL, START_CORRECTION_REVERT_MESSAGE/);
    // Options are only rendered after the visible action is pressed; nothing is applied on mount.
    assert.match(panel, /open && !view\.blockReason/);
    const effect = panel.slice(panel.indexOf('useEffect('), panel.indexOf('}, [service, attempt.id, correctionKey, retryCount]'));
    assert.doesNotMatch(effect, /onApply|onRevert/);
  });

  it('interlock reasons disable the controls and are shown', () => {
    assert.match(panel, /busy \|\| view\.blockReason != null/);
    assert.match(panel, /view\.blockReason \? <Text style=\{blockStyle\}>\{view\.blockReason\}<\/Text> : null/);
  });

  it('shows the unavailable evidence state with a revert, never a silent full classification', () => {
    assert.match(panel, /Correction evidence unavailable\./);
    assert.match(panel, /view\.state === 'unavailable'/);
  });

  it('the app reloads the result immediately through the service and keeps the screen it was on', () => {
    const handler = app.slice(app.indexOf('const changeStartCorrection'), app.indexOf('const retryPathAnalytics'));
    assert.match(handler, /service\.applyStartCorrection\(attemptId, checkpointId\)/);
    assert.match(handler, /service\.revertStartCorrection\(attemptId\)/);
    assert.match(handler, /await showAttemptResult\(/);
    assert.match(handler, /kind: 'attempt-detail'/);
    assert.match(handler, /await refreshHome\(\)/);
    assert.match(handler, /setError\(result\.reason\)/);
  });

  it('no-checkpoint journeys are unchanged: the panel only mounts with a segments service and renders nothing for hidden', () => {
    assert.match(result, /segments && onApplyStartCorrection/);
    assert.match(panel, /view\.state === 'hidden'/);
  });

  it('history shows the recorded time of a corrected run', () => {
    assert.match(history, /row\.corrected && row\.recordedTimeMs != null/);
  });

  it('keeps platform-specific code out of the correction domain', () => {
    const domain = read('src/domain/start-correction.ts');
    assert.doesNotMatch(domain, /expo-|react-native|android|ios/i);
  });
});
