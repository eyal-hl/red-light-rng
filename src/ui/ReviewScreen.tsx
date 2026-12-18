import { Text, View } from 'react-native';

import { formatElapsed, reviewDurationMs } from '../domain/duration';
import { formatDistance } from '../domain/geo';
import type { TransportationMode } from '../domain/route';
import { TRANSPORTATION_MODES } from '../domain/route';
import type { RouteDerivation } from '../domain/route-derivation';
import { RouteMap } from '../map/RouteMap';
import type { TrackingSessionRecord } from '../persistence/location-sample-store';
import {
  Card,
  Chip,
  ChipRow,
  PrimaryButton,
  Row,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeader,
  TextField,
} from './primitives';
import { colors, spacing, typography } from './theme';

type ReviewScreenProps = {
  session: TrackingSessionRecord;
  rawPointCount: number;
  derivation: RouteDerivation;
  name: string;
  mode: TransportationMode;
  busy: boolean;
  error: string | null;
  onChangeName: (value: string) => void;
  onChangeMode: (mode: TransportationMode) => void;
  onSave: () => void;
  onDiscard: () => void;
  onBack: () => void;
};

export function ReviewScreen({
  session,
  rawPointCount,
  derivation,
  name,
  mode,
  busy,
  error,
  onChangeName,
  onChangeMode,
  onSave,
  onDiscard,
  onBack,
}: ReviewScreenProps) {
  const durationMs = reviewDurationMs(session);
  const saveDisabled = busy || !derivation.saveable || name.trim().length === 0;

  const footer = (
    <View style={{ gap: spacing.sm }}>
      <PrimaryButton label="SAVE ROUTE" disabled={saveDisabled} onPress={onSave} />
      <SecondaryButton label="DISCARD" disabled={busy} onPress={onDiscard} />
    </View>
  );

  return (
    <Screen
      contentStyle={{ gap: spacing.md }}
      footer={footer}
      header={<ScreenHeader title="Review recording" onBack={onBack} backLabel="Start" />}
    >
      {session.captureOutcome === 'interrupted' ? (
        <Card variant="caution">
          <Text style={cautionText}>This recording was interrupted. The captured path may be incomplete.</Text>
        </Card>
      ) : null}

      <View style={mapSlot}>
        <RouteMap
          path={derivation.referencePath}
          startZone={derivation.startZone}
          finishZone={derivation.finishZone}
        />
      </View>

      <Card>
        <Row
          label="Distance"
          value={derivation.saveable ? formatDistance(derivation.distanceMeters) : '—'}
          separator
        />
        <Row label="Recorded" value={durationMs == null ? '—' : formatElapsed(durationMs)} separator />
        <Row label="GPS points" value={String(rawPointCount)} />
      </Card>

      {!derivation.saveable ? (
        <Text style={cautionText}>
          {derivation.reason ?? 'This recording is too short or low-quality to save as a route.'}
        </Text>
      ) : null}

      <SectionHeader title="Route name" />
      <TextField
        accessibilityLabel="Route name"
        value={name}
        onChangeText={onChangeName}
        placeholder="Home → Work"
      />

      <SectionHeader title="Mode" />
      <ChipRow>
        {TRANSPORTATION_MODES.map((item) => (
          <Chip
            key={item.id}
            label={`${item.icon} ${item.label}`}
            accessibilityLabel={item.label}
            selected={item.id === mode}
            onPress={() => onChangeMode(item.id)}
          />
        ))}
      </ChipRow>

      {error ? <Text style={errorText}>{error}</Text> : null}
    </Screen>
  );
}

const mapSlot = { height: 260 } as const;
const cautionText = { color: colors.caution, ...typography.body } as const;
const errorText = { color: colors.danger, ...typography.body } as const;
