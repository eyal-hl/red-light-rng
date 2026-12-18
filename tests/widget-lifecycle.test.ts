import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { WidgetSnapshot } from '../src/domain/widget-state';
import { executeWidgetCommand, isWidgetStartScreen, runGlobalStart } from '../src/product/global-start';
import { WidgetCommandInbox, lifecycleReasonClosesStartWindow } from '../src/product/widget-command-inbox';
import { WidgetPublisher } from '../src/product/widget-publisher';
import { createWidgetStateReader } from '../src/product/widget-state-reader';
import { completeJourneySamples, departureOnlySamples } from './helpers/places';
import { offsetLatLng } from './helpers/samples';
import { createMemoryWorkspace } from './helpers/workspace';

const HOME = { latitude: 32.08, longitude: 34.78 };

async function setup() {
  const now = { value: 1_700_000_000_000 };
  const ctx = createMemoryWorkspace({ now: () => now.value });
  const home = await ctx.workspace.createPlace({
    name: 'Home',
    center: HOME,
    departureRadiusMeters: 30,
    arrivalRadiusMeters: 30,
  });
  const work = await ctx.workspace.createPlace({
    name: 'Work',
    center: offsetLatLng(HOME.latitude, HOME.longitude, 300, 0),
    departureRadiusMeters: 30,
    arrivalRadiusMeters: 30,
  });
  if (!home.ok || !work.ok) {
    throw new Error('expected places');
  }
  const published: WidgetSnapshot[] = [];
  const publisher = new WidgetPublisher({
    now: () => now.value,
    sink: { publish: (snapshot) => void published.push(snapshot) },
    readInput: createWidgetStateReader({
      settings: ctx.settings,
      attempts: ctx.attempts,
      sessions: ctx.sessions,
      getPlace: (id) => ctx.places.getPlace(id),
      resolveStartCheckpointName: (attempt) => ctx.segments.resolveStartCheckpointName(attempt),
    }),
  });
  ctx.attemptRuntime.setLifecycleObserver(() => publisher.publish());
  const startTrackingCalls: string[] = [];
  const realStart = ctx.tracker.startTracking.bind(ctx.tracker);
  ctx.tracker.startTracking = async (purpose) => {
    startTrackingCalls.push(String(purpose));
    return realStart(purpose);
  };
  /** Lets fire-and-forget lifecycle observation settle. */
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) {
      await publisher.publish();
    }
  };
  return { ...ctx, now, home: home.place, work: work.place, published, publisher, startTrackingCalls, settle };
}

const lastStatus = (published: WidgetSnapshot[]) => published[published.length - 1]?.status;

