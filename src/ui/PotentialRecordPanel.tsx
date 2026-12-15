import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import type { Attempt } from '../domain/attempt';
import { formatElapsed } from '../domain/duration';
import type { CompetitiveSegmentsService, PotentialRecordView } from '../product/competitive-segments';
import {
  describePotentialRecord,
  POTENTIAL_CONFIG_CHANGED_MESSAGE,
  POTENTIAL_RECORD_DISCLAIMER,
} from '../product/competitive-segments-view';
import { Card, Row, StatusBadge } from './primitives';
import { colors, spacing, typography } from './theme';

type Props = {
  service: CompetitiveSegmentsService;
  attempt: Attempt;
};

/**
 * Hypothetical "potential full-route record" of a completed checkpoint-start run (#81), shown next
 * to the actual full-route PB. Loaded asynchronously and display-only: nothing is saved, ranked or
 * counted. Renders nothing for full runs and for runs without a completed partial result. On the
 * redesigned result it is a visually distinct secondary card (outlined, info-toned Hypothetical
 * badge) so it is never mistaken for the official hero time.
 */
export function PotentialRecordPanel({ service, attempt }: Props) {
  // The screen mounts this panel with `key={attempt.id}`, so state never leaks between attempts.
  const [view, setView] = useState<PotentialRecordView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void service
      .loadPotentialRecord(attempt.id)
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [service, attempt.id]);

  if (failed) {
    return <Text style={noteStyle}>The potential record could not be calculated.</Text>;
  }
  if (!view || view.state === 'not_applicable') {
    return null;
  }
  if (view.state === 'config_changed') {
    return (
      <Card variant="outlined" accessibilityLabel="Potential full-route record">
        <View style={headerStyle}>
          <Text style={titleStyle}>Potential full-route record</Text>
          <StatusBadge tone="info" label="Hypothetical" />
        </View>
        <Text style={noteStyle}>{POTENTIAL_CONFIG_CHANGED_MESSAGE}</Text>
      </Card>
    );
  }
  const described = describePotentialRecord(view.result, view.checkpointName, formatElapsed);
  return (
    <Card variant="outlined" accessibilityLabel="Potential full-route record">
      <View style={headerStyle}>
        <Text style={titleStyle}>Potential full-route record</Text>
        <StatusBadge tone="info" label="Hypothetical" />
      </View>
      <Text style={{ color: colors.textSoft, ...typography.body }}>{described.pbLine}</Text>
      <Text style={noteStyle}>{described.sampleLine}</Text>
      {described.rows.map((row) => (
        <Row
          key={row.kind}
          label={row.title}
          value={row.totalMs == null ? '—' : formatElapsed(row.totalMs)}
          valueTone={row.tone === 'record' ? 'success' : undefined}
          detail={row.detail}
          separator
        />
      ))}
      <Text style={noteStyle}>{POTENTIAL_RECORD_DISCLAIMER}</Text>
    </Card>
  );
}

const headerStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: spacing.sm,
  marginBottom: spacing.sm,
} as const;
const titleStyle = { color: colors.text, ...typography.bodyStrong, flex: 1 } as const;
const noteStyle = { color: colors.textMuted, ...typography.caption, marginTop: spacing.xs } as const;
