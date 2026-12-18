import { describeUnavailability, type HistoryRow } from '../domain/attempt-analysis';
import { formatAttemptStamp, formatElapsed, formatOrdinal, formatSignedDelta } from '../domain/duration';
import type { JourneyDepartureGrouping, JourneyDepartureGroup } from '../domain/journey-departure';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import type { JourneyPoolStatistics } from '../domain/journey-statistics';
import { transportationModeIcon, transportationModeLabel } from '../domain/route';
import type { SegmentBoard, SegmentBoardSort } from '../domain/segment-leaderboard';
import type { SegmentBoardsResult } from '../product/competitive-segments';
import { FULL_ROUTE_SELECTION, sourceLabel } from '../product/competitive-segments-view';

/**
 * Pure presentation selectors for the Journeys list, the directional journey dashboard and the
 * history / leaderboard rows (redesign 2.0 stage 3). Nothing here computes ranking, PB, medians,
 * segment times or statistics: every number is read from the already-derived inputs. The module
 * only decides WHICH board's numbers are shown together, so the dashboard can never mix a
 * full-route figure into a segment board (or the other way round).
 */

// ---------------------------------------------------------------------------------------------
// Journeys list
// ---------------------------------------------------------------------------------------------

export type JourneyCardView = {
  key: string;
  title: string;
  modeLabel: string;
  modeIcon: string;
  /** Full-route PB of THIS directional pool + mode only; null when there is none. */
  pbLabel: string | null;
  attemptsLabel: string;
  /** Last ranked full-route result of this pool, from the existing summary. Null when unknown. */
  lastLabel: string | null;
  lastStampLabel: string | null;
};

export function journeyCardKey(journey: Pick<JourneyPoolSummary, 'originPlaceId' | 'destinationPlaceId' | 'transportationMode'>): string {
  return `${journey.originPlaceId}:${journey.destinationPlaceId}:${journey.transportationMode}`;
}

export function journeyCardView(journey: JourneyPoolSummary): JourneyCardView {
  const count = journey.rankedAttemptCount;
  return {
    key: journeyCardKey(journey),
    title: journey.title,
    modeLabel: transportationModeLabel(journey.transportationMode),
    modeIcon: transportationModeIcon(journey.transportationMode),
    pbLabel: journey.pbTimeMs == null ? null : formatElapsed(journey.pbTimeMs),
    attemptsLabel: `${count} attempt${count === 1 ? '' : 's'}`,
    lastLabel: journey.lastTimeMs == null ? null : formatElapsed(journey.lastTimeMs),
    lastStampLabel: journey.lastFinishedAtMs == null ? null : formatAttemptStamp(journey.lastFinishedAtMs),
  };
}

/** One card per pool, in the order given (never merges pools of different mode or direction). */
export function journeyCardViews(journeys: readonly JourneyPoolSummary[]): JourneyCardView[] {
  return journeys.map(journeyCardView);
}

// ---------------------------------------------------------------------------------------------
// Board selection (Full route / checkpoint segments)
// ---------------------------------------------------------------------------------------------

export type SegmentsAvailability = 'none' | 'loading' | 'error' | 'ready';

/**
 * `none`: the pool has no competitive checkpoints, so there is nothing to select (the selector
 * stays hidden and the dashboard is exactly the full-route dashboard). `error`: boards could not
 * be loaded and nothing stale is available to show.
 */
export function segmentsAvailability(input: {
  result: SegmentBoardsResult | null;
  loading: boolean;
  failed: boolean;
}): SegmentsAvailability {
  if (input.result) {
    return input.result.config && input.result.config.checkpoints.length > 0 ? 'ready' : 'none';
  }
  if (input.failed) {
    return 'error';
  }
  return input.loading ? 'loading' : 'none';
}

export type BoardSelectionResolution = {
  /** The key that is actually shown. */
  active: string;
  /** True when the requested segment vanished (config change) and Full route is shown instead. */
  fellBack: boolean;
};

/**
 * Resolve the user's selection against the loaded boards. Full route is the default and the
 * fallback; a segment that is no longer a board falls back to Full route and says so.
 */
