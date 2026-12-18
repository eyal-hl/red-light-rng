import { isOpenAttempt, type Attempt } from './attempt';
import { transportationModeLabel, type TransportationMode } from './route';

/**
 * Android home-screen widget display state (#87).
 *
 * This is a minimal, read-only projection of COMMITTED lifecycle state. It carries no coordinates,
 * traces, timings or rankings, never writes anything, and never decides what the app does: the
 * widget's START/View taps are only requests that the app revalidates against canonical state.
 * The native widget renders these fields verbatim and only adds time-of-day captions and the
 * stale/unknown fallback (which it derives from `validUntilMs` and the device boot count).
 */

export type WidgetStatus =
  | 'idle'
  | 'armed'
  | 'active'
  | 'finalizing'
  | 'result'
  | 'recording'
  | 'unknown';

/** What a tap on the widget's action button asks the app to do. */
export type WidgetCommandAction = 'start' | 'view';

export type WidgetRecordingState = 'none' | 'recording' | 'unsaved';

export type WidgetProjectionInput = {
  nowMs: number;
  /** Persisted active transportation mode; used for the idle state. */
  activeMode: TransportationMode;
  /** The single open (armed or active) attempt, if any. */
  openAttempt: Attempt | null;
  /** The newest unacknowledged finished attempt, if any. */
  unacknowledgedResult: Attempt | null;
  /** Resolved start place / checkpoint name of the open attempt, when known. */
  originName: string | null;
  /** A route-creation recording is in progress / waiting to be reviewed. */
  recording: WidgetRecordingState;
};

export type WidgetSnapshot = {
  version: 1;
  status: WidgetStatus;
  title: string;
  detail: string;
  /** Canonical start time of an active ride; presentation only (a static "Started HH:mm" caption). */
  startedAtMs: number | null;
  actionLabel: string;
  actionCommand: WidgetCommandAction;
  /** The state claims the phone is waiting/timing/recording; invalid after a reboot or force-stop. */
  claimsTracking: boolean;
  /** When this snapshot was computed (epoch ms). */
  publishedAtMs: number;
  /** After this instant the native widget must show the unknown/stale state instead; null = never. */
  validUntilMs: number | null;
};

/**
 * Process death, force-stop and reboot can leave a widget showing an old armed/active state with
 * nothing refreshing it. Any claim that something is in flight is therefore only trusted for a
 * bounded time after it was last published (and never across a reboot, see the native renderer).
 */
export const WIDGET_CLAIM_VALIDITY_MS = 12 * 60 * 60 * 1000;

/** A widget START request older than this is ignored instead of arming a ride the user forgot. */
export const WIDGET_COMMAND_TTL_MS = 2 * 60 * 1000;

/** Kept in sync with the native `strings.xml` fallbacks by a test. */
export const WIDGET_UNKNOWN_TITLE = 'Status unknown';
export const WIDGET_UNKNOWN_DETAIL = 'Open Red Light RNG to refresh.';
export const WIDGET_SETUP_TITLE = 'Red Light RNG';
export const WIDGET_SETUP_DETAIL = 'Open the app to get set up.';
export const WIDGET_OPEN_LABEL = 'OPEN';

const MAX_NAME_CHARS = 40;

function shortName(name: string | null): string | null {
  const trimmed = name?.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.length > MAX_NAME_CHARS ? `${trimmed.slice(0, MAX_NAME_CHARS - 1)}…` : trimmed;
}

function finishedAttemptSnapshot(attempt: Attempt): Pick<WidgetSnapshot, 'status' | 'title' | 'detail'> {
  const mode = transportationModeLabel(attempt.transportationMode);
  if (attempt.lifecycle === 'completed') {
    if (attempt.reconciliationStatus === 'pending') {
      return { status: 'finalizing', title: 'Finishing ride', detail: `${mode} · Preparing your result` };
    }
    if (attempt.reconciliationStatus === 'failed') {
      return { status: 'finalizing', title: 'Result not finalized', detail: `${mode} · Open to finish it` };
    }
    return { status: 'result', title: 'Ride finished', detail: `${mode} · Result ready` };
  }
  if (attempt.lifecycle === 'ended') {
    return { status: 'result', title: 'Ride ended early', detail: `${mode} · Incomplete ride` };
  }
  return { status: 'result', title: 'Ride interrupted', detail: `${mode} · Recording stopped early` };
}

