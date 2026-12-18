import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { Attempt } from '../src/domain/attempt';
import type { JourneyPoolSummary } from '../src/domain/journey-analysis';
import { selectLatestResultAttempt, type LatestResultLoad } from '../src/product/latest-result';
import {
  CORRECTION_UNAVAILABLE_NOTE,
  LAST_FULL_ROUTE_HEADING,
  lastResultCard,
} from '../src/ui/start-presentation';
import {
  ANDROID_MAX_MEASURED_BOTTOM_INSET,
  ANDROID_NAV_BAR_ALLOWANCE,
  measureAndroidBottomInset,
  resolveScreenInsets,
} from '../src/ui/theme';
import type { AttemptStartCorrection } from '../src/domain/start-correction';
import { fullAttempt, partialAttempt, T0 } from './helpers/segments';
import { createMemoryWorkspace } from './helpers/workspace';
import { DESTINATION, ORIGIN, POOL, checkpoint } from './helpers/segments';

const read = (path: string) => readFileSync(path, 'utf8');

function correctionFor(attemptId: string, overrides: Partial<AttemptStartCorrection> = {}): AttemptStartCorrection {
  return {
    attemptId,
    checkpointId: 'b',
    checkpointName: 'B',
    checkpointLatitude: 32.0813,
    checkpointLongitude: 34.78,
    checkpointRadiusMeters: 20,
    configVersion: 1,
    derivationVersion: 1,
    crossingAtMs: T0 + 25_000,
    createdAtMs: T0 + 100_000,
    ...overrides,
  };
}

const OLD_FULL = fullAttempt({ id: 'old-full', startedAtMs: T0, finishedAtMs: T0 + 70_000 });
const NEW_PARTIAL = partialAttempt('b', T0 + 2_000_000, T0 + 2_050_000, { id: 'new-partial' });
const NEW_CORRECTED = fullAttempt({
  id: 'new-corrected',
  startedAtMs: T0 + 3_000_000,
  finishedAtMs: T0 + 3_100_000,
  startCorrection: correctionFor('new-corrected', { crossingAtMs: T0 + 3_040_000 }),
});

function pool(overrides: Partial<JourneyPoolSummary> = {}): JourneyPoolSummary {
  return {
    originPlaceId: 'a',
    destinationPlaceId: 'c',
    originName: 'Work',
    destinationName: 'Home',
    title: 'Work → Home',
    transportationMode: 'scooter',
    rankedAttemptCount: 3,
    pbAttemptId: 'pb',
    pbTimeMs: 60_000,
    lastAttemptId: 'old-full',
    lastTimeMs: 70_000,
    lastFinishedAtMs: T0 + 70_000,
    ...overrides,
  };
}

function ready(
  attempt: Attempt,
  extra: { checkpointName?: string | null; correction?: 'applied' | 'unavailable' | null } = {},
): LatestResultLoad {
  return {
    status: 'ready',
    source: {
      attempt,
      originName: 'Work',
      destinationName: 'Home',
      checkpointName: extra.checkpointName ?? null,
      correction: extra.correction ?? null,
    },
  };
}

describe('latest completed result selection', () => {
  it('prefers a newer partial or corrected result over an older full run', () => {
    assert.equal(selectLatestResultAttempt([OLD_FULL, NEW_PARTIAL])?.id, 'new-partial');
    assert.equal(selectLatestResultAttempt([NEW_CORRECTED, NEW_PARTIAL, OLD_FULL])?.id, 'new-corrected');
  });

  it('ignores incomplete, invalid and endpoint-less attempts, and returns null for empty data', () => {
    assert.equal(selectLatestResultAttempt([]), null);
    const ignored = [
      fullAttempt({ id: 'dnf', lifecycle: 'ended', finishedAtMs: T0 + 9_000_000 }),
      fullAttempt({ id: 'invalid', validity: 'invalid', finishedAtMs: T0 + 9_000_000 }),
      fullAttempt({ id: 'noplace', destinationPlaceId: null, finishedAtMs: T0 + 9_000_000 }),
      fullAttempt({ id: 'nostart', startedAtMs: null, finishedAtMs: T0 + 9_000_000 }),
    ];
    assert.equal(selectLatestResultAttempt(ignored), null);
    assert.equal(selectLatestResultAttempt([...ignored, OLD_FULL])?.id, 'old-full');
  });
});

