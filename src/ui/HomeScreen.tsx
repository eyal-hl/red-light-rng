import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { Attempt } from '../domain/attempt';
import { incompleteAttemptLabel } from '../domain/attempt';
import type { LatestResultLoad } from '../product/latest-result';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import type { Place } from '../domain/place';
import {
  TRANSPORTATION_MODES,
  transportationModeIcon,
  transportationModeLabel,
  type TransportationMode,
} from '../domain/route';
import {
  Card,
  Chip,
  ChipRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeader,
  StatusBadge,
} from './primitives';
import { lastResultCard, startReadiness } from './start-presentation';
import { colors, spacing, typography } from './theme';

type HomeScreenProps = {
  places: Place[];
  journeys: JourneyPoolSummary[];
  /** Async latest completed result (full or partial); never gates START. */
  latestResult: LatestResultLoad;
  incompleteAttempts: Attempt[];
  hiddenIncompleteAttempts: Attempt[];
  activeTransportationMode: TransportationMode;
  pendingRecording: boolean;
  pendingInterrupted: boolean;
  canStartAttempt: boolean;
  busy: boolean;
  error: string | null;
  failedReconciliationAttemptId: string | null;
  onStart: () => void;
  onChangeMode: (mode: TransportationMode) => void;
  onOpenIncomplete: (attemptId: string) => void;
  onHideIncomplete: (attemptId: string) => void;
  onRestoreIncomplete: (attemptId: string) => void;
  onOpenLastAttempt: (attemptId: string) => void;
  onOpenPending: () => void;
  onRetryReconciliation: () => void;
  /** Optional checkpoint start options (#81); absent/empty keeps the plain START flow exactly as is. */
  startPanel?: ReactNode;
};

/**
 * Start tab root. One START path (ordinary automatic flow); the compact, collapsed optional
 * checkpoint-start entry sits directly under it, then the last-result summary. The path-variant recording action lives on the Journeys tab (it is a
 * route-variant action, not part of a daily run) and was removed from here as a duplicate.
 */
