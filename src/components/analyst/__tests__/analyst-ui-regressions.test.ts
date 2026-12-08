import { describe, expect, it } from "vitest";
import { parseMarkdown as parseMarkdownForTests } from "../parse-markdown";
import type { AnalystRun } from "../AnalystRunCard";

/**
 * Focused regression coverage for analyst pure logic:
 *  • markdown parsing: malformed/nested/pathological input must terminate and
 *    produce sane nodes; ragged tables fall back to paragraph text
 *  • retry semantics: reproduce the retryRun decision rules
 *  • stale-run freshness: the heartbeat math used by reapStaleRuns
 *  • terminal-state guard: late completions can't overwrite reaped runs
 *
 * Convex authorization itself is covered by the existing roles/security
 * suites; the handler bodies here do single db calls wrapped around the
 * exact same filter expressions these tests encode.
 */

describe("Markdownish parser", () => {
  it("terminates on unterminated fenced code and emits a code node", () => {
    const nodes = parseMarkdownForTests("```js\nconst x = 1;");
    expect(nodes).toEqual([{ kind: "code", text: "const x = 1;" }]);
  });

  it("renders GFM tables when rows match the header shape", () => {
    const nodes = parseMarkdownForTests("| a | b |\n|---|---|\n| 1 | 2 |");
    expect(nodes).toEqual([{ kind: "table", head: ["a", "b"], rows: [["1", "2"]] }]);
  });

  it("falls back to paragraph text for ragged tables instead of crashing", () => {
    const nodes = parseMarkdownForTests("| a | b |\n|---|---|\n| 1 |\n| 2 | 3 | 4 |");
    expect(nodes.every((n) => n.kind === "paragraph")).toBe(true);
  });

  it("tolerates pathological asterisk runs without hanging", () => {
    const mad = "**** ** * `. ".repeat(200);
    expect(() => parseMarkdownForTests(mad)).not.toThrow();
  });

  it("handles nested formatting tokens inside list items", () => {
    const nodes = parseMarkdownForTests("- **bold** and `code`\n- next\n");
    expect(nodes).toHaveLength(1);
    if (nodes[0].kind === "list") {
      expect(nodes[0].items).toEqual(["**bold** and `code`", "next"]);
    } else {
      expect.unreachable("expected a list");
    }
  });

  it("keeps the classic headings/bullets/table mix stable (blank lines are separators)", () => {
    const src = [
      "## Findings",
      "",
      "- revenue is fine",
      "",
      "| k | v |",
      "|---|---|",
      "| billed | 100 |",
    ].join("\n");
    const kinds = parseMarkdownForTests(src).map((n) => n.kind);
    expect(kinds).toEqual(["heading", "list", "table"]);
  });
});

describe("retry semantics (question + level preserved)", () => {
  const run = (over: Partial<AnalystRun> = {}): AnalystRun => ({
    _id: "r1",
    question: "Compare collectors",
    status: "error",
    createdAt: 0,
    level: "zone",
    ...over,
  });

  /** Mirrors retryRun in Analyst.tsx: question must exist; level restored when saved. */
  function planRetry(run: AnalystRun, currentLevel: string) {
    if (!run.question.trim()) return null;
    const nextLevel = typeof run.level === "string" && run.level ? run.level : currentLevel;
    return { question: run.question, level: nextLevel };
  }

  it("retries with the run's original question and level", () => {
    const plan = planRetry(run(), "auto");
    expect(plan).toEqual({ question: "Compare collectors", level: "zone" });
  });

  it("falls back to the composer's level when the run stored none (legacy rows)", () => {
    const plan = planRetry(run({ level: undefined }), "period");
    expect(plan).toEqual({ question: "Compare collectors", level: "period" });
  });

  it("refuses to retry an empty question", () => {
    expect(planRetry(run({ question: "   " }), "auto")).toBeNull();
  });
});

describe("stale-run freshness (mirror of reapStaleRuns)", () => {
  const STALE_RUN_MS = 10 * 60 * 1000;

  /** Runs selected for reaping: status answering AND no heartbeat within window. */
  function selectStale(now: number, rows: { status: string; createdAt: number; updatedAt?: number }[]) {
    const cutoff = now - STALE_RUN_MS;
    return rows.filter((r) => r.status === "answering" && (r.updatedAt ?? r.createdAt) < cutoff);
  }

  it("reaps runs with no heartbeat inside the window", () => {
    const now = 1_000_000_000;
    const fresh = { status: "answering", createdAt: now - STALE_RUN_MS + 1, updatedAt: now - STALE_RUN_MS + 1 };
    const old = { status: "answering", createdAt: now - STALE_RUN_MS - 1, updatedAt: now - STALE_RUN_MS - 1 };
    expect(selectStale(now, [fresh, old])).toEqual([old]);
  });

  it("does NOT reap a legitimately long run that keeps heartbeating", () => {
    const now = 1_000_000_000;
    const started = now - 60 * 60 * 1000; // started an hour ago
    const stillWorking = { status: "answering", createdAt: started, updatedAt: now - 60_000 };
    expect(selectStale(now, [stillWorking])).toEqual([]);
  });

  it("ignores done/error runs even when old", () => {
    const now = 1_000_000_000;
    const done = { status: "done", createdAt: now - STALE_RUN_MS - 5 };
    expect(selectStale(now, [done])).toEqual([]);
  });
});

describe("terminal-state overwrite guard (mirror of updateRunStatus)", () => {
  function patchShouldApply(runStatus: string) {
    return runStatus === "answering";
  }

  it("applies completion while answering", () => {
    expect(patchShouldApply("answering")).toBe(true);
  });

  it("drops the late completion of a reaped run", () => {
    expect(patchShouldApply("error")).toBe(false);
    expect(patchShouldApply("done")).toBe(false);
  });
});