describe('single-session START (concurrency)', () => {
  it('concurrent widget and in-app STARTs create one attempt and call startTracking once', async () => {
    const { workspace, attempts, startTrackingCalls, platform } = await setup();
    const outcomes = await Promise.all([
      runGlobalStart(workspace, 'widget'),
      runGlobalStart(workspace, 'in-app'),
      runGlobalStart(workspace, 'widget'),
      runGlobalStart(workspace, 'widget'),
    ]);
    assert.equal(startTrackingCalls.length, 1);
    assert.equal(platform.startUpdatesCalls, 1);
    assert.equal(outcomes.filter((outcome) => outcome.kind === 'armed').length, 1);
    assert.equal(outcomes[0]?.kind, 'armed');
    // The widget losers open the same ride; the in-app loser reports the existing guard message.
    assert.equal(outcomes[2]?.kind, 'existing');
    assert.equal(outcomes[3]?.kind, 'existing');
    assert.equal(outcomes[1]?.kind, 'blocked');
    const open = await attempts.getOpenAttempt();
    const armed = outcomes[0];
    assert.equal(armed?.kind === 'armed' && armed.attempt.id, open?.id);
    assert.equal((await attempts.listAttempts({ kind: 'all' })).length, 1);
  });

  it('in-app first then widget: the loser never touches tracking', async () => {
    const { workspace, startTrackingCalls } = await setup();
    const [inApp, widget] = await Promise.all([
      runGlobalStart(workspace, 'in-app'),
      runGlobalStart(workspace, 'widget'),
    ]);
    assert.equal(inApp.kind, 'armed');
    assert.equal(widget.kind, 'existing');
    assert.equal(startTrackingCalls.length, 1);
  });

  it('a stale widget START after the ride is active opens that ride and arms nothing', async () => {
    const { workspace, sessions, startTrackingCalls, attemptRuntime, platform } = await setup();
    const started = await runGlobalStart(workspace, 'widget');
    assert.equal(started.kind, 'armed');
    if (started.kind !== 'armed') {
      return;
    }
    await sessions.appendSamples(
      departureOnlySamples({
        origin: { center: HOME, departureRadiusMeters: 30 },
        sessionId: started.attempt.sessionId,
        startMs: 1_700_000_000_000,
      }),
    );
    const processed = await attemptRuntime.processActive();
    assert.equal(processed?.lifecycle, 'active');
    const stale = await executeWidgetCommand(
      { id: 'old', action: 'start', issuedAtMs: 1 },
      workspace,
      true,
    );
    assert.equal(stale.kind, 'existing');
    assert.equal(stale.kind === 'existing' && stale.attempt.id, started.attempt.id);
    assert.equal(startTrackingCalls.length, 1);
    assert.equal(platform.startUpdatesCalls, 1);
  });

  it('a stale widget START after the ride finished and was acknowledged still revalidates at action time', async () => {
    const { workspace, attemptRuntime } = await setup();
    const first = await runGlobalStart(workspace, 'widget');
    assert.equal(first.kind, 'armed');
    await attemptRuntime.cancel();
    // Canonical state is idle again: a START arms exactly one NEW attempt, and a second tap does not.
    const second = await runGlobalStart(workspace, 'widget');
    const third = await runGlobalStart(workspace, 'widget');
    assert.equal(second.kind, 'armed');
    assert.equal(third.kind, 'existing');
  });

  it('view commands and START while the app is not idle never start anything', async () => {
    const { workspace, startTrackingCalls } = await setup();
    const view = await executeWidgetCommand({ id: 'v', action: 'view', issuedAtMs: 1 }, workspace, true);
    const busyStart = await executeWidgetCommand({ id: 's', action: 'start', issuedAtMs: 1 }, workspace, false);
    assert.equal(view.kind, 'navigate-only');
    assert.equal(busyStart.kind, 'navigate-only');
    assert.equal(startTrackingCalls.length, 0);
    assert.equal(await workspace.getOpenAttempt(), null);
  });

  it('unavailable prerequisites block with the existing reason and leave no session', async () => {
    const { workspace, platform, sessions, attempts } = await setup();
    platform.servicesEnabled = false;
    await assert.rejects(runGlobalStart(workspace, 'widget'), /Location services are turned off/);
    assert.equal(await sessions.getActiveSession(), null);
    assert.equal(await attempts.getOpenAttempt(), null);
    platform.servicesEnabled = true;
    const retry = await runGlobalStart(workspace, 'widget');
    assert.equal(retry.kind, 'armed');
  });

  it('a recording in progress blocks START with the existing guard (no second session)', async () => {
    const { workspace, startTrackingCalls } = await setup();
    await workspace.startRouteRecording();
    const outcome = await runGlobalStart(workspace, 'widget');
    assert.equal(outcome.kind, 'blocked');
    assert.equal(startTrackingCalls.filter((purpose) => purpose === 'attempt').length, 0);
  });

  it('a failed start does not wedge the serialized queue', async () => {
    const { workspace, platform, attempts } = await setup();
    platform.servicesEnabled = false;
    await assert.rejects(runGlobalStart(workspace, 'widget'), /Location services are turned off/);
    assert.equal(await workspace.getOpenAttempt(), null);
    assert.equal((await attempts.listAttempts({ kind: 'all' })).length, 0);

    platform.servicesEnabled = true;
    const [first, second] = await Promise.all([
      runGlobalStart(workspace, 'widget'),
      runGlobalStart(workspace, 'widget'),
    ]);
    // Exactly one ride is armed by the recovered queue; the other tap opens that same ride.
    assert.deepEqual([first.kind, second.kind].sort(), ['armed', 'existing']);
    assert.equal((await attempts.listAttempts({ kind: 'all' })).length, 1);
  });
});

