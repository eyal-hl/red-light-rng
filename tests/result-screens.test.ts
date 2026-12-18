import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (name: string) => readFileSync(`src/ui/${name}`, 'utf8');
const flow = read('ResultFlow.tsx');
const resultScreen = read('ResultScreen.tsx');
const analysis = read('AnalysisScreen.tsx');
const blocks = read('AnalysisBlocks.tsx');
const diagnostics = read('DiagnosticsScreen.tsx');
const panels = read('DiagnosticsPanels.tsx');
const app = read('AppRoot.tsx');

/** Every label/field of the two old debug panels; none may be deleted, none may be on the daily result. */
const DIAGNOSTIC_FIELDS = [
  'PLACE TIMING DEBUG',
  'TRACE DEBUG',
  'Raw samples',
  'Accepted',
  'Poor accuracy',
  'Origin candidate',
  'Departure samples / radial (departure radius + 18 m)',
  'Qualifying departure',
  'Reconstructed start',
  'eligible (arrival radius +',
  'arrival',
  'This replay uses the current departure and arrival radii',
  'Armed timeout',
  'Active timeout',
  'End reason',
  'Engine lifecycle',
  'SAMPLE',
  'Nearest place',
  'PREV',
  'NEXT',
  'Rejected',
  'Off course',
  'Out of window',
  'Unprojected',
  'First / last',
  'Accepted progress',
  'Start-zone evidence',
  'sawPreStart',
  'Latest departure window',
  'Finish trigger after start',
  'Accuracy',
  'Distance from path',
  'Zones',
];

