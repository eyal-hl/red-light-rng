import { Pressable, ScrollView, Text, View } from 'react-native';

import { formatElapsed } from '../domain/duration';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import {
  transportationModeIcon,
  transportationModeLabel,
  type TransportationMode,
} from '../domain/route';
import { styles } from './styles';

type JourneysScreenProps = {
  journeys: JourneyPoolSummary[];
  canStartNewRecording: boolean;
  busy: boolean;
  error: string | null;
  onOpenJourney: (originPlaceId: string, destinationPlaceId: string, mode: TransportationMode) => void;
  onRecordPathVariant: () => void;
};

/**
 * Journeys tab root (redesign stage 1): the journey list that used to live on Home, unchanged in
 * content. Stage 3 restyles it. Reads only the already-loaded home snapshot; no loads on mount.
 */
export function JourneysScreen({
  journeys,
  canStartNewRecording,
  busy,
  error,
  onOpenJourney,
  onRecordPathVariant,
}: JourneysScreenProps) {
  const recordDisabled = busy || !canStartNewRecording;
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>RED LIGHT RNG</Text>
        <Text style={styles.title}>Journeys</Text>
        {journeys.length === 0 ? (
          <Text style={styles.emptyText}>No journeys yet. Complete a START to see Home → Work history here.</Text>
        ) : (
          journeys.map((journey) => (
            <Pressable
              key={`${journey.originPlaceId}:${journey.destinationPlaceId}:${journey.transportationMode}`}
              accessibilityRole="button"
              onPress={() =>
                onOpenJourney(journey.originPlaceId, journey.destinationPlaceId, journey.transportationMode)
              }
              style={styles.card}
            >
              <Text style={styles.cardTitle}>{journey.title}</Text>
              <Text style={styles.cardMeta}>
                {transportationModeIcon(journey.transportationMode)}{' '}
                {transportationModeLabel(journey.transportationMode)}
                {journey.pbTimeMs == null ? '' : ` · PB ${formatElapsed(journey.pbTimeMs)}`}
                {` · ${journey.rankedAttemptCount} ranked`}
              </Text>
            </Pressable>
          ))
        )}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={recordDisabled}
            onPress={onRecordPathVariant}
            style={[styles.button, styles.secondaryButton, recordDisabled ? styles.disabledButton : null]}
          >
            <Text style={styles.buttonText}>RECORD PATH VARIANT</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
