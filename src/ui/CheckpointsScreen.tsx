import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import {
  MAX_COMPETITIVE_CHECKPOINT_RADIUS_METERS,
  MIN_COMPETITIVE_CHECKPOINT_RADIUS_METERS,
  type CompetitiveCheckpoint,
  type CompetitiveCheckpointPool,
} from '../domain/competitive-checkpoint';
import { parseZoneRadiusInput } from '../domain/course-layout';
import type { LatLng } from '../domain/geo';
import { createId } from '../domain/ids';
import { placeZone, type Place } from '../domain/place';
import { RouteMap } from '../map/RouteMap';
import type { PathVariantMapLine } from '../map/path-variant-display';
import type {
  CompetitiveSegmentsService,
  SegmentPoolStatus,
  SegmentRecalculationService,
} from '../product/competitive-segments';
import {
  addCheckpoint,
  CHECKPOINT_NO_IMPACT_NOTE,
  checkpointEditorView,
  checkpointRing,
  deleteCheckpoint,
  editorItemsFromConfig,
  moveCheckpoint,
  renameCheckpoint,
  segmentPreview,
  setCheckpointCenter,
  setCheckpointRadius,
} from '../product/competitive-segments-view';
import { DeferredMapSlot } from './DeferredMapSlot';
import { SegmentRecalculationPanel } from './SegmentRecalculationPanel';
import {
  Card,
  EmptyState,
  PrimaryButton,
  Row,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeader,
  TextField,
} from './primitives';
import { colors, spacing, typography } from './theme';

type Props = {
  pool: CompetitiveCheckpointPool;
  origin: Place;
  destination: Place;
  places: Place[];
  segments: CompetitiveSegmentsService;
  recalculation: SegmentRecalculationService;
  getCurrentPosition: () => Promise<LatLng | null>;
  onBack: () => void;
  /** Called after saved checkpoints or published results so the journey screen refreshes. */
  onChanged: () => void;
};

type Placing = { kind: 'add' } | { kind: 'move'; id: string } | null;

const RING_COLOR = colors.caution;

/**
 * "Checkpoints & segments" for one journey (#81). The original start (green) and finish (red) are
 * the journey's places and are not editable here; checkpoints are ordered, named, scoped to this
 * direction and mode, and never finish a run. Every edit creates a new configuration version; the
 * impact on existing segment results is stated before saving.
 */
