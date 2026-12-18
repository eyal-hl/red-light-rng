import { Pressable, ScrollView, Text, View } from 'react-native';

import {
  addCheckpointFromPending,
  beginMoveMarker,
  cancelMove,
  clearPendingSnap,
  commitMoveFromPending,
  deleteSelectedCheckpoint,
  draftCheckpointsInOrder,
  draftValidation,
  FINISH_MARKER_ID,
  previewMapTap,
  renameSelectedCheckpoint,
  selectMarker,
  selectedMarkerLabel,
  setFinishZoneRadiusMeters,
  setStartZoneRadiusMeters,
  START_MARKER_ID,
  type CourseEditorDraft,
  type CourseMarkerId,
} from '../domain/course-editor';
import { checkpointMapPoints, parseZoneRadiusInput } from '../domain/course-layout';
import { createId } from '../domain/ids';
import { RouteMap } from '../map/RouteMap';
import {
  Card,
  DangerButton,
  PrimaryButton,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeader,
  TextField,
} from './primitives';
import { colors, SCREEN_GUTTER, spacing, typography } from './theme';

type CourseEditorScreenProps = {
  draft: CourseEditorDraft;
  busy: boolean;
  error: string | null;
  onChangeDraft: (next: CourseEditorDraft) => void;
  onSave: () => void;
  onCancel: () => void;
};

function editorStatusCopy(draft: CourseEditorDraft): string {
  const label = selectedMarkerLabel(draft);
  if (draft.mode === 'move' && label) {
    return `Moving ${label}. Tap the route to preview a new place, then PLACE HERE. Pan and pinch still move the map.`;
  }
  return 'Tap the route to preview a checkpoint. Use MOVE START or MOVE FINISH to relocate those markers. Pan and pinch to navigate; that does not place a point.';
}

function MarkerMoveButton({
  draft,
  markerId,
  label,
  busy,
  onChangeDraft,
}: {
  draft: CourseEditorDraft;
  markerId: CourseMarkerId;
  label: string;
  busy: boolean;
  onChangeDraft: (next: CourseEditorDraft) => void;
}) {
  const movingThis = draft.mode === 'move' && draft.selectedMarkerId === markerId;
  return (
    <View style={markerAction}>
      <SecondaryButton
        label={movingThis ? 'CANCEL MOVE' : label}
        width="inline"
        disabled={busy}
        onPress={() => onChangeDraft(movingThis ? cancelMove(draft) : beginMoveMarker(draft, markerId))}
      />
    </View>
  );
}

function ZoneRadiusField({
  label,
  value,
  busy,
  onChange,
}: {
  label: string;
  value: number;
  busy: boolean;
  onChange: (radiusMeters: number) => void;
}) {
  return (
    <View style={radiusField}>
      <Text style={labelText}>{label}</Text>
      <View style={radiusInputRow}>
        <TextField
          accessibilityLabel={label}
          editable={!busy}
          keyboardType="number-pad"
          inputMode="numeric"
          value={Number.isFinite(value) ? String(value) : ''}
          onChangeText={(text) => onChange(parseZoneRadiusInput(text))}
          placeholder="30"
          style={radiusInput}
        />
        <Text style={labelText}>m</Text>
      </View>
    </View>
  );
}

