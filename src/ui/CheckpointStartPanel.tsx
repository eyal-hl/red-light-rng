import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { CompetitiveCheckpointPool } from '../domain/competitive-checkpoint';
import type { LatLng } from '../domain/geo';
import { placeZone } from '../domain/place';
import {
  FULL_ROUTE_START,
  nearestStartJourney,
  sameStartSelection,
  startBoardPreview,
  suggestStartSelection,
  type StartOptionsJourney,
  type StartSelection,
} from '../domain/start-options';
import type { TransportationMode } from '../domain/route';
import { RouteMap } from '../map/RouteMap';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import { DeferredMapSlot } from './DeferredMapSlot';
import { Card, Chip, ChipRow, SecondaryButton, SectionHeader } from './primitives';
import { styles } from './styles';
import { colors, spacing, typography } from './theme';

type Props = {
  segments: CompetitiveSegmentsService;
  mode: TransportationMode;
  getCurrentPosition: () => Promise<LatLng | null>;
  disabled: boolean;
  /** Arms a partial attempt for the chosen checkpoint. */
  onStartAtCheckpoint: (pool: CompetitiveCheckpointPool, checkpointId: string) => void;
};

/**
 * Start options for journeys with competitive checkpoints (#81). Renders NOTHING when no journey of
 * the active mode has checkpoints, so the plain START flow is exactly the default. "Full route" is
 * that same START (origin detected automatically); "Start at <checkpoint>" arms a partial run.
 * A location-aware suggestion is preselected but can always be overridden. Checkpoints are never
 * finish places; the run finishes at the journey's destination. Collapsed by default to one compact
 * 48dp+ row under START; the chooser, map and board preview mount only after a deliberate tap.
 */
