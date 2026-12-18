import { Text, View } from 'react-native';

import { formatElapsed, formatOrdinal } from '../domain/duration';
import {
  pbStatusLabel,
  SEGMENTS_PENDING_MESSAGE,
  sourceLabel,
  type AttemptSegmentsView,
} from '../product/competitive-segments-view';
import { Card, ErrorState, Row, SectionHeader } from './primitives';
import { colors, spacing, typography } from './theme';

/** Load state of one attempt's segment view, owned by the result flow (one fetch, shared). */
export type AttemptSegmentsLoad =
  | { status: 'loading'; view: null }
  | { status: 'ready'; view: AttemptSegmentsView }
  | { status: 'error'; view: null };

type Props = {
  load: AttemptSegmentsLoad;
  onRetry: () => void;
  highlightKey: string | null;
  onSelectSegment: (key: string | null) => void;
};

/**
 * Segment times of one run (#81), shown on the Analysis screen. The view is loaded once by the
 * result flow (asynchronously, never blocking Done/Back) and shared with the result hero and the
 * share eligibility; this panel only presents it, with its own error + Retry. Renders nothing for
 * journeys without competitive checkpoints and stays silent while the first load is in flight
 * (no layout shift for unconfigured journeys).
 */
export function AttemptSegmentsPanel({ load, onRetry, highlightKey, onSelectSegment }: Props) {
  if (load.status === 'error') {
    return <ErrorState title="Segment times could not be loaded" onRetry={onRetry} />;
  }
  const view = load.view;
  if (!view || view.state === 'unconfigured') {
    return null;
  }
  return (
    <View accessibilityLabel="Segment times">
      <SectionHeader title="Segments" />
      {view.attemptKind === 'partial' ? (
        <Text style={noteStyle}>
          {sourceLabel('partial')}
          {view.startCheckpointName ? ` · started at ${view.startCheckpointName}` : ''}
        </Text>
      ) : null}
      {view.state === 'pending' ? <Text style={noteStyle}>{SEGMENTS_PENDING_MESSAGE}</Text> : null}
      {view.message ? (
        <Text style={view.state === 'stale' ? warnStyle : noteStyle}>{view.message}</Text>
      ) : null}
      {view.rows.map((row) => {
        const selected = highlightKey === row.key;
        const badge = pbStatusLabel(row.pbStatus);
        const detail =
          row.status === 'valid'
            ? [
                badge,
                row.rank != null ? `${formatOrdinal(row.rank)} of ${row.eligibleCount}` : null,
                row.pbMs != null ? `PB ${formatElapsed(row.pbMs)}` : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : (row.reason ?? undefined);
        return (
          <Card
            key={row.key}
            variant={selected ? 'accent' : 'default'}
            disabled={row.status !== 'valid'}
            onPress={() => onSelectSegment(selected ? null : row.key)}
            accessibilityLabel={`${row.label}, ${row.durationMs == null ? 'unavailable' : formatElapsed(row.durationMs)}`}
            style={{ marginTop: spacing.sm }}
          >
            <Row
              label={row.label}
              value={row.durationMs == null ? '—' : formatElapsed(row.durationMs)}
              detail={detail}
            />
          </Card>
        );
      })}
    </View>
  );
}

const noteStyle = { color: colors.textMuted, ...typography.caption, marginTop: spacing.xs } as const;
const warnStyle = { color: colors.caution, ...typography.caption, marginTop: spacing.xs } as const;
