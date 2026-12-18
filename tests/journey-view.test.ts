import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { HistoryRow } from '../src/domain/attempt-analysis';
import { journeyRankedHistoryRows, type JourneyPoolSummary } from '../src/domain/journey-analysis';
import type { JourneyPoolStatistics } from '../src/domain/journey-statistics';
import type { SegmentBoard, SegmentBoardEntry } from '../src/domain/segment-leaderboard';
import type { SegmentBoardsResult } from '../src/product/competitive-segments';
import type { JourneyDepartureGrouping } from '../src/domain/journey-departure';
import {
  DEFAULT_SEGMENT_FILTER,
  fullRouteBoardView,
  fullRouteSectionsVisible,
  resolveSegmentFilterGroup,
  historyRowView,
  journeyCardViews,
  leaderboardPreview,
  resolveBoardSelection,
  segmentBoardView,
  segmentsAvailability,
  selectBoardView,
  staleSegmentsNotice,
  visibleHistoryRows,
} from '../src/ui/journey-view';

const summary = (overrides: Partial<JourneyPoolSummary> = {}): JourneyPoolSummary => ({
  originPlaceId: 'home',
  destinationPlaceId: 'work',
  originName: 'Home',
  destinationName: 'Work',
  title: 'Home → Work',
  transportationMode: 'scooter',
  rankedAttemptCount: 28,
  pbAttemptId: 'a1',
  pbTimeMs: 441_000,
  lastAttemptId: 'a3',
  lastTimeMs: 465_000,
  lastFinishedAtMs: 1_700_000_000_000,
  ...overrides,
});

const statistics = (overrides: Partial<JourneyPoolStatistics> = {}): JourneyPoolStatistics => ({
  asOfMs: 0,
  validAttemptCount: 3,
  pbAttemptId: 'a1',
  pbTimeMs: 441_000,
  pbFinishedAtMs: 1,
  latestAttemptId: 'a3',
  latestTimeMs: 465_000,
  latestFinishedAtMs: 3,
  meanOfficialTimeMs: 450_000,
  medianOfficialTimeMs: 447_000,
  sampleStandardDeviationMs: 10,
  recentTrendPoints: null,
  recentTrendDeltaMs: null,
  bestLast7DaysMs: null,
  bestLast7DaysAttemptId: null,
  bestLast30DaysMs: null,
  bestLast30DaysAttemptId: null,
  ...overrides,
});

const historyRow = (attemptId: string, overrides: Partial<HistoryRow> = {}): HistoryRow => ({
  attemptId,
  armedAtMs: 1_000,
  finishedAtMs: 2_000,
  officialTimeMs: 450_000,
  rank: null,
  isPb: false,
  eligible: true,
  unavailabilityReason: null,
  lifecycle: 'completed',
  incompleteLabel: null,
  ...overrides,
});

const entry = (attemptId: string, durationMs: number, rank: number, endedAtMs: number, overrides: Partial<SegmentBoardEntry> = {}): SegmentBoardEntry => ({
  attemptId,
  resultId: `r-${attemptId}`,
  durationMs,
  startedAtMs: endedAtMs - durationMs,
  endedAtMs,
  attemptKind: 'full',
  rank,
  isPb: rank === 1,
  tiedWithPb: rank === 1,
  ...overrides,
});

const board = (key: string, entries: SegmentBoardEntry[], medianMs: number | null = 100_000): SegmentBoard => ({
  key,
  fromCheckpointId: 'c1',
  toCheckpointId: null,
  fromName: 'Bridge',
  toName: 'Work',
  validCount: entries.length,
  pb: entries.find((item) => item.rank === 1) ?? null,
  medianMs,
  entries,
});

const rankedRows = journeyRankedHistoryRows([
  historyRow('a3', { rank: 3, officialTimeMs: 465_000 }),
  historyRow('a1', { rank: 1, isPb: true, officialTimeMs: 441_000 }),
  historyRow('a2', { rank: 2, officialTimeMs: 447_000 }),
]);

