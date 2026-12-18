import { Pressable, Text, View } from 'react-native';

import { formatElapsed, formatPercent } from '../domain/duration';
import {
  formatExplanationDelta,
  type ExplanationRow,
  type ResultExplanation,
} from '../domain/result-explanation';
import { isMovementDisplayable, type MovementBreakdown } from '../domain/movement-analysis';
import {
  formatWaitEventDuration,
  formatWaitEventLocation,
  type WaitEvent,
} from '../domain/wait-events';
import {
  describeWaitComparisonUnavailable,
  formatWaitComparisonDelta,
  formatWaitComparisonLocation,
  type WaitComparison,
  type WaitComparisonLocationEntry,
} from '../domain/wait-comparison';
import { styles } from './styles';

/**
 * Run-analysis blocks (redesign 2.0 stage 2): WHERE TIME WENT, WAITING VS PB and MOVEMENT, moved
 * unchanged from the old single-scroll result screen into the Analysis screen. Pure presentation
 * of existing analysis outputs; selection state is owned by the screen.
 */

export function deltaStyle(deltaMs: number | null) {
  if (deltaMs == null || deltaMs === 0) {
    return styles.deltaNeutral;
  }
  return deltaMs < 0 ? styles.deltaFaster : styles.deltaSlower;
}

export function stopCountLabel(count: number): string {
  return count === 1 ? '1 stop' : `${count} stops`;
}