/**
 * Pure projection of committed lifecycle state into the widget display snapshot. Precedence: an open
 * attempt, then an unacknowledged finished attempt, then a route recording, then idle. Terminal
 * lifecycles (completed / cancelled / DNS / DNF / abandoned) never project as active.
 */
export function projectWidgetSnapshot(input: WidgetProjectionInput): WidgetSnapshot {
  const base = { version: 1 as const, publishedAtMs: input.nowMs };
  const open = input.openAttempt && isOpenAttempt(input.openAttempt) ? input.openAttempt : null;

  if (open) {
    const mode = transportationModeLabel(open.transportationMode);
    const validUntilMs = input.nowMs + WIDGET_CLAIM_VALIDITY_MS;
    if (open.lifecycle === 'active') {
      const origin = shortName(input.originName);
      return {
        ...base,
        status: 'active',
        title: 'Ride active',
        detail: origin ? `${mode} · ${origin} → ?` : `${mode} · Start → ?`,
        startedAtMs: open.startedAtMs,
        actionLabel: 'VIEW RIDE',
        actionCommand: 'view',
        claimsTracking: true,
        validUntilMs,
      };
    }
    return {
      ...base,
      status: 'armed',
      title: 'Waiting for departure',
      detail: mode,
      startedAtMs: null,
      actionLabel: 'VIEW RIDE',
      actionCommand: 'view',
      claimsTracking: true,
      validUntilMs,
    };
  }

  const finished = input.unacknowledgedResult;
  if (finished && !isOpenAttempt(finished)) {
    const display = finishedAttemptSnapshot(finished);
    return {
      ...base,
      ...display,
      startedAtMs: null,
      actionLabel: 'VIEW RESULT',
      actionCommand: 'view',
      claimsTracking: false,
      validUntilMs: display.status === 'finalizing' ? input.nowMs + WIDGET_CLAIM_VALIDITY_MS : null,
    };
  }

  if (input.recording !== 'none') {
    return {
      ...base,
      status: 'recording',
      title: input.recording === 'recording' ? 'Recording a route' : 'Unsaved route recording',
      detail: input.recording === 'recording' ? 'Open the app to finish it' : 'Open the app to save or discard it',
      startedAtMs: null,
      actionLabel: WIDGET_OPEN_LABEL,
      actionCommand: 'view',
      claimsTracking: input.recording === 'recording',
      validUntilMs: input.recording === 'recording' ? input.nowMs + WIDGET_CLAIM_VALIDITY_MS : null,
    };
  }

  return {
    ...base,
    status: 'idle',
    title: 'Ready',
    detail: transportationModeLabel(input.activeMode),
    startedAtMs: null,
    actionLabel: 'START',
    actionCommand: 'start',
    claimsTracking: false,
    validUntilMs: null,
  };
}

/**
 * Identity of what the widget SHOWS, excluding the publish/expiry timestamps, so a status that did
 * not change is never rewritten (no per-GPS-sample updates).
 */
export function widgetSnapshotKey(snapshot: WidgetSnapshot): string {
  return JSON.stringify([
    snapshot.version,
    snapshot.status,
    snapshot.title,
    snapshot.detail,
    snapshot.startedAtMs,
    snapshot.actionLabel,
    snapshot.actionCommand,
    snapshot.claimsTracking,
  ]);
}

export type WidgetCommand = {
  id: string;
  action: WidgetCommandAction;
  issuedAtMs: number;
};

const COMMAND_CLOCK_SKEW_MS = 5_000;

/** Parses the native take-and-clear payload; anything malformed is dropped. */
export function parseWidgetCommand(raw: unknown): WidgetCommand | null {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<WidgetCommand> | null;
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      parsed.id.length === 0 ||
      (parsed.action !== 'start' && parsed.action !== 'view') ||
      typeof parsed.issuedAtMs !== 'number' ||
      !Number.isFinite(parsed.issuedAtMs)
    ) {
      return null;
    }
    return { id: parsed.id, action: parsed.action, issuedAtMs: parsed.issuedAtMs };
  } catch {
    return null;
  }
}

export function isFreshWidgetCommand(command: WidgetCommand, nowMs: number): boolean {
  const age = nowMs - command.issuedAtMs;
  return age >= -COMMAND_CLOCK_SKEW_MS && age <= WIDGET_COMMAND_TTL_MS;
}
