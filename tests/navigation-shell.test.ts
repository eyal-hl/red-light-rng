import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  TAB_ROOT_SCREEN,
  isFocusedFlow,
  isTabBarVisible,
  resolveTabSelection,
  rootTabForScreen,
} from '../src/ui/navigation-shell';
import { systemBackAction, type AppScreenKind } from '../src/ui/system-back';
import { ROOT_TABS } from '../src/ui/theme';

const ALL_KINDS: AppScreenKind[] = [
  'loading', 'init-error', 'home', 'journeys', 'recording', 'review', 'places', 'place-editor',
  'settings', 'journey', 'detail', 'editor', 'history', 'attempt', 'attempt-result',
  'attempt-detail', 'checkpoints',
];

describe('navigation shell tab mapping', () => {
  it('maps Start to home, Journeys to the journey list and Settings to settings', () => {
    assert.deepEqual(TAB_ROOT_SCREEN, { start: 'home', journeys: 'journeys', settings: 'settings' });
    assert.deepEqual(ROOT_TABS.map((tab) => tab.id), ['start', 'journeys', 'settings']);
    assert.equal(rootTabForScreen('home'), 'start');
    assert.equal(rootTabForScreen('journeys'), 'journeys');
    assert.equal(rootTabForScreen('settings'), 'settings');
    for (const tab of ROOT_TABS) {
      assert.equal(rootTabForScreen(TAB_ROOT_SCREEN[tab.id]), tab.id);
    }
  });

  it('shows the tab bar on exactly the three root screens', () => {
    const visible = ALL_KINDS.filter(isTabBarVisible);
    assert.deepEqual(visible, ['home', 'journeys', 'settings']);
  });

  it('hides the tab bar in every focused flow and pushed screen, including armed/active and results', () => {
    for (const kind of ['attempt', 'attempt-result', 'attempt-detail', 'recording', 'review', 'loading', 'init-error',
      'places', 'place-editor', 'journey', 'detail', 'editor', 'history', 'checkpoints'] as const) {
      assert.equal(isTabBarVisible(kind), false, kind);
    }
    for (const kind of ['attempt', 'attempt-result', 'attempt-detail', 'recording', 'review'] as const) {
      assert.equal(isFocusedFlow(kind), true, kind);
    }
    assert.equal(isFocusedFlow('home'), false);
  });

  it('never allows a tab switch from armed/active or any non-root screen', () => {
    for (const kind of ALL_KINDS.filter((k) => !isTabBarVisible(k))) {
      for (const tab of ROOT_TABS) {
        assert.deepEqual(resolveTabSelection(kind, tab.id), { action: 'none' }, `${kind}->${tab.id}`);
      }
    }
  });

  it('switches between root tabs and ignores re-selecting the active tab', () => {
    assert.deepEqual(resolveTabSelection('home', 'journeys'), { action: 'open', tab: 'journeys', screen: 'journeys' });
    assert.deepEqual(resolveTabSelection('journeys', 'settings'), { action: 'open', tab: 'settings', screen: 'settings' });
    assert.deepEqual(resolveTabSelection('settings', 'start'), { action: 'open', tab: 'start', screen: 'home' });
    for (const tab of ROOT_TABS) {
      assert.deepEqual(resolveTabSelection(TAB_ROOT_SCREEN[tab.id], tab.id), { action: 'none' });
    }
  });

  it('back from every non-Start root tab goes to Start; Start still lets Android exit', () => {
    assert.equal(systemBackAction('home'), 'none');
    assert.equal(systemBackAction('journeys'), 'leaveToHome');
    assert.equal(systemBackAction('settings'), 'leaveToHome');
  });

  it('keeps focused-flow back actions unchanged', () => {
    assert.equal(systemBackAction('attempt'), 'inspectAttempt');
    assert.equal(systemBackAction('attempt-result'), 'acknowledgeAttemptResult');
    assert.equal(systemBackAction('recording'), 'cancelRecording');
    assert.equal(systemBackAction('review'), 'leaveToHome');
  });
});

describe('navigation shell wiring', () => {
  const appRoot = readFileSync('src/ui/AppRoot.tsx', 'utf8');

  it('renders the tab bar only through the visibility rule and disables it while busy', () => {
    assert.match(appRoot, /isTabBarVisible\(screen\.kind\)/);
    assert.match(appRoot, /<BottomTabBar activeTab=\{tabBarTab\} onSelect=\{onSelectTab\} disabled=\{busy\}/);
    assert.match(appRoot, /resolveTabSelection\(screenRef\.current\.kind, tab\)/);
  });

  it('keeps startup/resume precedence and a single START path', () => {
    assert.match(appRoot, /if \(snapshot\.activeAttempt\) \{\s*await showAttempt/);
    assert.match(appRoot, /resultExitDestination\(attempt\)/);
    assert.equal((appRoot.match(/onStart=\{/g) ?? []).length, 1);
    const home = readFileSync('src/ui/HomeScreen.tsx', 'utf8');
    assert.equal((home.match(/label="START"/g) ?? []).length, 1);
    assert.doesNotMatch(home, />START</);
    assert.doesNotMatch(readFileSync('src/ui/JourneysScreen.tsx', 'utf8'), />START</);
  });

  it('keeps Places, Settings and journey list reachable from the roots', () => {
    assert.match(readFileSync('src/ui/SettingsScreen.tsx', 'utf8'), /onPress=\{onOpenPlaces\}/);
    assert.match(readFileSync('src/ui/JourneysScreen.tsx', 'utf8'), /onOpenJourney\(/);
    // Stage 4: the duplicate RECORD PATH VARIANT left Start; it stays on the Journeys tab and dashboard.
    assert.doesNotMatch(readFileSync('src/ui/HomeScreen.tsx', 'utf8'), /RECORD PATH VARIANT|onRecordPathVariant/);
    assert.match(readFileSync('src/ui/JourneysScreen.tsx', 'utf8'), /RECORD PATH VARIANT/);
    assert.match(readFileSync('src/ui/JourneysScreen.tsx', 'utf8'), /onPress=\{onRecordPathVariant\}/);
  });
});