export function CheckpointsScreen({
  pool,
  origin,
  destination,
  places,
  segments,
  recalculation,
  getCurrentPosition,
  onBack,
  onChanged,
}: Props) {
  const [status, setStatus] = useState<SegmentPoolStatus | null>(null);
  const [items, setItems] = useState<CompetitiveCheckpoint[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [placing, setPlacing] = useState<Placing>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    const next = await segments.getPoolStatus(pool);
    if (!mounted.current) return;
    setStatus(next);
    setItems(editorItemsFromConfig(next.config));
    setLoaded(true);
  }, [pool, segments]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload]);

  const view = useMemo(
    () =>
      checkpointEditorView({
        current: status?.config ?? null,
        draft: items,
        places,
        lockReason: status?.editLockReason ?? null,
        runsWithResults: status?.currentAttemptCount ?? 0,
      }),
    [items, places, status],
  );
  const preview = useMemo(() => segmentPreview(items, origin.name, destination.name), [items, origin.name, destination.name]);
  const rings = useMemo<PathVariantMapLine[]>(
    () =>
      items.map((item) => ({
        id: item.id,
        name: item.name,
        path: checkpointRing(item.center, Number.isFinite(item.radiusMeters) ? item.radiusMeters : 0),
        color: RING_COLOR,
      })),
    [items],
  );
  const mapCheckpoints = useMemo(
    () => items.map((item) => ({ id: item.id, name: item.name, point: item.center })),
    [items],
  );

  const place = (point: LatLng) => {
    if (!view.editable) return;
    if (placing?.kind === 'add') {
      const next = addCheckpoint(items, point, origin, createId);
      setItems(next);
      setSelectedId(next.find((item) => !items.some((existing) => existing.id === item.id))?.id ?? null);
    } else if (placing?.kind === 'move') {
      setItems(setCheckpointCenter(items, placing.id, point));
    }
    setPlacing(null);
  };

  const addAtCurrentLocation = async () => {
    const point = await getCurrentPosition();
    if (!point) {
      setMessage('Could not read the current location.');
      return;
    }
    setMessage(null);
    if (placing?.kind === 'move') {
      place(point);
      return;
    }
    const next = addCheckpoint(items, point, origin, createId);
    setItems(next);
    setSelectedId(next.find((item) => !items.some((existing) => existing.id === item.id))?.id ?? null);
    setPlacing(null);
  };

  const confirmDelete = (item: CompetitiveCheckpoint) => {
    const apply = () => {
      setItems((current) => deleteCheckpoint(current, item.id));
      setSelectedId((current) => (current === item.id ? null : current));
    };
    if ((status?.currentAttemptCount ?? 0) > 0) {
      Alert.alert(`Delete ${item.name}?`, 'Existing segment results become stale when you save. Official times are not changed.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: apply },
      ]);
      return;
    }
    apply();
  };

  const performSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const result = await segments.saveCheckpoints(pool, items);
      if (!result.ok) {
        setMessage(result.reason);
        return;
      }
      await reload();
      onChanged();
      setMessage(result.changed ? 'Saved. Run Recalculate segments to time past runs.' : 'No changes to save.');
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const save = () => {
    if (!view.canSave) return;
    if (view.impactWarning) {
      Alert.alert('Save checkpoints?', view.impactWarning, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: () => void performSave() },
      ]);
      return;
    }
    void performSave();
  };

  const selectedMarker = selectedId ?? (placing?.kind === 'move' ? placing.id : null);

  return (
    <Screen
      contentStyle={{ gap: spacing.md }}
      header={<ScreenHeader title="Checkpoints & segments" onBack={onBack} backLabel="Journey" />}
    >
      <Text style={bodyText}>
        {origin.name} → {destination.name}. Checkpoints only time segments of this journey. They never end a run and
        never change official times.
      </Text>

      {view.lockReason ? (
        <Card variant="caution" accessibilityLabel="Checkpoint editing locked">
          <Text style={cautionText}>{view.lockReason}</Text>
        </Card>
      ) : null}

      <View style={mapSlot}>
        <DeferredMapSlot style={mapFill}>
          <RouteMap
            path={[]}
            pathVariants={rings}
            startZone={placeZone(origin, 'departure')}
            finishZone={placeZone(destination, 'arrival')}
            checkpoints={mapCheckpoints}
            selectedMarkerId={selectedMarker}
            onMapPress={place}
            style={mapFill}
          />
        </DeferredMapSlot>
      </View>
      <Text style={mutedText}>
        Green: start ({origin.name}). Red: finish ({destination.name}). Amber: checkpoints.
        {placing?.kind === 'add' ? ' Tap the map to place the new checkpoint.' : ''}
        {placing?.kind === 'move' ? ' Tap the map to move the selected checkpoint.' : ''}
      </Text>

      <Card variant="outlined">
        <Text style={cardTitle} numberOfLines={2}>
          START · {origin.name}
        </Text>
      </Card>
      {!loaded ? <Text style={mutedText}>Loading checkpoints…</Text> : null}
      {loaded && items.length === 0 ? (
        <EmptyState title="No checkpoints yet" message="Add one to time a part of this journey." />
      ) : null}
      {items.map((item, index) => {
        const selected = item.id === selectedId;
        return (
          <Card key={item.id} variant={selected ? 'accent' : 'default'}>
            <Row
              label={`CHECKPOINT ${index + 1}`}
              detail={selected ? 'Selected on the map' : 'Tap to select on the map'}
              onPress={() => setSelectedId(selected ? null : item.id)}
              accessibilityLabel={`Checkpoint ${index + 1}, ${item.name || 'unnamed'}, ${selected ? 'selected' : 'not selected'}`}
            />
            <TextField
              accessibilityLabel={`Checkpoint ${index + 1} name`}
              editable={view.editable}
              value={item.name}
              onChangeText={(text) => setItems((current) => renameCheckpoint(current, item.id, text))}
              placeholder="Name"
            />
            <View style={radiusRow}>
              <Text style={labelText}>Radius (m)</Text>
              <TextField
                accessibilityLabel={`Checkpoint ${index + 1} radius in meters`}
                editable={view.editable}
                keyboardType="number-pad"
                inputMode="numeric"
                value={Number.isFinite(item.radiusMeters) ? String(item.radiusMeters) : ''}
                onChangeText={(text) =>
                  setItems((current) => setCheckpointRadius(current, item.id, parseZoneRadiusInput(text)))
                }
                style={radiusInput}
              />
            </View>
            <Text style={mutedText}>
              {MIN_COMPETITIVE_CHECKPOINT_RADIUS_METERS}-{MAX_COMPETITIVE_CHECKPOINT_RADIUS_METERS} m
            </Text>
            <View style={actionRow}>
              <SecondaryButton
                label="▲"
                width="inline"
                accessibilityLabel={`Move ${item.name} earlier`}
                disabled={!view.editable || index === 0}
                onPress={() => setItems((current) => moveCheckpoint(current, item.id, 'up'))}
              />
              <SecondaryButton
                label="▼"
                width="inline"
                accessibilityLabel={`Move ${item.name} later`}
                disabled={!view.editable || index === items.length - 1}
                onPress={() => setItems((current) => moveCheckpoint(current, item.id, 'down'))}
              />
              <SecondaryButton
                label="MOVE ON MAP"
                width="inline"
                accessibilityLabel={`Move ${item.name} on the map`}
                disabled={!view.editable}
                onPress={() => setPlacing({ kind: 'move', id: item.id })}
              />
              <SecondaryButton
                label="DELETE"
                width="inline"
                accessibilityLabel={`Delete ${item.name}`}
                disabled={!view.editable}
                onPress={() => confirmDelete(item)}
              />
            </View>
          </Card>
        );
      })}
      <Card variant="outlined">
        <Text style={cardTitle} numberOfLines={2}>
          FINISH · {destination.name}
        </Text>
      </Card>

      <View style={actionRow}>
        <PrimaryButton
          label="ADD ON MAP"
          width="inline"
          disabled={!view.editable}
          onPress={() => setPlacing({ kind: 'add' })}
        />
        <SecondaryButton
          label="USE MY LOCATION"
          width="inline"
          disabled={!view.editable}
          onPress={() => void addAtCurrentLocation()}
        />
      </View>

      {view.issues.map((issue, index) => (
        <Text key={`${issue.code}-${issue.checkpointId ?? ''}-${index}`} style={errorText}>
          {issue.message}
        </Text>
      ))}

      <SectionHeader title="SEGMENTS THIS CREATES" />
      {preview.length === 0 ? (
        <Text style={mutedText}>Add a checkpoint to see the segments a run through it qualifies for.</Text>
      ) : (
        <>
          {preview.map((row) => (
            <Text key={row.key} style={bodyText}>
              {row.label}
            </Text>
          ))}
          <Text style={mutedText}>
            {origin.name} → {destination.name} stays the full-route board. A run that starts at a checkpoint only counts
            on the segments from that checkpoint onwards. Segment times can differ from the official time because a
            checkpoint is entered and left at different points.
          </Text>
        </>
      )}

      {view.impactWarning ? <Text style={cautionText}>{view.impactWarning}</Text> : null}
      {!view.impactWarning && view.changed ? <Text style={mutedText}>{CHECKPOINT_NO_IMPACT_NOTE}</Text> : null}
      {message ? <Text style={bodyText}>{message}</Text> : null}
      <View style={actionRow}>
        <PrimaryButton
          label="SAVE CHECKPOINTS"
          width="inline"
          disabled={!view.canSave || saving}
          onPress={save}
        />
        <SecondaryButton
          label="DISCARD CHANGES"
          width="inline"
          disabled={!view.changed || saving}
          onPress={() => {
            setItems(editorItemsFromConfig(status?.config ?? null));
            setPlacing(null);
            setMessage(null);
          }}
        />
      </View>

      <SegmentRecalculationPanel
        service={recalculation}
        segments={segments}
        pool={pool}
        onChanged={() => {
          void reload();
          onChanged();
        }}
      />
    </Screen>
  );
}

const mapSlot = { height: 260 } as const;
const mapFill = { flex: 1, minHeight: 200 } as const;
const bodyText = { color: colors.textSoft, ...typography.body } as const;
const mutedText = { color: colors.textMuted, ...typography.caption } as const;
const cautionText = { color: colors.caution, ...typography.body } as const;
const errorText = { color: colors.danger, ...typography.body } as const;
const cardTitle = { color: colors.text, ...typography.bodyStrong } as const;
const labelText = { color: colors.text, ...typography.bodyStrong } as const;
const radiusRow = { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm } as const;
const radiusInput = { flex: 1 } as const;
const actionRow = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm } as const;
