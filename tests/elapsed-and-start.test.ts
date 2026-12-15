import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { JourneyPoolSummary } from '../src/domain/journey-analysis';
import {
  activeElapsedMs,
  createForegroundTicker,
  ELAPSED_TICK_MS,
  formatActiveElapsed,
  isForegroundAppState,
} from '../src/ui/elapsed';
import { lastAttemptSummary, startReadiness } from '../src/ui/start-presentation';

function fakeTicker(initialState: string) {
  let state = initialState;
  let now = 1_000_000;
  const listeners = new Set<(s: string) => void>();
  const intervals = new Map<number, () => void>();
  let nextHandle = 1;
  const ticks: number[] = [];
  const ticker = createForegroundTicker<number>({
    getAppState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setInterval: (callback) => {
      const handle = nextHandle++;
      intervals.set(handle, callback);
      return handle;
    },
    clearInterval: (handle) => {
      intervals.delete(handle);
    },
    now: () => now,
    onTick: (value) => ticks.push(value),
  });
  return {
    ticker,
    ticks,
    activeIntervals: () => intervals.size,
    advance(ms: number) {
      now += ms;
      for (const callback of [...intervals.values()]) callback();
    },
    setState(next: string) {
      state = next;
      for (const listener of [...listeners]) listener(next);
    },
    listenerCount: () => listeners.size,
  };
}

describe('elapsed presentation (canonical timestamps)', () => {
  it('derives elapsed from the canonical start only for an active run', () => {
    assert.equal(activeElapsedMs({ lifecycle: 'active', startedAtMs: 1_000 }, 66_000), 65_000);
    assert.equal(formatActiveElapsed(65_000), '1:05');
    assert.equal(activeElapsedMs({ lifecycle: 'armed', startedAtMs: null }, 66_000), null);
    assert.equal(activeElapsedMs({ lifecycle: 'armed', startedAtMs: 1_000 }, 66_000), null);
    assert.equal(activeElapsedMs({ lifecycle: 'active', startedAtMs: null }, 66_000), null);
    assert.equal(activeElapsedMs({ lifecycle: 'completed', startedAtMs: 1_000 }, 66_000), null);
  });

  it('clamps clock skew to zero', () => {
    assert.equal(activeElapsedMs({ lifecycle: 'active', startedAtMs: 10_000 }, 5_000), 0);
  });
});

describe('foreground ticker gating', () => {
  it('only the active app state is foreground', () => {
    assert.equal(isForegroundAppState('active'), true);
    for (const state of ['background', 'inactive', 'unknown', null, undefined]) {
      assert.equal(isForegroundAppState(state), false);
    }
  });

  it('ticks once a second in the foreground', () => {
    const t = fakeTicker('active');
    assert.equal(t.ticks.length, 1);
    t.advance(ELAPSED_TICK_MS);
    t.advance(ELAPSED_TICK_MS);
    assert.deepEqual(t.ticks, [1_000_000, 1_001_000, 1_002_000]);
    t.ticker.dispose();
  });

  it('never starts an interval while backgrounded or locked', () => {
    for (const state of ['background', 'inactive']) {
      const t = fakeTicker(state);
      assert.equal(t.activeIntervals(), 0);
      assert.equal(t.ticks.length, 0);
      t.advance(5_000);
      assert.equal(t.ticks.length, 0);
      t.ticker.dispose();
    }
  });

  it('clears the interval on background and resumes with an immediate correct tick', () => {
    const t = fakeTicker('active');
    t.setState('background');
    assert.equal(t.activeIntervals(), 0);
    const before = t.ticks.length;
    t.advance(60_000);
    assert.equal(t.ticks.length, before, 'no ticks while backgrounded');
    t.setState('active');
    assert.equal(t.activeIntervals(), 1);
    assert.equal(t.ticks[t.ticks.length - 1], 1_060_000, 'resume ticks at once with the current time');
    t.setState('active');
    assert.equal(t.activeIntervals(), 1, 'a repeated active event never doubles the interval');
    t.ticker.dispose();
  });

  it('dispose stops everything', () => {
    const t = fakeTicker('active');
    t.ticker.dispose();
    assert.equal(t.activeIntervals(), 0);
    assert.equal(t.listenerCount(), 0);
  });
});