describe('Start tab last-result card', () => {
  it('shows no card while loading or when there is no result', () => {
    assert.equal(lastResultCard({ status: 'loading' }, [pool()]), null);
    assert.equal(lastResultCard({ status: 'empty' }, []), null);
  });

  it('keeps the full-route comparison for a latest full run', () => {
    const card = lastResultCard(ready(OLD_FULL), [pool()]);
    assert.equal(card?.attemptId, 'old-full');
    assert.equal(card?.title, 'Work → Home');
    assert.equal(card?.kindLabel, null);
    assert.match(card?.comparisonLabel ?? '', /vs PB/);
  });

  it('shows the effective segment duration and route for a newer partial, never PB or rank', () => {
    const card = lastResultCard(ready(NEW_PARTIAL, { checkpointName: 'Checkpoint 1' }), [pool()]);
    assert.equal(card?.attemptId, 'new-partial');
    assert.equal(card?.title, 'Checkpoint 1 → Home');
    assert.equal(card?.kindLabel, 'Partial');
    assert.equal(card?.timeLabel, '0:50');
    assert.equal(card?.comparisonLabel, null);
    assert.equal(card?.isPb, false);
  });

  it('shows the corrected competitive time, not the full recorded time, when evidence is applied', () => {
    const card = lastResultCard(ready(NEW_CORRECTED, { checkpointName: 'B', correction: 'applied' }), [pool()]);
    assert.equal(card?.title, 'B → Home');
    assert.equal(card?.kindLabel, 'Corrected start');
    assert.equal(card?.timeLabel, '1:00', 'competitive 60s, not the recorded 100s');
    assert.equal(card?.comparisonLabel, null);
    assert.equal(card?.note, null);
  });

  it('makes no competitive claim when correction evidence is unavailable', () => {
    const card = lastResultCard(ready(NEW_CORRECTED, { checkpointName: 'B', correction: 'unavailable' }), [pool()]);
    assert.equal(card?.note, CORRECTION_UNAVAILABLE_NOTE);
    assert.equal(card?.timeCaption, 'Recorded time');
    assert.equal(card?.timeLabel, '1:40');
    assert.equal(card?.title, 'Work → Home');
    assert.equal(card?.comparisonLabel, null);
    assert.equal(card?.isPb, false);
  });

  it('falls back to the explicitly labelled full-route summary when the load fails', () => {
    const card = lastResultCard({ status: 'error' }, [pool()]);
    assert.equal(card?.heading, LAST_FULL_ROUTE_HEADING);
    assert.equal(card?.attemptId, 'old-full');
    assert.equal(lastResultCard({ status: 'error' }, []), null);
  });
});

describe('RouteWorkspace.loadLatestResult (memory stores)', () => {
  async function seeded() {
    const ctx = createMemoryWorkspace();
    await ctx.places.createPlace(ORIGIN);
    await ctx.places.createPlace(DESTINATION);
    return ctx;
  }

  it('returns null for empty data', async () => {
    const { workspace } = await seeded();
    assert.equal(await workspace.loadLatestResult(), null);
  });

  it('picks a newer partial over an older full run and resolves names', async () => {
    const { workspace, attempts, checkpoints } = await seeded();
    await checkpoints.saveConfig({ pool: POOL, checkpoints: [checkpoint('b', 150)], places: [ORIGIN, DESTINATION], nowMs: T0 });
    await attempts.saveAttempt(OLD_FULL);
    await attempts.saveAttempt(NEW_PARTIAL);
    const latest = await workspace.loadLatestResult();
    assert.equal(latest?.attempt.id, 'new-partial');
    assert.equal(latest?.originName, 'Work');
    assert.equal(latest?.destinationName, 'Home');
    assert.equal(latest?.checkpointName, 'B');
    assert.equal(latest?.correction, null);
  });

  it('reports unavailable evidence for a corrected run whose checkpoint configuration is gone', async () => {
    const { workspace, attempts } = await seeded();
    await attempts.saveAttempt(OLD_FULL);
    await attempts.saveAttempt({ ...NEW_CORRECTED, startCorrection: undefined });
    await attempts.saveStartCorrection(NEW_CORRECTED.startCorrection!);
    const latest = await workspace.loadLatestResult();
    assert.equal(latest?.attempt.id, 'new-corrected');
    assert.equal(latest?.correction, 'unavailable');
    assert.equal(latest?.checkpointName, 'B', 'the snapshot name stays readable');
  });
});