export function resolveBoardSelection(selection: string, boards: readonly SegmentBoard[], boardsLoaded: boolean): BoardSelectionResolution {
  if (selection === FULL_ROUTE_SELECTION) {
    return { active: FULL_ROUTE_SELECTION, fellBack: false };
  }
  if (boards.some((board) => board.key === selection)) {
    return { active: selection, fellBack: false };
  }
  // Boards still loading: keep Full route shown but do not claim the segment vanished.
  return { active: FULL_ROUTE_SELECTION, fellBack: boardsLoaded };
}

/**
 * The segment board's own filter / order / expansion, remembered per journey by the host so a round
 * trip to an attempt detail restores exactly what was on screen (in memory only, no persistence).
 * Presentation state only: it selects among the boards and rows the canonical segment service
 * already returned and never ranks or sorts anything itself.
 */
export type JourneySegmentFilter = {
  /** `JourneyDepartureGroup.key` of the active weekday / time-of-day filter; null = All. */
  groupKey: string | null;
  sort: SegmentBoardSort;
  expanded: boolean;
};

export const DEFAULT_SEGMENT_FILTER: JourneySegmentFilter = { groupKey: null, sort: 'ranked', expanded: false };

/** Resolve a remembered group key against the journey's current groups; a vanished group means All. */
export function resolveSegmentFilterGroup(
  grouping: JourneyDepartureGrouping,
  groupKey: string | null,
): JourneyDepartureGroup | null {
  if (groupKey == null) {
    return null;
  }
  return [...grouping.weekdayGroups, ...grouping.hourGroups].find((item) => item.key === groupKey) ?? null;
}

/**
 * Sections that describe the whole route (statistics, route analytics, wait heat / hotspots, path
 * variants, the generic full-route HISTORY) are shown only on the Full route board. A segment board
 * shows its own hero, filters, order and leaderboard, with an explicit way back to Full route.
 */
export function fullRouteSectionsVisible(board: Pick<BoardView, 'kind'>): boolean {
  return board.kind === 'full';
}

export type StaleSegmentsNotice = { staleCount: number; message: string };

/** Out-of-date segment times. The user recalculates manually from Checkpoints & segments. */
export function staleSegmentsNotice(status: { needsRecalculation: boolean; staleAttemptCount: number } | null | undefined): StaleSegmentsNotice | null {
  if (!status || !status.needsRecalculation) {
    return null;
  }
  const n = status.staleAttemptCount;
  return {
    staleCount: n,
    message: `${n} run${n === 1 ? ' has' : 's have'} no segment times for the current checkpoints yet.`,
  };
}

// ---------------------------------------------------------------------------------------------
// Board view (everything the dashboard shows for the selected board)
// ---------------------------------------------------------------------------------------------

export type LeaderboardRow = {
  id: string;
  attemptId: string;
  timeMs: number;
  endedAtMs: number | null;
  rank: number;
  isPb: boolean;
  tiedWithPb: boolean;
  /** Time minus the board PB; null for the PB row itself or when no PB is known. */
  deltaMs: number | null;
  /** Provenance of a segment result (`FULL RUN` / `PARTIAL START` / `CORRECTED START`); null for the full route. */
  sourceLabel: string | null;
  /** Segment key to highlight when opening the attempt; null for the full route. */
  segmentKey: string | null;
};

export type BoardView = {
  kind: 'full' | 'segment';
  key: string;
  title: string;
  pbMs: number | null;
  medianMs: number | null;
  count: number;
  countLabel: string;
  lastMs: number | null;
  lastRank: number | null;
  /** All rows of this board, in the order the board defines (ranked for the full route). */
  rows: LeaderboardRow[];
  empty: boolean;
  /**
   * The full-route statistics dashboard (trend sparkline, weekday/time-of-day cards, 7/30-day
   * bests) and journey-wide route analytics apply to the full route only. A segment board never
   * reuses them.
   */
  showsFullRouteStatistics: boolean;
};

