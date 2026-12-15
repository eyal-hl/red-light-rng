import { Text, View } from 'react-native';

import {
  TRANSPORTATION_MODES,
  transportationModeIcon,
  transportationModeLabel,
  type TransportationMode,
} from '../domain/route';
import type { BackupPreview } from '../persistence/backup-format';
import type { HistoryRecalculationService } from '../product/history-recalculation';
import { BACKUP_PRIVACY_WARNING, RESTORE_CONFIRM_LABEL, RESTORE_REPLACE_WARNING } from '../product/backup-copy';
import { HistoryRecalculationPanel } from './HistoryRecalculationPanel';
import { Card, Chip, ChipRow, DangerButton, Row, Screen, ScreenHeader, SecondaryButton, SectionHeader } from './primitives';
import { settingsGroupTitle } from './settings-groups';
import { colors, spacing, typography } from './theme';

export type RestorePreviewView = {
  fileName: string;
  preview: BackupPreview;
};

type SettingsScreenProps = {
  mode: TransportationMode;
  busy: boolean;
  error: string | null;
  notice?: string | null;
  restorePreview?: RestorePreviewView | null;
  /** Number of active saved places, shown as the Places row value. */
  placeCount?: number;
  /** Manual, resumable history recalculation (Data group). Omitted when the workspace has none. */
  recalculation?: HistoryRecalculationService;
  radiiJustChanged?: boolean;
  onRecalculationPublished?: () => void;
  /** Opens the Places area (places, radii and the place editor). */
  onOpenPlaces: () => void;
  onChangeMode: (mode: TransportationMode) => void;
  onExportBackup?: () => void;
  onChooseRestoreFile?: () => void;
  onConfirmRestore?: () => void;
  onCancelRestore?: () => void;
};

export function formatBackupDate(createdAtMs: number): string {
  return new Date(createdAtMs).toLocaleString();
}

const mutedLine = { ...typography.caption, color: colors.textMuted } as const;

export function SettingsScreen({
  mode,
  busy,
  error,
  notice = null,
  restorePreview = null,
  placeCount,
  recalculation,
  radiiJustChanged = false,
  onRecalculationPublished,
  onOpenPlaces,
  onChangeMode,
  onExportBackup,
  onChooseRestoreFile,
  onConfirmRestore,
  onCancelRestore,
}: SettingsScreenProps) {
  const counts = restorePreview?.preview.counts;
  return (
    <Screen tabBarBelow contentStyle={{ gap: spacing.md }}>
      <ScreenHeader title="Settings" kicker="Red Light RNG" />

      <SectionHeader title={settingsGroupTitle('your-world')} />
      <Card>
        <Row
          label="Places"
          detail="Saved places, departure and arrival radii"
          value={placeCount != null ? String(placeCount) : undefined}
          trailing={<Text style={{ ...typography.heading, color: colors.textMuted }}>›</Text>}
          disabled={busy}
          onPress={onOpenPlaces}
        />
      </Card>
      <Card>
        <Text style={{ ...typography.bodyStrong, color: colors.text }}>Transportation mode</Text>
        <Text style={{ ...mutedLine, marginBottom: spacing.sm }}>
          Active mode for START. Changing this does not add a chooser to the live run.
        </Text>
        <ChipRow>
          {TRANSPORTATION_MODES.map((item) => (
            <Chip
              key={item.id}
              label={`${transportationModeIcon(item.id)} ${transportationModeLabel(item.id)}`}
              selected={item.id === mode}
              disabled={busy}
              onPress={() => onChangeMode(item.id)}
            />
          ))}
        </ChipRow>
      </Card>

      <SectionHeader title={settingsGroupTitle('data')} />
      {recalculation ? (
        <HistoryRecalculationPanel
          service={recalculation}
          radiiJustChanged={radiiJustChanged}
          onPublished={onRecalculationPublished ?? (() => {})}
        />
      ) : null}
      {onExportBackup && onChooseRestoreFile ? (
        <Card>
          <Text style={{ ...typography.bodyStrong, color: colors.text }}>Backup</Text>
          <Text style={{ ...mutedLine, marginBottom: spacing.sm }}>{BACKUP_PRIVACY_WARNING}</Text>
          <View style={{ gap: spacing.md }}>
            <SecondaryButton label="Export backup" disabled={busy} onPress={onExportBackup} />
            <SecondaryButton label="Restore backup" disabled={busy} onPress={onChooseRestoreFile} />
          </View>
        </Card>
      ) : null}

      {restorePreview && counts ? (
        <Card variant="caution">
          <SectionHeader title="Backup preview" />
          <Text style={{ ...typography.body, color: colors.text }}>{restorePreview.fileName}</Text>
          <Text style={mutedLine}>Format version: {restorePreview.preview.formatVersion}</Text>
          <Text style={mutedLine}>Created: {formatBackupDate(restorePreview.preview.createdAtMs)}</Text>
          <Text style={mutedLine}>
            From app {restorePreview.preview.appVersion} (database schema {restorePreview.preview.schemaVersion})
          </Text>
          <Text style={mutedLine}>Places: {counts.places}</Text>
          <Text style={mutedLine}>Routes / path variants: {counts.routes}</Text>
          <Text style={mutedLine}>Attempts: {counts.attempts}</Text>
          <Text style={mutedLine}>Tracking sessions: {counts.tracking_sessions}</Text>
          <Text style={mutedLine}>GPS samples: {counts.location_samples}</Text>
          <Text style={{ ...typography.bodyStrong, color: colors.danger, marginVertical: spacing.sm }}>
            {RESTORE_REPLACE_WARNING}
          </Text>
          <View style={{ gap: spacing.md }}>
            <DangerButton label={RESTORE_CONFIRM_LABEL} disabled={busy} onPress={() => onConfirmRestore?.()} />
            <SecondaryButton label="Cancel" disabled={busy} onPress={() => onCancelRestore?.()} />
          </View>
        </Card>
      ) : null}

      {notice ? <Text style={mutedLine}>{notice}</Text> : null}
      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
    </Screen>
  );
}
