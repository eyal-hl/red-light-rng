import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { competitiveStartedAtMs, type Attempt } from '../domain/attempt';
import { formatElapsed, formatTimeOfDay } from '../domain/duration';
import { PATH_ANALYTICS_UNAVAILABLE_MESSAGE } from '../domain/journey-analysis';
import { TRANSPORTATION_MODES, transportationModeLabel, type TransportationMode } from '../domain/route';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import { PotentialRecordPanel } from './PotentialRecordPanel';
import { StartCorrectionPanel } from './StartCorrectionPanel';
import {
  Card,
  Chip,
  ChipRow,
  ErrorState,
  LoadingState,
  PrimaryButton,
  Row,
  Screen,
  SecondaryButton,
  SectionHeader,
  StatValue,
  StatusBadge,
} from './primitives';
import type { ResultPresentation } from './result-presentation';
import { STATUS_TONES, colors, spacing, typography } from './theme';

export type ResultScreenProps = {
  presentation: ResultPresentation;
  attempt: Attempt;
  /** Official PB time of the pool, shown in the details when the headline analysis has loaded. */
  pbTimeMs: number | null;
  busy: boolean;
  error: string | null;
  /** Label of the sticky primary action: DONE (just finished) or BACK (history detail). */
  doneLabel: string;
  pathAnalyticsError: string | null;
  onDone: () => void;
  onViewAnalysis: () => void;
  onRetryPathAnalytics?: () => void;
  segments?: CompetitiveSegmentsService;
  /** The shared segment view failed to load: a partial / corrected hero depends on it. */
  segmentsFailed?: boolean;
  onRetrySegments?: () => void;
  onApplyStartCorrection?: (attemptId: string, checkpointId: string) => void;
  onRevertStartCorrection?: (attemptId: string) => void;
  onChangeMode?: (mode: TransportationMode) => void;
  onHideIncomplete?: () => void;
  onRestoreIncomplete?: () => void;
  /** Present only when sharing is eligible and the preview is closed. */
  onShare: (() => void) | null;
  /** The existing #84 share preview, when open (replaces the body; Done stays available). */
  sharePanel: ReactNode | null;
};

/**
 * The redesigned completed result (redesign 2.0 stage 2). The first viewport carries the status,
 * the effective competitive route name, the large official/effective time and the record state;
 * analysis and diagnostics live on their own screens. Done / Back and Share are in a sticky
 * footer that never depends on any analytics load. All decisions come from the pure
 * `selectResultPresentation`; this component only lays them out.
 */