export function CourseEditorScreen({
  draft,
  busy,
  error,
  onChangeDraft,
  onSave,
  onCancel,
}: CourseEditorScreenProps) {
  const validation = draftValidation(draft);
  const checkpoints = checkpointMapPoints(draft.referencePath, draft.layout.checkpoints);
  const ordered = draftCheckpointsInOrder(draft);
  const selectedCheckpoint = ordered.find((checkpoint) => checkpoint.id === draft.selectedMarkerId);
  const saveDisabled = busy || !draft.dirty || !validation.valid;
  const canPlacePending = draft.pendingSnap != null && !busy;

  const footer = (
    <View style={footerRow}>
      <View style={footerSlot}>
        <SecondaryButton label="CANCEL" disabled={busy} onPress={onCancel} />
      </View>
      <View style={footerSlot}>
        <PrimaryButton label="SAVE COURSE" disabled={saveDisabled} onPress={onSave} />
      </View>
    </View>
  );

  return (
    <Screen scroll={false} footer={footer} contentStyle={editorContent}>
      <ScreenHeader title="Edit course" onBack={onCancel} backLabel="Route detail" />
      <Text style={subtitleText}>
        Map pan and pinch stay on the map. Checkpoints snap to the saved route. A route with no
        checkpoints is still valid. Auto-start and auto-finish radiuses are shown as circles.
      </Text>

      <View style={mapPane} collapsable={false}>
        <RouteMap
          path={draft.referencePath}
          startZone={draft.layout.startZone}
          finishZone={draft.layout.finishZone}
          checkpoints={checkpoints}
          previewPoint={draft.pendingSnap?.snapped ?? null}
          selectedMarkerId={draft.selectedMarkerId}
          onMapPress={(point) => {
            onChangeDraft(previewMapTap(draft, point));
          }}
          style={mapFill}
        />
      </View>

      <View style={statusBlock}>
        <Text style={draft.mode === 'move' ? cautionText : mutedText}>{editorStatusCopy(draft)}</Text>
        {draft.tapRejection ? <Text style={errorText}>{draft.tapRejection}</Text> : null}
        {draft.pendingSnap ? (
          <Card>
            <Text style={cardTitle}>
              {draft.mode === 'move'
                ? `New place for ${selectedMarkerLabel(draft) ?? 'this marker'}`
                : 'Snapped to the route'}
            </Text>
            <Text style={mutedText}>{Math.round(draft.pendingSnap.progressMeters)} m along the course</Text>
            <View style={actionRow}>
              {draft.mode === 'move' ? (
                <PrimaryButton
                  label="PLACE HERE"
                  width="inline"
                  disabled={!canPlacePending}
                  onPress={() => onChangeDraft(commitMoveFromPending(draft))}
                />
              ) : (
                <PrimaryButton
                  label="ADD CHECKPOINT HERE"
                  width="inline"
                  disabled={!canPlacePending}
                  onPress={() => onChangeDraft(addCheckpointFromPending(draft, createId))}
                />
              )}
              <SecondaryButton
                label="DISCARD TAP"
                width="inline"
                onPress={() => onChangeDraft(clearPendingSnap(draft))}
              />
            </View>
          </Card>
        ) : null}
      </View>

      <ScrollView style={controls} contentContainerStyle={controlsContent} keyboardShouldPersistTaps="handled">
        <SectionHeader title="COURSE MARKERS" />
        <Card variant={draft.selectedMarkerId === START_MARKER_ID ? 'accent' : 'default'}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select start marker"
            style={selectTarget}
            onPress={() => onChangeDraft(selectMarker(draft, START_MARKER_ID))}
          >
            <Text style={cardTitle}>Start</Text>
            <Text style={mutedText}>{Math.round(draft.layout.startProgressMeters)} m along course</Text>
          </Pressable>
          <ZoneRadiusField
            label="Auto-start radius"
            value={draft.layout.startZone.radiusMeters}
            busy={busy}
            onChange={(radiusMeters) => onChangeDraft(setStartZoneRadiusMeters(draft, radiusMeters))}
          />
          <MarkerMoveButton
            draft={draft}
            markerId={START_MARKER_ID}
            label="MOVE START"
            busy={busy}
            onChangeDraft={onChangeDraft}
          />
        </Card>
        {ordered.map((checkpoint) => (
          <Card key={checkpoint.id} variant={draft.selectedMarkerId === checkpoint.id ? 'accent' : 'default'}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Select ${checkpoint.name}`}
              style={selectTarget}
              onPress={() => onChangeDraft(selectMarker(draft, checkpoint.id))}
            >
              <Text style={cardTitle} numberOfLines={2}>
                {checkpoint.name}
              </Text>
              <Text style={mutedText}>{Math.round(checkpoint.progressMeters)} m</Text>
            </Pressable>
            <MarkerMoveButton
              draft={draft}
              markerId={checkpoint.id}
              label="MOVE"
              busy={busy}
              onChangeDraft={onChangeDraft}
            />
          </Card>
        ))}
        <Card variant={draft.selectedMarkerId === FINISH_MARKER_ID ? 'accent' : 'default'}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select finish marker"
            style={selectTarget}
            onPress={() => onChangeDraft(selectMarker(draft, FINISH_MARKER_ID))}
          >
            <Text style={cardTitle}>Finish</Text>
            <Text style={mutedText}>{Math.round(draft.layout.finishProgressMeters)} m along course</Text>
          </Pressable>
          <ZoneRadiusField
            label="Auto-finish radius"
            value={draft.layout.finishZone.radiusMeters}
            busy={busy}
            onChange={(radiusMeters) => onChangeDraft(setFinishZoneRadiusMeters(draft, radiusMeters))}
          />
          <MarkerMoveButton
            draft={draft}
            markerId={FINISH_MARKER_ID}
            label="MOVE FINISH"
            busy={busy}
            onChangeDraft={onChangeDraft}
          />
        </Card>

        {selectedCheckpoint ? (
          <Card>
            <Text style={cardTitle}>Checkpoint name</Text>
            <TextField
              accessibilityLabel="Checkpoint name"
              value={selectedCheckpoint.name}
              onChangeText={(value) => onChangeDraft(renameSelectedCheckpoint(draft, value))}
              placeholder="Checkpoint name"
            />
            <View style={actionRow}>
              <DangerButton
                label="DELETE CHECKPOINT"
                width="inline"
                onPress={() => onChangeDraft(deleteSelectedCheckpoint(draft))}
              />
            </View>
          </Card>
        ) : null}

        {!validation.valid && validation.reason ? <Text style={errorText}>{validation.reason}</Text> : null}
        {error ? <Text style={errorText}>{error}</Text> : null}
      </ScrollView>
    </Screen>
  );
}

const editorContent = { gap: spacing.sm } as const;
const mapPane = { flex: 1, minHeight: 200 } as const;
const mapFill = { flex: 1, minHeight: 200 } as const;
const statusBlock = { gap: spacing.sm } as const;
const controls = { flexGrow: 0, flexShrink: 1, maxHeight: 320, marginHorizontal: -SCREEN_GUTTER } as const;
const controlsContent = { paddingHorizontal: SCREEN_GUTTER, paddingBottom: spacing.lg } as const;
const subtitleText = { color: colors.textSoft, ...typography.caption } as const;
const cardTitle = { color: colors.text, ...typography.bodyStrong } as const;
const labelText = { color: colors.text, ...typography.bodyStrong } as const;
const mutedText = { color: colors.textMuted, ...typography.caption } as const;
const cautionText = { color: colors.caution, ...typography.caption } as const;
const errorText = { color: colors.danger, ...typography.body, marginTop: spacing.sm } as const;
const selectTarget = { minHeight: 48, justifyContent: 'center' } as const;
const markerAction = { marginTop: spacing.md, flexDirection: 'row' } as const;
const radiusField = { marginTop: spacing.md, gap: spacing.xs } as const;
const radiusInputRow = { flexDirection: 'row', alignItems: 'center', gap: spacing.sm } as const;
const radiusInput = { flex: 1 } as const;
const actionRow = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm } as const;
const footerRow = { flexDirection: 'row', gap: spacing.md } as const;
const footerSlot = { flex: 1 } as const;
