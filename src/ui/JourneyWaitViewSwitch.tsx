import { waitViewOptions, type JourneyWaitView } from '../product/journey-wait-view';
import { SegmentedControl } from './primitives';

/** Two-state segmented control: exactly one view is selected and shown below it. */
export function JourneyWaitViewSwitch({
  view,
  onSelect,
}: {
  view: JourneyWaitView;
  onSelect: (view: JourneyWaitView) => void;
}) {
  return (
    <SegmentedControl
      accessibilityLabel="Route analytics view"
      selectedId={view}
      onSelect={onSelect}
      options={waitViewOptions(view).map((option) => ({
        id: option.key,
        label: option.label,
        accessibilityLabel: option.accessibilityLabel,
      }))}
    />
  );
}