describe('widget publication from lifecycle transitions', () => {
  it('publishes arm -> active -> finishing/result -> idle from the runtime hook alone', async () => {
    const { workspace, sessions, attemptRuntime, published, settle, home, work } = await setup();
    const armed = await workspace.startAttempt();
    assert.equal(armed.ok, true);
    if (!armed.ok) {
      return;
    }
    await settle();
    assert.equal(lastStatus(published), 'armed');

    // Headless background-task path: fixes are recorded and processActive runs with no UI.
    const samples = completeJourneySamples({
      origin: home,
      destination: work,
      sessionId: armed.attempt.sessionId,
    });
    await sessions.appendSamples(samples.slice(0, 25));
    await attemptRuntime.processActive();
    await settle();
    assert.equal(lastStatus(published), 'active');
    const active = published[published.length - 1]!;
    assert.equal(active.detail, 'Scooter · Home → ?');
    assert.ok(active.startedAtMs != null);

    await sessions.appendSamples(samples.slice(25));
    const finished = await attemptRuntime.processActive();
    await settle();
    assert.equal(finished?.lifecycle, 'completed');
    assert.equal(lastStatus(published), 'result');
    assert.equal(published[published.length - 1]!.startedAtMs, null);

    await attemptRuntime.acknowledgeResult(armed.attempt.id);
    await settle();
    assert.equal(lastStatus(published), 'idle');
  });

  it('only publishes when the shown status changes, not per GPS batch', async () => {
    const { workspace, sessions, attemptRuntime, published, settle, home } = await setup();
    const armed = await workspace.startAttempt();
    assert.equal(armed.ok, true);
    if (!armed.ok) {
      return;
    }
    await settle();
    const baseline = published.length;
    for (let i = 0; i < 10; i += 1) {
      await sessions.appendSamples(
        completeJourneySamples({
          origin: { center: offsetLatLng(HOME.latitude, HOME.longitude, 0, 0) },
          destination: { center: offsetLatLng(HOME.latitude, HOME.longitude, 300, 0) },
          sessionId: armed.attempt.sessionId,
          startMs: 1_700_000_000_000 + i * 1000,
        }).slice(0, 1),
      );
      await attemptRuntime.processActive();
      await settle();
    }
    void home;
    assert.ok(published.length - baseline <= 1, `published ${published.length - baseline} extra snapshots`);
  });

  it('cancel clears the active state and returns to idle with the persisted mode', async () => {
    const { workspace, attemptRuntime, published, settle } = await setup();
    await workspace.setActiveTransportationMode('walk');
    await settle();
    await workspace.startAttempt();
    await settle();
    assert.equal(lastStatus(published), 'armed');
    await attemptRuntime.cancel();
    await settle();
    const last = published[published.length - 1]!;
    assert.equal(last.status, 'idle');
    assert.equal(last.detail, 'Walk');
    assert.equal(last.startedAtMs, null);
  });

  it('an abandoned ride (reconcile finds tracking gone) publishes a non-active result', async () => {
    const { workspace, attemptRuntime, platform, published, settle } = await setup();
    await workspace.startAttempt();
    await settle();
    platform.updating = false;
    await attemptRuntime.reconcile();
    await settle();
    assert.equal(lastStatus(published), 'result');
  });

  it('changing the persisted mode republishes the idle state', async () => {
    const { workspace, published, settle } = await setup();
    await settle();
    await workspace.setActiveTransportationMode('run');
    await settle();
    assert.equal(published[published.length - 1]!.detail, 'Run');
  });

  it('route recording start/finish republishes so the widget never offers START mid-recording', async () => {
    const { workspace, published, settle } = await setup();
    await workspace.startRouteRecording();
    await settle();
    assert.equal(lastStatus(published), 'recording');
    await workspace.cancelRecording();
    await settle();
    assert.equal(lastStatus(published), 'idle');
  });

  it('a failing sink or reader never breaks the lifecycle transition', async () => {
    const { workspace, attemptRuntime } = await setup();
    attemptRuntime.setLifecycleObserver(() => {
      throw new Error('widget exploded');
    });
    const started = await workspace.startAttempt();
    assert.equal(started.ok, true);
    const cancelled = await attemptRuntime.cancel();
    assert.equal(cancelled?.lifecycle, 'cancelled');
  });

  it('force publishes an unchanged status (startup/resume freshness) and retries after a sink failure', async () => {
    let calls = 0;
    let failNext = true;
    const publisher = new WidgetPublisher({
      readInput: async () => ({
        activeMode: 'bike',
        openAttempt: null,
        unacknowledgedResult: null,
        originName: null,
        recording: 'none',
      }),
      sink: {
        publish: () => {
          calls += 1;
          if (failNext) {
            failNext = false;
            throw new Error('native unavailable');
          }
        },
      },
    });
    await publisher.publish();
    assert.equal(calls, 1);
    await publisher.publish();
    assert.equal(calls, 2);
    await publisher.publish();
    assert.equal(calls, 2);
    await publisher.publish({ force: true });
    assert.equal(calls, 3);
  });
});

