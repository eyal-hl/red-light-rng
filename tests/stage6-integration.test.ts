import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { systemBackAction } from '../src/ui/system-back';

// Source-level wiring checks for redesign 2.0 stage 6 (polish + integration). There is no render
// harness in this project, so these assert the structural decisions the stage relies on.
const read = (file: string) => readFileSync(`src/ui/${file}`, 'utf8');
const app = read('AppRoot.tsx');
const flow = read('ResultFlow.tsx');
const resultScreen = read('ResultScreen.tsx');
const primitives = read('primitives.tsx');

describe('stage 6: last-attempt card opens history-detail context', () => {
  const start = app.indexOf('const openLastAttempt');
  const handler = app.slice(start, app.indexOf('const getStartPosition'));

  it('opens as attempt-detail returning to Start, never as the just-finished result path', () => {
    assert.match(handler, /kind: 'attempt-detail'/);
    assert.match(handler, /returnTo: 'home'/);
    assert.doesNotMatch(handler, /showAttemptResult\(attempt\);/);
  });

  it('detail context never derives segments or acknowledges (those are attempt-result only)', () => {
    assert.match(app, /deriveSegmentsIfMissing=\{screen\.kind === 'attempt-result'\}/);
    assert.match(app, /doneLabel=\{screen\.kind === 'attempt-detail' \? 'BACK' : 'DONE'\}/);
  });

  it('back from that detail returns to the Start tab; hide from it does not strand on a blank history', () => {
    const back = app.slice(app.indexOf('const onBackFromHistoryDetail'), app.indexOf('Result sub-views (redesign 2.0 stage 2)'));
    assert.match(back, /screen\.returnTo === 'home'[\s\S]*leaveToRoot\('home'\)/);
    assert.match(app, /navigation === 'history' && historyPool == null/);
  });

  it('hardware back for attempt-detail and its analysis sub-views is the unchanged history-detail policy', () => {
    assert.equal(systemBackAction('attempt-detail'), 'leaveAttemptDetailToHistory');
    assert.equal(systemBackAction('attempt-detail', 'analysis'), 'leaveAnalysisToResult');
    assert.equal(systemBackAction('attempt-result'), 'acknowledgeAttemptResult');
  });
});

describe('stage 6: result stays mounted under analysis; segment retry on the result', () => {
  it('keeps ResultScreen mounted (hidden) instead of unmounting it when Analysis/Diagnostics open', () => {
    assert.match(flow, /hiddenStyle = \{ display: 'none' \}/);
    assert.match(flow, /\{resultScreen\}\s*<AnalysisScreen/);
    assert.match(flow, /\{resultScreen\}\s*<DiagnosticsScreen/);
    assert.match(flow, /importantForAccessibility=\{view === 'result' \? 'auto' : 'no-hide-descendants'\}/);
  });

  it('shows a Retry for a failed segment load on the result for partial / corrected runs, same reload key', () => {
    assert.match(resultScreen, /segmentsFailed && onRetrySegments/);
    assert.match(resultScreen, /presentation\.mode === 'partial' \|\| presentation\.mode === 'corrected'/);
    assert.match(flow, /onRetrySegments=\{\(\) => setRetryNonce\(\(value\) => value \+ 1\)\}/);
  });

  it('passes the load state to the selector so nothing loads forever', () => {
    assert.match(flow, /segmentsAbsent: !segments/);
    assert.match(flow, /journeySettled: !pathAnalyticsPending/);
  });
});

describe('stage 6: layout integration', () => {
  it('Analysis, Diagnostics and History keep Back reachable through the sticky header slot', () => {
    for (const file of ['AnalysisScreen.tsx', 'DiagnosticsScreen.tsx', 'HistoryScreen.tsx']) {
      assert.match(read(file), /header=\{/, file);
    }
    assert.match(primitives, /header\?: ReactNode/);
  });

  it('tab-root screens do not double the bottom allowance (tab bar owns the inset)', () => {
    for (const file of ['HomeScreen.tsx', 'JourneysScreen.tsx', 'SettingsScreen.tsx']) {
      assert.match(read(file), /<Screen tabBarBelow/, file);
    }
    assert.match(primitives, /const bottomInset = tabBar \|\| tabBarBelow \? 0 : insets\.bottom/);
  });

  it('the status bar is light content on the dark background, set in JS (not app.json)', () => {
    assert.match(app, /<StatusBar style="light" \/>/);
    assert.doesNotMatch(readFileSync('app.json', 'utf8'), /"statusBar"/);
  });

  it('restored places refresh the Settings place count', () => {
    const confirm = app.slice(app.indexOf('const confirmRestore'), app.indexOf('const leaveToRoot'));
    assert.match(confirm, /setPlaces\(await workspace\.listPlaces\(\)\)/);
  });

  it('every migrated legacy screen uses the shared Screen and no longer the 56px legacy padding', () => {
    for (const file of [
      'CheckpointsScreen.tsx',
      'RouteDetailScreen.tsx',
      'ReviewScreen.tsx',
      'CourseEditorScreen.tsx',
    ]) {
      const source = read(file);
      assert.match(source, /<Screen\b/, file);
      assert.doesNotMatch(source, /styles\.content|styles\.screen\b|from 'react-native'.*TextInput/, file);
    }
    assert.doesNotMatch(read('theme.ts'), /primaryFillLegacy/);
    assert.doesNotMatch(read('styles.ts'), /primaryFillLegacy/);
  });
});
