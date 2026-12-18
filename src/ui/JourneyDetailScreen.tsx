import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { delayHeatViewState, type DelayHeatMode } from '../domain/delay-heatmap';
import { rankDelayHotspots, visibleDelayHotspots, type DelayHotspotOrder } from '../domain/delay-hotspots';
import { formatAttemptStamp, formatElapsed } from '../domain/duration';
import type { JourneyDepartureGroup, JourneyDepartureGrouping } from '../domain/journey-departure';
import type { HistoryRow } from '../domain/attempt-analysis';
import type { JourneyPoolSummary } from '../domain/journey-analysis';
import type { JourneyPoolStatistics } from '../domain/journey-statistics';
import type { JourneyPathVariantSummary } from '../domain/path-variant-discovery';
import { placeZone, type Place } from '../domain/place';
import type { SegmentBoardSort } from '../domain/segment-leaderboard';
import type { JourneyHotspotsState } from '../product/journey-navigation';
import {
  createJourneyWaitViewState,
  hotspotScrollTarget,
  mapLayerInputs,
  openHotspotFromHeat,
  presentWaitView,
  selectWaitView,
  type JourneyWaitView,
} from '../product/journey-wait-view';
import { transportationModeIcon, transportationModeLabel } from '../domain/route';
import { delayHeatMapFeatures, delayHotspotMapMarkers } from '../map/hotspot-display';
import { RouteMap } from '../map/RouteMap';
import { pathVariantDisplayStyle, pathVariantDisplayStyles, pathVariantsToMapLines } from '../map/path-variant-display';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import { FULL_ROUTE_SELECTION } from '../product/competitive-segments-view';
import { DeferredMapSlot } from './DeferredMapSlot';
import { JourneyBoardSelector, SegmentBoardControls, useSegmentBoards } from './JourneySegmentBoards';
import { JourneyDelayHeat } from './JourneyDelayHeat';
import { JourneyDelayHotspots } from './JourneyDelayHotspots';
import { JourneyWaitViewSwitch } from './JourneyWaitViewSwitch';
import {
  durationOrDash,
  JourneyStatisticsDashboard,
  type JourneyStatsView,
} from './JourneyStatisticsDashboard';
import {
  DEFAULT_SEGMENT_FILTER,
  deltaLabel,
  fullRouteSectionsVisible,
  leaderboardPreview,
  leaderboardRowBadge,
  resolveSegmentFilterGroup,
  selectBoardView,
  type BoardView,
  type JourneySegmentFilter,
} from './journey-view';
import {
  Card,
  EmptyState,
  PrimaryButton,
  Row,
  Screen,
  ScreenHeader,
  SecondaryButton,
  SectionHeader,
  StatValue,
} from './primitives';
import { colors, spacing, typography } from './theme';
import { styles } from './styles';

type JourneyDetailScreenProps = {
  origin: Place;
  destination: Place;
  summary: JourneyPoolSummary;
  statistics: JourneyPoolStatistics;
  grouping: JourneyDepartureGrouping;
  /** Canonical #80 ranked history rows (eligible only), already sorted; never re-sorted here. */
  rankedHistory: HistoryRow[];
  pathVariants: JourneyPathVariantSummary[];
  hotspots: JourneyHotspotsState;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onHistory: () => void;
  onOpenGroupAttempts: (group: JourneyDepartureGroup) => void;
  onOpenPathVariant: (routeId: string) => void;
  /** Opens the exact original attempt (history context, returns to this dashboard). */
  onOpenHotspotAttempt: (attemptId: string) => void;
  /** Re-runs the recurring-wait analysis after a failure. Independent of the rest of the page. */
  onRetryHotspots?: () => void;
  /** Selected board key (`full` or a segment key). Owned by AppRoot so it survives a detail round trip. */
  selectedBoard?: string;
  onSelectBoard?: (key: string) => void;
  /** Segment filter / order / expansion, owned by AppRoot so it survives a detail round trip. */
  segmentFilter?: JourneySegmentFilter;
  onSegmentFilterChange?: (filter: JourneySegmentFilter) => void;
  /** Record a new path variant (same action as the Journeys tab). */
  onRecordPathVariant?: () => void;
  /** Competitive checkpoints (#81). Omitted: the screen is exactly the pre-feature screen. */
  segments?: CompetitiveSegmentsService;
  segmentsRefreshKey?: number;
  onOpenCheckpoints?: () => void;
  onOpenSegmentAttempt?: (attemptId: string, segmentKey: string) => void;
};