describe('result / analysis / diagnostics split (redesign 2.0 stage 2)', () => {
  it('keeps every diagnostic field, now on the diagnostics panels only', () => {
    for (const field of DIAGNOSTIC_FIELDS) {
      assert.ok(panels.includes(field), `DiagnosticsPanels must keep "${field}"`);
      for (const [name, source] of [['ResultScreen', resultScreen], ['AnalysisScreen', analysis], ['ResultFlow', flow]] as const) {
        if (['Accepted', 'Accuracy', 'arrival', 'Zones', 'SAMPLE', 'PREV', 'NEXT'].includes(field)) continue;
        assert.ok(!source.includes(field), `${name} must not show diagnostic field "${field}"`);
      }
    }
    assert.match(diagnostics, /<PlaceDebugPanel/);
    assert.match(diagnostics, /<DebugTracePanel/);
    assert.match(diagnostics, /debugSamples=\{debugSamples\}/);
    assert.match(diagnostics, /Loading debug trace…/);
  });

  it('moved the movement / waiting / explanation blocks unchanged and kept their labels', () => {
    for (const label of ['WHERE TIME WENT', 'WAITING VS PB', 'MOVEMENT', 'Moving', 'Waiting', 'Uncertain', 'Coverage']) {
      assert.ok(blocks.includes(label), label);
    }
    assert.match(analysis, /<Screen\s+scrollEnabled=\{pageScrollEnabled\}\s+header=\{/);
    assert.match(analysis, /Splits/);
    assert.match(analysis, /Sum of Best/);
    assert.match(analysis, /GOLD/);
    assert.match(analysis, /Open technical diagnostics/);
  });

  it('the analysis sections have independent loading / error / retry and never touch the footer actions', () => {
    assert.match(analysis, /LoadingState label="Loading path analytics…"/);
    assert.match(analysis, /onRetry=\{onRetryPathAnalytics\}/);
    assert.match(analysis, /ErrorState title="Trace could not be loaded"/);
    assert.match(read('AttemptSegmentsPanel.tsx'), /onRetry=\{onRetry\}/);
    assert.match(flow, /onRetrySegments=\{\(\) => setRetryNonce\(\(value\) => value \+ 1\)\}/);
    assert.match(analysis, /DeferredMapSlot/);
  });

  it('the result keeps one share path: sticky Share only when eligible, the existing #84 panel, no export change', () => {
    assert.match(resultScreen, /onShare \? \(/);
    assert.match(resultScreen, /accessibilityLabel="Share this result"/);
    assert.match(flow, /<ShareCardPanel/);
    assert.match(flow, /shareRoutePath\(/);
    assert.doesNotMatch(resultScreen, /ShareCardPanel|share-card-export|expo-sharing/);
    assert.match(resultScreen, /sharePanel/);
    assert.match(resultScreen, /footer=\{footer\}/);
  });

  it('puts the result presentation selector between the data and the hero, and nothing else decides the hero', () => {
    assert.match(flow, /selectResultPresentation\(\{/);
    assert.match(resultScreen, /presentation\.hero|const \{ hero, record \} = presentation/);
    assert.doesNotMatch(resultScreen, /officialTimeMs|competitiveElapsedMs|formatElapsed\(official/);
  });

  it('resets per-attempt UI state by keying the flow, and reloads segments when the correction changes', () => {
    assert.match(app, /<ResultFlow\s+key=\{attemptResult\.id\}/);
    assert.match(flow, /const correctionKey = attempt\.startCorrection\?\.crossingAtMs \?\? 'none'/);
    assert.match(flow, /loaded\?\.key === loadKey/);
  });

  it('refreshes after apply / revert through the existing path that re-presents the same attempt', () => {
    const handler = app.slice(app.indexOf('const changeStartCorrection'), app.indexOf('const retryPathAnalytics'));
    assert.match(handler, /setSegmentsRefreshKey/);
    assert.match(handler, /await showAttemptResult\(/);
    assert.match(handler, /returnTo:/);
    // The presented attempt is replaced, so the keyed flow recomputes the hero from the new attempt.
    assert.match(app, /attempt=\{attemptResult\}/);
  });

  it('uses the shared primitives and tokens, with 48dp actions and status text, not colour alone', () => {
    assert.match(resultScreen, /StatusBadge/);
    assert.match(resultScreen, /size="hero"/);
    assert.match(resultScreen, /<Screen footer=\{footer\}>/);
    assert.doesNotMatch(resultScreen, /#[0-9a-fA-F]{6}/);
    assert.doesNotMatch(read('StartCorrectionPanel.tsx') + read('PotentialRecordPanel.tsx') + read('AttemptSegmentsPanel.tsx'), /#[0-9a-fA-F]{6}/);
  });

  it('the primary result carries no path-analytics loading, error, retry or unavailable states (Analysis owns them)', () => {
    assert.doesNotMatch(resultScreen, /path analytics|Path analytics|PATH_ANALYTICS|onRetryPathAnalytics|pathAnalyticsError|analysisStatus/i);
    assert.match(resultScreen, /View analysis/);
    assert.match(resultScreen, /<StartCorrectionPanel/);
    assert.match(resultScreen, /onShare \? \(/);
    assert.match(analysis, /LoadingState label="Loading path analytics…"/);
    assert.match(analysis, /title="Path analytics failed"|Path analytics failed/);
    assert.match(analysis, /onRetry=\{onRetryPathAnalytics\}/);
    assert.match(analysis, /PATH_ANALYTICS_UNAVAILABLE_MESSAGE/);
    // The selector no longer takes path states, so the hero/record can't be gated on them.
    const call = flow.slice(flow.indexOf('selectResultPresentation({'), flow.indexOf('const shareable'));
    assert.doesNotMatch(call, /pathAnalytics(Error|Unavailable)|^\s*pathAnalyticsPending,/m);
  });

  it('keeps the correction revert and potential panel behaviour: revert always rendered, potential only for a confirmed result', () => {
    assert.match(resultScreen, /segments && onApplyStartCorrection && onRevertStartCorrection && completed/);
    assert.match(resultScreen, /presentation\.competitiveStatus === 'confirmed'/);
  });
});
