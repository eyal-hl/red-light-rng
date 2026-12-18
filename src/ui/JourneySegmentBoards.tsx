import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import type { CompetitiveCheckpointPool } from '../domain/competitive-checkpoint';
import type { JourneyDepartureGrouping, JourneyDepartureGroup } from '../domain/journey-departure';
import type { SegmentBoardSort } from '../domain/segment-leaderboard';
import type { CompetitiveSegmentsService, SegmentBoardsResult } from '../product/competitive-segments';
import { segmentSelectorOptions } from '../product/competitive-segments-view';
import {
  segmentsAvailability,
  staleSegmentsNotice,
  type SegmentsAvailability,
} from './journey-view';
import { Card, Chip, ChipRow, ErrorState, SecondaryButton, SegmentedControl, StatusBadge } from './primitives';
import { colors, spacing, typography } from './theme';

export type SegmentBoardsState = {
  result: SegmentBoardsResult | null;
  availability: SegmentsAvailability;
  /** Re-runs the load after a failure (independent of the rest of the dashboard). */
  retry: () => void;
};

/**
 * Loads the competitive segment boards for the journey dashboard (#81). Lazy and independent: a
 * failure here never affects the full-route dashboard, and the previous result stays visible while
 * a refresh is in flight. The pool is memoised by its three ids so a parent re-render can never
 * re-trigger the load.
 */
export function useSegmentBoards(
  segments: CompetitiveSegmentsService | undefined,
  pool: CompetitiveCheckpointPool,
  options: { group: JourneyDepartureGroup | null; sort: SegmentBoardSort; refreshKey?: number },
): SegmentBoardsState {
  const [result, setResult] = useState<SegmentBoardsResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const { origin, destination, mode } = {
    origin: pool.originPlaceId,
    destination: pool.destinationPlaceId,
    mode: pool.transportationMode,
  };
  const stablePool = useMemo<CompetitiveCheckpointPool>(
    () => ({ originPlaceId: origin, destinationPlaceId: destination, transportationMode: mode }),
    [origin, destination, mode],
  );
  const weekday = options.group?.weekday;
  const hourBucket = options.group?.hourBucket;
  const { sort, refreshKey = 0 } = options;

  useEffect(() => {
    if (!segments) {
      return;
    }
    let cancelled = false;
    void segments
      .loadSegmentBoards(stablePool, {
        filter: weekday != null || hourBucket != null ? { weekday, hourBucket } : undefined,
        sort,
      })
      .then((next) => {
        if (!cancelled) {
          setResult(next);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [segments, stablePool, weekday, hourBucket, sort, refreshKey, retryNonce]);

  const retry = useCallback(() => {
    setFailed(false);
    setRetryNonce((value) => value + 1);
  }, []);

  return {
    result,
    availability: segments
      ? segmentsAvailability({ result, loading: !failed, failed })
      : 'none',
    retry,
  };
}

type SelectorProps = {
  state: SegmentBoardsState;
  /** The key actually shown (after fallback), driving every section of the dashboard. */
  active: string;
  fellBack: boolean;
  onSelect: (key: string) => void;
  onOpenCheckpoints: () => void;
};

/**
 * THE board selector of the journey dashboard: Full route first (the default) plus one chip per
 * checkpoint segment that has results. Renders nothing for a journey without competitive
 * checkpoints and nothing while the first load is in flight (the full-route dashboard stands alone).
 */
export function JourneyBoardSelector({ state, active, fellBack, onSelect, onOpenCheckpoints }: SelectorProps) {
  const { result, availability } = state;
  if (availability === 'none' || availability === 'loading') {
    return null;
  }
  if (availability === 'error' || !result) {
    return (
      <ErrorState
        title="Segment boards unavailable"
        message="Full route results below are not affected."
        onRetry={state.retry}
      />
    );
  }
  const options = segmentSelectorOptions(result.boards);
  const stale = staleSegmentsNotice(result.status);
  return (
    <View accessibilityLabel="Board selector" style={{ gap: spacing.sm }}>
      <ChipRow>
        {options.map((option) => (
          <Chip
            key={option.key}
            label={`${option.label}${option.count != null ? ` (${option.count})` : ''}`}
            selected={option.key === active}
            onPress={() => onSelect(option.key)}
          />
        ))}
      </ChipRow>
      {fellBack ? (
        <StatusBadge tone="caution" label="That segment is no longer available. Showing the full route." />
      ) : null}
      {stale ? (
        <Card variant="caution" accessibilityLabel="Segment times out of date">
          <StatusBadge tone="caution" label="Segment times out of date" />
          <Text style={{ ...typography.caption, color: colors.textSoft, marginTop: spacing.sm }}>
            {stale.message} Recalculation is manual and never automatic.
          </Text>
          <View style={{ marginTop: spacing.sm }}>
            <SecondaryButton label="RECALCULATE SEGMENTS" onPress={onOpenCheckpoints} width="inline" />
          </View>
        </Card>
      ) : null}
    </View>
  );
}

type ControlsProps = {
  grouping: JourneyDepartureGrouping;
  group: JourneyDepartureGroup | null;
  onGroup: (group: JourneyDepartureGroup | null) => void;
  sort: SegmentBoardSort;
  onSort: (sort: SegmentBoardSort) => void;
};

/** Segment-only filters: the journey's existing weekday / time-of-day groups plus Ranked/Newest. */
export function SegmentBoardControls({ grouping, group, onGroup, sort, onSort }: ControlsProps) {
  const groups = [...grouping.weekdayGroups, ...grouping.hourGroups];
  return (
    <View style={{ gap: spacing.sm }}>
      {groups.length > 0 ? (
        <ChipRow>
          <Chip label="All" selected={group == null} onPress={() => onGroup(null)} />
          {groups.map((item) => (
            <Chip
              key={item.key}
              label={item.label}
              selected={group?.key === item.key}
              onPress={() => onGroup(group?.key === item.key ? null : item)}
            />
          ))}
        </ChipRow>
      ) : null}
      <SegmentedControl
        accessibilityLabel="Segment order"
        selectedId={sort}
        onSelect={onSort}
        options={[
          { id: 'ranked', label: 'Ranked' },
          { id: 'chronological', label: 'Newest' },
        ]}
      />
    </View>
  );
}