function BoardHero({ view, filterLabel, staleNote }: { view: BoardView; filterLabel: string | null; staleNote: string | null }) {
  return (
    <Card variant="raised" accessibilityLabel={`${view.title} board`}>
      <Text style={{ ...typography.label, color: colors.textMuted, letterSpacing: 1.2 }}>
        {view.title.toUpperCase()}
      </Text>
      <View style={{ marginTop: spacing.sm }}>
        <StatValue label="PB" value={durationOrDash(view.pbMs)} size="display" />
      </View>
      {filterLabel ? (
        <Text style={{ ...typography.caption, color: colors.textMuted }}>Filtered: {filterLabel}</Text>
      ) : null}
      {view.empty ? (
        <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.sm }}>
          {view.kind === 'segment'
            ? `No eligible results for this segment${filterLabel ? ' with this filter' : ''} yet.${staleNote ? ` ${staleNote}` : ''}`
            : 'No completed attempts yet.'}
        </Text>
      ) : (
        <View style={{ marginTop: spacing.sm }}>
          <Row label="Median" value={durationOrDash(view.medianMs)} />
          <Row label={view.kind === 'full' ? 'Attempts' : 'Eligible runs'} value={String(view.count)} />
          <Row
            label="Last"
            value={
              view.lastMs == null
                ? '—'
                : `${formatElapsed(view.lastMs)}${view.lastRank != null ? ` · #${view.lastRank}` : ''}`
            }
          />
        </View>
      )}
    </Card>
  );
}