export function fullRouteBoardView(input: {
  summary: JourneyPoolSummary;
  statistics: JourneyPoolStatistics;
  /** `journeyRankedHistoryRows` output: canonical #80 order, eligible only. Not re-sorted here. */
  rankedRows: readonly HistoryRow[];
}): BoardView {
  const { summary, statistics, rankedRows } = input;
  const pbMs = statistics.pbTimeMs ?? summary.pbTimeMs;
  const rows: LeaderboardRow[] = [];
  for (const row of rankedRows) {
    if (!row.eligible || row.officialTimeMs == null || row.rank == null) {
      continue;
    }
    rows.push({
      id: row.attemptId,
      attemptId: row.attemptId,
      timeMs: row.officialTimeMs,
      endedAtMs: row.finishedAtMs ?? row.armedAtMs,
      rank: row.rank,
      isPb: row.isPb,
      tiedWithPb: false,
      deltaMs: row.isPb || pbMs == null ? null : row.officialTimeMs - pbMs,
      sourceLabel: null,
      segmentKey: null,
    });
  }
  const latestId = statistics.latestAttemptId ?? summary.lastAttemptId;
  const lastRow = latestId == null ? null : (rows.find((row) => row.attemptId === latestId) ?? null);
  const count = statistics.validAttemptCount;
  return {
    kind: 'full',
    key: FULL_ROUTE_SELECTION,
    title: 'Full route',
    pbMs,
    medianMs: statistics.medianOfficialTimeMs,
    count,
    countLabel: `${count} attempt${count === 1 ? '' : 's'}`,
    lastMs: statistics.latestTimeMs ?? summary.lastTimeMs,
    lastRank: lastRow?.rank ?? null,
    rows,
    empty: count === 0,
    showsFullRouteStatistics: true,
  };
}

export function segmentBoardView(board: SegmentBoard): BoardView {
  const pbMs = board.pb?.durationMs ?? null;
  const rows: LeaderboardRow[] = board.entries.map((entry) => ({
    id: entry.resultId,
    attemptId: entry.attemptId,
    timeMs: entry.durationMs,
    endedAtMs: entry.endedAtMs,
    rank: entry.rank,
    isPb: entry.isPb,
    tiedWithPb: entry.tiedWithPb,
    deltaMs: entry.isPb || pbMs == null ? null : entry.durationMs - pbMs,
    sourceLabel: sourceLabel(entry.attemptKind),
    segmentKey: board.key,
  }));
  let last: LeaderboardRow | null = null;
  for (const row of rows) {
    if (last == null || (row.endedAtMs ?? 0) > (last.endedAtMs ?? 0)) {
      last = row;
    }
  }
  return {
    kind: 'segment',
    key: board.key,
    title: `${board.fromName} → ${board.toName}`,
    pbMs,
    medianMs: board.medianMs,
    count: board.validCount,
    countLabel: `${board.validCount} eligible run${board.validCount === 1 ? '' : 's'}`,
    lastMs: last?.timeMs ?? null,
    lastRank: last?.rank ?? null,
    rows,
    empty: board.validCount === 0 || rows.length === 0,
    showsFullRouteStatistics: false,
  };
}

/** The single entry point the dashboard uses: one selection yields one self-consistent board view. */
export function selectBoardView(input: {
  selection: string;
  boards: readonly SegmentBoard[];
  boardsLoaded: boolean;
  full: { summary: JourneyPoolSummary; statistics: JourneyPoolStatistics; rankedRows: readonly HistoryRow[] };
}): BoardView & { fellBack: boolean } {
  const resolution = resolveBoardSelection(input.selection, input.boards, input.boardsLoaded);
  const board = resolution.active === FULL_ROUTE_SELECTION ? null : (input.boards.find((item) => item.key === resolution.active) ?? null);
  const view = board ? segmentBoardView(board) : fullRouteBoardView(input.full);
  return { ...view, fellBack: resolution.fellBack };
}

export const LEADERBOARD_PREVIEW_COUNT = 3;

