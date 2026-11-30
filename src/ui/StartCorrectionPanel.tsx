import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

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
import { styles } from './styles';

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
 * Loaded asynchronously: back/done never wait for it.
 */
export function StartCorrectionPanel({ service, attempt, busy, onApply, onRevert }: Props) {
  // The screen mounts this panel with a key that changes with the correction, so state never leaks.
  const [view, setView] = useState<StartCorrectionPanelView | null>(null);
  const [failed, setFailed] = useState(false);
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
  }, [service, attempt.id, correctionKey]);

  if (failed || !view || view.state === 'hidden') {
    return null;
  }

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

  if (view.state === 'offer') {
    const disabled = busy || view.blockReason != null;
    return (
      <View accessibilityLabel="Competitive start">
        <Text style={styles.sectionLabel}>COMPETITIVE START</Text>
        <Text style={styles.mutedText}>
          Counted from {view.originName}
          {view.recordedMs != null ? ` · ${formatElapsed(view.recordedMs)}` : ''}. Walked part of the way first?
        </Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setOpen((value) => !value)}
            style={[styles.button, styles.secondaryButton, disabled ? styles.disabledButton : null]}
          >
            <Text style={styles.buttonText}>{START_CORRECTION_ACTION_LABEL.toUpperCase()}</Text>
          </Pressable>
        </View>
        {view.blockReason ? <Text style={styles.warningText}>{view.blockReason}</Text> : null}
        {open && !view.blockReason
          ? view.options.map((option) => (
              <Pressable
                key={option.checkpointId}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => confirmApply(option, view.originName)}
                style={styles.splitBlock}
              >
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Started from {option.checkpointName}</Text>
                  <Text style={styles.statValue}>{formatElapsed(option.suffixDurationMs)}</Text>
                </View>
                <Text style={styles.cardMeta}>{startCorrectionOptionSummary(option, formatElapsed)}</Text>
              </Pressable>
            ))
          : null}
      </View>
    );
  }

  const disabled = busy || view.blockReason != null;
  return (
    <View accessibilityLabel="Competitive start">
      <Text style={styles.sectionLabel}>COMPETITIVE START · CORRECTED</Text>
      <Text style={view.state === 'unavailable' ? styles.warningText : styles.statusText}>
        {view.state === 'unavailable'
          ? `Correction evidence unavailable. ${view.message ?? ''}`.trim()
          : `Started from ${view.checkpointName}${view.competitiveMs != null ? ` · ${formatElapsed(view.competitiveMs)}` : ''}`}
      </Text>
      <Text style={styles.mutedText}>
        Recorded start: {view.originName}
        {view.recordedMs != null ? ` · ${formatElapsed(view.recordedMs)}` : ''}. The recorded GPS and official time are kept.
      </Text>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={confirmRevert}
          style={[styles.button, styles.secondaryButton, disabled ? styles.disabledButton : null]}
        >
          <Text style={styles.buttonText}>{START_CORRECTION_REVERT_LABEL.toUpperCase()}</Text>
        </Pressable>
      </View>
      {view.blockReason ? <Text style={styles.warningText}>{view.blockReason}</Text> : null}
    </View>
  );
}