describe('Home wiring', () => {
  const home = read('src/ui/HomeScreen.tsx');
  const app = read('src/ui/AppRoot.tsx');
  const panel = read('src/ui/CheckpointStartPanel.tsx');

  it('loads the latest result asynchronously and never awaits it on START', () => {
    assert.match(app, /workspace\s*\.loadLatestResult\(\)/);
    assert.match(app, /latestResult=\{latestResult\}/);
    assert.doesNotMatch(app.slice(app.indexOf('const onStartAttempt'), app.indexOf('const onStartAttempt') + 1500), /loadLatestResult/);
    assert.match(home, /lastResultCard\(latestResult, journeys\)/);
  });

  it('resets the last result to loading when Home is left so a stale card never shows on return', () => {
    const effectAt = app.indexOf('const homeVisible = screen.kind');
    const resetAt = app.indexOf("setLatestResult({ status: 'loading' });", effectAt);
    const readyAt = app.indexOf("setLatestResult(source ? { status: 'ready', source } : { status: 'empty' });", effectAt);
    assert.ok(effectAt > 0 && resetAt > effectAt && resetAt < readyAt);
    const resetEffect = app.slice(app.lastIndexOf('useEffect(', resetAt), resetAt);
    assert.match(resetEffect, /if \(!homeVisible\) \{\s*return;\s*\}\s*return \(\) => \{/);
    assert.match(app.slice(resetAt, resetAt + 200), /\}, \[homeVisible\]\);/);
  });

  it('opens the exact attempt shown on the card', () => {
    assert.match(home, /onPress=\{\(\) => onOpenLastAttempt\(last\.attemptId\)\}/);
  });

  it('places the compact checkpoint entry directly after START and before the last result', () => {
    const startAt = home.indexOf('label="START"');
    const panelAt = home.indexOf('{startPanel}');
    const lastAt = home.indexOf('{last ? (');
    assert.ok(startAt > 0 && startAt < panelAt && panelAt < lastAt);
    assert.equal((home.match(/label="START"/g) ?? []).length, 1);
  });

  it('collapses the checkpoint options by default and mounts the map only after a deliberate tap', () => {
    assert.match(panel, /useState\(false\)/);
    assert.match(panel, /if \(!expanded\) \{/);
    assert.ok(panel.indexOf('if (!expanded)') < panel.indexOf('<RouteMap'));
    assert.match(panel, /Start at checkpoint/);
    assert.match(panel, /Suggested:/);
    assert.equal((panel.match(/onStartAtCheckpoint\(/g) ?? []).length, 1, 'one partial arming path');
  });
});

describe('screen inset resolver (RN core only)', () => {
  it('measures a plausible screen-window gap as the bottom bar', () => {
    assert.equal(measureAndroidBottomInset(800, 752), 48);
  });

  it('rejects missing, zero, negative, non-finite and multi-window gaps', () => {
    assert.equal(measureAndroidBottomInset(undefined, 700), null);
    assert.equal(measureAndroidBottomInset(800, 800), null);
    assert.equal(measureAndroidBottomInset(700, 800), null);
    assert.equal(measureAndroidBottomInset(Number.NaN, 700), null);
    assert.equal(measureAndroidBottomInset(800, 800 - ANDROID_MAX_MEASURED_BOTTOM_INSET - 1), null);
  });

  it('uses the measured bar when larger than the allowance and never drops below the allowance', () => {
    const base = { os: 'android', statusBarHeight: 30 } as const;
    assert.equal(resolveScreenInsets({ ...base, screenHeight: 800, windowHeight: 752 }).bottom, 48);
    assert.equal(resolveScreenInsets({ ...base, screenHeight: 800, windowHeight: 790 }).bottom, ANDROID_NAV_BAR_ALLOWANCE);
    assert.equal(resolveScreenInsets({ ...base, screenHeight: 800, windowHeight: 800 }).bottom, ANDROID_NAV_BAR_ALLOWANCE);
    assert.equal(resolveScreenInsets(base).bottom, ANDROID_NAV_BAR_ALLOWANCE);
  });

  it('re-resolves when dimensions change (small viewport, rotation) instead of memoizing', () => {
    const portrait = resolveScreenInsets({ os: 'android', statusBarHeight: 30, screenHeight: 640, windowHeight: 592 });
    const split = resolveScreenInsets({ os: 'android', statusBarHeight: 30, screenHeight: 640, windowHeight: 300 });
    assert.equal(portrait.bottom, 48);
    assert.equal(split.bottom, ANDROID_NAV_BAR_ALLOWANCE);
    const primitives = read('src/ui/primitives.tsx');
    assert.match(primitives, /useWindowDimensions\(\)/);
    assert.doesNotMatch(primitives, /useMemo/);
  });

  it('lets the tab bar grow with large text instead of clipping at a fixed height', () => {
    const primitives = read('src/ui/primitives.tsx');
    assert.match(primitives, /minHeight: TAB_BAR_HEIGHT \+ insets\.bottom/);
    assert.doesNotMatch(primitives, /\{ height: TAB_BAR_HEIGHT/);
  });
});