describe('widget command inbox', () => {
  const NOW = 1_700_000_000_000;
  const payload = (id: string, action = 'start', issuedAtMs = NOW) => JSON.stringify({ id, action, issuedAtMs });

  it('consumes each command once and rejects redelivery', async () => {
    const queue = [payload('a'), payload('a')];
    const inbox = new WidgetCommandInbox({ takePendingCommand: async () => queue.shift() ?? null }, () => NOW);
    assert.equal((await inbox.take())?.id, 'a');
    assert.equal(await inbox.take(), null);
    assert.equal(await inbox.take(), null);
  });

  it('drops expired and malformed commands and survives a failing source', async () => {
    const queue: (string | null)[] = [payload('old', 'start', NOW - 10 * 60_000), 'garbage', null];
    const inbox = new WidgetCommandInbox({ takePendingCommand: async () => queue.shift() ?? null }, () => NOW);
    assert.equal(await inbox.take(), null);
    assert.equal(await inbox.take(), null);
    assert.equal(await inbox.take(), null);
    const failing = new WidgetCommandInbox(
      {
        takePendingCommand: async () => {
          throw new Error('native gone');
        },
      },
      () => NOW,
    );
    assert.equal(await failing.take(), null);
  });
});

const flushMicrotasks = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('stale widget START (#87 race rule)', () => {
  const T0 = 1_700_000_000_000;
  const startPayload = (id: string, issuedAtMs: number) => JSON.stringify({ id, action: 'start', issuedAtMs });

  it('a START written before a cancel is rejected on a later resume, and a fresh START after idle still works', async () => {
    const { workspace, attemptRuntime, attempts, now } = await setup();
    const queue: string[] = [];
    const inbox = new WidgetCommandInbox({ takePendingCommand: async () => queue.shift() ?? null }, () => now.value);
    // Same reason filter the app uses for the process-wide lifecycle observer.
    attemptRuntime.setLifecycleObserver((reason) => {
      if (lifecycleReasonClosesStartWindow(reason)) {
        inbox.markTransition();
      }
    });

    // The second tap of a double tap is written while the app is already foreground and stays pending.
    now.value = T0;
    queue.push(startPayload('leftover', T0));
    // The first tap is consumed and arms a ride.
    now.value = T0 + 100;
    const armed = await runGlobalStart(workspace, 'widget');
    assert.equal(armed.kind, 'armed');
    await flushMicrotasks();
    // The user cancels, still well inside the 2 minute TTL of the leftover tap.
    now.value = T0 + 500;
    await attemptRuntime.cancel();
    await flushMicrotasks();

    // Later resume: the leftover START must not arm a new ride.
    now.value = T0 + 60_000;
    assert.equal(await inbox.take(), null);
    assert.equal(await workspace.getOpenAttempt(), null);

    // A fresh START issued after the idle state is accepted and arms exactly one new attempt.
    now.value = T0 + 61_000;
    queue.push(startPayload('fresh', now.value));
    const fresh = await inbox.take();
    assert.equal(fresh?.id, 'fresh');
    const outcome = fresh ? await executeWidgetCommand(fresh, workspace, true) : null;
    assert.equal(outcome?.kind, 'armed');
    assert.equal((await attempts.listAttempts({ kind: 'all' })).length, 2);
  });

  it('a START left pending while the app stayed foreground is discarded once the app is backgrounded', async () => {
    const queue: string[] = [];
    let clock = 1_000;
    const inbox = new WidgetCommandInbox({ takePendingCommand: async () => queue.shift() ?? null }, () => clock);
    queue.push(startPayload('foreground-tap', 1_000));
    clock = 1_200;
    inbox.markTransition(); // AppState left 'active'
    clock = 1_500;
    assert.equal(await inbox.take(), null);

    // A START issued while the app is in the background (after that point) is still accepted.
    clock = 2_000;
    queue.push(startPayload('background-tap', 1_300));
    assert.equal((await inbox.take())?.id, 'background-tap');
  });

  it('view taps are never rejected by the START window', async () => {
    const queue: string[] = [JSON.stringify({ id: 'v', action: 'view', issuedAtMs: T0 })];
    const inbox = new WidgetCommandInbox({ takePendingCommand: async () => queue.shift() ?? null }, () => T0 + 1);
    inbox.markTransition(T0 + 10);
    assert.equal((await inbox.take())?.action, 'view');
  });

  it('only attempt-open/close reasons close the window; startup reconciliation does not', () => {
    for (const reason of ['armed', 'finished', 'cancelled', 'ended', 'abandoned', 'acknowledged']) {
      assert.equal(lifecycleReasonClosesStartWindow(reason), true, reason);
    }
    for (const reason of ['reconciled', 'updated', 'recording', 'mode-changed', 'place-saved']) {
      assert.equal(lifecycleReasonClosesStartWindow(reason), false, reason);
    }
  });
});

