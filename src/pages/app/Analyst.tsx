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

export type { AnalystRun };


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
  // Whether we already auto-expanded the newest run in this session.
  const autoExpandedRef = useRef(false);
  // After ask() resolves, wait for listRuns to surface the new run so we can
  // auto-expand it, then stop.
  const [awaitingNewRun, setAwaitingNewRun] = useState(false);

  const history = allRuns ?? [];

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
      setAwaitingNewRun(true);
      try {
        await askAction({ question: q, level: level === "auto" ? undefined : level });
        setQuestion("");
      } catch (e) {
        toast.error(friendlyError(e, t("Analysis failed")));
      } finally {
        askInFlight.current = false;
        setPending(false);
      }
    },
    [askAction, level, t],
  );

  const ask = useCallback(() => void askPrompt(question), [askPrompt, question]);

  // Expand the newest run exactly once per page-load (and once per new
  // submission) — never after the user deliberately collapses it.
  useEffect(() => {
    if (openRun !== null) return;
    if (history.length === 0) {
      setAwaitingNewRun(false);
      return;
    }
    if (awaitingNewRun) {
      // A new run landed — expand it and stop watching.
      setAwaitingNewRun(false);
      autoExpandedRef.current = true;
      setOpenRun(history[0]._id);
      return;
    }
    if (!autoExpandedRef.current) {
      // First history arrival of the session.
      autoExpandedRef.current = true;
      setOpenRun(history[0]._id);
    }
  }, [history, openRun, awaitingNewRun]);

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
    try {
      await clearHistory({});
      toast.success(t("History cleared"));
      setOpenRun(null);
      autoExpandedRef.current = true; // don't auto-open again after wipe
    } catch (e) {
      toast.error(friendlyError(e, t("Clear failed")));
    } finally {
      busyWork.current = false;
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
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Bot className="size-6 text-violet-600 dark:text-violet-400" />
          {t("AI Analyst")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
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
        busy={pending}
      />
    </div>
  );
}

