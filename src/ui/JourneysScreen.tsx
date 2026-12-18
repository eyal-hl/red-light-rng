import { Text, View } from 'react-native';

import type { JourneyPoolSummary } from '../domain/journey-analysis';
import type { TransportationMode } from '../domain/route';
import { journeyCardViews, type JourneyCardView } from './journey-view';
import { Card, EmptyState, Screen, ScreenHeader, SecondaryButton, StatValue } from './primitives';
import { colors, spacing, typography } from './theme';

type JourneysScreenProps = {
  journeys: JourneyPoolSummary[];
  canStartNewRecording: boolean;
  busy: boolean;
  error: string | null;
  onOpenJourney: (originPlaceId: string, destinationPlaceId: string, mode: TransportationMode) => void;
  onRecordPathVariant: () => void;
};

function JourneyCard({ card, onPress }: { card: JourneyCardView; onPress: () => void }) {
  const summaryParts = [card.attemptsLabel, card.lastLabel ? `last ${card.lastLabel}` : null].filter(Boolean);
  return (
    <Card
      onPress={onPress}
      accessibilityLabel={[
        card.title,
        card.modeLabel,
        card.pbLabel ? `Personal best ${card.pbLabel}` : null,
        ...summaryParts,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ ...typography.heading, color: colors.text }}>
            {card.title}
          </Text>
          <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.xxs }}>
            {card.modeIcon} {card.modeLabel}
          </Text>
        </View>
        {card.pbLabel ? <StatValue value={card.pbLabel} label="PB" size="heading" align="center" /> : null}
      </View>
      <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.sm }}>
        {summaryParts.join(' · ')}
        {card.lastStampLabel ? ` · ${card.lastStampLabel}` : ''}
      </Text>
    </Card>
  );
}

/**
 * Journeys tab root. One compact card per directional journey + mode pool, read only from the
 * already-loaded home snapshot (no loads on mount). Pools are never merged: PB, attempts and the
 * last result on a card all belong to that card's own direction and mode.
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
  const cards = journeyCardViews(journeys);
  return (
    <Screen tabBarBelow contentStyle={{ gap: spacing.md }}>
      <ScreenHeader title="Journeys" kicker="Red Light RNG" />
      {cards.length === 0 ? (
        <EmptyState
          title="No journeys yet"
          message="Complete a START to see Home → Work history here."
        />
      ) : (
        journeys.map((journey, index) => (
          <JourneyCard
            key={cards[index]!.key}
            card={cards[index]!}
            onPress={() =>
              onOpenJourney(journey.originPlaceId, journey.destinationPlaceId, journey.transportationMode)
            }
          />
        ))
      )}
      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
      <SecondaryButton
        label="RECORD PATH VARIANT"
        disabled={recordDisabled}
        onPress={onRecordPathVariant}
      />
    </Screen>
  );
}