describe('source contracts', () => {
  const app = readFileSync('src/ui/AppRoot.tsx', 'utf8');
  const attempt = readFileSync('src/ui/AttemptScreen.tsx', 'utf8');
  const recording = readFileSync('src/ui/RecordingScreen.tsx', 'utf8');
  const hook = readFileSync('src/ui/use-foreground-now.ts', 'utf8');

  it('leaves the 1 s attempt poll in AppRoot ungated by AppState', () => {
    const start = app.indexOf("if (screen.kind !== 'attempt')");
    assert.ok(start > 0);
    const end = app.indexOf('}, [screen.kind, showAttemptResult, workspace]);', start);
    assert.ok(end > start);
    const poll = app.slice(start, end);
    assert.match(poll, /processActiveAttemptWithStartZoneStatus\(\)/);
    assert.match(poll, /}, 1000\);/);
    assert.doesNotMatch(poll, /AppState|useForegroundNow|isForegroundAppState/);
    assert.equal((app.match(/processActiveAttemptWithStartZoneStatus\(\)/g) ?? []).length, 1);
  });

  it('the presentation ticker is the gated hook, not a raw interval, and is separate from the poll', () => {
    assert.match(hook, /createForegroundTicker/);
    assert.match(hook, /AppState/);
    assert.match(attempt, /useForegroundNow/);
    assert.doesNotMatch(attempt, /setInterval/);
    assert.match(recording, /useForegroundNow/);
    assert.doesNotMatch(recording, /setInterval/);
    assert.doesNotMatch(app, /useForegroundNow/);
  });

  it('labels the running clock as elapsed, never the official result, and keeps the active map passive', () => {
    assert.match(attempt, /label="Elapsed"/);
    assert.match(attempt, /official time is set when the run finishes/);
    assert.doesNotMatch(attempt, /Official time"|label="Official/);
    const map = readFileSync('src/map/AttemptLiveMap.tsx', 'utf8');
    assert.match(map, /resolveLiveMapDisplay/);
    assert.match(map, /Map paused while the app is in the background/);
  });

  it('keeps raw GPS accuracy off the default armed surface (collapsed details only)', () => {
    assert.match(attempt, /GPS DETAILS/);
    const visibleBadge = attempt.slice(attempt.indexOf('function gpsBadge'), attempt.indexOf('function startZoneTone'));
    assert.doesNotMatch(visibleBadge, /formatGpsReadinessLabel|±/);
  });

  it('Start has no GPS watcher and one START', () => {
    const home = readFileSync('src/ui/HomeScreen.tsx', 'utf8');
    assert.doesNotMatch(home, /getCurrentPosition|startTracking|AppState|setInterval/);
    assert.equal((home.match(/label="START"/g) ?? []).length, 1);
  });
});

function pool(overrides: Partial<JourneyPoolSummary>): JourneyPoolSummary {
  return {
    originPlaceId: 'a',
    destinationPlaceId: 'b',
    originName: 'Home',
    destinationName: 'Work',
    title: 'Home → Work',
    transportationMode: 'scooter',
    rankedAttemptCount: 5,
    pbAttemptId: 'pb',
    pbTimeMs: 400_000,
    lastAttemptId: 'last',
    lastTimeMs: 412_000,
    lastFinishedAtMs: 2_000_000,
    ...overrides,
  };
}

describe('start presentation', () => {
  it('reports readiness truthfully without claiming live GPS', () => {
    assert.equal(startReadiness({ activePlaceCount: 2, canStartAttempt: true, pendingRecording: false }).tone, 'success');
    assert.equal(startReadiness({ activePlaceCount: 0, canStartAttempt: true, pendingRecording: false }).tone, 'caution');
    const blocked = startReadiness({ activePlaceCount: 2, canStartAttempt: false, pendingRecording: true });
    assert.equal(blocked.tone, 'caution');
    assert.match(blocked.label, /recording/i);
    assert.doesNotMatch(startReadiness({ activePlaceCount: 2, canStartAttempt: true, pendingRecording: false }).label, /GPS/);
  });

  it('summarises only the most recent pool with a delta from its own PB, never a rank', () => {
    assert.equal(lastAttemptSummary([]), null);
    assert.equal(lastAttemptSummary([pool({ lastAttemptId: null, lastTimeMs: null })]), null);
    const summary = lastAttemptSummary([
      pool({ originPlaceId: 'x', lastAttemptId: 'old', lastFinishedAtMs: 1_000, lastTimeMs: 1 }),
      pool({}),
    ]);
    assert.equal(summary?.attemptId, 'last');
    assert.equal(summary?.timeLabel, '6:52');
    assert.equal(summary?.comparisonLabel, '+0:12 vs PB');
    assert.equal(summary?.isPb, false);
  });

  it('marks a PB and a first run', () => {
    assert.equal(lastAttemptSummary([pool({ pbAttemptId: 'last', pbTimeMs: 412_000 })])?.comparisonLabel, 'Personal best');
    assert.equal(lastAttemptSummary([pool({ rankedAttemptCount: 1 })])?.comparisonLabel, 'First run');
  });
});
