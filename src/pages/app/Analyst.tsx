import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ANALYSIS_LEVELS, SUGGESTED_PROMPTS } from "@/lib/analyst-semantic";
import { humanizeAiError } from "@/lib/analyst-errors";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import {
  AlertTriangle,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Database,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";

type Run = {
  _id: string;
  question: string;
  status: "answering" | "done" | "error";
  answer?: string;
  error?: string;
  model?: string;
  toolCalls?: { tool: string; input: string; summary: string }[];
  createdAt: number;
};

const TOOL_ICONS: Record<string, typeof Database> = {
  overview: Database,
  queryData: Database,
  calculate: Calculator,
};

/** Minimal markdown rendering: headings, bold, tables, bullets, paragraphs. */
function Markdownish({ text }: { text: string }) {
  const blocks = useMemo(() => text.split(/\n{2,}/), [text]);
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        // table block
        if (lines.length >= 2 && lines.every((l) => l.trim().startsWith("|"))) {
          const rows = lines
            .filter((l) => !/^\|[\s|:-]+\|?$/.test(l.trim()))
            .map((l) =>
              l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()),
            );
          const [head, ...body] = rows;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-muted/60">
                    {head?.map((c, j) => (
                      <th key={j} className="border px-2 py-1.5 text-left font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((r, j) => (
                    <tr key={j} className="odd:bg-muted/20">
                      {r.map((c, k) => (
                        <td key={k} className="border px-2 py-1.5">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        // list block
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return (
            <ul key={i} className="ml-4 list-disc space-y-1">
              {lines.map((l, j) => (
                <li key={j} dangerouslySetInnerHTML={{ __html: inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, "")) }} />
              ))}
            </ul>
          );
        }
        // heading
        if (/^#{1,4}\s/.test(block)) {
          const level = block.match(/^#+/)![0].length;
          return (
            <p
              key={i}
              className={cn(
                "font-semibold",
                level <= 2 ? "text-base" : "text-sm",
              )}
              dangerouslySetInnerHTML={{ __html: inline(block.replace(/^#+\s*/, "")) }}
            />
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap" dangerouslySetInnerHTML={{ __html: inline(block) }} />
        );
      })}
    </div>
  );
}

/** Inline markdown: **bold**, `code`. Escapes HTML first. */
function inline(s: string): string {
  const esc = s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return esc
    .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold">$1</strong>')
    .replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 text-[0.85em]">$1</code>');
}

const TOOL_LABELS: Record<string, string> = {
  overview: "Overview snapshot",
  insights: "Health report",
  queryData: "Data query",
  calculate: "Calculation",
};

const PROMPT_CATEGORY_LABELS: Record<string, string> = {
  overview: "Business health",
  payments: "Payment issues",
  collectors: "Collector performance",
  operators: "Operators & readings",
  expenses: "Cost analysis",
  consumption: "Consumption",
  network: "Network",
};

const PROMPT_CATEGORIES = ["overview", "payments", "collectors", "operators", "expenses", "consumption", "network"] as const;

export default function AnalystPage() {
  const { t } = useLanguage();
  const runs = useQuery(api.analyst.listRuns, {}) as Run[] | undefined;
  const clearHistory = useMutation(api.analyst.clearHistory);
  const deleteRun = useMutation(api.analyst.deleteRun);
  const askAction = useAction(api.analyst.ask);
  const [question, setQuestion] = useState("");
  const [level, setLevel] = useState<string>("auto");
  const [pending, setPending] = useState(false);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const history = runs ?? [];
  const featuredPrompts = useMemo(() => SUGGESTED_PROMPTS.filter((p) => p.featured), []);
  const morePrompts = useMemo(() => SUGGESTED_PROMPTS.filter((p) => !p.featured), []);
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (history.length > 0 && openRun === null) setOpenRun(history[0]._id);
  }, [history, openRun]);

  const askPrompt = async (raw: string) => {
    const q = raw.trim();
    if (!q || pending) return;
    setPending(true);
    try {
      // Fire the agent action; the run row is created and updated inside the
      // backend, and the reactive `listRuns` subscription picks it up.
      await askAction({ question: q, level: level === "auto" ? undefined : level });
      setQuestion("");
    } catch (e) {
      toast.error(friendlyError(e, t("Analysis failed")));
    } finally {
      setPending(false);
    }
  };

  const ask = () => askPrompt(question);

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

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Ask the analyst")}</CardTitle>
          <CardDescription>
            {t("Every answer is grounded in queries against your tenant's data and stored in history below.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void ask();
              }
            }}
            placeholder={t("Ask anything about your utility, or pick a suggestion below — e.g. Which zone collects worst and why?")}
          />
          {/* Actions sit directly under the input so they stay near it. */}
          <div className="flex flex-wrap items-center gap-2">
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="w-56" aria-label={t("Analysis level")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{t("Level: auto (agent decides)")}</SelectItem>
                {ANALYSIS_LEVELS.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {t(l.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={() => void ask()} disabled={pending || !question.trim()}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {pending ? t("Analyzing…") : t("Analyze")}
            </Button>
            <span className="text-xs text-muted-foreground">{t("Ctrl+Enter to submit")}</span>
          </div>
          {/* Quick suggestions — short labels, always visible. */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Sparkles className="size-3" />
              {t("Suggested prompts")}
            </span>
            {featuredPrompts.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={pending}
                title={t(p.prompt)}
                onClick={() => {
                  setQuestion(p.prompt);
                  void askPrompt(p.prompt);
                }}
                className="rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
              >
                {t(p.label)}
              </button>
            ))}
          </div>
          {/* Remaining suggestions, grouped by domain, collapsed by default. */}
          {morePrompts.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                aria-expanded={showMore}
              >
                <ChevronDown className={cn("size-3.5 transition-transform", showMore && "rotate-180")} />
                {t(showMore ? "Fewer suggestions" : "More suggestions")}
                <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">
                  {morePrompts.length}
                </Badge>
              </button>
              {showMore && (
                <div className="mt-2 space-y-2 rounded-xl border bg-muted/20 p-3">
                  {PROMPT_CATEGORIES.map((category) => {
                    const prompts = morePrompts.filter((p) => p.category === category);
                    if (prompts.length === 0) return null;
                    return (
                      <div key={category} className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <Sparkles className="size-3" />
                          {t(PROMPT_CATEGORY_LABELS[category] ?? category)}
                        </span>
                        {prompts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            disabled={pending}
                            title={t(p.prompt)}
                            onClick={() => {
                              setQuestion(p.prompt);
                              void askPrompt(p.prompt);
                            }}
                            className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                          >
                            {t(p.label)}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted-foreground">{t("History")}</h2>
        {history.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              try {
                await clearHistory({});
                toast.success(t("History cleared"));
              } catch (e) {
                toast.error(friendlyError(e, t("Clear failed")));
              }
            }}
          >
            <Trash2 className="size-3.5" /> {t("Clear history")}
          </Button>
        )}
      </div>

      {runs === undefined && <p className="text-sm text-muted-foreground">{t("Loading…")}</p>}
      {runs !== undefined && history.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("No analyses yet — ask your first question above.")}
        </p>
      )}

      <div className="space-y-3" ref={bottomRef}>
        {history.map((run) => {
          const open = openRun === run._id;
          return (
            <Card key={run._id} className="card-layered rounded-2xl">
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start justify-between gap-3 p-4 text-left"
                  onClick={() => setOpenRun(open ? null : run._id)}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{run.question}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>{new Date(run.createdAt).toLocaleString()}</span>
                      <span aria-hidden>·</span>
                      {run.status === "answering" ? (
                        <span className="inline-flex items-center gap-1 text-amber-600">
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
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-3 size-7 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={t("Delete this analysis")}
                  title={t("Delete this analysis")}
                  data-testid="analyst-delete-run"
                  onClick={async () => {
                    try {
                      await deleteRun({ id: run._id as any });
                      toast.success(t("Analysis deleted"));
                      if (openRun === run._id) setOpenRun(null);
                    } catch (e) {
                      toast.error(friendlyError(e, t("Delete failed")));
                    }
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              {open && (
                <CardContent className="space-y-4 border-t pt-4">
                  {run.status === "error" &&
                    (() => {
                      const err = humanizeAiError(run.error);
                      return (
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
                      );
                    })()}
                  {run.answer && <Markdownish text={run.answer} />}
                  {run.toolCalls && run.toolCalls.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("Evidence — tool calls")}</p>
                      <ul className="space-y-1">
                        {run.toolCalls.map((tc, i) => {
                          const Icon = TOOL_ICONS[tc.tool] ?? Wrench;
                          return (
                            <li key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Icon className="size-3.5 shrink-0" />
                              <Badge variant="secondary" className="rounded-full px-2 py-0 text-[10px]">
                                {t(TOOL_LABELS[tc.tool] ?? tc.tool)}
                              </Badge>
                              <span className="truncate">{tc.summary}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
