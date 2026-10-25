export interface AnalystAutoExpandState {
  newestRunId: string | null;
  baselineRunId: string | null;
  awaitingNewRun: boolean;
  openRunId: string | null;
  hasAutoExpanded: boolean;
}

export interface AnalystAutoExpandResult {
  runIdToOpen: string | null;
  awaitingNewRun: boolean;
  hasAutoExpanded: boolean;
}

/** Resolve whether the live history head should open without overriding a manual collapse. */
export function resolveAnalystAutoExpand(
  state: AnalystAutoExpandState,
): AnalystAutoExpandResult {
  if (state.awaitingNewRun) {
    if (!state.newestRunId || state.newestRunId === state.baselineRunId) {
      return {
        runIdToOpen: null,
        awaitingNewRun: true,
        hasAutoExpanded: state.hasAutoExpanded,
      };
    }
    return {
      runIdToOpen: state.newestRunId,
      awaitingNewRun: false,
      hasAutoExpanded: true,
    };
  }

  if (state.openRunId || !state.newestRunId || state.hasAutoExpanded) {
    return {
      runIdToOpen: null,
      awaitingNewRun: false,
      hasAutoExpanded: state.hasAutoExpanded,
    };
  }

  return {
    runIdToOpen: state.newestRunId,
    awaitingNewRun: false,
    hasAutoExpanded: true,
  };
}
