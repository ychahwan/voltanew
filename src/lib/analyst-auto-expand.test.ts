import { describe, expect, it } from "vitest";
import { resolveAnalystAutoExpand } from "./analyst-auto-expand";

describe("Analyst history auto expansion", () => {
  it("opens the first history item once when history arrives", () => {
    expect(resolveAnalystAutoExpand({
      newestRunId: "run-1",
      baselineRunId: null,
      awaitingNewRun: false,
      openRunId: null,
      hasAutoExpanded: false,
    })).toEqual({
      runIdToOpen: "run-1",
      awaitingNewRun: false,
      hasAutoExpanded: true,
    });
  });

  it("waits while the history head is still the pre-submission run", () => {
    expect(resolveAnalystAutoExpand({
      newestRunId: "run-old",
      baselineRunId: "run-old",
      awaitingNewRun: true,
      openRunId: "run-old",
      hasAutoExpanded: true,
    })).toEqual({
      runIdToOpen: null,
      awaitingNewRun: true,
      hasAutoExpanded: true,
    });
  });

  it("opens the new run even when an older run is already open", () => {
    expect(resolveAnalystAutoExpand({
      newestRunId: "run-new",
      baselineRunId: "run-old",
      awaitingNewRun: true,
      openRunId: "run-old",
      hasAutoExpanded: true,
    })).toEqual({
      runIdToOpen: "run-new",
      awaitingNewRun: false,
      hasAutoExpanded: true,
    });
  });

  it("does not reopen a run the user manually collapsed", () => {
    expect(resolveAnalystAutoExpand({
      newestRunId: "run-1",
      baselineRunId: null,
      awaitingNewRun: false,
      openRunId: null,
      hasAutoExpanded: true,
    })).toEqual({
      runIdToOpen: null,
      awaitingNewRun: false,
      hasAutoExpanded: true,
    });
  });
});
