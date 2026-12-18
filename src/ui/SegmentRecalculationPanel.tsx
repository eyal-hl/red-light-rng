import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import type { CompetitiveCheckpointPool } from '../domain/competitive-checkpoint';
import { SEGMENT_RECALCULATION_CONFIRM_WARNING } from '../domain/history-recalculation';
import type {
  CompetitiveSegmentsService,
  SegmentPoolStatus,
  SegmentRecalculationPreview,
  SegmentRecalculationService,
} from '../product/competitive-segments';
import { segmentRecalcSummary } from '../product/competitive-segments-view';
import type { RecalculationProgress } from '../product/history-recalculation';
import { Card, PrimaryButton, SecondaryButton } from './primitives';
import { colors, spacing, typography } from './theme';

const PAUSED_RETRY_MS = 3_000;

type Props = {
  service: SegmentRecalculationService;
  segments: CompetitiveSegmentsService;
  pool: CompetitiveCheckpointPool;
  /** Called after a job was published (or cancelled) so boards and status can refresh. */
  onChanged: () => void;
};

/**
 * Manual "Recalculate segments" action (#81). Nothing here runs without an explicit press: not on
 * save, upgrade, restore or browsing. A job found on relaunch is only offered for resuming. All work
 * happens in bounded background chunks, so navigation stays responsive.
 */
export function SegmentRecalculationPanel({ service, segments, pool, onChanged }: Props) {
  const [progress, setProgress] = useState<RecalculationProgress | null>(null);
  const [status, setStatus] = useState<SegmentPoolStatus | null>(null);
  const [preview, setPreview] = useState<SegmentRecalculationPreview | null>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);
  const runningRef = useRef(false);

  const refresh = useCallback(async () => {
    const [current, nextStatus] = await Promise.all([service.getProgress(), segments.getPoolStatus(pool)]);
    if (mounted.current) {
      setProgress(current);
      setStatus(nextStatus);
    }
  }, [pool, segments, service]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const run = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setWorking(true);
    setNotice(null);
    try {
      const result = await service.run({
        onProgress: (next) => {
          if (mounted.current) setProgress(next);
        },
        shouldStop: () => !mounted.current,
      });
      if (result.status === 'published') {
        onChanged();
      } else if (result.status === 'cancelled') {
        setNotice(result.progress.job.message);
      } else if (result.status === 'publish_failed') {
        setNotice(`Publishing failed and nothing was changed (${result.error}). You can resume to try again.`);
      }
      if ('progress' in result && result.progress && mounted.current) setProgress(result.progress);
      if (mounted.current) setStatus(await segments.getPoolStatus(pool));
    } catch (caught) {
      if (mounted.current) setNotice(caught instanceof Error ? caught.message : 'Segment recalculation failed.');
    } finally {
      runningRef.current = false;
      if (mounted.current) setWorking(false);
    }
  }, [onChanged, pool, segments, service]);

  // While paused behind a live attempt, poll gently; it resumes by itself once no run is open.
  const paused = progress?.displayStatus === 'paused';
  useEffect(() => {
    if (!paused || working) return undefined;
    const timer = setTimeout(() => {
      void run();
    }, PAUSED_RETRY_MS);
    return () => clearTimeout(timer);
  }, [paused, working, run, progress]);

  const openConfirmation = async () => {
    setNotice(null);
    setPreview(await service.preview(pool));
  };

  const confirm = async () => {
    const started = await service.start({ pool });
    setPreview(null);
    if (!started.ok) {
      setNotice(started.reason);
      return;
    }
    setProgress(started.progress);
    if (started.alreadyExists) setNotice('A segment recalculation is already in progress.');
    void run();
  };

  const cancel = async () => {
    const result = await service.cancel();
    setProgress(result.progress);
    await refresh();
    onChanged();
  };

  const retryFailed = async () => {
    const started = await service.retryFailed();
    if (!started.ok) {
      setNotice(started.reason);
      return;
    }
    setProgress(started.progress);
    void run();
  };

  const active = progress && (progress.job.status === 'running' || progress.job.status === 'ready');
  const summary = status ? segmentRecalcSummary(status) : null;
  const otherJob = status?.blockingJobKind === 'history';

  const confirmBlocked = preview?.openAttempt || preview?.candidateCount === 0 || preview?.blockingJobKind === 'history';

  return (
    <Card accessibilityLabel="Segment recalculation">
      <Text style={cardTitle}>Recalculate segments</Text>
      <Text style={mutedText}>
        {summary?.headline ?? 'Checking segment results…'} Manual only; nothing changes until you confirm.
      </Text>
      {summary?.staleLabel ? <Text style={cautionText}>{summary.staleLabel}</Text> : null}

      {preview ? (
        <View style={block}>
          <Text style={cautionText}>{SEGMENT_RECALCULATION_CONFIRM_WARNING}</Text>
          <Text style={bodyText}>
            {preview.candidateCount} run{preview.candidateCount === 1 ? '' : 's'} will be processed.
          </Text>
          {preview.openAttempt ? (
            <Text style={errorText}>Finish or cancel the current run before recalculating segments.</Text>
          ) : null}
          {preview.blockingJobKind === 'history' ? (
            <Text style={errorText}>A history recalculation is in progress. Finish or cancel it first.</Text>
          ) : null}
          <View style={actionRow}>
            <PrimaryButton
              label="CONFIRM RECALCULATION"
              width="inline"
              disabled={confirmBlocked}
              onPress={() => void confirm()}
            />
            <SecondaryButton label="NOT NOW" width="inline" onPress={() => setPreview(null)} />
          </View>
        </View>
      ) : null}

      {progress ? <SegmentProgressSummary progress={progress} /> : null}
      {notice ? <Text style={cautionText}>{notice}</Text> : null}

      <View style={actionRow}>
        {!preview && !active && summary?.offerRecalculate && !otherJob ? (
          <PrimaryButton label="RECALCULATE SEGMENTS" width="inline" onPress={() => void openConfirmation()} />
        ) : null}
        {active && !working ? <PrimaryButton label="RESUME" width="inline" onPress={() => void run()} /> : null}
        {active ? (
          <SecondaryButton label="CANCEL RECALCULATION" width="inline" onPress={() => void cancel()} />
        ) : null}
        {progress?.canRetryFailed && !working ? (
          <SecondaryButton
            label={`RETRY FAILED (${progress.counts.errors})`}
            width="inline"
            onPress={() => void retryFailed()}
          />
        ) : null}
      </View>
    </Card>
  );
}

