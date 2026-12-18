/**
 * Settings information architecture (redesign 2.0, stage 5). Only entries that exist and work today
 * are listed: there are no GPS/timing sliders, no global developer-tools screen and no app-info
 * screen in the baseline, so the Tracking and App/Advanced groups are intentionally absent
 * (spec risk #7). Per-attempt diagnostics stay reachable from Analysis. Add a group here only
 * together with a real, working control.
 */
export type SettingsGroupId = 'your-world' | 'data';

export type SettingsEntryId =
  | 'places'
  | 'transportation-mode'
  | 'recalculate-history'
  | 'export-backup'
  | 'restore-backup';

export type SettingsGroup = {
  id: SettingsGroupId;
  title: string;
  entries: readonly SettingsEntryId[];
};

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { id: 'your-world', title: 'Your world', entries: ['places', 'transportation-mode'] },
  { id: 'data', title: 'Data', entries: ['recalculate-history', 'export-backup', 'restore-backup'] },
];

export function settingsGroupTitle(id: SettingsGroupId): string {
  return SETTINGS_GROUPS.find((group) => group.id === id)!.title;
}