export function ResultExplanationBlock({
  explanation,
  displayedComparisonLocations,
  selectedComparisonId,
  onSelectLocation,
}: {
  explanation: ResultExplanation;
  displayedComparisonLocations: WaitComparisonLocationEntry[];
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  if (explanation.availability === 'no_comparison_target') {
    return null;
  }

  if (explanation.availability === 'headline_only') {
    return (
      <View style={styles.explanationSection}>
        <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
        <Text style={styles.mutedText}>No trustworthy waiting or moving breakdown versus this PB.</Text>
      </View>
    );
  }

  if (explanation.rows.length === 0) {
    return (
      <View style={styles.explanationSection}>
        <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
        <Text style={styles.mutedText}>No large enough waiting or moving difference to highlight.</Text>
      </View>
    );
  }

  return (
    <View style={styles.explanationSection}>
      <Text style={styles.sectionLabel}>WHERE TIME WENT</Text>
      {explanation.headlineDeltaMs != null ? (
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>vs PB</Text>
          <Text style={deltaStyle(explanation.headlineDeltaMs)}>
            {formatExplanationDelta(explanation.headlineDeltaMs)}
          </Text>
        </View>
      ) : null}
      {explanation.rows.map((row) => (
        <ExplanationRowView
          key={row.id}
          row={row}
          displayedComparisonLocations={displayedComparisonLocations}
          selectedComparisonId={selectedComparisonId}
          onSelectLocation={onSelectLocation}
        />
      ))}
    </View>
  );
}

function ExplanationRowView({
  row,
  displayedComparisonLocations,
  selectedComparisonId,
  onSelectLocation,
}: {
  row: ExplanationRow;
  displayedComparisonLocations: WaitComparisonLocationEntry[];
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  const linkedLocation =
    row.waitLocationId == null
      ? null
      : (displayedComparisonLocations.find((location) => location.id === row.waitLocationId) ?? null);
  const selected = linkedLocation != null && selectedComparisonId === linkedLocation.id;
  const deltaText = (
    <Text
      style={[
        row.role === 'detail' ? styles.explanationChildDuration : styles.explanationDuration,
        row.deltaMs > 0 ? styles.waitComparisonMore : null,
        row.deltaMs < 0 ? styles.waitComparisonLess : null,
      ]}
    >
      {formatExplanationDelta(row.deltaMs)}
    </Text>
  );
  const labelText = (
    <Text style={row.role === 'detail' ? styles.explanationChildLabel : styles.explanationLabel}>{row.label}</Text>
  );

  if (linkedLocation) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${formatExplanationDelta(row.deltaMs)} ${row.label}`}
        onPress={() => onSelectLocation(linkedLocation)}
        style={[
          styles.explanationRow,
          row.role === 'detail' ? styles.explanationChildRow : null,
          selected ? styles.selectedCard : null,
        ]}
      >
        {deltaText}
        {labelText}
      </Pressable>
    );
  }

  return (
    <View style={[styles.explanationRow, row.role === 'detail' ? styles.explanationChildRow : null]}>
      {deltaText}
      {labelText}
    </View>
  );
}

export function WaitingVsPbBlock({
  comparison,
  selectedComparisonId,
  onSelectLocation,
}: {
  comparison: WaitComparison;
  selectedComparisonId: string | null;
  onSelectLocation: (location: WaitComparisonLocationEntry) => void;
}) {
  if (!comparison.available) {
    return (
      <View style={styles.movementSection}>
        <Text style={styles.sectionLabel}>WAITING VS PB</Text>
        <Text style={styles.mutedText}>
          {comparison.unavailableReason
            ? describeWaitComparisonUnavailable(comparison.unavailableReason)
            : 'Waiting comparison is unavailable.'}
        </Text>
      </View>
    );
  }

  const equal = comparison.waitingDeltaMs === 0;

  return (
    <View style={styles.movementSection}>
      <Text style={styles.sectionLabel}>WAITING VS PB</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Waiting vs PB</Text>
        <Text style={deltaStyle(comparison.waitingDeltaMs)}>
          {formatWaitComparisonDelta(comparison.waitingDeltaMs)}
        </Text>
      </View>
      {equal && comparison.displayedLocations.length === 0 ? (
        <Text style={styles.mutedText}>About the same confirmed waiting as the PB run.</Text>
      ) : null}
      {comparison.displayedLocations.map((location) => {
        const selected = selectedComparisonId === location.id;
        return (
          <Pressable
            key={location.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Waiting versus PB ${formatWaitComparisonDelta(location.deltaMs)}, ${formatWaitComparisonLocation(location)}`}
            onPress={() => onSelectLocation(location)}
            style={[styles.waitRow, selected ? styles.selectedCard : null]}
          >
            <Text
              style={[
                styles.waitDuration,
                location.deltaMs > 0 ? styles.waitComparisonMore : null,
                location.deltaMs < 0 ? styles.waitComparisonLess : null,
              ]}
            >
              {formatWaitComparisonDelta(location.deltaMs)}
            </Text>
            <Text style={styles.waitLocation}>{formatWaitComparisonLocation(location)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function MovementBreakdownBlock({
  breakdown,
  waitEvents,
  selectedWaitId,
  onSelectWait,
}: {
  breakdown: MovementBreakdown;
  waitEvents: WaitEvent[];
  selectedWaitId: string | null;
  onSelectWait: (waitId: string) => void;
}) {
  if (!isMovementDisplayable(breakdown)) {
    return (
      <View style={styles.movementSection}>
        <Text style={styles.sectionLabel}>MOVEMENT</Text>
        <Text style={styles.mutedText}>
          Not enough trustworthy telemetry to classify moving vs waiting.
        </Text>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>Coverage</Text>
          <Text style={styles.statValue}>{formatPercent(breakdown.coverageRatio)}</Text>
        </View>
      </View>
    );
  }

  const waitingShare =
    breakdown.officialTimeMs > 0 ? breakdown.waitingMs / breakdown.officialTimeMs : null;

  return (
    <View style={styles.movementSection}>
      <Text style={styles.sectionLabel}>MOVEMENT</Text>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Moving</Text>
        <Text style={styles.statValue}>{formatElapsed(breakdown.movingMs)}</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Waiting</Text>
        <Text style={styles.statValue}>
          {formatElapsed(breakdown.waitingMs)}
          {waitingShare == null ? '' : ` · ${formatPercent(waitingShare)}`}
          {` · ${stopCountLabel(waitEvents.length)}`}
        </Text>
      </View>
      {waitEvents.map((event, index) => {
        const selected = selectedWaitId === event.id;
        return (
          <Pressable
            key={event.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Wait ${index + 1}, ${formatWaitEventDuration(event.durationMs)}, ${formatWaitEventLocation(event)}`}
            onPress={() => onSelectWait(event.id)}
            style={[styles.waitRow, selected ? styles.selectedCard : null]}
          >
            <Text style={styles.waitDuration}>
              {index + 1}. {formatWaitEventDuration(event.durationMs)}
            </Text>
            <Text style={styles.waitLocation}>{formatWaitEventLocation(event)}</Text>
          </Pressable>
        );
      })}
      {breakdown.trust === 'partial' ? (
        <View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Uncertain</Text>
            <Text style={styles.statValue}>{formatElapsed(breakdown.unknownMs)}</Text>
          </View>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Coverage</Text>
            <Text style={styles.statValue}>{formatPercent(breakdown.coverageRatio)}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}