function SegmentProgressSummary({ progress }: { progress: RecalculationProgress }) {
  const { counts, job } = progress;
  const label =
    progress.displayStatus === 'paused'
      ? 'Paused while a run is open. It continues when no run is armed or active.'
      : progress.displayStatus === 'running'
        ? 'Recalculating… checkpoint and place edits are locked until this finishes or is cancelled.'
        : progress.displayStatus === 'ready'
          ? 'Ready to publish.'
          : progress.displayStatus === 'published'
            ? 'Finished. Segment results were applied in one step.'
            : 'Cancelled. No results were changed.';
  return (
    <View accessibilityLabel="Segment recalculation progress">
      <Text style={bodyText}>{label}</Text>
      {job.message ? <Text style={cautionText}>{job.message}</Text> : null}
      {job.status !== 'cancelled' ? (
        <Text style={mutedText}>
          Processed {counts.processed} of {counts.candidates} · Updated {counts.updated} · Skipped {progress.skippedTotal} ·
          Errors {counts.errors}
        </Text>
      ) : null}
    </View>
  );
}

const cardTitle = { color: colors.text, ...typography.bodyStrong } as const;
const bodyText = { color: colors.textSoft, ...typography.body } as const;
const mutedText = { color: colors.textMuted, ...typography.caption, marginTop: spacing.xs } as const;
const cautionText = { color: colors.caution, ...typography.body, marginTop: spacing.sm } as const;
const errorText = { color: colors.danger, ...typography.body, marginTop: spacing.sm } as const;
const block = { gap: spacing.xs, marginTop: spacing.sm } as const;
const actionRow = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md } as const;
