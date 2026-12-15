import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { checkpointMapPoints } from '../domain/course-layout';
import { formatElapsed } from '../domain/duration';
import { formatDistance, pathDistanceMeters } from '../domain/geo';
import {
  transportationModeIcon,
  transportationModeLabel,
  type Route,
} from '../domain/route';
import type { RouteCompetitiveSummary } from '../domain/attempt-analysis';
import { RouteMap } from '../map/RouteMap';
import { DeferredMapSlot } from './DeferredMapSlot';
import {
  Card,
  DangerButton,
  LoadingState,
  Row,
  Screen,
  ScreenHeader,
  SecondaryButton,
  TextField,
} from './primitives';
import { colors, spacing, typography } from './theme';

type RouteDetailScreenProps = {
  route: Route;
  summary: RouteCompetitiveSummary | null;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onEditCourse: () => void;
  onRename: (name: string) => void;
  onArchive: () => void;
  onDelete: (() => void) | null;
};

export function RouteDetailScreen({
  route,
  summary,
  busy,
  error,
  onBack,
  onEditCourse,
  onRename,
  onArchive,
  onDelete,
}: RouteDetailScreenProps) {
  const distance = pathDistanceMeters(route.referencePath);
  const checkpoints = checkpointMapPoints(route.referencePath, route.checkpoints);
  const [nameDraft, setNameDraft] = useState({ routeId: route.id, name: route.name });
  const name = nameDraft.routeId === route.id ? nameDraft.name : route.name;

  const confirmArchive = () => {
    Alert.alert(
      'Archive path variant?',
      'It will leave the journey list but attempts, geometry, and raw GPS stay on the device. The same path will not immediately reappear as a new variant.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: onArchive,
        },
      ],
    );
  };

  const confirmDelete = () => {
    Alert.alert('Delete route?', 'The saved route will be removed. The original GPS recording is kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => onDelete?.(),
      },
    ]);
  };

  const renameDisabled = busy || name.trim().length === 0 || name.trim() === route.name;

  return (
    <Screen
      contentStyle={{ gap: spacing.md }}
      header={
        <ScreenHeader
          title={route.name}
          subtitle={`${transportationModeIcon(route.transportationMode)} ${transportationModeLabel(route.transportationMode)}${
            route.kind === 'discovered' ? ' · discovered' : ''
          }`}
          onBack={onBack}
          backLabel="Journey"
        />
      }
    >
      <View style={mapSlot}>
        <DeferredMapSlot style={mapFill}>
          <RouteMap
            path={route.referencePath}
            startZone={route.startZone}
            finishZone={route.finishZone}
            checkpoints={checkpoints}
          />
        </DeferredMapSlot>
      </View>

      <TextField
        accessibilityLabel="Path variant name"
        value={name}
        onChangeText={(next) => setNameDraft({ routeId: route.id, name: next })}
        placeholder="Path name"
      />

      {summary == null ? <LoadingState label="Loading variant stats…" /> : null}

      <Card>
        <Row label="Variant PB" value={summary?.pbTimeMs == null ? '—' : formatElapsed(summary.pbTimeMs)} separator />
        <Row label="Last" value={summary?.lastTimeMs == null ? '—' : formatElapsed(summary.lastTimeMs)} separator />
        <Row label="Compatible attempts" value={String(summary?.rankedAttemptCount ?? 0)} separator />
        <Row
          label="Sum of Best"
          value={summary?.sumOfBestMs == null ? '—' : formatElapsed(summary.sumOfBestMs)}
          separator
        />
        <Row label="Distance" value={formatDistance(distance)} separator />
        <Row label="Checkpoints" value={String(route.checkpoints.length)} />
      </Card>
      <Text style={mutedText}>
        These stats are path-specific. Official journey times and the journey PB do not depend on matching
        this path.
      </Text>
      {error ? <Text style={errorText}>{error}</Text> : null}

      <View style={actionRow}>
        <SecondaryButton label="SAVE NAME" width="inline" disabled={renameDisabled} onPress={() => onRename(name)} />
        <SecondaryButton label="EDIT COURSE" width="inline" disabled={busy} onPress={onEditCourse} />
        <SecondaryButton label="ARCHIVE PATH VARIANT" width="inline" disabled={busy} onPress={confirmArchive} />
        {onDelete ? (
          <DangerButton label="DELETE PATH VARIANT" width="inline" disabled={busy} onPress={confirmDelete} />
        ) : null}
      </View>
    </Screen>
  );
}

const mapSlot = { height: 260 } as const;
const mapFill = { flex: 1, minHeight: 200 } as const;
const mutedText = { color: colors.textMuted, ...typography.caption } as const;
const errorText = { color: colors.danger, ...typography.body } as const;
const actionRow = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm } as const;
