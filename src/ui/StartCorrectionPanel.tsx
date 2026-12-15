import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import type { Attempt } from '../domain/attempt';
import { formatElapsed } from '../domain/duration';
import type { StartCorrectionOption } from '../domain/start-correction';
import type { CompetitiveSegmentsService } from '../product/competitive-segments';
import {
  START_CORRECTION_ACTION_LABEL,
  START_CORRECTION_REVERT_LABEL,
  START_CORRECTION_REVERT_MESSAGE,
  startCorrectionConfirmMessage,
  startCorrectionOptionSummary,
  type StartCorrectionPanelView,
} from '../product/competitive-segments-view';
import { Card, Row, SecondaryButton, StatusBadge } from './primitives';
import { colors, spacing, typography } from './theme';

type Props = {
  service: CompetitiveSegmentsService;
  attempt: Attempt;
  busy: boolean;
  /** Applies the correction and refreshes the result immediately (the screen owns the reload). */
  onApply: (attemptId: string, checkpointId: string) => void;
  onRevert: (attemptId: string) => void;
};

/**
 * "Change competitive start" (#81): after a completed FULL run on a journey with competitive
 * checkpoints, pick the checkpoint the run really started from. Only checkpoints with a valid
 * recorded outbound crossing are offered; the default stays the recorded start, so a normal run
 * needs no extra step and the section renders nothing unless a correction is possible or applied.
 * Also shown in attempt details, so a missed result-screen action can be corrected (or undone) later.
 * Loaded asynchronously: back/done never wait for it. Redesign 2.0 (stage 2) restyled it as a
 * compact secondary row on the result; preview, confirmation and interlock behaviour are unchanged.
 */
export function StartCorrectionPanel({ service, attempt, busy, onApply, onRevert }: Props) {
  // The screen mounts this panel with a key that changes with the correction, so state never leaks.
  const [view, setView] = useState<StartCorrectionPanelView | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [open, setOpen] = useState(false);
  const correctionKey = attempt.startCorrection?.crossingAtMs ?? 'none';

  useEffect(() => {
    let cancelled = false;
    void service
      .loadStartCorrection(attempt.id)
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [service, attempt.id, correctionKey, retryCount]);

  const retry = () => {
    setFailed(false);
    setRetryCount((count) => count + 1);
  };

  const confirmApply = (option: StartCorrectionOption, originName: string) => {
    Alert.alert(
      `Start from ${option.checkpointName}?`,
      startCorrectionConfirmMessage(option, originName, formatElapsed),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', onPress: () => onApply(attempt.id, option.checkpointId) },
      ],
    );
  };

  const confirmRevert = () => {
    Alert.alert(START_CORRECTION_REVERT_LABEL, START_CORRECTION_REVERT_MESSAGE, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Revert', onPress: () => onRevert(attempt.id) },
    ]);
  };

  // A failed load must not hide the only Revert action of a corrected run: show a retry card and keep
  // Revert available (the service enforces the revert interlocks, so no preloaded blockReason is needed).
  if (failed) {
    return (
      <Card variant="outlined" accessibilityLabel="Competitive start">
        <View style={{ marginBottom: spacing.sm }}>
          <StatusBadge tone="caution" label="Competitive start · details unavailable" />
        </View>
        <Text style={{ color: colors.text, ...typography.body }}>{"Couldn't load the competitive start details."}</Text>
        <View style={{ marginTop: spacing.md }}>
          <SecondaryButton label="Retry" onPress={retry} disabled={busy} />
        </View>
        {attempt.startCorrection != null ? (
          <View style={{ marginTop: spacing.sm }}>
            <SecondaryButton label={START_CORRECTION_REVERT_LABEL} onPress={confirmRevert} disabled={busy} />
          </View>
        ) : null}
      </Card>
    );
  }

  if (!view || view.state === 'hidden') {
    return null;
  }

  if (view.state === 'offer') {
    const disabled = busy || view.blockReason != null;
    return (
      <Card variant="outlined" accessibilityLabel="Competitive start">
        <Row
          label={START_CORRECTION_ACTION_LABEL}
          detail={`Counted from ${view.originName}${view.recordedMs != null ? ` · ${formatElapsed(view.recordedMs)}` : ''}. Walked part of the way first?`}
          trailing={<Text style={{ color: colors.textMuted, ...typography.heading }}>{open ? '⌃' : '›'}</Text>}
          onPress={() => setOpen((value) => !value)}
          disabled={disabled}
          accessibilityLabel={START_CORRECTION_ACTION_LABEL}
        />
        {view.blockReason ? <Text style={blockStyle}>{view.blockReason}</Text> : null}
        {open && !view.blockReason
          ? view.options.map((option) => (
              <Card
                key={option.checkpointId}
                variant="raised"
                disabled={busy}
                onPress={() => confirmApply(option, view.originName)}
                accessibilityLabel={`Started from ${option.checkpointName}, ${formatElapsed(option.suffixDurationMs)}`}
                style={{ marginTop: spacing.sm }}
              >
                <Row
                  label={`Started from ${option.checkpointName}`}
                  value={formatElapsed(option.suffixDurationMs)}
                  detail={startCorrectionOptionSummary(option, formatElapsed)}
                />
              </Card>
            ))
          : null}
      </Card>
    );
  }

  const disabled = busy || view.blockReason != null;
  return (
    <Card variant="outlined" accessibilityLabel="Competitive start">
      <View style={{ marginBottom: spacing.sm }}>
        <StatusBadge
          tone={view.state === 'unavailable' ? 'caution' : 'info'}
          label={view.state === 'unavailable' ? 'Corrected start · evidence unavailable' : 'Corrected start'}
        />
      </View>
      <Text style={{ color: colors.text, ...typography.body }}>
        {view.state === 'unavailable'
          ? `Correction evidence unavailable. ${view.message ?? ''}`.trim()
          : `Started from ${view.checkpointName}${view.competitiveMs != null ? ` · ${formatElapsed(view.competitiveMs)}` : ''}`}
      </Text>
      <Text style={{ color: colors.textMuted, ...typography.caption, marginTop: spacing.xs, marginBottom: spacing.md }}>
        Recorded start: {view.originName}
        {view.recordedMs != null ? ` · ${formatElapsed(view.recordedMs)}` : ''}. The recorded GPS and official time are kept.
      </Text>
      <SecondaryButton label={START_CORRECTION_REVERT_LABEL} onPress={confirmRevert} disabled={disabled} />
      {view.blockReason ? <Text style={blockStyle}>{view.blockReason}</Text> : null}
    </Card>
  );
}

const blockStyle = {
  color: colors.caution,
  ...typography.caption,
  marginTop: spacing.sm,
} as const;