export function ResultScreen({
  presentation,
  attempt,
  pbTimeMs,
  busy,
  error,
  doneLabel,
  pathAnalyticsError,
  onDone,
  onViewAnalysis,
  onRetryPathAnalytics,
  segments,
  segmentsFailed = false,
  onRetrySegments,
  onApplyStartCorrection,
  onRevertStartCorrection,
  onChangeMode,
  onHideIncomplete,
  onRestoreIncomplete,
  onShare,
  sharePanel,
}: ResultScreenProps) {
  const completed = attempt.lifecycle === 'completed';
  const { hero, record } = presentation;
  const footer = (
    <View style={footerRow}>
      {onShare ? (
        <View style={shareSlot}>
          <SecondaryButton label="Share" accessibilityLabel="Share this result" disabled={busy} onPress={onShare} />
        </View>
      ) : null}
      <View style={doneSlot}>
        <PrimaryButton
          label={doneLabel === 'DONE' ? 'Done' : doneLabel === 'BACK' ? 'Back' : doneLabel}
          accessibilityLabel={doneLabel}
          onPress={onDone}
        />
      </View>
    </View>
  );

  if (sharePanel) {
    return <Screen footer={footer}>{sharePanel}</Screen>;
  }

  return (
    <Screen footer={footer}>
      <View style={badgeRow}>
        <StatusBadge tone={presentation.status.tone} label={presentation.status.label} />
        {presentation.scopeLabel ? (
          <StatusBadge tone={presentation.mode === 'corrected' ? 'caution' : 'info'} label={presentation.scopeLabel} />
        ) : null}
      </View>
      <Text accessibilityRole="header" numberOfLines={2} style={routeNameStyle}>
        {presentation.routeName}
      </Text>

      {hero.state === 'time' ? (
        <View style={heroBlock}>
          <StatValue
            size="hero"
            align="center"
            label={hero.caption}
            value={hero.text}
            accessibilityLabel={`${hero.caption}, ${hero.spoken}`}
          />
        </View>
      ) : hero.state === 'pending' ? (
        <View style={heroBlock}>
          <StatValue size="hero" align="center" value={hero.text} accessibilityLabel="Time pending" />
          <Text style={centerMuted}>{hero.message}</Text>
        </View>
      ) : hero.message ? (
        <Text style={centerMuted}>{hero.message}</Text>
      ) : null}

      {presentation.provenanceSummary ? <Text style={centerMuted}>{presentation.provenanceSummary}</Text> : null}

      {record.kind !== 'none' ? (
        <View style={recordBlock} accessibilityLabel="Record">
          {record.headline ? (
            record.trophy ? (
              <StatusBadge tone="success" icon="🏆" label={record.headline} />
            ) : (
              <Text style={recordHeadline}>{record.headline}</Text>
            )
          ) : null}
          {record.comparison ? (
            <Text
              style={[
                recordComparison,
                { color: record.comparisonTone === 'success' ? STATUS_TONES.success.fg : colors.textSoft },
              ]}
            >
              {record.comparison}
            </Text>
          ) : null}
          {record.rankText ? <Text style={recordRank}>{record.rankText}</Text> : null}
          {record.statusLine ? <Text style={centerMuted}>{record.statusLine}</Text> : null}
        </View>
      ) : null}

      {presentation.incompleteMessage ? (
        <Card variant="outlined" style={sectionGap}>
          <Text style={bodyText}>{presentation.incompleteMessage}</Text>
        </Card>
      ) : null}

      {segments && completed && (presentation.mode === 'partial' || presentation.mode === 'corrected') ? (
        <View style={sectionGap}>
          <PotentialRecordPanel
            key={`potential-${attempt.id}-${attempt.startCorrection?.crossingAtMs ?? 'none'}`}
            service={segments}
            attempt={attempt}
          />
        </View>
      ) : null}

      {segments && onApplyStartCorrection && onRevertStartCorrection && completed ? (
        <View style={sectionGap}>
          <StartCorrectionPanel
            key={`correction-${attempt.id}-${attempt.startCorrection?.crossingAtMs ?? 'none'}`}
            service={segments}
            attempt={attempt}
            busy={busy}
            onApply={onApplyStartCorrection}
            onRevert={onRevertStartCorrection}
          />
        </View>
      ) : null}

      {segmentsFailed && onRetrySegments && (presentation.mode === 'partial' || presentation.mode === 'corrected') ? (
        <View style={sectionGap}>
          <ErrorState title="Segment result could not be loaded" onRetry={onRetrySegments} retryLabel="Retry" />
        </View>
      ) : null}

      {presentation.analysisStatus === 'pending' ? <LoadingState label="Loading path analytics…" /> : null}
      {presentation.analysisStatus === 'error' ? (
        <View style={sectionGap}>
          <ErrorState
            title="Path analytics failed"
            message={pathAnalyticsError ?? undefined}
            onRetry={onRetryPathAnalytics}
            retryLabel="Retry"
          />
        </View>
      ) : null}
      {presentation.analysisStatus === 'unavailable' ? (
        <Text style={[centerMuted, { color: colors.caution }]}>{PATH_ANALYTICS_UNAVAILABLE_MESSAGE}</Text>
      ) : null}

      <View style={sectionGap}>
        <SecondaryButton label="View analysis ›" accessibilityLabel="View analysis" onPress={onViewAnalysis} />
      </View>

      {error ? <Text style={errorStyle}>{error}</Text> : null}

      {presentation.canHide && onHideIncomplete ? (
        <View style={sectionGap}>
          <SecondaryButton
            label="HIDE INCOMPLETE"
            accessibilityLabel="Hide this incomplete attempt"
            disabled={busy}
            onPress={onHideIncomplete}
          />
        </View>
      ) : null}
      {presentation.canRestore && onRestoreIncomplete ? (
        <View style={sectionGap}>
          <SecondaryButton
            label="RESTORE INCOMPLETE"
            accessibilityLabel="Restore this incomplete attempt"
            disabled={busy}
            onPress={onRestoreIncomplete}
          />
        </View>
      ) : null}

      <SectionHeader title="Details" />
      <Card>
        {presentation.mode === 'full' && pbTimeMs != null ? <Row label="PB" value={formatElapsed(pbTimeMs)} separator /> : null}
        {record.previousText ? <Row label={record.previousText} separator /> : null}
        {attempt.startedAtMs != null ? <Row label="Started" value={formatTimeOfDay(attempt.startedAtMs)} separator /> : null}
        {attempt.startCorrection && competitiveStartedAtMs(attempt) != null ? (
          <Row label="Competitive start" value={formatTimeOfDay(competitiveStartedAtMs(attempt)!)} separator />
        ) : null}
        {attempt.finishedAtMs != null ? <Row label="Finished" value={formatTimeOfDay(attempt.finishedAtMs)} /> : null}
        {presentation.provenanceDetails.map((line) => (
          <Text key={line} style={detailNote}>
            {line}
          </Text>
        ))}
      </Card>

      {onChangeMode ? (
        <View style={sectionGap}>
          <SectionHeader title="Transportation mode" />
          <ChipRow>
            {TRANSPORTATION_MODES.map((item) => (
              <Chip
                key={item.id}
                label={transportationModeLabel(item.id)}
                selected={item.id === attempt.transportationMode}
                disabled={busy}
                onPress={() => onChangeMode(item.id)}
              />
            ))}
          </ChipRow>
        </View>
      ) : null}
    </Screen>
  );
}

const footerRow = { flexDirection: 'row', gap: spacing.md, alignItems: 'center' } as const;
const shareSlot = { flex: 1 } as const;
const doneSlot = { flex: 2 } as const;
const badgeRow = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md } as const;
const routeNameStyle = { color: colors.text, ...typography.title, marginBottom: spacing.md } as const;
const heroBlock = { alignItems: 'center', marginVertical: spacing.md } as const;
const centerMuted = {
  color: colors.textMuted,
  ...typography.caption,
  textAlign: 'center',
  marginTop: spacing.xs,
} as const;
const recordBlock = { alignItems: 'center', gap: spacing.xs, marginTop: spacing.md } as const;
const recordHeadline = { color: colors.textSoft, ...typography.bodyStrong } as const;
const recordComparison = { ...typography.bodyStrong } as const;
const recordRank = { color: colors.textSoft, ...typography.body } as const;
const sectionGap = { marginTop: spacing.lg } as const;
const bodyText = { color: colors.textSoft, ...typography.body } as const;
const errorStyle = { color: colors.danger, ...typography.body, marginTop: spacing.md } as const;
const detailNote = { color: colors.textMuted, ...typography.caption, marginTop: spacing.sm } as const;