describe('journeys list cards', () => {
  it('builds one card per pool and never merges different modes or directions', () => {
    const pools = [
      summary(),
      summary({ originPlaceId: 'work', destinationPlaceId: 'home', title: 'Work → Home', pbTimeMs: 500_000, rankedAttemptCount: 1 }),
      summary({ transportationMode: 'walk', pbTimeMs: null, lastTimeMs: null, lastFinishedAtMs: null }),
    ];
    const cards = journeyCardViews(pools);
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards.map((card) => card.key)).size, 3);
    assert.equal(cards[0]!.pbLabel, '7:21');
    assert.equal(cards[0]!.attemptsLabel, '28 attempts');
    assert.equal(cards[0]!.lastLabel, '7:45');
    assert.equal(cards[1]!.pbLabel, '8:20');
    assert.equal(cards[1]!.attemptsLabel, '1 attempt');
    assert.equal(cards[2]!.pbLabel, null);
    assert.equal(cards[2]!.lastLabel, null);
    assert.equal(cards[2]!.lastStampLabel, null);
  });
});

describe('board selection consistency', () => {
  const boards = [
    board('seg-1', [entry('s1', 90_000, 1, 10), entry('s2', 95_000, 2, 30), entry('s3', 99_000, 3, 20)], 95_000),
  ];
  const full = { summary: summary(), statistics: statistics(), rankedRows };

  it('defaults to Full route and falls back (with a flag) when a segment vanishes', () => {
    assert.deepEqual(resolveBoardSelection('full', boards, true), { active: 'full', fellBack: false });
    assert.deepEqual(resolveBoardSelection('seg-1', boards, true), { active: 'seg-1', fellBack: false });
    assert.deepEqual(resolveBoardSelection('gone', boards, true), { active: 'full', fellBack: true });
    // While boards are still loading we do not claim the segment vanished.
    assert.deepEqual(resolveBoardSelection('seg-1', [], false), { active: 'full', fellBack: false });
  });

  it('the full-route view carries only full-route numbers', () => {
    const view = selectBoardView({ selection: 'full', boards, boardsLoaded: true, full });
    assert.equal(view.kind, 'full');
    assert.equal(view.pbMs, 441_000);
    assert.equal(view.medianMs, 447_000);
    assert.equal(view.count, 3);
    assert.equal(view.lastMs, 465_000);
    assert.equal(view.lastRank, 3);
    assert.equal(view.showsFullRouteStatistics, true);
    assert.deepEqual(view.rows.map((row) => row.attemptId), ['a1', 'a2', 'a3']);
  });

  it('a segment view never contains full-route PB, median, count, last or statistics', () => {
    const view = selectBoardView({ selection: 'seg-1', boards, boardsLoaded: true, full });
    assert.equal(view.kind, 'segment');
    assert.equal(view.pbMs, 90_000);
    assert.equal(view.medianMs, 95_000);
    assert.equal(view.count, 3);
    // Newest by end time is s2 (30), rank 2: from the board, not from the full-route history.
    assert.equal(view.lastMs, 95_000);
    assert.equal(view.lastRank, 2);
    assert.equal(view.showsFullRouteStatistics, false);
    for (const full of [441_000, 447_000, 465_000]) {
      assert.notEqual(view.pbMs, full);
      assert.notEqual(view.medianMs, full);
      assert.notEqual(view.lastMs, full);
    }
    assert.ok(view.rows.every((row) => row.segmentKey === 'seg-1' && row.sourceLabel != null));
    assert.equal(view.rows[1]!.deltaMs, 5_000);
    assert.equal(view.rows[0]!.deltaMs, null);
  });

  it('an empty segment board is empty and exposes no PB or last', () => {
    const view = segmentBoardView(board('seg-2', [], null));
    assert.equal(view.empty, true);
    assert.equal(view.pbMs, null);
    assert.equal(view.lastMs, null);
    assert.equal(view.medianMs, null);
    assert.equal(view.showsFullRouteStatistics, false);
  });

  it('keeps board order for the preview and expands to all rows', () => {
    const rows = fullRouteBoardView(full).rows;
    assert.equal(leaderboardPreview(rows, false).length, 3);
    const many = segmentBoardView(
      board('seg-1', [1, 2, 3, 4, 5].map((n) => entry(`s${n}`, 90_000 + n, n, n))),
    ).rows;
    assert.deepEqual(leaderboardPreview(many, false).map((row) => row.rank), [1, 2, 3]);
    assert.equal(leaderboardPreview(many, true).length, 5);
  });

  it('provenance labels follow the board entry kind', () => {
    const view = segmentBoardView(
      board('seg-1', [entry('p', 80_000, 1, 5, { attemptKind: 'partial' }), entry('c', 85_000, 2, 6, { attemptKind: 'corrected' })]),
    );
    assert.deepEqual(view.rows.map((row) => row.sourceLabel), ['PARTIAL START', 'CORRECTED START']);
  });
});

