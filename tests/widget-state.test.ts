import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Attempt } from '../src/domain/attempt';
import {
  WIDGET_CLAIM_VALIDITY_MS,
  WIDGET_COMMAND_TTL_MS,
  isFreshWidgetCommand,
  parseWidgetCommand,
  projectWidgetSnapshot,
  widgetSnapshotKey,
  type WidgetProjectionInput,
} from '../src/domain/widget-state';
import { EMPTY_ATTEMPT_LOCAL_START } from '../src/domain/attempt';

const NOW = 1_700_000_000_000;

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 'a1',
    routeId: null,
    originPlaceId: 'home',
    destinationPlaceId: null,
    transportationMode: 'bike',
    sessionId: 's1',
    lifecycle: 'armed',
    validity: 'pending',
    armedAtMs: NOW - 60_000,
    startedAtMs: null,
    finishedAtMs: null,
    ...EMPTY_ATTEMPT_LOCAL_START,
    resultAcknowledged: false,
    crossings: [],
    reconciliationStatus: 'pending',
    reconciliationVersion: 0,
    ...overrides,
  };
}

function input(overrides: Partial<WidgetProjectionInput> = {}): WidgetProjectionInput {
  return {
    nowMs: NOW,
    activeMode: 'scooter',
    openAttempt: null,
    unacknowledgedResult: null,
    originName: null,
    recording: 'none',
    ...overrides,
  };
}

describe('widget projection', () => {
  it('idle shows the persisted mode and START, never expiring', () => {
    const snapshot = projectWidgetSnapshot(input({ activeMode: 'walk' }));
    assert.equal(snapshot.status, 'idle');
    assert.equal(snapshot.detail, 'Walk');
    assert.equal(snapshot.actionLabel, 'START');
    assert.equal(snapshot.actionCommand, 'start');
    assert.equal(snapshot.claimsTracking, false);
    assert.equal(snapshot.validUntilMs, null);
  });

  it('armed says waiting for departure with View ride and no timer', () => {
    const snapshot = projectWidgetSnapshot(input({ openAttempt: attempt() }));
    assert.equal(snapshot.status, 'armed');
    assert.equal(snapshot.title, 'Waiting for departure');
    assert.equal(snapshot.actionLabel, 'VIEW RIDE');
    assert.equal(snapshot.actionCommand, 'view');
    assert.equal(snapshot.startedAtMs, null);
    assert.equal(snapshot.claimsTracking, true);
    assert.equal(snapshot.validUntilMs, NOW + WIDGET_CLAIM_VALIDITY_MS);
  });

  it('armed checkpoint (partial) attempts also open the ride rather than offering START', () => {
    const snapshot = projectWidgetSnapshot(
      input({ openAttempt: attempt({ kind: 'partial', startCheckpointId: 'c1', checkpointConfigVersion: 1 }) }),
    );
    assert.equal(snapshot.status, 'armed');
    assert.equal(snapshot.actionCommand, 'view');
  });

  it('active shows mode, origin and an unknown destination with the canonical start time', () => {
    const snapshot = projectWidgetSnapshot(
      input({
        openAttempt: attempt({ lifecycle: 'active', startedAtMs: NOW - 5_000 }),
        originName: 'Home',
        activeMode: 'walk',
      }),
    );
    assert.equal(snapshot.status, 'active');
    assert.equal(snapshot.title, 'Ride active');
    assert.equal(snapshot.detail, 'Bike · Home → ?');
    assert.equal(snapshot.startedAtMs, NOW - 5_000);
    assert.equal(snapshot.actionCommand, 'view');
  });

  it('preserves the attempt mode, not the idle persisted mode, while a ride is open', () => {
    const snapshot = projectWidgetSnapshot(
      input({ openAttempt: attempt({ transportationMode: 'run' }), activeMode: 'scooter' }),
    );
    assert.equal(snapshot.detail, 'Run');
  });

  it('never invents a name: unknown origin shows Start and a long name is shortened', () => {
    const unknown = projectWidgetSnapshot(input({ openAttempt: attempt({ lifecycle: 'active', startedAtMs: NOW }) }));
    assert.equal(unknown.detail, 'Bike · Start → ?');
    const long = projectWidgetSnapshot(
      input({ openAttempt: attempt({ lifecycle: 'active', startedAtMs: NOW }), originName: 'x'.repeat(200) }),
    );
    assert.ok(long.detail.length < 60);
    assert.ok(long.detail.includes('…'));
  });

  it('a completed attempt whose reconciliation is pending is finalizing, not active', () => {
    const snapshot = projectWidgetSnapshot(
      input({
        unacknowledgedResult: attempt({ lifecycle: 'completed', validity: 'valid', startedAtMs: NOW - 9000, finishedAtMs: NOW }),
      }),
    );
    assert.equal(snapshot.status, 'finalizing');
    assert.equal(snapshot.actionLabel, 'VIEW RESULT');
    assert.equal(snapshot.startedAtMs, null);
    assert.equal(snapshot.claimsTracking, false);
    assert.equal(snapshot.validUntilMs, NOW + WIDGET_CLAIM_VALIDITY_MS);
  });

  it('failed reconciliation is honest about the unfinished result', () => {
    const snapshot = projectWidgetSnapshot(
      input({ unacknowledgedResult: attempt({ lifecycle: 'completed', reconciliationStatus: 'failed' }) }),
    );
    assert.equal(snapshot.status, 'finalizing');
    assert.equal(snapshot.title, 'Result not finalized');
  });

  it('a reconciled unacknowledged result shows View result with no PB or rank claim', () => {
    const snapshot = projectWidgetSnapshot(
      input({ unacknowledgedResult: attempt({ lifecycle: 'completed', reconciliationStatus: 'reconciled' }) }),
    );
    assert.equal(snapshot.status, 'result');
    assert.equal(snapshot.title, 'Ride finished');
    assert.doesNotMatch(JSON.stringify(snapshot), /PB|rank|record/i);
    assert.equal(snapshot.validUntilMs, null);
  });

  it('ended and abandoned (DNF) attempts are results, never active rides', () => {
    for (const lifecycle of ['ended', 'abandoned'] as const) {
      const snapshot = projectWidgetSnapshot(input({ unacknowledgedResult: attempt({ lifecycle }) }));
      assert.equal(snapshot.status, 'result', lifecycle);
      assert.equal(snapshot.claimsTracking, false);
    }
  });

  it('terminal attempts passed as the open attempt never project as active or armed', () => {
    for (const lifecycle of ['completed', 'cancelled', 'abandoned', 'ended'] as const) {
      const snapshot = projectWidgetSnapshot(input({ openAttempt: attempt({ lifecycle, startedAtMs: NOW }) }));
      assert.equal(snapshot.status, 'idle', lifecycle);
      assert.equal(snapshot.startedAtMs, null);
    }
  });

  it('acknowledgement and cancel return to idle with START and the persisted mode', () => {
    const acknowledged = projectWidgetSnapshot(
      input({ unacknowledgedResult: null, openAttempt: null, activeMode: 'run' }),
    );
    assert.equal(acknowledged.status, 'idle');
    assert.equal(acknowledged.detail, 'Run');
    assert.equal(acknowledged.startedAtMs, null);
  });

  it('route recording states are surfaced instead of a misleading START', () => {
    const recording = projectWidgetSnapshot(input({ recording: 'recording' }));
    assert.equal(recording.status, 'recording');
    assert.equal(recording.actionCommand, 'view');
    assert.equal(recording.claimsTracking, true);
    const unsaved = projectWidgetSnapshot(input({ recording: 'unsaved' }));
    assert.equal(unsaved.status, 'recording');
    assert.equal(unsaved.claimsTracking, false);
  });

  it('an open attempt wins over a stale unacknowledged result and a recording', () => {
    const snapshot = projectWidgetSnapshot(
      input({
        openAttempt: attempt(),
        unacknowledgedResult: attempt({ id: 'old', lifecycle: 'completed' }),
        recording: 'unsaved',
      }),
    );
    assert.equal(snapshot.status, 'armed');
  });

  it('contains no coordinates or trace data', () => {
    const snapshot = projectWidgetSnapshot(
      input({ openAttempt: attempt({ lifecycle: 'active', startedAtMs: NOW }), originName: 'Home' }),
    );
    assert.deepEqual(Object.keys(snapshot).sort(), [
      'actionCommand',
      'actionLabel',
      'claimsTracking',
      'detail',
      'publishedAtMs',
      'startedAtMs',
      'status',
      'title',
      'validUntilMs',
      'version',
    ]);
  });

  it('the dedupe key ignores publish/expiry times but not what the widget shows', () => {
    const a = projectWidgetSnapshot(input({ openAttempt: attempt() }));
    const later = projectWidgetSnapshot(input({ openAttempt: attempt(), nowMs: NOW + 60_000 }));
    assert.equal(widgetSnapshotKey(a), widgetSnapshotKey(later));
    const active = projectWidgetSnapshot(input({ openAttempt: attempt({ lifecycle: 'active', startedAtMs: NOW }) }));
    assert.notEqual(widgetSnapshotKey(a), widgetSnapshotKey(active));
  });
});