/** Compact preview: the first rows of the board in its own order, or all when expanded. */
export function leaderboardPreview(rows: readonly LeaderboardRow[], expanded: boolean): LeaderboardRow[] {
  return expanded ? [...rows] : rows.slice(0, LEADERBOARD_PREVIEW_COUNT);
}

export function leaderboardRowBadge(row: Pick<LeaderboardRow, 'isPb' | 'tiedWithPb' | 'rank'>): string {
  if (row.isPb) {
    return 'PB';
  }
  return row.tiedWithPb ? `${formatOrdinal(row.rank)} · ties PB` : formatOrdinal(row.rank);
}

export function deltaLabel(deltaMs: number | null): string | null {
  return deltaMs == null || deltaMs === 0 ? null : formatSignedDelta(deltaMs);
}

// ---------------------------------------------------------------------------------------------
// History / leaderboard rows
// ---------------------------------------------------------------------------------------------

export type HistoryListMode = 'chronological' | 'ranked';

/**
 * The list the history screen shows. Order comes from the caller's two pre-sorted lists
 * (`rows` chronological, `rankedRows` canonical #80 order); this function only selects between
 * them and applies the departure-group filter, preserving each list's order.
 */
export function visibleHistoryRows<T extends Pick<HistoryRow, 'attemptId'>>(input: {
  mode: HistoryListMode;
  rows: readonly T[];
  rankedRows: readonly T[];
  groupFilter: Pick<JourneyDepartureGroup, 'attemptIds'> | null;
}): T[] {
  const base = input.mode === 'ranked' ? input.rankedRows : input.rows;
  return input.groupFilter == null
    ? [...base]
    : base.filter((row) => input.groupFilter!.attemptIds.includes(row.attemptId));
}

export type HistoryRowTone = 'success' | 'neutral' | 'caution';

export type HistoryRowView = {
  attemptId: string;
  /** Result first: `7:21`, or `DID NOT FINISH` / `Unavailable` when there is no official time. */
  primary: string;
  hasTime: boolean;
  stamp: string;
  badge: { label: string; tone: HistoryRowTone } | null;
  deltaLabel: string | null;
  warning: string | null;
};

export function historyRowView(row: HistoryRow, pbMs: number | null): HistoryRowView {
  const stamp = formatAttemptStamp(row.finishedAtMs ?? row.armedAtMs);
  if (row.incompleteLabel) {
    return {
      attemptId: row.attemptId,
      primary: row.incompleteLabel,
      hasTime: false,
      stamp,
      badge: null,
      deltaLabel: null,
      warning: !row.eligible && row.unavailabilityReason ? describeUnavailability(row.unavailabilityReason) : null,
    };
  }
  if (!row.eligible || row.officialTimeMs == null) {
    return {
      attemptId: row.attemptId,
      primary: 'Unavailable',
      hasTime: false,
      stamp,
      badge: null,
      deltaLabel: null,
      warning: row.unavailabilityReason ? describeUnavailability(row.unavailabilityReason) : null,
    };
  }
  // PB / rank / delta only where meaningful: a rank exists only for ranked rows, a delta only
  // against a known PB and never on the PB row itself.
  const badge = row.isPb
    ? { label: 'PB', tone: 'success' as const }
    : row.rank != null
      ? { label: formatOrdinal(row.rank), tone: 'neutral' as const }
      : null;
  return {
    attemptId: row.attemptId,
    primary: formatElapsed(row.officialTimeMs),
    hasTime: true,
    stamp,
    badge,
    deltaLabel: !row.isPb && row.rank != null && pbMs != null ? deltaLabel(row.officialTimeMs - pbMs) : null,
    warning: null,
  };
}

/** PB of the listed rows, from the rows' own PB flag (no recomputation of ranking). */
export function historyPbMs(rows: readonly HistoryRow[], statistics: Pick<JourneyPoolStatistics, 'pbTimeMs'>): number | null {
  if (statistics.pbTimeMs != null) {
    return statistics.pbTimeMs;
  }
  return rows.find((row) => row.isPb && row.officialTimeMs != null)?.officialTimeMs ?? null;
}
