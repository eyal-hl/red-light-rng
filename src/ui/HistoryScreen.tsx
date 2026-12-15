import { useState } from 'react';
import { Pressable, Text } from 'react-native';

import type { HistoryRow } from '../domain/attempt-analysis';
import { formatAttemptStamp, formatElapsed } from '../domain/duration';
import type { JourneyDepartureGroup, JourneyDepartureGrouping } from '../domain/journey-departure';
import type { JourneyPoolStatistics } from '../domain/journey-statistics';
import type { PartialRunRow } from '../product/competitive-segments-view';
import {
  JourneyStatisticsDashboard,
  type JourneyStatsView,
} from './JourneyStatisticsDashboard';
import {
  historyPbMs,
  historyRowView,
  visibleHistoryRows,
  type HistoryListMode,
  type HistoryRowView,
} from './journey-view';
import {
  Card,
  EmptyState,
  Row,
  Screen,
  ScreenHeader,
  SectionHeader,
  SegmentedControl,
} from './primitives';
import { colors, spacing, typography } from './theme';

type HistoryMode = HistoryListMode;

type HistoryScreenProps = {
  title: string;
  statistics: JourneyPoolStatistics;
  grouping: JourneyDepartureGrouping;
  rows: HistoryRow[];
  rankedRows: HistoryRow[];
  mode: HistoryMode;
  groupFilter: JourneyDepartureGroup | null;
  busy: boolean;
  error: string | null;
  onChangeMode: (mode: HistoryMode) => void;
  onSelectGroup: (group: JourneyDepartureGroup | null) => void;
  onBack: () => void;
  onOpenAttempt: (attemptId: string) => void;
  /** Partial (checkpoint-start) runs: shown separately, never ranked or counted (#81). Omitted/empty: unchanged. */
  partialRows?: PartialRunRow[];
};

function rowValue(view: HistoryRowView): string | undefined {
  const parts = [view.badge?.label, view.deltaLabel].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * History / leaderboard (full route only). Result-first rows; Chronological/Ranked and the
 * weekday / time-of-day filters keep the existing semantics, ordering and eligibility. Mode and
 * filter state are owned by AppRoot, so they survive a round trip to an attempt.
 */
export function HistoryScreen({
  title,
  statistics,
  grouping,
  rows,
  rankedRows,
  mode,
  groupFilter,
  busy,
  error,
  onChangeMode,
  onSelectGroup,
  onBack,
  onOpenAttempt,
  partialRows = [],
}: HistoryScreenProps) {
  const [statsView, setStatsView] = useState<JourneyStatsView>(
    groupFilter?.weekday != null ? 'weekday' : groupFilter?.hourBucket != null ? 'time-of-day' : 'overall',
  );
  const [filtersOpen, setFiltersOpen] = useState(groupFilter != null);
  const visible = visibleHistoryRows({ mode, rows, rankedRows, groupFilter });
  const pbMs = historyPbMs(rows, statistics);

  return (
    <Screen
      contentStyle={{ gap: spacing.md }}
      header={<ScreenHeader title={title} subtitle="History and leaderboard" onBack={onBack} backLabel="Journey" />}
    >
      <SegmentedControl
        accessibilityLabel="History order"
        selectedId={mode}
        onSelect={onChangeMode}
        options={[
          { id: 'chronological', label: 'Chronological' },
          { id: 'ranked', label: 'Ranked' },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: filtersOpen }}
        onPress={() => setFiltersOpen((open) => !open)}
        style={{ minHeight: 48, justifyContent: 'center' }}
      >
        <Text style={{ ...typography.bodyStrong, color: colors.info }}>
          {filtersOpen ? '▾' : '▸'} Weekday and time-of-day filters
        </Text>
      </Pressable>
      {filtersOpen ? (
        <JourneyStatisticsDashboard
          statistics={statistics}
          grouping={grouping}
          view={statsView}
          onChangeView={(next) => {
            setStatsView(next);
            if (next === 'overall') {
              onSelectGroup(null);
            }
          }}
          selectedGroupKey={groupFilter?.key ?? null}
          onSelectGroup={onSelectGroup}
        />
      ) : null}
      {groupFilter ? (
        <Pressable accessibilityRole="button" onPress={() => onSelectGroup(null)} style={{ minHeight: 48, justifyContent: 'center' }}>
          <Text style={{ ...typography.caption, color: colors.textMuted }}>
            Showing {groupFilter.label} · Clear group
          </Text>
        </Pressable>
      ) : null}
      {visible.length === 0 ? (
        <EmptyState title="No attempts to show" message="No attempts to show for this journey." />
      ) : (
        <Card>
          {visible.map((row, index) => {
            const view = historyRowView(row, pbMs);
            return (
              <Row
                key={row.attemptId}
                separator={index < visible.length - 1}
                disabled={busy}
                label={view.primary}
                detail={[view.stamp, view.warning].filter(Boolean).join(' · ')}
                value={rowValue(view)}
                valueTone={view.badge?.tone === 'success' ? 'success' : undefined}
                accessibilityLabel={`Open attempt ${view.primary}, ${view.stamp}${view.badge ? `, ${view.badge.label}` : ''}`}
                onPress={() => onOpenAttempt(row.attemptId)}
              />
            );
          })}
        </Card>
      )}
      {partialRows.length > 0 ? (
        <>
          <SectionHeader title="PARTIAL RUNS" />
          <Text style={{ ...typography.caption, color: colors.textMuted }}>
            These started at a checkpoint (or were moved to one after the run). They are not part of the full-route ranking, personal best or statistics.
          </Text>
          <Card>
            {partialRows.map((row, index) => (
              <Row
                key={row.attemptId}
                separator={index < partialRows.length - 1}
                disabled={busy}
                label={row.officialTimeMs != null ? formatElapsed(row.officialTimeMs) : row.label}
                detail={[
                  formatAttemptStamp(row.finishedAtMs ?? row.armedAtMs),
                  row.officialTimeMs != null ? row.label : null,
                  row.startCheckpointName ? `from ${row.startCheckpointName}` : null,
                  row.corrected && row.recordedTimeMs != null ? `recorded ${formatElapsed(row.recordedTimeMs)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                accessibilityLabel={`Open partial run ${row.label}`}
                onPress={() => onOpenAttempt(row.attemptId)}
              />
            ))}
          </Card>
        </>
      ) : null}
      {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
    </Screen>
  );
}
