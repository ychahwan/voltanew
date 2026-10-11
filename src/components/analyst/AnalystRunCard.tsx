import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Markdownish } from "@/components/analyst/Markdownish";
import { EvidencePanel } from "@/components/analyst/EvidencePanel";
import { humanizeAiError } from "@/lib/analyst-errors";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RotateCcw,
  Trash2,
} from "lucide-react";

export interface ToolCallEvidence {
  tool: string;
  input: string;
  summary: string;
}

/** Mirrors the analystRuns schema for UI state; `_id` stays a string here —
 *  the validated `Id<"analystRuns">` conversion happens at the mutation call
 *  site, never inside presentation components. */
export interface AnalystRun {
  _id: string;
  question: string;
  status: "answering" | "done" | "error";
  answer?: string;
  error?: string;
  model?: string;
  level?: string;
  toolCalls?: ToolCallEvidence[];
  createdAt: number;
  finishedAt?: number;
}

interface Props {
  run: AnalystRun;
  open: boolean;
  onToggle: () => void;
  onRetry: (run: AnalystRun) => void;
  onDelete: () => void;
  busy: boolean;
}

/** One history entry: header row (toggle + status + retry/delete) and expandable detail. */
export function AnalystRunCard({ run, open, onToggle, onRetry, onDelete, busy }: Props) {
  const { t } = useLanguage();
  const err = run.status === "error" ? humanizeAiError(run.error) : null;

  return (
    <Card className="card-layered rounded-2xl">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start justify-between gap-3 p-4 text-left"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`analyst-run-${run._id}`}
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{run.question}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{new Date(run.createdAt).toLocaleString()}</span>
              <span aria-hidden>·</span>
              {run.status === "answering" ? (
                <span className="inline-flex items-center gap-1 text-amber-600" role="status">
                  <Loader2 className="size-3 animate-spin" /> {t("analyzing…")}
                </span>
              ) : run.status === "error" ? (
                <span className="inline-flex items-center gap-1 text-destructive">
                  <AlertTriangle className="size-3" /> {t("failed")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <CheckCircle2 className="size-3" />
                  {t("{count} tool calls{model}", {
                    count: run.toolCalls?.length ?? 0,
                    model: run.model ? ` · ${run.model}` : "",
                  })}
                </span>
              )}
            </p>
          </div>
          <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </button>
        <div className="mt-3 flex shrink-0 items-center gap-0.5">
          {run.status === "error" && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              disabled={busy}
              aria-label={t("Retry this analysis")}
              title={t("Retry this analysis")}
              onClick={() => onRetry(run)}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            aria-label={t("Delete this analysis")}
            title={t("Delete this analysis")}
            data-testid="analyst-delete-run"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {open && (
        <CardContent id={`analyst-run-${run._id}`} className="space-y-4 border-t pt-4">
          {err && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5">
              <p className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {t(err.message)}
              </p>
              {err.detail && (
                <details className="mt-1.5">
                  <summary className="cursor-pointer select-none text-xs text-muted-foreground transition-colors hover:text-foreground">
                    {t("Technical details")}
                  </summary>
                  <p className="mt-1 break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
                    {err.detail}
                  </p>
                </details>
              )}
            </div>
          )}
          {run.status === "answering" && !run.answer && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-3.5 animate-spin" /> {t("Collecting data and generating the answer…")}
            </p>
          )}
          {run.answer && <Markdownish text={run.answer} />}
          {run.toolCalls && run.toolCalls.length > 0 && (
            <EvidencePanel toolCalls={run.toolCalls} />
          )}
        </CardContent>
      )}
    </Card>
  );
}