describe('widget START surface (#87 resume predicate)', () => {
  it('only the home surface may arm from a widget START', () => {
    assert.equal(isWidgetStartScreen('home'), true);
    for (const kind of ['place-editor', 'settings', 'course-editor', 'journey', 'attempt-detail', 'recording', 'review', 'loading']) {
      assert.equal(isWidgetStartScreen(kind), false, kind);
    }
  });
});

describe('widget republish on place edits (#87 origin name)', () => {
  it('renaming the origin place of an open ride republishes the widget detail without a manual publish', async () => {
    const { workspace, sessions, attemptRuntime, published, home, work } = await setup();
    const armed = await workspace.startAttempt();
    assert.equal(armed.ok, true);
    if (!armed.ok) {
      return;
    }
    await sessions.appendSamples(
      completeJourneySamples({ origin: home, destination: work, sessionId: armed.attempt.sessionId }).slice(0, 25),
    );
    await attemptRuntime.processActive();
    await flushMicrotasks();
    await flushMicrotasks();
    assert.equal(published[published.length - 1]?.detail, 'Scooter · Home → ?');

    const before = published.length;
    const renamed = await workspace.savePlace({ ...home, name: 'Casa' });
    assert.equal(renamed.ok, true);
    // Deliberately no settle(): only the save's own lifecycle notification may republish here.
    await flushMicrotasks();
    await flushMicrotasks();
    assert.ok(published.length > before, 'rename did not republish the widget');
    assert.equal(published[published.length - 1]?.detail, 'Scooter · Casa → ?');
  });
});