export function JourneyDetailScreen({
  origin,
  destination,
  summary,
  statistics,
  grouping,
  rankedHistory,
  pathVariants,
  hotspots,
  busy,
  error,
  onBack,
  onHistory,
  onOpenGroupAttempts,
  onOpenPathVariant,
  onOpenHotspotAttempt,
  onRetryHotspots,
  selectedBoard = FULL_ROUTE_SELECTION,
  onSelectBoard,
  segmentFilter: hostSegmentFilter,
  onSegmentFilterChange,
  onRecordPathVariant,
  segments,
  segmentsRefreshKey,
  onOpenCheckpoints,
  onOpenSegmentAttempt,
}: JourneyDetailScreenProps) {
  const [statsView, setStatsView] = useState<JourneyStatsView>('overall');
  // Local fallback so the selector still works when a host does not own the selection.
  const [localBoard, setLocalBoard] = useState(selectedBoard);
  const requestedBoard = onSelectBoard ? selectedBoard : localBoard;
  const chooseBoard = (key: string) => {
    setLocalBoard(key);
    onSelectBoard?.(key);
  };
  const [localFilter, setLocalFilter] = useState<JourneySegmentFilter>(DEFAULT_SEGMENT_FILTER);
  const segmentFilter = onSegmentFilterChange && hostSegmentFilter ? hostSegmentFilter : localFilter;
  const updateSegmentFilter = (patch: Partial<JourneySegmentFilter>) => {
    const next = { ...segmentFilter, ...patch };
    setLocalFilter(next);
    onSegmentFilterChange?.(next);
  };
  const segmentGroup = useMemo(
    () => resolveSegmentFilterGroup(grouping, segmentFilter.groupKey),
    [grouping, segmentFilter.groupKey],
  );
  const segmentSort: SegmentBoardSort = segmentFilter.sort;
  const leaderboardExpanded = segmentFilter.expanded;
  const setLeaderboardExpanded = (expanded: boolean) => updateSegmentFilter({ expanded });
  const segmentsEnabled = segments && onOpenCheckpoints && onOpenSegmentAttempt ? segments : undefined;
  const boardsState = useSegmentBoards(
    segmentsEnabled,
    {
      originPlaceId: origin.id,
      destinationPlaceId: destination.id,
      transportationMode: summary.transportationMode,
    },
    { group: segmentGroup, sort: segmentSort, refreshKey: segmentsRefreshKey },
  );
  const boardView = useMemo(
    () =>
      selectBoardView({
        selection: requestedBoard,
        boards: boardsState.result?.boards ?? [],
        boardsLoaded: boardsState.result != null,
        full: { summary, statistics, rankedRows: rankedHistory },
      }),
    [boardsState.result, rankedHistory, requestedBoard, statistics, summary],
  );
  const onSegmentBoard = boardView.kind === 'segment';
  const showFullRouteSections = fullRouteSectionsVisible(boardView);
  const staleNote =
    boardsState.result?.status.needsRecalculation === true ? 'Recalculate segments to time past runs.' : null;
  const preview = leaderboardPreview(boardView.rows, leaderboardExpanded);
  const hiddenRowCount = boardView.rows.length - preview.length;
  const canExpandLeaderboard = leaderboardExpanded || boardView.rows.length > preview.length;

  const variantStyles = pathVariantDisplayStyles(pathVariants.map((item) => item.route.id));
  const variantMapLines = pathVariantsToMapLines(pathVariants);
  const [hotspotOrder, setHotspotOrder] = useState<DelayHotspotOrder>('total');
  // One view at a time (recurring list or heat panel); expanded and selection survive switches.
  const [waitView, setWaitView] = useState(createJourneyWaitViewState);
  const presentation = presentWaitView(waitView);
  const scrollRef = useRef<ScrollView>(null);
  // Y of the view switch inside the scroll content, so drill-down can bring the list into view.
  const waitSwitchY = useRef(0);
  // Drill-down from the heat panel scrolls to the selected card once the list has laid out.
  const pendingHotspotScroll = useRef<string | null>(null);
  const hotspotCardOffsets = useRef(new Map<string, number>());
  const recurringSectionY = useRef<number | null>(null);
  const recurringListY = useRef<number | null>(null);
  const analysis = hotspots.status === 'ready' ? hotspots.analysis : null;
  const rankedHotspots = useMemo(
    () => rankDelayHotspots(analysis?.hotspots ?? [], hotspotOrder),
    [analysis, hotspotOrder],
  );
  const shownHotspots = useMemo(
    () => visibleDelayHotspots(rankedHotspots, waitView.expanded),
    [rankedHotspots, waitView.expanded],
  );
  const [heatMode, setHeatMode] = useState<DelayHeatMode>('frequency');
  // Pure function of (analysis, mode): map gestures and re-renders never recompute it.
  const heatView = useMemo(
    () => delayHeatViewState(hotspots.status, analysis, heatMode),
    [analysis, heatMode, hotspots.status],
  );
  // Recurring pins and heat circles are mutually exclusive: pins only in the recurring view, heat only in heatmap.
  const mapInputs = useMemo(
    () => mapLayerInputs(waitView.view, shownHotspots, heatView),
    [waitView.view, shownHotspots, heatView],
  );
  const mapHeat = useMemo(() => delayHeatMapFeatures(mapInputs.heatFeatures), [mapInputs.heatFeatures]);
  const hotspotMarkers = useMemo(
    () => delayHotspotMapMarkers(mapInputs.markerHotspots),
    [mapInputs.markerHotspots],
  );
  const selectedHeat =
    mapInputs.heatFeatures.find((item) => item.hotspotId === waitView.selectedHotspotId) ?? null;
  // Pins exist only in the recurring view, so the selection highlight applies only there.
  const selectedMarkerId = presentation.showRecurringList ? waitView.selectedHotspotId : null;

  const changeWaitView = (view: JourneyWaitView) => setWaitView((state) => selectWaitView(state, view));
  const selectHotspot = (hotspotId: string | null) =>
    setWaitView((state) => ({ ...state, selectedHotspotId: hotspotId }));

  const scrollToPendingHotspot = () => {
    const sectionY = recurringSectionY.current;
    const listY = recurringListY.current;
    const target = hotspotScrollTarget({
      pendingHotspotId: pendingHotspotScroll.current,
      cardOffsets: hotspotCardOffsets.current,
      listContentY: sectionY == null || listY == null ? null : sectionY + (styles.statsSection.marginTop ?? 0) + listY,
    });
    if (target == null) {
      return;
    }
    pendingHotspotScroll.current = null;
    scrollRef.current?.scrollTo({ y: target, animated: true });
  };

  // A drilled-into hotspot that is not in the rendered list (unknown id) never reports a card;
  // fall back to the view switch position so the user still lands on the recurring list.
  useEffect(() => {
    const pendingId = pendingHotspotScroll.current;
    if (pendingId == null || shownHotspots.some((item) => item.id === pendingId)) {
      return;
    }
    pendingHotspotScroll.current = null;
    scrollRef.current?.scrollTo({ y: Math.max(0, waitSwitchY.current - 8), animated: true });
  }, [waitView, shownHotspots]);

  return (
    <Screen scrollRef={scrollRef} contentStyle={{ gap: spacing.md }}>
      <ScreenHeader
        title={summary.title}
        subtitle={`${transportationModeIcon(summary.transportationMode)} ${transportationModeLabel(summary.transportationMode)}`}
        onBack={onBack}
        backLabel="Journeys"
      />
        <JourneyBoardSelector
          state={boardsState}
          active={boardView.key}
          fellBack={boardView.fellBack}
          onSelect={(key) => {
            setLeaderboardExpanded(false);
            chooseBoard(key);
          }}
          onOpenCheckpoints={onOpenCheckpoints ?? (() => undefined)}
        />
        <BoardHero view={boardView} filterLabel={onSegmentBoard ? (segmentGroup?.label ?? null) : null} staleNote={staleNote} />
        {showFullRouteSections ? (
        <View style={styles.mapSlot}>
          <DeferredMapSlot style={styles.editorMap}>
            <RouteMap
              path={[]}
              pathVariants={variantMapLines}
              startZone={placeZone(origin, 'departure')}
              finishZone={placeZone(destination, 'arrival')}
              checkpoints={[]}
              waitMarkers={hotspotMarkers}
              selectedMarkerId={selectedMarkerId}
              heat={mapHeat}
              onHeatPress={(hotspotId) => selectHotspot(hotspotId)}
              onWaitMarkerPress={(hotspotId) =>
                setWaitView((state) => ({
                  ...state,
                  selectedHotspotId: state.selectedHotspotId === hotspotId ? null : hotspotId,
                }))
              }
            />
          </DeferredMapSlot>
        </View>
        ) : null}
        {onSegmentBoard ? (
          <SegmentBoardControls
            grouping={grouping}
            group={segmentGroup}
            onGroup={(group) => updateSegmentFilter({ groupKey: group?.key ?? null, expanded: false })}
            sort={segmentSort}
            onSort={(sort) => updateSegmentFilter({ sort })}
          />
        ) : null}
        <View accessibilityLabel="Leaderboard preview">
          <SectionHeader
            title="Leaderboard"
            trailing={
              onSegmentBoard ? (
                canExpandLeaderboard ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setLeaderboardExpanded(!leaderboardExpanded)}
                    hitSlop={8}
                    style={linkTarget}
                  >
                    <Text style={{ ...typography.label, color: colors.info }}>
                      {leaderboardExpanded ? 'SHOW FEWER' : `SHOW ALL ${boardView.rows.length}`}
                    </Text>
                  </Pressable>
                ) : null
              ) : (
                <Pressable accessibilityRole="button" disabled={busy} onPress={onHistory} hitSlop={8} style={linkTarget}>
                  <Text style={{ ...typography.label, color: colors.info }}>SEE ALL HISTORY ›</Text>
                </Pressable>
              )
            }
          />
          {preview.length === 0 ? (
            <EmptyState
              title="No ranked results yet"
              message={
                onSegmentBoard
                  ? 'Results appear here once runs have times for this segment.'
                  : 'Complete a full-route run to start the leaderboard.'
              }
            />
          ) : (
            <Card>
              {preview.map((row, index) => (
                <Row
                  key={row.id}
                  separator={index < preview.length - 1}
                  disabled={busy}
                  label={formatElapsed(row.timeMs)}
                  detail={[row.sourceLabel, row.endedAtMs != null ? formatAttemptStamp(row.endedAtMs) : null, deltaLabel(row.deltaMs)]
                    .filter(Boolean)
                    .join(' · ')}
                  value={leaderboardRowBadge(row)}
                  valueTone={row.isPb ? 'success' : undefined}
                  accessibilityLabel={`Open ${row.sourceLabel ?? 'run'} ${formatElapsed(row.timeMs)}, ${leaderboardRowBadge(row)}`}
                  onPress={() =>
                    row.segmentKey != null && onOpenSegmentAttempt
                      ? onOpenSegmentAttempt(row.attemptId, row.segmentKey)
                      : onOpenHotspotAttempt(row.attemptId)
                  }
                />
              ))}
              {onSegmentBoard && hiddenRowCount > 0 ? (
                <Text style={{ ...typography.caption, color: colors.textMuted }}>
                  +{hiddenRowCount} more on this board
                </Text>
              ) : null}
            </Card>
          )}
        </View>
        {onSegmentBoard ? (
          <Card variant="outlined" accessibilityLabel="Full route sections hidden">
            <Text style={{ ...typography.caption, color: colors.textMuted }}>
              Full route statistics, route analytics, path variants and history are not shown for a segment board.
              Use the filters and order above for this segment&apos;s results.
            </Text>
            <View style={{ marginTop: spacing.sm }}>
              <SecondaryButton
                label="SHOW FULL ROUTE"
                accessibilityLabel="Switch to the full route board"
                width="inline"
                onPress={() => {
                  setLeaderboardExpanded(false);
                  chooseBoard(FULL_ROUTE_SELECTION);
                }}
              />
            </View>
          </Card>
        ) : (
          <JourneyStatisticsDashboard
            statistics={statistics}
            grouping={grouping}
            view={statsView}
            onChangeView={setStatsView}
            onSelectGroup={(group) => {
              if (group) {
                onOpenGroupAttempts(group);
              }
            }}
          />
        )}
        {showFullRouteSections ? (
          <>
        <SectionHeader title="Route analytics" />
        <View
          onLayout={(event) => {
            waitSwitchY.current = event.nativeEvent.layout.y;
          }}
        >
          <JourneyWaitViewSwitch view={waitView.view} onSelect={changeWaitView} />
        </View>
        {presentation.showHeatPanel ? (
          <JourneyDelayHeat
            view={heatView}
            mode={heatMode}
            selected={selectedHeat}
            onChangeMode={setHeatMode}
            onOpenHotspot={(hotspotId) => {
              // The heat panel is unmounted here, so the list remounts and reports fresh layouts.
              pendingHotspotScroll.current = hotspotId;
              hotspotCardOffsets.current.clear();
              recurringSectionY.current = null;
              recurringListY.current = null;
              setWaitView((state) =>
                openHotspotFromHeat(
                  state,
                  hotspotId,
                  shownHotspots.map((item) => item.id),
                ),
              );
            }}
          />
        ) : null}
        {presentation.showRecurringList ? (
          <View
            onLayout={(event) => {
              recurringSectionY.current = event.nativeEvent.layout.y;
              scrollToPendingHotspot();
            }}
          >
            <JourneyDelayHotspots
              state={hotspots}
              analysis={analysis}
              ranked={rankedHotspots}
              visible={shownHotspots}
              order={hotspotOrder}
              expanded={waitView.expanded}
              selectedId={waitView.selectedHotspotId}
              busy={busy}
              onChangeOrder={setHotspotOrder}
              onToggleExpanded={() => setWaitView((state) => ({ ...state, expanded: !state.expanded }))}
              onSelect={selectHotspot}
              onOpenAttempt={onOpenHotspotAttempt}
              onRetry={onRetryHotspots}
              onListLayout={(y) => {
                recurringListY.current = y;
                scrollToPendingHotspot();
              }}
              onCardLayout={(hotspotId, y) => {
                hotspotCardOffsets.current.set(hotspotId, y);
                scrollToPendingHotspot();
              }}
            />
          </View>
        ) : null}
        <SectionHeader title="Route variants" />
        <Text style={{ ...typography.caption, color: colors.textMuted }}>
          Any path between these places counts. Journey PB is the headline. Path variants are optional
          secondary analytics.
        </Text>
        {pathVariants.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            {pathVariants.map((item) => {
              const variantStyle = variantStyles.get(item.route.id) ?? pathVariantDisplayStyle(item.route.id);
              return (
                <Card key={item.route.id} disabled={busy} onPress={() => onOpenPathVariant(item.route.id)}>
                  <View style={styles.cardTitleRow}>
                    <View
                      accessibilityLabel={`${item.route.name} path color`}
                      style={[
                        styles.variantSwatch,
                        { backgroundColor: variantStyle.color },
                      ]}
                    />
                    <Text style={[styles.cardTitle, styles.variantCardTitle]}>{item.route.name}</Text>
                  </View>
                  <Text style={styles.cardMeta}>
                    {item.attemptCount} attempt{item.attemptCount === 1 ? '' : 's'}
                    {item.pbTimeMs == null ? '' : ` · variant PB ${formatElapsed(item.pbTimeMs)}`}
                    {item.typicalTimeMs == null ? '' : ` · typical ${formatElapsed(item.typicalTimeMs)}`}
                  </Text>
                </Card>
              );
            })}
          </View>
        ) : (
          <Text style={{ ...typography.caption, color: colors.textMuted }}>No path variants discovered yet.</Text>
        )}
        {onRecordPathVariant ? (
          <SecondaryButton label="RECORD PATH VARIANT" disabled={busy} onPress={onRecordPathVariant} />
        ) : null}
          </>
        ) : null}
        {error ? <Text style={{ ...typography.body, color: colors.danger }}>{error}</Text> : null}
        <View style={{ gap: spacing.sm }}>
          {showFullRouteSections ? <PrimaryButton label="HISTORY" disabled={busy} onPress={onHistory} /> : null}
          {onOpenCheckpoints ? (
            <SecondaryButton label="CHECKPOINTS & SEGMENTS" disabled={busy} onPress={onOpenCheckpoints} />
          ) : null}
        </View>
    </Screen>
  );
}

const linkTarget = { minHeight: 48, justifyContent: 'center' } as const;
