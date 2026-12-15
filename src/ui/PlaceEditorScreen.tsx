import { Text, TextInput, View } from 'react-native';

import { parseZoneRadiusInput } from '../domain/course-layout';
import {
  DEFAULT_PLACE_RADIUS_METERS,
  PLACE_ARRIVAL_RADIUS_HELP,
  PLACE_DEPARTURE_RADIUS_HELP,
  PLACE_RADIUS_PREVIEW_LEGEND,
  placeEditorPreviewZones,
} from '../domain/place';
import type { LatLng } from '../domain/geo';
import { RouteMap } from '../map/RouteMap';
import { DangerButton, PrimaryButton, Screen, ScreenHeader, SecondaryButton } from './primitives';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from './theme';

const mutedLine = { ...typography.caption, color: colors.textMuted } as const;
const inputStyle = {
  minHeight: MIN_TOUCH_TARGET,
  borderRadius: radii.sm,
  borderWidth: 1,
  borderColor: colors.separator,
  backgroundColor: colors.surface,
  color: colors.text,
  paddingHorizontal: 14,
  fontSize: 16,
} as const;

export type PlaceEditorDraft = {
  id: string | null;
  name: string;
  center: LatLng;
  departureRadiusMeters: number;
  arrivalRadiusMeters: number;
  status: 'active' | 'archived';
};

type PlaceEditorScreenProps = {
  draft: PlaceEditorDraft;
  busy: boolean;
  error: string | null;
  onChangeDraft: (draft: PlaceEditorDraft) => void;
  onUseCurrentLocation: () => void;
  onSave: () => void;
  onCancel: () => void;
  onArchive: () => void;
  onDeletePermanently: () => void;
};

function RadiusField({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: number;
  onChange: (meters: number) => void;
}) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={{ ...typography.bodyStrong, color: colors.text }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <TextInput
          accessibilityLabel={label}
          keyboardType="number-pad"
          inputMode="numeric"
          value={Number.isFinite(value) ? String(value) : ''}
          onChangeText={(text) => onChange(parseZoneRadiusInput(text) || DEFAULT_PLACE_RADIUS_METERS)}
          placeholder={String(DEFAULT_PLACE_RADIUS_METERS)}
          placeholderTextColor={colors.textMuted}
          style={[inputStyle, { flex: 1 }]}
        />
        <Text style={{ ...typography.bodyStrong, color: colors.text }}>m</Text>
      </View>
      <Text style={mutedLine}>{help}</Text>
    </View>
  );
}

export function PlaceEditorScreen({
  draft,
  busy,
  error,
  onChangeDraft,
  onUseCurrentLocation,
  onSave,
  onCancel,
  onArchive,
  onDeletePermanently,
}: PlaceEditorScreenProps) {
  const { startZone, finishZone } = placeEditorPreviewZones(draft);

  const footer = (
    <View style={{ gap: spacing.md }}>
      <PrimaryButton label="SAVE PLACE" disabled={busy} onPress={onSave} />
      <SecondaryButton label="CANCEL" disabled={busy} onPress={onCancel} />
    </View>
  );

  return (
    <Screen contentStyle={{ gap: spacing.md }} footer={footer} keyboardShouldPersistTaps="handled">
      <ScreenHeader
        title={draft.id ? 'Edit place' : 'New place'}
        kicker="Places"
        onBack={onCancel}
        backLabel="Places"
      />
      <TextInput
        accessibilityLabel="Place name"
        value={draft.name}
        onChangeText={(name) => onChangeDraft({ ...draft, name })}
        placeholder="Home"
        placeholderTextColor={colors.textMuted}
        style={inputStyle}
      />
      <View style={{ height: 260 }}>
        <RouteMap
          path={[]}
          startZone={startZone}
          finishZone={finishZone}
          onMapPress={(point) => onChangeDraft({ ...draft, center: point })}
          cameraGesturesEnabled
        />
      </View>
      <Text style={mutedLine}>Tap the map to set the center, or use your current location.</Text>
      <Text style={mutedLine}>{PLACE_RADIUS_PREVIEW_LEGEND}</Text>
      <RadiusField
        label="Departure radius"
        help={PLACE_DEPARTURE_RADIUS_HELP}
        value={draft.departureRadiusMeters}
        onChange={(departureRadiusMeters) => onChangeDraft({ ...draft, departureRadiusMeters })}
      />
      <RadiusField
        label="Arrival radius"
        help={PLACE_ARRIVAL_RADIUS_HELP}
        value={draft.arrivalRadiusMeters}
        onChange={(arrivalRadiusMeters) => onChangeDraft({ ...draft, arrivalRadiusMeters })}
      />
      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
      <SecondaryButton label="USE CURRENT LOCATION" disabled={busy} onPress={onUseCurrentLocation} />
      {draft.id ? (
        <View style={{ gap: spacing.md }}>
          {draft.status === 'active' ? (
            <SecondaryButton label="ARCHIVE" disabled={busy} onPress={onArchive} />
          ) : null}
          <DangerButton
            label="DELETE PERMANENTLY"
            accessibilityLabel={`Delete ${draft.name || 'place'} permanently`}
            disabled={busy}
            onPress={onDeletePermanently}
          />
        </View>
      ) : null}
    </Screen>
  );
}
