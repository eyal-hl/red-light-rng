import type { RootTabId } from './theme';
import type { AppScreenKind } from './system-back';

/**
 * Red Light RNG 2.0 navigation shell (issue #85, stage 1). Pure and render-free so the node test
 * runner can pin it. The shell is presentation and routing only: it never reads or changes
 * tracking, attempt, ranking or persistence state.
 *
 * Three root destinations (Start | Journeys | Settings) show the bottom tab bar. Everything else
 * is either a pushed screen with a contextual back (places, journey, history, route detail,
 * checkpoints, editors) or a focused flow without tabs (recording, review, armed/active attempt,
 * just-finished result, historical attempt detail, loading, init-error).
 */

/** Screen kind hosting each root tab. Start is the existing `home` screen. */
export const TAB_ROOT_SCREEN: Readonly<Record<RootTabId, AppScreenKind>> = {
  start: 'home',
  journeys: 'journeys',
  settings: 'settings',
};

/** The tab a root screen belongs to, or null when the screen is not a tab root. */
export function rootTabForScreen(kind: AppScreenKind): RootTabId | null {
  switch (kind) {
    case 'home':
      return 'start';
    case 'journeys':
      return 'journeys';
    case 'settings':
      return 'settings';
    default:
      return null;
  }
}

/**
 * The tab bar is rendered on root screens only. Armed/active attempts, recording, review, results,
 * editors, pushed detail screens and the loading/init-error states never show it, so a tab switch
 * is structurally impossible while an attempt is armed or active.
 */
export function isTabBarVisible(kind: AppScreenKind): boolean {
  return rootTabForScreen(kind) !== null;
}

export type TabSelection =
  | { action: 'none' }
  | { action: 'open'; tab: RootTabId; screen: AppScreenKind };

/**
 * Decide what selecting `tab` does from `kind`. Selecting the already-active tab, or selecting any
 * tab from a screen that is not a tab root (focused flows, pushed screens), does nothing.
 */
export function resolveTabSelection(kind: AppScreenKind, tab: RootTabId): TabSelection {
  const current = rootTabForScreen(kind);
  if (current === null || current === tab) {
    return { action: 'none' };
  }
  return { action: 'open', tab, screen: TAB_ROOT_SCREEN[tab] };
}

/** Focused flows that own the whole screen; leaving them is explicit (END, Cancel, Done, Save/Discard). */
export function isFocusedFlow(kind: AppScreenKind): boolean {
  return (
    kind === 'recording' ||
    kind === 'review' ||
    kind === 'attempt' ||
    kind === 'attempt-result' ||
    kind === 'attempt-detail'
  );
}
