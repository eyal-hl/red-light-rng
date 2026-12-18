export type AppScreenKind =
  | 'loading'
  | 'init-error'
  | 'home'
  | 'journeys'
  | 'recording'
  | 'review'
  | 'places'
  | 'place-editor'
  | 'settings'
  | 'journey'
  | 'detail'
  | 'editor'
  | 'history'
  | 'attempt'
  | 'attempt-result'
  | 'attempt-detail'
  | 'checkpoints';

/**
 * Sub-views of a result (`attempt-result` / `attempt-detail`): the daily result is the default; the
 * deliberate Analysis screen and its Technical diagnostics are pushed on top of it (redesign 2.0,
 * stage 2). The result kind and its payload never change, so every result-session gate that keys on
 * the kind keeps working.
 */
export type ResultSubView = 'analysis' | 'diagnostics';

export type SystemBackAction =
  | 'none'
  | 'leaveToHome'
  | 'leavePlacesToSettings'
  | 'leaveJourneyToJourneys'
  | 'cancelRecording'
  | 'leavePlaceEditor'
  | 'leaveDetailToJourney'
  | 'cancelEditor'
  | 'leaveHistoryToDetail'
  | 'inspectAttempt'
  | 'acknowledgeAttemptResult'
  | 'leaveAttemptDetailToHistory'
  | 'leaveCheckpointsToJourney'
  | 'leaveAnalysisToResult'
  | 'leaveDiagnosticsToAnalysis';

export type SystemBackActions = {
  leaveToHome: () => void;
  leavePlacesToSettings: () => void;
  leaveJourneyToJourneys: () => void;
  cancelRecording: () => void;
  leavePlaceEditor: () => void;
  leaveDetailToJourney: () => void;
  cancelEditor: () => void;
  leaveHistoryToDetail: () => void;
  inspectAttempt: () => void;
  acknowledgeAttemptResult: () => void;
  leaveAttemptDetailToHistory: () => void;
  leaveCheckpointsToJourney: () => void;
  leaveAnalysisToResult: () => void;
  leaveDiagnosticsToAnalysis: () => void;
};

export function isRootScreen(kind: AppScreenKind): boolean {
  return kind === 'home' || kind === 'loading' || kind === 'init-error';
}

export function systemBackAction(kind: AppScreenKind, view?: ResultSubView | null): SystemBackAction {
  if ((kind === 'attempt-result' || kind === 'attempt-detail') && view) {
    // Analysis / diagnostics are pushed screens: back pops one level and never acknowledges the
    // result or leaves history by accident.
    return view === 'diagnostics' ? 'leaveDiagnosticsToAnalysis' : 'leaveAnalysisToResult';
  }
  switch (kind) {
    case 'loading':
    case 'init-error':
    case 'home':
      return 'none';
    // Non-Start tab roots return to Start; Start (home) is the only root that exits the app.
    case 'journeys':
    case 'settings':
    case 'review':
      return 'leaveToHome';
    case 'places':
      return 'leavePlacesToSettings';
    case 'journey':
      return 'leaveJourneyToJourneys';
    case 'place-editor':
      return 'leavePlaceEditor';
    case 'detail':
      return 'leaveDetailToJourney';
    case 'recording':
      return 'cancelRecording';
    case 'editor':
      return 'cancelEditor';
    case 'history':
      return 'leaveHistoryToDetail';
    case 'attempt':
      return 'inspectAttempt';
    case 'attempt-result':
      return 'acknowledgeAttemptResult';
    case 'attempt-detail':
      return 'leaveAttemptDetailToHistory';
    case 'checkpoints':
      return 'leaveCheckpointsToJourney';
  }
}

export function handleSystemBack(
  kind: AppScreenKind,
  actions: SystemBackActions,
  view?: ResultSubView | null,
): boolean {
  const action = systemBackAction(kind, view);
  if (action === 'none') {
    return false;
  }
  actions[action]();
  return true;
}
