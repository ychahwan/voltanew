import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";
import { Bot } from "lucide-react";
import { AnalystHistorySection, type AnalystRun } from "@/components/analyst/AnalysisHistory";
import { AnalystComposer } from "@/components/analyst/AnalystComposer";
import { resolveAnalystAutoExpand } from "@/lib/analyst-auto-expand";

export type { AnalystRun };

const EMPTY_RUNS: AnalystRun[] = [];

export default function AnalystPage() {
  const { t } = useLanguage();
  const allRuns = useQuery(api.analyst.listRuns, {}) as AnalystRun[] | undefined;
  const clearHistory = useMutation(api.analyst.clearHistory);
  const deleteRun = useMutation(api.analyst.deleteRun);
  const askAction = useAction(api.analyst.ask);
  // Finalize runs wedged in "answering" (backend crash/timeout) — once per
  // page visit, tenant-scoped on the server.
  const reapStaleRuns = useMutation(api.analyst.reapStaleRuns);
  const [question, setQuestion] = useState("");
  const [level, setLevel] = useState<string>("auto");
  const [openRun, setOpenRun] = useState<string | null>(null);

  // One in-flight submission at a time — rapid double clicks, Ctrl+Enter and
  // suggestion chips all route through this ref, never through `pending`
  // state alone (state updates lag behind event bursts).
  const askInFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  // Whether we already auto-expanded the newest run in this session.
  const autoExpandedRef = useRef(false);
  // After ask() resolves, wait for listRuns to surface the new run so we can
  // auto-expand it, then stop.
  const awaitingNewRun = useRef(false);
  const baselineRunId = useRef<string | null>(null);

  const history = allRuns ?? EMPTY_RUNS;
  const newestRunId = history[0]?._id ?? null;

  // One reaping attempt per mount; failures are logged for diagnostics (the
  // sweep is a hygiene pass, not a user operation) but never toast.
  const reaped = useRef(false);
  useEffect(() => {
    if (reaped.current) return;
    reaped.current = true;
    reapStaleRuns({}).catch((e) => {
      console.warn("analyst stale-run sweep failed", e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const askPrompt = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      if (!q) {
        toast.error(t("Type a question first"));
        return;
      }
      if (askInFlight.current) return; // dedupe submit bursts
      askInFlight.current = true;
      setPending(true);
      awaitingNewRun.current = true;
      baselineRunId.current = newestRunId;
      try {
        await askAction({ question: q, level: level === "auto" ? undefined : level });
        setQuestion("");
      } catch (e) {
        awaitingNewRun.current = false;
        baselineRunId.current = null;
        toast.error(friendlyError(e, t("Analysis failed")));
      } finally {
        askInFlight.current = false;
        setPending(false);
      }
    },
    [askAction, level, newestRunId, t],
  );

  const ask = useCallback(() => void askPrompt(question), [askPrompt, question]);

  // Expand the newest run exactly once per page-load (and once per new
  // submission) — never after the user deliberately collapses it.
  useEffect(() => {
    const result = resolveAnalystAutoExpand({
      newestRunId,
      baselineRunId: baselineRunId.current,
      awaitingNewRun: awaitingNewRun.current,
      openRunId: openRun,
      hasAutoExpanded: autoExpandedRef.current,
    });
    if (awaitingNewRun.current && !result.awaitingNewRun) {
      awaitingNewRun.current = false;
      baselineRunId.current = null;
    }
    if (result.runIdToOpen) {
      autoExpandedRef.current = true;
      setOpenRun(result.runIdToOpen);
    }
  }, [newestRunId, openRun]);

  const retryRun = useCallback(
    (run: AnalystRun) => {
      if (!run.question.trim()) return;
      // Reproducible retry: restore the original question AND its saved
      // analysis level, unless the user has since picked a different level
      // deliberately (their current choice wins only if they changed it —
      // simplest correct rule: always restore the run's level).
      if (typeof run.level === "string" && run.level) {
        setLevel(run.level);
      }
      setQuestion(run.question);
      void askPrompt(run.question);
    },
    [askPrompt],
  );

  const busyWork = useRef(false);
  const clearAllHistory = useCallback(async () => {
    if (busyWork.current) return;
    if (!window.confirm(t("Clear the ENTIRE analysis history for this workspace? This cannot be undone."))) {
      return;
    }
    busyWork.current = true;
    setClearingHistory(true);
    let removed = 0;
    try {
      let cursor: string | undefined;
      let hasMore = true;
      // Bound one click to 2,000 records. If more remain, the operator can
      // explicitly repeat the confirmed action; each backend call is atomic.
      for (let batch = 0; batch < 20 && hasMore; batch += 1) {
        const result = await clearHistory({ cursor });
        removed += result.removed;
        hasMore = result.hasMore;
        cursor = result.cursor ?? undefined;
        if (result.removed === 0 && hasMore) break;
      }
      if (hasMore && removed > 0) {
        toast.info(t("Some history remains. Clear again to continue."));
      } else if (!hasMore) {
        toast.success(t("History cleared"));
        setOpenRun(null);
        autoExpandedRef.current = true; // don't auto-open again after wipe
      } else {
        toast.error(t("Clear failed"));
      }
    } catch (e) {
      if (removed > 0) {
        toast.info(t("History partially cleared. Clear again to continue."));
      } else {
        toast.error(friendlyError(e, t("Clear failed")));
      }
    } finally {
      busyWork.current = false;
      setClearingHistory(false);
    }
  }, [clearHistory, t]);

  const deleteRunGuarded = useCallback(
    async (id: string) => {
      if (busyWork.current) return;
      busyWork.current = true;
      try {
        await deleteRun({ id: id as Id<"analystRuns"> });
        toast.success(t("Analysis deleted"));
        if (openRun === id) setOpenRun(null);
      } catch (e) {
        toast.error(friendlyError(e, t("Delete failed")));
      } finally {
        busyWork.current = false;
      }
    },
    [deleteRun, openRun, t],
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
          <Bot className="size-6 text-violet-600 dark:text-violet-400" />
          {t("AI Analyst")}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("Financial and technical analysis across cabinets, usage, bills, collections and expenses — answered from your live data with a semantic layer and read-only queries.")}
        </p>
      </div>

      <AnalystComposer
        question={question}
        onQuestionChange={setQuestion}
        level={level}
        onLevelChange={setLevel}
        pending={pending}
        onSubmit={ask}
        onSelectPrompt={setQuestion}
        onPromptSubmit={askPrompt}
      />

      <AnalystHistorySection
        runs={allRuns}
        openRun={openRun}
        onToggle={setOpenRun}
        onRetry={retryRun}
        onDeleteRun={deleteRunGuarded}
        onClearAll={clearAllHistory}
        busy={pending || clearingHistory}
      />
    </div>
  );
}

