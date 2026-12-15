import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { formatElapsed, recordingElapsedMs } from '../domain/duration';
import { formatFixAge } from '../domain/session';
import type { TrackingState } from '../domain/tracking-state';
import {
  Card,
  DangerButton,
  PrimaryButton,
  Screen,
  ScreenHeader,
  SecondaryButton,
  StatValue,
  StatusBadge,
} from './primitives';
import { colors, spacing, typography } from './theme';
import { useForegroundNow } from './use-foreground-now';

type RecordingScreenProps = {
  state: TrackingState;
  busy: boolean;
  error: string | null;
  onFinish: () => void;
  onCancel: () => void;
  onEndAndReview: () => void;
};

export function RecordingScreen({
  state,
  busy,
  error,
  onFinish,
  onCancel,
  onEndAndReview,
}: RecordingScreenProps) {
  // Foreground-only presentation clock: no 1 s timer runs while the app is backgrounded or locked.
  // It never touches the recording itself.
  const nowMs = useForegroundNow();
  const [detailsOpen, setDetailsOpen] = useState(false);

  const startedAtMs = state.startedAtMs ?? nowMs;
  const elapsed = formatElapsed(recordingElapsedMs(startedAtMs, nowMs));
  const finishDisabled = busy;
  const showPartialAction = state.gpsHealth === 'stale' || state.lastError != null;
  const errorText = error ?? state.lastError;

  return (
    <Screen
      contentStyle={{ gap: spacing.lg }}
      footer={
        <View style={{ gap: spacing.sm }}>
          <PrimaryButton label="FINISH RECORDING" disabled={finishDisabled} onPress={onFinish} />
          {showPartialAction ? (
            <SecondaryButton
              label="END AND REVIEW PARTIAL RECORDING"
              disabled={busy}
              onPress={onEndAndReview}
            />
          ) : null}
          <DangerButton label="Cancel" disabled={busy} onPress={onCancel} />
        </View>
      }
    >
      <ScreenHeader kicker="RECORDING ROUTE" title="Recording a path variant" />
      <View style={{ flexDirection: 'row' }}>
        <StatusBadge tone="info" icon="●" label="Recording" />
      </View>
      <StatValue value={elapsed} label="Elapsed" size="hero" accessibilityLabel={`Recording elapsed ${elapsed}`} />
      <Text style={{ ...typography.caption, color: colors.textMuted }}>
        You can lock your phone and put it in your pocket.
      </Text>

      {state.gpsHealth === 'waiting_for_first_fix' ? (
        <Card variant="caution">
          <StatusBadge tone="caution" label="Waiting for first GPS fix." />
        </Card>
      ) : null}
      {state.gpsHealth === 'stale' && state.lastSampleAtMs != null ? (
        <Card variant="caution">
          <Text style={{ ...typography.body, color: colors.caution }}>
            No recent GPS fixes ({formatFixAge(state.lastSampleAtMs, nowMs)}). You can still finish recording.
          </Text>
        </Card>
      ) : null}
      {state.lastWarning ? (
        <Card variant="caution">
          <Text style={{ ...typography.body, color: colors.caution }}>{state.lastWarning}</Text>
        </Card>
      ) : null}
      {errorText ? <Text style={{ ...typography.body, color: colors.danger }}>{errorText}</Text> : null}

      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: detailsOpen }}
          accessibilityLabel={detailsOpen ? 'Hide recording details' : 'Show recording details'}
          onPress={() => setDetailsOpen((open) => !open)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={{ ...typography.label, color: colors.textMuted, letterSpacing: 1.2 }}>
            {detailsOpen ? '▾ DETAILS' : '▸ DETAILS'}
          </Text>
        </Pressable>
        {detailsOpen ? (
          <Text style={{ ...typography.caption, color: colors.textSoft }}>{state.pointCount} GPS points</Text>
        ) : null}
      </View>
    </Screen>
  );
}
