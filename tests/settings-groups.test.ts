import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { SETTINGS_GROUPS, settingsGroupTitle } from '../src/ui/settings-groups';
import { systemBackAction } from '../src/ui/system-back';

const settings = readFileSync('src/ui/SettingsScreen.tsx', 'utf8');
const places = readFileSync('src/ui/PlacesScreen.tsx', 'utf8');
const editor = readFileSync('src/ui/PlaceEditorScreen.tsx', 'utf8');
const panel = readFileSync('src/ui/HistoryRecalculationPanel.tsx', 'utf8');
const appRoot = readFileSync('src/ui/AppRoot.tsx', 'utf8');

describe('settings regrouping (redesign stage 5)', () => {
  it('groups every pre-existing settings entry under Your world and Data', () => {
    const all = SETTINGS_GROUPS.flatMap((group) => group.entries);
    assert.deepEqual(
      [...all].sort(),
      ['export-backup', 'places', 'recalculate-history', 'restore-backup', 'transportation-mode'],
    );
    assert.deepEqual(SETTINGS_GROUPS.map((group) => group.title), ['Your world', 'Data']);
    assert.match(settings, /settingsGroupTitle\('your-world'\)/);
    assert.match(settings, /settingsGroupTitle\('data'\)/);
    assert.equal(settingsGroupTitle('data'), 'Data');
    // Places, mode, recalculation and backup/restore all remain wired.
    assert.match(settings, /onPress=\{onOpenPlaces\}/);
    assert.match(settings, /onChangeMode\(item\.id\)/);
    assert.match(settings, /<HistoryRecalculationPanel/);
    assert.match(settings, /label="Export backup"[^>]*onPress=\{onExportBackup\}/s);
    assert.match(settings, /label="Restore backup"[^>]*onPress=\{onChooseRestoreFile\}/s);
  });

  it('adds no placeholder, tracking or advanced entries that have no backing feature', () => {
    for (const group of SETTINGS_GROUPS) {
      assert.notEqual(group.id as string, 'tracking');
      assert.notEqual(group.id as string, 'advanced');
    }
    assert.doesNotMatch(settings, /coming soon|not yet|TODO|placeholder|Technical diagnostics|Advanced/i);
    assert.doesNotMatch(settings, /title="Tracking"|>Tracking</);
  });

  it('keeps the restore replace confirmation and its warning copy', () => {
    assert.match(settings, /RESTORE_REPLACE_WARNING/);
    assert.match(settings, /RESTORE_CONFIRM_LABEL/);
    assert.match(settings, /onConfirmRestore/);
    assert.match(settings, /onCancelRestore/);
    // The replace confirmation is only reachable from the preview card, never directly.
    assert.match(settings, /restorePreview && counts/);
    assert.match(appRoot, /onConfirmRestore=\{confirmRestore\}/);
  });

  it('keeps recalculation manual with progress, cancel, retry and interlock controls', () => {
    for (const label of [
      'RECALCULATE HISTORY',
      'CONFIRM RECALCULATION',
      'NOT NOW',
      'RESUME',
      'CANCEL RECALCULATION',
      'RETRY FAILED',
    ]) {
      assert.ok(panel.includes(label), label);
    }
    assert.match(panel, /Finish or cancel the current run before recalculating history\./);
    assert.match(panel, /preview\.openAttempt \|\| preview\.candidateCount === 0/);
    assert.match(panel, /RECALCULATION_CONFIRM_WARNING/);
    assert.match(panel, /service\.cancel\(\)/);
    assert.match(panel, /service\.retryFailed\(\)/);
  });

  it('mounts the recalculation panel only in Settings and nudges from Places', () => {
    assert.doesNotMatch(places, /HistoryRecalculationPanel/);
    assert.match(places, /onOpenRecalculation/);
    assert.match(appRoot, /onOpenRecalculation=\{leavePlacesToSettings\}/);
    assert.match(appRoot, /recalculation=\{workspace\.recalculation\}/);
  });

  it('keeps independent departure and arrival radii in the place editor', () => {
    assert.match(editor, /label="Departure radius"/);
    assert.match(editor, /label="Arrival radius"/);
    assert.match(editor, /departureRadiusMeters/);
    assert.match(editor, /arrivalRadiusMeters/);
  });

  it('keeps hardware back: place editor -> Places -> Settings -> Start', () => {
    assert.equal(systemBackAction('place-editor'), 'leavePlaceEditor');
    assert.equal(systemBackAction('places'), 'leavePlacesToSettings');
    assert.equal(systemBackAction('settings'), 'leaveToHome');
    assert.equal(systemBackAction('home'), 'none');
    assert.match(appRoot, /onBack=\{leavePlacesToSettings\}/);
    assert.match(appRoot, /onCancel=\{leavePlaceEditor\}/);
  });
});
