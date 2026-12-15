import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { partitionPlacesByStatus, type Place } from '../domain/place';
import { formatDistance } from '../domain/geo';
import { Card, EmptyState, PrimaryButton, Screen, ScreenHeader, SecondaryButton, SectionHeader } from './primitives';
import { colors, MIN_TOUCH_TARGET, spacing, typography } from './theme';

type PlacesScreenProps = {
  places: Place[];
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onCreate: () => void;
  onOpenPlace: (placeId: string) => void;
  onDeletePermanently: (placeId: string) => void;
  /** True right after the user saved changed place radii/centre: offers (never runs) recalculation. */
  radiiJustChanged?: boolean;
  /** Opens Settings, where the manual recalculation (Data group) lives. */
  onOpenRecalculation?: () => void;
};

export function PlacesScreen({
  places,
  busy,
  error,
  onBack,
  onCreate,
  onOpenPlace,
  onDeletePermanently,
  radiiJustChanged = false,
  onOpenRecalculation,
}: PlacesScreenProps) {
  const { active, archived } = partitionPlacesByStatus(places);
  const [archivedExpanded, setArchivedExpanded] = useState(false);

  return (
    <Screen
      contentStyle={{ gap: spacing.md }}
      footer={<PrimaryButton label="+ NEW PLACE" disabled={busy} onPress={onCreate} />}
    >
      <ScreenHeader
        title="Places"
        kicker="Settings"
        onBack={onBack}
        backLabel="Settings"
        subtitle="Saved endpoints used for automatic start and finish. Creating or editing places is not part of START."
      />
      {radiiJustChanged && onOpenRecalculation ? (
        <Card variant="caution">
          <Text style={{ ...typography.bodyStrong, color: colors.text }}>Place geometry changed</Text>
          <Text style={{ ...typography.caption, color: colors.textSoft, marginVertical: spacing.sm }}>
            Past runs keep their old times until you recalculate them with the current radii (optional,
            manual).
          </Text>
          <SecondaryButton label="Open recalculation in Settings" onPress={onOpenRecalculation} />
        </Card>
      ) : null}
      {active.length === 0 && archived.length === 0 ? (
        <EmptyState title="No places yet" message="Add a place to use it as a start or finish." />
      ) : (
        <>
          {active.map((place) => (
            <PlaceListCard
              key={place.id}
              place={place}
              busy={busy}
              onOpenPlace={onOpenPlace}
              onDeletePermanently={onDeletePermanently}
            />
          ))}
          {archived.length > 0 ? (
            <View style={{ gap: spacing.md }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: archivedExpanded }}
                accessibilityLabel={archivedExpanded ? 'Hide archived places' : 'Show archived places'}
                onPress={() => setArchivedExpanded((open) => !open)}
                style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' }}
              >
                <SectionHeader title={archivedExpanded ? '▾ Archived' : `▸ Archived · ${archived.length}`} />
              </Pressable>
              {archivedExpanded
                ? archived.map((place) => (
                    <PlaceListCard
                      key={place.id}
                      place={place}
                      busy={busy}
                      onOpenPlace={onOpenPlace}
                      onDeletePermanently={onDeletePermanently}
                    />
                  ))
                : null}
            </View>
          ) : null}
        </>
      )}
      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
    </Screen>
  );
}

function PlaceListCard({
  place,
  busy,
  onOpenPlace,
  onDeletePermanently,
}: {
  place: Place;
  busy: boolean;
  onOpenPlace: (placeId: string) => void;
  onDeletePermanently: (placeId: string) => void;
}) {
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => onOpenPlace(place.id)}
        style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' }}
      >
        <Text style={{ ...typography.heading, color: colors.text }}>{place.name}</Text>
        <Text style={{ ...typography.caption, color: colors.textMuted }}>
          Departure {formatDistance(place.departureRadiusMeters)} · Arrival {formatDistance(place.arrivalRadiusMeters)}
          {place.status === 'archived' ? ' · archived' : ''}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${place.name} permanently`}
        disabled={busy}
        onPress={() => onDeletePermanently(place.id)}
        style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignSelf: 'flex-start' }}
      >
        <Text style={{ ...typography.label, color: colors.danger, letterSpacing: 1.2 }}>DELETE PERMANENTLY</Text>
      </Pressable>
    </Card>
  );
}