export function CheckpointStartPanel({ segments, mode, getCurrentPosition, disabled, onStartAtCheckpoint }: Props) {
  const [journeys, setJourneys] = useState<StartOptionsJourney[] | null>(null);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [journeyKey, setJourneyKey] = useState<string | null>(null);
  const [override, setOverride] = useState<{ journey: string; selection: StartSelection } | null>(null);
  // Collapsed by default: ordinary START stays one tap and the map/controls never push it down.
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const options = await segments.listStartOptions(mode);
      if (cancelled) return;
      setJourneys(options);
      if (options.length === 0) return;
      // The position is only read when there is something to suggest; failures just mean "no suggestion".
      const fix = await getCurrentPosition().catch(() => null);
      if (!cancelled) setPosition(fix);
    })().catch(() => {
      if (!cancelled) setJourneys([]);
    });
    return () => {
      cancelled = true;
    };
  }, [segments, mode, getCurrentPosition]);

  const nearest = useMemo(() => nearestStartJourney(position, journeys ?? []), [journeys, position]);
  const activeJourney =
    (journeys ?? []).find((item) => `${item.pool.originPlaceId}|${item.pool.destinationPlaceId}` === journeyKey) ?? nearest;
  const activeKey = activeJourney ? `${activeJourney.pool.originPlaceId}|${activeJourney.pool.destinationPlaceId}` : null;
  const suggestion = useMemo<StartSelection>(
    () =>
      activeJourney
        ? suggestStartSelection({ position, origin: activeJourney.origin, checkpoints: activeJourney.checkpoints })
        : FULL_ROUTE_START,
    [activeJourney, position],
  );
  const selection = override && override.journey === activeKey ? override.selection : suggestion;

  if (!journeys || journeys.length === 0 || !activeJourney || activeKey == null) {
    return null;
  }
  const preview = startBoardPreview({
    selection,
    checkpoints: activeJourney.checkpoints,
    originName: activeJourney.originName,
    destinationName: activeJourney.destinationName,
  });
  const selectedCheckpoint =
    selection.kind === 'checkpoint' ? activeJourney.checkpoints.find((item) => item.id === selection.checkpointId) : null;
  const options: { label: string; value: StartSelection }[] = [
    { label: 'Full route', value: FULL_ROUTE_START },
    ...activeJourney.checkpoints.map((item) => ({
      label: `Start at ${item.name}`,
      value: { kind: 'checkpoint', checkpointId: item.id } as StartSelection,
    })),
  ];

  const selectedName = selection.kind === 'checkpoint' ? selectedCheckpoint?.name ?? null : null;
  const summary =
    suggestion.kind === 'checkpoint' && position != null
      ? `Suggested: ${activeJourney.checkpoints.find((item) => item.id === suggestion.checkpointId)?.name ?? 'checkpoint'}`
      : `Optional · ${activeJourney.originName} → ${activeJourney.destinationName}`;

  if (!expanded) {
    return (
      <Card
        onPress={() => setExpanded(true)}
        accessibilityLabel={`Start at checkpoint, optional. ${summary}. Expands the checkpoint start options`}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 32 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...typography.bodyStrong, color: colors.text }}>Start at checkpoint</Text>
            <Text numberOfLines={2} style={{ ...typography.caption, color: colors.textMuted }}>
              {selectedName ? `Selected: ${selectedName}` : summary}
            </Text>
          </View>
          <Text style={{ ...typography.caption, color: colors.textMuted }}>▾ Options</Text>
        </View>
      </Card>
    );
  }

  return (
    <Card accessibilityLabel="Checkpoint starts">
      <SectionHeader
        title="Competitive start"
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Collapse checkpoint start options"
            onPress={() => setExpanded(false)}
            style={{ minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-end' }}
          >
            <Text style={{ ...typography.caption, color: colors.textMuted }}>▴ Hide</Text>
          </Pressable>
        }
      />
      <Text style={{ ...typography.caption, color: colors.textMuted, marginBottom: spacing.sm }}>
        Optional. Full route is the normal START above.
      </Text>
      {journeys.length > 1 ? (
        <ChipRow>
          {journeys.map((item) => {
            const key = `${item.pool.originPlaceId}|${item.pool.destinationPlaceId}`;
            return (
              <Chip
                key={key}
                label={`${item.originName} → ${item.destinationName}`}
                selected={key === activeKey}
                onPress={() => setJourneyKey(key)}
              />
            );
          })}
        </ChipRow>
      ) : (
        <Text style={{ ...typography.bodyStrong, color: colors.text }}>
          {activeJourney.originName} → {activeJourney.destinationName}
        </Text>
      )}
      <View style={{ marginTop: spacing.sm }}>
        <ChipRow>
          {options.map((option) => {
            const selected = sameStartSelection(option.value, selection);
            const suggested = sameStartSelection(option.value, suggestion) && position != null;
            return (
              <Chip
                key={option.value.kind === 'full' ? 'full' : option.value.checkpointId}
                label={`${option.label}${suggested ? ' · suggested' : ''}`}
                selected={selected}
                onPress={() => setOverride({ journey: activeKey, selection: option.value })}
              />
            );
          })}
        </ChipRow>
      </View>
      <View style={styles.mapSlot}>
        <DeferredMapSlot style={styles.editorMap}>
          <RouteMap
            path={[]}
            startZone={placeZone(activeJourney.origin, 'departure')}
            finishZone={placeZone(activeJourney.destination, 'arrival')}
            checkpoints={activeJourney.checkpoints.map((item) => ({ id: item.id, name: item.name, point: item.center }))}
            selectedMarkerId={selectedCheckpoint?.id ?? null}
            previewPoint={position}
            cameraGesturesEnabled={false}
            style={styles.editorMap}
          />
        </DeferredMapSlot>
      </View>
      <SectionHeader title="Boards this run counts on" />
      {selection.kind === 'full' ? (
        <Text style={{ ...typography.caption, color: colors.textSoft }}>
          {activeJourney.originName} → {activeJourney.destinationName} (full-route board)
        </Text>
      ) : null}
      {preview.map((row) => (
        <Text key={row.key} style={{ ...typography.caption, color: colors.textSoft }}>
          {row.label}
        </Text>
      ))}
      {selectedCheckpoint ? (
        <>
          <Text style={{ ...typography.caption, color: colors.textMuted, marginVertical: spacing.sm }}>
            Timing starts when you leave {selectedCheckpoint.name} toward {activeJourney.destinationName}. Walking to it is
            not timed, and passing other checkpoints never ends the run. It finishes at {activeJourney.destinationName}. This
            run never counts on the full-route board.
          </Text>
          <SecondaryButton
            label={`START AT ${selectedCheckpoint.name.toUpperCase()}`}
            disabled={disabled}
            onPress={() => onStartAtCheckpoint(activeJourney.pool, selectedCheckpoint.id)}
          />
        </>
      ) : (
        <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.sm }}>
          Full route uses the normal START above.
        </Text>
      )}
    </Card>
  );
}