describe('widget command parsing', () => {
  const raw = (patch: Record<string, unknown> = {}) =>
    JSON.stringify({ id: 'c1', action: 'start', issuedAtMs: NOW, ...patch });

  it('accepts only well-formed start/view commands', () => {
    assert.deepEqual(parseWidgetCommand(raw()), { id: 'c1', action: 'start', issuedAtMs: NOW });
    assert.equal(parseWidgetCommand(raw({ action: 'view' }))?.action, 'view');
    assert.equal(parseWidgetCommand(raw({ action: 'cancel' })), null);
    assert.equal(parseWidgetCommand(raw({ id: '' })), null);
    assert.equal(parseWidgetCommand(raw({ issuedAtMs: 'x' })), null);
    assert.equal(parseWidgetCommand('not json'), null);
    assert.equal(parseWidgetCommand(null), null);
    assert.equal(parseWidgetCommand(42), null);
  });

  it('expires stale commands and tolerates small clock skew', () => {
    const command = parseWidgetCommand(raw())!;
    assert.equal(isFreshWidgetCommand(command, NOW + 1_000), true);
    assert.equal(isFreshWidgetCommand(command, NOW + WIDGET_COMMAND_TTL_MS), true);
    assert.equal(isFreshWidgetCommand(command, NOW + WIDGET_COMMAND_TTL_MS + 1), false);
    assert.equal(isFreshWidgetCommand(command, NOW - 4_000), true);
    assert.equal(isFreshWidgetCommand(command, NOW - 60_000), false);
  });
});
