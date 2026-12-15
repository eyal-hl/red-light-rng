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
  | 'leaveCheckpointsToJourney';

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
};

export function isRootScreen(kind: AppScreenKind): boolean {
  return kind === 'home' || kind === 'loading' || kind === 'init-error';
}

export function systemBackAction(kind: AppScreenKind): SystemBackAction {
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

export function handleSystemBack(kind: AppScreenKind, actions: SystemBackActions): boolean {
  const action = systemBackAction(kind);
  if (action === 'none') {
    return false;
  }
  actions[action]();
  return true;
}
