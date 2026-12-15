import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { Attempt } from '../domain/attempt';
import { formatTimeOfDay } from '../domain/duration';
import { formatGpsReadinessLabel, type GpsReadiness } from '../domain/gps-readiness';
import type { PlaceStartZoneStatus } from '../domain/place-timing';
import { AttemptLiveMap } from '../map/AttemptLiveMap';
import type { AttemptLiveMapData } from '../domain/attempt-live-map';
import { activeElapsedMs, formatActiveElapsed } from './elapsed';
import { DangerButton, Screen, ScreenHeader, SecondaryButton, StatValue, StatusBadge } from './primitives';
import { colors, spacing, typography, type StatusTone } from './theme';
import { useForegroundNow } from './use-foreground-now';

type AttemptScreenProps = {
  originName: string | null;
  attempt: Attempt;
  gpsReadiness: GpsReadiness;
  startZoneStatus: PlaceStartZoneStatus;
  liveMap: AttemptLiveMapData;
  busy: boolean;
  error: string | null;
  onEndAndInspect: () => void;
  onCancel: () => void;
};

function startZoneLabel(status: PlaceStartZoneStatus): string {
  if (status.status === 'inside' && status.placeName) {
    return `IN START ZONE — ${status.placeName.toUpperCase()}`;
  }
  if (status.status === 'inside') {
    return 'IN START ZONE';
  }
  if (status.status === 'outside') {
    return 'OUTSIDE START ZONE';
  }
  return 'LOCATING…';
}

/** Plain-language GPS state; the accuracy number lives in the collapsed details. */
function gpsBadge(readiness: GpsReadiness): { tone: StatusTone; label: string } {
  if (readiness.state === 'good') return { tone: 'success', label: 'GPS good' };
  if (readiness.state === 'poor') return { tone: 'caution', label: 'GPS signal weak' };
  return { tone: 'caution', label: 'Waiting for GPS' };
}

function startZoneTone(status: PlaceStartZoneStatus): StatusTone {
  return status.status === 'inside' ? 'success' : 'neutral';
}

/**
 * Passive elapsed display. It owns its own foreground-only ticker so only this node re-renders
 * each second, nothing else depends on it, and it is entirely separate from the AppRoot attempt
 * poll that drives the move to the result. It is presentation derived from the canonical start;
 * the official result is only set at the finish.
 */
function ElapsedDisplay({ attempt }: { attempt: Attempt }) {
  const nowMs = useForegroundNow();
  const elapsed = activeElapsedMs(attempt, nowMs);
  if (elapsed == null) {
    return null;
  }
  const text = formatActiveElapsed(elapsed);
  return (
    <View style={{ gap: spacing.xs }}>
      <StatValue value={text} label="Elapsed" size="hero" accessibilityLabel={`Elapsed ${text}`} />
      <Text style={{ ...typography.caption, color: colors.textMuted }}>
        Running clock only. The official time is set when the run finishes.
      </Text>
    </View>
  );
}

export function AttemptScreen({
  originName,
  attempt,
  gpsReadiness,
  startZoneStatus,
  liveMap,
  busy,
  error,
  onEndAndInspect,
  onCancel,
}: AttemptScreenProps) {
  const armed = attempt.lifecycle === 'armed';
  // A checkpoint start (#81): `originName` is then the checkpoint's name.
  const partial = attempt.kind === 'partial';
  const activeTitle = originName ? `${originName} → ?` : 'Journey';
  const readinessLabel = formatGpsReadinessLabel(gpsReadiness);
  const gps = gpsBadge(gpsReadiness);
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <Screen
      contentStyle={{ gap: spacing.lg }}
      footer={
        <AttemptActions
          busy={busy}
          onEndAndInspect={onEndAndInspect}
          onCancel={onCancel}
        />
      }
    >
      <ScreenHeader
        kicker={
          partial ? (armed ? 'ARMED · CHECKPOINT START' : 'RUN ACTIVE · CHECKPOINT START') : armed ? 'ARMED' : 'RUN ACTIVE'
        }
        title={armed ? (partial && originName ? `Waiting to leave ${originName}` : 'Waiting for start') : activeTitle}
      />
      <View style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row' }}>
          {armed ? (
            <StatusBadge tone="caution" label="Waiting for departure" />
          ) : (
            <StatusBadge tone="success" label="Run active" />
          )}
        </View>
        {armed ? (
          <Text style={{ ...typography.body, color: colors.textSoft }}>
            {partial
              ? 'Put the phone away. Timing starts when you leave the checkpoint toward your destination. The walk to it is not timed.'
              : 'Put the phone away. Official timing starts after genuine departure from a saved place.'}
          </Text>
        ) : attempt.startedAtMs != null ? (
          <Text style={{ ...typography.caption, color: colors.textMuted }}>
            Started automatically at {formatTimeOfDay(attempt.startedAtMs)}
          </Text>
        ) : null}
      </View>

      {armed ? (
        <View style={{ gap: spacing.sm }}>
          <View
            accessible
            accessibilityLabel={`GPS readiness: ${readinessLabel}`}
            style={{ flexDirection: 'row' }}
          >
            <StatusBadge tone={gps.tone} label={gps.label} />
          </View>
          <View
            accessible
            accessibilityLabel={`Start zone: ${startZoneLabel(startZoneStatus)}`}
            style={{ flexDirection: 'row' }}
          >
            <StatusBadge tone={startZoneTone(startZoneStatus)} label={startZoneLabel(startZoneStatus)} />
          </View>
        </View>
      ) : (
        <ElapsedDisplay attempt={attempt} />
      )}

      <AttemptLiveMap
        lifecycle={armed ? 'armed' : 'active'}
        liveMap={liveMap}
        startZoneStatus={startZoneStatus}
      />

      <Text style={{ ...typography.caption, color: colors.textMuted }}>
        You can lock your phone and put it in your pocket.
      </Text>

      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: detailsOpen }}
          accessibilityLabel={detailsOpen ? 'Hide GPS details' : 'Show GPS details'}
          onPress={() => setDetailsOpen((open) => !open)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={{ ...typography.label, color: colors.textMuted, letterSpacing: 1.2 }}>
            {detailsOpen ? '▾ GPS DETAILS' : '▸ GPS DETAILS'}
          </Text>
        </Pressable>
        {detailsOpen ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={{ ...typography.caption, color: colors.textSoft }}>{readinessLabel}</Text>
            <Text style={{ ...typography.caption, color: colors.textSoft }}>{startZoneLabel(startZoneStatus)}</Text>
            {startZoneStatus.distanceMeters != null ? (
              <Text style={{ ...typography.caption, color: colors.textSoft }}>
                Distance to place: {Math.round(startZoneStatus.distanceMeters)} m
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
    </Screen>
  );
}

/** Sticky footer, outside the map and its error boundary: always reachable, never obstructed. */
function AttemptActions({
  busy,
  onEndAndInspect,
  onCancel,
}: {
  busy: boolean;
  onEndAndInspect: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={{ gap: spacing.sm }}>
      <SecondaryButton label="END & INSPECT" disabled={busy} onPress={onEndAndInspect} />
      <DangerButton label="Cancel" disabled={busy} onPress={onCancel} />
    </View>
  );
}
