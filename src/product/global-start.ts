import type { Attempt } from '../domain/attempt';
import type { WidgetCommand } from '../domain/widget-state';
import type { ArmAttemptResult } from './attempt-runtime';

/**
 * The single canonical global START entry point. The in-app START button and the Android widget
 * START (#87) both go through here, so neither can bypass the runtime's permission checks, recording
 * and open-session interlocks, persisted-mode handling or its serialized arming. START arms
 * observation only; it never starts official timing.
 */
export type GlobalStartSource = 'in-app' | 'widget';

export type GlobalStartOutcome =
  /** A new attempt was armed AND persisted (never reported before `createAttempt` committed). */
  | { kind: 'armed'; attempt: Attempt }
  /** Widget only: an attempt was already armed/active, so its ride is opened instead of arming another. */
  | { kind: 'existing'; attempt: Attempt }
  /** START is not possible right now; `reason` is the existing user-facing explanation. */
  | { kind: 'blocked'; reason: string };

export type GlobalStartHost = {
  startAttempt(): Promise<ArmAttemptResult>;
  getOpenAttempt(): Promise<Attempt | null>;
};

export async function runGlobalStart(
  host: GlobalStartHost,
  source: GlobalStartSource,
): Promise<GlobalStartOutcome> {
  const result = await host.startAttempt();
  if (result.ok) {
    return { kind: 'armed', attempt: result.attempt };
  }
  if (source === 'widget' && result.code === 'already-open') {
    // A stale/duplicate/concurrent widget START: never arm another ride, open the existing one.
    const open = await host.getOpenAttempt();
    if (open) {
      return { kind: 'existing', attempt: open };
    }
  }
  return { kind: 'blocked', reason: result.reason };
}

export type WidgetCommandOutcome = GlobalStartOutcome | { kind: 'navigate-only' };

/**
 * The only screen from which a widget START may arm a ride (#87). Cold start and resume both use
 * this predicate. A START consumed while any other screen is open (place editor, settings, course
 * editor, ...) is dropped rather than run: arming there could replace unsaved edits, and routing to
 * home would discard them too. Nothing is armed silently; the user simply taps START again from home.
 */
export function isWidgetStartScreen(screenKind: string): boolean {
  return screenKind === 'home';
}

/**
 * Executes a consumed widget command. `appIsIdle` is the app's own routing verdict after startup /
 * resume reconciliation: when the app already routed to an armed/active ride, a pending result or a
 * recording flow, a START tap is just navigation and starts nothing. View taps never start.
 */
export async function executeWidgetCommand(
  command: WidgetCommand,
  host: GlobalStartHost,
  appIsIdle: boolean,
): Promise<WidgetCommandOutcome> {
  if (command.action !== 'start' || !appIsIdle) {
    return { kind: 'navigate-only' };
  }
  return runGlobalStart(host, 'widget');
}