describe('segment availability and stale state', () => {
  const result = (checkpoints: number): SegmentBoardsResult =>
    ({ config: checkpoints > 0 ? { checkpoints: new Array(checkpoints).fill({}) } : null, boards: [], status: {} }) as unknown as SegmentBoardsResult;

  it('hides the selector without checkpoints, reports loading and failure honestly', () => {
    assert.equal(segmentsAvailability({ result: result(0), loading: false, failed: false }), 'none');
    assert.equal(segmentsAvailability({ result: result(2), loading: false, failed: false }), 'ready');
    assert.equal(segmentsAvailability({ result: null, loading: true, failed: false }), 'loading');
    assert.equal(segmentsAvailability({ result: null, loading: false, failed: true }), 'error');
    // A stale previous result stays visible when a refresh fails.
    assert.equal(segmentsAvailability({ result: result(2), loading: false, failed: true }), 'ready');
  });

  it('stale notice only when manual recalculation is needed', () => {
    assert.equal(staleSegmentsNotice({ needsRecalculation: false, staleAttemptCount: 0 }), null);
    assert.equal(staleSegmentsNotice(null), null);
    assert.match(staleSegmentsNotice({ needsRecalculation: true, staleAttemptCount: 1 })!.message, /^1 run has no segment times/);
    assert.match(staleSegmentsNotice({ needsRecalculation: true, staleAttemptCount: 4 })!.message, /^4 runs have no segment times/);
  });
});

describe('history rows presentation', () => {
  const chronological = [
    historyRow('c3', { finishedAtMs: 3_000, rank: 3, officialTimeMs: 465_000 }),
    historyRow('c2', { finishedAtMs: 2_000, rank: 2, officialTimeMs: 447_000 }),
    historyRow('c1', { finishedAtMs: 1_000, rank: 1, isPb: true, officialTimeMs: 441_000 }),
  ];

  it('chronological and ranked lists keep their own order and the group filter keeps it', () => {
    const base = { rows: chronological, rankedRows };
    assert.deepEqual(visibleHistoryRows({ mode: 'chronological', ...base, groupFilter: null }).map((r) => r.attemptId), ['c3', 'c2', 'c1']);
    assert.deepEqual(visibleHistoryRows({ mode: 'ranked', ...base, groupFilter: null }).map((r) => r.attemptId), ['a1', 'a2', 'a3']);
    assert.deepEqual(
      visibleHistoryRows({ mode: 'ranked', ...base, groupFilter: { attemptIds: ['a3', 'a1'] } }).map((r) => r.attemptId),
      ['a1', 'a3'],
    );
    // The inputs are never mutated or re-sorted by the presentation layer.
    assert.deepEqual(rankedRows.map((r) => r.attemptId), ['a1', 'a2', 'a3']);
    assert.deepEqual(chronological.map((r) => r.attemptId), ['c3', 'c2', 'c1']);
  });

  it('shows PB, rank and delta only where meaningful', () => {
    const pb = historyRowView(chronological[2]!, 441_000);
    assert.equal(pb.primary, '7:21');
    assert.deepEqual(pb.badge, { label: 'PB', tone: 'success' });
    assert.equal(pb.deltaLabel, null);
    const third = historyRowView(chronological[0]!, 441_000);
    assert.deepEqual(third.badge, { label: '3rd', tone: 'neutral' });
    assert.equal(third.deltaLabel, '+0:24');
    const unranked = historyRowView(historyRow('u'), 441_000);
    assert.equal(unranked.badge, null);
    assert.equal(unranked.deltaLabel, null);
    assert.equal(historyRowView(chronological[0]!, null).deltaLabel, null);
  });

  it('DNF and unavailable rows carry no fabricated time, rank or PB', () => {
    const dnf = historyRowView(historyRow('d', { officialTimeMs: null, eligible: false, lifecycle: 'ended', incompleteLabel: 'DID NOT FINISH' as never }), 441_000);
    assert.equal(dnf.primary, 'DID NOT FINISH');
    assert.equal(dnf.hasTime, false);
    assert.equal(dnf.badge, null);
    assert.equal(dnf.deltaLabel, null);
    const unavailable = historyRowView(
      historyRow('x', { eligible: false, officialTimeMs: 400_000, unavailabilityReason: 'missing_telemetry' }),
      441_000,
    );
    assert.equal(unavailable.primary, 'Unavailable');
    assert.equal(unavailable.badge, null);
    assert.match(unavailable.warning ?? '', /raw telemetry is missing/);
  });
});