export function HomeScreen({
  places,
  journeys,
  latestResult,
  incompleteAttempts,
  hiddenIncompleteAttempts,
  activeTransportationMode,
  pendingRecording,
  pendingInterrupted,
  canStartAttempt,
  busy,
  error,
  failedReconciliationAttemptId,
  onStart,
  onChangeMode,
  onOpenIncomplete,
  onHideIncomplete,
  onRestoreIncomplete,
  onOpenLastAttempt,
  onOpenPending,
  onRetryReconciliation,
  startPanel,
}: HomeScreenProps) {
  const startDisabled = busy || !canStartAttempt;
  const activePlaceCount = places.filter((place) => place.status === 'active').length;
  const [showingHidden, setShowingHidden] = useState(false);
  const readiness = startReadiness({ activePlaceCount, canStartAttempt, pendingRecording });
  const last = lastResultCard(latestResult, journeys);

  return (
    <Screen tabBarBelow contentStyle={{ gap: spacing.lg }}>
      <ScreenHeader kicker="RED LIGHT RNG" title="Ready to go?" />
      <View style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row' }}>
          <StatusBadge tone={readiness.tone} label={readiness.label} />
        </View>
        <Text style={{ ...typography.caption, color: colors.textMuted }}>{readiness.detail}</Text>
      </View>

      <Card accessibilityLabel={`Transportation mode: ${transportationModeLabel(activeTransportationMode)}`}>
        <SectionHeader title="Transportation mode" />
        <Text style={{ ...typography.heading, color: colors.text, marginBottom: spacing.sm }}>
          {transportationModeIcon(activeTransportationMode)} {transportationModeLabel(activeTransportationMode)}
        </Text>
        <ChipRow>
          {TRANSPORTATION_MODES.map((item) => (
            <Chip
              key={item.id}
              label={`${transportationModeIcon(item.id)} ${transportationModeLabel(item.id)}`}
              accessibilityLabel={`Use ${transportationModeLabel(item.id)}`}
              selected={item.id === activeTransportationMode}
              disabled={busy}
              onPress={() => onChangeMode(item.id)}
            />
          ))}
        </ChipRow>
      </Card>

      {pendingRecording ? (
        <Card variant="caution" onPress={onOpenPending} accessibilityLabel="Open unsaved recording">
          <Text style={{ ...typography.heading, color: colors.text }}>
            {pendingInterrupted ? 'Interrupted recording' : 'Unsaved recording'}
          </Text>
          <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.xs }}>
            {pendingInterrupted
              ? 'Review this partial path variant, then save or discard it.'
              : 'Finish reviewing this recording before starting another.'}
          </Text>
        </Card>
      ) : null}

      <PrimaryButton
        label="START"
        size="large"
        disabled={startDisabled}
        accessibilityHint={startDisabled ? undefined : 'Starts an automatic run from a saved place'}
        onPress={onStart}
      />

      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}

      {startPanel}

      {last ? (
        <Card
          onPress={() => onOpenLastAttempt(last.attemptId)}
          disabled={busy}
          accessibilityLabel={[
            last.heading,
            last.kindLabel,
            last.title,
            last.timeCaption,
            last.timeLabel,
            last.comparisonLabel,
            last.note,
            last.stampLabel,
            'Opens details',
          ]
            .filter(Boolean)
            .join(', ')}
        >
          <SectionHeader title={last.heading} trailing={<Text style={{ color: colors.textMuted }}>›</Text>} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={{ ...typography.bodyStrong, color: colors.text }}>
                {last.title}
              </Text>
              <Text style={{ ...typography.caption, color: colors.textMuted }}>
                {last.modeIcon} {last.modeLabel}
                {last.stampLabel ? ` · ${last.stampLabel}` : ''}
              </Text>
              {last.kindLabel ? (
                <Text style={{ ...typography.label, color: colors.caution }}>
                  ! {last.kindLabel.toUpperCase()}
                </Text>
              ) : null}
              {last.note ? (
                <Text style={{ ...typography.caption, color: colors.caution }}>{last.note}</Text>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ ...typography.display, color: colors.text, fontVariant: ['tabular-nums'] }}>
                {last.timeLabel}
              </Text>
              {last.timeCaption ? (
                <Text style={{ ...typography.caption, color: colors.textMuted }}>{last.timeCaption}</Text>
              ) : null}
              {last.comparisonLabel ? (
                <Text
                  style={{
                    ...typography.caption,
                    color: last.isPb ? colors.primary : colors.textMuted,
                  }}
                >
                  {last.isPb ? '✓ ' : ''}
                  {last.comparisonLabel}
                </Text>
              ) : null}
            </View>
          </View>
        </Card>
      ) : null}

      {incompleteAttempts.length > 0 ? (
        <View>
          <SectionHeader title="Incomplete" />
          {incompleteAttempts.map((attempt) => (
            <IncompleteAttemptCard
              key={attempt.id}
              attempt={attempt}
              busy={busy}
              actionLabel="HIDE"
              accessibilityLabel={`Hide ${incompleteAttemptLabel(attempt) ?? 'incomplete attempt'}`}
              onOpen={() => onOpenIncomplete(attempt.id)}
              onAction={() => onHideIncomplete(attempt.id)}
            />
          ))}
        </View>
      ) : null}

      {hiddenIncompleteAttempts.length > 0 ? (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showingHidden }}
            accessibilityLabel={
              showingHidden ? 'Hide hidden incomplete attempts' : 'Show hidden incomplete attempts'
            }
            onPress={() => setShowingHidden((open) => !open)}
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <Text
              style={{
                ...typography.label,
                color: colors.textMuted,
                letterSpacing: 1.2,
              }}
            >
              {showingHidden
                ? '▾ HIDDEN INCOMPLETE'
                : `▸ SHOW HIDDEN INCOMPLETE · ${hiddenIncompleteAttempts.length}`}
            </Text>
          </Pressable>
          {showingHidden
            ? hiddenIncompleteAttempts.map((attempt) => (
                <IncompleteAttemptCard
                  key={attempt.id}
                  attempt={attempt}
                  busy={busy}
                  actionLabel="RESTORE"
                  accessibilityLabel={`Restore ${incompleteAttemptLabel(attempt) ?? 'incomplete attempt'}`}
                  onOpen={() => onOpenIncomplete(attempt.id)}
                  onAction={() => onRestoreIncomplete(attempt.id)}
                />
              ))
            : null}
        </View>
      ) : null}

      {failedReconciliationAttemptId ? (
        <Card variant="caution">
          <StatusBadge tone="caution" label="Could not finish one attempt" />
          <Text style={{ ...typography.caption, color: colors.textMuted, marginVertical: spacing.sm }}>
            Retry repairs only that attempt. Historical attempts that already finished stay untouched.
          </Text>
          <PrimaryButton
            label="RETRY"
            accessibilityLabel="Retry failed attempt reconciliation"
            disabled={busy}
            onPress={onRetryReconciliation}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

function IncompleteAttemptCard({
  attempt,
  busy,
  actionLabel,
  accessibilityLabel,
  onOpen,
  onAction,
}: {
  attempt: Attempt;
  busy: boolean;
  actionLabel: string;
  accessibilityLabel: string;
  onOpen: () => void;
  onAction: () => void;
}) {
  return (
    <Card style={{ marginBottom: spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={onOpen}
        style={{ minHeight: 48, justifyContent: 'center' }}
      >
        <Text style={{ ...typography.bodyStrong, color: colors.text }}>
          {incompleteAttemptLabel(attempt) ?? 'Ended attempt'}
        </Text>
        <Text style={{ ...typography.caption, color: colors.textMuted }}>Debug trace preserved</Text>
      </Pressable>
      <View style={{ marginTop: spacing.sm }}>
        <SecondaryButton label={actionLabel} accessibilityLabel={accessibilityLabel} disabled={busy} onPress={onAction} />
      </View>
    </Card>
  );
}