describe('stage 3 wiring (source checks, not visual QA)', () => {
  const detail = readFileSync('src/ui/JourneyDetailScreen.tsx', 'utf8');
  const history = readFileSync('src/ui/HistoryScreen.tsx', 'utf8');
  const root = readFileSync('src/ui/AppRoot.tsx', 'utf8');

  it('the dashboard derives hero, leaderboard and statistics from one selected board view', () => {
    assert.match(detail, /selectBoardView\(/);
    assert.match(detail, /<BoardHero view=\{boardView\}/);
    assert.match(detail, /boardView\.rows/);
    assert.match(detail, /onSegmentBoard \? \(\s*<Card[^>]*>\s*<Text[^>]*>\s*Full route statistics, route analytics, path variants and history are not shown for a segment board/);
    assert.match(detail, /<JourneyStatisticsDashboard/);
  });

  it('history delegates ordering and row semantics to the pure selectors', () => {
    assert.match(history, /visibleHistoryRows\(/);
    assert.match(history, /historyRowView\(/);
    assert.doesNotMatch(history, /\.sort\(/);
  });

  it('AppRoot keeps history mode and filter state and the board selection per journey', () => {
    assert.match(root, /journeyBoard\.pool === journeyPoolKey\(screen\.pool\)/);
    assert.match(root, /setJourneyBoard\(null\);\s*setJourneySegmentFilter\(null\);\s*setScreen\(\{ kind: 'journey', pool \}\);/);
    assert.match(root, /onBackFromHistoryDetail/);
  });

  it('returning from an attempt keeps history mode/filters and the selected board (no reset on the way back)', () => {
    const start = root.indexOf('const onBackFromHistoryDetail');
    const back = root.slice(start, root.indexOf('Result sub-views (redesign 2.0 stage 2)'));
    assert.match(back, /screen\.returnTo === 'journey'/);
    assert.doesNotMatch(back, /setHistoryMode|setHistoryGroupFilter|setJourneyBoard|setJourneySegmentFilter/);
    // Only a fresh open of the history from the dashboard resets mode and filter.
    assert.match(root, /setHistoryMode\('chronological'\);\s*setHistoryGroupFilter\(null\);\s*setScreen\(\{ kind: 'history'/);
  });

  it('heavy analytics stay lazy with an independent retry and no spinner blocking back', () => {
    assert.match(root, /retryJourneyHotspots/);
    assert.match(readFileSync('src/ui/JourneyDelayHotspots.tsx', 'utf8'), /onRetry/);
    assert.match(readFileSync('src/ui/JourneySegmentBoards.tsx', 'utf8'), /onRetry=\{state\.retry\}/);
  });
});

describe('segment board scope (PR #86 review finding 2)', () => {
  const detail = readFileSync('src/ui/JourneyDetailScreen.tsx', 'utf8');
  const root = readFileSync('src/ui/AppRoot.tsx', 'utf8');
  const group = (key: string, weekday: number | null, hourBucket: number | null) => ({
    key,
    label: key,
    weekday,
    hourBucket,
    attemptCount: 5,
    rankedCount: 5,
  });
  const grouping = {
    weekdayGroups: [group('weekday:1', 1, null)],
    hourGroups: [group('hour:8', null, 8)],
  } as unknown as JourneyDepartureGrouping;

  it('full-route-only sections are visible on the full board and hidden on a segment board', () => {
    const full = selectBoardView({
      selection: 'full',
      boards: [board('A>B', [entry('s1', 90_000, 1, 1_000)])],
      boardsLoaded: true,
      full: { summary: summary(), statistics: statistics(), rankedRows },
    });
    const segment = selectBoardView({
      selection: 'A>B',
      boards: [board('A>B', [entry('s1', 90_000, 1, 1_000)])],
      boardsLoaded: true,
      full: { summary: summary(), statistics: statistics(), rankedRows },
    });
    assert.equal(fullRouteSectionsVisible(full), true);
    assert.equal(fullRouteSectionsVisible(segment), false);
    // A vanished segment falls back to the full route, so full sections return with the fallback label.
    const fellBack = selectBoardView({
      selection: 'gone',
      boards: [],
      boardsLoaded: true,
      full: { summary: summary(), statistics: statistics(), rankedRows },
    });
    assert.equal(fullRouteSectionsVisible(fellBack), true);
    assert.equal(fellBack.fellBack, true);
  });

  it('the remembered segment filter resolves against current groups; a vanished group means All', () => {
    assert.deepEqual(DEFAULT_SEGMENT_FILTER, { groupKey: null, sort: 'ranked', expanded: false });
    assert.equal(resolveSegmentFilterGroup(grouping, null), null);
    assert.equal(resolveSegmentFilterGroup(grouping, 'weekday:1')?.weekday, 1);
    assert.equal(resolveSegmentFilterGroup(grouping, 'hour:8')?.hourBucket, 8);
    assert.equal(resolveSegmentFilterGroup(grouping, 'weekday:9'), null);
  });

  it('the dashboard gates map, route analytics, variants, record-variant and HISTORY on the full board only', () => {
    assert.match(detail, /const showFullRouteSections = fullRouteSectionsVisible\(boardView\)/);
    assert.match(detail, /showFullRouteSections \? \(\s*<View style=\{styles\.mapSlot\}>/);
    assert.match(detail, /showFullRouteSections \? \(\s*<>\s*<SectionHeader title="Route analytics" \/>/);
    assert.match(detail, /<SectionHeader title="Route variants" \/>[\s\S]*?RECORD PATH VARIANT[\s\S]*?<\/>\s*\) : null\}/);
    assert.match(detail, /showFullRouteSections \? <PrimaryButton label="HISTORY"/);
    // No navigation to the full-route-only history from a segment board; the explicit way back is the board switch.
    assert.match(detail, /label="SHOW FULL ROUTE"[\s\S]*?chooseBoard\(FULL_ROUTE_SELECTION\)/);
    assert.doesNotMatch(detail.slice(detail.indexOf('SHOW FULL ROUTE'), detail.indexOf('SHOW FULL ROUTE') + 400), /onHistory/);
    // The segment list keeps its own order and filter controls and the full leaderboard expansion.
    assert.match(detail, /<SegmentBoardControls/);
    assert.match(detail, /SHOW ALL \$\{boardView\.rows\.length\}/);
  });

  it('segment filter / order / expansion live in AppRoot per journey, so an attempt round trip restores them', () => {
    assert.match(detail, /segmentFilter=\{|segmentFilter: hostSegmentFilter/);
    assert.match(root, /segmentFilter=\{selectedSegmentFilter\}/);
    assert.match(root, /onSegmentFilterChange=\{changeJourneySegmentFilter\}/);
    assert.match(root, /journeySegmentFilter\.pool === journeyPoolKey\(screen\.pool\)/);
    // The remembered selection is per journey and reset only when a journey is opened fresh.
    assert.match(root, /setJourneySegmentFilter\(null\);\s*setScreen\(\{ kind: 'journey', pool \}\)/);
  });
});
